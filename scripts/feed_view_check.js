// The Newest sort on the book tabs (Max, 12-14: "Can we make a view (or a button) that list more recent plays at the
// top. Don't group by player. Just more a scanner. But keep EV filter on. And also still Show if maxed out on a
// player"): every slip a card of its own, the newest play first (row.found, server.js nvFound), Min EV still filtering,
// and a maxed name tagged on each of his slips. Also server.js nvFound itself, lifted out of the file and run alone.
// public/nba_scan.html in Chromium, served from public/, every /api/ call answered here: no server.js, no network,
// no key. Expected final line: "ALL FEED VIEW CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// 0. server.js nvFound: stamped once when a slip goes over fair, kept while it stays over, forgotten at fair or under
{
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const m = src.match(/const NV_FOUND = new Map\(\)[\s\S]*?\nfunction nvFound[\s\S]*?\n}\n/);
  ok(!!m, 'server.js: nvFound found');
  const nvFound = new Function(m[0] + '; return nvFound;')();
  const r1 = { key: 'a', at: 1000, ev: 0.05 };
  ok(nvFound('nba', r1, 0.05) === 1000000 && r1.found === 1000000, 'a new play: stamped with when it was priced');
  const r2 = { key: 'a', at: 2000, ev: 0.06 };   // the next pass's row for the same slip, a new object
  ok(nvFound('nba', r2, 0.06) === 1000000 && r2.found === 1000000, 'priced again, still over fair: the first stamp kept');
  ok(nvFound('nba', r2, -0.01) === 0 && !('found' in r2), 'under fair: forgotten');
  const r3 = { key: 'a', at: 3000 };
  ok(nvFound('nba', r3, 0.02) === 3000000, 'over fair again: new again');
  ok(nvFound('nfl', { key: 'a', at: 4000 }, 0.02) === 4000000, 'another board\'s slip of the same key: its own stamp');
  ok(nvFound('nba', { key: 'b', at: 5000, found: 4500000 }, 0.1) === 4500000, 'a row loaded from the boards file keeps its stamp');
}

const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const row = (board, book, player, team, label, qk, x, ev, foundMinAgo) => ({ board, book, key: 'k' + (++n), id: player.replace(/ /g, '').toLowerCase(),
  player, team, label, tier: 1, kind: 'pts',
  legs: [{ id: 'L' + n + 'a', text: label.split(' · ')[0], p: 0.5, fair: 100 }, { id: 'L' + n + 'b', text: label.split(' · ')[1], p: 0.5, fair: 100 }],
  ev, qk, slip_x: x, kalshi_x: x, j: (1 + ev) / x, r: 0.3, starts, at: now / 1000 - 30, ...(foundMinAgo != null ? { found: now - foundMinAgo * 60e3 } : {}) });
