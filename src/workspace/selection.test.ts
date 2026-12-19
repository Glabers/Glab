import { describe, expect, it } from 'vitest'
import { demoAdapter, demoBoard } from './demo/demoAdapter'
import { boxSelect, drawOrder, hitTest, pressSelect, pruneSelection, selectAll } from './selection'

const doc = { items: demoBoard() }
const byId = new Map(doc.items.map((it) => [it.id, it]))
const ids = (s: ReadonlySet<string>) => [...s].sort()

describe('pressSelect', () => {
  it('replaces the selection when clicking an unselected item', () => {
    expect(ids(pressSelect(new Set(['a', 'b']), 'c', false))).toEqual(['c'])
  })

  it('keeps a multi-selection when pressing one of its items, so the group can be dragged', () => {
    const sel = new Set(['a', 'b'])
    expect(pressSelect(sel, 'a', false)).toBe(sel)
  })

  it('toggles with Shift', () => {
    expect(ids(pressSelect(new Set(['a']), 'b', true))).toEqual(['a', 'b'])
    expect(ids(pressSelect(new Set(['a', 'b']), 'b', true))).toEqual(['a'])
  })

  it('clears on empty space unless Shift is held', () => {
    expect(pressSelect(new Set(['a']), null, false).size).toBe(0)
    expect(ids(pressSelect(new Set(['a']), null, true))).toEqual(['a'])
  })
})

describe('selection over a board', () => {
  it('select all picks every item', () => {
    expect(selectAll(doc).size).toBe(doc.items.length)
  })

  it('prune drops ids that no longer exist and keeps the same set when nothing changed', () => {
    const sel = new Set(['block_1', 'gone'])
    expect(ids(pruneSelection(sel, doc))).toEqual(['block_1'])
    const ok = new Set(['block_1'])
    expect(pruneSelection(ok, doc)).toBe(ok)
  })

  it('box select takes items whose centre is inside and adds to the base', () => {
    // Box around the left block only (centre -120,0); links' centres are elsewhere.
    const box = { x: -170, y: -30, w: 100, h: 60 }
    expect(ids(boxSelect(new Set(), doc, box, demoAdapter, byId))).toEqual(['block_1'])
    expect(ids(boxSelect(new Set(['node_1']), doc, box, demoAdapter, byId))).toEqual(['block_1', 'node_1'])
  })

  it('hit test prefers parts over the links drawn under them', () => {
    const order = drawOrder(doc, demoAdapter)
    // node_1 sits on both links' ends.
    expect(hitTest(doc, order, { x: 0, y: -100 }, 2, demoAdapter, byId)?.id).toBe('node_1')
    expect(hitTest(doc, order, { x: -60, y: -50 }, 2, demoAdapter, byId)?.id).toBe('link_1')
    expect(hitTest(doc, order, { x: 500, y: 500 }, 2, demoAdapter, byId)).toBeNull()
  })
})
