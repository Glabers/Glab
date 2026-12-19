# Decisions to review

Choices made during the rebuild that are yours to confirm or change. Each one is already built with the **Chosen**
option, so nothing waits on this doc, but changing a choice later costs what the last column says.

Fill in **Your call** with ✅ (keep), or write the option you want instead.

Covers phase 1 (the four simulation engines and the shared workspace UI) and phase 3 (the lab screens, in a
"Phase 3" subsection under each lab) and phase 4 (workspace changes asked for by the labs, end of section 5).

---

## 0. Open question (needed before the lab UIs start)

| # | Question | Options | Recommendation | Your call |
|---|---|---|---|---|
| 0.1 | How are translations split between labs? | **a)** Each lab has its own he/en files (`src/labs/<lab>/i18n/`), loaded as a separate section. **b)** Everything stays in the single `he.ts` / `en.ts`. | **a)**: five labs will be built in parallel, and one shared file means constant merge conflicts. **Already set up this way** so the lab work could start; switching to b) means merging the files back. | |
| 0.2 | Where does preset text (names, explanations, labels) live? | **a)** Inside each engine's data, in both languages (how it's built now). **b)** Moved into the translation files. | **b)** if 0.1 = a: all text in one kind of place, easier to edit or add a language. Cost: moving ~150 strings across 3-4 engines, mechanical. | |

## 1. Circuits — analog and digital

| # | Topic | Chosen | Alternatives | Cost to change | Your call |
|---|---|---|---|---|---|
| 1.1 | Board with no ground and no source | A hidden 0V reference. | The original's rule: ground the first pin found. That pins the first input or clock in digital presets 1-7 to 0V. | One line. | |
| 1.2 | Simulation step size | Smaller steps for AC sources, clocks and the 555 (up to 400 per frame), so a 71Hz circuit gets enough points per cycle. | The original's fixed 3-4 steps per frame (the RLC preset gets ~2 points per cycle). | Small; faster but less accurate. | |
| 1.3 | Gate delay | Each gate stage adds one tiny step of delay, like the original (a 3-gate chain settles in ~2 frames). | Settle all logic instantly each step: no visible delay, costs more per frame, needs a guard against oscillating loops. | Medium. | |
| 1.4 | Speed slider and frame limit | Handled by the UI, not the engine. | Inside the engine. | Small. | |
| 1.5 | MOSFET model | Slightly corrected maths for smoother, faster solving; results the same. | The original's exact formula. | Small. | |
| 1.6 | Current-flow arrows where current has no part to return through | Shown ending at the ground symbol. | An arbitrary point (original). | Small. | |
| 1.7 | Truth table with flip-flops | Every row starts from the current stored state with clocks frozen; the table is marked "sequential" so the UI can warn. | Reset all flip-flops to 0 before every row. | Small. | |
| 1.8 | Preset names | Hebrew kept word for word, English translated; the "1." numbering dropped so the UI numbers them. | Keep numbers in the names. | Trivial. | |
| 1.9 | Op-amp accuracy | Finite gain as in the original (inverting preset gives −4.98V instead of −5V). | Higher gain, closer to ideal. | One constant. | |
| 1.10 | RL preset | Kept as is; its 5ms time constant looks like an instant jump on the scope. | Change the preset values so the curve is visible (e.g. larger L). | Trivial. | |
| 1.11 | Truth table timing | Each row runs at least 40ms (like the original) and up to 0.4s; a row that hasn't settled by then is marked. A 5-input table takes ~10ms per click. | Longer minimum for slow RC circuits (costs more per click). | One constant. | |
| 1.12 | Two parts with the same id (e.g. a hand-edited file) | Both work, and the engine reports the clash so the UI can warn. | Rename on load, or refuse the board. | Small. | |
| 1.13 | 555 with its VCC pin not connected | Runs from an assumed 5V, like the original. | Stays off until VCC is wired. | One line. | |

### Phase 3: Analog and digital lab screens

