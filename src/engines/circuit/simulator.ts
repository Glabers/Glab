import { GMIN, LOGIC_MID_V, LOGIC_ROUT, TIMER555_RDIS, TIMER555_RDIV } from './constants.ts'
import {
  evalBjt,
  evalDiode,
  evalLed,
  evalMosfet,
  evalZener,
  lampResistance,
  opampTarget,
  OPAMP_ROUT,
  type IG,
  type Linearized3,
} from './devices.ts'
import type { Point } from './geometry.ts'
import { solveDense } from './linear.ts'
import { decodeSevenSegment, evaluateLogic, type Driver } from './logic.ts'
import type { Netlist, WireSegment } from './netlist.ts'
import type { Part } from './parts.ts'
import { newPartState, type PartState, type SimState } from './state.ts'

export interface StepOptions {
  /** Upper bound on sub-steps per call; past it the sub-step grows instead. Default 400. */
  maxSubSteps?: number
  /** Newton-Raphson iteration limit per sub-step. Default 50. */
  maxNewtonIterations?: number
  /** Evaluate clocks at this fixed time instead of the running time (truth-table sweep). */
  holdClocksAt?: number
  /** Logic input levels by Netlist.keys entry that replace Part.logicState without touching the parts. */
  inputOverrides?: ReadonlyMap<string, boolean>
}

export interface SolveStatus {
  /** False when Newton-Raphson hit its iteration limit in any sub-step of this call. */
  converged: boolean
  /** True when the MNA matrix had no usable pivot (e.g. a voltage source shorted or two in parallel). */
  singular: boolean
  subSteps: number
  /** Most Newton-Raphson iterations used by one sub-step. */
  newtonIterations: number
}

export interface PartReading {
  /** Voltage at each pin, in pin order. */
  v: number[]
  /** Current flowing into the part at each pin (sums to ~0). */
  pinI: number[]
  /**
   * Main current: pin 1 -> pin 2 through two-terminal parts; delivered out of + for voltage sources;
   * collector / drain current for transistors; output current for the op-amp; largest segment current for wires.
   */
  i: number
  /** v * i for two-terminal parts (W). */
  power: number
  /** Logic output, input level, probe reading or stored Q, depending on the part. */
  logic: boolean
  /** Stored state of flip-flops, latch and 555. */
  q: boolean
  /** 0..1 light output of LEDs and lamps. */
  glow: number
  /** Pot: current pin 1 -> wiper, wiper -> pin 2, and out of the wiper. */
  i13: number
  i32: number
  iWiper: number
  /** Transistors: base/gate, collector/drain, emitter/source currents (emitter positive out of the part). */
  ib: number
  ic: number
  ie: number
  /** 7-segment display: decoded value 0..15 and segment bits a..g (bit 6 = a). */
  digit: number
  segments: number
  /** Logic signal direction on switches and wires: +1 pin 1 -> pin 2, -1 reverse, 0 none. */
  logicDir: -1 | 0 | 1
}

export interface SegmentReading extends WireSegment {
  /** Current k1 -> k2 (A). */
  current: number
  /** Logic signal direction along the segment from the driving output: +1 k1 -> k2, -1 reverse, 0 not driven. */
  logicDir: -1 | 0 | 1
  logicHigh: boolean
}

export interface CircuitFrame {
  time: number
  status: SolveStatus
  /** Voltage of every connection point by point key. */
  nodeV: ReadonlyMap<string, number>
  /** By Netlist.keys: the part id, unless the id is repeated on the board. */
  parts: ReadonlyMap<string, PartReading>
  segments: SegmentReading[]
  junctions: Point[]
}

const NR_TOL = 1e-6

interface Workspace {
  a: Float64Array
  rhs: Float64Array
  xNew: Float64Array
}

function stateOfParts(net: Netlist, state: SimState): PartState[] {
  const live = new Set<string>()
  const list = net.keys.map((key) => {
    live.add(key)
    let s = state.parts.get(key)
    if (!s) {
      s = newPartState()
      state.parts.set(key, s)
    }
    return s
  })
  for (const id of state.parts.keys()) if (!live.has(id)) state.parts.delete(id)
  for (const id of state.branchI.keys()) if (!live.has(id)) state.branchI.delete(id)
  return list
}

function diodeEval(p: Part, vd: number): IG {
  if (p.type === 'led') return evalLed(vd, p.ledColor)
  if (p.type === 'zener') return evalZener(vd, p.vz)
  return evalDiode(vd)
}

const pos = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : 0.5))

