import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { demoAdapter, demoBoard, type DemoBlock, type DemoItem } from '../demo/demoAdapter'
import { buildSaveFile } from '../fileio'
import { createWorkspace, type Workspace as WorkspaceApi } from '../store'
import { resetUi, uiStore } from '../uiStore'
import type { ToolDef } from '../types'
import { BottomDock } from './BottomDock'
import { Workspace, type WorkspaceProps } from './Workspace'

const tools: ToolDef[] = [
  { id: 'block', icon: '▭', label: 'Block', key: 'KeyB' },
  { id: 'node', icon: '◉', label: 'Node', key: 'KeyN' },
  { id: 'rtool', icon: 'R', label: 'Resistor', key: 'KeyR' },
]

const presets = [
  { id: 'pair', label: 'Pair', theoryTitle: 'Pair title', theory: 'Pair theory', build: demoBoard },
  { id: 'empty', label: 'Empty', theoryTitle: 'Empty title', theory: 'Empty theory', build: () => [] },
]

function BlockInspector({ item, ws }: { item: DemoItem; ws: WorkspaceApi<DemoItem> }) {
  if (item.type !== 'block') return null
  return (
    <label>
      Label
      <input
        value={item.label}
        onChange={(e) => {
          const label = e.currentTarget.value
          ws.updateItem(item.id, (it) => ({ ...it, label }), { coalesceKey: `${item.id}:label` })
        }}
      />
    </label>
  )
}

function hoverReadout(item: DemoItem) {
  return <span>hover {item.id} {item.type === 'node' ? String(item.on) : ''}</span>
}

function renderWorkspace() {
  const ws = createWorkspace(demoAdapter, { initialItems: demoBoard() })
  const digital = createWorkspace({ ...demoAdapter, labId: 'digital' }, { initialItems: [] })
  const router = createMemoryRouter(
    [
      {
        path: '/analog',
        element: (
          <Workspace
            ws={ws}
            title="Analog"
            tools={tools}
            sim
            flow
            renderInspector={(item, w) => <BlockInspector item={item} ws={w} />}
            dock={{ title: 'Dock', content: <p>dock body</p> }}
            hoverReadout={hoverReadout}
            presets={presets}
          />
        ),
      },
      // Wrapped so React mounts a fresh Workspace, as switching between two lab pages does.
      {
        path: '/digital',
        element: (
          <section>
            <Workspace ws={digital} title="digital page" />
          </section>
        ),
      },
    ],
    { initialEntries: ['/analog'] },
  )
  render(<RouterProvider router={router} />)
  return { ws, digital, router, user: userEvent.setup() }
}

const has = (ws: WorkspaceApi<DemoItem>, id: string) => ws.doc().items.some((it) => it.id === id)

const canvas = () => screen.getByLabelText('Board') as HTMLCanvasElement
function pointer(type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number, over: Record<string, unknown> = {}) {
  fireEvent[type](canvas(), { pointerId: 1, button: 0, clientX: x, clientY: y, pointerType: 'mouse', ...over })
}

