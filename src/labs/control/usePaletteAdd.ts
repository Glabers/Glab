import { useEffect } from 'react'
import { GRID, SELECT_TOOL, isNarrow, snap, ui, type Point, type WorkspaceApi } from '../../workspace'
import { isBlock, type ControlItem } from './model'

const STEP = GRID * 2

/** First snapped point from `start`, stepping down and right, that no block is already centred on. */
export function freeSpot(items: readonly ControlItem[], start: Point): Point {
  const p = { x: snap(start.x), y: snap(start.y) }
  for (let i = 0; i < 50 && items.some((it) => isBlock(it) && Math.abs(it.x - p.x) < STEP && Math.abs(it.y - p.y) < STEP); i++) {
    p.x += STEP
    p.y += STEP
  }
  return p
}

/** As in the prototype, picking a palette item adds the block at the view centre, selects it and returns to the
 * select tool, so it can be wired at once; on narrow screens the palette overlay closes. */
export function usePaletteAdd(ws: WorkspaceApi<ControlItem>) {
  useEffect(
    () =>
      ws.store.subscribe((s, prev) => {
        if (s.tool === prev.tool || s.tool === SELECT_TOOL) return
        ws.setTool(SELECT_TOOL)
        ws.createAt(s.tool, freeSpot(ws.doc().items, s.camera))
        if (isNarrow()) ui.setPaletteOpen(false, true)
      }),
    [ws],
  )
}
