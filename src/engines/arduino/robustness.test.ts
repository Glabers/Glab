// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { CircuitSpec } from './circuit'
import { ARDUINO_PRESETS } from './presets'
import { ArduinoSim } from './sim'

function started(code: string, circuit: CircuitSpec = { parts: [], wires: [] }, opts = {}): ArduinoSim {
  const sim = new ArduinoSim(opts)
  sim.setCircuit(circuit)
  const r = sim.loadSketch(code)
  if (!r.ok) throw new Error(`line ${r.error.line}: ${r.error.message}`)
  sim.start()
  return sim
}

const kinds = (sim: ArduinoSim) => sim.getState().diagnostics.map((d) => d.kind)

describe('advance() always returns quickly', () => {
  it('an empty loop() counts toward the statement budget', () => {
    const sim = started('void setup() {}\nvoid loop() {}', undefined, { maxStatementsPerAdvance: 1000 })
    expect(sim.advance(100).lagging).toBe(true)
    expect(sim.timeMs).toBeLessThan(100)
  })

  it('a long advance on an empty loop is capped in wall time and simulated catch-up', () => {
    const sim = started('void setup() {}\nvoid loop() {}')
    const wall = performance.now()
    const r = sim.advance(10_000)
    expect(performance.now() - wall).toBeLessThan(40)
    expect(r.lagging).toBe(true)
    expect(sim.timeMs).toBeLessThanOrEqual(250)
  })

  it('treats NaN, Infinity and negative times as 0', () => {
    const sim = started('void setup() {}\nvoid loop() {}')
    for (const ms of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -5]) {
      sim.advance(ms)
      expect(sim.timeMs).toBe(0)
    }
  })
})

describe('sketches cannot crash the host', () => {
  it('a String that keeps doubling stops the sketch with an out-of-memory error', () => {
    const sim = started('String s = "ab";\nvoid setup() {}\nvoid loop() {\n  s += s;\n}')
    expect(() => sim.advance(100)).not.toThrow()
    const st = sim.getState()
    expect(st.status).toBe('error')
    expect(st.error).toMatchObject({ kind: 'runtime', line: 4 })
    expect(st.error!.message).toMatch(/memory/)
  })

  it('rejects arrays bigger than the Uno RAM at compile time, whatever their dimensions', () => {
    const sim = new ArduinoSim()
    const r = sim.loadSketch('void setup() {}\nlong big[4000][4000];\nvoid loop() {}')
    expect(r).toMatchObject({ ok: false, error: { kind: 'compile', line: 2 } })
    expect(sim.loadSketch('byte a[1500];\nbyte b[1500];\nvoid setup() {}\nvoid loop() {}')).toMatchObject({
      ok: false,
      error: { line: 2 },
    })
  })

  it('deeply nested code is a compile error, not a thrown exception', () => {
    const deep = '('.repeat(20_000) + '1' + ')'.repeat(20_000)
    const sim = new ArduinoSim()
    let r: ReturnType<ArduinoSim['loadSketch']> | undefined
    expect(() => (r = sim.loadSketch(`void setup() { int x = ${deep}; }\nvoid loop() {}`))).not.toThrow()
    expect(r).toMatchObject({ ok: false, error: { kind: 'compile', line: 1 } })
  })

  it('recursion that uses up the stack is a runtime error', () => {
    const sim = started('void f(int n) {\n  byte buf[100];\n  f(n + 1);\n}\nvoid setup() { f(0); }\nvoid loop() {}', undefined, {
      maxCallDepth: 1_000_000,
    })
    sim.advance(100)
    expect(sim.getState().error).toMatchObject({ kind: 'runtime' })
    expect(sim.getState().error!.message).toMatch(/stack/)
  })

  it('any unexpected exception becomes a runtime error that stops the sketch', () => {
    const sim = started('void setup() { pinMode(13, OUTPUT); }\nvoid loop() {\n  digitalWrite(13, HIGH);\n}')
    ;(sim as unknown as { board: { digitalWrite: () => void } }).board.digitalWrite = () => {
      throw new Error('boom')
    }
    expect(() => sim.advance(10)).not.toThrow()
    expect(sim.getState()).toMatchObject({ status: 'error', error: { kind: 'runtime', line: 3 } })
  })
})

