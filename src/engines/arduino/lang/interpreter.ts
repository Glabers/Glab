import type { Declarator, Expr, FuncDecl, Stmt } from './ast'
import { UNO_RAM_BYTES, type CheckedProgram } from './checker'
import type { CostModel, Hardware } from './hardware'
import { binaryOp, makeRandom, SketchRuntimeError, stringCompare } from './ops'
import { charArrayText, formatValue, utf8Encode } from './print'
import { conv, isNumeric, promote, T, type Prim, type Type } from './types'

// A tree-walking interpreter written as generators: a statement yields when the simulated-time
// budget of the current run() is used up, and delay()/pulseIn()/full Serial buffer advance
// simulated time instead of blocking. So no sketch, however tight its loop, can block the caller.

const NORMAL = 0
const BREAK = 1
const CONTINUE = 2
const RETURN = 3

type Gen<T> = Generator<void, T, void>

interface Frame {
  s: unknown[]
  ret: Type
}

interface ServoObj {
  id: number
  pin: number
  min: number
  max: number
  us: number
  attached: boolean
}

interface LRef {
  obj: unknown[]
  key: number
  type: Type
}

const MAX_SERVOS = 12
/** Longest String a sketch may build: about half the Uno's RAM (the real heap is smaller still). */
export const MAX_STRING_CHARS = 1024
const INVALID_SERVO = 255

export interface InterpreterOptions {
  costs: CostModel
  seed: number
  maxCallDepth: number
}

export type RunOutcome = 'paused' | 'budget'

export class Interpreter {
  /** Absolute simulated time in µs. */
  now: number
  private until = 0
  private ops = 0
  private opsLimit = Infinity
  private readonly runStart: number
  private readonly globals: unknown[]
  private readonly gen: Gen<void>
  private depth = 0
  /** Bytes of AVR stack in use by the current call chain. */
  private stackBytes = 0
  /** Source line of the statement being run, for errors that do not carry one. */
  line = 1
  private retVal: unknown = undefined
  private nextServo = 0
  private readonly rng
  private readonly prog: CheckedProgram
  private readonly hw: Hardware
  private readonly c: CostModel
  private readonly maxDepth: number

  constructor(prog: CheckedProgram, hw: Hardware, opts: InterpreterOptions, startUs: number) {
    this.prog = prog
    this.hw = hw
    this.c = opts.costs
    this.maxDepth = opts.maxCallDepth
    this.rng = makeRandom(opts.seed)
    this.now = startUs
    this.runStart = startUs
    this.globals = new Array(prog.globalCount).fill(0)
    this.gen = this.main()
  }

  /**
   * Runs the sketch until simulated time reaches `until` or `opsLimit` statements have run.
   * Throws SketchRuntimeError on a runtime error.
   */
  run(until: number, opsLimit: number): RunOutcome {
    this.until = until
    this.ops = 0
    this.opsLimit = opsLimit
    if (this.now >= until) return 'paused'
    this.gen.next()
    return this.ops >= this.opsLimit && this.now < until ? 'budget' : 'paused'
  }

  // ----- scheduling -----

  private shouldYield(): boolean {
    return this.now >= this.until || this.ops >= this.opsLimit
  }

  /** Lets simulated time pass; returns once `us` µs have elapsed. */
  private *sleep(us: number): Gen<void> {
    const end = this.now + Math.max(0, us)
    while (this.now < end) {
      if (end <= this.until) this.now = end
      else {
        this.now = Math.max(this.now, this.until)
        yield
      }
    }
  }

  private *main(): Gen<void> {
    for (const d of this.prog.globals) yield* this.execDecl(d, null)
    yield* this.callUser(this.prog.setup, [])
    while (true) {
      yield* this.callUser(this.prog.loop, [])
      this.ops++
      this.now += this.c.loopUs
      if (this.shouldYield()) yield
    }
  }

  // ----- statements -----

  private *execBlock(body: Stmt[], f: Frame): Gen<number> {
    for (const s of body) {
      const r = s.sus ? yield* this.exec(s, f) : this.execSync(s, f)
      if (r !== NORMAL) return r
    }
    return NORMAL
  }

