// Scores one YouTube video per request. Holds the OpenRouter key, a shared result cache and the spending limits.
import {DurableObject} from "cloudflare:workers";
import SPEC from "./question.json";
import PRIVACY from "./privacy.html";

const OPENROUTER = "https://openrouter.ai/api/v1/decisions";
const RESERVE = 0.01; // held per request until the real cost is known; benchmark maximum was $0.0041
const CACHE_DAYS = 30;
const MAX_BODY = 600_000; // 100,000 characters of Bengali is about 300 kB

export function score(answers) {
  const p = answers?.clickbait?.noul;
  return typeof p === "number" && p >= 0 && p <= 1 ? p : null;
}

async function sha256(text) {
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toString("hex");
}

// One instance serializes every budget decision, so parallel requests cannot overspend.
export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS cache(key TEXT PRIMARY KEY, score REAL, ts INTEGER);
      CREATE TABLE IF NOT EXISTS spend(day TEXT PRIMARY KEY, cost REAL, checks INTEGER, salt TEXT);
      CREATE TABLE IF NOT EXISTS usage(who TEXT PRIMARY KEY, n INTEGER);`);
  }

  async reserve(key, ip) {
    const now = Date.now();
    const cached = this.sql.exec("SELECT score FROM cache WHERE key = ? AND ts > ?", key, now - CACHE_DAYS * 864e5).toArray()[0];
    if (cached) return {score: cached.score};

    const day = new Date(now).toISOString().slice(0, 10);
    if (!this.sql.exec("SELECT 1 FROM spend WHERE day = ?", day).toArray().length) {
      // New day: forget who used the service yesterday and drop stale results.
      this.sql.exec("DELETE FROM usage");
      this.sql.exec("UPDATE spend SET salt = NULL");
      this.sql.exec("DELETE FROM cache WHERE ts <= ?", now - CACHE_DAYS * 864e5);
      this.sql.exec("INSERT INTO spend VALUES (?, 0, 0, ?)", day, crypto.randomUUID());
    }
    const today = this.sql.exec("SELECT cost, salt FROM spend WHERE day = ?", day).one();
    const total = this.sql.exec("SELECT SUM(cost) AS cost FROM spend").one().cost;
    if (total + RESERVE > Number(this.env.TOTAL_BUDGET_USD)) return {status: "budget used up"};
    if (today.cost + RESERVE > Number(this.env.DAILY_BUDGET_USD)) return {status: "daily budget used up"};

    const who = await sha256(today.salt + ip);
    const used = this.sql.exec("SELECT n FROM usage WHERE who = ?", who).toArray()[0]?.n ?? 0;
    if (used >= Number(this.env.CHECKS_PER_USER_PER_DAY)) return {status: "daily limit reached"};
    this.sql.exec("INSERT INTO usage VALUES (?, 1) ON CONFLICT(who) DO UPDATE SET n = n + 1", who);
    this.sql.exec("UPDATE spend SET cost = cost + ?, checks = checks + 1 WHERE day = ?", RESERVE, day);
    return {day};
  }

  // cost is undefined when unknown (for example a timeout); the reservation is then kept as spent.
  settle(day, key, cost, result) {
    if (typeof cost === "number" && cost >= 0) {
      this.sql.exec("UPDATE spend SET cost = cost + ? WHERE day = ?", cost - RESERVE, day);
    }
    if (result != null) this.sql.exec("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)", key, result, Date.now());
  }
}

// One IPv6 household is one /64, so keep the first four groups after expanding "::".
function network(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::").map(part => part.split(":").filter(Boolean));
  const groups = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail] : head;
  return groups.slice(0, 4).join(":");
}

function parse(body) {
  const {id, title, lang, transcript} = body ?? {};
  if (typeof id !== "string" || !/^[\w-]{11}$/.test(id)) return;
  if (typeof title !== "string" || !title.trim() || title.length > 500) return;
  if (typeof lang !== "string" || !/^[a-zA-Z0-9-]{2,20}$/.test(lang)) return;
  if (typeof transcript !== "string" || !transcript.trim() || transcript.length > 101_000) return;
  return {id, title: title.trim(), lang, transcript: transcript.trim()};
}

async function ask(video, jpeg, env) {
  const response = await fetch(OPENROUTER, {
    method: "POST",
    headers: {Authorization: "Bearer " + env.OPENROUTER_API_KEY, "Content-Type": "application/json"},
    body: JSON.stringify({
      model: SPEC.model,
      questions: SPEC.questions,
      // The question is the benchmark's "direct" task, word for word, so its published accuracy applies.
      state: [
        "TITLE: " + video.title,
        video.lang === "bn" ? "THUMBNAIL (image; may contain Bengali text):" : "THUMBNAIL (image):",
        {type: "image_url", image_url: {url: "data:image/jpeg;base64," + jpeg.toString("base64")}},
        `TRANSCRIPT (YouTube ${video.lang} captions, may contain recognition errors): ` + video.transcript,
      ],
    }),
    signal: AbortSignal.timeout(22_000),
  });
  if (!response.ok) {
    console.error("OpenRouter HTTP", response.status);
    return {cost: response.status < 500 ? 0 : undefined, result: null};
  }
  const json = await response.json();
  return {cost: json.usage?.cost, result: score(json.answers)};
}

async function check(request, env) {
  if (env.ALLOWED_ORIGIN && request.headers.get("Origin") !== env.ALLOWED_ORIGIN) {
    return Response.json({status: "not allowed"}, {status: 403});
  }
  if (Number(request.headers.get("Content-Length") ?? Infinity) > MAX_BODY) {
    return Response.json({status: "too large"}, {status: 413});
  }
  const video = parse(await request.json().catch(() => null));
  if (!video) return Response.json({status: "bad request"}, {status: 400});

  // The transcript comes from the client, so it is part of the key: nobody can plant a result for other viewers.
  const key = await sha256(JSON.stringify([SPEC, video.id, video.title, video.lang, video.transcript]));
  const ip = network(request.headers.get("CF-Connecting-IP") ?? "unknown");
  const ledger = env.LEDGER.get(env.LEDGER.idFromName("main"));
  const slot = await ledger.reserve(key, ip);
  if (slot.score != null) return Response.json({status: "scored", score: slot.score});
  if (!slot.day) return Response.json({status: slot.status}, {status: 429});

  let cost = 0, result = null, status = "check failed";
  try {
    const image = await fetch(`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`, {signal: AbortSignal.timeout(5000)});
    const jpeg = Buffer.from(await image.arrayBuffer());
    if (!image.ok || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
      status = "no thumbnail";
    } else {
      cost = undefined;
      ({cost, result} = await ask(video, jpeg, env));
    }
  } catch (error) {
    console.error(error.name);
  }
  await ledger.settle(slot.day, key, cost, result);
  return result == null ? Response.json({status}, {status: 502}) : Response.json({status: "scored", score: result});
}

export default {
  async fetch(request, env) {
    const {pathname} = new URL(request.url);
    if (pathname === "/check" && request.method === "POST") return check(request, env);
    if (pathname === "/privacy") return new Response(PRIVACY, {headers: {"Content-Type": "text/html; charset=utf-8"}});
    if (pathname === "/") return new Response("BaitCheck server is running. Privacy policy: /privacy\n");
    return new Response("Not found", {status: 404});
  },
};
