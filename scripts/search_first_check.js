// A name search puts the name's own cards first (Max, 12-16, the Kalshi NBA tab with "Kevin" in the box, its first cards
// Miles Bridges, Tristan da Silva, James Harden + Jarrett Allen: "Search doesn't work"). A search shows every slip of each
// game the name is in (utils/slipview.js gameSlips, 12-12), so on a tab with a card a player it drew every player of
// those games in EV order, the name's card among them, and a card of his with no slip at Min EV under all of them, past
// the 30 cards drawn. Now utils/slipview.js hitsFirst: the cards the name found first (at Min EV, then under it), then the
// rest of the games. The Kalshi NBA tab (public/nba_scan.html) and Compare (public/best.html) in Chromium, served from
// public/, every /api/ call answered here: no server.js, no network, no key.
// Expected final line: "ALL SEARCH FIRST CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const row = (player, team, game, ev) => { n++; return { board: 'kalshinba', book: 'kalshi', key: 'k' + n, id: 'pl' + n, player, team, game,
  label: `${10 + n % 9}+ PTS · ${2 + n % 5}+ AST`, tier: 1, kind: 'b:pa', ev, qk: Math.max(0, ev) * 3, slip_x: 4, kalshi_x: 4, j: (1 + ev) / 4, r: 0.3, starts, at: now / 1000,
  legs: [{ id: 'KXL' + n + 'a', stat: 'PTS', line: 10, side: 'over', name: player, text: '10+ PTS', p: 0.5, fair: 100, fvb: ['kalshi'] },
         { id: 'KXL' + n + 'b', stat: 'AST', line: 2, side: 'over', name: player, text: '2+ AST', p: 0.5, fair: 100, fvb: ['kalshi'] }] }; };
// 40 players a game in two games, each a play at +10% to +18%; Kevin Durant at +4% (a play at Min EV 3, under all the
// others), Kevin Huerter at +1% (no slip at Min EV: a card only while searched); a third game with no Kevin.
const ROWS = [];
for (let i = 0; i < 40; i++) ROWS.push(row('Phx Player' + i, 'PHX', 'PHX @ DET', 0.10 + (i % 9) / 100), row('Mil Player' + i, 'MIL', 'MIL @ HOU', 0.10 + (i % 8) / 100),
  row('Cle Player' + i, 'CLE', 'CLE @ ORL', 0.12));
ROWS.push(row('Kevin Durant', 'HOU', 'MIL @ HOU', 0.04), row('Kevin Huerter', 'DET', 'PHX @ DET', 0.01));
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const rows = /kalshinba/.test(u.searchParams.get('league') || '') ? JSON.parse(JSON.stringify(ROWS)) : [];
    return json({ now, league: u.searchParams.get('league'), wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length, rows, out: 0, events: [], why: {} });
  }
  if (u.pathname === '/api/nba/best') {
    const rows = u.searchParams.get('sport') === 'nba' ? ROWS.map(r => Object.assign(JSON.parse(JSON.stringify(r)), { books: { kalshi: { x: 4, at: now, board: 'kalshinba', key: r.key } } })) : [];
    return json({ sport: u.searchParams.get('sport'), now, books: ['novig', 'kalshi', 'prophetx'], status: [], rows });
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: [], synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/nba_scan.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const titles = () => [...document.querySelectorAll('.pc')].map(e => (e.querySelector('.who b') || e).textContent.trim());

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const [name, url, init] of [
      ['Kalshi NBA tab', '/nba_scan.html?kalshi', () => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem('nbaKalshiScan', JSON.stringify({ league: 'kalshinbaall', minev: 3 })); }],
      ['Compare', '/best.html', () => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k'); localStorage.setItem('bestMinEv', '3'); }]]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
      await page.addInitScript(init);
      const errs = []; page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
      await page.goto(base + url);
      await page.waitForFunction(() => document.querySelectorAll('.pc').length > 5, null, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(800);
      const before = await page.evaluate(titles);
      ok(before.length >= 20 && !before.some(t => /Huerter/.test(t)), `${name}: no search, Huerter (no slip at Min EV) not on the list (${before.length} cards)`);
      await page.fill('#search', 'Kevin');
      await page.waitForTimeout(900);
      const t = await page.evaluate(titles);
      ok(/Kevin Durant/.test(t[0] || ''), `${name}: "Kevin" first card Kevin Durant (a play under the game's others): ${t.slice(0, 3).join(', ')}`);
      ok(/Kevin Huerter/.test(t[1] || ''), `${name}: second card Kevin Huerter (no slip at Min EV): ${t[1]}`);
      ok(t.some(x => /Phx Player|Mil Player/.test(x)) && !t.some(x => /Cle Player/.test(x)), `${name}: the rest of the two games after them, not the game with no Kevin`);
      await page.fill('#search', 'Huerter');
      await page.waitForTimeout(900);
      const h = await page.evaluate(titles);
      ok(/Kevin Huerter/.test(h[0] || ''), `${name}: "Huerter" first card his, ahead of his game's 40 plays: ${h[0]}`);
      await page.fill('#search', '');
      await page.waitForTimeout(900);
      const after = await page.evaluate(titles);
      ok(JSON.stringify(after) === JSON.stringify(before), `${name}: the search cleared, the list as it was`);
      ok(!errs.length, `${name}: no page error ` + errs.join(' '));
      await page.close();
    }
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} SEARCH FIRST CHECK(S) FAILED` : 'ALL SEARCH FIRST CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
