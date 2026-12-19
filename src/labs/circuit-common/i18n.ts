import { useTranslation } from 'react-i18next'
import * as circuit from '../../engines/circuit'
import type { Preset } from '../../workspace'
import type { Part } from './geometry'

export type CircuitNs = 'analog' | 'digital'
/** Translator for the shared circuit keys; both lab namespaces carry them (circuit-common/i18n). */
export type CircuitT = (key: string, opts?: Record<string, unknown>) => string

export function useCircuitT(ns: CircuitNs): { t: CircuitT; lang: 'he' | 'en' } {
  const { t, i18n } = useTranslation(ns)
  return { t: t as unknown as CircuitT, lang: i18n.resolvedLanguage === 'en' ? 'en' : 'he' }
}

/** The engine's presets as workspace presets, numbered, in the current language. */
export function circuitPresets(list: readonly circuit.CircuitPreset[], t: CircuitT, lang: 'he' | 'en'): Preset<Part>[] {
  return list.map((p, i) => {
    const name = p.name[lang]
    return {
      id: p.id,
      label: t('presetLabel', { n: i + 1, name }),
      theoryTitle: name,
      theory: p.theory[lang],
      build: () => circuit.buildPresetParts(p),
    }
  })
}
