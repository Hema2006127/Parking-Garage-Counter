// Phase 7 (keypad + admin mode) and Phase 8 (EEPROM persistence) tests.
// Usage: node phase78.test.js [echoDelayUs]
'use strict';
const path = require('path');
const { Board, Reporter } = require('./harness');

const echoDelayUs = Number(process.argv[2] ?? 0);
const hex = path.join(__dirname, '..', '..', 'build', 'sketch.ino.hex');
const b = new Board(hex, { echoDelayUs });
const t = new Reporter(`Phase 7+8 (HC-SR04 echo delay ${echoDelayUs} us)`);
const A0 = 14;

const lcd = () => b.lcdText().map(s => s.trimEnd());
const L = () => `"${lcd()[0]}" / "${lcd()[1]}"`;
const count = (s, re) => (s.match(re) || []).length;
const last = (re) => { const m = [...b.serial.matchAll(re)]; return m.length ? m[m.length - 1] : null; };
const parked = () => { const m = last(/parked (\d+)\/(\d+), available \d+, entries (\d+), exits (\d+)/g); return m ? { cur: +m[1], cap: +m[2], ent: +m[3], ext: +m[4] } : null; };
const keys = (s) => { for (const k of s) b.pressKey(k, 120, 120); };
function car(lane) { b.setDistance(lane, 30); b.run(600); b.setDistance(lane, 400); b.run(2300); }
// sample the buzzer for `ms` and return bursts {hz, ms}
function observe(ms, key) {
  const bursts = []; let cur = null, silent = 0;
  let last = b.edges[A0] ? b.edges[A0].toggles : 0;
  for (let t0 = 0; t0 < ms; t0 += 5) {
    if (key && t0 === 0) { b.pressedKey = key; b.updateKeypad(); }
    if (key && t0 === 60) { b.pressedKey = null; b.updateKeypad(); }
    b.run(5);
    const e = b.edges[A0], tg = e ? e.toggles : 0, on = tg !== last; last = tg;
    if (on) { silent = 0; if (!cur) { cur = { s: t0, e: t0, f: [] }; bursts.push(cur); } cur.e = t0; if (e.periodUs) cur.f.push(1e6 / e.periodUs); }
    else if (cur && ++silent >= 4) cur = null;
  }
  return bursts.map(x => ({ ms: x.e - x.s + 5, hz: Math.round(x.f.sort((p, q) => p - q)[Math.floor(x.f.length / 2)] || 0) }));
}
const fmt = (bs) => bs.length ? bs.map(x => `${x.hz}Hz/${x.ms}ms`).join(', ') : 'none';

// ===== P8-01 first boot with erased EEPROM ===================================
b.run(3500);
let s = b.newSerial();
t.check('P8-01', 'First boot (erased EEPROM): defaults loaded and saved', '"no valid data" + 13 bytes written, capacity 10',
  `${/no valid data, using defaults/.test(s) ? 'defaults' : 'NOT defaults'}, ${(s.match(/bytes written: (\d+)/) || [])[1]} bytes, capacity ${parked().cap}`,
  /no valid data, using defaults/.test(s) && /bytes written: 13/.test(s) && parked().cap === 10);

// ===== P8-02 no writes while idle ============================================
let w0 = b.eepromWrites;
b.run(10000);
t.check('P8-02', 'No EEPROM writes while nothing changes (10 s idle)', '0 writes', `${b.eepromWrites - w0} writes`, b.eepromWrites === w0);

// ===== P8-03 one entry writes only the changed bytes ========================
w0 = b.eepromWrites;
car('entrance');
t.check('P8-03', 'One car enters: only changed bytes are written', '3 bytes (vehicles, entries, checksum)',
  `${b.eepromWrites - w0} bytes, parked ${parked().cur}`, b.eepromWrites - w0 === 3 && parked().cur === 1);

// ===== P7-01 .. 03 wrong password ===========================================
b.newSerial();
keys('A');
const askLcd = L();
keys('1111');
const starLcd = L();
let bursts = observe(1200, '#');
s = b.newSerial();
t.check('P7-01', 'Key A opens the password screen', '"ENTER PASSWORD" / "Pass:"', askLcd, askLcd.startsWith('"ENTER PASSWORD" / "Pass:'));
t.check('P7-02', 'Password digits are hidden on LCD and Serial', 'LCD "Pass: ****", Serial shows * not digits',
  `${starLcd}, serial digits printed: ${count(s, /\[KEYPAD\] 1/g)}, stars: ${count(s, /\[KEYPAD\] \*/g)}`,
  starLcd.includes('Pass: ****') && count(s, /\[KEYPAD\] 1/g) === 0 && count(s, /\[KEYPAD\] \*/g) === 4);
