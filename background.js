// Set this once to your hosted raw version.json and nobody has to paste a URL
// into Settings — leave "" to fall back to whatever the user typed there.
const DEFAULT_UPDATE_URL = "https://raw.githubusercontent.com/tuchung95/remote-button-mapper/main/version.json";

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.storage.sync.get(["bindings"], (data) => {
      if (!data.bindings) {
        // Seed defaults on first install. defaultBindings() lives in actions.js,
        // so we inline the same shape here to avoid importing in a service worker.
        chrome.storage.sync.set({ enabled: true });
      }
    });
  }
  chrome.alarms.create("checkForUpdate", { periodInMinutes: 360, delayInMinutes: 1 });
  checkForUpdate();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create("checkForUpdate", { periodInMinutes: 360, delayInMinutes: 1 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "checkForUpdate") checkForUpdate();
});

// Compare two "x.y.z" version strings. Returns true if `remote` is newer than `local`.
function isNewerVersion(remote, local) {
  const r = String(remote).split(".").map((n) => parseInt(n, 10) || 0);
  const l = String(local).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(r.length, l.length); i++) {
    const a = r[i] || 0;
    const b = l[i] || 0;
    if (a > b) return true;
    if (a < b) return false;
  }
  return false;
}

async function checkForUpdate() {
  const stored = await chrome.storage.sync.get(["updateUrl"]);
  const updateUrl = stored.updateUrl || DEFAULT_UPDATE_URL;
  if (!updateUrl) return;

  try {
    const res = await fetch(updateUrl, { cache: "no-store" });
    const data = await res.json();
    const currentVersion = chrome.runtime.getManifest().version;
    const isNewer = data.version && isNewerVersion(data.version, currentVersion);

    await chrome.storage.local.set({
      updateCheck: {
        latestVersion: data.version || null,
        downloadUrl: data.downloadUrl || null,
        // Consumed by selfupdate.js to overwrite the extension folder in place.
        baseUrl: data.baseUrl || null,
        files: Array.isArray(data.files) ? data.files : null,
        removedFiles: Array.isArray(data.removedFiles) ? data.removedFiles : [],
        notes: data.notes || "",
        checkedAt: Date.now(),
        isNewer,
        error: null,
      },
    });

    chrome.action.setBadgeText({ text: isNewer ? "!" : "" });
    chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
  } catch (err) {
    await chrome.storage.local.set({
      updateCheck: { error: err.message, checkedAt: Date.now() },
    });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.cmd === "getUpdateUrl") {
    chrome.storage.sync.get(["updateUrl"]).then((d) =>
      sendResponse({ updateUrl: d.updateUrl || "", effectiveUrl: d.updateUrl || DEFAULT_UPDATE_URL })
    );
    return true;
  }

  if (msg.cmd === "checkForUpdateNow") {
    checkForUpdate().then(() => sendResponse({ ok: true }));
    return true; // keep the message channel open for the async response
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.cmd !== "execute") return;
  const tabId = sender.tab && sender.tab.id;

  switch (msg.type) {
    case "openUrl":
      if (msg.param) chrome.tabs.create({ url: msg.param });
      break;
    case "newTab":
      chrome.tabs.create({});
      break;
    case "closeTab":
      if (tabId != null) chrome.tabs.remove(tabId);
      break;
    case "kioskRestart":
      // Only succeeds when the extension is running as a ChromeOS kiosk app.
      try {
        chrome.runtime.restart();
      } catch (err) {
        console.warn("Restart is only available in ChromeOS kiosk mode:", err);
      }
      break;
    default:
      break;
  }
  sendResponse({ ok: true });
});
