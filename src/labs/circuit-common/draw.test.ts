import { describe, expect, it } from 'vitest'
import { circuit } from '../../engines'
import type { DrawInfo } from '../../workspace'
import { createCircuitAdapter } from './adapter'
import type { Part } from './geometry'
import { CircuitRuntime } from './runtime'

const mk = (type: circuit.PartType, init: circuit.PartInit) => circuit.makePart(type, init)

/** A 2D context stand-in that records the text direction in force at each fillText. */
function recordingContext(direction: CanvasDirection) {
  const texts: { text: string; direction: string }[] = []
  const stack: CanvasDirection[] = []
  const state: Record<string | symbol, unknown> = { direction }
  const noop = () => ({ addColorStop() {} })
  const ctx = new Proxy(state, {
    get(t, k) {
      if (k === 'fillText') return (text: string) => texts.push({ text, direction: t.direction as string })
      if (k === 'save') return () => stack.push(t.direction as CanvasDirection)
      if (k === 'restore') return () => (t.direction = stack.pop() ?? t.direction)
      if (k === 'measureText') return () => ({ width: 10 })
      return k in t ? t[k] : noop
    },
    set(t, k, v) {
      t[k] = v
      return true
    },
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, state }
}

describe('board drawing', () => {
  it('draws part labels left to right even when the page is right to left', () => {
    const parts = [
      mk('vsource', { id: 'v', x1: 0, y1: -60, x2: 0, y2: 60, voltage: -5 }),
      mk('pot', { id: 'p', x: 200, y: 0 }),
    ]
    const rt = new CircuitRuntime()
    rt.setParts(parts)
    rt.step(1 / 60, 1)
    const adapter = createCircuitAdapter('analog', rt)
    const { ctx, texts, state } = recordingContext('rtl')
    const info: DrawInfo<Part> = {
      zoom: 1,
      selected: false,
      hovered: false,
      time: 0,
      byId: new Map(parts.map((p) => [p.id, p])),
      sim: { running: true, speed: 1, showFlow: true, electronFlow: false },
    }
    for (const p of parts) adapter.draw(ctx, p, info)

    expect(texts.some((t) => t.text.includes('-5'))).toBe(true)
    expect(texts.some((t) => t.text.includes('%'))).toBe(true)
    expect(texts.filter((t) => t.direction !== 'ltr')).toEqual([])
    // The workspace's own drawing keeps the page direction.
    expect(state.direction).toBe('rtl')
  })
})
