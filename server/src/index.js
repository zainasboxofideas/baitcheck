// Scores one YouTube video per request. Holds the OpenRouter key and a shared result cache.
import {DurableObject} from "cloudflare:workers";
import SPEC from "./question.json";
import PRIVACY from "./privacy.html";

const OPENROUTER = "https://openrouter.ai/api/v1/decisions";
const CACHE_DAYS = 30;
const MAX_BODY = 600_000; // 100,000 characters of Bengali is about 300 kB

export function score(answers) {
  const p = answers?.clickbait?.noul;
  return typeof p === "number" && p >= 0 && p <= 1 ? p : null;
}

async function sha256(text) {
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toString("hex");
}

// Keep the original class, namespace and singleton so existing scores survive upgrades.
// Only OpenRouter enforces spending. Never read the caller's IP or consult the old counters.
export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS cache(key TEXT PRIMARY KEY, score REAL, ts INTEGER);
      CREATE INDEX IF NOT EXISTS cache_time ON cache(ts);`);
  }

  lookup(key) {
    const cutoff = Date.now() - CACHE_DAYS * 864e5;
    return this.sql.exec("SELECT score FROM cache WHERE key = ? AND ts > ?", key, cutoff).toArray()[0]?.score ?? null;
  }

  saveScore(key, result) {
    const now = Date.now();
    this.sql.exec("DELETE FROM cache WHERE ts <= ?", now - CACHE_DAYS * 864e5);
    this.sql.exec("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)", key, result, now);
  }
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
    return {result: null, status: response.status === 402 ? "OpenRouter credit unavailable" :
      response.status === 429 ? "OpenRouter rate limited" : "check failed"};
  }
  const json = await response.json();
  return {result: score(json.answers), status: "check failed"};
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
  const ledger = env.LEDGER.get(env.LEDGER.idFromName("main"));
  const cached = await ledger.lookup(key);
  if (cached != null) return Response.json({status: "scored", score: cached});

  let result = null, status = "check failed";
  try {
    const image = await fetch(`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`, {signal: AbortSignal.timeout(5000)});
    const jpeg = Buffer.from(await image.arrayBuffer());
    if (!image.ok || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
      status = "no thumbnail";
    } else {
      ({status, result} = await ask(video, jpeg, env));
    }
  } catch (error) {
    console.error(error.name);
  }
  if (result != null) await ledger.saveScore(key, result);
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