| # | Topic | Chosen | Alternatives | Cost to change | Your call |
|---|---|---|---|---|---|
| 1.14 | Drawing wires and two-terminal parts | Drawn by dragging from end to end (spec A2). A plain click with a two-terminal tool places a standard-length part. This replaces workspace choice 5.12 (drag pans) for these tools. | A click does nothing, or click-click to draw. | Small. | |
| 1.15 | Rotating a two-terminal part (R) | Turns about its middle, snapped to the grid. | Turn about its first end. | Small. | |
| 1.16 | First screen | Both labs open on their first preset. | An empty board. | Trivial. | |
| 1.17 | Loading a preset, a blank board or a file | Restarts the simulation and clears the scope probe and truth table. | Keep them. | Small. | |
| 1.18 | Reset button pressed in another lab | Ignored; reset only counts while this lab is open. | Apply it here too. | Small. | |
| 1.19 | Hover current in electron-flow mode | Keeps the conventional sign, with a note. | Flip the sign. | Trivial. | |
| 1.20 | Circuit warnings (duplicate ids, unsolvable circuit) | Shown in the board's warning card under the legend (workspace `warnings` slot, phase 4). | In the legend card (before); a banner across the board. | Small. | |
| 1.21 | Truth table after an edit | Stays until regenerated or a new board loads. | Clear it on every edit. | Small. | |
| 1.22 | Digital palette keys | W, G, R, C, V. The original's L/A/S/D keys clashed with other parts, so they are left out. | Copy the original keys. | Trivial. | |
| 1.23 | Second finger while drawing | Drops the drawing and hands both fingers to pinch-zoom. | Only cancel the drawing. | Small. | |
| 1.24 | Readouts refresh rate | Every 120 ms. | Every frame (more screen updates). | Trivial. | |
| 1.25 | Unnamed logic analyzer channels | Named IN1, OUT1… like the truth table. | The part type name. | Trivial. | |

## 2. Control systems

