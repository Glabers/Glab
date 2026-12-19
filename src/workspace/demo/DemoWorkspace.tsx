import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Workspace } from '../components/Workspace'
import type { Preset } from '../components/Panels'
import { formatEng } from '../format'
import { createWorkspace, useWorkspace, type Workspace as WorkspaceApi } from '../store'
import { useUi } from '../uiStore'
import type { ToolDef } from '../types'
import { demoAdapter, demoBoard, type DemoItem } from './demoAdapter'
import './demo.css'

/** Module level so the board, camera and history survive switching tabs. */
const demoWs = createWorkspace(demoAdapter, { initialItems: demoBoard() })

function chain(): DemoItem[] {
  const items: DemoItem[] = []
  for (let i = 0; i < 5; i++) {
    items.push({ id: `block_${i + 1}`, type: 'block', x: i * 140 - 280, y: (i % 2) * 80, rot: 0, label: `B${i + 1}`, value: 100 * (i + 1) })
    if (i > 0) items.push({ id: `link_${i}`, type: 'link', from: `block_${i}`, to: `block_${i + 1}` })
  }
  return items
}

function DemoInspector({ item, ws }: { item: DemoItem; ws: WorkspaceApi<DemoItem> }) {
  const { t } = useTranslation()
  const title = <p className="ws-item-title">{t(`demo.${item.type}`)}</p>
  if (item.type === 'block') {
    return (
      <>
        {title}
        <label className="ws-field">
          <span>{t('demo.label')}</span>
          <input
            type="text"
            value={item.label}
            onChange={(e) => {
              const label = e.currentTarget.value
              ws.updateItem(item.id, (it) => ({ ...it, label }), { coalesceKey: `${item.id}:label` })
            }}
          />
        </label>
        <label className="ws-field">
          <span>{t('demo.value')}</span>
          <input
            type="number"
            className="mono"
            value={item.value}
            onChange={(e) => {
              const value = e.currentTarget.valueAsNumber
              if (!Number.isFinite(value)) return
              ws.updateItem(item.id, (it) => ({ ...it, value }), { coalesceKey: `${item.id}:value` })
            }}
          />
        </label>
        <p className="ws-muted mono">{formatEng(item.value, 'Ω')}</p>
      </>
    )
  }
  return (
    <>
      {title}
      {item.type === 'node' && <p className="ws-muted">{t('demo.clickToToggle')}</p>}
    </>
  )
}

function DemoReadouts() {
  const { t } = useTranslation()
  const running = useUi((s) => s.running)
  const speed = useUi((s) => s.speed)
  const resetToken = useUi((s) => s.resetToken)
  const count = useWorkspace(demoWs, (s) => s.history.present.items.length)
  const selected = useWorkspace(demoWs, (s) => s.selection.size)
  const [time, setTime] = useState({ token: resetToken, seconds: 0 })
  const seconds = time.token === resetToken ? time.seconds : 0

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => {
      setTime((prev) => ({ token: resetToken, seconds: (prev.token === resetToken ? prev.seconds : 0) + 0.1 * speed }))
    }, 100)
    return () => clearInterval(id)
  }, [running, speed, resetToken])

  return (
    <dl className="demo-readouts">
      <div>
        <dt>{t('demo.simTime')}</dt>
        <dd className="mono">{seconds.toFixed(1)}s</dd>
      </div>
      <div>
        <dt>{t('demo.items')}</dt>
        <dd className="mono">{count}</dd>
      </div>
      <div>
        <dt>{t('demo.selected')}</dt>
        <dd className="mono">{selected}</dd>
      </div>
    </dl>
  )
}

function hoverReadout(item: DemoItem) {
  return <HoverCard item={item} />
}

function HoverCard({ item }: { item: DemoItem }) {
  const { t } = useTranslation()
  return (
    <div className="demo-hover">
      <strong>{t(`demo.${item.type}`)}</strong>
      {item.type === 'block' && (
        <span>
          {item.label} · <bdi className="mono">{formatEng(item.value, 'Ω')}</bdi>
        </span>
      )}
      {item.type === 'node' && <span>{item.on ? t('demo.on') : t('demo.off')}</span>}
    </div>
  )
}

/** The workspace on dummy items, so the kit can be tried before a lab's real content exists. */
export function DemoWorkspace({ title }: { title: string }) {
  const { t } = useTranslation()
  const tools = useMemo<ToolDef[]>(
    () => [
      { id: 'block', icon: '▭', label: t('demo.block'), group: t('demo.groupParts'), key: 'KeyB' },
      { id: 'node', icon: '◉', label: t('demo.node'), group: t('demo.groupParts'), key: 'KeyN' },
    ],
    [t],
  )
  const presets = useMemo<Preset<DemoItem>[]>(
    () => [
      { id: 'pair', label: t('demo.presetPair'), theoryTitle: t('demo.presetPair'), theory: t('demo.presetPairTheory'), build: demoBoard },
      { id: 'chain', label: t('demo.presetChain'), theoryTitle: t('demo.presetChain'), theory: t('demo.presetChainTheory'), build: chain },
    ],
    [t],
  )

  return (
    <Workspace
      ws={demoWs}
      title={title}
      tools={tools}
      sim
      flow
      presets={presets}
      renderInspector={(item, ws) => <DemoInspector item={item} ws={ws} />}
      paletteExtra={<p className="ws-muted">{t('demo.note')}</p>}
      legend={t('demo.legend')}
      hoverReadout={hoverReadout}
      dock={{ title: t('demo.dockTitle'), content: <DemoReadouts /> }}
    />
  )
}
