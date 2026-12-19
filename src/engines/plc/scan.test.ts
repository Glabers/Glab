// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { resetMemory, scan, statusSnapshot, toggleInput } from './scan.ts'
import { Runner, rung } from './testUtils.ts'
import type { Program } from './program.ts'

const prog = (...rungs: Program['rungs']): Program => ({ rungs })
const fresh = () => resetMemory('motor')

describe('seal-in start/stop', () => {
  const program = prog(
    rung(
      [
        { type: 'NO', tag: 'I0.0' },
        { type: 'NC', tag: 'I0.1' },
      ],
      { type: 'COIL', tag: 'Q0.0', pt: 2, pv: 5 },
      [{ fromCol: 0, toCol: 0, cells: [{ type: 'NO', tag: 'Q0.0' }] }],
    ),
  )

  it('latches on start, holds after release, drops on stop and stays off', () => {
    const r = new Runner(program, fresh())
    r.step()
    expect(r.tags['Q0.0']).toBe(false)
    r.set('I0.0', true)
    r.step()
    expect(r.tags['Q0.0']).toBe(true)
    r.set('I0.0', false)
    r.run(5)
    expect(r.tags['Q0.0']).toBe(true)
    r.set('I0.1', true)
    r.step()
    expect(r.tags['Q0.0']).toBe(false)
    r.set('I0.1', false)
    r.run(5)
    expect(r.tags['Q0.0']).toBe(false)
  })

  it('reports power through the branch while sealed in', () => {
    const r = new Runner(program, fresh())
    r.set('I0.0', true)
    r.step()
    r.set('I0.0', false)
    r.step()
    const p = r.power[0]
    expect(p.colIn).toEqual([true, true, true, true])
    expect(p.branches[0]).toEqual({ in: true, cells: [true], out: true })
    expect(p.colOut).toEqual([true, true, true, true])
    expect(p.out).toBe(true)
  })

  it('reports where power stops', () => {
    const r = new Runner(program, fresh())
    r.set('I0.0', true)
    r.set('I0.1', true)
    r.step()
    const p = r.power[0]
    expect(p.colIn).toEqual([true, true, false, false])
    expect(p.colOut).toEqual([true, false, false, false])
    expect(p.branches[0]).toEqual({ in: true, cells: [false], out: false })
    expect(p.out).toBe(false)
  })
})

describe('edge contacts', () => {
  const program = prog(
    rung([{ type: 'P', tag: 'I0.0' }], { type: 'COIL', tag: 'Q0.0', pt: 2, pv: 5 }),
    rung([{ type: 'N', tag: 'I0.0' }], { type: 'COIL', tag: 'Q0.1', pt: 2, pv: 5 }),
  )

  it('P is true for exactly one scan after the input rises', () => {
    const r = new Runner(program, fresh())
    r.run(3)
    r.set('I0.0', true)
    const seen: boolean[] = []
    for (let i = 0; i < 5; i++) seen.push(r.step().tags['Q0.0'])
    expect(seen).toEqual([true, false, false, false, false])
  })

  it('N is true for exactly one scan after the input falls', () => {
    const r = new Runner(program, fresh())
    r.set('I0.0', true)
    r.run(3)
    expect(r.tags['Q0.1']).toBe(false)
    r.set('I0.0', false)
    const seen: boolean[] = []
    for (let i = 0; i < 5; i++) seen.push(r.step().tags['Q0.1'])
    expect(seen).toEqual([true, false, false, false, false])
  })

  it('a P contact on a branch is reported live on its firing scan', () => {
    const r = new Runner(
      prog(
        rung([{ type: 'NO', tag: 'I0.1' }], { type: 'COIL', tag: 'Q0.0', pt: 2, pv: 5 }, [
          { fromCol: 0, toCol: 0, cells: [{ type: 'P', tag: 'I0.0' }] },
        ]),
      ),
      fresh(),
    )
    r.step()
    r.set('I0.0', true)
    r.step()
    expect(r.power[0].branches[0].out).toBe(true)
    r.step()
    expect(r.power[0].branches[0].out).toBe(false)
  })
})

