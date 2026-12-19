import { cDiv, cMul, polyClean, polyEvalComplex } from './poly.ts'
import type { Complex } from './types.ts'

/**
 * All complex roots of p (highest power first). Exact roots at s = 0 are split off first,
 * degrees 1-2 are solved in closed form, higher degrees by Durand-Kerner iteration.
 */
export function findRoots(p: readonly number[]): Complex[] {
  let cp = polyClean(p)
  const roots: Complex[] = []
  while (cp.length > 1 && cp[cp.length - 1] === 0) {
    roots.push({ re: 0, im: 0 })
    cp = cp.slice(0, -1)
  }
  const deg = cp.length - 1
  if (deg <= 0) return roots
  const monic = cp.map((c) => c / cp[0])
  if (deg === 1) return [...roots, { re: -monic[1], im: 0 }]
  if (deg === 2) return [...roots, ...quadraticRoots(monic[1], monic[2])]
  return [...roots, ...durandKerner(monic)]
}

function quadraticRoots(b: number, c: number): Complex[] {
  const d = b * b - 4 * c
  if (d >= 0) {
    // Avoids cancellation when b^2 >> 4c.
    const q = -0.5 * (b + Math.sign(b || 1) * Math.sqrt(d))
    const r1 = q
    const r2 = q !== 0 ? c / q : 0
    return [
      { re: Math.max(r1, r2), im: 0 },
      { re: Math.min(r1, r2), im: 0 },
    ]
  }
  const s = Math.sqrt(-d) / 2
  return [
    { re: -b / 2, im: s },
    { re: -b / 2, im: -s },
  ]
}

function durandKerner(monic: number[]): Complex[] {
  const deg = monic.length - 1
  let rad = 1
  for (let i = 1; i < monic.length; i++) rad = Math.max(rad, 1 + Math.abs(monic[i]))
  const roots: Complex[] = Array.from({ length: deg }, (_, k) => {
    const ang = (2 * Math.PI * k) / deg + 0.4
    return { re: 0.5 * rad * Math.cos(ang), im: 0.5 * rad * Math.sin(ang) }
  })
  for (let it = 0; it < 500; it++) {
    let maxStep = 0
    for (let k = 0; k < deg; k++) {
      const f = polyEvalComplex(monic, roots[k])
      let prod: Complex = { re: 1, im: 0 }
      for (let j = 0; j < deg; j++) {
        if (j === k) continue
        prod = cMul(prod, { re: roots[k].re - roots[j].re, im: roots[k].im - roots[j].im })
      }
      if (prod.re === 0 && prod.im === 0) prod = { re: 1e-12, im: 0 }
      const step = cDiv(f, prod)
      roots[k] = { re: roots[k].re - step.re, im: roots[k].im - step.im }
      maxStep = Math.max(maxStep, Math.hypot(step.re, step.im) / Math.max(1, Math.hypot(roots[k].re, roots[k].im)))
    }
    if (maxStep < 1e-14) break
  }
  // Snap numerically-real roots so a real pole doesn't show a 1e-17 imaginary part.
  return roots
    .filter((r) => Number.isFinite(r.re) && Number.isFinite(r.im))
    .map((r) => (Math.abs(r.im) < 1e-9 * Math.max(1, Math.abs(r.re)) ? { re: r.re, im: 0 } : r))
}
