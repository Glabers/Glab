import * as control from '../../engines/control'
import { labStore } from './labState'

/** The running live simulation; module level so it survives tab switches like the board does. */
let sim: control.LiveSimulator | null = null

export function liveSim(): control.LiveSimulator | null {
  return sim
}

export function startLive(diagram: control.ControlDiagram) {
  sim = new control.LiveSimulator(diagram)
  labStore.setState({ live: true, stepValue: 1, signals: sim.ok ? sim.outputs() : {} })
}

export function stopLive() {
  sim = null
  labStore.setState({ live: false, stepValue: 1 })
}

/** Keeps time, history and block states whose ids survive the edit. */
export function updateLiveDiagram(diagram: control.ControlDiagram) {
  if (!sim) return
  sim.setDiagram(diagram)
  if (sim.ok) labStore.setState({ signals: sim.outputs() })
}

export function resetLive() {
  if (!sim) return
  sim.reset()
  if (sim.ok) labStore.setState({ signals: sim.outputs() })
}

export function toggleLiveStep(): 0 | 1 {
  const v = sim ? (sim.toggleStep() as 0 | 1) : 1
  labStore.setState({ stepValue: v })
  return v
}

export function injectLiveDisturbance() {
  sim?.injectDisturbance()
}

/** Advances by `dt` seconds of simulated time and publishes the block outputs. Returns steps taken. */
export function advanceLive(dt: number): number {
  if (!sim || !sim.ok) return 0
  const steps = sim.advance(dt)
  if (steps > 0) labStore.setState({ signals: sim.outputs() })
  return steps
}
