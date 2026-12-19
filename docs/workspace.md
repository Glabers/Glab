# Shared lab workspace (`src/workspace/`)

The UI every lab plugs into: toolbar, palette and inspector panels, canvas view, selection and editing, undo,
clipboard, bottom dock, keyboard shortcuts, save/load, toasts and the install-as-app dialog. Spec rows S1-S20 in
`docs/feature-inventory.md`. Labs import from `src/workspace/index.ts` only.

## Plugging a lab in

1. Describe the lab's items with a `LabAdapter<I>` (`src/workspace/types.ts`). `I` is any immutable object with
   `id` and `type`.

   | Member | Required | What the workspace uses it for |
   | --- | --- | --- |
   | `labId` | yes | Save files and clipboard; must match the route id (`analog`, `digital`, ...) |
   | `bounds(item, byId)` | yes | Box select (centre inside the box), fit, default hit test |
   | `translate(item, dx, dy)` | yes | Drag move, paste offset. Items that only follow others (wires between parts) return themselves |
   | `withIds(item, id, mapRef)` | yes | Paste and duplicate: new id, references passed through `mapRef` |
   | `draw(ctx, item, info)` | yes | Called in world coordinates. `info` has `selected`, `hovered`, `zoom`, `time`, `byId` and `sim` (running, speed, flow, electron flow) |
   | `parseItems(data)` | yes | Validates the `items` of an opened file; return `null` to reject it |
   | `hitTest(item, p, tol, byId)` | no | Precise picking (distance to a wire). Default: point in bounds grown by `tol` |
   | `layer(item)` | no | Lower layers draw first and are picked last (wires under parts) |
   | `refs(item)` | no | Ids this item points at. It is deleted with them and copied only when all of them are copied |
   | `rotate(item)` | no | R key and the inspector's rotate button |
   | `create(toolId, at, id)` | no | Palette tools: one click places an item at the snapped point |
   | `activate(item)` | no | Click without dragging (toggle a switch); recorded in undo |

2. Create the workspace once at module level, so the board, camera, selection and history survive tab switches:

   ```ts
   const ws = createWorkspace(myAdapter, { initialItems: [] })
   ```

3. Render it:

   ```tsx
   <Workspace
     ws={ws}
     title={t('labs.analog')}
     tools={tools}              // ToolDef[]: id, icon, label, group, key (KeyboardEvent.code, e.g. 'KeyW')
     sim flow                   // show play/pause/reset/speed, and the flow toggles
     presets={presets}          // optional: id, label, theoryTitle, theory, build()
     renderInspector={(item, ws) => <MyFields item={item} ws={ws} />}
     dock={{ title, controls, content }}
     legend={...} hoverReadout={(item) => ...}
   />
   ```

4. Edit through the workspace so every change is undoable:
   - `ws.updateItem(id, fn, { coalesceKey: `${id}:field` })`: one step per field while typing
   - `ws.setItems(items)`: whole board (preset, load, clear); also clears the chosen preset
   - `ws.newId(type)`: ids are never reused within a session, even after delete, undo or load, so engines can key
     state by id
   - `ws.beginTransient()` / `ws.setTransient(doc)` / `ws.endTransient(commit)`: a drag or slider, one step at the end
5. Read toolbar state with `useUi((s) => s.running)`, or `uiStore.getState()` in a loop: `running`, `speed`
   (0.2-3.0), `showFlow`, `electronFlow`, and `resetToken` (bumped by the reset button).

## Behaviour

- **Undo**: snapshot based, 35 steps per lab. Covers drag moves, rotation, parameter edits, placing, delete, paste,
  cut, activate, preset, load and blank board. Typing in one field within 0.8 s is one step. Edits that change
  nothing (dragging back to the start, clearing an empty board) add no step. Edits are refused while a drag is in
  progress, so a key pressed mid-drag can't split it.
- **Selection**: click, Shift+click toggles, drag on empty space box-selects (centre inside), Ctrl+A, Delete removes
  the selection and anything that references it. Moves snap to the 20 px grid.
- **Clipboard**: shared across labs but pastes only into the lab it was copied in. Each paste of the same clip lands
  40 px further. Duplicate copies in place +40 px and does not replace the clipboard. Cut removes exactly what it
  copied plus wires attached to it; a selected wire whose ends weren't selected is neither copied nor removed.
- **Pointer**: mouse left drag on a part moves it, on empty space box-selects; right or middle drag pans; wheel
  zooms around the cursor, in proportion to the scroll amount (one mouse notch = 1.1x; trackpads zoom smoothly;
  horizontal scroll does not zoom). Touch: one finger on a part moves it, on empty space pans; press and hold 450 ms then drag
  box-selects; two fingers pinch-zoom and pan. With a palette tool active, a click places and a drag pans. Escape
  cancels the current gesture (a half-done drag snaps back). Window blur and lost pointer capture forget tracked
  pointers. The canvas follows devicePixelRatio changes (moving to another screen, browser zoom).
- **Keyboard**: physical key codes, so shortcuts work on a Hebrew layout. R rotates when anything is selected and
  only picks the lab's R tool when nothing is. Ignored while typing in a field, inside a
  dialog, and Space/Enter on a focused button. Ctrl+C/X with page text selected is left to the browser.
