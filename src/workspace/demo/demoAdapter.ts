import { distToSegment, GRID, rectContains } from '../geometry'
import type { DrawInfo, LabAdapter, Point, Rect } from '../types'

/** Dummy items that exercise the workspace until a lab plugs in its own. */
export interface DemoBlock {
  readonly id: string
  readonly type: 'block'
  readonly x: number
  readonly y: number
  readonly rot: number
  readonly label: string
  readonly value: number
}

export interface DemoNode {
  readonly id: string
  readonly type: 'node'
  readonly x: number
  readonly y: number
  readonly on: boolean
}

export interface DemoLink {
  readonly id: string
  readonly type: 'link'
  readonly from: string
  readonly to: string
}

export type DemoItem = DemoBlock | DemoNode | DemoLink

const BLOCK_W = GRID * 4
const BLOCK_H = GRID * 2
const NODE_R = 14

function center(it: DemoBlock | DemoNode): Point {
  return { x: it.x, y: it.y }
}

function linkEnds(it: DemoLink, byId: ReadonlyMap<string, DemoItem>): [Point, Point] | null {
  const a = byId.get(it.from)
  const b = byId.get(it.to)
  if (!a || !b || a.type === 'link' || b.type === 'link') return null
  return [center(a), center(b)]
}

function blockSize(b: DemoBlock): { w: number; h: number } {
  return b.rot % 180 === 0 ? { w: BLOCK_W, h: BLOCK_H } : { w: BLOCK_H, h: BLOCK_W }
}

function bounds(it: DemoItem, byId: ReadonlyMap<string, DemoItem>): Rect {
  if (it.type === 'block') {
    const { w, h } = blockSize(it)
    return { x: it.x - w / 2, y: it.y - h / 2, w, h }
  }
  if (it.type === 'node') return { x: it.x - NODE_R, y: it.y - NODE_R, w: NODE_R * 2, h: NODE_R * 2 }
  const ends = linkEnds(it, byId)
  if (!ends) return { x: 0, y: 0, w: 0, h: 0 }
  const [a, b] = ends
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback)

function parseItem(raw: unknown): DemoItem | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || r.id === '') return null
  switch (r.type) {
    case 'block':
      return {
        id: r.id,
        type: 'block',
        x: num(r.x, 0),
        y: num(r.y, 0),
        rot: ((Math.round(num(r.rot, 0) / 90) * 90) % 360 + 360) % 360,
        label: str(r.label, ''),
        value: num(r.value, 0),
      }
    case 'node':
      return { id: r.id, type: 'node', x: num(r.x, 0), y: num(r.y, 0), on: r.on === true }
    case 'link':
      if (typeof r.from !== 'string' || typeof r.to !== 'string') return null
      return { id: r.id, type: 'link', from: r.from, to: r.to }
    default:
      return null
  }
}

function draw(ctx: CanvasRenderingContext2D, it: DemoItem, info: DrawInfo<DemoItem>) {
  const accent = info.selected ? '#22d3ee' : info.hovered ? '#7dd3fc' : '#475569'
  if (it.type === 'link') {
    const ends = linkEnds(it, info.byId)
    if (!ends) return
    const [a, b] = ends
    ctx.lineWidth = 2
    ctx.strokeStyle = info.selected ? '#22d3ee' : '#64748b'
    if (info.sim.showFlow) {
      const dir = info.sim.electronFlow ? 1 : -1
      const phase = info.sim.running ? info.time * 30 * info.sim.speed : 0
      ctx.setLineDash([8, 8])
      ctx.lineDashOffset = dir * phase
    }
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
    ctx.setLineDash([])
    return
  }
  if (it.type === 'node') {
    ctx.beginPath()
    ctx.arc(it.x, it.y, NODE_R, 0, Math.PI * 2)
    ctx.fillStyle = it.on ? '#10b981' : '#162032'
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = accent
    ctx.stroke()
    return
  }
  const { w, h } = blockSize(it)
  ctx.fillStyle = '#162032'
  ctx.fillRect(it.x - w / 2, it.y - h / 2, w, h)
  ctx.lineWidth = 2
  ctx.strokeStyle = accent
  ctx.strokeRect(it.x - w / 2, it.y - h / 2, w, h)
  ctx.fillStyle = '#f1f5f9'
  ctx.font = '12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(it.label, it.x, it.y)
}

export const demoAdapter: LabAdapter<DemoItem> = {
  labId: 'analog',
  bounds,
  hitTest: (it, p, tol, byId) => {
    if (it.type === 'link') {
      const ends = linkEnds(it, byId)
      return ends ? distToSegment(p, ends[0], ends[1]) <= tol + 4 : false
    }
    return rectContains(bounds(it, byId), p, tol)
  },
  layer: (it) => (it.type === 'link' ? -1 : 0),
  refs: (it) => (it.type === 'link' ? [it.from, it.to] : []),
  translate: (it, dx, dy) => (it.type === 'link' ? it : { ...it, x: it.x + dx, y: it.y + dy }),
  rotate: (it) => (it.type === 'block' ? { ...it, rot: (it.rot + 90) % 360 } : it),
  withIds: (it, id, mapRef) => (it.type === 'link' ? { ...it, id, from: mapRef(it.from), to: mapRef(it.to) } : { ...it, id }),
  create: (tool, at, id) => {
    if (tool === 'block') return { id, type: 'block', x: at.x, y: at.y, rot: 0, label: 'R', value: 1000 }
    if (tool === 'node') return { id, type: 'node', x: at.x, y: at.y, on: false }
    return null
  },
  activate: (it) => (it.type === 'node' ? { ...it, on: !it.on } : null),
  draw,
  parseItems: (data) => {
    if (!Array.isArray(data)) return null
    const items: DemoItem[] = []
    for (const raw of data) {
      const it = parseItem(raw)
      if (!it) return null
      items.push(it)
    }
    const ids = new Set(items.map((it) => it.id))
    if (ids.size !== items.length) return null
    return items.filter((it) => it.type !== 'link' || (ids.has(it.from) && ids.has(it.to)))
  },
}

export function demoBoard(): DemoItem[] {
  return [
    { id: 'block_1', type: 'block', x: -120, y: 0, rot: 0, label: 'R1', value: 1000 },
    { id: 'block_2', type: 'block', x: 120, y: 0, rot: 0, label: 'R2', value: 2200 },
    { id: 'node_1', type: 'node', x: 0, y: -100, on: true },
    { id: 'link_1', type: 'link', from: 'block_1', to: 'node_1' },
    { id: 'link_2', type: 'link', from: 'node_1', to: 'block_2' },
  ]
}
