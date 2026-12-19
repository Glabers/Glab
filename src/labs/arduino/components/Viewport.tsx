import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { useWorkspace } from '../../../workspace'
import type { ArduinoLab } from '../lab'
import { diagnosticText, partLabel, pinLabel } from '../labels'
import { isPart } from '../model'
import { createScene, type SceneApi, type ScenePick } from '../scene/load'

type ViewState = 'loading' | 'ready' | 'failed'

function samePick(a: ScenePick | null, b: ScenePick | null): boolean {
  if (a === b) return true
  if (!a || !b || a.kind !== b.kind) return false
  if (a.kind === 'pin' && b.kind === 'pin') return a.ref === b.ref
  if ('id' in a && 'id' in b) return a.id === b.id
  return true
}

export function Viewport({ lab, sceneRef }: { lab: ArduinoLab; sceneRef: RefObject<SceneApi | null> }) {
  const { t } = useTranslation('arduino')
  const host = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<ViewState>('loading')
  const [hover, setHover] = useState<ScenePick | null>(null)

  useEffect(() => {
    const el = host.current
    if (!el) return
    let disposed = false
    let scene: SceneApi | null = null
    const unsubs: (() => void)[] = []
    createScene(el, {
      onClick: (pick) => lab.clickScene(pick),
      onHover: (pick) => setHover((prev) => (samePick(prev, pick) ? prev : pick)),
      onButton: (id, pressed) => lab.setButton(id, pressed),
    })
      .then((s) => {
        if (disposed) return s.dispose()
        scene = s
        sceneRef.current = s
        const ws = lab.ws.store.getState()
        s.setItems(ws.history.present.items)
        s.setSelection(ws.selection)
        const ls = lab.store.getState()
        s.setWireMode(ls.wireMode)
        s.setWireStart(ls.wireStart)
        s.update(lab.snapshot())
        unsubs.push(
          lab.ws.store.subscribe((next, prev) => {
            if (next.history.present !== prev.history.present) s.setItems(next.history.present.items)
            if (next.selection !== prev.selection || next.history.present !== prev.history.present) s.setSelection(next.selection)
          }),
          lab.store.subscribe((next, prev) => {
            if (next.wireMode !== prev.wireMode) s.setWireMode(next.wireMode)
            if (next.wireStart !== prev.wireStart || next.wireMode !== prev.wireMode) s.setWireStart(next.wireStart)
          }),
        )
        setView('ready')
      })
      .catch((err: unknown) => {
        if (disposed) return
        console.warn('Arduino 3D view unavailable:', err)
        setView('failed')
      })
    return () => {
      disposed = true
      for (const u of unsubs) u()
      scene?.dispose()
      sceneRef.current = null
    }
  }, [lab, sceneRef])

  return (
    <div className="ard-viewport" role="region" aria-label={t('view.label')}>
      <div ref={host} className="ard-host" />
      {view === 'ready' && <p className="ard-hint">{t('view.hint')}</p>}
      <Tooltip lab={lab} hover={view === 'ready' ? hover : null} />
      <StatusOverlay lab={lab} />
      {view !== 'ready' && (
        <div className={`ard-overlay${view === 'failed' ? ' is-failed' : ''}`} role={view === 'failed' ? 'alert' : 'status'}>
          {view === 'loading' ? `⏳ ${t('view.loading')}` : t('view.failed')}
        </div>
      )}
    </div>
  )
}

function Tooltip({ lab, hover }: { lab: ArduinoLab; hover: ScenePick | null }) {
  const { t } = useTranslation('arduino')
  const wireMode = useStore(lab.store, (s) => s.wireMode)
  const items = useWorkspace(lab.ws, (s) => s.history.present.items)
  let text: string | null = null
  if (hover?.kind === 'pin') {
    const label = pinLabel(t, hover.info)
    text = wireMode ? t('pin.connect', { label }) : label
  } else if (hover?.kind === 'reset') text = t('pin.reset')
  else if (hover?.kind === 'part' || hover?.kind === 'button') {
    const part = items.find((it) => it.id === hover.id)
    if (part && isPart(part)) text = partLabel(t, part)
  }
  if (!text) return null
  return (
    <div className="ard-tooltip" role="status">
      <bdi>{text}</bdi>
    </div>
  )
}

function StatusOverlay({ lab }: { lab: ArduinoLab }) {
  const { t } = useTranslation('arduino')
  const status = useStore(lab.store, (s) => s.status)
  const lagging = useStore(lab.store, (s) => s.lagging)
  const diagnostics = useStore(lab.store, (s) => s.diagnostics)
  const items = useWorkspace(lab.ws, (s) => s.history.present.items)
  const selected = useWorkspace(lab.ws, (s) => {
    const [id] = s.selection
    return id === undefined ? undefined : s.history.present.items.find((it) => it.id === id)
  })
  const selection = !selected ? null : isPart(selected) ? t('selection.part', { part: partLabel(t, selected) }) : t('selection.wire')

  return (
    <div className="ard-status">
      <div className="ard-status-row">
        <span className={`ard-pill is-${status}`} data-testid="sim-status">
          {t(`status.${status}`)}
        </span>
        {lagging && <span className="ard-pill is-lagging">{t('status.lagging')}</span>}
        {selection && <span className="ard-pill is-selection">{selection}</span>}
      </div>
      {diagnostics.length > 0 && (
        <ul className="ard-diags" aria-label={t('diag.heading')}>
          {diagnostics.map((d, i) => (
            <li key={`${d.kind}:${d.partId ?? d.pin ?? d.ref ?? i}`} className={`ard-diag is-${d.kind}`}>
              ⚠ {diagnosticText(t, d, items)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
