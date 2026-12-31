const toggle = document.getElementById("enabled");
const counts = document.getElementById("counts");

async function refresh() {
  const {enabled, everywhere} = await chrome.storage.local.get(["enabled", "everywhere"]);
  toggle.checked = Boolean(enabled);
  if (!enabled) {
    counts.textContent = "BaitCheck is off. Nothing is sent.";
    return;
  }
  if (!everywhere) {
    counts.textContent = "Home only. Open What BaitCheck sends below to enable other pages.";
    return;
  }
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    const summary = await chrome.tabs.sendMessage(tab.id, "summary");
    if (summary.shorts) {
      counts.textContent = "BaitCheck skips Shorts.";
      return;
    }
    const found = Object.entries(summary.counts).map(([label, n]) => n + " " + label).join(", ") || "No checks yet.";
    counts.textContent = found + (summary.paused ? " The check limit has been reached. Try again later." : "");
  } catch {
    counts.textContent = "Open or reload a YouTube page.";
  }
}

toggle.addEventListener("change", async () => {
  if (toggle.checked && !(await chrome.storage.local.get("everywhere")).everywhere) {
    await chrome.tabs.create({url: "welcome.html"});
    return;
  }
  await chrome.storage.local.set({enabled: toggle.checked});
  refresh();
});
refresh();
setInterval(refresh, 2000);
