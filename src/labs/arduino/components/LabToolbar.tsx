import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { ToolButton, ui, useUi, useWorkspace } from '../../../workspace'
import type { ArduinoLab } from '../lab'
import { isPart, WIRE_COLORS } from '../model'
import * as arduino from '../../../engines/arduino'

interface Props {
  lab: ArduinoLab
  narrow: boolean
  onResetCamera: () => void
  onSound: (on: boolean) => void
}

export function LabToolbar({ lab, narrow, onResetCamera, onSound }: Props) {
  const { t } = useTranslation('arduino')
  const status = useStore(lab.store, (s) => s.status)
  const wantRun = useStore(lab.store, (s) => s.wantRun)
  const wireMode = useStore(lab.store, (s) => s.wireMode)
  const wireColor = useStore(lab.store, (s) => s.wireColor)
  const audioOn = useStore(lab.store, (s) => s.audioOn)
  const paletteOpen = useUi((s) => s.paletteOpen)
  const codeOpen = useUi((s) => s.inspectorOpen)
  const canUndo = useWorkspace(lab.ws, (s) => s.history.past.length > 0)
  const canRedo = useWorkspace(lab.ws, (s) => s.history.future.length > 0)
  const selected = useWorkspace(lab.ws, (s) => {
    const [id] = s.selection
    return id === undefined ? undefined : s.history.present.items.find((it) => it.id === id)
  })
  const movable = selected !== undefined && isPart(selected) && arduino.isOnBoard(selected.type)
  const running = status === 'running' || (status === 'unpowered' && wantRun)

  return (
    <div className="ws-toolbar ard-toolbar" role="toolbar" aria-label={t('toolbar')}>
      <ToolButton
        icon="🧰"
        label={t('palette')}
        title={t('paletteTitle')}
        aria-pressed={paletteOpen}
        tone={paletteOpen ? 'cyan' : undefined}
        onClick={() => ui.setPaletteOpen(!paletteOpen, narrow)}
      />
      <div className="ws-group">
        {running ? (
          <ToolButton icon="■" label={t('stop')} title={t('stopTitle')} tone="rose" onClick={lab.stop} />
        ) : (
          <ToolButton icon="▶" label={t('run')} title={t('runTitle')} tone="emerald" onClick={lab.run} />
        )}
      </div>
      <div className="ws-group">
        <ToolButton
          icon="🔌"
          label={wireMode ? t('wireActive') : t('wire')}
          title={t('wireTitle')}
          aria-pressed={wireMode}
          tone={wireMode ? 'amber' : 'cyan'}
          onClick={() => lab.setWireMode(!wireMode)}
        />
        <div className="ard-swatches" role="group" aria-label={t('wireColors')}>
          {WIRE_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              className="ard-swatch"
              style={{ background: c.id === 'black' ? '#334155' : c.hex }}
              title={t(`colors.${c.id}`)}
              aria-label={t(`colors.${c.id}`)}
              aria-pressed={wireColor === c.hex}
              onClick={() => lab.setWireColor(c.hex)}
            />
          ))}
        </div>
      </div>
      <div className="ws-group">
        <ToolButton icon="🗑" label={t('deleteSelected')} title={t('deleteTitle')} tone="rose" disabled={!selected} onClick={lab.deleteSelected} />
        <button type="button" className="ws-btn" title={t('moveTitle')} aria-label={t('moveLeft')} disabled={!movable} onClick={() => lab.moveSelected(-1)}>
          <span aria-hidden="true">◀</span>
        </button>
        <button type="button" className="ws-btn" title={t('moveTitle')} aria-label={t('moveRight')} disabled={!movable} onClick={() => lab.moveSelected(1)}>
          <span aria-hidden="true">▶</span>
        </button>
      </div>
      <div className="ws-group">
        <ToolButton icon="↩" label={t('undo')} disabled={!canUndo} onClick={() => lab.ws.undo()} />
        <ToolButton icon="↪" label={t('redo')} disabled={!canRedo} onClick={() => lab.ws.redo()} />
      </div>
      <div className="ws-group">
        <ToolButton icon="📷" label={t('resetCamera')} onClick={onResetCamera} />
        <ToolButton
          icon={audioOn ? '🔊' : '🔇'}
          label={audioOn ? t('soundOn') : t('soundOff')}
          title={t('soundTitle')}
          aria-pressed={audioOn}
          tone={audioOn ? 'emerald' : undefined}
          onClick={() => onSound(!audioOn)}
        />
        <ToolButton icon="🧹" label={t('clear')} title={t('clearTitle')} tone="rose" onClick={lab.clearBoard} />
      </div>
      <div className="ws-group ws-group-end">
        <ToolButton
          icon="💻"
          label={t('code')}
          title={t('codeTitle')}
          aria-pressed={codeOpen}
          tone={codeOpen ? 'purple' : undefined}
          onClick={() => ui.setInspectorOpen(!codeOpen, narrow)}
        />
      </div>
    </div>
  )
}
