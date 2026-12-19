// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compileSketch } from './compile'
import { DEFAULT_COSTS } from './hardware'
import { Interpreter } from './interpreter'
import { FakeHardware } from './testHardware'

function errorOf(src: string) {
  const r = compileSketch(src)
  if (r.ok) throw new Error('expected a compile error')
  return r.error
}

/** Runs `body` inside setup() and returns what it printed. */
function printed(globals: string, body: string, ms = 10): string {
  const r = compileSketch(`${globals}\nvoid setup() { Serial.begin(9600);\n${body}\n}\nvoid loop() {}`)
  if (!r.ok) throw new Error(`${r.error.line}: ${r.error.message}`)
  const hw = new FakeHardware()
  new Interpreter(r.program, hw, { costs: DEFAULT_COSTS, seed: 1, maxCallDepth: 64 }, 0).run(ms * 1000, Infinity)
  return hw.serial.replace(/\r\n/g, '\n')
}

describe('compile errors carry line numbers', () => {
  it('reports a missing semicolon at the end of the line it belongs to', () => {
    const e = errorOf('void setup() {\n  int x = 1\n  x++;\n}\nvoid loop() {}')
    expect(e).toMatchObject({ kind: 'compile', line: 2 })
    expect(e.message).toMatch(/expected ';'/)
  })

  it('reports an undeclared name on its line', () => {
    const e = errorOf('void setup() {}\n\nvoid loop() {\n  digitalWrite(LEDPIN, HIGH);\n}')
    expect(e).toMatchObject({ line: 4, column: 16 })
    expect(e.message).toBe("'LEDPIN' was not declared in this scope")
  })

  it('reports an unterminated string, an unknown library and a missing loop()', () => {
    expect(errorOf('void setup() {\n Serial.println("hi);\n}\nvoid loop(){}')).toMatchObject({ line: 2 })
    expect(errorOf('#include <Wire.h>\nvoid setup(){}\nvoid loop(){}')).toMatchObject({ line: 1 })
    expect(errorOf('void setup() {}\n').message).toMatch(/loop\(\)/)
  })

  it('reports type errors: % on a float, assigning to a const, wrong argument count', () => {
    expect(errorOf('void setup() {\n float f = 1.5;\n int x = f % 2;\n}\nvoid loop(){}')).toMatchObject({ line: 3 })
    expect(errorOf('const int P = 3;\nvoid setup() {\n P = 4;\n}\nvoid loop(){}')).toMatchObject({ line: 3 })
    expect(errorOf('void setup() {\n pinMode(13);\n}\nvoid loop(){}')).toMatchObject({ line: 2 })
  })

  it('points macro errors at the line that uses the macro', () => {
    const e = errorOf('#define PIN undefinedThing\nvoid setup() {\n\n  pinMode(PIN, OUTPUT);\n}\nvoid loop(){}')
    expect(e.line).toBe(4)
  })
})

describe('C++ subset semantics (AVR widths)', () => {
  it('int is 16-bit and wraps; long is 32-bit', () => {
    expect(printed('', 'int x = 32767; x++; Serial.println(x); long y = 32767; y++; Serial.println(y);')).toBe('-32768\n32768\n')
    expect(printed('', 'int a = 300; int b = 300; Serial.println(a * b); Serial.println(300L * 300);')).toBe('24464\n90000\n')
  })

  it('integer division truncates and unsigned arithmetic wraps', () => {
    expect(printed('', 'Serial.println(7 / 2); Serial.println(-7 / 2); Serial.println(-7 % 3); unsigned int u = 0; u--; Serial.println(u);'))
      .toBe('3\n-3\n-1\n65535\n')
  })

  it('map() uses integer maths like the Arduino core', () => {
    expect(printed('', 'Serial.println(map(512, 0, 1023, 0, 255)); Serial.println(map(1, 0, 3, 0, 10));')).toBe('127\n3\n')
  })

  it('float maths is 32-bit and prints with 2 decimals by default', () => {
    expect(printed('', 'float d = 2624 * 0.034 / 2; Serial.println(d); Serial.println(d, 4); Serial.println(1.0 / 3);'))
      .toBe('44.61\n44.6080\n0.33\n')
  })

  it('prints chars, bases and booleans like Print does', () => {
    expect(printed('', "Serial.println('A'); Serial.println(255, HEX); Serial.println(5, BIN); Serial.println(true); byte b = 65; Serial.println(b);"))
      .toBe('A\nFF\n101\n1\n65\n')
  })

  it('supports arrays, sizeof, functions, recursion, switch fallthrough and do/while', () => {
    const globals = `
int pins[] = {2, 3, 4, 5};
int grid[2][3] = {{1, 2, 3}, {4, 5, 6}};
int fact(int n) { if (n <= 1) return 1; return n * fact(n - 1); }
int sum(int a[], int n) { int s = 0; for (int i = 0; i < n; i++) { if (a[i] == 3) continue; s += a[i]; } return s; }
`
    const body = `
Serial.println(sizeof(pins) / sizeof(pins[0]));
Serial.println(sum(pins, 4));
Serial.println(grid[1][2]);
Serial.println(fact(6));
for (int k = 0; k < 3; k++) {
  switch (k) { case 0: Serial.print("zero "); case 1: Serial.print("one "); break; default: Serial.print("other "); }
}
Serial.println();
int n = 0; do { n += 2; } while (n < 5); Serial.println(n);
int w = 10; while (true) { if (--w < 7) break; } Serial.println(w);
`
    expect(printed(globals, body)).toBe('4\n11\n6\n720\nzero one one other \n6\n6\n')
  })

  it('supports #define, const, ternary, compound assignment, bit operations and static locals', () => {
    const globals = `
#define LIMIT 10
#define TWICE_LIMIT (LIMIT * 2)
int counter() { static int c = 0; c += 1; return c; }
`
    const body = `
Serial.println(TWICE_LIMIT);
int x = 5; x <<= 2; x |= 1; x ^= 0xF; Serial.println(x);
Serial.println(x > 10 ? "big" : "small");
counter(); counter(); Serial.println(counter());
Serial.println(constrain(300, 0, 255)); Serial.println(abs(-4)); Serial.println(min(3, 9)); Serial.println(sq(12));
`
    expect(printed(globals, body)).toBe('20\n26\nbig\n3\n255\n4\n3\n144\n')
  })

  it('supports String concatenation, String() and char arrays', () => {
    const body = `
String s = "A0=" + String(512);
s += " ok";
Serial.println(s);
Serial.println(s.length());
char name[] = "Uno";
Serial.println(name);
Serial.println(String(3.14159, 3));
`
    expect(printed('', body)).toBe('A0=512 ok\n9\nUno\n3.142\n')
  })

  it('random() repeats for the same seed and stays in range', () => {
    const a = printed('', 'for (int i = 0; i < 20; i++) { Serial.print(random(10, 20)); Serial.print(","); }')
    const b = printed('', 'for (int i = 0; i < 20; i++) { Serial.print(random(10, 20)); Serial.print(","); }')
    expect(a).toBe(b)
    const values = a.split(',').filter(Boolean).map(Number)
    expect(values.every((v) => v >= 10 && v < 20)).toBe(true)
    expect(new Set(values).size).toBeGreaterThan(3)
  })
})
