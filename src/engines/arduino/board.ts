import { IO_PINS, PWM_PERIOD_US, type UnoPinName } from './breadboard'
import {
  buildTopology,
  clamp,
  solveDc,
  type CircuitSpec,
  type Diagnostic,
  type Solution,
  type Source,
  type Topology,
} from './circuit'
import type { Hardware } from './lang/hardware'
import { normalizeCircuit } from './normalize'
import { Utf8Decoder } from './lang/print'
import { ELECTRICAL, isLed, SERVO_PULSE, ULTRASONIC, type PartSpec } from './parts'

export type PinMode = 'INPUT' | 'OUTPUT' | 'INPUT_PULLUP'
const MODES: PinMode[] = ['INPUT', 'OUTPUT', 'INPUT_PULLUP']

/** A periodic square wave on an output pin: high while ((t - phase0) mod period) < high. */
interface Wave {
  periodUs: number
  highUs: number
  phase0: number
  /** Tone with a duration: the pin goes low at this time. */
  untilUs: number | null
  kind: 'pwm' | 'tone' | 'servo'
  freqHz: number
}

interface PinState {
  mode: 0 | 1 | 2
  /** Output latch: HIGH when OUTPUT, pull-up enabled when INPUT. */
  port: boolean
  wave: Wave | null
}

interface ServoDevice {
  angle: number
  target: number
  lastUs: number
}

interface SonarDevice {
  trigHigh: boolean
  riseUs: number
  echoStart: number
  echoEnd: number
}

type SourceTag = { kind: 'supply'; pin: UnoPinName } | { kind: 'pin'; pin: UnoPinName } | { kind: 'echo'; partId: string }

export interface LedState {
  /** 0-1, from the time-averaged current (PWM dims it). */
  brightness: number
  currentMa: number
  peakCurrentMa: number
}

export interface PinSnapshot {
  mode: PinMode
  /** Time-averaged voltage. */
  voltage: number
  /** PWM duty (0-1) when analogWrite drives the pin. */
  pwmDuty: number | null
}

export interface PartSnapshot {
  type: PartSpec['type']
  led?: LedState
  servo?: { angle: number; powered: boolean }
  buzzer?: { sounding: boolean; frequencyHz: number | null }
  ultrasonic?: { powered: boolean; distanceCm: number }
  button?: { pressed: boolean }
  pot?: { value: number; wiperVolts: number }
}

export interface BoardSnapshot {
  powered: boolean
  boardLeds: { power: boolean; l: number; tx: boolean; rx: boolean }
  pins: Record<UnoPinName, PinSnapshot>
  parts: Record<string, PartSnapshot>
  diagnostics: Diagnostic[]
  serialText: string
  /** Characters dropped from the front of serialText to bound memory. */
  serialDropped: number
}

const SERIAL_BUFFER = 64
const SERIAL_TEXT_MAX = 64_000
const SERIAL_TEXT_KEEP = 48_000
const MAX_EDGES = 200_000
const CACHE_MAX = 256

/** The simulated Uno and everything on the bench. Implements the interpreter's Hardware interface. */
export class Board implements Hardware {
  private spec: CircuitSpec = { parts: [], wires: [] }
  private specIssues: Diagnostic[] = []
  private topo!: Topology
  private pins: PinState[] = []
  private readonly pressed = new Map<string, boolean>()
  private readonly potValue = new Map<string, number>()
  private readonly distance = new Map<string, number>()
  private readonly servoDev = new Map<string, ServoDevice>()
  private readonly sonar = new Map<string, SonarDevice>()
  private devicePowered = new Map<string, boolean>()
  /** Arduino pin numbers sitting on each node. */
  private ioOnNode = new Map<number, number[]>()
  private servoPin = new Map<number, number>()
  private version = 0
  private readonly cache = new Map<string, Solution>()
  private warm: Uint8Array | undefined
  private _powered = true
  private shortDiag: Diagnostic | null = null
  private serialNotBegun = false

  private serialBegun = false
  private byteUs = 1e7 / 9600
  private txQueue: { byte: number; doneAt: number }[] = []
  private txHead = 0
  private serialText = ''
  private serialDropped = 0
  private decoder = new Utf8Decoder()

