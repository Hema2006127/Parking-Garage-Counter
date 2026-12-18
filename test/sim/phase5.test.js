// Phase 5 - entrance / exit detection tests on the real firmware.
// Usage: node phase5.test.js [echoDelayUs]
'use strict';
const path = require('path');
const { Board, Reporter } = require('./harness');

const echoDelayUs = Number(process.argv[2] ?? 0);
const hex = path.join(__dirname, '..', '..', 'build', 'sketch.ino.hex');
const b = new Board(hex, { echoDelayUs });
const t = new Reporter(`Phase 5 (HC-SR04 echo delay ${echoDelayUs} us)`);

const count = (str, re) => (str.match(re) || []).length;
const parked = () => {                       // last value printed by [COUNT]/[BOOT]
  const m = [...b.serial.matchAll(/parked (\d+)\/(\d+)/g)];
  return m.length ? Number(m[m.length - 1][1]) : null;
};
// One vehicle arrives (30 cm), then drives through (back to 400 cm).
function passCar(lane) {
  b.setDistance(lane, 30); b.run(600);
  b.setDistance(lane, 400); b.run(2300);
}

// ---- P5-01 boot ------------------------------------------------------------
b.run(1600);                                  // lcd.init() itself waits ~1 s
const welcome = b.lcdText();
b.run(2000);
t.check('P5-01', 'Boot: welcome then status screen', 'WELCOME -> "Parking: 00/10" / "Available: 10"',
  `${welcome[0].trim()} -> "${b.lcdText()[0].trim()}" / "${b.lcdText()[1].trim()}"`,
  welcome[0].includes('WELCOME') && b.lcdText()[0].startsWith('Parking: 00/10') && b.lcdText()[1].startsWith('Available: 10'));

// ---- P5-02..04 74HC595 trigger generation ---------------------------------
const widths = [...b.sonar.entrance.pulses, ...b.sonar.exit.pulses];
t.check('P5-02', 'TRIG pulse width from 74HC595 >= 10 us', '>= 10 us',
  `${widths.length} pulses, min ${Math.min(...widths).toFixed(1)} us, max ${Math.max(...widths).toFixed(1)} us`,
  widths.length > 0 && Math.min(...widths) >= 10);
const both = b.sr.history.filter(h => (h.after & 0x18) === 0x18).length;
t.check('P5-03', 'Only one TRIG line high at a time', '0 latches with both TRIG bits high', `${both}`, both === 0);
const trigUpdates = b.sr.history.filter(h => ((h.before ^ h.after) & 0x18) !== 0);
const ledGlitch = trigUpdates.filter(h => (h.before & 0x07) !== (h.after & 0x07)).length;
t.check('P5-04', 'TRIG updates never change LED bits (Q0-Q2)', '0 LED changes in TRIG updates',
  `${ledGlitch} of ${trigUpdates.length} TRIG updates`, ledGlitch === 0 && trigUpdates.length > 0);

// ---- P5-05 distance accuracy ----------------------------------------------
b.setDistance('entrance', 120); b.setDistance('exit', 150); b.run(1200);
b.newSerial(); b.run(1100);
const m = b.newSerial().match(/\[SENSORS\] entrance (\S+) cm \| exit (\S+) cm/);
t.check('P5-05', 'Measured distance matches sensor (120 cm / 150 cm)', 'entrance 118-122, exit 148-152',
  m ? `entrance ${m[1]} cm, exit ${m[2]} cm` : 'no [SENSORS] line',
  m && Math.abs(m[1] - 120) <= 2 && Math.abs(m[2] - 150) <= 2);
b.setDistance('entrance', 400); b.setDistance('exit', 400); b.run(600);

// ---- P5-06 exit attempt while empty ---------------------------------------
b.newSerial();
b.setDistance('exit', 30); b.run(600);
const lcdEmpty = b.lcdText()[0].trim();
b.run(3000);
let s = b.newSerial();
t.check('P5-06', 'Exit when garage empty: refused once, count stays 0', '"NO CARS INSIDE", 1 refusal in 3.6 s, parked 0',
  `"${lcdEmpty}", ${count(s, /refused: no cars inside/g)} refusal(s), parked ${parked()}`,
  lcdEmpty === 'NO CARS INSIDE' && count(s, /refused: no cars inside/g) === 1 && parked() === 0);
b.setDistance('exit', 400); b.run(2500);

// ---- P5-07 one vehicle enters ----------------------------------------------
b.newSerial();
b.setDistance('entrance', 30); b.run(600);
const lcdEntry = b.lcdText()[0].trim();
b.setDistance('entrance', 400); b.run(2300);
s = b.newSerial();
t.check('P5-07', 'One vehicle enters', '"ENTRY ALLOWED", counted once, parked 1, LCD "Parking: 01/10"',
  `"${lcdEntry}", counted ${count(s, /vehicle entered/g)}x, parked ${parked()}, LCD "${b.lcdText()[0].trim()}"`,
  lcdEntry === 'ENTRY ALLOWED' && count(s, /vehicle entered/g) === 1 && parked() === 1 && b.lcdText()[0].startsWith('Parking: 01/10'));

