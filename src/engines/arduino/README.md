# Arduino engine

DOM-free engine for the Arduino 3D lab (features R2, R3, R8-R11, R13, R14 of `docs/feature-inventory.md`).
No UI, no three.js. Nothing runs by itself: simulated time passes only when the host calls `advance(ms)`.

## Public API (`index.ts`)

```ts
const sim = new ArduinoSim({ seed?, costs?, maxCallDepth?, maxStatementsPerAdvance?, maxCatchUpMs? })
sim.setCircuit({ parts: PartSpec[], wires: WireSpec[] })   // any time; untrusted data is normalised
sim.loadSketch(code)  // { ok: true } | { ok: false, error: { kind: 'compile', message, line, column } }
sim.start()           // runs from reset; false if nothing compiled
sim.stop()            // MCU held in reset: pins INPUT, outputs dark
sim.reset()           // on-board reset button: setup() again
sim.advance(ms)       // { status, lagging }; call per frame with dt * speed. NaN/Infinity/negative = 0;
                      // at most 250 ms (maxCatchUpMs) and 100k statements (maxStatementsPerAdvance) per call
sim.setButton(id, pressed); sim.setPot(id, 0..1023); sim.setDistance(id, cm)
sim.clearSerial()
sim.getState()        // SimSnapshot
```

`SimSnapshot`: `timeMs`, `status` (`idle | running | error | unpowered`), `sketchMillis`, `error`
(compile or runtime, with `line`), `serialText` (+ `serialDropped`), `boardLeds` (`power`, `l` 0-1, `tx`,
`rx`), `pins` (mode, time-averaged voltage, PWM duty), `parts` (LED brightness/current, servo angle/powered,
buzzer sounding/frequency, HC-SR04 powered/distance, button, pot), `diagnostics`.

Pin references: `ard:D13`, `ard:A0`, `ard:5V`, `ard:GND1..3`, `ard:3V3`, `ard:VIN`; breadboard holes
`bb:<col 1-24>:<row>` with rows `top+ top- a-e f-j bot+ bot-`; off-board leads `comp:<partId>:<lead>`.
Part placement and lead positions: `partLeads`, `PART_LAYOUT`, `maxCol`. Presets: `ARDUINO_PRESETS` (6, he/en
names and theory, circuit, sketch).

Diagnostics (`kind`): `led-overcurrent` (LED above 30 mA: missing resistor), `pin-overcurrent` (above
40 mA), `short` (supply above 500 mA: board loses power until the circuit changes), `hole-conflict` (two leads
in one hole), `invalid-ref` (unknown pin or malformed wire, dropped), `invalid-placement` (bad column/row,
replaced by a fallback), `invalid-part` (unknown type or missing id, dropped), `duplicate-id` (later part
dropped), `invalid-value` (bad `ohms`/`potValue`/`distanceCm`, default used), `serial-not-begun`.
`setPot`/`setDistance` ignore non-finite values; `setButton` treats anything but `true` as released. `message` is English for logs; the UI
translates by `kind`.

## C++ subset

- Preprocessor: `#include <Servo.h>` / `<Arduino.h>` (others are an error), object-like `#define`, `#undef`,
  `#pragma` (ignored). Function-like macros and `#if*` are errors.
- Types with AVR widths: `int`/`short` 16-bit, `long` 32-bit, `unsigned` variants, `byte`, `char`, `bool`/`boolean`,
  `word`, `size_t`, `[u]intN_t`, `float`/`double` (both 32-bit), `String` (concatenation, `String(x[, fmt])`,
  `length()`), `Servo`. `const`, `static` (globals and locals), `volatile` (ignored).
- Integer promotion, usual arithmetic conversions, wrap-around, truncating division, octal/hex/binary
  literals and suffixes, casts `(int)x` and `int(x)`, `sizeof`.
