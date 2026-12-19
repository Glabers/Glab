// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ANALOG_PRESETS, buildPresetParts } from './presets.ts'
import { bench, healthy, mk, patch, reading, run } from './testUtils.ts'

const preset = (id: string) => {
  const p = ANALOG_PRESETS.find((x) => x.id === id)
  if (!p) throw new Error(id)
  return bench(buildPresetParts(p))
}

/** Index of the first part of a type in a preset board, as an id. */
const idOf = (b: ReturnType<typeof bench>, type: string, nth = 0) => b.parts.filter((p) => p.type === type)[nth].id

describe('linear DC', () => {
  it("Ohm's law: 10 V across 1 kΩ gives 10 mA", () => {
    const b = preset('ohm')
    const f = run(b, 0.1)
    expect(healthy(f)).toBe(true)
    expect(reading(f, idOf(b, 'resistor')).i).toBeCloseTo(0.01, 7)
    expect(reading(f, idOf(b, 'vsource')).i).toBeCloseTo(0.01, 7)
    expect(reading(f, idOf(b, 'resistor')).power).toBeCloseTo(0.1, 6)
  })

  it('parallel resistors split 12 V into 12 mA and 6 mA', () => {
    const b = preset('parallel')
    const f = run(b, 0.1)
    expect(reading(f, idOf(b, 'resistor', 0)).i).toBeCloseTo(0.012, 7)
    expect(reading(f, idOf(b, 'resistor', 1)).i).toBeCloseTo(0.006, 7)
    expect(reading(f, idOf(b, 'vsource')).i).toBeCloseTo(0.018, 7)
  })

  it('divider of two 1 kΩ halves 10 V', () => {
    const b = preset('divider')
    const f = run(b, 0.1)
    expect(f.nodeV.get('120,0')).toBeCloseTo(5, 6)
  })

  it('Wheatstone bridge: hand-solved nodes A = 5.1471 V, B = 5.2941 V, bridge current -0.2941 mA', () => {
    const b = preset('wheatstone')
    const f = run(b, 0.1)
    expect(f.nodeV.get('-40,0')).toBeCloseTo(5.1471, 3)
    expect(f.nodeV.get('120,0')).toBeCloseTo(5.2941, 3)
    expect(reading(f, idOf(b, 'resistor', 4)).i).toBeCloseTo(-2.941e-4, 6)
    patch(b, idOf(b, 'resistor', 3), { resistance: 1000 })
    const g = run(b, 0.1)
    expect(Math.abs(reading(g, idOf(b, 'resistor', 4)).i)).toBeLessThan(1e-9)
  })

  it('potentiometer at 0.25 puts the wiper at 7.5 V of 10 V', () => {
    const b = bench([
      mk('vsource', 'v', { x1: -100, y1: -40, x2: -100, y2: 40, voltage: 10 }),
      mk('wire', 'w1', { x1: -100, y1: -40, x2: -40, y2: -40 }),
      mk('pot', 'pot', { x: 0, y: 0, rot: 90, potPosition: 0.25 }),
      mk('wire', 'w2', { x1: 0, y1: 40, x2: -100, y2: 40 }),
      mk('wire', 'w3', { x1: 0, y1: -40, x2: -40, y2: -40 }),
      mk('resistor', 'load', { x1: 40, y1: 0, x2: 40, y2: 40, resistance: 1e9 }),
      mk('wire', 'w4', { x1: 40, y1: 40, x2: 0, y2: 40 }),
      mk('ground', 'g', { x1: -100, y1: 40 }),
    ])
    // pot rot 90: pin1 (0,-40), pin2 (0,40), wiper (40,0)
    const f = run(b, 0.05)
    const r = reading(f, 'pot')
    expect(r.v[0]).toBeCloseTo(10, 6)
    expect(r.v[2]).toBeCloseTo(7.5, 4)
    expect(r.i13).toBeCloseTo(10 / 10000, 6)
  })

  it('current source pushes 10 mA out of pin 2 through 1 kΩ: +10 V', () => {
    const b = bench([
      mk('isource', 'i', { x1: 0, y1: 60, x2: 0, y2: -60, currentSrc: 0.01 }),
      mk('resistor', 'r', { x1: 0, y1: -60, x2: 0, y2: 60 }),
      mk('ground', 'g', { x1: 0, y1: 60 }),
    ])
    const f = run(b, 0.05)
    expect(f.nodeV.get('0,-60')).toBeCloseTo(10, 5)
    expect(reading(f, 'r').i).toBeCloseTo(0.01, 7)
  })

  it('lamp hot resistance: 50 Ω cold at 5 V is 125 Ω, 40 mA, glow 0.4', () => {
    const b = bench([
      mk('vsource', 'v', { x1: 0, y1: -60, x2: 0, y2: 60, voltage: 5 }),
      mk('lamp', 'l', { x1: 0, y1: -60, x2: 0, y2: 60 }),
      mk('ground', 'g', { x1: 0, y1: 60 }),
    ])
    const f = run(b, 0.05)
    expect(reading(f, 'l').i).toBeCloseTo(0.04, 6)
    expect(reading(f, 'l').glow).toBeCloseTo(0.4, 4)
  })

  it('an open switch carries no current; closing it does', () => {
    const b = preset('rl')
    const sw = idOf(b, 'switch')
    patch(b, sw, { closed: false })
    let f = run(b, 0.2)
    expect(Math.abs(reading(f, idOf(b, 'resistor')).i)).toBeLessThan(1e-9)
    patch(b, sw, { closed: true })
    f = run(b, 0.2)
    expect(reading(f, idOf(b, 'resistor')).i).toBeCloseTo(1, 3)
    expect(reading(f, sw).i).toBeCloseTo(1, 3)
  })
})

