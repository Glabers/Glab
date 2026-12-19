import * as circuit from '../../engines/circuit'
import { distToSegment, GRID, snap, type Point, type Rect } from '../../workspace'

export type Part = circuit.Part
export type PartType = circuit.PartType

/** Default length of a two-terminal part placed with a plain click (world units). */
export const DEFAULT_SPAN = 80
/** Pick distances from the prototype, in world units. */
const WIRE_HIT = 9
const TWO_TERMINAL_HIT = 15
const GROUND_HIT = 20

export const isTwoTerminal = (type: string): boolean => circuit.TWO_TERMINAL_TYPES.has(type as PartType)

/** Half size of the square a multi-pin part occupies. */
function blockRadius(type: PartType): number {
  return type === 'timer555' || type === 'bcd7seg' ? 54 : 42
}

export function partBounds(p: Part): Rect {
  if (p.type === 'ground') return { x: p.x1 - GROUND_HIT, y: p.y1 - 12, w: GROUND_HIT * 2, h: 40 }
  if (isTwoTerminal(p.type)) {
    const g = p.type === 'wire' ? WIRE_HIT : TWO_TERMINAL_HIT
    const x = Math.min(p.x1, p.x2) - g
    const y = Math.min(p.y1, p.y2) - g
    return { x, y, w: Math.abs(p.x2 - p.x1) + 2 * g, h: Math.abs(p.y2 - p.y1) + 2 * g }
  }
  const r = blockRadius(p.type)
  return { x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r }
}

export function partHit(p: Part, at: Point, tolerance: number): boolean {
  if (p.type === 'ground') return Math.hypot(at.x - p.x1, at.y - (p.y1 + 8)) < Math.max(GROUND_HIT, tolerance)
  if (isTwoTerminal(p.type)) {
    const g = p.type === 'wire' ? WIRE_HIT : TWO_TERMINAL_HIT
    return distToSegment(at, { x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 }) < Math.max(g, tolerance)
  }
  const r = blockRadius(p.type)
  return Math.abs(at.x - p.x) <= r && Math.abs(at.y - p.y) <= r
}

export function translatePart(p: Part, dx: number, dy: number): Part {
  if (p.type === 'ground') return { ...p, x1: p.x1 + dx, y1: p.y1 + dy }
  if (isTwoTerminal(p.type)) return { ...p, x1: p.x1 + dx, y1: p.y1 + dy, x2: p.x2 + dx, y2: p.y2 + dy }
  return { ...p, x: p.x + dx, y: p.y + dy }
}

/**
 * Multi-pin parts turn 90° clockwise about their centre. Two-terminal parts turn about their grid-snapped
 * midpoint so both ends stay on the grid. Wires and ground stay as they are.
 */
export function rotatePart(p: Part): Part {
  if (p.type === 'wire' || p.type === 'ground') return p
  if (isTwoTerminal(p.type)) {
    const cx = snap((p.x1 + p.x2) / 2)
    const cy = snap((p.y1 + p.y2) / 2)
    const turn = (x: number, y: number) => ({ x: cx - (y - cy), y: cy + (x - cx) })
    const a = turn(p.x1, p.y1)
    const b = turn(p.x2, p.y2)
    return { ...p, x1: a.x, y1: a.y, x2: b.x, y2: b.y }
  }
  return { ...p, rot: ((p.rot + 90) % 360) as circuit.Rotation }
}

/** A new part from a palette tool. Two-terminal parts start at `at` and span DEFAULT_SPAN to the right. */
export function createPart(tool: string, at: Point, id: string): Part | null {
  if (!(circuit.PART_TYPES as readonly string[]).includes(tool)) return null
  const type = tool as PartType
  if (type === 'ground') return circuit.makePart(type, { id, x1: at.x, y1: at.y })
  if (isTwoTerminal(type)) return spanPart(type, at, { x: at.x + DEFAULT_SPAN, y: at.y }, id)
  return circuit.makePart(type, { id, x: at.x, y: at.y })
}

/** A two-terminal part (or wire) from a to b. */
export function spanPart(type: PartType, a: Point, b: Point, id: string): Part {
  return circuit.makePart(type, { id, x1: a.x, y1: a.y, x2: b.x, y2: b.y })
}

/** Click on a switch, SPDT or logic input toggles it. */
export function activatePart(p: Part): Part | null {
  if (p.type === 'switch') return { ...p, closed: !p.closed }
  if (p.type === 'spdt') return { ...p, switchPos: p.switchPos === 0 ? 1 : 0 }
  if (p.type === 'logic_in') return { ...p, logicState: !p.logicState }
  return null
}

export function parseParts(data: unknown): Part[] | null {
  if (!Array.isArray(data)) return null
  const out: Part[] = []
  for (const raw of data) {
    const p = circuit.normalizePart(raw)
    if (!p) return null
    out.push(p)
  }
  return out
}

export { GRID }
