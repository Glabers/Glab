import { useEffect, useRef } from 'react'
import { useStore } from 'zustand'
import { useTranslation } from 'react-i18next'
import { BottomDock, useWorkspace } from '../../workspace'
import { drawPlant } from './drawPlant'
import { frame, metaOf, presetById, runtimeStore, setAutoSensors, ws } from './model'

/** The plant animation in the shared bottom dock (collapse, expand, resize). Its animation frame also drives the PLC scan. */
export function PlantDock() {
  const { t, i18n } = useTranslation('plc')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const presetId = useWorkspace(ws, (s) => metaOf(s.history.present).presetId)
  const autoSensors = useStore(runtimeStore, (s) => s.autoSensors)
  const preset = presetById(presetId)
  const lang = i18n.resolvedLanguage === 'en' ? 'en' : 'he'

  useEffect(() => {
    let raf = 0
    let last = performance.now()
    // What the canvas shows now; in STOP nothing changes, so most frames skip drawing.
    let drawn: { canvas: HTMLCanvasElement; state: unknown; mode: string; w: number; h: number; dpr: number } | null = null
    const tick = (now: number) => {
      frame((now - last) / 1000)
      last = now
      const canvas = canvasRef.current
      const wrap = canvas?.parentElement
      const ctx = canvas?.getContext('2d')
      if (canvas && wrap && ctx) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const w = Math.max(80, wrap.clientWidth)
        const h = Math.max(60, wrap.clientHeight)
        const state = runtimeStore.getState().state
        const mode = metaOf().plantMode
        const d = drawn
        if (!d || d.canvas !== canvas || d.state !== state || d.mode !== mode || d.w !== w || d.h !== h || d.dpr !== dpr) {
          const pw = Math.round(w * dpr)
          const ph = Math.round(h * dpr)
          if (canvas.width !== pw || canvas.height !== ph) {
            canvas.width = pw
            canvas.height = ph
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          drawPlant(ctx, w, h, mode, state)
          drawn = { canvas, state, mode, w, h, dpr }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <BottomDock
      title={<>🏭 {preset ? t('plantTitlePreset', { name: preset.name[lang] }) : t('plantTitle')}</>}
      label={t('plantRegion')}
      controls={
        <label className="plc-auto">
          <input type="checkbox" checked={autoSensors} onChange={(e) => setAutoSensors(e.currentTarget.checked)} />
          {t('autoSensors')}
        </label>
      }
    >
      <div className="plc-plant-wrap">
        <canvas ref={canvasRef} className="plc-plant-canvas" role="img" aria-label={t('plantCanvas')} />
      </div>
    </BottomDock>
  )
}
