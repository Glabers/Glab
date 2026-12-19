import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { plc } from '../../engines'
import i18n from '../../i18n'
import { ui } from '../../workspace'
import PlcLab from './index'
import { programOf, resetLabForTests, runtimeStore, scanOnce, ws } from './model'

const scan = (n = 1) =>
  act(() => {
    for (let i = 0; i < n; i++) scanOnce(0.05)
  })

const cell = (name: string | RegExp) => screen.getByRole('button', { name })
const badge = () => screen.getByTestId('plc-badge').textContent
const outOn = (tag: string) => screen.getByTestId(`out-${tag}`).getAttribute('data-on') === 'true'

beforeEach(async () => {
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

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ladder editor', () => {
  it('selecting a cell and changing its type in the cell editor updates the ladder', async () => {
    const user = userEvent.setup()
    render(<PlcLab />)
    await user.click(cell('Rung 000, contact 2: NC I0.1'))
    expect(screen.getByText('Rung 000 · contact 2')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Instruction type'), 'P')
    expect(cell('Rung 000, contact 2: P I0.1')).toHaveAttribute('aria-pressed', 'true')

    await user.selectOptions(screen.getByLabelText('Address (tag)'), 'M0.2')
    expect(cell('Rung 000, contact 2: P M0.2')).toBeInTheDocument()
  })

  it('changing an output to a timer moves its address to a timer and offers only timer addresses', async () => {
    const user = userEvent.setup()
    render(<PlcLab />)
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
    render(<PlcLab />)
    await user.click(cell('Rung 001, contact 2: wire'))
    await user.click(screen.getByRole('button', { name: /Normally closed NC/ }))
    expect(cell('Rung 001, contact 2: NC I0.0')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Up counter/ }))
    expect(cell('Rung 001, output: CTU C0')).toHaveAttribute('aria-pressed', 'true')
  })

  it('adds and removes an OR branch on the selected rung', async () => {
    const user = userEvent.setup()
    render(<PlcLab />)
    await user.click(cell('Rung 001, contact 1: NO I0.2'))
    await user.click(screen.getByRole('button', { name: 'OR branch' }))
    // Seeded with the rung's own output, as a seal-in.
    expect(cell('Rung 001, OR branch: NO Q0.1')).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Remove branch' }))
    expect(screen.queryByRole('button', { name: /Rung 001, OR branch/ })).not.toBeInTheDocument()
  })

  it('adds and deletes rungs, keeping the last one', async () => {
    const user = userEvent.setup()
    render(<PlcLab />)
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
    render(<PlcLab />)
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
    render(<PlcLab />)
    const field = screen.getByLabelText('Rung comment')
    await user.clear(field)
    await user.type(field, 'Pump')
    expect(programOf().rungs[0].comment).toBe('Pump')
    const before = ws.store.getState().history.past.length
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(ws.store.getState().history.past.length).toBe(before - 1)
    expect(programOf().rungs[0].comment).not.toMatch(/P|Pu|Pum/)
  })
})

describe('running', () => {
  it('input toggles drive the scan: Start seals in the motor, Stop drops it', async () => {
    const user = userEvent.setup()
    render(<PlcLab />)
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
    render(<PlcLab />)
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
    render(<PlcLab />)
    await user.click(screen.getByLabelText('Rung comment'))
    await user.keyboard(' ')
    expect(runtimeStore.getState().running).toBe(true)
  })

  it('shows timer values in the ladder and every timer, counter and M bit in the status list', async () => {
    const user = userEvent.setup()
    render(<PlcLab />)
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
    render(<PlcLab />)
    await user.click(screen.getByRole('button', { name: 'I0.0 Start' }))
    scan()
    expect(outOn('Q0.0')).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Reset memory' }))
    expect(outOn('Q0.0')).toBe(false)
    expect(badge()).toBe('● RUN | 0 scans')
  })

  it('a preset loads its program, theory and plant', async () => {
    const user = userEvent.setup()
    render(<PlcLab />)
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
    render(<PlcLab />)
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
    render(<PlcLab />)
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
    render(<PlcLab />)
    const text = buildPlcFile(metaOf(), programOf())
    await load(text)
    expect(await screen.findByText('Program loaded')).toBeInTheDocument()
  })

  it('leaves the program alone for an unreadable file or another lab', async () => {
    render(<PlcLab />)
    const before = programOf()
    await load('{not json')
    expect(await screen.findByText("Couldn't read the file")).toBeInTheDocument()
    await load(JSON.stringify({ app: 'glab', version: 1, lab: 'analog', items: [] }))
    expect(await screen.findByText('This file belongs to another lab; open it from that lab')).toBeInTheDocument()
    expect(programOf()).toBe(before)
  })
})
