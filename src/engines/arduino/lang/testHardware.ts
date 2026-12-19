import type { Hardware } from './hardware'

/** A board stand-in for interpreter tests: records writes, serves scripted reads, prints instantly. */
export class FakeHardware implements Hardware {
  log: string[] = []
  serial = ''
  modes = new Map<number, number>()
  levels = new Map<number, boolean>()
  /** digitalRead result per pin, as a function of simulated time. */
  inputs = new Map<number, (t: number) => number>()
  analog = new Map<number, number>()
  pulse: { value: number; delayUs: number } = { value: 0, delayUs: 0 }
  servos = new Map<number, number>()

  pinMode(_t: number, pin: number, mode: number) {
    this.modes.set(pin, mode)
  }
  digitalWrite(t: number, pin: number, high: boolean) {
    this.levels.set(pin, high)
    this.log.push(`${Math.round(t)} D${pin}=${high ? 1 : 0}`)
  }
  digitalRead(t: number, pin: number) {
    const f = this.inputs.get(pin)
    return f ? f(t) : 0
  }
  analogRead(_t: number, ch: number) {
    return this.analog.get(ch) ?? 0
  }
  analogWrite(t: number, pin: number, value: number) {
    this.log.push(`${Math.round(t)} PWM${pin}=${value}`)
  }
  tone(t: number, pin: number, f: number, d: number | null) {
    this.log.push(`${Math.round(t)} tone${pin}=${f}/${d}`)
  }
  noTone(t: number, pin: number) {
    this.log.push(`${Math.round(t)} noTone${pin}`)
  }
  pulseIn(t: number) {
    return { value: this.pulse.value, endUs: t + this.pulse.delayUs }
  }
  serialBegin() {}
  serialEnd() {}
  serialTryWrite(_t: number, b: number) {
    this.serial += String.fromCharCode(b)
    return 0
  }
  serialDrainedAt(t: number) {
    return t
  }
  servoAttach() {}
  servoWrite(_t: number, id: number, us: number) {
    this.servos.set(id, us)
  }
  servoDetach() {}
}