interface AdvanceResult {
  x: Float64Array
  status: SolveStatus
  drivers: Driver[]
  h: number
  capCurrent: Float64Array
}

/** Advances the state by dt seconds without building a frame. */
export function advance(net: Netlist, state: SimState, dt: number, opts: StepOptions = {}): AdvanceResult {
  const span = Number.isFinite(dt) && dt > 0 ? dt : 1e-6
  const maxSub = Math.max(1, Math.floor(opts.maxSubSteps ?? 400))
  const subSteps = Math.min(maxSub, Math.max(1, Math.ceil(span / net.maxSubStep - 1e-9)))
  const h = span / subSteps
  const maxIt = net.nonlinear ? Math.max(1, Math.floor(opts.maxNewtonIterations ?? 50)) : 1
  const N = net.size
  const parts = net.parts
  const ps = stateOfParts(net, state)

  const x = new Float64Array(N)
  for (const [k, node] of net.nodeOfKey) {
    if (node < 0) continue
    const v = state.nodeV.get(k)
    if (v !== undefined && Number.isFinite(v)) x[node] = v
  }
  parts.forEach((p, i) => {
    const b = net.branchOf[i]
    if (b >= 0) x[b] = p.type === 'inductor' ? ps[i].indI : (state.branchI.get(net.keys[i]) ?? 0)
  })

  const ws: Workspace = { a: new Float64Array(N * N), rhs: new Float64Array(N), xNew: new Float64Array(N) }
  const capCurrent = new Float64Array(parts.length)
  const status: SolveStatus = { converged: true, singular: false, subSteps, newtonIterations: 0 }
  let drivers: Driver[] = []

  for (let step = 0; step < subSteps; step++) {
    state.time += h
    drivers = evaluateLogic({
      net,
      stateOf: (i) => ps[i],
      nodeV: (n) => (n >= 0 ? x[n] : 0),
      clockTime: opts.holdClocksAt ?? state.time,
      inputOverrides: opts.inputOverrides,
    })

    let converged = false
    let it = 0
    for (; it < maxIt; it++) {
      assemble(net, ps, x, h, state.time, drivers, ws)
      if (solveDense(ws.a, ws.rhs, N, ws.xNew)) status.singular = true
      if (!net.nonlinear) {
        x.set(ws.xNew)
        converged = true
        it++
        break
      }
      let maxDiff = 0
      for (let k = 0; k < N; k++) maxDiff = Math.max(maxDiff, Math.abs(ws.xNew[k] - x[k]))
      const alpha = maxDiff > 4 ? Math.max(0.25, 2.5 / maxDiff) : maxDiff > 1 ? 0.65 : 1.0
      for (let k = 0; k < N; k++) x[k] += alpha * (ws.xNew[k] - x[k])
      if (maxDiff < NR_TOL) {
        converged = true
        it++
        break
      }
    }
    if (!converged) status.converged = false
    status.newtonIterations = Math.max(status.newtonIterations, it)

    parts.forEach((p, i) => {
      const nd = net.pinNodes[i]
      if (p.type === 'capacitor') {
        const vc = (nd[0] >= 0 ? x[nd[0]] : 0) - (nd[1] >= 0 ? x[nd[1]] : 0)
        capCurrent[i] = (Math.max(1e-12, p.capacitance) * (vc - ps[i].capV)) / h
        ps[i].capV = vc
      } else if (p.type === 'inductor') {
        ps[i].indI = x[net.branchOf[i]]
      }
    })
  }

  const nodeV = new Map<string, number>()
  for (const [k, node] of net.nodeOfKey) nodeV.set(k, node >= 0 ? x[node] : 0)
  state.nodeV = nodeV
  parts.forEach((p, i) => {
    const b = net.branchOf[i]
    if (b >= 0 && p.type !== 'inductor') state.branchI.set(net.keys[i], x[b])
  })
  return { x, status, drivers, h, capCurrent }
}

