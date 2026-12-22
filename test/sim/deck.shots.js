// Real-browser check of presentation/index.html (uses the installed Chrome via puppeteer-core):
// screenshots of every scene in real time, script errors, and elements that spill off the 1600x900 stage.
// usage: node deck.shots.js <outDir> [sceneId ...]
const path = require('path');
const fs = require('fs');
const puppeteer = require('puppeteer-core');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const out = process.argv[2] || 'shots';
const only = process.argv.slice(3);
fs.mkdirSync(out, { recursive: true });
const url = 'file:///' + path.resolve(__dirname, '../../presentation/index.html').replace(/\\/g, '/') + '?all' + (process.env.Q || '');
// cinematic scenes: extra screenshots at these moments (ms after entering)
const MOMENTS = {
  night: [2500, 7000, 13000], flashback: [1000, 2600, 6500], chip: [7500, 10000], team: [800, 5000, 11000],
  title: [3800], status: [6500], journey: [1000, 2600, 4500, 8500], decision: [2000, 5200, 9000, 12500],
  message: [5500], thanks: [5000],
};
(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.click('#start');
  const ids = await page.evaluate(() => DECK.scenes.map(s => s.id));
  const report = [];
  for (let i = 1; i < ids.length; i++) {
    const id = ids[i];
    if (only.length && !only.includes(id)) continue;
    await page.evaluate(n => DECK.go(n, { force: true }), i);
    const times = MOMENTS[id] || [1600];
    let t0 = 0;
    for (const [k, ms] of times.entries()) {
      await new Promise(r => setTimeout(r, ms - t0)); t0 = ms;
      await page.screenshot({ path: path.join(out, `${String(i).padStart(2, '0')}-${id}${times.length > 1 ? '-' + k : ''}.png`) });
    }
    // anything visible that leaves the stage?
    const spill = await page.evaluate(() => {
      const s = DECK.scenes[DECK.index], bad = [];
      for (const e of s.querySelectorAll('*')) {
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
        if (!r.width || cs.visibility === 'hidden' || e.closest('svg') && e.tagName !== 'svg') continue;
        if (r.right > 1601 || r.bottom > 901 || r.left < -1 || r.top < -1) bad.push(`${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${e.className && e.className.baseVal === undefined ? e.className : ''} [${Math.round(r.left)},${Math.round(r.top)} → ${Math.round(r.right)},${Math.round(r.bottom)}]`);
        if (e.scrollWidth > e.clientWidth + 2 && cs.overflow === 'hidden' && e.clientWidth) bad.push('clipped text: ' + e.tagName + '.' + e.className);
      }
      return bad.slice(0, 6);
    });
    if (spill.length) report.push(`${id}: ${spill.join(' | ')}`);
  }
  console.log(report.length ? 'OFF-STAGE:\n' + report.join('\n') : 'off-stage: none');
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'errors: none');
  await browser.close();
})();
