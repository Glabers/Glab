import { control } from '../../engines'
import type { Point, Rect } from '../../workspace'

type ControlBlock = control.ControlBlock
type BlockType = control.BlockType

interface Placement {
  readonly x: number
  readonly y: number
  /** Mirrored horizontally: input on the right, output on the left. */
  readonly flip: boolean
  /** Text shown in the block; empty or missing means the type's default label. */
  readonly label?: string
}

// The scope's params are Record<string, never>, which no object with geometry can satisfy.
type Params<T extends BlockType> = control.BlockParamsByType[T] extends Record<string, never> ? object : control.BlockParamsByType[T]

/** A block on the board: the engine's block plus where it sits. `type` is the engine's block type. */
export type BlockItem = { [T in BlockType]: { readonly id: string; readonly type: T } & Params<T> & Placement }[BlockType]

/** Signal line from a block's output to input port `toPort` of another block. */
export interface ConnItem {
  readonly id: string
  readonly type: 'conn'
  readonly from: string
  readonly to: string
  readonly toPort: number
}

export type ControlItem = BlockItem | ConnItem

export const isConn = (it: ControlItem): it is ConnItem => it.type === 'conn'
export const isBlock = (it: ControlItem): it is BlockItem => it.type !== 'conn'

interface BlockLook {
  label: string
  w: number
  h: number
  accent: string
}

/** Size, default label and colour per block type, from the prototype. */
export const BLOCK_LOOK: Record<BlockType, BlockLook> = {
  step: { label: 'r(t)', w: 92, h: 52, accent: '#10b981' },
  disturb: { label: 'd(t)', w: 86, h: 48, accent: '#f59e0b' },
  sum: { label: 'Σ', w: 46, h: 46, accent: '#38bdf8' },
  scope: { label: 'Scope y(t)', w: 88, h: 50, accent: '#22d3ee' },
  gain: { label: 'Gain', w: 78, h: 46, accent: '#60a5fa' },
  pid: { label: 'PID', w: 102, h: 54, accent: '#a855f7' },
  leadlag: { label: 'Lead/Lag', w: 106, h: 54, accent: '#c084fc' },
  firstorder: { label: 'G₁(s)', w: 102, h: 52, accent: '#38bdf8' },
  secondorder: { label: 'G₂(s)', w: 118, h: 58, accent: '#38bdf8' },
  tf: { label: 'G(s)', w: 116, h: 56, accent: '#38bdf8' },
  integrator: { label: 'Integrator', w: 86, h: 50, accent: '#818cf8' },
  deriv: { label: 'Deriv', w: 92, h: 50, accent: '#818cf8' },
  sensor: { label: 'H(s)', w: 96, h: 50, accent: '#f472b6' },
  delay: { label: 'Delay', w: 92, h: 50, accent: '#fb923c' },
  sat: { label: 'Sat', w: 84, h: 48, accent: '#fb7185' },
  relay: { label: 'Relay', w: 84, h: 48, accent: '#fb7185' },
}

export function blockLabel(b: BlockItem): string {
  return b.label?.trim() ? b.label : BLOCK_LOOK[b.type].label
}

export function blockRect(b: BlockItem): Rect {
  const { w, h } = BLOCK_LOOK[b.type]
  return { x: b.x - w / 2, y: b.y - h / 2, w, h }
}

/** Direction a signal travels when it arrives at an input port. */
export type Approach = 'right' | 'left' | 'up' | 'down'

export interface InPort {
  x: number
  y: number
  approach: Approach
}

export interface OutPort {
  x: number
  y: number
  /** +1 when the output faces right, -1 when it faces left. */
  dir: 1 | -1
}

