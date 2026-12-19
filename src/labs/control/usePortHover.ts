import { useEffect, type RefObject } from 'react'
import { SELECT_TOOL, type WorkspaceApi } from '../../workspace'
import { drawState } from './labState'
import { hitPort, type ControlItem } from './model'
import { PORT_PICK_PX } from './portWiring'

/** Mouse hover over an output port: crosshair cursor and a highlighted port, so it reads as a place to drag from.
 * Dragging from the port is the adapter's press gesture (portWiring.ts). */
export function usePortHover(rootRef: RefObject<HTMLElement | null>, ws: WorkspaceApi<ControlItem>, redraw: () => void) {
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const onHover = (e: PointerEvent) => {
      const canvas = e.target
      if (e.pointerType !== 'mouse' || e.buttons !== 0 || !(canvas instanceof HTMLCanvasElement) || !canvas.classList.contains('ws-canvas')) return
      const { camera, view, tool } = ws.store.getState()
      const r = canvas.getBoundingClientRect()
      const p = { x: (e.clientX - r.left - view.w / 2) / camera.zoom + camera.x, y: (e.clientY - r.top - view.h / 2) / camera.zoom + camera.y }
      const hit = tool === SELECT_TOOL ? hitPort(ws.doc().items, p, PORT_PICK_PX / camera.zoom, 'out') : null
      const id = hit?.kind === 'out' ? hit.blockId : null
      canvas.style.cursor = id ? 'crosshair' : ''
      if (id !== drawState.hoverPort) {
        drawState.hoverPort = id
        redraw()
      }
    }
    root.addEventListener('pointermove', onHover)
    return () => root.removeEventListener('pointermove', onHover)
  }, [rootRef, ws, redraw])
}
