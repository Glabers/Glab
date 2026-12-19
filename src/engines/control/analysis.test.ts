// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { analyzeDiagram } from './analysis.ts'
import { blockFrequencyResponse, blockToTf, createBlock, padeDelay } from './blocks.ts'
import { polyEval, ratEvalComplex } from './poly.ts'
import { CONTROL_PRESETS } from './presets.ts'
import type { ControlBlock, ControlConnection, ControlDiagram } from './types.ts'

type Wire = [string, string, number?]
const wires = (ws: Wire[]): ControlConnection[] =>
  ws.map(([f, t, p = 0], i) => ({ id: `c${i}`, fromBlockId: f, toBlockId: t, toPort: p }))
const dia = (blocks: ControlBlock[], ws: Wire[]): ControlDiagram => ({ blocks, connections: wires(ws) })
const preset = (id: string) => CONTROL_PRESETS.find((p) => p.id === id)!.diagram

/** Value of a rational at real s. */
const at = (r: { num: number[]; den: number[] }, s: number) => polyEval(r.num, s) / polyEval(r.den, s)

/** Unity negative feedback around a chain of forward blocks. */
function unityLoop(forward: ControlBlock[]): ControlDiagram {
  const ids = forward.map((b) => b.id)
  const chain: Wire[] = [['r', 's', 0], ['s', ids[0]]]
  for (let i = 1; i < ids.length; i++) chain.push([ids[i - 1], ids[i]])
  const last = ids[ids.length - 1]
  chain.push([last, 'y'], [last, 's', 1])
  return dia([createBlock('step', 'r'), createBlock('sum', 's'), ...forward, createBlock('scope', 'y')], chain)
}

