/*
 * Self-update for an unpacked (dev-loaded) extension.
 *
 * Chrome has no auto-install path for unpacked extensions, but an extension
 * page may hold a File System Access directory handle. So: the user points us
 * at the extension's own folder once, we fetch the new files listed in the
 * hosted version.json, overwrite them on disk, and call chrome.runtime.reload()
 * — which makes Chrome re-read the folder. Net effect is a real auto-update
 * with no zip, no chrome://extensions, no manual reload.
 *
 * Confirmed: showDirectoryPicker() + createWritable() work from an
 * options_page (own tab, not an embedded options_ui iframe), and reloading an
 * unpacked extension re-reads from disk.
 * Best-guess: whether the readwrite grant survives a browser restart depends on
 * Chrome's persisted-permission prompt, so every silent path re-queries the
 * permission and falls back to the button (which has a user gesture).
 */

const DB_NAME = "rbm-updater";
const STORE = "handles";
const HANDLE_KEY = "extensionDir";

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const folderStateEl = document.getElementById("updFolderState");
const installStateEl = document.getElementById("updInstallState");
const installBtn = document.getElementById("updInstallBtn");
const folderBtn = document.getElementById("updFolderBtn");
const autoToggle = document.getElementById("updAutoToggle");

function setState(el, text, color) {
  el.textContent = text;
  el.style.color = color || "#6b7280";
}

// interactive:true must be called from a user gesture, or Chrome rejects it.
async function hasPermission(handle, interactive) {
  const opts = { mode: "readwrite" };
  if ((await handle.queryPermission(opts)) === "granted") return true;
  if (!interactive) return false;
  return (await handle.requestPermission(opts)) === "granted";
}

async function getUsableHandle(interactive) {
  const handle = await idbGet(HANDLE_KEY);
  if (!handle) return null;
  return (await hasPermission(handle, interactive)) ? handle : null;
}

async function renderFolderState() {
  const handle = await idbGet(HANDLE_KEY);
  if (!handle) {
    setState(folderStateEl, "No folder selected — auto-install is off until you pick one.");
    return;
  }
  const granted = await hasPermission(handle, false);
  setState(
    folderStateEl,
    granted
      ? `Folder: ${handle.name} (write access granted)`
      : `Folder: ${handle.name} — access needs re-granting; click "Install update now" once.`,
    granted ? "#16a34a" : "#b45309"
  );
}

folderBtn.addEventListener("click", async () => {
  let handle;
  try {
    handle = await showDirectoryPicker({ id: "rbm-extension-dir", mode: "readwrite" });
  } catch (err) {
    if (err.name !== "AbortError") setState(folderStateEl, "Could not open folder: " + err.message, "#dc2626");
    return;
  }
  // Guard against pointing at the wrong folder — a bad pick would scatter files
  // somewhere random and still report success.
  try {
    const file = await (await handle.getFileHandle("manifest.json")).getFile();
    const mf = JSON.parse(await file.text());
    if (mf.name !== chrome.runtime.getManifest().name) {
      setState(folderStateEl, `That folder holds a different extension (${mf.name}).`, "#dc2626");
      return;
    }
  } catch (err) {
    setState(folderStateEl, "That folder has no readable manifest.json — pick the extension's own folder.", "#dc2626");
    return;
  }
  await idbSet(HANDLE_KEY, handle);
  await renderFolderState();
});

chrome.storage.sync.get(["autoUpdate"], (data) => {
  autoToggle.checked = data.autoUpdate !== false; // default on
});
autoToggle.addEventListener("change", (e) => {
  chrome.storage.sync.set({ autoUpdate: e.target.checked });
});

function joinUrl(base, name) {
  return base.replace(/\/+$/, "") + "/" + name.replace(/^\/+/, "");
}

// Fetch everything into memory first, then write — a half-written extension
// folder is worse than a failed update.
async function downloadAll(baseUrl, files) {
  const blobs = new Map();
  for (const name of files) {
    if (name.includes("..") || name.startsWith("/")) throw new Error(`Unsafe file path in version.json: ${name}`);
    const res = await fetch(joinUrl(baseUrl, name), { cache: "no-store" });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    blobs.set(name, await res.arrayBuffer());
  }
  return blobs;
}

