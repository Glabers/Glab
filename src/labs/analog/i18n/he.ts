import { circuitHe } from '../../circuit-common/i18n/he'

// Source of keys for the analog lab namespace; en.ts must match it.
export const he = {
  title: 'מעגלים חשמליים',
  ...circuitHe,
  groups: {
    basic: 'בסיסי וחיווט',
    passive: 'פסיביים ומקורות',
    semi: 'מוליכים למחצה ואנלוגי',
  },
  legend: {
    conventional: '🟢 מתח חיובי · ⚪ 0V אדמה · 🔴 מתח שלילי · ▸ זרם (+→-)',
    electron: '🟢 מתח חיובי · ⚪ 0V אדמה · 🔴 מתח שלילי · ⇄ אלקטרונים (-→+)',
  },
}

export type Messages = typeof he
