import { GMIN, LED_MODELS, VT, type LedColor } from './constants.ts'

/** Current and small-signal conductance of a device branch at one operating point. */
export interface IG {
  i: number
  g: number
}

/**
 * Shockley diode equation. Above the voltage where the current reaches iMaxRef the curve continues as
 * its tangent line, which keeps Newton-Raphson from overflowing on large forward steps.
 */
export function shockley(vd: number, is: number, nVt: number, iMaxRef = 0.05): IG {
  const vCrit = nVt * Math.min(39, Math.log(iMaxRef / Math.max(1e-22, is)))
  if (vd <= vCrit) {
    const ev = Math.exp(Math.max(-25, vd) / nVt)
    return { i: is * (ev - 1), g: Math.max(GMIN, (is / nVt) * ev) }
  }
  const evC = Math.exp(vCrit / nVt)
  const gC = (is / nVt) * evC
  return { i: is * (evC - 1) + gC * (vd - vCrit), g: gC }
}

export function evalDiode(vd: number): IG {
  return shockley(vd, 1e-9, 1.5 * VT, 0.05)
}

export function evalLed(vd: number, color: LedColor): IG {
  const m = LED_MODELS[color] ?? LED_MODELS.red
  return shockley(vd, m.is, m.n * VT, 0.05)
}

/** Forward diode in parallel with a reverse breakdown branch that conducts near -vz. */
export function evalZener(vd: number, vz: number): IG {
  const fwd = evalDiode(vd)
  const z = Math.max(1.2, Math.abs(Number.isFinite(vz) ? vz : 5.1))
  const vRev = -vd - (z - 0.65)
  if (vRev <= -0.8) return fwd
  const rev = shockley(vRev, 1e-9, 1.5 * VT, 0.08)
  return { i: fwd.i - rev.i, g: fwd.g + rev.g }
}

/** Terminal currents into a 3-terminal device and their Jacobian d(i_k)/d(v_j), terminals in pin order. */
export interface Linearized3 {
  i: [number, number, number]
  j: [[number, number, number], [number, number, number], [number, number, number]]
}

const BJT_IS = 1e-13
const BJT_NVT = 1.2 * VT
const BJT_BETA_R = 2

/** Ebers-Moll transport model. Terminals B, C, E; polarity +1 NPN, -1 PNP. */
export function evalBjt(vB: number, vC: number, vE: number, betaF: number, pol: 1 | -1): Linearized3 {
  const bF = Math.max(10, Number.isFinite(betaF) ? betaF : 100)
  const bR = BJT_BETA_R
  const f = shockley(pol * (vB - vE), BJT_IS, BJT_NVT, 0.08)
  const r = shockley(pol * (vB - vC), BJT_IS, BJT_NVT, 0.08)
  const iB = pol * (f.i / bF + r.i / bR)
  const iC = pol * (f.i - (1 + 1 / bR) * r.i)
  const iE = -(iB + iC)
  // pol^2 = 1, so the Jacobian in real voltages equals the normalised one.
  return {
    i: [iB, iC, iE],
    j: [
      [f.g / bF + r.g / bR, -r.g / bR, -f.g / bF],
      [f.g - (1 + 1 / bR) * r.g, (1 + 1 / bR) * r.g, -f.g],
      [-(1 + 1 / bF) * f.g + r.g, -r.g, (1 + 1 / bF) * f.g],
    ],
  }
}

const MOS_LAMBDA = 0.02

/**
 * Square-law (level 1) MOSFET with channel-length modulation and a body diode from source to drain.
 * Terminals G, D, S; polarity +1 NMOS, -1 PMOS. Drain and source swap roles when vDS reverses.
 */
export function evalMosfet(vG: number, vD: number, vS: number, vth: number, kp: number, pol: 1 | -1): Linearized3 {
  const th = Number.isFinite(vth) ? vth : 1.5
  const k = Number.isFinite(kp) ? kp : 0.08
  const g = pol * vG
  const d = pol * vD
  const s = pol * vS
  const channel = (vgs: number, vds: number) => {
    const vov = vgs - th
    if (vov <= 0) return { i: 0, gm: 0, gds: 0 }
    const clm = 1 + MOS_LAMBDA * vds
    if (vds < vov) {
      const core = vov * vds - 0.5 * vds * vds
      return { i: k * core * clm, gm: k * vds * clm, gds: k * (vov - vds) * clm + k * core * MOS_LAMBDA }
    }
    return { i: 0.5 * k * vov * vov * clm, gm: k * vov * clm, gds: 0.5 * k * vov * vov * MOS_LAMBDA }
  }
  // Normalised drain current (into D) and its derivatives with respect to normalised g, d, s.
  let iD: number
  let dG: number
  let dD: number
  let dS: number
  if (d >= s) {
    const c = channel(g - s, d - s)
    iD = c.i
    dG = c.gm
    dD = c.gds
    dS = -c.gm - c.gds
  } else {
    const c = channel(g - d, s - d)
    iD = -c.i
    dG = -c.gm
    dS = -c.gds
    dD = c.gm + c.gds
  }
  dD += 1e-9
  dS -= 1e-9
  iD += 1e-9 * (d - s)
  const body = shockley(s - d, 1e-12, 0.045, 0.05)
  iD -= body.i
  dD += body.g
  dS -= body.g
  const iReal = pol * iD
  return {
    i: [0, iReal, -iReal],
    j: [
      [0, 0, 0],
      [dG, dD, dS],
      [-dG, -dD, -dS],
    ],
  }
}

export const OPAMP_AOL = 2500
export const OPAMP_ROUT = 25

/** Op-amp output target rail*tanh(Aol*(v+ - v-)/rail) and its slope with respect to (v+ - v-). */
export function opampTarget(vP: number, vM: number, vrail: number): { v: number; slope: number } {
  const rail = Math.max(1, Number.isFinite(vrail) ? vrail : 12)
  const arg = Math.max(-25, Math.min(25, (OPAMP_AOL * (vP - vM)) / rail))
  const th = Math.tanh(arg)
  return { v: rail * th, slope: OPAMP_AOL * (1 - th * th) }
}

/** Hot resistance of an incandescent lamp: rises with the voltage across it. */
export function lampResistance(rCold: number, dv: number): number {
  return Math.max(1, Number.isFinite(rCold) ? rCold : 50) * (1 + 0.3 * Math.min(10, Math.abs(dv)))
}
