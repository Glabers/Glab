/** Board grid pitch in world units; parts and wire ends snap to it. */
export const GRID = 20

/** Thermal voltage at room temperature (V). */
export const VT = 0.02585

export const LOGIC_HIGH_V = 5.0
export const LOGIC_LOW_V = 0.0
/** Output resistance of every logic driver (gates, inputs, clocks, flip-flops, 555 OUT), in ohms. */
export const LOGIC_ROUT = 50.0
/** Logic input reads 1 at or above this voltage and 0 at or below LOGIC_LOW_THRESHOLD; in between keeps its last value. */
export const LOGIC_HIGH_THRESHOLD = 2.8
export const LOGIC_LOW_THRESHOLD = 2.2
/** Logic probes, the 7-segment decoder and flow colouring use a single 2.5 V threshold. */
export const LOGIC_MID_V = 2.5

/** Conductance from every node to the reference, keeps floating nodes solvable (S). */
export const GMIN = 1e-11

/** Currents below this are treated as zero by the flow animation (A). */
export const FLOW_MIN_I = 1e-7

/** NE555 discharge transistor on-resistance (ohms). */
export const TIMER555_RDIS = 15

/** Each of the three resistors of the NE555 internal divider VCC - CTRL - (1/3 tap) - GND (ohms). */
export const TIMER555_RDIV = 5000

/** LED diode model per colour: emission coefficient n and saturation current Is. */
export const LED_MODELS = {
  red: { n: 2.0, is: 4e-18, vf: 1.85 },
  yellow: { n: 2.2, is: 4e-18, vf: 2.05 },
  green: { n: 2.35, is: 4e-18, vf: 2.2 },
  blue: { n: 3.2, is: 4e-18, vf: 3.0 },
} as const

export type LedColor = keyof typeof LED_MODELS
export const LED_COLORS = Object.keys(LED_MODELS) as LedColor[]
