import { useState } from 'react'
import * as circuit from '../../engines/circuit'
import type { WorkspaceApi } from '../../workspace'
import { activatePart, type Part } from './geometry'
import { useCircuitT, type CircuitNs, type CircuitT } from './i18n'
import type { CircuitRuntime } from './runtime'

type NumKey = 'resistance' | 'capacitance' | 'inductance' | 'voltage' | 'amplitude' | 'frequency' | 'currentSrc' | 'vz' | 'beta' | 'vth' | 'kp' | 'vrail'

interface NumSpec {
  key: NumKey
  label: string
  step: number
}

/** Number fields per part type, with the prototype's step sizes. */
function numFields(type: circuit.PartType): NumSpec[] {
  const f = (key: NumKey, step: number, label: string = key): NumSpec => ({ key, step, label })
  switch (type) {
    case 'resistor':
    case 'lamp':
    case 'pot':
      return [f('resistance', 10)]
    case 'capacitor':
      return [f('capacitance', 1e-6)]
    case 'inductor':
      return [f('inductance', 1e-3)]
    case 'vsource':
      return [f('voltage', 0.5)]
    case 'acsource':
      return [f('amplitude', 0.5), f('frequency', 1)]
    case 'isource':
      return [f('currentSrc', 0.001)]
    case 'zener':
      return [f('vz', 0.1)]
    case 'npn':
    case 'pnp':
      return [f('beta', 5)]
    case 'nmos':
    case 'pmos':
      return [f('vth', 0.1), f('kp', 0.01)]
    case 'opamp':
      return [f('vrail', 1)]
    case 'clock':
      return [f('frequency', 0.2, 'clockFrequency')]
    default:
      return []
  }
}

/** Keeps what the user is typing ("0.", "1e-") until it parses, and follows outside changes (undo). */
function NumberField({ label, value, step, onChange }: { label: string; value: number; step: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value))
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    if (Number(text) !== value) setText(String(value))
  }
  return (
    <label className="ws-field">
      <span>{label}</span>
      <input
        type="number"
        className="mono"
        step={step}
        value={text}
        onChange={(e) => {
          const s = e.currentTarget.value
          setText(s)
          const v = Number(s)
          if (s.trim() !== '' && Number.isFinite(v)) onChange(v)
        }}
      />
    </label>
  )
}

interface Props {
  ns: CircuitNs
  item: Part
  ws: WorkspaceApi<Part>
  /** Analog only: the scope button. */
  rt?: CircuitRuntime
}

export function CircuitInspector({ ns, item, ws, rt }: Props) {
  const { t } = useCircuitT(ns)
  const edit = (field: string, fn: (p: Part) => Part) => ws.updateItem(item.id, fn, { coalesceKey: `${item.id}:${field}` })
  const toggle = () => ws.updateItem(item.id, (p) => activatePart(p) ?? p)

  return (
    <>
      <p className="ws-item-title">{t(`parts.${item.type}`)}</p>
      {numFields(item.type).map((f) => (
        <NumberField
          key={f.key}
          label={t(`fields.${f.label}`)}
          value={item[f.key]}
          step={f.step}
          onChange={(v) => edit(f.key, (p) => ({ ...p, [f.key]: v }))}
        />
      ))}
      {item.type === 'pot' && (
        <label className="ws-field">
          <span>
            {t('fields.potPosition')} <bdi className="mono">{Math.round(item.potPosition * 100)}%</bdi>
          </span>
          <input
            type="range"
            min={0.02}
            max={0.98}
            step={0.02}
            value={item.potPosition}
            onChange={(e) => {
              const v = e.currentTarget.valueAsNumber
              if (Number.isFinite(v)) edit('potPosition', (p) => ({ ...p, potPosition: v }))
            }}
          />
        </label>
      )}
      {item.type === 'led' && (
        <label className="ws-field">
          <span>{t('fields.ledColor')}</span>
          <select
            value={item.ledColor}
            onChange={(e) => {
              const v = e.currentTarget.value as circuit.LedColor
              edit('ledColor', (p) => ({ ...p, ledColor: v }))
            }}
          >
            {circuit.LED_COLORS.map((c) => (
              <option key={c} value={c}>
                {t(`ledColors.${c}`)}
              </option>
            ))}
          </select>
        </label>
      )}
      {(item.type === 'logic_in' || item.type === 'logic_probe' || item.type === 'clock') && (
        <label className="ws-field">
          <span>{t('fields.label')}</span>
          <input
            type="text"
            value={item.label}
            onChange={(e) => {
              const v = e.currentTarget.value
              edit('label', (p) => ({ ...p, label: v }))
            }}
          />
        </label>
      )}
      <ToggleButton item={item} t={t} onToggle={toggle} />
      {rt && item.type !== 'wire' && item.type !== 'ground' && (
        <button type="button" className="ws-btn ws-btn-emerald circuit-wide" onClick={() => rt.probe(item.id)}>
          📈 {t('actions.probe')}
        </button>
      )}
    </>
  )
}

function ToggleButton({ item, t, onToggle }: { item: Part; t: CircuitT; onToggle: () => void }) {
  let label: string | null = null
  let tone = 'ws-btn-amber'
  if (item.type === 'switch') label = item.closed ? t('actions.openSwitch') : t('actions.closeSwitch')
  else if (item.type === 'spdt') label = t('actions.toggleSpdt')
  else if (item.type === 'logic_in') {
    label = t('actions.setLogic', { value: item.logicState ? 0 : 1 })
    tone = 'ws-btn-cyan'
  }
  if (!label) return null
  return (
    <>
      <button type="button" className={`ws-btn ${tone} circuit-wide`} onClick={onToggle}>
        {label}
      </button>
      <p className="ws-muted">{t('hint.clickToToggle')}</p>
    </>
  )
}
