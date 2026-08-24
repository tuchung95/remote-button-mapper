const enabledToggle = document.getElementById("enabledToggle");
const lastKeyEl = document.getElementById("lastKey");

chrome.storage.sync.get(["enabled"], (data) => {
  enabledToggle.checked = data.enabled !== false;
});

enabledToggle.addEventListener("change", () => {
  chrome.storage.sync.set({ enabled: enabledToggle.checked });
});

chrome.storage.local.get(["lastKey"], (data) => {
  lastKeyEl.textContent = data.lastKey || "—";
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.lastKey) {
    lastKeyEl.textContent = changes.lastKey.newValue || "—";
  }
});

document.getElementById("openOptions").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});
