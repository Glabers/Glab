import { conv, type Prim } from './types'

export class SketchRuntimeError extends Error {
  readonly line: number
  constructor(message: string, line: number) {
    super(message)
    this.name = 'SketchRuntimeError'
    this.line = line
  }
}

const SIGNED = new Set<Prim>(['int16', 'int32', 'int8', 'char'])

/**
 * Applies a binary operator to two operands already converted to `p` (the operator's arithmetic
 * type) and wraps the result like the AVR does. Comparisons return 0 or 1.
 */
export function binaryOp(op: string, p: Prim, a: number, b: number, line: number): number {
  switch (op) {
    case '+':
      return conv(a + b, p)
    case '-':
      return conv(a - b, p)
    case '*':
      if (p === 'int32' || p === 'uint32') return conv(Math.imul(a, b), p)
      return conv(a * b, p)
    case '/':
      if (p === 'float') return Math.fround(a / b)
      if (b === 0) throw new SketchRuntimeError('division by zero', line)
      return conv(Math.trunc(a / b), p)
    case '%':
      if (b === 0) throw new SketchRuntimeError('division by zero (modulo)', line)
      return conv(a % b, p)
    case '&':
      return conv(a & b, p)
    case '|':
      return conv(a | b, p)
    case '^':
      return conv(a ^ b, p)
    case '<<':
      return conv(a << (b & 31), p)
    case '>>':
      return conv(SIGNED.has(p) ? a >> (b & 31) : a >>> (b & 31), p)
    case '==':
      return a === b ? 1 : 0
    case '!=':
      return a !== b ? 1 : 0
    case '<':
      return a < b ? 1 : 0
    case '>':
      return a > b ? 1 : 0
    case '<=':
      return a <= b ? 1 : 0
    case '>=':
      return a >= b ? 1 : 0
  }
  throw new SketchRuntimeError(`unknown operator '${op}'`, line)
}

export function stringCompare(op: string, a: string, b: string): number {
  switch (op) {
    case '==':
      return a === b ? 1 : 0
    case '!=':
      return a !== b ? 1 : 0
    case '<':
      return a < b ? 1 : 0
    case '>':
      return a > b ? 1 : 0
    case '<=':
      return a <= b ? 1 : 0
    default:
      return a >= b ? 1 : 0
  }
}

/** Deterministic 32-bit PRNG (mulberry32), so a seeded run repeats exactly. */
export function makeRandom(seed: number): { next(): number; seed(s: number): void } {
  let state = seed >>> 0
  return {
    next() {
      state = (state + 0x6d2b79f5) >>> 0
      let t = state
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) & 0x7fffffff
    },
    seed(s: number) {
      state = s >>> 0
    },
  }
}