async function writeFile(dirHandle, name, buffer) {
  const parts = name.split("/");
  let dir = dirHandle;
  for (const part of parts.slice(0, -1)) {
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(buffer);
  await writable.close();
}

async function installUpdate(interactive) {
  const { updateCheck } = await chrome.storage.local.get(["updateCheck"]);
  if (!updateCheck || !updateCheck.isNewer) {
    if (interactive) setState(installStateEl, "Nothing to install — you're on the latest known version.", "#16a34a");
    return false;
  }
  const { baseUrl, files, removedFiles, latestVersion } = updateCheck;
  if (!baseUrl || !Array.isArray(files) || !files.length) {
    setState(installStateEl, 'This release has no "baseUrl"/"files" in version.json — use the download link below instead.', "#b45309");
    return false;
  }
  if (!/^https:\/\//i.test(baseUrl)) {
    setState(installStateEl, "Refusing to install: baseUrl must be https.", "#dc2626");
    return false;
  }

  const dirHandle = await getUsableHandle(interactive);
  if (!dirHandle) {
    setState(installStateEl, interactive ? "No write access to the extension folder — pick it above first." : "Update ready — click \"Install update now\".", "#b45309");
    return false;
  }

  setState(installStateEl, `Downloading ${files.length} files for ${latestVersion}…`);
  let blobs;
  try {
    blobs = await downloadAll(baseUrl, files);
  } catch (err) {
    setState(installStateEl, "Download failed, nothing was changed: " + err.message, "#dc2626");
    return false;
  }

  // The manifest is the one file whose contents we can verify against what the
  // update claimed to be, so check it before overwriting anything.
  if (blobs.has("manifest.json")) {
    try {
      const mf = JSON.parse(new TextDecoder().decode(blobs.get("manifest.json")));
      if (mf.version !== latestVersion) {
        setState(installStateEl, `Aborted: downloaded manifest says ${mf.version}, version.json says ${latestVersion}.`, "#dc2626");
        return false;
      }
    } catch (err) {
      setState(installStateEl, "Aborted: downloaded manifest.json is not valid JSON.", "#dc2626");
      return false;
    }
  }

  setState(installStateEl, "Writing files…");
  try {
    for (const [name, buffer] of blobs) await writeFile(dirHandle, name, buffer);
    for (const name of removedFiles || []) {
      try {
        await dirHandle.removeEntry(name);
      } catch (err) {
        /* already gone — not a failure */
      }
    }
  } catch (err) {
    setState(installStateEl, "Write failed midway — reload the extension manually and re-run the update: " + err.message, "#dc2626");
    return false;
  }

  await chrome.storage.local.set({
    lastInstall: { version: latestVersion, at: Date.now(), from: chrome.runtime.getManifest().version },
  });
  setState(installStateEl, `Installed ${latestVersion}. Reloading the extension…`, "#16a34a");
  chrome.action.setBadgeText({ text: "" });
  setTimeout(() => chrome.runtime.reload(), 600);
  return true;
}

installBtn.addEventListener("click", () => installUpdate(true));

// Report the previous run's result, since reload() closed the tab that did it.
chrome.storage.local.get(["lastInstall"], (data) => {
  const li = data.lastInstall;
  if (li && li.version === chrome.runtime.getManifest().version) {
    setState(installStateEl, `Updated to ${li.version} on ${new Date(li.at).toLocaleString()}.`, "#16a34a");
  }
});

async function autoInstallIfPossible() {
  const { autoUpdate } = await chrome.storage.sync.get(["autoUpdate"]);
  if (autoUpdate === false) return;
  const { updateCheck } = await chrome.storage.local.get(["updateCheck"]);
  if (!updateCheck || !updateCheck.isNewer) return;
  await installUpdate(false);
}

renderFolderState();
// The service worker's alarm can only badge the icon; the actual install needs
// this page, so run it whenever the settings page is open.
chrome.runtime.sendMessage({ cmd: "checkForUpdateNow" }, () => autoInstallIfPossible());
