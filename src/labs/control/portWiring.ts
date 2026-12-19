import { SELECT_TOOL, type Point, type PressContext, type PressHandler } from '../../workspace'
import { drawState } from './labState'
import { hitPort, withConnection, type ControlItem } from './model'

/** Port pick radius in screen pixels; fingers get more room. */
export const PORT_PICK_PX = 10
const PORT_PICK_TOUCH_PX = 18

/** Drag from an output port to an input port to draw a line, as one undo step that keeps the chosen preset.
 * A press anywhere else is left to the workspace (select, move, pan). */
export function portPress(ctx: PressContext<ControlItem>): PressHandler | null {
  const { ws } = ctx
  if (ctx.tool !== SELECT_TOOL || ws.busy()) return null
  const tol = (ctx.pointerType === 'touch' ? PORT_PICK_TOUCH_PX : PORT_PICK_PX) / ctx.zoom
  const hit = hitPort(ws.doc().items, ctx.world, tol, 'out')
  if (hit?.kind !== 'out') return null
  const from = hit.blockId
  drawState.draft = { from, to: ctx.world, target: null }
  drawState.hoverPort = null
  ctx.redraw()

  const inputAt = (p: Point) => {
    const h = hitPort(ws.doc().items, p, tol, 'in')
    return h?.kind === 'in' ? h : null
  }
  return {
    move: (p) => {
      const h = inputAt(p)
      drawState.draft = { from, to: p, target: h && h.blockId !== from ? { blockId: h.blockId, port: h.port } : null }
      ctx.redraw()
    },
    up: (p) => {
      drawState.draft = null
      const h = inputAt(p)
      const next = h ? withConnection(ws.doc().items, from, h.blockId, h.port, ws.newId('conn')) : null
      if (next) ws.editItems(next)
      ctx.redraw()
    },
    cancel: () => {
      drawState.draft = null
      ctx.redraw()
    },
  }
}
