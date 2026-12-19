import { ALL_TAGS, COUNTER_TAGS, MEMORY_TAGS, OUTPUT_TAGS, TIMER_TAGS, type Tag } from './tags.ts'

export const CONTACT_TYPES = ['NO', 'NC', 'P', 'N', 'EMPTY'] as const
export const OUTPUT_TYPES = ['COIL', 'NCOIL', 'SET', 'RESET', 'TON', 'TOF', 'CTU'] as const
export type ContactType = (typeof CONTACT_TYPES)[number]
export type OutputType = (typeof OUTPUT_TYPES)[number]

/** EMPTY is a straight wire; it keeps its old tag so switching back restores it. */
export interface Contact {
  type: ContactType
  tag: Tag | ''
}

/** Parallel (OR) path around columns fromCol..toCol. */
export interface Branch {
  fromCol: number
  toCol: number
  cells: Contact[]
}

export interface Output {
  type: OutputType
  tag: Tag
  /** Timer preset in seconds (TON/TOF). */
  pt: number
  /** Counter preset (CTU). */
  pv: number
}

export interface Rung {
  id: string
  comment: string
  cols: Contact[]
  branches: Branch[]
  out: Output
}

export interface Program {
  rungs: Rung[]
}

export const RUNG_COLUMNS = 4
export const DEFAULT_PT = 2
export const DEFAULT_PV = 5

const WRITABLE_BITS: readonly Tag[] = [...OUTPUT_TAGS, ...MEMORY_TAGS]
const RESETTABLE: readonly Tag[] = [...OUTPUT_TAGS, ...MEMORY_TAGS, ...TIMER_TAGS, ...COUNTER_TAGS]

/** Addresses a contact may read. Any bit can be read, including timer/counter done bits. */
export function validContactTags(type: ContactType): readonly Tag[] {
  return type === 'EMPTY' ? [] : ALL_TAGS
}

/** Addresses an output instruction may write. */
export function validOutputTags(type: OutputType): readonly Tag[] {
  switch (type) {
    case 'TON':
    case 'TOF':
      return TIMER_TAGS
    case 'CTU':
      return COUNTER_TAGS
    case 'RESET':
      return RESETTABLE
    default:
      return WRITABLE_BITS
  }
}

function defaultOutputTag(type: OutputType): Tag {
  return validOutputTags(type)[0]
}

export function sanitizePt(value: unknown): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value))
  return Math.max(0.1, Number.isFinite(n) && n !== 0 ? n : DEFAULT_PT)
}

export function sanitizePv(value: unknown): number {
  const n = typeof value === 'number' ? Math.trunc(value) : parseInt(String(value), 10)
  return Math.max(1, Number.isFinite(n) && n !== 0 ? n : DEFAULT_PV)
}

const emptyCell = (): Contact => ({ type: 'EMPTY', tag: '' })

function nextRungId(program: Program): string {
  let max = 0
  for (const r of program.rungs) {
    const n = /^r(\d+)$/.exec(r.id)
    if (n) max = Math.max(max, Number(n[1]))
  }
  return `r${max + 1}`
}

function checkRung(program: Program, rungIdx: number): Rung {
  const r = program.rungs[rungIdx]
  if (!r) throw new RangeError(`No rung at index ${rungIdx}`)
  return r
}

function replaceRung(program: Program, rungIdx: number, rung: Rung): Program {
  return { rungs: program.rungs.map((r, i) => (i === rungIdx ? rung : r)) }
}

export function addRung(program: Program, comment = ''): Program {
  const rung: Rung = {
    id: nextRungId(program),
    comment,
    cols: [{ type: 'NO', tag: 'I0.0' }, emptyCell(), emptyCell(), emptyCell()],
    branches: [],
    out: { type: 'COIL', tag: 'Q0.3', pt: DEFAULT_PT, pv: DEFAULT_PV },
  }
  return { rungs: [...program.rungs, rung] }
}

/** The last remaining rung cannot be deleted. */
export function deleteRung(program: Program, rungIdx: number): Program {
  checkRung(program, rungIdx)
  if (program.rungs.length <= 1) return program
  return { rungs: program.rungs.filter((_, i) => i !== rungIdx) }
}