  /** Runs a statement that cannot pause (no loop, no user call, no blocking built-in). */
  private execSync(s: Stmt, f: Frame): number {
    this.ops++
    this.line = s.line
    switch (s.k) {
      case 'block':
        for (const c of s.body) {
          const r = this.execSync(c, f)
          if (r !== NORMAL) return r
        }
        return NORMAL
      case 'expr':
        this.now += this.c.statementUs
        this.ev(s.e, f)
        return NORMAL
      case 'decl':
        this.now += this.c.statementUs
        completed(this.execDecl(s, f))
        return NORMAL
      case 'if':
        this.now += this.c.statementUs
        if (this.ev(s.c, f) !== 0) return this.execSync(s.then, f)
        return s.else ? this.execSync(s.else, f) : NORMAL
      case 'switch': {
        this.now += this.c.statementUs
        const start = s.labels!.get(conv(this.ev(s.e, f) as number, promote(s.e.ty!))) ?? s.defaultAt
        if (start === undefined) return NORMAL
        for (let i = start; i < s.body.length; i++) {
          const st = s.body[i]
          if (st.k === 'case') continue
          const r = this.execSync(st, f)
          if (r === BREAK) return NORMAL
          if (r !== NORMAL) return r
        }
        return NORMAL
      }
      case 'return':
        this.now += this.c.statementUs
        this.retVal = s.e ? this.convertTo(this.ev(s.e, f), s.e.ty!, f.ret) : undefined
        return RETURN
      case 'break':
        return BREAK
      case 'continue':
        return CONTINUE
      case 'case':
      case 'empty':
        return NORMAL
      default:
        return completed(this.exec(s, f))
    }
  }

  private *exec(s: Stmt, f: Frame): Gen<number> {
    this.ops++
    this.line = s.line
    switch (s.k) {
      case 'block':
        return yield* this.execBlock(s.body, f)
      case 'expr':
        this.now += this.c.statementUs
        if (s.e.sus) yield* this.evg(s.e, f)
        else this.ev(s.e, f)
        return NORMAL
      case 'decl':
        this.now += this.c.statementUs
        yield* this.execDecl(s, f)
        return NORMAL
      case 'if': {
        this.now += this.c.statementUs
        const c = s.c.sus ? yield* this.evg(s.c, f) : this.ev(s.c, f)
        if (c !== 0) return s.then.sus ? yield* this.exec(s.then, f) : this.execSync(s.then, f)
        if (s.else) return s.else.sus ? yield* this.exec(s.else, f) : this.execSync(s.else, f)
        return NORMAL
      }
      case 'while':
        while (true) {
          this.now += this.c.statementUs
          if (this.shouldYield()) yield
          const c = s.c.sus ? yield* this.evg(s.c, f) : this.ev(s.c, f)
          if (c === 0) return NORMAL
          const r = s.body.sus ? yield* this.exec(s.body, f) : this.execSync(s.body, f)
          if (r === BREAK) return NORMAL
          if (r === RETURN) return r
        }
      case 'do':
        while (true) {
          const r = s.body.sus ? yield* this.exec(s.body, f) : this.execSync(s.body, f)
          if (r === BREAK) return NORMAL
          if (r === RETURN) return r
          this.now += this.c.statementUs
          if (this.shouldYield()) yield
          const c = s.c.sus ? yield* this.evg(s.c, f) : this.ev(s.c, f)
          if (c === 0) return NORMAL
        }
      case 'for': {
        if (s.init) yield* this.exec(s.init, f)
        while (true) {
          this.now += this.c.statementUs
          if (this.shouldYield()) yield
          if (s.c) {
            const c = s.c.sus ? yield* this.evg(s.c, f) : this.ev(s.c, f)
            if (c === 0) return NORMAL
          }
          const r = s.body.sus ? yield* this.exec(s.body, f) : this.execSync(s.body, f)
          if (r === BREAK) return NORMAL
          if (r === RETURN) return r
          if (s.step) {
            if (s.step.sus) yield* this.evg(s.step, f)
            else this.ev(s.step, f)
          }
        }
      }
      case 'switch': {
        this.now += this.c.statementUs
        const v = (s.e.sus ? yield* this.evg(s.e, f) : this.ev(s.e, f)) as number
        const start = s.labels!.get(conv(v, promote(s.e.ty!))) ?? s.defaultAt
        if (start === undefined) return NORMAL
        for (let i = start; i < s.body.length; i++) {
          const st = s.body[i]
          if (st.k === 'case') continue
          const r = st.sus ? yield* this.exec(st, f) : this.execSync(st, f)
          if (r === BREAK) return NORMAL
          if (r !== NORMAL) return r
        }
        return NORMAL
      }
      case 'break':
        return BREAK
      case 'continue':
        return CONTINUE
      case 'return':
        this.now += this.c.statementUs
        if (s.e) {
          const v = s.e.sus ? yield* this.evg(s.e, f) : this.ev(s.e, f)
          this.retVal = this.convertTo(v, s.e.ty!, f.ret)
        } else {
          this.retVal = undefined
        }
        return RETURN
      case 'case':
      case 'empty':
        return NORMAL
    }
  }

