import { useCallback } from 'react'
import * as circuit from '../../engines/circuit'
import { formatEng } from '../../workspace'
import { useCircuitT, type CircuitNs, type CircuitT } from './i18n'
import { formatTimeShort, plotGrid } from './plot'
import { PlotCanvas } from './PlotCanvas'
import type { CircuitRuntime } from './runtime'
import { useRuntimeVersion } from './useCircuitRuntime'

const V_COLOR = '#10b981'
const I_COLOR = '#fbbf24'

function drawScope(ctx: CanvasRenderingContext2D, w: number, h: number, rt: CircuitRuntime, t: CircuitT) {
  const hist = rt.scope.toArray()
  const padB = h >= 170 ? 24 : 14
  const rows = h >= 300 ? 8 : h >= 210 ? 6 : 4
  const cols = w >= 640 ? 8 : 6
  const box = plotGrid(ctx, w, h, 52, 14, 18, padB, rows, cols)
  if (!rt.scopeTarget() || hist.length < 2) {
    ctx.fillStyle = '#64748b'
    ctx.font = '12px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(t('scope.empty'), w / 2, h / 2)
    return
  }
  const s = circuit.scopeStats(hist)
  const iMax = Math.max(1e-6, s.iPeak)
  const padV = Math.max(0.5, s.vpp * 0.18)
  const lo = s.vMin - padV
  const hi = s.vMax + padV
  const mapY = (v: number) => box.padT + ((hi - v) / (hi - lo)) * box.ph
  const mapX = (i: number) => box.padL + (i / Math.max(1, hist.length - 1)) * box.pw

  ctx.fillStyle = '#94a3b8'
  ctx.font = `${h >= 280 ? 10.5 : 9.5}px monospace`
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  for (let i = 0; i <= rows; i++) {
    const val = hi - ((hi - lo) * i) / rows
    ctx.fillText(`${val.toFixed(1)}V`, box.padL - 6, box.padT + (box.ph * i) / rows)
  }
  if (h >= 170) {
    const t0 = hist[0].t
    const t1 = hist[hist.length - 1].t
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillStyle = '#64748b'
    for (let i = 0; i <= cols; i++) {
      ctx.fillText(formatTimeShort(t0 + ((t1 - t0) * i) / cols), box.padL + (box.pw * i) / cols, h - padB + 5)
    }
  }
  if (lo < 0 && hi > 0) {
    const zy = mapY(0)
    ctx.strokeStyle = '#3b4e6b'
    ctx.lineWidth = 1.2
    ctx.setLineDash([5, 4])
    ctx.beginPath()
    ctx.moveTo(box.padL, zy)
    ctx.lineTo(box.padL + box.pw, zy)
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.strokeStyle = V_COLOR
  ctx.lineWidth = h >= 280 ? 2.4 : 2
  ctx.beginPath()
  hist.forEach((pt, i) => (i === 0 ? ctx.moveTo(mapX(i), mapY(pt.v)) : ctx.lineTo(mapX(i), mapY(pt.v))))
  ctx.stroke()
  ctx.strokeStyle = I_COLOR
  ctx.lineWidth = h >= 280 ? 1.9 : 1.5
  ctx.beginPath()
  hist.forEach((pt, i) => {
    const y = box.padT + box.ph * 0.5 - (pt.i / iMax) * (box.ph * 0.36)
    if (i === 0) ctx.moveTo(mapX(i), y)
    else ctx.lineTo(mapX(i), y)
  })
  ctx.stroke()
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)'
  ctx.beginPath()
  ctx.roundRect(box.padL + 8, box.padT + 5, 224, 18, 4)
  ctx.fill()
  ctx.font = '600 10px monospace'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = V_COLOR
  ctx.fillText(`━ V(t) ${s.vpp.toFixed(2)}Vpp`, box.padL + 14, box.padT + 14)
  ctx.fillStyle = I_COLOR
  ctx.fillText(`━ I(t) ±${formatEng(iMax, 'A')}`, box.padL + 114, box.padT + 14)
}

/** Readout chips under the trace; refresh at the runtime's notification rate. */
function ScopeChips({ ns, rt }: { ns: CircuitNs; rt: CircuitRuntime }) {
  const { t } = useCircuitT(ns)
  useRuntimeVersion(rt)
  const target = rt.scopeTarget()
  const hist = rt.scope.toArray()
  const s = circuit.scopeStats(hist)
  const chips: [string, string, string?][] = [[t('scope.channel'), target ? `${t(`parts.${target.type}`)} · ${target.id}` : t('scope.none'), 'var(--cyan)']]
  if (target && hist.length) {
    chips.push(
      ['Vpp', `${s.vpp.toFixed(2)}V`, V_COLOR],
      ['Vmax / Vmin', `${s.vMax.toFixed(2)} / ${s.vMin.toFixed(2)}`],
      ['Irms', formatEng(s.iRms, 'A'), I_COLOR],
      ['Ipeak', formatEng(s.iPeak, 'A'), I_COLOR],
    )
  }
  return (
    <dl className="circuit-chips" data-testid="scope-chips">
      {chips.map(([k, v, color]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd className="mono" style={color ? { color } : undefined}>
            <bdi>{v}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function ScopePanel({ ns, rt }: { ns: CircuitNs; rt: CircuitRuntime }) {
  const { t } = useCircuitT(ns)
  const draw = useCallback((ctx: CanvasRenderingContext2D, w: number, h: number) => drawScope(ctx, w, h, rt, t), [rt, t])
  return (
    <div className="circuit-plot">
      <PlotCanvas rt={rt} draw={draw} label={t('scope.plot')} />
      <ScopeChips ns={ns} rt={rt} />
    </div>
  )
}

export function ScopeControls({ ns, rt }: { ns: CircuitNs; rt: CircuitRuntime }) {
  const { t } = useCircuitT(ns)
  return (
    <button type="button" className="ws-btn ws-btn-rose" onClick={() => rt.clearScope()}>
      🧹 {t('scope.clear')}
    </button>
  )
}
