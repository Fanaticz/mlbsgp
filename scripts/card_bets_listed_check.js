// Every bet a card's header counts is on one of its rows (Max, 12-23, Scoot Henderson's Kalshi card: "$299.92 / QK $382"
// over three plays, none marked: "Not showing what bets I currently have on him"). An account's holding that no slip of the
// card is gets its own row, a Novig bet on a slip under Min EV is listed under a Kalshi card's plays, and an NHL line's
// card lists its bets too. A name with eight such bets lists all eight.
// public/nba_scan.html in Chromium, served from public/, every /api/ call answered here: no server.js, no network, no key.
// Expected final line: "ALL CARD BETS LISTED CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const leg = (stat, line) => ({ id: 'T' + (++n), stat, line, side: 'over', yes: true, p: 0.5, fair: 100, text: '' });
const row = (book, board, player, label, legs, ev, more) => Object.assign({ board, book, key: 'k' + (++n), id: null, player, team: 'POR',
  label, tier: 1, kind: 'x', legs, ev, qk: 1.5, slip_x: 5, j: (1 + ev) / 5, r: 0.3, starts, at: now / 1000 - 30 }, more || {});
const SH = 'Scoot Henderson';
// A stack on a receiver's card: the slip names his quarterback alone. Pikkit names both men by last name (Max, 12-30, his $25
// on Mahomes and Kelce in a row of its own, "not on the board now", under the very slip: "Not matching").
const REC = [['Travis Kelce', 'Mahomes 243+ PASS YDS · 5+ REC · 58+ YDS', 0.136], ['Kenneth Walker III', 'Mahomes 243+ PASS YDS · 3+ REC · 16+ YDS', 0.21],
  ['Chase Brown', 'Burrow 26+ CMP · Burrow 280+ PASS YDS · 4+ REC', 0.13], ['Rashee Rice', 'Mahomes 243+ PASS YDS · 5+ REC · KC -1.5', 0.12], ['Travis Kelce', 'Mahomes 243+ PASS YDS · 5+ REC · 47+ YDS', 0.1]];
const nflBet = (player, label, stake) => ({ player, label, stake, x: 4.215, book: 'novig', p: 0.27 });
const NFLFILE = [nflBet('Patrick Mahomes II + Travis Kelce', 'Mahomes over 242.5 pass yards · Kelce over 4.5 receptions · Kelce over 57.5 rec yards', 25),
  nflBet('Patrick Mahomes II + Kenneth Walker III', 'Mahomes over 242.5 pass yards · Walker over 2.5 receptions · Walker over 15.5 rec yards', 26),
  nflBet('Chase Brown + Joe Burrow', 'Brown over 3.5 receptions · Burrow over 25.5 completions · Burrow over 279.5 pass yards', 27),
  nflBet('Patrick Mahomes II + Rashee Rice', 'Mahomes over 242.5 pass yards · Rice over 4.5 receptions · KC -1.5', 28),
  // a line no slip has: still a row of its own
  nflBet('Patrick Mahomes II + Travis Kelce', 'Mahomes over 242.5 pass yards · Kelce over 4.5 receptions · Kelce over 66.5 rec yards', 29)];
const rowsOf = (book, l) => (/nfl/.test(l) ? REC.map(([p, t, ev]) => row(book, l, p, t, [leg('pyds', 242.5), leg('rec', 4.5), leg('yds', 57.5)], ev)) : /nhl/.test(l) ?
  [row(book, l, 'Jack Hughes + Jesper Bratt', 'Hughes 1+ PTS · Bratt 1+ PTS', [leg('points', 0.5), leg('points', 0.5)], 0.1, { nhl_line: 'NJ F1', nhl_line_names: ['Jack Hughes', 'Jesper Bratt', 'Nico Hischier'] }),
    row(book, l, 'Jesper Bratt + Nico Hischier', 'Bratt 1+ PTS · Hischier 1+ PTS', [leg('points', 0.5), leg('points', 0.5)], 0.09, { nhl_line: 'NJ F1', nhl_line_names: ['Jack Hughes', 'Jesper Bratt', 'Nico Hischier'] })] :
  [row(book, l, SH, '15+ PTS · 4+ REB', [leg('pts', 14.5), leg('reb', 3.5)], 0.27), row(book, l, SH, '4+ REB · 2+ AST', [leg('reb', 3.5), leg('ast', 1.5)], 0.18),
    row(book, l, SH, '10+ PTS · 2+ AST', [leg('pts', 9.5), leg('ast', 1.5)], -0.04), row(book, l, SH, '20+ PTS · 2+ AST', [leg('pts', 19.5), leg('ast', 1.5)], -0.05),
    row(book, l, 'Many Bets', '15+ PTS · 4+ REB', [leg('pts', 14.5), leg('reb', 3.5)], 0.2),
    row(book, l, 'GSW @ LAC', 'LAC TT o113.5 · Total o227.5', [leg('tt', 113.5), leg('tot', 227.5)], 0.12, { qk: 1.29 })]);
