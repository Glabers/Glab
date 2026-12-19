import {
  CONTACT_TYPES,
  OUTPUT_TYPES,
  RUNG_COLUMNS,
  clearProgram,
  sanitizePt,
  sanitizePv,
  validOutputTags,
  type Branch,
  type Contact,
  type ContactType,
  type Output,
  type OutputType,
  type Program,
  type Rung,
} from './program.ts'
import { isTag } from './tags.ts'

type Raw = Record<string, unknown>
const asObject = (v: unknown): Raw => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const isColumn = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < RUNG_COLUMNS

/** Unknown type: a wire (the prototype treated unknown contacts as passing). Missing address on a contact: I0.0, as the editor does. */
function normalizeContact(raw: unknown): Contact {
  const o = asObject(raw)
  const tag = typeof o.tag === 'string' && isTag(o.tag) ? o.tag : ''
  const known = (CONTACT_TYPES as readonly unknown[]).includes(o.type)
  const type = known ? (o.type as ContactType) : 'EMPTY'
  if (type !== 'EMPTY' && tag === '') return { type, tag: 'I0.0' }
  return { type, tag }
}

function normalizeBranch(raw: unknown): Branch | null {
  const o = asObject(raw)
  if (!isColumn(o.fromCol) || !isColumn(o.toCol) || o.fromCol > o.toCol) return null
  const cells = asArray(o.cells).map(normalizeContact)
  if (!cells.length) return null
  return { fromCol: o.fromCol, toCol: o.toCol, cells }
}

function normalizeOutput(raw: unknown): Output {
  const o = asObject(raw)
  const type = (OUTPUT_TYPES as readonly unknown[]).includes(o.type) ? (o.type as OutputType) : 'COIL'
  const valid = validOutputTags(type)
  const tag = typeof o.tag === 'string' && isTag(o.tag) && valid.includes(o.tag) ? o.tag : valid[0]
  return { type, tag, pt: sanitizePt(o.pt), pv: sanitizePv(o.pv) }
}

/**
 * A valid program from untrusted data (a saved file, storage), with an explicit fallback for
 * every missing or bad field. Never throws; always returns at least one rung.
 */
export function normalizeProgram(raw: unknown): Program {
  const rawRungs = asArray(asObject(raw).rungs)
  if (!rawRungs.length) return clearProgram()

  const taken = new Set<string>()
  const ids = rawRungs.map((r) => {
    const id = asObject(r).id
    if (typeof id !== 'string' || id === '' || taken.has(id)) return null
    taken.add(id)
    return id
  })
  let next = 1
  const freshId = () => {
    while (taken.has(`r${next}`)) next++
    taken.add(`r${next}`)
    return `r${next}`
  }

  const rungs = rawRungs.map((raw, i): Rung => {
    const o = asObject(raw)
    const cols = asArray(o.cols).slice(0, RUNG_COLUMNS).map(normalizeContact)
    while (cols.length < RUNG_COLUMNS) cols.push({ type: 'EMPTY', tag: '' })
    return {
      id: ids[i] ?? freshId(),
      comment: typeof o.comment === 'string' ? o.comment : '',
      cols,
      branches: asArray(o.branches)
        .map(normalizeBranch)
        .filter((b): b is Branch => b !== null),
      out: normalizeOutput(o.out),
    }
  })
  return { rungs }
}
