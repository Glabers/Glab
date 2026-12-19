import { useCallback } from 'react'
import * as circuit from '../../engines/circuit'
import type { Part } from '../circuit-common/geometry'
import { useCircuitT } from '../circuit-common/i18n'
import { formatTimeShort } from '../circuit-common/plot'
import { PlotCanvas } from '../circuit-common/PlotCanvas'
import type { CircuitRuntime } from '../circuit-common/runtime'
import { useRuntimeVersion } from '../circuit-common/useCircuitRuntime'
import './digital.css'

const MAX_CHANNELS = 8
const COLORS = ['#22d3ee', '#34d399', '#fbbf24', '#a855f7', '#fb7185', '#60a5fa', '#2dd4bf', '#f472b6']

export type DockView = 'analyzer' | 'table'

function tracked(parts: readonly Part[]): Part[] {
  return parts.filter((p) => circuit.LOGIC_ANALYZER_TYPES.has(p.type)).slice(0, MAX_CHANNELS)
}

/** Unlabelled inputs and probes get the truth table's IN1/OUT1 names, numbered over the whole board. */
function channelNames(parts: readonly Part[]): Map<string, string> {
  const names = new Map<string, string>()
  let ins = 0
  let outs = 0
  for (const p of parts) {
    const fallback = p.type === 'logic_in' ? `IN${++ins}` : p.type === 'logic_probe' ? `OUT${++outs}` : p.type.toUpperCase()
    names.set(p.id, p.label || fallback)
  }
  return names
}

function drawAnalyzer(ctx: CanvasRenderingContext2D, w: number, h: number, rt: CircuitRuntime, waiting: string) {
  ctx.fillStyle = '#060a14'
  ctx.fillRect(0, 0, w, h)
  const chans = tracked(rt.parts)
  const names = channelNames(rt.parts)
  const hist = rt.analyzer.toArray()
  if (!chans.length || hist.length < 2) {
    ctx.fillStyle = '#64748b'
    ctx.font = '12px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(waiting, w / 2, h / 2)
    return
  }
  const padB = h >= 170 ? 22 : 8
  const padL = 74
  const rowH = (h - 10 - padB) / chans.length
  const plotW = w - padL - 12
  ctx.strokeStyle = '#141f33'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 0; i <= 8; i++) {
    const x = padL + (plotW * i) / 8
    ctx.moveTo(x, 6)
    ctx.lineTo(x, h - padB)
  }
  ctx.stroke()
  chans.forEach((c, idx) => {
    const yBase = 6 + idx * rowH
    const padY = Math.min(10, Math.max(4, rowH * 0.16))
    const yLo = yBase + rowH - padY
    const yHi = yBase + padY
    ctx.strokeStyle = '#1b273c'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(4, yBase + rowH)
    ctx.lineTo(w - 10, yBase + rowH)
    ctx.stroke()
    const color = COLORS[idx % COLORS.length]
    ctx.fillStyle = color
    ctx.font = `700 ${rowH >= 42 ? 11.5 : 10}px monospace`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText((names.get(c.id) ?? '').slice(0, 9), 8, yBase + rowH / 2)
    ctx.strokeStyle = color
    ctx.lineWidth = rowH >= 42 ? 2.6 : 2
    ctx.beginPath()
    let prev = 0
    hist.forEach((s, si) => {
      const x = padL + (si / Math.max(1, hist.length - 1)) * plotW
      const val = s.channels[c.id] ?? 0
      const y = val ? yHi : yLo
      if (si === 0) ctx.moveTo(x, y)
      else {
        if (val !== prev) ctx.lineTo(x, prev ? yHi : yLo)
        ctx.lineTo(x, y)
      }
      prev = val
    })
    ctx.stroke()
  })
  if (h >= 170) {
    const t0 = hist[0].t
    const t1 = hist[hist.length - 1].t
    ctx.fillStyle = '#64748b'
    ctx.font = '10px monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    for (let i = 0; i <= 4; i++) ctx.fillText(formatTimeShort(t0 + ((t1 - t0) * i) / 4), padL + (plotW * i) / 4, h - padB + 4)
  }
}

