// ============================================================================
//  Test harness: runs the REAL compiled firmware (build/sketch.ino.hex) on
//  avr8js, the open-source ATmega328P emulator that Wokwi is built on, with
//  behavioural models of the circuit in diagram.json:
//    74HC595, 2x HC-SR04, PCF8574+HD44780 I2C LCD, 4x4 keypad, servos, buzzer.
//  The part models are written to the datasheets; they are NOT Wokwi's own
//  models, so a final check in the Wokwi simulator is still required.
// ============================================================================
'use strict';
const fs = require('fs');
const avr = require('avr8js');

const FREQ = 16e6;
const US = FREQ / 1e6;            // cycles per microsecond

// Arduino pin -> { port: 'B'|'C'|'D', bit }
function pinInfo(pin) {
  if (pin >= 0 && pin <= 7) return { port: 'D', bit: pin };
  if (pin >= 8 && pin <= 13) return { port: 'B', bit: pin - 8 };
  if (pin >= 14 && pin <= 19) return { port: 'C', bit: pin - 14 };
  throw new Error('bad pin ' + pin);
}
const A0 = 14, A1 = 15, A2 = 16, A3 = 17;

function loadHex(path) {
  const bytes = new Uint8Array(0x8000);
  for (const line of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (!line.startsWith(':')) continue;
    const n = parseInt(line.substr(1, 2), 16);
    const addr = parseInt(line.substr(3, 4), 16);
    const type = parseInt(line.substr(7, 2), 16);
    if (type !== 0) continue;
    for (let i = 0; i < n; i++) bytes[addr + i] = parseInt(line.substr(9 + i * 2, 2), 16);
  }
  return new Uint16Array(bytes.buffer);
}

// ---------------------------------------------------------------------------
// I2C LCD: PCF8574 backpack (P0=RS P1=RW P2=EN P3=BL P4..P7=D4..D7) + HD44780
// ---------------------------------------------------------------------------
class I2CLcd {
  constructor(twi, address = 0x27) {
    this.twi = twi; this.address = address;
    this.ddram = new Array(0x80).fill(' ');
    this.addr = 0; this.fourBit = false; this.pending = null;
    this.prev = 0; this.selected = false; this.writes = 0;
  }
  start() { this.twi.completeStart(); }
  stop() { this.selected = false; this.twi.completeStop(); }
  connectToSlave(addr, write) {
    this.selected = addr === this.address && write;
    this.twi.completeConnect(this.selected);
  }
  writeByte(value) {
    if (this.selected) {
      if ((this.prev & 0x04) && !(value & 0x04)) this.nibble(this.prev >> 4, this.prev & 1);
      this.prev = value;
    }
    this.twi.completeWrite(this.selected);
  }
  readByte() { this.twi.completeRead(0xff); }
  nibble(n, rs) {
    if (!this.fourBit) { if (n === 0x2) this.fourBit = true; return; }
    if (this.pending === null) { this.pending = n; return; }
    const byte = (this.pending << 4) | n; this.pending = null;
    if (rs) { this.ddram[this.addr & 0x7f] = String.fromCharCode(byte); this.addr++; this.writes++; }
    else if (byte === 0x01) { this.ddram.fill(' '); this.addr = 0; }
    else if (byte === 0x02) { this.addr = 0; }
    else if (byte & 0x80) { this.addr = byte & 0x7f; }
  }
  line(row) { return this.ddram.slice(row ? 0x40 : 0, (row ? 0x40 : 0) + 16).join(''); }
}

// ---------------------------------------------------------------------------
// Board = CPU + peripherals + circuit models
// ---------------------------------------------------------------------------
class Board {
  constructor(hexPath, opts = {}) {
    this.program = loadHex(hexPath);
    this.echoDelayUs = opts.echoDelayUs ?? 0;
    this.eepromBackend = new avr.EEPROMMemoryBackend(1024);
    this.eepromBackend.memory.fill(0xff);          // erased EEPROM
    this.eepromWrites = 0;                         // count physical EEPROM writes
    const write = this.eepromBackend.writeMemory.bind(this.eepromBackend);
    this.eepromBackend.writeMemory = (addr, value) => { this.eepromWrites++; write(addr, value); };
    this.distance = { entrance: 400, exit: 400 };
    this.pressedKey = null;
    this.resets = 0;
    this.serial = '';
    this.powerOn();
  }