// ---- P5-08 debounce: very short echo blip ----------------------------------
b.newSerial();
b.setDistance('entrance', 30); b.run(70);
b.setDistance('entrance', 400); b.run(1500);
s = b.newSerial();
t.check('P5-08', 'Debounce: 70 ms blip at 30 cm is ignored', 'no detection, parked 1',
  `${count(s, /vehicle detected/g)} detections, parked ${parked()}`,
  count(s, /vehicle detected/g) === 0 && parked() === 1);

// ---- P5-09 hysteresis band -------------------------------------------------
b.newSerial();
b.setDistance('entrance', 60); b.run(1500);
s = b.newSerial();
const noDetect60 = count(s, /vehicle detected/g) === 0;
b.setDistance('entrance', 30); b.run(600);
b.setDistance('entrance', 60); b.run(1500);
s = b.newSerial();
const stillThere = count(s, /vehicle entered/g) === 0;
b.setDistance('entrance', 400); b.run(2300);
s += b.newSerial();
t.check('P5-09', 'Hysteresis: 60 cm neither detects nor clears', 'no detect at 60; car 30->60 not counted; counted once at 400',
  `detect@60: ${!noDetect60}, counted while at 60: ${!stillThere}, total counted ${count(s, /vehicle entered/g)}, parked ${parked()}`,
  noDetect60 && stillThere && count(s, /vehicle entered/g) === 1 && parked() === 2);

// ---- P5-10 vehicle waits at open gate -------------------------------------
b.newSerial();
b.setDistance('entrance', 30); b.run(5000);
b.setDistance('entrance', 400); b.run(2300);
s = b.newSerial();
t.check('P5-10', 'Vehicle waits 5 s at open gate: counted once', '1 entry, parked 3',
  `${count(s, /vehicle entered/g)} entries, parked ${parked()}`,
  count(s, /vehicle entered/g) === 1 && parked() === 3);

// ---- P5-11 simultaneous entrance + exit -----------------------------------
b.newSerial();
b.setDistance('entrance', 30); b.setDistance('exit', 30); b.run(600);
b.setDistance('entrance', 400); b.setDistance('exit', 400); b.run(2300);
s = b.newSerial();
t.check('P5-11', 'Simultaneous entry and exit', '1 entry + 1 exit, parked stays 3',
  `${count(s, /vehicle entered/g)} entry, ${count(s, /vehicle exited/g)} exit, parked ${parked()}`,
  count(s, /vehicle entered/g) === 1 && count(s, /vehicle exited/g) === 1 && parked() === 3);

// ---- P5-12 fill the garage --------------------------------------------------
for (let i = 0; i < 7; i++) passCar('entrance');      // 3 + 7 = 10
b.run(2100);
t.check('P5-12', 'Garage becomes completely full', 'parked 10, LCD "Parking: 10/10" / "GARAGE FULL"',
  `parked ${parked()}, LCD "${b.lcdText()[0].trim()}" / "${b.lcdText()[1].trim()}"`,
  parked() === 10 && b.lcdText()[0].startsWith('Parking: 10/10') && b.lcdText()[1].startsWith('GARAGE FULL'));

// ---- P5-13 entry attempt when full (waits 5 s) -----------------------------
b.newSerial();
b.setDistance('entrance', 30); b.run(600);
const lcdFull = b.lcdText()[0].trim();
b.run(5000);
s = b.newSerial();
t.check('P5-13', 'Entry when full: refused once while waiting 5.6 s', '"GARAGE FULL", 1 refusal, 0 entries, parked 10',
  `"${lcdFull}", ${count(s, /refused: garage full/g)} refusal(s), ${count(s, /vehicle entered/g)} entries, parked ${parked()}`,
  lcdFull === 'GARAGE FULL' && count(s, /refused: garage full/g) === 1 && count(s, /vehicle entered/g) === 0 && parked() === 10);

// ---- P5-14 a car exits while one waits at the full entrance ----------------
b.newSerial();
passCar('exit');                                  // entrance car is still at 30 cm
s = b.newSerial();
const opened = /\[ENTRANCE\] DENIED -> GATE_OPEN/.test(s);
b.setDistance('entrance', 400); b.run(2300);
s += b.newSerial();
t.check('P5-14', 'Space frees up: waiting car is let in automatically', 'exit counted, entrance DENIED->GATE_OPEN, parked back to 10',
  `exits ${count(s, /vehicle exited/g)}, auto-open ${opened}, entries ${count(s, /vehicle entered/g)}, parked ${parked()}`,
  count(s, /vehicle exited/g) === 1 && opened && count(s, /vehicle entered/g) === 1 && parked() === 10);

// ---- P5-15 empty the garage, never negative --------------------------------
for (let i = 0; i < 10; i++) passCar('exit');
b.newSerial();
b.setDistance('exit', 30); b.run(600);
b.setDistance('exit', 400); b.run(2300);
s = b.newSerial();
t.check('P5-15', 'Empty garage, then one more exit attempt', 'parked 0, extra exit refused, no negative count',
  `parked ${parked()}, refusals ${count(s, /refused: no cars inside/g)}, exits ${count(s, /vehicle exited/g)}`,
  parked() === 0 && count(s, /refused: no cars inside/g) === 1 && count(s, /vehicle exited/g) === 0);

const failed = t.summary();
require('fs').writeFileSync(path.join(__dirname, `results-phase5-delay${echoDelayUs}.md`), t.markdown());
process.exit(failed ? 1 : 0);