  private *execDecl(s: Stmt & { k: 'decl' }, f: Frame | null): Gen<void> {
    for (const d of s.decls) {
      const ref = d.ref!
      if (d.staticFlag !== undefined) {
        if (this.globals[d.staticFlag] === 1) continue
        this.globals[d.staticFlag] = 1
      }
      const value = yield* this.initValue(d, d.type!, d.init, f)
      if (ref.kind === 'global') this.globals[ref.slot] = value
      else if (ref.kind === 'local') f!.s[ref.slot] = value
    }
  }

  private *initValue(d: Declarator, type: Type, init: Expr | undefined, f: Frame | null): Gen<unknown> {
    if (type.k === 'array') {
      const arr = this.defaultValue(type) as unknown[]
      if (init?.k === 'str') {
        utf8Encode(init.v).forEach((b, i) => (arr[i] = conv(b, 'char')))
      } else if (init?.k === 'init') {
        for (let i = 0; i < init.items.length; i++) arr[i] = yield* this.initValue(d, type.elem, init.items[i], f)
      }
      return arr
    }
    if (!init) return this.defaultValue(type)
    if (init.k === 'init') return yield* this.initValue(d, type, init.items[0], f)
    const frame = f ?? { s: [], ret: T.void }
    const v = init.sus ? yield* this.evg(init, frame) : this.ev(init, frame)
    return this.convertTo(v, init.ty!, type)
  }

  private defaultValue(type: Type): unknown {
    if (type.k === 'array') {
      const arr = new Array(type.size)
      for (let i = 0; i < type.size; i++) arr[i] = this.defaultValue(type.elem)
      return arr
    }
    if (type.k === 'servo') {
      const s: ServoObj = { id: this.nextServo++, pin: -1, min: 544, max: 2400, us: 1500, attached: false }
      return s
    }
    return type.p === 'string' ? '' : 0
  }

  // ----- calls -----

  private *callUser(fn: FuncDecl, args: unknown[]): Gen<unknown> {
    const bytes = fn.frameBytes ?? 2
    if (++this.depth > this.maxDepth || this.prog.globalBytes + this.stackBytes + bytes > UNO_RAM_BYTES) {
      throw new SketchRuntimeError(`stack overflow: '${fn.name}' called too deeply (the Uno has only 2 KB of RAM)`, fn.line)
    }
    this.stackBytes += bytes
    this.ops++
    this.now += this.c.callUs
    if (this.shouldYield()) yield
    const frame: Frame = { s: new Array(fn.frameSize ?? 0).fill(0), ret: fn.ret }
    for (let i = 0; i < args.length; i++) frame.s[i] = args[i]
    const r = yield* this.execBlock(fn.body!.body, frame)
    this.depth--
    this.stackBytes -= bytes
    if (r === RETURN && this.retVal !== undefined) {
      const v = this.retVal
      this.retVal = undefined
      return v
    }
    return fn.ret.k === 'prim' && fn.ret.p === 'string' ? '' : 0
  }

