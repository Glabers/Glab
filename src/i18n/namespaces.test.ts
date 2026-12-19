import { afterAll, describe, expect, it } from 'vitest'
import { LABS } from '../app/labs'
import i18n from './index'

describe('lab translation namespaces', () => {
  afterAll(() => i18n.changeLanguage('he'))

  it.each(LABS.map(l => l.id))('%s resolves its own strings in he and en', async lab => {
    await i18n.changeLanguage('he')
    const he = i18n.t('title', { ns: lab })
    await i18n.changeLanguage('en')
    const en = i18n.t('title', { ns: lab })

    expect(he).not.toBe('title')
    expect(en).not.toBe('title')
    expect(he).not.toBe(en)
  })
})
