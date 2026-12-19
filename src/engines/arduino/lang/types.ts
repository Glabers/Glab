// Static types of the Arduino C++ subset. Sizes and integer widths follow the AVR (Uno) compiler:
// int is 16-bit, long is 32-bit, double is the same 32-bit float as float.

export type Prim =
  | 'void'
  | 'bool'
  | 'char'
  | 'int8'
  | 'uint8'
  | 'int16'
  | 'uint16'
  | 'int32'
  | 'uint32'
  | 'float'
  | 'string'

export type Type =
  | { readonly k: 'prim'; readonly p: Prim }
  | { readonly k: 'array'; readonly elem: Type; readonly size: number }
  | { readonly k: 'servo' }

const prim = (p: Prim): Type => ({ k: 'prim', p })

export const T = {
  void: prim('void'),
  bool: prim('bool'),
  char: prim('char'),
  int8: prim('int8'),
  uint8: prim('uint8'),
  int16: prim('int16'),
  uint16: prim('uint16'),
  int32: prim('int32'),
  uint32: prim('uint32'),
  float: prim('float'),
  string: prim('string'),
  servo: { k: 'servo' } as Type,
} as const

export const primOf = (p: Prim): Type => T[p]

/** `size` is -1 for an array parameter (`int a[]`), whose length is not known. */
export const arrayOf = (elem: Type, size: number): Type => ({ k: 'array', elem, size })

const INTEGER = new Set<Prim>(['bool', 'char', 'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32'])

export function isInteger(t: Type): boolean {
  return t.k === 'prim' && INTEGER.has(t.p)
}

export function isNumeric(t: Type): boolean {
  return t.k === 'prim' && (INTEGER.has(t.p) || t.p === 'float')
}

export function isString(t: Type): boolean {
  return t.k === 'prim' && t.p === 'string'
}

export function isVoid(t: Type): boolean {
  return t.k === 'prim' && t.p === 'void'
}

/** C integer promotion: everything narrower than int becomes int. */
export function promote(t: Type): Prim {
  if (t.k !== 'prim') return 'int16'
  switch (t.p) {
    case 'bool':
    case 'char':
    case 'int8':
    case 'uint8':
      return 'int16'
    default:
      return t.p
  }
}

/** The usual arithmetic conversions for a binary operator on two numeric operands. */
export function arith(a: Type, b: Type): Prim {
  const pa = promote(a)
  const pb = promote(b)
  if (pa === 'float' || pb === 'float') return 'float'
  if (pa === 'uint32' || pb === 'uint32') return 'uint32'
  if (pa === 'int32' || pb === 'int32') return 'int32'
  if (pa === 'uint16' || pb === 'uint16') return 'uint16'
  return 'int16'
}

export function sameType(a: Type, b: Type): boolean {
  if (a.k !== b.k) return false
  if (a.k === 'prim' && b.k === 'prim') return a.p === b.p
  if (a.k === 'array' && b.k === 'array') return sameType(a.elem, b.elem)
  return true
}

const NAMES: Record<Prim, string> = {
  void: 'void',
  bool: 'bool',
  char: 'char',
  int8: 'int8_t',
  uint8: 'byte',
  int16: 'int',
  uint16: 'unsigned int',
  int32: 'long',
  uint32: 'unsigned long',
  float: 'float',
  string: 'String',
}

export function typeName(t: Type): string {
  if (t.k === 'prim') return NAMES[t.p]
  if (t.k === 'servo') return 'Servo'
  return `${typeName(t.elem)}[${t.size >= 0 ? t.size : ''}]`
}

/** sizeof on the AVR. An array parameter is a pointer (2 bytes), like in real C. */
export function sizeOf(t: Type): number {
  if (t.k === 'servo') return 1
  if (t.k === 'array') return t.size < 0 ? 2 : t.size * sizeOf(t.elem)
  switch (t.p) {
    case 'bool':
    case 'char':
    case 'int8':
    case 'uint8':
      return 1
    case 'int16':
    case 'uint16':
      return 2
    case 'int32':
    case 'uint32':
    case 'float':
      return 4
    case 'string':
      return 6
    case 'void':
      return 1
  }
}

/** Converts a JS number to the value a variable of type `p` would hold (wrapping like the AVR). */
export function conv(v: number, p: Prim): number {
  switch (p) {
    case 'float':
      return Math.fround(v)
    case 'bool':
      return v !== 0 ? 1 : 0
    case 'int16':
      return (toInt(v) << 16) >> 16
    case 'uint16':
      return toInt(v) & 0xffff
    case 'int32':
      return toInt(v) | 0
    case 'uint32':
      return toInt(v) >>> 0
    case 'char':
    case 'int8':
      return (toInt(v) << 24) >> 24
    case 'uint8':
      return toInt(v) & 0xff
    default:
      return v
  }
}

// Float-to-integer truncates toward zero; out-of-range values wrap modulo 2^32 (undefined in C).
function toInt(v: number): number {
  if (Number.isInteger(v)) return v
  if (!Number.isFinite(v)) return 0
  return Math.trunc(v)
}
