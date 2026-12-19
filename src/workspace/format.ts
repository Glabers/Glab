const PREFIXES: readonly [number, string][] = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
]

/** Value with an SI prefix: 4700 → "4.70kΩ". Show it inside an LTR-isolated element. */
export function formatEng(value: number, unit = '', digits = 2): string {
  if (!Number.isFinite(value) || value === 0) return `0${unit}`
  const a = Math.abs(value)
  for (const [scale, prefix] of PREFIXES) {
    if (a >= scale) return `${(value / scale).toFixed(digits)}${prefix}${unit}`
  }
  return `${(value * 1e12).toFixed(1)}p${unit}`
}
