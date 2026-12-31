const toggle = document.getElementById("enabled");
const counts = document.getElementById("counts");

async function refresh() {
  const {enabled} = await chrome.storage.local.get("enabled");
  toggle.checked = Boolean(enabled);
  if (!enabled) {
    counts.textContent = "BaitCheck is off. Nothing is sent.";
    return;
  }
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    const summary = await chrome.tabs.sendMessage(tab.id, "summary");
    const found = Object.entries(summary.counts).map(([label, n]) => n + " " + label).join(", ") || "No checks yet.";
    counts.textContent = found + (summary.paused ? " The check limit has been reached. Try again later." : "");
  } catch {
    counts.textContent = "Open or reload the YouTube home page.";
  }
}

toggle.addEventListener("change", async () => {
  await chrome.storage.local.set({enabled: toggle.checked});
  refresh();
});
refresh();
setInterval(refresh, 2000);
