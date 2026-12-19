import { useEffect, useMemo } from 'react'
import * as circuit from '../../engines/circuit'
import { useUi } from '../../workspace'
import { CircuitLab } from '../circuit-common/CircuitLab'
import { circuitPresets, useCircuitT } from '../circuit-common/i18n'
import { ScopeControls, ScopePanel } from '../circuit-common/Scope'
import { analogRuntime as rt, analogTools, analogWs as ws } from './analogLab'
import './i18n'

export default function AnalogLab() {
  const { t, lang } = useCircuitT('analog')
  const electron = useUi((s) => s.electronFlow)
  const tools = useMemo(() => analogTools(t), [t])
  const presets = useMemo(() => circuitPresets(circuit.ANALOG_PRESETS, t, lang), [t, lang])

  // Clicking a part (not a wire or ground) puts it on the scope.
  useEffect(
    () =>
      ws.store.subscribe((s, prev) => {
        if (s.selection === prev.selection || s.selection.size !== 1) return
        const [id] = s.selection
        const part = ws.index().byId.get(id)
        if (part && part.type !== 'wire' && part.type !== 'ground') rt.probe(id)
      }),
    [],
  )

  return (
    <CircuitLab
      ns="analog"
      ws={ws}
      rt={rt}
      tools={tools}
      presets={presets}
      legendText={electron ? t('legend.electron') : t('legend.conventional')}
      probe
      dock={{
        title: t('scope.title'),
        controls: <ScopeControls ns="analog" rt={rt} />,
        content: <ScopePanel ns="analog" rt={rt} />,
      }}
    />
  )
}