const BOARDS = {
  nba: () => [row('nba', 'novig', 'Jalen Brunson', 'NYK', 'Brunson 25+ PTS · Brunson 6+ AST', 0.6, 4, 0.10, 10),
    row('nba', 'novig', 'Jalen Brunson', 'NYK', 'Brunson 30+ PTS · Brunson 8+ AST', 0.3, 9, 0.12, 2),
    row('nba', 'novig', 'Jayson Tatum', 'BOS', 'Tatum 25+ PTS · Tatum 8+ REB', 0.5, 4.5, 0.08, 5),
    row('nba', 'novig', 'Jaylen Brown', 'BOS', 'Brown 20+ PTS · Brown 5+ REB', 0.5, 3, 0.01, 1)],   // under Min EV 3
  kalshinbaall: () => [row('kalshinbaall', 'kalshi', 'Jalen Brunson', 'NYK', 'Brunson 25+ PTS · Brunson 6+ AST', 0.6, 4, 0.10, 10),
    row('kalshinbaall', 'kalshi', 'Jayson Tatum', 'BOS', 'Tatum 25+ PTS · Tatum 8+ REB', 0.5, 4.5, 0.08, 5)],
};
let POS = [];
const MADE = {};
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const league = u.searchParams.get('league');
    const rows = MADE[league] || (MADE[league] = (BOARDS[league] || (() => []))());
    return json({ now, league, wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length,
      rows, out: 0, events: [], why: {} });
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: POS, file: [], synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/nba_scan.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const open = async (q, ls, league, sort, pos, mine, width) => {
      POS = pos || [];
      const page = await browser.newPage({ viewport: { width: width || 900, height: 1400 } });
      await page.addInitScript(([ls, league, sort, mine]) => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem(ls, JSON.stringify({ league, minev: 3, sort }));
        if (mine) { localStorage.setItem('nbaScanMyBets', JSON.stringify(mine)); localStorage.setItem('nvFlagged1', '1'); } }, [ls, league, sort, mine || null]);
      const errs = [];
      page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
      await page.goto(base + '/nba_scan.html' + q);
      await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2500);
      const cards = await page.$$eval('.pc', els => els.map(e => ({ c: e.dataset.c, who: (e.querySelector('.pwho b') || {}).textContent,
        shut: e.classList.contains('shut'), mx: !!e.querySelector('.tag.mx'), fnew: ((e.querySelector('.fnew') || {}).textContent || '').trim(),
        p2: ((e.querySelector('.p2') || {}).textContent || '').replace(/\s+/g, ' ').trim() })));
      const slips = await page.$$eval('.row.slip', els => els.map(e => e.dataset.k));
      return { page, cards, slips, errs };
    };

    // 1. Novig NBA, Newest: a card a slip, newest play first; the slip under Min EV not listed
    let { page, cards, slips, errs } = await open('', 'nbaNovigScan', 'nba', 'new');
    ok(!errs.length, 'Novig Newest: no page error ' + errs.join(' '));
    ok(cards.length === 3 && cards.every(c => c.c.startsWith('f|') && !c.shut), 'three cards, one a slip, all open: ' + JSON.stringify(cards.map(c => [c.c, c.shut])));
    ok(cards.map(c => c.c).join() === 'f|nba|k2,f|nba|k3,f|nba|k1', 'newest play first (2m, 5m, 10m ago): ' + cards.map(c => c.c));
    ok(cards.map(c => c.who).join() === 'Jalen Brunson,Jayson Tatum,Jalen Brunson', 'Brunson\'s two slips apart, not grouped: ' + cards.map(c => c.who));
    ok(slips.join() === 'nba|k2,nba|k3,nba|k1', 'each card\'s one slip drawn under it: ' + slips);
    ok(!slips.includes('nba|k4'), 'Min EV still filters (Brown at +1% on a Min EV of 3)');
    ok(cards[0].fnew === 'new 2m ago', 'how long ago it became a play: ' + cards[0].fnew);
    ok(cards.every(c => !c.mx), 'no bets: nobody maxed');
    // tapping a feed card's header does not fold it
    await page.click('.pc[data-c="f|nba|k2"] .pwho');
    await page.waitForTimeout(300);
    ok(!(await page.$eval('.pc[data-c="f|nba|k2"]', e => e.classList.contains('shut'))), 'a feed card does not fold on a tap');
    await page.close();

    // 2. The same with $200 noted on Brunson (his best slip's QK $150): Maxed on both his slips, none on Tatum
    ({ page, cards, errs } = await open('', 'nbaNovigScan', 'nba', 'new', [], [{ id: 'b1', at: now, key: 'k1', board: 'nba', player: 'Jalen Brunson',
      team: 'NYK', label: 'Brunson 25+ PTS · Brunson 6+ AST', stake: 200, x: 4, starts, via: 'button' }]));
    ok(!errs.length, 'Novig Newest with a bet: no page error ' + errs.join(' '));
    const bru = cards.filter(c => c.who === 'Jalen Brunson'), tat = cards.find(c => c.who === 'Jayson Tatum');
    ok(bru.length === 2 && bru.every(c => c.mx), 'Brunson maxed: tagged on each of his slips: ' + JSON.stringify(bru));
    ok(bru.every(c => /^\$200 \/ /.test(c.p2) && /over|Full/.test(c.p2)), 'his name\'s money line on each: ' + bru.map(c => c.p2));
    ok(tat && !tat.mx, 'Tatum not maxed');
    await page.close();

    // 3. Best EV (the default) is as before: Brunson's two slips on one card
    ({ page, cards, slips, errs } = await open('', 'nbaNovigScan', 'nba', 'ev'));
    ok(!errs.length && cards.filter(c => c.who === 'Jalen Brunson').length === 1 && !cards.some(c => c.c.startsWith('f|')), 'Best EV: one card a name, as before: ' + cards.map(c => c.c));
    await page.close();

    // 4. Kalshi NBA, Newest, $150 in on Brunson (his QK $150): Maxed there too
    ({ page, cards, errs } = await open('?kalshi', 'nbaKalshiScan', 'kalshinbaall', 'new',
      [{ title: 'yes Jalen Brunson: 25+ points,yes Jalen Brunson: 6+ assists', contracts: 40, cost: 150, fees: 0, ticker: 'KX1', legs: [{ id: 'KXB1', side: 'yes' }, { id: 'KXB2', side: 'yes' }] }]));
    ok(!errs.length, 'Kalshi Newest: no page error ' + errs.join(' '));
    ok(cards.map(c => c.c).join() === 'f|kalshinbaall|k6,f|kalshinbaall|k5', 'Kalshi: newest first: ' + cards.map(c => c.c));
    const kb = cards.find(c => c.who === 'Jalen Brunson');
    ok(kb && kb.mx, 'Kalshi: Brunson maxed: ' + JSON.stringify(kb));
    ok(!cards.find(c => c.who === 'Jayson Tatum').mx, 'Kalshi: Tatum not');
    await page.close();

    // 5. On a phone, the Newest list is no wider than the screen
    ({ page, errs } = await open('', 'nbaNovigScan', 'nba', 'new', [], null, 390));
    const w = await page.evaluate(() => { const d = document.documentElement; return { sw: d.scrollWidth, cw: d.clientWidth }; });
    ok(!errs.length && w.sw <= w.cw, `phone: no sideways scroll (${w.sw}px in ${w.cw}px)`);
    await page.close();
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL FEED VIEW CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
