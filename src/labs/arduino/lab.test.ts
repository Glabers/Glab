import { describe, expect, it } from 'vitest'
import { arduino } from '../../engines'
import { createArduinoLab, type Notice } from './lab'
import { canPlace, isPart, isWire, moveAlong, placeNew, presetItems, toCircuit, type ArdItem, type PartItem } from './model'

const led = (id: string, col: number, row: PartItem['row'] = 'd'): PartItem => ({ id, type: 'led_red', col, row })

function emptyLab() {
  const lab = createArduinoLab({ initialPreset: null })
  const notices: Notice[] = []
  lab.setNotify((n) => notices.push(n))
  return { lab, notices }
}

const parts = (items: readonly ArdItem[]) => items.filter(isPart)
const wires = (items: readonly ArdItem[]) => items.filter(isWire)

/** Runs simulated time in frame-sized steps, like the page does. */
function runFor(lab: ReturnType<typeof createArduinoLab>, ms: number) {
  for (let t = 0; t < ms; t += 16) lab.tick(16)
}

describe('placement', () => {
  it('places a new part at the first free column instead of on top of another', () => {
    // Each LED covers its column and the next one in row d.
    const items = [led('a', 1), led('b', 3)]
    const placed = placeNew(items, 'led_red', 'c')
    expect(placed).toMatchObject({ col: 5, row: 'd' })
    expect(canPlace(items, placed!)).toBe(true)
  })

  it('refuses an overlap in the same row but allows parts that only meet in the same column strip', () => {
    expect(canPlace([led('a', 5)], led('b', 6))).toBe(false)
    // The Blink preset: resistor on row c ending at col 10, LED on row d starting at col 10 (same strip, different holes).
    expect(canPlace([{ id: 'r', type: 'resistor', col: 7, row: 'c' }], led('l', 10, 'd'))).toBe(true)
  })

  it('treats the pot body as three rows wide and keeps the button across the trench', () => {
    const pot: PartItem = { id: 'p', type: 'pot', col: 4, row: 'g' }
    expect(canPlace([pot], led('l', 5, 'h'))).toBe(false)
    expect(canPlace([pot], led('l', 5, 'd'))).toBe(true)
    const button: PartItem = { id: 'b', type: 'button', col: 8, row: 'e' }
    expect(canPlace([button], led('l', 7, 'f'))).toBe(false)
  })

  it('gives off-board parts the next free slot and stops at the last one', () => {
    let items: ArdItem[] = []
    for (let i = 0; i < 4; i++) {
      const s = placeNew(items, 'servo', `s${i}`)
      expect(s?.slot).toBe(i)
      items = [...items, s!]
    }
    expect(placeNew(items, 'servo', 's4')).toBeNull()
    expect(placeNew(items, 'ultrasonic', 'u0')?.slot).toBe(0)
  })

  it('moves a part to the next free column, skipping occupied places', () => {
    const items = [led('a', 3), led('b', 5)]
    expect(moveAlong(items, items[0], 1)?.col).toBe(7)
    expect(moveAlong(items, items[1], -1)?.col).toBe(1)
    expect(moveAlong([led('z', 23)], led('z', 23), 1)).toBeNull()
  })

  it('places every preset part where the overlap rule allows it', () => {
    for (const preset of arduino.ARDUINO_PRESETS) {
      let n = 0
      const items = presetItems(preset, (t) => `${t}_${n++}`)
      for (const p of parts(items)) expect(canPlace(items, p), `${preset.id} ${p.type}`).toBe(true)
    }
  })
})

describe('presets', () => {
  it('gives preset parts fresh ids and remaps wires to off-board leads', () => {
    const preset = arduino.ARDUINO_PRESETS.find((p) => p.id === 'pot-servo')!
    let n = 0
    const items = presetItems(preset, (t) => `${t}_x${n++}`)
    const servo = parts(items).find((p) => p.type === 'servo')!
    expect(servo.id).not.toBe('srv0')
    const sig = wires(items).find((w) => w.from.endsWith(':SIG'))!
    expect(sig.from).toBe(`comp:${servo.id}:SIG`)
    expect(toCircuit(items).parts).toHaveLength(preset.circuit.parts.length)
  })

  it('loads the first preset on start and runs it, with no undo step for the initial board', () => {
    const lab = createArduinoLab()
    expect(lab.ws.store.getState().presetId).toBe('blink')
    expect(lab.store.getState().wantRun).toBe(true)
    expect(lab.ws.store.getState().history.past).toHaveLength(0)
    runFor(lab, 200)
    expect(lab.store.getState().serialText).toContain('Blink Ready!')
  })

  it('undoing a preset load brings back the board, the code and the preset; redo keeps edits to either code', () => {
    const lab = createArduinoLab()
    const blinkCode = lab.store.getState().code
    const blinkItems = lab.ws.doc().items
    lab.setCode(`${blinkCode}\n// mine`)
    const servo = arduino.ARDUINO_PRESETS.find((p) => p.id === 'pot-servo')!
    lab.loadPreset(servo.id)
    lab.setCode(`${servo.code}\n// tweak`)

    lab.ws.undo()
    expect(lab.ws.doc().items).toBe(blinkItems)
    expect(lab.store.getState().code).toBe(`${blinkCode}\n// mine`)
    expect(lab.ws.store.getState().presetId).toBe('blink')

    lab.ws.redo()
    expect(lab.store.getState().code).toBe(`${servo.code}\n// tweak`)
    expect(lab.ws.store.getState().presetId).toBe(servo.id)
  })

  it('undoing a later edit leaves the code alone', () => {
    const lab = createArduinoLab()
    lab.loadPreset('pot-servo')
    lab.addPart('led_red')
    lab.setCode('// mine')
    lab.ws.undo()
    expect(lab.store.getState().code).toBe('// mine')
  })
})