| # | Topic | Chosen | Alternatives | Cost to change | Your call |
|---|---|---|---|---|---|
| 2.1 | Where open-loop L(s) is measured | At the first summing junction after r(t) that sits on a loop (fixes the original's "first loop found"). | Let the user pick the junction. | Small engine change + a UI control. | |
| 2.2 | Saturation and relay in the analysis | Treated as gain 1, and listed as "linearised" so the UI can warn. | An amplitude-dependent equivalent gain for the relay; or refuse to analyse. | One function. | |
| 2.3 | Delay in T(s) and poles | First-order Padé approximation, as the original (the Bode plot uses the exact delay). | Higher order (up to 4); changes the formula shown on screen. | One line. | |
| 2.4 | Stability verdict | Three values: stable / marginal / unstable. The original called poles on the axis "stable". | Two values, merging "marginal" into one side. | UI only. | |
| 2.5 | Step metrics (overshoot, rise, settling) | Shown only when the reference is a step. | Show for every waveform like the original (meaningless for sine/ramp). | Trivial. | |
| 2.6 | Diagram with no Scope block | No analysis and no plot. | Use the last block as output, like the original. | Small. | |
| 2.7 | Custom TF with numerator degree above denominator | Simulation refuses with a clear error; T(s) still shown. | Silently drop terms (original). | Small. | |
| 2.8 | Cancelling poles and zeros | Not cancelled, so e.g. the sensor's pole shows as a zero of T. | Cancel matching pairs. | Small. | |
| 2.9 | Live mode details | Internal step ≤5ms; frames longer than 0.25s skip the extra time; reference is 0/1 × amplitude regardless of waveform; disturbance lasts 0.6s (as original). | Any of these values. | Trivial each. | |
| 2.10 | Simulation step | Chosen automatically from the fastest block (0.2-10ms). | Fixed 20ms like the original (can blow up with fast blocks). | Small. | |
| 2.11 | Kept from the original | Ramp slope 0.25 × amplitude per second, impulse width 0.08s, block type names. | — | Trivial. | |
| 2.12 | False pole in preset 1 | Fixed: the original showed poles −1 and −4; correct is −4 only. | — (it was a bug). | — | |
| 2.13 | When a response counts as "settled" | Stays within 2% for the last 10% of the run and isn't drifting. Otherwise no settling time is shown. | A fixed window in seconds, or a slope test. | A few lines. | |
| 2.14 | Lengthening the delay while live mode runs | The missing older history repeats the oldest stored value. | Treat it as zero. | One line. | |

### Phase 3: Control lab screen

| # | Topic | Chosen | Alternatives | Cost to change | Your call |
|---|---|---|---|---|---|
| 2.15 | First screen | Opens on preset 2, as in the original. | A blank board. | Trivial. | |
| 2.16 | Adding a block | One click on the palette adds it at the middle of the view and selects it, ready to wire, as in the original. On phones the palette closes. Repeated adds step down-right so copies don't stack. | Pick a tool, then tap the board. | Small. | |
| 2.17 | Live mode buttons | In the toolbar (on/off, flip the step input, disturbance). | A bar floating over the board (needs its own phone layout). | Small. | |
| 2.18 | Flipping a block | The shared rotate button is labelled "Flip" / "היפוך" and the R help line says so (workspace `rotate` prop, phase 4); R still flips. | The generic "Rotate" label (before). | Trivial. | |
| 2.19 | "Inject disturbance" without a d(t) block | Shows a message asking for one. | Add the disturbance at the plant input. | Small. | |
| 2.20 | Starting live mode on a diagram that can't be simulated | Refused, with a message. | — | Small. | |
| 2.21 | Metrics during live mode | The 10 s step-response metrics stay on screen. | Live metrics. | Medium. | |
| 2.22 | Kept from the original | Block label editing and the slider ranges. | — | Small. | |
| 2.23 | Sum block switched between 2 and 3 inputs | Its lines move to the new inputs. | Drop the lines. | Small. | |
| 2.24 | Line colours when live mode is off | Taken from each block's output at the end of the 10 s run. | — | Small. | |
| 2.25 | Problems on a block | Warning and "linearised" badges on the block itself. | Only in the inspector. | Small. | |
| 2.26 | Plot tabs on phones | Icons only. | Text labels (the dock header then scrolls). | Trivial. | |
| 2.27 | Typing a value the engine can't use (e.g. PID N = 0) | The field has the engine's minimum and the stored value is clamped to it. | Accept it and let the engine replace it silently (original). | Small. | |
| 2.28 | Unused code found | `stepValue` in the lab store and the text keys `hoverIn` and `sum.sign` are never used. Left in place; delete? | Delete them. | Trivial. | |

## 3. PLC

| # | Topic | Chosen | Alternatives | Cost to change | Your call |
|---|---|---|---|---|---|
| 3.1 | Which addresses an output may write | COIL / NCOIL / SET: Q and M. RESET: Q, M, T, C. TON / TOF: T only. CTU: C only. Contacts read anything. | Also allow coils to write inputs (I), as the original did. | One line. | |
| 3.2 | Address that no longer fits after a type change | Moved to that type's default (Q0.0, T0, C0), like the original palette. Explicitly invalid addresses are refused. | Quietly correct both cases. | Small. | |
| 3.3 | New rung comment | Empty unless given. | The original's fixed Hebrew "שורה חדשה". | Trivial. | |
| 3.4 | Branch monitoring | Computed during the scan, so a P contact on a branch lights up correctly (it never did in the original). | — | — | |
| 3.5 | Traffic-light preset: all lights off for one scan (50ms) each cycle | Kept as the original. | Reorder the preset's rungs to remove the gap. | Trivial. | |
| 3.6 | Conveyor: sensor reads off while belt stopped; after a counter reset the box at the sensor is counted again | Kept as the original. | Fix the sensor model. | Small. | |
| 3.7 | IL export of a rung starting with a plain wire, or all wires | No opening `LD` (as original). | Emit a valid opening instruction. | Small. | |
| 3.8 | No input snapshot at scan start (inputs read live mid-scan) | Kept as the original. | Real PLC behaviour: copy inputs at scan start. | Small, but changes timing. | |
| 3.9 | Loading a damaged program file | Repaired: bad addresses become I0.0, unknown contacts become wires, unknown outputs become coils. | Reject the file. | Small. | |

### Phase 3: PLC lab screen

| # | Topic | Chosen | Alternatives | Cost to change | Your call |
|---|---|---|---|---|---|
| 3.10 | How the ladder is drawn | As HTML buttons, one per cell. | A canvas, like the other labs. | Large (rewrite the view). | |
| 3.11 | What undo covers | Rungs plus the plant and preset, so undoing a preset brings its plant and theory text back. | Leave preset changes out of undo, as the other labs do (5.15). | Small. | |
| 3.12 | RUN / STOP | The PLC's own button, starting in RUN, as in the original. | The shared play button. | Small. | |
| 3.13 | Space key | Toggles RUN, except while typing in a field or when a button has focus. | Always toggles. | One line. | |
| 3.14 | Labels drawn on the plant picture | Stay in English in both languages, as in the original. | Translate them. | About 12 strings. | |
| 3.15 | Preset rung comments after a language switch | Kept in the language they were loaded in (they are editable program text). Names, theory and address labels do follow the switch. | Re-translate comments until the user edits them. | Medium. | |
| 3.16 | "Clear all" | Keeps the plant and preset labels, as in the original. | Also drop the preset. | One line. | |
| 3.17 | "OR branch" button | Adds the seal-in branch, or removes all of the rung's branches if it has any. | Separate add / remove per branch. | Small. | |
| 3.18 | Power colours after an edit while stopped | The ladder turns grey until the next scan. | Keep the old colours (original). | One line. | |
| 3.19 | Save file | The shared workspace format, with the plant and preset inside it. A file that needed repair says so. | — | Small. | |
| 3.20 | A very long frame (tab in background) | Counts as 50ms, as in the original. | Catch up on the missed time. | One line. | |
| 3.21 | Page reload | The program is lost on reload; it is kept only when switching tabs. | Save it in the browser. | Small. | |

## 4. Arduino 3D

| # | Topic | Chosen | Alternatives | Cost to change | Your call |
|---|---|---|---|---|---|
| 4.1 | VIN pin | Gives 5V (a real USB-powered Uno doesn't). | 0V on USB, or an external 7-12V supply option. | One constant / one option. | |
| 4.2 | Short circuit | Cuts the board's power; it reboots once the short is removed. | Warning only, board keeps running. | Small. | |
| 4.3 | Pin numbers that don't exist (e.g. 22) | Runtime error shown to the student. | Ignore silently, like the real board. | Small. | |
| 4.4 | `Serial.print` before `Serial.begin` | Prints nothing (as on the real board), plus a hint. | Print anyway. | One line. | |
| 4.5 | Stop button | Holds the chip in reset, so LEDs go dark. | Freeze outputs as they were (original). | Small. | |
| 4.6 | Unconnected input pin | Always reads LOW. | Random readings, like a real floating pin. | Medium. | |
| 4.7 | Input threshold | One threshold at 2.5V. | Real hysteresis (1.5-3V). | Small. | |
| 4.8 | `pulseIn` | Result worked out when called; slider changes during its wait aren't seen. | Re-check every frame. | Medium. | |
| 4.9 | Servo signal and sensor trigger | Must be wired straight to the Arduino pin, not through a resistor. | Read them through the circuit solve. | Medium. | |
| 4.10 | Buzzer | Sounds on `tone()` or on a steady voltage (original). | Only on `tone()`. | Small. | |
| 4.11 | Accuracy of C++ | Real C++ rules: 16-bit `int`, integer maths, line-numbered errors. Known difference: `"a" + "b"` works in the sim but fails on a real board. | Stricter checking. | Medium. | |
| 4.12 | Memory limit for sketches | 2KB like a real Uno (arrays, globals, stack); each String up to 1024 characters. Over the limit is a clear error. | A larger, more forgiving limit. | Small. | |
| 4.13 | Page falls behind (e.g. tab was in the background) | The sketch catches up at most 250ms; the rest is skipped. | Catch up fully over the next frames. | One option. | |
| 4.14 | Damaged circuit data | Bad parts dropped or set to defaults, always with a warning. | Reject the whole circuit. | Small. | |
| 4.15 | Reset button after a crash | Reboots the sketch; after Stop it stays held in reset. | Reset always starts the sketch. | One line. | |

### Phase 3: Arduino 3D lab screen

| # | Topic | Chosen | Alternatives | Cost to change | Your call |
|---|---|---|---|---|---|
| 4.16 | Screen layout | Its own layout built from shared workspace pieces (panels, buttons, messages), because the shared board always draws a 2D canvas. | Add a slot for a custom view to the shared workspace. | Workspace change. | |
| 4.17 | Panels | Parts panel on one side, code panel on the other, as in the original; the Serial Monitor sits inside the code panel. | Serial Monitor in the bottom panel. | Small. | |
| 4.18 | Editing features | Undo/redo (buttons and Ctrl+Z / Ctrl+Y). No copy/paste and no save/load in this lab. | Add save/load of the board and sketch. | Medium. | |
| 4.19 | Two parts in the same breadboard hole | Not allowed; pot and buzzer bodies also cover the rows next to them. Off-board parts get 4 slots per type. | 3D box overlap (rejects the Blink preset). | Small. | |
| 4.20 | ◀ / ▶ move buttons | Jump to the next free column, skipping taken ones. | Refuse the move. | Small. | |
| 4.21 | ◀ / ▶ in Hebrew | Same direction as English, since the 3D scene isn't mirrored. | Swap them. | Trivial. | |
| 4.22 | What a click picks | The nearest thing hit (part, wire, reset button); in wiring mode only pins and holes. The original picked holes first, so parts were nearly impossible to select. | The original order. | Small. | |
| 4.23 | Red reset button on the 3D board | Clicking it resets the sketch (in the original it did nothing). | No reset on the board. | Trivial. | |
| 4.24 | LED glow | A glow sprite, not a light per LED (each new light slows every frame). | A light per LED, as the original. | Medium, and slower. | |
| 4.25 | First screen | Preset 1 loaded and running, as in the original; not an undo step. | Empty board, stopped. | One line. | |
| 4.26 | Preset part ids | Fresh ids on every load, so no pot or servo state carries over from another board. | Keep fixed ids. | Small. | |
| 4.27 | Speed | Real time; Run/Stop is the only control, no shared speed slider. | Use the shared speed slider. | Small. | |
| 4.28 | "Falling behind" warning | Shown when 2 or more frames lag within one second; one long frame is ignored. | Any lagging frame. | One constant. | |
| 4.29 | Time while the tab is hidden | Skipped. | Let the engine catch up (up to 250 ms). | Small. | |
| 4.30 | Buzzer sound | A tone at the sketch's frequency; a steady voltage plays 2300 Hz like an active buzzer. | Silent on a steady voltage (original). | One constant. | |
| 4.31 | Distance sensor slider | 2-400 cm, the sensor's real range. | 4-180 cm (original). | Two constants. | |
| 4.32 | Sketch error messages | The engine's message stays in English (the code is English); the label, line and column are translated. | Translate each message (needs error codes from the engine). | Medium. | |
| 4.33 | Starting camera | Backs off until the whole bench fits the view, and refits on resize until the student moves the camera. | Fixed distance (crops the board on most screens). | Small. | |
| 4.34 | New wire or part | Becomes the selection. | Keep the old selection. | Trivial. | |
| 4.35 | Clear | Keeps the code in the editor and stops the sketch. | Also reset the code. | One line. | |
| 4.36 | Undo across a preset load | Also swaps the code and preset back, without losing edits; a running sketch restarts with that code. | Board only. | Small. | |
| 4.37 | Mouse buttons | Only a left click selects. | Any button. | One condition. | |

## 5. Shared workspace UI

| # | Topic | Chosen | Alternatives | Cost to change | Your call |
|---|---|---|---|---|---|
| 5.1 | Touch gestures | One finger pans; hold 0.45s then drag to box-select; two fingers pinch and pan. | One finger box-selects, two fingers pan (closest to original); or a select/pan toggle button. | ~10 lines. | |
| 5.2 | Phone toolbar | One scrolling row of icons only. | Wrap onto several rows with labels (original); or a "more" menu. | CSS only / ~1 day for a menu. | |
| 5.3 | Panel sides | Palette on the reading-start side (right in Hebrew, left in English), inspector on the other. | Same sides in both languages. | CSS only. | |
| 5.4 | Play / speed / flow buttons | Shared by all labs, as in the original. | Separate per lab. | Small. | |
| 5.5 | Clicking a switch | Recorded in undo. | Not recorded (original), so a running circuit doesn't fill the history. | One line. | |
| 5.6 | Duplicate (Ctrl+D) | Leaves the clipboard alone. | Overwrite it (original). | One line. | |
| 5.7 | Click on one item of a group (no drag) | Selects just that item. | Keep the group (original). | One line. | |
| 5.8 | Wheel zoom | Zooms around the mouse pointer. | Around the screen centre (original). | One line. | |
| 5.9 | Install as app | Info dialog only; no real install button or offline mode. | Real installable app (manifest + service worker). | ~half a day. | |
| 5.10 | Key names in the shortcut help | English (Esc, Shift, Delete) in both languages, as printed on keyboards. | Translated. | Trivial. | |
| 5.11 | Old prototype save files | Can't be opened in the new app. | Add an importer for the old format. | Small-medium. | |
| 5.12 | Dragging on empty space while a placement tool is chosen | Pans the view; a click places. A lab can claim the press through its adapter (`press`, phase 4): circuits draw instead (1.14). | Box-select. | Small. | |
| 5.13 | Cut (Ctrl+X) | Removes exactly what was copied, plus wires left pointing at nothing. A selected wire whose ends weren't selected stays. | Remove everything selected (original). | Small. | |
| 5.14 | Ids inside an opened file | Kept as saved; only new items get guaranteed-new ids. | Re-number everything on load. | Small. | |
| 5.15 | Loading or clearing a board | Resets the preset choice; undo doesn't bring it back. | Undo also restores the preset choice. | Small. | |

### Phase 4: Workspace changes asked for by the labs

| # | Topic | Chosen | Alternatives | Cost to change | Your call |
|---|---|---|---|---|---|
| 5.16 | How a lab handles a drag on its own things | One adapter hook, `press(ctx)`, returning `{ move, up, cancel }`. Circuits draw and control drags lines through it; their capture-phase listeners are gone. | Keep a DOM listener per lab (before); a hook that only claims the press and leaves the events to the lab. | Per lab: move the handler back into a hook. | |
| 5.17 | Second finger during a control line drag | Drops the line and pinch-zooms, as circuits already did while drawing. | Keep the line and ignore the second finger (before). | One line. | |
| 5.18 | Dock header on narrow screens | Its rows wrap; the header grows and the graph area shrinks (about 63-95 px of header at 390 px, measured). | Scroll the header sideways (before, controls ran off screen); icon-only dock buttons. | CSS only. | |
| 5.19 | "Board replaced" event | `ws.onBoardReplaced` fires for preset, blank board and file load; not for undo or redo across one. | Also fire on undo/redo of a replace. | Small. | |
| 5.20 | Several items changed in one step | `ws.editItems(items)`: one undo step, keeps the chosen preset. | Keep using a transient edit in the lab (before). | Trivial. | |
| 5.21 | Lab warnings on the board | A separate card under the legend (`warnings` prop); hidden when empty. | Let the legend wrap and hold them (before); a banner across the board. | Small. | |
| 5.22 | What the first download holds | Only the shell, React, router, i18n and shell strings (entry chunk 392.8 kB, 125.2 kB gzip). Each lab's strings and engine load with the lab. | All lab strings in the entry (425.4 kB before); one chunk with all four engines for every lab. | Revert two import patterns. | |
