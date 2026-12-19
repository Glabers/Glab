import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import { installMatchMedia } from './matchMedia'

// jsdom has no canvas backend; the workspace skips drawing when there is no context.
// Engine tests run in the node environment, where HTMLCanvasElement doesn't exist.
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
}

const realMatchMedia = typeof window === 'undefined' ? undefined : window.matchMedia

beforeEach(() => {
  if (typeof window !== 'undefined') installMatchMedia()
})

afterEach(() => {
  cleanup()
  // Node-environment tests have no window; touching localStorage there prints a Node warning.
  if (typeof window === 'undefined') return
  if (realMatchMedia) window.matchMedia = realMatchMedia
  try {
    localStorage.clear()
  } catch {
    // storage unavailable in this environment; nothing to reset
  }
})
