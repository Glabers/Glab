// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks.ts'
import { LiveSimulator } from './live.ts'
import { CONTROL_PRESETS } from './presets.ts'
import type { ControlBlock, ControlDiagram } from './types.ts'

type Wire = [string, string, number?]
const dia = (blocks: ControlBlock[], ws: Wire[]): ControlDiagram => ({
  blocks,
  connections: ws.map(([f, t, p = 0], i) => ({ id: `c${i}`, fromBlockId: f, toBlockId: t, toPort: p })),
})
const preset = (id: string) => CONTROL_PRESETS.find((p) => p.id === id)!.diagram

/** Runs `seconds` of wall time split into frames of the given lengths (cycled). */
function run(live: LiveSimulator, seconds: number, frames: number[]): void {
  let left = seconds
  for (let i = 0; left > 1e-12; i++) {
    const f = Math.min(frames[i % frames.length], left)
    live.advance(f)
    left -= f
  }
}

describe('LiveSimulator', () => {
  it('a pure delay turns on after td of simulated time at any frame rate', () => {
    const d = dia([createBlock('step', 'r'), createBlock('delay', 'd', { td: 0.5 }), createBlock('scope', 'y')], [['r', 'd'], ['d', 'y']])
    for (const frames of [[1 / 30], [1 / 144], [1 / 60, 1 / 20, 1 / 240]]) {
      const live = new LiveSimulator(d)
      run(live, 0.49, frames)
      expect(live.outputs().y).toBe(0)
      run(live, 0.02, frames)
      expect(live.outputs().y).toBe(1)
    }
  })

  it('the delayed loop gives the same output at 30 and 144 fps', () => {
    const a = new LiveSimulator(preset('time-delay'))
    const b = new LiveSimulator(preset('time-delay'))
    run(a, 3, [1 / 30])
    run(b, 3, [1 / 144])
    expect(Math.abs(a.time - b.time)).toBeLessThan(a.dt * 1.01)
    // Compare the histories on the shared sample times.
    const ha = a.history()
    const hb = b.history()
    const yb = new Map(hb.t.map((t, i) => [t.toFixed(4), hb.y[i]]))
    let compared = 0
    ha.t.forEach((t, i) => {
      const v = yb.get(t.toFixed(4))
      if (v === undefined) return
      compared++
      expect(ha.y[i]).toBeCloseTo(v, 9)
    })
    expect(compared).toBeGreaterThan(50)
  })

  it('toggles the reference 1 <-> 0', () => {
    const live = new LiveSimulator(preset('p-first-order'))
    run(live, 5, [1 / 60])
    expect(live.outputs().y).toBeCloseTo(0.75, 4)
    expect(live.toggleStep()).toBe(0)
    run(live, 5, [1 / 60])
    expect(live.outputs().y).toBeCloseTo(0, 4)
    expect(live.toggleStep()).toBe(1)
  })

  it('injects a disturbance pulse of fixed simulated length', () => {
    const d = dia([createBlock('disturb', 'd', { amp: 0.7 }), createBlock('scope', 'y')], [['d', 'y']])
    const live = new LiveSimulator(d)
    run(live, 1, [1 / 60])
    expect(live.outputs().y).toBe(0)
    live.injectDisturbance()
    run(live, 0.55, [1 / 45])
    expect(live.outputs().y).toBe(0.7)
    run(live, 0.1, [1 / 45])
    expect(live.outputs().y).toBe(0)
  })

  it('drops wall time beyond maxCatchUp instead of freezing', () => {
    const live = new LiveSimulator(preset('p-first-order'))
    live.advance(5)
    expect(live.time).toBeCloseTo(0.25, 6)
    expect(live.droppedTime).toBeCloseTo(4.75, 9)
  })

  it('keeps time and block state when the diagram is retuned', () => {
    const d = preset('p-first-order')
    const live = new LiveSimulator(d)
    run(live, 2, [1 / 60])
    const t = live.time
    const plant = live.outputs().p
    live.setDiagram({ ...d, blocks: d.blocks.map((b) => (b.type === 'gain' ? { ...b, k: 6 } : b)) })
    expect(live.time).toBeCloseTo(t, 9)
    expect(live.outputs().p).toBeCloseTo(plant, 9)
    run(live, 6, [1 / 60])
    expect(live.outputs().y).toBeCloseTo(6 / 7, 3)
  })

  it('keeps the delay history when retuning changes the internal step', () => {
    const d = dia(
      [createBlock('step', 'r'), createBlock('delay', 'd', { td: 0.5 }), createBlock('firstorder', 'p', { tau: 1 }), createBlock('scope', 'y')],
      [['r', 'd'], ['d', 'p'], ['p', 'y']],
    )
    const live = new LiveSimulator(d)
    run(live, 0.3, [1 / 60])
    const dt0 = live.dt
    live.setDiagram({ ...d, blocks: d.blocks.map((b) => (b.type === 'firstorder' ? { ...b, tau: 0.001 } : b)) })
    expect(live.dt).toBeLessThan(dt0)
    run(live, 0.15, [1 / 60])
    expect(live.outputs().d).toBe(0)
    run(live, 0.1, [1 / 60])
    expect(live.outputs().d).toBe(1)
  })

  it('keeps a bounded, ordered history', () => {
    const live = new LiveSimulator(preset('pid-second-order'), { historySeconds: 2, sampleDt: 0.05 })
    run(live, 10, [1 / 60])
    const h = live.history()
    expect(h.t.length).toBeLessThanOrEqual(41)
    expect(h.t.length).toBeGreaterThan(30)
    for (let i = 1; i < h.t.length; i++) expect(h.t[i]).toBeGreaterThan(h.t[i - 1])
    expect(h.t.at(-1)).toBeCloseTo(live.time, 1)
    live.reset()
    expect(live.time).toBe(0)
    expect(live.history().t).toEqual([])
  })
})
