// A bet's slip under Min EV on the Novig tab: listed under its card's plays however the bet came in (Max, 12-15:
// "Don't see my bet still", North Carolina @ NC State's $405 in the header and the slip bet on nowhere). The card
// tested the note's key alone (nba_scan.html money), so a bet that came by Pikkit's tracker was counted, not listed.
// Now nba_scan.html betOnSlip reads it as placeBets does. A card with no play lists no bet slip (Max, 12-15: "I don't
// care to show my plays after I play them").
// public/nba_scan.html in Chromium, served from public/, every /api/ call answered here: no server.js, no network, no key.
// A bet's slip priced over the age limit (an hour) is listed under the card's plays too, and a bet no slip on the board
// is gets a line of its own under the card (Max, 12-15, Wembanyama's two Pikkit bets in his header and on no slip:
// "Missing slip from here").
// Expected final line: "ALL NOVIG BET SLIP CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const row = (player, team, label, x, ev) => ({ board: 'nba', book: 'novig', key: 'k' + (++n), id: player.replace(/ /g, '').toLowerCase(), player, team, label,
  tier: 1, kind: 'pts', legs: [{ id: 'L' + n + 'a', text: label.split(' · ')[0], p: 0.5, fair: 100 }, { id: 'L' + n + 'b', text: label.split(' · ')[1], p: 0.5, fair: 100 }],
  ev, qk: 0.5, slip_x: x, j: (1 + ev) / x, r: 0.3, starts, at: now / 1000 - 30 });
const ROWS = [row('Jalen Brunson', 'NYK', 'Brunson 30+ PTS · Brunson 8+ AST', 9, 0.09),     // k1: a play
  row('Jalen Brunson', 'NYK', 'Brunson 25+ PTS · Brunson 6+ AST', 4, -0.03),                    // k2: his bet, under Min EV
  row('Jalen Brunson', 'NYK', 'Brunson 20+ PTS · Brunson 6+ AST', 3, -0.04),                    // k3: no bet, under Min EV
  row('Collin Gillespie', 'PHX', 'Gillespie 10+ PTS · Gillespie 4+ AST', 3.17, -0.024),          // k4: his bet, no play on the card
  row('Victor Wembanyama', 'SAS', '32+ PTS · 13+ REB', 8, 0.12),           // k5: a play
  Object.assign(row('Victor Wembanyama', 'SAS', '14+ REB · 4+ BLK', 5.4, 0.08), { at: now / 1000 - 2 * 3600 }),   // k6: his bet, priced 2 h ago
  Object.assign(row('Victor Wembanyama', 'SAS', '15+ REB · 5+ BLK', 9, 0.2), { at: now / 1000 - 2 * 3600 }),    // k7: no bet, priced 2 h ago
  Object.assign(row('Collin Gillespie', 'PHX', 'Gillespie 12+ PTS · Gillespie 5+ AST', 4, 0.1), { at: now / 1000 - 2 * 3600 })];      // k8: no play, aged
// the tracker's bets (Pikkit's picture), no note of this device
const FILE = [{ player: 'Jalen Brunson', label: 'Brunson 25+ PTS · Brunson 6+ AST', stake: 200, x: 4.2, book: 'novig' },
  { player: 'Collin Gillespie', label: 'Gillespie 10+ PTS · Gillespie 4+ AST', stake: 150, x: 3.3, book: 'novig' },
  // Pikkit's words for Wembanyama's two bets: the first is k6's slip, the second no slip on the board
  { player: 'Victor Wembanyama', label: 'over 13.5 rebounds · over 3.5 blocks', stake: 300, x: 5.42, book: 'novig' },
  { player: 'Victor Wembanyama', label: 'over 13.5 rebounds · over 29.5 points · over 3.5 blocks', stake: 200, x: 7.77, book: 'novig', p: 0.16 },
  // a bet the server matched to its slip itself (its key: a game-line bet Pikkit words its own way, "BUFF -13.5 · Spread")
  { player: 'Victor Wembanyama', label: 'BUFF -13.5 · Spread', key: 'k7', stake: 100, x: 9, book: 'novig' }];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const rows = u.searchParams.get('league') === 'nba' ? JSON.parse(JSON.stringify(ROWS)) : [];
    return json({ now, league: u.searchParams.get('league'), wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0,
      total: rows.length, done: rows.length, rows, out: 0, events: [], why: {} });
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: FILE, synced: {}, at: now, now });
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
    const page = await browser.newPage({ viewport: { width: 900, height: 1400 } });
    await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: 3, sort: 'ev' })); });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
    await page.goto(base + '/nba_scan.html');
    await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(3000);   // (the tracker's bets are read after the board)
    // one card is open at a time (12-12): open each in turn and read what it lists
    const whos = await page.$$eval('.pc', els => els.map(e => ((e.querySelector('.pwho b') || {}).textContent || '').trim()));
    const open = async who => { await page.click(`.pc:has(.pwho b:text-is("${who}"))`).catch(() => {}); await page.waitForTimeout(700);
      return { slips: await page.$$eval('.row.slip:not(.offbet)', els => els.map(e => e.dataset.k.split('|').pop())),
        offs: await page.$$eval('.offbet', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim())) }; };
    const br = await open('Jalen Brunson'), wb = await open('Victor Wembanyama');
    ok(!errs.length, 'no page error ' + errs.join(' '));
    ok(br.slips.join() === 'k1,k2', 'Brunson\'s card: his play, then the slip his tracker bet is on, not the other slip under Min EV: ' + br.slips);
    ok(wb.slips.join() === 'k5,k6,k7' || wb.slips.join() === 'k5,k7,k6', 'Wembanyama\'s card: his play, then his bet\'s slip priced 2 h ago, and the slip the server named by its key: ' + wb.slips);
    const offs = wb.offs;
    ok(offs.length === 1 && /30\+ PTS/.test(offs[0]) && /14\+ REB/.test(offs[0]) && /\$200/.test(offs[0]) && !/Wembanyama/i.test(offs[0]), 'Wembanyama\'s bet with no slip on the board: a line under his card: ' + JSON.stringify(offs));
    ok(offs[0] && /\+525/.test(offs[0]) && /\+24\.3%/.test(offs[0]), '... drawn as a slip: My bets\' fair (+525) and the EV at his price (+24.3%): ' + offs[0]);
    ok(!br.offs.length, 'Brunson\'s card: no such line (his bet is on its slip): ' + JSON.stringify(br.offs));
    ok(!whos.some(w => /Gillespie/.test(w)), 'Gillespie\'s card, only his bet slip under Min EV, not listed: ' + whos);
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL NOVIG BET SLIP CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
