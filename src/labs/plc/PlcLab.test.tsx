import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { plc } from '../../engines'
import i18n from '../../i18n'
import { setPendingLoad, takePendingLoad, Toasts, ui, useUi } from '../../workspace'
import { resetUi } from '../../workspace/uiStore'
import PlcLab from './index'
import { metaOf, programOf, resetLabForTests, runtimeStore, scanOnce, selectionStore, ws } from './model'

function renderLab() {
  const router = createMemoryRouter(
    [
      { path: '/plc', element: <PlcLab /> },
      { path: '/analog', element: <p>analog page</p> },
    ],
    { initialEntries: ['/plc'] },
  )
  render(<RouterProvider router={router} />)
  return router
}

let saved: { ws: ReturnType<typeof ws.store.getState>; rt: ReturnType<typeof runtimeStore.getState>; sel: ReturnType<typeof selectionStore.getState> }

const scan = (n = 1) =>
  act(() => {
    for (let i = 0; i < n; i++) scanOnce(0.05)
  })

const cell = (name: string | RegExp) => screen.getByRole('button', { name })
const badge = () => screen.getByTestId('plc-badge').textContent
const outOn = (tag: string) => screen.getByTestId(`out-${tag}`).getAttribute('data-on') === 'true'

beforeEach(async () => {
  saved = { ws: ws.store.getState(), rt: runtimeStore.getState(), sel: selectionStore.getState() }
  // The scan loop runs from animation frames; tests drive scans by hand.
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  // jsdom's window is 1024px wide, which the panels treat as narrow (overlays, closed); test the desktop layout.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  ui.setPaletteOpen(true)
  ui.setInspectorOpen(true)
  await i18n.changeLanguage('en')
  resetLabForTests()
})

afterEach(async () => {
  vi.unstubAllGlobals()
  // Module-level state is shared with other test files: put it back as it was.
  ws.store.setState(saved.ws, true)
  runtimeStore.setState(saved.rt, true)
  selectionStore.setState(saved.sel, true)
  resetUi()
  await i18n.changeLanguage('he')
})

describe('ladder editor', () => {
  it('selecting a cell and changing its type in the cell editor updates the ladder', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.click(cell('Rung 000, contact 2: NC I0.1'))
    expect(screen.getByText('Rung 000 · contact 2')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Instruction type'), 'P')
    expect(cell('Rung 000, contact 2: P I0.1')).toHaveAttribute('aria-pressed', 'true')

    await user.selectOptions(screen.getByLabelText('Address (tag)'), 'M0.2')
    expect(cell('Rung 000, contact 2: P M0.2')).toBeInTheDocument()
  })

  it('changing an output to a timer moves its address to a timer and offers only timer addresses', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.click(cell('Rung 000, output: COIL Q0.0'))
    await user.selectOptions(screen.getByLabelText('Instruction type'), 'TON')

    expect(cell('Rung 000, output: TON T0')).toBeInTheDocument()
    const options = within(screen.getByLabelText('Address (tag)')).getAllByRole('option').map((o) => o.getAttribute('value'))
    expect(options).toEqual(['T0', 'T1', 'T2', 'T3'])

    const pt = screen.getByLabelText('Preset time PT (seconds)')
    await user.clear(pt)
    await user.type(pt, '3.5')
    expect(programOf().rungs[0].out.pt).toBe(3.5)
  })

  it('palette instructions go to the selected contact or to the output', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.click(cell('Rung 001, contact 2: wire'))
    await user.click(screen.getByRole('button', { name: /Normally closed NC/ }))
    expect(cell('Rung 001, contact 2: NC I0.0')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Up counter/ }))
    expect(cell('Rung 001, output: CTU C0')).toHaveAttribute('aria-pressed', 'true')
  })

  it('adds and removes an OR branch on the selected rung', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.click(cell('Rung 001, contact 1: NO I0.2'))
    await user.click(screen.getByRole('button', { name: 'OR branch' }))
    // Seeded with the rung's own output, as a seal-in.
    expect(cell('Rung 001, OR branch: NO Q0.1')).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Remove branch' }))
    expect(screen.queryByRole('button', { name: /Rung 001, OR branch/ })).not.toBeInTheDocument()
  })

  it('adds and deletes rungs, keeping the last one', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.click(screen.getByRole('button', { name: 'Add rung' }))
    expect(cell('Rung 002, contact 1: NO I0.0')).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(programOf().rungs).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Delete rung' }))
    expect(programOf().rungs).toHaveLength(1)
    expect(await screen.findByText("The last rung can't be deleted")).toBeInTheDocument()
  })

  it('undo and redo program edits, also with Ctrl+Z / Ctrl+Y', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.click(screen.getByRole('button', { name: 'Add rung' }))
    expect(programOf().rungs).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(programOf().rungs).toHaveLength(2)
    await user.keyboard('{Control>}y{/Control}')
    expect(programOf().rungs).toHaveLength(3)
    await user.keyboard('{Control>}z{/Control}')
    expect(programOf().rungs).toHaveLength(2)
  })

  it('typing a rung comment is one undo step', async () => {
    const user = userEvent.setup()
    renderLab()
    const original = programOf().rungs[0].comment
    const field = screen.getByLabelText('Rung comment')
    await user.clear(field)
    await user.type(field, 'Pump')
    expect(programOf().rungs[0].comment).toBe('Pump')
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(programOf().rungs[0].comment).toBe(original)
  })
})

