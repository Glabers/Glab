import { rectFromPoints, screenToWorld, snap, zoomAt } from './geometry'
import { boxSelect, hitTest, pressSelect, type Selection } from './selection'
import { SELECT_TOOL, type Workspace } from './store'
import type { Camera, Point, PressHandler, WorkspaceItem } from './types'

export interface PointerInput {
  id: number
  /** Position relative to the canvas, in CSS pixels. */
  sx: number
  sy: number
  button: number
  shift: boolean
  pointerType: string
}

/** Hold this long on empty space before dragging to box-select with a finger; a quicker drag pans. */
export const TOUCH_BOX_HOLD_MS = 450
/** Screen distance a finger or mouse must travel before a press counts as a drag. */
const DRAG_SLOP_PX = 6
/** Pick radius in screen pixels, converted to world units at the current zoom. */
const HIT_TOLERANCE_PX = 6
/** Zoom factor for one mouse-wheel notch (about 100px of deltaY); trackpads send smaller deltas and zoom smoothly. */
const WHEEL_STEP = 1.1
const WHEEL_NOTCH_PX = 100

type Gesture<I extends WorkspaceItem> =
  | { kind: 'idle' }
  | { kind: 'pan'; start: Point; cam: Camera }
  | { kind: 'pinch'; ids: [number, number]; dist: number; mid: Point; cam: Camera }
  /** Pressed on empty space; becomes pan, box or a placement once we know more. */
  | { kind: 'pending'; start: Point; at: number; shift: boolean; touch: boolean }
  | { kind: 'box'; start: Point; base: Selection }
  /** A press the lab's adapter claimed. */
  | { kind: 'lab'; id: number; handler: PressHandler }
  | {
      kind: 'move'
      startSnap: Point
      orig: Map<string, I>
      clicked: I
      shift: boolean
      moved: boolean
      startScreen: Point
    }

export interface GestureHost {
  now(): number
  /** Repaints the canvas; handed to lab press gestures. */
  redraw?(): void
}

/** Turns raw pointer events on the canvas into selection, move, pan, zoom and placement. */
export class GestureController<I extends WorkspaceItem> {
  private readonly pointers = new Map<number, Point>()
  private gesture: Gesture<I> = { kind: 'idle' }
  private readonly ws: Workspace<I>
  private readonly host: GestureHost

  constructor(ws: Workspace<I>, host: GestureHost) {
    this.ws = ws
    this.host = host
  }

  /** Pinch baseline from the first two fingers down, at the current camera. */
  private startPinch() {
    const [[ia, a], [ib, b]] = [...this.pointers.entries()]
    this.gesture = {
      kind: 'pinch',
      ids: [ia, ib],
      dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      cam: this.ws.store.getState().camera,
    }
  }

  get mode(): Gesture<I>['kind'] {
    return this.gesture.kind
  }

  private world(p: Point): Point {
    return screenToWorld(p, this.ws.store.getState().camera, this.ws.store.getState().view)
  }

  down(e: PointerInput) {
    const p = { x: e.sx, y: e.sy }
    this.pointers.set(e.id, p)
    if (this.pointers.size === 2) {
      this.abort()
      this.startPinch()
      return
    }
    if (this.pointers.size > 2) return

    const state = this.ws.store.getState()
    if (e.button === 1 || e.button === 2) {
      this.gesture = { kind: 'pan', start: p, cam: state.camera }
      return
    }
    if (e.button !== 0) return

    const w = this.world(p)
    const handler = this.ws.adapter.press?.({
      ws: this.ws,
      world: w,
      tool: state.tool,
      pointerType: e.pointerType,
      shift: e.shift,
      zoom: state.camera.zoom,
      redraw: () => this.host.redraw?.(),
    })
    if (handler) {
      this.gesture = { kind: 'lab', id: e.id, handler }
      return
    }
    const doc = this.ws.doc()
    const { byId, order } = this.ws.index(doc)
    const hit =
      state.tool === SELECT_TOOL
        ? hitTest(doc, order, w, HIT_TOLERANCE_PX / state.camera.zoom, this.ws.adapter, byId)
        : null
    if (hit) {
      const sel = pressSelect(state.selection, hit.id, e.shift)
      this.ws.setSelection(sel)
      if (!sel.has(hit.id)) return
      const orig = new Map(doc.items.filter((it) => sel.has(it.id)).map((it) => [it.id, it]))
      this.ws.beginTransient()
      this.gesture = {
        kind: 'move',
        startSnap: { x: snap(w.x), y: snap(w.y) },
        orig,
        clicked: hit,
        shift: e.shift,
        moved: false,
        startScreen: p,
      }
      return
    }
    this.gesture = { kind: 'pending', start: p, at: this.host.now(), shift: e.shift, touch: e.pointerType === 'touch' }
  }

