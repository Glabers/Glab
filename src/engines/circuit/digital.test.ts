// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { decodeSevenSegment, SEVEN_SEGMENT_MAP } from './logic.ts'
import type { PartType } from './parts.ts'
import { DIGITAL_PRESETS, buildPresetParts } from './presets.ts'
import { bench, healthy, mk, patch, reading, run, type Bench } from './testUtils.ts'

const preset = (id: string) => {
  const p = DIGITAL_PRESETS.find((x) => x.id === id)
  if (!p) throw new Error(id)
  return bench(buildPresetParts(p))
}

/** Two logic inputs A, B into a 2-input gate at the origin, output to probe Y. */
function gateBoard(type: PartType): Bench {
  return bench([
    mk('logic_in', 'A', { x: -200, y: -20 }),
    mk('logic_in', 'B', { x: -200, y: 20 }),
    mk('wire', 'wa', { x1: -160, y1: -20, x2: -60, y2: -20 }),
    mk('wire', 'wb', { x1: -160, y1: 20, x2: -60, y2: 20 }),
    mk(type, 'G', { x: 0, y: 0 }),
    mk('wire', 'wy', { x1: 60, y1: 0, x2: 120, y2: 0 }),
    mk('logic_probe', 'Y', { x: 160, y: 0 }),
  ])
}

function set(b: Bench, levels: Record<string, boolean>, seconds = 0.05): void {
  for (const [id, v] of Object.entries(levels)) patch(b, id, { logicState: v })
  run(b, seconds)
}

const out = (b: Bench, id = 'Y') => reading(b.frame!, id).logic

describe('logic gates', () => {
  const table: Record<string, (a: boolean, b: boolean) => boolean> = {
    and: (a, b) => a && b,
    or: (a, b) => a || b,
    nand: (a, b) => !(a && b),
    nor: (a, b) => !(a || b),
    xor: (a, b) => a !== b,
    xnor: (a, b) => a === b,
  }
  for (const [type, fn] of Object.entries(table)) {
    it(`${type.toUpperCase()} matches its truth table`, () => {
      const b = gateBoard(type as PartType)
      for (const a of [false, true]) {
        for (const c of [false, true]) {
          set(b, { A: a, B: c })
          expect(healthy(b.frame!)).toBe(true)
          expect(out(b), `${type}(${+a},${+c})`).toBe(fn(a, c))
          expect(reading(b.frame!, 'Y').v[0]).toBeCloseTo(fn(a, c) ? 5 : 0, 6)
        }
      }
    })
  }

  for (const type of ['not', 'buffer'] as const) {
    it(`${type.toUpperCase()} inverts / passes its input`, () => {
      const b = bench([
        mk('logic_in', 'A', { x: -200, y: 0 }),
        mk('wire', 'wa', { x1: -160, y1: 0, x2: -60, y2: 0 }),
        mk(type, 'G', { x: 0, y: 0 }),
        mk('wire', 'wy', { x1: 60, y1: 0, x2: 120, y2: 0 }),
        mk('logic_probe', 'Y', { x: 160, y: 0 }),
      ])
      for (const a of [false, true]) {
        set(b, { A: a })
        expect(out(b)).toBe(type === 'not' ? !a : a)
      }
    })
  }

  it('a board with no ground and no source still has a 0 V reference (no net is grounded)', () => {
    const b = gateBoard('and')
    expect(b.net.grounded).toBe(false)
    expect([...b.net.nodeOfKey.values()].every((n) => n >= 0)).toBe(true)
    set(b, { A: true, B: true })
    expect(reading(b.frame!, 'A').v[0]).toBeCloseTo(5, 6)
    expect(out(b)).toBe(true)
  })

  it('each logic stage adds one sub-step of delay: 3 inverters reach the probe on the 4th sub-step', () => {
    const parts = [mk('logic_in', 'A', { x: -200, y: 0 }), mk('wire', 'w0', { x1: -160, y1: 0, x2: -60, y2: 0 })]
    for (let k = 0; k < 3; k++) {
      parts.push(mk('not', `n${k}`, { x: k * 200, y: 0 }))
      parts.push(mk('wire', `w${k + 1}`, { x1: k * 200 + 60, y1: 0, x2: k * 200 + 140, y2: 0 }))
    }
    parts.push(mk('logic_probe', 'Y', { x: 3 * 200 - 20, y: 0 }))
    const b = bench(parts)
    set(b, { A: true }, 0.05)
    expect(out(b)).toBe(false)
    patch(b, 'A', { logicState: false })
    const h = b.net.maxSubStep
    const seen: boolean[] = []
    for (let k = 0; k < 5; k++) seen.push(reading(run(b, h, h), 'Y').logic)
    expect(seen).toEqual([false, false, false, true, true])
  })
})

