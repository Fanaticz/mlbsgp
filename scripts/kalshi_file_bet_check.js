// A bet on another book is counted in a Kalshi card's header, as well as on its slip (Max, 12-15, the Kalshi All tab:
// Wembanyama's card said "No bets · QK $83" with no bar while his 30+ PTS · 14+ REB · 4+ BLK slip said "In: $200 at
// +599 · Novig": "why does it not have a bar").
// public/nba_scan.html?kalshi=1 in Chromium, served from public/, every /api/ call answered here: no server.js, no
// network, no key. Expected final line: "ALL KALSHI FILE BET CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const leg = (stat, line) => ({ id: 'T' + (++n), stat, line, side: 'over', yes: true, p: 0.5, fair: 100, text: '' });
const row = (label, legs, x, ev, board) => ({ board: board || 'kalshinbaall', book: 'kalshi', key: 'k' + (++n), id: null, player: 'Victor Wembanyama', team: 'SAS',
  label, tier: 1, kind: 'x', legs, ev, qk: 0.33, slip_x: x, j: (1 + ev) / x, r: 0.3, starts, at: now / 1000 - 30 });
const ROWS = [row('30+ PTS · 14+ REB · 4+ AST', [leg('pts', 29.5), leg('reb', 13.5), leg('ast', 3.5)], 6.79, 0.077),
  row('30+ PTS · 14+ REB · 4+ BLK', [leg('pts', 29.5), leg('reb', 13.5), leg('blk', 3.5)], 6.79, 0.05)];
const FILE = [{ player: 'Victor Wembanyama', label: 'over 13.5 rebounds · over 29.5 points · over 3.5 blocks', stake: 200, x: 6.99, book: 'novig' }];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const l = u.searchParams.get('league'), rows = /kalshi(nba)?all$/.test(l) && !/poly/.test(l) ? JSON.parse(JSON.stringify(ROWS)) : [];
    return json({ now, league: l, wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, oldH: 1,
      total: rows.length, done: rows.length, rows, out: 0, events: [], why: {}, boards: [{ league: 'kalshinbaall', finished: now - 30e3, priced: rows.length }] });
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: FILE, synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/nba_scan.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const league of ['kalshiall', 'kalshinbaall']) {
      const page = await browser.newPage({ viewport: { width: 400, height: 1200 } });
      await page.addInitScript(l => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem('nbaKalshiScan', JSON.stringify({ league: l, minev: 4, sort: 'ev' })); localStorage.setItem('nbaNovigScan', JSON.stringify({ league: l, minev: 4, sort: 'ev' })); }, league);
      const errs = [];
      page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
      await page.goto(base + '/nba_scan.html?kalshi=1');
      await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(3000);
      const lg = await page.evaluate(() => typeof LEAGUE !== 'undefined' ? LEAGUE : '?');
      await page.click('.pc').catch(() => {}); await page.waitForTimeout(600);
      const head = await page.$$eval('.pc', els => els.map(e => e.innerText.replace(/\s+/g, ' ')).join(' | '));
      const p2 = await page.$$eval('.p2', els => els.map(e => e.innerText.replace(/\s+/g, ' ')).join(' | '));
      const mine = await page.$$eval('.row.slip .mine', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
      ok(!errs.length, `${lg}: no page error ` + errs.join(' '));
      ok(mine.some(t => /\$200/.test(t)), `${lg}: the $200 Novig bet on its slip: ` + JSON.stringify(mine));
      ok(/\$200/.test(p2) && !/No bets/.test(head + p2), `${lg}: the card's header counts the $200: ` + p2);
      await page.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL KALSHI FILE BET CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
