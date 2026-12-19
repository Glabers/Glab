import { partPins, pointKey, pointStrictlyOnSegment, type Point } from './geometry.ts'
import { NONLINEAR_TYPES, type Part } from './parts.ts'

/** A piece of a drawn wire between two connection points (wire ends, T-joins, pins on the wire). */
export interface WireSegment {
  wireId: string
  /** Index of the wire in Netlist.parts. */
  part: number
  x1: number
  y1: number
  x2: number
  y2: number
  k1: string
  k2: string
  len: number
}

/** An edge of the zero-resistance wire graph used to split net currents for the flow animation. */
export interface FlowEdge {
  k1: string
  k2: string
  /** Pseudo-conductance: shorter wires carry more of the current. */
  w: number
  /** Index into Netlist.segments, or -1 for a closed switch. */
  segment: number
  /** Index into Netlist.parts for a closed switch, or -1 for a segment. */
  part: number
}

export interface FlowComponent {
  verts: string[]
  /** Index of each vertex except verts[0], which is the reference. */
  index: Map<string, number>
  /** Graph Laplacian with verts[0] removed, row-major m x m. */
  laplacian: Float64Array
  m: number
}

export interface Netlist {
  parts: readonly Part[]
  /**
   * Key of each part in SimState and CircuitFrame.parts: its id, or `<id>#<n>` for the n-th repeat of an id
   * already used by an earlier part (a damaged or hand-edited save).
   */
  keys: string[]
  /** Ids used by more than one part. */
  duplicateIds: string[]
  /** Point key of every pin, per part. */
  pinKeys: string[][]
  /** MNA node of every pin, per part; -1 is the reference (ground). */
  pinNodes: Int32Array[]
  /** True when something else (another pin or a wire end) touches the pin. */
  pinAttached: boolean[][]
  segments: WireSegment[]
  /** Points where 3 or more connections meet. */
  junctions: Point[]
  /** Node of every connection point. */
  nodeOfKey: Map<string, number>
  nodeCount: number
  /** Extra MNA row (branch current) per part: voltage sources and inductors; -1 otherwise. */
  branchOf: Int32Array
  /** Total MNA unknowns: nodes + branches. */
  size: number
  /** A ground part is on the board. Without one, the reference is a source's - terminal or, failing that, an implicit 0 V. */
  grounded: boolean
  nonlinear: boolean
  /** Longest sub-step the solver may take for this circuit (s). */
  maxSubStep: number
  flowEdges: FlowEdge[]
  flowAdjacency: Map<string, { edge: number; to: string; dir: 1 | -1 }[]>
  flowComponents: FlowComponent[]
}

const BASE_FRAME = 0.025

/** Splits every wire at the connection points that lie on it and finds junction dots. */
export function buildWireSegments(parts: readonly Part[]): { segments: WireSegment[]; junctions: Point[] } {
  const candidates = new Map<string, Point>()
  const add = (x: number, y: number) => candidates.set(pointKey(x, y), { x: Math.round(x), y: Math.round(y) })
  for (const p of parts) for (const pin of partPins(p)) add(pin.x, pin.y)
  const cand = [...candidates.values()]

  const segments: WireSegment[] = []
  const degree = new Map<string, { x: number; y: number; n: number }>()
  const inc = (k: string, x: number, y: number) => {
    const d = degree.get(k)
    if (d) d.n++
    else degree.set(k, { x, y, n: 1 })
  }

  for (let pi = 0; pi < parts.length; pi++) {
    const p = parts[pi]
    if (p.type !== 'wire') {
      for (const pin of partPins(p)) inc(pointKey(pin.x, pin.y), Math.round(pin.x), Math.round(pin.y))
      continue
    }
    const splits = [
      { t: 0, x: Math.round(p.x1), y: Math.round(p.y1) },
      { t: 1, x: Math.round(p.x2), y: Math.round(p.y2) },
    ]
    for (const c of cand) {
      const t = pointStrictlyOnSegment(c.x, c.y, p.x1, p.y1, p.x2, p.y2)
      if (t !== null) splits.push({ t, x: c.x, y: c.y })
    }
    splits.sort((a, b) => a.t - b.t)
    for (let i = 0; i < splits.length - 1; i++) {
      const a = splits[i]
      const b = splits[i + 1]
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      if (len < 1) continue
      const k1 = pointKey(a.x, a.y)
      const k2 = pointKey(b.x, b.y)
      inc(k1, a.x, a.y)
      inc(k2, b.x, b.y)
      segments.push({ wireId: p.id, part: pi, x1: a.x, y1: a.y, x2: b.x, y2: b.y, k1, k2, len })
    }
  }

  const junctions: Point[] = []
  for (const d of degree.values()) if (d.n >= 3) junctions.push({ x: d.x, y: d.y })
  return { segments, junctions }
}