- **Panels**: below 1080 px they float over the board, start closed, and opening one closes the other.
- **Save/load**: `{ app: 'glab', version: 1, lab, items }`. A file from another lab switches to that lab and loads
  there. Unreadable files and opening a file during a drag show an error and leave the board and view alone.
- **Presets**: the chosen preset and its explanation are kept per lab and survive tab switches.

## Performance

Measured with vitest in Node on the demo items, two runs, on the development machine, before the review fixes
(those don't touch the measured paths except one extra comparison per drag event). JavaScript side only:
the canvas drawing calls go to a no-op context, so GPU raster time is not included.

| Items | Index rebuild per board change | Hover hit test | Draw calls for all items | Drag move event (10% selected) | Undo + redo |
| --- | --- | --- | --- | --- | --- |
| 100 | 10 µs | 7-8 µs | 36-41 µs | 5-6 µs | 11-12 µs |
| 500 | 36-50 µs | 20-22 µs | 117-132 µs | 12 µs | 37-40 µs |
| 2000 | 240-282 µs | 103-123 µs | 544-578 µs | 57-70 µs | 153-195 µs |

- A drag frame costs move + index rebuild + draw: about 0.2 ms of script at 500 items, against a 16.7 ms frame.
- The canvas redraws only when the board, camera, selection or toolbar state changes, or every frame while the
  simulation runs (`sim` labs). Idle frames return after one check.
- Grid: one path per dot colour, about 5,300 dots on a 1920x1080 view at zoom 1, none below zoom 0.4 (estimate,
  unmeasured raster cost).
- Undo memory: each step keeps a reference to the previous board; unchanged items are shared. 35 steps at 500 items
  hold 17,500 array slots, about 137 KiB of pointers, plus the items that changed (measured count, 8 bytes per slot
  assumed).
- Allocations per drag move event: one new items array and the moved items; per frame while drawing: none from the
  workspace itself (the draw info object is reused).

## Deferred

- Lab content: real parts, wiring, two-terminal parts drawn by dragging, the per-lab dock graphs.
- The hover card re-renders when the hovered item is edited or deleted. Live simulation values that live outside the
  board need the lab's readout component to subscribe to its engine itself.
- Long-press gives no visual feedback before the box appears.
- Arduino 3D and PLC need their own views; they can reuse the toolbar, panels, dock, toasts and shortcuts but not the
  2D canvas.

## Decisions

Choices still open for review (also in `docs/decisions.md`, section 5); each is cheap to change.

| # | Chosen | Alternatives | Cost to change |
| --- | --- | --- | --- |
| 1 | Touch: one finger on empty space pans; press and hold 450 ms, then drag, box-selects; two fingers pinch and pan | One finger box-selects and only two fingers pan (closest to the prototype); or a select/pan toggle in the toolbar | About 10 lines in `gestures.ts` plus tests |
| 2 | Phone toolbar (below 768 px): one scrolling row, icons only, labels kept for screen readers | Wrap onto several rows with labels (prototype); a "more" menu | CSS only for wrapping; about a day for a menu |
| 3 | Palette at the inline start, inspector at the inline end: right and left in Hebrew, mirrored in English | Fixed sides in both languages, as in the Hebrew prototype | CSS only |
| 4 | Play/pause, speed and flow toggles are shared by all labs (as in the prototype) | One set per lab | Move five fields from `uiStore` to the per-lab store |
| 5 | Clicking a part (switch, node) to toggle it is an undo step | Not recorded, as in the prototype, so using a running circuit doesn't fill the history | One line in `gestures.ts` |
| 6 | Duplicate leaves the clipboard alone | Duplicate overwrites the clipboard (prototype) | One line |
| 7 | Clicking one item of a multi-selection without dragging selects just that item | Keep the group selected (prototype) | One line |
| 8 | Wheel zooms around the cursor | Around the view centre (prototype) | One line |
| 9 | Install dialog rewritten for the hosted site (browser menu install, Add to Home Screen); no install prompt or offline mode | Add a web app manifest and a service worker for a real install button and offline use | About half a day |
| 10 | Key names in the shortcut help (Esc, Shift, Delete, Space) stay in English in both languages, as printed on keyboards and in the prototype | Translate them | Add keys to `he.ts`/`en.ts` |
| 11 | Demo items shown on the analog tab, the default route | Any other lab tab | One import |
| 12 | With a palette tool active, a drag on the board pans (click still places) | Box select as with the select tool; place by dragging out a size; let each lab's adapter decide | A few lines in `gestures.ts` (`pending` case) |
| 13 | Cut removes only what it copied, plus wires attached to removed parts (they would point at nothing) | Remove the whole selection, including wires that weren't copied | One call in `store.ts` `cut` |
| 14 | Ids inside an opened file are kept as saved; only ids the workspace creates are guaranteed new for the session | Rename loaded ids that clash with ids used earlier in the session | Remap in `parseItems` handling, about 20 lines |
| 15 | Files saved by the old single-file prototype (`{ version: 2, tab, items, connections }`) are rejected as unreadable | A converter per lab from the prototype's item shapes | Per lab, once its item types exist |
| 16 | Loading or clearing the board resets the preset choice; undo does not bring the choice back | Track the preset in undo history | Store the id in each snapshot |
