// My bets draws the last pricing this device kept at once (Max, 12-21, a recording of the app opened on My bets, empty
// under "pricing…" for 13 seconds: "Loads really slow"). public/open_bets.html obKept, obKeep: the last answer of
// /api/nba/open-bets is kept on the device and drawn while the new pricing runs, the top line saying when it was priced;
// the new one then takes its place. Nothing kept (a new device), another passcode, or a refused one: as before.
// public/open_bets.html in Chromium, served from public/, every /api/ call answered here (the pricing held 4 s): no
// server.js, no network, no key. Expected final line: "ALL OPEN BETS FIRST DRAW CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
let HOLD = 0, NAME = 'Aaron Wiggins', REFUSE = false, ASKS = 0;
const body = () => { const now = Date.now(); return { now, priced: now, kalshi: { asked: false }, poly: {}, bets: [{ id: 'b1', book: 'novig', player: NAME, label: '14+ PTS · 4+ REB', team: 'OKC', sport: 'nba',
  in: 100, pays: 453, p0: 0.26, p: 0.27, starts: now + 3 * 3600e3, at: now - 3600e3, legs: [] }] }; };
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = (o, st) => { res.writeHead(st || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/open-bets') { ASKS++; req.on('data', () => {}); req.on('end', () => setTimeout(() => (REFUSE ? json({ error: 'no' }, 403) : json(body())), HOLD)); return; }
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://127.0.0.1:' + srv.address().port, br = await chromium.launch(), ctx = await br.newContext();
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + '/open_bets.html');
  const keyLs = await page.evaluate(() => typeof KEYLS === 'string' ? KEYLS : null);
  await page.evaluate(k => { localStorage.clear(); localStorage.setItem(k, 'pass-one'); }, keyLs);
  const text = () => page.evaluate(() => document.body.innerText), upd = () => page.evaluate(() => document.getElementById('upd').textContent);
  // 1. nothing kept: empty while the pricing runs, as before
  HOLD = 4000; await page.reload(); await page.waitForTimeout(1000);
  ok(!(await text()).includes('Aaron Wiggins') && /^pricing/.test(await upd()), 'a new device: nothing drawn while the pricing runs ("' + await upd() + '")');
  await page.waitForFunction(() => /^updated/.test(document.getElementById('upd').textContent), null, { timeout: 15000 });
  ok((await text()).includes('Aaron Wiggins'), 'the pricing back: the bet drawn');
  // 2. opened again: the kept pricing at once, then the new one
  NAME = 'Dylan Harper'; await page.reload(); await page.waitForTimeout(1000);
  ok((await text()).includes('Aaron Wiggins'), 'opened again: the last pricing drawn within a second, the new one still 3 s away');
  ok(/^as of .* · pricing/.test(await upd()), 'the top line says when it was priced ("' + await upd() + '")');
  await page.waitForFunction(() => /^updated/.test(document.getElementById('upd').textContent), null, { timeout: 15000 });
  const t = await text();
  ok(t.includes('Dylan Harper') && !t.includes('Aaron Wiggins'), 'the new pricing takes its place');
  // 3. another passcode: the kept pricing is not its own
  await page.evaluate(k => localStorage.setItem(k, 'pass-two'), keyLs);
  NAME = 'Third Man'; await page.reload(); await page.waitForTimeout(1000);
  ok(!(await text()).includes('Dylan Harper'), 'another passcode: the first one\'s pricing is not drawn');
  await page.waitForFunction(() => /^updated/.test(document.getElementById('upd').textContent), null, { timeout: 15000 });
  // 4. a refused passcode: the kept pricing goes with it
  REFUSE = true; await page.reload();
  await page.waitForFunction(() => document.getElementById('lock').style.display !== 'none', null, { timeout: 15000 });
  ok(!(await page.evaluate(() => document.getElementById('wrap').style.display !== 'none')) && !(await page.evaluate(() => localStorage.getItem('obKept1'))), 'a refused passcode: the lock, nothing kept');
  ok(!errs.length, 'no page error' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await br.close(); srv.close();
  console.log(fails ? fails + ' FAILED' : 'ALL OPEN BETS FIRST DRAW CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
