import * as plc from '../../engines/plc'
import { deepEqual } from './deepEqual'
import type { MetaItem } from './model'

// The workspace's save envelope, so other labs recognise the file and hand it over. Everything lab-specific
// sits inside `items`, because a hand-over passes on only the lab and the items.
export function buildPlcFile(meta: MetaItem, program: plc.Program): string {
  const rungs = program.rungs.map((r) => ({ id: r.id, comment: r.comment, cols: r.cols, branches: r.branches, out: r.out }))
  return JSON.stringify(
    { app: 'glab', version: 1, lab: 'plc', items: { rungs, plantMode: meta.plantMode, presetId: meta.presetId } },
    null,
    2,
  )
}

export interface PlcFileContent {
  program: plc.Program
  plantMode: plc.PlantMode
  presetId: string
  /** Something had to be fixed or dropped to make the program valid. */
  repaired: boolean
}

type Raw = Record<string, unknown>
const asObject = (v: unknown): Raw => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})

/** The `items` of a PLC save file, cleaned with normalizeProgram. Null when there are no rungs to read. */
export function readPlcItems(items: unknown): PlcFileContent | null {
  const o = asObject(items)
  const rawRungs = Array.isArray(items) ? items : o.rungs
  if (!Array.isArray(rawRungs)) return null
  const program = plc.normalizeProgram({ rungs: rawRungs })
  const modeOk = (plc.PLANT_MODES as readonly unknown[]).includes(o.plantMode)
  const plantMode = modeOk ? (o.plantMode as plc.PlantMode) : 'motor'
  const presetOk = typeof o.presetId === 'string' && plc.PRESETS.some((p) => p.id === o.presetId)
  const presetId = presetOk ? (o.presetId as string) : ''
  const repaired = !modeOk || !deepEqual(program.rungs, rawRungs)
  return { program, plantMode, presetId, repaired }
}