describe('transient', () => {
  it('RC charge reaches 63.2 % of 10 V at t = τ = 0.1 s', () => {
    const b = bench([
      mk('vsource', 'v', { x1: -60, y1: -60, x2: -60, y2: 60, voltage: 10 }),
      mk('resistor', 'r', { x1: -60, y1: -60, x2: 60, y2: -60, resistance: 1000 }),
      mk('capacitor', 'c', { x1: 60, y1: -60, x2: 60, y2: 60, capacitance: 100e-6 }),
      mk('wire', 'w', { x1: 60, y1: 60, x2: -60, y2: 60 }),
      mk('ground', 'g', { x1: -60, y1: 60 }),
    ])
    const f = run(b, 0.1, 1e-3)
    expect(f.time).toBeCloseTo(0.1, 9)
    const vc = reading(f, 'c').v[0] - reading(f, 'c').v[1]
    expect(vc).toBeCloseTo(10 * (1 - Math.exp(-1)), 1)
    expect(Math.abs(vc - 6.3212)).toBeLessThan(0.05)
    // Capacitor current equals resistor current.
    expect(reading(f, 'c').i).toBeCloseTo(reading(f, 'r').i, 6)
  })

  it('RC preset (470 µF, 1 kΩ) at 60 fps: 63 % at τ = 0.47 s, then discharges through the SPDT', () => {
    const b = preset('rc')
    const cap = idOf(b, 'capacitor')
    const f = run(b, 0.47)
    const vc = reading(f, cap).v[0] - reading(f, cap).v[1]
    expect(Math.abs(vc - 6.3212)).toBeLessThan(0.06)
    run(b, 5)
    patch(b, idOf(b, 'spdt'), { switchPos: 0 })
    const g = run(b, 0.47)
    const vd = reading(g, cap).v[0] - reading(g, cap).v[1]
    expect(Math.abs(vd - 10 * Math.exp(-1))).toBeLessThan(0.06)
  })

  it('RL current reaches 63.2 % of V/R = 1 A at τ = L/R = 5 ms', () => {
    const b = preset('rl')
    const f = run(b, 0.005, 5e-5)
    expect(Math.abs(reading(f, idOf(b, 'inductor')).i - (1 - Math.exp(-1)))).toBeLessThan(0.005)
  })

  it('series RLC: 0.16 A peak at f0 = 71.2 Hz, 0.052 A at 20 Hz', () => {
    const peakAt = (freq: number) => {
      const b = preset('rlc')
      patch(b, idOf(b, 'acsource'), { frequency: freq })
      run(b, 0.5)
      let peak = 0
      run(b, 0.2, 1 / 60, (f) => {
        peak = Math.max(peak, Math.abs(reading(f, idOf(b, 'resistor')).i))
      }, undefined)
      // Frames sample sparsely; scan finely for the true peak.
      run(b, 0.1, 1e-4, (f) => {
        peak = Math.max(peak, Math.abs(reading(f, idOf(b, 'resistor')).i))
      })
      return peak
    }
    const f0 = 1 / (2 * Math.PI * Math.sqrt(0.1 * 50e-6))
    expect(f0).toBeCloseTo(71.18, 1)
    expect(Math.abs(peakAt(f0) - 0.16) / 0.16).toBeLessThan(0.04)
    const z20 = Math.hypot(50, 2 * Math.PI * 20 * 0.1 - 1 / (2 * Math.PI * 20 * 50e-6))
    expect(Math.abs(peakAt(20) - 8 / z20) / (8 / z20)).toBeLessThan(0.04)
  })
})