  private argValue(a: Expr, v: unknown, param: Type): unknown {
    return param.k === 'array' ? v : this.convertTo(v, a.ty!, param)
  }

  // ----- expressions (synchronous: nodes that cannot pause) -----

  private ev(e: Expr, f: Frame): unknown {
    switch (e.k) {
      case 'num':
        return e.v
      case 'str':
        return e.v
      case 'ident': {
        const r = e.ref!
        if (r.kind === 'const') return r.value
        return r.kind === 'global' ? this.globals[r.slot] : f.s[r.slot]
      }
      case 'unary':
        return this.unary(e, this.ev(e.e, f) as number)
      case 'update':
        return this.update(e, this.lref(e.e, f))
      case 'binary':
        return this.binary(e, this.ev(e.l, f), this.ev(e.r, f))
      case 'logical':
        if (e.op === '&&') return this.ev(e.l, f) !== 0 && this.ev(e.r, f) !== 0 ? 1 : 0
        return this.ev(e.l, f) !== 0 || this.ev(e.r, f) !== 0 ? 1 : 0
      case 'assign': {
        const v = this.ev(e.value, f)
        return this.assign(e, this.lref(e.target, f), v)
      }
      case 'cond':
        return this.ev(e.c, f) !== 0
          ? this.convertTo(this.ev(e.a, f), e.a.ty!, e.ty!)
          : this.convertTo(this.ev(e.b, f), e.b.ty!, e.ty!)
      case 'call':
        return this.builtin(e.builtin!, e, e.args.map((a) => this.ev(a, f)))
      case 'method':
        return this.method(e, e.obj.ty!.k === 'prim' && e.obj.ty!.p === 'void' ? null : this.ev(e.obj, f), e.args.map((a) => this.ev(a, f)))
      case 'index':
        return this.index(e, this.ev(e.arr, f) as unknown[], this.ev(e.idx, f) as number)
      case 'cast':
        return this.convertTo(this.ev(e.e, f), e.e.ty!, e.t)
      case 'sizeof':
        return e.size!
      case 'comma':
        this.ev(e.l, f)
        return this.ev(e.r, f)
      case 'init':
        throw new SketchRuntimeError('unexpected initializer list', e.line)
    }
  }

  private lref(e: Expr, f: Frame): LRef {
    if (e.k === 'ident') {
      const r = e.ref!
      if (r.kind === 'global') return { obj: this.globals, key: r.slot, type: e.ty! }
      if (r.kind === 'local') return { obj: f.s, key: r.slot, type: e.ty! }
    } else if (e.k === 'index') {
      const arr = this.ev(e.arr, f) as unknown[]
      const i = this.ev(e.idx, f) as number
      this.checkIndex(e, arr, i)
      return { obj: arr, key: i, type: e.ty! }
    }
    throw new SketchRuntimeError('lvalue required', e.line)
  }

  // ----- expressions (generators: nodes that may pause) -----

