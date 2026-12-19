import { useTranslation } from 'react-i18next'
import * as arduino from '../../../engines/arduino'
import { useWorkspace } from '../../../workspace'
import type { ArduinoLab } from '../lab'
import type { PartType } from '../model'
import { LiveControls } from './LiveControls'

const PART_ICONS: Record<PartType, string> = {
  led_red: '🔴',
  led_green: '🟢',
  led_yellow: '🟡',
  led_blue: '🔵',
  resistor: '∿',
  button: '🔘',
  pot: '🎚',
  buzzer: '🔊',
  servo: '⚙️',
  ultrasonic: '📡',
}

export function PartsPanel({ lab }: { lab: ArduinoLab }) {
  const { t, i18n } = useTranslation('arduino')
  const presetId = useWorkspace(lab.ws, (s) => s.presetId)
  const lang = i18n.resolvedLanguage === 'en' ? 'en' : 'he'
  const preset = arduino.ARDUINO_PRESETS.find((p) => p.id === presetId)

  return (
    <>
      <section className="ws-section">
        <label className="ws-field">
          <span>{t('presets')}</span>
          <select value={presetId} onChange={(e) => e.currentTarget.value && lab.loadPreset(e.currentTarget.value)}>
            {!preset && <option value="">{t('presetNone')}</option>}
            {arduino.ARDUINO_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name[lang]}
              </option>
            ))}
          </select>
        </label>
        <div className="ws-theory">
          <strong>{preset ? preset.name[lang] : t('theoryHeading')}</strong>
          <span>{preset ? preset.theory[lang] : t('theoryEmpty')}</span>
        </div>
      </section>
      <section className="ws-section">
        <h4>{t('addPart')}</h4>
        <div className="ws-tool-grid">
          {arduino.PART_TYPES.map((type) => (
            <button key={type} type="button" className="ws-btn ws-tool" onClick={() => lab.addPart(type)}>
              <span aria-hidden="true">{PART_ICONS[type]}</span>
              <span>{t(`parts.${type}`)}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="ws-section">
        <h4>{t('live.heading')}</h4>
        <LiveControls lab={lab} />
      </section>
    </>
  )
}
