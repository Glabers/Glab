import { useEffect, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { DOCK_HEADER_PX, dockHeight } from '../layout'
import { ui, useUi } from '../uiStore'

function useWindowSize() {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return size
}

interface Props {
  title: ReactNode
  /** Accessible name of the dock region, already translated. Default: "Graph panel". */
  label?: string
  controls?: ReactNode
  children?: ReactNode
}

export function BottomDock({ title, label, controls, children }: Props) {
  const { t } = useTranslation()
  const collapsed = useUi((s) => s.dockCollapsed)
  const mode = useUi((s) => s.dockMode)
  const customPx = useUi((s) => s.dockCustomPx)
  const win = useWindowSize()
  const sectionRef = useRef<HTMLElement>(null)
  const drag = useRef<{ id: number; startY: number; startH: number } | null>(null)
  const [resizing, setResizing] = useState(false)
  const height = dockHeight(mode, customPx, win.w, win.h)

  const toggleMode = (target: 'expanded' | 'max') => {
    if (collapsed || mode !== target) ui.setDock({ dockCollapsed: false, dockMode: target })
    else ui.setDock({ dockMode: 'normal' })
  }
  const onDoubleClick = (e: MouseEvent) => {
    if ((e.target as Element).closest('button')) return
    if (collapsed || mode === 'normal' || mode === 'custom') ui.setDock({ dockCollapsed: false, dockMode: 'expanded' })
    else ui.setDock({ dockMode: 'normal' })
  }

  const onGripDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { id: e.pointerId, startY: e.clientY, startH: collapsed ? (sectionRef.current?.offsetHeight || DOCK_HEADER_PX) : height }
    setResizing(true)
  }
  const onGripMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    ui.setDock({ dockCollapsed: false, dockMode: 'custom', dockCustomPx: d.startH + (d.startY - e.clientY) })
  }
  const onGripUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    setResizing(false)
  }

  return (
    <section
      ref={sectionRef}
      className={`ws-dock${collapsed ? ' is-collapsed' : ''}${resizing ? ' is-resizing' : ''}`}
      // Collapsed, the dock is as tall as its header, which grows when its rows wrap.
      style={collapsed ? undefined : { blockSize: height }}
      aria-label={label || t('workspace.dock.region')}
    >
      <div
        className="ws-dock-grip"
        role="separator"
        aria-orientation="horizontal"
        aria-label={t('workspace.dock.resize')}
        title={t('workspace.dock.resize')}
        onPointerDown={onGripDown}
        onPointerMove={onGripMove}
        onPointerUp={onGripUp}
        onPointerCancel={onGripUp}
        onDoubleClick={onDoubleClick}
      >
        <span />
      </div>
      <header className="ws-dock-head" onDoubleClick={onDoubleClick}>
        <div className="ws-row">
          <button
            type="button"
            className="ws-btn"
            aria-label={collapsed ? t('workspace.dock.show') : t('workspace.dock.hide')}
            aria-expanded={!collapsed}
            onClick={() => ui.setDock({ dockCollapsed: !collapsed })}
          >
            {collapsed ? '▲' : '▼'}
          </button>
          <button type="button" className="ws-btn ws-btn-cyan" aria-pressed={!collapsed && mode === 'expanded'} onClick={() => toggleMode('expanded')}>
            {!collapsed && mode === 'expanded' ? `⤡ ${t('workspace.dock.normal')}` : `⤢ ${t('workspace.dock.expand')}`}
          </button>
          <button type="button" className="ws-btn ws-btn-purple" aria-pressed={!collapsed && mode === 'max'} onClick={() => toggleMode('max')}>
            {!collapsed && mode === 'max' ? `⤡ ${t('workspace.dock.restore')}` : `⛶ ${t('workspace.dock.max')}`}
          </button>
          <span className="ws-dock-title">{title}</span>
          <span className="ws-dock-badge mono">{collapsed ? t('workspace.dock.hidden') : `${height}px`}</span>
        </div>
        {controls && <div className="ws-row">{controls}</div>}
      </header>
      {!collapsed && <div className="ws-dock-body">{children}</div>}
    </section>
  )
}
