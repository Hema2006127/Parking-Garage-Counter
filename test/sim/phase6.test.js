// Phase 6 - barriers (servos), LED indicators, buzzer patterns.
// Usage: node phase6.test.js [echoDelayUs]
'use strict';
const path = require('path');
const { Board, Reporter } = require('./harness');

const echoDelayUs = Number(process.argv[2] ?? 0);
const hex = path.join(__dirname, '..', '..', 'build', 'sketch.ino.hex');
const b = new Board(hex, { echoDelayUs });
const t = new Reporter(`Phase 6 (HC-SR04 echo delay ${echoDelayUs} us)`);
const A0 = 14;

// Runs `ms` while sampling every 5 ms: buzzer bursts + servo angles.
function observe(ms) {
  const bursts = []; let cur = null; let silent = 0;
  const angles = { in: [], out: [] };
  let lastToggles = b.edges[A0] ? b.edges[A0].toggles : 0;
  for (let t0 = 0; t0 < ms; t0 += 5) {
    b.run(5);
    const e = b.edges[A0];
    const toggles = e ? e.toggles : 0;
    const sounding = toggles !== lastToggles; lastToggles = toggles;
    if (sounding) {
      silent = 0;
      if (!cur) { cur = { start: t0, end: t0, freqs: [] }; bursts.push(cur); }
      cur.end = t0;
      if (e.periodUs) cur.freqs.push(1e6 / e.periodUs);
    } else if (cur && ++silent >= 4) { cur = null; }
    angles.in.push(b.servoAngle(10)); angles.out.push(b.servoAngle(11));
  }
  return {
    bursts: bursts.map(x => ({ ms: x.end - x.start + 5, hz: Math.round(x.freqs.sort((p, q) => p - q)[Math.floor(x.freqs.length / 2)] || 0) })),
    maxIn: Math.max(...angles.in.filter(a => a !== null)),
    maxOut: Math.max(...angles.out.filter(a => a !== null)),
  };
}
const leds = () => `${b.srBit(0) ? 'G' : '-'}${b.srBit(1) ? 'Y' : '-'}${b.srBit(2) ? 'R' : '-'}`;
const parked = () => {
  const m = [...b.serial.matchAll(/parked (\d+)\/(\d+)/g)];
  return m.length ? Number(m[m.length - 1][1]) : null;
};
const fmtBursts = (bs) => bs.length ? bs.map(x => `${x.hz}Hz/${x.ms}ms`).join(', ') : 'none';
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---- P6-01 boot state -------------------------------------------------------
b.run(3500);
t.check('P6-01', 'Boot: both barriers closed, green LED only', 'entrance 0 deg, exit 0 deg, LEDs G--',
  `entrance ${b.servoAngle(10)} deg, exit ${b.servoAngle(11)} deg, LEDs ${leds()}`,
  b.servoAngle(10) === 0 && b.servoAngle(11) === 0 && leds() === 'G--');

// ---- P6-02 / 03 entry opens and closes the entrance barrier -----------------
b.setDistance('entrance', 30);
let o = observe(600);
const inOpen = b.servoAngle(10), outWhileIn = b.servoAngle(11);
t.check('P6-02', 'Vehicle at entrance: entrance barrier opens, one short beep', 'entrance 90 deg, exit 0 deg, 1 beep ~1500 Hz ~80 ms',
  `entrance ${inOpen} deg, exit ${outWhileIn} deg, beeps: ${fmtBursts(o.bursts)}`,
  inOpen === 90 && outWhileIn === 0 && o.bursts.length === 1 && near(o.bursts[0].hz, 1500, 30) && near(o.bursts[0].ms, 80, 20));
b.setDistance('entrance', 400); b.run(600);
t.check('P6-03', 'Vehicle passed: entrance barrier closes, count 1', 'entrance 0 deg, parked 1',
  `entrance ${b.servoAngle(10)} deg, parked ${parked()}`, b.servoAngle(10) === 0 && parked() === 1);
b.run(1800);