function assemble(
  net: Netlist,
  ps: PartState[],
  x: Float64Array,
  h: number,
  time: number,
  drivers: Driver[],
  ws: Workspace,
): void {
  const N = net.size
  const { a, rhs } = ws
  a.fill(0)
  rhs.fill(0)
  const vOf = (n: number) => (n >= 0 ? x[n] : 0)
  const addA = (r: number, c: number, v: number) => {
    if (r >= 0 && c >= 0) a[r * N + c] += v
  }
  const stampG = (n1: number, n2: number, g: number) => {
    addA(n1, n1, g)
    addA(n2, n2, g)
    addA(n1, n2, -g)
    addA(n2, n1, -g)
  }
  /** Current `i` leaving n1 through the element into n2. */
  const stampI = (n1: number, n2: number, i: number) => {
    if (n1 >= 0) rhs[n1] -= i
    if (n2 >= 0) rhs[n2] += i
  }
  const stampBranch = (n1: number, n2: number, b: number) => {
    addA(n1, b, 1)
    addA(b, n1, 1)
    addA(n2, b, -1)
    addA(b, n2, -1)
  }
  /** Linearised device: current into each terminal and its Jacobian. */
  const stamp3 = (nd: Int32Array, lin: Linearized3) => {
    const v = [vOf(nd[0]), vOf(nd[1]), vOf(nd[2])]
    for (let r = 0; r < 3; r++) {
      const nr = nd[r]
      if (nr < 0) continue
      rhs[nr] -= lin.i[r]
      for (let c = 0; c < 3; c++) {
        const jv = lin.j[r][c]
        if (jv === 0) continue
        addA(nr, nd[c], jv)
        rhs[nr] += jv * v[c]
      }
    }
  }

  for (let n = 0; n < net.nodeCount; n++) a[n * N + n] += GMIN
  const gDrv = 1 / LOGIC_ROUT
  for (const d of drivers) {
    if (d.node < 0) continue
    a[d.node * N + d.node] += gDrv
    rhs[d.node] += d.v * gDrv
  }

  const parts = net.parts
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    const nd = net.pinNodes[i]
    switch (p.type) {
      case 'resistor':
        stampG(nd[0], nd[1], 1 / Math.max(0.01, p.resistance))
        break
      case 'lamp':
        stampG(nd[0], nd[1], 1 / lampResistance(p.resistance, vOf(nd[0]) - vOf(nd[1])))
        break
      case 'pot': {
        const rTot = Math.max(10, p.resistance)
        const k = pos(p.potPosition, 0.01, 0.99)
        stampG(nd[0], nd[2], 1 / (rTot * k))
        stampG(nd[2], nd[1], 1 / (rTot * (1 - k)))
        break
      }
      case 'capacitor': {
        const gc = Math.max(1e-12, p.capacitance) / h
        stampG(nd[0], nd[1], gc)
        stampI(nd[0], nd[1], -gc * ps[i].capV)
        break
      }
      case 'isource':
        stampI(nd[0], nd[1], p.currentSrc)
        break
      case 'vsource':
      case 'acsource': {
        const b = net.branchOf[i]
        stampBranch(nd[0], nd[1], b)
        rhs[b] += sourceVoltage(p, time)
        break
      }
      case 'inductor': {
        const b = net.branchOf[i]
        const req = Math.max(1e-9, p.inductance) / h
        stampBranch(nd[0], nd[1], b)
        a[b * N + b] -= req
        rhs[b] -= req * ps[i].indI
        break
      }
      case 'diode':
      case 'zener':
      case 'led': {
        const vd = vOf(nd[0]) - vOf(nd[1])
        const d = diodeEval(p, vd)
        stampG(nd[0], nd[1], d.g)
        stampI(nd[0], nd[1], d.i - d.g * vd)
        break
      }
      case 'npn':
      case 'pnp':
        stamp3(nd, evalBjt(vOf(nd[0]), vOf(nd[1]), vOf(nd[2]), p.beta, p.type === 'npn' ? 1 : -1))
        break
      case 'nmos':
      case 'pmos':
        stamp3(nd, evalMosfet(vOf(nd[0]), vOf(nd[1]), vOf(nd[2]), p.vth, p.kp, p.type === 'nmos' ? 1 : -1))
        break
      case 'opamp': {
        const nO = nd[2]
        if (nO < 0) break
        const vP = vOf(nd[0])
        const vM = vOf(nd[1])
        const vO = vOf(nO)
        const t = opampTarget(vP, vM, p.vrail)
        const gOut = 1 / OPAMP_ROUT
        const gm = gOut * t.slope
        // Current into the output pin: gOut * (vO - target(v+, v-)).
        const iOut = gOut * (vO - t.v)
        a[nO * N + nO] += gOut
        addA(nO, nd[0], -gm)
        addA(nO, nd[1], gm)
        rhs[nO] -= iOut - (gOut * vO - gm * vP + gm * vM)
        break
      }
      case 'timer555':
        stampG(nd[7], nd[4], 1 / TIMER555_RDIV)
        stampG(nd[4], nd[0], 1 / (2 * TIMER555_RDIV))
        if (!ps[i].q) stampG(nd[6], nd[0], 1 / TIMER555_RDIS)
        break
      default:
        break
    }
  }
}

