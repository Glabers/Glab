import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { control } from '../../engines'
import i18n from '../../i18n'
import { createWorkspace, SELECT_TOOL, ui, type WorkspaceApi } from '../../workspace'
import { resetUi } from '../../workspace/uiStore'
import { controlAdapter } from './adapter'
import { ControlLab } from './ControlLab'
import { labStore } from './labState'
import { advanceLive, liveSim, stopLive } from './live'
import { buildPreset, createBlockItem, inputPorts, outputPort, type BlockItem, type ControlItem } from './model'

type Ws = WorkspaceApi<ControlItem>

// With no layout in jsdom the view stays 800x600 at zoom 1 around (0, 0): screen (400, 300) is world (0, 0).
const toScreen = (x: number, y: number) => ({ clientX: x + 400, clientY: y + 300 })

function renderLab(items: ControlItem[]) {
  const ws = createWorkspace(controlAdapter, { initialItems: items })
  const router = createMemoryRouter([{ path: '/control', element: <ControlLab ws={ws} /> }], { initialEntries: ['/control'] })
  const { unmount } = render(<RouterProvider router={router} />)
  return { ws, user: userEvent.setup(), unmount }
}

let n = 0
const preset = (id: string) => buildPreset(control.CONTROL_PRESETS.find((p) => p.id === id)!, (t) => `${t}_p${++n}`)
const block = (type: control.BlockType, id: string, x: number, y: number) => createBlockItem(type, id, { x, y })
const conns = (ws: Ws) => ws.doc().items.filter((it) => it.type === 'conn')
const find = <T extends control.BlockType>(ws: Ws, type: T) =>
  ws.doc().items.find((it) => it.type === type) as Extract<BlockItem, { type: T }>
const canvas = () => document.querySelector('canvas.ws-canvas') as HTMLCanvasElement
const pointer = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number) =>
  fireEvent[type](canvas(), { pointerId: 1, button: 0, pointerType: 'mouse', ...toScreen(x, y) })
const closedLoop = () => screen.getByTestId('tf-closed').textContent

const realMatchMedia = window.matchMedia

beforeEach(async () => {
  // jsdom's window is 1024 px wide, which the workspace treats as a narrow screen with closed panels.
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
  resetUi()
  stopLive()
  labStore.setState({ plot: 'time', live: false, stepValue: 1, signals: {} })
  await i18n.changeLanguage('en')
})

afterEach(async () => {
  window.matchMedia = realMatchMedia
  stopLive()
  await i18n.changeLanguage('he')
})

describe('palette', () => {
  it('one click on a palette item adds that block at the view centre, selected, with the select tool back', async () => {
    const { ws, user } = renderLab([])
    await user.click(screen.getByRole('button', { name: 'Gain' }))
    const g = find(ws, 'gain')
    expect(g).toMatchObject({ x: 0, y: 0, k: 1.5, flip: false })
    expect([...ws.store.getState().selection]).toEqual([g.id])
    expect(ws.store.getState().tool).toBe(SELECT_TOOL)
    expect(ws.doc().items).toHaveLength(1)
  })

  it('the block just added can be wired straight away by dragging from its output', async () => {
    const { ws, user } = renderLab([block('scope', 'y', 200, 0)])
    await user.click(screen.getByRole('button', { name: 'Gain' }))
    const out = outputPort(find(ws, 'gain'))!
    const into = inputPorts(find(ws, 'scope'))[0]
    pointer('pointerDown', out.x, out.y)
    pointer('pointerMove', 100, 0)
    pointer('pointerUp', into.x, into.y)
    expect(conns(ws)).toEqual([expect.objectContaining({ from: find(ws, 'gain').id, to: 'y', toPort: 0 })])
  })

  it('adding the same block twice does not stack the copies on one spot', async () => {
    const { ws, user } = renderLab([])
    await user.click(screen.getByRole('button', { name: 'Gain' }))
    await user.click(screen.getByRole('button', { name: 'Gain' }))
    const [a, b] = ws.doc().items as BlockItem[]
    expect(a.x !== b.x || a.y !== b.y).toBe(true)
  })

  it('on a narrow screen the palette closes after a block is added', async () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia
    const { ws, user } = renderLab([])
    await user.click(screen.getByRole('button', { name: 'Parts' }))
    const gain = screen.getByRole('button', { name: 'Gain' })
    expect(gain).toBeVisible()
    await user.click(gain)
    expect(find(ws, 'gain')).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Gain' })).toBeNull()
  })

  it('every block type in the palette adds a block of that type', async () => {
    const { ws, user } = renderLab([])
    for (const type of control.BLOCK_TYPES) {
      const name = i18n.t(`blocks.${type}`, { ns: 'control' })
      await user.click(screen.getByRole('button', { name }))
    }
    expect(ws.doc().items.map((it) => it.type).sort()).toEqual([...control.BLOCK_TYPES].sort())
  })
})

