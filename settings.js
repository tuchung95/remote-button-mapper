document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("panel-" + btn.dataset.tab).classList.add("active");
    if (btn.dataset.tab === "about") chrome.action.setBadgeText({ text: "" });
  });
});

const tabSearch = document.getElementById("tabSearch");
if (tabSearch) {
  tabSearch.addEventListener("input", () => {
    const q = tabSearch.value.trim().toLowerCase();
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const label = btn.textContent.trim().toLowerCase();
      btn.style.display = !q || label.includes(q) ? "" : "none";
    });
  });
}

// Allow deep-linking from the popup, e.g. settings.html#voice
const initialTab = location.hash.replace("#", "");
if (initialTab) {
  const btn = document.querySelector(`.tab-btn[data-tab="${initialTab}"]`);
  if (btn) btn.click();
}