describe('running', () => {
  it('input toggles drive the scan: Start seals in the motor, Stop drops it', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.click(screen.getByRole('button', { name: 'I0.0 Start' }))
    scan()
    await user.click(screen.getByRole('button', { name: 'I0.0 Start' }))
    scan()
    expect(outOn('Q0.0')).toBe(true)
    expect(cell('Rung 000, output: COIL Q0.0')).toHaveAttribute('data-live', 'true')
    expect(cell('Rung 000, OR branch: NO Q0.0')).toHaveAttribute('data-live', 'true')

    await user.click(screen.getByRole('button', { name: 'I0.1 Stop' }))
    scan()
    expect(outOn('Q0.0')).toBe(false)
    expect(cell('Rung 000, output: COIL Q0.0')).toHaveAttribute('data-live', 'false')
  })

  it('RUN/STOP button and Space stop and restart the scan', async () => {
    const user = userEvent.setup()
    renderLab()
    scan(2)
    expect(badge()).toBe('● RUN | 2 scans')

    await user.click(screen.getByRole('button', { name: 'RUN mode' }))
    expect(badge()).toBe('■ STOP | 2 scans')
    scan(3)
    expect(badge()).toBe('■ STOP | 2 scans')

    // Space must not be swallowed by the focused RUN button's own click; blur it first.
    act(() => (document.activeElement as HTMLElement).blur())
    await user.keyboard(' ')
    expect(badge()).toBe('● RUN | 2 scans')
    scan()
    expect(badge()).toBe('● RUN | 3 scans')
  })

  it('Space is ignored while typing in a field', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.click(screen.getByLabelText('Rung comment'))
    await user.keyboard(' ')
    expect(runtimeStore.getState().running).toBe(true)
  })

  it('shows timer values in the ladder and every timer, counter and M bit in the status list', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.selectOptions(screen.getByLabelText('Ready-made PLC programs'), 'traffic-light')
    scan(10)
    expect(within(screen.getByRole('list', { name: 'Ladder diagram' })).getByText('0.5s / 3.0s')).toBeInTheDocument()

    const status = within(screen.getByTestId('plc-status'))
    for (const tag of [...plc.TIMER_TAGS, ...plc.COUNTER_TAGS, ...plc.MEMORY_TAGS]) {
      expect(status.getByText(new RegExp(`^${tag.replace('.', '\\.')}\\b`))).toBeInTheDocument()
    }
  })

  it('reset memory clears outputs and the scan count', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.click(screen.getByRole('button', { name: 'I0.0 Start' }))
    scan()
    expect(outOn('Q0.0')).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Reset memory' }))
    expect(outOn('Q0.0')).toBe(false)
    expect(badge()).toBe('● RUN | 0 scans')
  })

  it('a preset loads its program, theory and plant', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.selectOptions(screen.getByLabelText('Ready-made PLC programs'), 'conveyor-counter')
    const preset = plc.PRESETS.find((p) => p.id === 'conveyor-counter')!
    expect(screen.getByTestId('plc-theory')).toHaveTextContent(preset.theory.en)
    expect(programOf().rungs).toHaveLength(preset.rungs.length)
    expect(screen.getByText(`🏭 Live plant: ${preset.name.en}`)).toBeInTheDocument()
  })
})

