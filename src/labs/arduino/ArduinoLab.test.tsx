import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { ui } from '../../workspace'
import { ArduinoLabView } from './components/ArduinoLabView'
import { createArduinoLab, type ArduinoLab } from './lab'
import { isPart } from './model'
import type { SceneApi, SceneHandlers } from './scene/load'

// The 3D layer is replaced by a fake that records calls and lets a test click in the "scene".
const scene = vi.hoisted(() => ({
  mode: 'ok' as 'ok' | 'fail',
  handlers: null as SceneHandlers | null,
  instance: null as Record<string, ReturnType<typeof vi.fn>> | null,
}))

vi.mock('./scene/load', () => ({
  createScene: async (_host: HTMLElement, handlers: SceneHandlers): Promise<SceneApi> => {
    if (scene.mode === 'fail') throw new Error('WebGL unavailable')
    scene.handlers = handlers
    const fake = {
      setItems: vi.fn(),
      setSelection: vi.fn(),
      setWireMode: vi.fn(),
      setWireStart: vi.fn(),
      update: vi.fn(),
      resetCamera: vi.fn(),
      frame: vi.fn(),
      dispose: vi.fn(),
    }
    scene.instance = fake
    return fake as unknown as SceneApi
  },
}))

let lab: ArduinoLab

async function mount(preset: string | null = 'blink') {
  lab = createArduinoLab({ initialPreset: preset })
  const view = render(<ArduinoLabView lab={lab} />)
  await act(async () => {})
  return view
}

/** Simulated time in frame steps, as the page's animation loop does. */
function frames(ms: number) {
  act(() => {
    for (let t = 0; t < ms; t += 16) lab.tick(16)
  })
}

const editor = () => screen.getByRole('textbox', { name: 'Sketch code' }) as HTMLTextAreaElement
const serial = () => screen.getByTestId('serial-log')

const realMatchMedia = window.matchMedia

beforeEach(async () => {
  // A desktop-width window, so both side panels are laid out open.
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  ui.setPaletteOpen(true)
  ui.setInspectorOpen(true)
  scene.mode = 'ok'
  scene.handlers = null
  scene.instance = null
  await i18n.changeLanguage('en')
})

afterEach(() => {
  vi.restoreAllMocks()
  window.matchMedia = realMatchMedia
})
afterAll(() => i18n.changeLanguage('he'))

describe('code, run and Serial', () => {
  it('runs the preset sketch, prints to the Serial Monitor and clears it', async () => {
    await mount()
    expect(editor().value).toContain('Blink Ready!')
    frames(200)
    expect(serial()).toHaveTextContent('Blink Ready!')
    expect(screen.getByTestId('sim-status')).toHaveTextContent('Running')
    fireEvent.click(within(screen.getByRole('region', { name: 'Serial Monitor (9600 baud)' })).getByRole('button', { name: 'Clear' }))
    expect(serial().textContent).toBe('')
  })

  it('stop and run toggle the sketch', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(screen.getByTestId('sim-status')).toHaveTextContent('Stopped')
    fireEvent.click(screen.getByRole('button', { name: 'Run code' }))
    expect(screen.getByTestId('sim-status')).toHaveTextContent('Running')
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
  })

  it('shows a compile error with its line and column, and jumps to the line on click', async () => {
    await mount(null)
    fireEvent.change(editor(), { target: { value: 'void setup() {\n  int a = 1;\n  b = a;\n}\nvoid loop() {}' } })
    fireEvent.click(screen.getByRole('button', { name: 'Run code' }))
    const bar = screen.getByRole('alert')
    expect(bar).toHaveTextContent(/Compile error · line 3, column \d+/)
    fireEvent.click(bar)
    const ta = editor()
    expect(ta.value.slice(ta.selectionStart, ta.selectionEnd)).toBe('  b = a;')
  })

  it('shows a runtime error with its line once the sketch hits it', async () => {
    await mount(null)
    fireEvent.change(editor(), { target: { value: 'int z = 0;\nvoid setup() {}\nvoid loop() {\n  int x = 5 / z;\n}' } })
    fireEvent.click(screen.getByRole('button', { name: 'Run code' }))
    frames(50)
    expect(screen.getByRole('alert')).toHaveTextContent(/Runtime error · line 4/)
    expect(screen.getByRole('button', { name: 'Run code' })).toBeInTheDocument()
  })

  it('inserts a snippet at the cursor', async () => {
    await mount(null)
    fireEvent.change(editor(), { target: { value: 'AB' } })
    editor().setSelectionRange(1, 1)
    fireEvent.click(screen.getByRole('button', { name: 'delay' }))
    expect(editor().value).toBe('Adelay(500);B')
  })
})

