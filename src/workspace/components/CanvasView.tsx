import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { GRID, screenToWorld, type ViewSize } from '../geometry'
import { GestureController, type PointerInput } from '../gestures'
import { useWorkspace, type Workspace } from '../store'
import { uiStore } from '../uiStore'
import type { DrawInfo, WorkspaceItem } from '../types'

const BG = '#080d1a'
const DOT_MINOR = '#162033'
const DOT_MAJOR = '#283652'
const MAJOR_EVERY = 5
/** Grid dots closer than this on screen are skipped; they would only add noise and cost. */
const MIN_DOT_SPACING_PX = 8
const MAX_DPR = 2
/** Pixels per line for wheel events reported in lines (Firefox). */
const LINE_PX = 33

interface Props<I extends WorkspaceItem> {
  ws: Workspace<I>
  /** Redraw every frame while the simulation runs (flow arrows, glowing parts). */
  animate: boolean
  onFirstLayout: () => void
  legend?: ReactNode
  warnings?: ReactNode
  hoverReadout?: (item: I) => ReactNode
  /** Calls back with a function that forces one redraw, for labs whose drawing depends on outside state. */
  onRedrawReady?: (redraw: () => void) => void
}

function drawGrid(ctx: CanvasRenderingContext2D, view: ViewSize, cam: { x: number; y: number; zoom: number }) {
  const step = GRID * cam.zoom
  if (step < MIN_DOT_SPACING_PX) return
  const start = screenToWorld({ x: 0, y: 0 }, cam, view)
  const gx0 = Math.floor(start.x / GRID)
  const gy0 = Math.floor(start.y / GRID)
  const cols = Math.ceil(view.w / step) + 1
  const rows = Math.ceil(view.h / step) + 1
  const ox = (gx0 * GRID - cam.x) * cam.zoom + view.w / 2
  const oy = (gy0 * GRID - cam.y) * cam.zoom + view.h / 2
  // One path per colour instead of one fill call per dot.
  for (const major of [false, true]) {
    const size = major ? 2.4 : 1.5
    ctx.beginPath()
    for (let i = 0; i <= cols; i++) {
      const isMajorCol = (gx0 + i) % MAJOR_EVERY === 0
      if (major && !isMajorCol) continue
      const sx = ox + i * step - size / 2
      for (let j = 0; j <= rows; j++) {
        const isMajor = isMajorCol && (gy0 + j) % MAJOR_EVERY === 0
        if (isMajor !== major) continue
        ctx.rect(sx, oy + j * step - size / 2, size, size)
      }
    }
    ctx.fillStyle = major ? DOT_MAJOR : DOT_MINOR
    ctx.fill()
  }
}

