import { BB_COLS, holeRef, type BbRow } from './breadboard'

export type LedType = 'led_red' | 'led_green' | 'led_yellow' | 'led_blue'
export type PartType = LedType | 'resistor' | 'button' | 'pot' | 'buzzer' | 'servo' | 'ultrasonic'

export const PART_TYPES: readonly PartType[] = [
  'led_red', 'led_green', 'led_yellow', 'led_blue', 'resistor', 'button', 'pot', 'buzzer', 'servo', 'ultrasonic',
]

/** A part on the bench. Board parts sit at (col, row); servo and HC-SR04 sit beside it in a `slot`. */
export interface PartSpec {
  id: string
  type: PartType
  col?: number
  row?: BbRow
  slot?: number
  /** Resistor value; the palette resistor is 220 Ω. */
  ohms?: number
  /** Initial live-control values. */
  pressed?: boolean
  potValue?: number
  distanceCm?: number
}

export interface Lead {
  /** Lead name: A/C (LED), 1/2 (resistor, button), VCC/SIG/GND (pot), +/- (buzzer), VCC/GND/SIG (servo), VCC/TRIG/ECHO/GND (HC-SR04). */
  name: string
  /** Pin reference the lead plugs into. */
  ref: string
}

interface Layout {
  /** Default row when added from the palette. */
  row: BbRow
  /** Columns the part spans to its right (its last lead is at col + span). */
  span: number
  offBoard?: string[]
}

export const PART_LAYOUT: Readonly<Record<PartType, Layout>> = {
  led_red: { row: 'd', span: 1 },
  led_green: { row: 'd', span: 1 },
  led_yellow: { row: 'd', span: 1 },
  led_blue: { row: 'd', span: 1 },
  resistor: { row: 'c', span: 3 },
  button: { row: 'e', span: 0 },
  pot: { row: 'g', span: 2 },
  buzzer: { row: 'g', span: 2 },
  servo: { row: 'a', span: 0, offBoard: ['VCC', 'GND', 'SIG'] },
  ultrasonic: { row: 'a', span: 0, offBoard: ['VCC', 'TRIG', 'ECHO', 'GND'] },
}

export function isOnBoard(type: PartType): boolean {
  return !PART_LAYOUT[type].offBoard
}

/** Highest column a board part can start at so all its leads fit. */
export function maxCol(type: PartType): number {
  return BB_COLS - PART_LAYOUT[type].span
}

export function isLed(type: PartType): type is LedType {
  return type.startsWith('led_')
}

/** Where each lead of a part plugs in. A button straddles the trench (rows e and f of its column). */
export function partLeads(p: PartSpec): Lead[] {
  const layout = PART_LAYOUT[p.type]
  if (layout.offBoard) return layout.offBoard.map((name) => ({ name, ref: `comp:${p.id}:${name}` }))
  const col = p.col ?? 1
  const row = p.row ?? layout.row
  const at = (dc: number, r: BbRow = row) => holeRef(col + dc, r)
  switch (p.type) {
    case 'resistor':
      return [{ name: '1', ref: at(0) }, { name: '2', ref: at(3) }]
    case 'button':
      return [{ name: '1', ref: at(0, 'e') }, { name: '2', ref: at(0, 'f') }]
    case 'pot':
      return [{ name: 'VCC', ref: at(0) }, { name: 'SIG', ref: at(1) }, { name: 'GND', ref: at(2) }]
    case 'buzzer':
      return [{ name: '+', ref: at(0) }, { name: '-', ref: at(2) }]
    default:
      return [{ name: 'A', ref: at(0) }, { name: 'C', ref: at(1) }]
  }
}

/**
 * Electrical model constants. The solve is a DC operating point: linear resistors, sources with an
 * internal resistance, LEDs as a forward voltage plus series resistance.
 */
export const ELECTRICAL = {
  /** Output pin driver resistance (ATmega328P at 5 V: about 4.5 V at 20 mA). */
  pinDriverOhms: 25,
  /** Internal pull-up (datasheet 20-50 kΩ). */
  pullupOhms: 35_000,
  supply5vOhms: 0.2,
  supply3v3Ohms: 1,
  supplyVinOhms: 0.5,
  /** Assumption, open for the user to confirm: VIN acts as a 5 V supply (see README "Decisions"). */
  vinVolts: 5,
  ledVf: { led_red: 1.8, led_yellow: 2.0, led_green: 2.1, led_blue: 3.0 } as Record<LedType, number>,
  ledSeriesOhms: 15,
  /** Current at which an LED is drawn at full brightness. */
  ledFullMa: 20,
  /** Above this an LED is flagged as overdriven (absolute maximum is about 30 mA). */
  ledMaxMa: 30,
  /** Per-pin absolute maximum. */
  pinMaxMa: 40,
  /** More than this from 5V/3V3/VIN trips the USB polyfuse: treated as a short, the board loses power. */
  supplyMaxMa: 500,
  resistorOhms: 220,
  potOhms: 10_000,
  /** Piezo buzzer, modelled as a resistive load. */
  buzzerOhms: 1_000,
  /** Idle servo electronics, modelled as a resistive load between VCC and GND. */
  servoOhms: 500,
  /** HC-SR04 draws about 15 mA. */
  ultrasonicOhms: 330,
  echoDriverOhms: 100,
  /** Digital input threshold (one level; the real input has hysteresis between 1.5 V and 3 V). */
  inputHighVolts: 2.5,
  servoMinVolts: 4,
  ultrasonicMinVolts: 4.5,
  /** Buzzer sounds when the voltage across it swings (tone) or stays (DC) above this. */
  buzzerOnVolts: 2.5,
  /** Small conductance from every node to ground so floating nets solve to 0 V. */
  leakSiemens: 1e-9,
} as const

/** Servo pulse range of the Arduino Servo library defaults, mapped to 0-180°. */
export const SERVO_PULSE = { minUs: 544, maxUs: 2400, periodUs: 20_000, degPerSecond: 600 } as const

/** HC-SR04: echo starts this long after the trigger falls; distance beyond range gives a 38 ms pulse. */
export const ULTRASONIC = { echoDelayUs: 460, usPerCm: 58.31, maxRangeCm: 400, noEchoUs: 38_000, minTriggerUs: 10 } as const
