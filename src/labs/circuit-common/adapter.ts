import { createWorkspace, type LabAdapter, type WorkspaceApi } from '../../workspace'
import { drawPart } from './draw'
import { drawPress } from './dragToDraw'
import { activatePart, createPart, parseParts, partBounds, partHit, rotatePart, translatePart, type Part } from './geometry'
import type { CircuitRuntime } from './runtime'

/** The workspace adapter for circuit parts; drawing reads live values from the lab's runtime. */
export function createCircuitAdapter(labId: 'analog' | 'digital', rt: CircuitRuntime): LabAdapter<Part> {
  return {
    labId,
    bounds: (p) => partBounds(p),
    hitTest: (p, at, tol) => partHit(p, at, tol),
    // Wires under parts, so a click on a part's lead picks the part.
    layer: (p) => (p.type === 'wire' ? 0 : 1),
    translate: translatePart,
    rotate: rotatePart,
    withIds: (p, id) => ({ ...p, id }),
    create: createPart,
    activate: activatePart,
    press: drawPress,
    draw: (ctx, p, info) => {
      // Values and units read left to right; the canvas would otherwise inherit the page's RTL.
      const dir = ctx.direction
      ctx.direction = 'ltr'
      try {
        drawPart(ctx, p, info, rt)
      } finally {
        ctx.direction = dir
      }
    },
    parseItems: parseParts,
  }
}

/** The lab's workspace. A preset, file load or blank board restarts the simulation, dropping the probe, truth table and sim time. */
export function createCircuitWorkspace(labId: 'analog' | 'digital', rt: CircuitRuntime, initialItems: Part[]): WorkspaceApi<Part> {
  const ws = createWorkspace<Part>(createCircuitAdapter(labId, rt), { initialItems })
  ws.onBoardReplaced(() => rt.restart())
  return ws
}
