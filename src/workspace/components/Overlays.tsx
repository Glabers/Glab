import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ui, useUi } from '../uiStore'

export function Toasts() {
  const toasts = useUi((s) => s.toasts)
  return (
    <div className="ws-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="ws-toast">
          {t.text}
        </div>
      ))}
    </div>
  )
}

export function InstallDialog() {
  const { t } = useTranslation()
  const open = useUi((s) => s.installOpen)
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') ui.setInstallOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus?.()
    }
  }, [open])

  if (!open) return null
  return (
    <div className="ws-modal-backdrop" onClick={(e) => e.target === e.currentTarget && ui.setInstallOpen(false)}>
      <div className="ws-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>📲 {t('workspace.installDialog.title')}</h2>
        <p>{t('workspace.installDialog.intro')}</p>
        <ul>
          <li>{t('workspace.installDialog.desktop')}</li>
          <li>{t('workspace.installDialog.mac')}</li>
          <li>{t('workspace.installDialog.ios')}</li>
          <li>{t('workspace.installDialog.android')}</li>
        </ul>
        <p className="ws-muted">{t('workspace.installDialog.online')}</p>
        <button ref={closeRef} type="button" className="ws-btn ws-btn-cyan ws-modal-close" onClick={() => ui.setInstallOpen(false)}>
          {t('workspace.close')}
        </button>
      </div>
    </div>
  )
}
