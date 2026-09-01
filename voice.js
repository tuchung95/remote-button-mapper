// --- ATVV protocol constants (public spec, see FCC filings / Nordic ble_atvv docs) ---
const ATVV_SERVICE = "ab5e0001-5a21-4f05-bc7d-af01f617b664";
const ATVV_CHAR_TX = "ab5e0002-5a21-4f05-bc7d-af01f617b664";  // write: commands to remote
const ATVV_CHAR_RX = "ab5e0003-5a21-4f05-bc7d-af01f617b664";  // notify: audio frames
const ATVV_CHAR_CTL = "ab5e0004-5a21-4f05-bc7d-af01f617b664"; // notify: control/events

// Control message type IDs (from the public ble_atvv reference).
const CTL = {
  AUDIO_STOP: 0,
  AUDIO_START: 1,
  START_SEARCH: 2,
  AUDIO_SYNC: 3,
  GET_CAPS_RESP: 4,
  MIC_OPEN_ERROR: 5,
};
// NOTE: exact numeric values for CTL types are not published in full in the
// public docs we could find — treat these as a best guess and confirm against
// the live log below. Adjust CTL_LABELS / branches once you see real bytes.
const CTL_LABELS = Object.fromEntries(Object.entries(CTL).map(([k, v]) => [v, k]));

let device, server, txChar, rxChar, ctlChar;
let decoder = new ImaAdpcmDecoder();
let capturedFrames = [];
let capturing = false;

const logEl = document.getElementById("log");
const connStateEl = document.getElementById("connState");
const captureStateEl = document.getElementById("captureState");
const transcriptEl = document.getElementById("transcript");

function log(msg) {
  const t = new Date().toLocaleTimeString();
  logEl.textContent += `[${t}] ${msg}\n`;
  logEl.scrollTop = logEl.scrollHeight;
}

function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join(" ");
}

// --- Connect ---------------------------------------------------------
//
// Why this isn't a plain filtered requestDevice: the chooser only lists
// devices whose *advertisement* matches, and this remote advertises as an HID
// keyboard — the ATVV service is only visible after connecting. Filtering by
// ATVV_SERVICE therefore shows an empty chooser even when the remote is paired
// and sitting right there. So: chooser with acceptAllDevices, ATVV requested as
// an optional service, and the pick remembered so later connects skip the
// chooser entirely.
const DEVICE_KEY = "atvvDeviceId";

// Requested so their UUIDs are readable for diagnostics when ATVV is missing.
// Standard 16-bit services are confirmed assignments; fe95 is Xiaomi's vendor
// service — a guess that this remote family exposes it, harmless if absent.
const DIAGNOSTIC_SERVICES = [
  ATVV_SERVICE,
  0x1800, // Generic Access
  0x1801, // Generic Attribute
  0x180a, // Device Information
  0x180f, // Battery
  0x1812, // HID over GATT
  "0000fe95-0000-1000-8000-00805f9b34fb",
];

async function getSavedDevice() {
  // getDevices() returns devices already granted to this extension, so a paired
  // remote can be reconnected without it advertising. Needs Chrome 85+, and on
  // some builds chrome://flags/#enable-web-bluetooth-new-permissions-backend.
  if (!navigator.bluetooth || !navigator.bluetooth.getDevices) return null;
  const { [DEVICE_KEY]: savedId } = await chrome.storage.local.get([DEVICE_KEY]);
  if (!savedId) return null;
  try {
    const devices = await navigator.bluetooth.getDevices();
    return devices.find((d) => d.id === savedId) || null;
  } catch (err) {
    log("getDevices() unavailable: " + err.message);
    return null;
  }
}

async function chooseDevice() {
  log("Opening chooser (all Bluetooth devices — the remote does not advertise ATVV)…");
  const dev = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: DIAGNOSTIC_SERVICES,
  });
  await chrome.storage.local.set({ [DEVICE_KEY]: dev.id });
  log(`Remembered ${dev.name || dev.id} — next connect will skip the chooser.`);
  return dev;
}

