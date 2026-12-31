// A tracker's bet on Compare sits on its own slip only (Max, 12-15: "This looks weird. 5% min but shows all of
// them?"). Compare read a tracker bet's legs with plain(), which drops digits, so Clingan's $250 on 10+ PTS · 12+ REB
// matched every PTS · REB slip of his, and each stayed on the card under Min EV as a slip with money on it. Now the
// legs are read with their lines (best.html fileSig, the book tabs' nba_scan.html sigOf). And a bet slip under Min EV
// is listed only under a card that still has a play (Max, 12-15: "Unless [it's] like this. I want to know my play vs these").
// public/best.html in Chromium, served from public/, every /api/ call answered here: no server.js, no network, no key.
// Expected final line: "ALL COMPARE FILE BET CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), starts = now + 3 * 3600e3;
const leg = (id, stat, line) => ({ id, stat, line, side: 'over', fair: 100 });
const row = (key, label, legs, j, x, bk) => ({ board: bk === 'kalshi' ? 'kalshinbaall' : 'nba', key, player: 'Donovan Clingan', team: 'POR',
  label, j, r: 0.4, starts, at: now / 1000, build: 'x', legs, books: { [bk]: { x, at: now, board: bk === 'kalshi' ? 'kalshinbaall' : 'nba', key } } });
const NBA = [
  row('a', '10+ PTS · 12+ REB', [leg('P10', 'pts', 9.5), leg('R12', 'reb', 11.5)], 0.415, 2.22, 'kalshi'),       // −7.9%, the bet's
  row('b', '15+ PTS · 12+ REB', [leg('P15', 'pts', 14.5), leg('R12', 'reb', 11.5)], 0.237, 3.56, 'kalshi'),      // −15.6%
  row('c', '13+ PTS · 12+ REB · 3+ AST', [leg('P13', 'pts', 12.5), leg('R12', 'reb', 11.5), leg('A3', 'ast', 2.5)], 0.169, 6.24, 'novig'),  // +5.5%
  row('d', '13+ PTS · 12+ REB', [leg('P13', 'pts', 12.5), leg('R12', 'reb', 11.5)], 0.33, 3.0, 'novig'),         // −1%
  // a card with no play: his bet slip under Min EV is not listed (Max, 12-15: "I don't care to show my plays after I play them")
  Object.assign(row('m', '25+ PTS · 5+ AST', [leg('MP', 'pts', 24.5), leg('MA', 'ast', 4.5)], 0.3, 3.0, 'novig'), { player: 'Donovan Mitchell', team: 'CLE' }),  // −10%
];
const NFL = [Object.assign(row('k1', 'Mahomes 243+ PASS YDS · 5+ REC · 58+ YDS', [leg('KM', 'pyds', 242.5), leg('KR', 'rec', 4.5), leg('KY', 'yds', 57.5)], 0.27, 4.22, 'novig'), { board: 'nfl', player: 'Travis Kelce', team: 'KC' }),
  Object.assign(row('k2', 'Mahomes 243+ PASS YDS · 3+ REC · 16+ YDS', [leg('KM', 'pyds', 242.5), leg('WR', 'rec', 2.5), leg('WY', 'yds', 15.5)], 0.246, 4.95, 'novig'), { board: 'nfl', player: 'Kenneth Walker III', team: 'KC' })];
