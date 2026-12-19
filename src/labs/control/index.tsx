import * as control from '../../engines/control'
import { createWorkspace } from '../../workspace'
import { controlAdapter } from './adapter'
import { ControlLab } from './ControlLab'
import { buildPreset } from './model'

// Module level so the board, camera, selection and history survive tab switches.
// Opens on preset 2 (PID + second order), as the prototype did.
const START = control.CONTROL_PRESETS[1]
let seq = 0
const ws = createWorkspace(controlAdapter, { initialItems: buildPreset(START, (type) => `${type}${++seq}`) })
ws.setPreset(START.id)

export default function ControlLabPage() {
  return <ControlLab ws={ws} />
}
