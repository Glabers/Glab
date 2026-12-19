import { blockToTf, delayTime, inputCount, inputWeight } from './blocks.ts'
import { analyzeDiagram } from './analysis.ts'
import { findRoots } from './roots.ts'
import type { ControlBlock, ControlDiagram, Issue } from './types.ts'

const STATE_LIMIT = 1e9

type Kind = 'source' | 'sum' | 'scope' | 'sat' | 'relay' | 'linear' | 'delay' | 'wire'

interface LinearRealization {
  /** Controllable canonical form: x' = [shift; -a] x + e_n u, y = c.x + d u. */
  a: Float64Array
  c: Float64Array
  d: number
}

/** Input history of a delay block on the fixed step grid; reads interpolate between samples. */
export class DelayLine {
  private buf: Float64Array
  private count = 0
  private readonly td: number
  private readonly dt: number

  /** `startK`: index of the first sample to be pushed; earlier input is taken as zero. */
  constructor(td: number, dt: number, startK = 0) {
    this.td = td
    this.dt = dt
    this.buf = new Float64Array(Math.ceil(td / dt) + 3)
    this.count = startK
  }

  get delay(): number {
    return this.td
  }

  get step(): number {
    return this.dt
  }

  /** Stores the input at sample index `count` (time count*dt). */
  push(v: number): void {
    this.buf[this.count % this.buf.length] = v
    this.count++
  }

  private sample(k: number): number {
    if (k < 0) return 0
    const newest = this.count - 1
    const oldest = Math.max(0, this.count - this.buf.length)
    const kk = Math.min(Math.max(k, oldest), newest)
    return kk < 0 ? 0 : this.buf[kk % this.buf.length]
  }

  /** Delayed output at time t: the input at t - td (zero before the start). */
  output(t: number): number {
    return this.inputAt(t - this.td)
  }

  /**
   * The same input history on another step grid and/or delay, continuing at sample `startK`.
   * Times older than the kept history read the oldest kept sample.
   */
  resampled(td: number, dt: number, startK: number): DelayLine {
    const line = new DelayLine(td, dt, startK)
    for (let k = Math.max(0, startK - line.buf.length); k < startK; k++) line.buf[k % line.buf.length] = this.inputAt(k * dt)
    return line
  }

  /** Input at time t, interpolated between stored samples (zero before the start). */
  private inputAt(t: number): number {
    const q = t / this.dt
    if (q < 0) return 0
    const k = Math.floor(q)
    const f = q - k
    return f < 1e-12 ? this.sample(k) : (1 - f) * this.sample(k) + f * this.sample(k + 1)
  }
}

export interface CompiledDiagram {
  blocks: ControlBlock[]
  kinds: Kind[]
  inputs: { from: number; weight: number }[][]
  linear: (LinearRealization | null)[]
  stateOffset: Int32Array
  stateSize: number
  /** Groups of block indices in evaluation order; a group of 2+ (or a self-loop) is an algebraic loop. */
  plan: number[][]
  algebraicLoop: boolean
  issues: Issue[]
}

function realize(b: ControlBlock): { lin: LinearRealization | null; issue: Issue | null } {
  const { tf, issues } = blockToTf(b)
  if (issues.some((i) => i.code === 'zeroDenominator')) return { lin: null, issue: issues[0] }
  const den = tf.den.map((v) => v / tf.den[0])
  const numRaw = tf.num.map((v) => v / tf.den[0])
  const n = den.length - 1
  if (numRaw.length - 1 > n) {
    return {
      lin: null,
      issue: { code: 'improperBlock', blockId: b.id, message: 'Numerator degree exceeds denominator degree; cannot simulate' },
    }
  }
  const num = new Array<number>(n + 1).fill(0)
  for (let i = 0; i < numRaw.length; i++) num[n + 1 - numRaw.length + i] = numRaw[i]
  const d = num[0]
  const a = new Float64Array(n)
  const c = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    a[i] = den[n - i]
    c[i] = num[n - i] - d * den[n - i]
  }
  return { lin: { a, c, d }, issue: null }
}

