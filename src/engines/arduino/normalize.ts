import { isBbRow } from './breadboard'
import type { CircuitSpec, Diagnostic, WireSpec } from './circuit'
import { ELECTRICAL, PART_LAYOUT, PART_TYPES, type PartSpec, type PartType } from './parts'

/**
 * Turns circuit data from outside (UI state, saved files) into a valid CircuitSpec. Every value gets
 * an explicit fallback; anything dropped or replaced is reported as a diagnostic.
 */
export function normalizeCircuit(raw: unknown): { spec: CircuitSpec; issues: Diagnostic[] } {
  const issues: Diagnostic[] = []
  const src = isObject(raw) ? raw : {}
  const parts: PartSpec[] = []
  const ids = new Set<string>()

  for (const [i, p] of asArray(src.parts).entries()) {
    if (!isObject(p) || typeof p.id !== 'string' || p.id === '' || !PART_TYPES.includes(p.type as PartType)) {
      const what = isObject(p) ? `id ${String(p.id)}, type ${String(p.type)}` : String(p)
      issues.push({ kind: 'invalid-part', message: `part #${i} dropped (${what})` })
      continue
    }
    const id = p.id
    if (ids.has(id)) {
      issues.push({ kind: 'duplicate-id', partId: id, message: `part id '${id}' is used twice; the second one was dropped` })
      continue
    }
    ids.add(id)
    const type = p.type as PartType
    const part: PartSpec = { id, type }
    if (PART_LAYOUT[type].offBoard) {
      part.slot = finiteOr(p.slot, 0)
    } else {
      if (typeof p.col === 'number' && Number.isFinite(p.col)) part.col = Math.round(p.col)
      else {
        part.col = 1
        issues.push({ kind: 'invalid-placement', partId: id, message: `part ${id}: column ${String(p.col)} is not a number; using 1` })
      }
      if (p.row === undefined) part.row = PART_LAYOUT[type].row
      else if (typeof p.row === 'string' && isBbRow(p.row)) part.row = p.row
      else {
        part.row = PART_LAYOUT[type].row
        issues.push({ kind: 'invalid-placement', partId: id, message: `part ${id}: unknown row '${String(p.row)}'; using '${part.row}'` })
      }
    }
    const value = (key: 'ohms' | 'potValue' | 'distanceCm', fallback: number, min: number) => {
      const v = p[key]
      if (v === undefined) return
      if (typeof v === 'number' && Number.isFinite(v) && v > min) part[key] = v
      else {
        part[key] = fallback
        issues.push({ kind: 'invalid-value', partId: id, message: `part ${id}: ${key} ${String(v)} is invalid; using ${fallback}` })
      }
    }
    if (type === 'resistor') value('ohms', ELECTRICAL.resistorOhms, 0)
    if (type === 'pot') value('potValue', 512, -1)
    if (type === 'ultrasonic') value('distanceCm', 45, -1)
    if (type === 'button') part.pressed = p.pressed === true
    parts.push(part)
  }

  const wires: WireSpec[] = []
  for (const [i, w] of asArray(src.wires).entries()) {
    if (!isObject(w) || typeof w.from !== 'string' || typeof w.to !== 'string') {
      const id = isObject(w) && typeof w.id === 'string' ? w.id : `#${i}`
      issues.push({ kind: 'invalid-ref', wireId: id, message: `wire ${id} dropped: it needs string 'from' and 'to'` })
      continue
    }
    const wire: WireSpec = { from: w.from, to: w.to }
    if (typeof w.id === 'string') wire.id = w.id
    if (typeof w.color === 'string') wire.color = w.color
    wires.push(wire)
  }
  return { spec: { parts, wires }, issues }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}
