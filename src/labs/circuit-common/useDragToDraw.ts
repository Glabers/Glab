import { useEffect, type RefObject } from 'react'
import { GRID, snap, type Point, type WorkspaceApi } from '../../workspace'
import { createPart, isTwoTerminal, spanPart, type Part, type PartType } from './geometry'

interface Drawing {
  pointerId: number
  pointerType: string
  client: { x: number; y: number }
  tool: PartType
  start: Point
  end: Point
  id: string
  base: readonly Part[]
}

function worldPoint(ws: WorkspaceApi<Part>, canvas: HTMLCanvasElement, e: PointerEvent): Point {
  const r = canvas.getBoundingClientRect()
  const { camera, view } = ws.store.getState()
  const x = (e.clientX - r.left - view.w / 2) / camera.zoom + camera.x
  const y = (e.clientY - r.top - view.h / 2) / camera.zoom + camera.y
  return { x: snap(x), y: snap(y) }
}

/**
 * Wires and two-terminal parts are drawn by dragging from one end to the other. The workspace pans on a drag
 * while a placement tool is active, so this takes the pointer first (capture phase on a wrapper of the
 * workspace) whenever such a tool is picked. A drag of at least one grid step draws the part as one undo step;
 * a plain click places a part (not a wire) at the default length. A second finger drops the drawing and hands
 * both fingers to the workspace's pinch zoom.
 */
export function useDragToDraw(ws: WorkspaceApi<Part>, wrapRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    let drawing: Drawing | null = null
    let canvas: HTMLCanvasElement | null = null
    let forwarding = false

    const cancel = () => {
      if (!drawing) return
      drawing = null
      ws.endTransient(false)
    }

    const onDown = (e: PointerEvent) => {
      if (forwarding) return
      if (drawing) {
        if (e.pointerId === drawing.pointerId || !canvas) return
        // The workspace never saw the first finger; replay its press where it is now, so this one starts a pinch.
        const d = drawing
        cancel()
        forwarding = true
        try {
          canvas.dispatchEvent(
            new PointerEvent('pointerdown', {
              bubbles: true,
              pointerId: d.pointerId,
              pointerType: d.pointerType,
              clientX: d.client.x,
              clientY: d.client.y,
              button: 0,
              isPrimary: true,
            }),
          )
        } finally {
          forwarding = false
        }
        return
      }
      const target = e.target as Element | null
      if (!(target instanceof HTMLCanvasElement) || !target.classList.contains('ws-canvas')) return
      const tool = ws.store.getState().tool
      if (e.button !== 0 || !isTwoTerminal(tool) || ws.busy()) return
      e.stopPropagation()
      canvas = target
      const start = worldPoint(ws, target, e)
      drawing = {
        pointerId: e.pointerId,
        pointerType: e.pointerType || 'mouse',
        client: { x: e.clientX, y: e.clientY },
        tool: tool as PartType,
        start,
        end: start,
        id: ws.newId(tool),
        base: ws.doc().items,
      }
      ws.beginTransient()
      try {
        target.setPointerCapture(e.pointerId)
      } catch {
        // pointer already gone; the up event still reaches the wrapper
      }
    }

    const onMove = (e: PointerEvent) => {
      if (!drawing || e.pointerId !== drawing.pointerId || !canvas) return
      e.stopPropagation()
      drawing.client = { x: e.clientX, y: e.clientY }
      const end = worldPoint(ws, canvas, e)
      if (end.x === drawing.end.x && end.y === drawing.end.y) return
      drawing.end = end
      const long = Math.hypot(end.x - drawing.start.x, end.y - drawing.start.y) >= GRID
      ws.setTransient({ items: long ? [...drawing.base, spanPart(drawing.tool, drawing.start, end, drawing.id)] : drawing.base })
    }

    const onUp = (e: PointerEvent) => {
      if (!drawing || e.pointerId !== drawing.pointerId) return
      e.stopPropagation()
      const d = drawing
      drawing = null
      const long = Math.hypot(d.end.x - d.start.x, d.end.y - d.start.y) >= GRID
      if (long) {
        ws.endTransient(true)
        ws.setSelection(new Set([d.id]))
        return
      }
      ws.endTransient(false)
      if (d.tool === 'wire') return
      const part = createPart(d.tool, d.start, d.id)
      if (part) ws.addItem(part)
    }

    const onCancel = (e: PointerEvent) => {
      if (!drawing || e.pointerId !== drawing.pointerId) return
      e.stopPropagation()
      cancel()
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') cancel()
    }

    wrap.addEventListener('pointerdown', onDown, true)
    wrap.addEventListener('pointermove', onMove, true)
    wrap.addEventListener('pointerup', onUp, true)
    wrap.addEventListener('pointercancel', onCancel, true)
    wrap.addEventListener('lostpointercapture', onCancel, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', cancel)
    return () => {
      cancel()
      wrap.removeEventListener('pointerdown', onDown, true)
      wrap.removeEventListener('pointermove', onMove, true)
      wrap.removeEventListener('pointerup', onUp, true)
      wrap.removeEventListener('pointercancel', onCancel, true)
      wrap.removeEventListener('lostpointercapture', onCancel, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', cancel)
    }
  }, [ws, wrapRef])
}
