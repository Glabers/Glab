/** Dynamic state of one part between steps. */
export interface PartState {
  /** Capacitor voltage v1 - v2 at the end of the last sub-step. */
  capV: number
  /** Inductor current pin 1 -> pin 2. */
  indI: number
  /** Flip-flop / latch / 555 stored output. */
  q: boolean
  /** Clock input level seen on the last evaluation, for edge detection. */
  prevClk: boolean
  /** Last boolean read on each logic input pin (hysteresis memory). */
  inBits: boolean[]
  /** Combinational output level of gates, MUX, inputs and clocks. */
  out: boolean
}

/**
 * Everything the solver carries from one step to the next. Keyed by part key (Netlist.keys) and board point,
 * so it survives recompiling the netlist after an edit.
 */
export interface SimState {
  /** Simulated seconds since reset. */
  time: number
  /** Last solved voltage of every connection point. */
  nodeV: Map<string, number>
  /** Last solved branch current of voltage sources and inductors, by part id. */
  branchI: Map<string, number>
  parts: Map<string, PartState>
}

export function createSimState(): SimState {
  return { time: 0, nodeV: new Map(), branchI: new Map(), parts: new Map() }
}

export function newPartState(): PartState {
  return { capV: 0, indI: 0, q: false, prevClk: false, inBits: [], out: false }
}

export function cloneSimState(s: SimState): SimState {
  const parts = new Map<string, PartState>()
  for (const [id, p] of s.parts) parts.set(id, { ...p, inBits: p.inBits.slice() })
  return { time: s.time, nodeV: new Map(s.nodeV), branchI: new Map(s.branchI), parts }
}
