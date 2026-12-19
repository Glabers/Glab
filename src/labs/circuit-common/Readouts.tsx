import { circuit } from '../../engines'
import { formatEng, useUi } from '../../workspace'
import type { Part } from './geometry'
import { useCircuitT, type CircuitNs } from './i18n'
import type { CircuitRuntime } from './runtime'
import { useRuntimeVersion } from './useCircuitRuntime'

const fmt = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '0.00')

/** Live values of the part under the pointer; re-renders with the runtime, not only on board edits. */
export function HoverCard({ ns, rt, item, mode }: { ns: CircuitNs; rt: CircuitRuntime; item: Part; mode: 'analog' | 'digital' }) {
  const { t } = useCircuitT(ns)
  const electron = useUi((s) => s.electronFlow)
  useRuntimeVersion(rt)
  const r = rt.reading(item.id)
  const rows: [string, string, string?][] = [[t('hover.part'), t(`parts.${item.type}`)]]
  if (mode === 'analog') {
    const [v1, v2] = rt.endVoltages(item)
    const i = r?.i ?? 0
    rows.push([t('hover.voltages'), `${fmt(v1)}V / ${fmt(v2)}V`])
    const shown = Math.abs(i) < circuit.FLOW_MIN_I ? '0A' : `${formatEng(i, 'A')}${electron ? ` ${t('hover.electron')}` : ''}`
    rows.push([t('hover.current'), shown, 'circuit-amber'])
  } else if (item.type === 'bcd7seg') {
    const d = r?.digit ?? 0
    rows.push([t('hover.shown'), `${d.toString(16).toUpperCase()} (${d})`])
  } else {
    let hi: boolean
    if (item.type === 'wire') {
      const [v1, v2] = rt.endVoltages(item)
      hi = v1 >= circuit.LOGIC_MID_V || v2 >= circuit.LOGIC_MID_V
    } else if (circuit.SEQUENTIAL_TYPES.has(item.type)) hi = r?.q ?? false
    else hi = r ? r.logic : item.type === 'logic_in' && item.logicState
    rows.push([t('hover.level'), hi ? t('hover.high') : t('hover.low'), hi ? 'circuit-high' : undefined])
  }
  return (
    <dl className="circuit-hud">
      {rows.map(([k, v, cls]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd className={`mono ${cls ?? ''}`}>
            <bdi>{v}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Colour legend, plus warnings about the circuit (duplicate ids, no solution, no convergence). */
export function CircuitLegend({ ns, rt, text }: { ns: CircuitNs; rt: CircuitRuntime; text: string }) {
  const { t } = useCircuitT(ns)
  useRuntimeVersion(rt)
  const w = rt.warnings()
  const warnings: string[] = []
  if (w.duplicateIds.length) warnings.push(t('warn.duplicate', { ids: w.duplicateIds.join(', ') }))
  if (w.singular) warnings.push(t('warn.singular'))
  else if (w.nonConverged) warnings.push(t('warn.nonConverged'))
  return (
    <>
      <span>{text}</span>
      {warnings.map((m) => (
        <span key={m} className="circuit-warn" role="alert">
          ⚠ {m}
        </span>
      ))}
    </>
  )
}
