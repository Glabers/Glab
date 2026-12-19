import { beforeEach, describe, expect, it } from 'vitest'
import { demoAdapter, demoBoard, type DemoBlock, type DemoItem, type DemoNode } from './demo/demoAdapter'
import { GestureController, TOUCH_BOX_HOLD_MS, type PointerInput } from './gestures'
import { createWorkspace } from './store'

// View 400x400 with the camera at the origin, zoom 1: world (x, y) is at screen (x + 200, y + 200).
const VIEW = { w: 400, h: 400 }
let clock = 0

function setup() {
  const ws = createWorkspace(demoAdapter, { initialItems: demoBoard() })
  ws.setView(VIEW)
  const g = new GestureController(ws, { now: () => clock })
  return { ws, g }
}

function ptr(x: number, y: number, over: Partial<PointerInput> = {}): PointerInput {
  return { id: 1, sx: x + 200, sy: y + 200, button: 0, shift: false, pointerType: 'mouse', ...over }
}

const blockAt = (ws: ReturnType<typeof setup>['ws'], id: string) => ws.doc().items.find((it) => it.id === id) as DemoBlock

beforeEach(() => {
  clock = 0
})

describe('mouse', () => {
  it('drags a part with grid snap and records the whole drag as one undo step', () => {
    const { ws, g } = setup()
    g.down(ptr(-120, 0))
    g.move(ptr(-110, 3))
    g.move(ptr(-87, 8))
    g.up(ptr(-87, 8))
    expect(blockAt(ws, 'block_1')).toMatchObject({ x: -80, y: 0 })
    expect(ws.store.getState().history.past).toHaveLength(1)
    ws.undo()
    expect(blockAt(ws, 'block_1')).toMatchObject({ x: -120, y: 0 })
  })

  it('dragging a part away and back to where it started leaves no undo step', () => {
    const { ws, g } = setup()
    g.down(ptr(-120, 0))
    g.move(ptr(-80, 0))
    g.move(ptr(-121, 2))
    g.up(ptr(-121, 2))
    expect(blockAt(ws, 'block_1')).toMatchObject({ x: -120, y: 0 })
    expect(ws.store.getState().history.past).toHaveLength(0)
  })

  it('moves the whole selected group when dragging one of its items', () => {
    const { ws, g } = setup()
    ws.setSelection(new Set(['block_1', 'block_2']))
    g.down(ptr(-120, 0))
    g.move(ptr(-120, 40))
    g.up(ptr(-120, 40))
    expect(blockAt(ws, 'block_1').y).toBe(40)
    expect(blockAt(ws, 'block_2').y).toBe(40)
  })

  it('a click without moving selects only the clicked item and leaves no undo step', () => {
    const { ws, g } = setup()
    ws.setSelection(new Set(['block_1', 'block_2']))
    g.down(ptr(-120, 0))
    g.up(ptr(-120, 0))
    expect([...ws.store.getState().selection]).toEqual(['block_1'])
    expect(ws.store.getState().history.past).toHaveLength(0)
  })

  it('a click activates an item (toggles the node) as an undoable edit', () => {
    const { ws, g } = setup()
    g.down(ptr(0, -100))
    g.up(ptr(0, -100))
    expect((ws.doc().items.find((it) => it.id === 'node_1') as DemoNode).on).toBe(false)
    ws.undo()
    expect((ws.doc().items.find((it) => it.id === 'node_1') as DemoNode).on).toBe(true)
  })

  it('dragging on empty space box-selects', () => {
    const { ws, g } = setup()
    g.down(ptr(-180, -40))
    g.move(ptr(-60, 40))
    expect(ws.store.getState().box).not.toBeNull()
    g.up(ptr(-60, 40))
    expect([...ws.store.getState().selection]).toEqual(['block_1'])
    expect(ws.store.getState().box).toBeNull()
  })

  it('right-button drag pans the camera', () => {
    const { ws, g } = setup()
    g.down(ptr(0, 0, { button: 2 }))
    g.move(ptr(50, 30, { button: 2 }))
    g.up(ptr(50, 30, { button: 2 }))
    expect(ws.store.getState().camera).toMatchObject({ x: -50, y: -30 })
  })

  it('wheel zooms around the cursor, keeping the world point under it', () => {
    const { ws, g } = setup()
    g.wheel(300, 200, -100) // one notch up, at world (100, 0)
    const cam = ws.store.getState().camera
    expect(cam.zoom).toBeCloseTo(1.1)
    expect((300 - 200) / cam.zoom + cam.x).toBeCloseTo(100)
  })

  it('wheel zoom follows the scroll amount, and a horizontal scroll does not zoom', () => {
    const { ws, g } = setup()
    g.wheel(200, 200, 0)
    expect(ws.store.getState().camera.zoom).toBe(1)
    g.wheel(200, 200, 10) // a small trackpad step
    const z = ws.store.getState().camera.zoom
    expect(z).toBeLessThan(1)
    expect(z).toBeGreaterThan(1 / 1.1)
  })

  it('with a palette tool, dragging pans instead of box-selecting or placing', () => {
    const { ws, g } = setup()
    ws.setTool('node')
    g.down(ptr(-180, -40))
    g.move(ptr(-60, 40))
    g.up(ptr(-60, 40))
    expect(ws.store.getState().selection.size).toBe(0)
    expect(ws.store.getState().box).toBeNull()
    expect(ws.doc().items).toHaveLength(5)
    expect(ws.store.getState().camera).toMatchObject({ x: -120, y: -80 })
  })

  it('reset forgets fingers whose up event never arrived, so the next touch is not a pinch', () => {
    const { g } = setup()
    g.down(ptr(0, 100, { id: 1, pointerType: 'touch' }))
    g.reset()
    g.down(ptr(0, 100, { id: 2, pointerType: 'touch' }))
    expect(g.mode).not.toBe('pinch')
  })

  it('with a palette tool, a click on the board places a part', () => {
    const { ws, g } = setup()
    ws.setTool('node')
    g.down(ptr(0, 160))
    g.up(ptr(0, 160))
    expect(ws.doc().items).toHaveLength(6)
    expect(ws.selectedItems()[0]).toMatchObject({ type: 'node', x: 0, y: 160 })
  })
})

