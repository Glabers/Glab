import { describe, expect, it } from 'vitest'
import { partCenter, partPins, pointKey, rotatePoint, snapToGrid } from './geometry.ts'
import { buildWireSegments, compileCircuit } from './netlist.ts'
import { makePart, normalizePart } from './parts.ts'
import { mk } from './testUtils.ts'

describe('geometry', () => {
  it('snaps to the 20-unit grid', () => {
    expect(snapToGrid(29)).toBe(20)
    expect(snapToGrid(31)).toBe(40)
    expect(snapToGrid(-11)).toBe(-20)
  })

  it('rotates pins by quarter turns', () => {
    expect(rotatePoint(20, -40, 90)).toEqual({ x: 40, y: 20 })
    expect(rotatePoint(20, -40, 180)).toEqual({ x: -20, y: 40 })
    expect(rotatePoint(20, -40, 270)).toEqual({ x: -40, y: -20 })
    expect(rotatePoint(20, -40, -90)).toEqual({ x: -40, y: -20 })
    const q = makePart('npn', { x: 100, y: 100, rot: 90 })
    expect(partPins(q).map((p) => [p.label, p.x, p.y])).toEqual([
      ['B', 100, 60],
      ['C', 140, 120],
      ['E', 60, 120],
    ])
  })

  it('places two-terminal parts by their end points and ground by its one point', () => {
    const r = makePart('resistor', { x1: 0, y1: 0, x2: 100, y2: 0 })
    expect(partPins(r).map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [100, 0],
    ])
    expect(partCenter(r)).toEqual({ x: 50, y: 0 })
    expect(partPins(makePart('ground', { x1: 20, y1: 40 }))).toHaveLength(1)
  })

  it('gives the NE555 its 8 pins in package order', () => {
    expect(partPins(makePart('timer555')).map((p) => p.label)).toEqual(['GND', 'TRIG', 'OUT', 'RST', 'CTRL', 'THRS', 'DIS', 'VCC'])
  })

  it('pointKey rounds so near-identical coordinates connect', () => {
    expect(pointKey(19.6, -0.4)).toBe(pointKey(20, 0))
  })
})

describe('parts', () => {
  it('uses the prototype defaults', () => {
    expect(makePart('resistor').resistance).toBe(1000)
    expect(makePart('pot').resistance).toBe(10000)
    expect(makePart('lamp').resistance).toBe(50)
    expect(makePart('capacitor').capacitance).toBe(10e-6)
    expect(makePart('inductor').inductance).toBe(50e-3)
    expect(makePart('vsource').voltage).toBe(5)
    expect(makePart('acsource').frequency).toBe(50)
    expect(makePart('clock').frequency).toBe(1.5)
    expect(makePart('isource').currentSrc).toBe(0.01)
    expect(makePart('zener').vz).toBe(5.1)
    expect(makePart('npn').beta).toBe(100)
    expect(makePart('nmos').vth).toBe(1.5)
    expect(makePart('nmos').kp).toBe(0.08)
    expect(makePart('opamp').vrail).toBe(12)
    expect(makePart('led').ledColor).toBe('red')
  })

  it('normalizePart drops unknown types and repairs bad fields from saved data', () => {
    expect(normalizePart({ type: 'flux-capacitor' })).toBeNull()
    expect(normalizePart(null)).toBeNull()
    const p = normalizePart({ type: 'resistor', id: 'r9', resistance: 'x', rot: 450, ledColor: 'purple', closed: 1 })!
    expect(p.id).toBe('r9')
    expect(p.resistance).toBe(1000)
    expect(p.rot).toBe(90)
    expect(p.ledColor).toBe('red')
    expect(p.closed).toBe(false)
  })
})