describe('coils', () => {
  it('NCOIL writes the inverse of rung power', () => {
    const r = new Runner(prog(rung([{ type: 'NO', tag: 'I0.0' }], { type: 'NCOIL', tag: 'Q0.0', pt: 2, pv: 5 })), fresh())
    r.step()
    expect(r.tags['Q0.0']).toBe(true)
    r.set('I0.0', true)
    r.step()
    expect(r.tags['Q0.0']).toBe(false)
  })

  it('SET latches and RESET clears', () => {
    const r = new Runner(
      prog(
        rung([{ type: 'NO', tag: 'I0.0' }], { type: 'SET', tag: 'M0.0', pt: 2, pv: 5 }),
        rung([{ type: 'NO', tag: 'I0.1' }], { type: 'RESET', tag: 'M0.0', pt: 2, pv: 5 }),
      ),
      fresh(),
    )
    r.set('I0.0', true)
    r.step()
    r.set('I0.0', false)
    r.run(3)
    expect(r.tags['M0.0']).toBe(true)
    r.set('I0.1', true)
    r.step()
    expect(r.tags['M0.0']).toBe(false)
  })

  it('a rung sees bits written by earlier rungs in the same scan', () => {
    const r = new Runner(
      prog(
        rung([{ type: 'NO', tag: 'I0.0' }], { type: 'COIL', tag: 'M0.1', pt: 2, pv: 5 }),
        rung([{ type: 'NO', tag: 'M0.1' }], { type: 'COIL', tag: 'Q0.0', pt: 2, pv: 5 }),
      ),
      fresh(),
    )
    r.set('I0.0', true)
    r.step()
    expect(r.tags['Q0.0']).toBe(true)
  })
})

describe('TON', () => {
  const program = prog(rung([{ type: 'NO', tag: 'I0.0' }], { type: 'TON', tag: 'T0', pt: 1, pv: 5 }))

  it('turns on after PT of continuous power and resets when power drops', () => {
    const r = new Runner(program, fresh())
    r.set('I0.0', true)
    r.run(3, 0.25)
    expect(r.state.timers.T0.et).toBe(0.75)
    expect(r.tags.T0).toBe(false)
    r.step(0.25)
    expect(r.state.timers.T0).toEqual({ et: 1, pt: 1, q: true })
    expect(r.tags.T0).toBe(true)
    r.run(4, 0.25)
    expect(r.state.timers.T0.et).toBe(1)
    r.set('I0.0', false)
    r.step(0.25)
    expect(r.state.timers.T0).toEqual({ et: 0, pt: 1, q: false })
    expect(r.tags.T0).toBe(false)
  })

  it('restarts timing from zero after an interruption', () => {
    const r = new Runner(program, fresh())
    r.set('I0.0', true)
    r.run(3, 0.25)
    r.set('I0.0', false)
    r.step(0.25)
    r.set('I0.0', true)
    r.run(3, 0.25)
    expect(r.tags.T0).toBe(false)
    r.step(0.25)
    expect(r.tags.T0).toBe(true)
  })

  it('RESET on a timer clears its elapsed time', () => {
    const r = new Runner(
      prog(
        rung([{ type: 'NO', tag: 'I0.1' }], { type: 'RESET', tag: 'T0', pt: 1, pv: 5 }),
        ...program.rungs,
      ),
      fresh(),
    )
    r.set('I0.0', true)
    r.run(3, 0.25)
    r.set('I0.1', true)
    r.step(0.25)
    expect(r.state.timers.T0.et).toBe(0.25)
  })
})

describe('TOF', () => {
  const program = prog(rung([{ type: 'NO', tag: 'I0.0' }], { type: 'TOF', tag: 'T1', pt: 1, pv: 5 }))

  it('stays off with no power after reset', () => {
    const r = new Runner(program, fresh())
    r.run(10, 0.25)
    expect(r.tags.T1).toBe(false)
  })

  it('is on immediately with power and holds for PT after power drops', () => {
    const r = new Runner(program, fresh())
    r.set('I0.0', true)
    r.step(0.25)
    expect(r.tags.T1).toBe(true)
    r.set('I0.0', false)
    r.run(3, 0.25)
    expect(r.tags.T1).toBe(true)
    expect(r.state.timers.T1.et).toBe(0.75)
    r.step(0.25)
    expect(r.tags.T1).toBe(false)
  })

  it('power returning during the off-delay restarts it', () => {
    const r = new Runner(program, fresh())
    r.set('I0.0', true)
    r.step(0.25)
    r.set('I0.0', false)
    r.run(3, 0.25)
    r.set('I0.0', true)
    r.step(0.25)
    expect(r.state.timers.T1.et).toBe(0)
    r.set('I0.0', false)
    r.run(3, 0.25)
    expect(r.tags.T1).toBe(true)
  })
})