const hold = (ticker, title, cost, pays, legs, p) => ({ ticker, title, cost, contracts: pays, legs, p });
const KPOS = [hold('KX1', SH + ' 15+ points · ' + SH + ' 6+ rebounds', 199.92, 1200, [{ id: 'KXNBAPTS-G-PORSHENDERSON0-15', side: 'yes' }, { id: 'KXNBAREB-G-PORSHENDERSON0-6', side: 'yes' }], 0.2),
  // (Kalshi's own title, where the server could not word it: the markets' tickers say the stats)
  hold('KX2', 'yes ' + SH + ': 20+,yes ' + SH + ': 6+', 60, 600, [{ id: 'KXNBAPTS-G-PORSHENDERSON0-20', side: 'yes' }, { id: 'KXNBAAST-G-PORSHENDERSON0-6', side: 'yes' }]),
  ...[1, 2, 3, 4, 5].map(i => hold('KM' + i, `Many Bets ${i + 20}+ points · Many Bets ${i + 4}+ rebounds`, 10 + i, 100, [{ id: 'M' + i, side: 'yes' }, { id: 'N' + i, side: 'yes' }], 0.12)),
  ...[6, 7, 8].map(i => hold('KM' + i, `Many Bets ${i + 20}+ points · Many Bets ${i + 4}+ assists`, 10 + i, 100, [{ id: 'M' + i, side: 'yes' }, { id: 'N' + i, side: 'yes' }], 0.12)),
  hold('KX3', 'Jack Hughes 1+ goals · Nico Hischier 1+ assists', 75, 700, [{ id: 'A', side: 'yes' }, { id: 'B', side: 'yes' }], 0.12)];
