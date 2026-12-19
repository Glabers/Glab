import * as circuit from '../../engines/circuit'
import { formatEng, type DrawInfo } from '../../workspace'
import { isTwoTerminal, type Part } from './geometry'
import type { CircuitRuntime } from './runtime'

const SEL = '#38bdf8'
const NEUTRAL = '#94a3b8'
const CONVENTIONAL = '#fbbf24'
const ELECTRON = '#38bdf8'
const LOGIC_HIGH = '#22d3ee'
const LOGIC_LOW = '#64748b'

export const LED_STYLES: Record<circuit.LedColor, { hex: string; glow: string }> = {
  red: { hex: '#ef4444', glow: 'rgba(239,68,68,0.45)' },
  yellow: { hex: '#eab308', glow: 'rgba(234,179,8,0.45)' },
  green: { hex: '#22c55e', glow: 'rgba(34,197,94,0.45)' },
  blue: { hex: '#38bdf8', glow: 'rgba(56,189,248,0.50)' },
}

/** Wire and lead colour for a voltage: green positive, grey 0 V, red negative (5 V full scale). */
export function voltageColor(v: number | undefined): string {
  if (v === undefined) return NEUTRAL
  const n = circuit.voltageLevel(v)
  if (n === 0) return NEUTRAL
  const t = Math.abs(n)
  const [r, g, b] = n > 0 ? [16, 217, 129] : [244, 63, 94]
  const mix = (from: number, to: number) => Math.round(from + (to - from) * t)
  return `rgb(${mix(148, r)},${mix(163, g)},${mix(184, b)})`
}

/** Chevrons along a-b moving with `phase`; dir +1 points a→b. Sizes are in the current drawing units. */
export function drawChevrons(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  phase: number,
  dir: number,
  color: string,
  size: number,
  spacing: number,
  lineWidth: number,
) {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy)
  if (len < spacing * 0.47) return
  const ux = dx / len
  const uy = dy / len
  const nx = -uy
  const ny = ux
  const n = Math.max(1, Math.floor(len / spacing))
  const ph = ((phase % 1) + 1) % 1
  const d = dir >= 0 ? 1 : -1
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = lineWidth
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (let k = 0; k < n; k++) {
    const t = (k + ph) / n
    const px = x1 + dx * t
    const py = y1 + dy * t
    ctx.moveTo(px - d * ux * size * 0.65 - nx * size * 0.72, py - d * uy * size * 0.65 - ny * size * 0.72)
    ctx.lineTo(px + d * ux * size * 0.85, py + d * uy * size * 0.85)
    ctx.lineTo(px - d * ux * size * 0.65 + nx * size * 0.72, py - d * uy * size * 0.65 + ny * size * 0.72)
  }
  ctx.stroke()
  ctx.restore()
}

interface Ctx {
  ctx: CanvasRenderingContext2D
  info: DrawInfo<Part>
  rt: CircuitRuntime
  /** One screen pixel in world units. */
  px: number
}

/** Current chevrons a→b for a signed current; flips for electron flow. */
function currentFlow(c: Ctx, x1: number, y1: number, x2: number, y2: number, current: number, phase: number, size: number, spacing: number, lw: number) {
  const { sim } = c.info
  if (!sim.showFlow || !(Math.abs(current) >= circuit.FLOW_MIN_I)) return
  const elec = sim.electronFlow
  const dir = (current >= 0 ? 1 : -1) * (elec ? -1 : 1)
  const ph = elec ? 1 - (phase % 1) : phase % 1
  drawChevrons(c.ctx, x1, y1, x2, y2, ph, dir, elec ? ELECTRON : CONVENTIONAL, size, spacing, lw)
}

/** Font in world units that shows as `screenPx * max(0.8, zoom)` pixels, like the prototype's labels. */
function labelFont(c: Ctx, screenPx: number, weight = 600) {
  return `${weight} ${(screenPx * Math.max(0.8, c.info.zoom)) * c.px}px monospace`
}

