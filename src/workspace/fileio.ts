import type { WorkspaceItem } from './types'

export const SAVE_FORMAT_VERSION = 1
const APP_TAG = 'glab'
/** A file opened for another lab waits this long for that lab's workspace to pick it up. */
const PENDING_TTL_MS = 10_000

export interface SaveFile {
  lab: string
  /** Unvalidated; the lab's adapter.parseItems checks it. */
  items: unknown
}

export function buildSaveFile(lab: string, items: readonly WorkspaceItem[]): string {
  return JSON.stringify({ app: APP_TAG, version: SAVE_FORMAT_VERSION, lab, items }, null, 2)
}

/** Reads the envelope of a saved board. Returns null for anything that is not one of our files. */
export function parseSaveFile(text: string): SaveFile | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null
  const d = data as Record<string, unknown>
  if (d.app !== APP_TAG || typeof d.lab !== 'string' || d.lab === '') return null
  const version = typeof d.version === 'number' ? d.version : 0
  if (version < 1 || version > SAVE_FORMAT_VERSION) return null
  return { lab: d.lab, items: d.items ?? null }
}

export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

const pending = new Map<string, { file: SaveFile; at: number }>()

/** Keeps a file opened from another lab until that lab's workspace mounts. */
export function setPendingLoad(file: SaveFile, now = Date.now()) {
  pending.set(file.lab, { file, at: now })
}

export function takePendingLoad(lab: string, now = Date.now()): SaveFile | null {
  const entry = pending.get(lab)
  pending.delete(lab)
  if (!entry || now - entry.at > PENDING_TTL_MS) return null
  return entry.file
}
