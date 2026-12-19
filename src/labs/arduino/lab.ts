import { createStore, type StoreApi } from 'zustand/vanilla'
import * as arduino from '../../engines/arduino'
import { createWorkspace, type Doc as WsDoc, type WorkspaceApi } from '../../workspace'
import {
  adapter,
  isPart,
  isWire,
  moveAlong,
  placeNew,
  presetItems,
  sameWire,
  toCircuit,
  WIRE_COLORS,
  type ArdItem,
  type PartItem,
  type PartType,
} from './model'
import type { ScenePick } from './scene/load'

type Doc = WsDoc<ArdItem>
// As deep as the workspace's undo history.
const MAX_PRESET_STEPS = 35

export type LiveControl =
  | { type: 'button'; pressed: boolean }
  | { type: 'pot'; value: number }
  | { type: 'ultrasonic'; distanceCm: number; powered: boolean }
  | { type: 'servo'; angle: number; powered: boolean }

export interface LabState {
  code: string
  /** The student pressed Run and has not pressed Stop or hit an error. */
  wantRun: boolean
  status: arduino.SimStatus
  error: arduino.SketchError | null
  serialText: string
  serialDropped: number
  diagnostics: readonly arduino.Diagnostic[]
  /** The engine could not keep up with real time within the last second. */
  lagging: boolean
  /** Live-control parts by id, in board order. */
  controls: Readonly<Record<string, LiveControl>>
  wireMode: boolean
  wireColor: string
  /** First end of the wire being drawn. */
  wireStart: string | null
  audioOn: boolean
}

export type Notice =
  | { key: 'added'; part: PartType }
  | { key: 'noRoom' }
  | { key: 'cantMove' }
  | { key: 'notOnBoard' }
  | { key: 'wireStart'; ref: string }
  | { key: 'wireDone' }
  | { key: 'wireDuplicate' }
  | { key: 'deleted' }
  | { key: 'cleared' }
  | { key: 'busy' }

export interface ArduinoLab {
  readonly ws: WorkspaceApi<ArdItem>
  readonly sim: arduino.ArduinoSim
  readonly store: StoreApi<LabState>
  /** Latest engine snapshot; the 3D view reads it every frame. */
  snapshot(): arduino.SimSnapshot
  /** Advances simulated time by `dtMs` of real time and publishes what changed. */
  tick(dtMs: number): arduino.SimSnapshot
  setNotify(fn: (n: Notice) => void): void

  setCode(code: string): void
  run(): void
  stop(): void
  resetBoard(): void
  clearSerial(): void
  loadPreset(id: string): void
  clearBoard(): void

  addPart(type: PartType): void
  moveSelected(dir: -1 | 1): void
  deleteSelected(): void
  select(id: string | null): void

  setWireMode(on: boolean): void
  setWireColor(hex: string): void
  /** A pin clicked in wire mode: starts a wire, or finishes it. */
  pickPin(ref: string): void
  /** Escape: drop the wire being drawn, then leave wire mode, then clear the selection. */
  escape(): void
  /** A click in the 3D view (null: empty space). */
  clickScene(pick: ScenePick | null): void

  setButton(id: string, pressed: boolean): void
  setPot(id: string, value: number): void
  setDistance(id: string, cm: number): void
  setAudio(on: boolean): void
}

/** Lag is shown while at least LAG_MIN_FRAMES of the frames within the last LAG_WINDOW_MS fell behind. */
const LAG_WINDOW_MS = 1000
const LAG_MIN_FRAMES = 2

