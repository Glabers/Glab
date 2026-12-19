// Helpers shared by the circuit tests. Not exported from index.ts.
import { compileCircuit, type Netlist } from './netlist.ts'
import { makePart, type Part, type PartInit, type PartType } from './parts.ts'
import { stepCircuit, type CircuitFrame, type StepOptions } from './simulator.ts'
import { createSimState, type SimState } from './state.ts'

export interface Bench {
  parts: Part[]
  net: Netlist
  state: SimState
  frame: CircuitFrame | null
}

export function bench(parts: Part[]): Bench {
  return { parts, net: compileCircuit(parts), state: createSimState(), frame: null }
}

/** Runs `seconds` of simulation in calls of `dt`, calling `onFrame` after each. Returns the last frame. */
export function run(
  b: Bench,
  seconds: number,
  dt = 1 / 60,
  onFrame?: (f: CircuitFrame) => void,
  opts?: StepOptions,
): CircuitFrame {
  const n = Math.max(1, Math.round(seconds / dt))
  for (let k = 0; k < n; k++) {
    b.frame = stepCircuit(b.net, b.state, dt, opts)
    onFrame?.(b.frame)
  }
  return b.frame!
}

/** Replaces one part's fields (as the UI would after a click or an edit) and recompiles; state is kept. */
export function patch(b: Bench, id: string, init: Partial<Part>): void {
  b.parts = b.parts.map((p) => (p.id === id ? { ...p, ...init } : p))
  b.net = compileCircuit(b.parts)
}

export function reading(f: CircuitFrame, id: string) {
  const r = f.parts.get(id)
  if (!r) throw new Error(`no reading for ${id}`)
  return r
}

export const mk = (type: PartType, id: string, init: PartInit = {}) => makePart(type, { ...init, id })

/** Every frame converged and none was singular. */
export function healthy(f: CircuitFrame): boolean {
  return f.status.converged && !f.status.singular
}
