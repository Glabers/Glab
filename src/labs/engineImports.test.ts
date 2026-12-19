import { describe, expect, it } from 'vitest'

// The app's types don't include Node: load fs the same way the style tests do.
const NODE_FS = 'node:fs'
const NODE_URL = 'node:url'
const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
  readdirSync(path: string, opts: { recursive: true }): string[]
  readFileSync(path: string, enc: 'utf8'): string
}
const { fileURLToPath } = (await import(/* @vite-ignore */ NODE_URL)) as { fileURLToPath(url: string): string }

/** Engines each lab folder may load. The engines barrel pulls all four into every lab's download. */
const ALLOWED: Record<string, string[]> = {
  analog: ['circuit'],
  digital: ['circuit'],
  'circuit-common': ['circuit'],
  control: ['control'],
  arduino: ['arduino'],
  plc: ['plc'],
}

describe('lab code loads only its own engine', () => {
  const root = fileURLToPath(String(import.meta.url)).replace(/[\\/][^\\/]+$/, '')
  const files = fs
    .readdirSync(root, { recursive: true })
    .map((f) => f.replace(/\\/g, '/'))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))

  it('finds the lab sources', () => {
    expect(files.length).toBeGreaterThan(30)
  })

  it('imports engines/<engine>, never the engines barrel or another lab engine', () => {
    const bad: string[] = []
    for (const f of files) {
      const lab = f.split('/')[0]
      const src = fs.readFileSync(`${root}/${f}`, 'utf8')
      for (const m of src.matchAll(/from '((?:\.\.\/)+engines(?:\/([a-z]+))?(?:\/[^']*)?)'/g)) {
        if (!m[2] || !ALLOWED[lab]?.includes(m[2])) bad.push(`${f}: ${m[1]}`)
      }
    }
    expect(bad).toEqual([])
  })
})
