import type { Declarator, Expr, FuncDecl, Program, Stmt, VarRef } from './ast'
import { CONSTANTS, FUNCTIONS, SERIAL_METHODS, SERVO_METHODS, STRING_METHODS, type BuiltinSig } from './builtins'
import { binaryOp, SketchRuntimeError } from './ops'
import { utf8Encode } from './print'
import { CompileError } from './tokenizer'
import {
  arith,
  arrayOf,
  conv,
  isInteger,
  isNumeric,
  isString,
  isVoid,
  primOf,
  promote,
  sameType,
  sizeOf,
  T,
  typeName,
  type Type,
} from './types'

/** The ATmega328P has 2 KB of SRAM for globals, stack and heap. */
export const UNO_RAM_BYTES = 2048
const RETURN_ADDRESS_BYTES = 2

type Sym =
  | { kind: 'var'; type: Type; ref: VarRef; isConst: boolean; constValue?: number }
  | { kind: 'func'; f: FuncDecl }

/** The checked program: every node annotated, ready to run. */
export interface CheckedProgram {
  /** Top-level declarations, run in order before setup(). */
  globals: (Stmt & { k: 'decl' })[]
  globalCount: number
  /** RAM taken by globals and static locals. */
  globalBytes: number
  setup: FuncDecl
  loop: FuncDecl
}

interface FnCtx {
  fn: FuncDecl
  nextSlot: number
  maxSlot: number
  loops: number
  switches: number
  bytes: number
}

export function check(program: Program): CheckedProgram {
  return new Checker().run(program)
}

class Checker {
  private readonly globalsScope = new Map<string, Sym>()
  private scopes: Map<string, Sym>[] = []
  private globalCount = 0
  private globalBytes = 0
  private ctx: FnCtx | null = null
  private readonly defined = new Map<string, FuncDecl>()
  private readonly declared = new Map<string, FuncDecl>()

  private err(msg: string, at: { line: number; col: number }): never {
    throw new CompileError(msg, at.line, at.col)
  }

  run(program: Program): CheckedProgram {
    // Functions are visible everywhere (the Arduino IDE generates prototypes); variables are not.
    for (const item of program.items) {
      if (item.k !== 'func') continue
      const f = item.f
      this.resolveParams(f)
      if (CONSTANTS[f.name] || f.name === 'Serial') this.err(`'${f.name}' is a reserved name`, f)
      const prev = this.declared.get(f.name)
      if (prev && !sameSignature(prev, f)) {
        this.err(`conflicting declaration of '${f.name}' (function overloading is not supported)`, f)
      }
      if (f.body) {
        if (this.defined.has(f.name)) this.err(`redefinition of '${f.name}'`, f)
        this.defined.set(f.name, f)
      }
      if (!prev) this.declared.set(f.name, f)
    }
    for (const [name, f] of this.declared) {
      this.globalsScope.set(name, { kind: 'func', f: this.defined.get(name) ?? f })
    }

    const globals: (Stmt & { k: 'decl' })[] = []
    this.scopes = [this.globalsScope]
    for (const item of program.items) {
      if (item.k === 'globals') {
        this.decl(item.d, true)
        globals.push(item.d)
      } else if (item.f.body) {
        this.func(item.f)
      }
    }

    const setup = this.defined.get('setup')
    const loop = this.defined.get('loop')
    const last = program.items.length ? lastLine(program) : { line: 1, col: 1 }
    if (!setup) this.err("undefined reference to 'setup()': every sketch needs void setup()", last)
    if (!loop) this.err("undefined reference to 'loop()': every sketch needs void loop()", last)
    if (setup.params.length || loop.params.length) this.err('setup() and loop() take no parameters', setup)
    for (const f of [setup, loop]) if (!isVoid(f.ret)) this.err(`'${f.name}()' must be declared 'void ${f.name}()'`, f)
    return { globals, globalCount: this.globalCount, globalBytes: this.globalBytes, setup, loop }
  }

  // ----- declarations -----

