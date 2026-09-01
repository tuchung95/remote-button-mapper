# Remote Button Mapper (Chrome Extension)

Maps Bluetooth HID remote button presses (single / double-click / long-press)
to browser actions on ChromeOS / Chromebox.

## Install (unpacked, for testing on your own Chromebox)

1. Unzip this folder somewhere on the device.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top-right toggle). Note: this is the Chrome
   *extensions* developer mode, not ChromeOS Developer Mode — it does not
   affect OS-level security or boot warnings.
4. Click **Load unpacked** and select this folder.
5. Click the extension icon → **Settings** to open the mapping page (Connection / Buttons / Voice / About tabs).

## Configure

1. On the settings page, click **Learn** next to a button row, then press the
   physical button on your remote. The extension detects which key it sends
   and fills it in automatically.
2. Choose what single-click / double-click / long-press should do for that
   button (scroll, go back, play/pause media, open a URL, click a CSS
   selector, etc.).
3. Click **Save**.

Use the popup (click the extension icon) to see the last key detected —
handy for figuring out what a given remote button actually sends.

## Known limits

- Works while a browser tab/app has focus — it maps keys at the page level,
  not system-wide.
- Cannot power off or reboot the Chromebox unless the device is enrolled and
  running as a managed ChromeOS kiosk (the "Restart Device" action only
  works in that mode).
- If a mapped key is also used natively by a page (e.g. video player
  shortcuts), the extension's mapping takes priority since it calls
  `preventDefault()` on mapped keys.

## Voice search (mic button)

The mic button doesn't send a key code — it streams audio over a separate
Bluetooth GATT service called **ATVV** (Android TV Voice), the same protocol
used by most TV remotes with a microphone. Open the popup → **Settings** →
**Connection** tab to pair it, then the **Voice** tab to use it:

1. **Connect** — pairs a Web Bluetooth GATT session with the remote's ATVV
   service (this works alongside the existing HID keyboard pairing; it's a
   separate channel).

   **The remote is paired but doesn't show up in the chooser.** Expected, and
   there are two separate reasons:

   - *The chooser lists everything.* The remote advertises itself as a
     keyboard, never as an ATVV device, so the list can't be filtered down to
     it — scroll the whole list and pick it by name. (Filtering by the voice
     service is what made the list look empty before.)
   - *The list is genuinely empty.* A BLE device that's already connected as a
     keyboard stops advertising, and the chooser only sees devices that are
     advertising. Put the remote back into pairing mode (hold Home + Back
     until it blinks) and click Connect again — it'll appear, even though
     ChromeOS already lists it as paired. You only do this once: the pick is
     remembered and later connects skip the chooser entirely. Use "Forget
     saved device" if you ever pick the wrong one.

   If the log then says the ATVV service isn't there, it lists which services
   the device does expose — that means you picked a different device, or this
   remote model doesn't speak ATVV at all.
2. **Debug log** — shows raw control/audio notifications. Press the mic
   button and confirm you see `AUDIO_START` / audio frames / `AUDIO_STOP`.
   The exact numeric codes in `voice.js` (`CTL` object) are a best guess from
   public docs — if your log shows different byte values for start/stop,
   update `CTL` to match.
3. **Verify decode** — download a WAV after a capture and play it. If it
   sounds like static or silence, try toggling "Predictor reset per frame"
   or adjusting the sample rate (16000 Hz is the common default for these
   remotes, but not guaranteed for every model).
4. **Speech-to-Text** — once the WAV sounds correct, set an STT endpoint
   (Google Cloud Speech-to-Text v1 REST by default) and either transcribe
   manually or enable auto-mode to transcribe + open a Google search after
   every mic release.

This part is a best-effort first build based on public protocol docs (FCC
filings, Nordic's `ble_atvv` reference) rather than testing against your
exact remote — steps 2–3 exist specifically so you can verify and tune it
against the real hardware.

## Publish for real deployment

For a production Chromebox, package and push this via the Google Admin
Console (Kiosk / managed extensions) instead of loading unpacked, so it
survives resets and updates automatically.

## Updates

The extension polls a `version.json` you host every 6 hours (plus whenever
you click "Check now"), badges the toolbar icon when a newer build exists,
and — if you let it — installs that build itself.

### Automatic install (no zip, no manual reload)

Chrome can't auto-install an unpacked extension the way the Web Store does,
but the Settings page can write to a folder you grant it. So:

1. Open **Settings → About → Automatic updates → "Choose extension folder…"**
   and pick the folder this extension is loaded from. Chrome asks once for
   write access; the page refuses any folder whose `manifest.json` isn't this
   extension.
2. Leave "Install new versions automatically" ticked.
3. From then on, whenever a newer version is announced and you open the
   Settings page, it downloads the new files, overwrites them in that folder,
   and reloads the extension. The About tab then says which version it
   installed.

The install is all-or-nothing on the download side: every file is fetched
into memory first, and the new `manifest.json` must declare the same version
`version.json` claimed, or nothing is written. `baseUrl` must be https.

If Chrome forgets the write grant after a browser restart, the About tab says
so — click "Install update now" once to re-grant (permission prompts need a
click, so this can't happen silently in the background).

### Hosting version.json

```json
{
  "version": "1.2.0",
  "baseUrl": "https://raw.githubusercontent.com/you/repo/v1.2.0",
  "files": ["manifest.json", "background.js", "content.js", "..."],
  "removedFiles": [],
  "downloadUrl": "https://github.com/you/repo/releases/download/v1.2.0/remote-button-mapper.zip",
  "notes": "What changed"
}
```

- `baseUrl` + `files` are what make automatic install possible — each name is
  fetched as `baseUrl/name`. Point `baseUrl` at a **tag**, not `main`, so a
  half-pushed branch can't be installed. List every file the extension needs;
  anything missing from the list just keeps its old copy on disk. Put files
  deleted in this release into `removedFiles`.
- Without `baseUrl`/`files` you still get the badge and the "Download
  manually" link, and you unzip and reload yourself.
- Paste the raw URL into **Settings → About → Update source**, or set
  `DEFAULT_UPDATE_URL` at the top of `background.js` before you ship — then
  there's nothing to paste at all.
- Bump `"version"` in both `manifest.json` and `version.json` on every
  release, and update `baseUrl` to the new tag.
