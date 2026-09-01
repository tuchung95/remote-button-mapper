# Handoff notes for Claude Code

Context for picking this project back up in an agentic coding session —
read this first, then `README.md` for user-facing setup steps.

## What this is

A Chrome (ChromeOS/Chromebox) extension, Manifest V3, unpacked/dev-loaded
(not published to the Web Store). Two independent features:

1. **Button mapping** (`actions.js`, `content.js`, `background.js`,
   `settings.html#buttons`, `options.js`) — the remote pairs as a normal
   Bluetooth HID keyboard at the OS level. The content script listens for
   keydown/keyup on whichever page has focus, classifies single/double/long
   press per key, and runs a mapped action (scroll, go back, open URL, click
   a CSS selector, etc). Storage: `chrome.storage.sync` under `bindings` /
   `timing` / `enabled`.

2. **Voice search** (`adpcm.js`, `voice.js`, `settings.html#voice`) — the
   remote's mic button does NOT send a key code. It streams audio over a
   separate BLE GATT service (**ATVV** — Android TV Voice), accessed via the
   Web Bluetooth API from the extension's own settings page (not the
   content script — Web Bluetooth needs a user gesture from a privileged
   extension page). Audio frames are IMA/DVI ADPCM, decoded to PCM, WAV-
   encoded for manual verification, then optionally sent to a user-supplied
   STT REST endpoint and the transcript inserted into the page or opened as
   a Google search.

There's also an **update system** (`background.js` alarm + `update.js` +
`selfupdate.js` + `settings.html#about`) that polls a hosted `version.json`,
badges the extension icon, and can install the new build itself: the user
grants the Settings page write access to the extension's own folder once
(File System Access API, handle persisted in IndexedDB), then new files are
fetched from `baseUrl`/`files` in `version.json`, written over the folder,
and `chrome.runtime.reload()` makes Chrome re-read it. Installing needs a
page (not the service worker), so it happens when the Settings page is open,
or on the "Install update now" button.

## Files

| File | Role |
|---|---|
| `manifest.json` | MV3 manifest. `options_page` → `settings.html`. |
| `settings.html/css/js` | Single settings page, sidebar tabs (Connection / Buttons / Voice / About). `settings.js` just does tab switching; each tab's real logic lives in the file below. |
| `actions.js` | Shared `ACTIONS_META` (action id/label/param) + `defaultBindings()`. Loaded by both `content.js` and `options.js`. |
| `options.js` | Buttons-tab logic: render mapping rows, "Learn key" capture, save to storage. |
| `content.js` | Injected into every page. Press-timing state machine (single/double/long) + action execution (local DOM actions) + `insertText` message handler used by voice search. |
| `background.js` | Service worker. Handles `execute` messages for actions that need `chrome.tabs`/`chrome.runtime` (openUrl, newTab, closeTab, kioskRestart) and the update-check alarm. |
| `adpcm.js` | Standalone IMA ADPCM decoder + WAV encoder. Pure functions, no chrome APIs — could be unit tested standalone. |
| `voice.js` | Connection-tab + Voice-tab logic: Web Bluetooth ATVV connect, notification handlers, capture buffer, transcribe, insert/search. |
| `update.js` | About-tab logic: shows current version, update URL config, manual "Check now". |
| `selfupdate.js` | About-tab logic: extension-folder handle (IndexedDB), download-then-write installer, auto-install on page open. |
| `popup.html/js` | Toolbar popup: enable toggle, last-key debug readout, "Settings" button. |
| `version.json` | Sample file meant to be hosted (e.g. raw GitHub URL) for the update checker to poll; `baseUrl` + `files` drive the automatic install. **URLs inside it are still placeholders — need the real repo.** |

## Known unknowns / next steps (in priority order)

1. **CTL opcode values are a guess.** `voice.js` defines:
   ```js
   const CTL = { AUDIO_STOP: 0, AUDIO_START: 1, START_SEARCH: 2, AUDIO_SYNC: 3, GET_CAPS_RESP: 4, MIC_OPEN_ERROR: 5 };
   ```
   These names come from a public Nordic `ble_atvv` reference, but the
   actual numeric byte values were never confirmed against a real device.
   **The user has the physical remote** — next session should walk them
   through Settings → Connection → Connect, press the mic button, and read
   the raw hex bytes in the debug log to fix `CTL` to match reality.

2. **ADPCM decode was corrected once already** (high-nibble-first, not
   low-nibble-first) based on a public macOS reference implementation
   (`HD838A/remote-mic-app`, GPL-3.0) whose `TECHNICAL.md` documents the
   same ATVV UUIDs this project uses — good cross-validation. Frame
   accumulation may still need work: that reference notes audio data
   "accumulates according to a frame length declared by the remote" (from
   the capability/GET_CAPS response), which this implementation doesn't yet
   parse — it currently just decodes whatever bytes arrive in each BLE
   notification as an independent block. If captured WAVs still sound
   wrong after nibble-order was fixed, this is the next thing to check.

3. **`baseUrl`/`downloadUrl` in `version.json` are placeholders** — need the
   user's actual GitHub username/repo once they've pushed, and `baseUrl`
   should point at a release tag rather than `main`. `DEFAULT_UPDATE_URL` in
   `background.js` is likewise empty; setting it removes the last thing the
   user has to paste into Settings.
   **Untested against hardware:** the self-update write path has never run on
   the user's Chromebox — whether Chrome there persists the folder's readwrite
   grant across restarts (vs. re-prompting on the button) is unverified.

4. **No automated tests.** `adpcm.js` is pure and testable in isolation
   (Node, no DOM) if that's ever worth setting up.

## Useful reference material (found via web search, not vendored)

- ATVV protocol UUIDs and control-message semantics: FCC filings for
  various remotes (search "ATVV_SERVICE_UUID AB5E0001"), and Nordic's
  `ble_atvv` SDK docs.
- Two independent open-source macOS apps do the same integration for this
  exact remote family and were used to cross-check UUIDs/nibble-order:
  `godarrenw/mi_remote_control` (MIT) and `HD838A/remote-mic-app`
  (GPL-3.0). Neither was vendored/copied — used only to validate protocol
  constants already derived from public specs.

## How the user works

Conversational, Vietnamese, non-developer-by-trade (product designer) but
comfortable running shell commands when given exact copy-pasteable
snippets. Prefers being told plainly what's guessed vs. confirmed rather
than confident-sounding guesses. Has the physical Xiaomi Bluetooth Remote 2
and a Chromebox (personal device, not enrolled in any MDM, not in
ChromeOS Developer Mode) to test against.
