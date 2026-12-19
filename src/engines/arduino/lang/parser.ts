import type { Declarator, Expr, FuncDecl, Param, Program, Stmt, TopLevel } from './ast'
import { CompileError, type Token } from './tokenizer'
import { primOf, T, type Prim, type Type } from './types'

const TYPE_WORDS = new Set([
  'const', 'static', 'volatile', 'unsigned', 'signed', 'short', 'long', 'int', 'char', 'float', 'double', 'bool',
  'boolean', 'byte', 'word', 'void', 'String', 'Servo', 'size_t', 'int8_t', 'uint8_t', 'int16_t', 'uint16_t',
  'int32_t', 'uint32_t',
])

/** Type words that can be used like a function: `int(x)`, `byte(x)`, `String(x)`. */
const CAST_WORDS = new Set(['int', 'long', 'float', 'double', 'byte', 'char', 'bool', 'boolean', 'word', 'String'])

const UNSUPPORTED_WORDS = new Set([
  'class', 'struct', 'union', 'enum', 'typedef', 'template', 'namespace', 'goto', 'new', 'delete', 'auto', 'extern',
  'operator', 'try', 'throw', 'catch',
])

const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='])

const BINARY_PREC: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '|': 3,
  '^': 4,
  '&': 5,
  '==': 6,
  '!=': 6,
  '<': 7,
  '>': 7,
  '<=': 7,
  '>=': 7,
  '<<': 8,
  '>>': 8,
  '+': 9,
  '-': 9,
  '*': 10,
  '/': 10,
  '%': 10,
}

interface TypeSpec {
  type: Type
  isConst: boolean
  isStatic: boolean
}

export function parse(tokens: Token[]): Program {
  return new Parser(tokens).program()
}

/** Nesting limit for expressions and statements, so deep input cannot overflow the host stack. */
const MAX_NESTING = 200

class Parser {
  private i = 0
  private depth = 0
  private readonly toks: Token[]

  constructor(toks: Token[]) {
    this.toks = toks
  }

  private get t(): Token {
    return this.toks[this.i]
  }

  private peek(n = 1): Token {
    return this.toks[Math.min(this.i + n, this.toks.length - 1)]
  }

  private err(msg: string, at: Token = this.t): never {
    throw new CompileError(msg, at.line, at.col)
  }

  private is(v: string, tok: Token = this.t): boolean {
    return (tok.k === 'punct' || tok.k === 'id') && tok.v === v
  }

  private accept(v: string): boolean {
    if (this.is(v)) {
      this.i++
      return true
    }
    return false
  }

  private expect(v: string, what = `'${v}'`): Token {
    if (!this.is(v)) {
      const prev = this.toks[this.i - 1]
      // A missing ';' is reported at the end of the previous line, like gcc does.
      if (v === ';' && prev) this.err(`expected ${what} before '${this.describe(this.t)}'`, prev)
      this.err(`expected ${what} before '${this.describe(this.t)}'`)
    }
    return this.toks[this.i++]
  }

  private describe(t: Token): string {
    if (t.k === 'eof') return 'end of input'
    if (t.k === 'str') return `"${t.v}"`
    return t.v
  }

  private ident(): Token {
    if (this.t.k !== 'id') this.err(`expected identifier before '${this.describe(this.t)}'`)
    if (TYPE_WORDS.has(this.t.v)) this.err(`expected identifier before '${this.t.v}'`)
    return this.toks[this.i++]
  }

  private isTypeStart(tok: Token = this.t): boolean {
    return tok.k === 'id' && TYPE_WORDS.has(tok.v)
  }

  private checkUnsupported(tok: Token = this.t) {
    if (tok.k === 'id' && UNSUPPORTED_WORDS.has(tok.v)) this.err(`'${tok.v}' is not supported in this simulator`, tok)
  }

  program(): Program {
    const items: TopLevel[] = []
    while (this.t.k !== 'eof') {
      if (this.accept(';')) continue
      this.checkUnsupported()
      const start = this.t
      if (!this.isTypeStart()) this.err(`'${this.describe(this.t)}' does not name a type`)
      const spec = this.typeSpec()
      const nameTok = this.ident()
      if (this.is('(')) {
        items.push({ k: 'func', f: this.funcRest(spec, nameTok) })
        continue
      }
      const d = this.declRest(spec, nameTok, start)
      items.push({ k: 'globals', d })
    }
    return { items }
  }

