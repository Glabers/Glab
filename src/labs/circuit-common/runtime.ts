import * as circuit from '../../engines/circuit'
import type { Point } from '../../workspace'
import type { Part } from './geometry'

/** Longest real frame the simulation advances in one go; a slower frame (tab in background) is cut to this. */
export const MAX_FRAME_S = 0.05
/** React readouts (scope chips, hover card, analyzer chips) refresh at most this often. */
const NOTIFY_MS = 120

export interface RuntimeOptions {
  /** Record the analog scope channel each step. */
  scope?: boolean
  /** Record the logic analyzer each step. */
  analyzer?: boolean
}

export interface Warnings {
  duplicateIds: readonly string[]
  singular: boolean
  nonConverged: boolean
}

type Listener = () => void

/**
 * Live simulation of one lab's board: netlist, solver state, the last solved frame, flow-animation phases
 * and the dock recorders. Lives at module level next to the lab's workspace, so it survives tab switches.
 */
export class CircuitRuntime {
  parts: readonly Part[] = []
  net: circuit.Netlist = circuit.compileCircuit([])
  state: circuit.SimState = circuit.createSimState()
  frame: circuit.CircuitFrame | null = null
  /** Segments of each wire in the last frame. */
  wireSegments = new Map<string, circuit.SegmentReading[]>()
  /** Junction dots (3+ way joins) by the wire they lie on. */
  junctionsByWire = new Map<string, Point[]>()
  /** Flow phase 0..1 by part key, or `<key>:<lead>` for parts with several animated leads. */
  phases = new Map<string, number>()
  segPhases = new Map<string, number>()
  logicPhase = 0

  readonly scope = circuit.createScope()
  /** Part picked by the user for the scope; null means the engine's default pick. */
  probeId: string | null = null
  private scopeShownId: string | null = null
  readonly analyzer = circuit.createLogicAnalyzer()
  /** Last generated truth table, or null. */
  table: circuit.TruthTableResult | null = null

  /** Solver steps taken; plots redraw when it moves. */
  steps = 0
  /** Bumped on every notification; React reads it through useSyncExternalStore. */
  version = 0
  private readonly listeners = new Set<Listener>()
  private lastNotify = 0
  private trailing: ReturnType<typeof setTimeout> | null = null
  private readonly opts: RuntimeOptions

  constructor(opts: RuntimeOptions = {}) {
    this.opts = opts
  }

  /** Recompiles when the board changed. Solver state is keyed by part id, so it carries over. */
  setParts(parts: readonly Part[]) {
    if (parts === this.parts) return
    this.parts = parts
    this.net = circuit.compileCircuit(parts)
    this.junctionsByWire = junctionsOnWires(parts, this.net.junctions)
    this.notify(true)
  }

  /** Advances by one animation frame of `dtReal` seconds at `speed` (0.2-3). */
  step(dtReal: number, speed: number) {
    const dtFrame = Math.max(0, Math.min(MAX_FRAME_S, dtReal)) * speed
    if (!(dtFrame > 0)) return
    const frame = circuit.stepCircuit(this.net, this.state, dtFrame)
    this.frame = frame
    this.steps++
    this.advancePhases(frame, Math.min(dtFrame, MAX_FRAME_S))
    if (this.opts.scope) this.recordScope(frame)
    if (this.opts.analyzer) circuit.recordLogic(this.analyzer, frame, this.parts)
    this.notify(false)
  }

  /** A new board (preset): back to time 0 and forget the probe and the truth table, like the prototype. */
  restart() {
    this.probeId = null
    this.table = null
    this.reset()
  }

  /** Back to time 0: empty solver state, no readings, recorders cleared. Keeps the probe choice. */
  reset() {
    this.state = circuit.createSimState()
    this.frame = null
    this.wireSegments = new Map()
    this.phases.clear()
    this.segPhases.clear()
    this.logicPhase = 0
    this.scope.clear()
    this.analyzer.clear()
    this.notify(true)
  }

  probe(id: string) {
    if (this.probeId === id) return
    this.probeId = id
    this.notify(true)
  }

  clearScope() {
    this.scope.clear()
    this.notify(true)
  }

  /** The part the scope shows: the probed one if still on the board, else the engine's default pick. */
  scopeTarget(): Part | undefined {
    const picked = this.probeId ? this.parts.find((p) => p.id === this.probeId) : undefined
    return picked ?? circuit.defaultScopeTarget(this.parts)
  }