function sourceVoltage(p: Part, time: number): number {
  if (p.type === 'vsource') return p.voltage
  return p.amplitude * Math.sin(2 * Math.PI * p.frequency * time)
}

/**
 * Advances the circuit by dt simulated seconds and returns everything the UI draws: pin voltages and
 * currents, logic levels, per-segment wire currents and logic directions, and the solver status.
 * The sub-step count is ceil(dt / net.maxSubStep), capped by opts.maxSubSteps.
 */
export function stepCircuit(net: Netlist, state: SimState, dt: number, opts: StepOptions = {}): CircuitFrame {
  const r = advance(net, state, dt, opts)
  return buildFrame(net, state, r)
}

function emptyReading(v: number[]): PartReading {
  return {
    v,
    pinI: v.map(() => 0),
    i: 0,
    power: 0,
    logic: false,
    q: false,
    glow: 0,
    i13: 0,
    i32: 0,
    iWiper: 0,
    ib: 0,
    ic: 0,
    ie: 0,
    digit: 0,
    segments: 0,
    logicDir: 0,
  }
}

function buildFrame(net: Netlist, state: SimState, r: AdvanceResult): CircuitFrame {
  const { x, drivers, capCurrent } = r
  const parts = net.parts
  const vOf = (n: number) => (n >= 0 ? x[n] : 0)
  const readings = new Map<string, PartReading>()
  const list: PartReading[] = []

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    const nd = net.pinNodes[i]
    const v = Array.from(nd, vOf)
    const rd = emptyReading(v)
    const st = state.parts.get(net.keys[i]) ?? newPartState()
    const two = (cur: number) => {
      rd.i = cur
      rd.pinI = [cur, -cur]
      rd.power = (v[0] - v[1]) * cur
    }
    switch (p.type) {
      case 'resistor':
        two((v[0] - v[1]) / Math.max(0.01, p.resistance))
        break
      case 'lamp':
        two((v[0] - v[1]) / lampResistance(p.resistance, v[0] - v[1]))
        rd.glow = Math.max(0, Math.min(1, Math.abs(rd.power) / 0.5))
        break
      case 'pot': {
        const rTot = Math.max(10, p.resistance)
        const k = pos(p.potPosition, 0.01, 0.99)
        rd.i13 = (v[0] - v[2]) / (rTot * k)
        rd.i32 = (v[2] - v[1]) / (rTot * (1 - k))
        rd.iWiper = rd.i13 - rd.i32
        rd.i = rd.i13
        rd.pinI = [rd.i13, -rd.i32, rd.i32 - rd.i13]
        break
      }
      case 'capacitor':
        two(capCurrent[i])
        break
      case 'inductor':
        two(x[net.branchOf[i]])
        break
      case 'isource':
        two(p.currentSrc)
        break
      case 'vsource':
      case 'acsource': {
        const ib = x[net.branchOf[i]]
        rd.pinI = [ib, -ib]
        rd.i = -ib
        rd.power = (v[0] - v[1]) * rd.i
        break
      }
      case 'diode':
      case 'zener':
      case 'led':
        two(diodeEval(p, v[0] - v[1]).i)
        if (p.type === 'led') rd.glow = rd.i > 0.0005 ? Math.max(0.2, Math.min(1, rd.i / 0.015)) : 0
        break
      case 'npn':
      case 'pnp': {
        const lin = evalBjt(v[0], v[1], v[2], p.beta, p.type === 'npn' ? 1 : -1)
        rd.pinI = [...lin.i]
        rd.ib = lin.i[0]
        rd.ic = lin.i[1]
        rd.ie = -lin.i[2]
        rd.i = rd.ic
        break
      }
      case 'nmos':
      case 'pmos': {
        const lin = evalMosfet(v[0], v[1], v[2], p.vth, p.kp, p.type === 'nmos' ? 1 : -1)
        rd.pinI = [...lin.i]
        rd.ic = lin.i[1]
        rd.ie = -lin.i[2]
        rd.i = rd.ic
        break
      }
      case 'opamp': {
        const t = opampTarget(v[0], v[1], p.vrail)
        rd.i = (t.v - v[2]) / OPAMP_ROUT
        rd.pinI = [0, 0, -rd.i]
        break
      }
      case 'timer555':
        rd.q = st.q
        rd.logic = st.q
        {
          const iTop = (v[7] - v[4]) / TIMER555_RDIV
          const iBottom = (v[4] - v[0]) / (2 * TIMER555_RDIV)
          rd.pinI[7] += iTop
          rd.pinI[4] += iBottom - iTop
          rd.pinI[0] -= iBottom
        }
        if (!st.q) {
          const iDis = (v[6] - v[0]) / TIMER555_RDIS
          rd.pinI[6] += iDis
          rd.pinI[0] -= iDis
        }
        break
      case 'srlatch':
      case 'dff':
      case 'jkff':
        rd.q = st.q
        rd.logic = st.q
        break
      case 'logic_probe':
        rd.logic = v[0] >= LOGIC_MID_V
        break
      case 'bcd7seg': {
        const d = decodeSevenSegment(v)
        rd.digit = d.value
        rd.segments = d.segments
        break
      }
      case 'logic_in':
      case 'clock':
      case 'mux2':
        rd.logic = st.out
        break
      default:
        if (p.type !== 'wire' && p.type !== 'ground' && p.type !== 'switch' && p.type !== 'spdt') rd.logic = st.out
        break
    }
    readings.set(net.keys[i], rd)
    list.push(rd)
  }

  for (const d of drivers) {
    const out = (d.v - vOf(d.node)) / LOGIC_ROUT
    list[d.part].pinI[d.pin] -= out
  }

  const flow = splitWireCurrents(net, list, drivers, state.nodeV)
  const segments = net.segments.map(
    (s, k): SegmentReading => ({
      ...s,
      current: flow.current[k],
      logicDir: flow.dir[k] as -1 | 0 | 1,
      logicHigh: flow.high[k],
    }),
  )
  for (const s of segments) {
    const w = list[s.part]
    if (Math.abs(s.current) > Math.abs(w.i)) w.i = s.current
    if (s.logicDir !== 0) {
      w.logicDir = s.logicDir
      w.logic = s.logicHigh
    }
  }
  net.flowEdges.forEach((e, k) => {
    if (e.part < 0) return
    const rd = list[e.part]
    rd.i = flow.current[k]
    rd.logicDir = flow.dir[k] as -1 | 0 | 1
    rd.logic = flow.high[k]
  })

  return { time: state.time, status: r.status, nodeV: state.nodeV, parts: readings, segments, junctions: net.junctions }
}