describe('netlist', () => {
  it('splits a wire where another wire ends on it (T-junction) and puts a dot there', () => {
    const parts = [
      mk('wire', 'main', { x1: 0, y1: 0, x2: 200, y2: 0 }),
      mk('wire', 'branch', { x1: 100, y1: 0, x2: 100, y2: 100 }),
    ]
    const { segments, junctions } = buildWireSegments(parts)
    expect(segments.filter((s) => s.wireId === 'main').map((s) => [s.x1, s.x2])).toEqual([
      [0, 100],
      [100, 200],
    ])
    expect(junctions).toEqual([{ x: 100, y: 0 }])
    const net = compileCircuit(parts)
    expect(net.nodeOfKey.get('0,0')).toBe(net.nodeOfKey.get('100,100'))
  })

  it('crossing wires without a shared end point do not connect', () => {
    const net = compileCircuit([
      mk('wire', 'h', { x1: 0, y1: 0, x2: 200, y2: 0 }),
      mk('wire', 'v', { x1: 100, y1: -100, x2: 100, y2: 100 }),
    ])
    expect(net.nodeOfKey.get('0,0')).not.toBe(net.nodeOfKey.get('100,-100'))
    expect(net.junctions).toEqual([])
  })

  it('a corner of two wires is not a junction; a pin on a wire joins it', () => {
    const parts = [
      mk('wire', 'a', { x1: 0, y1: 0, x2: 100, y2: 0 }),
      mk('wire', 'b', { x1: 100, y1: 0, x2: 100, y2: 100 }),
      mk('resistor', 'r', { x1: 50, y1: 0, x2: 50, y2: -100 }),
    ]
    const net = compileCircuit(parts)
    expect(net.junctions).toEqual([{ x: 50, y: 0 }])
    expect(net.pinNodes[2][0]).toBe(net.nodeOfKey.get('100,100'))
  })

  it('coincident pins share a node without a wire', () => {
    const net = compileCircuit([
      mk('resistor', 'r1', { x1: 0, y1: 0, x2: 100, y2: 0 }),
      mk('resistor', 'r2', { x1: 100, y1: 0, x2: 200, y2: 0 }),
    ])
    expect(net.pinNodes[0][1]).toBe(net.pinNodes[1][0])
    expect(net.pinAttached[0]).toEqual([false, true])
  })

  it('closed switches and the selected SPDT throw join nodes; open ones do not', () => {
    const sw = (closed: boolean) =>
      compileCircuit([mk('switch', 's', { x1: 0, y1: 0, x2: 100, y2: 0, closed })]).pinNodes[0]
    expect(sw(true)[0]).toBe(sw(true)[1])
    expect(sw(false)[0]).not.toBe(sw(false)[1])
    for (const pos of [0, 1] as const) {
      const n = compileCircuit([mk('spdt', 'p', { x: 0, y: 0, switchPos: pos })]).pinNodes[0]
      expect(n[0]).toBe(n[1 + pos])
      expect(n[0]).not.toBe(n[2 - pos])
    }
  })

  it('reference: ground parts; else a source minus terminal; else none', () => {
    const withGnd = compileCircuit([mk('resistor', 'r', { x1: 0, y1: 0, x2: 100, y2: 0 }), mk('ground', 'g', { x1: 100, y1: 0 })])
    expect(withGnd.grounded).toBe(true)
    expect(withGnd.pinNodes[0][1]).toBe(-1)
    const withSrc = compileCircuit([mk('vsource', 'v', { x1: 0, y1: 0, x2: 0, y2: 100 })])
    expect(withSrc.grounded).toBe(false)
    expect(withSrc.pinNodes[0]).toEqual(Int32Array.from([0, -1]))
    const neither = compileCircuit([mk('logic_in', 'a', { x: 0, y: 0 })])
    expect([...neither.pinNodes[0]]).toEqual([0])
  })

  it('adds a branch row for each voltage source and inductor', () => {
    const net = compileCircuit([
      mk('vsource', 'v', { x1: 0, y1: 0, x2: 0, y2: 100 }),
      mk('inductor', 'l', { x1: 0, y1: 0, x2: 100, y2: 0 }),
      mk('resistor', 'r', { x1: 100, y1: 0, x2: 0, y2: 100 }),
    ])
    expect(net.nodeCount).toBe(2)
    expect([...net.branchOf]).toEqual([2, 3, -1])
    expect(net.size).toBe(4)
  })

  it('limits the sub-step for AC sources, clocks and the 555', () => {
    expect(compileCircuit([mk('resistor', 'r')]).maxSubStep).toBeCloseTo(0.025 / 3, 12)
    expect(compileCircuit([mk('diode', 'd')]).maxSubStep).toBeCloseTo(0.025 / 4, 12)
    expect(compileCircuit([mk('acsource', 'a', { frequency: 100 })]).maxSubStep).toBeCloseTo(1 / 5000, 12)
    expect(compileCircuit([mk('timer555', 't')]).maxSubStep).toBe(1e-3)
  })
})