function kindOf(b: ControlBlock): Kind {
  switch (b.type) {
    case 'step':
    case 'disturb':
      return 'source'
    case 'sum':
      return 'sum'
    case 'scope':
      return 'scope'
    case 'sat':
      return 'sat'
    case 'relay':
      return 'relay'
    case 'delay':
      return delayTime(b) > 0 ? 'delay' : 'wire'
    default:
      return 'linear'
  }
}

/** Tarjan SCC over "depends on" edges; emits groups with their dependencies first. */
function evaluationPlan(n: number, deps: number[][]): number[][] {
  const index = new Int32Array(n).fill(-1)
  const low = new Int32Array(n)
  const onStack = new Uint8Array(n)
  const stack: number[] = []
  const groups: number[][] = []
  let counter = 0
  const strong = (v: number): void => {
    index[v] = low[v] = counter++
    stack.push(v)
    onStack[v] = 1
    for (const w of deps[v]) {
      if (index[w] < 0) {
        strong(w)
        low[v] = Math.min(low[v], low[w])
      } else if (onStack[w]) low[v] = Math.min(low[v], index[w])
    }
    if (low[v] === index[v]) {
      const g: number[] = []
      let w: number
      do {
        w = stack.pop()!
        onStack[w] = 0
        g.push(w)
      } while (w !== v)
      groups.push(g)
    }
  }
  for (let v = 0; v < n; v++) if (index[v] < 0) strong(v)
  return groups
}

export function compileDiagram(diagram: ControlDiagram): CompiledDiagram {
  const blocks = [...diagram.blocks]
  const n = blocks.length
  const idx = new Map(blocks.map((b, i) => [b.id, i]))
  const kinds = blocks.map(kindOf)
  const inputs: CompiledDiagram['inputs'] = blocks.map(() => [])
  for (const c of diagram.connections) {
    const from = idx.get(c.fromBlockId)
    const to = idx.get(c.toBlockId)
    if (from === undefined || to === undefined || blocks[from].type === 'scope') continue
    if (!Number.isInteger(c.toPort) || c.toPort < 0 || c.toPort >= inputCount(blocks[to])) continue
    inputs[to].push({ from, weight: inputWeight(blocks[to], c.toPort) })
  }
  const issues: Issue[] = []
  const linear = blocks.map((b, i) => {
    if (kinds[i] !== 'linear') return null
    const r = realize(b)
    if (r.issue) issues.push(r.issue)
    return r.lin
  })
  const stateOffset = new Int32Array(n)
  let stateSize = 0
  for (let i = 0; i < n; i++) {
    stateOffset[i] = stateSize
    stateSize += linear[i]?.a.length ?? 0
  }
  const feedthrough = (i: number): boolean =>
    kinds[i] === 'linear' ? (linear[i]?.a.length ?? 0) === 0 || linear[i]!.d !== 0 : kinds[i] !== 'source' && kinds[i] !== 'delay'
  const deps = blocks.map((_, i) => (feedthrough(i) ? inputs[i].map((e) => e.from) : []))
  const plan = evaluationPlan(n, deps)
  const algebraicLoop = plan.some((g) => g.length > 1 || deps[g[0]].includes(g[0]))
  return { blocks, kinds, inputs, linear, stateOffset, stateSize, plan, algebraicLoop, issues }
}

export type SourceFn = (block: ControlBlock, t: number) => number

/** Fixed-step RK4 integrator over a compiled diagram. Delays read their input history exactly in time. */
export class SimCore {
  readonly cd: CompiledDiagram
  readonly dt: number
  x: Float64Array
  /** Index of the current sample; time = k * dt. */
  k = 0
  diverged = false
  readonly delays: (DelayLine | null)[]
  readonly y: Float64Array
  private readonly scratch: Float64Array[]
  private readonly yStage: Float64Array

  constructor(cd: CompiledDiagram, dt: number) {
    this.cd = cd
    this.dt = dt
    this.x = new Float64Array(cd.stateSize)
    this.y = new Float64Array(cd.blocks.length)
    this.yStage = new Float64Array(cd.blocks.length)
    this.scratch = Array.from({ length: 5 }, () => new Float64Array(cd.stateSize))
    this.delays = cd.blocks.map((b, i) => (cd.kinds[i] === 'delay' ? new DelayLine(delayTime(b), dt) : null))
  }

