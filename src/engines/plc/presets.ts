import type { PlantMode } from './plant.ts'
import type { Branch, Contact, Output, Program } from './program.ts'
import type { Tag } from './tags.ts'

export type Lang = 'he' | 'en'
export type LocalizedText = Record<Lang, string>

export interface PresetRung {
  comment: LocalizedText
  cols: Contact[]
  branches: Branch[]
  out: Output
}

export interface Preset {
  id: string
  name: LocalizedText
  theory: LocalizedText
  plantMode: PlantMode
  labels: Partial<Record<Tag, LocalizedText>>
  rungs: PresetRung[]
}

const E: Contact = { type: 'EMPTY', tag: '' }
const NO = (tag: Tag): Contact => ({ type: 'NO', tag })
const NC = (tag: Tag): Contact => ({ type: 'NC', tag })
const sealIn = (tag: Tag): Branch[] => [{ fromCol: 0, toCol: 0, cells: [NO(tag)] }]

export const PRESETS: readonly Preset[] = [
  {
    id: 'motor-seal-in',
    name: {
      he: '1. החזקה עצמית למנוע (Start / Stop + Overload)',
      en: '1. Motor seal-in (Start / Stop + Overload)',
    },
    theory: {
      he: 'מעגל תעשייתי קלאסי: לחץ I0.0 (Start) להנעת מנוע Q0.0. מגע ההחזקה Q0.0 במקביל שומר על המנוע פועל גם לאחר שחרור הלחצן! לחץ I0.1 (Stop) או I0.2 (עומס יתר) לניתוק.',
      en: 'A classic industrial circuit: press I0.0 (Start) to run motor Q0.0. The parallel Q0.0 holding contact keeps the motor running after the button is released. Press I0.1 (Stop) or I0.2 (Overload) to drop it out.',
    },
    plantMode: 'motor',
    labels: {
      'I0.0': { he: 'Start (הפעל)', en: 'Start' },
      'I0.1': { he: 'Stop (עצור)', en: 'Stop' },
      'I0.2': { he: 'Overload (עומס)', en: 'Overload' },
      'Q0.0': { he: 'KM1 מנוע ראשי', en: 'KM1 main motor' },
      'Q0.1': { he: 'נורת תקלה', en: 'Fault lamp' },
    },
    rungs: [
      {
        comment: {
          he: 'התנעה והחזקה עצמית של מנוע KM1 עם הגנת עומס יתר',
          en: 'Start and seal-in of motor KM1 with overload protection',
        },
        cols: [NO('I0.0'), NC('I0.1'), NC('I0.2'), E],
        branches: sealIn('Q0.0'),
        out: { type: 'COIL', tag: 'Q0.0', pt: 2, pv: 5 },
      },
      {
        comment: {
          he: 'הדלקת נורת תקלת עומס יתר כאשר I0.2 פעיל',
          en: 'Overload fault lamp on while I0.2 is active',
        },
        cols: [NO('I0.2'), E, E, E],
        branches: [],
        out: { type: 'COIL', tag: 'Q0.1', pt: 2, pv: 5 },
      },
    ],
  },
  {
    id: 'tank-level',
    name: { he: '2. בקרת מפלס מיכל מים אוטומטית', en: '2. Automatic water tank level control' },
    theory: {
      he: 'הפעל את I0.2 (מצב אוטומט). המיכל יתמלא ע״י שסתום Q0.0 עד שחיישן מפלס עליון I0.1 נדלק. כאשר המפלס יורד מתחת ל-I0.0, המילוי מתחדש אוטומטית!',
      en: 'Turn on I0.2 (auto mode). Valve Q0.0 fills the tank until the high-level sensor I0.1 trips. When the level drops below I0.0, filling restarts automatically.',
    },
    plantMode: 'tank',
    labels: {
      'I0.0': { he: 'מפלס נמוך LS1', en: 'Low level LS1' },
      'I0.1': { he: 'מפלס גבוה LS2', en: 'High level LS2' },
      'I0.2': { he: 'מתג אוטומט', en: 'Auto switch' },
      'Q0.0': { he: 'שסתום מילוי', en: 'Fill valve' },
      'Q0.1': { he: 'נורת מיכל מלא', en: 'Tank full lamp' },
    },
    rungs: [
      {
        comment: { he: 'הפעלת שסתום מילוי במפלס נמוך (I0.0=0)', en: 'Open the fill valve at low level (I0.0=0)' },
        cols: [NO('I0.2'), NC('I0.0'), E, E],
        branches: [],
        out: { type: 'SET', tag: 'Q0.0', pt: 1, pv: 1 },
      },
      {
        comment: {
          he: 'עצירת מילוי בהגעה למפלס עליון (I0.1=1) או ביטול אוטומט',
          en: 'Stop filling at high level (I0.1=1) or when auto is off',
        },
        cols: [NO('I0.1'), E, E, E],
        branches: [{ fromCol: 0, toCol: 0, cells: [NC('I0.2')] }],
        out: { type: 'RESET', tag: 'Q0.0', pt: 1, pv: 1 },
      },
      {
        comment: { he: 'נורת חיווי מיכל מלא', en: 'Tank full indicator lamp' },
        cols: [NO('I0.1'), E, E, E],
        branches: [],
        out: { type: 'COIL', tag: 'Q0.1', pt: 1, pv: 1 },
      },
    ],
  },
  {
    id: 'traffic-light',
    name: { he: '3. רמזור צומת אוטומטי (טיימרים TON)', en: '3. Automatic traffic light (TON timers)' },
    theory: {
      he: 'רצף רמזור מחזורי מלא הבנוי משלושה טיימרים TON המשורשרים זה לזה: אדום (3s) → ירוק (3s) → צהוב (1.5s) ואיפוס מחדש!',
      en: 'A full repeating traffic-light cycle built from three chained TON timers: red (3s) → green (3s) → yellow (1.5s), then it starts over.',
    },
    plantMode: 'traffic',
    labels: {
      'I0.0': { he: 'הפסקת חירום', en: 'Emergency stop' },
      'Q0.0': { he: 'רמזור אדום', en: 'Red light' },
      'Q0.1': { he: 'רמזור צהוב', en: 'Yellow light' },
      'Q0.2': { he: 'רמזור ירוק', en: 'Green light' },
    },
    rungs: [
      {
        comment: { he: 'טיימר T0: משך אור אדום (3.0 שניות)', en: 'Timer T0: red time (3.0 seconds)' },
        cols: [NC('I0.0'), NC('T2'), E, E],
        branches: [],
        out: { type: 'TON', tag: 'T0', pt: 3.0, pv: 1 },
      },
      {
        comment: { he: 'טיימר T1: משך אור ירוק (3.0 שניות)', en: 'Timer T1: green time (3.0 seconds)' },
        cols: [NO('T0'), E, E, E],
        branches: [],
        out: { type: 'TON', tag: 'T1', pt: 3.0, pv: 1 },
      },
      {
        comment: {
          he: 'טיימר T2: משך אור צהוב (1.5 שניות) + איפוס מחזור',
          en: 'Timer T2: yellow time (1.5 seconds) + cycle reset',
        },
        cols: [NO('T1'), E, E, E],
        branches: [],
        out: { type: 'TON', tag: 'T2', pt: 1.5, pv: 1 },
      },
      {
        comment: { he: 'יציאות מנורות הרמזור — אדום', en: 'Traffic light outputs — red' },
        cols: [NC('I0.0'), NC('T0'), E, E],
        branches: [],
        out: { type: 'COIL', tag: 'Q0.0', pt: 1, pv: 1 },
      },
      {
        comment: { he: 'ירוק דולק לאחר T0 ועד T1', en: 'Green on from T0 until T1' },
        cols: [NO('T0'), NC('T1'), E, E],
        branches: [],
        out: { type: 'COIL', tag: 'Q0.2', pt: 1, pv: 1 },
      },
      {
        comment: { he: 'צהוב דולק לאחר T1 ועד T2', en: 'Yellow on from T1 until T2' },
        cols: [NO('T1'), NC('T2'), E, E],
        branches: [],
        out: { type: 'COIL', tag: 'Q0.1', pt: 1, pv: 1 },
      },
    ],
  },
  {
    id: 'conveyor-counter',
    name: {
      he: '4. מונה חלקים על מסוע (CTU + איפוס אצווה)',
      en: '4. Conveyor part counter (CTU + batch reset)',
    },
    theory: {
      he: 'המסוע Q0.0 מוביל ארגזים מול חיישן עין I0.0. המונה CTU C0 סופר עד 5 יחידות, עוצר את המסוע ומדליק מנורת סיום אצווה Q0.1 עד ללחיצת איפוס I0.1.',
      en: 'Conveyor Q0.0 carries boxes past photo-eye I0.0. Counter CTU C0 counts up to 5, stops the conveyor and lights batch-done lamp Q0.1 until reset I0.1 is pressed.',
    },
    plantMode: 'conveyor',
    labels: {
      'I0.0': { he: 'חיישן ארגז', en: 'Box sensor' },
      'I0.1': { he: 'איפוס מונה', en: 'Counter reset' },
      'I0.2': { he: 'הפעל מסוע', en: 'Run conveyor' },
      'Q0.0': { he: 'מנוע מסוע', en: 'Conveyor motor' },
      'Q0.1': { he: 'אצווה הושלמה', en: 'Batch done' },
    },
    rungs: [
      {
        comment: {
          he: 'הפעלת מסוע כל עוד האצווה לא הושלמה (C0=0)',
          en: 'Run the conveyor while the batch is not done (C0=0)',
        },
        cols: [NO('I0.2'), NC('C0'), E, E],
        branches: [],
        out: { type: 'COIL', tag: 'Q0.0', pt: 1, pv: 5 },
      },
      {
        comment: { he: 'ספירת חלקים בעליית חיישן I0.0 (PV=5)', en: 'Count parts on sensor I0.0 rising (PV=5)' },
        cols: [NO('I0.0'), E, E, E],
        branches: [],
        out: { type: 'CTU', tag: 'C0', pt: 1, pv: 5 },
      },
      {
        comment: { he: 'איפוס מונה C0 בלחיצה על I0.1', en: 'Reset counter C0 when I0.1 is pressed' },
        cols: [NO('I0.1'), E, E, E],
        branches: [],
        out: { type: 'RESET', tag: 'C0', pt: 1, pv: 5 },
      },
      {
        comment: { he: 'נורת חיווי אצווה הושלמה', en: 'Batch done indicator lamp' },
        cols: [NO('C0'), E, E, E],
        branches: [],
        out: { type: 'COIL', tag: 'Q0.1', pt: 1, pv: 5 },
      },
    ],
  },
  {
    id: 'star-delta',
    name: {
      he: '5. מתנע כוכב-משולש למנוע תלת-פאזי (Star-Delta)',
      en: '5. Star-delta starter for a three-phase motor',
    },
    theory: {
      he: 'התנעה בלחצן I0.0 מפעילה מגען ראשי KM1 (Q0.0) ומגען כוכב Y (Q0.1). לאחר 3 שניות (TON T0) כוכב מתנתק ומתחבר משולש Δ (Q0.2) עם נעילה הדדית בטיחותית!',
      en: 'Start button I0.0 pulls in main contactor KM1 (Q0.0) and star contactor Y (Q0.1). After 3 seconds (TON T0) star drops out and delta Δ (Q0.2) pulls in, with a safety interlock between them.',
    },
    plantMode: 'stardelta',
    labels: {
      'I0.0': { he: 'Start', en: 'Start' },
      'I0.1': { he: 'Stop', en: 'Stop' },
      'Q0.0': { he: 'KM1 ראשי', en: 'KM1 main' },
      'Q0.1': { he: 'KM2 כוכב (Y)', en: 'KM2 star (Y)' },
      'Q0.2': { he: 'KM3 משולש (Δ)', en: 'KM3 delta (Δ)' },
    },
    rungs: [
      {
        comment: { he: 'מגען ראשי KM1 עם החזקה עצמית', en: 'Main contactor KM1 with seal-in' },
        cols: [NO('I0.0'), NC('I0.1'), E, E],
        branches: sealIn('Q0.0'),
        out: { type: 'COIL', tag: 'Q0.0', pt: 3, pv: 1 },
      },
      {
        comment: { he: 'טיימר מעבר כוכב ← משולש (3 שניות)', en: 'Star → delta changeover timer (3 seconds)' },
        cols: [NO('Q0.0'), E, E, E],
        branches: [],
        out: { type: 'TON', tag: 'T0', pt: 3.0, pv: 1 },
      },
      {
        comment: {
          he: 'מגען כוכב KM2 (עם נעילה הדדית NC על KM3)',
          en: 'Star contactor KM2 (NC interlock on KM3)',
        },
        cols: [NO('Q0.0'), NC('T0'), NC('Q0.2'), E],
        branches: [],
        out: { type: 'COIL', tag: 'Q0.1', pt: 1, pv: 1 },
      },
      {
        comment: {
          he: 'מגען משולש KM3 (עם נעילה הדדית NC על KM2)',
          en: 'Delta contactor KM3 (NC interlock on KM2)',
        },
        cols: [NO('Q0.0'), NO('T0'), NC('Q0.1'), E],
        branches: [],
        out: { type: 'COIL', tag: 'Q0.2', pt: 1, pv: 1 },
      },
    ],
  },
]

/** A fresh, independent program from a preset, with comments in the given language. */
export function presetProgram(preset: Preset, lang: Lang): Program {
  return {
    rungs: preset.rungs.map((r, i) => ({
      id: `r${i + 1}`,
      comment: r.comment[lang],
      cols: r.cols.map((c) => ({ ...c })),
      branches: r.branches.map((b) => ({ ...b, cells: b.cells.map((c) => ({ ...c })) })),
      out: { ...r.out },
    })),
  }
}

/** Address labels in the given language. */
export function presetLabels(preset: Preset, lang: Lang): Partial<Record<Tag, string>> {
  const out: Partial<Record<Tag, string>> = {}
  for (const [tag, text] of Object.entries(preset.labels) as [Tag, LocalizedText][]) out[tag] = text[lang]
  return out
}
