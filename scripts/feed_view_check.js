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
    Object.assign(row('nba', 'novig', 'Jayson Tatum', 'BOS', 'Tatum 25+ PTS · Tatum 8+ REB', 0.5, 4.5, 0.08, 5), { gtd: 'Questionable: ankle' }),   // GTD by his name (Max, 12-15: "No injury tag")
    row('nba', 'novig', 'Jaylen Brown', 'BOS', 'Brown 20+ PTS · Brown 5+ REB', 0.5, 3, 0.01, 1)],   // under Min EV 3
  kalshinbaall: () => [row('kalshinbaall', 'kalshi', 'Jalen Brunson', 'NYK', 'Brunson 25+ PTS · Brunson 6+ AST', 0.6, 4, 0.10, 10),
    Object.assign(row('kalshinbaall', 'kalshi', 'Jayson Tatum', 'BOS', 'Tatum 25+ PTS · Tatum 8+ REB', 0.5, 4.5, 0.08, 5), { gtd: 'Questionable: ankle' }),
    // under fair with money on it: off his card and the feed (12-15) (Max: "A negative?")
    Object.assign(row('kalshinbaall', 'kalshi', 'Collin Gillespie', 'PHX', 'Gillespie 10+ PTS · Gillespie 4+ AST', 0.4, 3.17, -0.024, null), { legs: [{ id: 'KXG1', text: '10+ PTS', p: 0.5, fair: 100 }, { id: 'KXG2', text: '4+ AST', p: 0.5, fair: 100 }] })],
};
let POS = [];
const MADE = {};
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const league = u.searchParams.get('league');
    const rows = MADE[league] || (MADE[league] = (BOARDS[league] || (() => []))());
    // (a pass running since 10 s ago: every slip was priced before it)
    return json({ now, league, wide: false, scanning: league === 'nba', busy: null, started: league === 'nba' ? now - 10e3 : now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length,
      rows, out: 0, events: [], why: {} });
  }
  if (u.pathname === '/api/nba/best') {
    // Compare: three slips on Kalshi, each found a different time ago; one under Min EV
    const r = (key, player, label, x, ev, minAgo) => ({ board: 'kalshinbaall', key, player, team: 'NYK', label, j: (1 + ev) / x, r: 0.3, starts, at: now / 1000 - 30,
      found: now - minAgo * 60e3, legs: [{ id: key + 'a', text: label.split(' · ')[0], fair: 100 }, { id: key + 'b', text: label.split(' · ')[1], fair: 100 }],
      books: { kalshi: { x, at: now - 30e3, board: 'kalshinbaall', key } } });
    return json({ sport: 'nba', now, books: ['kalshi'], status: [{ book: 'kalshi', finished: now - 60e3 }], old: 0, oldH: 1, out: 0,
      rows: [r('c1', 'Jalen Brunson', 'Brunson 25+ PTS · Brunson 6+ AST', 4, 0.10, 10), r('c2', 'Jalen Brunson', 'Brunson 30+ PTS · Brunson 8+ AST', 9, 0.12, 2),
        Object.assign(r('c3', 'Jayson Tatum', 'Tatum 25+ PTS · Tatum 8+ REB', 4.5, 0.08, 5), { gtd: 'Questionable: ankle' }), r('c5', 'Collin Gillespie', 'Gillespie 10+ PTS · Gillespie 4+ AST', 3.17, -0.024, 0), r('c4', 'Jaylen Brown', 'Brown 20+ PTS · Brown 5+ REB', 3, 0.01, 1)] });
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
      await page.waitForSelector('.pc, .feed', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2500);
      // a Newest card is .feed (the slip alone, no header); the other sorts' cards are .pc
      const cards = await page.$$eval('.pc, .feed', els => els.map(e => ({ c: e.dataset.c || e.dataset.f, who: (e.querySelector('.pwho b') || {}).textContent,
        head: !!e.querySelector('.p1'), fwho: (((e.querySelector('.fwho') || {}).firstChild || {}).textContent || '').trim(), gtd: !!e.querySelector('.fwho .tag.q'), mx: !!e.querySelector('.tag.mx'), mxt: ((e.querySelector('.tag.mx') || {}).textContent || '').trim(), full: !!e.querySelector('.tag.mx.out'), fnew: ((e.querySelector('.fnew') || {}).textContent || '').trim(),
        sz: ((e.querySelector('.csz small') || {}).textContent || '').trim() })));
      const slips = await page.$$eval('.row.slip', els => els.map(e => e.dataset.k));
      return { page, cards, slips, errs };
    };

    // 1. Novig NBA, Newest: a card a slip, newest play first; the slip under Min EV not listed
    let { page, cards, slips, errs } = await open('', 'nbaNovigScan', 'nba', 'new');
    ok(!errs.length, 'Novig Newest: no page error ' + errs.join(' '));
    ok(cards.length === 3 && cards.every(c => c.c.startsWith('f|') && !c.head), 'three slips, each alone, no name header (Max: "Just show the play"): ' + JSON.stringify(cards.map(c => [c.c, c.head])));
    ok(cards.map(c => c.c).join() === 'f|nba|k2,f|nba|k3,f|nba|k1', 'newest play first (2m, 5m, 10m ago): ' + cards.map(c => c.c));
    ok(cards.map(c => c.fwho).join() === 'Jalen Brunson,Jayson Tatum,Jalen Brunson', 'each slip says whose it is (Max: "Didn\'t say player"): ' + cards.map(c => c.fwho));
    ok(cards.map(c => c.gtd).join() === 'false,true,false', 'GTD by Tatum\'s name only, as on his card (Max: "No injury tag"): ' + cards.map(c => c.gtd));
    ok(slips.join() === 'nba|k2,nba|k3,nba|k1', 'each card\'s one slip drawn under it: ' + slips);
    ok(!slips.includes('nba|k4'), 'Min EV still filters (Brown at +1% on a Min EV of 3)');
    ok(!(await page.$('.row.slip.old')), 'a pass running: the feed is not dimmed (Max: "Why did it fade")');
    ok(cards[0].fnew === 'new 2m ago', 'how long ago it became a play: ' + cards[0].fnew);
    ok(cards.every(c => !c.mx), 'no bets: nobody maxed');
    await page.close();

    // 2. The same with $200 noted on Brunson (his best slip's QK $150): Maxed on both his slips, none on Tatum
    ({ page, cards, errs } = await open('', 'nbaNovigScan', 'nba', 'new', [], [{ id: 'b1', at: now, key: 'k1', board: 'nba', player: 'Jalen Brunson',
      team: 'NYK', label: 'Brunson 25+ PTS · Brunson 6+ AST', stake: 200, x: 4, starts, via: 'button' }]));
    ok(!errs.length, 'Novig Newest with a bet: no page error ' + errs.join(' '));
    const bru = cards.filter(c => /\|k[12]$/.test(c.c)), tat = cards.find(c => c.c.endsWith('|k3'));
    // (Max, 12-15: "Maxed tag too harsh", then "Maybe just say like $xxx other slip"): the dollars on his other slips, white as
    // he is maxed; the slip that holds the $200 says it in its own In line and has no tag
    const b2 = bru.find(c => c.c.endsWith('|k2')), b1 = bru.find(c => c.c.endsWith('|k1'));
    ok(bru.length === 2 && b2.mxt === '$200 on other slip' && b2.full, 'Brunson maxed: his other slip says "$200 on other slip": ' + JSON.stringify(b2));
    ok(b1 && !b1.mx, 'the slip with the $200 on it: no tag (its In line says it): ' + JSON.stringify(b1));
    ok(bru.every(c => c.sz === 'full'), 'no room offered on his slips: ' + bru.map(c => c.sz));
    ok(tat && !tat.mx, 'Tatum not maxed');
    await page.close();

    // 3. Best EV (the default) is as before: Brunson's two slips on one card
    ({ page, cards, slips, errs } = await open('', 'nbaNovigScan', 'nba', 'ev'));
    ok(await page.evaluate(() => / old/.test(rowCls(S.rows[0], false, false, false))), 'Best EV: a pass running still dims the slips priced before it, as before');
    ok(!errs.length && cards.filter(c => c.who === 'Jalen Brunson').length === 1 && cards.every(c => c.head && !c.c.startsWith('f|')), 'Best EV: one card a name, as before: ' + cards.map(c => c.c));
    await page.close();

    // 4. Kalshi NBA, Newest, $150 in on Brunson (his QK $150): Maxed there too
    ({ page, cards, errs } = await open('?kalshi', 'nbaKalshiScan', 'kalshinbaall', 'new',
      [{ title: 'yes Jalen Brunson: 25+ points,yes Jalen Brunson: 6+ assists', contracts: 40, cost: 150, fees: 0, ticker: 'KX1', legs: [{ id: 'KXB1', side: 'yes' }, { id: 'KXB2', side: 'yes' }] },
       { title: 'yes Collin Gillespie: 10+ points,yes Collin Gillespie: 4+ assists', contracts: 80, cost: 249.91, fees: 0, ticker: 'KX2', legs: [{ id: 'KXG1', side: 'yes' }, { id: 'KXG2', side: 'yes' }] }]));
    ok(!errs.length, 'Kalshi Newest: no page error ' + errs.join(' '));
    ok(cards.map(c => c.c).join() === 'f|kalshinbaall|k6,f|kalshinbaall|k5', 'Kalshi: newest first, Gillespie\'s −2.4% with money on it left off: ' + cards.map(c => c.c));
    ok(cards.map(c => c.fwho).join() === 'Jayson Tatum,Jalen Brunson', 'Kalshi: the name over each slip: ' + cards.map(c => c.fwho));
    ok(cards.map(c => c.gtd).join() === 'true,false', 'Kalshi: GTD by Tatum\'s name: ' + cards.map(c => c.gtd));
    const kb = cards.find(c => c.c.endsWith('|k5'));
    ok(kb && kb.mxt === '$150 on other slips' && kb.full, 'Kalshi: Brunson maxed, the $150 on his other slips: ' + JSON.stringify(kb));
    ok(!cards.find(c => c.c.endsWith('|k6')).mx, 'Kalshi: Tatum not');
    await page.close();

    // 5. Kalshi NBA, Best EV, the same bets: Gillespie's −2.4% slip with money on it, on a card with no play, is not
    // listed (Max, 12-15: "I don't care to show my plays after I play them"); Brunson's card lists its plays
    ({ page, cards, errs } = await open('?kalshi', 'nbaKalshiScan', 'kalshinbaall', 'ev',
      [{ title: 'yes Jalen Brunson: 25+ points,yes Jalen Brunson: 6+ assists', contracts: 40, cost: 150, fees: 0, ticker: 'KX1', legs: [{ id: 'KXB1', side: 'yes' }, { id: 'KXB2', side: 'yes' }] },
       { title: 'yes Collin Gillespie: 10+ points,yes Collin Gillespie: 4+ assists', contracts: 80, cost: 249.91, fees: 0, ticker: 'KX2', legs: [{ id: 'KXG1', side: 'yes' }, { id: 'KXG2', side: 'yes' }] }]));
    ok(!errs.length, 'Kalshi Best EV: no page error ' + errs.join(' '));
    const whos = cards.map(c => c.who).join();
    ok(!/Gillespie/.test(whos) && /Brunson/.test(whos), 'Kalshi Best EV: Gillespie\'s card, only his bet slip under Min EV, not listed: ' + whos);
    await page.close();

    // 6. Compare, Newest (Max: "Yes" to it there too): the play alone, newest first, Maxed on Brunson's with $250 in (his best QK $208)
    {
      POS = [{ title: 'yes Jalen Brunson: 25+ points,yes Jalen Brunson: 6+ assists', contracts: 60, cost: 250, fees: 0, ticker: 'KX1', legs: [{ id: 'c1a', side: 'yes' }, { id: 'c1b', side: 'yes' }] },
        { title: 'yes Collin Gillespie: 10+ points,yes Collin Gillespie: 4+ assists', contracts: 80, cost: 249.91, fees: 0, ticker: 'KX2', legs: [{ id: 'c5a', side: 'yes' }, { id: 'c5b', side: 'yes' }] }];
      const pg = await browser.newPage({ viewport: { width: 900, height: 1400 } });
      const e2 = []; pg.on('pageerror', e => e2.push(String(e.stack || e).slice(0, 600)));
      await pg.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 3, sort: 'new' })); });
      await pg.goto(base + '/best.html');
      await pg.waitForSelector('.feed', { timeout: 15000 }).catch(() => {});
      await pg.waitForTimeout(2500);
      const fs2 = await pg.$$eval('.feed', els => els.map(e => ({ k: e.dataset.f, head: !!e.querySelector('.pc, .p1'), fwho: (((e.querySelector('.fwho') || {}).firstChild || {}).textContent || '').trim(), gtd: !!e.querySelector('.fwho .tag.q'), mx: !!e.querySelector('.tag.mx'), mxt: ((e.querySelector('.tag.mx') || {}).textContent || '').trim(), full: !!e.querySelector('.tag.mx.out'), fnew: ((e.querySelector('.fnew') || {}).textContent || '').trim() })));
      ok(!e2.length, 'Compare Newest: no page error ' + e2.join(' '));
      ok(fs2.map(f => f.k.split('|').pop()).join() === 'c2,c3,c1', 'Compare: newest first, Brown under Min EV and Gillespie\'s −2.4% with money on it left out: ' + fs2.map(f => f.k));
      ok(fs2.map(f => f.fwho).join() === 'Jalen Brunson,Jayson Tatum,Jalen Brunson', 'Compare: the name over each slip: ' + fs2.map(f => f.fwho));
      ok(fs2.map(f => f.gtd).join() === 'false,true,false', 'Compare: GTD by Tatum\'s name: ' + fs2.map(f => f.gtd));
      ok(fs2.every(f => !f.head) && !(await pg.$('.pc')), 'Compare: no name header');
      ok(fs2.filter(f => f.mx).map(f => f.k.split('|').pop()).sort().join() === 'c1,c2', 'Compare: Maxed on both Brunson slips only: ' + JSON.stringify(fs2));
      ok(fs2.filter(f => f.mx).every(f => f.mxt === '$250 on other slips' && f.full), 'Compare: "$250 on other slips": ' + JSON.stringify(fs2));
      ok(fs2[0].fnew === 'new 2m ago', 'Compare: how long ago: ' + fs2[0].fnew);
      await pg.close();
      POS = [];
    }

    // 4b. The Grade sort is a feed too (Max, 12-18: "I rather the sort show the slips vs groups"): a slip a card, no name
    // header, the best rating first, on a book tab and on Compare
    {
      const LAD = ['F', 'D', 'C−', 'C', 'C+', 'B−', 'B', 'B+', 'A−', 'A', 'A+'];
      const down = gs => gs.every((g, i) => !i || LAD.indexOf(gs[i - 1]) >= LAD.indexOf(g));
      ({ page, cards, errs } = await open('', 'nbaNovigScan', 'nba', 'grade'));
      const g1 = await page.$$eval('.feed', els => els.map(e => ((e.querySelector('.grd') || {}).textContent || '').trim()));
      ok(!errs.length, 'Novig Grade: no page error ' + errs.join(' '));
      ok(cards.length === 3 && cards.every(c => c.c.startsWith('f|') && !c.head) && !(await page.$('.pc')), 'Grade: three slips, each alone, no name header: ' + JSON.stringify(cards.map(c => [c.c, c.head])));
      ok(g1.length === 3 && g1.every(g => LAD.includes(g)) && down(g1), 'Grade: the best rating first: ' + g1);
      await page.close();
      const pg = await browser.newPage({ viewport: { width: 900, height: 1400 } });
      const e2 = []; pg.on('pageerror', e => e2.push(String(e.stack || e).slice(0, 600)));
      await pg.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 3, sort: 'grade' })); });
      await pg.goto(base + '/best.html');
      await pg.waitForSelector('.feed', { timeout: 15000 }).catch(() => {});
      await pg.waitForTimeout(2500);
      const g2 = await pg.$$eval('.feed', els => els.map(e => ((e.querySelector('.grd') || {}).textContent || '').trim()));
      ok(!e2.length, 'Compare Grade: no page error ' + e2.join(' '));
      ok(g2.length === 3 && !(await pg.$('.pc')) && g2.every(g => LAD.includes(g)) && down(g2), 'Compare Grade: three slips alone, the best rating first: ' + g2);
      await pg.close();
    }

    // 5. On a phone, the Newest list is no wider than the screen
    ({ page, errs } = await open('', 'nbaNovigScan', 'nba', 'new', [], null, 390));
    const w = await page.evaluate(() => { const d = document.documentElement; return { sw: d.scrollWidth, cw: d.clientWidth }; });
    ok(!errs.length && w.sw <= w.cw, `phone: no sideways scroll (${w.sw}px in ${w.cw}px)`);
    await page.close();

    // 6. The title's line is over the legs, never on them, at every width; at 1100px and up the list is beside the ticket
    // with a padding of its own (Max, 12-22: "messed up", the game drawn over the first leg)
    const over = pg => pg.$$eval('.feed', els => els.map(e => {
      const t = e.querySelector('.fwho .fn').getBoundingClientRect(), l = e.querySelector('.slab').getBoundingClientRect();
      return { gap: Math.round(l.top - t.bottom), dx: Math.round(l.left - t.left) }; }));
    for (const width of [390, 900, 1200, 1734]) {
      ({ page, errs } = await open('', 'nbaNovigScan', 'nba', 'new', [], null, width));
      const o = await over(page), split = await page.evaluate(() => document.body.classList.contains('split'));
      ok(o.length === 3 && o.every(x => x.gap >= 0), `Novig Newest at ${width}px: the title clear of the first leg: ` + JSON.stringify(o));
      if (width >= 1100) ok(split && o.every(x => x.dx === 0), `at ${width}px, beside the ticket: the title in line with the legs`);
      if (process.env.SHOT && width === 1734) await page.screenshot({ path: process.env.SHOT + '/novig.png', clip: { x: 0, y: 0, width: 1734, height: 800 } });
      await page.close();
      const pg = await browser.newPage({ viewport: { width, height: 1400 } });
      await pg.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 3, sort: 'new' })); });
      await pg.goto(base + '/best.html');
      await pg.waitForSelector('.feed', { timeout: 15000 }).catch(() => {});
      const c = await over(pg);
      ok(c.length === 3 && c.every(x => x.gap >= 0), `Compare Newest at ${width}px: the title clear of the first leg: ` + JSON.stringify(c));
      if (process.env.SHOT && width === 1734) await pg.screenshot({ path: process.env.SHOT + '/compare.png', clip: { x: 0, y: 0, width: 1734, height: 800 } });
      await pg.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL FEED VIEW CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