  get time(): number {
    return this.k * this.dt
  }

  /** Moves the clock to sample k with fresh (zero) delay histories. */
  startAt(k: number): void {
    this.k = k
    this.cd.blocks.forEach((b, i) => {
      if (this.delays[i]) this.delays[i] = new DelayLine(delayTime(b), this.dt, k)
    })
  }

  private input(i: number, y: Float64Array): number {
    let u = 0
    for (const e of this.cd.inputs[i]) u += e.weight * y[e.from]
    return u
  }

  /** Output of block i for input u; `slope` receives d(output)/du for the algebraic-loop solver. */
  private blockOut(i: number, u: number, t: number, x: Float64Array, src: SourceFn, slope?: { v: number }): number {
    const cd = this.cd
    const b = cd.blocks[i]
    let out: number
    let s = 1
    switch (cd.kinds[i]) {
      case 'source':
        out = src(b, t)
        s = 0
        break
      case 'sat': {
        const lo = b.type === 'sat' ? Math.min(b.satMin ?? -2, b.satMax ?? 2) : -2
        const hi = b.type === 'sat' ? Math.max(b.satMin ?? -2, b.satMax ?? 2) : 2
        out = Math.min(hi, Math.max(lo, u))
        s = u > lo && u < hi ? 1 : 0
        break
      }
      case 'relay': {
        const amp = b.type === 'relay' ? (b.amp ?? 1) : 1
        const dz = b.type === 'relay' ? (b.dead ?? 0.05) : 0.05
        out = u > dz ? amp : u < -dz ? -amp : 0
        s = 0
        break
      }
      case 'linear': {
        const lin = cd.linear[i]
        if (!lin) {
          out = 0
          s = 0
          break
        }
        const off = cd.stateOffset[i]
        out = lin.d * u
        for (let j = 0; j < lin.c.length; j++) out += lin.c[j] * x[off + j]
        s = lin.d
        break
      }
      case 'delay':
        out = this.delays[i]!.output(t)
        s = 0
        break
      default:
        out = u
    }
    if (slope) slope.v = s
    return out
  }

  /** Computes all block outputs at time t for state x into y. */
  outputs(t: number, x: Float64Array, src: SourceFn, y: Float64Array): void {
    const cd = this.cd
    for (const g of cd.plan) {
      if (g.length === 1 && !cd.inputs[g[0]].some((e) => e.from === g[0])) {
        const i = g[0]
        y[i] = this.blockOut(i, this.input(i, y), t, x, src)
      } else {
        this.solveLoop(g, t, x, src, y)
      }
    }
  }

  /** Newton iteration on an algebraic loop: y_i = f_i(sum w * y_j). */
  private solveLoop(g: number[], t: number, x: Float64Array, src: SourceFn, y: Float64Array): void {
    const m = g.length
    const pos = new Map(g.map((v, k) => [v, k]))
    const slope = { v: 0 }
    const r = new Float64Array(m)
    const s = new Float64Array(m)
    for (let it = 0; it < 40; it++) {
      let err = 0
      for (let k = 0; k < m; k++) {
        const i = g[k]
        const f = this.blockOut(i, this.input(i, y), t, x, src, slope)
        r[k] = y[i] - f
        s[k] = slope.v
        err = Math.max(err, Math.abs(r[k]) / (1 + Math.abs(f)))
      }
      if (err < 1e-12) return
      // J = I - diag(s) * W, W[k][l] = weight of edge g[l] -> g[k].
      const J = Array.from({ length: m }, (_, k) => {
        const row = new Float64Array(m + 1)
        row[k] = 1
        for (const e of this.cd.inputs[g[k]]) {
          const l = pos.get(e.from)
          if (l !== undefined) row[l] -= s[k] * e.weight
        }
        row[m] = -r[k]
        return row
      })
      const dy = solveDense(J, m)
      if (!dy) {
        // Singular loop (loop gain exactly 1): keep the last direct evaluation.
        for (let k = 0; k < m; k++) y[g[k]] -= r[k]
        return
      }
      for (let k = 0; k < m; k++) y[g[k]] += dy[k]
    }
  }

