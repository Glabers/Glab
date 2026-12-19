# Feature inventory: `reference/preview.html` (original prototype)

The spec for the rebuild: what the original prototype does, grouped into features. Each feature is described as it is
meant to work. Bugs found in the original are left out of the feature rows and listed once at the end, so they don't
get copied.

- **Decision**: left empty for the user and collaborator (keep / fix / drop).
- **Where**: line ranges in `reference/preview.html`.
- UI labels are in Hebrew as they appear, with an English gloss.

---

## Shared UI (S)

| # | Feature | What it does | Where | Decision |
|---|---|---|---|---|
| S1 | Five lab tabs | "⚡ מעגלים חשמליים" (analog), "🔢 מערכות ספרתיות" (digital), "🎛️ בקרה ותמסורת" (control), "🧊 ארדואינו 3D", "🏭 PLC סולם". Each tab keeps its own board, camera, selection, undo history and preset. | 1225-1231, 1733-1760, 5348-5393, 5587-5594 | |
| S2 | Hebrew RTL, dark theme | Hebrew right-to-left UI, one dark theme, numbers shown left-to-right. | 1-60 | |
| S3 | Responsive layout | Below 1080px the side panels become overlays with ✕ close buttons and start closed; opening one closes the other. | 1175-1207, 5577-5584, 8084 | |
| S4 | Simulation controls | "⏸ השהה / ▶ הפעל" play/pause (Space), "↺ אפס" reset sim time, "מהירות" speed 0.2-3.0x. Apply to analog, digital and control. | 1235-1241, 5600-5616 | |
| S5 | Current flow display | "⚡ זרימה" shows/hides animated flow arrows; "+→- רגיל / -→+ אלקטרונים" switches conventional current vs electron flow. | 1242-1243, 5617-5628 | |
| S6 | Presets + theory box | Per-lab dropdown "מעגלים ותרגילים מוכנים" (ready circuits); loading one builds the board and shows a learning explanation "הסבר לימודי". | 1264-1277, 4954-4987 | |
| S7 | Component palette | Side panel "ספריית רכיבים" with grouped parts, hotkey hints and a shortcut help list. | 1279-1292, 5258-5295 | |
| S8 | Inspector | Side panel "⚙️ מאפייני אלמנט נבחר" to edit the selected item's parameters, plus copy/delete; multi-selection shows count + "🗑 מחק הכל". | 1339-1349, 5395-5536 | |
| S9 | Canvas view | Dot grid, wheel zoom, pinch zoom, pan with middle/right mouse (and touch), "⛶ התאם" fit-to-screen. | 3466-3486, 5144-5167, 5766-5962 | |
| S10 | Select and edit | Click, Shift+click, box select, drag to move (20px grid snap), Delete, Ctrl+A select all. | 5818-5921, 5126-5142, 5984-5988 | |
| S11 | Undo / redo | "↩ / ↪", Ctrl+Z / Ctrl+Y, 35 steps per tab. | 5045-5072 | |
| S12 | Clipboard | Copy, cut, paste (offset each time), duplicate; toolbar and Ctrl+C/X/V/D; within the same tab. | 5074-5124 | |
| S13 | Save / load | "💾 שמור" downloads the board as JSON; "📂 טען" loads one and switches to its tab. | 5643-5672 | |
| S14 | Blank board | "🗑 לוח ריק" clears the board for free building (undoable). | 5634-5641 | |
| S15 | Bottom graph dock | Panel under the canvas for each lab's graphs and readouts: collapse, expand, maximise, drag to resize, double-click to toggle. | 1311-1336, 4992-5040, 5695-5739 | |
| S16 | Hover readout + legend | Card with live values of the item under the pointer; legend pill explaining the colours of the current lab. | 1300, 1308, 5379-5386, 5538-5575 | |
| S17 | Keyboard shortcuts | Space play/pause, Esc select tool, Delete, R rotate, Ctrl+C/X/V/D/Z/Y/A, tool keys W G C L V A S D R. Ignored while typing in a field. | 5964-6009 | |
| S18 | Install as app | "📲 התקן" opens instructions for installing the page as an app (Windows/macOS/iPad). | 1574-1586 | |
| S19 | Toast messages | Short confirmations at the top of the screen. | 1720-1728 | |
| S20 | Engineering units | Values shown with SI prefixes (k, m, µ, n…). | 1651-1673 | |

## Analog circuits (A)