- Arrays of any dimension with initialisers (`int a[] = {...}`, `char s[] = "..."`), passed by reference.
- Functions with parameters and return values, prototypes, recursion (depth limit -> runtime error).
- Statements: `if/else`, `for`, `while`, `do/while`, `switch/case/default` (fallthrough), `break`,
  `continue`, `return`, blocks with scoping. Expressions: full C precedence incl. ternary, comma,
  compound assignment, `++/--`, bit operators.
- Built-ins: `pinMode`, `digitalWrite/Read`, `analogWrite/Read` (A0-A5 = 14-19, `analogRead(0..5)` too),
  `delay`, `delayMicroseconds`, `millis`, `micros`, `tone` (2/3 args), `noTone`, `pulseIn` (2/3 args),
  `map` (long maths), `constrain`, `min`, `max`, `abs`, `sq`, `pow`, `sqrt`, `sin/cos/tan/asin/acos/atan/atan2`,
  `exp/log/log10`, `fabs/floor/ceil/round`, `random`, `randomSeed`, `F("...")` (returns the string); `Serial.begin/end/print/println/write/
  flush/available/read/peek` (print formats: `DEC/HEX/OCT/BIN`, float digits); `Servo.attach/detach/write/
  writeMicroseconds/read/readMicroseconds/attached`. Constants `HIGH LOW INPUT OUTPUT INPUT_PULLUP
  LED_BUILTIN A0-A5 PI HALF_PI TWO_PI DEG_TO_RAD RAD_TO_DEG true false`.
- Not supported (compile error naming it): pointers, references, structs/classes/enums, templates, function
  overloading, default arguments, `goto`, `long long`, Serial input.

Runtime errors stop the sketch with the line: division by zero, array index out of bounds, invalid pin,
stack overflow, `map` with equal input bounds, a String longer than 1024 characters (out of memory). Any
other exception inside a run also becomes a runtime error (`internal error: ...`) and stops the sketch;
nothing is thrown to the host. Compiler failures, including nesting deeper than 200 levels, come back as
compile errors.

