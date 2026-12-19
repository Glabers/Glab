import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes } from 'react'
import { useStore } from 'zustand'
import { useTranslation } from 'react-i18next'
import { showToast, ui, useUi, useWorkspace } from '../../workspace'
// The workspace stylesheet is reused for the toolbar, panels, toasts and dialog look.
import '../../workspace/workspace.css'
import { addRung, clearAll, deleteRung, loadProgramText, saveProgram, toggleBranch } from './actions'
import { IlDialog } from './IlDialog'
import { Ladder } from './Ladder'
import { PlantDock } from './PlantDock'
import { CellEditor, IoContent, PaletteContent, SidePanel } from './Panels'
import { programOf, resetMemory, resolveSelection, runtimeStore, selectionStore, toggleRunning, ws } from './model'
import './plc.css'

// Same breakpoint as the workspace panels.
const NARROW_QUERY = '(max-width: 1080px)'
const isNarrow = () => typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches
const subscribeNarrow = (cb: () => void) => {
  if (typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(NARROW_QUERY)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: string
  label: string
  tone?: 'emerald' | 'cyan' | 'amber' | 'rose' | 'purple'
}

function Btn({ icon, label, tone, className, ...rest }: BtnProps) {
  return (
    <button type="button" className={`ws-btn${tone ? ` ws-btn-${tone}` : ''}${className ? ` ${className}` : ''}`} {...rest}>
      <span aria-hidden="true">{icon}</span>
      <span className="ws-btn-label">{label}</span>
    </button>
  )
}

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)
}

/** Its own component: the scan count changes every 50 ms and shouldn't re-render the whole lab. */
function StatusBadge() {
  const { t } = useTranslation('plc')
  const running = useStore(runtimeStore, (s) => s.running)
  const scanCount = useStore(runtimeStore, (s) => s.state.scanCount)
  return (
    <span className={`plc-badge mono${running ? ' is-run' : ''}`} role="status" data-testid="plc-badge">
      {t('badge', { state: running ? '● RUN' : '■ STOP', count: scanCount })}
    </span>
  )
}

export default function PlcLab() {
  const { t } = useTranslation('plc')
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow)
  const paletteOpen = useUi((s) => s.paletteOpen)
  const inspectorOpen = useUi((s) => s.inspectorOpen)
  const toasts = useUi((s) => s.toasts)
  const running = useStore(runtimeStore, (s) => s.running)
  const canUndo = useWorkspace(ws, (s) => s.history.past.length > 0)
  const canRedo = useWorkspace(ws, (s) => s.history.future.length > 0)
  const doc = useWorkspace(ws, (s) => s.history.present)
  const sel = resolveSelection(programOf(doc), useStore(selectionStore))
  const hasBranch = (programOf(doc).rungs[sel.rung]?.branches.length ?? 0) > 0
  const [ilOpen, setIlOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const closeIl = useCallback(() => setIlOpen(false), [])

  useEffect(() => ui.syncLayout(narrow), [narrow])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[aria-modal="true"]') || isTyping(e.target)) return
      const mod = e.ctrlKey || e.metaKey
      if (mod && !e.altKey && e.code === 'KeyZ') {
        e.preventDefault()
        if (e.shiftKey) ws.redo()
        else ws.undo()
      } else if (mod && !e.altKey && e.code === 'KeyY') {
        e.preventDefault()
        ws.redo()
      } else if (!mod && !e.altKey && e.code === 'Space') {
        // Space on a focused button presses that button.
        if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return
        e.preventDefault()
        toggleRunning()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onFile = async (file: File | undefined) => {
    if (!file) return
    try {
      loadProgramText(await file.text())
    } catch {
      showToast(t('toast.loadError'))
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="ws plc">
      <h2 className="visually-hidden">{t('title')}</h2>
      <div className="ws-toolbar" role="toolbar" aria-label={t('toolbar')}>
        <Btn
          icon="🧰"
          label={t('palette')}
          title={t('paletteTitle')}
          aria-pressed={paletteOpen}
          tone={paletteOpen ? 'cyan' : undefined}
          onClick={() => ui.setPaletteOpen(!paletteOpen, narrow)}
        />
        <div className="ws-group">
          <Btn
            icon={running ? '⏸' : '▶'}
            label={running ? t('run') : t('stopped')}
            title={t('runTitle')}
            tone={running ? 'emerald' : 'amber'}
            aria-pressed={running}
            onClick={toggleRunning}
          />
          <Btn
            icon="↺"
            label={t('resetMemory')}
            title={t('resetMemoryTitle')}
            onClick={() => {
              resetMemory()
              showToast(t('toast.memoryReset'))
            }}
          />
          <StatusBadge />
        </div>
        <div className="ws-group">
          <Btn icon="➕" label={t('addRung')} tone="cyan" onClick={addRung} />
          <Btn
            icon="🔀"
            label={hasBranch ? t('removeBranch') : t('addBranch')}
            title={hasBranch ? t('removeBranchTitle') : t('addBranchTitle')}
            tone="purple"
            onClick={toggleBranch}
          />
          <Btn icon="➖" label={t('deleteRung')} title={t('deleteRungTitle')} tone="rose" onClick={deleteRung} />
        </div>
        <div className="ws-group">
          <Btn icon="↩" label={t('undo')} title={t('undoTitle')} disabled={!canUndo} onClick={() => ws.undo()} />
          <Btn icon="↪" label={t('redo')} title={t('redoTitle')} disabled={!canRedo} onClick={() => ws.redo()} />
        </div>
        <div className="ws-group">
          <Btn icon="📄" label={t('viewIl')} title={t('viewIlTitle')} tone="amber" onClick={() => setIlOpen(true)} />
          <Btn icon="💾" label={t('save')} title={t('saveTitle')} onClick={saveProgram} />
          <Btn icon="📂" label={t('load')} title={t('loadTitle')} onClick={() => fileRef.current?.click()} />
          <Btn icon="🗑" label={t('clear')} title={t('clearTitle')} tone="rose" onClick={clearAll} />
        </div>
        <div className="ws-group ws-group-end">
          <Btn
            icon="🔌"
            label={t('io')}
            title={t('ioTitle')}
            aria-pressed={inspectorOpen}
            tone={inspectorOpen ? 'emerald' : undefined}
            onClick={() => ui.setInspectorOpen(!inspectorOpen, narrow)}
          />
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        hidden
        data-testid="plc-file-input"
        onChange={(e) => void onFile(e.currentTarget.files?.[0])}
      />
      <div className="ws-body">
        <SidePanel side="start" heading={t('palette')} open={paletteOpen} onClose={() => ui.setPaletteOpen(false)}>
          <PaletteContent />
        </SidePanel>
        <div className="ws-center">
          <Ladder />
          <PlantDock />
        </div>
        <SidePanel side="end" heading={t('editorHeading')} open={inspectorOpen} onClose={() => ui.setInspectorOpen(false)}>
          <section className="ws-section">
            <CellEditor />
          </section>
          <IoContent />
        </SidePanel>
      </div>
      <div className="ws-toasts" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className="ws-toast">
            {toast.text}
          </div>
        ))}
      </div>
      {ilOpen && <IlDialog onClose={closeIl} />}
    </div>
  )
}