  private typeSpec(): TypeSpec {
    const words: Token[] = []
    let isConst = false
    let isStatic = false
    while (this.isTypeStart()) {
      const w = this.t.v
      if (w === 'const') isConst = true
      else if (w === 'static') isStatic = true
      else if (w !== 'volatile') words.push(this.t)
      this.i++
    }
    if (this.is('*') || this.is('&')) {
      this.err(this.is('*') ? 'pointers are not supported in this simulator' : 'references are not supported in this simulator')
    }
    if (words.length === 0) this.err(`expected type before '${this.describe(this.t)}'`)
    return { type: resolveTypeWords(words, (m, at) => this.err(m, at)), isConst, isStatic }
  }

  private dims(): (Expr | null)[] {
    const dims: (Expr | null)[] = []
    while (this.accept('[')) {
      if (this.accept(']')) {
        dims.push(null)
        continue
      }
      dims.push(this.conditional())
      this.expect(']')
    }
    return dims
  }

  private funcRest(spec: TypeSpec, nameTok: Token): FuncDecl {
    this.expect('(')
    const params: Param[] = []
    if (this.is('void') && this.is(')', this.peek())) this.i++
    if (!this.is(')')) {
      do {
        if (this.is('...')) this.err('variadic functions are not supported in this simulator')
        const ps = this.typeSpec()
        const pn = this.ident()
        params.push({ name: pn.v, baseType: ps.type, dims: this.dims(), line: pn.line, col: pn.col })
        if (this.is('=')) this.err('default arguments are not supported in this simulator')
      } while (this.accept(','))
    }
    this.expect(')')
    const f: FuncDecl = { name: nameTok.v, ret: spec.type, params, line: nameTok.line, col: nameTok.col }
    if (this.accept(';')) return f
    if (!this.is('{')) this.err(`expected '{' or ';' before '${this.describe(this.t)}'`)
    f.body = this.block()
    return f
  }

  private declRest(spec: TypeSpec, firstName: Token, start: Token): Stmt & { k: 'decl' } {
    const decls: Declarator[] = []
    let nameTok = firstName
    while (true) {
      const d: Declarator = { name: nameTok.v, baseType: spec.type, dims: this.dims(), line: nameTok.line, col: nameTok.col }
      if (this.is('(')) this.err('constructor arguments are not supported in this simulator')
      if (this.accept('=')) d.init = this.is('{') ? this.initList() : this.assignment()
      decls.push(d)
      if (!this.accept(',')) break
      nameTok = this.ident()
    }
    this.expect(';')
    return { k: 'decl', decls, isConst: spec.isConst, isStatic: spec.isStatic, line: start.line, col: start.col }
  }

  private initList(): Expr {
    return this.nest(() => this.initListInner())
  }

  private initListInner(): Expr {
    const open = this.expect('{')
    const items: Expr[] = []
    if (!this.is('}')) {
      do {
        if (this.is('}')) break
        items.push(this.is('{') ? this.initList() : this.assignment())
      } while (this.accept(','))
    }
    this.expect('}')
    return { k: 'init', items, line: open.line, col: open.col }
  }

  private block(): Stmt & { k: 'block' } {
    const open = this.expect('{')
    const body: Stmt[] = []
    while (!this.is('}')) {
      if (this.t.k === 'eof') this.err("expected '}' at end of input")
      body.push(this.statement())
    }
    this.i++
    return { k: 'block', body, line: open.line, col: open.col }
  }

  private isDeclStart(): boolean {
    if (!this.isTypeStart()) return false
    // `int(x)` / `String(x)` at the start of a statement is an expression.
    return !(CAST_WORDS.has(this.t.v) && this.is('(', this.peek()))
  }

  private statement(): Stmt {
    return this.nest(() => this.statementInner())
  }

