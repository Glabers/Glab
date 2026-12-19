// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compileSketch } from './compile'
import { DEFAULT_COSTS } from './hardware'
import { Interpreter } from './interpreter'
import { SketchRuntimeError } from './ops'
import { FakeHardware } from './testHardware'

function boot(src: string, hw = new FakeHardware()) {
  const r = compileSketch(src)
  if (!r.ok) throw new Error(`${r.error.line}: ${r.error.message}`)
  const it = new Interpreter(r.program, hw, { costs: DEFAULT_COSTS, seed: 1, maxCallDepth: 64 }, 0)
  return { it, hw }
}

/** Times (ms, rounded) at which pin 13 changed, as "t:level". */
function edges(hw: FakeHardware): string[] {
  return hw.log.filter((l) => l.includes('D13=')).map((l) => {
    const [t, v] = l.split(' ')
    return `${Math.round(Number(t) / 1000)}:${v.slice(-1)}`
  })
}

describe('delay()', () => {
  it('pauses the caller when called inside a helper function', () => {
    const { it, hw } = boot(`
void pulse(int ms) { digitalWrite(13, HIGH); delay(ms); digitalWrite(13, LOW); }
void wait() { delay(300); }
void setup() { pinMode(13, OUTPUT); }
void loop() { pulse(200); wait(); }`)
    it.run(1_100_000, Infinity)
    expect(edges(hw)).toEqual(['0:1', '200:0', '500:1', '700:0', '1000:1'])
  })

  it('lets the host see the middle of a delay: time is cut at the requested point', () => {
    const { it, hw } = boot(`
void setup() { pinMode(13, OUTPUT); digitalWrite(13, HIGH); delay(1000); digitalWrite(13, LOW); }
void loop() {}`)
    it.run(400_000, Infinity)
    expect(it.now).toBe(400_000)
    expect(hw.levels.get(13)).toBe(true)
    it.run(1_100_000, Infinity)
    expect(hw.levels.get(13)).toBe(false)
  })

  it('millis() follows simulated time', () => {
    const { it, hw } = boot(`
void setup() { Serial.begin(9600); delay(250); Serial.println(millis()); delay(1000); Serial.println(millis()); }
void loop() {}`)
    it.run(2_000_000, Infinity)
    expect(hw.serial).toBe('250\r\n1250\r\n')
  })
})

describe('busy loops never block the host', () => {
  it('returns from run() while a sketch spins on while (digitalRead(2) == HIGH)', () => {
    const hw = new FakeHardware()
    let released = false
    hw.inputs.set(2, () => (released ? 0 : 1))
    const { it } = boot(
      `
void setup() { Serial.begin(9600); pinMode(2, INPUT_PULLUP); }
void loop() {
  while (digitalRead(2) == HIGH) { }
  Serial.println("released");
  delay(1000);
}`,
      hw,
    )
    const wall = performance.now()
    for (let frame = 0; frame < 60; frame++) it.run((frame + 1) * 16_667, Infinity)
    expect(performance.now() - wall).toBeLessThan(1000)
    expect(it.now).toBeGreaterThanOrEqual(60 * 16_667)
    expect(hw.serial).toBe('')
    released = true
    it.run(it.now + 20_000, Infinity)
    expect(hw.serial).toBe('released\r\n')
  })

  it('an empty for(;;) also yields, and the statement budget caps work per call', () => {
    const { it } = boot('void setup() { for (;;) { } }\nvoid loop() {}')
    expect(it.run(1_000_000_000, 10_000)).toBe('budget')
    expect(it.now).toBeLessThan(1_000_000_000)
  })
})

describe('runtime errors carry line numbers', () => {
  const failAt = (src: string) => {
    const { it } = boot(src)
    try {
      it.run(1_000_000, Infinity)
    } catch (e) {
      if (e instanceof SketchRuntimeError) return e
      throw e
    }
    throw new Error('expected a runtime error')
  }

  it('division by zero', () => {
    const e = failAt('int z = 0;\nvoid setup() {\n  int x = 5;\n  x = x / z;\n}\nvoid loop() {}')
    expect(e.line).toBe(4)
    expect(e.message).toMatch(/division by zero/)
  })

  it('array index out of bounds', () => {
    const e = failAt('int a[3];\nvoid setup() {\n  for (int i = 0; i <= 3; i++)\n    a[i] = i;\n}\nvoid loop() {}')
    expect(e.line).toBe(4)
    expect(e.message).toMatch(/index 3 is out of bounds for 'a' \(size 3\)/)
  })

  it('a pin that does not exist on the Uno', () => {
    expect(failAt('void setup() {\n  pinMode(22, OUTPUT);\n}\nvoid loop() {}').line).toBe(2)
  })

  it('runaway recursion', () => {
    expect(failAt('int f(int n) { return f(n + 1); }\nvoid setup() { f(0); }\nvoid loop() {}').message).toMatch(/stack overflow/)
  })
})

describe('pulseIn()', () => {
  it('blocks for the time the measurement takes, then returns the width', () => {
    const hw = new FakeHardware()
    hw.pulse = { value: 2624, delayUs: 3500 }
    const { it } = boot(
      `
void setup() { Serial.begin(9600); long d = pulseIn(6, HIGH); Serial.println(d); Serial.println(micros()); }
void loop() {}`,
      hw,
    )
    it.run(100_000, Infinity)
    const [d, t] = hw.serial.trim().split('\r\n').map(Number)
    expect(d).toBe(2624)
    expect(t).toBeGreaterThanOrEqual(3500)
    expect(t).toBeLessThan(3600)
  })
})