/** Input ports in port order. A summing junction has left + bottom (2 inputs) or left + top + bottom (3). */
export function inputPorts(b: BlockItem): InPort[] {
  const { w } = BLOCK_LOOK[b.type]
  const hw = w / 2
  if (b.type === 'step' || b.type === 'disturb') return []
  if (b.type === 'sum') {
    const left: InPort = { x: b.x - hw, y: b.y, approach: 'right' }
    const top: InPort = { x: b.x, y: b.y - hw, approach: 'down' }
    const bottom: InPort = { x: b.x, y: b.y + hw, approach: 'up' }
    return control.inputCount(b) >= 3 ? [left, top, bottom] : [left, bottom]
  }
  const f = b.flip ? -1 : 1
  return [{ x: b.x - f * hw, y: b.y, approach: b.flip ? 'left' : 'right' }]
}

export function outputPort(b: BlockItem): OutPort | null {
  if (b.type === 'scope') return null
  const hw = BLOCK_LOOK[b.type].w / 2
  // The summing junction never flips (as in the prototype).
  const dir = b.flip && b.type !== 'sum' ? -1 : 1
  return { x: b.x + dir * hw, y: b.y, dir }
}

/** Short horizontal run out of a port before a line turns. */
const STUB = 18
/** Clearance below (or above) the blocks for lines that loop back. */
const LOOP_CLEARANCE = 26

/** Auto-routed polyline from an output port to an input port, going around the two blocks when it runs backwards. */
export function routeWire(from: BlockItem, to: BlockItem, toPort: number): Point[] {
  const op = outputPort(from)
  const ip = inputPorts(to)[toPort]
  if (!op || !ip) return []
  const p1 = { x: op.x, y: op.y }
  const p2 = { x: ip.x, y: ip.y }
  const ra = blockRect(from)
  const rb = blockRect(to)
  const below = Math.max(ra.y + ra.h, rb.y + rb.h) + LOOP_CLEARANCE
  const above = Math.min(ra.y, rb.y) - LOOP_CLEARANCE
  const s1x = p1.x + op.dir * STUB

  if (ip.approach === 'right' || ip.approach === 'left') {
    const adir = ip.approach === 'right' ? 1 : -1
    const s2x = p2.x - adir * STUB
    if (adir === op.dir) {
      const gap = (p2.x - p1.x) * adir
      if (Math.abs(p1.y - p2.y) < 0.5 && gap > 0) return [p1, p2]
      if (gap >= STUB) {
        const mx = (p1.x + p2.x) / 2
        return [p1, { x: mx, y: p1.y }, { x: mx, y: p2.y }, p2]
      }
      // Runs backwards (a feedback line): loop under both blocks.
      return [p1, { x: s1x, y: p1.y }, { x: s1x, y: below }, { x: s2x, y: below }, { x: s2x, y: p2.y }, p2]
    }
    // Output and input face each other's far side (into a flipped block): one vertical run outside both stubs.
    const mx = op.dir > 0 ? Math.max(s1x, s2x) : Math.min(s1x, s2x)
    if (Math.abs(p1.y - p2.y) < 0.5) return [p1, { x: mx, y: p1.y }, { x: mx, y: below }, { x: s2x, y: below }, p2]
    return [p1, { x: mx, y: p1.y }, { x: mx, y: p2.y }, p2]
  }

  // Vertical arrival: the bottom (approach up) or top (approach down) port of a summing junction.
  const fromBelow = ip.approach === 'up'
  const ahead = (p2.x - s1x) * op.dir >= 0
  const clearSide = fromBelow ? p1.y > p2.y + STUB : p1.y < p2.y - STUB
  if (ahead && clearSide) return [p1, { x: p2.x, y: p1.y }, p2]
  const ly = fromBelow ? Math.max(below, p2.y + STUB) : Math.min(above, p2.y - STUB)
  return [p1, { x: s1x, y: p1.y }, { x: s1x, y: ly }, { x: p2.x, y: ly }, p2]
}

