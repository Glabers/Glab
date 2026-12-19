import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { showToast, ui, useUi } from '../../../workspace'
import { BuzzerAudio } from '../audio'
import type { ArduinoLab } from '../lab'
import { noticeText } from '../labels'
import type { SceneApi } from '../scene/load'
import { CodePanel } from './CodePanel'
import { LabToolbar } from './LabToolbar'
import { PartsPanel } from './PartsPanel'
import { Viewport } from './Viewport'
import '../arduino.css'

// Same breakpoint as the workspace panels (below it they float over the view).
const NARROW_QUERY = '(max-width: 1080px)'

function subscribeNarrow(cb: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(NARROW_QUERY)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}

const isNarrow = () => typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

/** Advances the engine every animation frame and hands the snapshot to the 3D view and the audio. */
function useFrameLoop(lab: ArduinoLab, sceneRef: React.RefObject<SceneApi | null>, audio: BuzzerAudio) {
  useEffect(() => {
    if (typeof requestAnimationFrame !== 'function') return
    let last: number | null = null
    let raf = requestAnimationFrame(function frame(now) {
      const dt = last === null ? 0 : now - last
      last = now
      const snap = lab.tick(dt)
      const scene = sceneRef.current
      if (scene) {
        scene.update(snap)
        scene.frame()
      }
      audio.update(snap)
      raf = requestAnimationFrame(frame)
    })
    // A hidden tab gets no frames; its time away is not simulated (and not reported as lag).
    const onVisible = () => {
      if (document.visibilityState === 'visible') last = null
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [lab, sceneRef, audio])
}

export function ArduinoLabView({ lab }: { lab: ArduinoLab }) {
  const { t } = useTranslation('arduino')
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow)
  const paletteOpen = useUi((s) => s.paletteOpen)
  const codeOpen = useUi((s) => s.inspectorOpen)
  const sceneRef = useRef<SceneApi | null>(null)
  const [audio] = useState(() => new BuzzerAudio())

  useEffect(() => ui.syncLayout(narrow), [narrow])
  useEffect(() => {
    lab.setNotify((n) => showToast(noticeText(t, n, lab.ws.doc().items)))
    return () => lab.setNotify(() => {})
  }, [lab, t])
  useFrameLoop(lab, sceneRef, audio)

  useEffect(() => {
    return () => {
      audio.disable()
      lab.setAudio(false)
    }
  }, [lab, audio])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target) || document.querySelector('[aria-modal="true"]')) return
      const mod = e.ctrlKey || e.metaKey
      if (e.key === 'Escape') lab.escape()
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !mod) lab.deleteSelected()
      else if (mod && e.code === 'KeyZ' && !e.shiftKey) lab.ws.undo()
      else if (mod && (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey))) lab.ws.redo()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lab])

  const onSound = (on: boolean) => {
    if (on && !audio.enable()) return showToast(t('soundUnavailable'))
    if (!on) audio.disable()
    lab.setAudio(on)
  }

  return (
    <div className="ws ard">
      <h2 className="visually-hidden">{t('title')}</h2>
      <LabToolbar lab={lab} narrow={narrow} onResetCamera={() => sceneRef.current?.resetCamera()} onSound={onSound} />
      <div className="ws-body">
        <Panel side="start" heading={t('partsHeading')} open={paletteOpen} onClose={() => ui.setPaletteOpen(false)}>
          <PartsPanel lab={lab} />
        </Panel>
        <div className="ws-center">
          <Viewport lab={lab} sceneRef={sceneRef} />
        </div>
        <Panel side="end" heading={t('codeHeading')} open={codeOpen} onClose={() => ui.setInspectorOpen(false)} className="ard-code-panel">
          <CodePanel lab={lab} />
        </Panel>
      </div>
      <Toasts />
    </div>
  )
}

function Panel({
  side,
  heading,
  open,
  onClose,
  className,
  children,
}: {
  side: 'start' | 'end'
  heading: string
  open: boolean
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const { t } = useTranslation('arduino')
  const id = useId()
  return (
    <aside className={`ws-panel ws-panel-${side}${className ? ` ${className}` : ''}`} hidden={!open} aria-labelledby={id}>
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

function Toasts() {
  const toasts = useUi((s) => s.toasts)
  return (
    <div className="ws-toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="ws-toast">
          {toast.text}
        </div>
      ))}
    </div>
  )
}