describe('touch', () => {
  const touch = (x: number, y: number, id = 1) => ptr(x, y, { id, pointerType: 'touch' })

  it('a one-finger drag on empty space pans instead of box-selecting', () => {
    const { ws, g } = setup()
    g.down(touch(0, 100))
    g.move(touch(40, 120))
    g.up(touch(40, 120))
    expect(ws.store.getState().camera).toMatchObject({ x: -40, y: -20 })
    expect(ws.store.getState().selection.size).toBe(0)
  })

  it('press and hold, then drag, box-selects', () => {
    const { ws, g } = setup()
    g.down(touch(-180, -40))
    clock = TOUCH_BOX_HOLD_MS
    g.move(touch(-60, 40))
    g.up(touch(-60, 40))
    expect([...ws.store.getState().selection]).toEqual(['block_1'])
    expect(ws.store.getState().camera).toMatchObject({ x: 0, y: 0 })
  })

  it('a one-finger drag on a part moves it', () => {
    const { ws, g } = setup()
    g.down(touch(120, 0))
    g.move(touch(160, 0))
    g.up(touch(160, 0))
    expect(blockAt(ws, 'block_2').x).toBe(160)
  })

  it('two fingers pinch-zoom and pan, and cancel a move already in progress', () => {
    const { ws, g } = setup()
    g.down(touch(120, 0, 1))
    g.move(touch(160, 0, 1))
    g.down(touch(-100, 0, 2))
    expect(blockAt(ws, 'block_2').x).toBe(120)
    // Fingers move apart symmetrically: zoom doubles around the midpoint, no pan.
    g.move(touch(160 + 130, 0, 1))
    g.move(touch(-100 - 130, 0, 2))
    const cam = ws.store.getState().camera
    expect(cam.zoom).toBeCloseTo(2)
    g.up(touch(290, 0, 1))
    g.move(touch(-300, 0, 2))
    expect(ws.store.getState().camera).toEqual(cam)
    g.up(touch(-300, 0, 2))
    expect(ws.store.getState().history.past).toHaveLength(0)
  })

  it('two fingers moving together pan the board', () => {
    const { ws, g } = setup()
    g.down(touch(-50, 150, 1))
    g.down(touch(50, 150, 2))
    g.move(touch(-20, 170, 1))
    g.move(touch(80, 170, 2))
    expect(ws.store.getState().camera).toMatchObject({ x: -30, y: -20, zoom: 1 })
  })

  it('lifting one pinch finger while a third is down does not make the camera jump', () => {
    const { ws, g } = setup()
    g.down(touch(-50, 150, 1))
    g.down(touch(50, 150, 2))
    g.down(touch(0, -150, 3))
    g.up(touch(50, 150, 2))
    const before = ws.store.getState().camera
    g.move(touch(-50, 150, 1)) // nothing moved yet
    expect(ws.store.getState().camera).toEqual(before)
    // The remaining two fingers carry on pinching.
    g.move(touch(0, -450, 3))
    expect(ws.store.getState().camera.zoom).toBeGreaterThan(1.5)
  })
})

