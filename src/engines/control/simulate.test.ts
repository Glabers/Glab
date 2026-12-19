// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks.ts'
import { CONTROL_PRESETS } from './presets.ts'
import { simulateDiagram, sourceValue, stepMetrics } from './simulate.ts'
import type { ControlBlock, ControlDiagram } from './types.ts'

type Wire = [string, string, number?]
const dia = (blocks: ControlBlock[], ws: Wire[]): ControlDiagram => ({
  blocks,
  connections: ws.map(([f, t, p = 0], i) => ({ id: `c${i}`, fromBlockId: f, toBlockId: t, toPort: p })),
})
const preset = (id: string) => CONTROL_PRESETS.find((p) => p.id === id)!.diagram
const openChain = (mid: ControlBlock[], ref = createBlock('step', 'r', { tStart: 0 })) => {
  const ids = ['r', ...mid.map((b) => b.id), 'y']
  const ws: Wire[] = ids.slice(1).map((id, i) => [ids[i], id])
  return dia([ref, ...mid, createBlock('scope', 'y')], ws)
}
const sampleAt = (res: { t: number[]; y: number[] }, time: number) => {
  const i = res.t.findIndex((t) => t >= time - 1e-9)
  return res.y[i]
}

describe('offline simulation', () => {
  it('first-order step: y = K (1 - e^(-t/tau)); Tr = tau ln 9, Ts(2%) = tau ln 50', () => {
    const K = 2
    const tau = 0.8
    const res = simulateDiagram(openChain([createBlock('firstorder', 'p', { k: K, tau })]))
    expect(res.ok).toBe(true)
    for (const t of [0.2, 0.8, 1.6, 4]) expect(sampleAt(res, t)).toBeCloseTo(K * (1 - Math.exp(-t / tau)), 6)
    expect(res.metrics!.riseTime!).toBeCloseTo(tau * Math.log(9), 3)
    expect(res.metrics!.settlingTime!).toBeCloseTo(tau * Math.log(50), 3)
    expect(res.metrics!.overshootPct).toBeCloseTo(0, 6)
  })

  it('second-order step: %OS = 100 exp(-pi zeta / sqrt(1 - zeta^2))', () => {
    for (const zeta of [0.2, 0.35, 0.6]) {
      const res = simulateDiagram(openChain([createBlock('secondorder', 'p', { k: 1, wn: 2.2, zeta })]), { tEnd: 30 })
      const expected = 100 * Math.exp((-Math.PI * zeta) / Math.sqrt(1 - zeta * zeta))
      expect(res.metrics!.overshootPct).toBeCloseTo(expected, 1)
    }
  })

  it('P control of a first-order plant: e_ss = 1/(1+K)', () => {
    const res = simulateDiagram(preset('p-first-order'))
    expect(res.metrics!.ess).toBeCloseTo(0.25, 6)
    expect(res.metrics!.yss).toBeCloseTo(0.75, 6)
    expect(res.metrics!.settled).toBe(true)
  })

  it('a delay shifts the response by exactly td, also when td is not a multiple of dt', () => {
    const td = 0.437
    const res = simulateDiagram(openChain([createBlock('delay', 'd', { td }), createBlock('firstorder', 'p', { tau: 0.5 })]), {
      dt: 0.01,
      sampleDt: 0.01,
    })
    // Same as no delay with the step applied at td (identical discretisation of the jump).
    const shifted = simulateDiagram(
      openChain([createBlock('firstorder', 'p', { tau: 0.5 })], createBlock('step', 'r', { tStart: td })),
      { dt: 0.01, sampleDt: 0.01 },
    )
    res.y.forEach((v, i) => expect(v).toBeCloseTo(shifted.y[i], 9))
    for (const t of [0.6, 1, 2]) expect(sampleAt(res, t)).toBeCloseTo(1 - Math.exp(-(t - td) / 0.5), 2)
    expect(sampleAt(res, 0.43)).toBe(0)
    // A ramp changes between samples, so a delay rounded to whole steps would differ here.
    const ramp = (tStart: number) => createBlock('step', 'r', { wave: 'ramp', tStart })
    const delayedRamp = simulateDiagram(openChain([createBlock('delay', 'd', { td }), createBlock('firstorder', 'p')], ramp(0)), {
      dt: 0.01,
    })
    const shiftedRamp = simulateDiagram(openChain([createBlock('firstorder', 'p')], ramp(td)), { dt: 0.01 })
    delayedRamp.y.forEach((v, i) => expect(v).toBeCloseTo(shiftedRamp.y[i], 9))
  })

  it('saturation limits the actuator: integrator output rises no faster than k * satMax', () => {
    const res = simulateDiagram(preset('saturation-integrator'), { tEnd: 3 })
    // During the first 0.3 s after the step the error is large, so u = 1.5 and y' = 1.2 * 1.5
    expect(sampleAt(res, 0.5) - sampleAt(res, 0.3)).toBeCloseTo(0.2 * 1.2 * 1.5, 6)
    expect(res.metrics!.yss).toBeCloseTo(1, 3)
  })

  it('solves an algebraic loop (gain in unity feedback, no dynamics): y = K/(1+K)', () => {
    const d = dia(
      [createBlock('step', 'r', { tStart: 0 }), createBlock('sum', 's'), createBlock('gain', 'k', { k: 4 }), createBlock('scope', 'y')],
      [['r', 's', 0], ['s', 'k'], ['k', 'y'], ['k', 's', 1]],
    )
    const res = simulateDiagram(d, { tEnd: 0.1 })
    expect(res.algebraicLoop).toBe(true)
    expect(res.y.at(-1)).toBeCloseTo(0.8, 12)
  })

  it('refuses an improper custom transfer function', () => {
    const res = simulateDiagram(openChain([createBlock('tf', 'g', { numStr: '1 0 0', denStr: '1 1' })]))
    expect(res.ok).toBe(false)
    expect(res.issues.map((i) => i.code)).toEqual(['improperBlock'])
  })

  it('flags divergence of an unstable loop instead of returning NaN', () => {
    const d = preset('p-first-order')
    const unstable = { ...d, blocks: d.blocks.map((b) => (b.type === 'sum' ? { ...b, signs: [1, 1] } : b)) }
    const res = simulateDiagram(unstable, { tEnd: 30 })
    expect(res.diverged).toBe(true)
    expect(res.y.every(Number.isFinite)).toBe(true)
  })

  it('does not call a slowly rising response settled', () => {
    const d = preset('pid-second-order')
    const slow = { ...d, blocks: d.blocks.map((b) => (b.type === 'pid' ? { ...b, kp: 0.01, ki: 0.05 } : b)) }
    const res = simulateDiagram(slow)
    expect(res.metrics!.settled).toBe(false)
    expect(res.metrics!.settlingTime).toBeNull()
  })

  it('reports step metrics only for a step reference', () => {
    const sine = openChain([createBlock('firstorder', 'p')], createBlock('step', 'r', { wave: 'sine' }))
    expect(simulateDiagram(sine).metrics).toBeNull()
  })
})