  private resolveParams(f: FuncDecl) {
    for (const p of f.params) {
      if (p.type) continue
      if (isVoid(p.baseType)) this.err(`parameter '${p.name}' has incomplete type 'void'`, p)
      let t = p.baseType
      for (let i = p.dims.length - 1; i >= 0; i--) {
        const d = p.dims[i]
        t = arrayOf(t, i === 0 ? -1 : this.arraySize(d, p))
      }
      p.type = t
    }
  }

  private arraySize(d: Expr | null, at: { line: number; col: number }): number {
    if (!d) this.err('array size missing', at)
    this.expr(d)
    const v = this.constEval(d)
    if (v === undefined || !isInteger(d.ty!)) this.err('array size must be a constant integer', d)
    if (v <= 0) this.err('array size must be greater than zero', d)
    if (v > 4096) this.err('array is too large for the Arduino Uno (2 KB of RAM)', d)
    return v
  }

  private func(f: FuncDecl) {
    this.ctx = { fn: f, nextSlot: 0, maxSlot: 0, loops: 0, switches: 0, bytes: RETURN_ADDRESS_BYTES }
    const scope = new Map<string, Sym>()
    for (const p of f.params) {
      if (scope.has(p.name)) this.err(`redefinition of parameter '${p.name}'`, p)
      scope.set(p.name, { kind: 'var', type: p.type!, ref: { kind: 'local', slot: this.ctx.nextSlot++ }, isConst: false })
      this.ctx.bytes += sizeOf(p.type!)
    }
    this.ctx.maxSlot = this.ctx.nextSlot
    this.scopes.push(scope)
    for (const s of f.body!.body) this.stmt(s)
    markSus(f.body!)
    this.scopes.pop()
    f.frameSize = this.ctx.maxSlot
    f.frameBytes = this.ctx.bytes
    this.ctx = null
  }

  private decl(s: Stmt & { k: 'decl' }, global: boolean) {
    const scope = this.scopes[this.scopes.length - 1]
    for (const d of s.decls) {
      if (scope.has(d.name)) {
        const prev = scope.get(d.name)!
        this.err(prev.kind === 'func' ? `'${d.name}' redeclared as a different kind of symbol` : `redeclaration of '${d.name}'`, d)
      }
      if (CONSTANTS[d.name] || d.name === 'Serial') this.err(`'${d.name}' is a reserved name`, d)
      if (isVoid(d.baseType)) this.err(`variable '${d.name}' declared void`, d)
      this.declType(d)
      const type = d.type!
      if (type.k === 'servo' || (type.k === 'array' && type.elem.k === 'servo')) {
        if (d.init) this.err('a Servo cannot be initialised with a value', d)
      }
      if (d.init) this.initializer(d.init, type, d)
      else if (s.isConst) this.err(`uninitialized const '${d.name}'`, d)

      let ref: VarRef
      if (global || s.isStatic) {
        ref = { kind: 'global', slot: this.globalCount++ }
        if (!global) d.staticFlag = this.globalCount++
        this.globalBytes += sizeOf(type)
        if (this.globalBytes > UNO_RAM_BYTES) {
          this.err(`global variables use ${this.globalBytes} bytes, more than the Uno's ${UNO_RAM_BYTES} bytes of RAM`, d)
        }
      } else {
        const ctx = this.ctx!
        ref = { kind: 'local', slot: ctx.nextSlot++ }
        ctx.maxSlot = Math.max(ctx.maxSlot, ctx.nextSlot)
        ctx.bytes += sizeOf(type)
      }
      d.ref = ref
      let constValue: number | undefined
      if (s.isConst && d.init && type.k === 'prim' && isNumeric(type)) {
        const v = this.constEval(d.init)
        if (v !== undefined) constValue = conv(v, type.p)
      }
      scope.set(d.name, { kind: 'var', type, ref, isConst: s.isConst, constValue })
    }
  }

  private declType(d: Declarator) {
    let t = d.baseType
    for (let i = d.dims.length - 1; i >= 0; i--) {
      const dim = d.dims[i]
      if (dim === null && i === 0 && d.init) t = arrayOf(t, inferredLength(d.init, d, (m, at) => this.err(m, at)))
      else t = arrayOf(t, this.arraySize(dim, d))
    }
    if (t.k === 'array' && sizeOf(t) > UNO_RAM_BYTES) {
      this.err(`array '${d.name}' needs ${sizeOf(t)} bytes, more than the Uno's ${UNO_RAM_BYTES} bytes of RAM`, d)
    }
    d.type = t
  }

