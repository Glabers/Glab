// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { DIGITAL_PRESETS, buildPresetParts } from './presets.ts'
import { createLogicAnalyzer, recordLogic } from './recorders.ts'
import { cloneSimState } from './state.ts'
import { bench, mk, patch, reading, run } from './testUtils.ts'
import { generateTruthTable } from './truthTable.ts'

const preset = (id: string) => bench(buildPresetParts(DIGITAL_PRESETS.find((p) => p.id === id)!))

describe('truth table', () => {
  it('half adder: SUM = A xor B, CARRY = A and B', () => {
    const b = preset('half-adder')
    run(b, 0.05)
    const r = generateTruthTable(b.net, b.state)
    if (!r.ok) throw new Error(r.reason)
    expect(r.table.inputs.map((s) => s.label)).toEqual(['A', 'B'])
    expect(r.table.outputs.map((s) => s.label)).toEqual(['SUM', 'CARRY'])
    expect(r.table.rows.map((row) => [row.inputs.join(''), row.outputs.join('')])).toEqual([
      ['00', '00'],
      ['01', '10'],
      ['10', '10'],
      ['11', '01'],
    ])
    expect(r.table.rows.every((row) => row.settled)).toBe(true)
    expect(r.table.sequential).toBe(false)
  })

  it('SR latch: each row starts from the stored state, which is restored afterwards', () => {
    const b = preset('sr-latch')
    run(b, 0.05) // Q = 0
    const latch = b.parts.find((p) => p.type === 'srlatch')!.id
    expect(b.state.parts.get(latch)!.q).toBe(false)
    const before = cloneSimState(b.state)
    const r = generateTruthTable(b.net, b.state)
    if (!r.ok) throw new Error(r.reason)
    // Rows S,R -> Q, Q̄. Row 11 holds the stored Q = 0; it must not inherit Q = 1 from row 10.
    expect(r.table.rows.map((row) => [row.inputs.join(''), row.outputs.join('')])).toEqual([
      ['00', '01'],
      ['01', '01'],
      ['10', '10'],
      ['11', '01'],
    ])
    expect(r.table.sequential).toBe(true)
    expect(b.state).toEqual(before)

    // Same with Q stored as 1.
    patch(b, b.parts[0].id, { logicState: true })
    run(b, 0.05)
    patch(b, b.parts[0].id, { logicState: false })
    run(b, 0.05)
    const r1 = generateTruthTable(b.net, b.state)
    if (!r1.ok) throw new Error(r1.reason)
    expect(r1.table.rows.map((row) => row.outputs.join(''))).toEqual(['10', '01', '10', '10'])
    expect(b.state.parts.get(latch)!.q).toBe(true)
  })

  it('leaves parts, simulation state and the logic analyzer history untouched', () => {
    const b = preset('freq-divider')
    const la = createLogicAnalyzer()
    run(b, 1, 1 / 60, (f) => recordLogic(la, f, b.parts))
    b.parts.push(mk('logic_in', 'X', { x: -400, y: 0 }))
    b.net = bench(b.parts).net
    run(b, 1 / 60, 1 / 60, (f) => recordLogic(la, f, b.parts))
    const partsJson = JSON.stringify(b.parts)
    const before = cloneSimState(b.state)
    const history = la.toArray()
    const r = generateTruthTable(b.net, b.state)
    expect(r.ok).toBe(true)
    expect(JSON.stringify(b.parts)).toBe(partsJson)
    expect(b.state).toEqual(before)
    expect(la.toArray()).toEqual(history)
  })

  it('holds clocks still: a D flip-flop clocked by a running clock keeps its stored Q in every row', () => {
    const b = preset('freq-divider')
    b.parts.push(mk('logic_in', 'X', { x: -400, y: 0 }))
    b.net = bench(b.parts).net
    // 1.5 Hz clock rises at 0.6667 s; 10 ms settle steps would cross that edge if clocks ran on.
    run(b, 0.65)
    const q = b.state.parts.get(b.parts.find((p) => p.type === 'dff')!.id)!.q ? 1 : 0
    const r = generateTruthTable(b.net, b.state, { settleStep: 0.01 })
    if (!r.ok) throw new Error(r.reason)
    for (const row of r.table.rows) expect(row.outputs).toEqual([q])
  })

  for (const n of [4, 6]) {
    it(`waits for a chain of ${n} inverters: output equals the input`, () => {
      const parts = [mk('logic_in', 'A', { x: -200, y: 0 }), mk('wire', 'w0', { x1: -160, y1: 0, x2: -60, y2: 0 })]
      for (let k = 0; k < n; k++) {
        parts.push(mk('not', `n${k}`, { x: k * 200, y: 0 }))
        parts.push(mk('wire', `w${k + 1}`, { x1: k * 200 + 60, y1: 0, x2: k * 200 + 140, y2: 0 }))
      }
      parts.push(mk('logic_probe', 'Y', { x: n * 200 - 20, y: 0 }))
      const b = bench(parts)
      run(b, 0.1)
      // Also without the minimum settle time: the gate outputs alone must keep the row open.
      for (const opts of [{}, { minSettleTime: 0 }]) {
        const r = generateTruthTable(b.net, b.state, opts)
        if (!r.ok) throw new Error(r.reason)
        expect(r.table.rows.map((row) => [row.inputs[0], row.outputs[0], row.settled])).toEqual([
          [0, 0, true],
          [1, 1, true],
        ])
      }
    })
  }

  it('waits for an RC delay (10 kΩ, 1 µF, τ = 10 ms) before a buffer', () => {
    const b = bench([
      mk('logic_in', 'A', { x: -200, y: 0 }),
      mk('resistor', 'r', { x1: -160, y1: 0, x2: -60, y2: 0, resistance: 10000 }),
      mk('capacitor', 'c', { x1: -60, y1: 0, x2: -60, y2: 100, capacitance: 1e-6 }),
      mk('ground', 'g', { x1: -60, y1: 100 }),
      mk('buffer', 'buf', { x: 0, y: 0 }),
      mk('wire', 'wy', { x1: 60, y1: 0, x2: 120, y2: 0 }),
      mk('logic_probe', 'Y', { x: 160, y: 0 }),
    ])
    run(b, 0.1)
    const r = generateTruthTable(b.net, b.state)
    if (!r.ok) throw new Error(r.reason)
    expect(r.table.rows.map((row) => [row.inputs[0], row.outputs[0], row.settled])).toEqual([
      [0, 0, true],
      [1, 1, true],
    ])
  })

  it('reports missing inputs or outputs', () => {
    expect(generateTruthTable(bench([mk('logic_probe', 'y')]).net, bench([]).state)).toEqual({ ok: false, reason: 'no-inputs' })
    expect(generateTruthTable(bench([mk('logic_in', 'a')]).net, bench([]).state)).toEqual({ ok: false, reason: 'no-outputs' })
  })

  it('uses at most 5 inputs (32 rows) and names unlabelled signals', () => {
    const parts = [mk('logic_probe', 'y', { x: 400, y: 0 })]
    for (let k = 0; k < 6; k++) parts.push(mk('logic_in', `i${k}`, { x: 0, y: k * 100 }))
    const b = bench(parts)
    const r = generateTruthTable(b.net, b.state)
    if (!r.ok) throw new Error(r.reason)
    expect(r.table.rows).toHaveLength(32)
    expect(r.table.ignoredInputs).toBe(1)
    expect(r.table.inputs[0].label).toBe('IN1')
    expect(r.table.outputs[0].label).toBe('OUT1')
  })

  it('marks rows that never settle (ring oscillator)', () => {
    // A NOT gate whose output is wired back to its input, plus an input so a table can be built.
    const b = bench([
      mk('logic_in', 'a', { x: -400, y: 200 }),
      mk('not', 'n', { x: 0, y: 0 }),
      mk('wire', 'w1', { x1: 60, y1: 0, x2: 60, y2: 80 }),
      mk('wire', 'w2', { x1: 60, y1: 80, x2: -60, y2: 80 }),
      mk('wire', 'w3', { x1: -60, y1: 80, x2: -60, y2: 0 }),
      mk('wire', 'w4', { x1: 60, y1: 0, x2: 120, y2: 0 }),
      mk('logic_probe', 'y', { x: 160, y: 0 }),
    ])
    run(b, 0.05)
    expect(reading(b.frame!, 'y')).toBeDefined()
    const r = generateTruthTable(b.net, b.state, { maxSettleSteps: 50 })
    if (!r.ok) throw new Error(r.reason)
    expect(r.table.rows.every((row) => !row.settled)).toBe(true)
  })
})