export function drawPart(ctx: CanvasRenderingContext2D, p: Part, info: DrawInfo<Part>, rt: CircuitRuntime) {
  const c: Ctx = { ctx, info, rt, px: 1 / info.zoom }
  const r = rt.reading(p.id)
  const sel = info.selected
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (p.type === 'wire') drawWire(c, p, r)
  else if (p.type === 'ground') drawGround(c, p)
  else if (isTwoTerminal(p.type)) drawTwoTerminal(c, p, r)
  else {
    ctx.save()
    drawBlock(c, p, r)
    ctx.restore()
  }
  // Pin dots on top.
  ctx.fillStyle = sel ? SEL : '#64748b'
  for (const pin of circuit.partPins(p)) {
    ctx.beginPath()
    ctx.arc(pin.x, pin.y, 2.5 * c.px, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawWire(c: Ctx, p: Part, r: circuit.PartReading | undefined) {
  const { ctx, info, rt, px } = c
  ctx.strokeStyle = info.selected ? SEL : voltageColor(r?.v[0] ?? rt.frame?.nodeV.get(circuit.pointKey(p.x1, p.y1)))
  ctx.lineWidth = (info.selected ? 3.5 : 2.6) * px
  ctx.beginPath()
  ctx.moveTo(p.x1, p.y1)
  ctx.lineTo(p.x2, p.y2)
  ctx.stroke()
  const dots = rt.junctionsByWire.get(p.id)
  if (dots) {
    ctx.fillStyle = info.selected ? SEL : '#cbd5e1'
    for (const d of dots) {
      ctx.beginPath()
      ctx.arc(d.x, d.y, 4 * px, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  if (!info.sim.showFlow) return
  const size = 4.3 * Math.min(1.15, Math.max(0.75, info.zoom)) * px
  for (const s of rt.wireSegments.get(p.id) ?? []) {
    if (Math.abs(s.current) >= circuit.FLOW_MIN_I) {
      currentFlow(c, s.x1, s.y1, s.x2, s.y2, s.current, rt.segPhases.get(`${s.wireId}:${s.k1}:${s.k2}`) ?? 0, size, 30 * px, 2 * px)
    } else if (s.logicDir !== 0) {
      const ph = s.logicDir > 0 ? rt.logicPhase : 1 - rt.logicPhase
      const hi = s.logicHigh
      drawChevrons(ctx, s.x1, s.y1, s.x2, s.y2, ph, s.logicDir, hi ? '#67e8f9' : '#475569', (hi ? 4.2 : 3.2) * px, 32 * px, 2 * px)
    }
  }
}

function drawGround(c: Ctx, p: Part) {
  const { ctx, info } = c
  const x = p.x1
  const y = p.y1
  ctx.strokeStyle = info.selected ? SEL : NEUTRAL
  ctx.lineWidth = 2.4 * c.px
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x, y + 12)
  ctx.moveTo(x - 13, y + 12)
  ctx.lineTo(x + 13, y + 12)
  ctx.moveTo(x - 8, y + 17)
  ctx.lineTo(x + 8, y + 17)
  ctx.moveTo(x - 3, y + 22)
  ctx.lineTo(x + 3, y + 22)
  ctx.stroke()
}

function drawTwoTerminal(c: Ctx, p: Part, r: circuit.PartReading | undefined) {
  const { ctx, info, rt, px } = c
  const sel = info.selected
  const c1 = sel ? SEL : voltageColor(r?.v[0])
  const c2 = sel ? SEL : voltageColor(r?.v[1])
  const dx = p.x2 - p.x1
  const dy = p.y2 - p.y1
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const nx = -uy
  const ny = ux
  const mx = (p.x1 + p.x2) / 2
  const my = (p.y1 + p.y2) / 2
  const current = r?.i ?? 0
  const phase = rt.phases.get(p.id) ?? 0

  const leads = (bodyHalf: number) => {
    const bh = Math.min(bodyHalf, len * 0.42)
    ctx.lineWidth = (sel ? 3.2 : 2.3) * px
    ctx.strokeStyle = c1
    ctx.beginPath()
    ctx.moveTo(p.x1, p.y1)
    ctx.lineTo(mx - ux * bh, my - uy * bh)
    ctx.stroke()
    ctx.strokeStyle = c2
    ctx.beginPath()
    ctx.moveTo(mx + ux * bh, my + uy * bh)
    ctx.lineTo(p.x2, p.y2)
    ctx.stroke()
    return bh
  }
  const label = (text: string, off: number, screenPx = 10) => {
    ctx.fillStyle = '#cbd5e1'
    ctx.font = labelFont(c, screenPx)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, mx + nx * off, my + ny * off)
  }
  const flow12 = () => currentFlow(c, p.x1, p.y1, p.x2, p.y2, current, phase, 4 * px, 28 * px, 2 * px)
  // Sources report the current delivered out of +, which runs inside the source from - (pin 2) to + (pin 1).
  const flow21 = () => currentFlow(c, p.x2, p.y2, p.x1, p.y1, current, phase, 4 * px, 28 * px, 2 * px)

  switch (p.type) {
    case 'resistor': {
      const bh = leads(20)
      ctx.strokeStyle = sel ? SEL : '#e2e8f0'
      ctx.lineWidth = 2.2 * px
      ctx.beginPath()
      ctx.moveTo(mx - ux * bh, my - uy * bh)
      for (let i = 0; i < 6; i++) {
        const t = -bh + ((i + 0.5) * 2 * bh) / 6
        const s = (i % 2 === 0 ? -1 : 1) * 7
        ctx.lineTo(mx + ux * t + nx * s, my + uy * t + ny * s)
      }
      ctx.lineTo(mx + ux * bh, my + uy * bh)
      ctx.stroke()
      label(formatEng(p.resistance, 'Ω'), 18)
      flow12()
      return
    }
    case 'capacitor': {
      const bh = leads(4.5)
      const pl = 13
      ctx.lineWidth = 3 * px
      ctx.strokeStyle = c1
      ctx.beginPath()
      ctx.moveTo(mx - ux * bh - nx * pl, my - uy * bh - ny * pl)
      ctx.lineTo(mx - ux * bh + nx * pl, my - uy * bh + ny * pl)
      ctx.stroke()
      ctx.strokeStyle = c2
      ctx.beginPath()
      ctx.moveTo(mx + ux * bh - nx * pl, my + uy * bh - ny * pl)
      ctx.lineTo(mx + ux * bh + nx * pl, my + uy * bh + ny * pl)
      ctx.stroke()
      label(formatEng(p.capacitance, 'F'), 21)
      flow12()
      return
    }
    case 'inductor': {
      const bh = leads(22)
      ctx.strokeStyle = sel ? SEL : '#22d3ee'
      ctx.lineWidth = 2.4 * px
      ctx.beginPath()
      ctx.moveTo(mx - ux * bh, my - uy * bh)
      for (let i = 0; i < 4; i++) {
        const t0 = -bh + (i * 2 * bh) / 4
        const tm = t0 + bh / 4
        const t1 = t0 + bh / 2
        ctx.quadraticCurveTo(mx + ux * tm - nx * 13, my + uy * tm - ny * 13, mx + ux * t1, my + uy * t1)
      }
      ctx.stroke()
      label(formatEng(p.inductance, 'H'), 20)
      flow12()
      return
    }
    case 'vsource':
    case 'acsource':
    case 'isource': {
      leads(16)
      const ring = p.type === 'vsource' ? '#10b981' : p.type === 'acsource' ? '#06b6d4' : '#f59e0b'
      ctx.fillStyle = '#0f172a'
      ctx.strokeStyle = sel ? SEL : ring
      ctx.lineWidth = 2.4 * px
      ctx.beginPath()
      ctx.arc(mx, my, 16, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      if (p.type === 'vsource') {
        ctx.font = '700 11px monospace'
        ctx.fillStyle = '#10b981'
        ctx.fillText('+', mx - ux * 7, my - uy * 7)
        ctx.fillStyle = '#f43f5e'
        ctx.fillText('−', mx + ux * 7, my + uy * 7)
        label(`${formatNum(p.voltage)}V`, 26)
        flow21()
      } else if (p.type === 'acsource') {
        ctx.fillStyle = '#22d3ee'
        ctx.font = '700 18px monospace'
        ctx.fillText('~', mx, my)
        label(`${formatNum(p.amplitude)}V ${formatNum(p.frequency)}Hz`, 26, 9.5)
        flow21()
      } else {
        // Arrow points the way the source drives current: out of pin 2.
        ctx.strokeStyle = '#f59e0b'
        ctx.lineWidth = 2 * px
        ctx.beginPath()
        ctx.moveTo(mx - ux * 8, my - uy * 8)
        ctx.lineTo(mx + ux * 8, my + uy * 8)
        ctx.moveTo(mx + ux * 8 - ux * 5 + nx * 4, my + uy * 8 - uy * 5 + ny * 4)
        ctx.lineTo(mx + ux * 8, my + uy * 8)
        ctx.lineTo(mx + ux * 8 - ux * 5 - nx * 4, my + uy * 8 - uy * 5 - ny * 4)
        ctx.stroke()
        label(formatEng(p.currentSrc, 'A'), 26)
        flow12()
      }
      return
    }
    case 'switch': {
      const bh = leads(18)
      const ax = mx - ux * bh
      const ay = my - uy * bh
      const bx = mx + ux * bh
      const by = my + uy * bh
      ctx.fillStyle = '#e2e8f0'
      ctx.beginPath()
      ctx.arc(ax, ay, 3, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(bx, by, 3, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = p.closed ? '#10b981' : '#f59e0b'
      ctx.lineWidth = 2.8 * px
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      if (p.closed) ctx.lineTo(bx, by)
      else ctx.lineTo(bx - nx * 14, by - ny * 14)
      ctx.stroke()
      if (p.closed) flow12()
      return
    }
    case 'lamp': {
      leads(15)
      const glow = r?.glow ?? 0
      if (glow > 0.05) {
        ctx.fillStyle = `rgba(250, 204, 21, ${0.18 + glow * 0.48})`
        ctx.beginPath()
        ctx.arc(mx, my, 15 * 1.45, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = glow > 0.1 ? `rgba(234, 179, 8, ${0.25 + glow * 0.6})` : '#0f172a'
      ctx.strokeStyle = sel ? SEL : '#eab308'
      ctx.lineWidth = 2.2 * px
      ctx.beginPath()
      ctx.arc(mx, my, 15, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(mx - 9, my - 9)
      ctx.lineTo(mx + 9, my + 9)
      ctx.moveTo(mx + 9, my - 9)
      ctx.lineTo(mx - 9, my + 9)
      ctx.stroke()
      flow12()
      return
    }
    case 'diode':
    case 'zener':
    case 'led': {
      leads(11)
      const sz = 10.5
      const st = p.type === 'led' ? LED_STYLES[p.ledColor] : null
      const col = st ? st.hex : p.type === 'zener' ? '#a855f7' : '#38bdf8'
      const glow = r?.glow ?? 0
      if (st && glow > 0) {
        ctx.fillStyle = st.glow
        ctx.globalAlpha = glow
        ctx.beginPath()
        ctx.arc(mx, my, 20, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 1
      }
      ctx.fillStyle = col
      ctx.strokeStyle = sel ? '#ffffff' : col
      ctx.lineWidth = 2.2 * px
      ctx.beginPath()
      ctx.moveTo(mx - ux * sz - nx * sz, my - uy * sz - ny * sz)
      ctx.lineTo(mx + ux * sz, my + uy * sz)
      ctx.lineTo(mx - ux * sz + nx * sz, my - uy * sz + ny * sz)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(mx + ux * sz - nx * sz, my + uy * sz - ny * sz)
      ctx.lineTo(mx + ux * sz + nx * sz, my + uy * sz + ny * sz)
      if (p.type === 'zener') {
        ctx.moveTo(mx + ux * sz - nx * sz, my + uy * sz - ny * sz)
        ctx.lineTo(mx + ux * (sz - 4) - nx * (sz + 4), my + uy * (sz - 4) - ny * (sz + 4))
        ctx.moveTo(mx + ux * sz + nx * sz, my + uy * sz + ny * sz)
        ctx.lineTo(mx + ux * (sz + 4) + nx * (sz + 4), my + uy * (sz + 4) + ny * (sz + 4))
      }
      ctx.stroke()
      flow12()
      return
    }
  }
}

function formatNum(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(3)))
}

function drawBlock(c: Ctx, p: Part, r: circuit.PartReading | undefined) {
  const { ctx, info, rt } = c
  const sel = info.selected
  const pinCol = (i: number) => (sel ? SEL : voltageColor(r?.v[i]))
  const phase = (lead: string) => rt.phases.get(`${p.id}:${lead}`) ?? 0
  const flow = (x1: number, y1: number, x2: number, y2: number, current: number, ph: number, size: number, spacing: number) =>
    currentFlow(c, x1, y1, x2, y2, current, ph, size, spacing, 2)
  const line = (color: string, width: number, pts: number[]) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(pts[0], pts[1])
    for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1])
    ctx.stroke()
  }

  ctx.translate(p.x, p.y)
  ctx.rotate((p.rot * Math.PI) / 180)

  switch (p.type) {
    case 'pot': {
      line(pinCol(0), 2.2, [-40, 0, -20, 0])
      line(pinCol(1), 2.2, [20, 0, 40, 0])
      ctx.fillStyle = '#162032'
      ctx.strokeStyle = sel ? SEL : '#e2e8f0'
      ctx.fillRect(-20, -7, 40, 14)
      ctx.strokeRect(-20, -7, 40, 14)
      const wx = -18 + 36 * Math.max(0.05, Math.min(0.95, p.potPosition))
      line(pinCol(2), 2.2, [0, -40, 0, -20, wx, -7])
      ctx.fillStyle = '#f59e0b'
      ctx.beginPath()
      ctx.arc(wx, -7, 3.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#cbd5e1'
      ctx.font = '600 9.5px monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(`${Math.round(p.potPosition * 100)}% ${formatEng(p.resistance, 'Ω')}`, 0, 21)
      flow(-40, 0, wx, 0, r?.i13 ?? 0, phase('13'), 3.4, 24)
      flow(wx, 0, 40, 0, r?.i32 ?? 0, phase('32'), 3.4, 24)
      flow(wx, -7, 0, -40, r?.iWiper ?? 0, phase('w'), 3.4, 22)
      return
    }
    case 'spdt': {
      line(pinCol(0), 2.3, [-40, 0, -14, 0])
      line(pinCol(1), 2.3, [16, -20, 40, -20])
      line(pinCol(2), 2.3, [16, 20, 40, 20])
      line(sel ? SEL : '#f59e0b', 2.6, [-14, 0, 16, p.switchPos === 0 ? -20 : 20])
      ctx.fillStyle = '#e2e8f0'
      for (const [x, y] of [[-14, 0], [16, -20], [16, 20]]) {
        ctx.beginPath()
        ctx.arc(x, y, 3, 0, Math.PI * 2)
        ctx.fill()
      }
      return
    }
    case 'npn':
    case 'pnp':
    case 'nmos':
    case 'pmos': {
      const mos = p.type === 'nmos' || p.type === 'pmos'
      ctx.strokeStyle = sel ? SEL : '#334155'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(4, 0, 22, 0, Math.PI * 2)
      ctx.stroke()
      line(pinCol(0), 2.3, [-40, 0, mos ? -10 : -6, 0])
      ctx.strokeStyle = '#e2e8f0'
      ctx.lineWidth = 3
      ctx.beginPath()
      if (mos) {
        // Gate plate apart from the channel: the gate is insulated.
        ctx.moveTo(-10, -12)
        ctx.lineTo(-10, 12)
        ctx.moveTo(-3, -15)
        ctx.lineTo(-3, 15)
      } else {
        ctx.moveTo(-6, -15)
        ctx.lineTo(-6, 15)
      }
      ctx.stroke()
      line(pinCol(1), 2.3, [-2, -9, 20, -24, 20, -40])
      line(pinCol(2), 2.3, [-2, 9, 20, 24, 20, 40])
      // Polarity arrow on the emitter / source lead: out for NPN/NMOS, in for PNP/PMOS.
      const outward = p.type === 'npn' || p.type === 'nmos'
      const [ax, ay, bx, by] = outward ? [-2, 9, 20, 24] : [20, 24, -2, 9]
      const t = 0.7
      const hx = ax + (bx - ax) * t
      const hy = ay + (by - ay) * t
      const l = Math.hypot(bx - ax, by - ay)
      const ux = (bx - ax) / l
      const uy = (by - ay) / l
      ctx.fillStyle = sel ? SEL : '#e2e8f0'
      ctx.beginPath()
      ctx.moveTo(hx + ux * 4, hy + uy * 4)
      ctx.lineTo(hx - ux * 4 - uy * 4, hy - uy * 4 + ux * 4)
      ctx.lineTo(hx - ux * 4 + uy * 4, hy - uy * 4 - ux * 4)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#94a3b8'
      ctx.font = '700 9px monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(p.type.toUpperCase(), 32, 2)
      flow(-40, 0, mos ? -10 : -6, 0, r?.ib ?? 0, phase('b'), 3.2, 20)
      flow(20, -40, -2, -9, r?.ic ?? 0, phase('c'), 3.5, 22)
      flow(-2, 9, 20, 40, r?.ie ?? 0, phase('e'), 3.5, 22)
      return
    }
    case 'opamp': {
      line(pinCol(0), 2.3, [-40, -20, -22, -20])
      line(pinCol(1), 2.3, [-40, 20, -22, 20])
      line(pinCol(2), 2.3, [22, 0, 40, 0])
      ctx.fillStyle = '#162032'
      ctx.strokeStyle = sel ? SEL : '#a855f7'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.moveTo(-22, -30)
      ctx.lineTo(22, 0)
      ctx.lineTo(-22, 30)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.font = '700 12px monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#10b981'
      ctx.fillText('+', -13, -16)
      ctx.fillStyle = '#f43f5e'
      ctx.fillText('−', -13, 16)
      flow(22, 0, 40, 0, r?.i ?? 0, rt.phases.get(p.id) ?? 0, 3.4, 18)
      return
    }
    case 'logic_in':
    case 'clock': {
      const hi = r ? r.logic : p.type === 'logic_in' && p.logicState
      line(hi ? LOGIC_HIGH : LOGIC_LOW, 2.5, [20, 0, 40, 0])
      ctx.fillStyle = hi ? '#0891b2' : '#1e293b'
      ctx.strokeStyle = sel ? SEL : hi ? '#67e8f9' : '#475569'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.roundRect(-20, -16, 40, 32, 6)
      ctx.fill()
      ctx.stroke()
      ctx.rotate((-p.rot * Math.PI) / 180)
      ctx.fillStyle = '#f8fafc'
      ctx.font = '700 13px monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(p.type === 'clock' ? '⏱' : hi ? '1' : '0', 0, 1)
      if (p.label) {
        ctx.fillStyle = '#94a3b8'
        ctx.font = '600 9.5px monospace'
        ctx.fillText(p.label, 0, -25)
      }
      return
    }
    case 'logic_probe': {
      const hi = r?.logic ?? false
      line(hi ? LOGIC_HIGH : LOGIC_LOW, 2.5, [-40, 0, -18, 0])
      if (hi) {
        ctx.fillStyle = 'rgba(34,211,238,0.28)'
        ctx.beginPath()
        ctx.arc(0, 0, 24, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = hi ? '#06b6d4' : '#0f172a'
      ctx.strokeStyle = sel ? SEL : hi ? '#67e8f9' : '#475569'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.arc(0, 0, 18, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.rotate((-p.rot * Math.PI) / 180)
      ctx.fillStyle = hi ? '#082f49' : '#64748b'
      ctx.font = '700 14px monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(hi ? '1' : '0', 0, 1)
      if (p.label) {
        ctx.fillStyle = '#94a3b8'
        ctx.font = '600 9.5px monospace'
        ctx.fillText(p.label, 0, -28)
      }
      return
    }
    case 'bcd7seg': {
      drawSevenSegment(c, r, pinCol)
      return
    }
  }
  if (circuit.GATE_TYPES.has(p.type)) {
    drawGate(c, p, r, pinCol)
    return
  }
  drawChip(c, p, pinCol)
}

function drawGate(c: Ctx, p: Part, r: circuit.PartReading | undefined, pinCol: (i: number) => string) {
  const { ctx, info } = c
  const sel = info.selected
  const inv = p.type === 'not' || p.type === 'nand' || p.type === 'nor' || p.type === 'xnor'
  const hi = r?.logic ?? false
  const outCol = hi ? LOGIC_HIGH : LOGIC_LOW
  const stroke = (color: string, pts: number[]) => {
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.moveTo(pts[0], pts[1])
    ctx.lineTo(pts[2], pts[3])
    ctx.stroke()
  }
  ctx.lineWidth = 2.4
  if (p.type === 'not' || p.type === 'buffer') {
    stroke(pinCol(0), [-60, 0, -26, 0])
    stroke(outCol, [inv ? 34 : 24, 0, 60, 0])
    ctx.fillStyle = '#162032'
    ctx.strokeStyle = sel ? SEL : '#e2e8f0'
    ctx.beginPath()
    ctx.moveTo(-26, -24)
    ctx.lineTo(24, 0)
    ctx.lineTo(-26, 24)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    if (inv) {
      ctx.beginPath()
      ctx.arc(29, 0, 5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    return
  }
  const isOr = p.type === 'or' || p.type === 'nor' || p.type === 'xor' || p.type === 'xnor'
  const isXor = p.type === 'xor' || p.type === 'xnor'
  const leadEnd = isOr ? -20 : -28
  stroke(pinCol(0), [-60, -20, leadEnd, -20])
  stroke(pinCol(1), [-60, 20, leadEnd, 20])
  stroke(outCol, [inv ? 36 : 26, 0, 60, 0])
  ctx.fillStyle = '#162032'
  ctx.strokeStyle = sel ? SEL : '#e2e8f0'
  ctx.lineWidth = 2.2
  ctx.beginPath()
  if (!isOr) {
    ctx.moveTo(-28, -28)
    ctx.lineTo(-2, -28)
    ctx.arc(-2, 0, 28, -Math.PI / 2, Math.PI / 2)
    ctx.lineTo(-28, 28)
  } else {
    ctx.moveTo(-28, -28)
    ctx.quadraticCurveTo(8, -28, 26, 0)
    ctx.quadraticCurveTo(8, 28, -28, 28)
    ctx.quadraticCurveTo(-14, 0, -28, -28)
  }
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  if (isXor) {
    ctx.beginPath()
    ctx.moveTo(-35, -26)
    ctx.quadraticCurveTo(-21, 0, -35, 26)
    ctx.stroke()
  }
  if (inv) {
    ctx.beginPath()
    ctx.arc(31, 0, 5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  ctx.fillStyle = '#94a3b8'
  ctx.font = '700 8.5px monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(p.type.toUpperCase(), -4, 1)
}

/** Flip-flops, latch, MUX and 555: a box with named pins. */
function drawChip(c: Ctx, p: Part, pinCol: (i: number) => string) {
  const { ctx, info } = c
  const sel = info.selected
  const pins = circuit.basePinOffsets(p.type)
  const big = p.type === 'timer555'
  const bx = big ? -36 : -32
  const bw = big ? 72 : 64
  const by = big ? -52 : -36
  const bh = big ? 104 : 72
  ctx.lineWidth = 2.2
  pins.forEach((pin, i) => {
    ctx.strokeStyle = pinCol(i)
    ctx.beginPath()
    ctx.moveTo(pin.x, pin.y)
    if (Math.abs(pin.x) === 60) ctx.lineTo(pin.x < 0 ? bx : bx + bw, pin.y)
    else ctx.lineTo(pin.x, pin.y > 0 ? by + bh : by)
    ctx.stroke()
  })
  ctx.fillStyle = '#162032'
  ctx.strokeStyle = sel ? SEL : '#a855f7'
  ctx.beginPath()
  ctx.roundRect(bx, by, bw, bh, 6)
  ctx.fill()
  ctx.stroke()
  ctx.font = '700 9px monospace'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#cbd5e1'
  for (const pin of pins) {
    if (pin.x < 0) {
      ctx.textAlign = 'left'
      ctx.fillText(pin.label, bx + 4, pin.y)
    } else if (pin.x > 0) {
      ctx.textAlign = 'right'
      ctx.fillText(pin.label, bx + bw - 4, pin.y)
    } else {
      ctx.textAlign = 'center'
      ctx.fillText(pin.label, pin.x, by + bh - 8)
    }
  }
  ctx.fillStyle = '#22d3ee'
  ctx.font = '700 10px monospace'
  ctx.textAlign = 'center'
  ctx.fillText(big ? 'NE555' : p.type.toUpperCase(), 0, by + 11)
}

const SEGMENTS: readonly (readonly [number, number, number, number])[] = [
  [-10, -32, 18, -32],
  [20, -30, 20, -8],
  [20, -4, 20, 18],
  [-10, 20, 18, 20],
  [-12, -4, -12, 18],
  [-12, -30, -12, -8],
  [-10, -6, 18, -6],
]

function drawSevenSegment(c: Ctx, r: circuit.PartReading | undefined, pinCol: (i: number) => string) {
  const { ctx, info } = c
  const pins = circuit.basePinOffsets('bcd7seg')
  const bx = -32
  const bw = 72
  const by = -52
  const bh = 88
  ctx.lineWidth = 2.2
  pins.forEach((pin, i) => {
    ctx.strokeStyle = pinCol(i)
    ctx.beginPath()
    ctx.moveTo(pin.x, pin.y)
    ctx.lineTo(bx, pin.y)
    ctx.stroke()
  })
  ctx.fillStyle = '#090d16'
  ctx.strokeStyle = info.selected ? SEL : '#334155'
  ctx.beginPath()
  ctx.roundRect(bx, by, bw, bh, 8)
  ctx.fill()
  ctx.stroke()
  const bits = r ? r.segments : circuit.SEVEN_SEGMENT_MAP[0]
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  SEGMENTS.forEach((s, i) => {
    ctx.strokeStyle = (bits >> (6 - i)) & 1 ? '#f43f5e' : '#1e293b'
    ctx.beginPath()
    ctx.moveTo(s[0], s[1])
    ctx.lineTo(s[2], s[3])
    ctx.stroke()
  })
  ctx.fillStyle = '#94a3b8'
  ctx.font = '700 8px monospace'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  for (const pin of pins) ctx.fillText(pin.label, bx + 3, pin.y)
}
