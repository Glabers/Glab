// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { advanceFlowPhase, flowSpeed, voltageLevel } from './flow.ts'
import { ANALOG_PRESETS, DIGITAL_PRESETS, buildPresetParts } from './presets.ts'
import { bench, mk, reading, run } from './testUtils.ts'
import { formatEng } from './units.ts'

const fromPreset = (id: string) => bench(buildPresetParts([...ANALOG_PRESETS, ...DIGITAL_PRESETS].find((p) => p.id === id)!))

describe('wire current split', () => {
  it('series loop: every wire piece carries the loop current, signed along the wire', () => {
    const b = fromPreset('ohm')
    const f = run(b, 0.05)
    expect(f.segments).toHaveLength(2)
    // Top wire is drawn from the source + (-120,-60) to the resistor; bottom from the resistor back to the source.
    for (const s of f.segments) expect(s.current).toBeCloseTo(0.01, 7)
  })

  it('parallel branch: the wire before the T carries 18 mA, after it 6 mA', () => {
    const b = fromPreset('parallel')
    const f = run(b, 0.05)
    const top = f.segments.filter((s) => s.y1 === -60).sort((a, c) => a.x1 - c.x1)
    expect(top.map((s) => [s.x1, s.x2])).toEqual([
      [-160, 0],
      [0, 160],
    ])
    expect(top[0].current).toBeCloseTo(0.018, 7)
    expect(top[1].current).toBeCloseTo(0.006, 7)
    // The wire part reports its largest piece.
    expect(reading(f, b.parts[1].id).i).toBeCloseTo(0.018, 7)
  })

  it('a gate output current returns through the ground symbol, not through unrelated wires', () => {
    const b = bench([
      mk('logic_in', 'A', { x: -200, y: 0, logicState: true }),
      mk('wire', 'wa', { x1: -160, y1: 0, x2: -100, y2: 0 }),
      mk('resistor', 'r', { x1: -100, y1: 0, x2: -100, y2: 100, resistance: 1000 }),
      mk('wire', 'wg', { x1: -100, y1: 100, x2: 0, y2: 100 }),
      mk('ground', 'g', { x1: 0, y1: 100 }),
    ])
    const f = run(b, 0.05)
    const i = 5 / 1050
    expect(f.segments.find((s) => s.wireId === 'wa')!.current).toBeCloseTo(i, 7)
    expect(f.segments.find((s) => s.wireId === 'wg')!.current).toBeCloseTo(i, 7)
  })
})

describe('logic signal direction', () => {
  it('pieces point away from the driving output and carry its level', () => {
    const b = fromPreset('gates')
    const f = run(b, 0.05)
    const a = b.parts[0].id
    expect(reading(f, a).logic).toBe(true)
    // Wire from A's pin (-160,-80) to (-80,-80): driven from k1, high.
    const wa = f.segments.find((s) => s.x1 === -160 && s.y1 === -80)!
    expect(wa.logicDir).toBe(1)
    expect(wa.logicHigh).toBe(true)
    // Wire drawn from (-120,40) back up to (-120,-80): A drives it from k2 (the top end).
    const up = f.segments.filter((s) => s.x1 === -120 && s.x2 === -120)
    expect(up.length).toBeGreaterThan(0)
    for (const s of up) expect(s.logicDir).toBe(s.y1 < s.y2 ? 1 : -1)
    // B is low.
    const wb = f.segments.find((s) => s.x1 === -160 && s.y1 === 80)!
    expect(wb.logicDir).toBe(1)
    expect(wb.logicHigh).toBe(false)
    // Gate output wire runs from the gate (k1) to the probe.
    const wy = f.segments.find((s) => s.x1 === 60 && s.y1 === -60)!
    expect(wy.logicDir).toBe(1)
  })

  it('undriven analog wires have no logic direction', () => {
    const f = run(fromPreset('ohm'), 0.05)
    for (const s of f.segments) expect(s.logicDir).toBe(0)
  })
})

describe('flow animation helpers', () => {
  it('speed grows with current and is capped', () => {
    expect(flowSpeed(0)).toBeCloseTo(0.7, 9)
    expect(flowSpeed(0.01)).toBeGreaterThan(flowSpeed(0.001))
    expect(flowSpeed(1e6)).toBe(4)
  })

  it('phase moves with the sign of the current and wraps into 0..1', () => {
    const fwd = advanceFlowPhase(0.5, 0.01, 0.1)
    const back = advanceFlowPhase(0.5, -0.01, 0.1)
    expect(fwd).toBeGreaterThan(0.5)
    expect(back).toBeLessThan(0.5)
    expect(advanceFlowPhase(0.05, -1, 0.1)).toBeGreaterThanOrEqual(0)
    expect(advanceFlowPhase(0.3, 1e-9, 0.1)).toBe(0.3)
  })

  it('voltage level: 5 V full scale, dead band near 0', () => {
    expect(voltageLevel(5)).toBe(1)
    expect(voltageLevel(-12)).toBe(-1)
    expect(voltageLevel(0.1)).toBe(0)
    expect(voltageLevel(2.5)).toBe(0.5)
    expect(voltageLevel(Number.NaN)).toBe(0)
  })
})

describe('units', () => {
  it('formats with SI prefixes', () => {
    expect(formatEng(0.0047, 'F')).toBe('4.70mF')
    expect(formatEng(10e-6, 'F')).toBe('10.00µF')
    expect(formatEng(4700, 'Ω')).toBe('4.70kΩ')
    expect(formatEng(-0.012, 'A')).toBe('-12.00mA')
    expect(formatEng(3.3e-13, 'F')).toBe('0.33pF')
    expect(formatEng(0, 'V')).toBe('0V')
    expect(formatEng(Number.NaN, 'V')).toBe('0V')
  })
})