describe('closed loop T(s) and poles', () => {
  it('P control of a first-order plant: T = 3/(s+4), one pole at -4 and no spurious pole', () => {
    const a = analyzeDiagram(preset('p-first-order'))
    expect(a.closedLoop!.den).toHaveLength(2)
    expect(a.closedLoop!.den[1]).toBeCloseTo(4, 12)
    expect(a.closedLoop!.num).toEqual([3])
    expect(a.poles).toHaveLength(1)
    expect(a.poles[0].re).toBeCloseTo(-4, 12)
    expect(a.stability).toBe('stable')
    // Final value theorem: T(0) = K/(1+K), so e_ss = 1/(1+K) = 0.25
    expect(1 - at(a.closedLoop!, 0)).toBeCloseTo(0.25, 12)
  })

  it('second-order plant in unity feedback: poles at -zeta*wn +- j*wn*sqrt(1-zeta^2)', () => {
    // G = wn^2 / (s(s + 2 zeta wn)) -> T = wn^2 / (s^2 + 2 zeta wn s + wn^2)
    const wn = 3
    const zeta = 0.4
    const d = unityLoop([createBlock('tf', 'g', { numStr: `${wn * wn}`, denStr: `1 ${2 * zeta * wn} 0` })])
    const a = analyzeDiagram(d)
    const poles = [...a.poles].sort((p, q) => p.im - q.im)
    expect(poles).toHaveLength(2)
    expect(poles[1].re).toBeCloseTo(-zeta * wn, 10)
    expect(poles[1].im).toBeCloseTo(wn * Math.sqrt(1 - zeta * zeta), 10)
    expect(poles[0].im).toBeCloseTo(-wn * Math.sqrt(1 - zeta * zeta), 10)
  })

  it('non-unity feedback: T = G/(1+GH) and H’s pole shows up as a zero of T', () => {
    const a = analyzeDiagram(preset('sensor-feedback'))
    const blocks = preset('sensor-feedback').blocks
    const G = (s: number) => at(blockToTf(blocks[2]).tf, s) * at(blockToTf(blocks[3]).tf, s)
    const H = (s: number) => at(blockToTf(blocks[4]).tf, s)
    for (const s of [0.3, 1.7, 5]) expect(at(a.closedLoop!, s)).toBeCloseTo(G(s) / (1 + G(s) * H(s)), 10)
    expect(a.zeros.some((z) => Math.abs(z.re + 5) < 1e-9)).toBe(true)
  })

  it('Mason with two non-touching loops: Delta includes the product term', () => {
    // r -> s1 -> G1 -> s2 -> G2 -> y ; G1 has local feedback through s1, G2 through s2.
    // T = G1 G2 / ((1 + G1)(1 + G2))
    const d = dia(
      [
        createBlock('step', 'r'),
        createBlock('sum', 's1'),
        createBlock('firstorder', 'g1', { k: 2, tau: 1 }),
        createBlock('sum', 's2', { signs: [1, -1] }),
        createBlock('firstorder', 'g2', { k: 3, tau: 0.5 }),
        createBlock('scope', 'y'),
      ],
      [['r', 's1', 0], ['s1', 'g1'], ['g1', 's1', 1], ['g1', 's2', 0], ['s2', 'g2'], ['g2', 's2', 1], ['g2', 'y']],
    )
    const a = analyzeDiagram(d)
    const g1 = (s: number) => 2 / (s + 1)
    const g2 = (s: number) => 3 / (0.5 * s + 1)
    for (const s of [0, 0.5, 2]) {
      expect(at(a.closedLoop!, s)).toBeCloseTo((g1(s) * g2(s)) / ((1 + g1(s)) * (1 + g2(s))), 10)
    }
    expect(a.loopCount).toBe(2)
  })

  it('reports unstable and marginal systems', () => {
    // Positive feedback around 1/(s+1) with K=2: pole at +1
    const pos = unityLoop([createBlock('gain', 'k', { k: 2 }), createBlock('firstorder', 'p')])
    ;(pos.blocks[1] as { signs: number[] }).signs = [1, 1]
    expect(analyzeDiagram(pos).stability).toBe('unstable')
    // Double integrator in unity feedback: poles at +-j
    expect(analyzeDiagram(unityLoop([createBlock('integrator', 'a'), createBlock('integrator', 'b')])).stability).toBe(
      'marginal',
    )
  })

  it('a PID with Ki = 0 adds no pole at the origin', () => {
    const a = analyzeDiagram(unityLoop([createBlock('pid', 'c', { kp: 1, ki: 0, kd: 0.5 }), createBlock('firstorder', 'p')]))
    expect(a.poles.every((p) => Math.abs(p.re) > 1e-6)).toBe(true)
  })

  it('reports missing pieces', () => {
    expect(analyzeDiagram(dia([createBlock('scope', 'y')], [])).issues.map((i) => i.code)).toContain('noReference')
    const noPath = analyzeDiagram(dia([createBlock('step', 'r'), createBlock('scope', 'y')], []))
    expect(noPath.issues.map((i) => i.code)).toContain('noPath')
    expect(noPath.closedLoop).toBeNull()
  })
})