describe('semiconductors', () => {
  it('half-wave rectifier: positive peak 10 V minus one diode drop, negative half blocked', () => {
    const b = preset('half-wave')
    const r = idOf(b, 'resistor')
    let max = -Infinity
    let min = Infinity
    run(b, 0.4, 1e-3, (f) => {
      const v = reading(f, r).v[0] - reading(f, r).v[1]
      max = Math.max(max, v)
      min = Math.min(min, v)
    })
    // Hand: at ~9.4 mA the diode (Is 1 nA, n 1.5) drops 1.5*0.02585*ln(9.4e-3/1e-9) = 0.62 V.
    expect(max).toBeGreaterThan(9.3)
    expect(max).toBeLessThan(9.45)
    expect(min).toBeGreaterThan(-1e-3)
  })

  it('full bridge: all four diodes conduct, output stays positive near 10 V - 2 drops', () => {
    const b = preset('bridge')
    const diodes = b.parts.filter((p) => p.type === 'diode').map((p) => p.id)
    const load = idOf(b, 'resistor')
    run(b, 2)
    const peakI = new Map(diodes.map((d) => [d, 0]))
    let max = -Infinity
    let min = Infinity
    run(b, 0.25, 1e-3, (f) => {
      for (const d of diodes) peakI.set(d, Math.max(peakI.get(d)!, reading(f, d).i))
      const v = reading(f, load).v[0] - reading(f, load).v[1]
      max = Math.max(max, v)
      min = Math.min(min, v)
    })
    for (const d of diodes) expect(peakI.get(d)).toBeGreaterThan(1e-3)
    expect(max).toBeGreaterThan(8.2)
    expect(max).toBeLessThan(9.0)
    expect(min).toBeGreaterThan(5)
  })

  it('Zener regulator holds 5.1 V from 12 V and from 15 V', () => {
    const b = preset('zener')
    const load = idOf(b, 'resistor', 1)
    let f = run(b, 0.1)
    expect(healthy(f)).toBe(true)
    expect(Math.abs(reading(f, load).v[0] - 5.1)).toBeLessThan(0.1)
    patch(b, idOf(b, 'vsource'), { voltage: 15 })
    f = run(b, 0.1)
    expect(Math.abs(reading(f, load).v[0] - 5.1)).toBeLessThan(0.15)
  })

  it('LED forward voltage follows the colour model (red ~1.83 V at 8 mA)', () => {
    const b = bench([
      mk('vsource', 'v', { x1: 0, y1: -60, x2: 0, y2: 60, voltage: 5 }),
      mk('resistor', 'r', { x1: 0, y1: -60, x2: 100, y2: -60, resistance: 390 }),
      mk('led', 'led', { x1: 100, y1: -60, x2: 100, y2: 60, ledColor: 'red' }),
      mk('wire', 'w', { x1: 100, y1: 60, x2: 0, y2: 60 }),
      mk('ground', 'g', { x1: 0, y1: 60 }),
    ])
    const f = run(b, 0.05)
    const led = reading(f, 'led')
    const vf = led.v[0] - led.v[1]
    // Self-consistent hand value: I = (5 - Vf)/390, Vf = 2*Vt*ln(I/4e-18) -> Vf = 1.8240 V, I = 8.144 mA.
    expect(vf).toBeCloseTo(1.824, 2)
    expect(led.i).toBeCloseTo(8.144e-3, 4)
    expect(led.glow).toBeGreaterThan(0.2)
  })

  it('NPN switch saturates: Ic ≈ (9 - Vled - Vce,sat)/330 ≈ 20.4 mA, Ib ≈ 0.82 mA; open switch cuts it off', () => {
    const b = preset('npn-switch')
    const q = idOf(b, 'npn')
    let f = run(b, 0.1)
    expect(healthy(f)).toBe(true)
    const r = reading(f, q)
    expect(Math.abs(r.ic - 0.0204)).toBeLessThan(0.0006)
    expect(Math.abs(r.ib - 0.00082)).toBeLessThan(0.00005)
    expect(r.v[1] - r.v[2]).toBeLessThan(0.3)
    expect(reading(f, idOf(b, 'led')).glow).toBe(1)
    patch(b, idOf(b, 'switch'), { closed: false })
    f = run(b, 0.1)
    expect(Math.abs(reading(f, q).ic)).toBeLessThan(1e-6)
    expect(reading(f, idOf(b, 'led')).glow).toBe(0)
  })

  it('BJT in the active region: Ic/Ib = β for NPN and PNP', () => {
    for (const type of ['npn', 'pnp'] as const) {
      const s = type === 'npn' ? 1 : -1
      // Collector through 330 Ω to the supply, base through 100 kΩ, emitter grounded (mirrored for PNP).
      const b = bench([
        mk('vsource', 'vcc', { x1: -200, y1: -100, x2: -200, y2: 100, voltage: 5 * s }),
        mk('wire', 'top', { x1: -200, y1: -100, x2: 20, y2: -100 }),
        mk('resistor', 'rc', { x1: 20, y1: -100, x2: 20, y2: -40, resistance: 330 }),
        mk('resistor', 'rb', { x1: -200, y1: -100, x2: -40, y2: 0, resistance: 100000 }),
        mk(type, 'q', { x: 0, y: 0, beta: 100 }),
        mk('wire', 'bot', { x1: 20, y1: 40, x2: 20, y2: 100 }),
        mk('wire', 'bot2', { x1: 20, y1: 100, x2: -200, y2: 100 }),
        mk('ground', 'g', { x1: -200, y1: 100 }),
      ])
      const f = run(b, 0.05)
      const r = reading(f, 'q')
      expect(Math.abs(r.ic / r.ib - 100)).toBeLessThan(1)
      // Hand: Ib = (5 - ~0.75)/100k ≈ 42 µA; Ic flows through the 330 Ω collector resistor.
      expect(Math.abs(r.ib)).toBeGreaterThan(3.5e-5)
      expect(Math.abs(r.ib)).toBeLessThan(4.6e-5)
      expect(Math.abs(r.v[0] - r.v[2])).toBeLessThan(0.9)
      expect(Math.sign(r.ic)).toBe(s)
      expect(reading(f, 'rc').i).toBeCloseTo(r.ic, 9)
    }
  })

  it('MOSFET in saturation: Id = ½·Kp·(Vgs-Vth)²·(1+λVds) = 99.1 mA for N and P', () => {
    for (const type of ['nmos', 'pmos'] as const) {
      const s = type === 'nmos' ? 1 : -1
      const b = bench([
        mk('vsource', 'vdd', { x1: -200, y1: -100, x2: -200, y2: 100, voltage: 10 * s }),
        mk('wire', 'top', { x1: -200, y1: -100, x2: 20, y2: -100 }),
        mk('resistor', 'rd', { x1: 20, y1: -100, x2: 20, y2: -40, resistance: 50 }),
        mk('vsource', 'vg', { x1: -40, y1: 0, x2: -40, y2: 100, voltage: 3 * s }),
        mk(type, 'm', { x: 0, y: 0 }),
        mk('wire', 'bot', { x1: 20, y1: 40, x2: 20, y2: 100 }),
        mk('wire', 'bot2', { x1: 20, y1: 100, x2: -200, y2: 100 }),
        mk('ground', 'g', { x1: -200, y1: 100 }),
      ])
      let f = run(b, 0.05)
      expect(healthy(f)).toBe(true)
      expect(reading(f, 'm').ic * s).toBeCloseTo(0.09908, 4)
      patch(b, 'vg', { voltage: 1 * s })
      f = run(b, 0.05)
      expect(Math.abs(reading(f, 'm').ic)).toBeLessThan(1e-6)
    }
  })

  it('inverting op-amp: 0.5 V in, ≈ -5 V out (Aol 2500 gives -4.98); saturates at the rail', () => {
    const b = preset('inverting-opamp')
    const op = idOf(b, 'opamp')
    let f = run(b, 0.1)
    expect(healthy(f)).toBe(true)
    expect(Math.abs(reading(f, op).v[2] + 5)).toBeLessThan(0.05)
    patch(b, idOf(b, 'vsource'), { voltage: 1.5 })
    f = run(b, 0.1)
    expect(reading(f, op).v[2]).toBeLessThan(-11.5)
    expect(reading(f, op).v[2]).toBeGreaterThan(-12.01)
  })
})

