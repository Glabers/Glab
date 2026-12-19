import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetUi, showToast, ui, uiStore } from './uiStore'

beforeEach(() => resetUi())

describe('panel layout', () => {
  it('closes both panels the first time a narrow layout is seen', () => {
    ui.syncLayout(true)
    expect(uiStore.getState()).toMatchObject({ paletteOpen: false, inspectorOpen: false })
  })

  it('keeps a panel the user opened when another lab mounts on the same narrow screen', () => {
    ui.syncLayout(true)
    ui.setPaletteOpen(true, true)
    ui.syncLayout(true)
    expect(uiStore.getState().paletteOpen).toBe(true)
  })

  it('closes the panels when a wide window becomes narrow, and leaves them when it widens', () => {
    ui.syncLayout(false)
    expect(uiStore.getState().paletteOpen).toBe(true)
    ui.syncLayout(true)
    expect(uiStore.getState().paletteOpen).toBe(false)
    ui.setInspectorOpen(true, true)
    ui.syncLayout(false)
    expect(uiStore.getState().inspectorOpen).toBe(true)
  })
})

describe('simulation controls', () => {
  it('clamps speed to 0.2-3.0 and falls back to 1 for a bad value', () => {
    ui.setSpeed(10)
    expect(uiStore.getState().speed).toBe(3)
    ui.setSpeed(0)
    expect(uiStore.getState().speed).toBe(0.2)
    ui.setSpeed(Number.NaN)
    expect(uiStore.getState().speed).toBe(1)
  })

  it('reset bumps a token labs can watch', () => {
    ui.resetSim()
    ui.resetSim()
    expect(uiStore.getState().resetToken).toBe(2)
  })
})

describe('toasts', () => {
  it('disappear on their own after a short time', () => {
    vi.useFakeTimers()
    try {
      showToast('hello')
      expect(uiStore.getState().toasts.map((t) => t.text)).toEqual(['hello'])
      vi.advanceTimersByTime(2500)
      expect(uiStore.getState().toasts).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})
