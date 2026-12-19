import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { control } from '../../engines'
import { useUi, useWorkspace, Workspace, type Preset, type ToolDef, type WorkspaceApi } from '../../workspace'
import { blockFlags } from './adapter'
import { resultFor, type LabResult } from './analysis'
import { DockContent, PlotTabs } from './components/Dock'
import { HoverCard } from './components/HoverCard'
import { Inspector } from './components/Inspector'
import { LiveBar } from './components/LiveBar'
import { labStore, useLab } from './labState'
import { advanceLive, resetLive, updateLiveDiagram } from './live'
import { buildPreset, type ControlItem } from './model'
import { usePaletteAdd } from './usePaletteAdd'
import { usePortWiring } from './usePortWiring'
import './control.css'

type Group = 'sources' | 'controllers' | 'processes' | 'nonlinear'

/** Palette order, groups and icons as in the prototype. */
const PALETTE: readonly [control.BlockType, string, Group][] = [
  ['step', '┌─', 'sources'],
  ['disturb', '⚡', 'sources'],
  ['sum', 'Σ', 'sources'],
  ['scope', '📈', 'sources'],
  ['gain', 'K', 'controllers'],
  ['pid', 'PID', 'controllers'],
  ['leadlag', 'L/L', 'controllers'],
  ['firstorder', '1/τs', 'processes'],
  ['secondorder', 'ωn', 'processes'],
  ['tf', 'N/D', 'processes'],
  ['integrator', 'K/s', 'processes'],
  ['deriv', 'Ks', 'processes'],
  ['sensor', 'H(s)', 'processes'],
  ['delay', 'e⁻ᵀˢ', 'nonlinear'],
  ['sat', '╱‾', 'nonlinear'],
  ['relay', '⎸‾', 'nonlinear'],
]

function flagsFor(r: LabResult): Map<string, 'lin' | 'warn'> {
  const m = new Map<string, 'lin' | 'warn'>()
  for (const id of r.analysis.linearisedBlockIds) m.set(id, 'lin')
  for (const i of [...r.analysis.issues, ...r.sim.issues]) if (i.blockId) m.set(i.blockId, 'warn')
  return m
}

interface Props {
  ws: WorkspaceApi<ControlItem>
}

/** Keeps line colours, block badges and the live simulation in step with the board. Renders nothing, so board
 * edits re-render only this, not the whole workspace. */
function EngineSync({ ws, redraw }: { ws: WorkspaceApi<ControlItem>; redraw: () => void }) {
  const doc = useWorkspace(ws, (s) => s.history.present)
  const result = resultFor(doc)
  const live = useLab((s) => s.live)
  const resetToken = useUi((s) => s.resetToken)

  useEffect(() => {
    blockFlags.map = flagsFor(result)
    if (live) updateLiveDiagram(result.diagram)
    else labStore.setState({ signals: result.sim.finalOutputs })
    redraw()
  }, [result, live, redraw])

  // Line colours follow the block outputs; repaint when they change while the simulation is paused.
  useEffect(() => labStore.subscribe((s, prev) => s.signals !== prev.signals && redraw()), [redraw])

  const firstReset = useRef(resetToken)
  useEffect(() => {
    if (resetToken !== firstReset.current) resetLive()
  }, [resetToken])

  // The workspace index exports no uiStore, so the frame loop reads the toolbar state through refs.
  const running = useUi((s) => s.running)
  const speed = useUi((s) => s.speed)
  const simRef = useRef({ running, speed })
  useEffect(() => {
    simRef.current = { running, speed }
  }, [running, speed])

  useEffect(() => {
    if (!live) return
    let raf = 0
    let last = -1
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = last < 0 ? 0 : (now - last) / 1000
      last = now
      const u = simRef.current
      if (u.running && dt > 0) advanceLive(dt * u.speed)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [live])
  return null
}

export function ControlLab({ ws }: Props) {
  const { t, i18n } = useTranslation('control')
  const rootRef = useRef<HTMLDivElement>(null)
  const redrawRef = useRef<() => void>(() => {})
  const redraw = useCallback(() => redrawRef.current(), [])
  const lang = i18n.resolvedLanguage === 'en' ? 'en' : 'he'

  usePortWiring(rootRef, ws, redraw)
  usePaletteAdd(ws)

  const tools = useMemo<ToolDef[]>(
    () => PALETTE.map(([type, icon, group]) => ({ id: type, icon, label: t(`blocks.${type}`), group: t(`groups.${group}`) })),
    [t],
  )
  const presets = useMemo<Preset<ControlItem>[]>(
    () =>
      control.CONTROL_PRESETS.map((p) => ({
        id: p.id,
        label: p.title[lang],
        theory: p.theory[lang],
        build: () => buildPreset(p, ws.newId),
      })),
    [lang, ws],
  )

  return (
    <div ref={rootRef} className="ctl-root">
      <EngineSync ws={ws} redraw={redraw} />
      <Workspace
        ws={ws}
        title={t('title')}
        tools={tools}
        sim
        flow
        presets={presets}
        renderInspector={(item, w) => <Inspector key={item.id} item={item} ws={w} />}
        dock={{ title: t('dock.title'), controls: <PlotTabs />, content: <DockContent ws={ws} /> }}
        legend={t('legend')}
        hoverReadout={(item) => <HoverCard item={item} ws={ws} />}
        toolbarExtra={<LiveBar ws={ws} />}
        onRedrawReady={(fn) => (redrawRef.current = fn)}
      />
    </div>
  )
}
