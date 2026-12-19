import { plc } from '../../engines'
import type { MetaItem } from './model'

// Same envelope as the workspace's save files, so other labs recognise the file as a PLC one.
const APP_TAG = 'glab'
const FORMAT_VERSION = 1

export function buildPlcFile(meta: MetaItem, program: plc.Program): string {
  const items = program.rungs.map((r) => ({ id: r.id, comment: r.comment, cols: r.cols, branches: r.branches, out: r.out }))
  return JSON.stringify(
    { app: APP_TAG, version: FORMAT_VERSION, lab: 'plc', items, plc: { plantMode: meta.plantMode, presetId: meta.presetId } },
    null,
    2,
  )
}

export type LoadResult =
  | { ok: false; reason: 'unreadable' }
  | { ok: false; reason: 'otherLab'; lab: string }
  | { ok: true; program: plc.Program; plantMode: plc.PlantMode; presetId: string; repaired: boolean }

type Raw = Record<string, unknown>
const asObject = (v: unknown): Raw => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})

export function parsePlcFile(text: string): LoadResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'unreadable' }
  }
  const d = asObject(data)
  const version = typeof d.version === 'number' ? d.version : 0
  if (d.app !== APP_TAG || typeof d.lab !== 'string' || d.lab === '' || version < 1 || version > FORMAT_VERSION) {
    return { ok: false, reason: 'unreadable' }
  }
  if (d.lab !== 'plc') return { ok: false, reason: 'otherLab', lab: d.lab }

  const rawRungs = Array.isArray(d.items) ? d.items : asObject(d.items).rungs
  if (!Array.isArray(rawRungs)) return { ok: false, reason: 'unreadable' }
  const program = plc.normalizeProgram({ rungs: rawRungs })
  const extra = asObject(d.plc)
  const modeOk = (plc.PLANT_MODES as readonly unknown[]).includes(extra.plantMode)
  const plantMode = modeOk ? (extra.plantMode as plc.PlantMode) : 'motor'
  const presetOk = typeof extra.presetId === 'string' && plc.PRESETS.some((p) => p.id === extra.presetId)
  const presetId = presetOk ? (extra.presetId as string) : ''
  const repaired = !modeOk || !deepEqual(program.rungs, rawRungs)
  return { ok: true, program, plantMode, presetId, repaired }
}

/** Structural equality of JSON values, ignoring key order. */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    const bb = b as unknown[]
    return a.length === bb.length && a.every((v, i) => deepEqual(v, bb[i]))
  }
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  return ka.length === kb.length && ka.every((k) => deepEqual((a as Raw)[k], (b as Raw)[k]))
}
