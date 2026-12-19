/**
 * What the interpreter needs from the board. Times are absolute simulated microseconds. Pin
 * numbers are already validated (0-19, where 14-19 are A0-A5).
 */
export interface Hardware {
  pinMode(t: number, pin: number, mode: number): void
  digitalWrite(t: number, pin: number, high: boolean): void
  digitalRead(t: number, pin: number): number
  /** 0-1023 for analog channel 0-5. */
  analogRead(t: number, channel: number): number
  analogWrite(t: number, pin: number, value: number): void
  tone(t: number, pin: number, freqHz: number, durationMs: number | null): void
  noTone(t: number, pin: number): void
  /** Measures a pulse, starting at `t`. Returns the width in µs (0 on timeout) and when the call returns. */
  pulseIn(t: number, pin: number, level: number, timeoutUs: number): { value: number; endUs: number }
  serialBegin(t: number, baud: number): void
  serialEnd(t: number): void
  /** Queues one byte; returns 0 if it was accepted, else the time at which the TX buffer has room. */
  serialTryWrite(t: number, byte: number): number
  /** When the last queued byte will have left the UART. */
  serialDrainedAt(t: number): number
  servoAttach(t: number, servo: number, pin: number): void
  servoWrite(t: number, servo: number, pulseUs: number): void
  servoDetach(t: number, servo: number): void
}

/** Simulated time each kind of work costs. Estimates for a 16 MHz ATmega328P, not measured on hardware. */
export interface CostModel {
  /** Each statement and each loop-condition check. */
  statementUs: number
  /** Overhead of calling a user function. */
  callUs: number
  /** Arduino's main() between two loop() calls. */
  loopUs: number
  /** pinMode, digitalRead, digitalWrite (the Arduino core takes about 4 µs). */
  digitalIoUs: number
  /** analogRead: one ADC conversion takes about 112 µs. */
  analogReadUs: number
  analogWriteUs: number
  /** Putting one byte into the Serial TX buffer. */
  serialByteUs: number
}

export const DEFAULT_COSTS: CostModel = {
  statementUs: 1,
  callUs: 2,
  loopUs: 4,
  digitalIoUs: 4,
  analogReadUs: 112,
  analogWriteUs: 8,
  serialByteUs: 6,
}
