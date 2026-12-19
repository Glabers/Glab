import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { circuit } from '../../engines'
import i18n from '../../i18n'
import { ui } from '../../workspace'
import { resetUi } from '../../workspace/uiStore'
import AnalogLab from '../analog'
import { analogRuntime, analogWs } from '../analog/analogLab'
import DigitalLab from '../digital'
import { digitalRuntime, digitalWs } from '../digital/digitalLab'
import type { Part } from './geometry'

// jsdom never lays the canvas out, so the camera stays at (0,0) zoom 1 on an 800x600 view:
// client (x, y) is world (x - 400, y - 300).
const toClient = (wx: number, wy: number) => ({ clientX: wx + 400, clientY: wy + 300 })

function renderLab(path: '/analog' | '/digital') {
  const router = createMemoryRouter(
    [
      { path: '/analog', element: <AnalogLab /> },
      { path: '/digital', element: <DigitalLab /> },
    ],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
  return userEvent.setup()
}

const canvas = () => screen.getByLabelText('Board') as HTMLCanvasElement
function pointer(type: 'pointerDown' | 'pointerMove' | 'pointerUp', wx: number, wy: number, over: Record<string, unknown> = {}) {
  fireEvent[type](canvas(), { pointerId: 1, button: 0, pointerType: 'mouse', ...toClient(wx, wy), ...over })
}

const items = () => analogWs.doc().items
const part = (id: string) => analogWs.doc().items.find((p) => p.id === id)!
const mk = (type: circuit.PartType, init: circuit.PartInit) => circuit.makePart(type, init)

/** Closed loop: 10V source, switch, 1kΩ resistor. */
function loopBoard(closed: boolean): Part[] {
  return [
    mk('vsource', { id: 'v', x1: -100, y1: -60, x2: -100, y2: 60, voltage: 10 }),
    mk('switch', { id: 'sw', x1: -100, y1: -60, x2: 100, y2: -60, closed }),
    mk('resistor', { id: 'r', x1: 100, y1: -60, x2: 100, y2: 60, resistance: 1000 }),
    mk('wire', { id: 'w', x1: 100, y1: 60, x2: -100, y2: 60 }),
  ]
}

function step(rt = analogRuntime, frames = 10) {
  act(() => {
    for (let i = 0; i < frames; i++) rt.step(1 / 60, 1)
  })
}

const realMatchMedia = window.matchMedia
beforeEach(async () => {
  // jsdom's window is 1024px wide, which the workspace treats as narrow (panels closed); test the desktop layout.
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
  resetUi()
  // Paused, so the animation loop doesn't step the runtime behind the tests' backs; tests step it themselves.
  ui.togglePlay()
  await i18n.changeLanguage('en')
  for (const ws of [analogWs, digitalWs]) {
    ws.setItems([])
    ws.setTool('select')
    ws.setSelection(new Set())
  }
  analogRuntime.restart()
  digitalRuntime.restart()
})

afterEach(async () => {
  window.matchMedia = realMatchMedia
  await i18n.changeLanguage('he')
})

describe('drawing parts', () => {
  it('drags a wire from one grid point to another as one undo step', () => {
    renderLab('/analog')
    act(() => analogWs.setTool('wire'))
    pointer('pointerDown', 0, 0)
    pointer('pointerMove', 63, 2)
    pointer('pointerMove', 118, 41)
    pointer('pointerUp', 118, 41)

    expect(items()).toHaveLength(1)
    const w = items()[0]
    expect(w).toMatchObject({ type: 'wire', x1: 0, y1: 0, x2: 120, y2: 40 })
    // The camera did not pan: the drag drew instead.
    expect(analogWs.store.getState().camera).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(analogWs.store.getState().selection).toEqual(new Set([w.id]))
    act(() => analogWs.undo())
    expect(items()).toHaveLength(0)
  })

  it('draws a two-terminal part between the drag ends and shows it while dragging', () => {
    renderLab('/analog')
    act(() => analogWs.setTool('resistor'))
    pointer('pointerDown', 0, 0)
    pointer('pointerMove', 0, 100)
    // Preview is on the board mid-drag, but no undo step is recorded until release.
    expect(items()).toMatchObject([{ type: 'resistor', x1: 0, y1: 0, x2: 0, y2: 100 }])
    expect(analogWs.busy()).toBe(true)
    pointer('pointerUp', 0, 100)
    expect(analogWs.busy()).toBe(false)
    expect(items()).toMatchObject([{ type: 'resistor', x1: 0, y1: 0, x2: 0, y2: 100 }])
  })

  it('a plain click places a part at the default length, but no wire', () => {
    renderLab('/analog')
    act(() => analogWs.setTool('capacitor'))
    pointer('pointerDown', 41, 19)
    pointer('pointerUp', 41, 19)
    expect(items()).toMatchObject([{ type: 'capacitor', x1: 40, y1: 20, x2: 120, y2: 20 }])

    act(() => analogWs.setTool('wire'))
    pointer('pointerDown', 200, 200)
    pointer('pointerUp', 200, 200)
    expect(items()).toHaveLength(1)
  })

  it('Escape drops a wire being drawn', () => {
    renderLab('/analog')
    act(() => analogWs.setTool('wire'))
    pointer('pointerDown', 0, 0)
    pointer('pointerMove', 100, 0)
    fireEvent.keyDown(window, { code: 'Escape', key: 'Escape' })
    pointer('pointerUp', 100, 0)
    expect(items()).toHaveLength(0)
    expect(analogWs.busy()).toBe(false)
  })

  it('a second finger drops the drawing and hands both fingers to the pinch zoom', () => {
    renderLab('/analog')
    act(() => analogWs.setTool('wire'))
    const touch = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', id: number, wx: number) =>
      pointer(type, wx, 0, { pointerId: id, pointerType: 'touch' })
    touch('pointerDown', 1, 0)
    touch('pointerMove', 1, 100)
    touch('pointerDown', 2, 200)
    expect(analogWs.busy()).toBe(false)
    // Fingers 100 apart, then 200 apart: zoom doubles only if the pinch starts from where finger 1 is now.
    touch('pointerMove', 2, 300)
    expect(analogWs.store.getState().camera.zoom).toBeCloseTo(2)
    touch('pointerUp', 2, 300)
    touch('pointerUp', 1, 100)
    expect(items()).toHaveLength(0)

    // Both fingers were released in the workspace too, so the next drag draws again.
    act(() => analogWs.setCamera({ x: 0, y: 0, zoom: 1 }))
    pointer('pointerDown', 0, 0)
    pointer('pointerMove', 80, 0)
    pointer('pointerUp', 80, 0)
    expect(items()).toMatchObject([{ type: 'wire', x1: 0, y1: 0, x2: 80, y2: 0 }])
  })

  it('places multi-pin parts and ground with a click', () => {
    renderLab('/analog')
    act(() => analogWs.setTool('npn'))
    pointer('pointerDown', 98, -42)
    pointer('pointerUp', 98, -42)
    act(() => analogWs.setTool('ground'))
    pointer('pointerDown', -60, 81)
    pointer('pointerUp', -60, 81)
    expect(items()).toMatchObject([
      { type: 'npn', x: 100, y: -40 },
      { type: 'ground', x1: -60, y1: 80 },
    ])
  })

  it('R rotates the selected transistor 90°', async () => {
    const user = renderLab('/analog')
    act(() => {
      analogWs.setItems([mk('npn', { id: 'q', x: 0, y: 0 })])
      analogWs.setSelection(new Set(['q']))
    })
    await user.keyboard('r')
    expect(part('q').rot).toBe(90)
  })
})

describe('simulation on the board', () => {
  it('clicking a switch toggles it and current starts to flow', () => {
    renderLab('/analog')
    act(() => analogWs.setItems(loopBoard(false)))
    step()
    expect(Math.abs(analogRuntime.reading('r')!.i)).toBeLessThan(1e-6)

    // Click on the switch body with the select tool.
    pointer('pointerDown', 0, -60)
    pointer('pointerUp', 0, -60)
    expect(part('sw').closed).toBe(true)
    step()
    expect(analogRuntime.reading('r')!.i).toBeCloseTo(0.01, 4)
  })

  it('editing the resistance in the inspector changes the current', async () => {
    const user = renderLab('/analog')
    act(() => {
      analogWs.setItems(loopBoard(true))
      analogWs.setSelection(new Set(['r']))
    })
    const field = screen.getByLabelText('Resistance (Ω)')
    await user.clear(field)
    await user.type(field, '2000')
    expect(part('r').resistance).toBe(2000)
    step()
    expect(analogRuntime.reading('r')!.i).toBeCloseTo(0.005, 4)
  })

  it('half-typed inspector text does not carry over to another part', async () => {
    const user = renderLab('/analog')
    act(() => {
      analogWs.setItems([
        mk('resistor', { id: 'r1', x1: 0, y1: 0, x2: 80, y2: 0, resistance: 1000 }),
        mk('resistor', { id: 'r2', x1: 0, y1: 100, x2: 80, y2: 100, resistance: 1000 }),
      ])
      analogWs.setSelection(new Set(['r1']))
    })
    await user.clear(screen.getByLabelText('Resistance (Ω)'))
    act(() => analogWs.setSelection(new Set(['r2'])))
    expect(screen.getByLabelText('Resistance (Ω)')).toHaveValue(1000)
  })

  it('hovering a wire shows the current through it', async () => {
    renderLab('/analog')
    act(() => analogWs.setItems(loopBoard(true)))
    step()
    act(() => analogWs.setHovered('w'))
    const current = await screen.findByText('Current (I)')
    expect(current.nextElementSibling).toHaveTextContent('10.00mA')
  })

  it('warns about duplicate ids on the board', () => {
    renderLab('/analog')
    const [v, sw, r, w] = loopBoard(true)
    act(() => analogWs.setItems([v, sw, r, { ...w, id: 'r' }]))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Duplicate id on the board: r')
    // In the board's warning slot, not squeezed into the one-line colour legend.
    expect(alert.closest('.ws-warnings')).not.toBeNull()
    expect(alert.closest('.ws-legend')).toBeNull()
  })

  it('warns when the circuit has no solution', async () => {
    renderLab('/analog')
    act(() =>
      analogWs.setItems([
        mk('vsource', { id: 'a', x1: 0, y1: 0, x2: 0, y2: 80, voltage: 5 }),
        mk('vsource', { id: 'b', x1: 0, y1: 0, x2: 0, y2: 80, voltage: 3 }),
      ]),
    )
    step(analogRuntime, 1)
    expect(await screen.findByRole('alert')).toHaveTextContent('no solution')
  })
})

describe('oscilloscope', () => {
  it('clicking a part probes it; the trace fills and Clear empties it', async () => {
    const user = renderLab('/analog')
    act(() => analogWs.setItems(loopBoard(true)))
    // Default pick before any click: the first resistor-like part.
    expect(analogRuntime.scopeTarget()?.id).toBe('r')

    pointer('pointerDown', -100, 0)
    pointer('pointerUp', -100, 0)
    expect(analogRuntime.probeId).toBe('v')
    step(analogRuntime, 5)
    expect(analogRuntime.scope.length).toBe(5)
    const chips = screen.getByTestId('scope-chips')
    expect(within(chips).getByText(/DC source · v/)).toBeInTheDocument()
    expect(await within(chips).findByText('10.00 / 10.00')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Clear graph/ }))
    expect(analogRuntime.scope.length).toBe(0)
  })

  it('draws the scope and the logic analyzer left to right in Hebrew too', async () => {
    await i18n.changeLanguage('he')
    renderLab('/analog')
    expect(screen.getByRole('img', { name: 'גרף מתח וזרם לאורך זמן' })).toHaveAttribute('dir', 'ltr')
    cleanup()
    renderLab('/digital')
    expect(screen.getByRole('img', { name: 'דיאגרמת תזמון של האותות' })).toHaveAttribute('dir', 'ltr')
  })

  it('a blank board drops the probe and restarts the simulation', async () => {
    const user = renderLab('/analog')
    act(() => analogWs.setItems(loopBoard(true)))
    act(() => analogRuntime.probe('v'))
    step(analogRuntime, 5)
    await user.click(screen.getByRole('button', { name: 'Blank board' }))
    expect(analogRuntime.probeId).toBeNull()
    expect(analogRuntime.scope.length).toBe(0)
    expect(analogRuntime.frame?.time ?? 0).toBe(0)
  })

  it('clicking a wire does not move the probe', () => {
    renderLab('/analog')
    act(() => analogWs.setItems(loopBoard(true)))
    pointer('pointerDown', 0, 60)
    pointer('pointerUp', 0, 60)
    expect(analogWs.store.getState().selection).toEqual(new Set(['w']))
    expect(analogRuntime.probeId).toBeNull()
  })
})

