import * as arduino from '../../engines/arduino'
import type { LabAdapter } from '../../workspace'

export type PartType = arduino.PartType
export type BbRow = arduino.BbRow

/** A part on the bench. Board parts have col/row; servo and HC-SR04 sit beside the board in a slot. */
export interface PartItem {
  readonly id: string
  readonly type: PartType
  readonly col?: number
  readonly row?: BbRow
  readonly slot?: number
}

export interface WireItem {
  readonly id: string
  readonly type: 'wire'
  readonly from: string
  readonly to: string
  readonly color: string
}

export type ArdItem = PartItem | WireItem

export function isWire(it: ArdItem): it is WireItem {
  return it.type === 'wire'
}

export function isPart(it: ArdItem): it is PartItem {
  return it.type !== 'wire'
}

export const WIRE_COLORS = [
  { id: 'red', hex: '#ef4444' },
  { id: 'black', hex: '#1e293b' },
  { id: 'green', hex: '#22c55e' },
  { id: 'blue', hex: '#38bdf8' },
  { id: 'yellow', hex: '#eab308' },
  { id: 'orange', hex: '#f97316' },
  { id: 'purple', hex: '#a855f7' },
] as const

/** Off-board parts get this many places beside the board per type. */
export const MAX_SLOTS = 4

const TOP_HALF: readonly BbRow[] = ['a', 'b', 'c', 'd', 'e']
const BOTTOM_HALF: readonly BbRow[] = ['f', 'g', 'h', 'i', 'j']

/** Rows within `spread` of `row`, staying on the same side of the centre trench. */
function rowsAround(row: BbRow, spread: number): BbRow[] {
  const half = TOP_HALF.includes(row) ? TOP_HALF : BOTTOM_HALF.includes(row) ? BOTTOM_HALF : [row]
  const i = half.indexOf(row)
  return half.filter((_, j) => Math.abs(j - i) <= spread)
}

/**
 * Holes a board part covers with its leads or body. Two parts whose footprints share a hole would sit on top of
 * each other. Pot and buzzer bodies are wider than one row.
 */
export function footprint(p: PartItem): Set<string> | null {
  if (!arduino.isOnBoard(p.type)) return null
  const layout = arduino.PART_LAYOUT[p.type]
  const col = p.col ?? 1
  const row = p.row ?? layout.row
  const rows = p.type === 'button' ? (['e', 'f'] as BbRow[]) : rowsAround(row, p.type === 'pot' || p.type === 'buzzer' ? 1 : 0)
  const holes = new Set<string>()
  for (let c = col; c <= col + layout.span; c++) for (const r of rows) holes.add(`${c}:${r}`)
  return holes
}

function collides(a: PartItem, b: PartItem): boolean {
  if (a.id === b.id) return false
  const fa = footprint(a)
  const fb = footprint(b)
  if (!fa || !fb) return !fa && !fb && a.type === b.type && (a.slot ?? 0) === (b.slot ?? 0)
  for (const h of fa) if (fb.has(h)) return true
  return false
}

/** True when `part` fits on the board at its place without overlapping another part. */
export function canPlace(items: readonly ArdItem[], part: PartItem): boolean {
  if (arduino.isOnBoard(part.type)) {
    const col = part.col ?? 1
    if (col < 1 || col > arduino.maxCol(part.type)) return false
  } else {
    const slot = part.slot ?? 0
    if (slot < 0 || slot >= MAX_SLOTS) return false
  }
  return !items.some((it) => isPart(it) && collides(part, it))
}

/** A new part of `type` at the first free place (columns left to right, or the first free slot), or null if full. */
export function placeNew(items: readonly ArdItem[], type: PartType, id: string): PartItem | null {
  if (!arduino.isOnBoard(type)) {
    for (let slot = 0; slot < MAX_SLOTS; slot++) {
      const part: PartItem = { id, type, slot }
      if (canPlace(items, part)) return part
    }
    return null
  }
  const row = arduino.PART_LAYOUT[type].row
  for (let col = 1; col <= arduino.maxCol(type); col++) {
    const part: PartItem = { id, type, col, row }
    if (canPlace(items, part)) return part
  }
  return null
}

/** The part moved to the nearest free column in direction `dir`, skipping occupied places; null if there is none. */
export function moveAlong(items: readonly ArdItem[], part: PartItem, dir: -1 | 1): PartItem | null {
  if (!arduino.isOnBoard(part.type)) return null
  for (let col = (part.col ?? 1) + dir; col >= 1 && col <= arduino.maxCol(part.type); col += dir) {
    const moved: PartItem = { ...part, col }
    if (canPlace(items, moved)) return moved
  }
  return null
}

/** The part id a pin reference belongs to ('comp:<id>:<lead>'), or null for Arduino pins and holes. */
export function partOfRef(ref: string): string | null {
  const m = /^comp:([^:]+):[^:]+$/.exec(ref)
  return m ? m[1] : null
}

export function sameWire(w: WireItem, from: string, to: string): boolean {
  return (w.from === from && w.to === to) || (w.from === to && w.to === from)
}

export function toCircuit(items: readonly ArdItem[]): arduino.CircuitSpec {
  const parts: arduino.PartSpec[] = []
  const wires: arduino.WireSpec[] = []
  for (const it of items) {
    if (isWire(it)) wires.push({ id: it.id, from: it.from, to: it.to, color: it.color })
    else parts.push(arduino.isOnBoard(it.type) ? { id: it.id, type: it.type, col: it.col, row: it.row } : { id: it.id, type: it.type, slot: it.slot })
  }
  return { parts, wires }
}

/** A preset's board with fresh session ids, so the engine never mixes state of parts from another board. */
export function presetItems(preset: arduino.ArduinoPreset, newId: (type: string) => string): ArdItem[] {
  const ids = new Map<string, string>()
  const items: ArdItem[] = []
  for (const p of preset.circuit.parts) {
    const id = newId(p.type)
    ids.set(p.id, id)
    items.push(arduino.isOnBoard(p.type) ? { id, type: p.type, col: p.col, row: p.row } : { id, type: p.type, slot: p.slot ?? 0 })
  }
  const remap = (ref: string) => {
    const part = partOfRef(ref)
    const id = part ? ids.get(part) : undefined
    return id ? ref.replace(`comp:${part}:`, `comp:${id}:`) : ref
  }
  for (const w of preset.circuit.wires) {
    items.push({ id: newId('wire'), type: 'wire', from: remap(w.from), to: remap(w.to), color: w.color ?? WIRE_COLORS[0].hex })
  }
  return items
}

/**
 * The workspace store keeps the board, selection, undo and session-unique ids. The 2D canvas members are unused
 * because this lab draws in 3D; bounds only need to be consistent.
 */
export const adapter: LabAdapter<ArdItem> = {
  labId: 'arduino',
  bounds: (it) => (isPart(it) ? { x: (it.col ?? it.slot ?? 0) * 20, y: 0, w: 20, h: 20 } : { x: 0, y: 0, w: 0, h: 0 }),
  layer: (it) => (isWire(it) ? 0 : 1),
  refs: (it) => (isWire(it) ? [it.from, it.to].map(partOfRef).filter((id): id is string => id !== null) : []),
  translate: (it) => it,
  withIds: (it, id, mapRef) => {
    if (!isWire(it)) return { ...it, id }
    const remap = (ref: string) => {
      const part = partOfRef(ref)
      return part ? ref.replace(`comp:${part}:`, `comp:${mapRef(part)}:`) : ref
    }
    return { ...it, id, from: remap(it.from), to: remap(it.to) }
  },
  draw: () => {},
  parseItems: () => null,
}
