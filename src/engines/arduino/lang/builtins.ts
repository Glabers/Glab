import { arith, primOf, promote, T, type Type } from './types'

export interface BuiltinSig {
  min: number
  max: number
  /** Can pause the sketch (waits on simulated time). */
  sus?: boolean
  /** Every argument must be numeric (true for all but Serial printing and String). */
  numeric?: boolean
  ret: (args: Type[]) => Type
}

const fixed = (t: Type) => () => t
const num = (min: number, max: number, ret: (a: Type[]) => Type, sus = false): BuiltinSig => ({
  min,
  max,
  ret,
  sus,
  numeric: true,
})

const arithOf = (args: Type[]) => args.reduce<Type>((acc, a) => primOf(arith(acc, a)), args[0])
const promoted = (args: Type[]) => primOf(promote(args[0]))

/** Free functions of the Arduino core. */
export const FUNCTIONS: Record<string, BuiltinSig> = {
  pinMode: num(2, 2, fixed(T.void)),
  digitalWrite: num(2, 2, fixed(T.void)),
  digitalRead: num(1, 1, fixed(T.int16)),
  analogRead: num(1, 1, fixed(T.int16)),
  analogWrite: num(2, 2, fixed(T.void)),
  delay: num(1, 1, fixed(T.void), true),
  delayMicroseconds: num(1, 1, fixed(T.void), true),
  millis: num(0, 0, fixed(T.uint32)),
  micros: num(0, 0, fixed(T.uint32)),
  tone: num(2, 3, fixed(T.void)),
  noTone: num(1, 1, fixed(T.void)),
  pulseIn: num(2, 3, fixed(T.uint32), true),
  map: num(5, 5, fixed(T.int32)),
  constrain: num(3, 3, arithOf),
  min: num(2, 2, arithOf),
  max: num(2, 2, arithOf),
  abs: num(1, 1, promoted),
  sq: num(1, 1, (a) => primOf(arith(a[0], a[0]))),
  pow: num(2, 2, fixed(T.float)),
  sqrt: num(1, 1, fixed(T.float)),
  sin: num(1, 1, fixed(T.float)),
  cos: num(1, 1, fixed(T.float)),
  tan: num(1, 1, fixed(T.float)),
  asin: num(1, 1, fixed(T.float)),
  acos: num(1, 1, fixed(T.float)),
  atan: num(1, 1, fixed(T.float)),
  atan2: num(2, 2, fixed(T.float)),
  exp: num(1, 1, fixed(T.float)),
  log: num(1, 1, fixed(T.float)),
  log10: num(1, 1, fixed(T.float)),
  fabs: num(1, 1, fixed(T.float)),
  floor: num(1, 1, fixed(T.float)),
  ceil: num(1, 1, fixed(T.float)),
  round: num(1, 1, fixed(T.int32)),
  random: num(1, 2, fixed(T.int32)),
  randomSeed: num(1, 1, fixed(T.void)),
  String: { min: 0, max: 2, ret: fixed(T.string) },
  /** F("...") keeps a literal in flash on a real board; here it is just the string. */
  F: { min: 1, max: 1, ret: fixed(T.string) },
}

export const SERIAL_METHODS: Record<string, BuiltinSig> = {
  begin: num(1, 2, fixed(T.void)),
  end: num(0, 0, fixed(T.void)),
  print: { min: 1, max: 2, sus: true, ret: fixed(T.uint16) },
  println: { min: 0, max: 2, sus: true, ret: fixed(T.uint16) },
  write: { min: 1, max: 1, sus: true, ret: fixed(T.uint16) },
  flush: num(0, 0, fixed(T.void), true),
  available: num(0, 0, fixed(T.int16)),
  read: num(0, 0, fixed(T.int16)),
  peek: num(0, 0, fixed(T.int16)),
}

export const SERVO_METHODS: Record<string, BuiltinSig> = {
  attach: num(1, 3, fixed(T.uint8)),
  detach: num(0, 0, fixed(T.void)),
  write: num(1, 1, fixed(T.void)),
  writeMicroseconds: num(1, 1, fixed(T.void)),
  read: num(0, 0, fixed(T.int16)),
  readMicroseconds: num(0, 0, fixed(T.int16)),
  attached: num(0, 0, fixed(T.bool)),
}

export const STRING_METHODS: Record<string, BuiltinSig> = {
  length: num(0, 0, fixed(T.uint16)),
}

/** Named constants of the Arduino core. */
export const CONSTANTS: Record<string, { value: number; type: Type }> = {
  HIGH: { value: 1, type: T.int16 },
  LOW: { value: 0, type: T.int16 },
  INPUT: { value: 0, type: T.int16 },
  OUTPUT: { value: 1, type: T.int16 },
  INPUT_PULLUP: { value: 2, type: T.int16 },
  LED_BUILTIN: { value: 13, type: T.int16 },
  A0: { value: 14, type: T.uint8 },
  A1: { value: 15, type: T.uint8 },
  A2: { value: 16, type: T.uint8 },
  A3: { value: 17, type: T.uint8 },
  A4: { value: 18, type: T.uint8 },
  A5: { value: 19, type: T.uint8 },
  true: { value: 1, type: T.bool },
  false: { value: 0, type: T.bool },
  PI: { value: Math.fround(Math.PI), type: T.float },
  HALF_PI: { value: Math.fround(Math.PI / 2), type: T.float },
  TWO_PI: { value: Math.fround(Math.PI * 2), type: T.float },
  DEG_TO_RAD: { value: Math.fround(Math.PI / 180), type: T.float },
  RAD_TO_DEG: { value: Math.fround(180 / Math.PI), type: T.float },
  DEC: { value: 10, type: T.int16 },
  HEX: { value: 16, type: T.int16 },
  OCT: { value: 8, type: T.int16 },
  BIN: { value: 2, type: T.int16 },
}