// the tracker's bet, in the slip's words
const FILE = [{ player: 'Donovan Clingan', label: '10+ PTS · 12+ REB', stake: 250, x: 3.43, book: 'novig' },
  { player: 'Donovan Mitchell', label: '25+ PTS · 5+ AST', stake: 251, x: 3.2, book: 'novig' },
  // a bet the server named its slip for (its key; Pikkit's own words that no slip reads as), and a bet no slip on the card is
  // (Max, 12-15: "Doesn't show bets I have on this game")
  { player: 'Donovan Clingan', label: 'BUFF -13.5 · Spread', key: 'b', stake: 120, x: 3.5, book: 'novig' },
  { player: 'Donovan Clingan', label: 'over 20.5 points · over 14.5 rebounds', stake: 100, x: 6, book: 'novig', p: 0.2 },
  // two players' bets, each man by his last name (Max, 12-30: "Not matching")
  { player: 'Patrick Mahomes II + Travis Kelce', label: 'Mahomes over 242.5 pass yards · Kelce over 4.5 receptions · Kelce over 57.5 rec yards', stake: 25, x: 4.215, book: 'novig', p: 0.27 },
  { player: 'Patrick Mahomes II + Kenneth Walker III', label: 'Mahomes over 242.5 pass yards · Walker over 2.5 receptions · Walker over 15.5 rec yards', stake: 26, x: 4.948, book: 'novig', p: 0.246 }];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/best') return json({ sport: u.searchParams.get('sport'), now, books: ['novig', 'kalshi'], status: [],
    rows: u.searchParams.get('sport') === 'nba' ? JSON.parse(JSON.stringify(NBA)) : u.searchParams.get('sport') === 'nfl' ? JSON.parse(JSON.stringify(NFL)) : [] });
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: FILE, synced: {}, at: now, now });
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
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 900 } });
    await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 5 })); });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.goto(base + '/best.html');
    await page.waitForSelector('.pc');
    await page.waitForTimeout(2500);   // (the bets are read 1.5 s after load, posLoad)
    for (const el of await page.$$('.pc .who')) await el.click().catch(() => {});   // open the cards (every card comes up folded)
    await page.waitForTimeout(500);
    const slips = await page.$$eval('.slip:not(.offbet)', els => els.map(e => ({ k: e.dataset.k, mine: (e.querySelector('.mine') || {}).innerText || '' })));
    ok(!errs.length, 'no page error ' + errs.join(' '));
    const keys = slips.map(s => s.k).sort();
    ok(JSON.stringify(keys) === JSON.stringify(['kalshinbaall|a', 'kalshinbaall|b', 'nba|c']),
      'at Min EV 5: the +5.5% play and the slip bet on, not the other PTS · REB slips under it; not Mitchell\'s bet slip, his card having no play: ' + JSON.stringify(keys));
    ok(slips[0] && slips[0].k === 'nba|c', 'the play first, the bet slip under it (Max, 12-15: "I want to know my play vs these")');
    const a = slips.find(s => s.k === 'kalshinbaall|a');
    ok(a && /\$250/.test(a.mine), 'the $250 is on 10+ PTS · 12+ REB: ' + (a && a.mine));
    ok(/\$470/.test(await page.innerText('.p2')), "the card's header counts his three bets, $470");
    const b = slips.find(s => s.k === 'kalshinbaall|b');
    ok(b && /\$120/.test(b.mine), 'the bet the server named by key is on 15+ PTS · 12+ REB: ' + (b && b.mine));
    const offs = await page.$$eval('.offbet', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    ok(offs.length === 1 && /21\+ PTS/.test(offs[0]) && /15\+ REB/.test(offs[0]) && /\$100/.test(offs[0]), 'the bet no slip is: a row under the card: ' + JSON.stringify(offs));
    ok(offs[0] && /\+400/.test(offs[0]) && /\+20\.0%/.test(offs[0]), '... drawn as a slip: My bets\' fair (+400) and the EV at his price (+20.0%) (Max, 12-15: "Why are these not consistent")');
    const bp = await page.$eval('.slip[data-k="kalshinbaall|b"]', e => ({ t: e.innerText.replace(/\s+/g, ' '), logo: (e.querySelector('.px img') || {}).alt || '' })).catch(() => null);
    ok(bp && bp.logo === 'Novig' && /your price/.test(bp.t), 'the bet slip (bet on Novig, priced on Kalshi alone) at the price he got on Novig: ' + JSON.stringify(bp));
    const p2 = await browser.newPage({ viewport: { width: 400, height: 900 } });
    await p2.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nfl', minev: 5 })); localStorage.setItem('cardsOpen', 'all'); });
    await p2.goto(base + '/best.html');
    await p2.waitForSelector('.pc');
    await p2.waitForTimeout(2500);
    await p2.waitForTimeout(500);
    const nf = await p2.$$eval('.slip', els => els.map(e => (e.classList.contains('offbet') ? 'OFF ' : '') + e.innerText.replace(/\s+/g, ' ')));
    ok(nf.length === 2 && nf.some(t => /58\+ rec/.test(t) && /\$25\b/.test(t)) && nf.some(t => /16\+ rec/.test(t) && /\$26\b/.test(t)) && !nf.some(t => /^OFF/.test(t)),
      'NFL: a bet on two players is on its slip, no row of its own: ' + JSON.stringify(nf));
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL COMPARE FILE BET CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
