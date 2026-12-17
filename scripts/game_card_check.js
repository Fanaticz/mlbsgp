// One card a game on the book tabs and Compare, named "Falcons @ Browns" (Max, 12-12: "Inconsistent naming. Falcons etc",
// the Kalshi NFL tab showing Falcons @ Browns as "CLE vs ATL · Falcons @ Browns", "ATL Falcons @ CLE Browns · game" and
// Broncos @ Jets as "NYJ vs DEN", "DEN vs NYJ", "DEN Broncos @ NY Jets"). A team's quarter and half slips
// (builds.nflq1_candidates: player "CLE vs ATL", game "ATL @ CLE") and the game's own slips (player "ATL @ CLE") share
// one card (utils/fmt.js rowGame, gameCard, gameNick); a player's card stays his own.
// public/nba_scan.html (the Kalshi NFL tab) and public/best.html (Compare's NFL) in Chromium off made-up rows: no
// server.js, no network, no key. Expected final line: "ALL GAME CARD CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = path.join(__dirname, '..', 'public');
const now = Date.now(), starts = now + 20 * 3600e3;
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
let n = 0;
const row = (board, player, team, game, label, ev) => { n++; const x = 3 + n * 0.1;
  return { board, book: 'kalshi', key: 'k' + n, id: (player.includes(' vs ') ? 'KXG:' + team : player.includes(' @ ') ? 'KXG:game' : 'pl' + player), player, team, game,
    label, tier: 1, kind: player.includes(' ') && /vs|@/.test(player) ? 'game' : 'b:pa', ev, qk: Math.max(0, ev) * 3, slip_x: x, kalshi_x: x, j: (1 + ev) / x, r: 0.6, starts,
    at: now / 1000 - 60, books: { kalshi: { x, at: now - 60000, board, key: 'k' + n, combo: 'KX' + n } }, fair: 200,
    legs: label.split(' · ').map((t, i) => ({ id: 'KXL' + n + i, stat: 'PTS', line: 6.5, side: 'over', name: player, text: t, p: 0.5, fair: 100, fvb: ['kalshi'] })) }; };