  constructor(spec?: CircuitSpec) {
    this.resetPins()
    this.setCircuit(spec ?? { parts: [], wires: [] }, 0)
  }

  get powered(): boolean {
    return this._powered
  }

  get circuit(): CircuitSpec {
    return this.spec
  }

  // ----- circuit and live inputs -----

  /** Accepts untrusted data: invalid parts, wires and values are dropped or replaced and reported. */
  setCircuit(raw: CircuitSpec, t: number) {
    const { spec, issues } = normalizeCircuit(raw)
    this.spec = spec
    this.specIssues = issues
    const ids = new Set(spec.parts.map((p) => p.id))
    for (const m of [this.pressed, this.potValue, this.distance, this.servoDev, this.sonar]) {
      for (const id of [...m.keys()]) if (!ids.has(id)) m.delete(id)
    }
    for (const p of spec.parts) {
      if (p.type === 'button' && !this.pressed.has(p.id)) this.pressed.set(p.id, !!p.pressed)
      if (p.type === 'pot' && !this.potValue.has(p.id)) this.potValue.set(p.id, clamp(Math.round(p.potValue ?? 512), 0, 1023))
      if (p.type === 'ultrasonic' && !this.distance.has(p.id)) this.distance.set(p.id, p.distanceCm ?? 45)
      if (p.type === 'servo' && !this.servoDev.has(p.id)) this.servoDev.set(p.id, { angle: 90, target: 90, lastUs: t })
      if (p.type === 'ultrasonic' && !this.sonar.has(p.id)) {
        this.sonar.set(p.id, { trigHigh: false, riseUs: 0, echoStart: -1, echoEnd: -1 })
      }
    }
    this.rebuild(t)
  }

  setButton(id: string, pressed: boolean, t: number) {
    if (!this.pressed.has(id)) return
    this.pressed.set(id, pressed === true)
    this.rebuild(t)
  }

  setPot(id: string, value: number, t: number) {
    if (!this.potValue.has(id) || typeof value !== 'number' || !Number.isFinite(value)) return
    this.potValue.set(id, clamp(Math.round(value), 0, 1023))
    this.rebuild(t)
  }

  setDistance(id: string, cm: number, _t: number) {
    if (!this.distance.has(id) || typeof cm !== 'number' || !Number.isFinite(cm)) return
    this.distance.set(id, Math.max(0, cm))
  }

  private rebuild(t: number) {
    this.updateServos(t)
    this.topo = buildTopology(this.spec, { pressed: this.pressed, potValue: this.potValue })
    this.warm = undefined
    this.ioOnNode = new Map()
    IO_PINS.forEach((name, pin) => {
      const n = this.topo.pinNode[name]
      const list = this.ioOnNode.get(n) ?? []
      list.push(pin)
      this.ioOnNode.set(n, list)
    })
    this.devicePowered = new Map()
    this.bump()
    this.checkPower(t)
    this.onDrive(t)
  }

  /** A supply short trips the USB polyfuse: the board stays off until the circuit changes. */
  private checkPower(t: number) {
    this._powered = true
    this.shortDiag = null
    const { sol, tags } = this.solveWith(t, () => true)
    tags.forEach((tag, i) => {
      if (tag.kind !== 'supply') return
      const ma = sol.sourceAmps[i] * 1000
      if (ma > ELECTRICAL.supplyMaxMa && !this.shortDiag) {
        this.shortDiag = { kind: 'short', pin: tag.pin, currentMa: ma, message: `short circuit on ${tag.pin}: ${ma.toFixed(0)} mA` }
      }
    })
    if (this.shortDiag) {
      this._powered = false
      this.bump()
    }
  }

  private bump() {
    this.version++
    this.cache.clear()
  }

  // ----- reset -----

  /** Holds the MCU in reset: every pin back to INPUT, tone and servo pulses off, UART off. */
  resetMcu(t: number) {
    this.updateServos(t)
    // Bytes already sent by time t reach the monitor; the ones still queued are lost with the reset.
    this.drain(t)
    this.resetPins()
    this.servoPin.clear()
    this.serialBegun = false
    this.txQueue = []
    this.txHead = 0
    this.serialNotBegun = false
    this.decoder = new Utf8Decoder()
    this.bump()
    this.onDrive(t)
  }

