# Arduino 3D lab (`src/labs/arduino/`)

The lab screen for spec rows R1-R14 of `docs/feature-inventory.md`, on the engine in `src/engines/arduino/`.

## Layout

| File | Role |
| --- | --- |
| `lab.ts` | `createArduinoLab()`: workspace store (board, selection, undo, session-unique ids), the `ArduinoSim`, lab state (code, Serial, errors, diagnostics, live controls, wiring), actions, `tick(dt)` |
| `model.ts` | Board items (parts, wires), overlap rule, placement and moving, conversion to the engine's `CircuitSpec`, presets with fresh ids |
| `geometry.ts` | Scene coordinates from the prototype, hole picking, camera-relative pan |
| `scene/ArduinoScene.ts` | three.js bench: models, wires, glow, highlight, orbit/pan/zoom with mouse and touch, picking. Loaded by `scene/load.ts` in its own chunk |
| `components/` | Toolbar, parts panel and live controls, 3D viewport with overlays, code panel with Serial Monitor |
| `audio.ts` | Buzzer sound (WebAudio), off by default |

The page runs one animation loop: `lab.tick(dt)` advances the engine by real time, then the scene and audio read the
snapshot. React state changes only when something shown changes (Serial text, status, diagnostics, live controls).
If three.js or WebGL fails, the view shows a message and everything else keeps working.

## Measured

Chrome via the preview tool, desktop 1536x960, devicePixelRatio 1, preset 6 running with the alarm active (LED
flashing, buzzer on). 125 frames: the preview tab was not on screen and the browser throttled it (frame interval
p50 7 ms, p95 570 ms), so frame rate here is not meaningful.

| Work per frame (JS) | avg | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- | --- |
| Engine tick + publish | 0.13 ms | 0.1 ms | 0.3 ms | 0.4 ms | 0.6 ms |
| Tick + 3D update + render call + audio | 0.22 ms | 0.1 ms | 0.7 ms | 0.8 ms | 4.5 ms |

`performance.now()` resolution was 0.1 ms. GPU time is not included (unmeasured). The scene renders only when
something visible changed (camera, board, LED or servo state).

Build (`npm run build`): three.js and the scene are one lazy chunk, `ArduinoScene-*.js` 579 kB (145 kB gzip),
loaded only when the 3D view mounts. The lab chunk (UI + engine) is 113 kB (37 kB gzip). The main chunk holds
neither three.js nor engine code (checked by grepping the built files).

## Decisions (made while the user was away)

| # | Chosen | Alternatives | Cost to change |
| --- | --- | --- | --- |
| 1 | Own layout built from the workspace exports (`SidePanel`, `ToolButton`, `Toasts`, `ui`/`useUi`, `showToast`, `resolveShortcut`, the store); the `Workspace` component isn't used because it always renders the 2D canvas | Extend `Workspace` with a slot for a custom view | Workspace change |
| 2 | Parts panel at the inline start (presets, palette, live controls), code panel at the inline end, as the prototype; Serial Monitor inside the code panel, no bottom dock | Serial in the workspace bottom dock | Small |
| 3 | Undo/redo buttons and Ctrl+Z / Ctrl+Y added (the store gives them for free); no copy/paste or save/load | Only Delete and Escape, as asked | Remove two buttons and two key cases |
| 4 | Overlap rule: two parts may not cover the same hole; pot and buzzer bodies cover the rows next to them on their side of the trench; the button covers e and f. Off-board parts: 4 slots per type | Bounding boxes in 3D (rejects the Blink preset, whose LED and resistor bodies overlap in plan view) | `footprint()` in `model.ts` |
| 5 | ◀/▶ jump to the next free column, skipping occupied ones | Refuse the move when the next column is taken | One loop in `moveAlong` |
| 6 | ◀/▶ move along world X in both languages (the 3D scene is not mirrored in Hebrew) | Swap them in RTL | Two props |
| 7 | Normal clicks pick the nearest thing hit (part, wire, reset cap); in wiring mode only pins and holes are picked. The prototype picked holes before parts, which made parts nearly impossible to select | Prototype order | `pick()` in the scene |
| 8 | Clicking the red reset cap on the 3D Uno calls `sim.reset()` (spec bug 14: reset did nothing) | No reset in the UI | Remove one pick case |
| 9 | LED glow is an additive sprite plus emissive, not a point light per LED (each new light recompiles every material's shader) | Point lights, as the prototype | Medium, and a frame-time cost per LED |
| 10 | The lab opens with preset 1 loaded and running (prototype behaviour); the opening board is not an undo step | Empty board, stopped | One line in `createArduinoLab` |
| 11 | Preset parts get fresh ids on every load so the engine never carries pot or servo state from another board | Keep the preset ids (`ac_0`...) | One function |
| 12 | Engine time follows real time at 1x; the workspace play/speed controls are not shown here (Run/Stop is the control) | Use the shared speed slider | Pass `speed` into `tick` |
| 13 | "Falling behind" shows when 2+ frames within 1 s lagged; one long frame (tab switch, GC pause) is ignored | Show on any lagging frame | One constant |
| 14 | A hidden tab's time away is skipped (the loop resets its clock on `visibilitychange`) | Let the engine's 250 ms catch-up apply | Remove the listener |
| 15 | Buzzer audio: square wave at the tone's frequency; a steady voltage (no tone) plays 2300 Hz like an active buzzer | Silent on DC (prototype) | One constant |
| 16 | Distance slider 2-400 cm (the sensor's range) | 4-180 cm (prototype) | Two constants |
| 17 | Engine messages in the error bar stay in English (the code is English); the label, line and column are translated | Translate by error text | Needs error codes from the engine |
| 18 | Home camera backs off until the whole bench fits the view width (tall phone views go further); it refits on resize until the student moves the camera | Fixed distance 14.5 (prototype; crops the Uno at most widths) | `homeDist()` |
| 19 | A new wire and a new part become the selection | Keep the selection | One line each |
| 20 | Clear keeps the code in the editor and stops the sketch | Also reset the code | One line |
| 21 | Undo/redo across a preset load also swaps the code and the chosen preset; the side being left keeps its code as it was, so no edit is lost. A running sketch restarts with the restored code | Board only (the code stays the preset's) | `crossPresetStep` in `lab.ts` |
| 22 | Only a left click selects; a right or middle click without dragging does nothing | Any button | One condition |

## Workspace changes needed

The lab builds its own layout from the workspace exports (`SidePanel`, `Toasts`, `ToolButton`, `isNarrow` /
`subscribeNarrow`, `resolveShortcut`), so `Workspace` itself never has to host a 3D view. Still open:

1. **Phone toolbar widens the page.** Below 768 px `.ws-toolbar .ws-btn-label` is `position: absolute`, but
   `.ws-toolbar` isn't positioned, so the labels escape its scroll box and the page gets a horizontal scrollbar
   (measured: `main` scrollWidth 788 px on the analog tab at 390 px wide). The lab adds `position: relative` to its
   own toolbar; the fix belongs in `workspace.css`.

## Deferred

- Dragging a part along the board in 3D (moving is by ◀/▶ as in the prototype).
- Moving parts to another row; choosing a resistor value.
- Showing a pin's live voltage in the hover tooltip.
