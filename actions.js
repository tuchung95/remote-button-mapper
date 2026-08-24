// Shared metadata describing every action a button press can trigger.
// `background: true` means the action needs the background service worker
// (tabs/runtime APIs). Everything else runs directly in the page (content script).
const ACTIONS_META = [
  { id: "none", label: "Not Set" },
  { id: "goBack", label: "Go Back" },
  { id: "goForward", label: "Go Forward" },
  { id: "refresh", label: "Refresh Page" },
  { id: "scrollUp", label: "Scroll Up" },
  { id: "scrollDown", label: "Scroll Down" },
  { id: "scrollTop", label: "Scroll to Top" },
  { id: "scrollBottom", label: "Scroll to Bottom" },
  { id: "playPause", label: "Play / Pause Media" },
  { id: "mute", label: "Mute / Unmute" },
  { id: "volumeUp", label: "Volume Up" },
  { id: "volumeDown", label: "Volume Down" },
  { id: "fullscreen", label: "Toggle Fullscreen" },
  { id: "clickSelector", label: "Click Element (CSS selector)", needsParam: true, paramLabel: "CSS selector", placeholder: "#play-button" },
  { id: "pressKey", label: "Simulate Key (dispatch to page)", needsParam: true, paramLabel: "Key value", placeholder: "Enter, ArrowRight..." },
  { id: "openUrl", label: "Open URL (new tab)", needsParam: true, paramLabel: "URL", placeholder: "https://...", background: true },
  { id: "newTab", label: "New Blank Tab", background: true },
  { id: "closeTab", label: "Close Current Tab", background: true },
  { id: "kioskRestart", label: "Restart Device (Kiosk mode only)", background: true },
];

const DEFAULT_TIMING = { doubleClickMs: 300, longPressMs: 600 };

function defaultBindings() {
  return [
    { id: "k-up", key: "ArrowUp", label: "Up", single: { type: "scrollUp" }, double: { type: "none" }, long: { type: "none" } },
    { id: "k-down", key: "ArrowDown", label: "Down", single: { type: "scrollDown" }, double: { type: "none" }, long: { type: "none" } },
    { id: "k-left", key: "ArrowLeft", label: "Left", single: { type: "goBack" }, double: { type: "none" }, long: { type: "none" } },
    { id: "k-right", key: "ArrowRight", label: "Right", single: { type: "goForward" }, double: { type: "none" }, long: { type: "none" } },
    { id: "k-ok", key: "Enter", label: "OK / Center", single: { type: "playPause" }, double: { type: "fullscreen" }, long: { type: "none" } },
    { id: "k-back", key: "Escape", label: "Back", single: { type: "goBack" }, double: { type: "none" }, long: { type: "none" } },
    { id: "k-home", key: "Home", label: "Home", single: { type: "scrollTop" }, double: { type: "none" }, long: { type: "none" } },
    { id: "k-vup", key: "AudioVolumeUp", label: "Volume +", single: { type: "volumeUp" }, double: { type: "none" }, long: { type: "none" } },
    { id: "k-vdown", key: "AudioVolumeDown", label: "Volume -", single: { type: "volumeDown" }, double: { type: "none" }, long: { type: "none" } },
    { id: "k-mute", key: "AudioVolumeMute", label: "Mute", single: { type: "mute" }, double: { type: "none" }, long: { type: "none" } },
  ];
}