  private resetPins() {
    this.pins = IO_PINS.map(() => ({ mode: 0, port: false, wave: null }))
  }

  clearSerial() {
    this.serialText = ''
    this.serialDropped = 0
  }

  // ----- Hardware: pins -----

  pinMode(t: number, pin: number, mode: number) {
    const p = this.pins[pin]
    p.mode = mode as 0 | 1 | 2
    if (mode === 0) p.port = false
    if (mode === 2) p.port = true
    if (mode !== 1) p.wave = null
    this.driveChanged(t)
  }

  digitalWrite(t: number, pin: number, high: boolean) {
    const p = this.pins[pin]
    p.port = high
    if (p.wave && p.wave.kind === 'pwm') p.wave = null
    this.driveChanged(t)
  }

  analogWrite(t: number, pin: number, value: number) {
    const p = this.pins[pin]
    p.mode = 1
    const v = clamp(value, 0, 255)
    const period = PWM_PERIOD_US[pin]
    if (v === 0 || v === 255 || period === undefined) {
      p.wave = null
      p.port = period === undefined ? v >= 128 : v === 255
    } else {
      p.wave = { kind: 'pwm', periodUs: period, highUs: (period * v) / 255, phase0: 0, untilUs: null, freqHz: 1e6 / period }
    }
    this.driveChanged(t)
  }

  digitalRead(t: number, pin: number): number {
    return this.levelAt(pin, t)
  }

  analogRead(t: number, channel: number): number {
    const sol = this.solveAt(t)
    const vref = sol.v[this.topo.pinNode['5V']]
    if (vref <= 0.1) return 0
    const v = sol.v[this.topo.pinNode[IO_PINS[14 + channel]]]
    return clamp(Math.floor((v / vref) * 1024), 0, 1023)
  }

  tone(t: number, pin: number, freqHz: number, durationMs: number | null) {
    const active = this.activeTonePin(t)
    if (active !== null && active !== pin) return
    const p = this.pins[pin]
    p.mode = 1
    if (freqHz <= 0) {
      p.wave = null
      p.port = false
    } else {
      const period = 1e6 / freqHz
      const keepPhase = p.wave?.kind === 'tone' ? p.wave.phase0 : t
      p.wave = {
        kind: 'tone',
        periodUs: period,
        highUs: period / 2,
        phase0: keepPhase,
        untilUs: durationMs && durationMs > 0 ? t + durationMs * 1000 : null,
        freqHz,
      }
    }
    this.driveChanged(t)
  }

  noTone(t: number, pin: number) {
    const p = this.pins[pin]
    if (p.wave?.kind === 'tone') p.wave = null
    p.port = false
    this.driveChanged(t)
  }

  private activeTonePin(t: number): number | null {
    for (let i = 0; i < this.pins.length; i++) {
      const w = this.pins[i].wave
      if (w?.kind === 'tone' && (w.untilUs === null || t < w.untilUs)) return i
    }
    return null
  }

  servoAttach(t: number, servo: number, pin: number) {
    this.servoPin.set(servo, pin)
    this.pins[pin].mode = 1
    this.driveChanged(t)
  }

  servoWrite(t: number, servo: number, pulseUs: number) {
    const pin = this.servoPin.get(servo)
    if (pin === undefined) return
    const p = this.pins[pin]
    p.wave = { kind: 'servo', periodUs: SERVO_PULSE.periodUs, highUs: pulseUs, phase0: 0, untilUs: null, freqHz: 50 }
    this.driveChanged(t)
  }

  servoDetach(t: number, servo: number) {
    const pin = this.servoPin.get(servo)
    if (pin === undefined) return
    this.servoPin.delete(servo)
    const p = this.pins[pin]
    if (p.wave?.kind === 'servo') p.wave = null
    this.driveChanged(t)
  }

  private driveChanged(t: number) {
    this.bump()
    this.onDrive(t)
  }

