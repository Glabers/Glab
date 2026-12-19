import { describe, expect, it } from 'vitest'
import { commit, commitFrom, createHistory, redo, undo } from './history'

describe('history', () => {
  it('undoes and redoes in order, and a new commit drops the redo branch', () => {
    let h = createHistory('a')
    h = commit(h, 'b')
    h = commit(h, 'c')
    h = undo(h)
    expect(h.present).toBe('b')
    h = undo(h)
    expect(h.present).toBe('a')
    h = redo(h)
    expect(h.present).toBe('b')
    h = commit(h, 'x')
    expect(h.future).toEqual([])
    expect(redo(h).present).toBe('x')
    expect(undo(h).present).toBe('b')
  })

  it('keeps at most `limit` steps, dropping the oldest', () => {
    let h = createHistory(0)
    for (let i = 1; i <= 40; i++) h = commit(h, i, { limit: 35 })
    expect(h.past).toHaveLength(35)
    expect(h.past[0]).toBe(5)
    for (let i = 0; i < 50; i++) h = undo(h)
    expect(h.present).toBe(5)
  })

  it('collapses edits with the same key inside the window into one step', () => {
    let h = createHistory('')
    h = commit(h, 'h', { coalesceKey: 'label', now: 0 })
    h = commit(h, 'he', { coalesceKey: 'label', now: 300 })
    h = commit(h, 'hel', { coalesceKey: 'label', now: 600 })
    expect(h.past).toEqual([''])
    expect(undo(h).present).toBe('')
  })

  it('starts a new step when the key changes or the window has passed', () => {
    let h = createHistory(0)
    h = commit(h, 1, { coalesceKey: 'a', now: 0 })
    h = commit(h, 2, { coalesceKey: 'b', now: 100 })
    h = commit(h, 3, { coalesceKey: 'b', now: 5000 })
    expect(h.past).toEqual([0, 1, 2])
  })

  it('does not merge a keyed edit into the step before an undo', () => {
    let h = createHistory(0)
    h = commit(h, 1, { coalesceKey: 'a', now: 0 })
    h = undo(h)
    h = commit(h, 2, { coalesceKey: 'a', now: 10 })
    expect(h.past).toEqual([0])
    expect(undo(h).present).toBe(0)
  })

  it('records a drag as one step from where it started', () => {
    let h = createHistory('start')
    h = { ...h, present: 'mid1' }
    h = { ...h, present: 'end' }
    h = commitFrom(h, 'start', 'end')
    expect(h.past).toEqual(['start'])
    expect(undo(h).present).toBe('start')
  })
})
