import { useMemo, useState } from 'react'
import * as circuit from '../../engines/circuit'
import { CircuitLab } from '../circuit-common/CircuitLab'
import { circuitPresets, useCircuitT } from '../circuit-common/i18n'
import { digitalRuntime as rt, digitalTools, digitalWs as ws } from './digitalLab'
import './i18n'
import { LogicDockContent, LogicDockControls, type DockView } from './LogicDock'

export default function DigitalLab() {
  const { t, lang } = useCircuitT('digital')
  const [view, setView] = useState<DockView>('analyzer')
  const tools = useMemo(() => digitalTools(t), [t])
  const presets = useMemo(() => circuitPresets(circuit.DIGITAL_PRESETS, t, lang), [t, lang])

  return (
    <CircuitLab
      ns="digital"
      ws={ws}
      rt={rt}
      tools={tools}
      presets={presets}
      legendText={t('legend')}
      dock={{
        title: view === 'table' ? t('truth.title') : t('analyzer.title'),
        controls: <LogicDockControls rt={rt} view={view} setView={setView} />,
        content: <LogicDockContent rt={rt} view={view} />,
      }}
    />
  )
}
