// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { Board } from './board'
import { baseNetOf, stripOf } from './breadboard'
import { buildTopology, type CircuitSpec } from './circuit'
import type { PartSpec } from './parts'

const noInputs = { pressed: new Map<string, boolean>(), potValue: new Map<string, number>() }

describe('breadboard connectivity', () => {
  it('joins the five holes of a column half, and nothing across the trench', () => {
    expect(stripOf(7, 'a')).toBe(stripOf(7, 'e'))
    expect(stripOf(7, 'f')).toBe(stripOf(7, 'j'))
    expect(stripOf(7, 'e')).not.toBe(stripOf(7, 'f'))
    expect(stripOf(7, 'a')).not.toBe(stripOf(8, 'a'))
  })

  it('runs each power rail the whole length of the board', () => {
    expect(stripOf(1, 'top-')).toBe(stripOf(24, 'top-'))
    expect(stripOf(1, 'top-')).not.toBe(stripOf(1, 'top+'))
    expect(stripOf(1, 'bot+')).not.toBe(stripOf(1, 'top+'))
  })

  it('rejects holes that are not on the board', () => {
    expect(baseNetOf('bb:25:a')).toBeNull()
    expect(baseNetOf('bb:3:k')).toBeNull()
    expect(baseNetOf('ard:D14')).toBeNull()
    expect(baseNetOf('ard:A5')).toBe('ard:A5')
  })

  it('merges all three Arduino GND pins into ground and reports overlapping leads', () => {
    const topo = buildTopology(
      {
        parts: [
          { id: 'r1', type: 'resistor', col: 3, row: 'c' },
          { id: 'r2', type: 'resistor', col: 6, row: 'c' },
        ],
        wires: [{ id: 'w', from: 'ard:D3', to: 'bb:9:x' }],
      },
      noInputs,
    )
    expect(topo.pinNode.GND1).toBe(0)
    expect(topo.pinNode.GND2).toBe(0)
    expect(topo.pinNode.GND3).toBe(0)
    expect(topo.issues.map((i) => i.kind).sort()).toEqual(['hole-conflict', 'invalid-ref'])
  })
})

/** D13 → [optional resistor] → LED → GND rail, like the Blink preset. */
function ledCircuit(withResistor: boolean): CircuitSpec {
  const parts: PartSpec[] = [{ id: 'led', type: 'led_red', col: 10, row: 'd' }]
  if (withResistor) parts.push({ id: 'r', type: 'resistor', col: 7, row: 'c' })
  return {
    parts,
    wires: [
      { from: 'ard:GND1', to: 'bb:2:top-' },
      { from: 'ard:D13', to: withResistor ? 'bb:7:a' : 'bb:10:a' },
      { from: 'bb:11:a', to: 'bb:11:top-' },
    ],
  }
}

function withOhms(spec: CircuitSpec, ohms: number): CircuitSpec {
  return { ...spec, parts: spec.parts.map((p) => (p.type === 'resistor' ? { ...p, ohms } : p)) }
}

function boardWithHighPin(spec: CircuitSpec, pin = 13): Board {
  const b = new Board(spec)
  b.pinMode(0, pin, 1)
  b.digitalWrite(0, pin, true)
  return b
}

describe('electrical solve', () => {
  it('limits LED current through the 220 Ω resistor (about 12 mA)', () => {
    const s = boardWithHighPin(ledCircuit(true)).snapshot(0)
    expect(s.parts.led.led!.currentMa).toBeGreaterThan(11)
    expect(s.parts.led.led!.currentMa).toBeLessThan(14)
    expect(s.diagnostics).toEqual([])
  })

  it('flags an LED wired straight to a pin with no resistor', () => {
    const s = boardWithHighPin(ledCircuit(false)).snapshot(0)
    expect(s.parts.led.led!.currentMa).toBeGreaterThan(30)
    expect(s.diagnostics.map((d) => d.kind)).toContain('led-overcurrent')
    expect(s.diagnostics.find((d) => d.kind === 'led-overcurrent')!.partId).toBe('led')
  })

  it('a resistor is not a wire: LED current follows Ohm’s law through it', () => {
    // (5 V - 1.8 V red Vf) / (25 Ω pin driver + 220 Ω + 15 Ω LED series) = 12.3 mA
    const ma = (r: number) => boardWithHighPin(withOhms(ledCircuit(true), r)).snapshot(0).parts.led.led!.currentMa
    expect(ma(220)).toBeCloseTo(3.2 / 260 * 1000, 1)
    expect(ma(1000)).toBeCloseTo(3.2 / 1040 * 1000, 1)
  })

  it('a reversed LED stays dark', () => {
    const spec = ledCircuit(true)
    spec.wires[1] = { from: 'ard:D13', to: 'bb:11:a' }
    spec.wires[2] = { from: 'bb:7:a', to: 'bb:7:top-' }
    const s = boardWithHighPin(spec).snapshot(0)
    expect(s.parts.led.led!.brightness).toBe(0)
  })

  it('a wire from 5V to GND is a short: the board loses power until it is removed', () => {
    const spec: CircuitSpec = { parts: [], wires: [{ from: 'ard:5V', to: 'ard:GND2' }] }
    const b = new Board(spec)
    const s = b.snapshot(0)
    expect(s.powered).toBe(false)
    expect(s.boardLeds.power).toBe(false)
    expect(s.diagnostics.map((d) => d.kind)).toContain('short')
    b.setCircuit({ parts: [], wires: [] }, 1000)
    expect(b.snapshot(1000).powered).toBe(true)
  })

  it('a HIGH output pin wired to GND is flagged as overcurrent', () => {
    const s = boardWithHighPin({ parts: [], wires: [{ from: 'ard:D7', to: 'ard:GND1' }] }, 7).snapshot(0)
    expect(s.powered).toBe(true)
    expect(s.diagnostics.map((d) => [d.kind, d.pin])).toContainEqual(['pin-overcurrent', 'D7'])
  })

  it('a potentiometer divides the supply and analogRead follows it', () => {
    const spec: CircuitSpec = {
      parts: [{ id: 'pot', type: 'pot', col: 4, row: 'g', potValue: 256 }],
      wires: [
        { from: 'ard:5V', to: 'bb:4:j' },
        { from: 'ard:GND2', to: 'bb:6:j' },
        { from: 'bb:5:j', to: 'ard:A2' },
      ],
    }
    const b = new Board(spec)
    expect(b.analogRead(0, 2)).toBe(256)
    b.setPot('pot', 1000, 0)
    expect(b.analogRead(0, 2)).toBe(1000)
  })

  it('PWM dims an LED in proportion to the duty cycle', () => {
    const b = new Board(ledCircuit(true))
    const spec = ledCircuit(true)
    spec.wires[1] = { from: 'ard:D9', to: 'bb:7:a' }
    b.setCircuit(spec, 0)
    b.analogWrite(0, 9, 255)
    const full = b.snapshot(0).parts.led.led!.brightness
    b.analogWrite(0, 9, 64)
    const quarter = b.snapshot(0).parts.led.led!.brightness
    expect(quarter / full).toBeCloseTo(64 / 255, 2)
  })
})
