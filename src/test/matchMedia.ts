import { NARROW_QUERY } from '../workspace/layout'

interface Listener {
  query: string
  cb: () => void
}

let narrow = false
const listeners: Listener[] = []

/** Shared window.matchMedia for every test. jsdom's own counts its 1024 px window as narrow (panels closed); this
 * reports a desktop window unless a test calls setNarrow(true) before rendering. */
export function installMatchMedia() {
  narrow = false
  listeners.length = 0
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query === NARROW_QUERY && narrow
    },
    media: query,
    onchange: null,
    addEventListener: (_: string, cb: () => void) => listeners.push({ query, cb }),
    removeEventListener: (_: string, cb: () => void) => {
      const i = listeners.findIndex((l) => l.query === query && l.cb === cb)
      if (i >= 0) listeners.splice(i, 1)
    },
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

export function setNarrow(value: boolean) {
  narrow = value
}

/** Calls the change listeners of every query that passes `filter` (a pixel-ratio change, a resize across 1080 px). */
export function fireMediaChange(filter: (query: string) => boolean) {
  for (const l of listeners.filter((l) => filter(l.query))) l.cb()
}

export function mediaListenerCount(): number {
  return listeners.length
}
