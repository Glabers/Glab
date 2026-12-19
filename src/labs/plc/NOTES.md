# PLC ladder lab: build notes

Spec: `docs/feature-inventory.md` rows P1-P12. Engine: `src/engines/plc/` (unchanged by this lab).

## Files

| File | What |
| --- | --- |
| `model.ts` | Program in a workspace store (undo only), selection, runtime (memory, power flow, RUN/STOP, 50 ms scan) |
| `actions.ts` | Toolbar and palette actions, preset load, save/load |
| `fileio.ts` | Save file build/parse; loaded rungs go through `normalizeProgram` |
| `Ladder.tsx` | Ladder view with live power flow and timer/counter values |
| `Panels.tsx` | Palette (presets, theory, 12 instructions), cell editor, I/O and status |
| `PlantDock.tsx`, `drawPlant.ts` | Plant canvas; its animation frame also drives the scan |
| `IlDialog.tsx` | IL export with copy |

## Decisions for the user

| # | Chosen | Alternatives | Cost to change |
| --- | --- | --- | --- |
| 1 | Ladder drawn as HTML (buttons per cell), not on a canvas | Canvas like the other labs | Large (rewrite the view) |
| 2 | Undo through `createWorkspace`, with rungs as items plus one hidden "meta" item (plant, preset), so undoing a preset brings its plant and theory back | Lab-local undo; or preset outside undo (workspace decision 5.15) | Small |
| 3 | RUN/STOP is the PLC's own, starts in RUN, not the shared play button (as in the prototype) | Shared `ui.running` (decision 5.4) | Small |
| 4 | Space toggles RUN except while typing in a field or on a focused button | Always | One line |
| 5 | Plant-canvas labels stay in English in both languages, as in the prototype | Translate | Add ~12 keys |
| 6 | Preset rung comments are copied in the language active when the preset was loaded; switching language later does not retranslate them (they are user-editable program text). Names, theory and address labels follow the language | Retranslate comments on language switch until edited | Medium |
| 7 | "Clear all" keeps the plant and preset labels, as in the prototype | Also drop the preset | One line |
| 8 | "OR branch" button adds the seal-in branch, or removes all branches of the rung when it has some (label changes) | Separate add/remove per branch | Small |
| 9 | Power colouring shows only for the program it was scanned for; after an edit while stopped, the ladder is grey until the next scan | Keep stale colouring (prototype) | One line |
| 10 | Save file uses the workspace envelope `{app, version: 1, lab: 'plc', items: rungs, plc: {plantMode, presetId}}`; a repaired load shows "damaged values were repaired" | Reject damaged files (decision 3.9) | Small |
| 11 | A frame longer than 50 ms counts as 50 ms (tab in background), as in the prototype | Catch up | One line |
| 12 | The program is not kept across page reloads (only across tab switches) | Persist to localStorage | Small |

## Workspace changes needed

1. `src/workspace/index.ts` does not export the stylesheet, `ToolButton`, `SidePanel`, `Toasts`, the narrow-layout query, or the shortcut resolver. The lab imports `../../workspace/workspace.css` directly and repeats small copies of the others.
2. Phone toolbar: `.ws-btn-label` is absolutely positioned and escapes the scrolling toolbar, so the page scrolls sideways (measured: analog lab `main` scrollWidth 788 vs 390 at 390 px). Fix: `position: relative` on `.ws-toolbar`. The PLC lab applies this locally.
3. `takePendingLoad` / `setPendingLoad` aren't exported, so a PLC file opened from another lab can't be handed to the PLC lab, and the PLC lab can't hand other labs' files on (it shows a toast instead).