function AnalyzerChips({ rt }: { rt: CircuitRuntime }) {
  const { t } = useCircuitT('digital')
  useRuntimeVersion(rt)
  const chans = tracked(rt.parts)
  const names = channelNames(rt.parts)
  return (
    <dl className="circuit-chips" data-testid="analyzer-chips">
      {chans.length === 0 && (
        <div>
          <dt>{t('analyzer.channels')}</dt>
          <dd className="mono">0</dd>
        </div>
      )}
      {chans.map((c) => {
        const r = rt.reading(c.id)
        const hi = circuit.SEQUENTIAL_TYPES.has(c.type) ? (r?.q ?? false) : r ? r.logic : c.type === 'logic_in' && c.logicState
        return (
          <div key={c.id}>
            <dt>{names.get(c.id)}</dt>
            <dd className="mono" style={{ color: hi ? '#34d399' : '#64748b' }}>
              {hi ? t('analyzer.high') : t('analyzer.low')}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

function AnalyzerPanel({ rt }: { rt: CircuitRuntime }) {
  const { t } = useCircuitT('digital')
  const waiting = t('analyzer.waiting')
  const draw = useCallback((ctx: CanvasRenderingContext2D, w: number, h: number) => drawAnalyzer(ctx, w, h, rt, waiting), [rt, waiting])
  return (
    <div className="circuit-plot">
      <PlotCanvas rt={rt} draw={draw} label={t('analyzer.plot')} />
      <AnalyzerChips rt={rt} />
    </div>
  )
}

function TruthTablePanel({ rt }: { rt: CircuitRuntime }) {
  const { t } = useCircuitT('digital')
  useRuntimeVersion(rt)
  const result = rt.table
  if (!result) return <p className="dig-note">{t('truth.empty')}</p>
  if (!result.ok) return <p className="dig-note dig-warn">{result.reason === 'no-inputs' ? t('truth.noInputs') : t('truth.noOutputs')}</p>
  const tt = result.table
  const unsettled = tt.rows.some((r) => !r.settled)
  return (
    <div className="dig-table-wrap">
      {tt.sequential && (
        <p className="dig-note dig-warn" role="alert">
          ⚠ {t('truth.sequential')}
        </p>
      )}
      {unsettled && <p className="dig-note dig-warn">⚠ {t('truth.unsettled')}</p>}
      {tt.ignoredInputs > 0 && <p className="dig-note">{t('truth.ignored', { count: tt.ignoredInputs })}</p>}
      <table className="dig-table mono">
        <thead>
          <tr>
            {tt.inputs.map((s) => (
              <th key={s.id} scope="col">
                {s.label}
              </th>
            ))}
            {tt.outputs.map((s) => (
              <th key={s.id} scope="col" className="dig-out">
                {s.label}
              </th>
            ))}
            {unsettled && <th aria-label={t('truth.unsettledRow')} />}
          </tr>
        </thead>
        <tbody>
          {tt.rows.map((r, i) => (
            <tr key={i}>
              {r.inputs.map((v, k) => (
                <td key={`i${k}`} className={v ? 'dig-hi' : 'dig-lo'}>
                  {v}
                </td>
              ))}
              {r.outputs.map((v, k) => (
                <td key={`o${k}`} className={`dig-out ${v ? 'dig-hi' : 'dig-lo'}`}>
                  {v}
                </td>
              ))}
              {unsettled && <td title={r.settled ? undefined : t('truth.unsettledRow')}>{r.settled ? '' : '⚠'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function LogicDockContent({ rt, view }: { rt: CircuitRuntime; view: DockView }) {
  return view === 'table' ? <TruthTablePanel rt={rt} /> : <AnalyzerPanel rt={rt} />
}

export function LogicDockControls({ rt, view, setView }: { rt: CircuitRuntime; view: DockView; setView: (v: DockView) => void }) {
  const { t } = useCircuitT('digital')
  return (
    <>
      <button type="button" className="ws-btn dig-view-btn" aria-pressed={view === 'analyzer'} onClick={() => setView('analyzer')}>
        {t('analyzer.view')}
      </button>
      <button type="button" className="ws-btn dig-view-btn" aria-pressed={view === 'table'} onClick={() => setView('table')}>
        {t('truth.view')}
      </button>
      <button
        type="button"
        className="ws-btn ws-btn-amber"
        onClick={() => {
          rt.generateTruthTable()
          setView('table')
        }}
      >
        {t('truth.generate')}
      </button>
    </>
  )
}
