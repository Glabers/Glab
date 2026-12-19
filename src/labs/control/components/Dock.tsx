import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import * as control from '../../../engines/control'
import { useWorkspace, type WorkspaceApi } from '../../../workspace'
import { fmt } from '../adapter'
import { resultFor, type LabResult } from '../analysis'
import { labStore, useLab, type PlotView } from '../labState'
import { liveSim } from '../live'
import { blockLabel, isBlock, type BlockItem, type ControlItem } from '../model'
import { noticesFor } from '../notices'
import { drawBode, drawPoleZero, drawTimePlot, type TimeSeries } from '../plots'

type Ws = WorkspaceApi<ControlItem>
const MAX_DPR = 2
const PLOTS: readonly PlotView[] = ['time', 'pz', 'bode']
const PLOT_ICON: Record<PlotView, string> = { time: '📈', pz: '✕○', bode: '〰' }

export function PlotTabs() {
  const { t } = useTranslation('control')
  const plot = useLab((s) => s.plot)
  return (
    <div className="ws-row" role="group" aria-label={t('dock.plots')}>
      {PLOTS.map((p) => (
        <button key={p} type="button" className="ws-btn" aria-pressed={plot === p} onClick={() => labStore.setState({ plot: p })}>
          <span aria-hidden="true">{PLOT_ICON[p]}</span>
          <span className="ctl-tab-label">{t(`dock.${p}`)}</span>
        </button>
      ))}
    </div>
  )
}

const num3 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(3))

function Fraction({ tf }: { tf: control.Rational }) {
  return (
    <span className="ctl-frac" dir="ltr">
      <span className="ctl-frac-num">{control.polyToString(tf.num)}</span>
      <span className="ctl-frac-den">{control.polyToString(tf.den)}</span>
    </span>
  )
}

const STABILITY_COLOR: Record<control.Stability, string> = { stable: '#34d399', marginal: '#fbbf24', unstable: '#fb7185' }

function MetricsStrip({ r, byId }: { r: LabResult; byId: ReadonlyMap<string, ControlItem> }) {
  const { t } = useTranslation('control')
  const a = r.analysis
  const m = r.sim.metrics
  const ref = r.diagram.blocks.find((b) => b.type === 'step')
  const notices = noticesFor(r, byId, t as unknown as Parameters<typeof noticesFor>[2])
  const breakAt = a.breakBlockId ? byId.get(a.breakBlockId) : undefined

  return (
    <aside className="ctl-metrics">
      <p className="ctl-verdict" data-testid="stability" style={a.stability ? { color: STABILITY_COLOR[a.stability] } : undefined}>
        {a.stability ? t(`stability.${a.stability}`) : t('stability.unknown')}
      </p>
      <h4>{t('metrics.heading')}</h4>
      {m ? (
        <div className="ctl-chips" data-testid="metrics">
          <div className="ctl-chip">
            <span>{t('metrics.yss')}</span>
            <bdi style={{ color: '#22d3ee' }}>{num3(m.yss)}</bdi>
          </div>
          <div className="ctl-chip">
            <span>{t('metrics.ess')}</span>
            <bdi style={{ color: '#f59e0b' }}>{num3(m.ess)}</bdi>
          </div>
          <div className="ctl-chip">
            <span>{t('metrics.os')}</span>
            <bdi style={{ color: '#fb7185' }}>{`${m.overshootPct.toFixed(1)}%`}</bdi>
          </div>
          <div className="ctl-chip">
            <span>{t('metrics.trts')}</span>
            <bdi>{`${num3(m.riseTime)}s / ${num3(m.settlingTime)}s`}</bdi>
          </div>
        </div>
      ) : (
        <p className="ws-muted ctl-hint">{ref && ref.type === 'step' && ref.wave !== 'step' && r.sim.ok ? t('metrics.notStep') : t('metrics.none')}</p>
      )}
      <div className="ctl-tf" data-testid="tf-closed">
        <b className="ctl-tf-closed">{t('tf.closed')}</b>
        {a.closedLoop ? <Fraction tf={a.closedLoop} /> : <span>{t('tf.none')}</span>}
      </div>
      <div className="ctl-tf" data-testid="tf-open">
        <b className="ctl-tf-open">{t('tf.open')}</b>
        {a.openLoop ? (
          <>
            <Fraction tf={a.openLoop} />
            {breakAt && isBlock(breakAt) && <small className="ws-muted">{t('tf.openAt', { block: blockLabel(breakAt) })}</small>}
          </>
        ) : (
          <span className="ws-muted">{a.closedLoop ? t('tf.noLoop') : t('tf.none')}</span>
        )}
      </div>
      {notices.length > 0 && (
        <>
          <h4>{t('notices.heading')}</h4>
          <ul className="ctl-notices" data-testid="notices">
            {notices.map((n) => (
              <li key={n.key} className={`is-${n.tone}`}>
                {n.text}
              </li>
            ))}
          </ul>
        </>
      )}
    </aside>
  )
}

