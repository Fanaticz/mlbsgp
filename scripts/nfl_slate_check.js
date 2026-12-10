// NFL's Slate switch (Max, 12-10: "Add a slate button for nfl. Want to just look at today's game"): on Compare and
// every NFL book tab, Slate lists only the next game day's slips (today's while a game today is still to come, else
// the next day with one), on this device's calendar. One switch for every page (localStorage nflSlate). Other sports
// never show it, and it holds its place so nothing beside it moves on a switch of sport.
// public/best.html and public/nba_scan.html in Chromium, served from public/, every /api/ call answered here: no
// server.js, no network, no key. Expected final line: "ALL NFL SLATE CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// The slate is tomorrow (1:00 PM and 4:25 PM on this machine's clock); a game the day after and one already started.
const now = Date.now(), at = (days, h, m) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.getTime(); };
const DAY1 = at(1, 13, 0), DAY1B = at(1, 16, 25), DAY2 = at(2, 20, 15), PAST = now - 3600e3;
const WD = new Date(DAY1).toLocaleDateString(undefined, { weekday: 'short' });
let n = 0;
const row = (board, book, player, starts, x) => ({ board, book, key: 'k' + (++n), id: 'p' + n, player, team: 'KC', label: 'A 50+ YDS · B 1+ TD',
  tier: 1, legs: [{ id: 'L' + n + 'a', text: 'A 50+ YDS', p: 0.5, fair: 100 }, { id: 'L' + n + 'b', text: 'B 1+ TD', p: 0.4, fair: 150 }],
  ev: 0.1, qk: 0.5, slip_x: x, kalshi_x: x, j: 1.1 / x, r: 0.3, starts, at: now / 1000,
  books: { [book]: { x, at: now, board, key: 'k' + n } } });
