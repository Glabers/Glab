import { describe, expect, it } from 'vitest'

// Vitest turns CSS imports (even ?raw) into empty strings, and the app's types don't include Node: read the files directly.
const NODE_FS = 'node:fs'
const { readFileSync } = (await import(/* @vite-ignore */ NODE_FS)) as { readFileSync(path: URL, enc: 'utf8'): string }

describe('circuit lab styles', () => {
  it.each(['./circuit.css', '../digital/digital.css'])('%s only styles elements of the circuit labs', (path) => {
    const css = readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1].split(',').map((s) => s.trim()))
    expect(selectors.length).toBeGreaterThan(0)
    // CSS is global: a rule on workspace classes alone would restyle every lab.
    expect(selectors.filter((s) => !/\.(circuit|dig)-/.test(s))).toEqual([])
  })
})
