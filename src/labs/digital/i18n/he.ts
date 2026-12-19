import { circuitHe } from '../../circuit-common/i18n/he'

// Source of keys for the digital lab namespace; en.ts must match it.
export const he = {
  title: 'מערכות ספרתיות',
  ...circuitHe,
  groups: {
    control: 'שליטה וחיווט',
    gates: 'שערים לוגיים',
    sequential: 'סדרתיים ומשולבים',
    helpers: 'רכיבי עזר אנלוגיים',
  },
  legend: '🔵 רמה לוגית HIGH (1) · ⚫ רמה לוגית LOW (0) · ▸ זרימת אות',
  analyzer: {
    title: '📈 מנתח לוגי',
    view: '📈 מנתח לוגי',
    waiting: 'ממתין לאותות ספרתיים...',
    channels: 'ערוצים',
    high: '1 (HIGH)',
    low: '0 (LOW)',
    plot: 'דיאגרמת תזמון של האותות',
  },
  truth: {
    title: '📋 טבלת אמת',
    view: '📋 טבלת אמת',
    generate: '⚡ הפק טבלת אמת',
    empty: 'לחץ על "⚡ הפק טבלת אמת" לחישוב אוטומטי של כל מצבי הכניסה והיציאה.',
    noInputs: 'אין בלוח כניסות לוגיות. הוסף כניסה לוגית כדי להפיק טבלת אמת.',
    noOutputs: 'אין בלוח נוריות מוצא. הוסף נורית מוצא כדי להפיק טבלת אמת.',
    sequential: 'המעגל סדרתי (דלגלג, נועל, 555 או שעון): כל שורה מתחילה מהמצב השמור ברגע ההפקה, והשעונים מוקפאים. התוצאות תלויות במצב הזה.',
    unsettled: 'שורות המסומנות ב-⚠ לא התייצבו (תנודה או השהייה ארוכה).',
    ignored: 'נלקחו רק 5 הכניסות הראשונות; {{count}} נוספות נשארו ברמתן הנוכחית.',
    unsettledRow: 'לא התייצב',
  },
}

export type Messages = typeof he