Memory budget (Uno: 2048 bytes SRAM): one array or all globals together above 2048 bytes is a compile error;
the call stack (globals + each active frame's parameters and locals + 2-byte return address) above 2048
bytes is a runtime stack overflow. Strings are capped per value at 1024 characters, not by a shared heap.

Known differences from the real board:
- `+` on string literals concatenates (`"A0=" + 5` gives `"A0=5"`). In real C++ that is pointer arithmetic
  (or a compile error for two literals); it works only when one side is a `String`.
- `setup()`/`loop()` must be `void` (as the Arduino IDE requires).

## How it runs

Tokenizer -> preprocessor -> parser -> type checker -> tree-walking interpreter written as generators.
Loops and calls yield whenever the simulated time of the current `advance()` is used up, and every
statement costs simulated time (`CostModel`, estimates: 1 us per statement, 4 us digital I/O, 112 us
`analogRead`). So `while (digitalRead(2) == HIGH) {}` advances time and never blocks; `delay()` anywhere,
including inside helpers, pauses the whole call stack. Statements that cannot pause run without generators.

Electrical model: DC nodal analysis. Linear resistors (220 Ω part, 10 kΩ pot as a divider, loads for buzzer
1 kΩ, servo 500 Ω, HC-SR04 330 Ω), sources with internal resistance (output pin 25 Ω, pull-up 35 kΩ, 5V 0.2 Ω,
3V3 1 Ω, VIN 0.5 Ω), LEDs as Vf (red 1.8, yellow 2.0, green 2.1, blue 3.0 V) + 15 Ω, iterated to a consistent
on/off set. PWM, tone and servo pulses: digital reads see the instantaneous level; LED brightness, pin
voltages and the L LED are averaged over the duty-cycle phases. Serial: 64-byte TX buffer drained at the baud
rate (10 bits/byte); a full buffer blocks the sketch; TX LED lit while bytes are in flight. HC-SR04: echo
starts 460 us after a >= 10 us trigger pulse falls, width 58.31 us/cm (38 ms beyond 400 cm); `pulseIn` reads
the given pin's actual level. Servo: 544-2400 us -> 0-180°, moves at 600°/s, needs >= 4 V.

## Decisions (made while the user was unavailable)

| Choice | Alternatives | Cost to change |
|---|---|---|
| VIN is a 5 V supply. On a real USB-powered Uno VIN is not fed by USB. | VIN floating (0 V) on USB; VIN = 7-12 V "external supply" option | One constant (`ELECTRICAL.vinVolts`) or a sim option |
| A supply short turns the board off until the circuit changes, then it reboots | Only a warning, board keeps running | Small: `Board.checkPower` / `ArduinoSim.syncPower` |
| Invalid pin numbers (e.g. 22) and `analogRead(6)` are runtime errors | Silently ignored, as on hardware | Small: `Interpreter.pin` |
| `Serial.print` before `Serial.begin` sends nothing (as on hardware) + `serial-not-begun` diagnostic | Print anyway | One line in `Board.serialTryWrite` |
| `stop()` holds the MCU in reset (LEDs go dark) | Freeze outputs as they were (prototype) | Small: `ArduinoSim.stop` |
| Floating inputs read LOW (deterministic) | Random/noisy reads | Medium: noise source in `levelAt` |
| One input threshold 2.5 V, no hysteresis | Schmitt trigger 1.5 V / 3.0 V | Small: keep last level per pin between thresholds |
| Statement costs are estimates (table above), not measured on an Uno | Calibrate against hardware | Constants in `DEFAULT_COSTS` |
| `pulseIn` decides its result when called; live-control changes during its wait are not seen | Re-evaluate on each `advance()` | Medium |
| Servo SIG / HC-SR04 TRIG must be on the same net as the Arduino pin (wire), not through a resistor | Read them from the solve | Medium |
| Work per `advance()` is capped by a statement count (100k), not wall-clock time, so runs stay deterministic | A wall-clock budget (e.g. 8 ms) | Small: check `Date.now()` in `Interpreter.shouldYield` |
| One `advance()` covers at most 250 ms of simulated time; the rest is dropped and `lagging` set | Larger cap, or carry the debt to later calls | One option (`maxCatchUpMs`) |
| Memory: 2 KB for arrays, globals and the stack; Strings capped at 1024 characters each | Track a shared String heap; or a larger, documented budget | Medium for a shared heap; one constant for the cap |
| Bad circuit data falls back (column 1, default row, 220 Ω, pot 512, 45 cm) or is dropped, always with a diagnostic | Reject the whole circuit | Small: `normalize.ts` |
| `reset()` reboots after a runtime error; after `stop()` the board stays held in reset | Reset always starts the sketch | One line in `ArduinoSim.reset` |
| Buzzer sounds on a tone swing or a steady DC above 2.5 V (prototype behaviour: active + passive) | Passive only (needs tone) | Small |

## Performance (measured)

Node 26 on the dev machine, 600 frames at 60 fps after warm-up. Script:
`advance(16.67)` then `getState()` per frame.

| Sketch | advance avg / p99 | getState avg / p99 |
|---|---|---|
| Each of the 6 presets | 0.001-0.025 ms / 0.02-0.07 ms | 0.01-0.03 ms / 0.04-0.17 ms |
| `while (digitalRead(2) == HIGH) {}` | 1.0-1.1 ms / 5.8-6.4 ms | 0.02 ms / 0.06-0.16 ms |
| `for (;;) { x = x + 1; }` | 1.3-1.9 ms / 6.6-8.3 ms | 0.02-0.04 ms / 0.08-0.18 ms |
| Tight loop calling a user function | 2.0-2.1 ms / 7.4-8.8 ms | 0.03 ms / 0.09-0.13 ms |
| Serial flood at 115200 baud | 0.07-0.11 ms / 0.7-1.6 ms | 0.01 ms / 0.05-0.07 ms |

Busy loops are the worst case: about 16k statements per frame; p99 spikes are GC from generator objects.
Memory is bounded: Serial text capped at 64k chars (oldest dropped, counted in `serialDropped`), solve cache
256 entries, TX queue compacted.