describe('circuit data and live inputs are normalised', () => {
  it('drops unknown parts and malformed wires with diagnostics instead of throwing', () => {
    const sim = new ArduinoSim()
    const bad = {
      parts: [{ id: 'x', type: 'nope' }, null, { type: 'led_red', col: 3 }],
      wires: null,
    } as unknown as CircuitSpec
    expect(() => sim.setCircuit(bad)).not.toThrow()
    expect(kinds(sim).filter((k) => k === 'invalid-part')).toHaveLength(3)
    expect(() => sim.setCircuit({ parts: [], wires: [{ from: 'ard:D13' } as never, null as never] })).not.toThrow()
    expect(kinds(sim).filter((k) => k === 'invalid-ref')).toHaveLength(2)
    expect(() => sim.setCircuit(null as unknown as CircuitSpec)).not.toThrow()
  })

  it('a NaN resistor value falls back to 220 Ω and is reported', () => {
    const p = ARDUINO_PRESETS[0]
    const circuit = { ...p.circuit, parts: p.circuit.parts.map((x) => (x.type === 'resistor' ? { ...x, ohms: Number.NaN } : x)) }
    const sim = started(p.code, circuit)
    while (sim.timeMs < 300) sim.advance(16)
    expect(sim.getState().parts.ac_1.led!.currentMa).toBeCloseTo((3.2 / 260) * 1000, 1)
    expect(kinds(sim)).toContain('invalid-value')
  })

  it('a bad row falls back to the default and duplicate ids are reported', () => {
    const sim = new ArduinoSim()
    sim.setCircuit({
      parts: [
        { id: 'a', type: 'led_red', col: 3, row: 'q' as never },
        { id: 'a', type: 'led_red', col: 8 },
      ],
      wires: [],
    })
    const k = kinds(sim)
    expect(k).toContain('invalid-placement')
    expect(k).toContain('duplicate-id')
    expect(Object.keys(sim.getState().parts)).toEqual(['a'])
  })

  it('NaN pot and distance values are ignored', () => {
    const p = ARDUINO_PRESETS[3]
    const sim = started('void setup() { Serial.begin(9600); }\nvoid loop() { Serial.println(analogRead(A0)); delay(100); }', p.circuit)
    sim.setPot('ac_0', Number.NaN)
    sim.advance(20)
    expect(sim.getState().serialText).toBe('512\n')
    const u = new ArduinoSim()
    u.setCircuit(ARDUINO_PRESETS[5].circuit)
    u.setDistance('ult0', Number.NaN)
    expect(u.getState().parts.ult0.ultrasonic!.distanceCm).toBe(45)
  })
})

describe('small language and control fixes', () => {
  it('F("...") is accepted as a plain string', () => {
    const sim = started('void setup() { Serial.begin(9600); Serial.println(F("hello")); }\nvoid loop() {}')
    sim.advance(20)
    expect(sim.getState().serialText).toBe('hello\n')
  })

  it('setup() and loop() must return void', () => {
    const sim = new ArduinoSim()
    expect(sim.loadSketch('void setup() {}\nint loop() { return 0; }')).toMatchObject({ ok: false, error: { line: 2 } })
    expect(sim.loadSketch('int setup() { return 0; }\nvoid loop() {}')).toMatchObject({ ok: false, error: { line: 1 } })
  })

  it('reset() reboots a sketch that stopped on a runtime error', () => {
    const sim = started('int z = 0;\nvoid setup() { Serial.begin(9600); Serial.println("boot"); }\nvoid loop() {\n  delay(50);\n  z = 1 / z;\n}')
    sim.advance(100)
    expect(sim.getState().status).toBe('error')
    sim.reset()
    expect(sim.getState()).toMatchObject({ status: 'running', error: null })
  })
})