function mockNarrow(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

beforeEach(async () => {
  resetUi()
  await i18n.changeLanguage('en')
})

afterEach(async () => {
  // @ts-expect-error jsdom has no matchMedia; remove any mock so other tests see the default
  delete window.matchMedia
  vi.restoreAllMocks()
  await i18n.changeLanguage('he')
})

describe('keyboard shortcuts', () => {
  it('Delete removes the selection and Ctrl+Z brings it back', async () => {
    const { ws, user } = renderWorkspace()
    act(() => ws.setSelection(new Set(['block_1'])))
    await user.keyboard('{Delete}')
    expect(has(ws, 'block_1')).toBe(false)
    expect(has(ws, 'link_1')).toBe(false)
    await user.keyboard('{Control>}z{/Control}')
    expect(has(ws, 'block_1')).toBe(true)
    await user.keyboard('{Control>}y{/Control}')
    expect(has(ws, 'block_1')).toBe(false)
  })

  it('Ctrl+C then Ctrl+V pastes a copy and shows toasts', async () => {
    const { ws, user } = renderWorkspace()
    act(() => ws.setSelection(new Set(['block_2'])))
    await user.keyboard('{Control>}c{/Control}')
    expect(await screen.findByText('Copied: 1')).toBeInTheDocument()
    await user.keyboard('{Control>}v{/Control}')
    expect(await screen.findByText('Pasted: 1')).toBeInTheDocument()
    expect(ws.doc().items).toHaveLength(6)
  })

  it('Ctrl+A selects everything and a tool key picks the palette tool', async () => {
    const { ws, user } = renderWorkspace()
    await user.keyboard('{Control>}a{/Control}')
    expect(ws.store.getState().selection.size).toBe(5)
    await user.keyboard('b')
    expect(ws.store.getState().tool).toBe('block')
    expect(screen.getByRole('button', { name: /Block/ })).toHaveAttribute('aria-pressed', 'true')
    await user.keyboard('{Escape}')
    expect(ws.store.getState().tool).toBe('select')
  })

  it('R rotates the selected part as an undoable step', async () => {
    const { ws, user } = renderWorkspace()
    act(() => ws.setSelection(new Set(['block_1'])))
    await user.keyboard('r')
    expect((ws.doc().items[0] as DemoBlock).rot).toBe(90)
    await user.keyboard('{Control>}z{/Control}')
    expect((ws.doc().items[0] as DemoBlock).rot).toBe(0)
  })

  it('typing in an inspector field never deletes or undoes the board', async () => {
    const { ws, user } = renderWorkspace()
    act(() => ws.setSelection(new Set(['block_1'])))
    const field = screen.getByRole('textbox', { name: 'Label' })
    await user.click(field)
    await user.keyboard('{Backspace}{Backspace}X')
    expect(has(ws, 'block_1')).toBe(true)
    expect((ws.doc().items[0] as DemoBlock).label).toBe('X')
    await user.keyboard('{Control>}z{/Control}')
    expect((ws.doc().items[0] as DemoBlock).label).toBe('X')
    // Back on the board, one undo reverts the whole typing burst.
    field.blur()
    await user.keyboard('{Control>}z{/Control}')
    expect((ws.doc().items[0] as DemoBlock).label).toBe('R1')
  })

  it('Space on a focused toolbar button presses only that button', async () => {
    const { user } = renderWorkspace()
    const reset = screen.getByRole('button', { name: 'Reset' })
    reset.focus()
    await user.keyboard(' ')
    expect(uiStore.getState().resetToken).toBe(1)
    expect(uiStore.getState().running).toBe(true)
    reset.blur()
    await user.keyboard(' ')
    expect(uiStore.getState().running).toBe(false)
  })

  it('R with a selection never switches tools, even when nothing can rotate', async () => {
    const { ws, user } = renderWorkspace()
    act(() => ws.setSelection(new Set(['link_1'])))
    await user.keyboard('r')
    expect(ws.store.getState().tool).toBe('select')
    act(() => ws.setSelection(new Set()))
    await user.keyboard('r')
    expect(ws.store.getState().tool).toBe('rtool')
  })

  it('Escape cancels a box select in progress; the box does not come back on the next move', async () => {
    const { ws, user } = renderWorkspace()
    pointer('pointerDown', 10, 10)
    pointer('pointerMove', 200, 200)
    expect(ws.store.getState().box).not.toBeNull()
    await user.keyboard('{Escape}')
    expect(ws.store.getState().box).toBeNull()
    pointer('pointerMove', 250, 250)
    expect(ws.store.getState().box).toBeNull()
    pointer('pointerUp', 250, 250)
  })

  it('Escape cancels a drag and puts the part back', async () => {
    const { ws, user } = renderWorkspace()
    // Default view 800x600, camera at 0: block_1 (-120, 0) is at screen (280, 300).
    pointer('pointerDown', 280, 300)
    pointer('pointerMove', 340, 300)
    expect((ws.doc().items[0] as DemoBlock).x).toBe(-60)
    await user.keyboard('{Escape}')
    expect((ws.doc().items[0] as DemoBlock).x).toBe(-120)
    pointer('pointerMove', 400, 300)
    pointer('pointerUp', 400, 300)
    expect((ws.doc().items[0] as DemoBlock).x).toBe(-120)
    expect(ws.store.getState().history.past).toHaveLength(0)
  })

  it('keys pressed during a drag do nothing', async () => {
    const { ws, user } = renderWorkspace()
    act(() => ws.setSelection(new Set(['block_1'])))
    ws.beginTransient()
    await user.keyboard('{Delete}r')
    ws.endTransient(false)
    expect(has(ws, 'block_1')).toBe(true)
    expect((ws.doc().items[0] as DemoBlock).rot).toBe(0)
    expect(ws.store.getState().history.past).toHaveLength(0)
  })

  it('Ctrl+C with page text selected leaves the copy to the browser', async () => {
    const { ws, user } = renderWorkspace()
    act(() => ws.setSelection(new Set(['block_1'])))
    const text = screen.getByText('dock body')
    window.getSelection()!.selectAllChildren(text)
    await user.keyboard('{Control>}c{/Control}')
    expect(uiStore.getState().clipboard).toBeNull()
    window.getSelection()!.removeAllRanges()
  })

  it('shortcuts are off while the install dialog is open; Escape closes it', async () => {
    const { ws, user } = renderWorkspace()
    act(() => ws.setSelection(new Set(['block_1'])))
    await user.click(screen.getByRole('button', { name: 'Install' }))
    const dialog = screen.getByRole('dialog', { name: /Install Glab as an app/ })
    expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus()
    fireEvent.keyDown(document.body, { code: 'Delete', key: 'Delete' })
    expect(has(ws, 'block_1')).toBe(true)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('toolbar', () => {
  it('undo/redo buttons follow the history', async () => {
    const { ws, user } = renderWorkspace()
    const undo = screen.getByRole('button', { name: 'Undo' })
    const redo = screen.getByRole('button', { name: 'Redo' })
    expect(undo).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Blank board' }))
    expect(ws.doc().items).toHaveLength(0)
    expect(undo).toBeEnabled()
    await user.click(undo)
    expect(ws.doc().items).toHaveLength(5)
    expect(redo).toBeEnabled()
  })

  it('play/pause, speed and flow toggles change the shared state labs read', async () => {
    const { user } = renderWorkspace()
    await user.click(screen.getByRole('button', { name: 'Pause' }))
    expect(uiStore.getState().running).toBe(false)
    expect(screen.getByRole('button', { name: 'Run' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider', { name: 'Speed' }), { target: { value: '2.4' } })
    expect(uiStore.getState().speed).toBe(2.4)
    expect(screen.getByText('2.4x')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Flow: on' }))
    expect(uiStore.getState().showFlow).toBe(false)
    await user.click(screen.getByRole('button', { name: /Conventional/ }))
    expect(uiStore.getState().electronFlow).toBe(true)
    expect(await screen.findByText('Flow direction: electrons (-→+)')).toBeInTheDocument()
  })

  it('the inspector shows the count and a delete-all button for a multi-selection', async () => {
    const { ws, user } = renderWorkspace()
    act(() => ws.setSelection(new Set(['block_1', 'block_2'])))
    expect(screen.getByText('2 items selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete all' }))
    expect(ws.doc().items.map((it) => it.id)).toEqual(['node_1'])
  })
})

describe('panels', () => {
  it('on a wide screen both panels start open and toggle independently', async () => {
    const { user } = renderWorkspace()
    const palette = screen.getByRole('complementary', { name: 'Parts library' })
    const inspector = screen.getByRole('complementary', { name: 'Selected item properties' })
    expect(palette).toBeVisible()
    expect(inspector).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Parts' }))
    expect(palette).not.toBeVisible()
    expect(inspector).toBeVisible()
  })

  it('below 1080px both panels start closed and opening one closes the other', async () => {
    mockNarrow(true)
    const { user } = renderWorkspace()
    expect(screen.queryByRole('complementary')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Parts' }))
    expect(screen.getByRole('complementary', { name: 'Parts library' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Properties' }))
    expect(screen.getByRole('complementary', { name: 'Selected item properties' })).toBeVisible()
    expect(screen.queryByRole('complementary', { name: 'Parts library' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Parts' }))
    expect(screen.getByRole('complementary', { name: 'Parts library' })).toBeVisible()
    expect(screen.queryByRole('complementary', { name: 'Selected item properties' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('complementary')).toBeNull()
  })
})

describe('pointer tracking', () => {
  it('window blur forgets fingers, so a later single touch pans instead of pinching', () => {
    const { ws } = renderWorkspace()
    pointer('pointerDown', 100, 500, { pointerType: 'touch' })
    fireEvent.blur(window)
    pointer('pointerDown', 100, 500, { pointerId: 2, pointerType: 'touch' })
    pointer('pointerMove', 160, 500, { pointerId: 2, pointerType: 'touch' })
    expect(ws.store.getState().camera).toMatchObject({ x: -60, zoom: 1 })
  })

  it('a lost pointer capture forgets that finger', () => {
    const { ws } = renderWorkspace()
    pointer('pointerDown', 100, 500, { pointerType: 'touch' })
    fireEvent.lostPointerCapture(canvas(), { pointerId: 1 })
    pointer('pointerDown', 100, 500, { pointerId: 2, pointerType: 'touch' })
    pointer('pointerMove', 160, 500, { pointerId: 2, pointerType: 'touch' })
    expect(ws.store.getState().camera).toMatchObject({ x: -60, zoom: 1 })
  })

  it('redraws at the new pixel ratio when devicePixelRatio changes without a resize', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300)
    const listeners: (() => void)[] = []
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: (_: string, cb: () => void) => listeners.push(cb),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia
    const dpr = vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1)
    renderWorkspace()
    expect(canvas().width).toBe(400)
    dpr.mockReturnValue(2)
    act(() => listeners.forEach((cb) => cb()))
    expect(canvas().width).toBe(800)
  })
})

describe('presets', () => {
  it('the chosen preset and its explanation survive a tab round-trip', async () => {
    const { router, user } = renderWorkspace()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Ready-made exercises' }), 'empty')
    expect(screen.getByText('Empty theory')).toBeInTheDocument()
    await act(() => router.navigate('/digital'))
    await act(() => router.navigate('/analog'))
    expect(screen.getByRole('combobox', { name: 'Ready-made exercises' })).toHaveValue('empty')
    expect(screen.getByText('Empty theory')).toBeInTheDocument()
  })
})

describe('hover readout', () => {
  it('follows edits to the hovered item and disappears when it is deleted', async () => {
    const { ws } = renderWorkspace()
    act(() => ws.setHovered('node_1'))
    expect(screen.getByText('hover node_1 true')).toBeInTheDocument()
    act(() => ws.updateItem('node_1', (it) => ({ ...it, on: false })))
    expect(screen.getByText('hover node_1 false')).toBeInTheDocument()
    act(() => {
      ws.setSelection(new Set(['node_1']))
      ws.deleteSelection()
    })
    expect(screen.queryByText(/hover node_1/)).toBeNull()
  })
})

describe('bottom dock', () => {
  it('collapses, expands and maximises', async () => {
    const { user } = renderWorkspace()
    expect(screen.getByText('dock body')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Hide panel' }))
    expect(screen.queryByText('dock body')).toBeNull()
    expect(screen.getByText('Hidden')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Expand/ }))
    expect(uiStore.getState()).toMatchObject({ dockCollapsed: false, dockMode: 'expanded' })
    await user.click(screen.getByRole('button', { name: /Maximise/ }))
    expect(uiStore.getState().dockMode).toBe('max')
    await user.click(screen.getByRole('button', { name: /Restore/ }))
    expect(uiStore.getState().dockMode).toBe('normal')
  })

  it('collapsed, the dock takes its header height, so a header wrapped onto two rows is not cut off', async () => {
    const { user } = renderWorkspace()
    const region = screen.getByRole('region', { name: 'Graph panel' })
    expect(region.style.blockSize).not.toBe('')
    await user.click(screen.getByRole('button', { name: 'Hide panel' }))
    expect(region.style.blockSize).toBe('')
  })

  it('a lab can name the dock region; the default stays "Graph panel"', () => {
    render(
      <>
        <BottomDock title="Plant" label="Plant view">
          plant
        </BottomDock>
        <BottomDock title="Plots">plots</BottomDock>
      </>,
    )
    expect(screen.getByRole('region', { name: 'Plant view' })).toHaveTextContent('plant')
    expect(screen.getByRole('region', { name: 'Graph panel' })).toHaveTextContent('plots')
  })
})

describe('save and load', () => {
  it('save downloads the board as JSON for this lab', async () => {
    const { user } = renderWorkspace()
    let saved: Blob | null = null
    URL.createObjectURL = vi.fn((b: Blob) => {
      saved = b
      return 'blob:x'
    })
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(click).toHaveBeenCalled()
    const data = JSON.parse(await saved!.text())
    expect(data).toMatchObject({ app: 'glab', version: 1, lab: 'analog' })
    expect(data.items).toHaveLength(5)
  })

  it('load replaces the board as one undoable step', async () => {
    const { ws, user } = renderWorkspace()
    const items = [{ id: 'node_9', type: 'node', x: 0, y: 0, on: false }]
    const file = new File([buildSaveFile('analog', items as DemoItem[])], 'board.json', { type: 'application/json' })
    await user.upload(screen.getByTestId('workspace-file-input'), file)
    expect(await screen.findByText('File opened')).toBeInTheDocument()
    expect(ws.doc().items.map((it) => it.id)).toEqual(['node_9'])
    await user.keyboard('{Control>}z{/Control}')
    expect(ws.doc().items).toHaveLength(5)
  })

  it('a file that cannot be read shows an error instead of failing silently', async () => {
    renderWorkspace()
    const file = new File(['x'], 'x.json')
    file.text = () => Promise.reject(new Error('read failed'))
    fireEvent.change(screen.getByTestId('workspace-file-input'), { target: { files: [file] } })
    expect(await screen.findByText('Could not read the file')).toBeInTheDocument()
  })

  it('opening a file during a drag is refused without claiming success or moving the view', async () => {
    const { ws, user } = renderWorkspace()
    const cam = ws.store.getState().camera
    ws.beginTransient()
    const file = new File([buildSaveFile('analog', [])], 'b.json')
    await user.upload(screen.getByTestId('workspace-file-input'), file)
    expect(await screen.findByText('Finish the current drag and try again')).toBeInTheDocument()
    expect(screen.queryByText('File opened')).toBeNull()
    expect(ws.store.getState().camera).toBe(cam)
    ws.endTransient(false)
    expect(ws.doc().items).toHaveLength(5)
  })

  it('rejects a broken file and keeps the board', async () => {
    const { ws, user } = renderWorkspace()
    await user.upload(screen.getByTestId('workspace-file-input'), new File(['{not json'], 'x.json'))
    expect(await screen.findByText('Could not read the file')).toBeInTheDocument()
    const bad = new File([buildSaveFile('analog', [{ id: 'q', type: 'unknown' }])], 'y.json')
    await user.upload(screen.getByTestId('workspace-file-input'), bad)
    expect(await screen.findAllByText('Could not read the file')).toHaveLength(2)
    expect(ws.doc().items).toHaveLength(5)
  })

  it('a file saved in another lab switches to that lab and loads there', async () => {
    // The pending file is applied once the target lab's canvas has a size.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
    const { ws, digital, router, user } = renderWorkspace()
    const items = [{ id: 'node_7', type: 'node', x: 0, y: 0, on: true }]
    await user.upload(screen.getByTestId('workspace-file-input'), new File([buildSaveFile('digital', items as DemoItem[])], 'd.json'))
    expect(await screen.findByRole('heading', { level: 2, name: 'digital page' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/digital')
    expect(digital.doc().items.map((it) => it.id)).toEqual(['node_7'])
    expect(ws.doc().items).toHaveLength(5)
  })
})

describe('per-lab toolbar and inspector options', () => {
  function renderWith(props: Partial<WorkspaceProps<DemoItem>>) {
    const ws = createWorkspace(demoAdapter, { initialItems: demoBoard() })
    const router = createMemoryRouter([{ path: '/analog', element: <Workspace ws={ws} title="Analog" sim flow {...props} /> }], {
      initialEntries: ['/analog'],
    })
    render(<RouterProvider router={router} />)
    act(() => ws.setSelection(new Set([ws.doc().items[0].id])))
    return ws
  }

  it('the rotate button and its R help text can be renamed by the lab', () => {
    const ws = renderWith({ rotate: { label: 'Flip', help: 'Flip the block' } })
    const flip = screen.getByRole('button', { name: 'Flip', hidden: true })
    expect(screen.queryByRole('button', { name: 'Rotate', hidden: true })).toBeNull()
    expect(screen.getByText('Flip the block')).toBeInTheDocument()
    expect(screen.queryByText('Rotate 90°')).toBeNull()
    const before = ws.doc()
    fireEvent.click(flip)
    expect(ws.doc()).not.toBe(before)
  })

  it('without an override the rotate button and help keep their names', () => {
    renderWith({})
    expect(screen.getByRole('button', { name: 'Rotate', hidden: true })).toBeInTheDocument()
    expect(screen.getByText('Rotate 90°')).toBeInTheDocument()
  })

  it('a lab can hide the electron-flow toggle and keep the flow toggle', () => {
    renderWith({ electronFlow: false })
    expect(screen.getByRole('button', { name: 'Flow: on' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Conventional' })).toBeNull()
  })

  it('lab warnings show on the board in their own slot, apart from the legend', () => {
    renderWith({ legend: 'Colours', warnings: <span role="alert">Board has a problem</span> })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Board has a problem')
    expect(alert.closest('.ws-warnings')).not.toBeNull()
    expect(alert.closest('.ws-legend')).toBeNull()
    expect(screen.getByText('Colours').closest('.ws-legend')).not.toBeNull()
  })

  it('both flow toggles show by default with flow', () => {
    renderWith({})
    expect(screen.getByRole('button', { name: 'Flow: on' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Conventional' })).toBeInTheDocument()
  })
})

describe('translations', () => {
  it('shows Hebrew labels when the language is Hebrew', async () => {
    await i18n.changeLanguage('he')
    renderWorkspace()
    expect(screen.getByRole('toolbar', { name: 'סרגל כלים' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'בטל' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'ספריית רכיבים' })).toBeInTheDocument()
  })
})
