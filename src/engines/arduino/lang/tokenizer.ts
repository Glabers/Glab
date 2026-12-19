import type { Prim } from './types'

export class CompileError extends Error {
  readonly line: number
  readonly column: number
  constructor(message: string, line: number, column: number) {
    super(message)
    this.name = 'CompileError'
    this.line = line
    this.column = column
  }
}

export type TokKind = 'num' | 'str' | 'chr' | 'id' | 'punct' | 'header' | 'eof'

export interface Token {
  k: TokKind
  /** Source text for ids and punctuation, decoded text for strings and headers. */
  v: string
  /** Numeric value of `num` and `chr` tokens. */
  num: number
  /** Static type of a numeric literal. */
  numType: Prim
  line: number
  col: number
  /** Column just past the token, used to tell `NAME(` from `NAME (` in #define. */
  endCol: number
  /** First token on its logical line (a backslash-newline continues the logical line). */
  sol: boolean
  /** Logical line number: tokens of one preprocessor directive share it. */
  lline: number
}

const PUNCTS = [
  '<<=', '>>=', '...',
  '++', '--', '->', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '::',
  '+', '-', '*', '/', '%', '=', '<', '>', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}', '#',
]

const isDigit = (c: string) => c >= '0' && c <= '9'
const isIdStart = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_'
const isIdChar = (c: string) => isIdStart(c) || isDigit(c)

export function tokenize(src: string): Token[] {
  const out: Token[] = []
  let i = 0
  let line = 1
  let col = 1
  let lline = 1
  let sol = true

  const err = (msg: string, l = line, c = col): never => {
    throw new CompileError(msg, l, c)
  }
  const advance = (n: number) => {
    for (let k = 0; k < n; k++) {
      if (src[i] === '\n') {
        line++
        col = 1
      } else {
        col++
      }
      i++
    }
  }
  const push = (k: TokKind, v: string, startLine: number, startCol: number, num = 0, numType: Prim = 'int16') => {
    out.push({ k, v, num, numType, line: startLine, col: startCol, endCol: col, sol, lline })
    sol = false
  }

  while (i < src.length) {
    const c = src[i]
    if (c === '\n') {
      advance(1)
      lline++
      sol = true
      continue
    }
    if (c === '\\' && (src[i + 1] === '\n' || (src[i + 1] === '\r' && src[i + 2] === '\n'))) {
      advance(src[i + 1] === '\r' ? 3 : 2)
      continue
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') {
      advance(1)
      continue
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') advance(1)
      continue
    }
    if (c === '/' && src[i + 1] === '*') {
      const sl = line
      const sc = col
      advance(2)
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') lline++
        advance(1)
      }
      if (i >= src.length) err('unterminated comment', sl, sc)
      advance(2)
      continue
    }

    const sl = line
    const sc = col

    // `#include <Servo.h>`: the header name is one token.
    if (c === '<' && isIncludeContext(out, lline)) {
      const close = src.indexOf('>', i)
      const nl = src.indexOf('\n', i)
      if (close < 0 || (nl >= 0 && nl < close)) err('missing ">" after #include <')
      const name = src.slice(i + 1, close).trim()
      advance(close - i + 1)
      push('header', name, sl, sc)
      continue
    }

    if (isDigit(c) || (c === '.' && isDigit(src[i + 1] ?? ''))) {
      const { len, value, type } = readNumber(src, i, err)
      advance(len)
      push('num', src.slice(i - len, i), sl, sc, value, type)
      continue
    }
    if (isIdStart(c)) {
      let j = i
      while (j < src.length && isIdChar(src[j])) j++
      const word = src.slice(i, j)
      advance(j - i)
      push('id', word, sl, sc)
      continue
    }
    if (c === '"') {
      advance(1)
      let text = ''
      while (true) {
        if (i >= src.length || src[i] === '\n') err('missing terminating " character', sl, sc)
        if (src[i] === '"') break
        if (src[i] === '\\') {
          const { ch, len } = readEscape(src, i, err)
          text += ch
          advance(len)
        } else {
          text += src[i]
          advance(1)
        }
      }
      advance(1)
      push('str', text, sl, sc)
      continue
    }
    if (c === "'") {
      advance(1)
      let ch: string
      if (src[i] === '\\') {
        const e = readEscape(src, i, err)
        ch = e.ch
        advance(e.len)
      } else {
        if (i >= src.length || src[i] === "'" || src[i] === '\n') err('empty character constant', sl, sc)
        ch = src[i]
        advance(1)
      }
      if (src[i] !== "'") err("missing terminating ' character", sl, sc)
      advance(1)
      push('chr', ch, sl, sc, ch.charCodeAt(0) & 0xff, 'char')
      continue
    }
    const p = PUNCTS.find((q) => src.startsWith(q, i))
    if (!p) err(`stray '${c}' in program`)
    advance(p!.length)
    push('punct', p!, sl, sc)
  }
  out.push({ k: 'eof', v: '', num: 0, numType: 'int16', line, col, endCol: col, sol: true, lline: lline + 1 })
  return out
}

