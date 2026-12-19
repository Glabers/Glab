# Known bugs (for review before fixing)

Found by the final browser pass and the final code review of PR #2. Nothing here is fixed yet.

- **Browser pass:** run on `dev` at 646bbad (Vite dev server), at phone width 390×844 and desktop 1440×900, with Hebrew checked in full and English spot-checked. Every bug was reproduced twice from a fresh load unless it says "seen once".
- **Review:** rows marked "(not reproduced)" were found by reading the code and were not run in a browser.
- **Not listed:** documented choices in `docs/decisions.md`.

## Analog

| # | Bug | Repro steps | Expected vs observed | Severity | Where found |
|---|-----|-------------|----------------------|----------|-------------|
| A1 | The rotate button does nothing for a wire or a ground | Desktop 1440 or phone 390, Hebrew, analog. Load preset 1 (or 6), select a wire or the ground symbol, open Properties, click "⟳ סובב". | Expected: the part rotates, or the button is hidden for parts that can't rotate. Observed: the button is shown and nothing happens (no change, no undo step). | minor | browser pass |
| A2 | The scope readout shows "1000.00mA" instead of "1.00A" | Desktop 1440 or phone 390, Hebrew, analog. Load preset 6 (RL), press play, read the scope readout. | Expected: "Ipeak 1.00A". Observed: "Ipeak 1000.00mA" (Irms shows 999.x mA). The unit prefix is picked before the value is rounded. | minor | browser pass |
| A3 | At phone width the palette stays open after a part is picked | Phone 390, Hebrew, analog. Open the parts palette, tap a part (for example a resistor). | Expected: the palette closes so the board can be tapped, as in the control lab (decision 2.16). Observed: the palette stays open and covers 260 of 390 px of the board, so it must be closed with ✕ every time. The palette is shared, so digital probably does the same (not tested). | minor | browser pass |

## Digital

| # | Bug | Repro steps | Expected vs observed | Severity | Where found |
|---|-----|-------------|----------------------|----------|-------------|
| D1 | SR latch: clicking the S input toggles R | Desktop 1440 (mouse) or phone 390 (tap), Hebrew, digital. Load preset 3 (SR latch), click or tap the centre of the S input box. | Expected: S toggles. Observed: R toggles. Only the top edge of the S box toggles S. The input hit area (84×84) is larger than the drawn box and the two inputs are only 40 px apart. | major | browser pass |
| D2 | 7-segment: the four inputs overlap and the wrong input toggles | Desktop 1440 or phone 390, Hebrew, digital. Load preset 6 (7-segment), look at inputs 1, 2, 4, 8, then click the centre of input 1, then input 2. | Expected: four separate inputs with readable labels, and each click toggles that input. Observed: the inputs are drawn on top of each other (20 px apart) with their labels hidden. Clicking input 1 toggles 4, and clicking input 2 or 4 toggles 8. | major | browser pass |

## Control

None found.

## PLC

| # | Bug | Repro steps | Expected vs observed | Severity | Where found |
|---|-----|-------------|----------------------|----------|-------------|
| P1 | The cell editor's type list shows raw codes ("EMPTY") in Hebrew | Phone 390 or desktop 1440, Hebrew, PLC preset 1. Tap an empty cell in rung 000 (contact 4) to open the cell editor, open the "סוג פקודה" dropdown. | Expected: translated names, matching the palette ("חוט רציף"). Observed: the options show the raw type codes, including "EMPTY". | minor | browser pass |
| P2 | At phone width the plant dock title is cut off | Phone 390, Hebrew, PLC. Load preset 1 or 5 and look at the dock title "🏭 הדמיית מתקן חי: <preset>". | Expected: the title fits, wraps or ends with an ellipsis. Observed: it doesn't wrap and runs past the left edge, so it's cut off (2 px for preset 1, 9 px for preset 5). | minor | browser pass |

## Arduino 3D

| # | Bug | Repro steps | Expected vs observed | Severity | Where found |
|---|-----|-------------|----------------------|----------|-------------|
| R1 | In English the preset sketch comments stay Hebrew | Desktop 1440, English (switch the language, or set it and reload), Arduino. Look at the code editor on a fresh load, or after loading any preset. | Expected: comments in English, or a documented decision that keeps them in Hebrew (decision 3.15 covers PLC rung comments only). Observed: Hebrew comments, for example the first line "// פרויקט 1: הבהוב לד אדום דרך נגד 220 אוהם". | minor | browser pass |
| R2 | The 3D camera goes back to its start position after switching tabs (not reproduced) | Open Arduino 3D, orbit or zoom the camera, open Analog, come back to Arduino 3D. | Expected: the camera stays where you left it (spec S1). Observed in code: the camera lives in the 3D scene, which is rebuilt on every visit (`src/labs/arduino/components/Viewport.tsx:68`). The board, code and Serial output do survive. | minor | review |

