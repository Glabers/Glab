import { baseNetOf, GND_PINS, parseHole, UNO_PINS, type UnoPinName } from './breadboard'
import { ELECTRICAL, isLed, isOnBoard, maxCol, partLeads, type PartSpec } from './parts'

export interface WireSpec {
  id?: string
  from: string
  to: string
  color?: string
}

export interface CircuitSpec {
  parts: PartSpec[]
  wires: WireSpec[]
}

export type DiagnosticKind =
  | 'led-overcurrent'
  | 'pin-overcurrent'
  | 'short'
  | 'hole-conflict'
  | 'invalid-ref'
  | 'invalid-placement'
  | 'invalid-part'
  | 'invalid-value'
  | 'duplicate-id'
  | 'serial-not-begun'

/** Something wrong with the circuit or sketch that the UI should show. `message` is English, for logs. */
export interface Diagnostic {
  kind: DiagnosticKind
  message: string
  partId?: string
  wireId?: string
  pin?: UnoPinName
  ref?: string
  currentMa?: number
}

export interface Resistor {
  a: number
  b: number
  ohms: number
}

export interface LedElem {
  partId: string
  a: number
  c: number
  vf: number
}

/** The circuit reduced to nodes and elements. Node 0 is ground (the Arduino GND pins). */
export interface Topology {
  nodeCount: number
  /** Node of each Arduino header pin. */
  pinNode: Record<UnoPinName, number>
  /** Node of each part lead, by part id and lead name (missing if the lead is not on a valid hole). */
  leadNode: Map<string, Record<string, number>>
  resistors: Resistor[]
  leds: LedElem[]
  /** Diagnostics found while building: bad references, overlapping parts. */
  issues: Diagnostic[]
}

export interface PartInputs {
  pressed: ReadonlyMap<string, boolean>
  potValue: ReadonlyMap<string, number>
}

class UnionFind {
  private readonly parent = new Map<string, string>()
  find(k: string): string {
    let p = this.parent.get(k)
    if (p === undefined) {
      this.parent.set(k, k)
      return k
    }
    let r = k
    while (p !== r) {
      r = p!
      p = this.parent.get(r)
    }
    let c = k
    while (c !== r) {
      const next = this.parent.get(c)!
      this.parent.set(c, r)
      c = next
    }
    return r
  }
  union(a: string, b: string) {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent.set(ra, rb)
  }
}

export function buildTopology(spec: CircuitSpec, inputs: PartInputs): Topology {
  const uf = new UnionFind()
  const issues: Diagnostic[] = []
  const holeUse = new Map<string, string[]>()
  const recordHole = (ref: string, who: string) => {
    if (!ref.startsWith('bb:')) return
    const list = holeUse.get(ref) ?? []
    list.push(who)
    holeUse.set(ref, list)
  }

  for (const p of UNO_PINS) uf.find(`ard:${p}`)
  for (const g of GND_PINS) uf.union(`ard:${g}`, 'ard:GND1')

  const leadNets = new Map<string, Record<string, string>>()
  for (const part of spec.parts) {
    if (isOnBoard(part.type)) {
      const col = part.col ?? 1
      if (!Number.isInteger(col) || col < 1 || col > maxCol(part.type)) {
        issues.push({ kind: 'invalid-placement', partId: part.id, message: `part ${part.id} does not fit on the breadboard at column ${col}` })
      }
    }
    const nets: Record<string, string> = {}
    for (const lead of partLeads(part)) {
      const net = baseNetOf(lead.ref)
      if (!net) continue
      nets[lead.name] = net
      uf.find(net)
      recordHole(lead.ref, `${part.id}.${lead.name}`)
    }
    leadNets.set(part.id, nets)
    if (part.type === 'button' && inputs.pressed.get(part.id) && nets['1'] && nets['2']) uf.union(nets['1'], nets['2'])
  }

  spec.wires.forEach((w, i) => {
    const id = w.id ?? `wire${i}`
    const a = baseNetOf(w.from)
    const b = baseNetOf(w.to)
    for (const [ref, net] of [[w.from, a], [w.to, b]] as const) {
      if (!net) issues.push({ kind: 'invalid-ref', wireId: id, ref, message: `wire ${id}: unknown pin '${ref}'` })
      else recordHole(ref, id)
    }
    if (a && b) uf.union(a, b)
  })

  for (const [hole, users] of holeUse) {
    if (users.length > 1 && parseHole(hole)) {
      issues.push({ kind: 'hole-conflict', ref: hole, message: `hole ${hole} is used by ${users.join(', ')}` })
    }
  }

  const nodeOfRoot = new Map<string, number>()
  nodeOfRoot.set(uf.find('ard:GND1'), 0)
  const node = (net: string): number => {
    const r = uf.find(net)
    let n = nodeOfRoot.get(r)
    if (n === undefined) {
      n = nodeOfRoot.size
      nodeOfRoot.set(r, n)
    }
    return n
  }

  const pinNode = {} as Record<UnoPinName, number>
  for (const p of UNO_PINS) pinNode[p] = node(`ard:${p}`)

  const leadNode = new Map<string, Record<string, number>>()
  for (const [id, nets] of leadNets) {
    const rec: Record<string, number> = {}
    for (const [name, net] of Object.entries(nets)) rec[name] = node(net)
    leadNode.set(id, rec)
  }

  const resistors: Resistor[] = []
  const leds: LedElem[] = []
  const E = ELECTRICAL
  for (const part of spec.parts) {
    const n = leadNode.get(part.id)!
    const pair = (x: string, y: string, ohms: number) => {
      if (n[x] !== undefined && n[y] !== undefined) resistors.push({ a: n[x], b: n[y], ohms })
    }
    if (isLed(part.type)) {
      if (n.A !== undefined && n.C !== undefined) leds.push({ partId: part.id, a: n.A, c: n.C, vf: E.ledVf[part.type] })
      continue
    }
    switch (part.type) {
      case 'resistor':
        pair('1', '2', part.ohms ?? E.resistorOhms)
        break
      case 'pot': {
        const k = clamp((inputs.potValue.get(part.id) ?? 512) / 1023, 0, 1)
        pair('VCC', 'SIG', Math.max(1, E.potOhms * (1 - k)))
        pair('SIG', 'GND', Math.max(1, E.potOhms * k))
        break
      }
      case 'buzzer':
        pair('+', '-', E.buzzerOhms)
        break
      case 'servo':
        pair('VCC', 'GND', E.servoOhms)
        break
      case 'ultrasonic':
        pair('VCC', 'GND', E.ultrasonicOhms)
        break
      default:
        break
    }
  }

  return { nodeCount: nodeOfRoot.size, pinNode, leadNode, resistors, leds, issues }
}

