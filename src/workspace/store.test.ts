import { beforeEach, describe, expect, it } from 'vitest'
import { demoAdapter, demoBoard, type DemoBlock, type DemoItem, type DemoLink } from './demo/demoAdapter'
import { PASTE_OFFSET } from './edit'
import { createWorkspace } from './store'
import { resetUi, uiStore } from './uiStore'

function setup() {
  let t = 0
  const ws = createWorkspace(demoAdapter, { initialItems: demoBoard(), now: () => (t += 10_000) })
  return ws
}

const item = (ws: ReturnType<typeof setup>, id: string) => ws.doc().items.find((it) => it.id === id)
const block = (ws: ReturnType<typeof setup>, id: string) => item(ws, id) as DemoBlock
const ids = (items: readonly DemoItem[]) => items.map((it) => it.id).sort()

beforeEach(() => resetUi())

describe('undo covers every board edit', () => {
  it('a drag recorded through the transient API is one undo step', () => {
    const ws = setup()
    ws.beginTransient()
    for (const dx of [20, 40, 60]) {
      ws.setTransient({ items: ws.doc().items.map((it) => (it.id === 'block_1' ? demoAdapter.translate(demoBoard()[0], dx, 0) : it)) })
    }
    ws.endTransient(true)
    expect(block(ws, 'block_1').x).toBe(-60)
    ws.undo()
    expect(block(ws, 'block_1').x).toBe(-120)
    ws.redo()
    expect(block(ws, 'block_1').x).toBe(-60)
  })

  it('a cancelled drag leaves no step and restores the start', () => {
    const ws = setup()
    ws.beginTransient()
    ws.setTransient({ items: [] })
    ws.endTransient(false)
    expect(ws.doc().items).toHaveLength(5)
    expect(ws.store.getState().history.past).toHaveLength(0)
  })

  it('rotation is undoable', () => {
    const ws = setup()
    ws.setSelection(new Set(['block_1']))
    expect(ws.rotateSelection()).toBe(true)
    expect(block(ws, 'block_1').rot).toBe(90)
    ws.undo()
    expect(block(ws, 'block_1').rot).toBe(0)
  })

  it('parameter edits are undoable, and typing in one field is one step', () => {
    let t = 0
    const ws = createWorkspace(demoAdapter, { initialItems: demoBoard(), now: () => (t += 100) })
    for (const label of ['A', 'AB', 'ABC']) {
      ws.updateItem('block_1', (it) => ({ ...(it as DemoBlock), label }), { coalesceKey: 'block_1:label' })
    }
    ws.updateItem('block_1', (it) => ({ ...(it as DemoBlock), value: 5 }), { coalesceKey: 'block_1:value' })
    ws.undo()
    expect(block(ws, 'block_1')).toMatchObject({ label: 'ABC', value: 1000 })
    ws.undo()
    expect(block(ws, 'block_1').label).toBe('R1')
  })

  it('loading or clearing the board is undoable', () => {
    const ws = setup()
    ws.setItems([])
    expect(ws.doc().items).toHaveLength(0)
    ws.undo()
    expect(ws.doc().items).toHaveLength(5)
  })

  it('placing a part is undoable and selects it', () => {
    const ws = setup()
    const created = ws.createAt('block', { x: 203, y: 197 })
    expect(created).toMatchObject({ x: 200, y: 200 })
    expect([...ws.store.getState().selection]).toEqual([created!.id])
    ws.undo()
    expect(item(ws, created!.id)).toBeUndefined()
  })

  it('undo drops selected ids that no longer exist', () => {
    const ws = setup()
    const created = ws.createAt('node', { x: 0, y: 200 })!
    ws.undo()
    expect(ws.store.getState().selection.has(created.id)).toBe(false)
  })
})

