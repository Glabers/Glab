import { blockToTf, delayTime, isNonlinear } from './blocks.ts'
import { buildFlowGraph, evaluateTerms, masonSymbolic, openLoopTerms, type FlowGraph, type MasonTerm } from './mason.ts'
import { cDiv, cMul, polyAdd, polyMul, polyScale, ratEvalComplex, ratNormalize } from './poly.ts'
import { findRoots } from './roots.ts'
import type { Complex, ControlDiagram, Issue, Poly, Rational } from './types.ts'

export type Stability = 'stable' | 'marginal' | 'unstable'

export interface BodeData {
  /** Which transfer function the plot shows: L(s) when the diagram has a loop at the break point, else T(s). */
  of: 'open' | 'closed'
  omega: number[]
  magDb: number[]
  /** Unwrapped phase in degrees. Delays use the exact e^(-jw*td). */
  phaseDeg: number[]
}

export interface ControlAnalysis {
  /** Closed loop T(s) from the reference to the scope; delays as Padé approximants. */
  closedLoop: Rational | null
  /** Open loop L(s) broken at `breakBlockId`; null when no loop passes through it. */
  openLoop: Rational | null
  /** The summing junction where L(s) is broken. */
  breakBlockId: string | null
  /** Poles and zeros of T(s), without cancelling common factors. */
  poles: Complex[]
  zeros: Complex[]
  stability: Stability | null
  bode: BodeData | null
  /** Nonlinear blocks on the analysed paths and loops, taken as unit gain: the analysis is linearised. */
  linearisedBlockIds: string[]
  /** True when a delay on the analysed paths and loops is replaced by a Padé approximant in T, L, poles and zeros. */
  delayApproximated: boolean
  pathCount: number
  loopCount: number
  issues: Issue[]
}

export interface AnalysisOptions {
  /** Padé order used for delays in T(s), L(s) and poles; default 1. */
  padeOrder?: number
  bode?: { wMin?: number; wMax?: number; points?: number }
}

function termsToPoly(terms: readonly MasonTerm[], g: FlowGraph, tfs: Rational[], universe: Set<number>): Poly {
  return evaluateTerms<Poly>(terms, g.blocks.length, {
    zero: [0],
    scale: polyScale,
    add: polyAdd,
    // Every term is multiplied by the product of all denominators: in-set nodes give
    // their numerator, the rest their denominator, so T is a ratio of polynomials.
    term: (nodes) => {
      const inSet = new Set(nodes)
      let p: Poly = [1]
      for (const n of universe) p = polyMul(p, inSet.has(n) ? tfs[n].num : tfs[n].den)
      return p
    },
  })
}

function termsToComplex(terms: readonly MasonTerm[], g: FlowGraph, resp: Complex[]): Complex {
  return evaluateTerms<Complex>(terms, g.blocks.length, {
    zero: { re: 0, im: 0 },
    scale: (a, k) => ({ re: a.re * k, im: a.im * k }),
    add: (a, b) => ({ re: a.re + b.re, im: a.im + b.im }),
    term: (nodes) => nodes.reduce<Complex>((acc, n) => cMul(acc, resp[n]), { re: 1, im: 0 }),
  })
}

function nodesOf(terms: readonly MasonTerm[], count: number): Set<number> {
  let mask = 0n
  for (const t of terms) mask |= t.nodes
  const out = new Set<number>()
  for (let i = 0; i < count; i++) if (mask & (1n << BigInt(i))) out.add(i)
  return out
}

/** Unstable if any pole is in the right half plane or repeated on the jw axis; marginal if simple on it. */
export function classifyStability(poles: readonly Complex[]): Stability {
  const scale = (p: Complex) => Math.max(1, Math.hypot(p.re, p.im))
  const onAxis: Complex[] = []
  for (const p of poles) {
    const tol = 1e-6 * scale(p)
    if (p.re > tol) return 'unstable'
    if (p.re >= -tol) onAxis.push(p)
  }
  // Root finding resolves a double root only to ~sqrt(machine eps), hence the looser match.
  for (let i = 0; i < onAxis.length; i++) {
    for (let j = i + 1; j < onAxis.length; j++) {
      const a = onAxis[i]
      const b = onAxis[j]
      if (Math.hypot(a.re - b.re, a.im - b.im) < 1e-5 * scale(a)) return 'unstable'
    }
  }
  return onAxis.length ? 'marginal' : 'stable'
}

/** Index of the summing junction where L(s) is broken: the first one reached from the reference that lies on a loop. */
function findBreakNode(g: FlowGraph, ref: number, onLoop: (n: number) => boolean): number | null {
  const seen = new Set([ref])
  let frontier = [ref]
  while (frontier.length) {
    const next: number[] = []
    for (const n of frontier) {
      for (const ei of g.out[n]) {
        const to = g.edges[ei].to
        if (seen.has(to)) continue
        seen.add(to)
        if (g.blocks[to].type === 'sum' && onLoop(to)) return to
        next.push(to)
      }
    }
    frontier = next
  }
  return null
}

