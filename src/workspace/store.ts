import { createStore, type StoreApi } from 'zustand/vanilla'
import { useStore } from 'zustand'
import { fitCamera, snap, unionRects, type ViewSize } from './geometry'
import * as hist from './history'
import { copyItems, deleteItems, idFactory, mapItems, PASTE_OFFSET, pasteItems } from './edit'
import { drawOrder, EMPTY_SELECTION, pruneSelection, selectAll, type Selection } from './selection'
import { uiStore } from './uiStore'
import type { Camera, Doc, LabAdapter, Point, Rect, WorkspaceItem } from './types'

export const SELECT_TOOL = 'select'

export interface WorkspaceState<I extends WorkspaceItem> {
  history: hist.History<Doc<I>>
  selection: Selection
  camera: Camera
  tool: string
  hoveredId: string | null
  /** Live box-select rectangle in world units, drawn by the canvas. */
  box: Rect | null
  /** Canvas size in CSS pixels, set by the canvas view. */
  view: ViewSize
  /** Preset chosen in the palette ('' = none); kept per lab so it survives tab switches. */
  presetId: string
}

export interface EditOptions {
  /** Edits with the same key in quick succession (typing in one field) become one undo step. */
  coalesceKey?: string
}

export interface WorkspaceOptions<I extends WorkspaceItem> {
  initialItems?: readonly I[]
  historyLimit?: number
  now?: () => number
}

export interface DocIndex<I extends WorkspaceItem> {
  byId: ReadonlyMap<string, I>
  order: readonly number[]
}

/** The per-lab workspace: board, selection, undo history and camera. Create it once at module level so it survives tab switches. */
export interface Workspace<I extends WorkspaceItem> {
  readonly adapter: LabAdapter<I>
  readonly store: StoreApi<WorkspaceState<I>>
  doc(): Doc<I>
  index(doc?: Doc<I>): DocIndex<I>
  selectedItems(): I[]

  /** Replaces the whole board as one undo step (load, preset, blank board) and clears the chosen preset. Returns false when refused mid-drag or unchanged. */
  setItems(items: readonly I[], opts?: EditOptions): boolean
  /** Records an edit of several items as one undo step. Unlike setItems it keeps the chosen preset and is not a board replace. Returns false when refused mid-drag or unchanged. */
  editItems(items: readonly I[], opts?: EditOptions): boolean
  /** Calls back after setItems replaced the board (preset, blank board, file load); not on undo or other edits. Returns an unsubscribe. */
  onBoardReplaced(listener: (items: readonly I[]) => void): () => void
  setPreset(id: string): void
  updateItem(id: string, fn: (item: I) => I, opts?: EditOptions): void
  addItem(item: I): void
  /** Places a new item from the palette tool at a world point (snapped). Returns it or null. */
  createAt(toolId: string, at: Point): I | null
  newId(type: string): string
  deleteSelection(): number
  rotateSelection(): boolean

  setSelection(sel: Selection): void
  selectAll(): void

  undo(): void
  redo(): void
  /** True while a gesture (drag) is in progress; edits are refused until it ends. */
  busy(): boolean
  /** Starts a gesture whose intermediate states (a drag) should not each become an undo step. */
  beginTransient(): void
  setTransient(doc: Doc<I>): void
  /** Ends the gesture: commit=true records start→end as one step, false restores the start. */
  endTransient(commit: boolean): void
  /** The canvas registers how to drop its pointer gesture; Escape calls cancelGesture. */
  setGestureCanceller(cancel: (() => void) | null): void
  cancelGesture(): void

  copy(): number
  cut(): number
  paste(): number
  duplicate(): number

  setCamera(cam: Camera): void
  /** Fits the camera to the board in the current view. */
  fit(): void
  setView(view: ViewSize): void
  setTool(tool: string): void
  setHovered(id: string | null): void
  setBox(box: Rect | null): void
}

