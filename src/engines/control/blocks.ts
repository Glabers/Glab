import { parseCoefficients, polyClean, polyIsZero, ratEvalComplex } from './poly.ts'
import type { BlockOf, BlockParamsByType, BlockType, Complex, ControlBlock, Issue, Rational } from './types.ts'

export const BLOCK_DEFAULTS: { [T in BlockType]: BlockParamsByType[T] } = {
  step: { wave: 'step', amp: 1, tStart: 0.2, freq: 0.4 },
  disturb: { amp: 0.4, tStart: 4.5, dur: 0.8 },
  sum: { signs: [1, -1] },
  scope: {},
  gain: { k: 1.5 },
  pid: { kp: 2.0, ki: 1.2, kd: 0.35, N: 12 },
  leadlag: { k: 1.0, tz: 0.8, tp: 0.2 },
  firstorder: { k: 1.0, tau: 1.0 },
  secondorder: { k: 1.0, wn: 2.2, zeta: 0.35 },
  tf: { numStr: '1', denStr: '1, 2, 1' },
  integrator: { k: 1.0 },
  deriv: { k: 1.0, tau: 0.15 },
  sensor: { k: 1.0, tau: 0.0 },
  delay: { td: 0.5 },
  sat: { satMin: -2, satMax: 2 },
  relay: { amp: 1.0, dead: 0.05 },
}

export const BLOCK_TYPES = Object.keys(BLOCK_DEFAULTS) as BlockType[]

export function isBlockType(v: unknown): v is BlockType {
  return typeof v === 'string' && Object.hasOwn(BLOCK_DEFAULTS, v)
}

export function createBlock<T extends BlockType>(
  type: T,
  id: string,
  overrides: Partial<BlockParamsByType[T]> = {},
): BlockOf<T> {
  // Copy array params (sum signs) so blocks never share the defaults' arrays.
  const defaults = Object.fromEntries(
    Object.entries(BLOCK_DEFAULTS[type]).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]),
  )
  return { ...defaults, ...overrides, id, type } as BlockOf<T>
}

/** Ramp source rises by 0.25 * amp per second (as in the original prototype). */
export const RAMP_SLOPE_PER_AMP = 0.25
/** Impulse source: rectangular pulse of this width with area = amp. */
export const IMPULSE_WIDTH = 0.08

export function inputCount(b: ControlBlock): number {
  if (b.type === 'step' || b.type === 'disturb') return 0
  if (b.type === 'sum') return Math.max(1, b.signs?.length ?? 2)
  return 1
}

export function outputCount(b: ControlBlock): number {
  return b.type === 'scope' ? 0 : 1
}

export function isSource(b: ControlBlock): boolean {
  return b.type === 'step' || b.type === 'disturb'
}

/** Blocks the transfer-function analysis can only linearise (taken as unit gain). */
export function isNonlinear(b: ControlBlock): boolean {
  return b.type === 'sat' || b.type === 'relay'
}

/** Weight of a connection into port `port` of block b: the sign for a summing junction, else 1. */
export function inputWeight(b: ControlBlock, port: number): number {
  if (b.type !== 'sum') return 1
  const s = b.signs?.[port]
  return typeof s === 'number' && Number.isFinite(s) ? s : 1
}

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

/** Padé approximant of e^(-s*td) of the given order (1-4). */
export function padeDelay(td: number, order = 1): Rational {
  const n = Math.min(4, Math.max(1, Math.round(order)))
  // e^(-sT) ~ sum c_k (-sT)^k / sum c_k (sT)^k, c_k = (2n-k)! n! / ((2n)! k! (n-k)!)
  const fact = (k: number): number => (k <= 1 ? 1 : k * fact(k - 1))
  const c = Array.from({ length: n + 1 }, (_, k) => (fact(2 * n - k) * fact(n)) / (fact(2 * n) * fact(k) * fact(n - k)))
  const numP: number[] = []
  const denP: number[] = []
  for (let k = n; k >= 0; k--) {
    numP.push(c[k] * (-td) ** k)
    denP.push(c[k] * td ** k)
  }
  return { num: numP, den: denP }
}

