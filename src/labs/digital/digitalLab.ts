import { circuit } from '../../engines'
import { createWorkspace, type ToolDef } from '../../workspace'
import { createCircuitAdapter } from '../circuit-common/adapter'
import type { Part } from '../circuit-common/geometry'
import type { CircuitT } from '../circuit-common/i18n'
import { CircuitRuntime } from '../circuit-common/runtime'

/** Module level so the board, history and simulation survive switching tabs. */
export const digitalRuntime = new CircuitRuntime({ analyzer: true })
// Opens on the first preset, as the prototype did.
const FIRST = circuit.DIGITAL_PRESETS[0]
export const digitalWs = createWorkspace<Part>(createCircuitAdapter('digital', digitalRuntime), {
  initialItems: circuit.buildPresetParts(FIRST),
})
digitalWs.setPreset(FIRST.id)

// The prototype's L/A/S/D picked analog parts on this tab; only keys for tools in this palette are kept.
const PALETTE: { group: 'control' | 'gates' | 'sequential' | 'helpers'; items: [string, string, string?][] }[] = [
  {
    group: 'control',
    items: [
      ['wire', '━', 'KeyW'],
      ['logic_in', '0/1'],
      ['clock', '⏱'],
      ['logic_probe', '◉'],
      ['ground', '⏚', 'KeyG'],
    ],
  },
  {
    group: 'gates',
    items: [
      ['not', '▷○'],
      ['buffer', '▷'],
      ['and', '&'],
      ['or', '≥1'],
      ['nand', '&○'],
      ['nor', '≥1○'],
      ['xor', '=1'],
      ['xnor', '=1○'],
    ],
  },
  {
    group: 'sequential',
    items: [
      ['srlatch', 'SR'],
      ['dff', 'D-FF'],
      ['jkff', 'JK-FF'],
      ['mux2', 'MUX'],
      ['bcd7seg', '8'],
      ['timer555', '555'],
    ],
  },
  {
    group: 'helpers',
    items: [
      ['resistor', '∿', 'KeyR'],
      ['capacitor', '┤├', 'KeyC'],
      ['vsource', '⊕', 'KeyV'],
      ['led', '🔴'],
    ],
  },
]

export function digitalTools(t: CircuitT): ToolDef[] {
  return PALETTE.flatMap(({ group, items }) =>
    items.map(([id, icon, key]) => ({ id, icon, label: t(`parts.${id}`), group: t(`groups.${group}`), key })),
  )
}
