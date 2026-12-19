import type { LabResult } from './analysis'
import { blockLabel, isBlock, type ControlItem } from './model'

export interface Notice {
  key: string
  text: string
  tone: 'warn' | 'info'
}

type Translate = (key: string, options?: Record<string, unknown>) => string

/** Everything the engine reports that the student should know about the numbers on screen. */
export function noticesFor(r: LabResult, byId: ReadonlyMap<string, ControlItem>, t: Translate): Notice[] {
  const label = (id: string | undefined) => {
    const it = id ? byId.get(id) : undefined
    return it && isBlock(it) ? blockLabel(it) : (id ?? '')
  }
  const out: Notice[] = []
  const seen = new Set<string>()
  for (const i of [...r.analysis.issues, ...r.sim.issues]) {
    const key = `${i.code}:${i.blockId ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ key, text: t(`notices.${i.code}`, { block: label(i.blockId) }), tone: i.code === 'dtLimited' ? 'info' : 'warn' })
  }
  const a = r.analysis
  if (a.linearisedBlockIds.length) {
    out.push({ key: 'linearised', text: t('notices.linearised', { blocks: a.linearisedBlockIds.map(label).join(', ') }), tone: 'warn' })
  }
  if (a.delayApproximated) out.push({ key: 'delay', text: t('notices.delay'), tone: 'info' })
  if (a.stability === 'marginal') out.push({ key: 'marginal', text: t('notices.marginal'), tone: 'warn' })
  if (r.sim.ok && r.sim.diverged) out.push({ key: 'diverged', text: t('notices.diverged'), tone: 'warn' })
  else if (r.sim.metrics && !r.sim.metrics.settled) out.push({ key: 'unsettled', text: t('notices.unsettled'), tone: 'info' })
  if (r.sim.algebraicLoop) out.push({ key: 'algebraic', text: t('notices.algebraicLoop'), tone: 'info' })
  return out
}
