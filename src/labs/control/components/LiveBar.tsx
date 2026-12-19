import { useTranslation } from 'react-i18next'
import { showToast, type WorkspaceApi } from '../../../workspace'
import { resultFor } from '../analysis'
import { useLab } from '../labState'
import { injectLiveDisturbance, startLive, stopLive, toggleLiveStep } from '../live'
import type { ControlItem } from '../model'

/** Live mode on/off, and while live: flip the reference step and inject a disturbance pulse. */
export function LiveBar({ ws }: { ws: WorkspaceApi<ControlItem> }) {
  const { t } = useTranslation('control')
  const live = useLab((s) => s.live)

  const onLive = () => {
    if (live) return stopLive()
    const r = resultFor(ws.doc())
    if (!r.sim.ok) return showToast(t('live.notRunnable'))
    startLive(r.diagram)
  }
  const onInject = () => {
    if (!ws.doc().items.some((it) => it.type === 'disturb')) return showToast(t('live.noDisturb'))
    injectLiveDisturbance()
    showToast(t('live.injectToast'))
  }

  return (
    <div className="ws-group" role="group" aria-label={t('live.group')}>
      <button type="button" className={`ws-btn ${live ? 'ws-btn-rose' : 'ws-btn-emerald'}`} aria-pressed={live} onClick={onLive}>
        <span aria-hidden="true">{live ? '■' : '▶'}</span>
        <span className="ws-btn-label">{live ? t('live.stop') : t('live.start')}</span>
      </button>
      {live && (
        <>
          <button type="button" className="ws-btn ws-btn-cyan" onClick={() => showToast(t('live.stepToast', { value: toggleLiveStep() }))}>
            <span aria-hidden="true">⇅</span>
            <span className="ws-btn-label">{t('live.toggleStep')}</span>
          </button>
          <button type="button" className="ws-btn ws-btn-amber" onClick={onInject}>
            <span aria-hidden="true">⚡</span>
            <span className="ws-btn-label">{t('live.inject')}</span>
          </button>
        </>
      )}
    </div>
  )
}
