// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PRESETS, presetLabels, presetProgram, type Preset } from './presets.ts'
import { resetMemory } from './scan.ts'
import { validContactTags, validOutputTags } from './program.ts'
import { Runner } from './testUtils.ts'

/** A duration measured in 50 ms scans, within one scan of the expected seconds. */
const expectDuration = (scans: number, seconds: number) =>
  expect(Math.abs(scans * 0.05 - seconds)).toBeLessThanOrEqual(0.05 + 1e-9)
const byId =(id: string) => PRESETS.find((p) => p.id === id) as Preset
const runner = (id: string, autoSensors = true) => {
  const p = byId(id)
  return new Runner(presetProgram(p, 'en'), resetMemory(p.plantMode), p.plantMode, autoSensors)
}

describe('preset data', () => {
  it('has the 5 presets in order with both languages', () => {
    expect(PRESETS.map((p) => p.plantMode)).toEqual(['motor', 'tank', 'traffic', 'conveyor', 'stardelta'])
    for (const p of PRESETS) {
      expect(p.name.he && p.name.en && p.theory.he && p.theory.en).toBeTruthy()
      for (const r of p.rungs) expect(r.comment.he && r.comment.en).toBeTruthy()
      for (const l of Object.values(p.labels)) expect(l.he && l.en).toBeTruthy()
    }
  })

  it('every address in every preset is valid for its instruction', () => {
    for (const p of PRESETS) {
      for (const r of p.rungs) {
        expect(validOutputTags(r.out.type)).toContain(r.out.tag)
        for (const c of [...r.cols, ...r.branches.flatMap((b) => b.cells)]) {
          if (c.type !== 'EMPTY') expect(validContactTags(c.type)).toContain(c.tag)
        }
      }
    }
  })

  it('gives independent copies and localized labels', () => {
    const a = presetProgram(PRESETS[0], 'he')
    a.rungs[0].cols[0].tag = 'I0.7'
    expect(PRESETS[0].rungs[0].cols[0].tag).toBe('I0.0')
    expect(presetProgram(PRESETS[0], 'he').rungs[0].comment).toBe(PRESETS[0].rungs[0].comment.he)
    expect(presetLabels(PRESETS[0], 'en')['I0.1']).toBe('Stop')
  })
})

describe('1. motor seal-in', () => {
  it('starts, holds, stops; overload trips the motor and lights the fault lamp', () => {
    const r = runner('motor-seal-in')
    r.set('I0.0', true)
    r.step()
    r.set('I0.0', false)
    r.run(20)
    expect(r.tags['Q0.0']).toBe(true)
    // The plant moves on the previous scan's outputs, so the start scan itself does not turn the shaft.
    expect(r.state.plant.motorAngle).toBeCloseTo(20 * 0.05 * 7.5)
    r.set('I0.1', true)
    r.step()
    r.set('I0.1', false)
    r.run(3)
    expect(r.tags['Q0.0']).toBe(false)
    const angle = r.state.plant.motorAngle
    r.run(5)
    expect(r.state.plant.motorAngle).toBe(angle)

    r.set('I0.0', true)
    r.step()
    r.set('I0.0', false)
    r.set('I0.2', true)
    r.step()
    expect(r.tags['Q0.0']).toBe(false)
    expect(r.tags['Q0.1']).toBe(true)
  })
})

describe('2. tank level', () => {
  it('cycles between the low and high sensors in auto', () => {
    const r = runner('tank-level')
    const levels: number[] = []
    let fullLampAtHigh = true
    for (let i = 0; i < 400; i++) {
      r.step()
      levels.push(r.state.plant.tankLevel)
      if (r.tags['Q0.1'] !== r.state.plant.tankLevel >= 90) fullLampAtHigh = false
    }
    expect(Math.max(...levels)).toBeGreaterThanOrEqual(90)
    expect(Math.max(...levels)).toBeLessThan(93)
    expect(Math.min(...levels)).toBeGreaterThan(20)
    expect(Math.min(...levels)).toBeLessThanOrEqual(22)
    expect(fullLampAtHigh).toBe(true)
    let peaks = 0
    for (let i = 1; i < levels.length - 1; i++) if (levels[i] > levels[i - 1] && levels[i] > levels[i + 1]) peaks++
    expect(peaks).toBeGreaterThanOrEqual(2)
  })

  it('turning auto off stops the filling', () => {
    const r = runner('tank-level')
    r.run(20)
    expect(r.tags['Q0.0']).toBe(true)
    r.set('I0.2', false)
    r.step()
    expect(r.tags['Q0.0']).toBe(false)
    const lvl = r.state.plant.tankLevel
    r.run(10)
    expect(r.state.plant.tankLevel).toBeLessThan(lvl)
  })

  it('without auto sensors the level sensors are left to the user', () => {
    const r = runner('tank-level', false)
    r.step()
    expect(r.tags['Q0.0']).toBe(true)
    r.run(200)
    expect(r.state.plant.tankLevel).toBe(100)
    expect(r.tags['I0.1']).toBe(false)
  })
})