describe('open loop L(s)', () => {
  it('unity feedback: L = G', () => {
    const a = analyzeDiagram(preset('p-first-order'))
    for (const s of [0, 1, 3]) expect(at(a.openLoop!, s)).toBeCloseTo(3 / (s + 1), 12)
    expect(a.breakBlockId).toBe('s')
  })

  it('non-unity feedback: L = G H', () => {
    const d = preset('sensor-feedback')
    const a = analyzeDiagram(d)
    const tf = (i: number, s: number) => at(blockToTf(d.blocks[i]).tf, s)
    for (const s of [0.4, 2]) expect(at(a.openLoop!, s)).toBeCloseTo(tf(2, s) * tf(3, s) * tf(4, s), 10)
  })

  it('outer loop with an inner loop: L = G1 * G2/(1 + G2 H2) * H, not just one of the loops', () => {
    // r -> s -> G1 -> si -> G2 -> y; G2 -> H2 -> si(-); G2 -> H -> s(-)
    const d = dia(
      [
        createBlock('step', 'r'),
        createBlock('sum', 's'),
        createBlock('gain', 'g1', { k: 5 }),
        createBlock('sum', 'si'),
        createBlock('integrator', 'g2'),
        createBlock('gain', 'h2', { k: 2 }),
        createBlock('sensor', 'h', { k: 1, tau: 0.5 }),
        createBlock('scope', 'y'),
      ],
      [
        ['r', 's', 0],
        ['s', 'g1'],
        ['g1', 'si', 0],
        ['si', 'g2'],
        ['g2', 'y'],
        ['g2', 'h2'],
        ['h2', 'si', 1],
        ['g2', 'h'],
        ['h', 's', 1],
      ],
    )
    const a = analyzeDiagram(d)
    expect(a.breakBlockId).toBe('s')
    const expected = (s: number) => (5 * (1 / s)) / (1 + (1 / s) * 2) / (0.5 * s + 1)
    for (const s of [0.5, 1, 4]) expect(at(a.openLoop!, s)).toBeCloseTo(expected(s), 10)
    // The closed-loop characteristic equation is 1 + L = 0 here.
    for (const p of a.poles) {
      const v = ratEvalComplex(a.openLoop!, p)
      expect(Math.hypot(v.re + 1, v.im)).toBeLessThan(1e-6)
    }
  })

  it('two parallel feedback paths into the junction are both in L', () => {
    // L = G (H1 + H2)
    const d = dia(
      [
        createBlock('step', 'r'),
        createBlock('sum', 's', { signs: [1, -1, -1] }),
        createBlock('firstorder', 'g', { k: 2, tau: 1 }),
        createBlock('gain', 'h1', { k: 0.5 }),
        createBlock('gain', 'h2', { k: 1.5 }),
        createBlock('scope', 'y'),
      ],
      [['r', 's', 0], ['s', 'g'], ['g', 'y'], ['g', 'h1'], ['h1', 's', 1], ['g', 'h2'], ['h2', 's', 2]],
    )
    const a = analyzeDiagram(d)
    for (const s of [0, 1]) expect(at(a.openLoop!, s)).toBeCloseTo((2 / (s + 1)) * 2, 10)
  })

  it('is null for an open chain', () => {
    const d = dia(
      [createBlock('step', 'r'), createBlock('firstorder', 'p'), createBlock('scope', 'y')],
      [['r', 'p'], ['p', 'y']],
    )
    const a = analyzeDiagram(d)
    expect(a.openLoop).toBeNull()
    expect(a.bode!.of).toBe('closed')
  })
})

describe('Bode', () => {
  it('first-order L = 1/(s+1): -3.01 dB and -45 degrees at the corner frequency', () => {
    const d = unityLoop([createBlock('firstorder', 'p', { k: 1, tau: 1 })])
    const a = analyzeDiagram(d, { bode: { wMin: 0.01, wMax: 100, points: 5 } })
    expect(a.bode!.omega[2]).toBeCloseTo(1, 12)
    expect(a.bode!.magDb[2]).toBeCloseTo(-3.0103, 3)
    expect(a.bode!.phaseDeg[2]).toBeCloseTo(-45, 9)
    expect(a.bode!.magDb[0]).toBeCloseTo(0, 3)
    expect(a.bode!.magDb[4]).toBeCloseTo(-40, 2)
  })

  it('a delay adds exactly -w*td of phase, counted once, and no magnitude', () => {
    const td = 0.4
    const d = preset('time-delay')
    const noDelay = { ...d, blocks: d.blocks.map((b) => (b.type === 'delay' ? { ...b, td: 0 } : b)) }
    const opts = { bode: { wMin: 0.1, wMax: 10, points: 21 } }
    const a = analyzeDiagram(d, opts)
    const b = analyzeDiagram(noDelay, opts)
    a.bode!.omega.forEach((w, i) => {
      expect(a.bode!.magDb[i]).toBeCloseTo(b.bode!.magDb[i], 9)
      expect(a.bode!.phaseDeg[i] - b.bode!.phaseDeg[i]).toBeCloseTo((-w * td * 180) / Math.PI, 6)
    })
  })

  it('poles of a delayed loop use the Padé approximant and say so', () => {
    const a = analyzeDiagram(preset('time-delay'))
    expect(a.delayApproximated).toBe(true)
    expect(a.poles).toHaveLength(3) // PI (1) + plant (1) + 1st-order Padé (1)
    const p2 = padeDelay(0.4, 2)
    // 2nd order Padé of e^{-0.4 s} at s = j: phase close to -0.4 rad
    const exact = blockFrequencyResponse(createBlock('delay', 'd', { td: 0.4 }), 1)
    expect(Math.atan2(exact.im, exact.re)).toBeCloseTo(-0.4, 12)
    const v = ratEvalComplex(p2, { re: 0, im: 1 })
    expect(Math.hypot(v.re, v.im)).toBeCloseTo(1, 12)
    expect(Math.atan2(v.im, v.re)).toBeCloseTo(-0.4, 4)
  })
})