/**
 * Turns the board into an MNA netlist. Depends on topology only (positions, switch states),
 * so it needs rebuilding when parts move, are added or removed, or a switch is toggled.
 */
export function compileCircuit(parts: readonly Part[]): Netlist {
  const { segments, junctions } = buildWireSegments(parts)
  const pinKeys = parts.map((p) => (p.type === 'wire' ? [] : partPins(p).map((pin) => pointKey(pin.x, pin.y))))

  const parent = new Map<string, string>()
  const find = (k: string): string => {
    if (!parent.has(k)) parent.set(k, k)
    let r = k
    while (parent.get(r) !== r) r = parent.get(r)!
    let cur = k
    while (cur !== r) {
      const nx = parent.get(cur)!
      parent.set(cur, r)
      cur = nx
    }
    return r
  }
  const union = (a: string, b: string) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(ra, rb)
  }

  for (const ks of pinKeys) for (const k of ks) find(k)
  for (const s of segments) union(s.k1, s.k2)
  const flowEdges: FlowEdge[] = segments.map((s, i) => ({ k1: s.k1, k2: s.k2, w: 1 / Math.max(10, s.len), segment: i, part: -1 }))
  parts.forEach((p, i) => {
    const ks = pinKeys[i]
    let other: string | null = null
    if (p.type === 'switch' && p.closed) other = ks[1]
    else if (p.type === 'spdt') other = p.switchPos === 0 ? ks[1] : ks[2]
    if (other === null) return
    union(ks[0], other)
    if (ks[0] !== other) flowEdges.push({ k1: ks[0], k2: other, w: 1 / 40, segment: -1, part: i })
  })

  // Reference node: ground parts; else the - terminal of the first voltage source; else none.
  const gndRoots = new Set<string>()
  parts.forEach((p, i) => {
    if (p.type === 'ground') gndRoots.add(find(pinKeys[i][0]))
  })
  const grounded = gndRoots.size > 0
  if (!grounded) {
    const src = parts.findIndex((p) => p.type === 'vsource' || p.type === 'acsource')
    if (src >= 0) gndRoots.add(find(pinKeys[src][1]))
  }

  const rootIndex = new Map<string, number>()
  const nodeOfKey = new Map<string, number>()
  let nodeCount = 0
  for (const k of parent.keys()) {
    const r = find(k)
    if (gndRoots.has(r)) {
      nodeOfKey.set(k, -1)
      continue
    }
    let idx = rootIndex.get(r)
    if (idx === undefined) {
      idx = nodeCount++
      rootIndex.set(r, idx)
    }
    nodeOfKey.set(k, idx)
  }

  const branchOf = new Int32Array(parts.length).fill(-1)
  let size = nodeCount
  parts.forEach((p, i) => {
    if (p.type === 'vsource' || p.type === 'acsource' || p.type === 'inductor') branchOf[i] = size++
  })

  const pinNodes = pinKeys.map((ks) => Int32Array.from(ks, (k) => nodeOfKey.get(k) ?? -1))

  const keyUse = new Map<string, number>()
  for (const ks of pinKeys) for (const k of ks) keyUse.set(k, (keyUse.get(k) ?? 0) + 1)
  for (const s of segments) {
    keyUse.set(s.k1, (keyUse.get(s.k1) ?? 0) + 1)
    keyUse.set(s.k2, (keyUse.get(s.k2) ?? 0) + 1)
  }
  const pinAttached = pinKeys.map((ks) => ks.map((k) => (keyUse.get(k) ?? 0) > 1))

  const nonlinear = parts.some((p) => NONLINEAR_TYPES.has(p.type))
  let maxSubStep = BASE_FRAME / (nonlinear ? 4 : 3)
  for (const p of parts) {
    if (p.type === 'acsource') maxSubStep = Math.min(maxSubStep, 1 / (50 * Math.max(0.01, Math.abs(p.frequency))))
    else if (p.type === 'clock') maxSubStep = Math.min(maxSubStep, 1 / (40 * Math.max(0.05, p.frequency)))
    else if (p.type === 'timer555') maxSubStep = Math.min(maxSubStep, 1e-3)
  }

  const groundKeys = new Set<string>()
  parts.forEach((p, i) => {
    if (p.type === 'ground') groundKeys.add(pinKeys[i][0])
  })
  const { adjacency, components } = buildFlowGraph(flowEdges, groundKeys)

  const usedKeys = new Set<string>()
  const ids = new Set<string>()
  const duplicateIds = new Set<string>()
  const keys = parts.map((p) => {
    if (ids.has(p.id)) duplicateIds.add(p.id)
    ids.add(p.id)
    let key = p.id
    for (let n = 1; usedKeys.has(key); n++) key = `${p.id}#${n}`
    usedKeys.add(key)
    return key
  })

  return {
    parts,
    keys,
    duplicateIds: [...duplicateIds],
    pinKeys,
    pinNodes,
    pinAttached,
    segments,
    junctions,
    nodeOfKey,
    nodeCount,
    branchOf,
    size,
    grounded,
    nonlinear,
    maxSubStep,
    flowEdges,
    flowAdjacency: adjacency,
    flowComponents: components,
  }
}

