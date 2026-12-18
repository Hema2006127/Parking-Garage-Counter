// Smoke test for presentation/index.html in jsdom:
// loads the real CSS/JS, walks through every scene and beat, presses the widgets,
// and reports any script error.
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const file = path.resolve(__dirname, '../../presentation/index.html');
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail?.stack || e.message)));
vc.on('error', e => errors.push('console.error: ' + e));

(async () => {
  const dom = await JSDOM.fromFile(file, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => (t[k] = v, true) });
      w.HTMLCanvasElement.prototype.getContext = () => ctx;
      w.matchMedia = () => ({ matches: false, addEventListener() {} });
      w.SVGElement.prototype.getTotalLength = () => 100;
    },
  });
  const w = dom.window, d = w.document;
  await new Promise(r => w.addEventListener('load', r));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const key = k => d.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true }));
  const DECK = w.DECK;
  if (!DECK) { console.log('DECK missing', errors); process.exit(1); }
  console.log('scenes:', DECK.N, DECK.scenes.map(s => s.id).join(' '));

  // ids must be unique, every scene must have a title
  const ids = [...d.querySelectorAll('[id]')].map(e => e.id);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length) errors.push('duplicate ids: ' + dup.join(','));

  d.getElementById('start').click();
  await wait(50);
  const visited = [];
  for (let guard = 0; guard < 400 && DECK.index < DECK.N - 1; guard++) {
    const s = DECK.scenes[DECK.index];
    if (!visited.includes(s.id)) {
      visited.push(s.id);
      // press every button in the scene
      for (const b of s.querySelectorAll('button')) { b.click(); await wait(5); }
      for (const r of s.querySelectorAll('input[type=range]')) { r.value = r.min; r.dispatchEvent(new w.Event('input')); r.value = r.max; r.dispatchEvent(new w.Event('input')); }
      await wait(30);
    }
    key('ArrowRight');
    await wait(15);
  }
  visited.push(DECK.scenes[DECK.index].id);
  console.log('visited', visited.length, 'of', DECK.N - 1, '-> last:', DECK.scenes[DECK.index].id);
  // check that hash routing and back navigation work
  key('ArrowLeft'); await wait(20);
  console.log('after back:', DECK.scenes[DECK.index].id, 'hash', w.location.hash);
  // keypad flow on the admin slide
  DECK.go(DECK.scenes.findIndex(s => s.id === 'admin'));
  const kp = k => d.querySelector(`#adminPanel .kp [data-k="${k}"]`).click();
  for (const k of 'A1234#') kp(k);
  await wait(200);
  const lcd = () => [...d.querySelectorAll('#adminPanel .lcd div')].map(e => e.textContent.trimEnd()).join(' | ');
  console.log('admin after A1234#:', lcd());
  for (const k of '115#') kp(k);
  await wait(200);
  console.log('admin after 1 15 #:', lcd());
  // EEPROM slide: one car = 3 bytes
  DECK.go(DECK.scenes.findIndex(s => s.id === 'eeprom'));
  d.getElementById('eeCar').click();
  console.log('eeprom:', d.getElementById('eeOut').textContent, '| marked:', d.querySelectorAll('#eeBytes .byte.w').length);
  d.getElementById('eeIdle').click();
  console.log('eeprom idle:', d.getElementById('eeOut').textContent);
  // the last decision runs its animation
  DECK.go(DECK.scenes.findIndex(s => s.id === 'decision'));
  await wait(400);
  console.log('decision lcd:', [...d.querySelectorAll('#lastPanel .lcd div')].map(e => e.textContent.trimEnd()).join(' | '));
  await wait(300);
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'errors: none');
  w.close();
  process.exit(errors.length ? 1 : 0);
})();