/** Canvas that fills its box at device resolution and redraws through `draw` when the box or `draw` changes. */
function PlotCanvas({ draw, label, liveRedraw }: { draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; label: string; liveRedraw: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawRef = useRef(draw)
  const size = useRef({ w: 0, h: 0, dpr: 1 })
  const paintRef = useRef<() => void>(() => {})

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const ctx = canvas.getContext('2d')
    let raf = 0
    const paint = () => {
      raf = 0
      const { w, h, dpr } = size.current
      if (!ctx || w <= 0 || h <= 0) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawRef.current(ctx, w, h)
    }
    // Coalesce several requests in one frame (live samples and React updates).
    paintRef.current = () => {
      if (!raf) raf = requestAnimationFrame(paint)
    }
    const resize = () => {
      const w = wrap.clientWidth
      const h = wrap.clientHeight
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      size.current = { w, h, dpr }
      canvas.width = Math.max(1, Math.round(w * dpr))
      canvas.height = Math.max(1, Math.round(h * dpr))
      paint()
    }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    ro?.observe(wrap)
    resize()
    // A resolution query matches only the current ratio, so re-arm it after each change (zoom, moving screens).
    let dprQuery: MediaQueryList | null = null
    const onDprChange = () => {
      resize()
      watchDpr()
    }
    function watchDpr() {
      dprQuery?.removeEventListener('change', onDprChange)
      dprQuery = typeof window.matchMedia === 'function' ? window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`) : null
      dprQuery?.addEventListener('change', onDprChange)
    }
    watchDpr()
    return () => {
      dprQuery?.removeEventListener('change', onDprChange)
      ro?.disconnect()
      if (raf) cancelAnimationFrame(raf)
      paintRef.current = () => {}
    }
  }, [])

  useEffect(() => {
    drawRef.current = draw
    paintRef.current()
  }, [draw])

  useEffect(() => {
    if (!liveRedraw) return
    return labStore.subscribe((s, prev) => {
      if (s.signals !== prev.signals) paintRef.current()
    })
  }, [liveRedraw])

  return (
    <div ref={wrapRef} className="ctl-plot">
      <canvas ref={canvasRef} role="img" aria-label={label} />
    </div>
  )
}

function offlineSeries(r: LabResult): TimeSeries | null {
  const hasRef = r.diagram.blocks.some((b) => b.type === 'step')
  const hasScope = r.diagram.blocks.some((b) => b.type === 'scope')
  return r.sim.ok && hasRef && hasScope && r.sim.t.length > 1 ? r.sim : null
}

function PlotArea({ r }: { r: LabResult }) {
  const { t } = useTranslation('control')
  const plot = useLab((s) => s.plot)
  const live = useLab((s) => s.live)
  const a = r.analysis
  let draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
  if (plot === 'time') {
    const series = offlineSeries(r)
    const empty = t('plotEmpty.time')
    draw = (ctx, w, h) => {
      const sim = liveSim()
      drawTimePlot(ctx, w, h, live && sim?.ok ? sim.history() : series, empty)
    }
  } else if (plot === 'pz') {
    const labels = {
      empty: t('plotEmpty.pz'),
      verdict: a.stability ? t(`stability.${a.stability}`) : '',
      verdictColor: a.stability ? STABILITY_COLOR[a.stability] : '#94a3b8',
      counts: t('stability.counts', { poles: a.poles.length, zeros: a.zeros.length }),
    }
    draw = (ctx, w, h) => drawPoleZero(ctx, w, h, a, labels)
  } else {
    const labels = { empty: t('bode.empty'), magnitude: t(a.bode?.of === 'open' ? 'bode.open' : 'bode.closed'), phase: t('bode.phase') }
    draw = (ctx, w, h) => drawBode(ctx, w, h, a.bode, labels)
  }
  return <PlotCanvas draw={draw} label={t(`dock.${plot}`)} liveRedraw={live && plot === 'time'} />
}

interface SliderDef {
  key: 'kp' | 'ki' | 'kd' | 'k'
  label: string
  min: number
  max: number
  step: number
}

const PID_SLIDERS: readonly SliderDef[] = [
  { key: 'kp', label: 'Kp', min: 0, max: 10, step: 0.05 },
  { key: 'ki', label: 'Ki', min: 0, max: 10, step: 0.05 },
  { key: 'kd', label: 'Kd', min: 0, max: 3, step: 0.05 },
]
const GAIN_SLIDERS: readonly SliderDef[] = [{ key: 'k', label: 'K', min: 0.1, max: 10, step: 0.1 }]

/** A slider drag is one undo step: the board is edited as a transient while the pointer is down. */
function TuneSlider({ ws, block, def }: { ws: Ws; block: BlockItem; def: SliderDef }) {
  const dragging = useRef(false)
  const value = (block as unknown as Record<string, number>)[def.key]
  const end = useCallback(() => {
    if (!dragging.current) return
    dragging.current = false
    ws.endTransient(true)
  }, [ws])
  useEffect(() => {
    // The pointer may be released outside the slider.
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      end()
    }
  }, [end])
  const set = (v: number) => {
    if (dragging.current) {
      const items = ws.doc().items.map((it) => (it.id === block.id ? ({ ...it, [def.key]: v } as ControlItem) : it))
      ws.setTransient({ items })
    } else {
      ws.updateItem(block.id, (it) => ({ ...it, [def.key]: v }) as ControlItem, { coalesceKey: `${block.id}:${def.key}` })
    }
  }
  return (
    <label className="ws-field ctl-slider">
      <span>
        <span>{def.label}</span>
        <bdi className="mono">{fmt(value)}</bdi>
      </span>
      <input
        type="range"
        min={def.min}
        max={def.max}
        step={def.step}
        value={Number.isFinite(value) ? value : 0}
        aria-label={def.label}
        onPointerDown={() => {
          if (dragging.current || ws.busy()) return
          ws.beginTransient()
          dragging.current = true
        }}
        onChange={(e) => set(parseFloat(e.currentTarget.value))}
        onBlur={end}
      />
    </label>
  )
}

function TunerStrip({ ws, items }: { ws: Ws; items: readonly ControlItem[] }) {
  const { t } = useTranslation('control')
  const pid = items.find((it) => it.type === 'pid') as BlockItem | undefined
  const gain = pid ? undefined : (items.find((it) => it.type === 'gain') as BlockItem | undefined)
  const block = pid ?? gain
  let body: ReactNode
  if (!block) body = <p className="ws-muted ctl-hint">{t('tuner.empty')}</p>
  else
    body = (
      <>
        <h4 className={pid ? 'ctl-tuner-pid' : 'ctl-tuner-gain'}>{pid ? t('tuner.pid') : t('tuner.gain')}</h4>
        <small className="ws-muted">{t('tuner.of', { block: blockLabel(block) })}</small>
        {(pid ? PID_SLIDERS : GAIN_SLIDERS).map((d) => (
          <TuneSlider key={`${block.id}:${d.key}`} ws={ws} block={block} def={d} />
        ))}
      </>
    )
  return <aside className="ctl-tuner">{body}</aside>
}

export function DockContent({ ws }: { ws: Ws }) {
  const doc = useWorkspace(ws, (s) => s.history.present)
  const r = resultFor(doc)
  const { byId } = ws.index(doc)
  return (
    <div className="ctl-dock">
      <MetricsStrip r={r} byId={byId} />
      <PlotArea r={r} />
      <TunerStrip ws={ws} items={doc.items} />
    </div>
  )
}
