import { describe, expect, it } from 'vitest'
import { generateIL } from './il.ts'
import { PRESETS, presetProgram } from './presets.ts'
import { rung } from './testUtils.ts'

describe('IL export', () => {
  it('writes the seal-in preset as LD / OR / ANDN / ST', () => {
    expect(generateIL(presetProgram(PRESETS[0], 'en'))).toBe(
      [
        '(* IEC 61131-3 Instruction List *)',
        '',
        '(* RUNG 000: Start and seal-in of motor KM1 with overload protection *)',
        '  LD    I0.0',
        '  OR    Q0.0',
        '  ANDN  I0.1',
        '  ANDN  I0.2',
        '  ST    Q0.0',
        '',
        '(* RUNG 001: Overload fault lamp on while I0.2 is active *)',
        '  LD    I0.2',
        '  ST    Q0.1',
      ].join('\n'),
    )
  })

  it('writes SET/RESET with ORN branches, and timers with their PT', () => {
    const tank = generateIL(presetProgram(PRESETS[1], 'en')).split('\n')
    expect(tank).toContain('  S     Q0.0')
    expect(tank.slice(tank.indexOf('  LD    I0.1'), tank.indexOf('  R     Q0.0') + 1)).toEqual([
      '  LD    I0.1',
      '  ORN   I0.2',
      '  R     Q0.0',
    ])
    const traffic = generateIL(presetProgram(PRESETS[2], 'en')).split('\n')
    expect(traffic.slice(1, 6)).toEqual([
      '',
      '(* RUNG 000: Timer T0: red time (3.0 seconds) *)',
      '  LDN   I0.0',
      '  ANDN  T2',
      '  TON   T0, PT:=T#3s',
    ])
    expect(traffic).toContain('  TON   T2, PT:=T#1.5s')
    expect(generateIL(presetProgram(PRESETS[3], 'en'))).toContain('  CTU   C0, PV:=5')
  })

  it('writes edge contacts, wires, NCOIL and TOF', () => {
    const il = generateIL({
      rungs: [
        {
          ...rung(
            [
              { type: 'EMPTY', tag: 'I0.4' },
              { type: 'P', tag: 'I0.0' },
              { type: 'EMPTY', tag: '' },
              { type: 'N', tag: 'I0.1' },
            ],
            { type: 'NCOIL', tag: 'M0.0', pt: 2, pv: 5 },
          ),
          comment: 'edges',
        },
        { ...rung([{ type: 'NC', tag: 'M0.0' }], { type: 'TOF', tag: 'T3', pt: 0.5, pv: 5 }), comment: '' },
      ],
    })
    expect(il.split('\n').slice(2)).toEqual([
      '(* RUNG 000: edges *)',
      '  LD    I0.0  (* RISING *)',
      '  AND   I0.1  (* FALLING *)',
      '  STN   M0.0',
      '',
      '(* RUNG 001:  *)',
      '  LDN   M0.0',
      '  TOF   T3, PT:=T#0.5s',
    ])
  })
})
