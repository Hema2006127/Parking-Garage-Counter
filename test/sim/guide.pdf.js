// Prints docs/defense_guide.html to a PDF with the installed Chrome.
// usage: node guide.pdf.js <out.pdf>
const path = require('path');
const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
  const p = await b.newPage();
  await p.goto('file:///' + path.resolve(__dirname, '../../docs/defense_guide.html').replace(/\\/g, '/'), { waitUntil: 'load' });
  await p.pdf({ path: process.argv[2], format: 'A4', printBackground: true, preferCSSPageSize: true,
    displayHeaderFooter: true, headerTemplate: '<span></span>',
    footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#888"><span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
  await b.close();
})();
