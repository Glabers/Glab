/** Polynomial in s, highest power first: [1, 2, 3] = s^2 + 2s + 3. */
export type Poly = number[]

export interface Rational {
  num: Poly
  den: Poly
}

export interface Complex {
  re: number
  im: number
}

export type SourceWave = 'step' | 'sine' | 'ramp' | 'square' | 'impulse'

/** Parameters of each block type. Geometry (position, size, flip) belongs to the UI. */
export interface BlockParamsByType {
  step: { wave: SourceWave; amp: number; tStart: number; freq: number }
  disturb: { amp: number; tStart: number; dur: number }
  sum: { signs: number[] }
  scope: Record<string, never>
  gain: { k: number }
  pid: { kp: number; ki: number; kd: number; N: number }
  leadlag: { k: number; tz: number; tp: number }
  firstorder: { k: number; tau: number }
  secondorder: { k: number; wn: number; zeta: number }
  tf: { numStr: string; denStr: string }
  integrator: { k: number }
  deriv: { k: number; tau: number }
  sensor: { k: number; tau: number }
  delay: { td: number }
  sat: { satMin: number; satMax: number }
  relay: { amp: number; dead: number }
}

export type BlockType = keyof BlockParamsByType

export type BlockOf<T extends BlockType> = { id: string; type: T } & BlockParamsByType[T]

export type ControlBlock = { [T in BlockType]: BlockOf<T> }[BlockType]

/** Signal line from a block's output to input port `toPort` of another block. */
export interface ControlConnection {
  id: string
  fromBlockId: string
  toBlockId: string
  toPort: number
}

export interface ControlDiagram {
  blocks: readonly ControlBlock[]
  connections: readonly ControlConnection[]
}

export type IssueCode =
  | 'noReference'
  | 'noScope'
  | 'noPath'
  | 'improperBlock'
  | 'invalidCoefficients'
  | 'zeroDenominator'
  | 'truncated'
  | 'dtLimited'

export interface Issue {
  code: IssueCode
  blockId?: string
  message: string
}
