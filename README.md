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

## Update checking

Chrome won't silently auto-install an unpacked extension the way Sparkle
does for a macOS app — there's no equivalent without publishing to the
Chrome Web Store or enrolling the device in Google Admin. What this
extension *can* do: periodically check a `version.json` file you host, and
tell you (badge on the icon + banner on the **About** tab) when a newer
build exists. You still download and reload it yourself.

1. Host a `version.json` somewhere public, e.g. in this repo on GitHub and
   read via the raw URL:

   ```json
   {
     "version": "1.2.0",
     "downloadUrl": "https://github.com/you/remote-button-mapper/releases/download/v1.2.0/remote-button-mapper.zip",
     "notes": "Fixed ADPCM nibble order; added Settings tabs."
   }
   ```

2. In **Settings → About**, paste the raw URL (e.g.
   `https://raw.githubusercontent.com/you/remote-button-mapper/main/version.json`)
   into "Update check URL".
3. The extension checks every 6 hours automatically, plus whenever you
   click "Check now". When `version` in that file is newer than the
   extension's own `manifest.json` version, you'll see a red badge and a
   download link.
4. Bump `"version"` in both `manifest.json` and your hosted `version.json`
   together on every release you want people to be notified about.
