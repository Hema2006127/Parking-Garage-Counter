/* ==========================================================================
   Visual components
   - City   : aerial night city + crowded garage (canvas, shared background)
   - Dust   : drifting particle network (canvas, shared background)
   - Model  : parking counter + "EEPROM" (same rules as sketch.ino)
   - Panel  : LCD 16x2 + keypad admin menu (same screens as sketch.ino)
   - Garage : top-down garage with gates and animated cars (SVG)
   ========================================================================== */
window.VIS = (() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const ease = k => k < .5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const two = n => String(n).padStart(2, '0');

  /* ------------------------------------------------------------------ CITY */
  const City = (() => {
    const cv = document.getElementById('city'), g = cv.getContext('2d');
    cv.width = 1600; cv.height = 900;
    const rnd = mulberry(34);
    const B = 170, R = 54, P = B + R, COLS = 16, ROWS = 10, W = COLS * P + R, H = ROWS * P + R;
    const GC = 10, GR = 6, gx = R + GC * P, gy = R + GR * P;          // the garage block
    const blocks = [];
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
      if (c === GC && r === GR) continue;
      const x = R + c * P, y = R + r * P, roofs = [], win = [];
      const n = 2 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) {
        const w = 40 + rnd() * 90, h = 40 + rnd() * 90;
        roofs.push([x + 8 + rnd() * (B - w - 16), y + 8 + rnd() * (B - h - 16), w, h, 14 + Math.floor(rnd() * 14)]);
      }
      for (let i = 0; i < 26; i++) win.push([x + 6 + rnd() * (B - 12), y + 6 + rnd() * (B - 12), rnd() < .7 ? '255,214,140' : '190,255,220', .25 + rnd() * .6]);
      blocks.push({ x, y, roofs, win, beacon: rnd() < .18 ? [x + 20 + rnd() * 120, y + 20 + rnd() * 120, rnd() * 6] : null });
    }
    const cars = [];
    for (let i = 0; i < 190; i++) {
      const h = rnd() < .55, k = Math.floor(rnd() * ((h ? ROWS : COLS) + 1)), dir = rnd() < .5 ? 1 : -1;
      cars.push({ h, k, dir, pos: rnd() * (h ? W : H), v: (55 + rnd() * 70) * dir });
    }
    // garage interior: 2 rows x 8 slots, all taken + 4 cars circling the aisle
    const slots = [];
    for (let i = 0; i < 8; i++) { slots.push([gx + 6 + i * 19.75, gy + 10, i]); slots.push([gx + 6 + i * 19.75, gy + B - 52, i + 8]); }
    const carCol = ['#d9e3de', '#5b8cff', '#ff7a59', '#9be36b', '#c9c9c9', '#ffd166', '#5f6f68'];
    const loop = { x: gx + 22, y: gy + 64, w: B - 44, h: B - 128 };
    const circ = [0, .25, .5, .75].map(s => ({ s }));

    const cam = { x: W / 2, y: H / 2, s: .42, r: -.06 };
    let tw = null, raf = 0, frozen = false, calm = false, last = 0, t0 = performance.now();
    const SHOTS = {
      wide:     { x: W / 2, y: H / 2, s: .42, r: -.06 },
      approach: { x: gx + B / 2 - 160, y: gy + B / 2 - 60, s: 1.25, r: .02 },
      garage:   { x: gx + B / 2, y: gy + B / 2, s: 4.6, r: 0 },
    };
    function fly(name, ms) {
      const to = SHOTS[name];
      if (!ms || reduce) { Object.assign(cam, to); tw = null; return; }
      tw = { from: { ...cam }, to, t: performance.now(), ms };
    }
    function loopPos(s) {
      const { x, y, w, h } = loop, per = 2 * (w + h); let d = (s % 1) * per;
      if (d < w) return [x + d, y, 0]; d -= w;
      if (d < h) return [x + w, y + d, Math.PI / 2]; d -= h;
      if (d < w) return [x + w - d, y + h, Math.PI]; d -= w;
      return [x, y + h - d, -Math.PI / 2];
    }
    function carShape(x, y, ang, col, len = 14, wid = 7) {
      g.save(); g.translate(x, y); g.rotate(ang);
      g.fillStyle = col; g.beginPath(); g.roundRect(-len / 2, -wid / 2, len, wid, 2); g.fill();
      g.fillStyle = 'rgba(140,200,255,.5)'; g.fillRect(len / 2 - 5, -wid / 2 + 1, 2, wid - 2);
      g.restore();
    }
    function draw(now) {
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      if (tw) {
        const k = Math.min(1, (now - tw.t) / tw.ms), e = ease(k);
        for (const p of ['x', 'y', 's', 'r']) cam[p] = tw.from[p] + (tw.to[p] - tw.from[p]) * e;
        if (k >= 1) tw = null;
      }
      const time = (now - t0) / 1000;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#030504'; g.fillRect(0, 0, 1600, 900);
      g.translate(800, 450); g.rotate(cam.r); g.scale(cam.s, cam.s); g.translate(-cam.x, -cam.y);
      // roads
      g.fillStyle = '#0a100c'; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1.2; g.setLineDash([10, 12]);
      g.beginPath();
      for (let r = 0; r <= ROWS; r++) { g.moveTo(0, r * P + R / 2); g.lineTo(W, r * P + R / 2); }
      for (let c = 0; c <= COLS; c++) { g.moveTo(c * P + R / 2, 0); g.lineTo(c * P + R / 2, H); }
      g.stroke(); g.setLineDash([]);
      // blocks
      for (const b of blocks) {
        g.fillStyle = '#0b130f'; g.fillRect(b.x, b.y, B, B);
        for (const [x, y, w, h, l] of b.roofs) { g.fillStyle = `rgb(${l},${l + 10},${l + 5})`; g.fillRect(x, y, w, h); }
        for (const [x, y, c, a] of b.win) { g.fillStyle = `rgba(${c},${a})`; g.fillRect(x, y, 2.2, 2.2); }
        if (b.beacon && Math.sin(time * 2 + b.beacon[2]) > .6) { g.fillStyle = 'rgba(255,70,60,.95)'; g.beginPath(); g.arc(b.beacon[0], b.beacon[1], 2.4, 0, 7); g.fill(); }
      }
      // garage
      g.fillStyle = '#0c1a12'; g.fillRect(gx, gy, B, B);
      g.strokeStyle = 'rgba(57,255,136,.55)'; g.lineWidth = 2; g.strokeRect(gx + 1, gy + 1, B - 2, B - 2);
      g.strokeStyle = 'rgba(230,240,235,.35)'; g.lineWidth = .8;
      for (const [x, y, i] of slots) {
        g.strokeRect(x, y, 18, 42);
        carShape(x + 9, y + 21, Math.PI / 2, carCol[i % carCol.length], 30, 14);
      }
      circ.forEach((c, i) => {
        if (!frozen) c.s += dt * .045;
        const [x, y, a] = loopPos(c.s);
        carShape(x, y, a, carCol[(i + 3) % carCol.length], 28, 13);
        if (!calm && cam.s > 2.5 && Math.sin(time * 3 + i) > 0) { g.fillStyle = 'rgba(255,90,79,.9)'; g.font = '700 10px Orbitron, sans-serif'; g.fillText('?', x - 3, y - 12); }
      });
      // FULL sign at the entrance
      const blink = calm || Math.sin(time * 4) > -.2;
      g.fillStyle = calm ? 'rgba(57,255,136,.95)' : blink ? 'rgba(255,90,79,.95)' : 'rgba(120,30,26,.8)';
      g.fillRect(gx - 34, gy + B / 2 - 9, 30, 18);
      g.fillStyle = calm ? '#050807' : '#fff'; g.font = '700 8px Orbitron, sans-serif'; g.fillText(calm ? 'OPEN' : 'FULL', gx - 32, gy + B / 2 + 3);
      // traffic (additive light)
      g.globalCompositeOperation = 'lighter';
      for (const c of cars) {
        if (!frozen) { c.pos += c.v * dt; const L = c.h ? W : H; if (c.pos < -20) c.pos += L + 40; if (c.pos > L + 20) c.pos -= L + 40; }
        const lane = c.k * P + R / 2 + (c.dir > 0 ? 10 : -10);
        const x = c.h ? c.pos : lane, y = c.h ? lane : c.pos;
        const fx = c.h ? c.dir * 7 : 0, fy = c.h ? 0 : c.dir * 7;
        g.fillStyle = 'rgba(255,245,220,.85)'; g.beginPath(); g.arc(x + fx, y + fy, 2.2, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,240,200,.12)'; g.beginPath(); g.arc(x + fx * 2.4, y + fy * 2.4, 7, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,60,50,.8)'; g.beginPath(); g.arc(x - fx, y - fy, 1.8, 0, 7); g.fill();
      }
      g.globalCompositeOperation = 'source-over';
      if (!frozen) raf = requestAnimationFrame(draw); else raf = 0;
    }
    function start() { frozen = false; cv.classList.remove('freeze'); if (!raf) { last = performance.now(); raf = requestAnimationFrame(draw); } }
    function stop() { cancelAnimationFrame(raf); raf = 0; }
    function freeze() { frozen = true; cv.classList.add('freeze'); }
    function show(on) { cv.classList.toggle('show', on); if (!on) setTimeout(() => { if (!cv.classList.contains('show')) stop(); }, 1500); }
    const setCalm = v => { calm = v; };
    return { start, stop, freeze, fly, show, setCalm };
  })();

  /* ----------------------------------------------------------- PARTICLES */
  const Dust = (() => {
    const cv = document.getElementById('particles'), g = cv.getContext('2d');
    cv.width = 1600; cv.height = 900;
    const rnd = mulberry(7), pts = [];
    for (let i = 0; i < 70; i++) pts.push({ x: rnd() * 1600, y: rnd() * 900, vx: (rnd() - .5) * 12, vy: (rnd() - .5) * 12 });
    let raf = 0, last = 0;
    function draw(now) {
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      g.clearRect(0, 0, 1600, 900);
      for (const p of pts) { p.x = (p.x + p.vx * dt + 1600) % 1600; p.y = (p.y + p.vy * dt + 900) % 900; }
      g.lineWidth = 1;
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[i].x - pts[j].x, dy = pts[i].y - pts[j].y, d = dx * dx + dy * dy;
        if (d < 22000) { g.strokeStyle = `rgba(57,255,136,${(1 - d / 22000) * .25})`; g.beginPath(); g.moveTo(pts[i].x, pts[i].y); g.lineTo(pts[j].x, pts[j].y); g.stroke(); }
      }
      g.fillStyle = 'rgba(57,255,136,.8)';
      for (const p of pts) { g.beginPath(); g.arc(p.x, p.y, 1.6, 0, 7); g.fill(); }
      raf = requestAnimationFrame(draw);
    }
    function show(on) {
      cv.classList.toggle('show', on);
      if (on && !raf && !reduce) { last = performance.now(); raf = requestAnimationFrame(draw); }
      if (!on) setTimeout(() => { if (!cv.classList.contains('show')) { cancelAnimationFrame(raf); raf = 0; } }, 1500);
    }
    return { show };
  })();

  /* --------------------------------------------------------------- MODEL */
  // Same counting rules as sketch.ino. ee = the saved EEPROM copy.
  function Model(cap = 10, cur = 0) {
    const m = { cap, cur, ent: 0, ext: 0, ee: null, listeners: [] };
    m.canEnter = () => m.cur < m.cap;
    m.canExit = () => m.cur > 0;
    m.save = () => { m.ee = { cap: m.cap, cur: m.cur, ent: m.ent, ext: m.ext }; };
    m.change = () => { m.save(); m.listeners.forEach(f => f()); };
    m.enter = () => { if (!m.canEnter()) return false; m.cur++; m.ent++; m.change(); return true; };
    m.exit = () => { if (!m.canExit()) return false; m.cur--; m.ext++; m.change(); return true; };
    m.restore = () => { if (m.ee) Object.assign(m, m.ee); m.listeners.forEach(f => f()); };
    m.save();
    return m;
  }

  /* --------------------------------------------------------------- PANEL */
  // LCD + optional LEDs + keypad admin menu, same texts as the firmware.
  const MENU = ['1 Set capacity', '2 Reset stats', '3 Total entries', '4 Total exits', '5 Reset count', '6 Restart', 'D Exit'];
  function Panel(root, model, opts = {}) {
    const l1 = root.querySelector('.lcd div:first-child'), l2 = root.querySelector('.lcd div:last-child');
    const leds = root.querySelectorAll('.led');
    const p = { msg: null, msgT: 0, scr: 'OFF', act: null, inp: '', lastKey: 0, menuT: 0, frozen: null };
    const pad = s => (s + ' '.repeat(16)).slice(0, 16);
    p.show = (a, b) => { p.msg = [a, b]; p.msgT = performance.now(); };
    p.lines = () => {
      if (p.frozen) return p.frozen;
      if (p.msg && performance.now() - p.msgT < 2000) return p.msg;
      p.msg = null;
      switch (p.scr) {
        case 'PASS': return ['ENTER PASSWORD', 'Pass: ' + '*'.repeat(p.inp.length)];
        case 'MENU': return ['ADMIN MENU (1-6)', MENU[Math.floor((performance.now() - p.menuT) / 1500) % MENU.length]];
        case 'CAP': return ['SET CAPACITY ' + two(model.cap), 'New 1-99: ' + p.inp + '_'];
        case 'CONFIRM': return [{ STATS: 'RESET STATS?', COUNT: 'RESET COUNT?', RESTART: 'RESTART?' }[p.act], '#=Yes    *=No'];
        case 'ENT': return ['TOTAL ENTRIES', String(model.ent)];
        case 'EXT': return ['TOTAL EXITS', String(model.ext)];
      }
      const av = model.cap - model.cur;
      return ['Parking: ' + two(model.cur) + '/' + two(model.cap), av === 0 ? 'GARAGE FULL' : 'Available: ' + two(av)];
    };
    p.render = () => {
      const [a, b] = p.lines(); l1.textContent = pad(a); l2.textContent = pad(b);
      if (leds.length) {
        const av = model.cap - model.cur, on = av === 0 ? 'r' : av * 2 > model.cap ? 'g' : 'y';
        leds.forEach(l => l.classList.toggle('on', l.classList.contains(on)));
      }
      if (p.scr !== 'OFF' && performance.now() - p.lastKey > 30000) { p.leave(); p.show('ADMIN TIMEOUT', ''); }
    };
    p.leave = () => { p.scr = 'OFF'; p.act = null; p.inp = ''; };
    const toMenu = () => { p.scr = 'MENU'; p.act = null; p.inp = ''; p.menuT = performance.now(); };
    p.key = (k) => {
      p.lastKey = performance.now(); SFX.buzzer('key');
      if (p.scr !== 'OFF') p.msg = null;
      if (k === 'D' && p.scr !== 'OFF') { p.leave(); p.show('ADMIN MODE', 'Closed'); return; }
      const dig = /[0-9]/.test(k);
      switch (p.scr) {
        case 'OFF': if (k === 'A') { p.scr = 'PASS'; p.inp = ''; } break;
        case 'PASS':
          if (dig && p.inp.length < 8) p.inp += k;
          else if (k === '*') { if (!p.inp) p.leave(); else p.inp = p.inp.slice(0, -1); }
          else if (k === '#') { if (p.inp === '1234') toMenu(); else { p.show('WRONG PASSWORD', 'Access denied'); SFX.buzzer('error'); p.leave(); } }
          break;
        case 'MENU':
          if (k === '1') { p.scr = 'CAP'; p.inp = ''; }
          if (k === '2') { p.act = 'STATS'; p.scr = 'CONFIRM'; }
          if (k === '3') p.scr = 'ENT';
          if (k === '4') p.scr = 'EXT';
          if (k === '5') { p.act = 'COUNT'; p.scr = 'CONFIRM'; }
          if (k === '6') { p.act = 'RESTART'; p.scr = 'CONFIRM'; }
          break;
        case 'CAP':
          if (dig && p.inp.length < 2) p.inp += k;
          else if (k === '*') { if (!p.inp) toMenu(); else p.inp = p.inp.slice(0, -1); }
          else if (k === '#') {
            const v = Number(p.inp); p.inp = '';
            if (!v || v > 99) { p.show('INVALID VALUE', 'Range 1-99'); SFX.buzzer('error'); }
            else if (v < model.cur) { p.show('TOO SMALL', 'Cars inside: ' + two(model.cur)); SFX.buzzer('error'); }
            else { model.cap = v; model.change(); p.show('CAPACITY SAVED', 'Capacity: ' + two(v)); toMenu(); }
          }
          break;
        case 'CONFIRM':
          if (k === '*') { toMenu(); break; }
          if (k !== '#') break;
          if (p.act === 'STATS') { model.ent = 0; model.ext = 0; model.change(); p.show('STATS RESET', 'Entries/exits 0'); }
          if (p.act === 'COUNT') { model.cur = 0; model.change(); p.show('COUNT RESET', 'Parked cars: 00'); }
          if (p.act === 'RESTART') { p.restart(); return; }
          toMenu();
          break;
        case 'ENT': case 'EXT': toMenu(); break;
      }
      opts.onKey && opts.onKey(k);
    };
    p.restart = async () => {
      p.leave(); p.frozen = ['RESTARTING...', ''];
      await wait(1200);
      p.frozen = null; model.restore();               // values come back from "EEPROM"
      p.show('    WELCOME', ' Smart Parking');
      opts.onRestart && opts.onRestart();
    };
    // keypad buttons
    const kp = root.querySelector('.kp');
    if (kp) {
      kp.innerHTML = [...'123A456B789C*0#D'].map(k => `<button type="button" data-k="${k}" class="${/[0-9]/.test(k) ? '' : 'f'}" aria-label="Key ${k}">${k}</button>`).join('');
      kp.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { SFX.init(); p.key(b.dataset.k); } });
    }
    p.press = async (seq, gap = 380) => {
      for (const k of seq) {
        const b = kp && kp.querySelector(`[data-k="${k}"]`);
        if (b) { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 160); }
        p.key(k); await wait(gap);
      }
    };
    setInterval(p.render, 90);
    p.render();
    return p;
  }

  /* -------------------------------------------------------------- GARAGE */
  // Top-down garage drawn in SVG; cars animate in and out through two gates.
  function Garage(svg, model, panel, log) {
    const NS = 'http://www.w3.org/2000/svg';
    const el = (n, a = {}, parent) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); (parent || svg).appendChild(e); return e; };
    svg.setAttribute('viewBox', '0 0 900 460');
    svg.classList.add('gar');
    el('rect', { width: 900, height: 460, fill: '#060b08' });
    el('rect', { x: 0, y: 60, width: 480, height: 96, fill: '#0c140f' });
    el('rect', { x: 0, y: 300, width: 480, height: 96, fill: '#0c140f' });
    ['M0 60H480', 'M0 156H480', 'M0 300H480', 'M0 396H480'].forEach(d => el('path', { d, stroke: 'rgba(242,245,243,.4)', 'stroke-width': 2 }));
    el('path', { d: 'M0 108H470', stroke: 'rgba(57,255,136,.25)', 'stroke-width': 2, 'stroke-dasharray': '14 14' });
    el('path', { d: 'M0 348H470', stroke: 'rgba(57,255,136,.25)', 'stroke-width': 2, 'stroke-dasharray': '14 14' });
    const lot = el('g');
    el('text', { x: 40, y: 200, fill: '#39FF88', 'font-size': 18, 'letter-spacing': 3 }).textContent = 'ENTRANCE  >';
    el('text', { x: 40, y: 262, fill: '#9AA6A0', 'font-size': 18, 'letter-spacing': 3 }).textContent = '<  EXIT';
    // sensors + gates
    const sensor = (x, y) => { const s = el('g', { transform: `translate(${x} ${y})` }); el('rect', { x: -16, y: -10, width: 32, height: 20, rx: 3, fill: '#1d5fc9' }, s); el('circle', { cx: -7, cy: 0, r: 6, fill: '#cfd8d3' }, s); el('circle', { cx: 7, cy: 0, r: 6, fill: '#cfd8d3' }, s); return s; };
    sensor(300, 44); sensor(370, 412);
    const gate = (y, down) => { el('circle', { cx: 336, cy: y, r: 9, fill: '#7d8a83' }); const a = el('line', { x1: 336, y1: y, x2: 336, y2: y + (down ? 94 : -94), stroke: '#ff5a4f', 'stroke-width': 9, 'stroke-linecap': 'round', class: 'arm' }); a.style.transformOrigin = `336px ${y}px`; return a; };
    const armIn = gate(62, true), armOut = gate(394, false);
    const movers = el('g');
    const COLORS = ['#d9e3de', '#5b8cff', '#ff7a59', '#9be36b', '#ffd166', '#c9c9c9'];
    let slotPos = [];
    function drawLot() {
      lot.innerHTML = '';
      el('rect', { x: 480, y: 14, width: 406, height: 432, rx: 12, fill: '#0a140e', stroke: '#39FF88', 'stroke-width': 2 }, lot);
      el('text', { x: 683, y: 44, fill: '#39FF88', 'font-size': 16, 'text-anchor': 'middle', 'letter-spacing': 4 }, lot).textContent = 'P  PARKING';
      const n = model.cap, cols = 5, rows = Math.ceil(n / cols), cw = 380 / cols, ch = Math.min(380 / rows, 150);
      slotPos = [];
      for (let i = 0; i < n; i++) {
        const c = i % cols, r = Math.floor(i / cols), x = 494 + c * cw, y = 58 + r * ch;
        el('rect', { x: x + 3, y: y + 3, width: cw - 6, height: ch - 6, class: 'slot' }, lot);
        slotPos.push([x + cw / 2, y + ch / 2, Math.min(1, (ch - 14) / 72)]);
        if (i < model.cur) carAt(lot, x + cw / 2, y + ch / 2, 90, COLORS[i % COLORS.length], Math.min(1, (ch - 14) / 72));
      }
    }
    function carAt(parent, x, y, deg, col, sc = 1) {
      const c = el('g', { transform: `translate(${x} ${y}) rotate(${deg}) scale(${sc})` }, parent);
      el('rect', { x: -34, y: -17, width: 68, height: 34, rx: 9, fill: col }, c);
      el('rect', { x: 8, y: -13, width: 14, height: 26, rx: 4, fill: '#bfe3ff', opacity: .8 }, c);
      el('rect', { x: -22, y: -13, width: 11, height: 26, rx: 4, fill: '#bfe3ff', opacity: .55 }, c);
      el('rect', { x: 28, y: -15, width: 5, height: 7, rx: 2, fill: '#fff6c9' }, c);
      el('rect', { x: 28, y: 8, width: 5, height: 7, rx: 2, fill: '#fff6c9' }, c);
      return c;
    }
    function tween(car, from, to, ms) {
      return new Promise(res => {
        const t = performance.now();
        const step = now => {
          const k = Math.min(1, (now - t) / ms), e = ease(k);
          const v = from.map((f, i) => f + (to[i] - f) * e);
          car.setAttribute('transform', `translate(${v[0]} ${v[1]}) rotate(${v[2]}) scale(${v[3] ?? 1})`);
          k < 1 ? requestAnimationFrame(step) : res();
        };
        requestAnimationFrame(step);
      });
    }
    const setArm = (arm, open, dir) => { arm.style.transform = open ? `rotate(${dir}deg)` : 'none'; };
    model.listeners.push(drawLot);
    drawLot();
    const busy = { in: false, out: false };
    const say = s => log && log(s);

    async function enter(o = {}) {
      const holdOpen = o.hold ?? 700, think = o.think ?? 0;
      if (busy.in) return; busy.in = true;
      const col = COLORS[(model.ent + 1) % COLORS.length];
      const car = carAt(movers, -60, 108, 0, col);
      await tween(car, [-60, 108, 0], [250, 108, 0], 1300);
      say('VEHICLE DETECTED');
      if (think) await wait(think);
      if (model.canEnter()) {
        panel.show('ENTRY ALLOWED', 'Welcome!'); SFX.buzzer('ok'); setArm(armIn, true, -90);
        await wait(holdOpen);
        const [sx, sy, sc] = slotPos[model.cur];
        await tween(car, [250, 108, 0], [520, 108, 0], 900);
        await tween(car, [520, 108, 0, 1], [sx, sy, 90, sc], 900);
        model.enter(); car.remove(); say('COUNTED: ' + two(model.cur) + '/' + two(model.cap));
        setArm(armIn, false);
      } else {
        panel.show('GARAGE FULL', 'Please wait'); SFX.buzzer('full'); say('ACCESS DENIED - FULL');
        await wait(2200);
        await tween(car, [250, 108, 0], [-90, 108, 0], 1100); car.remove();
      }
      await wait(600); busy.in = false;
    }
    async function exit() {
      if (busy.out) return; busy.out = true;
      let car;
      if (model.canExit()) {
        const [sx, sy, sc] = slotPos[model.cur - 1];
        model.cur--; drawLot(); model.cur++;                         // car leaves its slot
        car = carAt(movers, sx, sy, 90, COLORS[(model.cur - 1) % COLORS.length], sc);
        await tween(car, [sx, sy, 90, sc], [520, 348, 180, 1], 1000);
        await tween(car, [520, 348, 180], [420, 348, 180], 700);
        say('VEHICLE AT EXIT');
        panel.show('EXIT ALLOWED', 'Goodbye!'); SFX.buzzer('ok'); setArm(armOut, true, 90);
        await wait(600);
        model.exit();
        await tween(car, [420, 348, 180], [-90, 348, 180], 1300); car.remove();
        say('COUNTED: ' + two(model.cur) + '/' + two(model.cap));
        setArm(armOut, false);
      } else {
        car = carAt(movers, 560, 348, 180, '#9AA6A0');
        await tween(car, [560, 348, 180], [420, 348, 180], 900);
        panel.show('NO CARS INSIDE', 'Exit refused'); SFX.buzzer('invalid'); say('INVALID EXIT - REFUSED');
        await wait(2000);
        await tween(car, [420, 348, 180], [560, 348, 180], 700); car.remove();
      }
      await wait(600); busy.out = false;
    }
    return { enter, exit, redraw: drawLot, busy };
  }

  return { City, Dust, Model, Panel, Garage, wait };
})();