  private *evg(e: Expr, f: Frame): Gen<unknown> {
    if (!e.sus) return this.ev(e, f)
    switch (e.k) {
      case 'unary':
        return this.unary(e, (yield* this.evg(e.e, f)) as number)
      case 'update':
        return this.update(e, yield* this.lrefg(e.e, f))
      case 'binary': {
        const l = yield* this.evg(e.l, f)
        const r = yield* this.evg(e.r, f)
        return this.binary(e, l, r)
      }
      case 'logical': {
        const l = yield* this.evg(e.l, f)
        if (e.op === '&&') return l !== 0 && (yield* this.evg(e.r, f)) !== 0 ? 1 : 0
        return l !== 0 || (yield* this.evg(e.r, f)) !== 0 ? 1 : 0
      }
      case 'assign': {
        const v = yield* this.evg(e.value, f)
        return this.assign(e, yield* this.lrefg(e.target, f), v)
      }
      case 'cond': {
        const c = yield* this.evg(e.c, f)
        const branch = c !== 0 ? e.a : e.b
        return this.convertTo(yield* this.evg(branch, f), branch.ty!, e.ty!)
      }
      case 'call': {
        const args: unknown[] = []
        for (const a of e.args) args.push(yield* this.evg(a, f))
        if (e.fn) {
          const fn = e.fn
          return yield* this.callUser(
            fn,
            args.map((v, i) => this.argValue(e.args[i], v, fn.params[i].type!)),
          )
        }
        return yield* this.builtinGen(e.builtin!, e, args)
      }
      case 'method': {
        const obj = e.obj.ty!.k === 'prim' && e.obj.ty!.p === 'void' ? null : yield* this.evg(e.obj, f)
        const args: unknown[] = []
        for (const a of e.args) args.push(yield* this.evg(a, f))
        return yield* this.methodGen(e, obj, args)
      }
      case 'index': {
        const arr = (yield* this.evg(e.arr, f)) as unknown[]
        return this.index(e, arr, (yield* this.evg(e.idx, f)) as number)
      }
      case 'cast':
        return this.convertTo(yield* this.evg(e.e, f), e.e.ty!, e.t)
      case 'comma':
        yield* this.evg(e.l, f)
        return yield* this.evg(e.r, f)
      default:
        return this.ev(e, f)
    }
  }

  private *lrefg(e: Expr, f: Frame): Gen<LRef> {
    if (!e.sus) return this.lref(e, f)
    if (e.k === 'index') {
      const arr = (yield* this.evg(e.arr, f)) as unknown[]
      const i = (yield* this.evg(e.idx, f)) as number
      this.checkIndex(e, arr, i)
      return { obj: arr, key: i, type: e.ty! }
    }
    return this.lref(e, f)
  }

  // ----- operator semantics shared by both evaluators -----

  private unary(e: Expr & { k: 'unary' }, v: number): number {
    if (e.op === '!') return v === 0 ? 1 : 0
    const p = primAt(e.opType!)
    const x = conv(v, p)
    if (e.op === '-') return conv(-x, p)
    if (e.op === '~') return conv(~x, p)
    return x
  }

  private update(e: Expr & { k: 'update' }, ref: LRef): number {
    const p = primAt(ref.type)
    const old = ref.obj[ref.key] as number
    const next = conv(old + (e.op === '++' ? 1 : -1), p)
    ref.obj[ref.key] = next
    return e.prefix ? next : old
  }

  private binary(e: Expr & { k: 'binary' }, l: unknown, r: unknown): unknown {
    return this.applyOp(e.op, e.opType!, e.l.ty!, e.r.ty!, l, r, e.line)
  }

  private applyOp(op: string, opType: Type, lt: Type, rt: Type, l: unknown, r: unknown, line: number): unknown {
    const p = primAt(opType)
    if (p === 'string') {
      if (op === '+') return this.checkString(this.toText(l, lt) + this.toText(r, rt))
      return stringCompare(op, l as string, r as string)
    }
    const rp = op === '<<' || op === '>>' ? promote(rt) : p
    return binaryOp(op, p, conv(l as number, p), conv(r as number, rp), line)
  }

  private assign(e: Expr & { k: 'assign' }, ref: LRef, v: unknown): unknown {
    let result: unknown
    if (e.op === '=') {
      result = this.convertTo(v, e.value.ty!, ref.type)
    } else {
      const op = e.op.slice(0, -1)
      const raw = this.applyOp(op, e.opType!, ref.type, e.value.ty!, ref.obj[ref.key], v, e.line)
      result = this.convertTo(raw, e.opType!, ref.type)
    }
    ref.obj[ref.key] = result
    return result
  }

