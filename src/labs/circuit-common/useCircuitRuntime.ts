import { useEffect, useRef, useSyncExternalStore } from 'react'
import { uiStore, useUi, type WorkspaceApi } from '../../workspace'
import type { Part } from './geometry'
import type { CircuitRuntime } from './runtime'

/**
 * Drives the lab's simulation while the lab is on screen: follows the board, steps once per animation frame
 * while running, and resets on the reset button and when a preset is loaded.
 */
export function useCircuitLoop(ws: WorkspaceApi<Part>, rt: CircuitRuntime, redraw: () => void) {
  const resetToken = useUi((s) => s.resetToken)

  useEffect(() => {
    rt.setParts(ws.doc().items)
    const unsub = ws.store.subscribe((s, prev) => {
      if (s.history.present !== prev.history.present) rt.setParts(s.history.present.items)
      if (s.presetId !== prev.presetId && s.presetId) rt.restart()
    })
    const unsubRt = rt.subscribe(redraw)
    let last = performance.now()
    let raf = requestAnimationFrame(function frame(now: number) {
      raf = requestAnimationFrame(frame)
      const dt = (now - last) / 1000
      last = now
      const u = uiStore.getState()
      if (u.running) rt.step(dt, u.speed)
    })
    return () => {
      cancelAnimationFrame(raf)
      unsub()
      unsubRt()
    }
  }, [ws, rt, redraw])

  // Reset presses while this lab is open; a press made in another lab doesn't reach this one.
  const seenToken = useRef(resetToken)
  useEffect(() => {
    if (resetToken === seenToken.current) return
    seenToken.current = resetToken
    rt.reset()
  }, [rt, resetToken])
}

/** Re-renders at the runtime's notification rate (a few times a second while running). */
export function useRuntimeVersion(rt: CircuitRuntime): number {
  return useSyncExternalStore(rt.subscribe, rt.getVersion)
}
