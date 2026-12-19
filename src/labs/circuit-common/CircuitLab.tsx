import { useCallback, useRef, type ReactNode } from 'react'
import { useWorkspace, Workspace, type Preset, type ToolDef, type WorkspaceApi } from '../../workspace'
import { CircuitInspector } from './CircuitInspector'
import { isTwoTerminal, type Part } from './geometry'
import { useCircuitT, type CircuitNs } from './i18n'
import { CircuitWarnings, HoverCard } from './Readouts'
import type { CircuitRuntime } from './runtime'
import { useCircuitLoop } from './useCircuitRuntime'
import { useDragToDraw } from './useDragToDraw'
import './circuit.css'

interface Props {
  ns: CircuitNs
  ws: WorkspaceApi<Part>
  rt: CircuitRuntime
  tools: readonly ToolDef[]
  presets: readonly Preset<Part>[]
  legendText: string
  dock: { title: ReactNode; controls?: ReactNode; content: ReactNode }
  /** Analog: a scope button in the inspector. */
  probe?: boolean
}

function ToolHint({ ns, ws }: { ns: CircuitNs; ws: WorkspaceApi<Part> }) {
  const { t } = useCircuitT(ns)
  const tool = useWorkspace(ws, (s) => s.tool)
  if (!isTwoTerminal(tool)) return null
  return <p className="ws-muted circuit-hint">{tool === 'wire' ? t('hint.dragWire') : t('hint.dragToDraw')}</p>
}

/** The workspace set up for a circuit board: drawing by drag, the simulation loop, inspector, hover card, legend. */
export function CircuitLab({ ns, ws, rt, tools, presets, legendText, dock, probe }: Props) {
  const { t } = useCircuitT(ns)
  const wrapRef = useRef<HTMLDivElement>(null)
  const redrawRef = useRef<(() => void) | null>(null)
  const redraw = useCallback(() => redrawRef.current?.(), [])
  useDragToDraw(ws, wrapRef)
  useCircuitLoop(ws, rt, redraw)

  return (
    <div ref={wrapRef} className="circuit-lab">
      <Workspace
        ws={ws}
        title={t('title')}
        tools={tools}
        sim
        flow
        presets={presets}
        renderInspector={(item, w) => <CircuitInspector key={item.id} ns={ns} item={item} ws={w} rt={probe ? rt : undefined} />}
        paletteExtra={<ToolHint ns={ns} ws={ws} />}
        legend={legendText}
        warnings={<CircuitWarnings ns={ns} rt={rt} />}
        hoverReadout={(item) => <HoverCard ns={ns} rt={rt} item={item} mode={ns} />}
        dock={dock}
        onRedrawReady={(fn) => {
          redrawRef.current = fn
        }}
      />
    </div>
  )
}