describe('flip-flops', () => {
  const ffBoard = (type: 'srlatch' | 'dff') =>
    bench([
      mk('logic_in', 'I1', { x: -200, y: -20 }),
      mk('logic_in', 'I2', { x: -200, y: 20 }),
      mk('wire', 'w1', { x1: -160, y1: -20, x2: -60, y2: -20 }),
      mk('wire', 'w2', { x1: -160, y1: 20, x2: -60, y2: 20 }),
      mk(type, 'FF', { x: 0, y: 0 }),
      mk('wire', 'wq', { x1: 60, y1: -20, x2: 120, y2: -20 }),
      mk('wire', 'wqb', { x1: 60, y1: 20, x2: 120, y2: 20 }),
      mk('logic_probe', 'Q', { x: 160, y: -20 }),
      mk('logic_probe', 'QB', { x: 160, y: 20 }),
    ])

  it('SR latch: S sets, R resets, S=R=0 holds; Q̄ is the complement', () => {
    const b = ffBoard('srlatch')
    set(b, { I1: true })
    expect(out(b, 'Q')).toBe(true)
    set(b, { I1: false })
    expect(out(b, 'Q')).toBe(true)
    expect(out(b, 'QB')).toBe(false)
    set(b, { I2: true })
    expect(out(b, 'Q')).toBe(false)
    set(b, { I2: false })
    expect(out(b, 'Q')).toBe(false)
    expect(out(b, 'QB')).toBe(true)
    expect(reading(b.frame!, 'FF').q).toBe(false)
  })

  it('D flip-flop captures D on the rising clock edge only', () => {
    const b = ffBoard('dff')
    set(b, { I1: true }) // D=1, CLK low
    expect(out(b, 'Q')).toBe(false)
    set(b, { I2: true }) // rising edge
    expect(out(b, 'Q')).toBe(true)
    set(b, { I1: false }) // D changes while CLK high
    expect(out(b, 'Q')).toBe(true)
    set(b, { I2: false }) // falling edge
    expect(out(b, 'Q')).toBe(true)
    set(b, { I2: true }) // rising edge with D=0
    expect(out(b, 'Q')).toBe(false)
    expect(out(b, 'QB')).toBe(true)
  })

  it('JK flip-flop: set, reset, hold and toggle on rising edges', () => {
    const b = bench([
      mk('logic_in', 'J', { x: -200, y: -20 }),
      mk('logic_in', 'C', { x: -200, y: 0 }),
      mk('logic_in', 'K', { x: -200, y: 20 }),
      mk('wire', 'w1', { x1: -160, y1: -20, x2: -60, y2: -20 }),
      mk('wire', 'w2', { x1: -160, y1: 0, x2: -60, y2: 0 }),
      mk('wire', 'w3', { x1: -160, y1: 20, x2: -60, y2: 20 }),
      mk('jkff', 'FF', { x: 0, y: 0 }),
      mk('wire', 'wq', { x1: 60, y1: -20, x2: 120, y2: -20 }),
      mk('logic_probe', 'Q', { x: 160, y: -20 }),
    ])
    // Q is read right after the rising edge; the falling edge must not change it.
    const pulse = () => {
      set(b, { C: true })
      const q = out(b, 'Q')
      set(b, { C: false })
      expect(out(b, 'Q')).toBe(q)
    }
    set(b, { J: true, K: false })
    pulse()
    expect(out(b, 'Q')).toBe(true)
    set(b, { J: false, K: true })
    pulse()
    expect(out(b, 'Q')).toBe(false)
    set(b, { J: false, K: false })
    pulse()
    expect(out(b, 'Q')).toBe(false)
    set(b, { J: true, K: true })
    const seen: boolean[] = []
    for (let k = 0; k < 4; k++) {
      pulse()
      seen.push(out(b, 'Q'))
    }
    expect(seen).toEqual([true, false, true, false])
  })

  it('D flip-flop with Q̄ fed back to D divides the clock by 2', () => {
    const b = preset('freq-divider')
    const clk = b.parts.find((p) => p.type === 'clock')!.id
    const q = b.parts.find((p) => p.type === 'logic_probe')!.id
    run(b, 0.1)
    let clkRises = 0
    let qRises = 0
    let qToggles = 0
    let lastClk = reading(b.frame!, clk).logic
    let lastQ = reading(b.frame!, q).logic
    // 1.5 Hz clock: rising edges at 0.667 s, 1.333 s, ... -> 12 in (0.1, 8.1].
    run(b, 8, 1 / 60, (f) => {
      const c = reading(f, clk).logic
      const v = reading(f, q).logic
      if (c && !lastClk) clkRises++
      if (v && !lastQ) qRises++
      if (v !== lastQ) qToggles++
      lastClk = c
      lastQ = v
    })
    expect(clkRises).toBe(12)
    expect(qToggles).toBe(12)
    expect(qRises).toBe(6)
  })
})

