import { createStore } from 'zustand/vanilla'
import { useStore } from 'zustand'
import type { WorkspaceItem } from './types'
import type { Clip } from './edit'

export const SPEED_MIN = 0.2
export const SPEED_MAX = 3
export const SPEED_STEP = 0.2
const TOAST_MS = 2400

export type DockMode = 'normal' | 'expanded' | 'max' | 'custom'

export interface Toast {
  id: number
  text: string
}

/** State shared by every lab: simulation controls, panels, dock, clipboard and toasts. */
export interface UiState {
  running: boolean
  speed: number
  showFlow: boolean
  electronFlow: boolean
  /** Bumped by the reset button; labs watch it and reset their simulation time. */
  resetToken: number

  paletteOpen: boolean
  inspectorOpen: boolean
  dockCollapsed: boolean
  dockMode: DockMode
  /** Height chosen by dragging; used when dockMode is 'custom'. */
  dockCustomPx: number
  installOpen: boolean
  /** Last screen width class the panels were laid out for; null until a workspace first mounts. */
  layoutNarrow: boolean | null

  clipboard: Clip<WorkspaceItem> | null
  pasteCount: number
  toasts: Toast[]
}

const initial: UiState = {
  running: true,
  speed: 1,
  showFlow: true,
  electronFlow: false,
  resetToken: 0,
  paletteOpen: true,
  inspectorOpen: true,
  dockCollapsed: false,
  dockMode: 'normal',
  dockCustomPx: 210,
  installOpen: false,
  layoutNarrow: null,
  clipboard: null,
  pasteCount: 0,
  toasts: [],
}

export const uiStore = createStore<UiState>(() => ({ ...initial }))

export function useUi<T>(selector: (s: UiState) => T): T {
  return useStore(uiStore, selector)
}

/** Test helper: back to the initial state. */
export function resetUi() {
  for (const t of toastTimers.values()) clearTimeout(t)
  toastTimers.clear()
  uiStore.setState({ ...initial, toasts: [] }, true)
}

let toastSeq = 0
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>()

export function showToast(text: string) {
  const id = ++toastSeq
  uiStore.setState((s) => ({ toasts: [...s.toasts, { id, text }] }))
  toastTimers.set(
    id,
    setTimeout(() => {
      toastTimers.delete(id)
      uiStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
    }, TOAST_MS),
  )
}

export const ui = {
  togglePlay: () => uiStore.setState((s) => ({ running: !s.running })),
  setSpeed: (v: number) => {
    const n = Number.isFinite(v) ? v : 1
    uiStore.setState({ speed: Math.min(SPEED_MAX, Math.max(SPEED_MIN, n)) })
  },
  resetSim: () => uiStore.setState((s) => ({ resetToken: s.resetToken + 1 })),
  toggleFlow: () => uiStore.setState((s) => ({ showFlow: !s.showFlow })),
  toggleElectronFlow: () => uiStore.setState((s) => ({ electronFlow: !s.electronFlow })),

  /** On narrow screens the panels are overlays, so opening one closes the other. */
  setPaletteOpen: (open: boolean, narrow = false) =>
    uiStore.setState((s) => ({ paletteOpen: open, inspectorOpen: open && narrow ? false : s.inspectorOpen })),
  setInspectorOpen: (open: boolean, narrow = false) =>
    uiStore.setState((s) => ({ inspectorOpen: open, paletteOpen: open && narrow ? false : s.paletteOpen })),
  closePanels: () => uiStore.setState({ paletteOpen: false, inspectorOpen: false }),
  /** Overlay panels start closed on a narrow screen and close when the window turns narrow; switching labs keeps them. */
  syncLayout: (narrow: boolean) => {
    const s = uiStore.getState()
    if (s.layoutNarrow === narrow) return
    uiStore.setState(narrow ? { layoutNarrow: narrow, paletteOpen: false, inspectorOpen: false } : { layoutNarrow: narrow })
  },

  setDock: (patch: Partial<Pick<UiState, 'dockCollapsed' | 'dockMode' | 'dockCustomPx'>>) => uiStore.setState(patch),
  setInstallOpen: (open: boolean) => uiStore.setState({ installOpen: open }),
}
