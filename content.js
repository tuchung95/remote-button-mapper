(function () {
  let bindings = [];
  let timing = DEFAULT_TIMING;
  let enabled = true;
  const byKey = new Map();

  function rebuildIndex() {
    byKey.clear();
    for (const b of bindings) byKey.set(b.key, b);
  }

  chrome.storage.sync.get(["bindings", "timing", "enabled"], (data) => {
    bindings = data.bindings && data.bindings.length ? data.bindings : defaultBindings();
    timing = data.timing || DEFAULT_TIMING;
    enabled = data.enabled !== false;
    rebuildIndex();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.bindings) bindings = changes.bindings.newValue || [];
    if (changes.timing) timing = changes.timing.newValue || DEFAULT_TIMING;
    if (changes.enabled) enabled = changes.enabled.newValue !== false;
    rebuildIndex();
  });

  // ---- Action execution -------------------------------------------------
  function findMedia() {
    return Array.from(document.querySelectorAll("video, audio"));
  }

  function runLocalAction(type, param) {
    switch (type) {
      case "goBack": history.back(); break;
      case "goForward": history.forward(); break;
      case "refresh": location.reload(); break;
      case "scrollUp": window.scrollBy({ top: -400, behavior: "smooth" }); break;
      case "scrollDown": window.scrollBy({ top: 400, behavior: "smooth" }); break;
      case "scrollTop": window.scrollTo({ top: 0, behavior: "smooth" }); break;
      case "scrollBottom": window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }); break;
      case "playPause": {
        const media = findMedia();
        if (media.length) media.forEach((m) => (m.paused ? m.play() : m.pause()));
        break;
      }
      case "mute": {
        const media = findMedia();
        media.forEach((m) => (m.muted = !m.muted));
        break;
      }
      case "volumeUp": findMedia().forEach((m) => (m.volume = Math.min(1, m.volume + 0.1))); break;
      case "volumeDown": findMedia().forEach((m) => (m.volume = Math.max(0, m.volume - 0.1))); break;
      case "fullscreen": {
        if (document.fullscreenElement) {
          document.exitFullscreen();
        } else {
          const target = document.querySelector("video") || document.documentElement;
          target.requestFullscreen().catch(() => {});
        }
        break;
      }
      case "clickSelector": {
        if (param) {
          const el = document.querySelector(param);
          if (el) el.click();
        }
        break;
      }
      case "pressKey": {
        if (param) {
          const ev = new KeyboardEvent("keydown", { key: param, bubbles: true, cancelable: true });
          (document.activeElement || document).dispatchEvent(ev);
        }
        break;
      }
      default: break;
    }
  }

  function runAction(action) {
    if (!action || action.type === "none") return;
    const meta = ACTIONS_META.find((a) => a.id === action.type);
    if (meta && meta.background) {
      chrome.runtime.sendMessage({ cmd: "execute", type: action.type, param: action.param || "" });
    } else {
      runLocalAction(action.type, action.param || "");
    }
  }

  // ---- Press detection (single / double / long) -------------------------
  const state = new Map(); // key -> { downAt, longTimer, longFired, clickTimer, pendingClicks }

  function onKeyDown(e) {
    if (!e.repeat) chrome.storage.local.set({ lastKey: e.key });
    if (!enabled) return;
    const binding = byKey.get(e.key);
    if (!binding) return; // not a mapped remote key, let it behave normally

    e.preventDefault();
    if (e.repeat) return; // ignore OS auto-repeat while held

    const s = { downAt: Date.now(), longFired: false };
    state.set(e.key, s);

    s.longTimer = setTimeout(() => {
      s.longFired = true;
      runAction(binding.long);
    }, timing.longPressMs || DEFAULT_TIMING.longPressMs);
  }

  function onKeyUp(e) {
    if (!enabled) return;
    const binding = byKey.get(e.key);
    if (!binding) return;
    const s = state.get(e.key);
    if (!s) return;

    clearTimeout(s.longTimer);
    if (s.longFired) {
      state.delete(e.key);
      return; // long-press already handled on the down side
    }

    s.pendingClicks = (s.pendingClicks || 0) + 1;
    clearTimeout(s.clickTimer);
    s.clickTimer = setTimeout(() => {
      if (s.pendingClicks >= 2) {
        runAction(binding.double);
      } else {
        runAction(binding.single);
      }
      state.delete(e.key);
    }, timing.doubleClickMs || DEFAULT_TIMING.doubleClickMs);
    state.set(e.key, s);
  }

  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp, true);

  // Used by voice.js to insert a transcribed search query into whatever
  // input/textarea/contenteditable currently has focus on this page.
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.cmd !== "insertText") return;
    const el = document.activeElement;
    if (!el) return sendResponse({ inserted: false });

    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      el.value = el.value.slice(0, start) + msg.text + el.value.slice(end);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return sendResponse({ inserted: true });
    }
    if (el.isContentEditable) {
      document.execCommand("insertText", false, msg.text);
      return sendResponse({ inserted: true });
    }
    sendResponse({ inserted: false });
  });
})();
