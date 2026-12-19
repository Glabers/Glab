import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Commands } from '../commands'
import { useWorkspace, type Workspace } from '../store'
import { SPEED_MAX, SPEED_MIN, SPEED_STEP, ui, useUi } from '../uiStore'
import type { WorkspaceItem } from '../types'

interface ToolButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: string
  label: string
  tone?: 'emerald' | 'cyan' | 'amber' | 'rose' | 'purple'
}

/** Icon + label; on phones the label is visually hidden but stays the button's accessible name. */
export function ToolButton({ icon, label, tone, className, ...rest }: ToolButtonProps) {
  return (
    <button type="button" className={`ws-btn${tone ? ` ws-btn-${tone}` : ''}${className ? ` ${className}` : ''}`} {...rest}>
      <span aria-hidden="true">{icon}</span>
      <span className="ws-btn-label">{label}</span>
    </button>
  )
}

interface Props<I extends WorkspaceItem> {
  ws: Workspace<I>
  cmd: Commands
  sim: boolean
  flow: boolean
  electronFlow: boolean
  narrow: boolean
  onLoadClick: () => void
  extra?: ReactNode
}

export function Toolbar<I extends WorkspaceItem>({ ws, cmd, sim, flow, electronFlow: showElectronToggle, narrow, onLoadClick, extra }: Props<I>) {
  const { t } = useTranslation()
  const running = useUi((s) => s.running)
  const speed = useUi((s) => s.speed)
  const showFlow = useUi((s) => s.showFlow)
  const electronFlow = useUi((s) => s.electronFlow)
  const paletteOpen = useUi((s) => s.paletteOpen)
  const inspectorOpen = useUi((s) => s.inspectorOpen)
  const canUndo = useWorkspace(ws, (s) => s.history.past.length > 0)
  const canRedo = useWorkspace(ws, (s) => s.history.future.length > 0)
  const hasSelection = useWorkspace(ws, (s) => s.selection.size > 0)

  return (
    <div className="ws-toolbar" role="toolbar" aria-label={t('workspace.toolbar')}>
      <ToolButton
        icon="🧰"
        label={t('workspace.palette')}
        title={t('workspace.paletteTitle')}
        aria-pressed={paletteOpen}
        tone={paletteOpen ? 'cyan' : undefined}
        onClick={() => ui.setPaletteOpen(!paletteOpen, narrow)}
      />
      {sim && (
        <div className="ws-group">
          <ToolButton
            icon={running ? '⏸' : '▶'}
            label={running ? t('workspace.pause') : t('workspace.play')}
            title={t('workspace.playTitle')}
            tone={running ? 'emerald' : 'amber'}
            onClick={cmd.togglePlay}
          />
          <ToolButton icon="↺" label={t('workspace.reset')} title={t('workspace.resetTitle')} onClick={cmd.resetSim} />
          <label className="ws-speed">
            <span className="ws-btn-label">{t('workspace.speed')}</span>
            <input
              type="range"
              min={SPEED_MIN}
              max={SPEED_MAX}
              step={SPEED_STEP}
              value={speed}
              aria-label={t('workspace.speed')}
              onChange={(e) => ui.setSpeed(Number(e.currentTarget.value))}
            />
            <output className="mono">{speed.toFixed(1)}x</output>
          </label>
          {flow && (
            <>
              <ToolButton
                icon="⚡"
                label={showFlow ? t('workspace.flowOn') : t('workspace.flowOff')}
                title={t('workspace.flowTitle')}
                aria-pressed={showFlow}
                tone={showFlow ? 'amber' : undefined}
                onClick={ui.toggleFlow}
              />
              {showElectronToggle && (
                <button type="button" className="ws-btn ws-btn-cyan" title={t('workspace.flowDirTitle')} onClick={cmd.toggleElectronFlow}>
                  <bdi className="ltr" aria-hidden="true">
                    {electronFlow ? '-→+' : '+→-'}
                  </bdi>
                  <span className="ws-btn-label">{electronFlow ? t('workspace.flowElectron') : t('workspace.flowConventional')}</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
      <div className="ws-group">
        <ToolButton icon="↩" label={t('workspace.undo')} title={t('workspace.undoTitle')} disabled={!canUndo} onClick={cmd.undo} />
        <ToolButton icon="↪" label={t('workspace.redo')} title={t('workspace.redoTitle')} disabled={!canRedo} onClick={cmd.redo} />
      </div>
      <div className="ws-group">
        <ToolButton icon="📋" label={t('workspace.copy')} title={t('workspace.copyTitle')} disabled={!hasSelection} onClick={cmd.copy} />
        <ToolButton icon="✂️" label={t('workspace.cut')} title={t('workspace.cutTitle')} disabled={!hasSelection} onClick={cmd.cut} />
        <ToolButton icon="📌" label={t('workspace.paste')} title={t('workspace.pasteTitle')} onClick={cmd.paste} />
        <ToolButton
          icon="⧉"
          label={t('workspace.duplicate')}
          title={t('workspace.duplicateTitle')}
          disabled={!hasSelection}
          onClick={cmd.duplicate}
        />
      </div>
      <div className="ws-group">
        <ToolButton icon="⛶" label={t('workspace.fit')} title={t('workspace.fitTitle')} onClick={cmd.fit} />
        <ToolButton icon="💾" label={t('workspace.save')} title={t('workspace.saveTitle')} onClick={cmd.save} />
        <ToolButton icon="📂" label={t('workspace.load')} title={t('workspace.loadTitle')} onClick={onLoadClick} />
        <ToolButton icon="🗑" label={t('workspace.blank')} title={t('workspace.blankTitle')} tone="rose" onClick={cmd.blank} />
      </div>
      {extra}
      <div className="ws-group ws-group-end">
        <ToolButton icon="📲" label={t('workspace.install')} title={t('workspace.installTitle')} tone="purple" onClick={() => ui.setInstallOpen(true)} />
        <ToolButton
          icon="⚙️"
          label={t('workspace.inspector')}
          title={t('workspace.inspectorTitle')}
          aria-pressed={inspectorOpen}
          tone={inspectorOpen ? 'emerald' : undefined}
          onClick={() => ui.setInspectorOpen(!inspectorOpen, narrow)}
        />
      </div>
    </div>
  )
}