  move(e: PointerInput) {
    const p = { x: e.sx, y: e.sy }
    if (this.pointers.has(e.id)) this.pointers.set(e.id, p)
    const g = this.gesture
    const view = this.ws.store.getState().view

    switch (g.kind) {
      case 'idle': {
        if (e.pointerType !== 'mouse') return
        const doc = this.ws.doc()
        const { byId, order } = this.ws.index(doc)
        const zoom = this.ws.store.getState().camera.zoom
        const hit = hitTest(doc, order, this.world(p), HIT_TOLERANCE_PX / zoom, this.ws.adapter, byId)
        this.ws.setHovered(hit?.id ?? null)
        return
      }
      case 'pan':
        this.ws.setCamera({ ...g.cam, x: g.cam.x - (p.x - g.start.x) / g.cam.zoom, y: g.cam.y - (p.y - g.start.y) / g.cam.zoom })
        return
      case 'lab':
        if (e.id === g.id) g.handler.move(this.world(p))
        return
      case 'pinch': {
        const a = this.pointers.get(g.ids[0])
        const b = this.pointers.get(g.ids[1])
        if (!a || !b) return
        const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        // Zoom around the starting midpoint, then follow the midpoint so two fingers also pan.
        const zoomed = zoomAt(g.cam, g.mid, g.cam.zoom * (dist / g.dist), view)
        this.ws.setCamera({ ...zoomed, x: zoomed.x - (mid.x - g.mid.x) / zoomed.zoom, y: zoomed.y - (mid.y - g.mid.y) / zoomed.zoom })
        return
      }
      case 'pending': {
        if (Math.hypot(p.x - g.start.x, p.y - g.start.y) < DRAG_SLOP_PX) return
        const held = this.host.now() - g.at >= TOUCH_BOX_HOLD_MS
        // With a placement tool, a click places and a drag pans; box select belongs to the select tool.
        const placing = this.ws.store.getState().tool !== SELECT_TOOL
        if (placing || (g.touch && !held)) {
          this.gesture = { kind: 'pan', start: g.start, cam: this.ws.store.getState().camera }
        } else {
          const base = g.shift ? this.ws.store.getState().selection : new Set<string>()
          this.gesture = { kind: 'box', start: this.world(g.start), base }
        }
        this.move(e)
        return
      }
      case 'box': {
        const box = rectFromPoints(g.start, this.world(p))
        this.ws.setBox(box)
        const doc = this.ws.doc()
        this.ws.setSelection(boxSelect(g.base, doc, box, this.ws.adapter, this.ws.index(doc).byId))
        return
      }
      case 'move': {
        const w = this.world(p)
        const dx = snap(w.x) - g.startSnap.x
        const dy = snap(w.y) - g.startSnap.y
        if (!g.moved && Math.hypot(p.x - g.startScreen.x, p.y - g.startScreen.y) < DRAG_SLOP_PX) return
        if (dx === 0 && dy === 0 && !g.moved) return
        g.moved = true
        const items = this.ws.doc().items.map((it) => {
          const o = g.orig.get(it.id)
          if (!o) return it
          // Back at the start: reuse the originals so the store sees no change and records no step.
          return dx === 0 && dy === 0 ? o : this.ws.adapter.translate(o, dx, dy)
        })
        this.ws.setTransient({ items })
        return
      }
    }
  }

  up(e: PointerInput) {
    this.pointers.delete(e.id)
    const g = this.gesture
    if (g.kind === 'pinch') {
      // Lifting one finger of a pinch must not turn the other into a pan or box; with a third finger
      // still down, continue from a fresh baseline so the camera doesn't jump.
      if (this.pointers.size === 0) this.gesture = { kind: 'idle' }
      else if (this.pointers.size >= 2 && g.ids.includes(e.id)) this.startPinch()
      return
    }
    if (g.kind === 'lab' && e.id !== g.id) return
    this.gesture = { kind: 'idle' }
    switch (g.kind) {
      case 'lab':
        g.handler.up(this.world({ x: e.sx, y: e.sy }))
        return
      case 'pending': {
        const state = this.ws.store.getState()
        if (state.tool !== SELECT_TOOL) this.ws.createAt(state.tool, this.world(g.start))
        else if (!g.shift) this.ws.setSelection(new Set())
        return
      }
      case 'box':
        this.ws.setBox(null)
        return
      case 'move': {
        if (g.moved) {
          this.ws.endTransient(true)
          return
        }
        this.ws.endTransient(false)
        if (!g.shift && this.ws.store.getState().selection.size > 1) this.ws.setSelection(new Set([g.clicked.id]))
        const activated = this.ws.adapter.activate?.(g.clicked)
        if (activated) this.ws.updateItem(g.clicked.id, () => activated)
        return
      }
    }
  }

  cancel(e: PointerInput) {
    this.pointers.delete(e.id)
    this.abort()
  }

  /** Forgets every tracked pointer and drops the gesture: after window blur, when up events may never arrive. */
  reset() {
    this.pointers.clear()
    this.abort()
  }

  /** Drops the current gesture, undoing any half-done move. */
  abort() {
    const g = this.gesture
    if (g.kind === 'move') this.ws.endTransient(false)
    if (g.kind === 'box') this.ws.setBox(null)
    this.gesture = { kind: 'idle' }
    if (g.kind === 'lab') g.handler.cancel()
  }

  /** deltaY in pixels (callers convert line and page deltas). */
  wheel(sx: number, sy: number, deltaY: number) {
    if (!Number.isFinite(deltaY) || deltaY === 0) return
    const cam = this.ws.store.getState().camera
    const notches = Math.max(-1, Math.min(1, deltaY / WHEEL_NOTCH_PX))
    const factor = Math.pow(WHEEL_STEP, -notches)
    this.ws.setCamera(zoomAt(cam, { x: sx, y: sy }, cam.zoom * factor, this.ws.store.getState().view))
  }
}