  reading(id: string): circuit.PartReading | undefined {
    return this.frame?.parts.get(id)
  }

  /** Voltage at each end of a part (wires have no pins of their own, so read their end points). */
  endVoltages(p: Part): [number, number] {
    if (p.type === 'wire' || p.type === 'ground') {
      const v = (x: number, y: number) => this.frame?.nodeV.get(circuit.pointKey(x, y)) ?? 0
      return [v(p.x1, p.y1), p.type === 'wire' ? v(p.x2, p.y2) : 0]
    }
    const r = this.reading(p.id)
    return [r?.v[0] ?? 0, r?.v[1] ?? 0]
  }

  warnings(): Warnings {
    return {
      duplicateIds: this.net.duplicateIds,
      singular: this.frame?.status.singular ?? false,
      nonConverged: this.frame ? !this.frame.status.converged : false,
    }
  }

  /** Builds the truth table of the board as it is now and keeps it for the dock. */
  generateTruthTable(): circuit.TruthTableResult {
    const result = circuit.generateTruthTable(this.net, this.state)
    this.table = result
    this.notify(true)
    return result
  }

  subscribe = (fn: Listener) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  getVersion = () => this.version

  private notify(force: boolean) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (!force && now - this.lastNotify < NOTIFY_MS) {
      // Trailing update, so readouts show the last step after a pause instead of one up to NOTIFY_MS older.
      this.trailing ??= setTimeout(() => this.notify(true), NOTIFY_MS - (now - this.lastNotify))
      return
    }
    if (this.trailing !== null) clearTimeout(this.trailing)
    this.trailing = null
    this.lastNotify = now
    this.version++
    for (const fn of this.listeners) fn()
  }

  private recordScope(frame: circuit.CircuitFrame) {
    const target = this.scopeTarget()
    const id = target?.id ?? null
    if (id !== this.scopeShownId) {
      this.scope.clear()
      this.scopeShownId = id
    }
    if (target) circuit.recordScope(this.scope, frame, target)
  }

  private advancePhases(frame: circuit.CircuitFrame, dtVis: number) {
    // Rebuilt each frame so parts that left the board drop out.
    const phases = new Map<string, number>()
    const adv = (key: string, current: number) =>
      phases.set(key, circuit.advanceFlowPhase(this.phases.get(key) ?? 0, current, dtVis))
    for (let i = 0; i < this.net.keys.length; i++) {
      const key = this.net.keys[i]
      const r = frame.parts.get(key)
      const type = this.net.parts[i].type
      if (!r || type === 'wire') continue
      if (type === 'pot') {
        adv(`${key}:13`, r.i13)
        adv(`${key}:32`, r.i32)
        adv(`${key}:w`, r.iWiper)
      } else if (type === 'npn' || type === 'pnp' || type === 'nmos' || type === 'pmos') {
        adv(`${key}:b`, r.ib)
        adv(`${key}:c`, r.ic)
        adv(`${key}:e`, r.ie)
      } else {
        adv(key, r.i)
      }
    }
    this.phases = phases
    this.logicPhase = (this.logicPhase + dtVis * 1.15) % 1
    const segs = new Map<string, circuit.SegmentReading[]>()
    const next = new Map<string, number>()
    for (const s of frame.segments) {
      const key = `${s.wireId}:${s.k1}:${s.k2}`
      next.set(key, circuit.advanceFlowPhase(this.segPhases.get(key) ?? 0, s.current, dtVis))
      let list = segs.get(s.wireId)
      if (!list) segs.set(s.wireId, (list = []))
      list.push(s)
    }
    this.segPhases = next
    this.wireSegments = segs
  }
}

function junctionsOnWires(parts: readonly Part[], junctions: readonly Point[]): Map<string, Point[]> {
  const out = new Map<string, Point[]>()
  if (!junctions.length) return out
  for (const p of parts) {
    if (p.type !== 'wire') continue
    for (const j of junctions) {
      const atEnd = (j.x === Math.round(p.x1) && j.y === Math.round(p.y1)) || (j.x === Math.round(p.x2) && j.y === Math.round(p.y2))
      if (!atEnd && circuit.pointStrictlyOnSegment(j.x, j.y, p.x1, p.y1, p.x2, p.y2) === null) continue
      let list = out.get(p.id)
      if (!list) out.set(p.id, (list = []))
      list.push(j)
    }
  }
  return out
}