describe('edits during a drag and edits that change nothing', () => {
  it('refuses rotate, delete and paste while a drag is in progress, leaving one clean step', () => {
    const ws = setup()
    ws.setSelection(new Set(['block_1']))
    ws.copy()
    ws.beginTransient()
    ws.setTransient({ items: ws.doc().items.map((it) => (it.id === 'block_1' ? demoAdapter.translate(it, 20, 0) : it)) })
    expect(ws.rotateSelection()).toBe(false)
    expect(ws.deleteSelection()).toBe(0)
    expect(ws.paste()).toBe(0)
    ws.endTransient(true)
    expect(ws.store.getState().history.past).toHaveLength(1)
    expect(block(ws, 'block_1')).toMatchObject({ x: -100, rot: 0 })
    ws.undo()
    expect(block(ws, 'block_1')).toMatchObject({ x: -120, rot: 0 })
  })

  it('a drag that moves nothing (only a link, or back to the start) leaves no undo step', () => {
    const ws = setup()
    const start = ws.doc().items
    ws.beginTransient()
    ws.setTransient({ items: start.map((it) => (it.type === 'link' ? demoAdapter.translate(it, 20, 0) : it)) })
    ws.endTransient(true)
    ws.beginTransient()
    ws.setTransient({ items: start.map((it) => demoAdapter.translate(it, 20, 0)) })
    ws.setTransient({ items: [...start] })
    ws.endTransient(true)
    expect(ws.store.getState().history.past).toHaveLength(0)
  })

  it('keeps the chosen preset per lab, and clears it when the board is cleared', () => {
    const ws = setup()
    ws.setPreset('pair')
    expect(ws.store.getState().presetId).toBe('pair')
    ws.setItems([])
    expect(ws.store.getState().presetId).toBe('')
  })

  it('clearing an already empty board leaves no undo step', () => {
    const ws = setup()
    ws.setItems([])
    ws.setItems([])
    expect(ws.store.getState().history.past).toHaveLength(1)
  })
})

describe('delete', () => {
  it('removes the selection and the links attached to it, as one step', () => {
    const ws = setup()
    ws.setSelection(new Set(['node_1']))
    expect(ws.deleteSelection()).toBe(3)
    expect(ids(ws.doc().items)).toEqual(['block_1', 'block_2'])
    expect(ws.store.getState().selection.size).toBe(0)
    ws.undo()
    expect(ws.doc().items).toHaveLength(5)
  })
})

describe('clipboard', () => {
  it('copies the selection plus only the links between selected items', () => {
    const ws = setup()
    ws.setSelection(new Set(['block_1', 'node_1']))
    expect(ws.copy()).toBe(3)
    expect(ids(uiStore.getState().clipboard!.items as DemoItem[])).toEqual(['block_1', 'link_1', 'node_1'])
  })

  it('pastes copies with new ids, links pointing at the copies, and selects them', () => {
    const ws = setup()
    ws.setSelection(new Set(['block_1', 'node_1']))
    ws.copy()
    expect(ws.paste()).toBe(3)
    const pasted = ws.selectedItems()
    expect(pasted).toHaveLength(3)
    const pastedIds = new Set(pasted.map((it) => it.id))
    for (const id of ['block_1', 'node_1', 'link_1']) expect(pastedIds.has(id)).toBe(false)
    const link = pasted.find((it) => it.type === 'link') as DemoLink
    expect(pastedIds.has(link.from) && pastedIds.has(link.to)).toBe(true)
    expect(ws.doc().items).toHaveLength(8)
  })

  it('each paste of the same clip lands one offset further', () => {
    const ws = setup()
    ws.setSelection(new Set(['block_1']))
    ws.copy()
    ws.paste()
    expect((ws.selectedItems()[0] as DemoBlock).x).toBe(-120 + PASTE_OFFSET)
    ws.paste()
    expect((ws.selectedItems()[0] as DemoBlock).x).toBe(-120 + 2 * PASTE_OFFSET)
  })

  it('cut removes the items in one undo step and can be pasted back', () => {
    const ws = setup()
    ws.setSelection(new Set(['block_2']))
    expect(ws.cut()).toBe(1)
    expect(item(ws, 'block_2')).toBeUndefined()
    expect(item(ws, 'link_2')).toBeUndefined()
    ws.undo()
    expect(ws.doc().items).toHaveLength(5)
    ws.redo()
    expect(ws.paste()).toBe(1)
  })

  it('does not paste a clip copied in another lab', () => {
    const ws = setup()
    const other = createWorkspace({ ...demoAdapter, labId: 'digital' }, { initialItems: demoBoard() })
    other.setSelection(new Set(['block_1']))
    other.copy()
    expect(ws.paste()).toBe(0)
    expect(ws.doc().items).toHaveLength(5)
  })

  it('duplicate copies in place without replacing the clipboard', () => {
    const ws = setup()
    ws.setSelection(new Set(['node_1']))
    ws.copy()
    ws.setSelection(new Set(['block_1']))
    expect(ws.duplicate()).toBe(1)
    expect((ws.selectedItems()[0] as DemoBlock).x).toBe(-120 + PASTE_OFFSET)
    expect(ids(uiStore.getState().clipboard!.items as DemoItem[])).toEqual(['node_1'])
  })

  it('a pasted copy never reuses an id even after earlier ids were deleted', () => {
    const ws = setup()
    ws.setSelection(new Set(['block_2']))
    ws.deleteSelection()
    ws.setSelection(new Set(['block_1']))
    ws.copy()
    ws.paste()
    ws.paste()
    const pasted = ws.doc().items.slice(-2).map((it) => it.id)
    expect(pasted).not.toContain('block_2')
    const all = ws.doc().items.map((it) => it.id)
    expect(new Set(all).size).toBe(all.length)
  })

  it('new ids never repeat in a session, across undo and loading another board', () => {
    const ws = setup()
    const first = ws.createAt('node', { x: 0, y: 200 })!.id
    ws.undo()
    ws.setItems([{ id: 'block_1', type: 'block', x: 0, y: 0, rot: 0, label: 'X', value: 1 }])
    const second = ws.createAt('node', { x: 0, y: 200 })!.id
    expect(second).not.toBe(first)
    expect(second).not.toBe('node_1')
  })

  it('cut removes what it copied plus wires attached to it, and keeps a selected wire it did not copy', () => {
    const ws = setup()
    // link_1 joins block_1 and node_1, neither selected, so it is not copied.
    ws.setSelection(new Set(['link_1', 'block_2']))
    expect(ws.cut()).toBe(1)
    expect(ids(uiStore.getState().clipboard!.items as DemoItem[])).toEqual(['block_2'])
    expect(item(ws, 'block_2')).toBeUndefined()
    expect(item(ws, 'link_2')).toBeUndefined()
    expect(item(ws, 'link_1')).toBeDefined()
  })
})

