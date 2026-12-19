/** Pivots smaller than this mark the matrix singular. GMIN (1e-11) stays above it, so floating nodes are not flagged. */
export const PIVOT_EPS = 1e-13

/**
 * Solves A x = b by Gaussian elimination with partial pivoting. A (row-major n x n) and b are overwritten.
 * A column without a usable pivot is skipped and its unknown set to 0, so the rest of the circuit still
 * gets values; the return value is true when that happened.
 */
export function solveDense(a: Float64Array, b: Float64Array, n: number, out: Float64Array): boolean {
  let singular = false
  for (let col = 0; col < n; col++) {
    let piv = col
    let max = Math.abs(a[col * n + col])
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(a[r * n + col])
      if (v > max) {
        max = v
        piv = r
      }
    }
    if (max < PIVOT_EPS) {
      singular = true
      continue
    }
    if (piv !== col) {
      for (let k = col; k < n; k++) {
        const t = a[col * n + k]
        a[col * n + k] = a[piv * n + k]
        a[piv * n + k] = t
      }
      const t = b[col]
      b[col] = b[piv]
      b[piv] = t
    }
    const d = a[col * n + col]
    for (let r = col + 1; r < n; r++) {
      const f = a[r * n + col] / d
      if (f === 0) continue
      for (let k = col; k < n; k++) a[r * n + k] -= f * a[col * n + k]
      b[r] -= f * b[col]
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]
    for (let k = i + 1; k < n; k++) s -= a[i * n + k] * out[k]
    const d = a[i * n + i]
    let v = Math.abs(d) >= PIVOT_EPS ? s / d : 0
    if (!Number.isFinite(v)) {
      v = 0
      singular = true
    }
    out[i] = v
  }
  return singular
}