export function polylineRect(pts: readonly Point[]): Rect {
  if (pts.length === 0) return { x: 0, y: 0, w: 0, h: 0 }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

export function connPoints(c: ConnItem, byId: ReadonlyMap<string, ControlItem>): Point[] {
  const a = byId.get(c.from)
  const b = byId.get(c.to)
  if (!a || !b || !isBlock(a) || !isBlock(b)) return []
  return routeWire(a, b, c.toPort)
}

export type PortHit = { kind: 'out'; blockId: string } | { kind: 'in'; blockId: string; port: number }

/** Nearest port within `tol` world units, top-most block first. */
export function hitPort(items: readonly ControlItem[], p: Point, tol: number, kind?: PortHit['kind']): PortHit | null {
  let best: PortHit | null = null
  let bestD = tol
  for (const it of items) {
    if (!isBlock(it)) continue
    if (kind !== 'in') {
      const op = outputPort(it)
      if (op) {
        const d = Math.hypot(p.x - op.x, p.y - op.y)
        if (d <= bestD) {
          bestD = d
          best = { kind: 'out', blockId: it.id }
        }
      }
    }
    if (kind !== 'out') {
      inputPorts(it).forEach((ip, port) => {
        const d = Math.hypot(p.x - ip.x, p.y - ip.y)
        if (d <= bestD) {
          bestD = d
          best = { kind: 'in', blockId: it.id, port }
        }
      })
    }
  }
  return best
}

/**
 * Board with a new line from `from` to input `port` of `to`. An input takes one line, so a line already on that
 * input is replaced. Returns null when the line isn't allowed (same block, missing block, no such port).
 */
export function withConnection(
  items: readonly ControlItem[],
  from: string,
  to: string,
  port: number,
  id: string,
): ControlItem[] | null {
  if (from === to) return null
  const a = items.find((it) => it.id === from)
  const b = items.find((it) => it.id === to)
  if (!a || !b || !isBlock(a) || !isBlock(b) || !outputPort(a) || port < 0 || port >= inputPorts(b).length) return null
  const exists = items.some((it) => isConn(it) && it.from === from && it.to === to && it.toPort === port)
  if (exists) return null
  const kept = items.filter((it) => !(isConn(it) && it.to === to && it.toPort === port))
  return [...kept, { id, type: 'conn', from, to, toPort: port }]
}

/**
 * Switches a summing junction between 2 and 3 inputs. Port order is left, (top), bottom, so lines keep their side:
 * the bottom input moves between port 1 and port 2, and lines on the top input are removed when it goes away.
 */
export function toggleSumInputs(items: readonly ControlItem[], sumId: string): ControlItem[] {
  const sum = items.find((it) => it.id === sumId)
  if (!sum || sum.type !== 'sum') return [...items]
  const signs = sum.signs?.length ? sum.signs : [1, -1]
  const toThree = signs.length < 3
  const nextSigns = toThree ? [signs[0], 1, signs[1] ?? -1] : [signs[0], signs[2] ?? -1]
  const out: ControlItem[] = []
  for (const it of items) {
    if (it.id === sumId) out.push({ ...sum, signs: nextSigns })
    else if (isConn(it) && it.to === sumId) {
      if (toThree) out.push(it.toPort === 1 ? { ...it, toPort: 2 } : it)
      else if (it.toPort === 2) out.push({ ...it, toPort: 1 })
      else if (it.toPort === 0) out.push(it)
    } else out.push(it)
  }
  return out
}

const geometryKeys = new Set(['x', 'y', 'flip', 'label'])

/** The engine's view of the board: blocks without geometry, lines as engine connections. */
export function toDiagram(items: readonly ControlItem[]): control.ControlDiagram {
  const blocks: ControlBlock[] = []
  const connections: control.ControlConnection[] = []
  for (const it of items) {
    if (isConn(it)) connections.push({ id: it.id, fromBlockId: it.from, toBlockId: it.to, toPort: it.toPort })
    else blocks.push(Object.fromEntries(Object.entries(it).filter(([k]) => !geometryKeys.has(k))) as ControlBlock)
  }
  return { blocks, connections }
}

export function createBlockItem(type: BlockType, id: string, at: Point, flip?: boolean): BlockItem {
  // The prototype drops the feedback sensor already flipped, ready for a feedback path.
  return { ...control.createBlock(type, id), x: at.x, y: at.y, flip: flip ?? type === 'sensor' } as BlockItem
}

/** A preset's board with fresh ids from `newId`, placed at the prototype's positions. */
export function buildPreset(preset: control.ControlPreset, newId: (type: string) => string): ControlItem[] {
  const ids = new Map<string, string>()
  const blocks = preset.diagram.blocks.map((b) => {
    const id = newId(b.type)
    ids.set(b.id, id)
    const at = preset.layout[b.id] ?? { x: 0, y: 0 }
    return { ...b, id, x: at.x, y: at.y, flip: at.flip ?? false } as BlockItem
  })
  const conns: ConnItem[] = preset.diagram.connections.map((c) => ({
    id: newId('conn'),
    type: 'conn',
    from: ids.get(c.fromBlockId) ?? c.fromBlockId,
    to: ids.get(c.toBlockId) ?? c.toBlockId,
    toPort: c.toPort,
  }))
  return [...blocks, ...conns]
}

const WAVES: readonly control.SourceWave[] = ['step', 'sine', 'ramp', 'square', 'impulse']
export const SOURCE_WAVES = WAVES

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function parseBlock(r: Record<string, unknown>, type: BlockType, id: string): BlockItem {
  const defaults = control.BLOCK_DEFAULTS[type] as Record<string, unknown>
  const params: Record<string, unknown> = {}
  for (const [k, d] of Object.entries(defaults)) {
    const v = r[k]
    if (typeof d === 'number') params[k] = finite(v) ? v : d
    else if (typeof d === 'string') params[k] = k === 'wave' ? (WAVES.includes(v as control.SourceWave) ? v : d) : typeof v === 'string' ? v : d
    else if (Array.isArray(d)) {
      const ok = Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every((s) => s === 1 || s === -1)
      params[k] = ok ? [...(v as number[])] : [...d]
    }
  }
  return {
    ...control.createBlock(type, id),
    ...params,
    id,
    type,
    x: finite(r.x) ? r.x : 0,
    y: finite(r.y) ? r.y : 0,
    flip: r.flip === true,
    ...(typeof r.label === 'string' && r.label ? { label: r.label } : {}),
  } as BlockItem
}

/** Items from an opened file. Unknown entries are skipped; lines to missing blocks or ports are dropped. */
export function parseItems(data: unknown): ControlItem[] | null {
  if (!Array.isArray(data)) return null
  const blocks: BlockItem[] = []
  const conns: ConnItem[] = []
  const seen = new Set<string>()
  for (const raw of data) {
    if (typeof raw !== 'object' || raw === null) continue
    const r = raw as Record<string, unknown>
    if (typeof r.id !== 'string' || r.id === '' || seen.has(r.id)) continue
    if (r.type === 'conn') {
      if (typeof r.from !== 'string' || typeof r.to !== 'string' || !Number.isInteger(r.toPort)) continue
      conns.push({ id: r.id, type: 'conn', from: r.from, to: r.to, toPort: r.toPort as number })
      seen.add(r.id)
    } else if (control.isBlockType(r.type)) {
      blocks.push(parseBlock(r, r.type, r.id))
      seen.add(r.id)
    }
  }
  const byId = new Map(blocks.map((b) => [b.id, b]))
  const valid = conns.filter((c) => {
    const a = byId.get(c.from)
    const b = byId.get(c.to)
    return a && b && c.from !== c.to && outputPort(a) && c.toPort >= 0 && c.toPort < inputPorts(b).length
  })
  const lastInto = new Map(valid.map((c) => [`${c.to}:${c.toPort}`, c.id]))
  return [...blocks, ...valid.filter((c) => lastInto.get(`${c.to}:${c.toPort}`) === c.id)]
}