describe('MUX, display, clock', () => {
  it('2:1 MUX passes D0 when S=0 and D1 when S=1', () => {
    const b = preset('mux')
    const [d0, d1, sel] = b.parts.filter((p) => p.type === 'logic_in').map((p) => p.id)
    const y = b.parts.find((p) => p.type === 'logic_probe')!.id
    for (const s of [false, true]) {
      for (const a of [false, true]) {
        for (const c of [false, true]) {
          set(b, { [d0]: a, [d1]: c, [sel]: s })
          expect(out(b, y)).toBe(s ? c : a)
        }
      }
    }
  })

  it('7-segment decoder shows 0-F', () => {
    const expected = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'A', 'b', 'C', 'd', 'E', 'F']
    // Segment letters lit for each glyph (a..g).
    const glyph: Record<string, string> = {
      '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc',
      '8': 'abcdefg', '9': 'abcdfg', A: 'abcefg', b: 'cdefg', C: 'adef', d: 'bcdeg', E: 'adefg', F: 'aefg',
    }
    for (let n = 0; n < 16; n++) {
      const v = [0, 1, 2, 3].map((bit) => ((n >> bit) & 1 ? 5 : 0))
      const d = decodeSevenSegment(v)
      expect(d.value).toBe(n)
      const lit = 'abcdefg'.split('').filter((_, i) => (d.segments >> (6 - i)) & 1).join('')
      expect(lit, expected[n]).toBe(glyph[expected[n]])
    }
    expect(SEVEN_SEGMENT_MAP).toHaveLength(16)
  })

  it('7-segment preset shows 5 (inputs 1 and 4 high)', () => {
    const b = preset('seven-seg')
    const f = run(b, 0.1)
    const disp = reading(f, b.parts.find((p) => p.type === 'bcd7seg')!.id)
    expect(disp.digit).toBe(5)
    expect(disp.segments).toBe(SEVEN_SEGMENT_MAP[5])
  })

  it('a 2 Hz clock rises every 0.5 s', () => {
    const b = bench([mk('clock', 'clk', { x: 0, y: 0, frequency: 2 }), mk('wire', 'w', { x1: 40, y1: 0, x2: 100, y2: 0 })])
    const rises: number[] = []
    let last = true
    run(b, 3, 1 / 60, (f) => {
      const c = reading(f, 'clk').logic
      if (c && !last) rises.push(f.time)
      last = c
    })
    expect(rises.length).toBe(5)
    for (let k = 1; k < rises.length; k++) expect(Math.abs(rises[k] - rises[k - 1] - 0.5)).toBeLessThan(1 / 60 + 1e-9)
  })
})

