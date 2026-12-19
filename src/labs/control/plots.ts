import type * as control from '../../engines/control'

const BG = '#070c17'
const GRID = '#141f33'
const FRAME = '#243249'
const AXIS_TEXT = '#94a3b8'
const MUTED = '#64748b'
const Y_COLOR = '#22d3ee'
const R_COLOR = '#f59e0b'

export function clearPlot(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, w, h)
}

function message(ctx: CanvasRenderingContext2D, w: number, h: number, text: string) {
  ctx.fillStyle = MUTED
  ctx.font = '12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, w / 2, h / 2, w - 20)
}

export interface TimeSeries {
  t: ArrayLike<number>
  r: ArrayLike<number>
  y: ArrayLike<number>
}

/** r(t) dashed amber, y(t) cyan, as in the prototype. */
export function drawTimePlot(ctx: CanvasRenderingContext2D, w: number, h: number, s: TimeSeries | null, empty: string) {
  clearPlot(ctx, w, h)
  const padL = 50
  const padR = 14
  const padT = 18
  const padB = h >= 165 ? 24 : 12
  const rows = h >= 280 ? 8 : h >= 200 ? 6 : 4
  const cols = w >= 640 ? 10 : 6
  const pw = w - padL - padR
  const ph = h - padT - padB
  if (pw < 20 || ph < 20) return
  ctx.strokeStyle = GRID
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 0; i <= rows; i++) {
    const y = padT + (ph * i) / rows
    ctx.moveTo(padL, y)
    ctx.lineTo(w - padR, y)
  }
  for (let i = 0; i <= cols; i++) {
    const x = padL + (pw * i) / cols
    ctx.moveTo(x, padT)
    ctx.lineTo(x, h - padB)
  }
  ctx.stroke()
  ctx.strokeStyle = FRAME
  ctx.strokeRect(padL, padT, pw, ph)

  if (!s || s.t.length < 2) {
    message(ctx, w, h, empty)
    return
  }
  const n = s.t.length
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < n; i++) {
    lo = Math.min(lo, s.y[i], s.r[i])
    hi = Math.max(hi, s.y[i], s.r[i])
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = -1
    hi = 1
  }
  const pad = Math.max(0.25, (hi - lo) * 0.16)
  lo -= pad
  hi += pad
  const t0 = s.t[0]
  const t1 = s.t[n - 1]
  const span = Math.max(1e-9, t1 - t0)
  const mapX = (t: number) => padL + ((t - t0) / span) * pw
  const mapY = (v: number) => padT + ((hi - v) / (hi - lo)) * ph

  ctx.fillStyle = AXIS_TEXT
  ctx.font = `${h >= 260 ? 10.5 : 9.5}px monospace`
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  for (let i = 0; i <= rows; i++) ctx.fillText((hi - ((hi - lo) * i) / rows).toFixed(2), padL - 6, padT + (ph * i) / rows)
  if (h >= 165) {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillStyle = MUTED
    for (let i = 0; i <= cols; i++) ctx.fillText(`${(t0 + (span * i) / cols).toFixed(1)}s`, padL + (pw * i) / cols, h - padB + 5)
  }
  if (lo < 0 && hi > 0) {
    ctx.strokeStyle = '#334155'
    ctx.setLineDash([4, 3])
    ctx.beginPath()
    ctx.moveTo(padL, mapY(0))
    ctx.lineTo(w - padR, mapY(0))
    ctx.stroke()
    ctx.setLineDash([])
  }
  const line = (v: ArrayLike<number>) => {
    ctx.beginPath()
    for (let i = 0; i < n; i++) {
      const x = mapX(s.t[i])
      const y = mapY(v[i])
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  ctx.strokeStyle = R_COLOR
  ctx.lineWidth = h >= 280 ? 2 : 1.6
  ctx.setLineDash([6, 4])
  line(s.r)
  ctx.setLineDash([])
  ctx.strokeStyle = Y_COLOR
  ctx.lineWidth = h >= 280 ? 2.6 : 2.2
  line(s.y)

  ctx.fillStyle = 'rgba(15, 23, 42, 0.8)'
  ctx.beginPath()
  ctx.roundRect(padL + 8, padT + 5, 118, 18, 4)
  ctx.fill()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = '600 10px monospace'
  ctx.fillStyle = R_COLOR
  ctx.fillText('╌ r(t)', padL + 14, padT + 14)
  ctx.fillStyle = Y_COLOR
  ctx.fillText('━ y(t)', padL + 68, padT + 14)
}

export interface PoleZeroLabels {
  empty: string
  verdict: string
  verdictColor: string
  counts: string
}

/** s-plane with × poles and ○ zeros; the right half plane is tinted. */
export function drawPoleZero(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  a: control.ControlAnalysis | null,
  labels: PoleZeroLabels,
) {
  clearPlot(ctx, w, h)
  if (!a || !a.closedLoop) {
    message(ctx, w, h, labels.empty)
    return
  }
  const { poles, zeros } = a
  let maxCoord = 3
  for (const p of [...poles, ...zeros]) maxCoord = Math.max(maxCoord, Math.abs(p.re) * 1.35, Math.abs(p.im) * 1.35)
  const cx = w * 0.56
  const cy = h / 2
  const sc = Math.min(w * 0.36, h * 0.41) / maxCoord

  ctx.fillStyle = 'rgba(244, 63, 94, 0.06)'
  ctx.fillRect(cx, 12, Math.max(0, w - 20 - cx), Math.max(0, h - 24))

  // About 6-10 grid lines per half axis.
  const raw = maxCoord / 5
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const tick = (v: number) => String(+v.toFixed(6))
  ctx.strokeStyle = GRID
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let v = -Math.floor(maxCoord / step) * step; v <= maxCoord; v += step) {
    if (Math.abs(v) < step / 2) continue
    const x = cx + v * sc
    const y = cy - v * sc
    if (x > 20 && x < w - 20) {
      ctx.moveTo(x, 12)
      ctx.lineTo(x, h - 12)
    }
    if (y > 12 && y < h - 12) {
      ctx.moveTo(20, y)
      ctx.lineTo(w - 20, y)
    }
  }
  ctx.stroke()
  ctx.strokeStyle = '#334155'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.moveTo(20, cy)
  ctx.lineTo(w - 20, cy)
  ctx.moveTo(cx, 12)
  ctx.lineTo(cx, h - 12)
  ctx.stroke()

  ctx.fillStyle = MUTED
  ctx.font = '10px monospace'
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'right'
  ctx.fillText('Re(s)', w - 24, cy - 6)
  ctx.textAlign = 'left'
  ctx.fillText('Im(s)', cx + 6, 22)
  if (h >= 190) {
    for (let v = -Math.floor(maxCoord / step) * step; v <= maxCoord; v += step) {
      if (Math.abs(v) < step / 2) continue
      const x = cx + v * sc
      if (x > 34 && x < w - 34) {
        ctx.textAlign = 'center'
        ctx.fillText(tick(v), x, cy + 12)
      }
      const y = cy - v * sc
      if (y > 22 && y < h - 22) {
        ctx.textAlign = 'right'
        ctx.fillText(`${tick(v)}j`, cx - 6, y + 3)
      }
    }
  }

  const r = h >= 280 ? 6.5 : 5
  ctx.strokeStyle = Y_COLOR
  ctx.lineWidth = 2.2
  for (const z of zeros) {
    ctx.beginPath()
    ctx.arc(cx + z.re * sc, cy - z.im * sc, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.strokeStyle = '#f43f5e'
  ctx.lineWidth = 2.6
  for (const p of poles) {
    const px = cx + p.re * sc
    const py = cy - p.im * sc
    ctx.beginPath()
    ctx.moveTo(px - r, py - r)
    ctx.lineTo(px + r, py + r)
    ctx.moveTo(px + r, py - r)
    ctx.lineTo(px - r, py + r)
    ctx.stroke()
  }

  ctx.textAlign = 'left'
  ctx.fillStyle = labels.verdictColor
  ctx.font = '700 11.5px system-ui, sans-serif'
  ctx.fillText(labels.verdict, 14, 22)
  ctx.fillStyle = AXIS_TEXT
  ctx.font = '10px monospace'
  ctx.fillText(labels.counts, 14, 38)
  if (h >= 240) {
    ctx.fillStyle = MUTED
    poles.slice(0, 6).forEach((p, i) => {
      const im = Math.abs(p.im) > 1e-3 ? `${p.im >= 0 ? '+' : '-'}${Math.abs(p.im).toFixed(2)}j` : ''
      ctx.fillText(`p${i + 1} = ${p.re.toFixed(2)}${im}`, 14, 58 + i * 14)
    })
  }
}

export interface BodeLabels {
  empty: string
  magnitude: string
  phase: string
}

/** Axis range: the finite values plus `margin`, clipped to [lo, hi]. */
export function plotRange(vals: readonly number[], margin: number, lo: number, hi: number): [number, number] {
  const fin = vals.filter(Number.isFinite)
  if (fin.length === 0) return [lo, hi]
  const dMin = Math.min(...fin) - margin
  const dMax = Math.max(...fin) + margin
  const a = Math.max(lo, dMin)
  const b = Math.min(hi, dMax)
  if (a < b) return [a, b]
  // The whole curve lies outside the window: follow the data, no wider than the window.
  return [Math.max(dMin, dMax - (hi - lo)), dMax]
}

/** Magnitude (dB) over phase (deg) on a log frequency axis. */
export function drawBode(ctx: CanvasRenderingContext2D, w: number, h: number, bode: control.BodeData | null, labels: BodeLabels) {
  clearPlot(ctx, w, h)
  if (!bode || bode.omega.length < 2) {
    message(ctx, w, h, labels.empty)
    return
  }
  const { omega, magDb, phaseDeg } = bode
  const padL = 52
  const padR = 14
  const padB = h >= 170 ? 22 : 8
  const hMid = (h - padB) / 2
  const pw = w - padL - padR
  if (pw < 20 || hMid < 20) return
  const l0 = Math.log10(omega[0])
  const l1 = Math.log10(omega[omega.length - 1])
  const mapX = (f: number) => padL + ((Math.log10(f) - l0) / (l1 - l0)) * pw
  const decades: number[] = []
  for (let d = Math.ceil(l0); d <= Math.floor(l1); d++) decades.push(10 ** d)

  ctx.strokeStyle = '#18243a'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (const d of decades) {
    ctx.moveTo(mapX(d), 10)
    ctx.lineTo(mapX(d), h - padB - 2)
  }
  ctx.stroke()

  const clampV = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

  const [mMin, mMax] = plotRange(magDb, 5, -80, 80)
  const mSpan = Math.max(10, mMax - mMin)
  const mapYm = (m: number) => 12 + ((mMax - clampV(m, mMin, mMax)) / mSpan) * (hMid - 20)
  ctx.strokeStyle = FRAME
  ctx.strokeRect(padL, 10, pw, Math.max(10, hMid - 16))
  if (mMin <= 0 && mMax >= 0) {
    ctx.strokeStyle = '#475569'
    ctx.setLineDash([4, 3])
    ctx.beginPath()
    ctx.moveTo(padL, mapYm(0))
    ctx.lineTo(w - padR, mapYm(0))
    ctx.stroke()
    ctx.setLineDash([])
  }
  const curve = (vals: number[], map: (v: number) => number) => {
    ctx.beginPath()
    omega.forEach((f, i) => (i === 0 ? ctx.moveTo(mapX(f), map(vals[i])) : ctx.lineTo(mapX(f), map(vals[i]))))
    ctx.stroke()
  }
  ctx.strokeStyle = Y_COLOR
  ctx.lineWidth = h >= 280 ? 2.4 : 2
  curve(magDb, mapYm)

  ctx.fillStyle = AXIS_TEXT
  ctx.font = '9.5px monospace'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  ctx.fillText(`${mMax.toFixed(0)}dB`, padL - 5, 16)
  if (hMid >= 95) ctx.fillText(`${((mMax + mMin) / 2).toFixed(0)}dB`, padL - 5, hMid / 2 + 2)
  ctx.fillText(`${mMin.toFixed(0)}dB`, padL - 5, hMid - 10)
  ctx.fillStyle = Y_COLOR
  ctx.font = '600 10px monospace'
  ctx.textAlign = 'left'
  ctx.fillText(labels.magnitude, padL + 8, 20)

  const [pMin, pMax] = plotRange(phaseDeg, 10, -720, 180)
  const pSpan = Math.max(30, pMax - pMin)
  const pTop = hMid + 6
  const pH = Math.max(10, h - padB - pTop - 2)
  const mapYp = (p: number) => pTop + 4 + ((pMax - clampV(p, pMin, pMax)) / pSpan) * Math.max(6, pH - 8)
  ctx.strokeStyle = FRAME
  ctx.strokeRect(padL, pTop, pw, pH)
  if (pMin <= -180 && pMax >= -180) {
    ctx.strokeStyle = '#f43f5e'
    ctx.setLineDash([4, 3])
    ctx.beginPath()
    ctx.moveTo(padL, mapYp(-180))
    ctx.lineTo(w - padR, mapYp(-180))
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.strokeStyle = R_COLOR
  ctx.lineWidth = h >= 280 ? 2.4 : 2
  curve(phaseDeg, mapYp)

  ctx.fillStyle = AXIS_TEXT
  ctx.font = '9.5px monospace'
  ctx.textAlign = 'right'
  ctx.fillText(`${pMax.toFixed(0)}°`, padL - 5, pTop + 8)
  if (pH >= 90) ctx.fillText(`${((pMax + pMin) / 2).toFixed(0)}°`, padL - 5, pTop + pH / 2)
  ctx.fillText(`${pMin.toFixed(0)}°`, padL - 5, pTop + pH - 6)
  ctx.fillStyle = R_COLOR
  ctx.font = '600 10px monospace'
  ctx.textAlign = 'left'
  ctx.fillText(labels.phase, padL + 8, pTop + 12)

  if (h >= 170) {
    ctx.fillStyle = MUTED
    ctx.font = '10px monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    for (const d of decades) ctx.fillText(String(d), mapX(d), h - padB + 4)
  }
}
