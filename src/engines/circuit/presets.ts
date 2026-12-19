import { makePart, type Part, type PartInit, type PartType } from './parts.ts'

export interface PartSpec extends PartInit {
  type: PartType
}

export interface LocalizedText {
  he: string
  en: string
}

export interface CircuitPreset {
  id: string
  lab: 'analog' | 'digital'
  name: LocalizedText
  /** Learning explanation shown when the preset is loaded. */
  theory: LocalizedText
  parts: readonly PartSpec[]
}

/** Fresh, independent parts for a preset, with stable ids `<preset id>-<index>`. */
export function buildPresetParts(preset: CircuitPreset): Part[] {
  return preset.parts.map((spec, i) => makePart(spec.type, { ...spec, id: `${preset.id}-${i}` }))
}

export const ANALOG_PRESETS: readonly CircuitPreset[] = [
  {
    id: 'ohm',
    lab: 'analog',
    name: { he: 'חוק אוהם בסיסי (V = I·R)', en: "Basic Ohm's law (V = I·R)" },
    theory: {
      he: 'מעגל טורי פשוט: מקור 10V מזין נגד של 1kΩ. ניתן לשנות התנגדות ולראות את זרם הלולאה I = V/R = 10mA.',
      en: 'A simple series loop: a 10V source feeds a 1kΩ resistor. Change the resistance and watch the loop current I = V/R = 10mA.',
    },
    parts: [
      { type: 'vsource', x1: -120, y1: -60, x2: -120, y2: 60, voltage: 10 },
      { type: 'wire', x1: -120, y1: -60, x2: 120, y2: -60 },
      { type: 'resistor', x1: 120, y1: -60, x2: 120, y2: 60, resistance: 1000 },
      { type: 'wire', x1: 120, y1: 60, x2: -120, y2: 60 },
      { type: 'ground', x1: -120, y1: 60 },
    ],
  },
  {
    id: 'parallel',
    lab: 'analog',
    name: { he: 'מעגל מקבילי (שני נגדים)', en: 'Parallel circuit (two resistors)' },
    theory: {
      he: 'שני נגדים מקביליים של 1kΩ ו-2kΩ מחוברים למקור 12V. המתח זהה על שניהם והזרמים מתחלקים (12mA ו-6mA).',
      en: 'Two parallel resistors, 1kΩ and 2kΩ, on a 12V source. Both see the same voltage and the current splits (12mA and 6mA).',
    },
    parts: [
      { type: 'vsource', x1: -160, y1: -60, x2: -160, y2: 60, voltage: 12 },
      { type: 'wire', x1: -160, y1: -60, x2: 160, y2: -60 },
      { type: 'resistor', x1: 0, y1: -60, x2: 0, y2: 60, resistance: 1000 },
      { type: 'resistor', x1: 160, y1: -60, x2: 160, y2: 60, resistance: 2000 },
      { type: 'wire', x1: -160, y1: 60, x2: 160, y2: 60 },
      { type: 'ground', x1: -160, y1: 60 },
    ],
  },
  {
    id: 'divider',
    lab: 'analog',
    name: { he: 'מחלק מתח (Voltage Divider)', en: 'Voltage divider' },
    theory: {
      he: 'שני נגדים טוריים של 1kΩ מחלקים את מקור ה-10V בדיוק לחצי (5V בצומת האמצעי).',
      en: 'Two 1kΩ resistors in series split the 10V source exactly in half (5V at the middle node).',
    },
    parts: [
      { type: 'vsource', x1: -120, y1: -100, x2: -120, y2: 100, voltage: 10 },
      { type: 'wire', x1: -120, y1: -100, x2: 120, y2: -100 },
      { type: 'resistor', x1: 120, y1: -100, x2: 120, y2: 0, resistance: 1000 },
      { type: 'resistor', x1: 120, y1: 0, x2: 120, y2: 100, resistance: 1000 },
      { type: 'wire', x1: 120, y1: 100, x2: -120, y2: 100 },
      { type: 'ground', x1: -120, y1: 100 },
    ],
  },
  {
    id: 'wheatstone',
    lab: 'analog',
    name: { he: 'גשר ויטסטון (Wheatstone Bridge)', en: 'Wheatstone bridge' },
    theory: {
      he: 'כאשר R1/R2 = R3/R4 הגשר מאוזן ואין זרם בנגד הגישור האמצעי. שנה אחד הנגדים וראה את חץ הזרם נדלק!',
      en: 'When R1/R2 = R3/R4 the bridge is balanced and no current flows in the middle resistor. Change one resistor and watch the current arrow light up!',
    },
    parts: [
      { type: 'vsource', x1: -220, y1: -80, x2: -220, y2: 80, voltage: 10 },
      { type: 'wire', x1: -220, y1: -80, x2: 40, y2: -80 },
      { type: 'wire', x1: -220, y1: 80, x2: 40, y2: 80 },
      { type: 'resistor', x1: 40, y1: -80, x2: -40, y2: 0, resistance: 1000 },
      { type: 'resistor', x1: -40, y1: 0, x2: 40, y2: 80, resistance: 1000 },
      { type: 'resistor', x1: 40, y1: -80, x2: 120, y2: 0, resistance: 1000 },
      { type: 'resistor', x1: 120, y1: 0, x2: 40, y2: 80, resistance: 1200 },
      { type: 'resistor', x1: -40, y1: 0, x2: 120, y2: 0, resistance: 500 },
      { type: 'ground', x1: -220, y1: 80 },
    ],
  },
  {
    id: 'rc',
    lab: 'analog',
    name: { he: 'טעינה/פריקה של קבל RC (SPDT)', en: 'RC charge / discharge (SPDT)' },
    theory: {
      he: 'לחץ על מפסק ה-SPDT למעבר בין טעינת הקבל ל-10V לבין פריקתו לאדמה וצפה בעקומה באוסצילוסקופ.',
      en: 'Click the SPDT switch to toggle between charging the capacitor to 10V and discharging it to ground, and watch the curve on the oscilloscope.',
    },
    parts: [
      { type: 'vsource', x1: -180, y1: -60, x2: -180, y2: 60, voltage: 10 },
      { type: 'wire', x1: -180, y1: -60, x2: -100, y2: -60 },
      { type: 'wire', x1: -100, y1: -60, x2: -100, y2: -20 },
      { type: 'wire', x1: -100, y1: -20, x2: -80, y2: -20 },
      { type: 'spdt', x: -40, y: 0, rot: 180, switchPos: 1 },
      { type: 'wire', x1: -80, y1: 20, x2: -100, y2: 20 },
      { type: 'wire', x1: -100, y1: 20, x2: -100, y2: 60 },
      { type: 'resistor', x1: 0, y1: 0, x2: 120, y2: 0, resistance: 1000 },
      { type: 'capacitor', x1: 120, y1: 0, x2: 120, y2: 60, capacitance: 470e-6 },
      { type: 'wire', x1: 120, y1: 60, x2: -180, y2: 60 },
      { type: 'ground', x1: -180, y1: 60 },
    ],
  },
  {
    id: 'rl',
    lab: 'analog',
    name: { he: 'מעגל RL טורי (תגובת סליל)', en: 'Series RL circuit (inductor response)' },
    theory: {
      he: 'מעגל טורי עם נגד 10Ω וסליל 50mH המחוברים למקור 10V דרך מפסק. פתח וסגור את המפסק וצפה בתגובת הזרם באוסצילוסקופ!',
      en: 'A 10Ω resistor and a 50mH inductor in series on a 10V source through a switch. Open and close the switch and watch the current response on the oscilloscope!',
    },
    parts: [
      { type: 'vsource', x1: -140, y1: -60, x2: -140, y2: 60, voltage: 10 },
      { type: 'switch', x1: -140, y1: -60, x2: -40, y2: -60, closed: true },
      { type: 'resistor', x1: -40, y1: -60, x2: 60, y2: -60, resistance: 10 },
      { type: 'inductor', x1: 60, y1: -60, x2: 140, y2: -60, inductance: 50e-3 },
      { type: 'wire', x1: 140, y1: -60, x2: 140, y2: 60 },
      { type: 'wire', x1: 140, y1: 60, x2: -140, y2: 60 },
      { type: 'ground', x1: -140, y1: 60 },
    ],
  },
  {
    id: 'rlc',
    lab: 'analog',
    name: { he: 'מעגל תהודה RLC טורי', en: 'Series RLC resonance' },
    theory: {
      he: 'מקור AC מזין מעגל RLC. ניתן לכוון תדר ל-f0 ≈ 71Hz למקסימום זרם!',
      en: 'An AC source drives a series RLC circuit. Tune the frequency to f0 ≈ 71Hz for maximum current!',
    },
    parts: [
      { type: 'acsource', x1: -180, y1: -60, x2: -180, y2: 60, amplitude: 8, frequency: 70 },
      { type: 'resistor', x1: -180, y1: -60, x2: -40, y2: -60, resistance: 50 },
      { type: 'inductor', x1: -40, y1: -60, x2: 120, y2: -60, inductance: 100e-3 },
      { type: 'capacitor', x1: 120, y1: -60, x2: 120, y2: 60, capacitance: 50e-6 },
      { type: 'wire', x1: 120, y1: 60, x2: -180, y2: 60 },
      { type: 'ground', x1: -180, y1: 60 },
    ],
  },
  {
    id: 'half-wave',
    lab: 'analog',
    name: { he: 'מיישר חצי-גל עם דיודה', en: 'Half-wave diode rectifier' },
    theory: {
      he: 'הדיודה מעבירה רק את חצי הגל החיובי של מתח ה-AC אל נגד העומס.',
      en: 'The diode passes only the positive half of the AC voltage to the load resistor.',
    },
    parts: [
      { type: 'acsource', x1: -140, y1: -60, x2: -140, y2: 60, amplitude: 10, frequency: 5 },
      { type: 'diode', x1: -140, y1: -60, x2: 100, y2: -60 },
      { type: 'resistor', x1: 100, y1: -60, x2: 100, y2: 60, resistance: 1000 },
      { type: 'wire', x1: 100, y1: 60, x2: -140, y2: 60 },
      { type: 'ground', x1: -140, y1: 60 },
    ],
  },
  {
    id: 'bridge',
    lab: 'analog',
    name: { he: 'מיישר גשר מלא + קבל סינון', en: 'Full-bridge rectifier + filter capacitor' },
    theory: {
      he: 'גשר דיודות מלא בצורת יהלום נקייה ללא הצלבות: מקור AC במרכז וארבע דיודות מיישרות את שני חצאי הגל אל קבל הסינון והנגד.',
      en: 'A full diode bridge drawn as a clean diamond with no crossings: the AC source in the middle and four diodes rectify both halves of the wave into the filter capacitor and the load.',
    },
    parts: [
      { type: 'acsource', x1: -100, y1: 0, x2: 100, y2: 0, amplitude: 10, frequency: 4 },
      { type: 'diode', x1: -100, y1: 0, x2: 0, y2: -100 },
      { type: 'diode', x1: 100, y1: 0, x2: 0, y2: -100 },
      { type: 'diode', x1: 0, y1: 100, x2: -100, y2: 0 },
      { type: 'diode', x1: 0, y1: 100, x2: 100, y2: 0 },
      { type: 'wire', x1: 0, y1: -100, x2: 220, y2: -100 },
      { type: 'capacitor', x1: 160, y1: -100, x2: 160, y2: 100, capacitance: 470e-6 },
      { type: 'resistor', x1: 220, y1: -100, x2: 220, y2: 100, resistance: 1000 },
      { type: 'wire', x1: 220, y1: 100, x2: 0, y2: 100 },
      { type: 'ground', x1: 0, y1: 100 },
    ],
  },
  {
    id: 'zener',
    lab: 'analog',
    name: { he: 'מייצב מתח דיודת זנר 5.1V', en: '5.1V Zener regulator' },
    theory: {
      he: 'דיודת זנר מחוברת הפוך ושומרת על מתח קבוע של ~5.1V במקביל לעומס מתוך מקור 12V.',
      en: 'A reverse-connected Zener diode holds a steady ~5.1V across the load from a 12V source.',
    },
    parts: [
      { type: 'vsource', x1: -160, y1: -60, x2: -160, y2: 60, voltage: 12 },
      { type: 'resistor', x1: -160, y1: -60, x2: 0, y2: -60, resistance: 330 },
      { type: 'zener', x1: 0, y1: 60, x2: 0, y2: -60, vz: 5.1 },
      { type: 'wire', x1: 0, y1: -60, x2: 120, y2: -60 },
      { type: 'resistor', x1: 120, y1: -60, x2: 120, y2: 60, resistance: 1000 },
      { type: 'wire', x1: 120, y1: 60, x2: -160, y2: 60 },
      { type: 'ground', x1: -160, y1: 60 },
    ],
  },
  {
    id: 'npn-switch',
    lab: 'analog',
    name: { he: 'מתג טרנזיסטור NPN + LED', en: 'NPN transistor switch + LED' },
    theory: {
      he: 'זרם בסיס זעיר דרך המפסק והנגד 10kΩ מביא את טרנזיסטור ה-NPN לרוויה ומדליק את נורת ה-LED!',
      en: 'A tiny base current through the switch and the 10kΩ resistor drives the NPN transistor into saturation and lights the LED!',
    },
    parts: [
      { type: 'vsource', x1: -180, y1: -100, x2: -180, y2: 100, voltage: 9 },
      { type: 'wire', x1: -180, y1: -100, x2: -100, y2: -100 },
      { type: 'wire', x1: -180, y1: -100, x2: -180, y2: -140 },
      { type: 'wire', x1: -180, y1: -140, x2: 100, y2: -140 },
      { type: 'switch', x1: -100, y1: -100, x2: -100, y2: 0, closed: true },
      { type: 'resistor', x1: -100, y1: 0, x2: 40, y2: 0, resistance: 10000 },
      { type: 'resistor', x1: 100, y1: -140, x2: 100, y2: -100, resistance: 330 },
      { type: 'led', x1: 100, y1: -100, x2: 100, y2: -40, ledColor: 'green' },
      { type: 'npn', x: 80, y: 0, rot: 0, beta: 100 },
      { type: 'wire', x1: 100, y1: 40, x2: 100, y2: 100 },
      { type: 'wire', x1: 100, y1: 100, x2: -180, y2: 100 },
      { type: 'ground', x1: -180, y1: 100 },
    ],
  },
  {
    id: 'inverting-opamp',
    lab: 'analog',
    name: { he: 'מגבר שרת הופך (Av = −10)', en: 'Inverting op-amp (Av = −10)' },
    theory: {
      he: 'הגבר מתח הופך: Vout = -(Rf / Rin) * Vin = -10 * Vin. מקור 0.5V מפיק -5V במוצא!',
      en: 'Inverting voltage gain: Vout = -(Rf / Rin) * Vin = -10 * Vin. A 0.5V source gives -5V at the output!',
    },
    parts: [
      { type: 'vsource', x1: -220, y1: 20, x2: -220, y2: 100, voltage: 0.5 },
      { type: 'resistor', x1: -220, y1: 20, x2: -100, y2: 20, resistance: 1000 },
      { type: 'wire', x1: -100, y1: 20, x2: -60, y2: 20 },
      { type: 'opamp', x: -20, y: 0, rot: 0, vrail: 12 },
      { type: 'wire', x1: -60, y1: -20, x2: -80, y2: -20 },
      { type: 'ground', x1: -80, y1: -20 },
      { type: 'wire', x1: -100, y1: 20, x2: -100, y2: -80 },
      { type: 'resistor', x1: -100, y1: -80, x2: 60, y2: -80, resistance: 10000 },
      { type: 'wire', x1: 60, y1: -80, x2: 60, y2: 0 },
      { type: 'wire', x1: 20, y1: 0, x2: 140, y2: 0 },
      { type: 'resistor', x1: 140, y1: 0, x2: 140, y2: 100, resistance: 5000 },
      { type: 'wire', x1: -220, y1: 100, x2: 140, y2: 100 },
      { type: 'ground', x1: -220, y1: 100 },
    ],
  },
]

