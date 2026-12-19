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
loaded only when the 3D view mounts. The lab chunk (UI + engine) is 118 kB (39 kB gzip). The main chunk holds
neither three.js nor engine code (checked by grepping the built files).

## Decisions

The lab's choices are in `docs/decisions.md`, section 4 ("Phase 3: Arduino 3D lab screen"). The lab builds its
own layout from the workspace exports, because `Workspace` always renders the 2D canvas.

## Deferred

- Dragging a part along the board in 3D (moving is by ◀/▶ as in the prototype).
- Moving parts to another row; choosing a resistor value.
- Showing a pin's live voltage in the hover tooltip.
