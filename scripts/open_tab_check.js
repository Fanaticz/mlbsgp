// The tab the app opens on when its address names none, or is a bookmark saved with the old ?sport=nbacorr: Compare
// (Max, 12-21: "when you open up from bookmark, its taking me to correlation tab instead of compare tab"). index.html
// openTab in Chromium, served from public/: no server.js, no network, no key.
// Expected final line: "ALL OPEN TAB CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const srv = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{}'); }
  if (p !== '/' && p.endsWith('.html')) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<p>tab</p>'); }
  const f = path.join(PUB, p === '/' ? 'index.html' : decodeURIComponent(p));
  if (!f.startsWith(PUB) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': p === '/' ? 'text/html' : p.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`, browser = await chromium.launch();
  try {
    const at = async (page, url) => { if (url) await page.goto(base + url); await page.waitForTimeout(300); return page.$eval('.page.active', e => e.id.replace('page-', '')); };
    let ctx = await browser.newContext({ serviceWorkers: 'block' }), page = await ctx.newPage();
    ok(await at(page, '/') === 'nbacorr', 'no passcode on the device: the NBA correlations, as before');
    await page.evaluate(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k'); });
    ok(await at(page, '/') === 'bestscan', 'the plain address opens Compare');
    ok(await at(page, '/?sport=nbacorr') === 'bestscan', 'a bookmark saved as ?sport=nbacorr opens Compare');
    ok(page.url().endsWith('?sport=bestscan'), 'and the address says so: ' + page.url());
    await page.evaluate(() => setSport('nbacorr'));
    ok(await at(page) === 'nbacorr', 'the NBA correlations tab still opens from the menu');
    await page.reload();
    ok(await at(page) === 'nbacorr', 'and a refresh stays on it: ' + page.url());
    for (const t of ['nbatm', 'nbascan', 'kalshiscan', 'nfl', 'openbets']) ok(await at(page, '/?sport=' + t) === t, 'an address with a tab opens it: ' + t);
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} OPEN TAB CHECK(S) FAILED` : 'ALL OPEN TAB CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