async function attachToDevice(dev) {
  device = dev;
  log(`Connecting to: ${dev.name || dev.id}`);

  device.addEventListener("gattserverdisconnected", () => {
    connStateEl.textContent = "Disconnected";
    log("GATT disconnected.");
  });

  server = await device.gatt.connect();
  log("GATT connected. Looking for the ATVV service…");

  let service;
  try {
    service = await server.getPrimaryService(ATVV_SERVICE);
  } catch (err) {
    const found = await server.getPrimaryServices().catch(() => []);
    log(
      "No ATVV service on this device. Services visible to us: " +
        (found.map((s) => s.uuid).join(", ") || "none") +
        " (only the UUIDs listed in DIAGNOSTIC_SERVICES can be seen)."
    );
    throw new Error("ATVV service not found — is this the right device?");
  }

  txChar = await service.getCharacteristic(ATVV_CHAR_TX);
  rxChar = await service.getCharacteristic(ATVV_CHAR_RX);
  ctlChar = await service.getCharacteristic(ATVV_CHAR_CTL);

  await ctlChar.startNotifications();
  ctlChar.addEventListener("characteristicvaluechanged", onCtlNotify);

  await rxChar.startNotifications();
  rxChar.addEventListener("characteristicvaluechanged", onAudioNotify);

  connStateEl.textContent = `Connected to ${device.name || "remote"} — waiting for mic button…`;
  log("Subscribed to CTL and RX notifications. Try the capability request…");

  // Ask the remote for its capabilities (per spec, sent via TX).
  try {
    await txChar.writeValue(new Uint8Array([CTL.GET_CAPS_RESP])); // best-effort probe
    log("Sent capability probe on TX (adjust opcode if remote doesn't respond).");
  } catch (e) {
    log("Capability probe write failed (non-fatal): " + e.message);
  }
}

function explainConnectFailure(err) {
  if (err.name === "NotFoundError") {
    // Covers both "user closed the chooser" and "chooser was empty".
    log(
      "No device picked. If the list was empty: a remote that is already " +
        "connected as a keyboard stops advertising, so nothing shows up. Put it " +
        "back into pairing mode (usually hold Home + Back until it blinks) and " +
        "click Connect again — pick it here even though ChromeOS lists it as paired."
    );
    return "No device selected — see log";
  }
  if (err.name === "SecurityError") {
    log("Blocked by the browser — Web Bluetooth needs this page open as its own tab, opened by a click.");
    return "Blocked — see log";
  }
  if (err.name === "NetworkError") {
    log("Could not reach the remote. Wake it with a button press and retry; if ChromeOS just paired it, give it a few seconds.");
    return "Connection failed — see log";
  }
  return "Connection failed — see log";
}

document.getElementById("connectBtn").addEventListener("click", async () => {
  connStateEl.textContent = "Connecting…";
  try {
    if (!navigator.bluetooth) {
      log("This browser exposes no Web Bluetooth API.");
      connStateEl.textContent = "Web Bluetooth unavailable";
      return;
    }
    let dev = await getSavedDevice();
    if (dev) log("Reusing previously picked device — no chooser needed.");
    else dev = await chooseDevice();
    await attachToDevice(dev);
  } catch (err) {
    log("Connection error: " + err.message);
    connStateEl.textContent = explainConnectFailure(err);
  }
});

document.getElementById("forgetDeviceBtn").addEventListener("click", async () => {
  await chrome.storage.local.remove([DEVICE_KEY]);
  if (device && device.gatt.connected) device.gatt.disconnect();
  device = server = txChar = rxChar = ctlChar = null;
  connStateEl.textContent = "Not connected";
  log("Forgot the saved device — next connect opens the chooser.");
});

function onCtlNotify(event) {
  const bytes = new Uint8Array(event.target.value.buffer);
  const type = bytes[0];
  const label = CTL_LABELS[type] || `unknown(0x${type.toString(16)})`;
  log(`CTL notify: ${label} — raw: ${bytesToHex(bytes)}`);

  if (label === "AUDIO_START") startCapture();
  if (label === "AUDIO_STOP") stopCapture();
}

function onAudioNotify(event) {
  const bytes = new Uint8Array(event.target.value.buffer);
  if (!capturing) {
    // Some firmwares stream without a clean AUDIO_START CTL event —
    // auto-start capture on first audio frame as a fallback.
    startCapture();
  }
  const resetPerFrame = document.getElementById("resetPerFrame").checked;
  const pcm = smoothPcm(decoder.decodeBlock(bytes, resetPerFrame));
  capturedFrames.push(pcm);
  captureStateEl.textContent = `Capturing… ${capturedFrames.length} frames received`;
}