describe('IL export', () => {
  it('shows the program as IL and copies it', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderLab()
    await user.click(screen.getByRole('button', { name: 'IL code' }))
    const code = screen.getByTestId('plc-il-code').textContent
    expect(code).toBe(plc.generateIL(programOf()))
    expect(code).toContain('LD    I0.0')

    await user.click(screen.getByRole('button', { name: /Copy code/ }))
    expect(writeText).toHaveBeenCalledWith(code)
    expect(await screen.findByText('IL code copied to the clipboard')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('save and load', () => {
  const load = async (text: string) => {
    const input = screen.getByTestId('plc-file-input') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File([text], 'p.json', { type: 'application/json' })] } })
  }

  it('repairs a damaged file with normalizeProgram and says so', async () => {
    renderLab()
    const damaged = {
      app: 'glab',
      version: 1,
      lab: 'plc',
      items: [
        { id: 'r1', comment: 'bad', cols: [{ type: 'NO', tag: 'X9.9' }, { type: 'BOGUS', tag: 'I0.1' }], branches: 'nope', out: { type: 'TON', tag: 'Q0.0', pt: -3 } },
      ],
      plc: { plantMode: 'spaceship' },
    }
    await load(JSON.stringify(damaged))
    expect(await screen.findByText('Program loaded; damaged values were repaired')).toBeInTheDocument()
    const r = programOf().rungs[0]
    expect(r.cols).toEqual([
      { type: 'NO', tag: 'I0.0' },
      { type: 'EMPTY', tag: 'I0.1' },
      { type: 'EMPTY', tag: '' },
      { type: 'EMPTY', tag: '' },
    ])
    expect(r.out).toMatchObject({ type: 'TON', tag: 'T0', pt: 0.1 })
    expect(cell('Rung 000, output: TON T0')).toBeInTheDocument()
  })

  it('round-trips a saved program without a repair warning', async () => {
    const { buildPlcFile } = await import('./fileio')
    const { metaOf } = await import('./model')
    renderLab()
    const text = buildPlcFile(metaOf(), programOf())
    await load(text)
    expect(await screen.findByText('File opened')).toBeInTheDocument()
  })

  it('leaves the program alone for an unreadable file', async () => {
    renderLab()
    const before = programOf()
    await load('{not json')
    expect(await screen.findByText('Could not read the file')).toBeInTheDocument()
    expect(programOf()).toBe(before)
  })

  it("hands another lab's file to that lab, as the workspace does", async () => {
    const router = renderLab()
    // In the app the target lab shows the toast; here the PLC page unmounts, so render the shared list alone.
    render(<Toasts />)
    const before = programOf()
    const file = { app: 'glab', version: 1, lab: 'analog', items: [{ id: 'a', type: 'resistor' }] }
    await load(JSON.stringify(file))
    expect(await screen.findByText('analog page')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/analog')
    expect(screen.getByText('This file belongs to another lab, switching to it')).toBeInTheDocument()
    expect(takePendingLoad('analog')).toEqual({ lab: 'analog', items: file.items })
    expect(programOf()).toBe(before)
  })

  it('opens a PLC file that another lab handed over, with its plant', async () => {
    const { buildPlcFile } = await import('./fileio')
    const tank = plc.PRESETS.find((p) => p.id === 'tank-level')!
    const text = buildPlcFile({ id: 'meta', type: 'meta', plantMode: 'tank', presetId: tank.id }, plc.presetProgram(tank, 'en'))
    const { items } = JSON.parse(text)
    setPendingLoad({ lab: 'plc', items })
    renderLab()
    expect(await screen.findByText('File opened')).toBeInTheDocument()
    expect(programOf().rungs).toHaveLength(tank.rungs.length)
    expect(metaOf()).toMatchObject({ plantMode: 'tank', presetId: tank.id })
  })

  it('saving shows the saved toast', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
    renderLab()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('File saved')).toBeInTheDocument()
  })
})

describe('undo history', () => {
  const steps = () => ws.store.getState().history.past.length

  it('an edit that changes nothing adds no undo step', async () => {
    const user = userEvent.setup()
    renderLab()
    const before = steps()
    await user.click(cell('Rung 000, contact 1: NO I0.0'))
    await user.click(screen.getByRole('button', { name: /Normally open NO/ }))
    await user.selectOptions(screen.getByLabelText('Instruction type'), 'NO')
    expect(steps()).toBe(before)

    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(steps()).toBe(before + 1)
    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(steps()).toBe(before + 1)
  })
})

describe('number fields', () => {
  it('show the stored value after sanitizing and after an undo while focused', async () => {
    const user = userEvent.setup()
    renderLab()
    await user.click(cell('Rung 000, output: COIL Q0.0'))
    await user.selectOptions(screen.getByLabelText('Instruction type'), 'CTU')
    const pv = screen.getByLabelText('Preset value PV')
    await user.clear(pv)
    await user.type(pv, '2.5')
    expect(programOf().rungs[0].out.pv).toBe(2)
    expect(pv).toHaveValue(2)

    await user.selectOptions(screen.getByLabelText('Instruction type'), 'TON')
    const pt = screen.getByLabelText('Preset time PT (seconds)')
    await user.clear(pt)
    await user.type(pt, '3.5')
    expect(pt).toHaveFocus()
    act(() => ws.undo())
    expect(pt).toHaveValue(programOf().rungs[0].out.pt)
  })
})

describe('plant dock', () => {
  function DockState() {
    return <output data-testid="dock-collapsed">{String(useUi((s) => s.dockCollapsed))}</output>
  }

  it('collapses and expands through the shared dock state', async () => {
    const user = userEvent.setup()
    renderLab()
    render(<DockState />)
    expect(screen.getByRole('img', { name: 'Plant simulation' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Hide panel' }))
    expect(screen.getByTestId('dock-collapsed')).toHaveTextContent('true')
    expect(screen.queryByRole('img', { name: 'Plant simulation' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show panel' }))
    expect(screen.getByRole('img', { name: 'Plant simulation' })).toBeInTheDocument()
  })

  it('the dock region is named for the plant, not as a graph panel', () => {
    renderLab()
    expect(screen.getByRole('region', { name: 'Plant view' })).toContainElement(screen.getByRole('img', { name: 'Plant simulation' }))
    expect(screen.queryByRole('region', { name: 'Graph panel' })).toBeNull()
  })
})
