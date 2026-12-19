// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseCoefficients, polyAdd, polyMul, polySub, polyToString, ratAdd, ratDiv, ratMul } from './poly.ts'
import { findRoots } from './roots.ts'

describe('polynomials', () => {
  it('adds, subtracts and multiplies with highest power first', () => {
    expect(polyAdd([1, 2], [1, 0, 3])).toEqual([1, 1, 5])
    expect(polySub([1, 2, 3], [1, 0, 0])).toEqual([2, 3])
    expect(polyMul([1, 1], [1, -1])).toEqual([1, 0, -1])
  })

  it('does rational arithmetic', () => {
    const a = { num: [1], den: [1, 1] }
    const b = { num: [2], den: [1, 2] }
    expect(ratAdd(a, b)).toEqual({ num: [3, 4], den: [1, 3, 2] })
    expect(ratMul(a, b)).toEqual({ num: [2], den: [1, 3, 2] })
    // (1/(s+1)) / (2/(s+2)) = (s+2) / (2s+2), normalised to monic denominator
    expect(ratDiv(a, b)).toEqual({ num: [0.5, 1], den: [1, 1] })
  })

  it('parses coefficient strings and rejects bad input with a fallback', () => {
    expect(parseCoefficients('1, 2 1', [1])).toEqual({ ok: true, coeffs: [1, 2, 1], badTokens: [] })
    expect(parseCoefficients('0 0 1;3', [1]).coeffs).toEqual([1, 3])
    expect(parseCoefficients('1, x, 2', [9])).toEqual({ ok: false, coeffs: [9], badTokens: ['x'] })
    expect(parseCoefficients('', [1, 1]).ok).toBe(false)
    expect(parseCoefficients('0, 0', [1, 1]).ok).toBe(false)
    expect(parseCoefficients(undefined, [1]).coeffs).toEqual([1])
  })

  it('formats polynomials', () => {
    expect(polyToString([1, -2, 0.5])).toBe('s^2 - 2s + 0.5')
    expect(polyToString([-1, 0, 3])).toBe('-s^2 + 3')
    expect(polyToString([0])).toBe('0')
  })
})

describe('findRoots', () => {
  const sorted = (rs: { re: number; im: number }[]) => [...rs].sort((a, b) => a.re - b.re || a.im - b.im)

  it('finds known real roots of a cubic and quartic', () => {
    // (s+1)(s+2)(s+3)
    const r3 = sorted(findRoots([1, 6, 11, 6]))
    r3.forEach((r, i) => {
      expect(r.re).toBeCloseTo(-3 + i, 9)
      expect(r.im).toBe(0)
    })
    // (s+1)(s+2)(s+3)(s+4)
    const r4 = sorted(findRoots([1, 10, 35, 50, 24]))
    r4.forEach((r, i) => expect(r.re).toBeCloseTo(-4 + i, 8))
  })

  it('finds complex pairs and exact roots at zero', () => {
    // s (s^2 + 2s + 5) (s + 10): roots 0, -1 +- 2j, -10
    const r = sorted(findRoots(polyMul(polyMul([1, 0], [1, 2, 5]), [1, 10])))
    expect(r[0].re).toBeCloseTo(-10, 9)
    expect(r[1]).toMatchObject({ re: expect.closeTo(-1, 9), im: expect.closeTo(-2, 9) })
    expect(r[2]).toMatchObject({ re: expect.closeTo(-1, 9), im: expect.closeTo(2, 9) })
    expect(r[3]).toEqual({ re: 0, im: 0 })
    // Double root at the origin (two integrators) must come out exact, not ~1e-8 off.
    expect(sorted(findRoots([1, 3, 0, 0])).slice(1)).toEqual([
      { re: 0, im: 0 },
      { re: 0, im: 0 },
    ])
  })

  it('handles a quadratic with widely spread roots without cancellation', () => {
    // (s + 1e-6)(s + 1e6)
    const r = sorted(findRoots([1, 1e6 + 1e-6, 1]))
    expect(r[0].re / -1e6).toBeCloseTo(1, 9)
    expect(r[1].re / -1e-6).toBeCloseTo(1, 9)
  })
})
