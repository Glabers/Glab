import { check, type CheckedProgram } from './checker'
import { parse } from './parser'
import { preprocess } from './preprocess'
import { CompileError, tokenize } from './tokenizer'

export interface SketchError {
  kind: 'compile' | 'runtime'
  message: string
  /** 1-based source line. */
  line: number
  /** 1-based column, for compile errors. */
  column?: number
}

export type CompileResult = { ok: true; program: CheckedProgram } | { ok: false; error: SketchError }

/** Tokenizes, preprocesses, parses and type-checks a sketch. Stops at the first error, like a compiler run. */
export function compileSketch(source: string): CompileResult {
  try {
    const program = check(parse(preprocess(tokenize(source))))
    return { ok: true, program }
  } catch (err) {
    if (err instanceof CompileError) {
      return { ok: false, error: { kind: 'compile', message: err.message, line: err.line, column: err.column } }
    }
    // Never let a compiler bug or an exhausted host stack escape to the caller.
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, error: { kind: 'compile', message: `internal compiler error: ${message}`, line: 1 } }
  }
}
