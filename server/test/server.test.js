// Runs the real Worker in Miniflare with YouTube and OpenRouter simulated. No network, no cost.
import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
import {Miniflare, Response, convertV4MiniflareOptions} from "miniflare";
import SPEC from "../src/question.json" with {type: "json"};

const {outputFiles} = await build({
  entryPoints: [new URL("../src/index.js", import.meta.url).pathname], bundle: true, write: false, format: "esm",
  external: ["cloudflare:workers"], loader: {".html": "text"},
});
const answers = {clickbait: {type: "noul", noul: 0.62}};
const video = {id: "aaaaaaaaaaa", title: "Title", lang: "en", transcript: "some words"};

async function server(t, bindings = {}, reply = () => Response.json({answers, usage: {cost: 0.001}})) {
  const calls = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: outputFiles[0].text, compatibilityDate: "2026-12-01", compatibilityFlags: ["nodejs_compat"],
    durableObjects: {LEDGER: {className: "Ledger", useSQLite: true}},
    bindings: {OPENROUTER_API_KEY: "secret",
      ALLOWED_ORIGIN: "", ...bindings},
    async outboundService(request) {
      if (request.url.startsWith("https://i.ytimg.com/")) {
        return request.url.includes("missing") ? new Response("", {status: 404}) : new Response(new Uint8Array([255, 216, 1]));
      }
      assert.equal(request.url, "https://openrouter.ai/api/v1/decisions");
      calls.push({key: request.headers.get("Authorization"), body: await request.json()});
      return reply();
    },
  }));
  t.after(() => mf.dispose());
  const post = async (changes = {}, headers = {}) => {
    const body = JSON.stringify({...video, ...changes});
    const r = await mf.dispatchFetch("https://x/check", {method: "POST", body,
      headers: {"Content-Length": String(Buffer.byteLength(body)), "CF-Connecting-IP": "1.1.1.1", ...headers}});
    return {code: r.status, ...await r.json()};
  };
  return {mf, post, calls};
}

test("scores once, then answers from the cache", async t => {
  const {post, calls} = await server(t);
  for (let i = 0; i < 2; i++) {
    const r = await post();
    assert.equal(r.status, "scored");
    assert.equal(r.score, 0.62);
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, "Bearer secret");
  assert.equal(calls[0].body.model, SPEC.model);
  assert.deepEqual(Object.keys(calls[0].body.questions), ["clickbait"]);
  assert.match(calls[0].body.state[2].image_url.url, /^data:image\/jpeg;base64,\/9gB$/);
  await post({transcript: "forged words"});
  assert.equal(calls.length, 2, "a different transcript must not share a result");
});

test("rejects bad input without spending", async t => {
  const {post, calls} = await server(t);
  for (const bad of [{id: "short"}, {title: ""}, {title: "x".repeat(501)}, {transcript: " "}, {transcript: "x".repeat(101_001)}, {lang: "a b"}]) {
    assert.equal((await post(bad)).code, 400);
  }
  assert.equal((await post({transcript: "x".repeat(700_000)})).code, 413);
  assert.equal((await post({id: "missing1234"})).status, "no thumbnail");
  assert.equal(calls.length, 0);
});

test("old quotas cannot block a single user or a shared network", async t => {
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, ""));
  for (const name of ["TOTAL_BUDGET_USD", "DAILY_BUDGET_USD", "CHECKS_PER_USER_PER_DAY"]) {
    assert.equal(config.vars[name], undefined);
  }
  const {post, calls} = await server(t, {TOTAL_BUDGET_USD: "0", DAILY_BUDGET_USD: "0", CHECKS_PER_USER_PER_DAY: "0"});
  for (let i = 0; i < 65; i++) assert.equal((await post({title: "T" + i})).code, 200);
  assert.equal(calls.length, 65);
});

test("provider refusals are reported and never cached", async t => {
  for (const [code, status] of [[402, "OpenRouter credit unavailable"], [429, "OpenRouter rate limited"], [500, "check failed"]]) {
    const {post, calls} = await server(t, {}, () => new Response("", {status: code}));
    assert.equal((await post()).status, status);
    assert.equal((await post()).status, status);
    assert.equal(calls.length, 2);
  }
});

test("missing or invalid answers never become a score", async t => {
  for (const bad of [undefined, {}, {clickbait: {}}, {clickbait: {noul: "0.9"}}, {clickbait: {noul: 1.2}}]) {
    const {post} = await server(t, {}, () => Response.json({answers: bad, usage: {cost: 0.001}}));
    const r = await post();
    assert.equal(r.code, 502);
    assert.equal(r.score, undefined);
  }
});

test("origin lock and pages", async t => {
  const {mf, post} = await server(t, {ALLOWED_ORIGIN: "chrome-extension://good"});
  assert.equal((await post()).code, 403);
  assert.equal((await post({}, {Origin: "chrome-extension://good"})).code, 200);
  assert.match(await (await mf.dispatchFetch("https://x/privacy")).text(), /BaitCheck privacy policy/);
});