describe('editing several items as one step', () => {
  it('editItems records one undo step and keeps the chosen preset', () => {
    const ws = setup()
    ws.setPreset('pair')
    const next = ws.doc().items.map((it) => (it.type === 'block' ? demoAdapter.translate(it, 20, 0) : it))
    expect(ws.editItems(next)).toBe(true)
    expect(block(ws, 'block_1').x).toBe(-100)
    expect(block(ws, 'block_2').x).toBe(140)
    expect(ws.store.getState().presetId).toBe('pair')
    expect(ws.store.getState().history.past).toHaveLength(1)
    ws.undo()
    expect(block(ws, 'block_1').x).toBe(-120)
    expect(block(ws, 'block_2').x).toBe(120)
  })

  it('editItems is refused mid-drag and adds nothing when nothing changed', () => {
    const ws = setup()
    expect(ws.editItems([...ws.doc().items])).toBe(false)
    ws.beginTransient()
    expect(ws.editItems([])).toBe(false)
    ws.endTransient(false)
    expect(ws.doc().items).toHaveLength(5)
    expect(ws.store.getState().history.past).toHaveLength(0)
  })
})

describe('board replaced event', () => {
  it('fires once with the new items when the whole board is replaced', () => {
    const ws = setup()
    const seen: number[] = []
    ws.onBoardReplaced((items) => seen.push(items.length))
    ws.setItems([])
    expect(seen).toEqual([0])
  })

  it('does not fire for ordinary edits, undo, refused or unchanged replaces', () => {
    const ws = setup()
    let calls = 0
    ws.onBoardReplaced(() => calls++)
    ws.updateItem('block_1', (it) => demoAdapter.translate(it, 20, 0))
    ws.editItems(ws.doc().items.slice(1))
    ws.undo()
    ws.setItems(ws.doc().items)
    ws.beginTransient()
    ws.setItems([])
    ws.endTransient(false)
    expect(calls).toBe(0)
  })

  it('stops after unsubscribing', () => {
    const ws = setup()
    let calls = 0
    const off = ws.onBoardReplaced(() => calls++)
    off()
    ws.setItems([])
    expect(calls).toBe(0)
  })
})
