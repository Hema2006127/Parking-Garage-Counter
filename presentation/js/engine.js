/* ==========================================================================
   Presentation engine
   - scales the 1600x900 stage to the window
   - scene navigation (keys, buttons, hash), beats, timed reveals, autoplay
   - per-scene hooks for the cinematic sequences and interactive widgets
   ========================================================================== */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const stage = $('#stage'), scenes = $$('.scene'), N = scenes.length;
  const { City, Dust, Model, Panel, Garage, wait } = VIS;
  const two = n => String(n).padStart(2, '0');

  /* ---------- scale ---------- */
  function fit() { stage.style.setProperty('--s', Math.min(innerWidth / 1600, innerHeight / 900)); }
  addEventListener('resize', fit); fit();

  /* ---------- prep: split titles into letters, normalise trace lengths ---------- */
  $$('.split').forEach(h => {
    let i = 0;
    h.innerHTML = h.innerHTML.split(/(<br>)/).map(part => part === '<br>' ? part :
      [...part].map(c => c === ' ' ? ' ' : `<span class="ch" style="animation-delay:${(0.25 + i++ * 0.06).toFixed(2)}s">${c}</span>`).join('')).join('');
  });
  $$('.trace.draw').forEach(p => { p.setAttribute('pathLength', '1'); p.style.setProperty('--len', '1'); });

  /* ---------- scene-scoped timers ---------- */
  let timers = [];
  const T = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
  const every = (fn, ms) => { const id = setInterval(fn, ms); timers.push(-id); return id; };
  const clearTimers = () => { timers.forEach(id => id < 0 ? clearInterval(-id) : clearTimeout(id)); timers = []; };

  /* ---------- state ---------- */
  const SHOW_ALL = /[?&]all\b/.test(location.search);   // index.html?all#scene shows every beat (review mode)
  let idx = -1, beat = 0, started = false;
  const cur = () => scenes[idx];
  const beatsOf = s => Math.max(0, ...$$('[data-beat]', s).map(e => +e.dataset.beat));

  /* ---------- HUD ---------- */
  const speaker = $('#speaker'), counter = $('#counter'), progress = $('#progress');
  function hud(s) {
    const who = s.dataset.speaker;
    speaker.classList.toggle('show', !!who);
    if (who) { $('b', speaker).textContent = who; $('span', speaker).textContent = s.dataset.role || ''; }
    counter.textContent = idx ? `${two(idx)} / ${two(N - 1)}` : '';
    progress.style.width = (idx / (N - 1) * 100) + '%';
  }

  /* ---------- navigation ---------- */
  function go(i, opts = {}) {
    i = Math.max(0, Math.min(N - 1, i));
    if (i === idx && !opts.force) return;
    const old = cur();
    clearTimers();
    if (old) { old.classList.remove('active', 'run'); hooks[old.id]?.leave?.(old); }
    idx = i; beat = 0;
    const s = cur();
    // reset reveals
    $$('[data-at],[data-beat]', s).forEach(e => e.classList.remove('on'));
    $$('[data-out]', s).forEach(e => e.classList.remove('gone'));
    $$('.hbar i[data-w]', s).forEach(e => { e.style.width = '0'; });
    s.classList.toggle('back', !!opts.back);
    void s.offsetWidth;                                  // restart CSS animations
    s.classList.add('active');
    if (!s.hasAttribute('data-norun')) s.classList.add('run');
    // backgrounds + sound
    City.show(s.dataset.bg === 'city');
    Dust.show(s.dataset.bg === 'dust');
    if (s.dataset.bg !== 'city') SFX.city(false);
    SFX.pad(+(s.dataset.music || 0));
    // timed reveals
    $$('[data-at]', s).forEach(e => T(() => e.classList.add('on'), +e.dataset.at));
    $$('[data-out]', s).forEach(e => T(() => e.classList.add('gone'), +e.dataset.out));
    $$('.hbar i[data-w]', s).forEach(e => T(() => { e.style.width = e.dataset.w; }, 350));
    if (opts.back || SHOW_ALL) { beat = beatsOf(s); $$('[data-beat]', s).forEach(e => e.classList.add('on')); }
    if (s.dataset.auto) T(() => next(), +s.dataset.auto);
    hud(s);
    applyTheme();
    try { history.replaceState(null, '', '#' + s.id); } catch (e) { /* file:// or sandboxed frame */ }
    hooks[s.id]?.enter?.(s, opts);
  }
  function next() {
    if (!started) return begin();
    const s = cur(), max = beatsOf(s);
    if (beat < max) {
      beat++;
      $$(`[data-beat="${beat}"]`, s).forEach(e => e.classList.add('on'));
      SFX.blip(1400, 0.05, 0.04);
      hooks[s.id]?.beat?.(beat, s);
      return;
    }
    if (idx < N - 1) { SFX.whoosh(0.7); go(idx + 1); }
  }
  function prev() { if (idx > 1) go(idx - 1, { back: true }); }
  function begin() {
    SFX.init(); SFX.setMuted(muted);
    started = true;
    go(idx <= 0 ? 1 : idx, { force: true });
  }

  /* ---------- input ---------- */
  addEventListener('keydown', e => {
    const t = e.target instanceof Element ? e.target : document.body;
    if (t.matches('input,textarea')) return;      // sliders keep their arrow keys
    SFX.init();
    switch (e.key) {
      case 'ArrowRight': case 'PageDown': case ' ': case 'Enter':
        if (e.key === 'Enter' && t.closest('button')) return;
        e.preventDefault(); next(); break;
      case 'ArrowLeft': case 'PageUp': e.preventDefault(); prev(); break;
      case 'Home': if (started) go(1); break;
      case 'End': if (started) go(N - 1); break;
      case 'f': case 'F': fullscreen(); break;
      case 'm': case 'M': toggleMute(); break;
      case 'l': case 'L': toggleTheme(); break;
    }
  });
  $$('input[type=range]').forEach(r => r.addEventListener('change', () => r.blur()));
  $('#start').addEventListener('click', () => begin());
  $('#bNext').addEventListener('click', e => { e.stopPropagation(); next(); });
  $('#bPrev').addEventListener('click', e => { e.stopPropagation(); prev(); });
  $('#bFull').addEventListener('click', e => { e.stopPropagation(); fullscreen(); });
  $('#bMute').addEventListener('click', e => { e.stopPropagation(); toggleMute(); });
  addEventListener('pointerdown', () => SFX.init(), { capture: true });

  function fullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.();
  }
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  let muted = store.get('sp-muted') === '1';
  function toggleMute() {
    muted = !muted; store.set('sp-muted', muted ? '1' : '0');
    SFX.setMuted(muted); $('#bMute').classList.toggle('off', muted);
    $('#bMute').setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
  }
  $('#bMute').classList.toggle('off', muted);

  // light mode: the presenter slides turn light; the cinematic night scenes stay dark
  let light = /[?&]light\b/.test(location.search) || store.get('sp-theme') === 'light';
  function applyTheme() {
    const s = cur();
    stage.classList.toggle('light', light);
    stage.classList.toggle('light-scene', light && !!s && (s.classList.contains('slide') || s.classList.contains('divider')));
    $('#bTheme').classList.toggle('off', light);
    $('#bTheme').setAttribute('aria-label', light ? 'Dark mode' : 'Light mode');
  }
  function toggleTheme() { light = !light; store.set('sp-theme', light ? 'light' : 'dark'); applyTheme(); }
  $('#bTheme').addEventListener('click', e => { e.stopPropagation(); toggleTheme(); });

  // hide the cursor when idle
  let idleT;
  function wake() { document.body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add('idle'), 2500); }
  addEventListener('mousemove', wake); wake();

  /* ======================================================================
     HOOKS
     ====================================================================== */
  const hooks = {};

  // --- intro -------------------------------------------------------------
  hooks.night = {
    enter() {
      City.setCalm(false); City.fly('wide', 0); City.start();
      SFX.city(true); SFX.whoosh(2.4);
      T(() => City.fly('approach', 7500), 200);
      T(() => { City.fly('garage', 5200); SFX.whoosh(3); }, 7800);
    },
  };
  hooks.flashback = {
    enter(s) {
      const g = $('.fb-traces', s), led = $('.led-core', s);
      g.setAttribute('opacity', '0'); led.classList.remove('on'); s.classList.remove('run');
      City.setCalm(false); City.fly('garage', 0); City.start();
      T(() => { City.freeze(); SFX.whoosh(1.1, false); SFX.city(false); }, 500);
      T(() => { flash(); SFX.impact(); City.show(false); }, 1900);
      T(() => { led.classList.add('on'); SFX.signal(); }, 2100);
      T(() => { g.setAttribute('opacity', '1'); s.classList.add('run'); SFX.data(); }, 4000);
    },
    leave(s) { $('.led-core', s).classList.remove('on'); },
  };
  hooks.chip = {
    enter() { [1200, 2600, 4000, 5400, 6800].forEach(ms => T(() => SFX.data(), ms)); },
  };
  hooks.team = {
    enter(s) {
      const solos = $$('.solo', s);
      solos.forEach(e => e.classList.remove('show'));
      solos.forEach((e, i) => T(() => { e.classList.add('show'); SFX.blip(660 * Math.pow(1.122, i), 0.25, 0.06, 'triangle'); }, 300 + i * 1550));
      T(() => SFX.signal(), 8200);
    },
  };
  hooks.title = {
    enter(s) {
      SFX.reveal();
      const l = $('.hline', s); l.classList.remove('on'); T(() => l.classList.add('on'), 1800);
    },
  };
  function flash() { const f = $('#flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }

  // --- Ibrahim: gates + LEDs ------------------------------------------------
  const ledModel = Model(10, 2);
  const ledPanel = Panel($('#ledPanel'), ledModel);
  const occ = $('#occ');
  occ.addEventListener('input', () => { ledModel.cur = +occ.value; ledModel.change(); $('#occLbl').textContent = `${two(ledModel.cur)} / 10`; });
  occ.dispatchEvent(new Event('input'));
  let gateBusy = false;
  $('#gateGo').addEventListener('click', async () => {
    if (gateBusy) return; gateBusy = true;
    const car = $('#gateCar'), arm = $('#gateSvg .arm'), ang = $('#angle');
    const move = (x, ms) => new Promise(r => { car.style.transition = `transform ${ms}ms ease`; car.style.transform = `translateX(${x}px)`; setTimeout(r, ms); });
    car.style.transition = 'none'; car.style.transform = 'translateX(-140px)';
    await wait(40);
    await move(80, 1200);
    if (ledModel.canEnter()) {
      ledPanel.show('ENTRY ALLOWED', 'Welcome!'); SFX.buzzer('ok');
      arm.style.transform = 'rotate(-90deg)'; ang.textContent = 'SERVO 90° · OPEN';
      await wait(800); await move(700, 1400);
      ledModel.enter(); occ.value = ledModel.cur; $('#occLbl').textContent = `${two(ledModel.cur)} / 10`;
      await wait(600); arm.style.transform = 'none'; ang.textContent = 'SERVO 0° · CLOSED';
    } else {
      ledPanel.show('GARAGE FULL', 'Please wait'); SFX.buzzer('full');
      ang.textContent = 'SERVO 0° · STAYS CLOSED';
      await wait(2000); await move(-140, 1000); ang.textContent = 'SERVO 0° · CLOSED';
    }
    await wait(300); gateBusy = false;
  });

  // --- Ibrahim: buzzer --------------------------------------------------------
  $$('#buzzer .row[data-tone]').forEach(row => $('button', row).addEventListener('click', () => {
    SFX.init();
    const ms = SFX.buzzer(row.dataset.tone);
    row.classList.add('playing'); setTimeout(() => row.classList.remove('playing'), ms + 150);
  }));

  // --- Ibrahim: admin ---------------------------------------------------------
  const admModel = Model(10, 7); admModel.ent = 23; admModel.ext = 16; admModel.save();
  const adm = Panel($('#adminPanel'), admModel);
  let admBusy = false;
  const admRun = async seq => { if (admBusy) return; admBusy = true; SFX.init(); await adm.press(seq); admBusy = false; };
  $('#admLogin').addEventListener('click', () => admRun(adm.scr === 'OFF' ? 'A1234#' : 'D'));
  $('#admCap').addEventListener('click', () => admRun((adm.scr === 'MENU' ? '' : adm.scr === 'OFF' ? 'A1234#' : 'DA1234#') + '115#'));
  $('#admBad').addEventListener('click', () => admRun((adm.scr === 'OFF' ? '' : 'D') + 'A9999#'));
  $('#admExit').addEventListener('click', () => admRun('D'));

  // --- Ahmed: EEPROM ----------------------------------------------------------
  const LABELS = ['MAGIC', 'VER', 'CAP', 'CARS', 'ENT·0', 'ENT·1', 'ENT·2', 'ENT·3', 'EXIT·0', 'EXIT·1', 'EXIT·2', 'EXIT·3', 'CHK'];
  const eeBox = $('#eeBytes');
  eeBox.innerHTML = LABELS.map(l => `<div class="byte"><b>--</b><small>${l}</small></div>`).join('');
  const eeCells = $$('.byte', eeBox);
  // byte layout and checksum exactly as StoredData / calcChecksum() in sketch.ino
  function eeImage(d) {
    const b = [0x5A, 1, d.cap, d.cur, ...[0, 8, 16, 24].map(s => (d.ent >>> s) & 255), ...[0, 8, 16, 24].map(s => (d.ext >>> s) & 255)];
    let sum = 0; for (const x of b) sum = (((sum << 1) | (sum >> 7)) & 255) ^ x;
    return [...b, sum];
  }
  const ee = { cap: 10, cur: 6, ent: 41, ext: 35 };
  let eeStored = eeImage(ee);
  function eeShow(changed = []) {
    eeStored.forEach((v, i) => { eeCells[i].querySelector('b').textContent = v.toString(16).toUpperCase().padStart(2, '0'); eeCells[i].classList.toggle('w', changed.includes(i)); });
  }
  function eeSave(msg) {
    const img = eeImage(ee), changed = [];
    img.forEach((v, i) => { if (v !== eeStored[i]) changed.push(i); });
    eeStored = img; eeShow(changed);
    $('#eeOut').innerHTML = msg || (changed.length ? `<em>${changed.length} bytes written</em> — the other ${13 - changed.length} untouched.` : '<em>0 bytes written</em> — nothing changed.');
    if (changed.length) SFX.data();
  }
  $('#eeCar').addEventListener('click', () => {
    if (ee.cur >= ee.cap) { $('#eeOut').innerHTML = 'Garage full — entry refused, <em>nothing to save.</em>'; SFX.buzzer('full'); return; }
    ee.cur++; ee.ent++; eeSave();
  });
  $('#eeIdle').addEventListener('click', () => eeSave());
  $('#eeReset').addEventListener('click', () => { Object.assign(ee, { cap: 10, cur: 6, ent: 41, ext: 35 }); eeStored = eeImage(ee); eeShow(); $('#eeOut').innerHTML = '&nbsp;'; });
  eeShow();
  hooks.eeprom = { enter() { $('#eeReset').click(); } };

  // --- Ahmed: serial terminal -------------------------------------------------
  const LOG = [
    '=== Smart Parking Management System ===',
    '[EEPROM] valid data restored',
    '[ENTRANCE] vehicle detected at 32 cm',
    '[ENTRANCE] IDLE -> GATE_OPEN',
    '[ENTRANCE] barrier OPEN',
    '[ENTRANCE] sensor clear at >200 cm',
    '[ENTRANCE] GATE_OPEN -> CLOSING',
    '[EEPROM] saved, bytes written: 3',
    '[COUNT] vehicle entered -> parked 8/10, available 2, entries 24, exits 16',
    '[ENTRANCE] barrier CLOSED',
    '[KEYPAD] A',
    '[ADMIN] password requested',
    '[KEYPAD] *', '[KEYPAD] *', '[KEYPAD] *', '[KEYPAD] *', '[KEYPAD] #',
    '[ADMIN] access granted',
  ];
  hooks.serial = {
    enter() {
      const out = $('#termOut'); out.innerHTML = '';
      let li = 0, ci = 0, line = null;
      const caret = document.createElement('span'); caret.className = 'caret';
      every(() => {
        if (li >= LOG.length) return;
        if (!line) {
          line = document.createElement('div'); out.appendChild(line); ci = 0;
          if (out.children.length > 13) out.removeChild(out.firstChild);
        }
        const text = LOG[li]; ci = Math.min(text.length, ci + 3);
        line.innerHTML = text.slice(0, ci).replace(/^(\[[A-Z]+\])/, '<span class="t">$1</span>');
        line.appendChild(caret);
        if (ci % 6 === 0) SFX.type();
        if (ci >= text.length) { li++; line = null; }
      }, 28);
    },
  };

  // --- Taha: detection with hysteresis ---------------------------------------
  const dist = $('#dist'); let det = { present: false, cnt: 0 };
  const dShow = () => {
    const d = +dist.value;
    $('#dVal').textContent = d + ' cm';
    $('#dZone').textContent = d < 50 ? 'UNDER 50 cm' : d > 70 ? 'OVER 70 cm' : '50–70 cm · HOLD';
    $('#dCount').textContent = det.present ? `${det.cnt} / 5 to clear` : `${det.cnt} / 3 to detect`;
    $('#dState').textContent = det.present ? 'VEHICLE PRESENT' : 'NO VEHICLE';
    $('#dState').style.color = det.present ? 'var(--g)' : '';
  };
  dist.addEventListener('input', dShow);
  hooks.detect = {
    enter() {
      det = { present: false, cnt: 0 }; dist.value = 120; dShow();
      // one reading per tick, slowed 4x (240 ms instead of 60 ms) so it is visible
      every(() => {
        const d = +dist.value;
        if (!det.present) { det.cnt = d < 50 ? det.cnt + 1 : 0; if (det.cnt >= 3) { det.present = true; det.cnt = 0; SFX.blip(1200, 0.06, 0.06); } }
        else { det.cnt = d > 70 ? det.cnt + 1 : 0; if (det.cnt >= 5) { det.present = false; det.cnt = 0; SFX.blip(700, 0.06, 0.06); } }
        dShow();
      }, 240);
    },
  };
  $('#detect .note').textContent += ' The demo here is slowed down 4× so you can follow it.';

  // --- Taha: state machine ---------------------------------------------------
  let smRun = 0;
  async function smPlay(seq) {
    const id = ++smRun, svg = $('#smSvg');
    for (const [st, ed, snd] of seq) {
      if (id !== smRun) return;
      $$('.st', svg).forEach(e => e.classList.toggle('lit', e.dataset.s === st));
      $$('.ed', svg).forEach(e => e.classList.toggle('lit', e.dataset.e === ed));
      if (snd) SFX.buzzer(snd); else SFX.blip(1000, 0.04, 0.05);
      await wait(1100);
    }
  }
  $('#smOk').addEventListener('click', () => smPlay([['IDLE'], ['GATE_OPEN', 'i-o', 'ok'], ['CLOSING', 'o-c'], ['COOLDOWN', 'c-w'], ['IDLE', 'w-i']]));
  $('#smFull').addEventListener('click', () => smPlay([['IDLE'], ['DENIED', 'i-d', 'full'], ['DENIED'], ['IDLE', 'd-i']]));
  hooks.sm = { enter() { smRun++; $$('#smSvg .lit').forEach(e => e.classList.remove('lit')); $('#smSvg [data-s="IDLE"]').classList.add('lit'); } };

  // --- Taha: millis timeline + loop ring -------------------------------------
  const TASKS = [['read', '#39FF88'], ['in', '#2fd477'], ['out', '#28b866'], ['gates', '#7ee8ab'], ['keys', '#5bc8ff'], ['buzz', '#ffd23f'], ['LEDs', '#ff9f5a'], ['LCD', '#c8ffda']];
  $('#tlGood').innerHTML = [0, 1, 2].map(() => TASKS.map(([n, c]) => `<i style="flex:1;background:${c}">${n}</i>`).join('')).join('');
  const RING = ['read one sensor', 'handleVehicleEntry()', 'handleVehicleExit()', 'controlEntranceGate()', 'controlExitGate()', 'handleKeypad()', 'handleBuzzer()', 'updateLEDIndicators()', 'updateLCD()'];
  const ring = $('#ring');
  ring.innerHTML = RING.map(t => `<div class="ring-item">${t}</div>`).join('') + '<div class="ring-back">↻ BACK TO STEP 1 — FOREVER</div>';
  hooks.loop = {
    enter() {
      const items = $$('.ring-item', ring); let k = 0;
      every(() => { items.forEach((e, i) => e.classList.toggle('lit', i === k % items.length)); k++; }, 420);
    },
  };

  // --- Abdulaziz: demo -------------------------------------------------------
  const dmModel = Model(10, 3);
  const dmPanel = Panel($('#demoPanel'), dmModel);
  const dmLog = s => { $('#dmLog').textContent = '> ' + s; };
  const dmGar = Garage($('#demoSvg'), dmModel, dmPanel, dmLog);
  $('#dmIn').addEventListener('click', () => { SFX.init(); dmGar.enter(); });
  $('#dmOut').addEventListener('click', () => { SFX.init(); dmGar.exit(); });
  $('#dmFill').addEventListener('click', () => { dmModel.cur = dmModel.cap - 1; dmModel.change(); dmLog('9/10 — one space left'); });
  $('#dmReset').addEventListener('click', () => { dmModel.cur = 3; dmModel.ent = 0; dmModel.ext = 0; dmModel.change(); dmLog('reset to 3/10'); });

  // --- outro -------------------------------------------------------------------
  hooks.status = { enter() { [900, 2400, 3900, 5400].forEach(ms => T(() => SFX.signal(), ms)); } };
  hooks.journey = {
    enter(s) {
      const svg = $('.jr', s), led = $('.led-core', s);
      svg.style.opacity = '1'; led.classList.remove('on');
      SFX.data();
      T(() => { svg.style.opacity = '0'; led.classList.add('on'); SFX.signal(); }, 1400);
      T(() => {
        flash(); SFX.impact(); led.classList.remove('on');
        City.setCalm(true); City.fly('garage', 0); City.start(); City.show(true); SFX.city(true);
      }, 3600);
      T(() => { City.fly('wide', 6500); SFX.whoosh(4); }, 4000);
    },
    leave() { City.show(false); SFX.city(false); },
  };
  let last = null;
  hooks.decision = {
    enter() {
      if (!last) {
        const m = Model(10, 7);
        const p = Panel($('#lastPanel'), m);
        last = { m, p, g: Garage($('#lastSvg'), m, p) };
      }
      if (!last.g.busy.in) { last.m.cur = 7; last.m.change(); }
      T(() => last.g.enter({ think: 3000, hold: 900 }), 200);
      T(() => SFX.signal(), 11000);
    },
  };
  hooks.thanks = { enter() { SFX.reveal(); } };

  /* ---------- boot ---------- */
  const fromHash = scenes.findIndex(s => '#' + s.id === location.hash);
  if (fromHash > 0) { started = true; go(fromHash, { force: true }); }
  else go(0, { force: true });

  // small API for testing / console use
  window.DECK = { go, next, prev, get index() { return idx; }, get beat() { return beat; }, scenes, N };
})();