| # | Feature | What it does | Where | Decision |
|---|---|---|---|---|
| A1 | Wiring | Draw wires point to point on the grid; a wire end dropped on another wire joins it; junction dots at 3+ way joins. | 1986-2124, 5843-5911 | |
| A2 | Placing parts | Two-terminal parts are drawn by dragging; others placed by click; R rotates 90°; hotkeys pick tools. | 5843-5855, 5996-6008 | |
| A3 | Ground and switches | Ground; SPST switch and SPDT switch, toggled by clicking them. | 1813-1815, 5922-5928 | |
| A4 | Passive parts | Resistor (1kΩ), potentiometer (10kΩ, wiper slider), capacitor (10µF), inductor (50mH), incandescent lamp (glows with power). | 1817-1826 | |
| A5 | Sources | DC voltage (5V), AC voltage (5V, 50Hz), current source (10mA). | 1822-1824 | |
| A6 | Diodes and LEDs | Diode, Zener (Vz 5.1V), LED in red/yellow/green/blue that glows with current. | 1828-1830, 3739-3769 | |
| A7 | Transistors | NPN/PNP (β) and N/P MOSFET (Vth, Kp). | 1831-1834 | |
| A8 | Op-amp | Op-amp with ±rail voltage (12V). | 1835 | |
| A9 | Circuit simulation | Real-time transient simulation of any circuit built, including nonlinear parts. | 2127-2813 | |
| A10 | Current flow animation | Arrows move along wires and parts; speed grows with current; direction follows S5. | 2647-2784, 3557-3612 | |
| A11 | Voltage colouring | Wires and leads coloured by voltage: green positive, grey 0V, red negative. | 1675-1690 | |
| A12 | Oscilloscope | "📊 אוסצילוסקופ אנלוגי": click a part to probe it; shows V(t) and I(t) with autoscale and readouts (Vpp, Vmax/Vmin, Irms, Ipeak); "נקה גרף" clears. | 2786-2799, 4179-4270, 5305-5311 | |
| A13 | Presets (12) | 1. חוק אוהם · 2. מעגל מקבילי · 3. מחלק מתח · 4. גשר ויטסטון · 5. טעינה/פריקה של קבל RC · 6. מעגל RL טורי · 7. מעגל תהודה RLC · 8. מיישר חצי-גל · 9. מיישר גשר מלא + קבל סינון · 10. מייצב זנר 5.1V · 11. מתג טרנזיסטור NPN + LED · 12. מגבר שרת הופך. | 4637-4759 | |

## Digital systems (D)

| # | Feature | What it does | Where | Decision |
|---|---|---|---|---|
| D1 | Inputs and outputs | Logic input (click to toggle 0/1), clock (Hz), output lamp; each can be named. | 1842-1844, 5487-5491 | |
| D2 | Logic gates | NOT, BUFFER, AND, OR, NAND, NOR, XOR, XNOR. | 1847-1856 | |
| D3 | Flip-flops | SR latch, D flip-flop, JK flip-flop (clock rising edge). | 1858-1860, 2245-2266 | |
| D4 | MUX and display | 2:1 multiplexer; BCD 7-segment display (shows 0-F). | 1861-1862, 3913-3941 | |
| D5 | 555 timer | NE555 with all 8 pins, works with R and C as in a real circuit. | 1863, 2271-2291 | |
| D6 | Mixed analog/digital | Resistor, capacitor, DC source and LED in the same board; gates drive real voltages. | 1865-1870, 2405-2412 | |
| D7 | Signal flow animation | Pulses move along wires showing signal direction; HIGH bright, LOW dim. | 2735-2759, 3607-3610 | |
| D8 | Logic analyzer | "📈 מנתח לוגי": timing diagram of inputs, clocks, outputs and flip-flop states. | 2800-2811, 4273-4344 | |
| D9 | Truth table | "⚡ הפק טבלת אמת" builds the table from the logic inputs and output lamps (up to 5 inputs); "📋 טבלת אמת" shows it. | 2817-2857, 4548-4565 | |
| D10 | Presets (8) | 1. שערים לוגיים AND/XOR · 2. חצי מסכם · 3. נועל SR · 4. מחלק תדר עם D · 5. מרבב 2:1 · 6. תצוגת 7 מקטעים · 7. NAND כמהפך · 8. מהבהב NE555. | 4763-4871 | |

## Control systems (C)

