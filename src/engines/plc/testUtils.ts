import type { PlantMode } from './plant.ts'
import type { Contact, Output, Program } from './program.ts'
import { scan, type PlcState, type RungPower } from './scan.ts'

export const DT = 0.05

export function rung(cols: Contact[], out: Output, branches: Program['rungs'][number]['branches'] = []) {
  const padded = [...cols]
  while (padded.length < 4) padded.push({ type: 'EMPTY', tag: '' })
  return { id: `t${Math.random()}`, comment: '', cols: padded, branches, out }
}

export class Runner {
  state: PlcState
  power: RungPower[] = []
  program: Program
  plantMode: PlantMode
  autoSensors: boolean
  constructor(program: Program, initial: PlcState, plantMode: PlantMode = 'motor', autoSensors = false) {
    this.program = program
    this.state = initial
    this.plantMode = plantMode
    this.autoSensors = autoSensors
  }
  set(tag: keyof PlcState['tags'], value: boolean) {
    this.state = { ...this.state, tags: { ...this.state.tags, [tag]: value } }
  }
  step(dt = DT) {
    const r = scan(this.state, this.program, dt, { plantMode: this.plantMode, autoSensors: this.autoSensors })
    this.state = r.state
    this.power = r.power
    return this
  }
  run(n: number, dt = DT) {
    for (let i = 0; i < n; i++) this.step(dt)
    return this
  }
  get tags() {
    return this.state.tags
  }
}