describe('digital lab', () => {
  const load = async (user: ReturnType<typeof userEvent.setup>, presetId: string) =>
    user.selectOptions(screen.getByRole('combobox', { name: 'Ready-made exercises' }), presetId)

  it('G and V pick ground and the DC source, as in the prototype', async () => {
    const user = renderLab('/digital')
    await user.keyboard('g')
    expect(digitalWs.store.getState().tool).toBe('ground')
    await user.keyboard('v')
    expect(digitalWs.store.getState().tool).toBe('vsource')
  })

  it('names unlabelled analyzer channels like the truth table does', () => {
    renderLab('/digital')
    act(() =>
      digitalWs.setItems([
        mk('logic_in', { id: 'a', x: 0, y: 0 }),
        mk('logic_in', { id: 'b', x: 0, y: 100, label: 'EN' }),
        mk('logic_in', { id: 'c', x: 0, y: 200 }),
        mk('logic_probe', { id: 'q', x: 200, y: 0 }),
      ]),
    )
    const names = within(screen.getByTestId('analyzer-chips'))
      .getAllByRole('term')
      .map((d) => d.textContent)
    expect(names).toEqual(['IN1', 'EN', 'IN3', 'OUT1'])
  })

  it('clicking a logic input toggles it', () => {
    renderLab('/digital')
    act(() => digitalWs.setItems([mk('logic_in', { id: 'in', x: 0, y: 0, logicState: false })]))
    fireEvent.pointerDown(canvas(), { pointerId: 1, button: 0, pointerType: 'mouse', ...toClient(0, 0) })
    fireEvent.pointerUp(canvas(), { pointerId: 1, button: 0, pointerType: 'mouse', ...toClient(0, 0) })
    expect(digitalWs.doc().items[0].logicState).toBe(true)
  })

  it('generates the truth table of the gate preset', async () => {
    const user = renderLab('/digital')
    await load(user, 'gates')
    step(digitalRuntime, 5)
    await user.click(screen.getByRole('button', { name: /Generate truth table/ }))

    const table = screen.getByRole('table')
    const rows = within(table).getAllByRole('row').map((r) => within(r).getAllByRole(r.querySelector('th') ? 'columnheader' : 'cell').map((c) => c.textContent))
    expect(rows).toEqual([
      ['A', 'B', 'AND', 'XOR'],
      ['0', '0', '0', '0'],
      ['0', '1', '0', '1'],
      ['1', '0', '0', '1'],
      ['1', '1', '1', '0'],
    ])
    expect(screen.queryByText(/sequential/)).not.toBeInTheDocument()
  })

  it('marks the truth table of a sequential circuit', async () => {
    const user = renderLab('/digital')
    await load(user, 'sr-latch')
    step(digitalRuntime, 5)
    await user.click(screen.getByRole('button', { name: /Generate truth table/ }))
    expect(screen.getByRole('alert')).toHaveTextContent('This circuit is sequential')
  })

  it('says why no table can be made on a board without inputs', async () => {
    const user = renderLab('/digital')
    await user.click(screen.getByRole('button', { name: /Generate truth table/ }))
    expect(screen.getByText(/no logic inputs/)).toBeInTheDocument()
  })

  it('a blank board drops the old truth table', async () => {
    const user = renderLab('/digital')
    await load(user, 'gates')
    step(digitalRuntime, 5)
    await user.click(screen.getByRole('button', { name: /Generate truth table/ }))
    expect(screen.getByRole('table')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Blank board' }))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(digitalRuntime.analyzer.length).toBe(0)
  })

  it('records the logic analyzer while running and clears it on reset', async () => {
    const user = renderLab('/digital')
    await load(user, 'gates')
    step(digitalRuntime, 7)
    expect(digitalRuntime.analyzer.length).toBe(7)
    await user.click(screen.getByRole('button', { name: /Reset/ }))
    expect(digitalRuntime.analyzer.length).toBe(0)
  })
})
