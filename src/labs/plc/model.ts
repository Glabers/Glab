import { createStore } from 'zustand/vanilla'
import * as plc from '../../engines/plc'
import { currentLanguage } from '../../i18n'
import { createWorkspace, type Doc, type LabAdapter } from '../../workspace'
import { deepEqual } from './deepEqual'

export interface RungItem extends plc.Rung {
  readonly type: 'rung'
}

/** Plant and preset travel with the program in the undo history, so undoing a preset brings its plant back too. */
export interface MetaItem {
  readonly id: 'meta'
  readonly type: 'meta'
  readonly plantMode: plc.PlantMode
  /** '' when the program did not come from a preset. */
  readonly presetId: string
}

export type LadderItem = RungItem | MetaItem

const isRung = (it: LadderItem): it is RungItem => it.type === 'rung'
const toItem = (r: plc.Rung): RungItem => ((r as RungItem).type === 'rung' ? (r as RungItem) : { ...r, type: 'rung' })

/** The ladder is not a 2D board: the workspace store is used only for its undo history. */
const adapter: LabAdapter<LadderItem> = {
  labId: 'plc',
  bounds: () => ({ x: 0, y: 0, w: 0, h: 0 }),
  translate: (it) => it,
  withIds: (it) => it,
  draw: () => {},
  parseItems: () => null,
}

export function presetItems(preset: plc.Preset, lang: plc.Lang): LadderItem[] {
  const meta: MetaItem = { id: 'meta', type: 'meta', plantMode: preset.plantMode, presetId: preset.id }
  return [meta, ...plc.presetProgram(preset, lang).rungs.map(toItem)]
}

export const ws = createWorkspace(adapter, { initialItems: presetItems(plc.PRESETS[0], currentLanguage()) })

const DEFAULT_META: MetaItem = { id: 'meta', type: 'meta', plantMode: 'motor', presetId: '' }
const programCache = new WeakMap<Doc<LadderItem>, plc.Program>()

/** The program of a doc; cached per doc so the scan loop doesn't allocate a new one every scan. */
export function programOf(doc: Doc<LadderItem> = ws.doc()): plc.Program {
  let p = programCache.get(doc)
  if (!p) {
    p = { rungs: doc.items.filter(isRung) }
    programCache.set(doc, p)
  }
  return p
}

export function metaOf(doc: Doc<LadderItem> = ws.doc()): MetaItem {
  return (doc.items.find((it) => it.type === 'meta') as MetaItem | undefined) ?? DEFAULT_META
}

export function presetById(id: string): plc.Preset | undefined {
  return plc.PRESETS.find((p) => p.id === id)
}

/** Records the program as one undo step. The engine returns new objects even for edits that change nothing, so those are compared by value and skipped. */
function commit(meta: MetaItem, program: plc.Program, coalesceKey?: string): boolean {
  const next: LadderItem[] = [meta, ...program.rungs.map(toItem)]
  if (deepEqual(next, ws.doc().items)) return false
  return ws.setItems(next, coalesceKey ? { coalesceKey } : undefined)
}

/**
 * Applies an engine edit as one undo step. The engine throws RangeError for a cell that no longer
 * exists (a stale selection after undo); that edit is dropped.
 */
export function editProgram(fn: (p: plc.Program) => plc.Program, coalesceKey?: string): boolean {
  const before = programOf()
  let next: plc.Program
  try {
    next = fn(before)
  } catch (e) {
    if (e instanceof RangeError) return false
    throw e
  }
  if (next === before) return false
  return commit(metaOf(), next, coalesceKey)
}

export function replaceAll(meta: MetaItem, program: plc.Program): boolean {
  return commit(meta, program)
}

// ---- Selection -----------------------------------------------------------------------------

export interface Selection {
  rung: number
  zone: 'col' | 'branch' | 'out'
  /** Last contact column picked; kept while the output is selected, as the prototype did. */
  col: number
  branch: number
  cell: number
}

