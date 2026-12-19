import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { useWorkspace } from '../../../workspace'
import type { ArduinoLab, LiveControl } from '../lab'
import { partLabel } from '../labels'
import { isPart, type PartItem } from '../model'

const DISTANCE_MIN_CM = 2
const DISTANCE_MAX_CM = 400

export function LiveControls({ lab }: { lab: ArduinoLab }) {
  const { t } = useTranslation('arduino')
  const controls = useStore(lab.store, (s) => s.controls)
  const items = useWorkspace(lab.ws, (s) => s.history.present.items)
  const parts = items.filter((it): it is PartItem => isPart(it) && controls[it.id] !== undefined)

  if (parts.length === 0) return <p className="ws-muted">{t('live.empty')}</p>
  return (
    <div className="ard-live">
      {parts.map((p) => (
        <Control key={p.id} lab={lab} part={p} control={controls[p.id]} label={partLabel(t, p)} />
      ))}
    </div>
  )
}

function Control({ lab, part, control, label }: { lab: ArduinoLab; part: PartItem; control: LiveControl; label: string }) {
  const { t } = useTranslation('arduino')
  const id = part.id
  switch (control.type) {
    case 'button': {
      const press = (on: boolean) => lab.setButton(id, on)
      return (
        <div className="ard-chip">
          <div className="ard-chip-head">
            <b className="ard-c-sky">🔘 {label}</b>
          </div>
          <button
            type="button"
            className={`ws-btn ${control.pressed ? 'ws-btn-emerald' : 'ws-btn-cyan'} ard-hold`}
            aria-pressed={control.pressed}
            onPointerDown={(e) => {
              try {
                e.currentTarget.setPointerCapture(e.pointerId)
              } catch {
                // the pointer is already gone; the press still counts until pointerup
              }
              press(true)
            }}
            onPointerUp={() => press(false)}
            onPointerCancel={() => press(false)}
            onLostPointerCapture={() => control.pressed && press(false)}
            onKeyDown={(e) => {
              if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                e.preventDefault()
                press(true)
              }
            }}
            onKeyUp={(e) => {
              if (e.key === ' ' || e.key === 'Enter') press(false)
            }}
            onBlur={() => control.pressed && press(false)}
          >
            {control.pressed ? t('live.pressed') : t('live.hold')}
          </button>
        </div>
      )
    }
    case 'pot':
      return (
        <label className="ard-chip">
          <span className="ard-chip-head">
            <b className="ard-c-blue">🎚 {label}</b>
            <output className="mono">{control.value}</output>
          </span>
          <input type="range" min={0} max={1023} value={control.value} onChange={(e) => lab.setPot(id, Number(e.currentTarget.value))} />
        </label>
      )
    case 'ultrasonic':
      return (
        <label className="ard-chip">
          <span className="ard-chip-head">
            <b className="ard-c-cyan">📡 {label}</b>
            <output className="mono">{t('live.cm', { n: Math.round(control.distanceCm) })}</output>
          </span>
          <input
            type="range"
            min={DISTANCE_MIN_CM}
            max={DISTANCE_MAX_CM}
            value={Math.round(control.distanceCm)}
            aria-label={t('live.distance')}
            onChange={(e) => lab.setDistance(id, Number(e.currentTarget.value))}
          />
          {!control.powered && <span className="ard-chip-note">{t('live.unpowered')}</span>}
        </label>
      )
    case 'servo':
      return (
        <div className="ard-chip">
          <span className="ard-chip-head">
            <b className="ard-c-amber">⚙️ {label}</b>
            <output className="mono" aria-label={t('live.angle')}>
              {control.angle}°
            </output>
          </span>
          {!control.powered && <span className="ard-chip-note">{t('live.unpowered')}</span>}
        </div>
      )
  }
}