  private checkIndex(e: Expr, arr: unknown[], i: number) {
    if (!Number.isInteger(i) || i < 0 || i >= arr.length) {
      const name = e.k === 'index' && e.arr.k === 'ident' ? e.arr.name : 'array'
      throw new SketchRuntimeError(`index ${i} is out of bounds for '${name}' (size ${arr.length})`, e.line)
    }
  }

  private index(e: Expr, arr: unknown[], i: number): unknown {
    this.checkIndex(e, arr, i)
    return arr[i]
  }

  private checkString(s: string): string {
    if (s.length > MAX_STRING_CHARS) {
      throw new SketchRuntimeError(`out of memory: a String grew past ${MAX_STRING_CHARS} characters (the Uno has 2 KB of RAM)`, this.line)
    }
    return s
  }

  private toText(v: unknown, t: Type): string {
    if (t.k === 'prim' && t.p === 'string') return v as string
    if (t.k === 'array') return charArrayText(v as number[])
    return formatValue(v, t)
  }

  private convertTo(v: unknown, from: Type, to: Type): unknown {
    if (to.k !== 'prim') return v
    if (to.p === 'string') return this.checkString(this.toText(v, from))
    if (to.p === 'void') return v
    return conv(v as number, to.p)
  }

  // ----- built-in functions -----

  private pin(n: number, fn: string, line: number): number {
    if (!Number.isInteger(n) || n < 0 || n > 19) {
      throw new SketchRuntimeError(`${fn}: pin ${n} does not exist on the Arduino Uno (use 0-13 or A0-A5)`, line)
    }
    return n
  }

