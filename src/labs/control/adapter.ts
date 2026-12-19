import * as control from '../../engines/control'
import { distToSegment, rectContains, type DrawInfo, type LabAdapter, type Point } from '../../workspace'
import { drawState, labStore } from './labState'
import { portPress } from './portWiring'
import {
  BLOCK_LOOK,
  blockLabel,
  blockRect,
  connPoints,
  createBlockItem,
  inputPorts,
  isBlock,
  outputPort,
  parseItems,
  polylineRect,
  type BlockItem,
  type ConnItem,
  type ControlItem,
} from './model'

/** Blocks the analysis flags, drawn with a small badge: 'lin' = linearised, 'warn' = can't be simulated or analysed. */
export const blockFlags: { map: ReadonlyMap<string, 'lin' | 'warn'> } = { map: new Map() }

const LINE = '#38bdf8'
const LINE_SELECTED = '#f43f5e'
const FLOW_POS = '#34d399'
const FLOW_NEG = '#f59e0b'
const FLOW_ZERO = '#475569'
const SIGNAL_EPS = 0.005
const FLOW_SPACING = 46

/** Up to 3 decimals, no trailing zeros: slider values like 2.3500000001 print as 2.35. */
export const fmt = (v: number) => (Number.isFinite(v) ? String(+v.toFixed(3)) : '—')

function subLabel(b: BlockItem, y: number | undefined): string {
  switch (b.type) {
    case 'step':
      return `${b.wave} (${fmt(b.amp)})`
    case 'disturb':
      return `${fmt(b.amp)} @ ${fmt(b.tStart)}s`
    case 'gain':
      return `K = ${fmt(b.k)}`
    case 'pid':
      return `P:${fmt(b.kp)} I:${fmt(b.ki)} D:${fmt(b.kd)}`
    case 'leadlag':
      return `${fmt(b.k)}(${fmt(b.tz)}s+1)/(${fmt(b.tp)}s+1)`
    case 'firstorder':
      return `${fmt(b.k)}/(${fmt(b.tau)}s+1)`
    case 'secondorder':
      return `ωn=${fmt(b.wn)}, ζ=${fmt(b.zeta)}`
    case 'tf':
      return `[${b.numStr}]/[${b.denStr}]`
    case 'integrator':
      return `${fmt(b.k)}/s`
    case 'deriv':
      return `${fmt(b.k)}s/(${fmt(b.tau)}s+1)`
    case 'sensor':
      return b.tau > 0 ? `${fmt(b.k)}/(${fmt(b.tau)}s+1)` : `H = ${fmt(b.k)}`
    case 'delay':
      return `e^(-${fmt(b.td)}s)`
    case 'sat':
      return `[${fmt(b.satMin)}, ${fmt(b.satMax)}]`
    case 'relay':
      return `±${fmt(b.amp)}`
    case 'scope':
      return `y = ${(y ?? 0).toFixed(2)}`
    default:
      return ''
  }
}

function drawFlow(ctx: CanvasRenderingContext2D, pts: readonly Point[], phase: number, color: string, size: number) {
  const lens: number[] = []
  let total = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y)
    lens.push(l)
    total += l
  }
  if (total < 16) return
  const n = Math.max(1, Math.floor(total / FLOW_SPACING))
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (let k = 0; k < n; k++) {
    let target = ((k + phase) / n) * total
    for (let i = 0; i < lens.length; i++) {
      if (target <= lens[i] || i === lens.length - 1) {
        if (lens[i] > 1e-3) {
          const f = Math.min(1, Math.max(0, target / lens[i]))
          const ux = (pts[i + 1].x - pts[i].x) / lens[i]
          const uy = (pts[i + 1].y - pts[i].y) / lens[i]
          const px = pts[i].x + (pts[i + 1].x - pts[i].x) * f
          const py = pts[i].y + (pts[i + 1].y - pts[i].y) * f
          // Chevron pointing along the line.
          ctx.moveTo(px - ux * size * 0.65 + uy * size * 0.72, py - uy * size * 0.65 - ux * size * 0.72)
          ctx.lineTo(px + ux * size * 0.85, py + uy * size * 0.85)
          ctx.lineTo(px - ux * size * 0.65 - uy * size * 0.72, py - uy * size * 0.65 + ux * size * 0.72)
        }
        break
      }
      target -= lens[i]
    }
  }
  ctx.stroke()
}

function advanceFlow(info: DrawInfo<ControlItem>) {
  if (drawState.lastTime === info.time) return
  const dt = drawState.lastTime < 0 ? 0 : Math.min(0.25, info.time - drawState.lastTime)
  drawState.lastTime = info.time
  if (info.sim.running) drawState.flowPhase = (drawState.flowPhase + dt * 0.8 * Math.min(2.2, info.sim.speed)) % 1
}

function drawConn(ctx: CanvasRenderingContext2D, c: ConnItem, info: DrawInfo<ControlItem>) {
  const pts = connPoints(c, info.byId)
  if (pts.length < 2) return
  const color = info.selected ? LINE_SELECTED : LINE
  ctx.strokeStyle = color
  ctx.lineWidth = info.selected ? 3.2 : info.hovered ? 2.8 : 2.2
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.stroke()

  const last = pts[pts.length - 1]
  const prev = pts[pts.length - 2]
  const ang = Math.atan2(last.y - prev.y, last.x - prev.x)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(last.x, last.y)
  ctx.lineTo(last.x - 9 * Math.cos(ang - 0.45), last.y - 9 * Math.sin(ang - 0.45))
  ctx.lineTo(last.x - 9 * Math.cos(ang + 0.45), last.y - 9 * Math.sin(ang + 0.45))
  ctx.closePath()
  ctx.fill()

  if (info.sim.showFlow) {
    advanceFlow(info)
    const v = labStore.getState().signals[c.from] ?? 0
    const zero = Math.abs(v) < SIGNAL_EPS
    drawFlow(ctx, pts, drawState.flowPhase, zero ? FLOW_ZERO : v >= 0 ? FLOW_POS : FLOW_NEG, zero ? 3.2 : 4.2)
  }
}