describe("a lab's own press gesture", () => {
  type Log = (string | number)[][]
  /** The demo adapter with a press hook that claims presses on the left half of the board while `claim` is true. */
  function setupPress(claim = true) {
    const log: Log = []
    const ws = createWorkspace<DemoItem>(
      {
        ...demoAdapter,
        press: (ctx) => {
          log.push(['press', ctx.world.x, ctx.world.y, ctx.tool, ctx.pointerType, ctx.zoom])
          if (!claim || ctx.world.x >= 0) return null
          ctx.redraw()
          return {
            move: (p) => log.push(['move', p.x, p.y]),
            up: (p) => log.push(['up', p.x, p.y]),
            cancel: () => log.push(['cancel']),
          }
        },
      },
      { initialItems: demoBoard() },
    )
    ws.setView(VIEW)
    const redraws: number[] = []
    const g = new GestureController(ws, { now: () => clock, redraw: () => redraws.push(1) })
    return { ws, g, log, redraws }
  }
  const touch = (x: number, y: number, id = 1) => ptr(x, y, { id, pointerType: 'touch' })

  it('a claimed press gets the moves and the release in world units; the workspace neither moves, selects nor pans', () => {
    const { ws, g, log, redraws } = setupPress()
    const cam = ws.store.getState().camera
    g.down(ptr(-120, 0)) // on block_1: would start a move without the hook
    g.move(ptr(-100, 10))
    g.up(ptr(-90, 20))
    expect(log).toEqual([
      ['press', -120, 0, 'select', 'mouse', 1],
      ['move', -100, 10],
      ['up', -90, 20],
    ])
    expect(redraws).toHaveLength(1)
    expect(ws.store.getState().camera).toEqual(cam)
    expect(ws.store.getState().selection.size).toBe(0)
    expect(ws.store.getState().history.past).toHaveLength(0)
  })

  it('a press the lab declines goes on to the workspace as before', () => {
    const { ws, g, log } = setupPress(false)
    g.down(ptr(-120, 0))
    g.move(ptr(-87, 8))
    g.up(ptr(-87, 8))
    expect(log).toHaveLength(1)
    expect(blockAt(ws, 'block_1')).toMatchObject({ x: -80 })
  })

  it('is offered the placement tool, and a claimed press with a tool picked places nothing', () => {
    const { ws, g, log } = setupPress()
    ws.setTool('node')
    g.down(ptr(-150, 150))
    g.up(ptr(-150, 150))
    expect(log[0][3]).toBe('node')
    expect(ws.doc().items).toHaveLength(demoBoard().length)
  })

  it('only the primary button is offered; right drag still pans', () => {
    const { ws, g, log } = setupPress()
    g.down(ptr(-150, 150, { button: 2 }))
    g.move(ptr(-100, 150, { button: 2 }))
    expect(log).toEqual([])
    expect(ws.store.getState().camera.x).toBe(-50)
  })

  it('a second finger cancels the lab gesture and both fingers pinch-zoom', () => {
    const { ws, g, log } = setupPress()
    g.down(touch(-50, 150, 1))
    g.move(touch(-40, 150, 1))
    g.down(touch(50, 150, 2))
    expect(log.map((l) => l[0])).toEqual(['press', 'move', 'cancel'])
    g.move(touch(-140, 150, 1))
    g.move(touch(140, 150, 2))
    expect(ws.store.getState().camera.zoom).toBeGreaterThan(2)
    g.up(touch(-140, 150, 1))
    g.up(touch(140, 150, 2))
    expect(log.map((l) => l[0])).toEqual(['press', 'move', 'cancel'])
  })

  it('Escape (cancelGesture), a lost pointer and window blur each cancel it once, with no release afterwards', () => {
    for (const end of ['abort', 'cancel', 'reset'] as const) {
      const { g, log } = setupPress()
      g.down(ptr(-150, 150))
      if (end === 'abort') g.abort()
      else if (end === 'cancel') g.cancel(ptr(-150, 150))
      else g.reset()
      g.move(ptr(-100, 150))
      g.up(ptr(-100, 150))
      expect(log.map((l) => l[0])).toEqual(['press', 'cancel'])
    }
  })
})