  // (Re)starts the MCU like a power cycle. EEPROM contents are kept.
  // keepSerial = keep the Serial log text (used for watchdog resets).
  powerOn(keepSerial = false) {
    const cpu = this.cpu = new avr.CPU(this.program);
    // avr8js' watchdog only resets the CPU core (PC/SP). A real watchdog reset
    // also resets every peripheral, so the harness turns it into a full reset.
    const coreReset = cpu.reset.bind(cpu);
    cpu.reset = () => { coreReset(); this.rebootRequested = true; };
    new avr.AVRTimer(cpu, avr.timer0Config);
    new avr.AVRTimer(cpu, avr.timer1Config);
    new avr.AVRTimer(cpu, avr.timer2Config);
    this.clock = new avr.AVRClock(cpu, FREQ, avr.clockConfig);
    this.watchdog = new avr.AVRWatchdog(cpu, avr.watchdogConfig, this.clock);
    this.eeprom = new avr.AVREEPROM(cpu, this.eepromBackend);
    this.ports = {
      B: new avr.AVRIOPort(cpu, avr.portBConfig),
      C: new avr.AVRIOPort(cpu, avr.portCConfig),
      D: new avr.AVRIOPort(cpu, avr.portDConfig),
    };
    this.usart = new avr.AVRUSART(cpu, avr.usart0Config, FREQ);
    if (!keepSerial) { this.serial = ''; this.serialRead = 0; }
    this.usart.onByteTransmit = (b) => { this.serial += String.fromCharCode(b); };
    const twi = new avr.AVRTWI(cpu, avr.twiConfig, FREQ);
    this.lcd = new I2CLcd(twi);
    twi.eventHandler = this.lcd;

    // 74HC595 model
    this.sr = { shift: 0, out: 0, history: [] };
    // HC-SR04 models
    this.sonar = {
      entrance: { trigBit: 3, echoPin: 12, trigHighAt: null, busy: false, pulses: [] },
      exit:     { trigBit: 4, echoPin: 13, trigHighAt: null, busy: false, pulses: [] },
    };
    // Generic pin edge recorder (servos, buzzer)
    this.edges = {};
    this.watchPins = [10, 11, A0];
    this.lastPortValue = { B: 0, C: 0, D: 0 };

    for (const p of ['B', 'C', 'D']) {
      this.ports[p].addListener((value, old) => this.onPortChange(p, value, old));
    }
    // idle levels of external inputs
    for (const row of [2, 3, 4, 5]) this.setPin(row, true);   // keypad rows (pull-ups)
    for (const col of [6, 7, 8, 9]) this.setPin(col, true);
    this.setPin(12, false); this.setPin(13, false);            // echo lines low
    this.setPin(0, true);                                      // RX idle
  }

  setPin(pin, value) { const i = pinInfo(pin); this.ports[i.port].setPin(i.bit, value); }
  outputHigh(pin) {
    const i = pinInfo(pin);
    return this.ports[i.port].pinState(i.bit) === avr.PinState.High;
  }
  isOutputLow(pin) {
    const i = pinInfo(pin);
    return this.ports[i.port].pinState(i.bit) === avr.PinState.Low;
  }

  onPortChange(port, value, old) {
    const now = this.cpu.cycles;
    if (port === 'C') this.on595(value, old);
    for (const pin of this.watchPins) {
      const i = pinInfo(pin);
      if (i.port !== port) continue;
      const was = (old >> i.bit) & 1, is = (value >> i.bit) & 1;
      if (was === is) continue;
      const e = this.edges[pin] || (this.edges[pin] = { rise: null, highUs: null, periodUs: null, lastEdge: now, toggles: 0 });
      if (is) { if (e.rise !== null) e.periodUs = (now - e.rise) / US; e.rise = now; }
      else if (e.rise !== null) e.highUs = (now - e.rise) / US;
      e.lastEdge = now; e.toggles++;
    }
    this.updateKeypad();
  }

  // --- 74HC595: shift on SHCP rising edge, update outputs on STCP rising edge
  on595(value, old) {
    const rising = (bit) => !((old >> bit) & 1) && ((value >> bit) & 1);
    if (rising(2)) this.sr.shift = ((this.sr.shift << 1) | ((value >> 1) & 1)) & 0xff;
    if (rising(3)) {
      const before = this.sr.out, after = this.sr.shift;
      this.sr.out = after;
      if (before !== after) {
        this.sr.history.push({ t: this.cpu.cycles, before, after });
        if (this.sr.history.length > 5000) this.sr.history.shift();
        for (const name of ['entrance', 'exit']) this.onTrig(name, before, after);
      }
    }
  }