describe('3. traffic light', () => {
  // T2's done bit is written after the red rung's T0 test ran, so the yellow→red changeover has one dark scan.
  it('runs red 3s, green 3s, yellow 1.5s, never two lights at once', () => {
    const r = runner('traffic-light')
    const seq: string[] = []
    for (let i = 0; i < 400; i++) {
      r.step()
      const on = (['Q0.0', 'Q0.2', 'Q0.1'] as const).filter((t) => r.tags[t])
      expect(on.length).toBeLessThanOrEqual(1)
      seq.push(on.length ? { 'Q0.0': 'R', 'Q0.2': 'G', 'Q0.1': 'Y' }[on[0]] : '-')
    }
    const runs: [string, number][] = []
    for (const s of seq) {
      const last = runs.at(-1)
      if (last && last[0] === s) last[1]++
      else runs.push([s, 1])
    }
    expect(runs.slice(0, 9).map((x) => x[0]).join('')).toBe('RGY-RGY-R')
    expectDuration(runs[1][1], 3)
    expectDuration(runs[2][1], 1.5)
    expect(runs[3][1]).toBe(1)
    expectDuration(runs[4][1], 3)
  })

  it('emergency stop turns every light off', () => {
    const r = runner('traffic-light')
    r.run(70)
    r.set('I0.0', true)
    r.run(2)
    expect(r.tags['Q0.0'] || r.tags['Q0.1'] || r.tags['Q0.2']).toBe(false)
  })
})

describe('4. conveyor counter', () => {
  it('counts 5 boxes, stops the conveyor and lights batch done until reset', () => {
    const r = runner('conveyor-counter')
    let counts = 0
    let prevCv = 0
    let eyeRun = 0
    let longestEye = 0
    for (let i = 0; i < 400; i++) {
      r.step()
      if (r.state.counters.C0.cv !== prevCv) counts++
      prevCv = r.state.counters.C0.cv
      eyeRun = r.tags['I0.0'] ? eyeRun + 1 : 0
      longestEye = Math.max(longestEye, eyeRun)
    }
    expect(counts).toBe(5)
    // The eye sees the box only across 44-60 % of the belt: 16 / 42 %/s ≈ 0.38 s ≈ 8 scans.
    expect(longestEye).toBeGreaterThanOrEqual(7)
    expect(longestEye).toBeLessThanOrEqual(8)
    expect(r.state.counters.C0).toMatchObject({ cv: 5, q: true })
    expect(r.tags['Q0.0']).toBe(false)
    expect(r.tags['Q0.1']).toBe(true)
    const pos = r.state.plant.boxPos
    r.run(20)
    expect(r.state.plant.boxPos).toBe(pos)

    r.set('I0.1', true)
    r.step()
    expect(r.state.counters.C0).toMatchObject({ cv: 0, q: false })
    expect(r.tags.C0).toBe(false)
    r.set('I0.1', false)
    r.run(2)
    // The auto sensor reads false while the belt is stopped, so the box left at the eye is counted again on restart.
    expect(r.state.counters.C0.cv).toBe(1)
    expect(r.tags['Q0.1']).toBe(false)
    expect(r.tags['Q0.0']).toBe(true)
    expect(r.state.plant.boxPos).not.toBe(pos)
  })
})

describe('5. star-delta', () => {
  it('starts in star, changes to delta after 3s, never both, and stops', () => {
    const r = runner('star-delta')
    r.set('I0.0', true)
    r.step()
    r.set('I0.0', false)
    expect(r.tags['Q0.0'] && r.tags['Q0.1']).toBe(true)
    expect(r.tags['Q0.2']).toBe(false)
    let starScans = 1
    for (let i = 0; i < 100; i++) {
      r.step()
      expect(r.tags['Q0.1'] && r.tags['Q0.2']).toBe(false)
      if (r.tags['Q0.1']) starScans++
    }
    expectDuration(starScans, 3)
    expect(r.tags['Q0.0'] && r.tags['Q0.2']).toBe(true)
    const a = r.state.plant.motorAngle
    r.step()
    expect(r.state.plant.motorAngle - a).toBeCloseTo(0.05 * 10)

    r.set('I0.1', true)
    r.run(2)
    expect(r.tags['Q0.0'] || r.tags['Q0.1'] || r.tags['Q0.2']).toBe(false)
  })

  it('turns slower in star than in delta', () => {
    const r = runner('star-delta')
    r.set('I0.0', true)
    r.step()
    r.set('I0.0', false)
    const a = r.state.plant.motorAngle
    r.step()
    expect(r.state.plant.motorAngle - a).toBeCloseTo(0.05 * 4.5)
  })
})
