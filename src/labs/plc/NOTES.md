# PLC ladder lab: build notes

Spec: `docs/feature-inventory.md` rows P1-P12. Engine: `src/engines/plc/` (unchanged by this lab).

## Files

| File | What |
| --- | --- |
| `model.ts` | Program in a workspace store (undo only), selection, runtime (memory, power flow, RUN/STOP, 50 ms scan) |
| `actions.ts` | Toolbar and palette actions, preset load, save/load |
| `fileio.ts` | Save file build/read; loaded rungs go through `normalizeProgram` |
| `deepEqual.ts` | Value comparison: repaired-file check, and skipping undo steps for edits that change nothing |
| `Ladder.tsx` | Ladder view with live power flow and timer/counter values |
| `Panels.tsx` | Palette (presets, theory, 12 instructions), cell editor, I/O and status |
| `PlantDock.tsx`, `drawPlant.ts` | Plant canvas in the workspace bottom dock; its animation frame also drives the scan and skips drawing when nothing changed |
| `IlDialog.tsx` | IL export with copy |

## Decisions

The lab's choices are in `docs/decisions.md`, section 3 ("Phase 3: PLC lab screen").

Save file: the workspace envelope `{app, version: 1, lab: 'plc', items: {rungs, plantMode, presetId}}`. Everything
sits inside `items`, because a hand-over from another lab passes only `items`. A bare rung array is also read.