function startCapture() {
  capturing = true;
  capturedFrames = [];
  decoder.reset();
  log("Capture started.");
  captureStateEl.textContent = "Capturing…";
}

function stopCapture() {
  capturing = false;
  log(`Capture stopped. ${capturedFrames.length} frames total.`);
  captureStateEl.textContent = `Capture ready (${capturedFrames.length} frames). Download or transcribe.`;
  const autoMode = document.getElementById("autoMode").checked;
  if (autoMode && capturedFrames.length) transcribeAndSearch();
}

document.getElementById("clearLog").addEventListener("click", () => (logEl.textContent = ""));

// --- WAV download for manual verification -----------------------------
document.getElementById("downloadWav").addEventListener("click", () => {
  if (!capturedFrames.length) {
    log("No capture yet — hold the mic button on the remote first.");
    return;
  }
  const sampleRate = parseInt(document.getElementById("sampleRate").value, 10) || 16000;
  const blob = encodeWav(capturedFrames, sampleRate);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "remote-capture.wav";
  a.click();
  URL.revokeObjectURL(url);
});

// --- STT ---------------------------------------------------------------
chrome.storage.sync.get(["sttUrl"], (data) => {
  if (data.sttUrl) document.getElementById("sttUrl").value = data.sttUrl;
});
document.getElementById("sttUrl").addEventListener("change", (e) => {
  chrome.storage.sync.set({ sttUrl: e.target.value });
});

async function transcribeAndSearch() {
  const text = await transcribe();
  if (text) {
    transcriptEl.textContent = "Transcript: " + text;
    openSearch(text);
  }
}

async function transcribe() {
  const url = document.getElementById("sttUrl").value.trim();
  if (!url) {
    log("No STT endpoint configured — set one in section 4.");
    return null;
  }
  if (!capturedFrames.length) {
    log("No capture to transcribe yet.");
    return null;
  }
  const sampleRate = parseInt(document.getElementById("sampleRate").value, 10) || 16000;
  const blob = encodeWav(capturedFrames, sampleRate);
  const base64 = await blobToBase64(blob);

  // Default body shape assumes Google Cloud Speech-to-Text v1 REST API.
  // If you use a different STT provider, adjust this payload accordingly.
  const body = {
    config: { encoding: "LINEAR16", sampleRateHertz: sampleRate, languageCode: "vi-VN" },
    audio: { content: base64.split(",")[1] },
  };

  try {
    log("Sending capture to STT endpoint…");
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    log("STT response: " + JSON.stringify(json).slice(0, 400));
    const text = json.results?.[0]?.alternatives?.[0]?.transcript;
    if (!text) {
      log("No transcript in response — check payload shape for your STT provider.");
      return null;
    }
    return text;
  } catch (err) {
    log("STT request failed: " + err.message);
    return null;
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

document.getElementById("transcribeBtn").addEventListener("click", async () => {
  const text = await transcribe();
  if (text) transcriptEl.textContent = "Transcript: " + text;
});

// --- Insert into page / open search ------------------------------------
document.getElementById("insertBtn").addEventListener("click", async () => {
  const text = transcriptEl.textContent.replace(/^Transcript:\s*/, "");
  if (!text) return log("Nothing to insert yet — transcribe first.");
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return log("No active tab found.");
  chrome.tabs.sendMessage(tab.id, { cmd: "insertText", text }, (resp) => {
    if (chrome.runtime.lastError) log("Insert failed: " + chrome.runtime.lastError.message);
    else if (!resp || !resp.inserted) log("No focused editable field on that tab.");
    else log("Inserted into focused field.");
  });
});

document.getElementById("searchBtn").addEventListener("click", () => {
  const text = transcriptEl.textContent.replace(/^Transcript:\s*/, "");
  if (!text) return log("Nothing to search yet — transcribe first.");
  openSearch(text);
});

function openSearch(text) {
  const url = "https://www.google.com/search?q=" + encodeURIComponent(text);
  chrome.tabs.create({ url });
}
