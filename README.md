# Glab

Engineering simulation lab: electrical circuits, digital systems, control systems, Arduino 3D and PLC ladder logic.
Hebrew and English, right-to-left and left-to-right, phone, tablet and desktop.

Live site: https://glabers.github.io/Glab/

## Branches

- `main` is the default branch and is what's deployed. It only changes through pull requests.
- Day-to-day work happens on `dev`. Open a pull request from `dev` into `main` to release.

## Setup

Requires [nvm for Windows](https://github.com/coreybutler/nvm-windows) (or nvm on macOS/Linux).

```sh
nvm install 26.15.1
nvm use 26.15.1
npm ci
npm run dev
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the built `dist/` locally |
| `npm run lint` | Lint with oxlint |
| `npm test` | Run tests once (local only, not run on GitHub) |

Every merge into `main` builds and deploys to GitHub Pages.

## Structure

```
src/
  app/        shell, lab tabs, routing, language switch
  i18n/       he/en translations for the shell and workspace (he.ts is the source of keys; en.ts must match it)
  engines/    simulation engines: plain TypeScript, no DOM (checked by tsconfig.engines.json)
  labs/<lab>/ one folder per lab: analog, digital, control, arduino, plc (analog shows the workspace demo for now);
              each has its own he/en strings in i18n/, used with useTranslation('<lab>')
  workspace/  shared lab UI: toolbar, panels, canvas, selection, undo, clipboard, dock (see docs/workspace.md)
  styles/     global tokens and base styles (logical CSS properties only)
  test/       shared test setup
docs/
  feature-inventory.md   features of the original prototype: the spec for the rebuild
  decisions.md           choices made during the rebuild, for review
  workspace.md           how a lab plugs into the shared workspace
reference/preview.html   the original single-file prototype, kept as a reference until the rebuild covers it
```

Each engine folder has an `index.ts` with its public API; `src/engines/arduino/README.md` lists the supported C++.
