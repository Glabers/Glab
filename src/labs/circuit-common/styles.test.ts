import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const sheets = ['../circuit-common/circuit.css', '../digital/digital.css']

describe('circuit lab styles', () => {
  it.each(sheets)('%s only styles elements of the circuit labs', (path) => {
    const css = readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1].split(',').map((s) => s.trim()))
    expect(selectors.length).toBeGreaterThan(0)
    // CSS is global: a rule on workspace classes alone would restyle every lab.
    expect(selectors.filter((s) => !/\.(circuit|dig)-/.test(s))).toEqual([])
  })
})
