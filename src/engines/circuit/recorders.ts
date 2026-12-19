import type { Part } from './parts.ts'
import type { CircuitFrame } from './simulator.ts'

/** Fixed-capacity FIFO: pushing past capacity drops the oldest sample. */
export class RingBuffer<T> {
  readonly capacity: number
  private items: T[] = []
  private start = 0

  constructor(capacity: number) {
    this.capacity = Math.max(1, Math.floor(capacity))
  }

  get length(): number {
    return this.items.length
  }

  push(item: T): void {
    if (this.items.length < this.capacity) {
      this.items.push(item)
      return
    }
    this.items[this.start] = item
    this.start = (this.start + 1) % this.capacity
  }

  clear(): void {
    this.items = []
    this.start = 0
  }

  /** Samples oldest first. */
  toArray(): T[] {
    return this.items.slice(this.start).concat(this.items.slice(0, this.start))
  }
}

export interface ScopeSample {
  t: number
  /** Voltage across the part (pin 1 - pin 2), or the output voltage for an op-amp. */
  v: number
  /** The part's main current (PartReading.i). */
  i: number
}

export const SCOPE_CAPACITY = 360
export const LOGIC_ANALYZER_CAPACITY = 260

/** Part types the analog scope picks by default when nothing is probed, in order of preference by board order. */
export const SCOPE_DEFAULT_TYPES = new Set(['capacitor', 'inductor', 'resistor', 'led', 'diode', 'opamp', 'lamp'])

/** First part on the board worth showing on the scope when the user hasn't picked one. */
export function defaultScopeTarget(parts: readonly Part[]): Part | undefined {
  return parts.find((p) => SCOPE_DEFAULT_TYPES.has(p.type))
}

export function createScope(capacity = SCOPE_CAPACITY): RingBuffer<ScopeSample> {
  return new RingBuffer<ScopeSample>(capacity)
}

/** Appends one sample of `part` from the frame; returns false when the part is not in the frame. */
export function recordScope(buf: RingBuffer<ScopeSample>, frame: CircuitFrame, part: Part): boolean {
  const r = frame.parts.get(part.id)
  if (!r) return false
  const v = part.type === 'opamp' ? (r.v[2] ?? 0) : (r.v[0] ?? 0) - (r.v[1] ?? 0)
  buf.push({ t: frame.time, v, i: r.i })
  return true
}

export interface ScopeStats {
  vMax: number
  vMin: number
  vpp: number
  iPeak: number
  iRms: number
}

/** Readouts shown under the scope trace. Zeros for an empty buffer. */
export function scopeStats(samples: readonly ScopeSample[]): ScopeStats {
  if (!samples.length) return { vMax: 0, vMin: 0, vpp: 0, iPeak: 0, iRms: 0 }
  let vMax = -Infinity
  let vMin = Infinity
  let iPeak = 0
  let sq = 0
  for (const s of samples) {
    vMax = Math.max(vMax, s.v)
    vMin = Math.min(vMin, s.v)
    iPeak = Math.max(iPeak, Math.abs(s.i))
    sq += s.i * s.i
  }
  return { vMax, vMin, vpp: vMax - vMin, iPeak, iRms: Math.sqrt(sq / samples.length) }
}

export interface LogicSample {
  t: number
  /** 0/1 per tracked part id. */
  channels: Record<string, 0 | 1>
}

/** Parts the logic analyzer tracks: inputs, clocks, output lamps, 555 output and stored flip-flop state. */
export const LOGIC_ANALYZER_TYPES = new Set(['logic_in', 'clock', 'logic_probe', 'timer555', 'dff', 'jkff', 'srlatch'])

export function createLogicAnalyzer(capacity = LOGIC_ANALYZER_CAPACITY): RingBuffer<LogicSample> {
  return new RingBuffer<LogicSample>(capacity)
}

export function recordLogic(buf: RingBuffer<LogicSample>, frame: CircuitFrame, parts: readonly Part[]): void {
  const channels: Record<string, 0 | 1> = {}
  for (const p of parts) {
    if (!LOGIC_ANALYZER_TYPES.has(p.type)) continue
    const r = frame.parts.get(p.id)
    if (r) channels[p.id] = r.logic ? 1 : 0
  }
  buf.push({ t: frame.time, channels })
}
