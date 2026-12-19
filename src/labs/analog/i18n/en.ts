import { circuitEn } from '../../circuit-common/i18n/en'
import type { Messages } from './he'

export const en: Messages = {
  title: 'Electrical circuits',
  ...circuitEn,
  groups: {
    basic: 'Basics and wiring',
    passive: 'Passives and sources',
    semi: 'Semiconductors and analog',
  },
  legend: {
    conventional: '🟢 positive voltage · ⚪ 0V ground · 🔴 negative voltage · ▸ current (+→-)',
    electron: '🟢 positive voltage · ⚪ 0V ground · 🔴 negative voltage · ⇄ electrons (-→+)',
  },
}