function isIncludeContext(out: Token[], lline: number): boolean {
  const n = out.length
  return (
    n >= 2 &&
    out[n - 1].k === 'id' &&
    out[n - 1].v === 'include' &&
    out[n - 1].lline === lline &&
    out[n - 2].v === '#' &&
    out[n - 2].sol
  )
}

function readEscape(src: string, i: number, err: (m: string) => never): { ch: string; len: number } {
  const e = src[i + 1]
  switch (e) {
    case 'n':
      return { ch: '\n', len: 2 }
    case 't':
      return { ch: '\t', len: 2 }
    case 'r':
      return { ch: '\r', len: 2 }
    case '0':
      return { ch: '\0', len: 2 }
    case '\\':
    case "'":
    case '"':
    case '?':
      return { ch: e, len: 2 }
    case 'a':
      return { ch: '\x07', len: 2 }
    case 'b':
      return { ch: '\b', len: 2 }
    case 'f':
      return { ch: '\f', len: 2 }
    case 'v':
      return { ch: '\v', len: 2 }
    case 'x': {
      let j = i + 2
      while (j < src.length && /[0-9a-fA-F]/.test(src[j])) j++
      if (j === i + 2) err('\\x used with no following hex digits')
      return { ch: String.fromCharCode(parseInt(src.slice(i + 2, j), 16) & 0xff), len: j - i }
    }
    default:
      return err(`unknown escape sequence '\\${e ?? ''}'`)
  }
}

function readNumber(
  src: string,
  i: number,
  err: (m: string) => never,
): { len: number; value: number; type: Prim } {
  let j = i
  const rest = src.slice(i)
  let m = /^0[xX][0-9a-fA-F]+/.exec(rest) ?? /^0[bB][01]+/.exec(rest)
  let isFloat = false
  let value: number
  let decimal = false
  if (m) {
    value = Number(m[0].replace(/^0[bB]/, '0b'))
    j += m[0].length
  } else {
    m = /^(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)?/.exec(rest)!
    const text = m[0]
    isFloat = text.includes('.') || /[eE]/.test(text)
    if (isFloat) {
      value = Number(text)
    } else if (text.length > 1 && text[0] === '0') {
      if (/[89]/.test(text)) err(`invalid digit in octal constant '${text}'`)
      value = parseInt(text, 8)
    } else {
      value = Number(text)
      decimal = true
    }
    j += text.length
  }
  const suffix = /^[a-zA-Z_]*/.exec(src.slice(j))![0]
  j += suffix.length
  const s = suffix.toLowerCase()
  if (isFloat) {
    if (s !== '' && s !== 'f' && s !== 'l') err(`invalid suffix "${suffix}" on floating constant`)
    return { len: j - i, value: Math.fround(value), type: 'float' }
  }
  if (s === 'f') err(`invalid suffix "${suffix}" on integer constant`)
  const unsigned = s.includes('u')
  const long = s.includes('l')
  if (s.replace(/u/, '').replace(/ll?/, '') !== '') err(`invalid suffix "${suffix}" on integer constant`)
  if (s.includes('ll')) err('long long is not supported in this simulator')
  if (value > 0xffffffff) err('integer constant is too large for its type')
  let type: Prim
  if (!long && !unsigned && value <= 0x7fff) type = 'int16'
  else if (!long && (unsigned || !decimal) && value <= 0xffff) type = 'uint16'
  else if (!unsigned && value <= 0x7fffffff) type = 'int32'
  else type = 'uint32'
  return { len: j - i, value, type }
}