const FILE = [{ player: 'Jesper Bratt + Nico Hischier', label: 'Bratt 1+ PTS · Hischier 1+ PTS', stake: 55, x: 4, book: 'novig' }, { player: SH, label: 'over 1.5 assists · over 9.5 points', stake: 40, x: 3.2, book: 'novig' }, ...NFLFILE];
const READS = [];   // the accounts' reads the pages asked for
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const l = u.searchParams.get('league'), book = /^kalshi(?!poly)/.test(l) ? 'kalshi' : /poly/.test(l) ? 'polymarket' : /^px/.test(l) ? 'prophetx' : 'novig', rows = rowsOf(book, l);
    return json({ now, league: l, wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, oldH: 1,
      total: rows.length, done: rows.length, rows, out: 0, events: [], why: {}, boards: [{ league: l, finished: now - 30e3, priced: rows.length }] });
  }
  if (/positions$/.test(u.pathname)) READS.push(u.pathname.split('/').pop() + u.search);
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: KPOS, file: FILE, synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const [q, league] of [['?kalshi=1', 'kalshinbaall'], ['?kalshi=1&poly=1', 'kalshipolynbaall'], ['?px=1', 'pxnba'], ['', 'nba'], ['?kalshi=1', 'kalshinhl'], ['', 'nhl'],
      ['', 'nfl'], ['?kalshi=1', 'kalshinfl'], ['?kalshi=1&poly=1', 'kalshipolynfl'], ['?px=1', 'pxnfl']]) {
      const page = await browser.newPage({ viewport: { width: 400, height: 1200 }, deviceScaleFactor: 2 });
      await page.addInitScript(l => { for (const k of ['nbaScanKey', 'nbaScanKalshiKey']) localStorage.setItem(k, 'k');
        for (const k of ['nbaKalshiScan', 'nbaNovigScan', 'nbaPolyScan', 'nbaPxScan']) localStorage.setItem(k, JSON.stringify({ league: l, minev: 7, sort: 'ev' })); }, league);
      const errs = [];
      page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
      await page.goto(base + '/nba_scan.html' + q);
      await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2500);
      const lg = await page.evaluate(() => LEAGUE);
      await page.evaluate(() => { OPEN_ALL = true; render(); });   // (every card open)
      const p2 = await page.$$eval('.p2', els => els.map(e => e.innerText.replace(/\s+/g, ' ')).join(' | '));
      const rows = await page.$$eval('.row.slip', els => els.map(e => (e.classList.contains('offbet') ? 'OFF ' : '') + e.innerText.replace(/\s+/g, ' ')));
      const has = (off, ...t) => rows.filter(r => r.startsWith('OFF ') === off && t.every(x => r.toLowerCase().includes(x.toLowerCase()))).length === 1;
      ok(!errs.length, `${lg}: no page error ` + errs.join(' '));
      if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, lg + '.png') });
      if (/nhl/.test(league)) ok(has(true, 'Hughes', 'Hischier', '$75'), `${lg}: the line's $75 bet on its own row: ` + JSON.stringify(rows));
      if (/nhl/.test(league)) ok(has(false, 'Bratt', 'Hischier', '$55'), `${lg}: a bet on the line's other pair on its slip`);
      if (/nfl/.test(league)) {
        const FIT = [['58+ rec yards', '$25'], ['16+ rec yards', '$26'], ['280+ pass yards', '$27'], ['Chiefs -1.5', '$28']];
        ok(/nfl/.test(lg) && FIT.every(([t, d]) => has(false, t, d)), `${lg}: each two-player Novig bet is on its own slip: ` + JSON.stringify(rows));
        ok(rows.filter(r => r.startsWith('OFF ')).length === 1 && has(true, '67+ rec yards', '$29'), `${lg}: only the bet on another line has a row of its own`);
        // and that row is drawn as the slips over it are (Max, 12-31: "[Show] the taken bets in same formats")
        const same = await page.evaluate(() => { const o = document.querySelector('.offbet'), s = o && o.previousElementSibling; if (!s) return null;
          const at = (r, q) => { const e = r.querySelector(q), b = e && e.getBoundingClientRect(); return b && b.width ? Math.round(b.left) + '-' + Math.round(b.right) : 'none'; };
          const f = r => ({ cols: ['.cfair', '.px', '.cev', '.csz'].map(q => at(r, q)).join(' '), font: getComputedStyle(r.querySelector('.leg1')).fontSize });
          return { o: f(o), s: f(s), legs: o.querySelectorAll('.leg1').length, px: o.querySelector('.px').innerText.replace(/\s+/g, ' '), top: o.querySelector('.px').classList.contains('top'), sz: o.querySelector('.csz').innerText.replace(/\s+/g, ' ') }; });
        ok(same && same.legs === 3 && same.o.cols === same.s.cols && !/none/.test(same.o.cols) && same.o.font === same.s.font && /\+322 4\.2\dx/.test(same.px) && same.top && same.sz === '$29 in',
          `${lg}: the taken bet's row: a leg a line, its numbers under the slips' own: ` + JSON.stringify(same));
      }
      if (!/nhl|nfl/.test(league)) {
        ok(/\$299\.92/.test(p2), `${lg}: the header counts all three: ` + p2);
        ok(has(true, '15+ PTS', '6+ REB', '$199.92', '+400', 'Kalshi'), `${lg}: the $199.92 holding on its own row, with its fair`);
        ok(has(true, '20+ PTS', '6+ AST', '$60'), `${lg}: the $60 one worded off its markets`);
        ok(has(false, '10+ PTS', '2+ AST', '$40'), `${lg}: the $40 Novig bet on its slip under Min EV`);
        ok(!rows.some(r => /20\+ PTS/.test(r) && /2\+ AST/.test(r)), `${lg}: his other slip under Min EV is not listed`);
        ok(rows.filter(r => /^OFF .*Kalshi/.test(r) && /\$1[1-8]\b/.test(r)).length === 8, `${lg}: eight bets on a name, every one listed`);
        ok(!/kalshi/.test(league) || rows.some(r => /LAC TT/.test(r)) && !rows.some(r => /LAC TT/.test(r) && /left/.test(r)), `${lg}: no "left" on a card with no bets`);
        if (fails) console.log(rows);
      }
      await page.close();
    }
    // Back from the book's own app: both accounts read again at once, past the server's kept answer (Max, 12-23: "I made bet
    // in app. Not syncing", "Can we make it faster")
    for (const f of ['/nba_scan.html?kalshi=1', '/best.html']) {
      const page = await browser.newPage({ viewport: { width: 400, height: 900 } });
      await page.addInitScript(() => { for (const k of ['nbaScanKey', 'nbaScanKalshiKey']) localStorage.setItem(k, 'k');
        let h = false; Object.defineProperty(document, 'hidden', { get: () => h }); Object.defineProperty(document, 'visibilityState', { get: () => (h ? 'hidden' : 'visible') });
        window.hide = v => { h = v; document.dispatchEvent(new Event('visibilitychange')); }; });
      await page.goto(base + f); await page.waitForTimeout(3000);
      await page.evaluate(() => hide(true)); await page.waitForTimeout(600);
      READS.length = 0;
      await page.evaluate(() => hide(false)); await page.waitForTimeout(1200);
      ok(READS.includes('kalshi-positions?fresh=1') && READS.includes('poly-positions?fresh=1'), `${f}: back on screen, both accounts read at once: ` + JSON.stringify(READS));
      await page.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL CARD BETS LISTED CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
