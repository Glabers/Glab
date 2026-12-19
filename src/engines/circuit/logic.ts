import {
  LOGIC_HIGH_THRESHOLD,
  LOGIC_HIGH_V,
  LOGIC_LOW_THRESHOLD,
  LOGIC_LOW_V,
  LOGIC_MID_V,
} from './constants.ts'
import type { Netlist } from './netlist.ts'
import type { Part } from './parts.ts'
import type { PartState } from './state.ts'

/** A logic output modelled as a voltage source v behind LOGIC_ROUT, tied to MNA node `node`. */
export interface Driver {
  node: number
  key: string
  v: number
  part: number
  pin: number
}

export interface LogicContext {
  net: Netlist
  stateOf: (partIndex: number) => PartState
  /** Voltage of an MNA node from the last solution; the reference reads 0. */
  nodeV: (node: number) => number
  /** Time used by clocks. */
  clockTime: number
  /** Logic input levels that replace Part.logicState (truth table sweep). */
  inputOverrides?: ReadonlyMap<string, boolean>
}

const level = (b: boolean) => (b ? LOGIC_HIGH_V : LOGIC_LOW_V)

export function clockLevel(frequency: number, time: number): boolean {
  const period = 1 / Math.max(0.05, Number.isFinite(frequency) ? frequency : 1)
  const phase = ((time % period) + period) % period
  return phase < period / 2
}

/** Segment bits a..g (bit 6 = a, bit 0 = g) for the hex digits 0..F. */
export const SEVEN_SEGMENT_MAP: readonly number[] = [
  0b1111110, 0b0110000, 0b1101101, 0b1111001, 0b0110011, 0b1011011, 0b1011111, 0b1110000, 0b1111111, 0b1111011,
  0b1110111, 0b0011111, 0b1001110, 0b0111101, 0b1001111, 0b1000111,
]

/** BCD/hex value from the four input voltages (weights 1, 2, 4, 8) and its segment pattern. */
export function decodeSevenSegment(v: readonly number[]): { value: number; segments: number } {
  let value = 0
  for (let b = 0; b < 4; b++) if ((v[b] ?? 0) >= LOGIC_MID_V) value |= 1 << b
  return { value, segments: SEVEN_SEGMENT_MAP[value] }
}

/**
 * Updates the state of every digital part from the voltages of the last solution and returns the
 * output drivers to stamp for the next solve. Each logic stage therefore adds one sub-step of delay.
 */
export function evaluateLogic(ctx: LogicContext): Driver[] {
  const { net } = ctx
  const drivers: Driver[] = []
  const parts = net.parts

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    const nodes = net.pinNodes[i]
    const keys = net.pinKeys[i]
    const pinV = (k: number) => ctx.nodeV(nodes[k])
    const st = () => ctx.stateOf(i)
    const read = (k: number): boolean => {
      const s = st()
      const v = pinV(k)
      let b: boolean
      if (v >= LOGIC_HIGH_THRESHOLD) b = true
      else if (v <= LOGIC_LOW_THRESHOLD) b = false
      else b = s.inBits[k] ?? v >= LOGIC_MID_V
      s.inBits[k] = b
      return b
    }
    const drive = (k: number, v: number) => drivers.push({ node: nodes[k], key: keys[k], v, part: i, pin: k })

    switch (p.type) {
      case 'logic_in': {
        const s = st()
        s.out = ctx.inputOverrides?.get(net.keys[i]) ?? p.logicState
        drive(0, level(s.out))
        break
      }
      case 'clock': {
        const s = st()
        s.out = clockLevel(p.frequency, ctx.clockTime)
        drive(0, level(s.out))
        break
      }
      case 'not':
      case 'buffer': {
        const a = read(0)
        const s = st()
        s.out = p.type === 'not' ? !a : a
        drive(1, level(s.out))
        break
      }
      case 'and':
      case 'or':
      case 'nand':
      case 'nor':
      case 'xor':
      case 'xnor': {
        const a = read(0)
        const b = read(1)
        const s = st()
        s.out = gate(p, a, b)
        drive(2, level(s.out))
        break
      }
      case 'srlatch': {
        const sIn = read(0)
        const rIn = read(1)
        const s = st()
        if (sIn && !rIn) s.q = true
        else if (!sIn && rIn) s.q = false
        drive(2, level(s.q))
        drive(3, level(!s.q))
        break
      }
      case 'dff': {
        const d = read(0)
        const clk = read(1)
        const s = st()
        if (clk && !s.prevClk) s.q = d
        s.prevClk = clk
        drive(2, level(s.q))
        drive(3, level(!s.q))
        break
      }
      case 'jkff': {
        const j = read(0)
        const clk = read(1)
        const k = read(2)
        const s = st()
        if (clk && !s.prevClk) {
          if (j && k) s.q = !s.q
          else if (j) s.q = true
          else if (k) s.q = false
        }
        s.prevClk = clk
        drive(3, level(s.q))
        drive(4, level(!s.q))
        break
      }
      case 'mux2': {
        const d0 = read(0)
        const d1 = read(1)
        const sel = read(2)
        const s = st()
        s.out = sel ? d1 : d0
        drive(3, level(s.out))
        break
      }
      case 'timer555': {
        const s = st()
        const att = net.pinAttached[i]
        const vGnd = pinV(0)
        const vTrig = pinV(1)
        const vRst = pinV(3)
        const vCtrl = pinV(4)
        const vThrs = pinV(5)
        const vVccRaw = pinV(7)
        // Powered, CTRL is a real node of the internal 5k/5k/5k divider (stamped in the simulator).
        // Unpowered, the 555 still runs from an assumed 5 V supply, as in the prototype.
        const powered = att[7] && vVccRaw > vGnd + 1.0
        const vVcc = powered ? vVccRaw : vGnd + 5.0
        const span = Math.max(1.0, vVcc - vGnd)
        const useCtrl = powered || att[4]
        const upper = useCtrl ? vCtrl : vGnd + (2 / 3) * span
        const lower = useCtrl ? vGnd + (vCtrl - vGnd) * 0.5 : vGnd + (1 / 3) * span
        // Reset wins, then a low trigger (output stays high while TRIG < 1/3), then threshold.
        if (att[3] && vRst - vGnd < 0.7) s.q = false
        else if (vTrig < lower) s.q = true
        else if (vThrs > upper) s.q = false
        s.out = s.q
        drive(2, s.q ? vVcc : vGnd)
        break
      }
      default:
        break
    }
  }
  return drivers
}

function gate(p: Part, a: boolean, b: boolean): boolean {
  switch (p.type) {
    case 'and':
      return a && b
    case 'or':
      return a || b
    case 'nand':
      return !(a && b)
    case 'nor':
      return !(a || b)
    case 'xor':
      return a !== b
    default:
      return a === b
  }
}