  private statementInner(): Stmt {
    const t = this.t
    const pos = { line: t.line, col: t.col }
    this.checkUnsupported()
    if (this.is('{')) return this.block()
    if (this.accept(';')) return { k: 'empty', ...pos }
    if (this.isDeclStart()) {
      const spec = this.typeSpec()
      const name = this.ident()
      if (this.is('(')) this.err('a function cannot be defined inside another function', name)
      return this.declRest(spec, name, t)
    }
    if (t.k === 'id') {
      switch (t.v) {
        case 'if': {
          this.i++
          this.expect('(')
          const c = this.expression()
          this.expect(')')
          const then = this.statement()
          const els = this.accept('else') ? this.statement() : undefined
          return { k: 'if', c, then, else: els, ...pos }
        }
        case 'while': {
          this.i++
          this.expect('(')
          const c = this.expression()
          this.expect(')')
          return { k: 'while', c, body: this.statement(), ...pos }
        }
        case 'do': {
          this.i++
          const body = this.statement()
          this.expect('while', "'while'")
          this.expect('(')
          const c = this.expression()
          this.expect(')')
          this.expect(';')
          return { k: 'do', body, c, ...pos }
        }
        case 'for': {
          this.i++
          this.expect('(')
          let init: Stmt | undefined
          if (this.accept(';')) init = undefined
          else if (this.isDeclStart()) {
            const spec = this.typeSpec()
            init = this.declRest(spec, this.ident(), this.t)
          } else {
            const e = this.expression()
            this.expect(';')
            init = { k: 'expr', e, line: e.line, col: e.col }
          }
          const c = this.is(';') ? undefined : this.expression()
          this.expect(';')
          const step = this.is(')') ? undefined : this.expression()
          this.expect(')')
          return { k: 'for', init, c, step, body: this.statement(), ...pos }
        }
        case 'switch': {
          this.i++
          this.expect('(')
          const e = this.expression()
          this.expect(')')
          this.expect('{')
          const body: Stmt[] = []
          while (!this.is('}')) {
            if (this.t.k === 'eof') this.err("expected '}' at end of input")
            body.push(this.statement())
          }
          this.i++
          return { k: 'switch', e, body, ...pos }
        }
        case 'case': {
          this.i++
          const value = this.conditional()
          this.expect(':')
          return { k: 'case', value, ...pos }
        }
        case 'default':
          this.i++
          this.expect(':')
          return { k: 'case', ...pos }
        case 'break':
          this.i++
          this.expect(';')
          return { k: 'break', ...pos }
        case 'continue':
          this.i++
          this.expect(';')
          return { k: 'continue', ...pos }
        case 'return': {
          this.i++
          const e = this.is(';') ? undefined : this.expression()
          this.expect(';')
          return { k: 'return', e, ...pos }
        }
        case 'else':
          this.err("'else' without a previous 'if'")
      }
    }
    const e = this.expression()
    this.expect(';')
    return { k: 'expr', e, ...pos }
  }

  expression(): Expr {
    let e = this.assignment()
    while (this.is(',')) {
      const op = this.t
      this.i++
      e = { k: 'comma', l: e, r: this.assignment(), line: op.line, col: op.col }
    }
    return e
  }

  private assignment(): Expr {
    const target = this.conditional()
    if (this.t.k === 'punct' && ASSIGN_OPS.has(this.t.v)) {
      const op = this.t
      this.i++
      const value = this.assignment()
      return { k: 'assign', op: op.v, target, value, line: op.line, col: op.col }
    }
    return target
  }

  private conditional(): Expr {
    const c = this.binary(1)
    if (!this.is('?')) return c
    const q = this.t
    this.i++
    const a = this.expression()
    this.expect(':')
    const b = this.assignment()
    return { k: 'cond', c, a, b, line: q.line, col: q.col }
  }

  private binary(minPrec: number): Expr {
    let l = this.unary()
    while (this.t.k === 'punct') {
      const op = this.t.v
      const prec = BINARY_PREC[op]
      if (prec === undefined || prec < minPrec) break
      const tok = this.t
      this.i++
      const r = this.binary(prec + 1)
      const pos = { line: tok.line, col: tok.col }
      l = op === '&&' || op === '||' ? { k: 'logical', op, l, r, ...pos } : { k: 'binary', op, l, r, ...pos }
    }
    return l
  }

  private nest<R>(f: () => R): R {
    if (++this.depth > MAX_NESTING) this.err(`code is nested too deeply (more than ${MAX_NESTING} levels)`)
    try {
      return f()
    } finally {
      this.depth--
    }
  }

  private unary(): Expr {
    return this.nest(() => this.unaryInner())
  }

  private unaryInner(): Expr {
    const t = this.t
    const pos = { line: t.line, col: t.col }
    if (t.k === 'punct') {
      switch (t.v) {
        case '-':
        case '+':
        case '!':
        case '~':
          this.i++
          return { k: 'unary', op: t.v, e: this.unary(), ...pos }
        case '++':
        case '--':
          this.i++
          return { k: 'update', op: t.v, prefix: true, e: this.unary(), ...pos }
        case '&':
          this.err('pointers are not supported in this simulator')
          break
        case '*':
          this.err('pointers are not supported in this simulator')
          break
        case '(':
          if (this.isTypeStart(this.peek())) {
            this.i++
            const spec = this.typeSpec()
            this.expect(')')
            return { k: 'cast', t: spec.type, e: this.unary(), ...pos }
          }
      }
    }
    if (this.is('sizeof')) {
      this.i++
      if (this.is('(') && this.isTypeStart(this.peek())) {
        this.i++
        const spec = this.typeSpec()
        this.expect(')')
        return { k: 'sizeof', t: spec.type, ...pos }
      }
      return { k: 'sizeof', e: this.unary(), ...pos }
    }
    return this.postfix()
  }

