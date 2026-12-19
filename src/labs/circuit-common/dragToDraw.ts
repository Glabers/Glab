import { GRID, snap, type Point, type PressContext, type PressHandler } from '../../workspace'
import { createPart, isTwoTerminal, spanPart, type Part, type PartType } from './geometry'

const snapPoint = (p: Point): Point => ({ x: snap(p.x), y: snap(p.y) })

/**
 * Wires and two-terminal parts are drawn by dragging from one end to the other while such a tool is picked.
 * A drag of at least one grid step draws the part as one undo step; a plain click places a part (not a wire) at
 * the default length. The workspace cancels the drawing on a second finger (which then pinches) or Escape.
 */
export function drawPress(ctx: PressContext<Part>): PressHandler | null {
  const { ws } = ctx
  if (!isTwoTerminal(ctx.tool) || ws.busy()) return null
  const tool = ctx.tool as PartType
  const start = snapPoint(ctx.world)
  const id = ws.newId(tool)
  const base = ws.doc().items
  let end = start
  const long = () => Math.hypot(end.x - start.x, end.y - start.y) >= GRID
  ws.beginTransient()

  return {
    move: (p) => {
      const next = snapPoint(p)
      if (next.x === end.x && next.y === end.y) return
      end = next
      ws.setTransient({ items: long() ? [...base, spanPart(tool, start, end, id)] : base })
    },
    up: () => {
      if (long()) {
        ws.endTransient(true)
        ws.setSelection(new Set([id]))
        return
      }
      ws.endTransient(false)
      if (tool === 'wire') return
      const part = createPart(tool, start, id)
      if (part) ws.addItem(part)
    },
    cancel: () => ws.endTransient(false),
  }
}
