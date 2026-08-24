let bindings = [];
let timing = { ...DEFAULT_TIMING };
let learningRowId = null;

const rowsEl = document.getElementById("rows");
const statusEl = document.getElementById("status");

function uid() {
  return "k-" + Math.random().toString(36).slice(2, 9);
}

function selectHtml(rowId, slot, current) {
  const options = ACTIONS_META.map(
    (a) => `<option value="${a.id}" ${a.id === current.type ? "selected" : ""}>${a.label}</option>`
  ).join("");
  const meta = ACTIONS_META.find((a) => a.id === current.type);
  const showParam = meta && meta.needsParam;
  return `
    <div class="slot" data-row="${rowId}" data-slot="${slot}">
      <label>${slot}</label>
      <select class="action-select">${options}</select>
      <input class="param" type="text" placeholder="${meta && meta.placeholder ? meta.placeholder : ""}"
        style="${showParam ? "" : "display:none"}" value="${current.param || ""}" />
    </div>`;
}

function rowHtml(b) {
  return `
    <div class="map-row" data-id="${b.id}">
      <div class="btn-meta">
        <input class="label" value="${b.label}" />
        <div class="key-pill">
          <code class="key-code">${b.key || "not set"}</code>
          <button class="learn-btn" data-id="${b.id}">Learn</button>
        </div>
      </div>
      ${selectHtml(b.id, "single", b.single)}
      ${selectHtml(b.id, "double", b.double)}
      ${selectHtml(b.id, "long", b.long)}
      <button class="remove-row" data-id="${b.id}" title="Remove">✕</button>
    </div>`;
}

function render() {
  rowsEl.innerHTML = bindings.map(rowHtml).join("");
}

function readRowFromDom(rowEl) {
  const id = rowEl.dataset.id;
  const label = rowEl.querySelector(".label").value.trim() || "Button";
  const key = rowEl.querySelector(".key-code").textContent.trim();
  const slots = {};
  rowEl.querySelectorAll(".slot").forEach((slotEl) => {
    const slot = slotEl.dataset.slot;
    const type = slotEl.querySelector(".action-select").value;
    const param = slotEl.querySelector(".param").value;
    slots[slot] = { type, param };
  });
  return { id, label, key, ...slots };
}

function syncBindingsFromDom() {
  bindings = Array.from(rowsEl.querySelectorAll(".map-row")).map(readRowFromDom);
}

// ---- events ---------------------------------------------------------
document.getElementById("addRow").addEventListener("click", () => {
  bindings.push({
    id: uid(),
    key: "",
    label: "New Button",
    single: { type: "none" },
    double: { type: "none" },
    long: { type: "none" },
  });
  render();
});

rowsEl.addEventListener("click", (e) => {
  if (e.target.classList.contains("remove-row")) {
    syncBindingsFromDom();
    bindings = bindings.filter((b) => b.id !== e.target.dataset.id);
    render();
  }
  if (e.target.classList.contains("learn-btn")) {
    syncBindingsFromDom();
    learningRowId = e.target.dataset.id;
    e.target.textContent = "Press a button…";
    e.target.classList.add("listening");
  }
});

rowsEl.addEventListener("change", (e) => {
  if (e.target.classList.contains("action-select")) {
    const slotEl = e.target.closest(".slot");
    const meta = ACTIONS_META.find((a) => a.id === e.target.value);
    const paramInput = slotEl.querySelector(".param");
    paramInput.style.display = meta && meta.needsParam ? "" : "none";
    if (meta && meta.placeholder) paramInput.placeholder = meta.placeholder;
  }
});

document.addEventListener("keydown", (e) => {
  if (!learningRowId) return;
  e.preventDefault();
  syncBindingsFromDom();
  const b = bindings.find((x) => x.id === learningRowId);
  if (b) b.key = e.key;
  learningRowId = null;
  render();
});

document.getElementById("save").addEventListener("click", saveAll);

function saveAll() {
  syncBindingsFromDom();
  timing.doubleClickMs = parseInt(document.getElementById("doubleClickMs").value, 10) || DEFAULT_TIMING.doubleClickMs;
  timing.longPressMs = parseInt(document.getElementById("longPressMs").value, 10) || DEFAULT_TIMING.longPressMs;
  const enabled = document.getElementById("enabledToggle").checked;

  chrome.storage.sync.set({ bindings, timing, enabled }, () => {
    statusEl.textContent = "Saved ✓";
    setTimeout(() => (statusEl.textContent = ""), 1800);
  });
}

// ---- load -------------------------------------------------------------
chrome.storage.sync.get(["bindings", "timing", "enabled"], (data) => {
  bindings = data.bindings && data.bindings.length ? data.bindings : defaultBindings();
  timing = data.timing || { ...DEFAULT_TIMING };
  document.getElementById("doubleClickMs").value = timing.doubleClickMs;
  document.getElementById("longPressMs").value = timing.longPressMs;
  document.getElementById("enabledToggle").checked = data.enabled !== false;
  render();
});
