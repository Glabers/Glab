import { LED_MODELS, type LedColor } from './constants.ts'

export const PART_TYPES = [
  'wire',
  'ground',
  'switch',
  'spdt',
  'resistor',
  'pot',
  'capacitor',
  'inductor',
  'lamp',
  'vsource',
  'acsource',
  'isource',
  'diode',
  'zener',
  'led',
  'npn',
  'pnp',
  'nmos',
  'pmos',
  'opamp',
  'logic_in',
  'clock',
  'logic_probe',
  'not',
  'buffer',
  'and',
  'or',
  'nand',
  'nor',
  'xor',
  'xnor',
  'srlatch',
  'dff',
  'jkff',
  'mux2',
  'bcd7seg',
  'timer555',
] as const

export type PartType = (typeof PART_TYPES)[number]

/** Parts placed by their two end points (x1,y1)-(x2,y2). Ground uses (x1,y1) only. */
export const TWO_TERMINAL_TYPES: ReadonlySet<PartType> = new Set<PartType>([
  'wire',
  'resistor',
  'capacitor',
  'inductor',
  'vsource',
  'acsource',
  'isource',
  'switch',
  'lamp',
  'diode',
  'zener',
  'led',
])

export const NONLINEAR_TYPES: ReadonlySet<PartType> = new Set<PartType>([
  'diode',
  'zener',
  'led',
  'npn',
  'pnp',
  'nmos',
  'pmos',
  'opamp',
  'lamp',
])

export const GATE_TYPES: ReadonlySet<PartType> = new Set<PartType>([
  'not',
  'buffer',
  'and',
  'or',
  'nand',
  'nor',
  'xor',
  'xnor',
])

/** Parts whose output depends on stored state, not only on present inputs. */
export const SEQUENTIAL_TYPES: ReadonlySet<PartType> = new Set<PartType>(['srlatch', 'dff', 'jkff', 'timer555'])

export type Rotation = 0 | 90 | 180 | 270

/**
 * One item on the board. Plain serialisable data owned by the UI; the engine never mutates it.
 * Every field is present after makePart / normalizePart. Fields that don't apply to a type are ignored.
 */
export interface Part {
  id: string
  type: PartType
  /** Centre of multi-pin parts (transistors, op-amp, logic blocks, pot, SPDT). */
  x: number
  y: number
  rot: Rotation
  /** End points of two-terminal parts and wires; ground uses x1,y1. Pin 1 is (x1,y1). */
  x1: number
  y1: number
  x2: number
  y2: number
  /** Ohms. Resistor, lamp (cold resistance), pot (end to end). */
  resistance: number
  /** Pot wiper position 0..1 from pin 1 to pin 2. */
  potPosition: number
  /** Farads. */
  capacitance: number
  /** Henries. */
  inductance: number
  /** DC source volts; pin 1 is +. */
  voltage: number
  /** AC source peak volts. */
  amplitude: number
  /** Hz. AC source and clock. */
  frequency: number
  /** Current source amps, flowing out of pin 2 into the circuit. */
  currentSrc: number
  /** SPST switch. */
  closed: boolean
  /** SPDT: 0 joins C-A, 1 joins C-B. */
  switchPos: 0 | 1
  ledColor: LedColor
  /** Zener breakdown voltage. */
  vz: number
  /** BJT forward current gain. */
  beta: number
  /** MOSFET threshold voltage (V) and transconductance parameter (A/V^2). */
  vth: number
  kp: number
  /** Op-amp output swing +/- vrail. */
  vrail: number
  /** Logic input level (clicked by the user). */
  logicState: boolean
  /** Display name for logic inputs, clocks and output lamps. */
  label: string
}

export type PartInit = Partial<Omit<Part, 'type'>>

let nextId = 1

/** Moves the id counter past `<anything>_<n>` ids seen (e.g. from a loaded board) so new ids don't repeat them. */
function reserveId(id: string): void {
  const m = /_(\d+)$/.exec(id)
  // The counter never reaches 1e9, so larger suffixes can't collide and are ignored.
  if (m && Number(m[1]) < 1e9) nextId = Math.max(nextId, Number(m[1]) + 1)
}

/** Creates a part with the prototype's defaults; any field in `init` overrides them. */
export function makePart(type: PartType, init: PartInit = {}): Part {
  const def: Part = {
    id: `${type}_${nextId++}`,
    type,
    x: 0,
    y: 0,
    rot: 0,
    x1: 0,
    y1: 0,
    x2: 80,
    y2: 0,
    resistance: type === 'lamp' ? 50 : type === 'pot' ? 10000 : 1000,
    potPosition: 0.5,
    capacitance: 10e-6,
    inductance: 50e-3,
    voltage: 5,
    amplitude: 5,
    frequency: type === 'clock' ? 1.5 : 50,
    currentSrc: 0.01,
    closed: false,
    switchPos: 0,
    ledColor: 'red',
    vz: 5.1,
    beta: 100,
    vth: 1.5,
    kp: 0.08,
    vrail: 12,
    logicState: false,
    label: '',
  }
  return normalizeFields(def, init)
}

function isPartType(v: unknown): v is PartType {
  return typeof v === 'string' && (PART_TYPES as readonly string[]).includes(v)
}

/**
 * Builds a valid Part from untrusted data (a saved board, a preset file).
 * Returns null when the type is unknown; missing or invalid fields fall back to the defaults.
 */
export function normalizePart(raw: unknown): Part | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!isPartType(r.type)) return null
  return makePart(r.type, r as PartInit)
}

function normalizeFields(def: Part, init: PartInit): Part {
  const num = (k: keyof Part) => {
    const v = (init as Record<string, unknown>)[k]
    return typeof v === 'number' && Number.isFinite(v) ? v : (def[k] as number)
  }
  const bool = (k: keyof Part) => {
    const v = (init as Record<string, unknown>)[k]
    return typeof v === 'boolean' ? v : (def[k] as boolean)
  }
  const rotRaw = num('rot')
  const rot = ((((Math.round(rotRaw / 90) * 90) % 360) + 360) % 360) as Rotation
  const ledColor =
    typeof init.ledColor === 'string' && Object.hasOwn(LED_MODELS, init.ledColor) ? init.ledColor : def.ledColor
  const id = typeof init.id === 'string' && init.id ? init.id : def.id
  reserveId(id)
  return {
    id,
    type: def.type,
    x: num('x'),
    y: num('y'),
    rot,
    x1: num('x1'),
    y1: num('y1'),
    x2: num('x2'),
    y2: num('y2'),
    resistance: num('resistance'),
    potPosition: num('potPosition'),
    capacitance: num('capacitance'),
    inductance: num('inductance'),
    voltage: num('voltage'),
    amplitude: num('amplitude'),
    frequency: num('frequency'),
    currentSrc: num('currentSrc'),
    closed: bool('closed'),
    switchPos: num('switchPos') === 1 ? 1 : 0,
    ledColor,
    vz: num('vz'),
    beta: num('beta'),
    vth: num('vth'),
    kp: num('kp'),
    vrail: num('vrail'),
    logicState: bool('logicState'),
    label: typeof init.label === 'string' ? init.label : def.label,
  }
}
