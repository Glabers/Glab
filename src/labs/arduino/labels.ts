import type { TFunction } from 'i18next'
import * as arduino from '../../engines/arduino'
import type { Notice } from './lab'
import { isPart, partOfRef, type ArdItem, type PartItem } from './model'
import type { PinInfo } from './scene/load'

export type T = TFunction<'arduino'>

export function partLabel(t: T, part: PartItem): string {
  const name = t(`parts.${part.type}`)
  return arduino.isOnBoard(part.type) ? t('partAt', { part: name, col: part.col ?? 1 }) : t('partSlot', { part: name, n: (part.slot ?? 0) + 1 })
}

export function pinLabel(t: T, info: PinInfo): string {
  switch (info.kind) {
    case 'ard':
      return t('pin.ard', { name: info.name })
    case 'bb':
      return t('pin.bb', { row: info.row.toUpperCase(), col: info.col })
    case 'comp':
      return t('pin.comp', { part: t(`parts.${info.partType}`), lead: info.lead })
  }
}

/** Pin description for a reference, as the tooltip would show it. */
export function refLabel(t: T, ref: string, items: readonly ArdItem[]): string {
  if (ref.startsWith('ard:')) return pinLabel(t, { kind: 'ard', name: ref.slice(4) })
  const hole = arduino.parseHole(ref)
  if (hole) return pinLabel(t, { kind: 'bb', col: hole.col, row: hole.row })
  const id = partOfRef(ref)
  const part = items.find((it) => it.id === id)
  if (part && isPart(part)) return pinLabel(t, { kind: 'comp', partType: part.type, lead: ref.split(':')[2] })
  return ref
}

export function diagnosticText(t: T, d: arduino.Diagnostic, items: readonly ArdItem[]): string {
  const part = items.find((it) => it.id === d.partId)
  return t(`diag.${d.kind}`, {
    part: part && isPart(part) ? partLabel(t, part) : (d.partId ?? ''),
    ma: Math.round(d.currentMa ?? 0),
    pin: d.pin ?? '',
    hole: d.ref ? refLabel(t, d.ref, items) : '',
    ref: d.ref ?? '',
  })
}

export function noticeText(t: T, n: Notice, items: readonly ArdItem[]): string {
  switch (n.key) {
    case 'added':
      return t('toast.added', { part: t(`parts.${n.part}`) })
    case 'wireStart':
      return t('toast.wireStart', { label: refLabel(t, n.ref, items) })
    default:
      return t(`toast.${n.key}`)
  }
}
