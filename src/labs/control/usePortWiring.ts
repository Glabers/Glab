import { useEffect, type RefObject } from 'react'
import { SELECT_TOOL, type Point, type WorkspaceApi } from '../../workspace'
import { commitItems } from './edit'
import { drawState } from './labState'
import { hitPort, withConnection, type ControlItem } from './model'

/** Port pick radius in screen pixels; fingers get more room. */
const PORT_PICK_PX = 10
const PORT_PICK_TOUCH_PX = 18

/**
 * Dragging from an output port to an input port draws a new line. The shared canvas has no port gesture, so this
 * listens in the capture phase on an ancestor and takes presses that land on an output port before the canvas sees
 * them; every other press goes on to the workspace (select, move, pan).
 */
export function usePortWiring(rootRef: RefObject<HTMLElement | null>, ws: WorkspaceApi<ControlItem>, redraw: () => void) {
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    let drag: { pointerId: number; from: string; canvas: HTMLCanvasElement; touch: boolean } | null = null

    const isCanvas = (t: EventTarget | null): t is HTMLCanvasElement => t instanceof HTMLCanvasElement && t.classList.contains('ws-canvas')
    const toWorld = (canvas: HTMLCanvasElement, e: PointerEvent): Point => {
      const r = canvas.getBoundingClientRect()
      const { camera, view } = ws.store.getState()
      return { x: (e.clientX - r.left - view.w / 2) / camera.zoom + camera.x, y: (e.clientY - r.top - view.h / 2) / camera.zoom + camera.y }
    }
    const tol = (touch: boolean) => (touch ? PORT_PICK_TOUCH_PX : PORT_PICK_PX) / ws.store.getState().camera.zoom

    const finish = (commit: boolean, e?: PointerEvent) => {
      const d = drag
      if (!d) return
      drag = null
      const target = commit && e ? hitPort(ws.doc().items, toWorld(d.canvas, e), tol(d.touch), 'in') : null
      drawState.draft = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onBlur)
      if (target?.kind === 'in') {
        const next = withConnection(ws.doc().items, d.from, target.blockId, target.port, ws.newId('conn'))
        if (next) commitItems(ws, next)
      }
      redraw()
    }

    function onMove(e: PointerEvent) {
      if (!drag || e.pointerId !== drag.pointerId) return
      const p = toWorld(drag.canvas, e)
      const hit = hitPort(ws.doc().items, p, tol(drag.touch), 'in')
      drawState.draft = { from: drag.from, to: p, target: hit?.kind === 'in' && hit.blockId !== drag.from ? { blockId: hit.blockId, port: hit.port } : null }
      redraw()
    }
    function onUp(e: PointerEvent) {
      if (drag && e.pointerId === drag.pointerId) finish(true, e)
    }
    function onCancel(e: PointerEvent) {
      if (drag && e.pointerId === drag.pointerId) finish(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.code !== 'Escape') return
      e.stopPropagation()
      finish(false)
    }
    function onBlur() {
      finish(false)
    }

    const onDown = (e: PointerEvent) => {
      if (drag || e.button !== 0 || !isCanvas(e.target) || ws.busy()) return
      if (ws.store.getState().tool !== SELECT_TOOL) return
      const touch = e.pointerType === 'touch'
      const hit = hitPort(ws.doc().items, toWorld(e.target, e), tol(touch), 'out')
      if (hit?.kind !== 'out') return
      // Keep the press from the canvas: it would start moving the block instead.
      e.stopPropagation()
      e.preventDefault()
      drag = { pointerId: e.pointerId, from: hit.blockId, canvas: e.target, touch }
      drawState.draft = { from: hit.blockId, to: toWorld(e.target, e), target: null }
      drawState.hoverPort = null
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
      window.addEventListener('keydown', onKey, true)
      window.addEventListener('blur', onBlur)
      redraw()
    }

    // Mouse hover over an output port: crosshair cursor and a highlighted port.
    const onHover = (e: PointerEvent) => {
      if (drag || e.pointerType !== 'mouse' || e.buttons !== 0 || !isCanvas(e.target)) return
      const hit = ws.store.getState().tool === SELECT_TOOL ? hitPort(ws.doc().items, toWorld(e.target, e), tol(false), 'out') : null
      const id = hit?.kind === 'out' ? hit.blockId : null
      e.target.style.cursor = id ? 'crosshair' : ''
      if (id !== drawState.hoverPort) {
        drawState.hoverPort = id
        redraw()
      }
    }

    root.addEventListener('pointerdown', onDown, true)
    root.addEventListener('pointermove', onHover)
    return () => {
      finish(false)
      root.removeEventListener('pointerdown', onDown, true)
      root.removeEventListener('pointermove', onHover)
    }
  }, [rootRef, ws, redraw])
}