  private initializer(init: Expr, type: Type, at: { line: number; col: number }) {
    if (type.k === 'array') {
      if (init.k === 'str' && type.elem.k === 'prim' && type.elem.p === 'char') {
        if (utf8Encode(init.v).length + 1 > type.size) this.err('initializer-string for char array is too long', init)
        init.ty = type
        return
      }
      if (init.k !== 'init') this.err(`array must be initialized with a brace-enclosed initializer`, init)
      if (init.items.length > type.size) this.err(`too many initializers for '${typeName(type)}'`, init)
      for (const item of init.items) this.initializer(item, type.elem, item)
      init.ty = type
      return
    }
    if (init.k === 'init') {
      if (init.items.length !== 1) this.err(`scalar '${typeName(type)}' needs exactly one initializer`, init)
      this.initializer(init.items[0], type, at)
      init.ty = type
      return
    }
    const vt = this.expr(init)
    this.assignable(type, vt, init)
  }

  private assignable(target: Type, value: Type, at: { line: number; col: number }) {
    if (target.k === 'prim' && target.p === 'string') {
      if (isNumeric(value) || isString(value) || isCharArray(value)) return
    } else if (isNumeric(target) && isNumeric(value)) {
      return
    }
    this.err(`cannot convert '${typeName(value)}' to '${typeName(target)}'`, at)
  }

  // ----- statements -----

  private stmt(s: Stmt) {
    const ctx = this.ctx!
    switch (s.k) {
      case 'block': {
        const saved = ctx.nextSlot
        this.scopes.push(new Map())
        for (const c of s.body) this.stmt(c)
        this.scopes.pop()
        ctx.nextSlot = saved
        return
      }
      case 'decl':
        this.decl(s, false)
        return
      case 'expr':
        this.expr(s.e)
        return
      case 'if':
        this.cond(s.c)
        this.scoped(s.then)
        if (s.else) this.scoped(s.else)
        return
      case 'while':
        this.cond(s.c)
        ctx.loops++
        this.scoped(s.body)
        ctx.loops--
        return
      case 'do':
        ctx.loops++
        this.scoped(s.body)
        ctx.loops--
        this.cond(s.c)
        return
      case 'for': {
        const saved = ctx.nextSlot
        this.scopes.push(new Map())
        if (s.init) this.stmt(s.init)
        if (s.c) this.cond(s.c)
        if (s.step) this.expr(s.step)
        ctx.loops++
        this.scoped(s.body)
        ctx.loops--
        this.scopes.pop()
        ctx.nextSlot = saved
        return
      }
      case 'switch': {
        const t = this.expr(s.e)
        if (!isInteger(t)) this.err(`switch quantity not an integer`, s.e)
        s.labels = new Map()
        const saved = ctx.nextSlot
        this.scopes.push(new Map())
        ctx.switches++
        s.body.forEach((c, i) => {
          if (c.k === 'case') {
            if (!c.value) {
              if (s.defaultAt !== undefined) this.err('multiple default labels in one switch', c)
              s.defaultAt = i
              return
            }
            this.expr(c.value)
            const v = this.constEval(c.value)
            if (v === undefined || !isInteger(c.value.ty!)) this.err('case label must be a constant integer', c.value)
            const key = conv(v, promote(t))
            if (s.labels!.has(key)) this.err(`duplicate case value`, c)
            s.labels!.set(key, i)
          } else {
            this.stmt(c)
          }
        })
        ctx.switches--
        this.scopes.pop()
        ctx.nextSlot = saved
        return
      }
      case 'case':
        this.err(s.value ? "case label not within a switch statement" : "'default' label not within a switch statement", s)
        return
      case 'break':
        if (ctx.loops === 0 && ctx.switches === 0) this.err('break statement not within loop or switch', s)
        return
      case 'continue':
        if (ctx.loops === 0) this.err('continue statement not within a loop', s)
        return
      case 'return': {
        const ret = ctx.fn.ret
        if (s.e) {
          const t = this.expr(s.e)
          if (isVoid(ret)) this.err(`return-statement with a value, in function returning 'void'`, s)
          this.assignable(ret, t, s.e)
        } else if (!isVoid(ret)) {
          this.err(`return-statement with no value, in function returning '${typeName(ret)}'`, s)
        }
        return
      }
      case 'empty':
        return
    }
  }

