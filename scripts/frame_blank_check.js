// The open tab's frame never left blank (Max, 12-17: the Kalshi tab showed nothing, not even its toolbar):
// public/index.html frameWatch. A frame whose page was lost (the load cut off, or an empty answer) is loaded again by
// itself; a frame with its page is never loaded again, and the paint nudge leaves no transform behind.
// index.html in Chromium at iPhone 13 size, served from public/, every /api/ call answered {}: no server.js, no network.
// Expected final line: "ALL FRAME BLANK CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium, devices } = require('playwright');
const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const hits = {};
let spoil = null;   // 'cut' (the answer stops after its head: the page hangs on loading) or 'empty' (200, no body) for the next nba_scan.html?kalshi=1
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{}'); }
  if (u.pathname === '/nba_scan.html') {
    const k = u.search; hits[k] = (hits[k] || 0) + 1;
    if (k === '?kalshi=1' && spoil) { const s = spoil; spoil = null;
      if (s === 'cut') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.write('<!DOCTYPE html><html><head><title>x</title>'); return setTimeout(() => req.socket.destroy(), 50); }
      res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(''); }
  }
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });
    const hasPage = page => page.evaluate(() => { const f = document.getElementById('kalshiScanFrame');
      try { const d = f.contentDocument; return !!(d && d.getElementById('rows') && d.querySelector('.controls')); } catch (_) { return false; } });
    for (const how of ['cut', 'empty']) {
      const page = await ctx.newPage();
      for (const k in hits) delete hits[k];
      spoil = how;
      await page.goto(base + '/?sport=kalshiscan');
      await page.waitForTimeout(1500);
      ok(!(await hasPage(page)), how + ': the Kalshi frame starts with no page (as on the phone)');
      await page.waitForTimeout(how === 'cut' ? 12000 : 6000);   // cut: still 'loading', 10 s; empty: loaded with nothing, 1.5 s
      ok(await hasPage(page), how + ': loaded again by itself, toolbar and list there');
      ok(hits['?kalshi=1'] === 2, how + ': asked twice, not more (' + hits['?kalshi=1'] + ')');
      await page.close();
    }
    // a good frame: never loaded again, through tab switches and the app coming back
    const page = await ctx.newPage();
    for (const k in hits) delete hits[k];
    await page.goto(base + '/?sport=kalshiscan');
    await page.waitForTimeout(2000);
    for (const s of ['nbascan', 'kalshiscan', 'nbascan', 'kalshiscan']) { await page.evaluate(s => setSport(s), s); await page.waitForTimeout(700); }
    await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pageshow')); });
    await page.waitForTimeout(9000);
    ok(await hasPage(page), 'good frame: its page still there');
    ok(hits['?kalshi=1'] === 1 && hits[''] === 1, 'good frames: each asked once (Kalshi ' + hits['?kalshi=1'] + ', Novig ' + hits[''] + ')');
    ok(await page.evaluate(() => [...document.querySelectorAll('.page > iframe')].every(f => !f.style.transform)), 'no transform left on any frame');
    // a tab that was never opened is not loaded by the watch
    ok(!hits['?px=1'], 'a tab never opened is not loaded');
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? fails + ' FAILED' : 'ALL FRAME BLANK CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