describe('live controls', () => {
  it('holding the button presses it in the engine and releasing lets go', async () => {
    await mount('button-led')
    const hold = screen.getByRole('button', { name: 'Hold to press' })
    const id = lab.ws.doc().items.find((it) => it.type === 'button')!.id
    fireEvent.pointerDown(hold)
    expect(lab.snapshot().parts[id].button?.pressed).toBe(true)
    expect(screen.getByRole('button', { name: 'Pressed! (release)' })).toBeInTheDocument()
    fireEvent.pointerUp(hold)
    expect(lab.snapshot().parts[id].button?.pressed).toBe(false)
  })

  it('the pot slider sets the value and the servo readout follows it', async () => {
    await mount('pot-servo')
    const slider = screen.getByRole('slider')
    fireEvent.change(slider, { target: { value: '1023' } })
    const pot = lab.ws.doc().items.find((it) => it.type === 'pot')!.id
    expect(lab.snapshot().parts[pot].pot?.value).toBe(1023)
    frames(800)
    expect(screen.getByLabelText('Angle')).toHaveTextContent('180°')
  })

  it('the distance slider reaches the sensor', async () => {
    await mount('distance-alarm')
    fireEvent.change(screen.getByRole('slider', { name: 'Distance' }), { target: { value: '20' } })
    const id = lab.ws.doc().items.find((it) => it.type === 'ultrasonic')!.id
    expect(lab.snapshot().parts[id].ultrasonic?.distanceCm).toBe(20)
    frames(400)
    expect(serial()).toHaveTextContent(/Distance cm: 19\.\d/)
  })

  it('shows the distance unit in the page language', async () => {
    await i18n.changeLanguage('he')
    await mount('distance-alarm')
    fireEvent.change(screen.getByRole('slider', { name: 'מרחק' }), { target: { value: '20' } })
    expect(screen.getByText('20 ס״מ')).toBeInTheDocument()
  })
})

