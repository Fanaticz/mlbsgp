// A card's Rescan with a name in the search box prices the whole game (Max, 12-12: "make rescan rescan the whole game
// when i search a team/player and hit rescan"): every slip of the tab on that game, those the search hides too, but not
// those at −5% EV or worse (12-24; utils/slipview.js gameSlips, gameWorth). Without a search, a card's Rescan is its own slips, as before.
// The Novig tab (public/nba_scan.html pcRe, gameKeys) and Compare (public/best.html rsBtn, gameOf) in Chromium, served
// from public/, every /api/ call answered here: no server.js, no network, no key.
// Expected final line: "ALL RESCAN GAME CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), tonight = now + 3 * 3600e3, tomorrow = now + 27 * 3600e3;

// Tonight NYK @ BOS and DEN @ LAL at the same time; tomorrow NYK again. Searching "Tatum" (BOS) takes in the game's
// line, Tatum, and Brunson and Hart (NYK, through the game's line): not Jokic (another game at the same time), not
// tomorrow's Brunson, not Hart's −6% slip; his −4% one is in.
let n = 0;
const row = (player, team, ev, starts, extra) => Object.assign({ board: 'nba', book: 'novig', key: 'k' + (++n), id: player.replace(/[^A-Za-z]/g, '').toLowerCase(),
  player, team, label: player + ' ' + (20 + n) + '+ PTS · 3+ 3PM', tier: 1, kind: 'pts3',
  legs: [{ id: 'L' + n + 'a', text: (20 + n) + '+ PTS', p: 0.45, fair: 122 }, { id: 'L' + n + 'b', text: '3+ 3PM', p: 0.4, fair: 150 }],
  ev, qk: ev > 0 ? 0.3 : 0, slip_x: 4, j: (1 + ev) / 4, r: 0.3, starts, at: now / 1000 }, extra || {});
