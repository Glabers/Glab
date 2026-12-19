/**
 * Snapshot undo over immutable values. A step stores a reference to the previous value, so unchanged
 * items are shared between steps instead of copied.
 */
export interface History<T> {
  readonly past: readonly T[]
  readonly present: T
  readonly future: readonly T[]
  /** Last coalescing commit; a following commit with the same key inside the window replaces it. */
  readonly coalesce: { key: string; at: number } | null
}

export const DEFAULT_HISTORY_LIMIT = 35
export const DEFAULT_COALESCE_MS = 800

export interface CommitOptions {
  /** Consecutive commits with the same key (typing in one field) collapse into one step. */
  coalesceKey?: string
  now?: number
  limit?: number
  coalesceMs?: number
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], coalesce: null }
}

export function commit<T>(h: History<T>, next: T, opts: CommitOptions = {}): History<T> {
  if (next === h.present) return h
  const now = opts.now ?? Date.now()
  const key = opts.coalesceKey
  const window = opts.coalesceMs ?? DEFAULT_COALESCE_MS
  const coalesce = key ? { key, at: now } : null

  if (key && h.coalesce && h.coalesce.key === key && now - h.coalesce.at <= window && h.past.length > 0) {
    return { past: h.past, present: next, future: [], coalesce }
  }
  const limit = opts.limit ?? DEFAULT_HISTORY_LIMIT
  const past = [...h.past, h.present]
  if (past.length > limit) past.splice(0, past.length - limit)
  return { past, present: next, future: [], coalesce }
}

/** Records `base -> next` as one step even though `present` moved through intermediate values (a drag). */
export function commitFrom<T>(h: History<T>, base: T, next: T, opts: CommitOptions = {}): History<T> {
  if (base === next) return { ...h, present: next }
  return commit({ ...h, present: base, coalesce: null }, next, opts)
}

export function undo<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h
  const present = h.past[h.past.length - 1]
  return { past: h.past.slice(0, -1), present, future: [h.present, ...h.future], coalesce: null }
}

export function redo<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), coalesce: null }
}
