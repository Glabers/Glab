import { IMPULSE_WIDTH, RAMP_SLOPE_PER_AMP } from './blocks.ts'
import { chooseStep, compileDiagram, SimCore, type SourceFn } from './sim.ts'
import type { ControlBlock, ControlDiagram, Issue } from './types.ts'

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

/** Offline source waveforms r(t) and d(t). */
export function sourceValue(b: ControlBlock, t: number): number {
  if (b.type === 'step') {
    const ts = num(b.tStart, 0)
    const amp = num(b.amp, 1)
    if (t < ts) return 0
    const tau = t - ts
    switch (b.wave) {
      case 'sine':
        return amp * Math.sin(2 * Math.PI * num(b.freq, 0.4) * tau)
      case 'ramp':
        return amp * RAMP_SLOPE_PER_AMP * tau
      case 'square':
        return Math.sin(2 * Math.PI * num(b.freq, 0.4) * tau) >= 0 ? amp : -amp
      case 'impulse':
        return tau < IMPULSE_WIDTH ? amp / IMPULSE_WIDTH : 0
      default:
        return amp
    }
  }
  if (b.type === 'disturb') {
    const ts = num(b.tStart, 4.5)
    return t >= ts && t <= ts + num(b.dur, 0.8) ? num(b.amp, 0.4) : 0
  }
  return 0
}

export interface StepMetrics {
  /** Final value of y. */
  yss: number
  /** Final r - y. */
  ess: number
  /** Percent overshoot relative to the final value. */
  overshootPct: number
  /** 10%-90% rise time, s; null if y never reaches 90%. */
  riseTime: number | null
  /** 2% settling time from the step instant, s; null if y has not settled by the end. */
  settlingTime: number | null
  /** y stayed within the band, without drifting, over the last 10% of the run. */
  settled: boolean
}

/** Linear-interpolated time where z first reaches `level` at or after index `from`. */
function crossing(t: ArrayLike<number>, z: ArrayLike<number>, level: number, from: number): number | null {
  for (let i = from; i < z.length; i++) {
    if (z[i] >= level) {
      if (i === 0 || i === from) return t[i]
      return t[i - 1] + ((level - z[i - 1]) / (z[i] - z[i - 1])) * (t[i] - t[i - 1])
    }
  }
  return null
}

/** Step-response metrics from sampled r(t), y(t); `tStep` is when the step is applied. */
export function stepMetrics(
  t: ArrayLike<number>,
  r: ArrayLike<number>,
  y: ArrayLike<number>,
  tStep: number,
  band = 0.02,
): StepMetrics {
  const last = y.length - 1
  const yss = y[last]
  const ess = r[last] - yss
  if (Math.abs(yss) < 1e-9) return { yss, ess, overshootPct: 0, riseTime: null, settlingTime: null, settled: false }
  const z = Array.from(y, (v) => v / yss)
  let start = 0
  while (start < last && t[start] < tStep) start++
  let peak = -Infinity
  for (let i = start; i <= last; i++) peak = Math.max(peak, z[i])
  const t10 = crossing(t, z, 0.1, start)
  const t90 = crossing(t, z, 0.9, start)
  let lastOut = -1
  for (let i = start; i <= last; i++) if (Math.abs(z[i] - 1) > band) lastOut = i
  // The final sample only stands in for y_ss if y stayed in the band, without drifting, over a
  // window at the end (10% of the run after the step, at least 3 samples).
  let windowStart = last
  const tWindow = t[last] - 0.1 * (t[last] - tStep)
  while (windowStart > start && (t[windowStart - 1] >= tWindow || last - windowStart < 2)) windowStart--
  const drift = Math.abs(z[last] - z[windowStart])
  const settled = windowStart > start && lastOut < windowStart && drift < band / 2
  let settlingTime: number | null = null
  if (settled) {
    if (lastOut < 0) settlingTime = 0
    else {
      // Where |z - 1| re-enters the band between samples lastOut and lastOut + 1.
      const a = Math.abs(z[lastOut] - 1)
      const b = Math.abs(z[lastOut + 1] - 1)
      const f = a === b ? 1 : (a - band) / (a - b)
      settlingTime = t[lastOut] + f * (t[lastOut + 1] - t[lastOut]) - tStep
    }
  }
  return {
    yss,
    ess,
    overshootPct: Math.max(0, (peak - 1) * 100),
    riseTime: t10 !== null && t90 !== null ? t90 - t10 : null,
    settlingTime,
    settled,
  }
}

export interface SimulationOptions {
  tEnd?: number
  /** Fixed step; default picked from the fastest dynamics, at most 0.01 s. */
  dt?: number
  /** Spacing of the returned samples, s; default 0.01 (or dt if larger). */
  sampleDt?: number
}

export interface SimulationResult {
  ok: boolean
  issues: Issue[]
  dt: number
  t: number[]
  r: number[]
  y: number[]
  /** Step metrics; null unless the reference is a step. */
  metrics: StepMetrics | null
  /** Each block's output at the end, for colouring signal lines. */
  finalOutputs: Record<string, number>
  /** A state hit the numeric limit (unstable system). */
  diverged: boolean
  algebraicLoop: boolean
}

/** Offline time response (default 10 s) with fixed-step RK4. */
export function simulateDiagram(diagram: ControlDiagram, opts: SimulationOptions = {}): SimulationResult {
  const cd = compileDiagram(diagram)
  const issues: Issue[] = [...cd.issues]
  const fail = (dt: number): SimulationResult => ({
    ok: false,
    issues,
    dt,
    t: [],
    r: [],
    y: [],
    metrics: null,
    finalOutputs: {},
    diverged: false,
    algebraicLoop: cd.algebraicLoop,
  })
  if (cd.issues.length) return fail(0)
  const tEnd = Math.max(0, num(opts.tEnd, 10))
  let dt = opts.dt
  if (!(typeof dt === 'number' && dt > 0)) {
    const c = chooseStep(diagram)
    dt = c.dt
    if (c.limited) issues.push({ code: 'dtLimited', message: `Step limited to ${dt}s; fast dynamics may be inaccurate` })
  }
  const sampleDt = Math.max(dt, num(opts.sampleDt, 0.01))
  const every = Math.max(1, Math.round(sampleDt / dt))
  const steps = Math.round(tEnd / dt)
  const core = new SimCore(cd, dt)
  const src: SourceFn = sourceValue
  const ref = cd.blocks.findIndex((b) => b.type === 'step')
  const scope = cd.blocks.findIndex((b) => b.type === 'scope')
  const t: number[] = []
  const r: number[] = []
  const y: number[] = []
  for (let s = 0; s <= steps; s++) {
    core.evaluate(src)
    if (s % every === 0 || s === steps) {
      t.push(core.time)
      r.push(ref >= 0 ? core.y[ref] : 0)
      y.push(scope >= 0 ? core.y[scope] : 0)
    }
    if (s < steps) core.advance(src)
  }
  const finalOutputs: Record<string, number> = {}
  cd.blocks.forEach((b, i) => (finalOutputs[b.id] = core.y[i]))
  const refBlock = ref >= 0 ? cd.blocks[ref] : null
  const metrics =
    refBlock?.type === 'step' && (refBlock.wave ?? 'step') === 'step' && scope >= 0
      ? stepMetrics(t, r, y, num(refBlock.tStart, 0))
      : null
  return { ok: true, issues, dt, t, r, y, metrics, finalOutputs, diverged: core.diverged, algebraicLoop: cd.algebraicLoop }
}