function drawBadge(ctx: CanvasRenderingContext2D, b: BlockItem, flag: 'lin' | 'warn') {
  const r = blockRect(b)
  const x = r.x + r.w - 2
  const y = r.y + 2
  ctx.fillStyle = flag === 'warn' ? '#f43f5e' : '#f59e0b'
  ctx.beginPath()
  ctx.arc(x, y, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#0f172a'
  ctx.font = '700 10px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(flag === 'warn' ? '!' : '≈', x, y + 0.5)
}

function drawBlock(ctx: CanvasRenderingContext2D, b: BlockItem, info: DrawInfo<ControlItem>) {
  const look = BLOCK_LOOK[b.type]
  const { w, h } = look
  const signals = labStore.getState().signals
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (b.type === 'sum') {
    ctx.fillStyle = '#0f172a'
    ctx.strokeStyle = info.selected ? '#ffffff' : look.accent
    ctx.lineWidth = info.selected ? 2.8 : info.hovered ? 2.6 : 2.2
    ctx.beginPath()
    ctx.arc(b.x, b.y, w / 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#e2e8f0'
    ctx.font = '700 13px monospace'
    ctx.fillText('Σ', b.x, b.y)
    ctx.font = '700 11px monospace'
    inputPorts(b).forEach((p, i) => {
      const minus = b.signs?.[i] === -1
      ctx.fillStyle = minus ? '#fb7185' : '#34d399'
      ctx.fillText(minus ? '−' : '+', b.x + (p.x - b.x) * 0.62, b.y + (p.y - b.y) * 0.62)
    })
  } else {
    ctx.fillStyle = '#131d31'
    ctx.strokeStyle = info.selected ? '#ffffff' : look.accent
    ctx.lineWidth = info.selected ? 2.8 : info.hovered ? 2.5 : 2
    ctx.beginPath()
    ctx.roundRect(b.x - w / 2, b.y - h / 2, w, h, 8)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = look.accent
    ctx.font = '700 10px system-ui, sans-serif'
    ctx.fillText(blockLabel(b), b.x, b.y - h * 0.24, w - 8)
    ctx.fillStyle = '#f1f5f9'
    ctx.font = '600 9.5px monospace'
    ctx.fillText(subLabel(b, signals[b.id]), b.x, b.y + h * 0.14, w - 8)
  }

  const flag = blockFlags.map.get(b.id)
  if (flag) drawBadge(ctx, b, flag)

  const draft = drawState.draft
  const op = outputPort(b)
  if (op) {
    const hot = drawState.hoverPort === b.id || draft?.from === b.id
    ctx.fillStyle = hot ? '#6ee7b7' : '#10b981'
    ctx.strokeStyle = '#082f49'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(op.x, op.y, hot ? 6.5 : 5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  inputPorts(b).forEach((p, i) => {
    const hot = draft?.target?.blockId === b.id && draft.target.port === i
    const s = hot ? 6.5 : 4.6
    ctx.fillStyle = hot ? '#a5f3fc' : '#22d3ee'
    ctx.strokeStyle = '#082f49'
    ctx.lineWidth = 1.5
    ctx.fillRect(p.x - s, p.y - s, s * 2, s * 2)
    ctx.strokeRect(p.x - s, p.y - s, s * 2, s * 2)
  })

  if (draft?.from === b.id && op) {
    ctx.strokeStyle = '#34d399'
    ctx.lineWidth = 2.2
    ctx.setLineDash([5, 4])
    ctx.beginPath()
    ctx.moveTo(op.x, op.y)
    ctx.lineTo(draft.to.x, draft.to.y)
    ctx.stroke()
    ctx.setLineDash([])
  }
}

const TOOL_TYPES = new Set<string>(control.BLOCK_TYPES)

export const controlAdapter: LabAdapter<ControlItem> = {
  labId: 'control',
  bounds: (it, byId) => (isBlock(it) ? blockRect(it) : polylineRect(connPoints(it, byId))),
  hitTest: (it, p, tol, byId) => {
    if (isBlock(it)) {
      if (it.type === 'sum') return Math.hypot(p.x - it.x, p.y - it.y) <= BLOCK_LOOK.sum.w / 2 + tol
      return rectContains(blockRect(it), p, tol)
    }
    const pts = connPoints(it, byId)
    for (let i = 0; i < pts.length - 1; i++) if (distToSegment(p, pts[i], pts[i + 1]) <= tol + 2) return true
    return false
  },
  layer: (it) => (isBlock(it) ? 1 : 0),
  refs: (it) => (isBlock(it) ? [] : [it.from, it.to]),
  translate: (it, dx, dy) => (isBlock(it) ? { ...it, x: it.x + dx, y: it.y + dy } : it),
  // R and the inspector's button mirror a block horizontally; the summing junction has fixed ports.
  rotate: (it) => (isBlock(it) && it.type !== 'sum' ? { ...it, flip: !it.flip } : it),
  withIds: (it, id, mapRef) => (isBlock(it) ? { ...it, id } : { ...it, id, from: mapRef(it.from), to: mapRef(it.to) }),
  create: (toolId, at, id) => (TOOL_TYPES.has(toolId) ? createBlockItem(toolId as control.BlockType, id, at) : null),
  press: portPress,
  draw: (ctx, it, info) => (isBlock(it) ? drawBlock(ctx, it, info) : drawConn(ctx, it, info)),
  parseItems,
}
