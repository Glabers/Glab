import { useTranslation } from 'react-i18next'
import type { WorkspaceApi } from '../../../workspace'
import { useLab } from '../labState'
import { blockLabel, isBlock, type ControlItem } from '../model'

/** Hover readout; subscribes to the block outputs so it follows live mode, not just board edits. */
export function HoverCard({ item, ws }: { item: ControlItem; ws: WorkspaceApi<ControlItem> }) {
  const { t } = useTranslation('control')
  const sourceId = isBlock(item) ? item.id : item.from
  const value = useLab((s) => s.signals[sourceId])
  const { byId } = ws.index()
  const name = (id: string) => {
    const it = byId.get(id)
    return it && isBlock(it) ? blockLabel(it) : id
  }
  const title = isBlock(item) ? blockLabel(item) : `${name(item.from)} → ${name(item.to)}`
  return (
    <div>
      <div>{title}</div>
      <div className="mono">
        {t('output')}: <bdi>{value === undefined ? '—' : value.toFixed(3)}</bdi>
      </div>
    </div>
  )
}
