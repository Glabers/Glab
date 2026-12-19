// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  addBranch,
  addRung,
  clearProgram,
  deleteRung,
  removeBranch,
  setCell,
  setOutput,
  setRungComment,
  validOutputTags,
  type Program,
} from './program.ts'
import { PRESETS, presetProgram } from './presets.ts'

const base = (): Program => presetProgram(PRESETS[0], 'en')

describe('rungs', () => {
  it('adds a rung with a fresh id and the default contents', () => {
    const p0 = base()
    const p1 = addRung(p0, 'new')
    expect(p1.rungs).toHaveLength(3)
    expect(p0.rungs).toHaveLength(2)
    const r = p1.rungs[2]
    expect(r).toMatchObject({ comment: 'new', branches: [], out: { type: 'COIL', tag: 'Q0.3', pt: 2, pv: 5 } })
    expect(r.cols.map((c) => c.type)).toEqual(['NO', 'EMPTY', 'EMPTY', 'EMPTY'])
    expect(new Set(p1.rungs.map((x) => x.id)).size).toBe(3)
  })

  it('keeps ids unique after deleting and adding', () => {
    let p = addRung(addRung(base()))
    p = deleteRung(p, 1)
    p = addRung(p)
    expect(new Set(p.rungs.map((x) => x.id)).size).toBe(p.rungs.length)
  })

  it('deletes a rung but never the last one', () => {
    const p = deleteRung(base(), 0)
    expect(p.rungs).toHaveLength(1)
    expect(p.rungs[0].out.tag).toBe('Q0.1')
    expect(deleteRung(p, 0)).toBe(p)
  })

  it('clear leaves one empty rung on Q0.0', () => {
    const p = clearProgram()
    expect(p.rungs).toHaveLength(1)
    expect(p.rungs[0].cols.every((c) => c.type === 'EMPTY')).toBe(true)
    expect(p.rungs[0].out).toMatchObject({ type: 'COIL', tag: 'Q0.0' })
  })

  it('sets a rung comment', () => {
    expect(setRungComment(base(), 1, 'x').rungs[1].comment).toBe('x')
  })

  it('rejects a missing rung index', () => {
    expect(() => setRungComment(base(), 9, 'x')).toThrow(RangeError)
  })
})

describe('branches', () => {
  it('adds one seal-in branch around column 0 using the output address', () => {
    const p = addBranch(base(), 1)
    expect(p.rungs[1].branches).toEqual([{ fromCol: 0, toCol: 0, cells: [{ type: 'NO', tag: 'Q0.1' }] }])
    expect(addBranch(p, 1)).toBe(p)
  })

  it('removes a branch', () => {
    const p = removeBranch(base(), 0, 0)
    expect(p.rungs[0].branches).toEqual([])
    expect(() => removeBranch(p, 0, 0)).toThrow(RangeError)
  })
})

describe('cells', () => {
  it('sets a column contact type and address', () => {
    const p = setCell(base(), 0, { zone: 'col', col: 3 }, { type: 'P', tag: 'M0.2' })
    expect(p.rungs[0].cols[3]).toEqual({ type: 'P', tag: 'M0.2' })
  })

  it('gives a wire turned into a contact a default address', () => {
    const p = setCell(base(), 0, { zone: 'col', col: 3 }, { type: 'NC' })
    expect(p.rungs[0].cols[3]).toEqual({ type: 'NC', tag: 'I0.0' })
  })

  it('a contact turned into a wire keeps its address for later', () => {
    let p = setCell(base(), 0, { zone: 'col', col: 1 }, { type: 'EMPTY' })
    expect(p.rungs[0].cols[1]).toEqual({ type: 'EMPTY', tag: 'I0.1' })
    p = setCell(p, 0, { zone: 'col', col: 1 }, { type: 'NO' })
    expect(p.rungs[0].cols[1]).toEqual({ type: 'NO', tag: 'I0.1' })
  })

  it('edits the branch cell', () => {
    const p = setCell(base(), 0, { zone: 'branch', branch: 0 }, { type: 'NC', tag: 'T2' })
    expect(p.rungs[0].branches[0].cells[0]).toEqual({ type: 'NC', tag: 'T2' })
  })

  it('contacts may read timer and counter bits', () => {
    expect(() => setCell(base(), 0, { zone: 'col', col: 0 }, { tag: 'C3' })).not.toThrow()
  })

  it('does not change the original program', () => {
    const p0 = base()
    const before = structuredClone(p0)
    setCell(p0, 0, { zone: 'col', col: 0 }, { type: 'NC', tag: 'I0.5' })
    setCell(p0, 0, { zone: 'branch', branch: 0 }, { type: 'NC' })
    setOutput(p0, 0, { type: 'TON' })
    expect(p0).toEqual(before)
  })
})

describe('outputs keep a valid address', () => {
  it('a coil changed to a timer moves to T0', () => {
    expect(setOutput(base(), 0, { type: 'TON' }).rungs[0].out.tag).toBe('T0')
    expect(setOutput(base(), 0, { type: 'TOF' }).rungs[0].out.tag).toBe('T0')
  })

  it('a coil changed to a counter moves to C0', () => {
    expect(setOutput(base(), 0, { type: 'CTU' }).rungs[0].out.tag).toBe('C0')
  })

  it('a timer changed to a coil moves to Q0.0', () => {
    const p = setOutput(setOutput(base(), 1, { type: 'TON', tag: 'T2' }), 1, { type: 'COIL' })
    expect(p.rungs[1].out.tag).toBe('Q0.0')
  })

  it('keeps an address that is still valid', () => {
    let p = setOutput(base(), 1, { type: 'SET' })
    expect(p.rungs[1].out.tag).toBe('Q0.1')
    p = setOutput(p, 1, { type: 'CTU', tag: 'C2' })
    p = setOutput(p, 1, { type: 'RESET' })
    expect(p.rungs[1].out.tag).toBe('C2')
  })

  it('rejects an explicit address the instruction cannot write', () => {
    expect(() => setOutput(base(), 0, { type: 'TON', tag: 'Q0.0' })).toThrow(RangeError)
    expect(() => setOutput(base(), 0, { tag: 'T0' })).toThrow(RangeError)
    expect(() => setOutput(base(), 0, { tag: 'I0.0' })).toThrow(RangeError)
  })

  it('every output type lists only addresses of the right kind', () => {
    expect(validOutputTags('TON').every((t) => t.startsWith('T'))).toBe(true)
    expect(validOutputTags('CTU').every((t) => t.startsWith('C'))).toBe(true)
    expect(validOutputTags('COIL').every((t) => /^[QM]/.test(t))).toBe(true)
    expect(validOutputTags('RESET').some((t) => t.startsWith('I'))).toBe(false)
  })

  it('clamps PT and PV like the cell editor', () => {
    let p = setOutput(base(), 0, { type: 'TON', pt: 0 })
    expect(p.rungs[0].out.pt).toBe(2)
    p = setOutput(p, 0, { pt: -3 })
    expect(p.rungs[0].out.pt).toBe(0.1)
    p = setOutput(p, 0, { pv: 2.7 })
    expect(p.rungs[0].out.pv).toBe(2)
    p = setOutput(p, 0, { pv: -4 })
    expect(p.rungs[0].out.pv).toBe(1)
  })
})
