import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { LABS } from '../../app/labs'
import { createCommands } from '../commands'
import { isNarrow, subscribeNarrow } from '../layout'
import { takePendingLoad } from '../fileio'
import { resolveShortcut } from '../shortcuts'
import { useWorkspace, type Workspace as WorkspaceApi } from '../store'
import { showToast, ui, useUi } from '../uiStore'
import type { ToolDef, WorkspaceItem } from '../types'
import { BottomDock } from './BottomDock'
import { CanvasView } from './CanvasView'
import { InstallDialog, Toasts } from './Overlays'
import { InspectorContent, PaletteContent, SidePanel, type Preset } from './Panels'
import { Toolbar } from './Toolbar'
import '../workspace.css'

const fitted = new WeakSet<object>()
const KNOWN_LABS = LABS.map((l) => l.id)

export interface WorkspaceProps<I extends WorkspaceItem> {
  ws: WorkspaceApi<I>
  /** The lab's name, shown as the page heading for screen readers. */
  title: string
  tools?: readonly ToolDef[]
  /** Show play/pause, reset and speed. */
  sim?: boolean
  /** Also show the flow and flow-direction toggles. */
  flow?: boolean
  /** With `flow`, also show the conventional / electron-flow toggle. Default true. */
  electronFlow?: boolean
  /** Renames the inspector's rotate button and the R line of the shortcut help (already translated). */
  rotate?: { label: string; help: string }
  presets?: readonly Preset<I>[]
  renderInspector?: (item: I, ws: WorkspaceApi<I>) => ReactNode
  /** Extra content in the palette panel, under the tools. */
  paletteExtra?: ReactNode
  /** `label` names the dock region for screen readers; default "Graph panel". */
  dock?: { title: ReactNode; label?: string; controls?: ReactNode; content: ReactNode }
  legend?: ReactNode
  /** Lab warnings (an unsolvable circuit), shown on the board under the legend. A component that renders nothing hides the slot. */
  warnings?: ReactNode
  hoverReadout?: (item: I) => ReactNode
  toolbarExtra?: ReactNode
  onRedrawReady?: (redraw: () => void) => void
}

/** The shared lab workspace: toolbar, palette, canvas, inspector, bottom dock, shortcuts and file I/O. */
export function Workspace<I extends WorkspaceItem>({
  ws,
  title,
  tools = [],
  sim = false,
  flow = false,
  electronFlow = true,
  rotate,
  presets,
  renderInspector,
  paletteExtra,
  dock,
  legend,
  warnings,
  hoverReadout,
  toolbarExtra,
  onRedrawReady,
}: WorkspaceProps<I>) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow)
  const paletteOpen = useUi((s) => s.paletteOpen)
  const inspectorOpen = useUi((s) => s.inspectorOpen)
  const fileRef = useRef<HTMLInputElement>(null)
  const presetId = useWorkspace(ws, (s) => s.presetId)

  const toolKeys = useMemo(() => new Map(tools.filter((d) => d.key).map((d) => [d.key!, d.id])), [tools])
  const cmd = useMemo(
    () =>
      createCommands(ws, {
        t,
        toolKeys,
        knownLabs: KNOWN_LABS,
        openLab: (lab) => void navigate(`/${lab}`),
      }),
    [ws, t, toolKeys, navigate],
  )

  useEffect(() => ui.syncLayout(narrow), [narrow])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isModalOpen()) return
      const action = resolveShortcut(e, { toolKeys, hasSim: sim })
      if (!action) return
      // Selected page text keeps the browser's own copy.
      if ((action.kind === 'copy' || action.kind === 'cut') && hasTextSelection()) return
      e.preventDefault()
      cmd.run(action)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cmd, toolKeys, sim])

  const onFirstLayout = () => {
    const pending = takePendingLoad(ws.adapter.labId)
    if (pending) {
      cmd.applyFile(pending)
      fitted.add(ws)
    } else if (!fitted.has(ws)) {
      fitted.add(ws)
      cmd.fit()
    }
  }

  const onPreset = (id: string) => {
    if (ws.busy()) return showToast(t('workspace.toast.busy'))
    const preset = presets?.find((p) => p.id === id)
    if (preset) {
      ws.setItems(preset.build())
      ws.setSelection(new Set())
      cmd.fit()
    }
    ws.setPreset(preset ? id : '')
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    let text: string
    try {
      text = await file.text()
    } catch {
      showToast(t('workspace.toast.loadError'))
      return
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
    cmd.loadText(text)
  }

  return (
    <div className="ws">
      <h2 className="visually-hidden">{title}</h2>
      <Toolbar ws={ws} cmd={cmd} sim={sim} flow={flow} electronFlow={electronFlow} narrow={narrow} onLoadClick={() => fileRef.current?.click()} extra={toolbarExtra} />
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        hidden
        data-testid="workspace-file-input"
        onChange={(e) => void onFile(e.currentTarget.files?.[0])}
      />
      <div className="ws-body">
        <SidePanel side="start" heading={t('workspace.paletteHeading')} open={paletteOpen} onClose={() => ui.setPaletteOpen(false)}>
          <PaletteContent ws={ws} tools={tools} presets={presets} presetId={presetId} onPreset={onPreset} hasSim={sim} rotateHelp={rotate?.help}>
            {paletteExtra}
          </PaletteContent>
        </SidePanel>
        <div className="ws-center">
          <CanvasView ws={ws} animate={sim} onFirstLayout={onFirstLayout} legend={legend} warnings={warnings} hoverReadout={hoverReadout} onRedrawReady={onRedrawReady} />
          {dock && (
            <BottomDock title={dock.title} label={dock.label} controls={dock.controls}>
              {dock.content}
            </BottomDock>
          )}
        </div>
        <SidePanel side="end" heading={t('workspace.inspectorHeading')} open={inspectorOpen} onClose={() => ui.setInspectorOpen(false)}>
          <InspectorContent ws={ws} onCopy={cmd.copy} render={renderInspector} rotateLabel={rotate?.label} />
        </SidePanel>
      </div>
      <Toasts />
      <InstallDialog />
    </div>
  )
}

function hasTextSelection() {
  const sel = window.getSelection()
  return sel !== null && !sel.isCollapsed && sel.toString().trim() !== ''
}

function isModalOpen() {
  return document.querySelector('[aria-modal="true"]') !== null
}