  private postfix(): Expr {
    let e = this.primary()
    while (true) {
      const t = this.t
      const pos = { line: t.line, col: t.col }
      if (this.is('[')) {
        this.i++
        const idx = this.expression()
        this.expect(']')
        e = { k: 'index', arr: e, idx, ...pos }
      } else if (this.is('.')) {
        this.i++
        const name = this.t
        if (name.k !== 'id') this.err(`expected member name before '${this.describe(name)}'`)
        this.i++
        if (!this.is('(')) this.err(`'${name.v}' must be called as a function`, name)
        e = { k: 'method', obj: e, name: name.v, args: this.args(), line: name.line, col: name.col }
      } else if (this.is('->')) {
        this.err('pointers are not supported in this simulator')
      } else if (this.is('++') || this.is('--')) {
        this.i++
        e = { k: 'update', op: t.v as '++' | '--', prefix: false, e, ...pos }
      } else if (this.is('(')) {
        this.err('only named functions can be called', t)
      } else {
        return e
      }
    }
  }

  private args(): Expr[] {
    this.expect('(')
    const args: Expr[] = []
    if (!this.is(')')) {
      do args.push(this.assignment())
      while (this.accept(','))
    }
    this.expect(')')
    return args
  }

  private primary(): Expr {
    const t = this.t
    const pos = { line: t.line, col: t.col }
    switch (t.k) {
      case 'num':
      case 'chr':
        this.i++
        return { k: 'num', v: t.num, t: primOf(t.numType), ...pos }
      case 'str': {
        this.i++
        let v = t.v
        // Adjacent string literals are joined, as in C.
        while (this.t.k === 'str') v += this.toks[this.i++].v
        return { k: 'str', v, ...pos }
      }
      case 'id': {
        this.checkUnsupported()
        if (CAST_WORDS.has(t.v) && this.is('(', this.peek())) {
          this.i++
          const type = resolveTypeWords([t], (m, at) => this.err(m, at))
          const args = this.args()
          if (type.k === 'prim' && type.p === 'string') return { k: 'call', name: 'String', args, ...pos }
          if (args.length !== 1) this.err(`'${t.v}(...)' takes exactly one value`, t)
          return { k: 'cast', t: type, e: args[0], ...pos }
        }
        if (this.isTypeStart()) this.err(`expected expression before '${t.v}'`)
        this.i++
        if (this.is('(')) return { k: 'call', name: t.v, args: this.args(), ...pos }
        return { k: 'ident', name: t.v, ...pos }
      }
      case 'punct':
        if (t.v === '(') {
          this.i++
          const e = this.expression()
          this.expect(')')
          return e
        }
        break
      default:
        break
    }
    return this.err(`expected expression before '${this.describe(t)}'`)
  }
}

function resolveTypeWords(words: Token[], err: (m: string, at: Token) => never): Type {
  const w = words.map((t) => t.v)
  const key = w.join(' ')
  const single: Record<string, Prim | 'servo'> = {
    void: 'void',
    bool: 'bool',
    boolean: 'bool',
    char: 'char',
    'signed char': 'int8',
    int8_t: 'int8',
    'unsigned char': 'uint8',
    byte: 'uint8',
    uint8_t: 'uint8',
    int: 'int16',
    short: 'int16',
    'short int': 'int16',
    signed: 'int16',
    'signed int': 'int16',
    'signed short': 'int16',
    int16_t: 'int16',
    unsigned: 'uint16',
    'unsigned int': 'uint16',
    'unsigned short': 'uint16',
    'unsigned short int': 'uint16',
    word: 'uint16',
    uint16_t: 'uint16',
    size_t: 'uint16',
    long: 'int32',
    'long int': 'int32',
    'signed long': 'int32',
    'signed long int': 'int32',
    int32_t: 'int32',
    'unsigned long': 'uint32',
    'unsigned long int': 'uint32',
    uint32_t: 'uint32',
    float: 'float',
    double: 'float',
    'long double': 'float',
    String: 'string',
    Servo: 'servo',
  }
  const p = single[key]
  if (p === undefined) {
    if (key.includes('long long')) err('long long is not supported in this simulator', words[0])
    err(`invalid type '${key}'`, words[0])
  }
  return p === 'servo' ? T.servo : primOf(p)
}
