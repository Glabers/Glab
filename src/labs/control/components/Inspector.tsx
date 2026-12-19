import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { control } from '../../../engines'
import { useWorkspace, type WorkspaceApi } from '../../../workspace'
import { fmt } from '../adapter'
import { resultFor } from '../analysis'
import { commitItems } from '../edit'
import { useLab } from '../labState'
import { blockLabel, isBlock, SOURCE_WAVES, toggleSumInputs, type BlockItem, type ControlItem } from '../model'

type Ws = WorkspaceApi<ControlItem>
type FieldKey = 'amp' | 'tStart' | 'freq' | 'dur' | 'k' | 'kp' | 'ki' | 'kd' | 'N' | 'tz' | 'tp' | 'tau' | 'wn' | 'zeta' | 'td' | 'satMin' | 'satMax' | 'dead'
/** [parameter, label key under fields., input step, lowest value the engine uses as given] */
type Field = readonly [FieldKey, string, number, number?]

const FIELDS: Partial<Record<control.BlockType, readonly Field[]>> = {
  step: [['amp', 'amp', 0.1], ['tStart', 'tStart', 0.1], ['freq', 'freq', 0.1]],
  disturb: [['amp', 'distAmp', 0.1], ['tStart', 'tStart', 0.2], ['dur', 'dur', 0.1]],
  gain: [['k', 'k', 0.1]],
  integrator: [['k', 'k', 0.1]],
  pid: [['kp', 'kp', 0.1], ['ki', 'ki', 0.1], ['kd', 'kd', 0.05], ['N', 'N', 1, 1]],
  leadlag: [['k', 'k', 0.1], ['tz', 'tz', 0.05], ['tp', 'tp', 0.05, 0.001]],
  firstorder: [['k', 'k', 0.1], ['tau', 'tau', 0.1, 0.001]],
  secondorder: [['k', 'k', 0.1], ['wn', 'wn', 0.1, 0.05], ['zeta', 'zeta', 0.05]],
  deriv: [['k', 'k', 0.1], ['tau', 'derivTau', 0.05, 0.01]],
  sensor: [['k', 'sensorK', 0.1], ['tau', 'tau', 0.05]],
  delay: [['td', 'td', 0.05, 0]],
  sat: [['satMin', 'satMin', 0.1], ['satMax', 'satMax', 0.1]],
  relay: [['amp', 'amp', 0.1], ['dead', 'dead', 0.01]],
}

interface NumberFieldProps {
  label: string
  value: number
  step: number
  min?: number
  onCommit: (v: number) => void
}

/** Keeps the typed text while it isn't a number yet ("", "-", "1."), and follows outside changes (undo, sliders). */
function NumberField({ label, value: raw, step, min, onCommit }: NumberFieldProps) {
  const value = min === undefined ? raw : Math.max(min, raw)
  const [text, setText] = useState(() => fmt(value))
  const [shown, setShown] = useState(value)
  if (shown !== value) {
    setShown(value)
    if (parseFloat(text) !== value) setText(fmt(value))
  }
  return (
    <label className="ws-field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        dir="ltr"
        step={step}
        min={min}
        value={text}
        onBlur={() => setText(fmt(value))}
        onChange={(e) => {
          const s = e.currentTarget.value
          setText(s)
          const n = parseFloat(s)
          if (Number.isFinite(n)) {
            const v = min === undefined ? n : Math.max(min, n)
            setShown(v)
            onCommit(v)
          }
        }}
      />
    </label>
  )
}

function TextField({ label, value, dir, onChange }: { label: string; value: string; dir?: 'ltr'; onChange: (v: string) => void }) {
  return (
    <label className="ws-field">
      <span>{label}</span>
      <input type="text" dir={dir} value={value} onChange={(e) => onChange(e.currentTarget.value)} />
    </label>
  )
}

function useIssues(ws: Ws, blockId: string) {
  const doc = useWorkspace(ws, (s) => s.history.present)
  const r = resultFor(doc)
  const seen = new Set<string>()
  return [...r.analysis.issues, ...r.sim.issues].filter((i) => {
    if (i.blockId !== blockId || seen.has(i.code)) return false
    seen.add(i.code)
    return true
  })
}