  /** Devices that react to signal edges or pulse widths: servo targets and the HC-SR04 trigger. */
  private onDrive(t: number) {
    if (this.servoDev.size) this.updateServos(t)
    for (const [id, s] of this.sonar) {
      const trig = this.topo.leadNode.get(id)?.TRIG
      const high = trig !== undefined && (this.ioOnNode.get(trig) ?? []).some((pin) => this.pinOutputHigh(pin, t))
      if (high && !s.trigHigh) s.riseUs = t
      if (!high && s.trigHigh && this._powered && this.isDevicePowered(id, t)) {
        if (t - s.riseUs >= ULTRASONIC.minTriggerUs && t >= s.echoEnd) {
          const cm = this.distance.get(id) ?? 45
          const width = cm <= ULTRASONIC.maxRangeCm ? cm * ULTRASONIC.usPerCm : ULTRASONIC.noEchoUs
          s.echoStart = t + ULTRASONIC.echoDelayUs
          s.echoEnd = s.echoStart + width
          this.bump()
        }
      }
      s.trigHigh = high
    }
  }

  private updateServos(t: number) {
    if (!this.topo) return
    for (const [id, d] of this.servoDev) {
      const dt = Math.max(0, t - d.lastUs) / 1e6
      const step = SERVO_PULSE.degPerSecond * dt
      if (Math.abs(d.target - d.angle) <= step) d.angle = d.target
      else d.angle += Math.sign(d.target - d.angle) * step
      d.lastUs = Math.max(d.lastUs, t)
      const sig = this.topo.leadNode.get(id)?.SIG
      if (sig === undefined || !this._powered || !this.isDevicePowered(id, t)) continue
      for (const pin of this.ioOnNode.get(sig) ?? []) {
        const w = this.pins[pin].wave
        if (this.pins[pin].mode === 1 && w?.kind === 'servo') {
          const k = (w.highUs - SERVO_PULSE.minUs) / (SERVO_PULSE.maxUs - SERVO_PULSE.minUs)
          d.target = clamp(k * 180, 0, 180)
        }
      }
    }
  }

  // ----- Hardware: pulseIn -----

  pulseIn(t: number, pin: number, level: number, timeoutUs: number): { value: number; endUs: number } {
    const end = t + timeoutUs
    const starts = [t, ...this.edgesBetween(t, end)]
    let state = 0
    let start = 0
    for (const s of starts) {
      const l = this.levelAt(pin, s)
      if (state === 0 && l !== level) state = 1
      if (state === 1 && l === level) {
        state = 2
        start = s
        continue
      }
      if (state === 2 && l !== level) return { value: Math.round(s - start), endUs: s }
    }
    return { value: 0, endUs: end }
  }

  /** Times in (t0, t1] where any time-varying source can change level. */
  private edgesBetween(t0: number, t1: number): number[] {
    const out: number[] = []
    for (const p of this.pins) {
      const w = p.wave
      if (!w || p.mode !== 1) continue
      const stop = w.untilUs === null ? t1 : Math.min(t1, w.untilUs)
      if (w.untilUs !== null && w.untilUs > t0 && w.untilUs <= t1) out.push(w.untilUs)
      let k = Math.floor((t0 - w.phase0) / w.periodUs)
      while (out.length < MAX_EDGES) {
        const rise = w.phase0 + k * w.periodUs
        if (rise > stop) break
        if (rise > t0) out.push(rise)
        const fall = rise + w.highUs
        if (fall > t0 && fall <= stop) out.push(fall)
        k++
      }
    }
    for (const s of this.sonar.values()) {
      if (s.echoStart > t0 && s.echoStart <= t1) out.push(s.echoStart)
      if (s.echoEnd > t0 && s.echoEnd <= t1) out.push(s.echoEnd)
    }
    out.sort((a, b) => a - b)
    return out.filter((x, i) => i === 0 || x !== out[i - 1])
  }

  // ----- Hardware: serial -----

  serialBegin(_t: number, baud: number) {
    this.serialBegun = true
    this.byteUs = 1e7 / Math.max(300, baud || 9600)
  }

  serialEnd(_t: number) {
    this.serialBegun = false
  }