describe('connecting blocks', () => {
  const board = () => [block('step', 'r', -200, 0), block('gain', 'g', 0, 0), block('scope', 'y', 200, 0)]

  it('dragging from an output port to an input port adds a line and leaves the block in place', () => {
    const { ws } = renderLab(board())
    // r output at x = -154, gain input at x = -39.
    pointer('pointerDown', -154, 0)
    pointer('pointerMove', -100, 10)
    pointer('pointerUp', -39, 0)
    expect(conns(ws)).toEqual([expect.objectContaining({ from: 'r', to: 'g', toPort: 0 })])
    expect(find(ws, 'step')).toMatchObject({ x: -200, y: 0 })
  })

  it('a new line keeps the chosen preset and its explanation', () => {
    const { ws } = renderLab(board())
    act(() => ws.setPreset('p-first-order'))
    pointer('pointerDown', -154, 0)
    pointer('pointerUp', -39, 0)
    expect(conns(ws)).toHaveLength(1)
    expect(ws.store.getState().presetId).toBe('p-first-order')
  })

  it('releasing away from an input adds nothing; Escape cancels a drag', () => {
    const { ws } = renderLab(board())
    pointer('pointerDown', -154, 0)
    pointer('pointerUp', -100, 80)
    pointer('pointerDown', -154, 0)
    fireEvent.keyDown(window, { code: 'Escape', key: 'Escape' })
    pointer('pointerUp', -39, 0)
    expect(conns(ws)).toEqual([])
  })

  it('a new line into a used input replaces the old one, as one undo step', async () => {
    const { ws, user } = renderLab([...board(), block('step', 'r2', -200, 100)])
    pointer('pointerDown', -154, 0)
    pointer('pointerUp', -39, 0)
    pointer('pointerDown', -154, 100)
    pointer('pointerUp', -39, 0)
    expect(conns(ws)).toEqual([expect.objectContaining({ from: 'r2', to: 'g' })])
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(conns(ws)).toEqual([expect.objectContaining({ from: 'r', to: 'g' })])
  })

  it('a line can be selected by clicking it and deleted with Delete', async () => {
    const { ws, user } = renderLab([...board(), { id: 'c', type: 'conn', from: 'g', to: 'y', toPort: 0 }])
    // Gain output x = 39, scope input x = 156: click the middle of the line.
    pointer('pointerDown', 100, 0)
    pointer('pointerUp', 100, 0)
    expect([...ws.store.getState().selection]).toEqual(['c'])
    expect(screen.getByText('Signal line')).toBeInTheDocument()
    await user.keyboard('{Delete}')
    expect(conns(ws)).toEqual([])
  })

  it('connecting r(t) through the gain to the scope gives T(s) = K', () => {
    renderLab(board())
    expect(closedLoop()).not.toContain('1.5')
    pointer('pointerDown', -154, 0)
    pointer('pointerUp', -39, 0)
    pointer('pointerDown', 39, 0)
    pointer('pointerUp', 156, 0)
    expect(closedLoop()).toContain('1.5')
  })
})

