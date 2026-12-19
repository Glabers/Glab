import type { Type } from './types'

// Fields after the parser's ones (`ty`, `sus`, `ref`, ...) are filled in by the checker.

interface Pos {
  line: number
  col: number
}

/** Where a name points after checking. */
export type VarRef =
  | { kind: 'global'; slot: number }
  | { kind: 'local'; slot: number }
  | { kind: 'const'; value: number }

interface ExprBase extends Pos {
  ty?: Type
  /** May pause the sketch (calls a user function or a blocking built-in). */
  sus?: boolean
}

export type Expr =
  | (ExprBase & { k: 'num'; v: number; t: Type })
  | (ExprBase & { k: 'str'; v: string })
  | (ExprBase & { k: 'ident'; name: string; ref?: VarRef })
  | (ExprBase & { k: 'unary'; op: '-' | '+' | '!' | '~'; e: Expr; opType?: Type })
  | (ExprBase & { k: 'update'; op: '++' | '--'; prefix: boolean; e: Expr })
  | (ExprBase & { k: 'binary'; op: string; l: Expr; r: Expr; opType?: Type })
  | (ExprBase & { k: 'logical'; op: '&&' | '||'; l: Expr; r: Expr })
  | (ExprBase & { k: 'assign'; op: string; target: Expr; value: Expr; opType?: Type })
  | (ExprBase & { k: 'cond'; c: Expr; a: Expr; b: Expr })
  | (ExprBase & { k: 'call'; name: string; args: Expr[]; fn?: FuncDecl; builtin?: string })
  | (ExprBase & { k: 'method'; obj: Expr; name: string; args: Expr[]; builtin?: string })
  | (ExprBase & { k: 'index'; arr: Expr; idx: Expr })
  | (ExprBase & { k: 'cast'; t: Type; e: Expr })
  | (ExprBase & { k: 'sizeof'; t?: Type; e?: Expr; size?: number })
  | (ExprBase & { k: 'comma'; l: Expr; r: Expr })
  | (ExprBase & { k: 'init'; items: Expr[] })

export interface Declarator extends Pos {
  name: string
  baseType: Type
  /** Array dimensions as written; `null` for `[]`. */
  dims: (Expr | null)[]
  /** Full type, set by the checker once array sizes are known. */
  type?: Type
  init?: Expr
  ref?: VarRef
  /** Static locals keep a global slot and are initialised once. */
  staticFlag?: number
}

interface StmtBase extends Pos {
  sus?: boolean
}

export type Stmt =
  | (StmtBase & { k: 'block'; body: Stmt[] })
  | (StmtBase & { k: 'decl'; decls: Declarator[]; isConst: boolean; isStatic: boolean })
  | (StmtBase & { k: 'expr'; e: Expr })
  | (StmtBase & { k: 'if'; c: Expr; then: Stmt; else?: Stmt })
  | (StmtBase & { k: 'while'; c: Expr; body: Stmt })
  | (StmtBase & { k: 'do'; body: Stmt; c: Expr })
  | (StmtBase & { k: 'for'; init?: Stmt; c?: Expr; step?: Expr; body: Stmt })
  | (StmtBase & { k: 'switch'; e: Expr; body: Stmt[]; labels?: Map<number, number>; defaultAt?: number })
  | (StmtBase & { k: 'case'; value?: Expr })
  | (StmtBase & { k: 'break' })
  | (StmtBase & { k: 'continue' })
  | (StmtBase & { k: 'return'; e?: Expr })
  | (StmtBase & { k: 'empty' })

export interface Param extends Pos {
  name: string
  baseType: Type
  dims: (Expr | null)[]
  type?: Type
}

export interface FuncDecl extends Pos {
  name: string
  ret: Type
  params: Param[]
  body?: Stmt & { k: 'block' }
  /** Number of local slots a call frame needs. */
  frameSize?: number
  /** RAM a call frame takes on the AVR stack: parameters and locals (an over-estimate) plus the return address. */
  frameBytes?: number
}

export type TopLevel = { k: 'func'; f: FuncDecl } | { k: 'globals'; d: Stmt & { k: 'decl' } }

export interface Program {
  items: TopLevel[]
}