  private builtin(name: string, e: Expr, a: unknown[]): unknown {
    const n = a as number[]
    const line = e.line
    const ty = e.ty!
    const hw = this.hw
    switch (name) {
      case 'pinMode': {
        const mode = n[1]
        if (mode !== 0 && mode !== 1 && mode !== 2) {
          throw new SketchRuntimeError(`pinMode: unknown mode ${mode} (use INPUT, OUTPUT or INPUT_PULLUP)`, line)
        }
        hw.pinMode(this.now, this.pin(n[0], name, line), mode)
        this.now += this.c.digitalIoUs
        return 0
      }
      case 'digitalWrite':
        hw.digitalWrite(this.now, this.pin(n[0], name, line), n[1] !== 0)
        this.now += this.c.digitalIoUs
        return 0
      case 'digitalRead': {
        const v = hw.digitalRead(this.now, this.pin(n[0], name, line))
        this.now += this.c.digitalIoUs
        return v
      }
      case 'analogRead': {
        let ch = n[0]
        if (ch >= 14) ch -= 14
        if (!Number.isInteger(ch) || ch < 0 || ch > 5) {
          throw new SketchRuntimeError(`analogRead: pin ${n[0]} is not an analog input (use A0-A5)`, line)
        }
        const v = hw.analogRead(this.now, ch)
        this.now += this.c.analogReadUs
        return v
      }
      case 'analogWrite':
        hw.analogWrite(this.now, this.pin(n[0], name, line), conv(n[1], 'int16'))
        this.now += this.c.analogWriteUs
        return 0
      case 'millis':
        return conv(Math.floor((this.now - this.runStart) / 1000), 'uint32')
      case 'micros':
        return conv(Math.floor((this.now - this.runStart) / 4) * 4, 'uint32')
      case 'tone': {
        const freq = conv(n[1], 'uint16')
        hw.tone(this.now, this.pin(n[0], name, line), freq, a.length > 2 ? conv(n[2], 'uint32') : null)
        return 0
      }
      case 'noTone':
        hw.noTone(this.now, this.pin(n[0], name, line))
        return 0
      case 'map': {
        const [x, inMin, inMax, outMin, outMax] = n.map((v) => conv(v, 'int32'))
        const span = conv(inMax - inMin, 'int32')
        if (span === 0) throw new SketchRuntimeError('map: division by zero (fromLow equals fromHigh)', line)
        const prod = conv(Math.imul(conv(x - inMin, 'int32'), conv(outMax - outMin, 'int32')), 'int32')
        return conv(Math.trunc(prod / span) + outMin, 'int32')
      }
      case 'constrain': {
        const p = primAt(ty)
        const [x, lo, hi] = n.map((v) => conv(v, p))
        return x < lo ? lo : x > hi ? hi : x
      }
      case 'min':
      case 'max': {
        const p = primAt(ty)
        const x = conv(n[0], p)
        const y = conv(n[1], p)
        return name === 'min' ? (x < y ? x : y) : x > y ? x : y
      }
      case 'abs': {
        const p = primAt(ty)
        const x = conv(n[0], p)
        return x > 0 ? x : conv(-x, p)
      }
      case 'sq':
        return binaryOp('*', primAt(ty), conv(n[0], primAt(ty)), conv(n[0], primAt(ty)), line)
      case 'pow':
        return Math.fround(Math.pow(n[0], n[1]))
      case 'sqrt':
        return Math.fround(Math.sqrt(n[0]))
      case 'sin':
        return Math.fround(Math.sin(n[0]))
      case 'cos':
        return Math.fround(Math.cos(n[0]))
      case 'tan':
        return Math.fround(Math.tan(n[0]))
      case 'asin':
        return Math.fround(Math.asin(n[0]))
      case 'acos':
        return Math.fround(Math.acos(n[0]))
      case 'atan':
        return Math.fround(Math.atan(n[0]))
      case 'atan2':
        return Math.fround(Math.atan2(n[0], n[1]))
      case 'exp':
        return Math.fround(Math.exp(n[0]))
      case 'log':
        return Math.fround(Math.log(n[0]))
      case 'log10':
        return Math.fround(Math.log10(n[0]))
      case 'fabs':
        return Math.fround(Math.abs(n[0]))
      case 'floor':
        return Math.fround(Math.floor(n[0]))
      case 'ceil':
        return Math.fround(Math.ceil(n[0]))
      case 'round':
        return conv(n[0] >= 0 ? Math.trunc(n[0] + 0.5) : Math.trunc(n[0] - 0.5), 'int32')
      case 'random': {
        if (a.length === 1) return this.randomBelow(conv(n[0], 'int32'))
        const lo = conv(n[0], 'int32')
        const hi = conv(n[1], 'int32')
        if (lo >= hi) return lo
        return conv(this.randomBelow(conv(hi - lo, 'int32')) + lo, 'int32')
      }
      case 'randomSeed':
        if (n[0] !== 0) this.rng.seed(conv(n[0], 'uint32'))
        return 0
      case 'F':
        return a[0]
      case 'String': {
        const args = (e as Expr & { k: 'call' }).args
        if (a.length === 0) return ''
        const t = args[0].ty!
        if (!isNumeric(t)) return this.toText(a[0], t)
        if (a.length === 2 && t.k === 'prim' && t.p !== 'float') {
          return formatValue(a[0], t.p === 'char' ? T.int16 : t, n[1]).toLowerCase()
        }
        return formatValue(a[0], t, a.length === 2 ? n[1] : undefined)
      }
    }
    throw new SketchRuntimeError(`'${name}' cannot be used here`, line)
  }

  private randomBelow(max: number): number {
    if (max === 0) return 0
    return conv(this.rng.next() % max, 'int32')
  }

  private *builtinGen(name: string, e: Expr, a: unknown[]): Gen<unknown> {
    const n = a as number[]
    switch (name) {
      case 'delay':
        yield* this.sleep(conv(n[0], 'uint32') * 1000)
        return 0
      case 'delayMicroseconds':
        yield* this.sleep(conv(n[0], 'uint16'))
        return 0
      case 'pulseIn': {
        const timeout = a.length > 2 ? conv(n[2], 'uint32') : 1_000_000
        const r = this.hw.pulseIn(this.now, this.pin(n[0], name, e.line), n[1] !== 0 ? 1 : 0, timeout)
        yield* this.sleep(r.endUs - this.now)
        return conv(r.value, 'uint32')
      }
      default:
        return this.builtin(name, e, a)
    }
  }

