import * as control from '../../engines/control'
import type { Doc } from '../../workspace'
import { toDiagram, type ControlItem } from './model'

export interface LabResult {
  diagram: control.ControlDiagram
  analysis: control.ControlAnalysis
  sim: control.SimulationResult
}

const byDoc = new WeakMap<Doc<ControlItem>, LabResult>()
let last: { key: string; result: LabResult } | null = null

/** Transfer functions and 10 s response of a board, reused while the diagram is unchanged (moving blocks
 * changes the board but not the diagram). */
export function resultFor(doc: Doc<ControlItem>): LabResult {
  const cached = byDoc.get(doc)
  if (cached) return cached
  const diagram = toDiagram(doc.items)
  const key = JSON.stringify(diagram)
  let result: LabResult
  if (last && last.key === key) result = last.result
  else {
    result = { diagram, analysis: control.analyzeDiagram(diagram), sim: control.simulateDiagram(diagram) }
    last = { key, result }
  }
  byDoc.set(doc, result)
  return result
}