t.check('P7-03', 'Wrong password (1111#): refused, error tone', '"WRONG PASSWORD", tone ~300 Hz ~700 ms, admin closed',
  `${L()}, tones: ${fmt(bursts)}, closed: ${/\[ADMIN\] closed/.test(s)}`,
  lcd()[0] === 'WRONG PASSWORD' && bursts.some(x => Math.abs(x.hz - 300) <= 10 && Math.abs(x.ms - 700) <= 40) && /\[ADMIN\] closed/.test(s));
b.run(2200);

// ===== P7-04 correct password + menu ========================================
keys('A1234#');
const items = new Set();
for (let i = 0; i < 24; i++) { b.run(500); items.add(lcd()[1]); }
t.check('P7-04', 'Password 1234#: admin menu, items rotate on line 2', '"ADMIN MENU (1-6)" + 7 items',
  `"${lcd()[0]}", ${items.size} items: ${[...items].join(' | ')}`, lcd()[0] === 'ADMIN MENU (1-6)' && items.size === 7);

// ===== P7-05 key click ======================================================
bursts = observe(200, 'B');
t.check('P7-05', 'Every key press gives a short click', '1 tone ~2500 Hz ~30 ms', fmt(bursts),
  bursts.length === 1 && Math.abs(bursts[0].hz - 2500) <= 60 && bursts[0].ms <= 45);

// ===== P7-06 set capacity 15 =================================================
keys('1');
const capLcd = L();
w0 = b.eepromWrites;
keys('15#');
const savedLcd = L();
t.check('P7-06', 'Set capacity: 1 -> 15# -> saved', '"SET CAPACITY 10" then "CAPACITY SAVED" / "Capacity: 15", EEPROM written',
  `${capLcd} -> ${savedLcd}, capacity ${parked().cap}, ${b.eepromWrites - w0} EEPROM bytes`,
  capLcd.startsWith('"SET CAPACITY 10"') && savedLcd === '"CAPACITY SAVED" / "Capacity: 15"' && parked().cap === 15 && b.eepromWrites - w0 > 0);
b.run(2200);

// ===== P7-07 invalid capacity 0 ==============================================
keys('10#');
const zeroLcd = L();
b.run(2200);
keys('*');
t.check('P7-07', 'Capacity 0 is rejected', '"INVALID VALUE" / "Range 1-99", capacity stays 15',
  `${zeroLcd}, capacity ${parked().cap}`, zeroLcd === '"INVALID VALUE" / "Range 1-99"' && parked().cap === 15);

// ===== P7-08 gates keep working in admin mode ===============================
car('entrance'); car('entrance');
t.check('P7-08', 'Cars are still counted while admin menu is open', 'parked 3, LCD still in admin',
  `parked ${parked().cur}, LCD ${L()}`, parked().cur === 3 && lcd()[0] === 'ADMIN MENU (1-6)');

// ===== P7-09 capacity below parked cars ======================================
keys('12#');
const smallLcd = L();
b.run(2200);
keys('*');
t.check('P7-09', 'Capacity below parked cars (2 < 3) is rejected', '"TOO SMALL" / "Cars inside: 03", capacity 15',
  `${smallLcd}, capacity ${parked().cap}`, smallLcd === '"TOO SMALL" / "Cars inside: 03"' && parked().cap === 15);

// ===== P7-10 view totals =====================================================
keys('3'); const entLcd = L(); keys('#');
keys('4'); const extLcd = L(); keys('#');
t.check('P7-10', 'View total entries / exits', '"TOTAL ENTRIES" / "3", "TOTAL EXITS" / "0"', `${entLcd}, ${extLcd}`,
  entLcd === '"TOTAL ENTRIES" / "3"' && extLcd === '"TOTAL EXITS" / "0"');

