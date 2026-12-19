export type ShortcutAction =
  | { kind: 'copy' }
  | { kind: 'cut' }
  | { kind: 'paste' }
  | { kind: 'duplicate' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'selectAll' }
  | { kind: 'delete' }
  | { kind: 'escape' }
  | { kind: 'playPause' }
  | { kind: 'rotate' }
  | { kind: 'tool'; tool: string }

export interface KeyInput {
  code: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
  target: EventTarget | null
}

export interface ShortcutContext {
  /** KeyboardEvent.code → tool id, from the lab's palette. */
  toolKeys: ReadonlyMap<string, string>
  hasSim: boolean
}

const CTRL_ACTIONS: Record<string, ShortcutAction> = {
  KeyC: { kind: 'copy' },
  KeyX: { kind: 'cut' },
  KeyV: { kind: 'paste' },
  KeyD: { kind: 'duplicate' },
  KeyY: { kind: 'redo' },
  KeyA: { kind: 'selectAll' },
}

/** True when keys belong to what the user is typing into, or to a focused control that handles them itself. */
export function isTypingTarget(target: EventTarget | null, code: string): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return true
  if (target.closest('[role="dialog"]')) return true
  // Space and Enter press a focused button; they must not also toggle the simulation.
  if ((code === 'Space' || code === 'Enter') && target.closest('button, a, [role="button"]')) return true
  return false
}

/** Maps a key press to a workspace action, or null when the workspace should leave it alone. */
export function resolveShortcut(e: KeyInput, ctx: ShortcutContext): ShortcutAction | null {
  if (e.altKey || isTypingTarget(e.target, e.code)) return null
  const ctrl = e.ctrlKey || e.metaKey
  if (ctrl) {
    if (e.code === 'KeyZ') return e.shiftKey ? { kind: 'redo' } : { kind: 'undo' }
    return CTRL_ACTIONS[e.code] ?? null
  }
  switch (e.code) {
    case 'Delete':
    case 'Backspace':
      return { kind: 'delete' }
    case 'Escape':
      return { kind: 'escape' }
    case 'Space':
      return ctx.hasSim ? { kind: 'playPause' } : null
    case 'KeyR':
      return { kind: 'rotate' }
  }
  const tool = ctx.toolKeys.get(e.code)
  return tool ? { kind: 'tool', tool } : null
}