export function createWorkspace<I extends WorkspaceItem>(
  adapter: LabAdapter<I>,
  options: WorkspaceOptions<I> = {},
): Workspace<I> {
  const now = options.now ?? Date.now
  const limit = options.historyLimit ?? hist.DEFAULT_HISTORY_LIMIT
  const store = createStore<WorkspaceState<I>>(() => ({
    history: hist.createHistory<Doc<I>>({ items: options.initialItems ?? [] }),
    selection: EMPTY_SELECTION,
    camera: { x: 0, y: 0, zoom: 1 },
    tool: SELECT_TOOL,
    hoveredId: null,
    box: null,
    view: { w: 800, h: 600 },
    presetId: '',
  }))

  const indexCache = new WeakMap<Doc<I>, DocIndex<I>>()
  let transientBase: Doc<I> | null = null
  let gestureCanceller: (() => void) | null = null
  const replaceListeners = new Set<(items: readonly I[]) => void>()
  // Every id seen this session (initial, created, pasted, loaded). Grows only with ids that existed.
  const seenIds = new Set((options.initialItems ?? []).map((it) => it.id))
  const nextId = idFactory(seenIds)

  const get = () => store.getState()
  const doc = () => get().history.present

  function index(d: Doc<I> = doc()): DocIndex<I> {
    let ix = indexCache.get(d)
    if (!ix) {
      ix = { byId: new Map(d.items.map((it) => [it.id, it])), order: drawOrder(d, adapter) }
      indexCache.set(d, ix)
    }
    return ix
  }

  function setHistory(history: hist.History<Doc<I>>, selection?: Selection) {
    const s = get()
    if (history === s.history && selection === undefined) return
    const sel = pruneSelection(selection ?? s.selection, history.present)
    store.setState({ history, selection: sel })
  }

  /** Records `next` as an undo step. Refused mid-gesture (a key pressed during a drag) and skipped when nothing changed. */
  function commitDoc(next: Doc<I>, opts: EditOptions = {}, selection?: Selection): boolean {
    if (transientBase) return false
    if (sameItems(next, doc())) {
      if (selection) ws.setSelection(selection)
      return false
    }
    for (const it of next.items) seenIds.add(it.id)
    setHistory(hist.commit(get().history, next, { coalesceKey: opts.coalesceKey, now: now(), limit }), selection)
    return true
  }

  function pasteClip(items: readonly I[], offset: number): number {
    const { doc: next, ids } = pasteItems(doc(), items, offset, offset, adapter, nextId)
    if (ids.length === 0 || !commitDoc(next, {}, new Set(ids))) return 0
    return ids.length
  }

  const ws: Workspace<I> = {
    adapter,
    store,
    doc,
    index,
    selectedItems: () => {
      const sel = get().selection
      return doc().items.filter((it) => sel.has(it.id))
    },

    setItems: (items, opts) => {
      const ok = commitDoc({ items }, opts)
      if (!ok) return false
      store.setState({ presetId: '' })
      for (const listener of [...replaceListeners]) listener(items)
      return true
    },
    editItems: (items, opts) => commitDoc({ items }, opts),
    onBoardReplaced: (listener) => {
      replaceListeners.add(listener)
      return () => void replaceListeners.delete(listener)
    },
    setPreset: (presetId) => store.setState({ presetId }),
    updateItem: (id, fn, opts) => {
      const next = mapItems(doc(), new Set([id]), fn)
      commitDoc(next, opts)
    },
    addItem: (item) => void commitDoc({ items: [...doc().items, item] }, {}, new Set([item.id])),
    createAt: (toolId, at) => {
      if (!adapter.create) return null
      const item = adapter.create(toolId, { x: snap(at.x), y: snap(at.y) }, ws.newId(toolId))
      if (item) ws.addItem(item)
      return item
    },
    newId: (type) => nextId(type),
    deleteSelection: () => {
      const sel = get().selection
      if (sel.size === 0) return 0
      const before = doc().items.length
      const next = deleteItems(doc(), sel, adapter)
      return commitDoc(next, {}, EMPTY_SELECTION) ? before - next.items.length : 0
    },
    rotateSelection: () => {
      const rotate = adapter.rotate
      if (!rotate) return false
      const next = mapItems(doc(), get().selection, (it) => rotate(it))
      return commitDoc(next)
    },

    setSelection: (sel) => store.setState({ selection: pruneSelection(sel, doc()) }),
    selectAll: () => store.setState({ selection: selectAll(doc()) }),

    undo: () => {
      if (transientBase) return
      setHistory(hist.undo(get().history))
    },
    redo: () => {
      if (transientBase) return
      setHistory(hist.redo(get().history))
    },
    busy: () => transientBase !== null,
    setGestureCanceller: (cancel) => {
      gestureCanceller = cancel
    },
    cancelGesture: () => gestureCanceller?.(),
    beginTransient: () => {
      transientBase = doc()
    },
    setTransient: (next) => {
      if (!transientBase) return
      store.setState((s) => ({ history: { ...s.history, present: next } }))
    },
    endTransient: (shouldCommit) => {
      const base = transientBase
      if (!base) return
      transientBase = null
      const h = get().history
      if (shouldCommit && !sameItems(base, h.present)) setHistory(hist.commitFrom(h, base, h.present, { now: now(), limit }))
      else setHistory({ ...h, present: base })
    },

    copy: () => {
      const items = copyItems(doc(), get().selection, adapter)
      if (items.length === 0) return 0
      uiStore.setState({ clipboard: { labId: adapter.labId, items }, pasteCount: 0 })
      return items.length
    },
    // Removes exactly what was copied, plus wires attached to it (they would dangle). A selected wire whose ends
    // were not selected is neither copied nor removed.
    cut: () => {
      if (transientBase) return 0
      const items = copyItems(doc(), get().selection, adapter)
      if (items.length === 0) return 0
      uiStore.setState({ clipboard: { labId: adapter.labId, items }, pasteCount: 0 })
      commitDoc(deleteItems(doc(), new Set(items.map((it) => it.id)), adapter), {}, EMPTY_SELECTION)
      return items.length
    },
    paste: () => {
      const clip = uiStore.getState().clipboard
      if (!clip || clip.labId !== adapter.labId) return 0
      const count = uiStore.getState().pasteCount + 1
      const n = pasteClip(clip.items as readonly I[], PASTE_OFFSET * count)
      if (n > 0) uiStore.setState({ pasteCount: count })
      return n
    },
    duplicate: () => pasteClip(copyItems(doc(), get().selection, adapter), PASTE_OFFSET),

    setCamera: (camera) => store.setState({ camera }),
    fit: () => {
      const { byId } = index()
      store.setState({ camera: fitCamera(unionRects(doc().items.map((it) => adapter.bounds(it, byId))), get().view) })
    },
    setView: (view) => store.setState({ view }),
    setTool: (tool) => store.setState({ tool }),
    setHovered: (id) => {
      if (get().hoveredId !== id) store.setState({ hoveredId: id })
    },
    setBox: (box) => store.setState({ box }),
  }
  return ws
}

/** Same items in the same order: an edit that changed nothing (dragging only a wire, clearing an empty board). */
function sameItems<I extends WorkspaceItem>(a: Doc<I>, b: Doc<I>): boolean {
  if (a === b) return true
  if (a.items.length !== b.items.length) return false
  return a.items.every((it, i) => it === b.items[i])
}

export function useWorkspace<I extends WorkspaceItem, T>(ws: Workspace<I>, selector: (s: WorkspaceState<I>) => T): T {
  return useStore(ws.store, selector)
}
