// Smoke test for docs/presentation.html (runs the page in jsdom).
'use strict';
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'presentation.html'), 'utf8');
const errs = [];
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://x.test/' });
dom.window.addEventListener('error', e => errs.push(e.message));
const d = dom.window.document, w = ms => new Promise(r => setTimeout(r, ms));
const lcd = () => d.getElementById('lcd1').textContent.trimEnd() + ' / ' + d.getElementById('lcd2').textContent.trimEnd();
const key = async s => { for (const k of s) { d.querySelector(`#kp [data-k="${k}"]`).click(); await w(40); } };

(async () => {
  await w(2300);
  await key('A');      console.log('A            ->', lcd());
  await key('1111#');  console.log('wrong pass   ->', lcd()); await w(2100);
  await key('A1234#'); console.log('right pass   ->', lcd());
  await key('1');      console.log('1            ->', lcd());
  await key('15#');    console.log('15#          ->', lcd());
  await w(2100); await key('D'); await w(2100); console.log('D            ->', lcd());
  d.getElementById('bIn').click(); await w(4000); console.log('car entered  ->', lcd());
  await key('A1234#6'); console.log('6            ->', lcd());
  await key('#'); await w(300); console.log('#            ->', lcd());
  await w(3500); console.log('after restart->', lcd());
  console.log(d.getElementById('log').textContent.split('\n').filter(l => /EEPROM|ADMIN/.test(l)).slice(-6).join('\n'));
  console.log('errors:', errs.length ? errs : 'none');
  process.exit(errs.length ? 1 : 0);
})();
