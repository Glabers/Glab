import { describe, expect, it } from 'vitest'

// Vitest turns CSS imports (even ?raw) into empty strings, and the app's types don't include Node: read the files directly.
const NODE_FS = 'node:fs'
const { readFileSync } = (await import(/* @vite-ignore */ NODE_FS)) as { readFileSync(path: URL, enc: 'utf8'): string }

/** Declarations per selector, merged over the whole file (media blocks included). */
function rules(path: string): Map<string, Map<string, string>> {
  const css = readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const out = new Map<string, Map<string, string>>()
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls = [...m[2].matchAll(/([\w-]+)\s*:\s*([^;]+)/g)].map((d) => [d[1], d[2].trim()] as const)
    for (const sel of m[1].split(',').map((s) => s.trim())) {
      const map = out.get(sel) ?? new Map<string, string>()
      for (const [k, v] of decls) map.set(k, v)
      out.set(sel, map)
    }
  }
  return out
}

describe('workspace styles', () => {
  const ws = rules('./workspace.css')

  it('the toolbar contains its visually hidden phone labels, so they cannot widen the page', () => {
    // The labels are absolutely positioned on phones; only a positioned toolbar clips them in its own scroll box.
    expect(ws.get('.ws-toolbar .ws-btn-label')?.get('position')).toBe('absolute')
    expect(ws.get('.ws-toolbar')?.get('position')).toBe('relative')
  })

  it('the dock header wraps its rows instead of running off a narrow screen', () => {
    expect(ws.get('.ws-dock-head')?.get('flex-wrap')).toBe('wrap')
    expect(ws.get('.ws-dock-head .ws-row')?.get('flex-wrap')).not.toBe('nowrap')
  })

  it('no lab carries its own copy of the toolbar patch', () => {
    const plc = rules('../labs/plc/plc.css')
    expect([...plc.keys()].filter((s) => s.includes('.ws-toolbar'))).toEqual([])
  })
})