  /** A statement used as a loop/if body gets its own scope, as in C++. */
  private scoped(s: Stmt) {
    if (s.k === 'block') return this.stmt(s)
    const ctx = this.ctx!
    const saved = ctx.nextSlot
    this.scopes.push(new Map())
    this.stmt(s)
    this.scopes.pop()
    ctx.nextSlot = saved
  }

  private cond(e: Expr) {
    const t = this.expr(e)
    if (!isNumeric(t)) this.err(`could not convert '${typeName(t)}' to 'bool'`, e)
  }

  // ----- expressions -----

  private lookup(name: string): Sym | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const s = this.scopes[i].get(name)
      if (s) return s
    }
    return undefined
  }

  private expr(e: Expr): Type {
    const t = this.exprInner(e)
    e.ty = t
    return t
  }

  private exprInner(e: Expr): Type {
    switch (e.k) {
      case 'num':
        e.sus = false
        return e.t
      case 'str':
        e.sus = false
        return T.string
      case 'ident': {
        e.sus = false
        const c = CONSTANTS[e.name]
        if (c) {
          e.ref = { kind: 'const', value: c.value }
          return c.type
        }
        if (e.name === 'Serial') this.err("'Serial' must be used with a function, e.g. Serial.println(...)", e)
        const s = this.lookup(e.name)
        if (!s) this.err(`'${e.name}' was not declared in this scope`, e)
        if (s.kind === 'func') this.err(`'${e.name}' is a function; call it with ${e.name}(...)`, e)
        e.ref = s.constValue !== undefined ? { kind: 'const', value: s.constValue } : s.ref
        return s.type
      }
      case 'unary': {
        const t = this.expr(e.e)
        e.sus = e.e.sus
        if (e.op === '!') {
          if (!isNumeric(t)) this.err(`no match for 'operator!' on '${typeName(t)}'`, e)
          return T.bool
        }
        if (e.op === '~' ? !isInteger(t) : !isNumeric(t)) this.err(`invalid operand to unary '${e.op}'`, e)
        e.opType = primOf(promote(t))
        return e.opType
      }
      case 'update': {
        const t = this.expr(e.e)
        e.sus = e.e.sus
        this.lvalue(e.e)
        if (!isNumeric(t)) this.err(`cannot apply '${e.op}' to '${typeName(t)}'`, e)
        return t
      }
      case 'binary': {
        const lt = this.expr(e.l)
        const rt = this.expr(e.r)
        e.sus = e.l.sus || e.r.sus
        return this.binaryType(e.op, lt, rt, e, (ot) => (e.opType = ot))
      }
      case 'logical': {
        const lt = this.expr(e.l)
        const rt = this.expr(e.r)
        e.sus = e.l.sus || e.r.sus
        if (!isNumeric(lt) || !isNumeric(rt)) this.err(`invalid operands to '${e.op}'`, e)
        return T.bool
      }
      case 'assign': {
        const tt = this.expr(e.target)
        const vt = this.expr(e.value)
        e.sus = e.target.sus || e.value.sus
        this.lvalue(e.target)
        if (e.op === '=') {
          this.assignable(tt, vt, e)
          return tt
        }
        const op = e.op.slice(0, -1)
        this.binaryType(op, tt, vt, e, (ot) => (e.opType = ot))
        return tt
      }
      case 'cond': {
        const ct = this.expr(e.c)
        const at = this.expr(e.a)
        const bt = this.expr(e.b)
        e.sus = e.c.sus || e.a.sus || e.b.sus
        if (!isNumeric(ct)) this.err(`could not convert '${typeName(ct)}' to 'bool'`, e.c)
        if (isNumeric(at) && isNumeric(bt)) return primOf(arith(at, bt))
        if ((isString(at) || isNumeric(at)) && (isString(bt) || isNumeric(bt))) return T.string
        if (sameType(at, bt)) return at
        return this.err(`operands to '?:' have different types '${typeName(at)}' and '${typeName(bt)}'`, e)
      }
      case 'call':
        return this.call(e)
      case 'method':
        return this.method(e)
      case 'index': {
        const at = this.expr(e.arr)
        const it = this.expr(e.idx)
        e.sus = e.arr.sus || e.idx.sus
        if (at.k !== 'array') this.err(`'${typeName(at)}' cannot be indexed with []`, e)
        if (!isInteger(it)) this.err('array index must be an integer', e.idx)
        return at.elem
      }
      case 'cast': {
        const vt = this.expr(e.e)
        e.sus = e.e.sus
        if (isString(e.t)) {
          if (!isNumeric(vt) && !isString(vt)) this.err(`cannot convert '${typeName(vt)}' to String`, e)
          return T.string
        }
        if (!isNumeric(e.t) || !isNumeric(vt)) this.err(`invalid cast from '${typeName(vt)}' to '${typeName(e.t)}'`, e)
        return e.t
      }
      case 'sizeof': {
        e.sus = false
        if (e.e) this.expr(e.e)
        e.size = sizeOf(e.t ?? e.e!.ty!)
        return T.uint16
      }
      case 'comma': {
        this.expr(e.l)
        const t = this.expr(e.r)
        e.sus = e.l.sus || e.r.sus
        return t
      }
      case 'init':
        return this.err('a brace-enclosed list can only initialize a variable', e)
    }
  }

  private binaryType(
    op: string,
    lt: Type,
    rt: Type,
    at: { line: number; col: number },
    setOp: (t: Type) => void,
  ): Type {
    const cmp = op === '==' || op === '!=' || op === '<' || op === '>' || op === '<=' || op === '>='
    if (isString(lt) || isString(rt)) {
      if (op === '+' && (isNumeric(lt) || isString(lt)) && (isNumeric(rt) || isString(rt))) {
        setOp(T.string)
        return T.string
      }
      if (cmp && isString(lt) && isString(rt)) {
        setOp(T.string)
        return T.bool
      }
      this.err(`invalid operands of types '${typeName(lt)}' and '${typeName(rt)}' to binary '${op}'`, at)
    }
    if (!isNumeric(lt) || !isNumeric(rt)) {
      this.err(`invalid operands of types '${typeName(lt)}' and '${typeName(rt)}' to binary '${op}'`, at)
    }
    const intOnly = op === '%' || op === '&' || op === '|' || op === '^' || op === '<<' || op === '>>'
    if (intOnly && (!isInteger(lt) || !isInteger(rt))) {
      this.err(`invalid operands of types '${typeName(lt)}' and '${typeName(rt)}' to binary '${op}'`, at)
    }
    if (op === '<<' || op === '>>') {
      const t = primOf(promote(lt))
      setOp(t)
      return t
    }
    const t = primOf(arith(lt, rt))
    setOp(t)
    return cmp ? T.bool : t
  }

  private lvalue(e: Expr) {
    if (e.k === 'ident') {
      const s = this.lookup(e.name)
      if (CONSTANTS[e.name] || !s || s.kind !== 'var') this.err(`lvalue required: cannot assign to '${e.name}'`, e)
      if (s.isConst) this.err(`assignment of read-only variable '${e.name}'`, e)
      if (s.type.k === 'array') this.err(`invalid array assignment to '${e.name}'`, e)
      if (s.type.k === 'servo') this.err(`cannot assign to Servo '${e.name}'`, e)
      return
    }
    if (e.k === 'index') {
      if (e.ty!.k === 'array') this.err('invalid array assignment', e)
      let base: Expr = e
      while (base.k === 'index') base = base.arr
      if (base.k === 'ident') {
        const s = this.lookup(base.name)
        if (s && s.kind === 'var' && s.isConst) this.err(`assignment of read-only location '${base.name}[...]'`, e)
      }
      return
    }
    this.err('lvalue required as left operand of assignment', e)
  }

  private args(args: Expr[], sig: BuiltinSig, name: string, at: { line: number; col: number }): Type[] {
    if (args.length < sig.min) this.err(`too few arguments to function '${name}'`, at)
    if (args.length > sig.max) this.err(`too many arguments to function '${name}'`, at)
    return args.map((a) => {
      const t = this.expr(a)
      if (sig.numeric && !isNumeric(t)) this.err(`cannot convert '${typeName(t)}' to a number in '${name}'`, a)
      return t
    })
  }

  private call(e: Expr & { k: 'call' }): Type {
    const sym = this.lookup(e.name)
    if (sym && sym.kind === 'var') this.err(`'${e.name}' cannot be used as a function`, e)
    if (sym && sym.kind === 'func') {
      const f = sym.f
      if (!this.defined.has(f.name)) this.err(`undefined reference to '${f.name}()'`, e)
      e.fn = f
      if (e.args.length !== f.params.length) {
        this.err(`${e.args.length < f.params.length ? 'too few' : 'too many'} arguments to function '${f.name}'`, e)
      }
      e.args.forEach((a, i) => {
        const pt = f.params[i].type!
        const at = this.expr(a)
        if (pt.k === 'array') {
          if (at.k !== 'array' || !sameType(at, pt)) {
            this.err(`cannot convert '${typeName(at)}' to '${typeName(pt)}' for argument ${i + 1}`, a)
          }
          if (pt.elem.k === 'array' && at.elem.k === 'array' && pt.elem.size !== at.elem.size) {
            this.err(`cannot convert '${typeName(at)}' to '${typeName(pt)}' for argument ${i + 1}`, a)
          }
        } else if (pt.k === 'servo') {
          this.err('Servo parameters are not supported in this simulator', a)
        } else {
          this.assignable(pt, at, a)
        }
      })
      e.sus = true
      return f.ret
    }
    const sig = FUNCTIONS[e.name]
    if (!sig) this.err(`'${e.name}' was not declared in this scope`, e)
    e.builtin = e.name
    const types = this.args(e.args, sig, e.name, e)
    if (e.name === 'F' && e.args[0].k !== 'str') this.err('F() takes a string literal', e)
    if (e.name === 'String') {
      if (types[0] && !isNumeric(types[0]) && !isString(types[0]) && !isCharArray(types[0])) {
        this.err(`cannot convert '${typeName(types[0])}' to String`, e.args[0])
      }
      if (types[1] && !isNumeric(types[1])) this.err('String(value, format) needs a number as format', e.args[1])
    }
    e.sus = !!sig.sus || e.args.some((a) => a.sus)
    return sig.ret(types)
  }

  private method(e: Expr & { k: 'method' }): Type {
    let table: Record<string, BuiltinSig>
    let what: string
    if (e.obj.k === 'ident' && e.obj.name === 'Serial' && !this.lookup('Serial')) {
      table = SERIAL_METHODS
      what = 'Serial'
      e.obj.ty = T.void
      e.obj.sus = false
    } else {
      const ot = this.expr(e.obj)
      if (ot.k === 'servo') {
        table = SERVO_METHODS
        what = 'Servo'
      } else if (isString(ot)) {
        table = STRING_METHODS
        what = 'String'
      } else {
        return this.err(`request for member '${e.name}' in a value of type '${typeName(ot)}'`, e)
      }
    }
    const sig = table[e.name]
    if (!sig) this.err(`'${what}' has no member named '${e.name}'`, e)
    e.builtin = `${what}.${e.name}`
    const types = this.args(e.args, sig, `${what}.${e.name}`, e)
    if (what === 'Serial' && (e.name === 'print' || e.name === 'println' || e.name === 'write')) {
      const t0 = types[0]
      if (t0 && !isNumeric(t0) && !isString(t0) && !isCharArray(t0)) this.err(`Serial.${e.name} cannot print '${typeName(t0)}'`, e.args[0])
      if (types[1] && !isNumeric(types[1])) this.err(`Serial.${e.name}: the format must be a number`, e.args[1])
    }
    e.sus = !!sig.sus || e.args.some((a) => a.sus) || !!e.obj.sus
    return sig.ret(types)
  }

  /** Value of a constant expression (already type-checked), or undefined if it is not constant. */
  private constEval(e: Expr): number | undefined {
    try {
      return this.constEvalInner(e)
    } catch (err) {
      if (err instanceof SketchRuntimeError) this.err(err.message, e)
      throw err
    }
  }

  private constEvalInner(e: Expr): number | undefined {
    const p = e.ty && e.ty.k === 'prim' ? e.ty.p : undefined
    if (!p || p === 'string' || p === 'void') return undefined
    switch (e.k) {
      case 'num':
        return e.v
      case 'ident':
        return e.ref?.kind === 'const' ? e.ref.value : undefined
      case 'sizeof':
        return e.size
      case 'cast': {
        const v = this.constEvalInner(e.e)
        return v === undefined ? undefined : conv(v, p)
      }
      case 'unary': {
        const v = this.constEvalInner(e.e)
        if (v === undefined) return undefined
        if (e.op === '!') return v === 0 ? 1 : 0
        const op = (e.opType as Type & { k: 'prim' }).p
        if (e.op === '-') return conv(-v, op)
        if (e.op === '~') return conv(~v, op)
        return v
      }
      case 'binary': {
        const l = this.constEvalInner(e.l)
        const r = this.constEvalInner(e.r)
        if (l === undefined || r === undefined) return undefined
        const op = (e.opType as Type & { k: 'prim' }).p
        const rp = e.op === '<<' || e.op === '>>' ? promote(e.r.ty!) : op
        return binaryOp(e.op, op, conv(l, op), conv(r, rp), e.line)
      }
      case 'logical': {
        const l = this.constEvalInner(e.l)
        const r = this.constEvalInner(e.r)
        if (l === undefined || r === undefined) return undefined
        return e.op === '&&' ? (l && r ? 1 : 0) : l || r ? 1 : 0
      }
      case 'cond': {
        const c = this.constEvalInner(e.c)
        const a = this.constEvalInner(e.a)
        const b = this.constEvalInner(e.b)
        if (c === undefined || a === undefined || b === undefined) return undefined
        return conv(c ? a : b, p)
      }
      default:
        return undefined
    }
  }
}

