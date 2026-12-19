import * as arduino from '../../engines/arduino'
import type { BbRow, PartItem } from './model'

// Bench layout in scene units, carried over from the prototype (reference/preview.html, section 14).
export const BB_PITCH = 0.3
export const BB_X0 = 3.55
export const BB_TOP_Y = 0.38
export const BB_WIDTH = arduino.BB_COLS * BB_PITCH + 0.72
export const BB_DEPTH = 4.86
export const BB_ROW_Z: Readonly<Record<BbRow, number>> = {
  'top+': -2.14,
  'top-': -1.84,
  a: -1.42,
  b: -1.14,
  c: -0.86,
  d: -0.58,
  e: -0.3,
  f: 0.3,
  g: 0.58,
  h: 0.86,
  i: 1.14,
  j: 1.42,
  'bot+': 1.84,
  'bot-': 2.14,
}

export const PCB_CX = -4.2
export const PCB_Y = 0.24

export interface Vec3 {
  x: number
  y: number
  z: number
}

export function holePos(col: number, row: BbRow): Vec3 {
  return { x: BB_X0 + (col - (arduino.BB_COLS + 1) / 2) * BB_PITCH, y: BB_TOP_Y, z: BB_ROW_Z[row] }
}

/** Header pin positions on the Uno, by engine pin name. */
export const UNO_PIN_POS: ReadonlyMap<string, Vec3> = (() => {
  const m = new Map<string, Vec3>()
  arduino.UNO_DIGITAL_HEADER.forEach((n, i) => m.set(n, { x: PCB_CX - 2.38 + i * 0.34, y: PCB_Y + 0.34, z: -2.18 }))
  arduino.UNO_POWER_HEADER.forEach((n, i) => {
    const gap = i >= 5 ? 0.55 : 0
    m.set(n, { x: PCB_CX - 1.95 + i * 0.34 + gap, y: PCB_Y + 0.34, z: 2.18 })
  })
  return m
})()

const HOLE_PICK_RADIUS = 0.22

/** The breadboard hole nearest to a point on the board surface, or null if none is within reach. */
export function holeAt(x: number, z: number): { col: number; row: BbRow } | null {
  const col = Math.round((x - BB_X0) / BB_PITCH + (arduino.BB_COLS + 1) / 2)
  if (col < 1 || col > arduino.BB_COLS) return null
  let best: BbRow | null = null
  let bestD = HOLE_PICK_RADIUS
  for (const row of arduino.BB_ROWS) {
    const p = holePos(col, row)
    const d = Math.hypot(x - p.x, z - p.z)
    if (d < bestD) {
      bestD = d
      best = row
    }
  }
  return best ? { col, row: best } : null
}

export function servoBase(slot: number): { x: number; z: number } {
  return { x: 2.6 + slot * 2.6, z: -3.75 }
}

export function sonarBase(slot: number): { x: number; z: number } {
  return { x: 2.8 + slot * 3.0, z: 3.65 }
}

/** Flying-lead pins of off-board parts, with the wire colour of each lead. */
export function offBoardPins(p: PartItem): { name: string; pos: Vec3; color: number }[] {
  const slot = p.slot ?? 0
  if (p.type === 'servo') {
    const { x, z } = servoBase(slot)
    return [
      { name: 'VCC', pos: { x: x - 0.35, y: 0.25, z: z + 0.65 }, color: 0xef4444 },
      { name: 'GND', pos: { x, y: 0.25, z: z + 0.65 }, color: 0x334155 },
      { name: 'SIG', pos: { x: x + 0.35, y: 0.25, z: z + 0.65 }, color: 0xeab308 },
    ]
  }
  if (p.type === 'ultrasonic') {
    const { x, z } = sonarBase(slot)
    return [
      { name: 'VCC', pos: { x: x - 0.45, y: 0.16, z: z - 0.35 }, color: 0xef4444 },
      { name: 'TRIG', pos: { x: x - 0.15, y: 0.16, z: z - 0.35 }, color: 0xeab308 },
      { name: 'ECHO', pos: { x: x + 0.15, y: 0.16, z: z - 0.35 }, color: 0x38bdf8 },
      { name: 'GND', pos: { x: x + 0.45, y: 0.16, z: z - 0.35 }, color: 0x334155 },
    ]
  }
  return []
}

/** Where a wire end attaches, or null for an unknown reference. */
export function refPos(ref: string, partsById: ReadonlyMap<string, PartItem>): Vec3 | null {
  if (ref.startsWith('ard:')) {
    const p = UNO_PIN_POS.get(ref.slice(4))
    return p ? { x: p.x, y: p.y + 0.08, z: p.z } : null
  }
  const hole = arduino.parseHole(ref)
  if (hole) {
    const p = holePos(hole.col, hole.row)
    return { x: p.x, y: p.y + 0.03, z: p.z }
  }
  const m = /^comp:([^:]+):([^:]+)$/.exec(ref)
  const part = m ? partsById.get(m[1]) : undefined
  const pin = part ? offBoardPins(part).find((p) => p.name === m![2]) : undefined
  return pin ? pin.pos : null
}

/**
 * Camera target after a pan drag of (dx, dy) screen pixels, moving along the ground relative to the view: dragging
 * right moves the bench right on screen and dragging down brings it toward the viewer, whatever the camera's yaw.
 */
export function panTarget(from: { x: number; z: number }, yaw: number, dist: number, dx: number, dy: number): { x: number; z: number } {
  const k = dist * 0.0011
  const right = { x: Math.cos(yaw), z: -Math.sin(yaw) }
  const forward = { x: -Math.sin(yaw), z: -Math.cos(yaw) }
  return {
    x: Math.min(14, Math.max(-14, from.x - right.x * dx * k + forward.x * dy * k)),
    z: Math.min(10, Math.max(-10, from.z - right.z * dx * k + forward.z * dy * k)),
  }
}
