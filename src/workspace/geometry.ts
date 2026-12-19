import type { Camera, Point, Rect } from './types'

export const GRID = 20
export const MIN_ZOOM = 0.35
export const MAX_ZOOM = 3
const FIT_MAX_ZOOM = 1.55
const FIT_MARGIN_PX = 90
const FIT_PAD_WORLD = 80

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const snap = (v: number, grid = GRID) => Math.round(v / grid) * grid

export interface ViewSize {
  w: number
  h: number
}

export function worldToScreen(p: Point, cam: Camera, view: ViewSize): Point {
  return { x: (p.x - cam.x) * cam.zoom + view.w / 2, y: (p.y - cam.y) * cam.zoom + view.h / 2 }
}

export function screenToWorld(p: Point, cam: Camera, view: ViewSize): Point {
  return { x: (p.x - view.w / 2) / cam.zoom + cam.x, y: (p.y - view.h / 2) / cam.zoom + cam.y }
}

/** New camera at `zoom` that keeps the world point under screen point `anchor` in place. */
export function zoomAt(cam: Camera, anchor: Point, zoom: number, view: ViewSize): Camera {
  const z = clamp(zoom, MIN_ZOOM, MAX_ZOOM)
  const w = screenToWorld(anchor, cam, view)
  return { zoom: z, x: w.x - (anchor.x - view.w / 2) / z, y: w.y - (anchor.y - view.h / 2) / z }
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}

export function rectContains(r: Rect, p: Point, grow = 0): boolean {
  return p.x >= r.x - grow && p.x <= r.x + r.w + grow && p.y >= r.y - grow && p.y <= r.y + r.h + grow
}

export function rectCenter(r: Rect): Point {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 }
}

export function unionRects(rects: Iterable<Rect>): Rect | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const r of rects) {
    minX = Math.min(minX, r.x)
    minY = Math.min(minY, r.y)
    maxX = Math.max(maxX, r.x + r.w)
    maxY = Math.max(maxY, r.y + r.h)
  }
  return minX === Infinity ? null : { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/** Camera that shows `content` with a margin, as the prototype's fit button did. */
export function fitCamera(content: Rect | null, view: ViewSize): Camera {
  if (!content) return { x: 0, y: 0, zoom: 1 }
  const w = Math.max(120, view.w - FIT_MARGIN_PX)
  const h = Math.max(120, view.h - FIT_MARGIN_PX)
  const bw = Math.max(80, content.w + FIT_PAD_WORLD)
  const bh = Math.max(80, content.h + FIT_PAD_WORLD)
  const c = rectCenter(content)
  return { x: c.x, y: c.y, zoom: clamp(Math.min(w / bw, h / bh), MIN_ZOOM, FIT_MAX_ZOOM) }
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1)
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}
