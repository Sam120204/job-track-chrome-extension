# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Job Track is a Manifest V3 Chrome extension that pops up on job pages and records applications. It is plain JavaScript with no dependencies, bundler or linter; Chrome loads the repository root directly.

## Commands

```bash
npm test                 # everything
npm run test:unit        # pure logic and Sheets sync, fast
npm run test:e2e         # real extension in Chromium against fixture pages (e2e.test.js: job sites, ui.test.js: popup and tracker)
node --test --test-name-pattern="LinkedIn" test/e2e.test.js   # tests matching a name
npm run screenshots      # redraw docs/screenshots (README) and docs/store (Chrome Web Store); run after UI changes
npm run package          # ZIP the last commit for the Chrome Web Store
```

The e2e tests need `playwright` with its Chromium. It is preinstalled in Claude Code cloud sessions and deliberately not in `package.json`; elsewhere run `npm install --no-save playwright && npx playwright install chromium`.

To try it by hand: `chrome://extensions` → Developer mode → Load unpacked → repository root. After changing `background.js` or `content.js`, reload the extension and then the job page.

## Architecture

Data flows one way: **page → `src/lib/extract.js` → `src/content.js` → message → `src/background.js` → `chrome.storage`**. The popup and dashboard read storage directly but write only through messages.

- `src/background.js` is the only writer of `jobs`. Its handlers run through a serial queue so read-modify-write cannot interleave. Add a new write as a handler there.
- `src/lib/jobs.js` holds the pure record logic (record, edit, merge, CSV, backup), imported by the service worker, UI pages and unit tests.
- `src/lib/extract.js` is a classic script exposing `globalThis.JobExtract`, because content scripts cannot use static imports. The popup also injects it on demand (via `activeTab`), and the service worker imports it for `identify()`.

### Job identity

`identify(url)` produces `key`, the dedupe key. It must be the same on a job's listing, form and confirmation URLs. `specific: true` means the URL itself names one job; otherwise the key is just the cleaned URL, without form steps such as `/apply`.

Changing how a site is keyed orphans jobs stored under the old key. `rekey()` in `background.js` upgrades plain-URL keys on install and restore; other changes need their own migration.

### Recognising a job page

The content script runs on every https page, so `extract()` must stay cheap and return null on anything that is not one job. In order: JSON-LD, `SELECTORS`, then `looksLikeJob()` (a title, one to three Apply buttons or a resume form, and typical posting phrases). Hosts that companies embed in iframes are in the manifest's `all_frames` group; `seen` shows one card when a page and its iframe both find the job.

### Consent

Chrome Web Store policy requires disclosure and consent inside the extension before any page is read. `welcome.html` asks, `consent` in local storage records it, and `content.js` and the popup do nothing without it. If the extension starts to read, keep or send anything new, update together: the welcome page, `docs/privacy.md` and `CHROMEWEBSTORE.md` (which also justifies every manifest permission), and ask existing users again.

### Persistence

Jobs live in `chrome.storage.local`, tied to the extension ID, which for an unpacked extension comes from its folder path. Do not add a `key` to `manifest.json`: it would change the ID and leave existing users with an empty tracker.

### Detecting an application

A job is recorded as applied automatically in two cases: a known confirmation URL (`isConfirmationUrl`), or a click on a submit-like button followed by *new* confirmation text. The click alone is not enough (validation may fail), and neither is the text alone (LinkedIn shows "Application submitted" on jobs applied to earlier), hence the `intent.baseline` count.

Confirmation pages often no longer identify the job. The service worker therefore keeps per-tab context (`tab:<id>` in `chrome.storage.session`) with the last job seen and any pending submit click, and copies the job to tabs opened from that tab.

### In-page navigation

LinkedIn and Indeed change the URL before the new job's content arrives. `detect()` in `content.js` waits until two consecutive reads match and the description differs from the previous job's, so fields from two jobs are not mixed. For the same reason `extract()` prefers CSS selectors over JSON-LD on those two sites, and JSON-LD first everywhere else.

### Records

- `record()` only fills blanks and moves `saved` → `applied`; it must never overwrite user edits or later statuses.
- `appliedAt` and `followUpAt` are local calendar days (`YYYY-MM-DD`); `savedAt`, `updatedAt` and `history[].at` are ISO timestamps.
- Page and backup content is untrusted: render with `textContent`, pass links through `safeUrl()`, and keep the formula guard in `toCsv()`.

### Google Sheets sync

`src/lib/sheets.js` holds the format and the calls; `background.js` decides when to run them. Setup and user-facing behaviour are in `docs/google-sheets.md`.

- Chrome storage is the truth and the sheet a copy. It is read back only on connecting.
- Each sync compares the sheet's ID, Key and Updated columns with the jobs and sends only the difference, so it can be repeated or interrupted safely. Rows it does not know are kept; `sheets.deleted` lists the ones to remove.
- Calls to Google stay out of the serial queue, so a slow network never delays tracking a job.
- Sync is automatic, a few seconds after a change (`syncSoon()`). The `sheets` alarm is the fallback and repeats hourly until a sync succeeds. Do not add sync buttons: the only one is **Sign in again**, when Google requires it.
- Changing `COLUMNS` breaks sheets that already exist, because sync refuses headings it does not recognise. It would need a migration.
- `test/google.js` imitates Google. Real sign-in is not covered by tests.

### UI

- Skills in `.claude/skills/` guide this work: `chrome-extensions` (extension APIs, store publishing), `baseline-ui` and `fixing-accessibility`. They are third-party copies, so do not edit them. `baseline-ui` assumes Tailwind and React; here, follow its design rules with plain CSS and native elements (`dialog`, `popover`, `select`) instead of adding those libraries.
- Colours are Tailwind's zinc/emerald/amber/red values, as `light-dark()` variables in `src/ui/ui.css`. Emerald is the only accent. No animation or gradients.
- Keep it simple: no boxed form fields. Short fields are `.props` rows, a choice out of a few is `.choices`, and anything rarely used is a `.link` button or inside `details`.
- The card in `content.js` lives in a shadow root and cannot load `ui.css` or import `src/ui/common.js`, so it repeats the colours it needs and the four-step progress bar. Change both together. Build its DOM node by node: job sites may enforce Trusted Types, which rejects `innerHTML`.
- The dashboard's open job is the URL hash (`dashboard.html#<job id>`), which is how the card and popup link to a job.

### Adding a job site

Most sites need nothing. If one job has different URLs for its posting and form, add it to `PATTERNS` (or a branch in `identify()`). Add `SELECTORS` if it is misread, and its host to both `exclude_matches` and the `all_frames` group in `manifest.json` if companies embed it in iframes. Then add URLs to the key test in `test/unit.test.js`. Test fixtures are hand-written approximations, so passing e2e tests do not prove the selectors match the live site.
