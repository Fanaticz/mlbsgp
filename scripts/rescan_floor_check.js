// A card's Rescan prices again only its slips at −1% EV or better (Max, 12-9: "On rescan, just refresh ones EV of -1%
// or something"); a card with none that close is rescanned whole. utils/slipview.js rescanWorth, as the book tabs
// (public/nba_scan.html pcChev) and Compare (public/best.html rsBtn, by each slip's best price) use it.
// The book tab in Chromium, served from public/, every /api/ call answered here: no server.js, no network, no key.
// Expected final line: "ALL RESCAN FLOOR CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// 2. The Novig tab: one card of five slips, 8%, 0.5%, −0.8%, −3%, −12%; Rescan carries the first three
const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const row = (player, ev) => ({ board: 'nba', book: 'novig', key: 'k' + (++n), id: player.replace(/ /g, '').toLowerCase(), player, team: 'NYK',
  label: 'Brunson ' + (20 + n) + '+ PTS · 3+ 3PM', tier: 1, kind: 'pts3',
  legs: [{ id: 'L' + n + 'a', text: (20 + n) + '+ PTS', p: 0.45, fair: 122 }, { id: 'L' + n + 'b', text: '3+ 3PM', p: 0.4, fair: 150 }],
  ev, qk: ev > 0 ? 0.3 : 0, slip_x: 4, j: (1 + ev) / 4, r: 0.3, starts, at: now / 1000 });
const ROWS = [row('Jalen Brunson', 0.08), row('Jalen Brunson', 0.005), row('Jalen Brunson', -0.008), row('Jalen Brunson', -0.03), row('Jalen Brunson', -0.12),
  row('Josh Hart', -0.04), row('Josh Hart', -0.09)];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const rows = u.searchParams.get('league') === 'nba' ? ROWS : [];
    return json({ now, league: 'nba', wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length, rows, out: 0, events: [], why: {} });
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
    const page = await browser.newPage({ viewport: { width: 900, height: 1400 } });
    await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: 3 })); });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
    await page.goto(base + '/nba_scan.html');
    await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    ok(!errs.length, 'no page error ' + errs.join(' '));
    // rescanWorth alone
    const W = (cs, best) => page.evaluate(([cs, best]) => rescanWorth(cs, best ? c => c._best.ev : undefined).map(c => c.k).join(','), [cs, best]);
    ok(await W([{ k: 'a', ev: 0.08 }, { k: 'b', ev: -0.005 }, { k: 'c', ev: -0.01 }, { k: 'd', ev: -0.03 }, { k: 'e', ev: null }]) === 'a,b,c,e',
      'at −1% or better, or no EV yet, are rescanned; −3% is not');
    ok(await W([{ k: 'd', ev: -0.03 }, { k: 'f', ev: -0.2 }]) === 'd,f', 'a card with none at −1% or better is rescanned whole');
    ok(await W([{ k: 'a', ev: -0.5, _best: { ev: 0.02 } }, { k: 'b', ev: 0.1, _best: { ev: -0.04 } }], true) === 'a', "Compare's slips by their best price's EV");
    await page.fill('#search', 'Josh Hart');   // Hart's card has no slip at Min EV: listed only when his name is searched (12-10)
    await page.waitForTimeout(500);
    const keys = await page.$$eval('button[data-rp]', els => Object.fromEntries(els.map(e => [e.dataset.rp, JSON.parse(e.dataset.keys)])));
    const card = who => 'n|' + who.toLowerCase();
    const hk = keys[card('Josh Hart')] || [];
    ok(hk.length === 2, "Hart's Rescan, no slip at −1% or better: both his slips: " + JSON.stringify(hk));
    await page.fill('#search', '');
    await page.waitForTimeout(500);
    const keys2 = await page.$$eval('button[data-rp]', els => Object.fromEntries(els.map(e => [e.dataset.rp, JSON.parse(e.dataset.keys)])));
    const bk = keys2[card('Jalen Brunson')] || [];
    // (12-12, "Don't always rescan everything": the slips the card shows, at Min EV 3 his 8% one; not the folded +0.5% and −0.8%)
    ok(bk.join(',') === 'nba|k1', "Brunson's Rescan: the slip his card shows, not those folded under Min EV: " + JSON.stringify(keys2));
    await page.close();
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} RESCAN FLOOR CHECK(S) FAILED` : 'ALL RESCAN FLOOR CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