describe('run, stop and errors', () => {
  it('reports a compile error with its line and does not run', () => {
    const { lab } = emptyLab()
    lab.setCode('void setup() {\n  int a = 1;\n  b = a;\n}\nvoid loop() {}')
    lab.run()
    const s = lab.store.getState()
    expect(s.error).toMatchObject({ kind: 'compile', line: 3 })
    expect(s.wantRun).toBe(false)
    expect(s.status).toBe('error')
  })

  it('stops on a runtime error and keeps its line', () => {
    const { lab } = emptyLab()
    lab.setCode('int z = 0;\nvoid setup() {}\nvoid loop() {\n  int x = 5 / z;\n}')
    lab.run()
    expect(lab.store.getState().wantRun).toBe(true)
    runFor(lab, 50)
    const s = lab.store.getState()
    expect(s.error).toMatchObject({ kind: 'runtime', line: 4 })
    expect(s.wantRun).toBe(false)
  })

  it('stop holds the board in reset and clearSerial empties the monitor', () => {
    const { lab } = emptyLab()
    lab.setCode('void setup() { Serial.begin(9600); }\nvoid loop() { Serial.println("hi"); delay(100); }')
    lab.run()
    runFor(lab, 300)
    expect(lab.store.getState().serialText).toContain('hi')
    lab.stop()
    expect(lab.store.getState().status).toBe('idle')
    lab.clearSerial()
    expect(lab.store.getState().serialText).toBe('')
  })
})

describe('board editing', () => {
  it('adds parts without overlap, selects the new one, and reports a full board', () => {
    const { lab, notices } = emptyLab()
    for (let i = 0; i < 13; i++) lab.addPart('led_red')
    const cols = parts(lab.ws.doc().items).map((p) => p.col)
    expect(new Set(cols).size).toBe(cols.length)
    expect(cols.slice(0, 3)).toEqual([1, 3, 5])
    expect([...lab.ws.store.getState().selection]).toEqual([parts(lab.ws.doc().items).at(-1)!.id])
    expect(notices.at(-1)).toEqual({ key: 'noRoom' })
  })

  it('deletes a part together with the wires on its leads, and the engine follows', () => {
    const { lab } = emptyLab()
    lab.addPart('servo')
    const servo = parts(lab.ws.doc().items)[0]
    lab.setWireMode(true)
    lab.pickPin(`comp:${servo.id}:SIG`)
    lab.pickPin('ard:D9')
    lab.pickPin('bb:3:a')
    lab.pickPin('ard:D2')
    expect(wires(lab.ws.doc().items)).toHaveLength(2)
    lab.select(servo.id)
    lab.deleteSelected()
    expect(lab.ws.doc().items.map((it) => it.type)).toEqual(['wire'])
    expect(lab.sim.circuit.parts).toHaveLength(0)
  })

  it('wires: second click finishes, same pin cancels, duplicates are refused, colour is kept', () => {
    const { lab, notices } = emptyLab()
    lab.setWireColor('#22c55e')
    expect(lab.store.getState().wireMode).toBe(true)
    lab.pickPin('ard:D13')
    lab.pickPin('ard:D13')
    expect(lab.store.getState().wireStart).toBeNull()
    lab.pickPin('ard:D13')
    lab.pickPin('bb:7:a')
    lab.pickPin('bb:7:a')
    lab.pickPin('ard:D13')
    const ws = wires(lab.ws.doc().items)
    expect(ws).toHaveLength(1)
    expect(ws[0]).toMatchObject({ from: 'ard:D13', to: 'bb:7:a', color: '#22c55e' })
    expect(notices.at(-1)).toEqual({ key: 'wireDuplicate' })
  })

  it('escape drops the started wire, then wire mode, then the selection', () => {
    const { lab } = emptyLab()
    lab.addPart('led_red')
    lab.select(parts(lab.ws.doc().items)[0].id)
    lab.setWireMode(true)
    lab.pickPin('ard:D2')
    lab.escape()
    expect(lab.store.getState()).toMatchObject({ wireStart: null, wireMode: true })
    lab.escape()
    expect(lab.store.getState().wireMode).toBe(false)
    expect(lab.ws.store.getState().selection.size).toBe(1)
    lab.escape()
    expect(lab.ws.store.getState().selection.size).toBe(0)
  })

  it('clicks in the 3D view select, press reset, or connect pins in wire mode', () => {
    const { lab } = emptyLab()
    lab.addPart('led_red')
    const id = parts(lab.ws.doc().items)[0].id
    lab.clickScene({ kind: 'part', id })
    expect([...lab.ws.store.getState().selection]).toEqual([id])
    lab.clickScene(null)
    expect(lab.ws.store.getState().selection.size).toBe(0)
    lab.setWireMode(true)
    lab.clickScene({ kind: 'part', id })
    expect(lab.ws.store.getState().selection.size).toBe(0)
    lab.clickScene({ kind: 'pin', ref: 'ard:5V', info: { kind: 'ard', name: '5V' } })
    expect(lab.store.getState().wireStart).toBe('ard:5V')
  })

  it('clear stops the sketch and empties the board in one undo step', () => {
    const lab = createArduinoLab()
    lab.clearBoard()
    expect(lab.ws.doc().items).toHaveLength(0)
    expect(lab.store.getState().status).toBe('idle')
    lab.ws.undo()
    expect(lab.ws.doc().items.length).toBeGreaterThan(0)
  })
})

