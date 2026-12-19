// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ANALOG_PRESETS, DIGITAL_PRESETS, buildPresetParts } from './presets.ts'
import {
  createLogicAnalyzer,
  createScope,
  defaultScopeTarget,
  recordLogic,
  recordScope,
  RingBuffer,
  scopeStats,
} from './recorders.ts'
import { bench, run } from './testUtils.ts'

describe('ring buffer', () => {
  it('keeps the newest `capacity` items, oldest first', () => {
    const r = new RingBuffer<number>(3)
    for (let k = 1; k <= 5; k++) r.push(k)
    expect(r.length).toBe(3)
    expect(r.toArray()).toEqual([3, 4, 5])
    r.clear()
    expect(r.toArray()).toEqual([])
  })
})

describe('oscilloscope', () => {
  it('records V and I of the probed part, capped at 360 samples, with Vpp/Ipeak/Irms readouts', () => {
    const b = bench(buildPresetParts(ANALOG_PRESETS.find((p) => p.id === 'half-wave')!))
    // Default probe is the first scope-worthy part in board order: the diode here.
    expect(defaultScopeTarget(b.parts)!.type).toBe('diode')
    const target = b.parts.find((p) => p.type === 'resistor')!
    const scope = createScope()
    run(b, 10, 1 / 60, (f) => recordScope(scope, f, target))
    expect(scope.length).toBe(360)
    const s = scopeStats(scope.toArray())
    expect(s.vMax).toBeGreaterThan(9)
    expect(s.vMin).toBeGreaterThan(-0.01)
    expect(s.iPeak).toBeCloseTo(s.vMax / 1000, 4)
    expect(s.iRms).toBeGreaterThan(0)
    expect(s.iRms).toBeLessThan(s.iPeak)
  })

  it('shows the output voltage for an op-amp', () => {
    const b = bench(buildPresetParts(ANALOG_PRESETS.find((p) => p.id === 'inverting-opamp')!))
    const op = b.parts.find((p) => p.type === 'opamp')!
    const scope = createScope()
    run(b, 0.1, 1 / 60, (f) => recordScope(scope, f, op))
    expect(scope.toArray().at(-1)!.v).toBeCloseTo(-4.98, 1)
  })

  it('empty buffer gives zero readouts', () => {
    expect(scopeStats([])).toEqual({ vMax: 0, vMin: 0, vpp: 0, iPeak: 0, iRms: 0 })
  })
})

describe('logic analyzer', () => {
  it('tracks inputs, clocks, lamps and flip-flop Q, capped at 260 samples', () => {
    const b = bench(buildPresetParts(DIGITAL_PRESETS.find((p) => p.id === 'freq-divider')!))
    const la = createLogicAnalyzer()
    run(b, 6, 1 / 60, (f) => recordLogic(la, f, b.parts))
    const samples = la.toArray()
    expect(samples).toHaveLength(260)
    const ids = Object.keys(samples[0].channels)
    const types = ids.map((id) => b.parts.find((p) => p.id === id)!.type).sort()
    expect(types).toEqual(['clock', 'dff', 'logic_probe'])
    const dff = b.parts.find((p) => p.type === 'dff')!.id
    const probe = b.parts.find((p) => p.type === 'logic_probe')!.id
    for (const s of samples) expect(s.channels[dff]).toBe(s.channels[probe])
    expect(samples.some((s) => s.channels[dff] === 1)).toBe(true)
    expect(samples.some((s) => s.channels[dff] === 0)).toBe(true)
  })
})