/**
 * Groups the wire graph into connected pieces and pre-builds each piece's Laplacian. A ground symbol in a
 * piece becomes its reference vertex, so current that has no part pin to return through ends at the symbol.
 */
function buildFlowGraph(edges: FlowEdge[], groundKeys: ReadonlySet<string>) {
  const adjacency = new Map<string, { edge: number; to: string; dir: 1 | -1 }[]>()
  const link = (u: string, v: string, edge: number, dir: 1 | -1) => {
    let list = adjacency.get(u)
    if (!list) adjacency.set(u, (list = []))
    list.push({ edge, to: v, dir })
  }
  edges.forEach((e, i) => {
    if (e.k1 === e.k2) return
    link(e.k1, e.k2, i, 1)
    link(e.k2, e.k1, i, -1)
  })

  const components: FlowComponent[] = []
  const seen = new Set<string>()
  for (const start of adjacency.keys()) {
    if (seen.has(start)) continue
    const verts = [start]
    seen.add(start)
    for (let q = 0; q < verts.length; q++) {
      for (const a of adjacency.get(verts[q]) ?? []) {
        if (!seen.has(a.to)) {
          seen.add(a.to)
          verts.push(a.to)
        }
      }
    }
    const g = verts.findIndex((k) => groundKeys.has(k))
    if (g > 0) [verts[0], verts[g]] = [verts[g], verts[0]]
    const m = verts.length - 1
    const index = new Map<string, number>()
    for (let k = 1; k < verts.length; k++) index.set(verts[k], k - 1)
    const laplacian = new Float64Array(m * m)
    for (let k = 1; k < verts.length; k++) {
      const ui = k - 1
      for (const a of adjacency.get(verts[k]) ?? []) {
        const w = edges[a.edge].w
        laplacian[ui * m + ui] += w
        const vi = index.get(a.to)
        if (vi !== undefined) laplacian[ui * m + vi] -= w
      }
    }
    components.push({ verts, index, laplacian, m })
  }
  return { adjacency, components }
}