/**
 * Marks statements that may pause: loops (they yield to keep time moving) and anything calling a
 * user function or a blocking built-in. The rest run without a generator, which is much cheaper.
 */
function markSus(s: Stmt): boolean {
  let sus: boolean
  switch (s.k) {
    case 'block':
    case 'switch': {
      const inner = s.body.map(markSus).some(Boolean)
      sus = inner || (s.k === 'switch' && !!s.e.sus)
      break
    }
    case 'decl':
      sus = s.decls.some((d) => !!d.init && initSus(d.init))
      break
    case 'expr':
      sus = !!s.e.sus
      break
    case 'if': {
      const a = markSus(s.then)
      const b = s.else ? markSus(s.else) : false
      sus = !!s.c.sus || a || b
      break
    }
    case 'while':
    case 'do':
    case 'for':
      if (s.k === 'for' && s.init) markSus(s.init)
      markSus(s.body)
      sus = true
      break
    case 'return':
      sus = !!s.e?.sus
      break
    default:
      sus = false
  }
  s.sus = sus
  return sus
}

function initSus(e: Expr): boolean {
  return e.k === 'init' ? e.items.some(initSus) : !!e.sus
}

function isCharArray(t: Type): boolean {
  return t.k === 'array' && t.elem.k === 'prim' && t.elem.p === 'char'
}

function sameSignature(a: FuncDecl, b: FuncDecl): boolean {
  return (
    sameType(a.ret, b.ret) &&
    a.params.length === b.params.length &&
    a.params.every((p, i) => sameType(p.type!, b.params[i].type!))
  )
}

function inferredLength(
  init: Expr,
  at: { line: number; col: number },
  err: (m: string, at: { line: number; col: number }) => never,
): number {
  if (init.k === 'str') return utf8Encode(init.v).length + 1
  if (init.k === 'init') {
    if (init.items.length === 0) err('zero-size array', at)
    return init.items.length
  }
  return err('array must be initialized with a brace-enclosed initializer', init)
}

function lastLine(program: Program): { line: number; col: number } {
  const item = program.items[program.items.length - 1]
  return item.k === 'func' ? item.f : item.d
}