describe('inspector', () => {
  it.each([
    ['en', 'Flip', 'Flip the block (input ↔ output)'],
    ['he', 'היפוך', 'היפוך הבלוק (כניסה ↔ מוצא)'],
  ] as const)('%s: the rotate button and the R help say "flip", and the button flips the block', async (lang, label, help) => {
    await i18n.changeLanguage(lang)
    const { ws, user } = renderLab(preset('p-first-order'))
    act(() => ws.setSelection(new Set([find(ws, 'gain').id])))
    expect(screen.queryByRole('button', { name: lang === 'en' ? 'Rotate' : 'סובב' })).toBeNull()
    expect(screen.getByText(help)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: label }))
    expect(find(ws, 'gain').flip).toBe(true)
  })

  it('editing a field changes the block and the transfer function', async () => {
    const { ws, user } = renderLab(preset('p-first-order'))
    const g = find(ws, 'gain')
    act(() => ws.setSelection(new Set([g.id])))
    const field = screen.getByLabelText('Gain K')
    await user.clear(field)
    await user.type(field, '7')
    expect(find(ws, 'gain').k).toBe(7)
    expect(closedLoop()).toContain('7')
    expect(closedLoop()).toContain('s + 8')
  })

  it.each([
    ['pid', 'Filter N', '0', 'N', 1],
    ['secondorder', 'ωn (rad/s)', '0.01', 'wn', 0.05],
    ['firstorder', 'Time constant τ', '0', 'tau', 0.001],
    ['deriv', 'Filter τ', '0', 'tau', 0.01],
    ['leadlag', 'τp (pole)', '-1', 'tp', 0.001],
    ['delay', 'Delay Td (s)', '-2', 'td', 0],
  ] as const)('%s: a %s below the engine limit is stored and shown as the limit', async (type, label, typed, key, limit) => {
    const { ws, user } = renderLab([block(type, 'b', 0, 0)])
    act(() => ws.setSelection(new Set(['b'])))
    const field = screen.getByLabelText(label)
    expect(field).toHaveAttribute('min', String(limit))
    await user.clear(field)
    await user.type(field, typed)
    await user.tab()
    expect((find(ws, type) as unknown as Record<string, number>)[key]).toBe(limit)
    expect(field).toHaveValue(limit)
  })

  it('typing a value that starts below the limit ("0.5" for τ) is not cut off while typing', async () => {
    const { ws, user } = renderLab([block('firstorder', 'b', 0, 0)])
    act(() => ws.setSelection(new Set(['b'])))
    const field = screen.getByLabelText('Time constant τ')
    await user.clear(field)
    await user.type(field, '0.5')
    expect(find(ws, 'firstorder').tau).toBe(0.5)
    expect(field).toHaveValue(0.5)
  })

  it('a value below the limit loaded from a file is shown as the limit the engine uses', () => {
    const { ws } = renderLab([{ ...block('pid', 'b', 0, 0), N: 0 } as ControlItem])
    act(() => ws.setSelection(new Set(['b'])))
    expect(screen.getByLabelText('Filter N')).toHaveValue(1)
  })

  it('flipping the feedback sign of the summing junction makes preset 1 unstable', async () => {
    const { ws, user } = renderLab(preset('p-first-order'))
    expect(screen.getByTestId('stability')).toHaveTextContent('Stable')
    act(() => ws.setSelection(new Set([find(ws, 'sum').id])))
    await user.click(screen.getByRole('button', { name: /Flip input 2 sign/ }))
    expect(screen.getByTestId('stability')).toHaveTextContent('Unstable')
  })

  it('switching the junction to 3 inputs keeps the feedback line on the bottom input', async () => {
    const { ws, user } = renderLab(preset('p-first-order'))
    const s = find(ws, 'sum')
    act(() => ws.setSelection(new Set([s.id])))
    await user.click(screen.getByRole('button', { name: /Switch 2 \/ 3 inputs/ }))
    expect(conns(ws).find((c) => c.type === 'conn' && c.to === s.id && c.toPort !== 0)).toMatchObject({ toPort: 2 })
    expect(screen.getByTestId('stability')).toHaveTextContent('Stable')
  })

  it('an improper transfer function block is reported and the time plot is empty', async () => {
    const { ws, user } = renderLab([block('step', 'r', -200, 0), block('tf', 't', 0, 0), block('scope', 'y', 200, 0),
      { id: 'a', type: 'conn', from: 'r', to: 't', toPort: 0 }, { id: 'b', type: 'conn', from: 't', to: 'y', toPort: 0 }])
    act(() => ws.setSelection(new Set(['t'])))
    const num = screen.getByLabelText('Numerator N(s) (coefficients)')
    await user.clear(num)
    await user.type(num, '1, 0, 0, 0')
    expect(within(screen.getByTestId('notices')).getByText(/numerator degree is higher/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/cannot simulate/)
    expect(screen.queryByTestId('metrics')).toBeNull()
  })
})

