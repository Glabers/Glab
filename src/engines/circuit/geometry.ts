import { GRID } from './constants.ts'
import { TWO_TERMINAL_TYPES, type Part, type PartType } from './parts.ts'

export interface Point {
  x: number
  y: number
}

export interface Pin extends Point {
  /** Pin name as printed on the part (B, C, E, OUT, VCC...). */
  label: string
}

export function snapToGrid(v: number): number {
  return Math.round(v / GRID) * GRID
}

/** Map key of a board point; two pins with the same key are connected. */
export function pointKey(x: number, y: number): string {
  return `${Math.round(x)},${Math.round(y)}`
}

export function rotatePoint(px: number, py: number, rotDeg: number): Point {
  const r = ((rotDeg % 360) + 360) % 360
  if (r === 90) return { x: -py, y: px }
  if (r === 180) return { x: -px, y: -py }
  if (r === 270) return { x: py, y: -px }
  return { x: px, y: py }
}

const PIN_OFFSETS: Partial<Record<PartType, readonly Pin[]>> = {
  pot: [
    { x: -40, y: 0, label: '1' },
    { x: 40, y: 0, label: '2' },
    { x: 0, y: -40, label: 'W' },
  ],
  spdt: [
    { x: -40, y: 0, label: 'C' },
    { x: 40, y: -20, label: 'A' },
    { x: 40, y: 20, label: 'B' },
  ],
  npn: [
    { x: -40, y: 0, label: 'B' },
    { x: 20, y: -40, label: 'C' },
    { x: 20, y: 40, label: 'E' },
  ],
  nmos: [
    { x: -40, y: 0, label: 'G' },
    { x: 20, y: -40, label: 'D' },
    { x: 20, y: 40, label: 'S' },
  ],
  opamp: [
    { x: -40, y: -20, label: '+' },
    { x: -40, y: 20, label: '-' },
    { x: 40, y: 0, label: 'OUT' },
  ],
  logic_in: [{ x: 40, y: 0, label: 'Y' }],
  logic_probe: [{ x: -40, y: 0, label: 'IN' }],
  not: [
    { x: -60, y: 0, label: 'A' },
    { x: 60, y: 0, label: 'Y' },
  ],
  and: [
    { x: -60, y: -20, label: 'A' },
    { x: -60, y: 20, label: 'B' },
    { x: 60, y: 0, label: 'Y' },
  ],
  srlatch: [
    { x: -60, y: -20, label: 'S' },
    { x: -60, y: 20, label: 'R' },
    { x: 60, y: -20, label: 'Q' },
    { x: 60, y: 20, label: 'Q̄' },
  ],
  dff: [
    { x: -60, y: -20, label: 'D' },
    { x: -60, y: 20, label: 'CLK' },
    { x: 60, y: -20, label: 'Q' },
    { x: 60, y: 20, label: 'Q̄' },
  ],
  jkff: [
    { x: -60, y: -20, label: 'J' },
    { x: -60, y: 0, label: 'CLK' },
    { x: -60, y: 20, label: 'K' },
    { x: 60, y: -20, label: 'Q' },
    { x: 60, y: 20, label: 'Q̄' },
  ],
  mux2: [
    { x: -60, y: -20, label: 'D0' },
    { x: -60, y: 20, label: 'D1' },
    { x: 0, y: 60, label: 'S' },
    { x: 60, y: 0, label: 'Y' },
  ],
  bcd7seg: [
    { x: -60, y: -40, label: '1' },
    { x: -60, y: -20, label: '2' },
    { x: -60, y: 0, label: '4' },
    { x: -60, y: 20, label: '8' },
  ],
  // Pin order is the NE555 package order 1..8.
  timer555: [
    { x: -60, y: 40, label: 'GND' },
    { x: -60, y: 20, label: 'TRIG' },
    { x: 60, y: 0, label: 'OUT' },
    { x: -60, y: -40, label: 'RST' },
    { x: 60, y: 40, label: 'CTRL' },
    { x: -60, y: -20, label: 'THRS' },
    { x: 60, y: -20, label: 'DIS' },
    { x: 60, y: -40, label: 'VCC' },
  ],
}
PIN_OFFSETS.pnp = PIN_OFFSETS.npn
PIN_OFFSETS.pmos = PIN_OFFSETS.nmos
PIN_OFFSETS.clock = PIN_OFFSETS.logic_in
PIN_OFFSETS.buffer = PIN_OFFSETS.not
for (const g of ['or', 'nand', 'nor', 'xor', 'xnor'] as const) PIN_OFFSETS[g] = PIN_OFFSETS.and

/** Pin positions of a multi-pin part relative to its centre, before rotation. Empty for two-terminal parts. */
export function basePinOffsets(type: PartType): readonly Pin[] {
  return PIN_OFFSETS[type] ?? []
}

/** World positions of a part's pins, in the order the simulator uses. */
export function partPins(p: Part): Pin[] {
  if (p.type === 'ground') return [{ x: p.x1, y: p.y1, label: 'GND' }]
  if (TWO_TERMINAL_TYPES.has(p.type)) {
    return [
      { x: p.x1, y: p.y1, label: '1' },
      { x: p.x2, y: p.y2, label: '2' },
    ]
  }
  return basePinOffsets(p.type).map((o) => {
    const r = rotatePoint(o.x, o.y, p.rot)
    return { x: p.x + r.x, y: p.y + r.y, label: o.label }
  })
}

export function partCenter(p: Part): Point {
  if (p.type === 'ground') return { x: p.x1, y: p.y1 }
  if (TWO_TERMINAL_TYPES.has(p.type)) return { x: (p.x1 + p.x2) / 2, y: (p.y1 + p.y2) / 2 }
  return { x: p.x, y: p.y }
}

/** Parameter t in (0,1) where point p lies strictly inside segment a-b (within 0.8 units), else null. */
export function pointStrictlyOnSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number | null {
  const dx = x2 - x1
  const dy = y2 - y1
  const l2 = dx * dx + dy * dy
  if (l2 < 1e-4) return null
  const t = ((px - x1) * dx + (py - y1) * dy) / l2
  if (t <= 0.005 || t >= 0.995) return null
  const d = Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
  return d <= 0.8 ? t : null
}
