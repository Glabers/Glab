import { control } from '../../engines'
import type { Doc } from '../../workspace'
import { toDiagram, type ControlItem } from './model'

export interface LabResult {
  diagram: control.ControlDiagram
  analysis: control.ControlAnalysis
  sim: control.SimulationResult
}

const byDoc = new WeakMap<Doc<ControlItem>, LabResult>()
let last: { key: string; result: LabResult } | null = null

/**
 * Transfer functions and the 10 s response of a board. Moving blocks changes the board but not the diagram, so the
 * last result is reused while the engine-relevant content is the same.
 */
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
