import { afterEach, describe, expect, it, vi } from 'vitest'
import { circuit } from '../../engines'
import { parseParts, rotatePart, translatePart } from './geometry'
import { CircuitRuntime } from './runtime'

const mk = (type: circuit.PartType, init: circuit.PartInit) => circuit.makePart(type, init)
const loop = () => [
  mk('vsource', { id: 'v', x1: 0, y1: -60, x2: 0, y2: 60, voltage: 10 }),
  mk('resistor', { id: 'r', x1: 0, y1: -60, x2: 0, y2: 60, resistance: 1000 }),
]

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('CircuitRuntime', () => {
  it('throttles readout notifications but always delivers the last step', () => {
    vi.useFakeTimers()
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const rt = new CircuitRuntime({ scope: true })
    rt.setParts(loop())
    const seen: number[] = []
    rt.subscribe(() => seen.push(rt.scope.length))

    seen.length = 0
    now += 10
    rt.step(1 / 60, 1)
    now += 10
    rt.step(1 / 60, 1)
    // Both steps fell inside the throttle window: nothing yet.
    expect(seen).toEqual([])
    now += 200
    vi.advanceTimersByTime(200)
    expect(seen).toEqual([2])
  })

  it('cuts a long frame to 50 ms and scales by the speed', () => {
    const rt = new CircuitRuntime()
    rt.setParts(loop())
    rt.step(2, 1)
    expect(rt.state.time).toBeCloseTo(0.05, 9)
    rt.step(0.01, 3)
    expect(rt.state.time).toBeCloseTo(0.08, 9)
  })

  it('restart forgets the probe and the truth table; reset keeps the probe', () => {
    const rt = new CircuitRuntime({ scope: true })
    rt.setParts(loop())
    rt.probe('v')
    rt.step(1 / 60, 1)
    rt.reset()
    expect(rt.probeId).toBe('v')
    expect(rt.scope.length).toBe(0)
    expect(rt.state.time).toBe(0)
    rt.generateTruthTable()
    rt.restart()
    expect(rt.probeId).toBeNull()
    expect(rt.table).toBeNull()
  })

  it('moves the scope to a newly probed part and starts its trace fresh', () => {
    const rt = new CircuitRuntime({ scope: true })
    rt.setParts(loop())
    rt.step(1 / 60, 1)
    rt.step(1 / 60, 1)
    expect(rt.scopeTarget()?.id).toBe('r')
    rt.probe('v')
    rt.step(1 / 60, 1)
    expect(rt.scope.length).toBe(1)
    expect(rt.scope.toArray()[0].v).toBeCloseTo(10, 3)
  })
})

describe('part geometry', () => {
  it('turns a two-terminal part about its grid-snapped midpoint', () => {
    const r = mk('resistor', { x1: 0, y1: 0, x2: 80, y2: 0 })
    expect(rotatePart(r)).toMatchObject({ x1: 40, y1: -40, x2: 40, y2: 40 })
    const odd = mk('resistor', { x1: 0, y1: 0, x2: 60, y2: 0 })
    const turned = rotatePart(odd)
    for (const v of [turned.x1, turned.y1, turned.x2, turned.y2]) expect(Math.abs(v % 20)).toBe(0)
  })

  it('leaves wires and ground alone on rotate and moves ground by its point', () => {
    const w = mk('wire', { x1: 0, y1: 0, x2: 40, y2: 0 })
    expect(rotatePart(w)).toBe(w)
    expect(translatePart(mk('ground', { x1: 20, y1: 40 }), 20, -20)).toMatchObject({ x1: 40, y1: 20 })
  })

  it('rejects a file with an unknown part type', () => {
    expect(parseParts([{ type: 'resistor' }, { type: 'flux-capacitor' }])).toBeNull()
    expect(parseParts({})).toBeNull()
    expect(parseParts([{ type: 'led', ledColor: 'red', id: 'a' }])).toMatchObject([{ id: 'a', type: 'led' }])
  })
})
