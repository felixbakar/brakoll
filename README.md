# Bra koll

Bills and personal finance in the phone: what is paid, what is left, and how long the money lasts. A static PWA for GitHub Pages, with a Swedish user interface.

**Site:** https://felixbakar.github.io/brakoll/

## Privacy

- All data is stored in IndexedDB on the user's own device. There is no server, no account and no analytics.
- The Content-Security-Policy in `public/index.html` only allows requests to the app's own files, and the browser tests fail if anything else is requested.
- Never commit backups, bank files or screenshots with real numbers. `.gitignore` blocks the common names.

## Rules for the project

1. GitHub Pages is the only hosting. No backend, ever.
2. A release must never delete or rewrite user data. The database version in `src/data/db.ts` may only add stores, and every record is read through `src/core/validate.ts`, which fills in defaults and keeps unknown fields.
3. Nothing is published unless types, unit tests and browser tests (Chromium and WebKit) pass.
4. Code, comments, docs and commit messages are in English. Text the user sees is in Swedish.
5. Every release gets an entry at the top of `CHANGELOG.md` and a new version in `package.json`.

## Layout

| Path | What it is |
| --- | --- |
| `src/core/` | Pure logic without DOM: money, dates, bank days, bills, forecast, loans, imports, backup |
| `src/data/` | IndexedDB, state with undo, actions, example data |
| `src/ui/` | React screens, charts and shared parts |
| `src/styles.css` | All styling, light and dark tokens at the top |
| `src/sw.js` | Service worker, filled in by the build |
| `build.mjs` | Build to `dist/` with esbuild. All paths are relative |
| `tests/unit/` | `node --test` on `src/core/` |
| `tests/e2e/` | Playwright against the built site, served like GitHub Pages |

## Commands

```sh
npm ci
npm run build       # dist/
npm run types
npm run test:unit
npm run test:e2e    # needs a build; BROWSER=webkit for Safari's engine
npm test            # everything
```

## How a bill is stored

A bill has one or more *terms*: a start date, a rhythm and a price. Due dates are calculated, not stored. When the user handles one, a record with the id `billId|date` is saved with the amount frozen, so a later price change closes the old term and starts a new one without touching history.
