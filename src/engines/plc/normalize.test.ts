// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { normalizeProgram } from './normalize.ts'
import { clearProgram, type Program } from './program.ts'
import { PRESETS, presetProgram } from './presets.ts'
import { resetMemory, scan } from './scan.ts'

const opts = { plantMode: 'motor' as const, autoSensors: false }

describe('normalizeProgram', () => {
  it('returns a valid program unchanged', () => {
    for (const p of PRESETS) {
      const prog = presetProgram(p, 'en')
      expect(normalizeProgram(structuredClone(prog))).toEqual(prog)
    }
  })

  it('falls back to one empty rung for anything that is not a program', () => {
    for (const raw of [null, undefined, 42, 'x', [], {}, { rungs: 'no' }, { rungs: [] }]) {
      expect(normalizeProgram(raw)).toEqual(clearProgram())
    }
  })

  it('repairs a rung with missing or broken fields', () => {
    const p = normalizeProgram({ rungs: [{}, null, { comment: 7, cols: 'x', branches: {}, out: 5 }] })
    expect(p.rungs).toHaveLength(3)
    for (const r of p.rungs) {
      expect(r.comment).toBe('')
      expect(r.cols).toEqual(Array.from({ length: 4 }, () => ({ type: 'EMPTY', tag: '' })))
      expect(r.branches).toEqual([])
      expect(r.out).toEqual({ type: 'COIL', tag: 'Q0.0', pt: 2, pv: 5 })
    }
    expect(new Set(p.rungs.map((r) => r.id)).size).toBe(3)
  })

  it('pads short rows, trims long ones and repairs contacts', () => {
    const p = normalizeProgram({
      rungs: [
        {
          id: 'a',
          comment: 'c',
          cols: [
            { type: 'NO', tag: 'I0.3' },
            { type: 'XOR', tag: 'I0.1' },
            { type: 'NC', tag: 'Z9' },
            { type: 'P' },
            { type: 'NO', tag: 'I0.7' },
          ],
          out: { type: 'COIL', tag: 'Q0.1', pt: 2, pv: 5 },
        },
        { id: 'b', cols: [{ type: 'N', tag: 'M0.1' }], out: { type: 'COIL', tag: 'Q0.2', pt: 2, pv: 5 } },
      ],
    })
    expect(p.rungs[0].cols).toEqual([
      { type: 'NO', tag: 'I0.3' },
      { type: 'EMPTY', tag: 'I0.1' },
      { type: 'NC', tag: 'I0.0' },
      { type: 'P', tag: 'I0.0' },
    ])
    expect(p.rungs[1].cols.map((c) => c.type)).toEqual(['N', 'EMPTY', 'EMPTY', 'EMPTY'])
  })

  it('repairs outputs: unknown type, address of the wrong kind, bad PT/PV', () => {
    const outs = normalizeProgram({
      rungs: [
        { out: { type: 'FOO', tag: 'Q0.4', pt: 'x', pv: null } },
        { out: { type: 'TON', tag: 'Q0.0', pt: -1, pv: 3 } },
        { out: { type: 'CTU', tag: 'nope', pt: 1, pv: '7' } },
        { out: { type: 'SET', tag: 'I0.0', pt: 0, pv: 0 } },
      ],
    }).rungs.map((r) => r.out)
    expect(outs).toEqual([
      { type: 'COIL', tag: 'Q0.4', pt: 2, pv: 5 },
      { type: 'TON', tag: 'T0', pt: 0.1, pv: 3 },
      { type: 'CTU', tag: 'C0', pt: 1, pv: 7 },
      { type: 'SET', tag: 'Q0.0', pt: 2, pv: 5 },
    ])
  })

  it('drops branches with bad columns or no cells and repairs their cells', () => {
    const p = normalizeProgram({
      rungs: [
        {
          branches: [
            { fromCol: 0, toCol: 0, cells: [{ type: 'NO', tag: 'Q0.0' }] },
            { fromCol: 2, toCol: 1, cells: [{ type: 'NO', tag: 'I0.0' }] },
            { fromCol: 0, toCol: 4, cells: [{ type: 'NO', tag: 'I0.0' }] },
            { fromCol: 0.5, toCol: 1, cells: [{ type: 'NO', tag: 'I0.0' }] },
            { fromCol: 0, toCol: 1, cells: [] },
            { fromCol: 1, toCol: 3, cells: [{ type: 'NC', tag: '??' }] },
            'junk',
          ],
        },
      ],
    })
    expect(p.rungs[0].branches).toEqual([
      { fromCol: 0, toCol: 0, cells: [{ type: 'NO', tag: 'Q0.0' }] },
      { fromCol: 1, toCol: 3, cells: [{ type: 'NC', tag: 'I0.0' }] },
    ])
  })

  it('gives duplicate or missing ids fresh unique ones', () => {
    const p = normalizeProgram({ rungs: [{ id: 'r1' }, { id: 'r1' }, {}, { id: 'r7' }] })
    const ids = p.rungs.map((r) => r.id)
    expect(ids[0]).toBe('r1')
    expect(ids[3]).toBe('r7')
    expect(new Set(ids).size).toBe(4)
  })

  it('does not change its input', () => {
    const raw = { rungs: [{ cols: [{ type: 'NO', tag: 'bad' }], out: { type: 'TON', tag: 'Q0.0' } }] }
    const before = structuredClone(raw)
    normalizeProgram(raw)
    expect(raw).toEqual(before)
  })
})

describe('scan tolerates unchecked programs', () => {
  it('runs a rung with no branches array and an unknown address as an open contact', () => {
    const raw = {
      rungs: [
        {
          id: 'x',
          comment: '',
          cols: [
            { type: 'NO', tag: 'Z9' },
            { type: 'EMPTY', tag: '' },
          ],
          out: { type: 'COIL', tag: 'Q0.0', pt: 2, pv: 5 },
        },
        { id: 'y', comment: '', cols: [{ type: 'NC', tag: 'Z9' }], out: { type: 'COIL', tag: 'Q0.1', pt: 2, pv: 5 } },
      ],
    } as unknown as Program
    const r = scan(resetMemory('motor'), raw, 0.05, opts)
    expect(r.power[0]).toEqual({ colIn: [true, false], colOut: [false, false], branches: [], out: false })
    expect(r.power[1].out).toBe(true)
    expect(r.state.tags['Q0.1']).toBe(true)
    expect(Object.keys(r.state.tags)).not.toContain('Z9')
  })

  it('ignores an output whose address does not exist', () => {
    const raw = {
      rungs: [{ id: 'x', comment: '', cols: [], branches: [], out: { type: 'COIL', tag: 'Q9.9', pt: 2, pv: 5 } }],
    } as unknown as Program
    const r = scan(resetMemory('motor'), raw, 0.05, opts)
    expect(Object.keys(r.state.tags)).not.toContain('Q9.9')
    expect(r.power[0].out).toBe(true)
  })
})