  serialTryWrite(t: number, byte: number): number {
    if (!this._powered) return 0
    if (!this.serialBegun) {
      this.serialNotBegun = true
      return 0
    }
    this.drain(t)
    if (this.txQueue.length - this.txHead > SERIAL_BUFFER) return this.txQueue[this.txHead].doneAt
    const last = this.txQueue.length > this.txHead ? this.txQueue[this.txQueue.length - 1].doneAt : t
    this.txQueue.push({ byte, doneAt: Math.max(t, last) + this.byteUs })
    return 0
  }

  serialDrainedAt(t: number): number {
    return this.txQueue.length > this.txHead ? this.txQueue[this.txQueue.length - 1].doneAt : t
  }

  private drain(t: number) {
    let text = ''
    while (this.txHead < this.txQueue.length && this.txQueue[this.txHead].doneAt <= t) {
      const ch = this.decoder.push(this.txQueue[this.txHead++].byte)
      if (ch !== '\r') text += ch
    }
    if (this.txHead > 1024 && this.txHead * 2 > this.txQueue.length) {
      this.txQueue = this.txQueue.slice(this.txHead)
      this.txHead = 0
    }
    if (!text) return
    this.serialText += text
    if (this.serialText.length > SERIAL_TEXT_MAX) {
      const cut = this.serialText.length - SERIAL_TEXT_KEEP
      this.serialDropped += cut
      this.serialText = this.serialText.slice(cut)
    }
  }

  // ----- electrical solve -----

  private pinOutputHigh(pin: number, t: number): boolean {
    const p = this.pins[pin]
    if (p.mode !== 1) return false
    const w = p.wave
    if (!w) return p.port
    if (w.untilUs !== null && t >= w.untilUs) return false
    const ph = (((t - w.phase0) % w.periodUs) + w.periodUs) % w.periodUs
    return ph < w.highUs
  }

  private echoHigh(id: string, t: number): boolean {
    const s = this.sonar.get(id)!
    return t >= s.echoStart && t < s.echoEnd
  }

  private isDevicePowered(id: string, t: number): boolean {
    let p = this.devicePowered.get(id)
    if (p === undefined) {
      this.devicePowered.set(id, false)
      const { sol } = this.solveWith(t, (pin) => this.pinOutputHigh(pin, t))
      this.refreshDevicePower(sol)
      p = this.devicePowered.get(id) ?? false
    }
    return p
  }

  /** Updates which servos/sensors have enough supply; returns true if anything changed. */
  private refreshDevicePower(sol: Solution): boolean {
    let changed = false
    for (const part of this.spec.parts) {
      if (part.type !== 'servo' && part.type !== 'ultrasonic') continue
      const n = this.topo.leadNode.get(part.id)!
      const min = part.type === 'servo' ? ELECTRICAL.servoMinVolts : ELECTRICAL.ultrasonicMinVolts
      const on = this._powered && sol.v[n.VCC] - sol.v[n.GND] >= min
      if (this.devicePowered.get(part.id) !== on) {
        this.devicePowered.set(part.id, on)
        changed = true
      }
    }
    return changed
  }

  private solveWith(t: number, high: (pin: number) => boolean): { sol: Solution; tags: SourceTag[] } {
    const sources: Source[] = []
    const tags: SourceTag[] = []
    const E = ELECTRICAL
    const pn = this.topo.pinNode
    if (this._powered) {
      sources.push({ node: pn['5V'], volts: 5, ohms: E.supply5vOhms })
      tags.push({ kind: 'supply', pin: '5V' })
      sources.push({ node: pn['3V3'], volts: 3.3, ohms: E.supply3v3Ohms })
      tags.push({ kind: 'supply', pin: '3V3' })
      sources.push({ node: pn.VIN, volts: E.vinVolts, ohms: E.supplyVinOhms })
      tags.push({ kind: 'supply', pin: 'VIN' })
      this.pins.forEach((p, i) => {
        const name = IO_PINS[i]
        if (p.mode === 1) {
          sources.push({ node: pn[name], volts: high(i) ? 5 : 0, ohms: E.pinDriverOhms })
          tags.push({ kind: 'pin', pin: name })
        } else if (p.port) {
          sources.push({ node: pn[name], volts: 5, ohms: E.pullupOhms })
          tags.push({ kind: 'pin', pin: name })
        }
      })
      for (const id of this.sonar.keys()) {
        const echo = this.topo.leadNode.get(id)?.ECHO
        if (echo === undefined || !this.devicePowered.get(id)) continue
        sources.push({ node: echo, volts: this.echoHigh(id, t) ? 5 : 0, ohms: E.echoDriverOhms })
        tags.push({ kind: 'echo', partId: id })
      }
    }
    const sol = solveDc(this.topo, sources, this.warm)
    this.warm = sol.ledOn
    return { sol, tags }
  }