/** A voltage source with internal resistance, tied to ground (Norton form in the solve). */
export interface Source {
  node: number
  volts: number
  ohms: number
}

export interface Solution {
  /** Node voltages; v[0] is ground. */
  v: Float64Array
  /** Forward current of each LED in amps, in `topology.leds` order. */
  ledAmps: Float64Array
  ledOn: Uint8Array
  /** Current out of each source in amps, in `sources` order. */
  sourceAmps: Float64Array
}

/**
 * DC operating point by nodal analysis. LEDs are piecewise linear (off, or Vf in series with a
 * small resistance); their states are iterated until consistent.
 */
export function solveDc(topo: Topology, sources: readonly Source[], warm?: Uint8Array): Solution {
  const n = topo.nodeCount
  const m = n - 1
  const E = ELECTRICAL
  const ledOn = warm && warm.length === topo.leds.length ? Uint8Array.from(warm) : new Uint8Array(topo.leds.length)
  const v = new Float64Array(n)
  const A = new Float64Array(m * m)
  const rhs = new Float64Array(m)
  const gs = 1 / E.ledSeriesOhms

  const stamp = (a: number, b: number, g: number) => {
    if (a > 0) A[(a - 1) * m + (a - 1)] += g
    if (b > 0) A[(b - 1) * m + (b - 1)] += g
    if (a > 0 && b > 0) {
      A[(a - 1) * m + (b - 1)] -= g
      A[(b - 1) * m + (a - 1)] -= g
    }
  }

  for (let iter = 0; iter < 50; iter++) {
    A.fill(0)
    rhs.fill(0)
    for (let i = 0; i < m; i++) A[i * m + i] = E.leakSiemens
    for (const r of topo.resistors) stamp(r.a, r.b, 1 / Math.max(r.ohms, 1e-6))
    for (const s of sources) {
      if (s.node <= 0) continue
      const g = 1 / Math.max(s.ohms, 1e-6)
      A[(s.node - 1) * m + (s.node - 1)] += g
      rhs[s.node - 1] += g * s.volts
    }
    topo.leds.forEach((d, i) => {
      if (!ledOn[i]) return
      stamp(d.a, d.c, gs)
      if (d.a > 0) rhs[d.a - 1] += gs * d.vf
      if (d.c > 0) rhs[d.c - 1] -= gs * d.vf
    })
    const x = gaussSolve(A, rhs, m)
    v[0] = 0
    for (let i = 0; i < m; i++) v[i + 1] = x[i]

    let changed = false
    topo.leds.forEach((d, i) => {
      const vd = v[d.a] - v[d.c]
      if (!ledOn[i] && vd > d.vf + 1e-9) {
        ledOn[i] = 1
        changed = true
      } else if (ledOn[i] && vd < d.vf - 1e-9) {
        ledOn[i] = 0
        changed = true
      }
    })
    if (!changed) break
  }

  const ledAmps = new Float64Array(topo.leds.length)
  topo.leds.forEach((d, i) => {
    ledAmps[i] = ledOn[i] ? Math.max(0, (v[d.a] - v[d.c] - d.vf) * gs) : 0
  })
  const sourceAmps = new Float64Array(sources.length)
  sources.forEach((s, i) => {
    sourceAmps[i] = (s.volts - v[Math.max(0, s.node)]) / Math.max(s.ohms, 1e-6)
  })
  return { v, ledAmps, ledOn, sourceAmps }
}

/** Gaussian elimination with partial pivoting. `A` (row-major, m×m) and `b` are overwritten. */
function gaussSolve(A: Float64Array, b: Float64Array, m: number): Float64Array {
  for (let col = 0; col < m; col++) {
    let piv = col
    let best = Math.abs(A[col * m + col])
    for (let r = col + 1; r < m; r++) {
      const val = Math.abs(A[r * m + col])
      if (val > best) {
        best = val
        piv = r
      }
    }
    if (best === 0) continue
    if (piv !== col) {
      for (let k = 0; k < m; k++) {
        const t = A[col * m + k]
        A[col * m + k] = A[piv * m + k]
        A[piv * m + k] = t
      }
      const t = b[col]
      b[col] = b[piv]
      b[piv] = t
    }
    const d = A[col * m + col]
    for (let r = col + 1; r < m; r++) {
      const f = A[r * m + col] / d
      if (f === 0) continue
      for (let k = col; k < m; k++) A[r * m + k] -= f * A[col * m + k]
      b[r] -= f * b[col]
    }
  }
  const x = new Float64Array(m)
  for (let r = m - 1; r >= 0; r--) {
    let s = b[r]
    for (let k = r + 1; k < m; k++) s -= A[r * m + k] * x[k]
    const d = A[r * m + r]
    x[r] = d === 0 ? 0 : s / d
  }
  return x
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x
}
