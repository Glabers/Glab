// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ANALOG_PRESETS, DIGITAL_PRESETS, buildPresetParts } from './presets.ts'
import { bench, run } from './testUtils.ts'

describe('presets', () => {
  it('has the 12 analog and 8 digital circuits of the prototype, in order', () => {
    expect(ANALOG_PRESETS.map((p) => p.id)).toEqual([
      'ohm',
      'parallel',
      'divider',
      'wheatstone',
      'rc',
      'rl',
      'rlc',
      'half-wave',
      'bridge',
      'zener',
      'npn-switch',
      'inverting-opamp',
    ])
    expect(DIGITAL_PRESETS.map((p) => p.id)).toEqual([
      'gates',
      'half-adder',
      'sr-latch',
      'freq-divider',
      'mux',
      'seven-seg',
      'nand-inverter',
      'ne555-astable',
    ])
  })

  for (const p of [...ANALOG_PRESETS, ...DIGITAL_PRESETS]) {
    it(`${p.id}: builds fresh parts and runs 3 s at 60 fps without solver trouble`, () => {
      const a = buildPresetParts(p)
      const b2 = buildPresetParts(p)
      expect(a).not.toBe(b2)
      expect(a[0]).not.toBe(b2[0])
      expect(new Set(a.map((x) => x.id)).size).toBe(a.length)
      expect(p.name.he && p.name.en && p.theory.he && p.theory.en).toBeTruthy()
      const b = bench(a)
      run(b, 3, 1 / 60, (f) => {
        expect(f.status.converged).toBe(true)
        expect(f.status.singular).toBe(false)
        for (const v of f.nodeV.values()) expect(Number.isFinite(v)).toBe(true)
      })
    })
  }
})