describe('review fixes: analysis', () => {
  it('Bode phase with a long delay matches the exact value at w = 100 (no wrap error)', () => {
    for (const td of [0.5, 1, 2]) {
      const d = preset('time-delay')
      const withTd = { ...d, blocks: d.blocks.map((b) => (b.type === 'delay' ? { ...b, td } : b)) }
      const a = analyzeDiagram(withTd)
      const w = a.bode!.omega.at(-1)!
      expect(w).toBeCloseTo(100, 9)
      // L = (1.4 s + 0.9)/s * 1/(0.7 s + 1) * e^(-s td)
      const deg = 180 / Math.PI
      const exact = Math.atan2(1.4 * w, 0.9) * deg - 90 - Math.atan(0.7 * w) * deg - w * td * deg
      expect(a.bode!.phaseDeg.at(-1)!).toBeCloseTo(exact, 6)
    }
  })

  it('keeps every pole of a high-order loop with small time constants', () => {
    const tau = 0.001
    const a = analyzeDiagram(unityLoop([1, 2, 3, 4, 5].map((i) => createBlock('firstorder', `p${i}`, { k: 1, tau }))))
    expect(a.poles).toHaveLength(5)
    // (tau s + 1)^5 = -1  ->  s = (-1 + e^{j pi (2k+1)/5}) / tau
    const expected = [0, 1, 2, 3, 4].map((k) => ({
      re: (-1 + Math.cos((Math.PI * (2 * k + 1)) / 5)) / tau,
      im: Math.sin((Math.PI * (2 * k + 1)) / 5) / tau,
    }))
    for (const e of expected) expect(a.poles.some((p) => Math.hypot(p.re - e.re, p.im - e.im) < 1e-6 / tau)).toBe(true)
  })

  it('a repeated pole pair on the jw axis is unstable, a simple one marginal', () => {
    const chain = (denStr: string) =>
      dia(
        [createBlock('step', 'r'), createBlock('tf', 'g', { numStr: '1', denStr }), createBlock('scope', 'y')],
        [['r', 'g'], ['g', 'y']],
      )
    expect(analyzeDiagram(chain('1 0 2 0 1')).stability).toBe('unstable') // (s^2+1)^2
    expect(analyzeDiagram(chain('1 0 0')).stability).toBe('unstable') // s^2
    expect(analyzeDiagram(chain('1 0 1')).stability).toBe('marginal')
    expect(analyzeDiagram(chain('1 0')).stability).toBe('marginal')
  })
})

describe('linearised analysis', () => {
  it('flags saturation and relay blocks that the analysis takes as unit gain', () => {
    const a = analyzeDiagram(preset('saturation-integrator'))
    expect(a.linearisedBlockIds).toEqual(['sat'])
    const relay = analyzeDiagram(unityLoop([createBlock('relay', 'rl'), createBlock('integrator', 'i')]))
    expect(relay.linearisedBlockIds).toEqual(['rl'])
    expect(analyzeDiagram(preset('p-first-order')).linearisedBlockIds).toEqual([])
  })

  it('a nonlinear block off the analysed paths is not flagged', () => {
    const d = preset('p-first-order')
    const extra = { ...d, blocks: [...d.blocks, createBlock('sat', 'lonely')] }
    expect(analyzeDiagram(extra).linearisedBlockIds).toEqual([])
  })
})
