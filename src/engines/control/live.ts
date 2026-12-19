import { chooseStep, compileDiagram, SimCore, type CompiledDiagram, type SourceFn } from './sim.ts'
import type { ControlDiagram, Issue } from './types.ts'

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

export interface LiveOptions {
  /** Upper bound for the internal fixed step, s; default 0.005. */
  maxDt?: number
  /** Real time beyond this per advance() call is dropped instead of simulated, s; default 0.25. */
  maxCatchUp?: number
  /** Length of the kept r/y history, s; default 9. */
  historySeconds?: number
  /** Spacing of history samples, s; default 0.025. */
  sampleDt?: number
}

export interface LiveHistory {
  t: number[]
  r: number[]
  y: number[]
}

/** Default length of an injected disturbance pulse, s. */
export const LIVE_DISTURBANCE_DURATION = 0.6

/**
 * Real-time stepping. Frame time is accumulated and the diagram advances in fixed steps, so a
 * delay is always td seconds of simulated time whatever the frame rate. In live mode the reference
 * is stepValue * amp (toggled 0/1) and the disturbance block outputs its amp while a pulse is active.
 */
export class LiveSimulator {
  private core!: SimCore
  private cd!: CompiledDiagram
  private acc = 0
  private pulseEnd = -1
  private nextSample = 0
  private readonly opts: Required<LiveOptions>
  private readonly hist: { t: Float64Array; r: Float64Array; y: Float64Array; head: number; size: number }
  private refIdx = -1
  private scopeIdx = -1
  stepValue = 1
  issues: Issue[] = []
  /** Real time dropped because a frame was longer than maxCatchUp, s. */
  droppedTime = 0

  constructor(diagram: ControlDiagram, opts: LiveOptions = {}) {
    this.opts = {
      maxDt: num(opts.maxDt, 0.005),
      maxCatchUp: num(opts.maxCatchUp, 0.25),
      historySeconds: num(opts.historySeconds, 9),
      sampleDt: num(opts.sampleDt, 0.025),
    }
    const cap = Math.max(2, Math.ceil(this.opts.historySeconds / this.opts.sampleDt) + 1)
    this.hist = { t: new Float64Array(cap), r: new Float64Array(cap), y: new Float64Array(cap), head: 0, size: 0 }
    this.setDiagram(diagram, false)
  }

  private readonly src: SourceFn = (b, t) => {
    if (b.type === 'step') return this.stepValue * num(b.amp, 1)
    if (b.type === 'disturb') return t < this.pulseEnd ? num(b.amp, 0.4) : 0
    return 0
  }

  get ok(): boolean {
    return this.issues.length === 0
  }

  get time(): number {
    return this.core.time
  }

  get dt(): number {
    return this.core.dt
  }

  get diverged(): boolean {
    return this.core.diverged
  }

  get algebraicLoop(): boolean {
    return this.cd.algebraicLoop
  }

  /**
   * Replaces the diagram (e.g. after a live tuning change). Time, history and the state of each
   * block whose state size is unchanged are kept; delay input histories are kept (resampled if dt changes).
   */
  setDiagram(diagram: ControlDiagram, keepState = true): void {
    const old = keepState ? { core: this.core, cd: this.cd } : null
    const cd = compileDiagram(diagram)
    const { dt } = chooseStep(diagram, this.opts.maxDt)
    const core = new SimCore(cd, dt)
    this.issues = [...cd.issues]
    if (old?.core) {
      const t = old.core.time
      core.startAt(Math.round(t / dt))
      const oldIdx = new Map(old.cd.blocks.map((b, i) => [b.id, i]))
      cd.blocks.forEach((b, i) => {
        const j = oldIdx.get(b.id)
        if (j === undefined) return
        const n = cd.linear[i]?.a.length ?? 0
        if (n && (old.cd.linear[j]?.a.length ?? -1) === n) {
          core.x.set(old.core.x.subarray(old.cd.stateOffset[j], old.cd.stateOffset[j] + n), cd.stateOffset[i])
        }
        const od = old.core.delays[j]
        const nd = core.delays[i]
        if (od && nd) {
          const same = od.delay === nd.delay && od.step === dt && old.core.k === core.k
          core.delays[i] = same ? od : od.resampled(nd.delay, dt, core.k)
        }
      })
    }
    this.core = core
    this.cd = cd
    this.refIdx = cd.blocks.findIndex((b) => b.type === 'step')
    this.scopeIdx = cd.blocks.findIndex((b) => b.type === 'scope')
    if (this.ok) core.evaluate(this.src)
  }

  /** Back to t = 0 with zero state and empty history. */
  reset(): void {
    this.core = new SimCore(this.cd, this.core.dt)
    this.acc = 0
    this.pulseEnd = -1
    this.nextSample = 0
    this.hist.head = this.hist.size = 0
    this.droppedTime = 0
    if (this.ok) this.core.evaluate(this.src)
  }

  toggleStep(): number {
    this.stepValue = this.stepValue === 1 ? 0 : 1
    return this.stepValue
  }

  injectDisturbance(duration = LIVE_DISTURBANCE_DURATION): void {
    this.pulseEnd = this.core.time + Math.max(0, duration)
  }

  /** Advances by `realDt` seconds of wall time (already scaled by sim speed). Returns steps taken. */
  advance(realDt: number): number {
    if (!this.ok || !(realDt > 0)) return 0
    const dt = this.core.dt
    let budget = realDt
    if (budget > this.opts.maxCatchUp) {
      this.droppedTime += budget - this.opts.maxCatchUp
      budget = this.opts.maxCatchUp
    }
    this.acc += budget
    let steps = 0
    while (this.acc >= dt - 1e-12) {
      this.acc -= dt
      this.core.advance(this.src)
      this.core.evaluate(this.src)
      steps++
      this.record()
    }
    return steps
  }

  private record(): void {
    const t = this.core.time
    if (t + 1e-9 < this.nextSample) return
    this.nextSample = t + this.opts.sampleDt
    const h = this.hist
    const cap = h.t.length
    const at = (h.head + h.size) % cap
    h.t[at] = t
    h.r[at] = this.refIdx >= 0 ? this.core.y[this.refIdx] : 0
    h.y[at] = this.scopeIdx >= 0 ? this.core.y[this.scopeIdx] : 0
    if (h.size < cap) h.size++
    else h.head = (h.head + 1) % cap
  }

  /** Current output of every block, for line colouring and the hover readout. */
  outputs(): Record<string, number> {
    const out: Record<string, number> = {}
    this.cd.blocks.forEach((b, i) => (out[b.id] = this.core.y[i]))
    return out
  }

  history(): LiveHistory {
    const h = this.hist
    const cap = h.t.length
    const t: number[] = []
    const r: number[] = []
    const y: number[] = []
    for (let k = 0; k < h.size; k++) {
      const i = (h.head + k) % cap
      t.push(h.t[i])
      r.push(h.r[i])
      y.push(h.y[i])
    }
    return { t, r, y }
  }
}