describe('dock', () => {
  it('the plot buttons switch between time response, pole-zero map and Bode', async () => {
    const { user } = renderLab(preset('pid-second-order'))
    expect(screen.getByRole('img', { name: 'Time response' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Poles and zeros' }))
    expect(screen.getByRole('img', { name: 'Poles and zeros' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Poles and zeros' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Bode' }))
    expect(screen.getByRole('img', { name: 'Bode' })).toBeInTheDocument()
  })

  it('the plot canvas follows a change of device pixel ratio', () => {
    const listeners: { query: string; cb: () => void }[] = []
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: (_: string, cb: () => void) => listeners.push({ query, cb }),
      removeEventListener: (_: string, cb: () => void) => listeners.splice(listeners.findIndex((l) => l.cb === cb), 1),
    })) as unknown as typeof window.matchMedia
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(150)
    const realDpr = window.devicePixelRatio
    try {
      renderLab(preset('p-first-order'))
      const plot = screen.getByRole('img', { name: 'Time response' }) as HTMLCanvasElement
      expect(plot.width).toBe(300)
      Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true })
      act(() => {
        for (const l of listeners.filter((l) => l.query.startsWith('(resolution'))) l.cb()
      })
      expect(plot.width).toBe(600)
      expect(plot.height).toBe(300)
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { value: realDpr, configurable: true })
      width.mockRestore()
      height.mockRestore()
    }
  })

  it('shows step metrics, T(s) and L(s) for preset 1 (e_ss = 0.25)', () => {
    renderLab(preset('p-first-order'))
    const m = screen.getByTestId('metrics')
    expect(m).toHaveTextContent('0.750')
    expect(m).toHaveTextContent('0.250')
    expect(screen.getByTestId('tf-open')).toHaveTextContent('s + 1')
  })

  it('warns that saturation is linearised and that the delay is approximated', () => {
    const { ws } = renderLab(preset('saturation-integrator'))
    expect(screen.getByTestId('notices')).toHaveTextContent(/taken as gain 1/)
    act(() => void ws.setItems(preset('time-delay')))
    expect(screen.getByTestId('notices')).toHaveTextContent(/Padé/)
  })

  it('a sine reference shows no step metrics', async () => {
    const { ws, user } = renderLab(preset('p-first-order'))
    act(() => ws.setSelection(new Set([find(ws, 'step').id])))
    await user.selectOptions(screen.getByLabelText('Waveform'), 'sine')
    expect(screen.queryByTestId('metrics')).toBeNull()
    expect(screen.getByText(/only when the reference is a step/)).toBeInTheDocument()
  })

  it('a slider drag updates T(s) as it moves and is one undo step', async () => {
    const { ws, user } = renderLab(preset('pid-second-order'))
    const kp = screen.getByRole('slider', { name: 'Kp' })
    const before = closedLoop()
    fireEvent.pointerDown(kp)
    fireEvent.change(kp, { target: { value: '5' } })
    const mid = closedLoop()
    fireEvent.change(kp, { target: { value: '6' } })
    fireEvent.pointerUp(kp)
    expect(find(ws, 'pid').kp).toBe(6)
    expect(mid).not.toBe(before)
    expect(closedLoop()).not.toBe(mid)
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(find(ws, 'pid').kp).toBe(2.2)
  })

  it('offers a Gain K slider when there is no PID block', () => {
    renderLab(preset('p-first-order'))
    expect(screen.getByRole('slider', { name: 'K' })).toHaveValue('3')
    expect(screen.queryByRole('slider', { name: 'Kp' })).toBeNull()
  })
})

describe('toolbar', () => {
  it('shows the flow toggle but not the electron-flow toggle, which means nothing for block diagrams', () => {
    renderLab(preset('p-first-order'))
    expect(screen.getByRole('button', { name: 'Flow: on' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Conventional' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Electrons' })).toBeNull()
  })
})