function BlockFields({ item, ws }: { item: BlockItem; ws: Ws }) {
  const { t } = useTranslation('control')
  const issues = useIssues(ws, item.id)
  const y = useLab((s) => s.signals[item.id])
  const set = (key: string, value: unknown) =>
    ws.updateItem(item.id, (it) => ({ ...it, [key]: value }) as ControlItem, { coalesceKey: `${item.id}:${key}` })
  const params = item as unknown as Record<string, number>

  return (
    <>
      <h4 className="ctl-insp-title">
        {t(`blocks.${item.type}`)} <span className="mono ctl-insp-id">{item.id}</span>
      </h4>
      <TextField label={t('fields.label')} value={item.label ?? ''} onChange={(v) => set('label', v)} />
      {item.type === 'step' && (
        <label className="ws-field">
          <span>{t('fields.wave')}</span>
          <select value={item.wave} onChange={(e) => set('wave', e.currentTarget.value)}>
            {SOURCE_WAVES.map((w) => (
              <option key={w} value={w}>
                {t(`waves.${w}`)}
              </option>
            ))}
          </select>
        </label>
      )}
      {FIELDS[item.type]?.map(([key, label, step, min]) => (
        <NumberField key={key} label={t(`fields.${label}` as 'fields.k')} value={params[key]} step={step} min={min} onCommit={(v) => set(key, v)} />
      ))}
      {item.type === 'tf' && (
        <>
          <TextField label={t('fields.numStr')} dir="ltr" value={item.numStr} onChange={(v) => set('numStr', v)} />
          <TextField label={t('fields.denStr')} dir="ltr" value={item.denStr} onChange={(v) => set('denStr', v)} />
          <p className="ws-muted ctl-hint">{t('fields.coeffHint')}</p>
        </>
      )}
      {item.type === 'sum' && <SumFields item={item} ws={ws} />}
      {item.type === 'scope' && (
        <p className="ctl-readout" dir="ltr">
          y = <bdi className="mono">{(y ?? 0).toFixed(3)}</bdi>
        </p>
      )}
      {item.type !== 'sum' && <p className="ws-muted ctl-hint">{t('flipHint')}</p>}
      {issues.length > 0 && (
        <ul className="ctl-notices" role="alert">
          {issues.map((i) => (
            <li key={i.code} className="is-warn">
              {t(`notices.${i.code}`, { block: blockLabel(item) })}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function SumFields({ item, ws }: { item: Extract<BlockItem, { type: 'sum' }>; ws: Ws }) {
  const { t } = useTranslation('control')
  const signs = item.signs?.length ? item.signs : [1, -1]
  return (
    <div className="ctl-sum">
      {signs.map((s, i) => (
        <button
          key={i}
          type="button"
          className="ws-btn"
          onClick={() =>
            ws.updateItem(item.id, (it) => (it.type === 'sum' ? { ...it, signs: signs.map((v, j) => (j === i ? -v : v)) } : it))
          }
        >
          {t('sum.toggleSign', { n: i + 1, sign: s < 0 ? '−' : '+' })}
        </button>
      ))}
      <button type="button" className="ws-btn" onClick={() => commitItems(ws, toggleSumInputs(ws.doc().items, item.id))}>
        {t('sum.inputs', { count: signs.length })}
      </button>
    </div>
  )
}

function ConnFields({ item, ws }: { item: Extract<ControlItem, { type: 'conn' }>; ws: Ws }) {
  const { t } = useTranslation('control')
  const { byId } = ws.index()
  const from = byId.get(item.from)
  const to = byId.get(item.to)
  const name = (it: ControlItem | undefined) => (it && isBlock(it) ? blockLabel(it) : '?')
  return (
    <>
      <h4 className="ctl-insp-title">{t('conn.title')}</h4>
      <p>{t('conn.from', { from: name(from), to: name(to), port: item.toPort + 1 })}</p>
      <p className="ws-muted ctl-hint">{t('conn.hint')}</p>
    </>
  )
}

export function Inspector({ item, ws }: { item: ControlItem; ws: Ws }) {
  return isBlock(item) ? <BlockFields item={item} ws={ws} /> : <ConnFields item={item} ws={ws} />
}
