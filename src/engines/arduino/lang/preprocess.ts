import { CompileError, type Token } from './tokenizer'

/** Headers the simulator provides. Anything else is a compile error, as the library would be missing. */
export const KNOWN_HEADERS = new Set(['Arduino.h', 'Servo.h'])

/**
 * Handles #include, object-like #define, #undef and #pragma. Expanded tokens take the line and
 * column of the place the macro is used, so later errors point at the user's line.
 */
export function preprocess(tokens: Token[]): Token[] {
  const macros = new Map<string, Token[]>()
  const out: Token[] = []
  let i = 0

  const expand = (tok: Token, active: Set<string>) => {
    const body = macros.get(tok.v)
    if (tok.k !== 'id' || !body || active.has(tok.v)) {
      out.push(tok)
      return
    }
    active.add(tok.v)
    for (const b of body) expand({ ...b, line: tok.line, col: tok.col, endCol: tok.endCol, sol: false }, active)
    active.delete(tok.v)
  }

  while (i < tokens.length) {
    const t = tokens[i]
    if (!(t.k === 'punct' && t.v === '#' && t.sol)) {
      expand(t, new Set())
      i++
      continue
    }
    const line: Token[] = []
    i++
    while (i < tokens.length && tokens[i].lline === t.lline && tokens[i].k !== 'eof') line.push(tokens[i++])
    const name = line[0]
    if (!name) continue
    const err = (msg: string, at: Token = name): never => {
      throw new CompileError(msg, at.line, at.col)
    }
    switch (name.v) {
      case 'include': {
        const h = line[1]
        if (!h || (h.k !== 'header' && h.k !== 'str')) err('#include expects "FILENAME" or <FILENAME>')
        if (!KNOWN_HEADERS.has(h.v)) err(`${h.v}: library not available in this simulator`, h)
        break
      }
      case 'define': {
        const id = line[1]
        if (!id || id.k !== 'id') err('macro names must be identifiers')
        const next = line[2]
        if (next && next.k === 'punct' && next.v === '(' && next.col === id.endCol && next.line === id.line) {
          err('function-like macros are not supported in this simulator', id)
        }
        macros.set(id.v, line.slice(2))
        break
      }
      case 'undef': {
        const id = line[1]
        if (!id || id.k !== 'id') err('no macro name given in #undef directive')
        macros.delete(id.v)
        break
      }
      case 'pragma':
        break
      default:
        err(`#${name.v} is not supported in this simulator`)
    }
  }
  return out
}