describe('parts and 3D view', () => {
  it('adds a part from the palette, sends it to the 3D view, selects it and deletes it with the key', async () => {
    await mount(null)
    fireEvent.click(screen.getByRole('button', { name: 'Push button' }))
    const items = lab.ws.doc().items
    expect(items).toHaveLength(1)
    expect(scene.instance!.setItems).toHaveBeenLastCalledWith(items)
    expect(screen.getByText(/Selected: Push button \(column 1\)/)).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
    expect(lab.ws.doc().items).toHaveLength(0)
  })

  it('moves the selected part with the arrow buttons, skipping other parts', async () => {
    await mount(null)
    fireEvent.click(screen.getByRole('button', { name: 'Red LED' }))
    fireEvent.click(screen.getByRole('button', { name: 'Green LED' }))
    const [red, green] = lab.ws.doc().items
    act(() => lab.select(red.id))
    fireEvent.click(screen.getByRole('button', { name: 'Move right' }))
    const moved = lab.ws.doc().items.find((it) => it.id === red.id)
    expect(moved && isPart(moved) && moved.col).toBe(5)
    expect(green && isPart(green) && green.col).toBe(3)
  })

  it('undoes and redoes a move with the buttons and with Ctrl+Z / Ctrl+Y', async () => {
    await mount(null)
    fireEvent.click(screen.getByRole('button', { name: 'Red LED' }))
    const id = lab.ws.doc().items[0].id
    const col = () => {
      const it = lab.ws.doc().items.find((i) => i.id === id)
      return it && isPart(it) ? it.col : undefined
    }
    const start = col()
    fireEvent.click(screen.getByRole('button', { name: 'Move right' }))
    const moved = col()
    expect(moved).toBeGreaterThan(start!)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(col()).toBe(start)
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(col()).toBe(moved)
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(col()).toBe(start)
    fireEvent.keyDown(window, { key: 'y', code: 'KeyY', ctrlKey: true })
    expect(col()).toBe(moved)
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
    expect(col()).toBe(moved)
  })

  it('wires by clicking two pins in the 3D view; Escape cancels a started wire', async () => {
    await mount(null)
    fireEvent.click(screen.getByRole('button', { name: '3D wiring' }))
    expect(scene.instance!.setWireMode).toHaveBeenLastCalledWith(true)
    act(() => scene.handlers!.onClick({ kind: 'pin', ref: 'ard:D13', info: { kind: 'ard', name: 'D13' } }))
    expect(scene.instance!.setWireStart).toHaveBeenLastCalledWith('ard:D13')
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' })
    expect(scene.instance!.setWireStart).toHaveBeenLastCalledWith(null)
    act(() => scene.handlers!.onClick({ kind: 'pin', ref: 'ard:D13', info: { kind: 'ard', name: 'D13' } }))
    act(() => scene.handlers!.onClick({ kind: 'pin', ref: 'bb:5:a', info: { kind: 'bb', col: 5, row: 'a' } }))
    expect(lab.ws.doc().items).toEqual([expect.objectContaining({ type: 'wire', from: 'ard:D13', to: 'bb:5:a', color: '#ef4444' })])
  })

  it('shows the pin name on hover', async () => {
    await mount(null)
    act(() => scene.handlers!.onHover({ kind: 'pin', ref: 'bb:7:c', info: { kind: 'bb', col: 7, row: 'c' } }))
    expect(screen.getByText('Breadboard C7')).toBeInTheDocument()
    // Hover text changes with every mouse move; a live region would make screen readers chatter.
    expect(screen.getByText('Breadboard C7').closest('[role="status"], [aria-live]')).toBeNull()
  })

  it('shows the missing-resistor warning for an LED wired straight to 5V', async () => {
    await mount(null)
    fireEvent.click(screen.getByRole('button', { name: 'Red LED' }))
    act(() => {
      lab.setWireMode(true)
      lab.pickPin('ard:5V')
      lab.pickPin('bb:1:a')
      lab.pickPin('bb:2:a')
      lab.pickPin('ard:GND1')
    })
    expect(screen.getByRole('list', { name: 'Circuit warnings' })).toHaveTextContent(/Red LED \(column 1\) draws \d+ mA: missing a current-limiting resistor/)
  })

  it('clear empties the board and stops the sketch', async () => {
    await mount()
    fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Clear' }))
    expect(lab.ws.doc().items).toHaveLength(0)
    expect(screen.getByTestId('sim-status')).toHaveTextContent('Stopped')
  })

  it('without WebGL the code editor, Serial and live controls still work', async () => {
    scene.mode = 'fail'
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await mount()
    expect(screen.getByRole('alert')).toHaveTextContent('The 3D view cannot be shown')
    frames(200)
    expect(serial()).toHaveTextContent('Blink Ready!')
    fireEvent.click(screen.getByRole('button', { name: 'Push button' }))
    expect(screen.getByRole('button', { name: 'Hold to press' })).toBeInTheDocument()
  })

  it('shows Hebrew labels when the language is Hebrew', async () => {
    await i18n.changeLanguage('he')
    await mount()
    expect(screen.getByRole('button', { name: 'עצור' })).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toHaveDisplayValue('1. Blink — הבהוב לד (Pin 13)')
  })
})

describe('leaving the page', () => {
  let pending: Map<number, FrameRequestCallback>

  beforeEach(() => {
    pending = new Map()
    let next = 1
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      pending.set(next, cb)
      return next++
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('disposes the 3D view', async () => {
    const view = await mount()
    const fake = scene.instance!
    view.unmount()
    expect(fake.dispose).toHaveBeenCalledTimes(1)
  })

  it('stops the frame loop', async () => {
    const view = await mount()
    expect(pending.size).toBe(1)
    view.unmount()
    expect(pending.size).toBe(0)
  })

  it('stops listening to keys', async () => {
    const view = await mount(null)
    fireEvent.click(screen.getByRole('button', { name: 'Push button' }))
    view.unmount()
    fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
    expect(lab.ws.doc().items).toHaveLength(1)
  })

  it('stops listening for the tab coming back', async () => {
    const add = vi.spyOn(document, 'addEventListener')
    const remove = vi.spyOn(document, 'removeEventListener')
    const view = await mount()
    const added = add.mock.calls.filter(([type]) => type === 'visibilitychange').map(([, fn]) => fn)
    expect(added).toHaveLength(1)
    view.unmount()
    expect(remove.mock.calls.filter(([type, fn]) => type === 'visibilitychange' && fn === added[0])).toHaveLength(1)
  })
})
