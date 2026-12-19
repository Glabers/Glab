import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { SELECT_TOOL, useWorkspace, type Workspace } from '../store'
import type { ToolDef, WorkspaceItem } from '../types'
import { ToolButton } from './Toolbar'

export interface Preset<I extends WorkspaceItem> {
  id: string
  label: string
  theoryTitle?: string
  theory?: string
  build: () => I[]
}

interface SidePanelProps {
  side: 'start' | 'end'
  heading: string
  open: boolean
  onClose: () => void
  children: ReactNode
}

/** Side panel; below 1080px it floats over the board (CSS) and the close button shows. */
export function SidePanel({ side, heading, open, onClose, children }: SidePanelProps) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <aside className={`ws-panel ws-panel-${side}`} hidden={!open} aria-labelledby={id}>
      <div className="ws-panel-head">
        <h3 id={id}>{heading}</h3>
        <button type="button" className="ws-btn ws-btn-rose ws-panel-close" aria-label={t('workspace.close')} onClick={onClose}>
          ✕
        </button>
      </div>
      {children}
    </aside>
  )
}

interface PaletteProps<I extends WorkspaceItem> {
  ws: Workspace<I>
  tools: readonly ToolDef[]
  presets?: readonly Preset<I>[]
  presetId: string
  onPreset: (id: string) => void
  hasSim: boolean
  rotateHelp?: string
  children?: ReactNode
}

function keyLabel(code: string) {
  return code.replace(/^Key|^Digit/, '')
}

export function PaletteContent<I extends WorkspaceItem>({ ws, tools, presets, presetId, onPreset, hasSim, rotateHelp, children }: PaletteProps<I>) {
  const { t } = useTranslation()
  const tool = useWorkspace(ws, (s) => s.tool)
  const preset = presets?.find((p) => p.id === presetId)
  const groups = new Map<string, ToolDef[]>()
  for (const def of tools) {
    const g = def.group ?? ''
    groups.set(g, [...(groups.get(g) ?? []), def])
  }

  return (
    <>
      {presets && presets.length > 0 && (
        <section className="ws-section">
          <label className="ws-field">
            <span>{t('workspace.presets')}</span>
            <select value={presetId} onChange={(e) => onPreset(e.currentTarget.value)}>
              <option value="">{t('workspace.presetNone')}</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <div className="ws-theory">
            <strong>{preset?.theoryTitle ?? t('workspace.theoryHeading')}</strong>
            <span>{preset?.theory ?? t('workspace.theoryEmpty')}</span>
          </div>
        </section>
      )}
      <section className="ws-section">
        <div className="ws-tool-grid">
          <ToolButton
            icon="↖"
            label={t('workspace.selectTool')}
            className="ws-tool"
            aria-pressed={tool === SELECT_TOOL}
            onClick={() => ws.setTool(SELECT_TOOL)}
          />
        </div>
        {[...groups].map(([group, defs]) => (
          <div key={group} className="ws-tool-group">
            {group && <h4>{group}</h4>}
            <div className="ws-tool-grid">
              {defs.map((def) => (
                <button
                  key={def.id}
                  type="button"
                  className="ws-btn ws-tool"
                  aria-pressed={tool === def.id}
                  onClick={() => ws.setTool(tool === def.id ? SELECT_TOOL : def.id)}
                >
                  <span aria-hidden="true">{def.icon}</span>
                  <span>{def.label}</span>
                  {def.key && (
                    <kbd className="mono" aria-hidden="true">
                      {keyLabel(def.key)}
                    </kbd>
                  )}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
      {children}
      <section className="ws-section ws-help">
        <h4>{t('workspace.help.heading')}</h4>
        <dl>
          <dt className="mono">Esc</dt>
          <dd>{t('workspace.help.escape')}</dd>
          <dt className="mono">Shift</dt>
          <dd>{t('workspace.help.shift')}</dd>
          <dt className="mono">R</dt>
          <dd>{rotateHelp || t('workspace.help.rotate')}</dd>
          <dt className="mono">Ctrl+C / X / V / D</dt>
          <dd>{t('workspace.help.clipboard')}</dd>
          <dt className="mono">Ctrl+Z / Y</dt>
          <dd>{t('workspace.help.undo')}</dd>
          <dt className="mono">Ctrl+A</dt>
          <dd>{t('workspace.help.selectAll')}</dd>
          <dt className="mono">Delete</dt>
          <dd>{t('workspace.help.delete')}</dd>
          {hasSim && (
            <>
              <dt className="mono">Space</dt>
              <dd>{t('workspace.help.play')}</dd>
            </>
          )}
        </dl>
        <p>{t('workspace.help.box')}</p>
        <p>{t('workspace.help.pan')}</p>
        <p>{t('workspace.help.zoom')}</p>
      </section>
    </>
  )
}

interface InspectorProps<I extends WorkspaceItem> {
  ws: Workspace<I>
  onCopy: () => void
  render?: (item: I, ws: Workspace<I>) => ReactNode
  rotateLabel?: string
}

export function InspectorContent<I extends WorkspaceItem>({ ws, onCopy, render, rotateLabel }: InspectorProps<I>) {
  const { t } = useTranslation()
  const selection = useWorkspace(ws, (s) => s.selection)
  const doc = useWorkspace(ws, (s) => s.history.present)

  if (selection.size === 0) return <p className="ws-muted">{t('workspace.inspectorEmpty')}</p>

  if (selection.size > 1) {
    return (
      <div className="ws-section">
        <p>{t('workspace.multiSelected', { count: selection.size })}</p>
        <div className="ws-row">
          <ToolButton icon="📋" label={t('workspace.copy')} onClick={onCopy} />
          <ToolButton icon="🗑" label={t('workspace.deleteAll')} tone="rose" onClick={() => ws.deleteSelection()} />
        </div>
      </div>
    )
  }

  const [id] = selection
  const item = doc.items.find((it) => it.id === id)
  if (!item) return null
  return (
    <div className="ws-section">
      {render?.(item, ws)}
      <div className="ws-row">
        {ws.adapter.rotate && <ToolButton icon="⟳" label={rotateLabel || t('workspace.rotate')} onClick={() => ws.rotateSelection()} />}
        <ToolButton icon="📋" label={t('workspace.copy')} onClick={onCopy} />
        <ToolButton icon="🗑" label={t('workspace.delete')} tone="rose" onClick={() => ws.deleteSelection()} />
      </div>
    </div>
  )
}
