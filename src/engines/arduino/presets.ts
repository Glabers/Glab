import type { CircuitSpec } from './circuit'

export interface ArduinoPreset {
  id: string
  name: { he: string; en: string }
  theory: { he: string; en: string }
  circuit: CircuitSpec
  code: string
}

const GND_WIRE = '#1e293b'

// Layouts, wiring and sketches carried over from the prototype (reference/preview.html, section 14).
export const ARDUINO_PRESETS: readonly ArduinoPreset[] = [
  {
    id: 'blink',
    name: { he: '1. Blink — הבהוב לד (Pin 13)', en: '1. Blink — LED on pin 13' },
    theory: {
      he: 'מעגל ההיכרות הקלאסי: D13 מחובר לנגד 220Ω → אנודת LED → קתודת LED → פס מינוס במטריצה → GND בארדואינו. נסה לנתק חוט ולראות את הלד כבה!',
      en: 'The classic first circuit: D13 → 220 Ω resistor → LED anode → LED cathode → breadboard minus rail → Arduino GND. Disconnect a wire and watch the LED go out!',
    },
    circuit: {
      parts: [
        { id: 'ac_0', type: 'resistor', col: 7, row: 'c' },
        { id: 'ac_1', type: 'led_red', col: 10, row: 'd' },
      ],
      wires: [
        { id: 'aw_0', from: 'ard:GND1', to: 'bb:2:top-', color: GND_WIRE },
        { id: 'aw_1', from: 'ard:D13', to: 'bb:7:a', color: '#22c55e' },
        { id: 'aw_2', from: 'bb:11:a', to: 'bb:11:top-', color: GND_WIRE },
      ],
    },
    code: `// פרויקט 1: הבהוב לד אדום דרך נגד 220 אוהם
const int LED_PIN = 13;

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
  Serial.println("Blink Ready!");
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  Serial.println("LED ON");
  delay(600);

  digitalWrite(LED_PIN, LOW);
  Serial.println("LED OFF");
  delay(600);
}`,
  },
  {
    id: 'traffic-light',
    name: { he: '2. רמזור תלת-ממדי (Pins 11, 12, 13)', en: '2. Traffic light (pins 11, 12, 13)' },
    theory: {
      he: 'שלושה לדים (אדום, צהוב, ירוק) עם נגדי הגבלה 220Ω מחוברים לפס GND משותף ולפינים D13, D12, D11.',
      en: 'Three LEDs (red, yellow, green) with 220 Ω current-limiting resistors, on a shared GND rail and pins D13, D12, D11.',
    },
    circuit: {
      parts: [
        { id: 'ac_0', type: 'resistor', col: 3, row: 'c' },
        { id: 'ac_1', type: 'led_red', col: 6, row: 'd' },
        { id: 'ac_2', type: 'resistor', col: 9, row: 'c' },
        { id: 'ac_3', type: 'led_yellow', col: 12, row: 'd' },
        { id: 'ac_4', type: 'resistor', col: 15, row: 'c' },
        { id: 'ac_5', type: 'led_green', col: 18, row: 'd' },
      ],
      wires: [
        { id: 'aw_0', from: 'ard:GND1', to: 'bb:1:top-', color: GND_WIRE },
        { id: 'aw_1', from: 'ard:D13', to: 'bb:3:a', color: '#ef4444' },
        { id: 'aw_2', from: 'bb:7:a', to: 'bb:7:top-', color: GND_WIRE },
        { id: 'aw_3', from: 'ard:D12', to: 'bb:9:a', color: '#eab308' },
        { id: 'aw_4', from: 'bb:13:a', to: 'bb:13:top-', color: GND_WIRE },
        { id: 'aw_5', from: 'ard:D11', to: 'bb:15:a', color: '#22c55e' },
        { id: 'aw_6', from: 'bb:19:a', to: 'bb:19:top-', color: GND_WIRE },
      ],
    },
    code: `// פרויקט 2: רמזור תלת-ממדי
int RED = 13;
int YEL = 12;
int GRN = 11;

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(YEL, OUTPUT);
  pinMode(GRN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  Serial.println("STOP (RED)");
  digitalWrite(RED, HIGH);
  digitalWrite(YEL, LOW);
  digitalWrite(GRN, LOW);
  delay(1800);

  Serial.println("READY (RED+YELLOW)");
  digitalWrite(YEL, HIGH);
  delay(700);

  Serial.println("GO (GREEN)");
  digitalWrite(RED, LOW);
  digitalWrite(YEL, LOW);
  digitalWrite(GRN, HIGH);
  delay(1800);

  Serial.println("SLOW (YELLOW)");
  digitalWrite(GRN, LOW);
  digitalWrite(YEL, HIGH);
  delay(700);
}`,
  },
  {
    id: 'button-led',
    name: { he: '3. לחצן שולט בלד (INPUT_PULLUP)', en: '3. Button controls an LED (INPUT_PULLUP)' },
    theory: {
      he: 'לחצן המחובר בין D2 לפס GND עם INPUT_PULLUP. לחץ על הלחצן במטריצה או דרך כפתור השליטה משמאל!',
      en: 'A push button between D2 and the GND rail, read with INPUT_PULLUP. Press it on the breadboard or with the live control!',
    },
    circuit: {
      parts: [
        { id: 'ac_0', type: 'button', col: 5, row: 'e' },
        { id: 'ac_1', type: 'resistor', col: 11, row: 'c' },
        { id: 'ac_2', type: 'led_blue', col: 14, row: 'd' },
      ],
      wires: [
        { id: 'aw_0', from: 'ard:GND1', to: 'bb:2:top-', color: GND_WIRE },
        { id: 'aw_1', from: 'ard:D2', to: 'bb:5:a', color: '#38bdf8' },
        { id: 'aw_2', from: 'bb:5:j', to: 'bb:5:top-', color: GND_WIRE },
        { id: 'aw_3', from: 'ard:D9', to: 'bb:11:a', color: '#a855f7' },
        { id: 'aw_4', from: 'bb:15:a', to: 'bb:15:top-', color: GND_WIRE },
      ],
    },
    code: `// פרויקט 3: לחצן מפעיל לד כחול
const int BTN = 2;
const int LED = 9;

void setup() {
  pinMode(BTN, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  if (digitalRead(BTN) == LOW) {
    digitalWrite(LED, HIGH);
  } else {
    digitalWrite(LED, LOW);
  }
  delay(30);
}`,
  },
  {
    id: 'pot-dimmer',
    name: { he: '4. דימר LED עם פוטנציומטר (PWM)', en: '4. LED dimmer with a potentiometer (PWM)' },
    theory: {
      he: 'סובב את הפוטנציומטר בלוח "שליטה חיה ברכיבים" כדי לשנות את המתח ב-A0 ואת בהירות ה-LED (Pin 9 PWM)!',
      en: 'Turn the potentiometer in the live controls to change the voltage on A0 and the LED brightness (pin 9 PWM)!',
    },
    circuit: {
      parts: [
        { id: 'ac_0', type: 'pot', col: 4, row: 'g' },
        { id: 'ac_1', type: 'resistor', col: 12, row: 'c' },
        { id: 'ac_2', type: 'led_green', col: 15, row: 'd' },
      ],
      wires: [
        { id: 'aw_0', from: 'ard:5V', to: 'bb:1:bot+', color: '#ef4444' },
        { id: 'aw_1', from: 'ard:GND2', to: 'bb:2:bot-', color: GND_WIRE },
        { id: 'aw_2', from: 'ard:GND1', to: 'bb:2:top-', color: GND_WIRE },
        { id: 'aw_3', from: 'bb:4:j', to: 'bb:4:bot+', color: '#ef4444' },
        { id: 'aw_4', from: 'bb:6:j', to: 'bb:6:bot-', color: GND_WIRE },
        { id: 'aw_5', from: 'bb:5:j', to: 'ard:A0', color: '#f97316' },
        { id: 'aw_6', from: 'ard:D9', to: 'bb:12:a', color: '#22c55e' },
        { id: 'aw_7', from: 'bb:16:a', to: 'bb:16:top-', color: GND_WIRE },
      ],
    },
    code: `// פרויקט 4: עמעום LED באמצעות פוטנציומטר (PWM)
#define POT_PIN A0
#define LED_PIN 9

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int val = analogRead(POT_PIN);
  int pwm = map(val, 0, 1023, 0, 255);
  analogWrite(LED_PIN, pwm);
  Serial.print("A0=");
  Serial.print(val);
  Serial.print(" -> PWM=");
  Serial.println(pwm);
  delay(150);
}`,
  },
  {
    id: 'pot-servo',
    name: { he: '5. מנוע סרוו מבוקר פוטנציומטר', en: '5. Servo controlled by a potentiometer' },
    theory: {
      he: 'סובב את הפוטנציומטר ותראה את זרוע מנוע הסרוו התלת-ממדי מסתובבת בזמן אמת בין 0° ל-180°!',
      en: 'Turn the potentiometer and watch the servo arm swing between 0° and 180° in real time!',
    },
    circuit: {
      parts: [
        { id: 'ac_0', type: 'pot', col: 5, row: 'g' },
        { id: 'srv0', type: 'servo', slot: 0 },
      ],
      wires: [
        { id: 'aw_0', from: 'ard:5V', to: 'bb:1:bot+', color: '#ef4444' },
        { id: 'aw_1', from: 'ard:GND2', to: 'bb:2:bot-', color: GND_WIRE },
        { id: 'aw_2', from: 'bb:5:j', to: 'bb:5:bot+', color: '#ef4444' },
        { id: 'aw_3', from: 'bb:7:j', to: 'bb:7:bot-', color: GND_WIRE },
        { id: 'aw_4', from: 'bb:6:j', to: 'ard:A0', color: '#f97316' },
        { id: 'aw_5', from: 'comp:srv0:VCC', to: 'bb:12:bot+', color: '#ef4444' },
        { id: 'aw_6', from: 'comp:srv0:GND', to: 'bb:13:bot-', color: GND_WIRE },
        { id: 'aw_7', from: 'comp:srv0:SIG', to: 'ard:D9', color: '#eab308' },
      ],
    },
    code: `// פרויקט 5: בקרת זווית מנוע סרוו
#include <Servo.h>
Servo myServo;

void setup() {
  myServo.attach(9);
  Serial.begin(9600);
}

void loop() {
  int pot = analogRead(A0);
  int ang = map(pot, 0, 1023, 0, 180);
  myServo.write(ang);
  Serial.print("Angle: ");
  Serial.println(ang);
  delay(80);
}`,
  },
  {
    id: 'distance-alarm',
    name: { he: '6. חיישן מרחק HC-SR04 + באזר התראה', en: '6. HC-SR04 distance sensor + buzzer alarm' },
    theory: {
      he: 'הזז את סליידר המרחק של חיישן ה-HC-SR04: מתחת ל-30 ס״מ הלד האדום מהבהב והבאזר מצפצף!',
      en: 'Move the HC-SR04 distance slider: below 30 cm the red LED flashes and the buzzer beeps!',
    },
    circuit: {
      parts: [
        { id: 'ult0', type: 'ultrasonic', slot: 0 },
        { id: 'ac_1', type: 'resistor', col: 10, row: 'c' },
        { id: 'ac_2', type: 'led_red', col: 13, row: 'd' },
        { id: 'ac_3', type: 'buzzer', col: 17, row: 'f' },
      ],
      wires: [
        { id: 'aw_0', from: 'ard:5V', to: 'bb:1:bot+', color: '#ef4444' },
        { id: 'aw_1', from: 'ard:GND2', to: 'bb:2:bot-', color: GND_WIRE },
        { id: 'aw_2', from: 'ard:GND1', to: 'bb:2:top-', color: GND_WIRE },
        { id: 'aw_3', from: 'comp:ult0:VCC', to: 'bb:4:bot+', color: '#ef4444' },
        { id: 'aw_4', from: 'comp:ult0:GND', to: 'bb:5:bot-', color: GND_WIRE },
        { id: 'aw_5', from: 'comp:ult0:TRIG', to: 'ard:D7', color: '#eab308' },
        { id: 'aw_6', from: 'comp:ult0:ECHO', to: 'ard:D6', color: '#38bdf8' },
        { id: 'aw_7', from: 'ard:D12', to: 'bb:10:a', color: '#ef4444' },
        { id: 'aw_8', from: 'bb:14:a', to: 'bb:14:top-', color: GND_WIRE },
        { id: 'aw_9', from: 'ard:D8', to: 'bb:17:j', color: '#a855f7' },
        { id: 'aw_10', from: 'bb:19:j', to: 'bb:19:bot-', color: GND_WIRE },
      ],
    },
    code: `// פרויקט 6: חיישן חניה / התראת מרחק
const int TRIG = 7;
const int ECHO = 6;
const int LED  = 12;
const int BUZ  = 8;

void setup() {
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  pinMode(LED, OUTPUT);
  pinMode(BUZ, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(TRIG, LOW);
  delay(20);
  digitalWrite(TRIG, HIGH);
  delay(10);
  digitalWrite(TRIG, LOW);

  long dur = pulseIn(ECHO, HIGH);
  float dist = dur * 0.034 / 2;
  Serial.print("Distance cm: ");
  Serial.println(dist);

  if (dist < 30) {
    digitalWrite(LED, HIGH);
    tone(BUZ, 880, 120);
    delay(150);
    digitalWrite(LED, LOW);
    delay(150);
  } else {
    noTone(BUZ);
    digitalWrite(LED, LOW);
    delay(200);
  }
}`,
  },
]

