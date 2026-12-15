// A card's synced dollars are on the page's first draw (Max, 12-15, two screenshots of the Novig All tab the same minute,
// Kennesaw State @ Tulsa "$676.99 / QK $249" and then "✓ QK $249": "Takes a second to load"). The book tabs and Compare
// start from the last account read this device kept (utils/fmt.js posKept, posKeep; nba_scan.html kposSet, pposSet;
// best.html the same), and the fresh read replaces it. Here the account read (/api/nba/kalshi-positions) is held 5 s:
// a page opened again shows the card's "$250" before it comes back, on the Novig tab and on Compare; with nothing kept
// (a new device, or another passcode) it does not, as before.
// public/nba_scan.html and public/best.html in Chromium, served from public/, every /api/ call answered here: no
// server.js, no network, no key. Expected final line: "ALL BETS FIRST DRAW CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), starts = now + 3 * 3600e3;
const legs = [{ id: 'P', stat: 'pts', line: 13.5, side: 'over', text: '14+ PTS', p: 0.5, fair: 100 }, { id: 'R', stat: 'reb', line: 3.5, side: 'over', text: '4+ REB', p: 0.5, fair: 100 }];
const TAB = { book: 'novig', key: 'nv1', id: 'aaronwiggins', player: 'Aaron Wiggins', team: 'OKC', label: '14+ PTS · 4+ REB',
  tier: 1, kind: 'player', legs, ev: 0.12, qk: 0.4, slip_x: 4.6, j: 1.12 / 4.6, r: 0.3, fair: 311, starts, at: now / 1000 };
const BEST = { board: 'nba', key: 'nv1', player: 'Aaron Wiggins', team: 'OKC', label: '14+ PTS · 4+ REB', j: 1.12 / 4.6, r: 0.3, fair: 311, starts,
  at: now / 1000, build: 'player', legs, books: { novig: { x: 4.6, at: now, board: 'nba', key: 'nv1' } } };
let SYNC = {}, HOLD = 0;
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/bet-ledger' && req.method === 'POST') { req.on('data', () => {}); req.on('end', () => json({ ok: true })); return; }
  if (u.pathname === '/api/nba/novig-scan') return json({ now, league: u.searchParams.get('league'), wide: false, scanning: false, busy: null,
    started: now - 60e3, finished: now - 30e3, stopped: 0, total: 1, done: 1, rows: u.searchParams.get('league') === 'nba' ? [TAB] : [], out: 0, events: [], why: {}, oldH: 3 });
  if (u.pathname === '/api/nba/best') return json({ sport: u.searchParams.get('sport'), now, books: ['novig', 'kalshi', 'polymarket', 'prophetx'], status: [],
    rows: u.searchParams.get('sport') === 'nba' ? [BEST] : [] });
  if (u.pathname === '/api/nba/kalshi-positions') { const o = { positions: [], file: [], synced: SYNC, at: Date.now(), now: Date.now() }; return void setTimeout(() => json(o), HOLD); }
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: Date.now(), now: Date.now() });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/best.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errs = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { if (localStorage.getItem('seeded')) return; localStorage.setItem('seeded', '1');
      localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k'); localStorage.setItem('nvFlagged1', '1');
      localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: 0 })); localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 0 })); });
    const open = async (page, sel) => {
      const p = await ctx.newPage(); p.on('pageerror', e => errs.push(page + ': ' + String(e).slice(0, 300)));
      await p.goto(base + '/' + page); await p.waitForSelector(sel, { timeout: 15000 }); return p;
    };
    // the card header's dollars in ("$250 / QK $…"), or "" with none
    const pin = p => p.$$eval('.mrow .pin', els => els.map(e => e.textContent.trim()).join('|'));

    // 1. flagged on the Novig tab, Pikkit's sync gives it $250; the page reads the account (no hold) and keeps that read
    let t = await open('nba_scan.html', '.row.slip');
    if (!(await t.$('#sheet [data-nadd]'))) { await t.click('.row.slip .slab'); await t.waitForSelector('#sheet [data-nadd]', { timeout: 5000 }); }
    await t.click('#sheet [data-nadd]'); await t.waitForTimeout(400);
    const fl = await t.evaluate(() => JSON.parse(localStorage.getItem('nbaScanMyBets') || '[]').filter(b => b.flag));
    ok(fl.length === 1, 'flagged on the Novig tab');
    SYNC = { [fl[0].id]: { stake: 250, x: 4.6, book: 'novig' } };
    await t.evaluate(() => kposLoad());
    ok(/\$250/.test(await pin(t)), 'the tab\'s card counts Pikkit\'s $250 after the read: ' + await pin(t));
    ok(await t.evaluate(() => !!JSON.parse(localStorage.getItem('posKept1') || '{}').k), 'the read is kept on this device');
    ok(await t.evaluate(() => JSON.parse(localStorage.getItem('posKept1')).k.who !== 'k'), 'kept by a hash of the passcodes, not the passcodes');
    await t.close();

    // 2. the account read held 5 s: the tab opened again has the $250 on its first draw
    HOLD = 5000;
    t = await open('nba_scan.html', '.row.slip'); await t.waitForTimeout(300);
    ok(/\$250/.test(await pin(t)), 'the Novig tab, the read still on its way: the card has $250 at once: ' + await pin(t));
    await t.close();
    // and Compare
    let c = await open('best.html', '.slip[data-k]'); await c.waitForTimeout(300);
    ok(/\$250/.test(await pin(c)), 'Compare, the read still on its way: the card has $250 at once: ' + await pin(c));
    await c.close();

    // 3. nothing kept (a new device): the first draw has no dollars until the read, as before
    t = await open('nba_scan.html', '.row.slip');
    await t.evaluate(() => localStorage.removeItem('posKept1')); await t.close();
    t = await open('nba_scan.html', '.row.slip'); await t.waitForTimeout(300);
    ok(!/\$250/.test(await pin(t)), 'nothing kept: no $250 before the read: ' + JSON.stringify(await pin(t)));
    await t.waitForFunction(() => /\$250/.test([...document.querySelectorAll('.mrow .pin')].map(e => e.textContent).join('|')), null, { timeout: 10000 }).catch(() => {});
    ok(/\$250/.test(await pin(t)), 'and it comes with the read: ' + await pin(t));
    await t.close();

    // 4. another passcode on this device: the kept read is not used
    HOLD = 0; t = await open('nba_scan.html', '.row.slip'); await t.evaluate(() => kposLoad()); await t.close();
    HOLD = 5000;
    t = await open('nba_scan.html', '.row.slip');
    await t.evaluate(() => localStorage.setItem('nbaScanKalshiKey', 'other')); await t.close();
    t = await open('nba_scan.html', '.row.slip'); await t.waitForTimeout(300);
    ok(!/\$250/.test(await pin(t)), 'another passcode: the kept read is not shown: ' + JSON.stringify(await pin(t)));
    await t.close();
    ok(!errs.length, 'no page error ' + errs.join(' | '));
  } catch (e) { fails++; console.log('FAIL ' + (e.stack || e)); }
  await browser.close(); srv.close();
  console.log(fails ? `${fails} FAILED` : 'ALL BETS FIRST DRAW CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
