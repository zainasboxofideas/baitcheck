// Run the content script against a small simulated YouTube feed.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const location = new URL("https://www.youtube.com/");
const cards = [];
let mutation, onStorage, checks = 0;
const timers = new Map();
let limited = false;
function card(id) {
  const anchor = {after(badge) { this.badge = badge; badge.isConnected = true; }};
  const link = {title: "Title", href: location.origin + "/watch?v=" + id, closest: () => anchor};
  return {anchor, link, parentElement: {closest: () => null}, querySelector: () => link};
}
const runtime = {
  onMessage: {addListener() {}},
  async sendMessage({id}) {
    checks++;
    if (limited) return {status: "daily limit reached"};
    return {status: "scored", score: {a: .76, b: .5, e: .75}[id[0]]};
  }
};
vm.runInNewContext(fs.readFileSync("extension/home.js", "utf8"), {
  location, URL, window: {addEventListener() {}},
  chrome: {runtime, storage: {local: {get: async () => ({})}, onChanged: {addListener(fn) { onStorage = fn; }}}},
  getCaptions: async id => id.startsWith("n") ? null : {lang: "en", transcript: "words"},
  setTimeout(fn) { const id = Symbol(); timers.set(id, fn); return id; },
  clearTimeout(id) { timers.delete(id); },
  MutationObserver: class {constructor(cb) { mutation = cb; } observe() {}},
  IntersectionObserver: class {
    constructor(cb) { this.cb = cb; }
    observe(target) { this.cb([{target, isIntersecting: true}]); }
    unobserve() {}
  },
  document: {
    querySelectorAll: () => cards, addEventListener() {},
    createElement: () => ({remove() { this.isConnected = false; }})
  }
});
async function flush() {
  mutation();
  for (let i = 0; i < 20 && timers.size; i++) {
    const [id, run] = timers.entries().next().value;
    timers.delete(id);
    run();
    await new Promise(resolve => setImmediate(resolve));
  }
}
(async () => {
  cards.push(card("aaaaaaaaaaa"), card("bbbbbbbbbbb"));
  await flush();
  assert.equal(checks, 0, "nothing is sent before the viewer turns it on");
  onStorage({enabled: {newValue: true}});
  await flush();
  assert.equal(cards[0].anchor.badge.textContent, "Likely clickbait");
  assert.equal(cards[1].anchor.badge, undefined);
  cards.push(card("aaaaaaaaaaa"));
  cards[0].link.href = cards[1].link.href;
  await flush();
  assert.equal(checks, 2);
  assert.equal(cards[0].anchor.badge.isConnected, false);
  assert.equal(cards[2].anchor.badge.isConnected, true);
  cards.push(card("eeeeeeeeeee"));
  await flush();
  assert.equal(cards[3].anchor.badge.textContent, "Might be clickbait");
  cards.push(card("nnnnnnnnnnn"));
  await flush();
  assert.equal(checks, 3, "videos without captions are not sent");
  limited = true;
  cards.push(card("ccccccccccc"));
  await flush();
  cards.push(card("ddddddddddd"));
  await flush();
  assert.equal(checks, 4, "checks pause once a limit is reached");
  location.pathname = "/watch";
  await flush();
  assert.equal(cards[2].anchor.badge.isConnected, false);
  location.pathname = "/";
  await flush();
  assert.equal(cards[2].anchor.badge.isConnected, true);
  onStorage({enabled: {newValue: false}});
  await flush();
  assert.equal(cards[2].anchor.badge.isConnected, false, "turning it off removes warnings");
  console.log("Homepage simulation passed");
})();