/** One OR branch around the first contact, seeded with the rung's own output (seal-in). No-op if the rung already has one. */
export function addBranch(program: Program, rungIdx: number): Program {
  const r = checkRung(program, rungIdx)
  if (r.branches.length) return program
  return replaceRung(program, rungIdx, {
    ...r,
    branches: [{ fromCol: 0, toCol: 0, cells: [{ type: 'NO', tag: r.out.tag }] }],
  })
}

export function removeBranch(program: Program, rungIdx: number, branchIdx: number): Program {
  const r = checkRung(program, rungIdx)
  if (!r.branches[branchIdx]) throw new RangeError(`No branch ${branchIdx} on rung ${rungIdx}`)
  return replaceRung(program, rungIdx, { ...r, branches: r.branches.filter((_, i) => i !== branchIdx) })
}

export type CellRef = { zone: 'col'; col: number } | { zone: 'branch'; branch: number; cell?: number }

function patchContact(cell: Contact, patch: { type?: ContactType; tag?: Tag }): Contact {
  const type = patch.type ?? cell.type
  let tag: Tag | '' = cell.tag
  if (patch.tag !== undefined) {
    if (type === 'EMPTY' || !validContactTags(type).includes(patch.tag)) {
      throw new RangeError(`Tag ${patch.tag} is not valid for contact ${type}`)
    }
    tag = patch.tag
  } else if (type !== 'EMPTY' && tag === '') {
    tag = 'I0.0'
  }
  return { type, tag }
}

export function setCell(
  program: Program,
  rungIdx: number,
  ref: CellRef,
  patch: { type?: ContactType; tag?: Tag },
): Program {
  const r = checkRung(program, rungIdx)
  if (ref.zone === 'col') {
    const cell = r.cols[ref.col]
    if (!cell) throw new RangeError(`No column ${ref.col}`)
    return replaceRung(program, rungIdx, {
      ...r,
      cols: r.cols.map((c, i) => (i === ref.col ? patchContact(cell, patch) : c)),
    })
  }
  const br = r.branches[ref.branch]
  const ci = ref.cell ?? 0
  const cell = br?.cells[ci]
  if (!br || !cell) throw new RangeError(`No branch cell ${ref.branch}/${ci}`)
  const nextBr: Branch = { ...br, cells: br.cells.map((c, i) => (i === ci ? patchContact(cell, patch) : c)) }
  return replaceRung(program, rungIdx, {
    ...r,
    branches: r.branches.map((b, i) => (i === ref.branch ? nextBr : b)),
  })
}

/** Changing the type moves the address to the type's default when the old one is no longer valid. */
export function setOutput(
  program: Program,
  rungIdx: number,
  patch: { type?: OutputType; tag?: Tag; pt?: number; pv?: number },
): Program {
  const r = checkRung(program, rungIdx)
  const type = patch.type ?? r.out.type
  let tag = r.out.tag
  if (patch.tag !== undefined) {
    if (!validOutputTags(type).includes(patch.tag)) {
      throw new RangeError(`Tag ${patch.tag} is not valid for output ${type}`)
    }
    tag = patch.tag
  } else if (!validOutputTags(type).includes(tag)) {
    tag = defaultOutputTag(type)
  }
  const out: Output = {
    type,
    tag,
    pt: patch.pt !== undefined ? sanitizePt(patch.pt) : r.out.pt,
    pv: patch.pv !== undefined ? sanitizePv(patch.pv) : r.out.pv,
  }
  return replaceRung(program, rungIdx, { ...r, out })
}

export function setRungComment(program: Program, rungIdx: number, comment: string): Program {
  const r = checkRung(program, rungIdx)
  return replaceRung(program, rungIdx, { ...r, comment })
}

/** A single empty rung driving Q0.0. */
export function clearProgram(comment = ''): Program {
  return {
    rungs: [
      {
        id: 'r1',
        comment,
        cols: [emptyCell(), emptyCell(), emptyCell(), emptyCell()],
        branches: [],
        out: { type: 'COIL', tag: 'Q0.0', pt: DEFAULT_PT, pv: DEFAULT_PV },
      },
    ],
  }
}