export const DIGITAL_PRESETS: readonly CircuitPreset[] = [
  {
    id: 'gates',
    lab: 'digital',
    name: { he: 'מעבדת שערים לוגיים (AND / XOR)', en: 'Logic gate lab (AND / XOR)' },
    theory: {
      he: 'לחץ על מתגי הכניסה [0]/[1] כדי להחליף מצב ולצפות בפעימות זרימת האות ובשינוי נוריות המוצא!',
      en: 'Click the [0]/[1] input switches to toggle them and watch the signal pulses and the output lamps change!',
    },
    parts: [
      { type: 'logic_in', x: -200, y: -80, logicState: true, label: 'A' },
      { type: 'logic_in', x: -200, y: 80, logicState: false, label: 'B' },
      { type: 'wire', x1: -160, y1: -80, x2: -80, y2: -80 },
      { type: 'wire', x1: -160, y1: 80, x2: -80, y2: 80 },
      { type: 'wire', x1: -120, y1: -80, x2: -120, y2: 40 },
      { type: 'wire', x1: -100, y1: 80, x2: -100, y2: -40 },
      { type: 'wire', x1: -80, y1: -80, x2: -60, y2: -80 },
      { type: 'wire', x1: -100, y1: -40, x2: -60, y2: -40 },
      { type: 'and', x: 0, y: -60 },
      { type: 'wire', x1: 60, y1: -60, x2: 120, y2: -60 },
      { type: 'logic_probe', x: 160, y: -60, label: 'AND' },
      { type: 'wire', x1: -120, y1: 40, x2: -60, y2: 40 },
      { type: 'wire', x1: -80, y1: 80, x2: -60, y2: 80 },
      { type: 'xor', x: 0, y: 60 },
      { type: 'wire', x1: 60, y1: 60, x2: 120, y2: 60 },
      { type: 'logic_probe', x: 160, y: 60, label: 'XOR' },
    ],
  },
  {
    id: 'half-adder',
    lab: 'digital',
    name: { he: 'חצי מסכם בינארי (Half-Adder)', en: 'Binary half adder' },
    theory: {
      he: 'סכום S = A ⊕ B ונשא C = A · B. נסה ללחוץ על טבלת אמת לאימות מיידי!',
      en: 'Sum S = A ⊕ B and carry C = A · B. Try the truth table button to check it instantly!',
    },
    parts: [
      { type: 'logic_in', x: -200, y: -60, logicState: true, label: 'A' },
      { type: 'logic_in', x: -200, y: 60, logicState: true, label: 'B' },
      { type: 'wire', x1: -160, y1: -60, x2: -60, y2: -60 },
      { type: 'wire', x1: -120, y1: -60, x2: -120, y2: 20 },
      { type: 'wire', x1: -120, y1: 20, x2: -60, y2: 20 },
      { type: 'wire', x1: -160, y1: 60, x2: -60, y2: 60 },
      { type: 'wire', x1: -100, y1: 60, x2: -100, y2: -20 },
      { type: 'wire', x1: -100, y1: -20, x2: -60, y2: -20 },
      { type: 'xor', x: 0, y: -40 },
      { type: 'and', x: 0, y: 40 },
      { type: 'wire', x1: 60, y1: -40, x2: 120, y2: -40 },
      { type: 'logic_probe', x: 160, y: -40, label: 'SUM' },
      { type: 'wire', x1: 60, y1: 40, x2: 120, y2: 40 },
      { type: 'logic_probe', x: 160, y: 40, label: 'CARRY' },
    ],
  },
  {
    id: 'sr-latch',
    lab: 'digital',
    name: { he: 'נועל SR (SR Latch)', en: 'SR latch' },
    theory: {
      he: 'S=1 מקבע Q=1, R=1 מאפס Q=0, ו-S=R=0 שומר על המצב הקודם (זיכרון ביט אחד!).',
      en: 'S=1 sets Q=1, R=1 resets Q=0, and S=R=0 keeps the previous state (one bit of memory!).',
    },
    parts: [
      { type: 'logic_in', x: -160, y: -20, logicState: false, label: 'S' },
      { type: 'logic_in', x: -160, y: 20, logicState: false, label: 'R' },
      { type: 'wire', x1: -120, y1: -20, x2: -60, y2: -20 },
      { type: 'wire', x1: -120, y1: 20, x2: -60, y2: 20 },
      { type: 'srlatch', x: 0, y: 0 },
      { type: 'wire', x1: 60, y1: -20, x2: 120, y2: -20 },
      { type: 'wire', x1: 60, y1: 20, x2: 120, y2: 20 },
      { type: 'logic_probe', x: 160, y: -20, label: 'Q' },
      { type: 'logic_probe', x: 160, y: 20, label: 'Q̄' },
    ],
  },
  {
    id: 'freq-divider',
    lab: 'digital',
    name: { he: 'מחלק תדר עם דלגלג D', en: 'Frequency divider with a D flip-flop' },
    theory: {
      he: 'חיבור Q̄ לכניסה D גורם לדלגלג להפוך מצב בכל עליית שעון — מחלק את תדר השעון פי 2!',
      en: 'Feeding Q̄ back into D makes the flip-flop toggle on every rising clock edge, dividing the clock frequency by 2!',
    },
    parts: [
      { type: 'clock', x: -160, y: 20, frequency: 1.5, label: 'CLK' },
      { type: 'wire', x1: -120, y1: 20, x2: -60, y2: 20 },
      { type: 'dff', x: 0, y: 0 },
      { type: 'wire', x1: 60, y1: 20, x2: 80, y2: 20 },
      { type: 'wire', x1: 80, y1: 20, x2: 80, y2: 80 },
      { type: 'wire', x1: 80, y1: 80, x2: -80, y2: 80 },
      { type: 'wire', x1: -80, y1: 80, x2: -80, y2: -20 },
      { type: 'wire', x1: -80, y1: -20, x2: -60, y2: -20 },
      { type: 'wire', x1: 60, y1: -20, x2: 120, y2: -20 },
      { type: 'logic_probe', x: 160, y: -20, label: 'Q (f/2)' },
    ],
  },
  {
    id: 'mux',
    lab: 'digital',
    name: { he: 'מרבב 2:1 (MUX)', en: '2:1 multiplexer' },
    theory: {
      he: 'בורר SEL=0 מעביר את D0 למוצא Y; SEL=1 מעביר את D1 למוצא Y.',
      en: 'SEL=0 passes D0 to the output Y; SEL=1 passes D1 to Y.',
    },
    parts: [
      { type: 'logic_in', x: -160, y: -20, logicState: true, label: 'D0' },
      { type: 'logic_in', x: -160, y: 20, logicState: false, label: 'D1' },
      { type: 'logic_in', x: -100, y: 60, logicState: false, label: 'SEL' },
      { type: 'wire', x1: -120, y1: -20, x2: -60, y2: -20 },
      { type: 'wire', x1: -120, y1: 20, x2: -60, y2: 20 },
      { type: 'wire', x1: -60, y1: 60, x2: 0, y2: 60 },
      { type: 'mux2', x: 0, y: 0 },
      { type: 'wire', x1: 60, y1: 0, x2: 120, y2: 0 },
      { type: 'logic_probe', x: 160, y: 0, label: 'Y' },
    ],
  },
  {
    id: 'seven-seg',
    lab: 'digital',
    name: { he: 'תצוגת 7 מקטעים BCD (4-bit)', en: 'BCD 7-segment display (4-bit)' },
    theory: {
      he: 'הקלק על ארבע כניסות הסיביות (1,2,4,8) לצפייה במספרים 0 עד F בתצוגת 7 מקטעים!',
      en: 'Click the four bit inputs (1, 2, 4, 8) to show the digits 0 to F on the 7-segment display!',
    },
    parts: [
      { type: 'logic_in', x: -160, y: -40, logicState: true, label: '1' },
      { type: 'logic_in', x: -160, y: -20, logicState: false, label: '2' },
      { type: 'logic_in', x: -160, y: 0, logicState: true, label: '4' },
      { type: 'logic_in', x: -160, y: 20, logicState: false, label: '8' },
      { type: 'wire', x1: -120, y1: -40, x2: -60, y2: -40 },
      { type: 'wire', x1: -120, y1: -20, x2: -60, y2: -20 },
      { type: 'wire', x1: -120, y1: 0, x2: -60, y2: 0 },
      { type: 'wire', x1: -120, y1: 20, x2: -60, y2: 20 },
      { type: 'bcd7seg', x: 0, y: 0 },
    ],
  },
  {
    id: 'nand-inverter',
    lab: 'digital',
    name: { he: 'מהפך ומעגל NAND אוניברסלי', en: 'NAND as an inverter (universal gate)' },
    theory: {
      he: 'חבר שני קווי כניסה יחד לשער NAND לקבלת שער NOT (הוכחה לכך ש-NAND אוניברסלי).',
      en: 'Tie both inputs of a NAND gate together to get a NOT gate (showing that NAND is universal).',
    },
    parts: [
      { type: 'logic_in', x: -180, y: 0, logicState: true, label: 'A' },
      { type: 'wire', x1: -140, y1: 0, x2: -100, y2: 0 },
      { type: 'wire', x1: -100, y1: -20, x2: -100, y2: 20 },
      { type: 'wire', x1: -100, y1: -20, x2: -60, y2: -20 },
      { type: 'wire', x1: -100, y1: 20, x2: -60, y2: 20 },
      { type: 'nand', x: 0, y: 0 },
      { type: 'wire', x1: 60, y1: 0, x2: 120, y2: 0 },
      { type: 'logic_probe', x: 160, y: 0, label: 'NOT A' },
    ],
  },
  {
    id: 'ne555-astable',
    lab: 'digital',
    name: { he: 'מהבהב א-יציב NE555', en: 'NE555 astable blinker' },
    theory: {
      he: 'טיימר NE555 במצב א-יציב: הקבל נטען בין 1/3 ל-2/3 מ-VCC ויוצר גל מרובע שמהבהב על נורית המוצא!',
      en: 'An NE555 timer in astable mode: the capacitor charges and discharges between 1/3 and 2/3 of VCC, making a square wave that blinks the output lamp!',
    },
    parts: [
      { type: 'vsource', x1: -180, y1: -100, x2: -180, y2: 140, voltage: 5 },
      { type: 'ground', x1: -180, y1: 140 },
      { type: 'timer555', x: 0, y: 0 },
      { type: 'wire', x1: -180, y1: -100, x2: 120, y2: -100 },
      { type: 'wire', x1: -60, y1: -40, x2: -60, y2: -100 },
      { type: 'wire', x1: 60, y1: -40, x2: 60, y2: -100 },
      { type: 'resistor', x1: 120, y1: -100, x2: 120, y2: -20, resistance: 1000 },
      { type: 'wire', x1: 120, y1: -20, x2: 60, y2: -20 },
      { type: 'resistor', x1: 120, y1: -20, x2: 120, y2: 80, resistance: 10000 },
      { type: 'wire', x1: 120, y1: 80, x2: -100, y2: 80 },
      { type: 'wire', x1: -100, y1: 80, x2: -100, y2: -20 },
      { type: 'wire', x1: -100, y1: -20, x2: -60, y2: -20 },
      { type: 'wire', x1: -100, y1: 20, x2: -60, y2: 20 },
      { type: 'capacitor', x1: -100, y1: 80, x2: -100, y2: 140, capacitance: 47e-6 },
      { type: 'wire', x1: -180, y1: 140, x2: -60, y2: 140 },
      { type: 'wire', x1: -60, y1: 40, x2: -60, y2: 140 },
      { type: 'wire', x1: 60, y1: 0, x2: 160, y2: 0 },
      { type: 'logic_probe', x: 200, y: 0, label: 'OUT' },
    ],
  },
]