export interface BlockTfOptions {
  padeOrder?: number
}

export interface BlockTf {
  tf: Rational
  issues: Issue[]
}

/**
 * Linear transfer function of a block. Sources, sums, scopes and nonlinear blocks
 * are unit gain here; delays use a Padé approximant.
 */
export function blockToTf(b: ControlBlock, opts: BlockTfOptions = {}): BlockTf {
  const issues: Issue[] = []
  const one: Rational = { num: [1], den: [1] }
  let tf: Rational
  switch (b.type) {
    case 'gain':
      tf = { num: [num(b.k, 1)], den: [1] }
      break
    case 'firstorder':
      tf = { num: [num(b.k, 1)], den: [Math.max(1e-4, num(b.tau, 1)), 1] }
      break
    case 'secondorder': {
      const wn = Math.max(0.05, num(b.wn, 2))
      const z = num(b.zeta, 0.4)
      tf = { num: [num(b.k, 1) * wn * wn], den: [1, 2 * z * wn, wn * wn] }
      break
    }
    case 'pid': {
      const kp = num(b.kp, 1)
      const ki = num(b.ki, 0)
      const kd = num(b.kd, 0)
      const N = Math.max(1, num(b.N, 12))
      // Kp + Ki/s + Kd*N*s/(s+N), with the factors that cancel exactly removed.
      if (kd === 0) tf = ki === 0 ? { num: [kp], den: [1] } : { num: [kp, ki], den: [1, 0] }
      else if (ki === 0) tf = { num: [kp + kd * N, kp * N], den: [1, N] }
      else tf = { num: [kp + kd * N, kp * N + ki, ki * N], den: [1, N, 0] }
      break
    }
    case 'leadlag': {
      const k = num(b.k, 1)
      tf = { num: [k * num(b.tz, 0.8), k], den: [Math.max(1e-4, num(b.tp, 0.2)), 1] }
      break
    }
    case 'integrator':
      tf = { num: [num(b.k, 1)], den: [1, 0] }
      break
    case 'deriv':
      tf = { num: [num(b.k, 1), 0], den: [Math.max(0.01, num(b.tau, 0.1)), 1] }
      break
    case 'sensor': {
      const tau = num(b.tau, 0)
      tf = tau > 0.001 ? { num: [num(b.k, 1)], den: [tau, 1] } : { num: [num(b.k, 1)], den: [1] }
      break
    }
    case 'tf': {
      const n = parseCoefficients(b.numStr, [1])
      const d = parseCoefficients(b.denStr, [1, 1])
      if (!n.ok || !d.ok) {
        issues.push({
          code: 'invalidCoefficients',
          blockId: b.id,
          message: `Invalid coefficients (${[...n.badTokens, ...d.badTokens].join(' ') || 'empty or all zero'}); using the default`,
        })
      }
      tf = { num: n.coeffs, den: d.coeffs }
      break
    }
    case 'delay': {
      const td = Math.max(0, num(b.td, 0))
      tf = td > 1e-6 ? padeDelay(td, opts.padeOrder ?? 1) : one
      break
    }
    default:
      tf = one
  }
  tf = { num: polyClean(tf.num), den: polyClean(tf.den) }
  if (polyIsZero(tf.den)) {
    issues.push({ code: 'zeroDenominator', blockId: b.id, message: 'Denominator is zero' })
  }
  return { tf, issues }
}

export function delayTime(b: ControlBlock): number {
  return b.type === 'delay' ? Math.max(0, num(b.td, 0)) : 0
}

/** Exact frequency response G(jw): the delay is e^(-jw*td), not its Padé approximant. */
export function blockFrequencyResponse(b: ControlBlock, w: number): Complex {
  if (b.type === 'delay') {
    const td = delayTime(b)
    return { re: Math.cos(w * td), im: -Math.sin(w * td) }
  }
  return ratEvalComplex(blockToTf(b).tf, { re: 0, im: w })
}
