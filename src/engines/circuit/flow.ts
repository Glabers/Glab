import { FLOW_MIN_I } from './constants.ts'

/** Arrow speed (cycles per second along a lead) for a current magnitude: grows with log(current). */
export function flowSpeed(current: number): number {
  return Math.min(4.0, 0.7 + 0.95 * Math.log10(1 + Math.abs(current) * 1000))
}

/**
 * Next animation phase (0..1) of a flow marker. Positive current moves from pin 1 / k1 towards pin 2 / k2.
 * Pass the negated current to show electron flow. Below FLOW_MIN_I the marker stays put.
 */
export function advanceFlowPhase(prev: number, current: number, dtVisual: number): number {
  if (!(Math.abs(current) >= FLOW_MIN_I)) return prev
  const dir = current >= 0 ? 1 : -1
  const next = (prev + dir * flowSpeed(current) * dtVisual) % 1
  return next < 0 ? next + 1 : next
}

/** Voltage mapped to -1..1 for wire colouring (5 V full scale); |level| < 0.04 counts as 0 V. */
export function voltageLevel(v: number): number {
  if (!Number.isFinite(v)) return 0
  const n = Math.max(-1, Math.min(1, v / 5))
  return Math.abs(n) < 0.04 ? 0 : n
}
