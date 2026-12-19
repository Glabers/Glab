// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { CircuitSpec } from './circuit'
import { ARDUINO_PRESETS } from './presets'
import { ArduinoSim } from './sim'

const FRAME_MS = 1000 / 60

function preset(id: string) {
  const p = ARDUINO_PRESETS.find((x) => x.id === id)
  if (!p) throw new Error(`no preset ${id}`)
  return p
}

/** Loads a circuit and sketch and starts it; fails the test on a compile error. */
function run(circuit: CircuitSpec, code: string): ArduinoSim {
  const sim = new ArduinoSim()
  sim.setCircuit(circuit)
  const r = sim.loadSketch(code)
  if (!r.ok) throw new Error(`line ${r.error.line}: ${r.error.message}`)
  expect(sim.start()).toBe(true)
  return sim
}

function runPreset(id: string): ArduinoSim {
  const p = preset(id)
  return run(p.circuit, p.code)
}

/** Advances in 60 fps frames until simulated time reaches `ms`. */
function until(sim: ArduinoSim, ms: number) {
  while (sim.timeMs < ms) sim.advance(Math.min(FRAME_MS, ms - sim.timeMs))
}

const lines = (sim: ArduinoSim) => sim.getState().serialText.split('\n').filter(Boolean)
const brightness = (sim: ArduinoSim, id: string) => sim.getState().parts[id].led!.brightness

describe('preset 1: Blink', () => {
  it('blinks the LED and the on-board L LED every 600 ms and logs each change', () => {
    const sim = runPreset('blink')
    const seen: string[] = []
    for (const t of [300, 900, 1500, 2100]) {
      until(sim, t)
      const s = sim.getState()
      seen.push(`${t}:${s.parts.ac_1.led!.brightness > 0.5 ? 'on' : 'off'}/L${s.boardLeds.l}`)
    }
    expect(seen).toEqual(['300:on/L1', '900:off/L0', '1500:on/L1', '2100:off/L0'])
    until(sim, 2500)
    expect(lines(sim)).toEqual(['Blink Ready!', 'LED ON', 'LED OFF', 'LED ON', 'LED OFF', 'LED ON'])
    expect(sim.getState().diagnostics).toEqual([])
  })

  it('the TX LED is lit while Serial bytes leave at 9600 baud', () => {
    const sim = runPreset('blink')
    until(sim, 5)
    const early = sim.getState()
    expect(early.boardLeds.tx).toBe(true)
    expect(early.serialText.length).toBeLessThan('Blink Ready!\n'.length)
    until(sim, 40)
    expect(sim.getState().boardLeds.tx).toBe(false)
    expect(sim.getState().serialText).toBe('Blink Ready!\nLED ON\n')
  })

  it('flags the LED once its resistor is replaced by a wire', () => {
    const p = preset('blink')
    const circuit: CircuitSpec = {
      parts: p.circuit.parts.filter((x) => x.type !== 'resistor'),
      wires: [...p.circuit.wires, { from: 'bb:7:b', to: 'bb:10:b' }],
    }
    const sim = run(circuit, p.code)
    until(sim, 300)
    const s = sim.getState()
    expect(s.parts.ac_1.led!.currentMa).toBeGreaterThan(30)
    expect(s.diagnostics.map((d) => d.kind)).toContain('led-overcurrent')
  })
})

describe('preset 2: traffic light', () => {
  it('runs red, red+yellow, green, yellow on the documented timing', () => {
    const sim = runPreset('traffic-light')
    const states: string[] = []
    for (const t of [1000, 2200, 3500, 4800, 5500]) {
      until(sim, t)
      const on = ['ac_1', 'ac_3', 'ac_5'].map((id) => (brightness(sim, id) > 0.5 ? 1 : 0)).join('')
      states.push(`${t}:${on}`)
    }
    expect(states).toEqual(['1000:100', '2200:110', '3500:001', '4800:010', '5500:100'])
    expect(lines(sim)).toEqual(['STOP (RED)', 'READY (RED+YELLOW)', 'GO (GREEN)', 'SLOW (YELLOW)', 'STOP (RED)'])
  })
})

