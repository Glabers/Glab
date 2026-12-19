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

## Using the labs

Each lab is a tab. Switching tabs keeps each lab's board. The language button switches Hebrew / English.

The circuit and control labs share one workspace. Pick a part from the palette, then click, tap or drag on the board.
Drag on empty space to pan, and pinch or use the mouse wheel to zoom. Select a part to edit it in the inspector.
The toolbar holds undo/redo (Ctrl+Z / Ctrl+Y), copy/paste, delete, rotate (R), save/load as a JSON file, and
play/pause (Space), reset and speed. Opening a file saved in another lab switches to that lab. The bottom dock holds
each lab's graphs; collapse, enlarge or resize it from its header.

- **Analog:** drag to draw wires and two-terminal parts (resistor, capacitor, coil...). Click a switch to toggle it.
  Probe a part by clicking it, or from the inspector, to see its voltage and current on the oscilloscope. Flow arrows
  show conventional or electron flow. 12 presets with theory text.
- **Digital:** gates, flip-flops, MUX, 7-segment, 555, inputs, clock and lamps. The dock shows a logic analyzer
  (up to 8 channels) and a truth table (up to 5 inputs) built with "generate". 8 presets.
- **Control:** click a block in the palette to add it, then drag from an output port to an input port to connect.
  The dock shows the step response with metrics, poles and zeros, and Bode plots, with T(s) and L(s). Live mode runs
  the loop in real time with PID sliders, a step flip and a disturbance. 5 presets.
- **PLC:** a ladder editor with 4 contacts plus an output per rung, OR branches, and 12 instructions (contacts,
  coils, set/reset, timers, counter). RUN/STOP with the button or Space. The I/O panel toggles inputs and shows
  outputs, timers, counters and M bits. The bottom dock shows the plant (tank, conveyor, traffic light, motor,
  star-delta). Export to IL. 5 presets.
- **Arduino 3D:** a 3D Uno and breadboard. Drag to orbit, right-drag or Shift-drag to pan, and wheel or pinch to
  zoom. Add parts from the parts panel, move them with ◀/▶, and wire pins in wiring mode. Write the sketch in the code
  panel, then Run, and see the Serial Monitor. Live controls set the pot, distance sensor and buttons. three.js loads
  only when this tab opens.

## Structure

```
src/
  app/        shell, lab tabs, routing, language switch
  i18n/       he/en translations for the shell and workspace (he.ts is the source of keys; en.ts must match it)
  engines/    simulation engines: plain TypeScript, no DOM (checked by tsconfig.engines.json)
  labs/<lab>/ one folder per lab: analog, digital, control, arduino, plc; circuit-common/ is shared by analog and
              digital. Each lab has its own he/en strings in i18n/, registered when the lab loads and used with
              useTranslation('<lab>'), and imports only its own engine so it loads lazily with its tab
  workspace/  shared lab UI: toolbar, panels, canvas, selection, undo, clipboard, dock (see docs/workspace.md)
  styles/     global tokens and base styles (logical CSS properties only)
  test/       shared test setup (including a desktop-width matchMedia mock)
docs/
  feature-inventory.md   features of the original prototype: the spec for the rebuild
  decisions.md           choices made during the rebuild, for review
  bugs.md                known bugs from the final browser pass and review, for review before fixing
  workspace.md           how a lab plugs into the shared workspace
reference/preview.html   the original single-file prototype, kept as a reference
```

Each engine folder has an `index.ts` with its public API; `src/engines/arduino/README.md` lists the supported C++.
`src/labs/arduino/README.md` and `src/labs/plc/NOTES.md` describe those two labs' own layouts.