export function CanvasView<I extends WorkspaceItem>({
  ws,
  animate,
  onFirstLayout,
  legend,
  warnings,
  hoverReadout,
  onRedrawReady,
}: Props<I>) {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const firstLayoutRef = useRef(onFirstLayout)
  useEffect(() => {
    firstLayoutRef.current = onFirstLayout
  })
  const redrawReadyRef = useRef(onRedrawReady)
  useEffect(() => {
    redrawReadyRef.current = onRedrawReady
  })
  // Selecting the item itself (not just its id) re-renders the card when the item is edited or deleted.
  const hovered = useWorkspace(ws, (s) => (s.hoveredId ? ws.index(s.history.present).byId.get(s.hoveredId) : undefined))

  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return
    const ctx = canvas.getContext('2d')
    let dpr = 1
    let dirty = true
    let laidOut = false
    let raf = 0

    const controller = new GestureController(ws, {
      now: () => performance.now(),
      redraw: () => {
        dirty = true
      },
    })
    const info: DrawInfo<I> = {
      zoom: 1,
      selected: false,
      hovered: false,
      time: 0,
      byId: new Map(),
      sim: { running: false, speed: 1, showFlow: true, electronFlow: false },
    }

    function draw(now: number) {
      if (!ctx) return
      const s = ws.store.getState()
      const view = s.view
      const cam = s.camera
      const doc = s.history.present
      const { byId, order } = ws.index(doc)
      const u = uiStore.getState()

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = BG
      ctx.fillRect(0, 0, view.w, view.h)
      drawGrid(ctx, view, cam)

      const z = cam.zoom * dpr
      ctx.setTransform(z, 0, 0, z, dpr * (view.w / 2 - cam.x * cam.zoom), dpr * (view.h / 2 - cam.y * cam.zoom))
      info.zoom = cam.zoom
      info.time = now / 1000
      info.byId = byId
      info.sim.running = u.running
      info.sim.speed = u.speed
      info.sim.showFlow = u.showFlow
      info.sim.electronFlow = u.electronFlow
      for (const k of order) {
        const item = doc.items[k]
        info.selected = s.selection.has(item.id)
        info.hovered = s.hoveredId === item.id
        ctx.save()
        ws.adapter.draw(ctx, item, info)
        ctx.restore()
      }
      if (s.box) {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.08)'
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.8)'
        ctx.lineWidth = 1 / cam.zoom
        ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom])
        ctx.fillRect(s.box.x, s.box.y, s.box.w, s.box.h)
        ctx.strokeRect(s.box.x, s.box.y, s.box.w, s.box.h)
        ctx.setLineDash([])
      }
    }

    function frame(now: number) {
      raf = requestAnimationFrame(frame)
      const u = uiStore.getState()
      if (!dirty && !(animate && u.running)) return
      dirty = false
      draw(now)
    }

    function resize() {
      const w = container!.clientWidth
      const h = container!.clientHeight
      if (w <= 0 || h <= 0) return
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      canvas!.width = Math.round(w * dpr)
      canvas!.height = Math.round(h * dpr)
      ws.setView({ w, h })
      dirty = true
      if (!laidOut) {
        laidOut = true
        firstLayoutRef.current()
      }
    }

    const markDirty = () => {
      dirty = true
    }
    redrawReadyRef.current?.(markDirty)
    const unsubWs = ws.store.subscribe(markDirty)
    const unsubUi = uiStore.subscribe(markDirty)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    ro?.observe(container)
    resize()
    raf = requestAnimationFrame(frame)

    // Moving the window to a screen with another pixel ratio (or browser zoom) changes it without a resize.
    let dprQuery: MediaQueryList | null = null
    const onDprChange = () => {
      resize()
      watchDpr()
    }
    function watchDpr() {
      dprQuery?.removeEventListener('change', onDprChange)
      if (typeof window.matchMedia !== 'function') return
      dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      dprQuery.addEventListener('change', onDprChange)
    }
    watchDpr()
    ws.setGestureCanceller(() => controller.abort())

    const viewHeight = () => ws.store.getState().view.h
    const toInput = (e: PointerEvent): PointerInput => {
      const r = canvas.getBoundingClientRect()
      return {
        id: e.pointerId,
        sx: e.clientX - r.left,
        sy: e.clientY - r.top,
        button: e.button,
        shift: e.shiftKey,
        pointerType: e.pointerType || 'mouse',
      }
    }
    const onDown = (e: PointerEvent) => {
      canvas.focus({ preventScroll: true })
      try {
        canvas.setPointerCapture(e.pointerId)
      } catch {
        // pointer already gone; nothing to capture
      }
      controller.down(toInput(e))
    }
    const onMove = (e: PointerEvent) => controller.move(toInput(e))
    const onUp = (e: PointerEvent) => controller.up(toInput(e))
    const onCancel = (e: PointerEvent) => controller.cancel(toInput(e))
    const onLeave = () => ws.setHovered(null)
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = canvas.getBoundingClientRect()
      const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? viewHeight() : 1
      controller.wheel(e.clientX - r.left, e.clientY - r.top, e.deltaY * unit)
    }
    const onContext = (e: Event) => e.preventDefault()
    // Up events for pointers held during a blur may never arrive; forget them so the next touch isn't a pinch.
    const onBlur = () => controller.reset()

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onCancel)
    canvas.addEventListener('lostpointercapture', onCancel)
    canvas.addEventListener('pointerleave', onLeave)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('contextmenu', onContext)
    window.addEventListener('blur', onBlur)

    return () => {
      cancelAnimationFrame(raf)
      ro?.disconnect()
      unsubWs()
      unsubUi()
      controller.reset()
      ws.setGestureCanceller(null)
      dprQuery?.removeEventListener('change', onDprChange)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onCancel)
      canvas.removeEventListener('lostpointercapture', onCancel)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('contextmenu', onContext)
      window.removeEventListener('blur', onBlur)
    }
  }, [ws, animate])

  return (
    <div ref={containerRef} className="ws-canvas-wrap">
      <canvas ref={canvasRef} className="ws-canvas" tabIndex={0} aria-label={t('workspace.canvas')} />
      {(legend || warnings) && (
        <div className="ws-overlay">
          {legend && <div className="ws-legend">{legend}</div>}
          {warnings && <div className="ws-warnings">{warnings}</div>}
        </div>
      )}
      {hovered && hoverReadout && <div className="ws-hud">{hoverReadout(hovered)}</div>}
    </div>
  )
}
