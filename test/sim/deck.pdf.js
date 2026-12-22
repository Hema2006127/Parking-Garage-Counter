// Exports presentation/index.html to images, one per scene, in its finished state
// (all reveals shown, animations done), at 2x resolution. deck.pdf.py then joins them into a PDF.
// usage: node deck.pdf.js <outDir>
const path = require('path');
const fs = require('fs');
const puppeteer = require('puppeteer-core');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const url = 'file:///' + path.resolve(__dirname, '../../presentation/index.html').replace(/\\/g, '/') + '?all';
// how long to wait in each scene before the picture (ms); default 2300
const WAIT = {
  night: 13500, flashback: 7200, chip: 10500, team: 11500, title: 5600, circuit: 5000, serial: 7500,
  status: 7200, journey: 9000, decision: 13200, message: 6200, thanks: 6000,
};
(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 900, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '#controls{display:none!important}' });
  await page.evaluate(() => { localStorage.setItem('sp-muted', '1'); });
  await page.click('#start');
  const ids = await page.evaluate(() => DECK.scenes.map(s => s.id));
  for (let i = 1; i < ids.length; i++) {
    const id = ids[i];
    await page.evaluate(n => DECK.go(n, { force: true }), i);
    if (id === 'admin') await page.evaluate(() => document.getElementById('admLogin').click());
    await new Promise(r => setTimeout(r, WAIT[id] || 2300));
    await page.screenshot({ path: path.join(out, `${String(i).padStart(2, '0')}-${id}.jpg`), type: 'jpeg', quality: 90 });
    process.stdout.write('.');
  }
  console.log('\n' + (ids.length - 1) + ' pages', errors.length ? 'ERRORS: ' + errors.join(' | ') : 'errors: none');
  await browser.close();
})();