describe('preset 3: button', () => {
  it('lights the LED only while the button is held', () => {
    const sim = runPreset('button-led')
    until(sim, 200)
    expect(brightness(sim, 'ac_2')).toBe(0)
    sim.setButton('ac_0', true)
    until(sim, 300)
    // Blue LED (Vf 3.0 V) through 220 Ω: (5 - 3) / 260 Ω = 7.7 mA.
    expect(sim.getState().parts.ac_2.led!.currentMa).toBeCloseTo(2 / 260 * 1000, 1)
    sim.setButton('ac_0', false)
    until(sim, 400)
    expect(brightness(sim, 'ac_2')).toBe(0)
  })
})

describe('preset 4: potentiometer dimmer', () => {
  it('reads A0, maps it to PWM with integer maths and dims the LED', () => {
    const sim = runPreset('pot-dimmer')
    until(sim, 100)
    expect(lines(sim).at(-1)).toBe('A0=512 -> PWM=127')
    const half = brightness(sim, 'ac_2')
    sim.setPot('ac_0', 1023)
    until(sim, 400)
    expect(lines(sim).at(-1)).toBe('A0=1023 -> PWM=255')
    expect(half / brightness(sim, 'ac_2')).toBeCloseTo(127 / 255, 2)
    sim.setPot('ac_0', 0)
    until(sim, 700)
    expect(lines(sim).at(-1)).toBe('A0=0 -> PWM=0')
    expect(brightness(sim, 'ac_2')).toBe(0)
  })

  it('analogRead(14), analogRead(0) and analogRead(A0) read the same pin', () => {
    const p = preset('pot-dimmer')
    const sim = run(
      p.circuit,
      `void setup() { Serial.begin(9600); }
void loop() {
  Serial.print(analogRead(14)); Serial.print(" "); Serial.print(analogRead(0)); Serial.print(" "); Serial.println(analogRead(A0));
  delay(100);
}`,
    )
    sim.setPot('ac_0', 300)
    until(sim, 50)
    expect(lines(sim)[0]).toBe('300 300 300')
  })
})

describe('preset 5: servo', () => {
  it('turns the servo to the mapped angle at a finite speed', () => {
    const sim = runPreset('pot-servo')
    until(sim, 100)
    expect(lines(sim).at(-1)).toBe('Angle: 90')
    expect(sim.getState().parts.srv0.servo).toEqual({ angle: 90, powered: true })
    sim.setPot('ac_0', 1023)
    until(sim, 200)
    const moving = sim.getState().parts.srv0.servo!.angle
    expect(moving).toBeGreaterThan(90)
    expect(moving).toBeLessThan(180)
    until(sim, 600)
    expect(lines(sim).at(-1)).toBe('Angle: 180')
    expect(sim.getState().parts.srv0.servo!.angle).toBe(180)
  })

  it('does not move without power', () => {
    const p = preset('pot-servo')
    const sim = run({ ...p.circuit, wires: p.circuit.wires.filter((w) => w.from !== 'comp:srv0:VCC') }, p.code)
    sim.setPot('ac_0', 1023)
    until(sim, 600)
    expect(sim.getState().parts.srv0.servo).toEqual({ angle: 90, powered: false })
  })
})

describe('preset 6: HC-SR04 + buzzer', () => {
  it('measures the distance through the echo pin and alarms below 30 cm', () => {
    const sim = runPreset('distance-alarm')
    until(sim, 300)
    expect(lines(sim).at(-1)).toBe('Distance cm: 44.61')
    expect(brightness(sim, 'ac_2')).toBe(0)
    expect(sim.getState().parts.ac_3.buzzer!.sounding).toBe(false)

    sim.setDistance('ult0', 20)
    let sawAlarm = false
    while (sim.timeMs < 1000) {
      sim.advance(FRAME_MS)
      const s = sim.getState()
      if (s.parts.ac_2.led!.brightness > 0.5 && s.parts.ac_3.buzzer!.sounding && s.parts.ac_3.buzzer!.frequencyHz === 880) {
        sawAlarm = true
      }
    }
    expect(lines(sim).at(-1)).toBe('Distance cm: 19.82')
    expect(sawAlarm).toBe(true)
  })

  it('pulseIn follows the wiring: with ECHO unplugged it times out after 1 s and returns 0', () => {
    const p = preset('distance-alarm')
    const sim = run({ ...p.circuit, wires: p.circuit.wires.filter((w) => w.from !== 'comp:ult0:ECHO') }, p.code)
    until(sim, 900)
    expect(lines(sim)).toEqual([])
    until(sim, 1100)
    expect(lines(sim)).toEqual(['Distance cm: 0.00'])
  })

  it('pulseIn reads the pin it is given, not any sensor', () => {
    const p = preset('distance-alarm')
    const code = p.code.replace('pulseIn(ECHO, HIGH)', 'pulseIn(5, HIGH, 30000)')
    const sim = run(p.circuit, code)
    until(sim, 200)
    expect(lines(sim).at(-1)).toBe('Distance cm: 0.00')
  })
})