## Shared

| # | Bug | Repro steps | Expected vs observed | Severity | Where found |
|---|-----|-------------|----------------------|----------|-------------|
| S1 | A browser set to English opens the app in English, not Hebrew | Fresh profile with no stored language and the browser language set to English (en-US, he), desktop 1440. Open the app. | Expected: Hebrew and RTL, the default language. Observed: English and LTR. The language detector reads the browser language and stores "en-US" in `glab.lang`, so it stays English on later visits too. | major | browser pass |
| S2 | A file handed to another lab is dropped if that lab takes more than 10 s to load (not reproduced) | On a slow connection, open Analog and use 📂 Load on a digital or PLC save file; the app switches tabs while that lab's code is still downloading. | Expected: the file loads once the lab appears. Observed in code: the hand-over expires after 10 s (`src/workspace/fileio.ts:6`); if the lab appears later, nothing loads and no error shows. | minor | review |

## Not covered by the browser pass

- Tablet width for each lab: analog, digital, control, PLC, Arduino 3D (out of scope).
- The full English feature check for each lab: analog, digital, control, PLC, Arduino 3D. English got only a spot-check (LTR, translated labels, no raw keys, one interaction per lab).
- Analog palette behaviour (A3) in the digital lab: not tested.
- PLC IL view "copy code": `navigator.clipboard.writeText` never resolved in the preview browser, so no toast came up. Environment problem, not verified.
- Arduino 3D: hover pin tooltip and click-to-select on the 3D view (raycast). Synthetic pointer events don't give a reliable hit test, so neither was verified.
- Arduino 3D touch gestures (pinch and pan on the 3D view): not verified. Camera drag and wheel were checked with a mouse.
- Arduino board LEDs (R13) were checked through state only, not by eye at real frame rates. The buzzer's sound (R12) wasn't checked by ear, only the sound toggle.
- PLC plant animation: checked only that the canvas exists and updates. The motion wasn't checked frame by frame.
- Control plots (C10, C11): checked through the dock text and metrics, without a detailed look at the plot drawing.
- Dock drag-resize and double-click on the dock edge: not tested. Collapse, expand and maximise were tested.
- Toast placement (S19): toasts were seen, but their position wasn't checked against the spec.
- Loading a file through the real file picker: files were fed through `DataTransfer` on the file input, so the OS dialog wasn't used.
- Real frame intervals at 60 fps and GPU raster time: unmeasured. The preview tab was throttled (see below).

## Frame time

The preview tab was throttled even though `document.visibilityState` was "visible". The rAF interval median was 111 ms, with gaps up to about 1000 ms and bursty callbacks. Real 60 fps frame intervals are **unmeasured**. Instead, each lab's heaviest preset was measured in two ways: the JS work inside each rAF callback during the 3 s probe, and the lab's own step (or scan or tick) timed in a loop. The timer resolution is 0.1 ms. GPU and raster time are unmeasured.

| Lab | Preset | rAF callback work (median / p95 / max) | Lab step (median / p95 / max) |
|-----|--------|----------------------------------------|-------------------------------|
| Analog | 9, bridge rectifier | 0.5 / 0.7 / 0.7 ms (9 frames) | `step(1/60)`: <0.1 / 0.1 / 0.3 ms |
| Digital | 8, NE555 | 0.4 / 0.8 / 0.8 ms (3 frames) | `step(1/60)`: 0 / 0.1 / 0.2 ms. At 3× speed: 0.1 / 0.2 / 0.3 ms |
| Control | 4, delay, live mode | 0.5 / 0.5 / 0.5 ms (6 frames) | `advanceLive(1/60)`: 0 / 0.1 / 0.1 ms. Full analysis on each edit: median 1.7, p95 2.3 ms |
| PLC | 4, conveyor | 0 / 0.2 / 0.2 ms (19 frames) | `scan()`: 0 / 0 / 0.1 ms. No long tasks in 3 s |
| Arduino 3D | 6, sonar + buzzer | 0.1 / 0.5 / 0.7 ms (38 frames) | `tick(16.7 ms)`: 0 / 0.1 / 0.2 ms |

These were measured on a desktop machine at 1440 width. Phone-class CPU timings are unmeasured.