  private method(e: Expr & { k: 'method' }, obj: unknown, a: unknown[]): unknown {
    const n = a as number[]
    const line = e.line
    const hw = this.hw
    switch (e.builtin) {
      case 'Serial.begin':
        hw.serialBegin(this.now, conv(n[0], 'uint32'))
        return 0
      case 'Serial.end':
        hw.serialEnd(this.now)
        return 0
      case 'Serial.available':
        return 0
      case 'Serial.read':
      case 'Serial.peek':
        return -1
      case 'String.length':
        return utf8Encode(obj as string).length
    }
    const s = obj as ServoObj
    switch (e.builtin) {
      case 'Servo.attach': {
        const pin = this.pin(n[0], 'attach', line)
        if (s.id >= MAX_SERVOS) return INVALID_SERVO
        if (a.length >= 2) s.min = conv(n[1], 'int16')
        if (a.length >= 3) s.max = conv(n[2], 'int16')
        s.pin = pin
        s.attached = true
        hw.servoAttach(this.now, s.id, pin)
        hw.servoWrite(this.now, s.id, s.us)
        return s.id
      }
      case 'Servo.detach':
        if (s.attached) hw.servoDetach(this.now, s.id)
        s.attached = false
        return 0
      case 'Servo.write': {
        let v = conv(n[0], 'int16')
        if (v < 544) {
          v = Math.min(180, Math.max(0, v))
          v = Math.trunc((v * (s.max - s.min)) / 180) + s.min
        }
        return this.servoUs(s, v)
      }
      case 'Servo.writeMicroseconds':
        return this.servoUs(s, conv(n[0], 'int16'))
      case 'Servo.read':
        return conv(Math.trunc(((s.us + 1 - s.min) * 180) / (s.max - s.min)), 'int16')
      case 'Servo.readMicroseconds':
        return s.us
      case 'Servo.attached':
        return s.attached ? 1 : 0
    }
    throw new SketchRuntimeError(`'${e.builtin}' cannot be used here`, line)
  }

  private servoUs(s: ServoObj, us: number): number {
    s.us = Math.min(s.max, Math.max(s.min, us))
    if (s.attached) this.hw.servoWrite(this.now, s.id, s.us)
    return 0
  }

  private *methodGen(e: Expr & { k: 'method' }, obj: unknown, a: unknown[]): Gen<unknown> {
    switch (e.builtin) {
      case 'Serial.print':
      case 'Serial.println': {
        let text = ''
        if (a.length > 0) {
          const t = e.args[0].ty!
          text = a.length > 1 ? formatValue(a[0], t, a[1] as number) : this.printText(a[0], t)
        }
        if (e.builtin === 'Serial.println') text += '\r\n'
        return yield* this.serialWrite(utf8Encode(text))
      }
      case 'Serial.write': {
        const t = e.args[0].ty!
        const bytes = isNumeric(t) ? [conv(a[0] as number, 'uint8')] : utf8Encode(this.toText(a[0], t))
        return yield* this.serialWrite(bytes)
      }
      case 'Serial.flush':
        yield* this.sleep(this.hw.serialDrainedAt(this.now) - this.now)
        return 0
      default:
        return this.method(e, obj, a)
    }
  }

  private printText(v: unknown, t: Type): string {
    if (t.k === 'array') return charArrayText(v as number[])
    return formatValue(v, t)
  }

  private *serialWrite(bytes: number[]): Gen<number> {
    for (const b of bytes) {
      while (true) {
        const retryAt = this.hw.serialTryWrite(this.now, b)
        if (retryAt === 0) break
        yield* this.sleep(retryAt - this.now)
      }
      this.now += this.c.serialByteUs
    }
    if (this.shouldYield()) yield
    return bytes.length
  }
}

/** Runs a generator that is known not to pause and returns its result. */
function completed<T>(g: Gen<T>): T {
  const r = g.next()
  if (!r.done) throw new Error('internal error: a statement marked as non-pausing paused')
  return r.value
}

function primAt(t: Type): Prim {
  return t.k === 'prim' ? t.p : 'int16'
}