describe('live mode', () => {
  it('the live button icon differs from the play icon, which phones show without labels', async () => {
    const { user } = renderLab(preset('p-first-order'))
    await user.click(screen.getByRole('button', { name: 'Pause' }))
    const icon = (name: string) => screen.getByRole('button', { name }).querySelector('[aria-hidden]')!.textContent
    expect(icon('Live mode')).not.toBe(icon('Run'))
  })

  it('the frame loop follows pause and speed and stops when the lab unmounts', async () => {
    const queue = new Map<number, FrameRequestCallback>()
    let nextId = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => (queue.set(++nextId, cb), nextId))
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => void queue.delete(id))
    const frame = (now: number) =>
      act(() => {
        const due = [...queue.values()]
        queue.clear()
        for (const cb of due) cb(now)
      })
    try {
      const { user, unmount } = renderLab(preset('p-first-order'))
      await user.click(screen.getByRole('button', { name: 'Live mode' }))
      const time = () => liveSim()!.time
      frame(1000)
      expect(time()).toBe(0)
      frame(1100)
      expect(time()).toBeCloseTo(0.1, 2)
      act(() => ui.setSpeed(2))
      frame(1200)
      expect(time()).toBeCloseTo(0.3, 2)
      act(() => ui.togglePlay())
      frame(1300)
      expect(time()).toBeCloseTo(0.3, 2)
      act(() => ui.togglePlay())
      frame(1400)
      expect(time()).toBeCloseTo(0.5, 2)
      unmount()
      frame(1500)
      frame(1600)
      expect(time()).toBeCloseTo(0.5, 2)
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('live on shows step and disturbance buttons; flipping the step drives the reference to 0', async () => {
    const { user } = renderLab(preset('p-first-order'))
    expect(screen.queryByRole('button', { name: 'Flip step (0↔1)' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Live mode' }))
    expect(labStore.getState().live).toBe(true)
    for (let i = 0; i < 8; i++) act(() => void advanceLive(0.25))
    const y1 = liveSim()!.history().y.at(-1)!
    expect(y1).toBeGreaterThan(0.5)
    await user.click(screen.getByRole('button', { name: 'Flip step (0↔1)' }))
    expect(await screen.findByText('Reference: 0')).toBeInTheDocument()
    for (let i = 0; i < 12; i++) act(() => void advanceLive(0.25))
    expect(Math.abs(liveSim()!.history().y.at(-1)!)).toBeLessThan(0.05)
    await user.click(screen.getByRole('button', { name: 'Stop live mode' }))
    expect(labStore.getState().live).toBe(false)
    expect(liveSim()).toBeNull()
  })

  it('inject disturbance needs a d(t) block', async () => {
    const { user } = renderLab(preset('p-first-order'))
    await user.click(screen.getByRole('button', { name: 'Live mode' }))
    await user.click(screen.getByRole('button', { name: 'Inject disturbance' }))
    expect(await screen.findByText('No disturbance d(t) block in the diagram')).toBeInTheDocument()
  })

  it('an injected disturbance moves the output of a loop with a d(t) block', async () => {
    const items: ControlItem[] = [
      ...preset('p-first-order'),
      block('disturb', 'd', -200, 100),
    ]
    const s = items.find((it) => it.type === 'sum')!
    const { ws, user } = renderLab(items)
    act(() => ws.setSelection(new Set([s.id])))
    await user.click(screen.getByRole('button', { name: /Switch 2 \/ 3 inputs/ }))
    pointer('pointerDown', -200 + 43, 100)
    // Top input of the junction at (s.x, s.y - 23); preset 1 puts it at (-120, -20).
    pointer('pointerUp', -120, -43)
    expect(conns(ws).some((c) => c.type === 'conn' && c.from === 'd')).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Live mode' }))
    for (let i = 0; i < 20; i++) act(() => void advanceLive(0.25))
    const settled = liveSim()!.history().y.at(-1)!
    await user.click(screen.getByRole('button', { name: 'Inject disturbance' }))
    act(() => void advanceLive(0.25))
    act(() => void advanceLive(0.25))
    expect(liveSim()!.history().y.at(-1)!).toBeGreaterThan(settled + 0.05)
  })

  it('editing a block while live keeps the live time running from where it was', async () => {
    const { ws, user } = renderLab(preset('p-first-order'))
    await user.click(screen.getByRole('button', { name: 'Live mode' }))
    for (let i = 0; i < 4; i++) act(() => void advanceLive(0.25))
    const t = liveSim()!.time
    act(() => ws.updateItem(find(ws, 'gain').id, (it) => ({ ...it, k: 5 }) as ControlItem))
    expect(liveSim()!.time).toBeCloseTo(t, 6)
  })
})
