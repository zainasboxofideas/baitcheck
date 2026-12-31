importScripts("config.js");

chrome.runtime.onInstalled.addListener(({reason}) => {
  if (reason === "install" || reason === "update") chrome.tabs.create({url: "welcome.html"});
});

chrome.runtime.onMessage.addListener((video, sender, reply) => {
  if (!sender.tab || !/^https:\/\/www\.youtube\.com\//.test(sender.url)) return;
  (async () => {
    const {enabled, everywhere} = await chrome.storage.local.get(["enabled", "everywhere"]);
    const path = new URL(sender.url).pathname;
    if (!enabled || (!everywhere && path !== "/") || /(^|\/)shorts(\/|$)/i.test(path)) return {status: "off"};
    const response = await fetch(SERVER + "/check", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(video),
      credentials: "omit",
      signal: AbortSignal.timeout(28000)
    });
    return response.json();
  })().then(reply, () => reply({status: "server unreachable"}));
  return true;
});
