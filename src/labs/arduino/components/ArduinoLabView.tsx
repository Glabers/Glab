import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { isNarrow, resolveShortcut, showToast, SidePanel, subscribeNarrow, Toasts, ui, useUi } from '../../../workspace'
import { BuzzerAudio } from '../audio'
import type { ArduinoLab } from '../lab'
import { noticeText } from '../labels'
import type { SceneApi } from '../scene/load'
import { CodePanel } from './CodePanel'
import { LabToolbar } from './LabToolbar'
import { PartsPanel } from './PartsPanel'
import { Viewport } from './Viewport'
import '../arduino.css'
import '../i18n'

// Run/stop has its own button; Space and tool keys are left to the focused control.
const NO_TOOLS = { toolKeys: new Map<string, string>(), hasSim: false }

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
      if (e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return
      const action = resolveShortcut(e, NO_TOOLS)
      if (action?.kind === 'escape') lab.escape()
      else if (action?.kind === 'delete') lab.deleteSelected()
      else if (action?.kind === 'undo') lab.ws.undo()
      else if (action?.kind === 'redo') lab.ws.redo()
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
        <SidePanel side="start" heading={t('partsHeading')} open={paletteOpen} onClose={() => ui.setPaletteOpen(false)}>
          <PartsPanel lab={lab} />
        </SidePanel>
        <div className="ws-center">
          <Viewport lab={lab} sceneRef={sceneRef} />
        </div>
        <SidePanel side="end" heading={t('codeHeading')} open={codeOpen} onClose={() => ui.setInspectorOpen(false)}>
          <CodePanel lab={lab} />
        </SidePanel>
      </div>
      <Toasts />
    </div>
  )
}
