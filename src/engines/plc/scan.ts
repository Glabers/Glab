import { initialPlant, stepPlant, type PlantMode, type PlantState } from './plant.ts'
import { DEFAULT_PT, DEFAULT_PV, sanitizePt, sanitizePv, type Contact, type Program } from './program.ts'
import {
  ALL_TAGS,
  COUNTER_TAGS,
  MEMORY_TAGS,
  TIMER_TAGS,
  isCounterTag,
  isTag,
  isTimerTag,
  type CounterTag,
  type InputTag,
  type MemoryTag,
  type Tag,
  type TimerTag,
} from './tags.ts'

export interface TimerState {
  /** Elapsed time in seconds. */
  et: number
  pt: number
  q: boolean
}

export interface CounterState {
  cv: number
  pv: number
  q: boolean
  /** Rung power on the previous scan, for the count-up edge. */
  inPrev: boolean
}

export interface PlcState {
  scanCount: number
  tags: Record<Tag, boolean>
  /** Tag values at the end of the previous scan, for P/N contacts. */
  prevTags: Record<Tag, boolean>
  timers: Record<TimerTag, TimerState>
  counters: Record<CounterTag, CounterState>
  plant: PlantState
}

export interface BranchPower {
  /** Power arriving at the branch (the rail before its fromCol). */
  in: boolean
  /** Power after each branch cell, in series. */
  cells: boolean[]
  out: boolean
}

export interface RungPower {
  /** Power arriving at each column. */
  colIn: boolean[]
  /** Power leaving each column, including any branch joining there. */
  colOut: boolean[]
  branches: BranchPower[]
  /** Power reaching the output instruction. */
  out: boolean
}

export interface ScanOptions {
  plantMode: PlantMode
  autoSensors: boolean
}

export interface ScanResult {
  state: PlcState
  power: RungPower[]
}

function allTags(value: boolean): Record<Tag, boolean> {
  return Object.fromEntries(ALL_TAGS.map((t) => [t, value])) as Record<Tag, boolean>
}

/** Fresh memory: all bits off, timers/counters cleared, plant at its start. Tank and conveyor start in auto (I0.2 on). */
export function resetMemory(plantMode: PlantMode): PlcState {
  const tags = allTags(false)
  const prevTags = allTags(false)
  if (plantMode === 'tank' || plantMode === 'conveyor') tags['I0.2'] = true
  return {
    scanCount: 0,
    tags,
    prevTags,
    timers: Object.fromEntries(TIMER_TAGS.map((t) => [t, { et: 0, pt: DEFAULT_PT, q: false }])) as Record<
      TimerTag,
      TimerState
    >,
    counters: Object.fromEntries(
      COUNTER_TAGS.map((t) => [t, { cv: 0, pv: DEFAULT_PV, q: false, inPrev: false }]),
    ) as Record<CounterTag, CounterState>,
    plant: initialPlant(),
  }
}

export function setInput(state: PlcState, tag: InputTag, value: boolean): PlcState {
  return { ...state, tags: { ...state.tags, [tag]: value } }
}

export function toggleInput(state: PlcState, tag: InputTag): PlcState {
  return setInput(state, tag, !state.tags[tag])
}

function evalContact(cell: Contact | undefined, tags: Record<Tag, boolean>, prev: Record<Tag, boolean>): boolean {
  if (!cell || cell.type === 'EMPTY') return true
  // An address outside the tag space (unchecked data) reads as off.
  const known = isTag(cell.tag)
  const cur = known && tags[cell.tag as Tag]
  const was = known && prev[cell.tag as Tag]
  switch (cell.type) {
    case 'NO':
      return cur
    case 'NC':
      return !cur
    case 'P':
      return cur && !was
    case 'N':
      return !cur && was
    default:
      return true
  }
}

/**
 * One PLC scan of dt seconds: the plant moves on last scan's outputs (and drives its sensors),
 * then rungs run top to bottom reading and writing the live tag table, so a rung sees what
 * earlier rungs wrote in the same scan.
 */