/**
 * Splits each net's current over its wire segments: every wire piece gets a pseudo-conductance 1/length,
 * pin currents are injected at the points they enter the net, and a Laplacian solve gives the flow per piece.
 * Also marks the direction a logic signal travels from its driving output.
 */
function splitWireCurrents(
  net: Netlist,
  readings: PartReading[],
  drivers: Driver[],
  nodeV: ReadonlyMap<string, number>,
): { current: Float64Array; dir: Int8Array; high: boolean[] } {
  const inj = new Map<string, number>()
  net.pinKeys.forEach((ks, i) => {
    ks.forEach((k, pin) => inj.set(k, (inj.get(k) ?? 0) - readings[i].pinI[pin]))
  })

  const E = net.flowEdges.length
  const current = new Float64Array(E)
  for (const comp of net.flowComponents) {
    const { m, verts, index } = comp
    if (m < 1) continue
    const a = comp.laplacian.slice()
    const b = new Float64Array(m)
    for (let k = 1; k < verts.length; k++) b[k - 1] = inj.get(verts[k]) ?? 0
    const phi = new Float64Array(m)
    solveDense(a, b, m, phi)
    const phiOf = (key: string) => {
      const idx = index.get(key)
      return idx === undefined ? 0 : phi[idx]
    }
    for (const key of verts) {
      for (const adj of net.flowAdjacency.get(key) ?? []) {
        if (adj.dir !== 1) continue
        const e = net.flowEdges[adj.edge]
        const iFlow = e.w * (phiOf(e.k1) - phiOf(e.k2))
        current[adj.edge] = Number.isFinite(iFlow) ? iFlow : 0
      }
    }
  }

  const dir = new Int8Array(E)
  const high: boolean[] = new Array<boolean>(E).fill(false)
  const seen = new Set<string>()
  const queue: string[] = []
  for (const d of drivers) {
    if (!seen.has(d.key)) {
      seen.add(d.key)
      queue.push(d.key)
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const u = queue[q]
    const isHigh = (nodeV.get(u) ?? 0) >= LOGIC_MID_V
    for (const adj of net.flowAdjacency.get(u) ?? []) {
      if (seen.has(adj.to)) continue
      seen.add(adj.to)
      dir[adj.edge] = adj.dir
      high[adj.edge] = isHigh
      queue.push(adj.to)
    }
  }
  return { current, dir, high }
}
