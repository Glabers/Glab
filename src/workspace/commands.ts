import type { TFunction } from 'i18next'
import { buildSaveFile, downloadText, parseSaveFile, setPendingLoad, type SaveFile } from './fileio'
import { SELECT_TOOL, type Workspace } from './store'
import type { ShortcutAction } from './shortcuts'
import { showToast, ui, uiStore } from './uiStore'
import type { WorkspaceItem } from './types'

export interface CommandDeps {
  t: TFunction
  toolKeys: ReadonlyMap<string, string>
  /** Lab ids that exist in the app, for files saved in another lab. */
  knownLabs: readonly string[]
  openLab: (lab: string) => void
}

/** Everything the toolbar and the keyboard can do, with the toasts that go with it. */
export function createCommands<I extends WorkspaceItem>(ws: Workspace<I>, deps: CommandDeps) {
  const { t } = deps
  const hasSelection = () => ws.store.getState().selection.size > 0

  const cmd = {
    copy: () => {
      if (!hasSelection()) return showToast(t('workspace.toast.nothingSelected'))
      const n = ws.copy()
      showToast(n > 0 ? t('workspace.toast.copied', { count: n }) : t('workspace.toast.nothingSelected'))
    },
    cut: () => {
      if (!hasSelection()) return showToast(t('workspace.toast.nothingSelected'))
      const n = ws.cut()
      if (n > 0) showToast(t('workspace.toast.cut', { count: n }))
    },
    paste: () => {
      const n = ws.paste()
      showToast(n > 0 ? t('workspace.toast.pasted', { count: n }) : t('workspace.toast.clipboardEmpty'))
    },
    duplicate: () => {
      if (!hasSelection()) return showToast(t('workspace.toast.nothingSelected'))
      ws.duplicate()
    },
    undo: () => ws.undo(),
    redo: () => ws.redo(),
    deleteSelection: () => void ws.deleteSelection(),
    selectAll: () => ws.selectAll(),
    // With anything selected R only rotates (wires may not rotate); the R tool is for an empty selection.
    rotate: () => {
      if (hasSelection()) {
        ws.rotateSelection()
        return
      }
      const tool = deps.toolKeys.get('KeyR')
      if (tool) ws.setTool(tool)
    },
    escape: () => {
      ws.cancelGesture()
      ws.setTool(SELECT_TOOL)
      ws.setBox(null)
    },
    fit: () => ws.fit(),
    blank: () => void ws.setItems([]),

    togglePlay: () => ui.togglePlay(),
    resetSim: () => {
      ui.resetSim()
      showToast(t('workspace.toast.simReset'))
    },
    toggleElectronFlow: () => {
      ui.toggleElectronFlow()
      showToast(t(uiStore.getState().electronFlow ? 'workspace.toast.flowElectron' : 'workspace.toast.flowConventional'))
    },

    save: () => {
      downloadText(`glab-${ws.adapter.labId}.json`, buildSaveFile(ws.adapter.labId, ws.doc().items))
      showToast(t('workspace.toast.saved'))
    },
    /** Applies a parsed file to this lab. Returns false when the items fail validation. */
    applyFile: (file: SaveFile): boolean => {
      if (ws.busy()) {
        showToast(t('workspace.toast.busy'))
        return false
      }
      const items = ws.adapter.parseItems(file.items)
      if (!items) {
        showToast(t('workspace.toast.loadError'))
        return false
      }
      ws.setItems(items)
      ws.setSelection(new Set())
      ws.fit()
      showToast(t('workspace.toast.loaded'))
      return true
    },
    loadText: (text: string) => {
      const file = parseSaveFile(text)
      if (!file || (file.lab !== ws.adapter.labId && !deps.knownLabs.includes(file.lab))) {
        showToast(t('workspace.toast.loadError'))
        return
      }
      if (file.lab === ws.adapter.labId) {
        cmd.applyFile(file)
        return
      }
      setPendingLoad(file)
      showToast(t('workspace.toast.otherLab'))
      deps.openLab(file.lab)
    },

    run: (action: ShortcutAction) => {
      switch (action.kind) {
        case 'copy':
          return cmd.copy()
        case 'cut':
          return cmd.cut()
        case 'paste':
          return cmd.paste()
        case 'duplicate':
          return cmd.duplicate()
        case 'undo':
          return cmd.undo()
        case 'redo':
          return cmd.redo()
        case 'selectAll':
          return cmd.selectAll()
        case 'delete':
          return cmd.deleteSelection()
        case 'escape':
          return cmd.escape()
        case 'playPause':
          return cmd.togglePlay()
        case 'rotate':
          return cmd.rotate()
        case 'tool':
          return ws.setTool(action.tool)
      }
    },
  }
  return cmd
}

export type Commands = ReturnType<typeof createCommands>