describe('run control and errors', () => {
  it('a sketch stuck in while (digitalRead(2) == HIGH) keeps the host responsive and resumes on press', () => {
    const p = preset('button-led')
    const sim = run(
      p.circuit,
      `void setup() { Serial.begin(9600); pinMode(2, INPUT_PULLUP); }
void loop() {
  while (digitalRead(2) == HIGH) { }
  Serial.println("pressed");
  while (digitalRead(2) == LOW) { }
}`,
    )
    const wall = performance.now()
    until(sim, 2000)
    expect(performance.now() - wall).toBeLessThan(2000)
    expect(sim.timeMs).toBeGreaterThanOrEqual(2000)
    expect(lines(sim)).toEqual([])
    sim.setButton('ac_0', true)
    until(sim, 2100)
    expect(lines(sim)).toEqual(['pressed'])
  })

  it('reports compile errors with their line and does not start', () => {
    const sim = new ArduinoSim()
    const r = sim.loadSketch('void setup() {\n  pinMode(13, OUTPUT)\n}\nvoid loop() {}')
    expect(r.ok).toBe(false)
    expect(sim.getState().error).toMatchObject({ kind: 'compile', line: 2 })
    expect(sim.start()).toBe(false)
  })

  it('stops on a runtime error, keeps its line and releases the pins', () => {
    const p = preset('blink')
    const sim = run(p.circuit, 'int z = 0;\nvoid setup() { pinMode(13, OUTPUT); digitalWrite(13, HIGH); delay(100); }\nvoid loop() {\n  int x = 1 / z;\n}')
    until(sim, 50)
    expect(brightness(sim, 'ac_1')).toBeGreaterThan(0.5)
    until(sim, 200)
    const s = sim.getState()
    expect(s.status).toBe('error')
    expect(s.error).toMatchObject({ kind: 'runtime', line: 4 })
    expect(s.parts.ac_1.led!.brightness).toBe(0)
  })

  it('stop() holds the board in reset; reset() reruns setup()', () => {
    const sim = runPreset('blink')
    until(sim, 300)
    sim.reset()
    until(sim, 400)
    expect(lines(sim).filter((l) => l === 'Blink Ready!')).toHaveLength(2)
    sim.stop()
    until(sim, 500)
    const s = sim.getState()
    expect(s.status).toBe('idle')
    expect(s.parts.ac_1.led!.brightness).toBe(0)
    expect(s.pins.D13.mode).toBe('INPUT')
  })

  it('a short halts the sketch; removing it boots the board again', () => {
    const p = preset('blink')
    const sim = runPreset('blink')
    until(sim, 100)
    sim.setCircuit({ ...p.circuit, wires: [...p.circuit.wires, { from: 'ard:5V', to: 'bb:20:top-' }] })
    until(sim, 300)
    expect(sim.getState().status).toBe('unpowered')
    expect(sim.getState().diagnostics.map((d) => d.kind)).toContain('short')
    sim.setCircuit(p.circuit)
    until(sim, 400)
    expect(sim.getState().status).toBe('running')
    expect(lines(sim).filter((l) => l === 'Blink Ready!')).toHaveLength(2)
  })

  it('every preset compiles and runs 10 simulated seconds without errors or diagnostics', () => {
    for (const p of ARDUINO_PRESETS) {
      const sim = run(p.circuit, p.code)
      until(sim, 10_000)
      const s = sim.getState()
      expect([p.id, s.status, s.diagnostics]).toEqual([p.id, 'running', []])
    }
  })
})