// ---- P6-04 exit opens the exit barrier --------------------------------------
b.setDistance('exit', 30); b.run(600);
const exitOpen = b.servoAngle(11), inWhileOut = b.servoAngle(10);
b.setDistance('exit', 400); b.run(600);
t.check('P6-04', 'Vehicle at exit: exit barrier opens then closes', 'exit 90 -> 0 deg, entrance stays 0, parked 0',
  `exit ${exitOpen} -> ${b.servoAngle(11)} deg, entrance ${inWhileOut}, parked ${parked()}`,
  exitOpen === 90 && b.servoAngle(11) === 0 && inWhileOut === 0 && parked() === 0);
b.run(1800);

// ---- P6-05 LED thresholds for 0..10 parked cars (capacity 10) --------------
const seen = [leds()];
for (let i = 1; i <= 10; i++) {
  b.setDistance('entrance', 30); b.run(600);
  b.setDistance('entrance', 400); b.run(2300);
  seen.push(leds());
}
const expected = Array.from({ length: 11 }, (_, k) => (10 - k === 0 ? '--R' : (10 - k) * 2 > 10 ? 'G--' : '-Y-'));
t.check('P6-05', 'LEDs for 0..10 parked (G >50% free, Y 1-50%, R full)', expected.join(' '), seen.join(' '),
  seen.join(' ') === expected.join(' '));

// ---- P6-06 full: barrier stays closed, alert only once --------------------
b.newSerial();
b.setDistance('entrance', 30);
o = observe(5600);
t.check('P6-06', 'Entry when full (car waits 5.6 s): barrier closed, 3 beeps once', 'max angle <= 5 (closed; servo jitter allowed), exactly 3 beeps ~2000 Hz ~120 ms',
  `max entrance angle ${o.maxIn}, beeps: ${fmtBursts(o.bursts)}`,
  o.maxIn <= 5 && o.bursts.length === 3 && o.bursts.every(x => near(x.hz, 2000, 40) && near(x.ms, 120, 20)));
b.setDistance('entrance', 400); b.run(1500);

// ---- P6-07 a second car at the full entrance gets its own alert -------------
b.setDistance('entrance', 30);
o = observe(1500);
t.check('P6-07', 'New car at full entrance gets its own alert', '3 beeps', `beeps: ${fmtBursts(o.bursts)}`, o.bursts.length === 3);
b.setDistance('entrance', 400); b.run(1500);

// ---- P6-08 empty the garage, then invalid exit ------------------------------
for (let i = 0; i < 10; i++) { b.setDistance('exit', 30); b.run(600); b.setDistance('exit', 400); b.run(2300); }
b.setDistance('exit', 30);
o = observe(4000);
t.check('P6-08', 'Invalid exit (empty, car waits 4 s): barrier closed, 2 long low beeps once',
  'parked 0, max exit angle <= 5 (closed), exactly 2 beeps ~400 Hz ~500 ms',
  `parked ${parked()}, max exit angle ${o.maxOut}, beeps: ${fmtBursts(o.bursts)}`,
  parked() === 0 && o.maxOut <= 5 && o.bursts.length === 2 && o.bursts.every(x => near(x.hz, 400, 10) && near(x.ms, 500, 30)));
b.setDistance('exit', 400); b.run(1500);

// ---- P6-09 74HC595 integrity with LEDs lit ----------------------------------
const trigUpdates = b.sr.history.filter(h => ((h.before ^ h.after) & 0x18) !== 0);
const glitches = trigUpdates.filter(h => (h.before & 0x07) !== (h.after & 0x07)).length;
const multi = b.sr.history.filter(h => [1, 2, 4].indexOf(h.after & 0x07) < 0).length;
t.check('P6-09', 'Shift register: TRIG updates never touch LEDs; always exactly 1 LED on',
  '0 LED glitches, 0 states with 0 or 2+ LEDs', `${glitches} glitches in ${trigUpdates.length} TRIG updates, ${multi} bad LED states`,
  glitches === 0 && multi === 0 && trigUpdates.length > 0);

const failed = t.summary();
require('fs').writeFileSync(path.join(__dirname, `results-phase6-delay${echoDelayUs}.md`), t.markdown());
process.exit(failed ? 1 : 0);
