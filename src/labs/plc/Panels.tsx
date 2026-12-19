import { useId, useState, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { useTranslation } from 'react-i18next'
import { plc } from '../../engines'
import { useWorkspace } from '../../workspace'
import { applyInstruction, loadPreset } from './actions'
import {
  cellRef,
  editProgram,
  metaOf,
  presetById,
  programOf,
  resolveSelection,
  runtimeStore,
  selectionStore,
  toggleInput,
  ws,
} from './model'

const INST_ICON: Record<plc.ContactType | plc.OutputType, string> = {
  NO: '-| |-',
  NC: '-|/|-',
  P: '-|P|-',
  N: '-|N|-',
  EMPTY: '───',
  COIL: '-( )-',
  NCOIL: '-(/)-',
  SET: '-(S)-',
  RESET: '-(R)-',
  TON: 'TON',
  TOF: 'TOF',
  CTU: 'CTU',
}

interface SidePanelProps {
  side: 'start' | 'end'
  heading: string
  open: boolean
  onClose: () => void
  children: ReactNode
}

/** Same markup and classes as the workspace side panel: below 1080px it floats and shows a close button. */
export function SidePanel({ side, heading, open, onClose, children }: SidePanelProps) {
  const { t } = useTranslation('plc')
  const id = useId()
  return (
    <aside className={`ws-panel ws-panel-${side} plc-panel`} hidden={!open} aria-labelledby={id}>
      <div className="ws-panel-head">
        <h3 id={id}>{heading}</h3>
        <button type="button" className="ws-btn ws-btn-rose ws-panel-close" aria-label={t('close')} onClick={onClose}>
          ✕
        </button>
      </div>
      {children}
    </aside>
  )
}

/** Labels of the current preset in the UI language. */
function useLabels(): Partial<Record<plc.Tag, string>> {
  const { i18n } = useTranslation('plc')
  const presetId = useWorkspace(ws, (s) => metaOf(s.history.present).presetId)
  const preset = presetById(presetId)
  return preset ? plc.presetLabels(preset, i18n.resolvedLanguage === 'en' ? 'en' : 'he') : {}
}

export function PaletteContent() {
  const { t, i18n } = useTranslation('plc')
  const presetId = useWorkspace(ws, (s) => metaOf(s.history.present).presetId)
  const preset = presetById(presetId)
  const lang: plc.Lang = i18n.resolvedLanguage === 'en' ? 'en' : 'he'
  const selectId = useId()

  const instButton = (type: plc.ContactType | plc.OutputType) => (
    <button key={type} type="button" className="ws-btn ws-tool plc-inst" onClick={() => applyInstruction(type)}>
      <span className="mono plc-inst-icon" aria-hidden="true">
        {INST_ICON[type]}
      </span>
      <span>{t(`inst.${type}`)}</span>
    </button>
  )

  return (
    <>
      <section className="ws-section">
        <label className="ws-field" htmlFor={selectId}>
          <h4>{t('presetsHeading')}</h4>
        </label>
        <div className="ws-field">
          <select id={selectId} value={presetId} onChange={(e) => loadPreset(e.currentTarget.value)}>
            {!preset && <option value="">{t('presetNone')}</option>}
            {plc.PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name[lang]}
              </option>
            ))}
          </select>
        </div>
        <div className="ws-theory" data-testid="plc-theory">
          <strong>{preset ? preset.name[lang] : t('theoryDefaultTitle')}</strong>
          <span>{preset ? preset.theory[lang] : t('theoryDefault')}</span>
        </div>
      </section>
      <section className="ws-section">
        <h4>{t('libraryHeading')}</h4>
        <div className="plc-inst-group">{t('contactsGroup')}</div>
        <div className="ws-tool-grid">{plc.CONTACT_TYPES.map(instButton)}</div>
        <div className="plc-inst-group">{t('outputsGroup')}</div>
        <div className="ws-tool-grid">{plc.OUTPUT_TYPES.map(instButton)}</div>
      </section>
    </>
  )
}