const START_SELECTION: Selection = { rung: 0, zone: 'col', col: 0, branch: 0, cell: 0 }
export const selectionStore = createStore<Selection>(() => START_SELECTION)

export function select(patch: Partial<Selection>) {
  selectionStore.setState(patch)
}

export function resetSelection(rung = 0) {
  selectionStore.setState({ ...START_SELECTION, rung }, true)
}

/** The selection clamped to the current program (undo or delete may have removed its rung or branch). */
export function resolveSelection(program: plc.Program, sel: Selection): Selection {
  const rung = Math.min(Math.max(0, sel.rung), program.rungs.length - 1)
  const r = program.rungs[rung]
  if (sel.zone === 'branch') {
    const br = r.branches[sel.branch]
    if (!br) return { ...sel, rung, zone: 'col' }
    return { ...sel, rung, cell: Math.min(sel.cell, br.cells.length - 1) }
  }
  return { ...sel, rung }
}

export function cellRef(sel: Selection): plc.CellRef {
  return sel.zone === 'branch' ? { zone: 'branch', branch: sel.branch, cell: sel.cell } : { zone: 'col', col: sel.col }
}

// ---- Runtime (memory, power flow, RUN/STOP) --------------------------------------------------

export const SCAN_PERIOD = 0.05
/** A frame longer than this (tab in the background) counts as this long, like the prototype. */
const MAX_FRAME_DT = 0.05

export interface Runtime {
  state: plc.PlcState
  power: plc.RungPower[]
  /** The rungs the power flow was computed for; colouring is shown only while they are still current. */
  poweredRungs: readonly plc.Rung[] | null
  running: boolean
  autoSensors: boolean
}

export const runtimeStore = createStore<Runtime>(() => ({
  state: plc.resetMemory(metaOf().plantMode),
  power: [],
  poweredRungs: null,
  running: true,
  autoSensors: true,
}))

let accum = 0

export function resetMemory() {
  accum = 0
  runtimeStore.setState({ state: plc.resetMemory(metaOf().plantMode), power: [], poweredRungs: null })
}

export function toggleRunning() {
  runtimeStore.setState((s) => ({ running: !s.running }))
}

export function setAutoSensors(on: boolean) {
  runtimeStore.setState({ autoSensors: on })
}

export function toggleInput(tag: plc.InputTag) {
  runtimeStore.setState((s) => ({ state: plc.toggleInput(s.state, tag) }))
}

/** Runs one scan of exactly dt seconds when RUN is on. */
export function scanOnce(dt: number) {
  const rt = runtimeStore.getState()
  if (!rt.running) return
  const program = programOf()
  const res = plc.scan(rt.state, program, dt, { plantMode: metaOf().plantMode, autoSensors: rt.autoSensors })
  runtimeStore.setState({ state: res.state, power: res.power, poweredRungs: program.rungs })
}

/** Called every animation frame: scans about every 50 ms with the time gathered since the last scan. */
export function frame(dtSeconds: number) {
  accum += Math.min(MAX_FRAME_DT, Math.max(0, dtSeconds))
  if (accum < SCAN_PERIOD) return
  const dt = accum
  accum = 0
  scanOnce(dt)
}

// A plant change (preset, load, or undo across one) starts from fresh memory for that plant.
let lastPlant = metaOf().plantMode
ws.store.subscribe(() => {
  const mode = metaOf().plantMode
  if (mode === lastPlant) return
  lastPlant = mode
  resetMemory()
})

/** Test helper: back to preset 1, fresh memory, RUN on. */
export function resetLabForTests() {
  replaceAll(...splitItems(presetItems(plc.PRESETS[0], 'he')))
  resetSelection()
  runtimeStore.setState({ running: true, autoSensors: true })
  resetMemory()
}

function splitItems(items: LadderItem[]): [MetaItem, plc.Program] {
  return [items[0] as MetaItem, { rungs: items.filter(isRung) }]
}