describe('CTU', () => {
  const program = prog(
    rung([{ type: 'NO', tag: 'I0.0' }], { type: 'CTU', tag: 'C0', pt: 2, pv: 3 }),
    rung([{ type: 'NO', tag: 'I0.1' }], { type: 'RESET', tag: 'C0', pt: 2, pv: 3 }),
  )
  const pulse = (r: Runner, held = 3) => {
    r.set('I0.0', true)
    r.run(held)
    r.set('I0.0', false)
    r.run(2)
  }

  it('counts rising edges of rung power, not scans while held', () => {
    const r = new Runner(program, fresh())
    pulse(r, 5)
    expect(r.state.counters.C0.cv).toBe(1)
    pulse(r)
    expect(r.state.counters.C0.cv).toBe(2)
    expect(r.tags.C0).toBe(false)
  })

  it('sets its done bit at PV and keeps counting past it', () => {
    const r = new Runner(program, fresh())
    pulse(r)
    pulse(r)
    pulse(r)
    expect(r.state.counters.C0).toMatchObject({ cv: 3, pv: 3, q: true })
    expect(r.tags.C0).toBe(true)
    pulse(r)
    expect(r.state.counters.C0.cv).toBe(4)
  })

  it('RESET clears the count and done bit', () => {
    const r = new Runner(program, fresh())
    pulse(r)
    pulse(r)
    pulse(r)
    r.set('I0.1', true)
    r.step()
    expect(r.state.counters.C0).toMatchObject({ cv: 0, q: false })
    expect(r.tags.C0).toBe(false)
    r.set('I0.1', false)
    pulse(r)
    expect(r.state.counters.C0.cv).toBe(1)
  })
})

describe('memory and status', () => {
  it('reset clears everything and starts tank/conveyor in auto', () => {
    expect(resetMemory('motor').tags['I0.2']).toBe(false)
    expect(resetMemory('tank').tags['I0.2']).toBe(true)
    expect(resetMemory('conveyor').tags['I0.2']).toBe(true)
    const s = resetMemory('traffic')
    expect(s.scanCount).toBe(0)
    expect(Object.values(s.tags).every((v) => v === false)).toBe(true)
    expect(s.plant).toEqual({ tankLevel: 25, motorAngle: 0, boxPos: 0 })
  })

  it('counts scans and does not mutate the input state', () => {
    const s0 = toggleInput(fresh(), 'I0.0')
    const before = structuredClone(s0)
    const r = scan(s0, prog(rung([{ type: 'NO', tag: 'I0.0' }], { type: 'COIL', tag: 'Q0.0', pt: 2, pv: 5 })), 0.05, {
      plantMode: 'motor',
      autoSensors: false,
    })
    expect(r.state.scanCount).toBe(1)
    expect(r.state.tags['Q0.0']).toBe(true)
    expect(s0).toEqual(before)
  })

  it('status lists all timers, all counters and every M bit', () => {
    const r = new Runner(
      prog(
        rung([{ type: 'NO', tag: 'I0.0' }], { type: 'CTU', tag: 'C3', pt: 2, pv: 1 }),
        rung([{ type: 'NO', tag: 'I0.0' }], { type: 'COIL', tag: 'M0.3', pt: 2, pv: 5 }),
      ),
      fresh(),
    )
    r.set('I0.0', true)
    r.step()
    const st = statusSnapshot(r.state)
    expect(st.timers.map((t) => t.tag)).toEqual(['T0', 'T1', 'T2', 'T3'])
    expect(st.counters.map((c) => c.tag)).toEqual(['C0', 'C1', 'C2', 'C3'])
    expect(st.counters[3]).toMatchObject({ cv: 1, q: true })
    expect(st.memory).toEqual([
      { tag: 'M0.0', on: false },
      { tag: 'M0.1', on: false },
      { tag: 'M0.2', on: false },
      { tag: 'M0.3', on: true },
    ])
  })
})
