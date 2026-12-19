import { inputCount, inputWeight, outputCount } from './blocks.ts'
import type { ControlBlock, ControlConnection } from './types.ts'

/**
 * Signal-flow graph of a block diagram: one node per block (its output signal), one edge per
 * connection with weight = summing-junction sign. The gain of edge a->b is weight * G_b.
 */
export interface FlowGraph {
  blocks: ControlBlock[]
  edges: { from: number; to: number; weight: number }[]
  out: number[][]
}

/** A product term: coef * prod of G_b over the nodes in the set. Node sets are bit masks. */
export interface MasonTerm {
  coef: number
  nodes: bigint
}

export interface MasonSymbolic {
  /** Graph determinant: sum over sets of mutually non-touching loops of (-1)^k * product of their gains. */
  delta: MasonTerm[]
  /** Sum over forward paths of P_k * Delta_k. T = numerator / delta. */
  numerator: MasonTerm[]
  pathCount: number
  loopCount: number
  truncated: boolean
}

export interface MasonLimits {
  maxPaths?: number
  maxLoops?: number
  maxTerms?: number
}

const bit = (i: number): bigint => 1n << BigInt(i)

export function buildFlowGraph(blocks: readonly ControlBlock[], connections: readonly ControlConnection[]): FlowGraph {
  const index = new Map(blocks.map((b, i) => [b.id, i]))
  const edges: FlowGraph['edges'] = []
  const out: number[][] = blocks.map(() => [])
  for (const c of connections) {
    const from = index.get(c.fromBlockId)
    const to = index.get(c.toBlockId)
    if (from === undefined || to === undefined) continue
    if (outputCount(blocks[from]) === 0) continue
    if (!Number.isInteger(c.toPort) || c.toPort < 0 || c.toPort >= inputCount(blocks[to])) continue
    out[from].push(edges.length)
    edges.push({ from, to, weight: inputWeight(blocks[to], c.toPort) })
  }
  return { blocks: [...blocks], edges, out }
}

function reachable(g: FlowGraph, start: number, forward: boolean): Set<number> {
  const seen = new Set([start])
  const stack = [start]
  while (stack.length) {
    const n = stack.pop()!
    for (const e of g.edges) {
      const [a, b] = forward ? [e.from, e.to] : [e.to, e.from]
      if (a === n && !seen.has(b)) {
        seen.add(b)
        stack.push(b)
      }
    }
  }
  return seen
}

/**
 * Nodes that lie on some route from `source` to `sink`. Loops outside this set touch no forward
 * path, so they cancel in T; leaving them out keeps their poles out of T's denominator.
 */
export function relevantNodes(g: FlowGraph, source: number, sink: number): Set<number> {
  const fwd = reachable(g, source, true)
  const back = reachable(g, sink, false)
  return new Set([...fwd].filter((n) => back.has(n)))
}

interface Loop {
  coef: number
  nodes: bigint
}

/** Elementary cycles, each found once from its lowest-index node. */
function findLoops(g: FlowGraph, allowed: Set<number>, max: number): { loops: Loop[]; truncated: boolean } {
  const loops: Loop[] = []
  let truncated = false
  const order = [...allowed].sort((a, b) => a - b)
  for (const start of order) {
    const visit = (node: number, nodes: bigint, coef: number): void => {
      for (const ei of g.out[node]) {
        if (truncated) return
        const e = g.edges[ei]
        if (!allowed.has(e.to) || e.to < start) continue
        if (e.to === start) {
          if (loops.length >= max) {
            truncated = true
            return
          }
          loops.push({ coef: coef * e.weight, nodes })
        } else if (!(nodes & bit(e.to))) {
          visit(e.to, nodes | bit(e.to), coef * e.weight)
        }
      }
    }
    visit(start, bit(start), 1)
  }
  return { loops, truncated }
}

function findPaths(
  g: FlowGraph,
  source: number,
  sink: number,
  allowed: Set<number>,
  max: number,
): { paths: Loop[]; truncated: boolean } {
  const paths: Loop[] = []
  let truncated = false
  const visit = (node: number, nodes: bigint, coef: number): void => {
    if (node === sink) {
      if (paths.length >= max) truncated = true
      else paths.push({ coef, nodes })
      return
    }
    for (const ei of g.out[node]) {
      if (truncated) return
      const e = g.edges[ei]
      if (!allowed.has(e.to) || nodes & bit(e.to)) continue
      visit(e.to, nodes | bit(e.to), coef * e.weight)
    }
  }
  visit(source, bit(source), 1)
  return { paths, truncated }
}

/** All sets of mutually non-touching loops, as Delta's terms. */
function deltaTerms(loops: Loop[], max: number): { terms: MasonTerm[]; truncated: boolean } {
  const terms: MasonTerm[] = []
  let truncated = false
  const visit = (from: number, nodes: bigint, coef: number): void => {
    if (terms.length >= max) {
      truncated = true
      return
    }
    terms.push({ coef, nodes })
    for (let i = from; i < loops.length && !truncated; i++) {
      if (loops[i].nodes & nodes) continue
      visit(i + 1, nodes | loops[i].nodes, -coef * loops[i].coef)
    }
  }
  visit(0, 0n, 1)
  return { terms, truncated }
}

/** Mason's gain formula from `source` to `sink`, kept as symbolic product terms. */
export function masonSymbolic(g: FlowGraph, source: number, sink: number, limits: MasonLimits = {}): MasonSymbolic {
  const allowed = relevantNodes(g, source, sink)
  const { paths, truncated: tp } = findPaths(g, source, sink, allowed, limits.maxPaths ?? 64)
  const { loops, truncated: tl } = findLoops(g, allowed, limits.maxLoops ?? 64)
  const { terms: delta, truncated: td } = deltaTerms(loops, limits.maxTerms ?? 4096)
  const numerator: MasonTerm[] = []
  for (const p of paths) {
    for (const t of delta) {
      if (!(t.nodes & p.nodes)) numerator.push({ coef: p.coef * t.coef, nodes: p.nodes | t.nodes })
    }
  }
  return { delta, numerator, pathCount: paths.length, loopCount: loops.length, truncated: tp || tl || td }
}

/**
 * Open-loop L(s) when the diagram is broken at node `breakNode` (the return ratio there):
 * Delta = Delta_cut * (1 + L), so L = (Delta terms that touch the node) / (Delta terms that don't).
 * With one loop of gain -G*H this gives L = G*H. Null when no loop passes through the node.
 */
export function openLoopTerms(m: MasonSymbolic, breakNode: number): { num: MasonTerm[]; den: MasonTerm[] } | null {
  const b = bit(breakNode)
  const num = m.delta.filter((t) => t.nodes & b)
  if (!num.length) return null
  return { num, den: m.delta.filter((t) => !(t.nodes & b)) }
}

export function nodesInMask(mask: bigint, count: number): number[] {
  const out: number[] = []
  for (let i = 0; i < count; i++) if (mask & bit(i)) out.push(i)
  return out
}

/** Evaluates sum of terms with a per-node gain in any commutative ring. */
export function evaluateTerms<T>(
  terms: readonly MasonTerm[],
  nodeCount: number,
  ring: { zero: T; scale: (a: T, k: number) => T; add: (a: T, b: T) => T; term: (nodes: number[]) => T },
): T {
  let acc = ring.zero
  for (const t of terms) acc = ring.add(acc, ring.scale(ring.term(nodesInMask(t.nodes, nodeCount)), t.coef))
  return acc
}
