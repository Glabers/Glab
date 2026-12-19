import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as plc from '../../engines/plc'
import { showToast } from '../../workspace'
import { programOf } from './model'

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Clipboard API refused (no permission, insecure context); try the selection fallback.
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  ta.remove()
  return ok
}

export function IlDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('plc')
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  // A snapshot of the program when the dialog opened, as in the prototype.
  const [code] = useState(() => plc.generateIL(programOf()))

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus?.()
    }
  }, [onClose])

  const onCopy = async () => {
    showToast(t((await copyText(code)) ? 'toast.ilCopied' : 'toast.copyFailed'))
  }

  return (
    <div className="ws-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ws-modal plc-il-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>📄 {t('ilTitle')}</h2>
        <p>{t('ilIntro')}</p>
        <pre className="plc-il-pre" data-testid="plc-il-code" dir="ltr">
          {code}
        </pre>
        <div className="plc-il-actions">
          <button type="button" className="ws-btn ws-btn-emerald" onClick={() => void onCopy()}>
            📋 {t('ilCopy')}
          </button>
          <button ref={closeRef} type="button" className="ws-btn ws-btn-cyan" onClick={onClose}>
            {t('close')}
          </button>
        </div>
      </div>
    </div>
  )
}
