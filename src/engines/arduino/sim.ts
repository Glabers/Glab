import { Board, type BoardSnapshot } from './board'
import type { CircuitSpec } from './circuit'
import type { CheckedProgram } from './lang/checker'
import { compileSketch, type SketchError } from './lang/compile'
import { DEFAULT_COSTS, type CostModel } from './lang/hardware'
import { Interpreter } from './lang/interpreter'
import { SketchRuntimeError } from './lang/ops'

export type SimStatus = 'idle' | 'running' | 'error' | 'unpowered'

export interface SimOptions {
  /** Seed for random(); the same seed repeats a run exactly. */
  seed?: number
  costs?: Partial<CostModel>
  maxCallDepth?: number
  /**
   * Upper bound on statements per advance() call, to cap the host's frame time. If a sketch needs
   * more, simulated time falls behind and advance() reports `lagging`.
   */
  maxStatementsPerAdvance?: number
  /** Most simulated time one advance() may cover; a longer request is cut and reported as `lagging`. */
  maxCatchUpMs?: number
}

export interface SimSnapshot extends BoardSnapshot {
  /** Simulated time since the simulator was created. */
  timeMs: number
  status: SimStatus
  /** millis() as the running sketch would read it, or 0 when stopped. */
  sketchMillis: number
  /** Last compile or runtime error. Cleared by a successful loadSketch(). */
  error: SketchError | null
}

export interface AdvanceResult {
  status: SimStatus
  /** Less simulated time passed than requested (statement budget or catch-up cap reached). */
  lagging: boolean
}

/**
 * The Arduino lab engine: a circuit, a sketch and a clock the host drives. Nothing runs on its own;
 * time passes only in advance(), so the host can pause, slow down or fast-forward the simulation.
 */
function runtimeError(err: unknown, line: number): SketchError {
  if (err instanceof SketchRuntimeError) return { kind: 'runtime', message: err.message, line: err.line }
  if (err instanceof RangeError && /call stack/i.test(err.message)) {
    return { kind: 'runtime', message: 'stack overflow: calls nested too deeply', line }
  }
  const message = err instanceof Error ? err.message : String(err)
  return { kind: 'runtime', message: `internal error: ${message}`, line }
}

export class ArduinoSim {
  private readonly board: Board
  private program: CheckedProgram | null = null
  private interp: Interpreter | null = null
  /** The user pressed Run and has not pressed Stop (the sketch may be halted by a short). */
  private wantRun = false
  private nowUs = 0
  private runStartUs = 0
  private error: SketchError | null = null
  private readonly costs: CostModel
  private readonly seed: number
  private readonly maxDepth: number
  private readonly maxOps: number
  private readonly maxCatchUpMs: number

  constructor(opts: SimOptions = {}) {
    this.costs = { ...DEFAULT_COSTS, ...opts.costs }
    this.seed = opts.seed ?? 1
    this.maxDepth = opts.maxCallDepth ?? 128
    this.maxOps = opts.maxStatementsPerAdvance ?? 100_000
    this.maxCatchUpMs = opts.maxCatchUpMs ?? 250
    this.board = new Board()
  }

  get timeMs(): number {
    return this.nowUs / 1000
  }

  get status(): SimStatus {
    if (!this.board.powered) return 'unpowered'
    if (this.interp) return 'running'
    return this.error ? 'error' : 'idle'
  }

  get circuit(): CircuitSpec {
    return this.board.circuit
  }

  // ----- circuit -----

  setCircuit(spec: CircuitSpec) {
    this.board.setCircuit(spec, this.nowUs)
    this.syncPower()
  }

  setButton(partId: string, pressed: boolean) {
    this.board.setButton(partId, pressed, this.nowUs)
    this.syncPower()
  }

  setPot(partId: string, value: number) {
    this.board.setPot(partId, value, this.nowUs)
    this.syncPower()
  }

  setDistance(partId: string, cm: number) {
    this.board.setDistance(partId, cm, this.nowUs)
  }

  // ----- sketch -----

  /** Compiles a sketch. Stops the running one; call start() to run the new one. */
  loadSketch(source: string): { ok: true } | { ok: false; error: SketchError } {
    this.stop()
    const r = compileSketch(source)
    if (!r.ok) {
      this.program = null
      this.error = r.error
      return r
    }
    this.program = r.program
    this.error = null
    return { ok: true }
  }

  /** Runs the loaded sketch from reset. Returns false if there is no compiled sketch. */
  start(): boolean {
    if (!this.program) return false
    this.wantRun = true
    this.error = null
    this.boot()
    return true
  }

  /** Stops the sketch. The MCU is held in reset: pins float, outputs go dark. */
  stop() {
    this.wantRun = false
    this.interp = null
    this.board.resetMcu(this.nowUs)
  }

  /** The on-board reset button: restarts the sketch from setup() if it was running or stopped on a runtime error. */
  reset() {
    if (this.wantRun || this.error?.kind === 'runtime') this.start()
    else this.board.resetMcu(this.nowUs)
  }

  clearSerial() {
    this.board.clearSerial()
  }

  private boot() {
    this.board.resetMcu(this.nowUs)
    this.interp = null
    if (!this.program || !this.board.powered) return
    this.runStartUs = this.nowUs
    this.interp = new Interpreter(
      this.program,
      this.board,
      { costs: this.costs, seed: this.seed, maxCallDepth: this.maxDepth },
      this.nowUs,
    )
  }

  /** Power lost (short) halts the sketch; power back reboots it, like a real board. */
  private syncPower() {
    if (!this.board.powered && this.interp) {
      this.interp = null
      this.board.resetMcu(this.nowUs)
    } else if (this.board.powered && this.wantRun && !this.interp && !this.error) {
      this.boot()
    }
  }

  // ----- clock -----

  /** Advances simulated time by `ms`, running the sketch for that long. */
  advance(ms: number): AdvanceResult {
    let span = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0
    let lagging = false
    if (span > this.maxCatchUpMs) {
      span = this.maxCatchUpMs
      lagging = true
    }
    const target = this.nowUs + span * 1000
    const it = this.interp
    if (it) {
      try {
        const budget = it.run(target, this.maxOps) === 'budget'
        lagging ||= budget
        this.nowUs = budget ? it.now : Math.max(target, it.now)
      } catch (err) {
        // Any failure inside the sketch run stops the sketch; nothing is thrown to the host.
        this.nowUs = Math.max(this.nowUs, it.now)
        this.error = runtimeError(err, it.line)
        this.wantRun = false
        this.interp = null
        this.board.resetMcu(this.nowUs)
      }
    } else {
      this.nowUs = target
    }
    return { status: this.status, lagging }
  }

  getState(): SimSnapshot {
    const snap = this.board.snapshot(this.nowUs)
    return {
      ...snap,
      timeMs: this.nowUs / 1000,
      status: this.status,
      sketchMillis: this.interp ? Math.floor((this.nowUs - this.runStartUs) / 1000) : 0,
      error: this.error,
    }
  }
}
