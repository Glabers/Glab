import { describe, expect, it } from 'vitest'
import { plotRange } from './plots'

describe('plot axis range', () => {
  it('adds the margin and clips to the window', () => {
    expect(plotRange([-20, 10], 5, -80, 80)).toEqual([-25, 15])
    expect(plotRange([-200, 200, Infinity, NaN], 5, -80, 80)).toEqual([-80, 80])
  })

  it.each([
    ['below', [-120, -110], [-125, -105]],
    ['above', [100, 90], [85, 105]],
  ])('a curve entirely %s the window keeps the low end below the high end and shows the data', (_, vals, want) => {
    expect(plotRange(vals, 5, -80, 80)).toEqual(want)
  })

  it('a curve far outside the window shows at most the window width, from its top', () => {
    expect(plotRange([-1000, -3000], 10, -720, 180)).toEqual([-1890, -990])
  })
})
