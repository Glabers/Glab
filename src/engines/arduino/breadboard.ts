// Logical model of the Uno headers and the breadboard. Pin references are strings:
//   'ard:D13', 'ard:A0', 'ard:5V', 'ard:GND1'   Arduino header pins
//   'bb:7:c', 'bb:2:top-'                         breadboard hole (column 1-24, row)
//   'comp:srv0:SIG'                               flying lead of an off-board part (servo, HC-SR04)

export const BB_COLS = 24

export const BB_ROWS = ['top+', 'top-', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'bot+', 'bot-'] as const
export type BbRow = (typeof BB_ROWS)[number]

const RAILS = new Set<string>(['top+', 'top-', 'bot+', 'bot-'])
const TOP_HALF = new Set<string>(['a', 'b', 'c', 'd', 'e'])

export function isBbRow(r: string): r is BbRow {
  return (BB_ROWS as readonly string[]).includes(r)
}

export function holeRef(col: number, row: BbRow): string {
  return `bb:${col}:${row}`
}

export function parseHole(ref: string): { col: number; row: BbRow } | null {
  const m = /^bb:(\d+):(.+)$/.exec(ref)
  if (!m) return null
  const col = Number(m[1])
  const row = m[2]
  if (!Number.isInteger(col) || col < 1 || col > BB_COLS || !isBbRow(row)) return null
  return { col, row }
}

/**
 * The conductive strip a hole belongs to: each power rail runs the whole length of the board, each
 * column of five holes (a-e, f-j) is one strip, and the centre trench separates the two halves.
 */
export function stripOf(col: number, row: BbRow): string {
  if (RAILS.has(row)) return `bb:${row}`
  return TOP_HALF.has(row) ? `bb:top:${col}` : `bb:bot:${col}`
}

/** Digital header D13..D0 and power/analog header, in the order they sit on the board. */
export const UNO_DIGITAL_HEADER = [
  'GND1', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0',
] as const
export const UNO_POWER_HEADER = ['3V3', '5V', 'GND2', 'GND3', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'] as const

export type UnoPinName = (typeof UNO_DIGITAL_HEADER)[number] | (typeof UNO_POWER_HEADER)[number]

export const UNO_PINS: readonly UnoPinName[] = [...UNO_DIGITAL_HEADER, ...UNO_POWER_HEADER]

/** I/O pins by Arduino pin number: 0-13 are D0-D13, 14-19 are A0-A5. */
export const IO_PINS: readonly UnoPinName[] = [
  'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5',
]

/** Pins with hardware PWM, and their frequency (Timer0 pins run at ~976 Hz, the rest at ~490 Hz). */
export const PWM_PERIOD_US: Readonly<Record<number, number>> = { 3: 2040, 5: 1024, 6: 1024, 9: 2040, 10: 2040, 11: 2040 }

export const GND_PINS: readonly UnoPinName[] = ['GND1', 'GND2', 'GND3']

export function isUnoPin(name: string): name is UnoPinName {
  return (UNO_PINS as readonly string[]).includes(name)
}

export function pinNameOf(pin: number): UnoPinName {
  return IO_PINS[pin]
}

/**
 * The electrical node key a pin reference belongs to before wires are applied, or null if the
 * reference is malformed. Breadboard holes map to their strip.
 */
export function baseNetOf(ref: string): string | null {
  if (ref.startsWith('ard:')) return isUnoPin(ref.slice(4)) ? ref : null
  if (ref.startsWith('bb:')) {
    const h = parseHole(ref)
    return h ? stripOf(h.col, h.row) : null
  }
  if (/^comp:[^:]+:[^:]+$/.test(ref)) return ref
  return null
}
