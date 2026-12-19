// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { analyzeDiagram } from './analysis.ts'
import { CONTROL_PRESETS } from './presets.ts'
import { simulateDiagram } from './simulate.ts'

describe('control presets', () => {
  it('has the five presets of the original', () => {
    expect(CONTROL_PRESETS.map((p) => p.id)).toEqual([
      'p-first-order',
      'pid-second-order',
      'sensor-feedback',
      'time-delay',
      'saturation-integrator',
    ])
  })

  it.each(CONTROL_PRESETS.map((p) => [p.id, p] as const))('%s analyses, simulates and has a layout for every block', (_, p) => {
    const a = analyzeDiagram(p.diagram)
    expect(a.issues).toEqual([])
    expect(a.closedLoop).not.toBeNull()
    expect(a.openLoop).not.toBeNull()
    expect(a.stability).toBe('stable')
    const s = simulateDiagram(p.diagram)
    expect(s.ok).toBe(true)
    expect(s.diverged).toBe(false)
    expect(s.metrics!.settled).toBe(true)
    for (const b of p.diagram.blocks) expect(p.layout[b.id]).toBeDefined()
    const ids = p.diagram.blocks.map((b) => b.id)
    for (const c of p.diagram.connections) {
      expect(ids).toContain(c.fromBlockId)
      expect(ids).toContain(c.toBlockId)
    }
  })
})
