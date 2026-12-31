const button = document.getElementById("toggle");
document.getElementById("privacy").href = SERVER + "/privacy";

async function show() {
  const {enabled} = await chrome.storage.local.get("enabled");
  button.textContent = enabled ? "Turn off" : "Agree and turn on";
  document.getElementById("state").textContent = enabled
    ? "BaitCheck is on. Open or reload the YouTube home page to start."
    : "BaitCheck is off. Nothing is sent until you turn it on.";
}

button.addEventListener("click", async () => {
  const {enabled} = await chrome.storage.local.get("enabled");
  await chrome.storage.local.set({enabled: !enabled});
});
chrome.storage.onChanged.addListener(show);
show();
