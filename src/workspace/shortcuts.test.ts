import { describe, expect, it } from 'vitest'
import { resolveShortcut, type KeyInput } from './shortcuts'

const ctx = { toolKeys: new Map([['KeyW', 'wire']]), hasSim: true }

function key(code: string, over: Partial<KeyInput> = {}): KeyInput {
  return { code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: document.body, ...over }
}

describe('resolveShortcut', () => {
  it.each([
    ['KeyC', 'copy'],
    ['KeyX', 'cut'],
    ['KeyV', 'paste'],
    ['KeyD', 'duplicate'],
    ['KeyZ', 'undo'],
    ['KeyY', 'redo'],
    ['KeyA', 'selectAll'],
  ])('Ctrl+%s → %s', (code, kind) => {
    expect(resolveShortcut(key(code, { ctrlKey: true }), ctx)).toEqual({ kind })
  })

  it('Cmd works like Ctrl and Ctrl+Shift+Z redoes', () => {
    expect(resolveShortcut(key('KeyC', { metaKey: true }), ctx)).toEqual({ kind: 'copy' })
    expect(resolveShortcut(key('KeyZ', { ctrlKey: true, shiftKey: true }), ctx)).toEqual({ kind: 'redo' })
  })

  it('maps Delete, Backspace, Escape, Space and R', () => {
    expect(resolveShortcut(key('Delete'), ctx)).toEqual({ kind: 'delete' })
    expect(resolveShortcut(key('Backspace'), ctx)).toEqual({ kind: 'delete' })
    expect(resolveShortcut(key('Escape'), ctx)).toEqual({ kind: 'escape' })
    expect(resolveShortcut(key('Space'), ctx)).toEqual({ kind: 'playPause' })
    expect(resolveShortcut(key('KeyR'), ctx)).toEqual({ kind: 'rotate' })
  })

  it('uses only the current lab’s tool keys', () => {
    expect(resolveShortcut(key('KeyW'), ctx)).toEqual({ kind: 'tool', tool: 'wire' })
    expect(resolveShortcut(key('KeyL'), ctx)).toBeNull()
  })

  it('Space does nothing in a lab without a simulation', () => {
    expect(resolveShortcut(key('Space'), { ...ctx, hasSim: false })).toBeNull()
  })

  it('uses physical key codes, so a Hebrew layout still copies', () => {
    // On a Hebrew layout Ctrl+C reports key "ב" but code "KeyC".
    const hebrewCtrlC = { ...key('KeyC', { ctrlKey: true }), key: 'ב' }
    expect(resolveShortcut(hebrewCtrlC, ctx)).toEqual({ kind: 'copy' })
  })

  describe('focus guard', () => {
    it.each(['input', 'textarea', 'select'])('ignores keys typed into a <%s>', (tag) => {
      const el = document.createElement(tag)
      document.body.append(el)
      expect(resolveShortcut(key('Backspace', { target: el }), ctx)).toBeNull()
      expect(resolveShortcut(key('KeyZ', { ctrlKey: true, target: el }), ctx)).toBeNull()
      el.remove()
    })

    it('ignores keys inside a contenteditable element and inside a dialog', () => {
      const editable = document.createElement('div')
      editable.setAttribute('contenteditable', 'true')
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      const inner = document.createElement('span')
      dialog.append(inner)
      document.body.append(editable, dialog)
      expect(resolveShortcut(key('Delete', { target: editable }), ctx)).toBeNull()
      expect(resolveShortcut(key('Delete', { target: inner }), ctx)).toBeNull()
      editable.remove()
      dialog.remove()
    })

    it('leaves Space to a focused button but still handles other keys there', () => {
      const btn = document.createElement('button')
      document.body.append(btn)
      expect(resolveShortcut(key('Space', { target: btn }), ctx)).toBeNull()
      expect(resolveShortcut(key('Delete', { target: btn }), ctx)).toEqual({ kind: 'delete' })
      btn.remove()
    })

    it('ignores Alt combinations', () => {
      expect(resolveShortcut(key('KeyW', { altKey: true }), ctx)).toBeNull()
    })
  })
})
