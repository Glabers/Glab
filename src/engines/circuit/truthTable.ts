import { LOGIC_MID_V } from './constants.ts'
import type { Netlist } from './netlist.ts'
import { SEQUENTIAL_TYPES } from './parts.ts'
import { advance } from './simulator.ts'
import { cloneSimState, type SimState } from './state.ts'

export interface TruthTableSignal {
  id: string
  label: string
}

export interface TruthTableRow {
  inputs: (0 | 1)[]
  outputs: (0 | 1)[]
  /** False when the outputs were still changing at the end of the settle window (oscillation or a long delay). */
  settled: boolean
}

export interface TruthTable {
  inputs: TruthTableSignal[]
  outputs: TruthTableSignal[]
  rows: TruthTableRow[]
  /**
   * The board has flip-flops, a latch, a 555 or a clock. Every row then starts from the same stored state
   * (the state when the table was generated), so rows don't depend on each other, but they do depend on it.
   */
  sequential: boolean
  /** Logic inputs beyond maxInputs that were left at their current level. */
  ignoredInputs: number
}

export type TruthTableResult = { ok: true; table: TruthTable } | { ok: false; reason: 'no-inputs' | 'no-outputs' }

export interface TruthTableOptions {
  /** Default 5 (32 rows). */
  maxInputs?: number
  /** Sub-step used while settling each row (s). Default 1 ms. */
  settleStep?: number
  /** Each row runs at least this long so slow analog paths (RC delays) reach their level. Default 40 ms. */
  minSettleTime?: number
  /** Default 400 steps (0.4 s at the default step); rows still changing then are marked unsettled. */
  maxSettleSteps?: number
  /** Consecutive unchanged sub-steps that count as settled. */
  stableSteps?: number
}

/**
 * Builds the truth table of the logic inputs (first maxInputs, MSB first) against the output lamps.
 * Works on copies of the state: the caller's SimState, parts and recorders are never touched,
 * so flip-flop state and the logic-analyzer history are the same after the call as before.
 * Clocks are held at their level at the current time.
 */
export function generateTruthTable(net: Netlist, state: SimState, opts: TruthTableOptions = {}): TruthTableResult {
  const maxInputs = Math.max(1, Math.floor(opts.maxInputs ?? 5))
  const settleStep = opts.settleStep ?? 1e-3
  const minSettle = Math.max(0, opts.minSettleTime ?? 0.04)
  const maxSettle = Math.max(1, Math.floor(opts.maxSettleSteps ?? 400))
  const stableNeeded = Math.max(1, Math.floor(opts.stableSteps ?? 3))

  const allInputs = net.parts.filter((p) => p.type === 'logic_in')
  const outputs = net.parts.filter((p) => p.type === 'logic_probe')
  if (!allInputs.length) return { ok: false, reason: 'no-inputs' }
  if (!outputs.length) return { ok: false, reason: 'no-outputs' }
  const inputs = allInputs.slice(0, maxInputs)

  const probeKeys = outputs.map((p) => net.pinKeys[net.parts.indexOf(p)][0])
  const readOutputs = (s: SimState) => probeKeys.map((k) => ((s.nodeV.get(k) ?? 0) >= LOGIC_MID_V ? 1 : 0) as 0 | 1)
  // Every logic level in the circuit, not only the probes: a change still travelling down a gate chain
  // must keep the row from counting as settled.
  const signature = (s: SimState) => {
    let sig = readOutputs(s).join('')
    for (const ps of s.parts.values()) sig += (ps.out ? '1' : '0') + (ps.q ? '1' : '0')
    return sig
  }

  const holdAt = state.time
  const rows: TruthTableRow[] = []
  const total = 1 << inputs.length
  const inputKeys = inputs.map((p) => net.keys[net.parts.indexOf(p)])
  for (let mask = 0; mask < total; mask++) {
    const levels = inputs.map((_, bi) => ((mask >> (inputs.length - 1 - bi)) & 1) as 0 | 1)
    const overrides = new Map(inputKeys.map((key, bi) => [key, levels[bi] === 1]))
    const s = cloneSimState(state)
    let last = ''
    let stable = 0
    let settled = false
    for (let k = 0; k < maxSettle; k++) {
      advance(net, s, settleStep, { holdClocksAt: holdAt, inputOverrides: overrides, maxSubSteps: 1 })
      const sig = signature(s)
      stable = sig === last ? stable + 1 : 0
      last = sig
      if (stable >= stableNeeded && (k + 1) * settleStep >= minSettle - 1e-12) {
        settled = true
        break
      }
    }
    rows.push({ inputs: levels, outputs: readOutputs(s), settled })
  }

  return {
    ok: true,
    table: {
      inputs: inputs.map((p, i) => ({ id: p.id, label: p.label || `IN${i + 1}` })),
      outputs: outputs.map((p, i) => ({ id: p.id, label: p.label || `OUT${i + 1}` })),
      rows,
      sequential: net.parts.some((p) => SEQUENTIAL_TYPES.has(p.type) || p.type === 'clock'),
      ignoredInputs: allInputs.length - inputs.length,
    },
  }
}
