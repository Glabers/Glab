import { clamp } from './geometry'
import type { DockMode } from './uiStore'

/** Below this width the side panels become overlays (as in the prototype). */
export const NARROW_QUERY = '(max-width: 1080px)'
export const DOCK_MIN_PX = 120
export const DOCK_HEADER_PX = 38

export function isNarrow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches
}

export function subscribeNarrow(cb: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(NARROW_QUERY)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}

/** Dock height in px for a mode, given the window size (same rules as the prototype). */
export function dockHeight(mode: DockMode, customPx: number, winW: number, winH: number): number {
  const maxAllow = Math.max(240, winH - 92)
  const normal = Math.min(maxAllow, winW <= 1080 ? 192 : 210)
  switch (mode) {
    case 'normal':
      return normal
    case 'expanded':
      return Math.min(maxAllow, Math.max(330, Math.round(winH * 0.52)))
    case 'max':
      return Math.min(maxAllow, Math.round(winH * 0.8))
    case 'custom':
      return clamp(Math.round(Number.isFinite(customPx) ? customPx : normal), DOCK_MIN_PX, maxAllow)
  }
}
