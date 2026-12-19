import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// jsdom has no canvas backend; the workspace skips drawing when there is no context.
// Engine tests run in the node environment, where HTMLCanvasElement doesn't exist.
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
}

afterEach(() => {
  cleanup()
  // Node-environment tests have no window; touching localStorage there prints a Node warning.
  if (typeof window === 'undefined') return
  try {
    localStorage.clear()
  } catch {
    // storage unavailable in this environment; nothing to reset
  }
})