export function logspace(wMin: number, wMax: number, points: number): number[] {
  const n = Math.max(2, Math.round(points))
  const a = Math.log10(wMin)
  const b = Math.log10(wMax)
  return Array.from({ length: n }, (_, i) => 10 ** (a + ((b - a) * i) / (n - 1)))
}

export function analyzeDiagram(diagram: ControlDiagram, opts: AnalysisOptions = {}): ControlAnalysis {
  const issues: Issue[] = []
  const empty: ControlAnalysis = {
    closedLoop: null,
    openLoop: null,
    breakBlockId: null,
    poles: [],
    zeros: [],
    stability: null,
    bode: null,
    linearisedBlockIds: [],
    delayApproximated: false,
    pathCount: 0,
    loopCount: 0,
    issues,
  }
  const g = buildFlowGraph(diagram.blocks, diagram.connections)
  const ref = g.blocks.findIndex((b) => b.type === 'step')
  const scope = g.blocks.findIndex((b) => b.type === 'scope')
  if (ref < 0) issues.push({ code: 'noReference', message: 'No reference r(t) block' })
  if (scope < 0) issues.push({ code: 'noScope', message: 'No scope block' })
  if (ref < 0 || scope < 0) return empty

  const tfs = g.blocks.map((b) => {
    const r = blockToTf(b, { padeOrder: opts.padeOrder })
    issues.push(...r.issues)
    return r.tf
  })
  const m = masonSymbolic(g, ref, scope)
  if (m.truncated) issues.push({ code: 'truncated', message: 'Too many paths or loops; T(s) is incomplete' })
  if (!m.pathCount) {
    issues.push({ code: 'noPath', message: 'No signal path from the reference to the scope' })
    return { ...empty, loopCount: m.loopCount }
  }

  const used = nodesOf([...m.numerator, ...m.delta], g.blocks.length)
  const tUniverse = new Set([...used].filter((n) => n !== ref))
  const closedLoop = ratNormalize({
    num: termsToPoly(m.numerator, g, tfs, tUniverse),
    den: termsToPoly(m.delta, g, tfs, tUniverse),
  })

  const loopNodes = nodesOf(m.delta, g.blocks.length)
  const breakNode = findBreakNode(g, ref, (n) => loopNodes.has(n))
  const lTerms = breakNode === null ? null : openLoopTerms(m, breakNode)
  const openLoop = lTerms
    ? ratNormalize({
        num: termsToPoly(lTerms.num, g, tfs, loopNodes),
        den: termsToPoly(lTerms.den, g, tfs, loopNodes),
      })
    : null

  const poles = findRoots(closedLoop.den)
  const zeros = findRoots(closedLoop.num)

  const bw = opts.bode ?? {}
  const omega = logspace(bw.wMin ?? 0.01, bw.wMax ?? 100, bw.points ?? 121)
  const magDb: number[] = []
  const phaseDeg: number[] = []
  const response = (w: number): Complex => {
    // Same as blockFrequencyResponse, without re-deriving each block's transfer function.
    const resp = g.blocks.map((b, i) =>
      b.type === 'delay'
        ? { re: Math.cos(w * delayTime(b)), im: -Math.sin(w * delayTime(b)) }
        : ratEvalComplex(tfs[i], { re: 0, im: w }),
    )
    return lTerms
      ? cDiv(termsToComplex(lTerms.num, g, resp), termsToComplex(lTerms.den, g, resp))
      : cDiv(termsToComplex(m.numerator, g, resp), termsToComplex(m.delta, g, resp))
  }
  const unwrap = (h: Complex, prev: number): number => {
    let ph = (Math.atan2(h.im, h.re) * 180) / Math.PI
    while (ph - prev > 180) ph -= 360
    while (ph - prev < -180) ph += 360
    return ph
  }
  // Delay phase grows as w * td, so between grid points it can turn more than 180 degrees:
  // unwrap through extra points spaced so the delay part moves at most 45 degrees per step.
  const totalDelay = [...used].reduce((acc, n) => acc + delayTime(g.blocks[n]), 0)
  let prev = 0
  omega.forEach((w, i) => {
    const h = response(w)
    if (i === 0) prev = unwrap(h, 0)
    else {
      const w0 = omega[i - 1]
      const sub = Math.max(1, Math.ceil((totalDelay * (w - w0)) / (Math.PI / 4)))
      for (let k = 1; k < sub; k++) prev = unwrap(response(w0 + ((w - w0) * k) / sub), prev)
      prev = unwrap(h, prev)
    }
    magDb.push(20 * Math.log10(Math.max(1e-12, Math.hypot(h.re, h.im))))
    phaseDeg.push(prev)
  })

  return {
    closedLoop,
    openLoop,
    breakBlockId: lTerms && breakNode !== null ? g.blocks[breakNode].id : null,
    poles,
    zeros,
    stability: classifyStability(poles),
    bode: { of: lTerms ? 'open' : 'closed', omega, magDb, phaseDeg },
    linearisedBlockIds: [...used].filter((n) => isNonlinear(g.blocks[n])).map((n) => g.blocks[n].id),
    delayApproximated: [...used].some((n) => g.blocks[n].type === 'delay' && tfs[n].den.length > 1),
    pathCount: m.pathCount,
    loopCount: m.loopCount,
    issues,
  }
}
