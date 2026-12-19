const PREFIXES: readonly [number, string][] = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
]

/** Formats a value with an SI prefix and 2 decimals, e.g. 0.0047 F -> "4.70mF". Non-finite and 0 give "0<unit>". */
export function formatEng(value: number, unit = '', digits = 2): string {
  if (!Number.isFinite(value) || value === 0) return `0${unit}`
  const a = Math.abs(value)
  for (const [scale, prefix] of PREFIXES) {
    if (a >= scale) return `${(value / scale).toFixed(digits)}${prefix}${unit}`
  }
  return `${(value / 1e-12).toFixed(digits)}p${unit}`
}