const ROWS = [
  row('Jayson Tatum', 'BOS', 0.06, tonight),                                  // k1
  row('Jalen Brunson', 'NYK', 0.04, tonight),                                 // k2
  row('Josh Hart', 'NYK', -0.005, tonight),                                   // k3
  row('Josh Hart', 'NYK', -0.06, tonight),                                    // k4 (−5% or worse: not in the game's Rescan)
  row('NYK @ BOS', 'NBA', 0.02, tonight, { kind: 'game' }),                   // k5 (the game's line)
  row('Nikola Jokic', 'DEN', 0.09, tonight),                                  // k6 (another game)
  row('Jalen Brunson', 'NYK', 0.05, tomorrow),                                // k7 (tomorrow's game)
  row('Josh Hart', 'NYK', -0.04, tonight),                                    // k8 (under −1%, over −5%: in the game's Rescan)
];
const want = ['k1', 'k2', 'k3', 'k5', 'k8'];   // (the −4% slip since 12-12, "Didn't work": no −1% rule; not the −6% one since 12-24)
const requoted = [], rescans = [];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const rows = u.searchParams.get('league') === 'nba' ? JSON.parse(JSON.stringify(ROWS)) : [];
    return json({ now, league: 'nba', wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length, rows, out: 0, events: [], why: {} });
  }
  if (u.pathname === '/api/nba/novig-requote') {
    let b = ''; req.on('data', d => (b += d)); req.on('end', () => { const j = JSON.parse(b || '{}'); requoted.push(j.key); json({ error: 'test' }); });
    return;
  }
  if (u.pathname === '/api/nba/best') {
    const rows = u.searchParams.get('sport') === 'nba' ? ROWS.map(r => Object.assign(JSON.parse(JSON.stringify(r)), { books: { novig: { x: 4, at: now, board: 'nba', key: r.key } } })) : [];
    return json({ sport: u.searchParams.get('sport'), now, books: ['novig', 'kalshi', 'prophetx'], status: [], rows });
  }
  if (u.pathname === '/api/nba/rescan') {
    let b = ''; req.on('data', d => (b += d)); req.on('end', () => { rescans.push(JSON.parse(b || '{}')); json({ rescan: null }); });
    return;
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: [], synced: {}, at: now, now });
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
    // 1. The Novig tab
    let page = await browser.newPage({ viewport: { width: 900, height: 1400 } });
    await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: 3 })); });
    let errs = [];
    page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
    await page.goto(base + '/nba_scan.html');
    await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    ok(!errs.length, 'no page error ' + errs.join(' '));
    // gameSlips alone
    const G = await page.evaluate(() => gameSlips([S.rows.find(c => c.key === 'k1')], S.rows).map(c => c.key).sort());
    ok(JSON.stringify(G) === JSON.stringify(['k1', 'k2', 'k3', 'k4', 'k5', 'k8']), "gameSlips: Tatum's game, the Knicks through the game's line, not Jokic or tomorrow: " + JSON.stringify(G));
    const W = await page.evaluate(() => [[{ k: 'a', ev: 0.02 }, { k: 'b', ev: -0.049 }, { k: 'c', ev: -0.05 }, { k: 'd', ev: null }], [{ k: 'e', ev: -0.2 }]].map(a => gameWorth(a).map(c => c.k).join()));
    ok(W[0] === 'a,b,d' && W[1] === 'e', 'gameWorth: −5% or worse left out, no EV yet kept; a game all under it priced whole: ' + W.join(' | '));
    // no search: a card's Rescan is its own slips
    await page.click('button[data-rp="n|jalen brunson"]');
    await page.waitForTimeout(1500);
    ok(JSON.stringify(requoted.slice().sort()) === JSON.stringify(['k2', 'k7']), "no search: Brunson's Rescan is his own two slips: " + JSON.stringify(requoted));
    requoted.length = 0;
    await page.fill('#search', 'Tatum');
    await page.waitForTimeout(600);
    const cards = await page.$$eval('button[data-rp]', els => els.map(e => e.dataset.rp));
    ok(cards.includes('n|jayson tatum') && !cards.includes('n|nikola jokic'), 'the search shows Tatum\'s game, not Jokic\'s (12-12: "Always show game"): ' + JSON.stringify(cards));
    const title = await page.$eval('button[data-rp="n|jayson tatum"]', e => e.title);
    ok(/this game’s slips again/.test(title), 'its title says the game: ' + title);
    await page.click('button[data-rp="n|jayson tatum"]');
    await page.waitForTimeout(2500);
    ok(JSON.stringify(requoted.slice().sort()) === JSON.stringify(want), "searching, Tatum's Rescan prices his whole game: " + JSON.stringify(requoted));
    ok(requoted[0] === 'k1', 'best EV first: ' + JSON.stringify(requoted));
    await page.close();

    // 2. Compare
    page = await browser.newPage({ viewport: { width: 900, height: 1400 } });
    await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 3 })); });
    errs = [];
    page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
    await page.goto(base + '/best.html');
    await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(800);
    ok(!errs.length, 'Compare: no page error ' + errs.join(' '));
    await page.click('button[data-rs="Jalen Brunson"]');
    await page.waitForTimeout(600);
    const r0 = rescans.pop() || {};
    ok(JSON.stringify((r0.items || []).map(i => i.key).sort()) === JSON.stringify(['k2', 'k7']), "Compare, no search: Brunson's Rescan is his own: " + JSON.stringify(r0));
    await page.fill('#search', 'Tatum');
    await page.waitForTimeout(600);
    await page.click('button[data-rs="Jayson Tatum"]');
    await page.waitForTimeout(600);
    const r1 = rescans.pop() || {};
    ok(JSON.stringify((r1.items || []).map(i => i.key).sort()) === JSON.stringify(want), "Compare, searching: Tatum's Rescan sends his game: " + JSON.stringify(r1.items));
    ok(r1.label === 'Jayson Tatum game', 'labelled as the game: ' + r1.label);
    await page.close();
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} RESCAN GAME CHECK(S) FAILED` : 'ALL RESCAN GAME CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