describe('sources', () => {
  it('generates the reference waveforms and the disturbance pulse', () => {
    const r = (wave: 'step' | 'sine' | 'ramp' | 'square' | 'impulse') =>
      createBlock('step', 'r', { wave, amp: 2, tStart: 1, freq: 0.5 })
    expect(sourceValue(r('step'), 0.99)).toBe(0)
    expect(sourceValue(r('step'), 1)).toBe(2)
    expect(sourceValue(r('sine'), 1.5)).toBeCloseTo(2, 12)
    expect(sourceValue(r('ramp'), 3)).toBeCloseTo(1, 12)
    expect(sourceValue(r('square'), 2.5)).toBe(-2)
    expect(sourceValue(r('impulse'), 1.01)).toBeCloseTo(25, 12)
    expect(sourceValue(r('impulse'), 1.2)).toBe(0)
    const d = createBlock('disturb', 'd')
    expect([4.4, 4.6, 5.4].map((t) => sourceValue(d, t))).toEqual([0, 0.4, 0])
  })
})

describe('stepMetrics', () => {
  it('measures overshoot from the final value and leaves settling null when not settled', () => {
    const t = [0, 1, 2, 3, 4]
    const m = stepMetrics(t, [1, 1, 1, 1, 1], [0, 0.5, 1.2, 0.9, 1], 0)
    expect(m.overshootPct).toBeCloseTo(20, 12)
    expect(m.settled).toBe(false)
    expect(m.settlingTime).toBeNull()
  })
})