const NFL = [['Patrick Mahomes', DAY1], ['Josh Allen', DAY1B], ['Lamar Jackson', DAY2], ['Jalen Hurts', PAST]];
const nflRows = (board, book) => NFL.map(([p, s], i) => row(board, book, p, s, 5 + i / 10));
const NBA = () => [row('nba', 'novig', 'Jalen Brunson', DAY2, 6)];

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/best') {
    const sport = u.searchParams.get('sport');
    // (Compare's answer leaves out a started game's slips, as the server does)
    const rows = sport === 'nfl' ? nflRows('kalshinfl', 'kalshi').filter(c => c.starts > now) : sport === 'nba' ? NBA() : [];
    return json({ sport, now, books: ['novig', 'kalshi', 'polymarket', 'prophetx'], status: [], old: 0, oldH: 1, out: 0, rows });
  }
  if (u.pathname === '/api/nba/novig-scan') {
    const league = u.searchParams.get('league');
    const rows = league === 'nfl' ? nflRows('nfl', 'novig') : league === 'kalshinflall' ? nflRows('kalshinfl', 'kalshi') : league === 'nba' ? NBA() : [];
    // (the Kalshi NFL tab is one list of its boards: each board's line)
    const boards = league === 'kalshinflall' ? [{ league: 'kalshinfl', priced: rows.length, finished: now - 30e3, total: rows.length, done: rows.length }] : undefined;
    return json({ now, league, boards, wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length,
      rows, out: 0, events: [], why: {} });
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: [], synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/best.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 1400 } });
    const errs = [];
    const btn = page => page.$eval('#slate', e => ({ vis: getComputedStyle(e).visibility, text: e.textContent.trim(), on: e.classList.contains('on'), x: Math.round(e.getBoundingClientRect().x) }));
    const text = page => page.$eval('#rows', e => e.textContent);
    const status = page => page.$eval('#status', e => e.textContent);

    // 1. Compare, NFL: Slate off lists the week; on, tomorrow's two games only
    const cmp = await ctx.newPage();
    cmp.on('pageerror', e => errs.push('Compare: ' + String(e.stack || e).slice(0, 400)));
    await cmp.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      if (!localStorage.getItem('bestBoard')) localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nfl', minev: -100 })); });
    await cmp.goto(base + '/best.html');
    await cmp.waitForFunction(() => /Lamar/.test(document.getElementById('rows').textContent), null, { timeout: 10000 });
    let b = await btn(cmp), t = await text(cmp);
    ok(b.vis === 'visible' && b.text === 'Slate' && !b.on, 'Compare NFL: the Slate button shows, off: ' + JSON.stringify(b));
    ok(/Mahomes/.test(t) && /Allen/.test(t) && /Lamar/.test(t), 'off: the whole week listed');
    await cmp.click('#slate');
    await cmp.waitForTimeout(200);
    b = await btn(cmp); t = await text(cmp);
    ok(b.on && b.text === 'Slate: ' + WD, `on: it says the day it shows ("${b.text}", want "Slate: ${WD}")`);
    ok(/Mahomes/.test(t) && /Allen/.test(t) && !/Lamar/.test(t), 'on: tomorrow\'s two games only, not the day after\'s');
    ok(/1 on a later day hidden/.test(await status(cmp)), 'the status line says how many a later day hides: ' + (await status(cmp)).slice(0, 160));
    const xNfl = b.x;

    // 2. Compare, NBA: the button is held in its place but not seen, and nothing is filtered
    await cmp.click('#sport button[data-sport="nba"]');
    await cmp.waitForFunction(() => /Brunson/.test(document.getElementById('rows').textContent), null, { timeout: 10000 });
    b = await btn(cmp);
    ok(b.vis === 'hidden' && Math.abs(b.x - xNfl) <= 2, 'NBA: Slate not seen, its place kept (nothing beside it moves): ' + JSON.stringify(b));
    ok(/Brunson/.test(await text(cmp)), 'NBA: a game two days out still listed (Slate is NFL only)');
    await cmp.click('#sport button[data-sport="nfl"]');
    await cmp.waitForFunction(() => /Mahomes/.test(document.getElementById('rows').textContent), null, { timeout: 10000 });
    ok(!/Lamar/.test(await text(cmp)), 'back to NFL: Slate still on');

    // 3. A book tab (Novig NFL) opened after: the same switch, already on; the started game off the board as before
    const tab = await ctx.newPage();
    tab.on('pageerror', e => errs.push('Novig tab: ' + String(e.stack || e).slice(0, 400)));
    await tab.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      if (!localStorage.getItem('nbaNovigScan')) localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nfl', minev: -100 })); });
    await tab.goto(base + '/nba_scan.html');
    await tab.waitForFunction(() => /Mahomes/.test(document.getElementById('rows').textContent), null, { timeout: 15000 });
    await tab.waitForTimeout(500);
    b = await btn(tab); t = await text(tab);
    ok(b.vis === 'visible' && b.on && b.text === 'Slate: ' + WD, 'Novig NFL: Slate on, set from Compare: ' + JSON.stringify(b));
    ok(/Allen/.test(t) && !/Lamar/.test(t) && !/Hurts/.test(t), 'Novig NFL: tomorrow\'s games only (and not the started one)');

    // 4. Off on the tab: Compare follows without a reload
    await tab.click('#slate');
    await tab.waitForTimeout(300);
    t = await text(tab);
    ok(/Lamar/.test(t) && !(await btn(tab)).on, 'Novig NFL, Slate off: the week again');
    await cmp.waitForFunction(() => /Lamar/.test(document.getElementById('rows').textContent), null, { timeout: 5000 }).catch(() => {});
    ok(/Lamar/.test(await text(cmp)), 'Compare, open beside it, follows the switch');

    // 5. The Kalshi NFL tab shows it too; the NBA tab doesn't
    await tab.evaluate(() => localStorage.setItem('nbaKalshiScan', JSON.stringify({ league: 'kalshinflall', minev: -100 })));
    await tab.goto(base + '/nba_scan.html?kalshi');
    await tab.waitForFunction(() => /Mahomes/.test(document.getElementById('rows').textContent), null, { timeout: 15000 }).catch(() => {});
    b = await btn(tab);
    ok(b.vis === 'visible', 'Kalshi NFL: the Slate button shows: ' + JSON.stringify(b));
    await tab.evaluate(() => localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: -100 })));
    await tab.goto(base + '/nba_scan.html');
    await tab.waitForFunction(() => /Brunson/.test(document.getElementById('rows').textContent), null, { timeout: 15000 }).catch(() => {});
    ok((await btn(tab)).vis === 'hidden', 'Novig NBA: no Slate button');

    ok(!errs.length, 'no page error ' + errs.join(' | '));
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} NFL SLATE CHECK(S) FAILED` : 'ALL NFL SLATE CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