/** Number field that commits only parseable values, so typing "0." or clearing the box doesn't fight the store. */
function NumberField({
  label,
  value,
  step,
  min,
  onCommit,
}: {
  label: string
  value: number
  step: number
  min: number
  onCommit: (n: number) => void
}) {
  // Text being typed; null shows the stored value.
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label className="ws-field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        className="mono"
        step={step}
        min={min}
        value={draft ?? String(value)}
        onChange={(e) => {
          const text = e.currentTarget.value
          setDraft(text)
          const n = Number(text)
          if (text.trim() !== '' && Number.isFinite(n) && n > 0) onCommit(n)
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  )
}

export function CellEditor() {
  const { t } = useTranslation('plc')
  const doc = useWorkspace(ws, (s) => s.history.present)
  const program = programOf(doc)
  const sel = resolveSelection(program, useStore(selectionStore))
  const labels = useLabels()
  const rung = program.rungs[sel.rung]
  if (!rung) return <p className="ws-muted">{t('editorEmpty')}</p>

  const ri = sel.rung
  const tagOption = (tag: plc.Tag) => (
    <option key={tag} value={tag}>
      {labels[tag] ? `${tag} — ${labels[tag]}` : tag}
    </option>
  )
  const commentField = (
    <label className="ws-field">
      {t('fieldComment')}
      <input
        type="text"
        dir="auto"
        value={rung.comment}
        onChange={(e) => {
          const text = e.currentTarget.value
          editProgram((p) => plc.setRungComment(p, ri, text), `${rung.id}:comment`)
        }}
      />
    </label>
  )
  const pad = String(ri).padStart(3, '0')

  if (sel.zone === 'out') {
    const o = rung.out
    return (
      <div className="plc-editor">
        <p className="ws-item-title">
          {t('rung', { num: pad })} · {t('cellOutput')}
        </p>
        <label className="ws-field">
          {t('fieldType')}
          <select
            value={o.type}
            onChange={(e) => {
              const type = e.currentTarget.value as plc.OutputType
              editProgram((p) => plc.setOutput(p, ri, { type }))
            }}
          >
            {plc.OUTPUT_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label className="ws-field">
          {t('fieldTag')}
          <select
            className="mono"
            value={o.tag}
            onChange={(e) => {
              const tag = e.currentTarget.value as plc.Tag
              editProgram((p) => plc.setOutput(p, ri, { tag }))
            }}
          >
            {plc.validOutputTags(o.type).map(tagOption)}
          </select>
        </label>
        {(o.type === 'TON' || o.type === 'TOF') && (
          <NumberField
            key={`${rung.id}:pt`}
            label={t('fieldPt')}
            value={o.pt}
            step={0.5}
            min={0.1}
            onCommit={(pt) => editProgram((p) => plc.setOutput(p, ri, { pt }), `${rung.id}:pt`)}
          />
        )}
        {o.type === 'CTU' && (
          <NumberField
            key={`${rung.id}:pv`}
            label={t('fieldPv')}
            value={o.pv}
            step={1}
            min={1}
            onCommit={(pv) => editProgram((p) => plc.setOutput(p, ri, { pv }), `${rung.id}:pv`)}
          />
        )}
        {commentField}
      </div>
    )
  }

  const ref = cellRef(sel)
  const cell = sel.zone === 'branch' ? rung.branches[sel.branch].cells[sel.cell] : rung.cols[sel.col]
  const where =
    sel.zone === 'branch'
      ? rung.branches[sel.branch].cells.length > 1
        ? t('cellBranchN', { num: sel.cell + 1 })
        : t('cellBranch')
      : t('cellContact', { num: sel.col + 1 })
  return (
    <div className="plc-editor">
      <p className="ws-item-title">
        {t('rung', { num: pad })} · {where}
      </p>
      <label className="ws-field">
        {t('fieldType')}
        <select
          value={cell.type}
          onChange={(e) => {
            const type = e.currentTarget.value as plc.ContactType
            editProgram((p) => plc.setCell(p, ri, ref, { type }))
          }}
        >
          {plc.CONTACT_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
      </label>
      {cell.type !== 'EMPTY' && (
        <label className="ws-field">
          {t('fieldTag')}
          <select
            className="mono"
            value={cell.tag}
            onChange={(e) => {
              const tag = e.currentTarget.value as plc.Tag
              editProgram((p) => plc.setCell(p, ri, ref, { tag }))
            }}
          >
            {plc.validContactTags(cell.type).map(tagOption)}
          </select>
        </label>
      )}
      {commentField}
    </div>
  )
}

export function IoContent() {
  const { t } = useTranslation('plc')
  const labels = useLabels()
  const state = useStore(runtimeStore, (s) => s.state)
  const status = plc.statusSnapshot(state)

  return (
    <>
      <section className="ws-section">
        <div className="plc-section-head">
          <h4>{t('inputsHeading')}</h4>
          <span className="plc-hint">{t('inputsHint')}</span>
        </div>
        <div className="plc-io-grid">
          {plc.INPUT_TAGS.map((tag) => {
            const on = state.tags[tag]
            return (
              <button
                key={tag}
                type="button"
                className={`plc-io${on ? ' on' : ''}`}
                aria-pressed={on}
                aria-label={labels[tag] ? `${tag} ${labels[tag]}` : tag}
                onClick={() => toggleInput(tag)}
              >
                <span className="plc-io-text">
                  <b className="mono">{tag}</b> {labels[tag] && <span className="plc-io-label">{labels[tag]}</span>}
                </span>
                <span className={`plc-led${on ? ' on' : ''}`} />
              </button>
            )
          })}
        </div>
      </section>
      <section className="ws-section">
        <h4>{t('outputsHeading')}</h4>
        <ul className="plc-io-grid" aria-label={t('outputsHeading')}>
          {plc.OUTPUT_TAGS.map((tag) => {
            const on = state.tags[tag]
            return (
              <li key={tag} className={`plc-io plc-io-out${on ? ' on' : ''}`} data-testid={`out-${tag}`} data-on={on}>
                <span className="plc-io-text">
                  <b className="mono">{tag}</b> {labels[tag] && <span className="plc-io-label">{labels[tag]}</span>}
                </span>
                <span className={`plc-led${on ? ' out-on' : ''}`} />
              </li>
            )
          })}
        </ul>
      </section>
      <section className="ws-section">
        <h4>{t('statusHeading')}</h4>
        <ul className="plc-status" data-testid="plc-status">
          {status.timers.map((tm) => (
            <li key={tm.tag} className="plc-chip">
              <span className="mono">{tm.tag} (TON/TOF)</span>
              <span className={`mono${tm.q ? ' plc-on' : ''}`}>
                {tm.et.toFixed(1)}s / {tm.pt.toFixed(1)}s {tm.q ? 'ON' : ''}
              </span>
            </li>
          ))}
          {status.counters.map((ct) => (
            <li key={ct.tag} className="plc-chip">
              <span className="mono">{ct.tag} (CTU)</span>
              <span className={`mono${ct.q ? ' plc-on' : ''}`}>
                {ct.cv} / {ct.pv} {ct.q ? 'DONE' : ''}
              </span>
            </li>
          ))}
          {status.memory.map((m) => (
            <li key={m.tag} className="plc-chip">
              <span className="mono">
                {m.tag}
                {labels[m.tag] ? ` ${labels[m.tag]}` : ''}
              </span>
              <span className={`mono${m.on ? ' plc-on' : ''}`}>{m.on ? 'ON' : 'OFF'}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
