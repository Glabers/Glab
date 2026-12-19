import { useEffect, useRef } from 'react'
import type { CircuitRuntime } from './runtime'

export type PlotDraw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void

const MAX_DPR = 2

/**
 * A canvas that fills its box and redraws when the runtime steps or notifies (probe change, reset, clear),
 * or when it is resized. Idle frames cost one comparison.
 */
export function PlotCanvas({ rt, draw, label }: { rt: CircuitRuntime; draw: PlotDraw; label: string }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawRef = useRef(draw)
  useEffect(() => {
    drawRef.current = draw
  })

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const ctx = canvas.getContext('2d')
    let w = 0
    let h = 0
    let dpr = 1
    let seenSteps = -1
    let seenVersion = -1
    let dirty = true
    const resize = () => {
      w = wrap.clientWidth
      h = wrap.clientHeight
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      canvas.width = Math.max(1, Math.round(w * dpr))
      canvas.height = Math.max(1, Math.round(h * dpr))
      dirty = true
    }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    ro?.observe(wrap)
    resize()
    let raf = requestAnimationFrame(function frame() {
      raf = requestAnimationFrame(frame)
      if (!ctx || w <= 0 || h <= 0) return
      if (!dirty && seenSteps === rt.steps && seenVersion === rt.version) return
      dirty = false
      seenSteps = rt.steps
      seenVersion = rt.version
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawRef.current(ctx, w, h)
    })
    return () => {
      cancelAnimationFrame(raf)
      ro?.disconnect()
    }
  }, [rt])

  return (
    <div ref={wrapRef} className="circuit-plot-canvas">
      <canvas ref={canvasRef} role="img" aria-label={label} dir="ltr" />
    </div>
  )
}
