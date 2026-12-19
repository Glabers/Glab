import { rectCenter, rectContains } from './geometry'
import type { Doc, LabAdapter, Point, Rect, WorkspaceItem } from './types'

export type Selection = ReadonlySet<string>
export const EMPTY_SELECTION: Selection = new Set()

/** Selection after pressing on `id` (null = empty space). Pressing an already selected item keeps the group so it can be dragged. */
export function pressSelect(sel: Selection, id: string | null, shift: boolean): Selection {
  if (id === null) return shift ? sel : EMPTY_SELECTION
  if (shift) {
    const next = new Set(sel)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  }
  return sel.has(id) ? sel : new Set([id])
}

export function selectAll<I extends WorkspaceItem>(doc: Doc<I>): Selection {
  return new Set(doc.items.map((it) => it.id))
}

/** Drops ids that no longer exist (after undo, delete or load). Returns the same set when nothing changed. */
export function pruneSelection<I extends WorkspaceItem>(sel: Selection, doc: Doc<I>): Selection {
  if (sel.size === 0) return sel
  const ids = new Set(doc.items.map((it) => it.id))
  let changed = false
  for (const id of sel) if (!ids.has(id)) changed = true
  return changed ? new Set([...sel].filter((id) => ids.has(id))) : sel
}

/** Items whose bounds centre lies inside `box`, added to `base`. */
export function boxSelect<I extends WorkspaceItem>(
  base: Selection,
  doc: Doc<I>,
  box: Rect,
  adapter: LabAdapter<I>,
  byId: ReadonlyMap<string, I>,
): Selection {
  const next = new Set(base)
  for (const it of doc.items) {
    if (rectContains(box, rectCenter(adapter.bounds(it, byId)))) next.add(it.id)
  }
  return next
}

/** Indexes of items in draw order: by layer, then by position in the doc. */
export function drawOrder<I extends WorkspaceItem>(doc: Doc<I>, adapter: LabAdapter<I>): number[] {
  const idx = doc.items.map((_, i) => i)
  if (!adapter.layer) return idx
  const layers = doc.items.map((it) => adapter.layer!(it))
  return idx.sort((a, b) => layers[a] - layers[b] || a - b)
}

/** Topmost item under `p`, walking the draw order backwards. */
export function hitTest<I extends WorkspaceItem>(
  doc: Doc<I>,
  order: readonly number[],
  p: Point,
  tolerance: number,
  adapter: LabAdapter<I>,
  byId: ReadonlyMap<string, I>,
): I | null {
  for (let k = order.length - 1; k >= 0; k--) {
    const it = doc.items[order[k]]
    const hit = adapter.hitTest
      ? adapter.hitTest(it, p, tolerance, byId)
      : rectContains(adapter.bounds(it, byId), p, tolerance)
    if (hit) return it
  }
  return null
}