// ===== P7-11 reset statistics (with cancel) =================================
keys('2'); const askStats = L(); keys('*');
const afterCancel = parked().ent;
keys('2#');
t.check('P7-11', 'Reset statistics: * cancels, # confirms', '"RESET STATS?", cancel keeps 3, confirm -> entries 0, parked stays 3',
  `${askStats}, after cancel ${afterCancel}, after confirm entries ${parked().ent} exits ${parked().ext}, parked ${parked().cur}`,
  askStats === '"RESET STATS?" / "#=Yes    *=No"' && afterCancel === 3 && parked().ent === 0 && parked().ext === 0 && parked().cur === 3);
b.run(2200);

// ===== P7-12 D leaves admin ==================================================
keys('D'); b.run(2200);
t.check('P7-12', 'Key D leaves admin mode', '"Parking: 03/15" / "Available: 12"', L(), L() === '"Parking: 03/15" / "Available: 12"');

// ===== P7-13 timeout =========================================================
b.newSerial();
keys('A1234#');
b.run(31000);
const timeoutLcd = L();
b.run(2200);
s = b.newSerial();
t.check('P7-13', 'Admin mode closes after 30 s without keys', '"ADMIN TIMEOUT" then status screen',
  `timeout logged: ${/\[ADMIN\] timeout/.test(s)}, ${timeoutLcd} then ${L()}`, /\[ADMIN\] timeout/.test(s) && lcd()[0] === 'Parking: 03/15');

// ===== P8-04 power cycle =====================================================
b.powerOn(); b.run(3500);
s = b.newSerial();
t.check('P8-04', 'Power off/on: data restored from EEPROM', '"valid data restored", parked 3/15, entries 0',
  `${/valid data restored/.test(s) ? 'restored' : 'NOT restored'}, LCD ${L()}`,
  /valid data restored/.test(s) && L() === '"Parking: 03/15" / "Available: 12"');

// ===== P7-14 + P8-05 restart from the admin menu (watchdog) =================
car('entrance');                                   // 4/15, entries 1
const resetsBefore = b.resets;
keys('A1234#6');
const askRestart = L();
keys('#');
b.run(3500);
s = b.newSerial();
t.check('P8-05', 'Admin "6 Restart" resets the MCU and data survives', '"RESTART?", watchdog reset, then "Parking: 04/15"',
  `${askRestart}, resets ${b.resets - resetsBefore}, restored ${/valid data restored/.test(s)}, LCD ${L()}`,
  askRestart === '"RESTART?" / "#=Yes    *=No"' && b.resets - resetsBefore === 1 && /valid data restored/.test(s) && lcd()[0] === 'Parking: 04/15');

// ===== P7-15 reset vehicle count ============================================
keys('A1234#5#');
b.run(2200); keys('D'); b.run(2200);
t.check('P7-15', 'Admin "5 Reset count" sets parked cars to 0', '"Parking: 00/15"', L(), lcd()[0] === 'Parking: 00/15');

// ===== P8-06 corrupted EEPROM ===============================================
b.eepromBackend.memory[3] ^= 0x04;                 // flip one bit in "vehicles"
b.powerOn(); b.run(3500);
s = b.newSerial();
t.check('P8-06', 'Corrupted EEPROM byte is detected by the checksum', 'defaults: "Parking: 00/10"',
  `${/no valid data/.test(s) ? 'rejected' : 'accepted'}, LCD "${lcd()[0]}"`, /no valid data/.test(s) && lcd()[0] === 'Parking: 00/10');

// ===== P8-07 impossible values with a correct checksum ======================
const m = b.eepromBackend.memory;
m[2] = 5; m[3] = 9;                                // capacity 5, vehicles 9 (> capacity)
let sum = 0; for (let i = 0; i < 12; i++) sum = (((sum << 1) | (sum >> 7)) & 0xff) ^ m[i];
m[12] = sum;
b.powerOn(); b.run(3500);
s = b.newSerial();
t.check('P8-07', 'Stored vehicles > capacity is rejected (valid checksum)', 'defaults: "Parking: 00/10"',
  `${/no valid data/.test(s) ? 'rejected' : 'accepted'}, LCD "${lcd()[0]}"`, /no valid data/.test(s) && lcd()[0] === 'Parking: 00/10');

const failed = t.summary();
require('fs').writeFileSync(path.join(__dirname, `results-phase78-delay${echoDelayUs}.md`), t.markdown());
process.exit(failed ? 1 : 0);