  // --- HC-SR04: measures on TRIG falling edge after >= 10 us high
  onTrig(name, before, after) {
    const s = this.sonar[name];
    const was = (before >> s.trigBit) & 1, is = (after >> s.trigBit) & 1;
    if (!was && is) s.trigHighAt = this.cpu.cycles;
    if (was && !is && s.trigHighAt !== null) {
      const widthUs = (this.cpu.cycles - s.trigHighAt) / US;
      s.pulses.push(widthUs);
      if (s.pulses.length > 1000) s.pulses.shift();
      s.trigHighAt = null;
      if (widthUs < 10 || s.busy) return;
      s.busy = true;
      const echoUs = Math.min(this.distance[name], 400) * 58;
      this.cpu.addClockEvent(() => {
        this.setPin(s.echoPin, true);
        this.cpu.addClockEvent(() => { this.setPin(s.echoPin, false); s.busy = false; }, echoUs * US);
      }, Math.max(1, this.echoDelayUs * US));
    }
  }

  // --- 4x4 membrane keypad: rows D2..D5, columns D6..D9
  updateKeypad() {
    const rows = [2, 3, 4, 5], cols = [6, 7, 8, 9];
    const keys = '123A456B789C*0#D';
    const k = this.pressedKey ? keys.indexOf(this.pressedKey) : -1;
    for (let r = 0; r < 4; r++) {
      const low = k >= 0 && Math.floor(k / 4) === r && this.isOutputLow(cols[k % 4]);
      const i = pinInfo(rows[r]);
      if (this.ports[i.port].pinState(i.bit) !== avr.PinState.Low &&
          this.ports[i.port].pinState(i.bit) !== avr.PinState.High) {
        this.ports[i.port].setPin(i.bit, !low);
      }
    }
  }

  // --- simulation control -------------------------------------------------
  run(ms) {
    let left = ms * 1000 * US;
    while (left > 0) {
      const cpu = this.cpu, before = cpu.cycles;
      avr.avrInstruction(cpu); cpu.tick();
      left -= cpu.cycles - before;
      if (this.rebootRequested) {               // watchdog reset happened
        this.rebootRequested = false; this.resets++;
        this.powerOn(true);
      }
    }
  }
  ms() { return this.cpu.cycles / (1000 * US); }
  setDistance(name, cm) { this.distance[name] = cm; }
  pressKey(key, holdMs = 150, gapMs = 150) {
    this.pressedKey = key; this.updateKeypad(); this.run(holdMs);
    this.pressedKey = null; this.updateKeypad(); this.run(gapMs);
  }
  typeKeys(str) { for (const k of str) this.pressKey(k); }
  newSerial() { const s = this.serial.slice(this.serialRead); this.serialRead = this.serial.length; return s; }
  lcdText() { return [this.lcd.line(0), this.lcd.line(1)]; }
  servoAngle(pin) {
    const e = this.edges[pin];
    if (!e || e.highUs === null) return null;
    return Math.round((e.highUs - 544) * 180 / (2400 - 544));   // Servo.h defaults
  }
  srBit(bit) { return (this.sr.out >> bit) & 1; }
}

// ---------------------------------------------------------------------------
// Tiny test reporter
// ---------------------------------------------------------------------------
class Reporter {
  constructor(title) { this.title = title; this.results = []; }
  check(id, description, expected, actual, pass) {
    this.results.push({ id, description, expected, actual: String(actual), pass: !!pass });
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${description}\n        expected: ${expected}\n        actual:   ${actual}`);
  }
  summary() {
    const failed = this.results.filter(r => !r.pass).length;
    console.log(`\n${this.title}: ${this.results.length - failed}/${this.results.length} passed`);
    return failed;
  }
  markdown() {
    let md = `| ID | Test | Expected | Actual | Result |\n|---|---|---|---|---|\n`;
    for (const r of this.results) {
      md += `| ${r.id} | ${r.description} | ${r.expected} | ${r.actual.replace(/\|/g, '\\|')} | ${r.pass ? 'PASS' : '**FAIL**'} |\n`;
    }
    return md;
  }
}

module.exports = { Board, Reporter, US };
