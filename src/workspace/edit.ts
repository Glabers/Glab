import { GRID } from './geometry'
import type { Doc, LabAdapter, WorkspaceItem } from './types'

/** Each repeated paste of the same clip lands this much further away (two grid steps, as in the prototype). */
export const PASTE_OFFSET = GRID * 2

export interface Clip<I extends WorkspaceItem> {
  labId: string
  items: readonly I[]
}

/** Ids of `ids` plus every item that (transitively) references one of them. */
export function withDependents<I extends WorkspaceItem>(
  doc: Doc<I>,
  ids: ReadonlySet<string>,
  adapter: LabAdapter<I>,
): Set<string> {
  const out = new Set(ids)
  if (!adapter.refs) return out
  let grew = true
  while (grew) {
    grew = false
    for (const it of doc.items) {
      if (!out.has(it.id) && adapter.refs(it).some((r) => out.has(r))) {
        out.add(it.id)
        grew = true
      }
    }
  }
  return out
}

export function deleteItems<I extends WorkspaceItem>(doc: Doc<I>, ids: ReadonlySet<string>, adapter: LabAdapter<I>): Doc<I> {
  if (ids.size === 0) return doc
  const gone = withDependents(doc, ids, adapter)
  return { items: doc.items.filter((it) => !gone.has(it.id)) }
}

/** The selected items plus connections whose every end is selected, in doc order. */
export function copyItems<I extends WorkspaceItem>(doc: Doc<I>, ids: ReadonlySet<string>, adapter: LabAdapter<I>): I[] {
  return doc.items.filter((it) => {
    if (ids.has(it.id)) {
      const refs = adapter.refs?.(it) ?? []
      return refs.every((r) => ids.has(r))
    }
    const refs = adapter.refs?.(it) ?? []
    return refs.length > 0 && refs.every((r) => ids.has(r))
  })
}

/**
 * Id generator that never returns an id in `taken` and adds each one it returns. Pass a set that lives as long as the
 * session (every id ever seen) so a deleted id is never handed out again: engines key their state by id.
 */
export function idFactory(taken: Set<string>, counters = new Map<string, number>()): (type: string) => string {
  return (type) => {
    let n = counters.get(type) ?? 1
    let id = `${type}_${n}`
    while (taken.has(id)) id = `${type}_${++n}`
    counters.set(type, n + 1)
    taken.add(id)
    return id
  }
}

/** Adds copies of `items` with fresh ids, references remapped, moved by (dx, dy). Returns the new doc and new ids. */
export function pasteItems<I extends WorkspaceItem>(
  doc: Doc<I>,
  items: readonly I[],
  dx: number,
  dy: number,
  adapter: LabAdapter<I>,
  nextId: (type: string) => string,
): { doc: Doc<I>; ids: string[] } {
  if (items.length === 0) return { doc, ids: [] }
  const idMap = new Map(items.map((it) => [it.id, nextId(it.type)]))
  const mapRef = (old: string) => idMap.get(old) ?? old
  const added = items.map((it) => adapter.translate(adapter.withIds(it, idMap.get(it.id)!, mapRef), dx, dy))
  return { doc: { items: [...doc.items, ...added] }, ids: added.map((it) => it.id) }
}

export function mapItems<I extends WorkspaceItem>(doc: Doc<I>, ids: ReadonlySet<string>, fn: (it: I) => I): Doc<I> {
  let changed = false
  const items = doc.items.map((it) => {
    if (!ids.has(it.id)) return it
    const next = fn(it)
    if (next !== it) changed = true
    return next
  })
  return changed ? { items } : doc
}
