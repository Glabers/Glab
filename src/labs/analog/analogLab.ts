import { circuit } from '../../engines'
import { createWorkspace, type ToolDef } from '../../workspace'
import { createCircuitAdapter } from '../circuit-common/adapter'
import type { Part } from '../circuit-common/geometry'
import type { CircuitT } from '../circuit-common/i18n'
import { CircuitRuntime } from '../circuit-common/runtime'

/** Module level so the board, history and simulation survive switching tabs. */
export const analogRuntime = new CircuitRuntime({ scope: true })
// Opens on the first preset, as the prototype did.
const FIRST = circuit.ANALOG_PRESETS[0]
export const analogWs = createWorkspace<Part>(createCircuitAdapter('analog', analogRuntime), {
  initialItems: circuit.buildPresetParts(FIRST),
})
analogWs.setPreset(FIRST.id)

const PALETTE: { group: 'basic' | 'passive' | 'semi'; items: [string, string, string?][] }[] = [
  {
    group: 'basic',
    items: [
      ['wire', '━', 'KeyW'],
      ['ground', '⏚', 'KeyG'],
      ['switch', '⏻', 'KeyS'],
      ['spdt', '⑂'],
    ],
  },
  {
    group: 'passive',
    items: [
      ['resistor', '∿', 'KeyR'],
      ['pot', '🎚'],
      ['capacitor', '┤├', 'KeyC'],
      ['inductor', '⌇', 'KeyL'],
      ['vsource', '⊕', 'KeyV'],
      ['acsource', '~', 'KeyA'],
      ['isource', '→'],
      ['lamp', '💡'],
    ],
  },
  {
    group: 'semi',
    items: [
      ['diode', '▷|', 'KeyD'],
      ['zener', '▷z'],
      ['led', '🔴'],
      ['npn', 'NPN'],
      ['pnp', 'PNP'],
      ['nmos', 'N-MOS'],
      ['pmos', 'P-MOS'],
      ['opamp', '▷'],
    ],
  },
]

export function analogTools(t: CircuitT): ToolDef[] {
  return PALETTE.flatMap(({ group, items }) =>
    items.map(([id, icon, key]) => ({ id, icon, label: t(`parts.${id}`), group: t(`groups.${group}`), key })),
  )
}