| # | Feature | What it does | Where | Decision |
|---|---|---|---|---|
| C1 | Block diagram editor | Add blocks from the palette, move them, connect by dragging from output to input port, select/delete a connection, flip a block; feedback lines route around blocks. | 5281-5287, 5786-5815, 5929-5942, 3952-3990 | |
| C2 | Source blocks | Reference r(t): step, sine, ramp, square, impulse; disturbance d(t) pulse. | 1874-1875, 3142-3159 | |
| C3 | Sum and scope | Summing junction (2 or 3 inputs, editable signs); Scope probe for the output y(t). | 1876-1877, 5465-5467 | |
| C4 | Controllers | Gain, PID (Kp, Ki, Kd, filter N), lead/lag. | 1879-1883 | |
| C5 | Process blocks | First order, second order (ωn, ζ), custom transfer function (coefficients), integrator, filtered derivative, feedback sensor H(s). | 1884-1891 | |
| C6 | Nonlinear and delay | Time delay, saturation, relay with dead zone. | 1892-1896 | |
| C7 | Signal flow animation | Arrows on lines coloured by signal sign. | 3992-3996 | |
| C8 | Transfer function solver | Computes closed-loop T(s) and open-loop L(s) from the diagram (Mason's rule) and shows them as formulas. | 3000-3100, 4613-4632 | |
| C9 | Time response | 10s simulation; plot of r(t) and y(t); readouts steady-state value, steady-state error, overshoot, rise time, settling time. | 3161-3308, 4346-4407 | |
| C10 | Pole-zero map | Poles and zeros in the s-plane with a stable/unstable verdict. | 3310-3315, 4409-4477 | |
| C11 | Bode plot | Magnitude and phase over 0.01-100 rad/s. | 3316-3339, 4480-4546 | |
| C12 | Live mode | "▶ מצב חי" runs in real time; "⇅ הפוך מדרגה" flips the reference 0↔1; "⚡ הזרק הפרעה" injects a disturbance. | 1302-1306, 3344-3424, 5674-5689 | |
| C13 | Live tuning sliders | "🎚 כוונון PID חי": Kp/Ki/Kd sliders (or Gain K) that update all graphs instantly. | 4567-4611 | |
| C14 | Presets (5) | 1. בקר P + סדר ראשון · 2. סדר שני + PID · 3. משוב עם חיישן H(s) · 4. השהיית זמן · 5. רוויית מפעיל + אינטגרטור. | 4875-4950 | |

## Arduino 3D (R)

| # | Feature | What it does | Where | Decision |
|---|---|---|---|---|
| R1 | 3D workbench | 3D Arduino Uno and breadboard (three.js); drag to rotate, Shift/right-drag to pan, wheel to zoom, "📷 אפס מצלמה" reset; pin name tooltip on hover. | 6024-6610, 7187-7326 | |
| R2 | Breadboard connectivity | Power rails along the board; each column of 5 holes connected; centre trench separates halves. | 6027-6048 | |
| R3 | Parts library | LEDs (red, green, yellow, blue), 220Ω resistor, push button, potentiometer, buzzer, servo, HC-SR04 distance sensor. | 1372-1386, 6627-6731 | |
| R4 | Arranging parts | Add from palette, select, move ◀/▶ along the breadboard, "🗑 מחק נבחר" delete, "נקה" clear board. | 7346-7396, 7161-7185 | |
| R5 | 3D wiring | "🔌 חיווט 3D" mode: click pin to pin; 7 wire colours; select and delete wires; Esc cancels. | 1400-1409, 7154-7159, 7288-7344 | |
| R6 | Live part controls | "שליטה חיה ברכיבים": hold-to-press button, pot slider, distance slider, servo angle readout. | 6817-6884 | |
| R7 | Code editor | "💻 עורך קוד Arduino C++" with snippet buttons (pinMode, digitalWrite, digitalRead, PWM, analogRead, delay, Serial). | 1426-1440, 7398-7405 | |
| R8 | Arduino C++ subset | setup/loop, pinMode, digitalWrite/Read, analogWrite/Read, delay, millis/micros, tone/noTone, pulseIn, map, constrain, random, math, Serial.print/println, Servo library, #define. | 7017-7114 | |
| R9 | Run / stop + errors | "▶ הרץ קוד" / "■ עצור"; compile and runtime errors shown in a bar. | 7046-7152 | |
| R10 | Serial Monitor | "📟 Serial Monitor (9600 baud)" output with "נקה" clear. | 1442-1448, 7037-7044 | |
| R11 | Circuit behaviour | LEDs light by voltage (dim with PWM), button and pot readable by the sketch, servo turns, buzzer sounds, sensor gives distance. | 6886-6994 | |
| R12 | Sound | "🔇 שמע" toggle for buzzer audio. | 6997-7014, 7363-7367 | |
| R13 | Board LEDs | On-board L (pin 13), TX (blinks on Serial), PWR. | 6537-6543, 7410-7413 | |
| R14 | Presets (6) | 1. Blink · 2. רמזור תלת-ממדי · 3. לחצן שולט בלד · 4. דימר LED עם פוטנציומטר · 5. סרוו מבוקר פוטנציומטר · 6. חיישן מרחק + באזר. | 6113-6366 | |

## PLC ladder (P)

| # | Feature | What it does | Where | Decision |
|---|---|---|---|---|
| P1 | Ladder editor | Rungs of 4 contacts + 1 output; "➕ הוסף שורה", "➖ מחק שורה", "🔀 ענף OR" parallel branch, click a cell to select, "נקה הכל". | 7571-7596, 7740-7829 | |
| P2 | Contacts | NO, NC, rising edge P, falling edge N, straight wire. | 1474-1481, 7644-7650 | |
| P3 | Coils | Coil, negated coil, SET, RESET. | 1485-1488, 7697-7705 | |
| P4 | Timers and counter | TON on-delay, TOF off-delay (PT seconds), CTU count-up (PV). | 1489-1491, 7706-7725 | |
| P5 | Addresses | Inputs I0.0-I0.7, outputs Q0.0-Q0.7, memory M0.0-M0.3, timers T0-T3, counters C0-C3, with names per preset. | 7420-7425 | |
| P6 | Cell editor | "✏️ עריכת תא נבחר": instruction type, address, PT/PV, rung comment. | 7885-7915 | |
| P7 | Scan engine | PLC scan about every 50ms; "⏸ מצב RUN / ▶ הפעל RUN" (Space), "↺ אפס זיכרון"; status badge with scan count. | 7643-7728, 8054-8065 | |
| P8 | Live monitoring | Powered contacts and wires glow green; timer and counter values shown in the ladder. | 7744-7809 | |
| P9 | I/O panel | Click to toggle inputs; output lamps; timer/counter/memory status. | 7837-7882 | |
| P10 | Plant simulation | Live animation driven by the program: water tank, conveyor with counter, traffic light, motor, star-delta starter; optional automatic sensors. | 7654-7678, 7943-8034 | |
| P11 | IL export | "📄 הצג קוד IL" shows the program as IEC 61131-3 Instruction List, with copy. | 7597-7607, 7917-7941 | |
| P12 | Presets (5) | 1. החזקה עצמית למנוע · 2. בקרת מפלס מיכל · 3. רמזור עם TON · 4. מונה חלקים על מסוע · 5. מתנע כוכב-משולש. | 7446-7529 | |

---

## Bugs in the original (don't copy)

Found by reading the code, not by running it.

1. Moving parts is not recorded in undo; rotate, inspector edits and JSON load aren't either. (S11)
2. Touch: no way to pan in analog/digital; one-finger drag always starts a box select. (S9)
3. Pot wiper slider rebuilds the inspector on every move, interrupting the drag. (A4)
4. NPN/PNP and NMOS/PMOS look the same except a text label (no emitter arrow). (A7)
5. Digital tab: keys L, A, S, D select analog parts not in the digital palette. (S17)
6. Truth table ignores flip-flop state: results for sequential circuits depend on prior state, and generating it leaves junk in the logic analyzer. (D9)
7. Saturation and relay are treated as gain 1 in T(s), poles and Bode, with no warning. (C8)
8. Open-loop L(s) uses only the first loop found. (C8)
9. Bode counts the time delay's phase twice. (C11)
10. Live mode delay length depends on frame rate. (C12)
11. Arduino: resistors act as plain wires and no current is computed, so an LED without a resistor works and shorts aren't detected. (R11)
12. Arduino: `pulseIn` ignores its pin and the sensor's wiring; `analogRead(14)` returns 0; `map` returns decimals. (R8)
13. Arduino: a loop like `while (digitalRead(2) == HIGH)` can freeze the page; `delay()` inside a user function doesn't pause the caller. (R8)
14. Arduino: VIN pin has no voltage; on-board reset button does nothing; selected part not highlighted; parts can be added on top of each other; panning feels inverted after rotating. (R1-R4)
15. PLC: changing instruction type in the cell editor allows invalid addresses (e.g. a timer on Q0.0). (P6)
16. PLC: status list never shows the M memory bits or counters C2-C3. (P9)
