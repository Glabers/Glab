import { describe, expect, it } from 'vitest'
import i18n from './index'

const LABS = ['analog', 'digital', 'control', 'arduino', 'plc'] as const

describe('lab strings load with their lab', () => {
  it('the shell translations (entry chunk) hold no lab namespace until that lab loads', () => {
    for (const ns of LABS) expect([ns, i18n.hasResourceBundle('he', ns) || i18n.hasResourceBundle('en', ns)]).toEqual([ns, false])
  })

  it.each([
    ['analog', () => import('../labs/analog/i18n'), 'title'],
    ['digital', () => import('../labs/digital/i18n'), 'title'],
    ['control', () => import('../labs/control/i18n'), 'flip.button'],
    ['arduino', () => import('../labs/arduino/i18n'), 'title'],
    ['plc', () => import('../labs/plc/i18n'), 'plantRegion'],
  ] as const)('%s: loading its strings module adds both languages', async (ns, load, key) => {
    await load()
    const he = i18n.getFixedT('he', ns)(key)
    const en = i18n.getFixedT('en', ns)(key)
    expect(he).not.toBe(key)
    expect(en).not.toBe(key)
    expect(he).not.toBe(en)
  })
})