describe('NE555 astable', () => {
  it('period matches the RC charge/discharge times (hand: 0.3584 s high + 0.3371 s low = 0.6954 s)', () => {
    // High: charge through R1+R2 = 11 kΩ from 1/3 to 2/3 of 5 V: 11k·47µ·ln2 = 0.3584 s.
    // Low: discharge through R2 + (R1 || 15 Ω) toward 5·15/1015 V: 10014.8·47µ·ln((3.333-0.0739)/(1.667-0.0739)) = 0.3371 s.
    // The datasheet approximation 0.693·(R1+2R2)·C = 0.684 s ignores the discharge-pin resistance.
    const b = preset('ne555-astable')
    const t555 = b.parts.find((p) => p.type === 'timer555')!.id
    const probe = b.parts.find((p) => p.type === 'logic_probe')!.id
    const rises: number[] = []
    const falls: number[] = []
    let last = false
    run(b, 6, 1 / 60, (f) => {
      expect(healthy(f)).toBe(true)
      const q = reading(f, t555).logic
      if (q && !last) rises.push(f.time)
      if (!q && last) falls.push(f.time)
      last = q
      expect(reading(f, probe).logic).toBe(q)
    })
    // Skip the first cycle (capacitor starts at 0 V).
    const periods = rises.slice(2).map((t, k) => t - rises[k + 1])
    const mean = periods.reduce((s, p) => s + p, 0) / periods.length
    expect(periods.length).toBeGreaterThanOrEqual(5)
    expect(Math.abs(mean - 0.6954) / 0.6954).toBeLessThan(0.01)
    const highs = falls.filter((t) => t > rises[1]).map((t) => t - rises.filter((r) => r < t).at(-1)!)
    const meanHigh = highs.reduce((s, p) => s + p, 0) / highs.length
    expect(Math.abs(meanHigh - 0.3584) / 0.3584).toBeLessThan(0.02)
  })

  it('a 10 nF capacitor on CTRL only filters the internal 2/3 VCC reference: same period', () => {
    const b = preset('ne555-astable')
    // CTRL is at (60,40): wire it to a capacitor down to the ground rail at y = 140.
    b.parts.push(mk('wire', 'wc', { x1: 60, y1: 40, x2: 100, y2: 40 }))
    b.parts.push(mk('capacitor', 'cc', { x1: 100, y1: 40, x2: 100, y2: 140, capacitance: 10e-9 }))
    b.parts.push(mk('ground', 'gc', { x1: 100, y1: 140 }))
    b.net = bench(b.parts).net
    const t555 = b.parts.find((p) => p.type === 'timer555')!.id
    const rises: number[] = []
    let last = false
    run(b, 6, 1 / 60, (f) => {
      const q = reading(f, t555).logic
      if (q && !last) rises.push(f.time)
      last = q
    })
    expect(reading(b.frame!, t555).v[4]).toBeCloseTo(10 / 3, 2)
    const periods = rises.slice(2).map((t, k) => t - rises[k + 1])
    expect(periods.length).toBeGreaterThanOrEqual(5)
    const mean = periods.reduce((s, p) => s + p, 0) / periods.length
    expect(Math.abs(mean - 0.6954) / 0.6954).toBeLessThan(0.02)
  })

  it('TRIG held below 1/3 VCC keeps the output high even with THRS above 2/3 VCC', () => {
    const b = bench([
      mk('vsource', 'v', { x1: -200, y1: -100, x2: -200, y2: 140, voltage: 5 }),
      mk('ground', 'g', { x1: -200, y1: 140 }),
      mk('timer555', 't', { x: 0, y: 0 }),
      mk('wire', 'top', { x1: -200, y1: -100, x2: 60, y2: -100 }),
      mk('wire', 'rst', { x1: -60, y1: -40, x2: -60, y2: -100 }),
      mk('wire', 'vcc', { x1: 60, y1: -40, x2: 60, y2: -100 }),
      mk('wire', 'thr', { x1: -60, y1: -20, x2: -100, y2: -20 }),
      mk('wire', 'thr2', { x1: -100, y1: -20, x2: -100, y2: -100 }),
      mk('wire', 'trg', { x1: -60, y1: 20, x2: -60, y2: 140 }),
      mk('wire', 'gnd', { x1: -200, y1: 140, x2: -60, y2: 140 }),
    ])
    let low = false
    run(b, 0.5, 1 / 60, (f) => {
      if (f.time > 0.05 && !reading(f, 't').logic) low = true
    })
    expect(low).toBe(false)
  })

  it('pulling RST low holds the output low', () => {
    const b = preset('ne555-astable')
    // Move the reset wire off VCC and onto ground.
    const t555 = b.parts.find((p) => p.type === 'timer555')!.id
    const rstWire = b.parts.find((p) => p.type === 'wire' && p.x1 === -60 && p.y1 === -40)!
    patch(b, rstWire.id, { x1: -60, y1: -40, x2: -60, y2: -60 })
    b.parts.push(mk('ground', 'g-rst', { x1: -60, y1: -60 }))
    b.net = bench(b.parts).net
    let high = false
    run(b, 2, 1 / 60, (f) => {
      if (reading(f, t555).logic) high = true
    })
    expect(high).toBe(false)
  })
})

