import { describe, expect, it } from 'vitest'
import { control } from '../../engines'
import {
  buildPreset,
  createBlockItem,
  hitPort,
  inputPorts,
  outputPort,
  parseItems,
  routeWire,
  toDiagram,
  toggleSumInputs,
  withConnection,
  type BlockItem,
  type ConnItem,
  type ControlItem,
} from './model'

const block = (type: control.BlockType, id: string, x: number, y: number, flip = false) => createBlockItem(type, id, { x, y }, flip)
const conn = (id: string, from: string, to: string, toPort = 0): ConnItem => ({ id, type: 'conn', from, to, toPort })

describe('ports', () => {
  it('a flipped block has its input on the right and output on the left', () => {
    const g = block('gain', 'g', 0, 0, true)
    expect(inputPorts(g)[0]).toMatchObject({ x: 39, approach: 'left' })
    expect(outputPort(g)).toMatchObject({ x: -39, dir: -1 })
  })

  it('a 3-input summing junction has left, top and bottom inputs; 2 inputs are left and bottom', () => {
    const s2 = block('sum', 's', 0, 0)
    const s3 = { ...s2, signs: [1, 1, -1] } as BlockItem
    expect(inputPorts(s2).map((p) => p.approach)).toEqual(['right', 'up'])
    expect(inputPorts(s3).map((p) => p.approach)).toEqual(['right', 'down', 'up'])
  })

  it('sources have no input and the scope has no output', () => {
    expect(inputPorts(block('step', 'r', 0, 0))).toEqual([])
    expect(outputPort(block('scope', 'y', 0, 0))).toBeNull()
  })
})

describe('routeWire', () => {
  it('a short forward gap on the same row is a straight line', () => {
    // PID output at x=31 and second-order input at x=61 in preset 2: 30 units apart.
    const pts = routeWire(block('pid', 'c', -20, 0), block('secondorder', 'p', 120, 0), 0)
    expect(pts).toEqual([{ x: 31, y: 0 }, { x: 61, y: 0 }])
  })

  it('a feedback line into the bottom of a summing junction loops under both blocks and enters from below', () => {
    const p = block('firstorder', 'p', 100, 0)
    const s = block('sum', 's', -120, 0)
    const pts = routeWire(p, s, 1)
    const below = Math.max(26, 23) + 26
    expect(pts[0]).toEqual({ x: 151, y: 0 })
    expect(pts.at(-1)).toEqual({ x: -120, y: 23 })
    expect(Math.max(...pts.map((q) => q.y))).toBe(below)
    // The last run is vertical, upwards into the port.
    expect(pts.at(-2)).toEqual({ x: -120, y: below })
  })

  it('a line backwards into a left-facing input goes around below instead of through the blocks', () => {
    const pts = routeWire(block('gain', 'a', 100, 0), block('gain', 'b', -100, 0), 0)
    expect(pts.length).toBe(6)
    expect(pts[2].y).toBeGreaterThan(23)
  })

  it('into a flipped sensor below, the line turns down outside both stubs', () => {
    const pts = routeWire(block('firstorder', 'p', 120, -40), block('sensor', 'h', 0, 80, true), 0)
    expect(pts).toEqual([
      { x: 171, y: -40 },
      { x: 189, y: -40 },
      { x: 189, y: 80 },
      { x: 48, y: 80 },
    ])
  })
})

describe('hitPort', () => {
  const items = [block('gain', 'a', 0, 0), block('gain', 'b', 200, 0)]
  it('finds outputs and inputs within the tolerance only', () => {
    expect(hitPort(items, { x: 42, y: 2 }, 10)).toEqual({ kind: 'out', blockId: 'a' })
    expect(hitPort(items, { x: 158, y: 0 }, 10)).toEqual({ kind: 'in', blockId: 'b', port: 0 })
    expect(hitPort(items, { x: 100, y: 0 }, 10)).toBeNull()
    expect(hitPort(items, { x: 42, y: 0 }, 10, 'in')).toBeNull()
  })
})