  /** Instantaneous solve at time t, cached by which time-varying sources are high. */
  private solveAt(t: number): Solution {
    let key = `${this.version}:`
    for (let i = 0; i < this.pins.length; i++) if (this.pins[i].wave) key += this.pinOutputHigh(i, t) ? '1' : '0'
    for (const id of this.sonar.keys()) key += this.echoHigh(id, t) ? 'E' : 'e'
    const hit = this.cache.get(key)
    if (hit) return hit
    let { sol } = this.solveWith(t, (pin) => this.pinOutputHigh(pin, t))
    if (this.refreshDevicePower(sol)) {
      sol = this.solveWith(t, (pin) => this.pinOutputHigh(pin, t)).sol
      this.bump()
      key = `${this.version}:${key.slice(key.indexOf(':') + 1)}`
    }
    if (this.cache.size >= CACHE_MAX) this.cache.clear()
    this.cache.set(key, sol)
    return sol
  }

  private levelAt(pin: number, t: number): number {
    const v = this.solveAt(t).v[this.topo.pinNode[IO_PINS[pin]]]
    return v >= ELECTRICAL.inputHighVolts ? 1 : 0
  }

  // ----- snapshot -----

  snapshot(t: number): BoardSnapshot {
    this.drain(t)
    this.updateServos(t)
    const topo = this.topo
    const E = ELECTRICAL

    // Time-average over the PWM/tone/servo phases: one solve per interval between duty breakpoints.
    const waves = this.pins.map((p, i) => (p.mode === 1 && p.wave ? this.dutyAt(i, t) : null))
    const cuts = [...new Set(waves.filter((d): d is number => d !== null && d > 0 && d < 1))].sort((a, b) => a - b)
    const bounds = [0, ...cuts, 1]
    const nLed = topo.leds.length
    const avgLed = new Float64Array(nLed)
    const peakLed = new Float64Array(nLed)
    const avgV = new Float64Array(topo.nodeCount)
    let lOn = 0
    const diags: Diagnostic[] = [...this.specIssues, ...topo.issues]
    if (this.shortDiag) diags.push(this.shortDiag)
    const peakSrc = new Map<string, { ma: number; tag: SourceTag }>()
    const buzzerDiff = new Map<string, number[]>()

    for (let k = 0; k + 1 < bounds.length; k++) {
      const w = bounds[k + 1] - bounds[k]
      const mid = (bounds[k] + bounds[k + 1]) / 2
      const { sol, tags } = this.solveWith(t, (pin) => {
        const d = waves[pin]
        return d === null ? this.pinOutputHigh(pin, t) : mid < d
      })
      for (let i = 0; i < nLed; i++) {
        avgLed[i] += sol.ledAmps[i] * w
        peakLed[i] = Math.max(peakLed[i], sol.ledAmps[i])
      }
      for (let i = 0; i < topo.nodeCount; i++) avgV[i] += sol.v[i] * w
      if (sol.v[topo.pinNode.D13] >= E.inputHighVolts) lOn += w
      tags.forEach((tag, i) => {
        const ma = Math.abs(sol.sourceAmps[i]) * 1000
        const key = tag.kind === 'echo' ? `echo:${tag.partId}` : `${tag.kind}:${tag.pin}`
        if (!peakSrc.has(key) || peakSrc.get(key)!.ma < ma) peakSrc.set(key, { ma, tag })
      })
      for (const part of this.spec.parts) {
        if (part.type !== 'buzzer') continue
        const n = topo.leadNode.get(part.id)!
        if (n['+'] === undefined || n['-'] === undefined) continue
        const list = buzzerDiff.get(part.id) ?? []
        list.push(sol.v[n['+']] - sol.v[n['-']])
        buzzerDiff.set(part.id, list)
      }
    }

    for (const { ma, tag } of peakSrc.values()) {
      if (tag.kind === 'pin' && ma > E.pinMaxMa) {
        diags.push({ kind: 'pin-overcurrent', pin: tag.pin, currentMa: ma, message: `pin ${tag.pin} carries ${ma.toFixed(0)} mA (max ${E.pinMaxMa} mA)` })
      }
    }

    const pins = {} as Record<UnoPinName, PinSnapshot>
    for (const name of Object.keys(topo.pinNode) as UnoPinName[]) {
      pins[name] = { mode: 'INPUT', voltage: avgV[topo.pinNode[name]], pwmDuty: null }
    }
    this.pins.forEach((p, i) => {
      const s = pins[IO_PINS[i]]
      s.mode = MODES[p.mode]
      if (p.mode === 1 && p.wave?.kind === 'pwm') s.pwmDuty = p.wave.highUs / p.wave.periodUs
    })

    const parts: Record<string, PartSnapshot> = {}
    const tonePin = this.activeTonePin(t)
    for (const part of this.spec.parts) {
      const snap: PartSnapshot = { type: part.type }
      const n = topo.leadNode.get(part.id)!
      if (isLed(part.type)) {
        const i = topo.leds.findIndex((l) => l.partId === part.id)
        const avg = i >= 0 ? avgLed[i] * 1000 : 0
        const peak = i >= 0 ? peakLed[i] * 1000 : 0
        snap.led = { brightness: clamp(avg / E.ledFullMa, 0, 1), currentMa: avg, peakCurrentMa: peak }
        if (peak > E.ledMaxMa) {
          diags.push({
            kind: 'led-overcurrent',
            partId: part.id,
            currentMa: peak,
            message: `LED ${part.id} draws ${peak.toFixed(0)} mA: add a current-limiting resistor`,
          })
        }
      } else if (part.type === 'servo') {
        const d = this.servoDev.get(part.id)!
        snap.servo = { angle: d.angle, powered: this._powered && this.isDevicePowered(part.id, t) }
      } else if (part.type === 'ultrasonic') {
        snap.ultrasonic = { powered: this._powered && this.isDevicePowered(part.id, t), distanceCm: this.distance.get(part.id) ?? 45 }
      } else if (part.type === 'button') {
        snap.button = { pressed: !!this.pressed.get(part.id) }
      } else if (part.type === 'pot') {
        snap.pot = { value: this.potValue.get(part.id) ?? 512, wiperVolts: n.SIG !== undefined ? avgV[n.SIG] : 0 }
      } else if (part.type === 'buzzer') {
        const diffs = buzzerDiff.get(part.id) ?? [0]
        const swing = Math.max(...diffs) - Math.min(...diffs)
        let freq: number | null = null
        if (swing >= E.buzzerOnVolts) {
          const driving = [n['+'], n['-']].flatMap((node) => this.ioOnNode.get(node) ?? [])
          const pin = driving.find((p) => p === tonePin) ?? driving.find((p) => this.pins[p].wave)
          freq = pin !== undefined ? (this.pins[pin].wave?.freqHz ?? null) : null
        }
        const dc = Math.min(...diffs.map(Math.abs)) >= E.buzzerOnVolts
        snap.buzzer = { sounding: swing >= E.buzzerOnVolts || dc, frequencyHz: freq }
      }
      parts[part.id] = snap
    }

    if (this.serialNotBegun) {
      diags.push({ kind: 'serial-not-begun', message: 'Serial.print was called before Serial.begin(): nothing was sent' })
    }

    return {
      powered: this._powered,
      boardLeds: {
        power: this._powered,
        l: this._powered ? lOn : 0,
        tx: this.txHead < this.txQueue.length,
        rx: false,
      },
      pins,
      parts,
      diagnostics: diags,
      serialText: this.serialText,
      serialDropped: this.serialDropped,
    }
  }

  /** Fraction of each period a waveform pin is high, or null for a steady pin. */
  private dutyAt(pin: number, t: number): number | null {
    const w = this.pins[pin].wave
    if (!w) return null
    if (w.untilUs !== null && t >= w.untilUs) return 0
    return w.highUs / w.periodUs
  }
}
