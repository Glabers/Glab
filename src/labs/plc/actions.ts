import { plc } from '../../engines'
import i18n, { currentLanguage } from '../../i18n'
import { showToast } from '../../workspace'
import { buildPlcFile, parsePlcFile } from './fileio'
import type { Messages } from './i18n/he'
import {
  cellRef,
  editProgram,
  metaOf,
  presetById,
  presetItems,
  programOf,
  replaceAll,
  resetMemory,
  resetSelection,
  resolveSelection,
  select,
  selectionStore,
  ws,
  type MetaItem,
} from './model'

type ToastKey = keyof Messages['toast']
const toast = (key: ToastKey) => showToast(i18n.t(`toast.${key}`, { ns: 'plc' }))

const current = () => resolveSelection(programOf(), selectionStore.getState())

export function loadPreset(id: string) {
  const preset = presetById(id)
  if (!preset) return
  const items = presetItems(preset, currentLanguage())
  ws.setItems(items)
  resetSelection()
  resetMemory()
}

export function addRung() {
  if (editProgram((p) => plc.addRung(p))) {
    select({ rung: programOf().rungs.length - 1, zone: 'col', col: 0 })
  }
}

export function deleteRung() {
  const sel = current()
  if (programOf().rungs.length <= 1) {
    toast('lastRung')
    return
  }
  if (editProgram((p) => plc.deleteRung(p, sel.rung))) select({ rung: Math.max(0, sel.rung - 1), zone: 'col' })
}

/** Adds the seal-in branch when the rung has none, otherwise removes its branches (as the prototype's toggle). */
export function toggleBranch() {
  const sel = current()
  const rung = programOf().rungs[sel.rung]
  if (!rung) return
  if (rung.branches.length === 0) {
    if (editProgram((p) => plc.addBranch(p, sel.rung))) select({ zone: 'branch', branch: 0, cell: 0 })
    return
  }
  editProgram((p) => {
    let next = p
    for (let i = rung.branches.length - 1; i >= 0; i--) next = plc.removeBranch(next, sel.rung, i)
    return next
  })
  if (sel.zone === 'branch') select({ zone: 'col' })
}

/** Clear all: one empty rung; the plant and preset labels stay, as in the prototype. */
export function clearAll() {
  replaceAll(metaOf(), plc.clearProgram())
  resetSelection()
  resetMemory()
}

/** Palette click: contacts go to the selected contact cell, outputs to the rung's output. */
export function applyInstruction(type: plc.ContactType | plc.OutputType) {
  const sel = current()
  if ((plc.OUTPUT_TYPES as readonly string[]).includes(type)) {
    editProgram((p) => plc.setOutput(p, sel.rung, { type: type as plc.OutputType }))
    select({ rung: sel.rung, zone: 'out' })
    return
  }
  const ref = sel.zone === 'out' ? ({ zone: 'col', col: sel.col } as const) : cellRef(sel)
  editProgram((p) => plc.setCell(p, sel.rung, ref, { type: type as plc.ContactType }))
  if (sel.zone === 'out') select({ zone: 'col' })
}

export function saveProgram() {
  const text = buildPlcFile(metaOf(), programOf())
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'glab-plc.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function loadProgramText(text: string) {
  const res = parsePlcFile(text)
  if (!res.ok) {
    toast(res.reason === 'otherLab' ? 'otherLab' : 'loadError')
    return
  }
  const meta: MetaItem = { id: 'meta', type: 'meta', plantMode: res.plantMode, presetId: res.presetId }
  replaceAll(meta, res.program)
  resetSelection()
  resetMemory()
  toast(res.repaired ? 'loadedRepaired' : 'loaded')
}