describe('withConnection', () => {
  const base: ControlItem[] = [block('step', 'r', -200, 0), block('gain', 'g', 0, 0), block('step', 'r2', -200, 100)]
  it('adds a line', () => {
    const next = withConnection(base, 'r', 'g', 0, 'c1')
    expect(next?.filter((it) => it.type === 'conn')).toEqual([conn('c1', 'r', 'g')])
  })

  it('replaces the line already on that input', () => {
    const one = withConnection(base, 'r', 'g', 0, 'c1')!
    const two = withConnection(one, 'r2', 'g', 0, 'c2')!
    expect(two.filter((it) => it.type === 'conn')).toEqual([conn('c2', 'r2', 'g')])
  })

  it('refuses a block wired to itself, a missing port and a duplicate', () => {
    expect(withConnection(base, 'g', 'g', 0, 'x')).toBeNull()
    expect(withConnection(base, 'r', 'g', 1, 'x')).toBeNull()
    expect(withConnection(base, 'g', 'r', 0, 'x')).toBeNull()
    const one = withConnection(base, 'r', 'g', 0, 'c1')!
    expect(withConnection(one, 'r', 'g', 0, 'c9')).toBeNull()
  })
})

describe('toggleSumInputs', () => {
  const items: ControlItem[] = [block('sum', 's', 0, 0), conn('a', 'x', 's', 0), conn('b', 'y', 's', 1)]
  it('2 → 3 keeps the bottom line at the bottom (port 1 → 2) and its sign', () => {
    const next = toggleSumInputs(items, 's')
    expect((next[0] as BlockItem & { signs: number[] }).signs).toEqual([1, 1, -1])
    expect(next.find((it) => it.id === 'b')).toMatchObject({ toPort: 2 })
  })

  it('3 → 2 drops lines on the top input and moves the bottom back to port 1', () => {
    const three = [...toggleSumInputs(items, 's'), conn('top', 'z', 's', 1)]
    const back = toggleSumInputs(three, 's')
    expect((back[0] as BlockItem & { signs: number[] }).signs).toEqual([1, -1])
    expect(back.find((it) => it.id === 'b')).toMatchObject({ toPort: 1 })
    expect(back.some((it) => it.id === 'top')).toBe(false)
  })
})

describe('toDiagram and presets', () => {
  it('strips geometry and maps lines to engine connections', () => {
    const items: ControlItem[] = [{ ...block('gain', 'g', 5, 6, true), label: 'Ctrl' } as BlockItem, block('scope', 'y', 0, 0), conn('c', 'g', 'y')]
    const d = toDiagram(items)
    expect(d.blocks[0]).toEqual({ id: 'g', type: 'gain', k: 1.5 })
    expect(d.connections).toEqual([{ id: 'c', fromBlockId: 'g', toBlockId: 'y', toPort: 0 }])
  })

  it('a built preset analyses exactly like the engine preset', () => {
    let n = 0
    for (const p of control.CONTROL_PRESETS) {
      const items = buildPreset(p, (t) => `${t}#${++n}`)
      const mine = control.analyzeDiagram(toDiagram(items))
      const ref = control.analyzeDiagram(p.diagram)
      expect(mine.closedLoop).toEqual(ref.closedLoop)
      expect(mine.openLoop).toEqual(ref.openLoop)
    }
  })
})

describe('parseItems', () => {
  it('rejects non-arrays, fills bad parameters with defaults and drops lines to missing blocks or ports', () => {
    expect(parseItems({})).toBeNull()
    const items = parseItems([
      { id: 'g', type: 'gain', k: 'oops', x: 10, y: 'no', flip: true },
      { id: 's', type: 'sum', signs: [1, 5] },
      { id: 'c1', type: 'conn', from: 'g', to: 's', toPort: 1 },
      { id: 'c2', type: 'conn', from: 'g', to: 'nope', toPort: 0 },
      { id: 'c3', type: 'conn', from: 'g', to: 's', toPort: 4 },
      { id: 'w', type: 'warpdrive' },
      'junk',
    ])!
    expect(items.map((it) => it.id)).toEqual(['g', 's', 'c1'])
    expect(items[0]).toMatchObject({ k: 1.5, x: 10, y: 0, flip: true })
    expect(items[1]).toMatchObject({ signs: [1, -1] })
  })

  it('keeps only the last of several lines into the same input, as the editor does', () => {
    const items = parseItems([
      { id: 'a', type: 'gain' },
      { id: 'b', type: 'gain' },
      { id: 's', type: 'sum' },
      { id: 'c1', type: 'conn', from: 'a', to: 's', toPort: 0 },
      { id: 'c2', type: 'conn', from: 'b', to: 's', toPort: 0 },
      { id: 'c3', type: 'conn', from: 'a', to: 's', toPort: 1 },
    ])!
    expect(items.filter((it) => it.type === 'conn').map((it) => it.id)).toEqual(['c2', 'c3'])
  })
})