describe('mixed signal', () => {
  it('a logic output drives an LED through 330 Ω: (5 - Vf)/(330 + 50) = 8.36 mA', () => {
    const b = bench([
      mk('logic_in', 'A', { x: -200, y: 0, logicState: true }),
      mk('resistor', 'r', { x1: -160, y1: 0, x2: -40, y2: 0, resistance: 330 }),
      mk('led', 'led', { x1: -40, y1: 0, x2: -40, y2: 100 }),
      mk('ground', 'g', { x1: -40, y1: 100 }),
    ])
    let f = run(b, 0.05)
    expect(healthy(f)).toBe(true)
    // Self-consistent: Vf = 2·Vt·ln(I/4e-18), I = (5 - Vf)/380 -> I = 8.359 mA.
    expect(reading(f, 'led').i).toBeCloseTo(8.359e-3, 4)
    expect(reading(f, 'A').pinI[0]).toBeCloseTo(-8.359e-3, 4)
    patch(b, 'A', { logicState: false })
    f = run(b, 0.05)
    expect(Math.abs(reading(f, 'led').i)).toBeLessThan(1e-9)
  })

  it('a gate input reads the voltage of an analog divider, with hysteresis between 2.2 and 2.8 V', () => {
    const board = (top: number) =>
      bench([
        mk('vsource', 'v', { x1: -200, y1: -100, x2: -200, y2: 100, voltage: 5 }),
        mk('resistor', 'r1', { x1: -200, y1: -100, x2: -100, y2: 0, resistance: top }),
        mk('resistor', 'r2', { x1: -100, y1: 0, x2: -200, y2: 100, resistance: 1000 }),
        mk('wire', 'w', { x1: -100, y1: 0, x2: -60, y2: 0 }),
        mk('buffer', 'G', { x: 0, y: 0 }),
        mk('wire', 'wy', { x1: 60, y1: 0, x2: 120, y2: 0 }),
        mk('logic_probe', 'Y', { x: 160, y: 0 }),
        mk('ground', 'g', { x1: -200, y1: 100 }),
      ])
    const b = board(500) // 3.33 V -> 1
    run(b, 0.05)
    expect(out(b)).toBe(true)
    patch(b, 'r1', { resistance: 1000 }) // 2.5 V: inside the band, keeps 1
    run(b, 0.05)
    expect(out(b)).toBe(true)
    patch(b, 'r1', { resistance: 2000 }) // 1.67 V -> 0
    run(b, 0.05)
    expect(out(b)).toBe(false)
    patch(b, 'r1', { resistance: 1000 }) // 2.5 V again: keeps 0
    run(b, 0.05)
    expect(out(b)).toBe(false)
  })
})
