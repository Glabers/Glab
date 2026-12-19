import { describe, expect, it, vi } from 'vitest'
import { isNarrow, NARROW_QUERY, subscribeNarrow } from '../workspace/layout'
import { fireMediaChange, mediaListenerCount, setNarrow } from './matchMedia'

describe('shared matchMedia mock', () => {
  it('every test starts with a desktop-width window, without mocking it itself', () => {
    expect(window.matchMedia(NARROW_QUERY).matches).toBe(false)
    expect(isNarrow()).toBe(false)
  })

  it('a test can ask for a narrow window and fire media changes', () => {
    setNarrow(true)
    expect(isNarrow()).toBe(true)
    const cb = vi.fn()
    const off = subscribeNarrow(cb)
    fireMediaChange((q) => q === NARROW_QUERY)
    expect(cb).toHaveBeenCalledTimes(1)
    off()
    expect(mediaListenerCount()).toBe(0)
  })

  it('the narrow setting does not leak into the next test', () => {
    expect(isNarrow()).toBe(false)
  })
})