export function scan(state: PlcState, program: Program, dt: number, options: ScanOptions): ScanResult {
  const tags = { ...state.tags }
  const prev = state.prevTags
  const timers = { ...state.timers }
  const counters = { ...state.counters }

  const plantStep = stepPlant(options.plantMode, state.plant, tags, dt, options.autoSensors)
  Object.assign(tags, plantStep.sensors)

  const power: RungPower[] = []
  for (const r of program.rungs) {
    // Programs from outside may skip normalizeProgram: tolerate missing arrays and addresses.
    const cols = r.cols ?? []
    const rungBranches = r.branches ?? []
    const colIn: boolean[] = []
    const colOut: boolean[] = []
    const branches: BranchPower[] = rungBranches.map(() => ({ in: false, cells: [], out: false }))
    let rail = true
    for (let c = 0; c < cols.length; c++) {
      colIn[c] = rail
      let pass: boolean = rail && evalContact(cols[c], tags, prev)
      rungBranches.forEach((br, bi) => {
        if (br.toCol !== c) return
        const bp = branches[bi]
        bp.in = colIn[br.fromCol] ?? false
        let p: boolean = bp.in
        bp.cells = br.cells.map((cell) => (p = p && evalContact(cell, tags, prev)))
        bp.out = p
        if (p) pass = true
      })
      colOut[c] = pass
      rail = pass
    }
    const pwr = rail
    const o = r.out
    if (!o || !isTag(o.tag)) {
      power.push({ colIn, colOut, branches, out: pwr })
      continue
    }
    switch (o.type) {
      case 'COIL':
        tags[o.tag] = pwr
        break
      case 'NCOIL':
        tags[o.tag] = !pwr
        break
      case 'SET':
        if (pwr) tags[o.tag] = true
        break
      case 'RESET':
        if (pwr) {
          tags[o.tag] = false
          if (isCounterTag(o.tag)) counters[o.tag] = { ...counters[o.tag], cv: 0, q: false }
          if (isTimerTag(o.tag)) timers[o.tag] = { ...timers[o.tag], et: 0, q: false }
        }
        break
      case 'TON':
      case 'TOF': {
        if (!isTimerTag(o.tag)) break
        const tm = { ...timers[o.tag], pt: sanitizePt(o.pt) }
        if (o.type === 'TON') {
          if (pwr) {
            tm.et = Math.min(tm.pt, tm.et + dt)
            tm.q = tm.et >= tm.pt
          } else {
            tm.et = 0
            tm.q = false
          }
        } else if (pwr) {
          tm.et = 0
          tm.q = true
        } else if (tm.q) {
          tm.et = Math.min(tm.pt, tm.et + dt)
          if (tm.et >= tm.pt) tm.q = false
        }
        timers[o.tag] = tm
        tags[o.tag] = tm.q
        break
      }
      case 'CTU': {
        if (!isCounterTag(o.tag)) break
        const ct = { ...counters[o.tag], pv: sanitizePv(o.pv) }
        if (pwr && !ct.inPrev) ct.cv++
        ct.inPrev = pwr
        ct.q = ct.cv >= ct.pv
        counters[o.tag] = ct
        tags[o.tag] = ct.q
        break
      }
    }
    power.push({ colIn, colOut, branches, out: pwr })
  }

  return {
    state: {
      scanCount: state.scanCount + 1,
      tags,
      prevTags: { ...tags },
      timers,
      counters,
      plant: plantStep.plant,
    },
    power,
  }
}

export interface StatusSnapshot {
  timers: ({ tag: TimerTag } & TimerState)[]
  counters: ({ tag: CounterTag } & CounterState)[]
  memory: { tag: MemoryTag; on: boolean }[]
}

/** Every timer, every counter and every M bit, for the status panel. */
export function statusSnapshot(state: PlcState): StatusSnapshot {
  return {
    timers: TIMER_TAGS.map((tag) => ({ tag, ...state.timers[tag] })),
    counters: COUNTER_TAGS.map((tag) => ({ tag, ...state.counters[tag] })),
    memory: MEMORY_TAGS.map((tag) => ({ tag, on: state.tags[tag] })),
  }
}
