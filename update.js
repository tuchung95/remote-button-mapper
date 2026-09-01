document.getElementById("currentVersion").textContent = chrome.runtime.getManifest().version;

const updateUrlInput = document.getElementById("updateUrl");
const updateStateEl = document.getElementById("updateState");

// Falls back to DEFAULT_UPDATE_URL baked into background.js, so a build shipped
// with that constant set needs no URL pasted here at all.
chrome.runtime.sendMessage({ cmd: "getUpdateUrl" }, (res) => {
  if (res && res.effectiveUrl) {
    updateUrlInput.value = res.updateUrl || "";
    if (!res.updateUrl) updateUrlInput.placeholder = res.effectiveUrl + " (built in)";
  }
});

updateUrlInput.addEventListener("change", (e) => {
  chrome.storage.sync.set({ updateUrl: e.target.value.trim() });
});

function renderUpdateState() {
  chrome.storage.local.get(["updateCheck"], (data) => {
    const uc = data.updateCheck;
    if (!uc) {
      updateStateEl.textContent = "Not checked yet.";
      updateStateEl.style.color = "#6b7280";
      return;
    }
    if (uc.error) {
      updateStateEl.textContent = "Check failed: " + uc.error;
      updateStateEl.style.color = "#dc2626";
      return;
    }
    const when = new Date(uc.checkedAt).toLocaleString();
    if (uc.isNewer) {
      updateStateEl.innerHTML =
        `New version available: <strong>${uc.latestVersion}</strong> (checked ${when})` +
        (uc.notes ? `<br>${uc.notes}` : "") +
        (uc.downloadUrl ? `<br><a href="${uc.downloadUrl}" target="_blank" rel="noopener">Download manually</a>` : "");
      updateStateEl.style.color = "#dc2626";
    } else {
      updateStateEl.textContent = `Up to date (latest known: ${uc.latestVersion || "?"}, checked ${when}).`;
      updateStateEl.style.color = "#16a34a";
    }
  });
}
renderUpdateState();

document.getElementById("checkUpdateBtn").addEventListener("click", () => {
  updateStateEl.textContent = "Checking…";
  updateStateEl.style.color = "#6b7280";
  chrome.runtime.sendMessage({ cmd: "checkForUpdateNow" }, () => {
    renderUpdateState();
    chrome.action.setBadgeText({ text: "" }); // clear badge once user has seen the About tab
  });
});