export function createArduinoLab(opts: { initialPreset?: string | null } = {}): ArduinoLab {
  const ws = createWorkspace(adapter)
  const sim = new arduino.ArduinoSim()
  const store = createStore<LabState>(() => ({
    code: '',
    wantRun: false,
    status: 'idle',
    error: null,
    serialText: '',
    serialDropped: 0,
    diagnostics: [],
    lagging: false,
    controls: {},
    wireMode: false,
    wireColor: WIRE_COLORS[0].hex,
    wireStart: null,
    audioOn: false,
  }))
  let notify: (n: Notice) => void = () => {}
  let latest = sim.getState()
  // Times (sum of dt) of recent lagging frames; one long frame (tab switch, GC pause) alone is not lag.
  let clock = 0
  let lagFrames: number[] = []
  let diagKey = ''
  let controlsKey = ''

  const set = (patch: Partial<LabState>) => store.setState(patch)

  function publish(snap: arduino.SimSnapshot) {
    latest = snap
    const s = store.getState()
    const patch: Partial<LabState> = {}
    if (snap.status !== s.status) patch.status = snap.status
    if (snap.error !== s.error) patch.error = snap.error
    if (snap.error && s.wantRun) patch.wantRun = false
    if (snap.serialText !== s.serialText) patch.serialText = snap.serialText
    if (snap.serialDropped !== s.serialDropped) patch.serialDropped = snap.serialDropped
    const dk = snap.diagnostics.map((d) => `${d.kind}|${d.partId ?? ''}|${d.pin ?? ''}|${d.ref ?? ''}|${d.wireId ?? ''}|${Math.round(d.currentMa ?? 0)}`).join(';')
    if (dk !== diagKey) {
      diagKey = dk
      patch.diagnostics = snap.diagnostics
    }
    const controls: Record<string, LiveControl> = {}
    for (const it of ws.doc().items) {
      const p = isPart(it) ? snap.parts[it.id] : undefined
      if (!p) continue
      if (p.button) controls[it.id] = { type: 'button', pressed: p.button.pressed }
      else if (p.pot) controls[it.id] = { type: 'pot', value: p.pot.value }
      else if (p.ultrasonic) controls[it.id] = { type: 'ultrasonic', distanceCm: p.ultrasonic.distanceCm, powered: p.ultrasonic.powered }
      else if (p.servo) controls[it.id] = { type: 'servo', angle: Math.round(p.servo.angle), powered: p.servo.powered }
    }
    const ck = JSON.stringify(controls)
    if (ck !== controlsKey) {
      controlsKey = ck
      patch.controls = controls
    }
    if (Object.keys(patch).length > 0) set(patch)
  }

  const refresh = () => publish(sim.getState())

  // The engine follows the board: every change (edit, undo, preset) is sent as a whole circuit.
  let lastDoc = ws.doc()
  sim.setCircuit(toCircuit(lastDoc.items))
  ws.store.subscribe((s) => {
    if (s.history.present === lastDoc) return
    const prev = lastDoc
    lastDoc = s.history.present
    crossPresetStep(prev, lastDoc, s.presetId)
    sim.setCircuit(toCircuit(lastDoc.items))
    const wireStart = store.getState().wireStart
    if (wireStart && !refExists(wireStart)) set({ wireStart: null })
    refresh()
  })

  // Code and preset aren't in the board history, so undo/redo across a preset load swaps them here.
  // Docs keep their identity in history; the side being left keeps the code as it is now.
  type Side = { code: string; presetId: string }
  const presetSteps: { before: Doc; after: Doc; side: { before: Side; after: Side } }[] = []
  function crossPresetStep(from: Doc, to: Doc, presetId: string) {
    const step = presetSteps.find((p) => (p.before === from && p.after === to) || (p.after === from && p.before === to))
    if (!step) return
    const [leave, enter] = step.after === from ? (['after', 'before'] as const) : (['before', 'after'] as const)
    step.side[leave] = { code: store.getState().code, presetId }
    ws.setPreset(step.side[enter].presetId)
    set({ code: step.side[enter].code, wireStart: null })
    if (store.getState().wantRun) lab.run()
  }

  function refExists(ref: string): boolean {
    const m = /^comp:([^:]+):/.exec(ref)
    return !m || ws.doc().items.some((it) => it.id === m[1])
  }

  function selectedItem(): ArdItem | undefined {
    return ws.selectedItems()[0]
  }

  const lab: ArduinoLab = {
    ws,
    sim,
    store,
    snapshot: () => latest,
    tick: (dtMs) => {
      const r = sim.advance(dtMs)
      clock += Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0
      if (r.lagging) lagFrames.push(clock)
      lagFrames = lagFrames.filter((at) => clock - at <= LAG_WINDOW_MS)
      const lagging = lagFrames.length >= LAG_MIN_FRAMES
      if (lagging !== store.getState().lagging) set({ lagging })
      publish(sim.getState())
      return latest
    },
    setNotify: (fn) => {
      notify = fn
    },

    setCode: (code) => set({ code }),
    run: () => {
      const r = sim.loadSketch(store.getState().code)
      if (r.ok) sim.start()
      set({ wantRun: r.ok })
      refresh()
    },
    stop: () => {
      sim.stop()
      set({ wantRun: false })
      refresh()
    },
    resetBoard: () => {
      sim.reset()
      refresh()
    },
    clearSerial: () => {
      sim.clearSerial()
      refresh()
    },
    loadPreset: (id) => {
      if (ws.busy()) return notify({ key: 'busy' })
      const preset = arduino.ARDUINO_PRESETS.find((p) => p.id === id)
      if (!preset) return
      sim.stop()
      const before = ws.doc()
      const was = { code: store.getState().code, presetId: ws.store.getState().presetId }
      ws.setItems(presetItems(preset, ws.newId))
      ws.setSelection(new Set())
      ws.setPreset(id)
      sim.clearSerial()
      set({ code: preset.code, wireStart: null })
      presetSteps.push({ before, after: ws.doc(), side: { before: was, after: { code: preset.code, presetId: id } } })
      if (presetSteps.length > MAX_PRESET_STEPS) presetSteps.shift()
      lab.run()
    },
    clearBoard: () => {
      if (ws.busy()) return notify({ key: 'busy' })
      sim.stop()
      set({ wantRun: false, wireStart: null })
      ws.setItems([])
      refresh()
      notify({ key: 'cleared' })
    },

    addPart: (type) => {
      const part = placeNew(ws.doc().items, type, ws.newId(type))
      if (!part) return notify({ key: 'noRoom' })
      ws.addItem(part)
      notify({ key: 'added', part: type })
    },
    moveSelected: (dir) => {
      const it = selectedItem()
      if (!it || !isPart(it)) return
      if (!arduino.isOnBoard(it.type)) return notify({ key: 'notOnBoard' })
      const moved = moveAlong(ws.doc().items, it, dir)
      if (!moved) return notify({ key: 'cantMove' })
      ws.updateItem(it.id, () => moved)
    },
    deleteSelected: () => {
      if (ws.deleteSelection() > 0) notify({ key: 'deleted' })
    },
    select: (id) => ws.setSelection(id ? new Set([id]) : new Set()),

    setWireMode: (on) => set({ wireMode: on, wireStart: null }),
    setWireColor: (hex) => set({ wireColor: hex, wireMode: true }),
    pickPin: (ref) => {
      const { wireStart, wireColor } = store.getState()
      if (!wireStart) {
        set({ wireStart: ref })
        return notify({ key: 'wireStart', ref })
      }
      if (wireStart === ref) return set({ wireStart: null })
      const items = ws.doc().items
      if (items.some((it) => isWire(it) && sameWire(it, wireStart, ref))) {
        set({ wireStart: null })
        return notify({ key: 'wireDuplicate' })
      }
      ws.addItem({ id: ws.newId('wire'), type: 'wire', from: wireStart, to: ref, color: wireColor })
      set({ wireStart: null })
      notify({ key: 'wireDone' })
    },
    escape: () => {
      const s = store.getState()
      if (s.wireStart) set({ wireStart: null })
      else if (s.wireMode) set({ wireMode: false })
      else ws.setSelection(new Set())
    },
    clickScene: (pick) => {
      if (store.getState().wireMode) {
        if (pick?.kind === 'pin') lab.pickPin(pick.ref)
        return
      }
      if (pick?.kind === 'part' || pick?.kind === 'wire') lab.select(pick.id)
      else if (pick?.kind === 'reset') lab.resetBoard()
      else lab.select(null)
    },

    setButton: (id, pressed) => {
      sim.setButton(id, pressed)
      refresh()
    },
    setPot: (id, value) => {
      sim.setPot(id, value)
      refresh()
    },
    setDistance: (id, cm) => {
      sim.setDistance(id, cm)
      refresh()
    },
    setAudio: (on) => set({ audioOn: on }),
  }

  if (opts.initialPreset !== null) lab.loadPreset(opts.initialPreset ?? arduino.ARDUINO_PRESETS[0].id)
  // Opening the lab shows the first preset without an undo step for it.
  ws.store.setState((s) => ({ history: { ...s.history, past: [], future: [] } }))
  presetSteps.length = 0
  return lab
}

export type { PartItem }
