import type { Complex, Poly, Rational } from './types.ts'

/** Sums that cancel to below this fraction of their parts are rounding noise, taken as exact zero. */
const CANCEL_TOL = 1e-13

/**
 * Drops leading exact-zero coefficients; never returns an empty array. Small coefficients are
 * real (e.g. tau^5 = 1e-15 for five fast poles), so only true zeros are removed.
 */
export function polyClean(p: readonly number[]): Poly {
  let i = 0
  while (i < p.length - 1 && p[i] === 0) i++
  return p.length ? p.slice(i) : [0]
}

export function polyAdd(a: readonly number[], b: readonly number[]): Poly {
  const n = Math.max(a.length, b.length)
  const out = new Array<number>(n).fill(0)
  const mag = new Array<number>(n).fill(0)
  for (let i = 0; i < a.length; i++) {
    out[n - a.length + i] += a[i]
    mag[n - a.length + i] += Math.abs(a[i])
  }
  for (let i = 0; i < b.length; i++) {
    out[n - b.length + i] += b[i]
    mag[n - b.length + i] += Math.abs(b[i])
  }
  for (let i = 0; i < n; i++) if (Math.abs(out[i]) <= CANCEL_TOL * mag[i]) out[i] = 0
  return polyClean(out)
}

export function polyScale(a: readonly number[], k: number): Poly {
  return polyClean(a.map((v) => v * k))
}

export function polySub(a: readonly number[], b: readonly number[]): Poly {
  return polyAdd(a, polyScale(b, -1))
}

export function polyMul(a: readonly number[], b: readonly number[]): Poly {
  const out = new Array<number>(a.length + b.length - 1).fill(0)
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j]
  }
  return polyClean(out)
}

export function polyDegree(p: readonly number[]): number {
  return polyClean(p).length - 1
}

export function polyIsZero(p: readonly number[]): boolean {
  return p.every((c) => c === 0)
}

/** Evaluates p at the complex point s (Horner). */
export function polyEvalComplex(p: readonly number[], s: Complex): Complex {
  let re = 0
  let im = 0
  for (const c of p) {
    const nr = re * s.re - im * s.im + c
    im = re * s.im + im * s.re
    re = nr
  }
  return { re, im }
}

export function polyEval(p: readonly number[], x: number): number {
  let v = 0
  for (const c of p) v = v * x + c
  return v
}

export function ratAdd(a: Rational, b: Rational): Rational {
  return { num: polyAdd(polyMul(a.num, b.den), polyMul(b.num, a.den)), den: polyMul(a.den, b.den) }
}

export function ratSub(a: Rational, b: Rational): Rational {
  return { num: polySub(polyMul(a.num, b.den), polyMul(b.num, a.den)), den: polyMul(a.den, b.den) }
}

export function ratMul(a: Rational, b: Rational): Rational {
  return { num: polyMul(a.num, b.num), den: polyMul(a.den, b.den) }
}

export function ratDiv(a: Rational, b: Rational): Rational {
  return ratNormalize({ num: polyMul(a.num, b.den), den: polyMul(a.den, b.num) })
}

/** Scales so the denominator's leading coefficient is 1. Common factors are kept. */
export function ratNormalize(r: Rational): Rational {
  const num = polyClean(r.num)
  const den = polyClean(r.den)
  const lead = den[0]
  if (lead === 0) return { num, den }
  return { num: num.map((v) => v / lead), den: den.map((v) => v / lead) }
}

export function ratEvalComplex(r: Rational, s: Complex): Complex {
  return cDiv(polyEvalComplex(r.num, s), polyEvalComplex(r.den, s))
}

export function cMul(a: Complex, b: Complex): Complex {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }
}

export function cDiv(a: Complex, b: Complex): Complex {
  const d = b.re * b.re + b.im * b.im
  if (d === 0) return { re: Number.POSITIVE_INFINITY, im: 0 }
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d }
}

export interface ParsedCoefficients {
  ok: boolean
  coeffs: Poly
  /** Tokens that are not finite numbers. */
  badTokens: string[]
}

/**
 * Parses "1, 2 1" / "1;2;1" into [1, 2, 1]. Empty input, a non-numeric token or an
 * all-zero list is not ok, and returns the fallback.
 */
export function parseCoefficients(str: string | null | undefined, fallback: readonly number[]): ParsedCoefficients {
  const tokens = String(str ?? '')
    .split(/[\s,;]+/)
    .filter((t) => t.length > 0)
  const badTokens = tokens.filter((t) => !Number.isFinite(Number(t)))
  const nums = tokens.map(Number)
  if (!tokens.length || badTokens.length || polyIsZero(nums)) {
    return { ok: false, coeffs: fallback.slice(), badTokens }
  }
  return { ok: true, coeffs: polyClean(nums), badTokens }
}

function fmtCoef(v: number, digits: number): string {
  const a = Math.abs(v)
  if (a >= 100) return a.toFixed(0)
  return String(Number(a.toFixed(digits)))
}

/** Human-readable form, e.g. "2s^2 - s + 0.5". */
export function polyToString(p: readonly number[], digits = 3): string {
  const cp = polyClean(p)
  const deg = cp.length - 1
  const parts: string[] = []
  for (let i = 0; i < cp.length; i++) {
    const c = cp[i]
    const pw = deg - i
    if (Math.abs(c) < 10 ** -(digits + 1) && cp.length > 1) continue
    const sign = c < 0 ? (parts.length ? ' - ' : '-') : parts.length ? ' + ' : ''
    const mag = pw > 0 && Math.abs(Math.abs(c) - 1) < 10 ** -(digits + 1) ? '' : fmtCoef(c, digits)
    const sPart = pw === 0 ? '' : pw === 1 ? 's' : `s^${pw}`
    parts.push(`${sign}${mag}${sPart}`)
  }
  return parts.length ? parts.join('') : '0'
}
