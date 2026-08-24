# Project instructions for Claude Code

Read `HANDOFF.md` first — full context on architecture, what's confirmed vs.
guessed, and prioritized next steps. Read `README.md` for user-facing setup
instructions (what the person running this extension actually does).

## Quick facts

- Plain Manifest V3 Chrome extension, no build step, no bundler, no
  dependencies. Edit files directly; reload via `chrome://extensions`.
- Target platform: ChromeOS/Chromebox, unpacked/dev-loaded extension (not
  Web Store). Keep that constraint in mind — no APIs that require a
  published/managed extension.

## Validating changes

There's no test suite. After editing any `.js` file, at minimum check it
parses:

```bash
node -e "new Function(require('fs').readFileSync('FILE.js','utf8'))"
```

And any `.json` file:

```bash
python3 -c "import json; json.load(open('FILE.json'))"
```

## Conventions already in use — keep following them

- Vanilla JS, no framework, no build tooling. Don't introduce one unless
  asked.
- `actions.js` is the single source of truth for what a button-mapping
  action *is* (id/label/param) — both `content.js` (execution) and
  `options.js` (UI) read from `ACTIONS_META`. Add new actions there first.
- Settings UI is one page (`settings.html`) with sidebar tabs, not multiple
  `chrome_url_overrides`/options pages — see `settings.js` for the tab
  mechanism. New settings surfaces go here as a new tab, not a new page.
- Comments flag protocol values that are confirmed-from-a-primary-source
  vs. best-guess-pending-hardware-verification. Preserve that distinction
  when editing — don't silently upgrade a guess to "confirmed" without the
  user actually testing it against the physical remote.
