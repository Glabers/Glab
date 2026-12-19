import { createBlock } from './blocks.ts'
import type { ControlBlock, ControlConnection, ControlDiagram } from './types.ts'

export interface PresetLayout {
  x: number
  y: number
  flip?: boolean
}

export interface ControlPreset {
  id: string
  title: { he: string; en: string }
  theory: { he: string; en: string }
  diagram: ControlDiagram
  /** Block positions from the original prototype (canvas units); the UI may ignore them. */
  layout: Record<string, PresetLayout>
}

type Wire = [from: string, to: string, toPort?: number]

function diagram(blocks: ControlBlock[], wires: Wire[]): ControlDiagram {
  const connections: ControlConnection[] = wires.map(([from, to, toPort = 0], i) => ({
    id: `cn${i + 1}`,
    fromBlockId: from,
    toBlockId: to,
    toPort,
  }))
  return { blocks, connections }
}

export const CONTROL_PRESETS: readonly ControlPreset[] = [
  {
    id: 'p-first-order',
    title: { he: '1. בקר P + מערכת מסדר ראשון', en: '1. P controller + first-order plant' },
    theory: {
      he: 'חוג משוב שלילי יחידתי עם בקר הגבר K=3. ניתן לראות שגיאת מצב מתמיד e_ss = 1/(1+K) = 0.25!',
      en: 'Unity negative feedback with a gain controller K=3. Note the steady-state error e_ss = 1/(1+K) = 0.25!',
    },
    diagram: diagram(
      [
        createBlock('step', 'r'),
        createBlock('sum', 's', { signs: [1, -1] }),
        createBlock('gain', 'g', { k: 3 }),
        createBlock('firstorder', 'p', { k: 1, tau: 1.0 }),
        createBlock('scope', 'y'),
      ],
      [['r', 's', 0], ['s', 'g'], ['g', 'p'], ['p', 'y'], ['p', 's', 1]],
    ),
    layout: { r: { x: -240, y: -20 }, s: { x: -120, y: -20 }, g: { x: -20, y: -20 }, p: { x: 100, y: -20 }, y: { x: 240, y: -20 } },
  },
  {
    id: 'pid-second-order',
    title: { he: '2. מערכת מסדר שני + בקר PID', en: '2. Second-order plant + PID controller' },
    theory: {
      he: 'השתמש בסליידרי ה-PID למטה כדי לכוון Kp, Ki, Kd בזמן אמת ולראות את שינוי תגובת המדרגה, מפת הקטבים ועקומת בודה!',
      en: 'Use the PID sliders below to tune Kp, Ki, Kd live and watch the step response, pole map and Bode plot change!',
    },
    diagram: diagram(
      [
        createBlock('step', 'r'),
        createBlock('sum', 's', { signs: [1, -1] }),
        createBlock('pid', 'c', { kp: 2.2, ki: 1.5, kd: 0.4 }),
        createBlock('secondorder', 'p', { k: 1, wn: 2.0, zeta: 0.3 }),
        createBlock('scope', 'y'),
      ],
      [['r', 's', 0], ['s', 'c'], ['c', 'p'], ['p', 'y'], ['p', 's', 1]],
    ),
    layout: { r: { x: -260, y: -20 }, s: { x: -140, y: -20 }, c: { x: -20, y: -20 }, p: { x: 120, y: -20 }, y: { x: 260, y: -20 } },
  },
  {
    id: 'sensor-feedback',
    title: { he: '3. משוב לא-אחדותי עם חיישן H(s)', en: '3. Non-unity feedback with sensor H(s)' },
    theory: {
      he: 'כולל חיישן משוב H(s) = 1.0 / (0.2s + 1) הפוך אופקית. נוסחת מייסון מחשבת אוטומטית את T(s) ו-L(s)!',
      en: 'Includes a feedback sensor H(s) = 1.0 / (0.2s + 1), flipped horizontally. Mason’s rule computes T(s) and L(s) automatically!',
    },
    diagram: diagram(
      [
        createBlock('step', 'r'),
        createBlock('sum', 's', { signs: [1, -1] }),
        createBlock('pid', 'c', { kp: 2.0, ki: 1.0, kd: 0.25 }),
        createBlock('firstorder', 'p', { k: 1.2, tau: 0.8 }),
        createBlock('sensor', 'h', { k: 1.0, tau: 0.2 }),
        createBlock('scope', 'y'),
      ],
      [['r', 's', 0], ['s', 'c'], ['c', 'p'], ['p', 'y'], ['p', 'h'], ['h', 's', 1]],
    ),
    layout: {
      r: { x: -260, y: -40 },
      s: { x: -140, y: -40 },
      c: { x: -20, y: -40 },
      p: { x: 120, y: -40 },
      h: { x: 0, y: 80, flip: true },
      y: { x: 260, y: -40 },
    },
  },
  {
    id: 'time-delay',
    title: { he: '4. מערכת עם השהיית זמן e⁻ᵀˢ', en: '4. System with time delay e⁻ᵀˢ' },
    theory: {
      he: 'השהיית תובלה של 0.4 שניות מקטינה את מרווח הפאזה ומעודדת תנודות — נסה להגדיל את Td ולעקוב אחר בודה!',
      en: 'A 0.4 s transport delay reduces the phase margin and encourages oscillation. Try increasing Td and watch the Bode plot!',
    },
    diagram: diagram(
      [
        createBlock('step', 'r'),
        createBlock('sum', 's', { signs: [1, -1] }),
        createBlock('pid', 'c', { kp: 1.4, ki: 0.9, kd: 0 }),
        createBlock('firstorder', 'p', { k: 1, tau: 0.7 }),
        createBlock('delay', 'd', { td: 0.4 }),
        createBlock('scope', 'y'),
      ],
      [['r', 's', 0], ['s', 'c'], ['c', 'p'], ['p', 'd'], ['d', 'y'], ['d', 's', 1]],
    ),
    layout: {
      r: { x: -280, y: -20 },
      s: { x: -180, y: -20 },
      c: { x: -60, y: -20 },
      p: { x: 60, y: -20 },
      d: { x: 180, y: -20 },
      y: { x: 300, y: -20 },
    },
  },
  {
    id: 'saturation-integrator',
    title: { he: '5. רוויית מפעיל + אינטגרטור', en: '5. Actuator saturation + integrator' },
    theory: {
      he: 'מערכת ריאליסטית שבה אות הבקרה מוגבל ל-[−1.5, +1.5] ע״י בלוק Saturation לפני תהליך אינטגרטיבי.',
      en: 'A realistic system where the control signal is limited to [−1.5, +1.5] by a saturation block before an integrating process.',
    },
    diagram: diagram(
      [
        createBlock('step', 'r'),
        createBlock('sum', 's', { signs: [1, -1] }),
        createBlock('gain', 'g', { k: 4.0 }),
        createBlock('sat', 'sat', { satMin: -1.5, satMax: 1.5 }),
        createBlock('integrator', 'i', { k: 1.2 }),
        createBlock('scope', 'y'),
      ],
      [['r', 's', 0], ['s', 'g'], ['g', 'sat'], ['sat', 'i'], ['i', 'y'], ['i', 's', 1]],
    ),
    layout: {
      r: { x: -280, y: -20 },
      s: { x: -160, y: -20 },
      g: { x: -60, y: -20 },
      sat: { x: 40, y: -20 },
      i: { x: 160, y: -20 },
      y: { x: 280, y: -20 },
    },
  },
]