const rows = [
  row('kalshinflq1', 'CLE vs ATL', 'CLE', 'ATL @ CLE', 'CLE wins 1Q · CLE wins 1H', 0.05),
  row('kalshinflq1', 'ATL vs CLE', 'ATL', 'ATL @ CLE', 'ATL wins 1Q · ATL wins 1H', 0.04),
  row('kalshinflq1', 'ATL @ CLE', 'game', 'ATL @ CLE', '1Q Under 6.5 · 1H Under 17.5', 0.03),
  row('kalshinflq1', 'NYJ vs DEN', 'NYJ', 'DEN @ NYJ', 'NYJ wins 1Q · NYJ wins 1H', 0.06),
  row('kalshinflq1', 'DEN vs NYJ', 'DEN', 'DEN @ NYJ', 'DEN wins 1Q · DEN wins 1H', 0.02),
  row('kalshinflq1', 'DEN @ NYJ', 'game', 'DEN @ NYJ', '1Q Over 6.5 · 1H Over 17.5', 0.01),
  row('kalshinfl', 'Bijan Robinson', 'ATL', 'ATL @ CLE', '80+ rush yds · Anytime TD', 0.07),
];
const nv = JSON.stringify({ now, league: 'kalshinflall', wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length, rows, out: 0, events: [], why: {},
  boards: ['kalshinfl', 'kalshinflline', 'kalshinfltri', 'kalshinflq1'].map(league => ({ league, scanning: false, started: now - 60e3, finished: now - 30e3, total: 2, done: 2, priced: 2 })) });
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(typeof o === 'string' ? o : JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') return json(nv);
  if (u.pathname === '/api/nba/best') return json({ sport: 'nfl', now, books: ['novig', 'kalshi', 'polymarket', 'prophetx'], status: [{ book: 'kalshi', finished: now - 60000 }], old: 0, oldH: 1, out: 0, rows });
  // $20 on ATL's slip (row 2), not the card's top slip (CLE's): the card's header adds it up (Max, 12-12: "Not adding")
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [{ ticker: 'KX2', title: 'ATL wins 1Q, ATL wins 1H', contracts: 60, cost: 20,
    legs: [{ id: 'KXL20', side: 'yes' }, { id: 'KXL21', side: 'yes' }] }], file: [], synced: {}, at: now, now });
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
  const page = await browser.newPage({ viewport: { width: 402, height: 874 } });
  const errs = []; page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 400)));
  await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
    localStorage.setItem('nbaKalshiScan', JSON.stringify({ league: 'kalshinflall', minev: -20 })); });
  await page.goto(base + '/nba_scan.html?kalshi');
  await page.evaluate(() => { if (typeof LEAGUE !== 'undefined' && LEAGUE !== 'kalshinflall') { const b = document.querySelector('[data-league="kalshinflall"]'); if (b) { b.hidden = false; b.click(); } } });
  await page.waitForFunction(() => document.querySelectorAll('.pc').length > 0, null, { timeout: 20000 }).catch(async () => { console.log('LEAGUE', await page.evaluate(() => LEAGUE), (await page.evaluate(() => document.getElementById('rows') ? document.getElementById('rows').innerText : document.body.innerText)).slice(0, 600), errs); });
  await page.waitForTimeout(1500);
  const titles = await page.evaluate(() => [...document.querySelectorAll('.pc .pwho')].map(e => ({ b: e.querySelector('b').textContent, s: e.querySelector('small').textContent })));
  console.log('     Kalshi NFL cards: ' + titles.map(t => t.b + ' [' + t.s + ']').join(' | '));
  ok(titles.length === 3, 'Kalshi NFL tab: three cards (two games, one player), was seven');
  ok(titles.filter(t => t.b === 'Falcons @ Browns').length === 1 && titles.filter(t => t.b === 'Broncos @ Jets').length === 1, 'each game one card, "Falcons @ Browns", "Broncos @ Jets"');
  ok(titles.filter(t => / vs |game/.test(t.b + t.s)).length === 0, 'no "CLE vs ATL" title and no "game" under one');
  const bj = titles.find(t => t.b === 'Bijan Robinson');
  // (by its codes since 12-16, beside the two logos: Max, "Instead of just saying Chargers, say SF @ LAC with logos")
  ok(bj && /^ATL @ CLE · /.test(bj.s), 'a player\'s card stays his, his game under his name, by its codes: ' + (bj && bj.s));
  const fal = await page.evaluate(() => { const c = [...document.querySelectorAll('.pc')].find(e => e.querySelector('b').textContent === 'Falcons @ Browns');
    return c ? c.dataset.c : ''; });
  ok(/^g\|ATL @ CLE\|/.test(fal), 'the card is keyed by its game: ' + fal);
  const money = await page.evaluate(() => { const c = [...document.querySelectorAll('.pc')].find(e => e.querySelector('b').textContent === 'Falcons @ Browns');
    const p2 = c && c.querySelector('.p2'); return p2 ? p2.textContent.replace(/\s+/g, ' ').trim() : ''; });
  console.log('     Falcons @ Browns header: ' + money);
  ok(/\$20/.test(money) && !/No bets/.test(money), 'Kalshi tab: the game card adds up the $20 on ATL\'s slip (not "No bets")');
  ok(/left/.test(money), 'Kalshi tab: room left on the card (CLE\'s side has none in)');
  ok(!errs.length, 'Kalshi tab: no page errors ' + errs.join(' / '));
  // Compare
  const p2 = await browser.newPage({ viewport: { width: 402, height: 874 } });
  const e2 = []; p2.on('pageerror', e => e2.push(String(e.stack || e).slice(0, 400)));
  await p2.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k'); localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nfl', minev: -20 })); });
  await p2.goto(base + '/best.html?sport=nfl');
  const got = await p2.waitForFunction(() => document.querySelectorAll('.pc').length > 0, null, { timeout: 30000 }).then(() => true, () => false);
  if (got) {
    await p2.waitForFunction(() => KPOS.length > 0, null, { timeout: 8000 }).catch(() => {});   // (posLoad runs 1.5 s in, then draws again)
    await p2.waitForTimeout(500);
    const t2 = await p2.evaluate(() => [...document.querySelectorAll('.pc .who')].map(e => ({ b: e.querySelector('b').textContent, s: e.querySelector('small').textContent })));
    console.log('     Compare cards: ' + t2.map(t => t.b + ' [' + t.s + ']').join(' | '));
    ok(t2.filter(t => t.b === 'Falcons @ Browns').length === 1 && t2.filter(t => t.b === 'Broncos @ Jets').length === 1 && t2.length === 3, 'Compare: one card a game, the same names');
    ok(t2.filter(t => / vs |game/.test(t.b + t.s)).length === 0, 'Compare: no "vs" title and no "game" under one');
    const m2 = await p2.evaluate(() => { const c = [...document.querySelectorAll('.pc')].find(e => e.querySelector('b').textContent === 'Falcons @ Browns');
      const x = c && c.nextElementSibling; return x && x.classList.contains('p2') ? x.textContent.replace(/\s+/g, ' ').trim() : ''; });
    console.log('     Compare Falcons @ Browns header: ' + m2);
    ok(/\$20/.test(m2) && !/No bets/.test(m2), 'Compare: the game card adds up the $20 on ATL\'s slip');
  } else ok(false, 'Compare drew no card');
  ok(!e2.length, 'Compare: no page errors ' + e2.join(' / '));
  await browser.close(); srv.close();
  console.log(fails ? `${fails} GAME CARD CHECK(S) FAILED` : 'ALL GAME CARD CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
