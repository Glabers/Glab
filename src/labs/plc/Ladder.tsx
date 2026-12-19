import { useStore } from 'zustand'
import { useTranslation } from 'react-i18next'
import * as plc from '../../engines/plc'
import { useWorkspace } from '../../workspace'
import { programOf, resolveSelection, runtimeStore, select, selectionStore, ws, type Selection } from './model'

const MAIN_ROW_PX = 52
const BRANCH_ROW_PX = 48

const CONTACT_GLYPH: Record<plc.ContactType, string> = { NO: '─| |─', NC: '─|/|─', P: '─|P|─', N: '─|N|─', EMPTY: '' }
const OUTPUT_GLYPH: Record<plc.OutputType, string> = {
  COIL: '-( )-',
  NCOIL: '-(/)-',
  SET: '-(S)-',
  RESET: '-(R)-',
  TON: '[ TON ]',
  TOF: '[ TOF ]',
  CTU: '[ CTU ]',
}

const pad3 = (n: number) => String(n).padStart(3, '0')
const live = (on: boolean) => (on ? ' live' : '')

interface CellProps {
  cell: plc.Contact
  liveIn: boolean
  liveOut: boolean
  selected: boolean
  label: string
  onSelect: () => void
}

function ContactCell({ cell, liveIn, liveOut, selected, label, onSelect }: CellProps) {
  const isWire = cell.type === 'EMPTY'
  return (
    <button
      type="button"
      className={`plc-cell${selected ? ' selected' : ''}`}
      aria-pressed={selected}
      aria-label={label}
      data-live={isWire ? liveIn : liveOut}
      onClick={onSelect}
    >
      <span className={`plc-wire plc-wire-l${live(liveIn)}`} />
      <span className={`plc-wire plc-wire-r${live(liveOut)}`} />
      {!isWire && (
        <span className={`plc-sym${live(liveOut)}`}>
          <span className="plc-sym-tag">{cell.tag}</span>
          <span className="plc-sym-glyph">{CONTACT_GLYPH[cell.type]}</span>
        </span>
      )}
    </button>
  )
}

/** Live ladder: rungs of 4 contacts + output, OR branches below, power flow from the last scan. */
export function Ladder() {
  const { t, i18n } = useTranslation('plc')
  const doc = useWorkspace(ws, (s) => s.history.present)
  const program = programOf(doc)
  const sel = resolveSelection(program, useStore(selectionStore))
  const rt = useStore(runtimeStore)
  // Colouring belongs to the program it was scanned for; after an edit while stopped it waits for the next scan.
  const power = rt.poweredRungs === program.rungs ? rt.power : []

  const contactLabel = (cell: plc.Contact) => (cell.type === 'EMPTY' ? t('wire') : `${cell.type} ${cell.tag}`)

  return (
    <div className="plc-ladder-scroll" dir="ltr">
      <ol className="plc-rungs" aria-label={t('ladderLabel')}>
        {program.rungs.map((r, ri) => {
          const p = power[ri]
          const rungName = t('rung', { num: pad3(ri) })
          const isSel = (zone: Selection['zone']) => sel.rung === ri && sel.zone === zone
          return (
            <li key={r.id} className="plc-rung">
              <div className="plc-rung-head" dir={i18n.dir()}>
                <span className="plc-rung-num">RUNG {pad3(ri)}</span>
                <span className="plc-rung-comment">
                  {r.comment}
                </span>
              </div>
              <div className="plc-rung-grid" style={{ gridTemplateRows: `${MAIN_ROW_PX}px repeat(${r.branches.length}, ${BRANCH_ROW_PX}px)` }}>
                {r.cols.map((c, ci) => (
                  <div key={ci} className="plc-slot" style={{ gridColumn: ci + 1, gridRow: 1 }}>
                    <ContactCell
                      cell={c}
                      liveIn={!!p?.colIn[ci]}
                      liveOut={!!p?.colOut[ci]}
                      selected={isSel('col') && sel.col === ci}
                      label={`${rungName}, ${t('cellContact', { num: ci + 1 })}: ${contactLabel(c)}`}
                      onSelect={() => select({ rung: ri, zone: 'col', col: ci })}
                    />
                  </div>
                ))}
                <OutputCell
                  rung={r}
                  powered={!!p?.out}
                  state={rt.state}
                  selected={isSel('out')}
                  label={`${rungName}, ${t('cellOutput')}: ${r.out.type} ${r.out.tag}`}
                  onSelect={() => select({ rung: ri, zone: 'out' })}
                />
                {r.branches.map((br, bi) => {
                  const bp = p?.branches[bi]
                  return (
                    <div
                      key={bi}
                      className="plc-branch"
                      style={{ gridColumn: `${br.fromCol + 1} / ${br.toCol + 2}`, gridRow: bi + 2 }}
                    >
                      <span
                        className={`plc-drop plc-drop-l${live(!!bp?.in)}`}
                        style={{ insetBlockStart: -(MAIN_ROW_PX / 2 + bi * BRANCH_ROW_PX) }}
                      />
                      <span
                        className={`plc-drop plc-drop-r${live(!!bp?.out)}`}
                        style={{ insetBlockStart: -(MAIN_ROW_PX / 2 + bi * BRANCH_ROW_PX) }}
                      />
                      {br.cells.map((c, k) => (
                        <ContactCell
                          key={k}
                          cell={c}
                          liveIn={k === 0 ? !!bp?.in : !!bp?.cells[k - 1]}
                          liveOut={!!bp?.cells[k]}
                          selected={isSel('branch') && sel.branch === bi && sel.cell === k}
                          label={`${rungName}, ${br.cells.length > 1 ? t('cellBranchN', { num: k + 1 }) : t('cellBranch')}: ${contactLabel(c)}`}
                          onSelect={() => select({ rung: ri, zone: 'branch', branch: bi, cell: k })}
                        />
                      ))}
                    </div>
                  )
                })}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

interface OutputProps {
  rung: plc.Rung
  powered: boolean
  state: plc.PlcState
  selected: boolean
  label: string
  onSelect: () => void
}

function OutputCell({ rung, powered, state, selected, label, onSelect }: OutputProps) {
  const o = rung.out
  let value = ''
  if ((o.type === 'TON' || o.type === 'TOF') && plc.isTimerTag(o.tag)) {
    value = `${state.timers[o.tag].et.toFixed(1)}s / ${o.pt.toFixed(1)}s`
  } else if (o.type === 'CTU' && plc.isCounterTag(o.tag)) {
    value = `${state.counters[o.tag].cv} / ${o.pv}`
  }
  const on = powered || state.tags[o.tag]
  return (
    <div className="plc-slot plc-slot-out" style={{ gridColumn: 5, gridRow: 1 }}>
      <button
        type="button"
        className={`plc-cell${selected ? ' selected' : ''}`}
        aria-pressed={selected}
        aria-label={label}
        data-live={on}
        onClick={onSelect}
      >
        <span className={`plc-wire plc-wire-full${live(powered)}`} />
        <span className={`plc-sym plc-sym-out${live(on)}`}>
          <span className="plc-sym-tag">{o.tag}</span>
          <span className="plc-sym-glyph">{OUTPUT_GLYPH[o.type]}</span>
          {value && <span className="plc-sym-value">{value}</span>}
        </span>
      </button>
    </div>
  )
}
