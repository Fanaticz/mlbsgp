// A slip's ↻ (or its page's Rescan) holds it in its place (STAY, public/nba_scan.html), but a slip that comes back under
// Min EV comes off the board with its card (Max, 12-13: Isaiah Jackson's card at −6.3% on Min EV 3, "I did a rescan and
// Jackson is still on my board"). Only while its page is open is it still listed; on Back it goes.
// The book tab in Chromium, served from public/, every /api/ call answered here: no server.js, no network, no key.
// Expected final line: "ALL STAY DROP CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const row = (player, ev) => ({ board: 'nba', book: 'novig', key: 'k' + (++n), id: player.replace(/ /g, '').toLowerCase(), player, team: 'LAC',
  label: player.split(' ')[1] + ' ' + (10 + n) + '+ PTS · 8+ REB', tier: 1, kind: 'ptsreb',
  legs: [{ id: 'L' + n + 'a', text: (10 + n) + '+ PTS', p: 0.45, fair: 122 }, { id: 'L' + n + 'b', text: '8+ REB', p: 0.4, fair: 150 }],
  ev, qk: ev > 0 ? 0.3 : 0, slip_x: 4, j: (1 + ev) / 4, r: 0.3, starts, at: now / 1000 });
let ROWS = [row('Victor Wembanyama', 0.085), row('Isaiah Jackson', 0.06), row('Max Strus', 0.054)];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const rows = u.searchParams.get('league') === 'nba' ? ROWS : [];
    return json({ now: Date.now(), league: 'nba', wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length, rows, out: 0, events: [], why: {} });
  }
  if (u.pathname === '/api/nba/novig-requote') {   // the slip priced again: now −6.3%
    let b = ''; req.on('data', d => b += d);
    return req.on('end', () => {
      const key = JSON.parse(b).key, i = ROWS.findIndex(r => r.key === key);
      ROWS[i] = Object.assign({}, ROWS[i], { ev: -0.063, qk: 0, j: 0.937 / 4, at: Date.now() / 1000 });
      json({ row: ROWS[i], now: Date.now() });
    });
  }
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/nba_scan.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const [name, vp] of [['phone', { width: 400, height: 900 }], ['PC', { width: 1300, height: 1000 }]]) {
      ROWS = [row('Victor Wembanyama', 0.085), row('Isaiah Jackson', 0.06), row('Max Strus', 0.054)];
      const jk = 'nba|' + ROWS[1].key;
      const page = await browser.newPage({ viewport: vp });
      await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: 3 })); });
      const errs = [];
      page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
      await page.goto(base + '/nba_scan.html');
      await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(1200);
      const cards = () => page.$$eval('[data-rp]', els => els.map(e => e.dataset.rp));
      ok((await cards()).includes('n|isaiah jackson'), `${name}: Jackson's card listed at +6%`);
      // his slip's ↻, as its click does (wire: stay, then requote)
      await page.evaluate(k => { const c = S.rows.find(r => rk(r) === k); stay(c); return requote(k); }, jk);
      await page.waitForTimeout(400);
      ok(!(await cards()).includes('n|isaiah jackson'), `${name}: after its ↻ at −6.3%, Jackson's card is off the board: ${await cards()}`);
      ok((await cards()).includes('n|victor wembanyama'), `${name}: the other cards stay`);
      if (name === 'phone') {
        // his slip's page open, then its Rescan: still listed behind the page; Back, gone
        ROWS[1] = row('Isaiah Jackson', 0.06); ROWS[1].key = jk.slice(4);
        await page.evaluate(() => { unstay(); return poll(); }).catch(() => {});
        await page.waitForTimeout(600);
        await page.evaluate(k => sheetOpen(k), jk);
        await page.evaluate(k => { const c = S.rows.find(r => rk(r) === k); stay(c); return requote(k); }, jk);
        await page.waitForTimeout(400);
        ok(await page.evaluate(() => !!SHEET.k), 'phone: its page stays open after its Rescan');
        ok((await cards()).includes('n|isaiah jackson'), 'phone: listed while its page is open');
        await page.evaluate(() => sheetClose());
        await page.waitForTimeout(500);
        ok(!(await cards()).includes('n|isaiah jackson'), `phone: on Back, his card is gone: ${await cards()}`);
      }
      ok(!errs.length, `${name}: no page error ` + errs.join(' '));
      await page.close();
    }
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} STAY DROP CHECK(S) FAILED` : 'ALL STAY DROP CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