describe('live controls and diagnostics', () => {
  it('button, pot and distance reach the engine and come back as live controls', () => {
    const lab = createArduinoLab({ initialPreset: 'button-led' })
    const button = parts(lab.ws.doc().items).find((p) => p.type === 'button')!
    lab.setButton(button.id, true)
    expect(lab.store.getState().controls[button.id]).toEqual({ type: 'button', pressed: true })
    runFor(lab, 100)
    const ledPart = parts(lab.ws.doc().items).find((p) => p.type === 'led_blue')!
    expect(lab.snapshot().parts[ledPart.id].led!.brightness).toBeGreaterThan(0.2)
    lab.setButton(button.id, false)
    runFor(lab, 100)
    expect(lab.snapshot().parts[ledPart.id].led!.brightness).toBe(0)

    lab.loadPreset('distance-alarm')
    const sonar = parts(lab.ws.doc().items).find((p) => p.type === 'ultrasonic')!
    lab.setDistance(sonar.id, 120)
    expect(lab.store.getState().controls[sonar.id]).toMatchObject({ type: 'ultrasonic', distanceCm: 120 })
  })

  it('the servo readout follows the pot', () => {
    const lab = createArduinoLab({ initialPreset: 'pot-servo' })
    const pot = parts(lab.ws.doc().items).find((p) => p.type === 'pot')!
    const servo = parts(lab.ws.doc().items).find((p) => p.type === 'servo')!
    lab.setPot(pot.id, 0)
    runFor(lab, 600)
    const low = lab.store.getState().controls[servo.id]
    lab.setPot(pot.id, 1023)
    runFor(lab, 600)
    const high = lab.store.getState().controls[servo.id]
    expect(low).toMatchObject({ type: 'servo', powered: true })
    expect(low.type === 'servo' && high.type === 'servo' && high.angle - low.angle).toBeGreaterThan(150)
  })

  it('an LED straight from a pin to ground shows the missing-resistor warning', () => {
    const { lab } = emptyLab()
    lab.addPart('led_red')
    const l = parts(lab.ws.doc().items)[0]
    lab.setWireMode(true)
    lab.pickPin('ard:5V')
    lab.pickPin(`bb:${l.col}:a`)
    lab.pickPin(`bb:${l.col! + 1}:a`)
    lab.pickPin('ard:GND1')
    expect(lab.store.getState().diagnostics.map((d) => d.kind)).toContain('led-overcurrent')
  })

  it('shows lag only when frames keep falling behind, not after one long frame', () => {
    const { lab } = emptyLab()
    lab.tick(16)
    lab.tick(900)
    lab.tick(16)
    expect(lab.store.getState().lagging).toBe(false)
    lab.tick(900)
    expect(lab.store.getState().lagging).toBe(true)
    runFor(lab, 1100)
    expect(lab.store.getState().lagging).toBe(false)
  })
})