describe('solver status', () => {
  it('flags two different voltage sources in parallel as singular', () => {
    const b = bench([
      mk('vsource', 'a', { x1: 0, y1: -60, x2: 0, y2: 60, voltage: 5 }),
      mk('vsource', 'b', { x1: 100, y1: -60, x2: 100, y2: 60, voltage: 6 }),
      mk('wire', 't', { x1: 0, y1: -60, x2: 100, y2: -60 }),
      mk('wire', 'u', { x1: 0, y1: 60, x2: 100, y2: 60 }),
      mk('ground', 'g', { x1: 0, y1: 60 }),
    ])
    expect(run(b, 0.02).status.singular).toBe(true)
  })

  it('flags a voltage source shorted by a wire as singular', () => {
    const b = bench([
      mk('vsource', 'a', { x1: 0, y1: -60, x2: 0, y2: 60, voltage: 5 }),
      mk('wire', 't', { x1: 0, y1: -60, x2: 60, y2: -60 }),
      mk('wire', 'u', { x1: 60, y1: -60, x2: 60, y2: 60 }),
      mk('wire', 'v', { x1: 60, y1: 60, x2: 0, y2: 60 }),
    ])
    expect(run(b, 0.02).status.singular).toBe(true)
  })

  it('a floating part is not singular', () => {
    const b = preset('ohm')
    b.parts.push(mk('resistor', 'float', { x1: 400, y1: 0, x2: 500, y2: 0 }))
    b.net = (bench(b.parts)).net
    const f = run(b, 0.05)
    expect(healthy(f)).toBe(true)
    expect(reading(f, 'float').i).toBe(0)
  })

  it('reports non-convergence when Newton-Raphson is cut short', () => {
    const b = preset('npn-switch')
    const f = run(b, 1 / 60, 1 / 60, undefined, { maxNewtonIterations: 2 })
    expect(f.status.converged).toBe(false)
    expect(f.status.newtonIterations).toBe(2)
  })
})