  private derivs(x: Float64Array, y: Float64Array, dx: Float64Array): void {
    const cd = this.cd
    for (let i = 0; i < cd.blocks.length; i++) {
      const lin = cd.linear[i]
      if (!lin || !lin.a.length) continue
      const off = cd.stateOffset[i]
      const n = lin.a.length
      let last = this.input(i, y)
      for (let j = 0; j < n - 1; j++) dx[off + j] = x[off + j + 1]
      for (let j = 0; j < n; j++) last -= lin.a[j] * x[off + j]
      dx[off + n - 1] = last
    }
  }

  /** Outputs at the current time into this.y (call before reading a sample). */
  evaluate(src: SourceFn): void {
    this.outputs(this.time, this.x, src, this.y)
  }

  /** Advances one step. Expects this.y to hold the outputs at the current time (see evaluate). */
  advance(src: SourceFn): void {
    const { dt, x, y } = this
    const t = this.time
    for (let i = 0; i < this.delays.length; i++) this.delays[i]?.push(this.input(i, y))
    const [k1, k2, k3, k4, xs] = this.scratch
    const ys = this.yStage
    this.derivs(x, y, k1)
    for (let j = 0; j < x.length; j++) xs[j] = x[j] + 0.5 * dt * k1[j]
    this.outputs(t + 0.5 * dt, xs, src, ys)
    this.derivs(xs, ys, k2)
    for (let j = 0; j < x.length; j++) xs[j] = x[j] + 0.5 * dt * k2[j]
    this.outputs(t + 0.5 * dt, xs, src, ys)
    this.derivs(xs, ys, k3)
    for (let j = 0; j < x.length; j++) xs[j] = x[j] + dt * k3[j]
    this.outputs(t + dt, xs, src, ys)
    this.derivs(xs, ys, k4)
    for (let j = 0; j < x.length; j++) {
      const v = x[j] + (dt / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j])
      if (!Number.isFinite(v) || Math.abs(v) > STATE_LIMIT) {
        this.diverged = true
        x[j] = Number.isFinite(v) ? Math.sign(v) * STATE_LIMIT : 0
      } else x[j] = v
    }
    this.k++
  }
}

/** Gaussian elimination with partial pivoting on an augmented m x (m+1) matrix. */
function solveDense(A: Float64Array[], m: number): Float64Array | null {
  for (let c = 0; c < m; c++) {
    let p = c
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    if (Math.abs(A[p][c]) < 1e-12) return null
    ;[A[c], A[p]] = [A[p], A[c]]
    for (let r = c + 1; r < m; r++) {
      const f = A[r][c] / A[c][c]
      for (let k = c; k <= m; k++) A[r][k] -= f * A[c][k]
    }
  }
  const x = new Float64Array(m)
  for (let r = m - 1; r >= 0; r--) {
    let v = A[r][m]
    for (let k = r + 1; k < m; k++) v -= A[r][k] * x[k]
    x[r] = v / A[r][r]
  }
  return x
}

export const DT_MAX = 0.01
export const DT_MIN = 2e-4

/**
 * Step size from the fastest dynamics: block poles and the closed-loop poles with delays as
 * zero-length (the simulation handles delays exactly, so their Padé poles don't count).
 */
export function chooseStep(diagram: ControlDiagram, dtMax = DT_MAX): { dt: number; limited: boolean } {
  let fastest = 0
  for (const b of diagram.blocks) {
    for (const r of findRoots(blockToTf(b).tf.den)) fastest = Math.max(fastest, Math.hypot(r.re, r.im))
  }
  const noDelay = { ...diagram, blocks: diagram.blocks.map((b) => (b.type === 'delay' ? { ...b, td: 0 } : b)) }
  const a = analyzeDiagram(noDelay, { bode: { points: 2 } })
  for (const p of a.poles) fastest = Math.max(fastest, Math.hypot(p.re, p.im))
  const ideal = fastest > 0 ? 1 / fastest : dtMax
  return { dt: Math.min(dtMax, Math.max(DT_MIN, ideal)), limited: ideal < DT_MIN }
}
