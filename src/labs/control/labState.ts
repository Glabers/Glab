import { createStore } from 'zustand/vanilla'
import { useStore } from 'zustand'
import type { Point } from '../../workspace'

export type PlotView = 'time' | 'pz' | 'bode'

/** Control-lab UI state that lives outside the board: kept across tab switches, not saved or undone. */
export interface LabUiState {
  plot: PlotView
  live: boolean
  /** Reference level in live mode (0 or 1). */
  stepValue: 0 | 1
  /** Output value of each block, for line colours, the scope readout and the hover card. */
  signals: Readonly<Record<string, number>>
}

export const labStore = createStore<LabUiState>(() => ({ plot: 'time', live: false, stepValue: 1, signals: {} }))

export function useLab<T>(selector: (s: LabUiState) => T): T {
  return useStore(labStore, selector)
}

/** A line being dragged out of an output port; drawn by the canvas, not part of the board. */
export interface WireDraft {
  from: string
  to: Point
  /** Input port under the pointer, if any. */
  target: { blockId: string; port: number } | null
}

/** Mutable drawing state read by the adapter every frame; changes are pushed to the canvas with a redraw. */
export const drawState: { draft: WireDraft | null; hoverPort: string | null; flowPhase: number; lastTime: number } = {
  draft: null,
  hoverPort: null,
  flowPhase: 0,
  lastTime: -1,
}
