import { describe, expect, it } from 'vitest'
import * as api from './index'
import { uiStore } from './uiStore'

describe('public workspace API', () => {
  it('exports the shared toolbar store, so a frame loop can read it without React', () => {
    expect(api.uiStore).toBe(uiStore)
  })
})
