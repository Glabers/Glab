import type { Type } from './types'

// Text formatting of Arduino's Print class (Serial.print) and the String class.

/** Print::printFloat, done in 32-bit float like the AVR. */
export function printFloat(value: number, digits: number): string {
  const f = Math.fround
  let n = f(value)
  if (Number.isNaN(n)) return 'nan'
  if (!Number.isFinite(n)) return 'inf'
  if (n > 4294967040.0) return 'ovf'
  if (n < -4294967040.0) return 'ovf'
  let out = ''
  if (n < 0) {
    out += '-'
    n = f(-n)
  }
  let rounding = f(0.5)
  for (let i = 0; i < digits; i++) rounding = f(rounding / 10)
  n = f(n + rounding)
  const intPart = Math.trunc(n) >>> 0
  let remainder = f(n - intPart)
  out += String(intPart)
  if (digits > 0) out += '.'
  for (let i = 0; i < digits; i++) {
    remainder = f(remainder * 10)
    const d = Math.trunc(remainder)
    out += String(d)
    remainder = f(remainder - d)
  }
  return out
}

/** Print::print(long, base): non-decimal bases print the unsigned 32-bit value. */
export function printInteger(value: number, base: number): string {
  if (base === 10 || base < 2 || base > 36) return String(value)
  return (value >>> 0).toString(base).toUpperCase()
}

/**
 * Formats one value the way Serial.print(value[, fmt]) does. `fmt` is the base for integers
 * (default DEC) or the number of decimals for floats (default 2).
 */
export function formatValue(value: unknown, type: Type, fmt?: number): string {
  if (type.k === 'array') {
    if (type.elem.k === 'prim' && type.elem.p === 'char') return charArrayText(value as number[])
    return ''
  }
  if (type.k !== 'prim') return ''
  switch (type.p) {
    case 'string':
      return value as string
    case 'float':
      return printFloat(value as number, fmt ?? 2)
    case 'char':
      return fmt === undefined ? String.fromCharCode((value as number) & 0xff) : printInteger(value as number, fmt)
    default:
      return printInteger(value as number, fmt ?? 10)
  }
}

/** Text of a char array up to its terminating zero, decoded as UTF-8. */
export function charArrayText(arr: number[]): string {
  const end = arr.indexOf(0)
  return utf8Decode(end < 0 ? arr : arr.slice(0, end))
}

/** UTF-8 bytes of a string; sketches are UTF-8 source files, so this is what a literal holds. */
export function utf8Encode(s: string): number[] {
  const out: number[] = []
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    if (c < 0x80) out.push(c)
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
  }
  return out
}

export function utf8Decode(bytes: number[]): string {
  const d = new Utf8Decoder()
  return bytes.map((b) => d.push(b)).join('') + d.flush()
}

/** Incremental UTF-8 decoder for the serial byte stream; invalid bytes become U+FFFD. */
export class Utf8Decoder {
  private need = 0
  private cp = 0
  private pending = 0

  push(byte: number): string {
    const b = byte & 0xff
    if (this.need > 0) {
      if ((b & 0xc0) === 0x80) {
        this.cp = (this.cp << 6) | (b & 63)
        this.pending++
        if (--this.need === 0) {
          this.pending = 0
          return String.fromCodePoint(this.cp)
        }
        return ''
      }
      this.need = 0
      this.pending = 0
      return REPLACEMENT + this.push(b)
    }
    if (b < 0x80) return String.fromCharCode(b)
    if ((b & 0xe0) === 0xc0) [this.need, this.cp] = [1, b & 31]
    else if ((b & 0xf0) === 0xe0) [this.need, this.cp] = [2, b & 15]
    else if ((b & 0xf8) === 0xf0) [this.need, this.cp] = [3, b & 7]
    else return REPLACEMENT
    this.pending = 1
    return ''
  }

  flush(): string {
    const had = this.pending > 0
    this.need = 0
    this.pending = 0
    return had ? REPLACEMENT : ''
  }
}

const REPLACEMENT = String.fromCharCode(0xfffd)
