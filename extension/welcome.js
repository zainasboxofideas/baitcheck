const button = document.getElementById("toggle");
document.getElementById("privacy").href = SERVER + "/privacy";

async function show() {
  const {enabled, everywhere} = await chrome.storage.local.get(["enabled", "everywhere"]);
  button.textContent = enabled && everywhere ? "Turn off" : "Agree and turn on";
  document.getElementById("state").textContent = enabled && !everywhere ? "Home only. Agree to extend checks to other YouTube pages." : enabled
    ? "BaitCheck is on. Open or reload YouTube to start."
    : "BaitCheck is off. Nothing is sent until you turn it on.";
}

button.addEventListener("click", async () => {
  const {enabled, everywhere} = await chrome.storage.local.get(["enabled", "everywhere"]);
  await chrome.storage.local.set({enabled: !(enabled && everywhere), everywhere: true});
});
chrome.storage.onChanged.addListener(show);
show();
