// The same money in on a game on every tab (Max, 12-23, two screenshots: "Not Matching"). Compare had $100 on Warriors @
// Clippers and $749.89 on Thunder @ Pelicans, the Kalshi tab $299.94 and $449.97. Clippers: a bet made in Kalshi's own app,
// its slip an hour old and off Compare, was counted on the Kalshi tab alone. Pelicans: a bet pressed on the Kalshi tab was
// counted on Compare twice, by its note ($300 asked) and by its position ($299.92 bought).
// The server's list is made by server.js's own nvLegsOn off a made-up account; the pages (Compare, the Kalshi and Novig NBA
// tabs) run in Chromium off made-up rows. No server.js running, no network, no key.
//   node scripts/card_money_match_check.js      Expected final line: "ALL CARD MONEY MATCH CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public');
const now = Date.now(), starts = now + 6 * 3600e3;
let fails = 0;
const ok = (c, what, got) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + what + (c || got === undefined ? '' : ': ' + JSON.stringify(got))); };

// --- the slips. GL: a Warriors @ Clippers Kalshi slip; OLD: the one an hour and more old (on the server's board, off Compare)
const leg = (id, text, lk, stat, line) => ({ id, text, lk, stat, line, side: 'over', yes: true, p: 0.5, fair: 100, fvb: ['kalshi'] });
const EV = '26DEC23GSWLAC', EP = '26DEC23OKCNOP';
const L = { gsw: leg(`KXNBATEAMTOTAL-${EV}-GSW114`, 'GSW TT o114.5', 'tt|GSW|114.5|over', 'tt', 114.5), lac: leg(`KXNBATEAMTOTAL-${EV}-LAC113`, 'LAC TT o113.5', 'tt|LAC|113.5|over', 'tt', 113.5),
  tot: leg(`KXNBATOTAL-${EV}-227`, 'Total o227.5', 'tot|227.5|over', 'tot', 227.5), okc: leg(`KXNBATEAMTOTAL-${EP}-OKC119`, 'OKC TT o119.5', 'tt|OKC|119.5|over', 'tt', 119.5),
  nop: leg(`KXNBATEAMTOTAL-${EP}-NOP110`, 'NOP TT o110.5', 'tt|NOP|110.5|over', 'tt', 110.5), tp: leg(`KXNBATOTAL-${EP}-230`, 'Total o230.5', 'tot|230.5|over', 'tot', 230.5) };
let n = 0;
const row = (game, legs, x, qk, at, book) => { n++; const b = book || 'kalshi', board = b === 'novig' ? 'nbaline' : 'kalshinba3';
  return { board, book: b, key: (b === 'novig' ? 'nv' : '') + legs.map(l => l.id).join(','), id: (game.startsWith('GSW') ? EV : EP) + ':game', player: game, team: 'game', game, label: legs.map(l => l.text).join(' · '), tier: 1, kind: 'game', ev: 0.12 - n * 0.01, qk,
    slip_x: x, kalshi_x: x, j: 1.1 / x, r: 0.4, starts, at: (now - (at || 60e3)) / 1000, fair: 200, legs: JSON.parse(JSON.stringify(legs)).map(l => (b === 'novig' ? Object.assign(l, { id: 'nv-' + l.id }) : l)) }; };
const lkOf = r => r.legs.map(l => l.id + ':yes').sort().join('|');
const GL = row('GSW @ LAC', [L.gsw, L.lac], 3.82, 1.42), OLD = row('GSW @ LAC', [L.lac, L.tot], 2.96, 2.27, 84 * 60e3);
const PEL = row('OKC @ NOP', [L.okc, L.nop], 3.5, 1.99), PEL2 = row('OKC @ NOP', [L.okc, L.tp], 3.6, 1.5);
const NVG = row('GSW @ LAC', [L.gsw, L.lac], 3.7, 1.42, 0, 'novig'), NVP = row('OKC @ NOP', [L.okc, L.nop], 3.4, 1.99, 0, 'novig');
const pos = (t, r, cost, fees, contracts) => ({ ticker: t, title: r.legs.map(l => 'yes ' + l.text).join(','), contracts, cost, fees, legs: r.legs.map(l => ({ id: l.id, side: 'yes' })) });
// (GL: $100 off the Bet button; OLD: $199.94 in Kalshi's own app; PEL: $300 asked, $299.92 bought; PEL2: $149.97)
const POS = [pos('KXMVE-A', GL, 97, 3, 382), pos('KXMVE-B', OLD, 195, 4.94, 592), pos('KXMVE-C', PEL, 292, 7.92, 1050), pos('KXMVE-D', PEL2, 146, 3.97, 540)];

// --- the server's list of each game's bets, by server.js's own code
const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return src.slice(i, j); };
const BOX = require(path.join(ROOT, 'boxScores.js'));
const LB = { ledger: {} }, KP = { at: now - 1000, list: POS, error: null }, BOARDS = new Map();
const nvLegKey = legs => legs.map(l => `${l.id}:${l.side}`).sort().join('|');
const deps = { BOX, nvLb: () => LB, nvGameName: (b, r) => (/ @ /.test(r.game || '') ? r.game : / @ /.test(r.player || '') ? r.player : ({ [EV]: 'GSW @ LAC', [EP]: 'OKC @ NOP' })[r.event] || ''),
  nvLbAcct: () => ({ owner: true }), nvKposOf: () => KP, BET_WORDS: {}, NV_PPOS: { at: 0, list: [] }, NV_PPOS_M: new Map(), NV_BOARDS: BOARDS, nvKposOnSlip: h => h, nvLegKey,
  nvRowLegKey: r => (r.book === 'kalshi' ? nvLegKey(r.legs.map(l => ({ id: l.id, side: l.yes === false ? 'no' : 'yes' }))) : ''), nvPolyLegKey: () => '', nvPoly: l => String(l).startsWith('kalshipoly'), nvKalshi: l => String(l).startsWith('kalshi'),
  NV_PY_LEAGUE: l => (/nba/.test(l) ? 'nba' : l), nvKevent: l => String((l && l.id) || '').split('-')[1] || '', NV_KSTAT: { KXNBAPTS: 'points' }, nvKLeague: id => (/^KXNBA/.test(id) ? 'nba' : 'other'), nvKlegWords: l => l.id };
const SV = new Function(...Object.keys(deps), cut('const NV_ALIAS = {', 'const nvLegSide') + cut('const nvLegSide', 'const NV_SIGS') + cut('const nvLegOnText', 'const nvAmerOf') + cut('// A Kalshi game-line market as', '// A player combo nvKposWords') +
  '; return { nvLegsOn, nvPosHeld, nvKHeldShare };')(...Object.values(deps));
const list = () => { const g = []; const legs = SV.nvLegsOn(g, null, SV.nvKHeldShare(), SV.nvPosHeld()); return { g, legs }; };
const led = (t, r, stake, contracts, at) => ({ id: 'kb:' + t, via: 'button', book: 'kalshi', board: r.board, lg: 'nba', ticker: t, stake, contracts, x: contracts / stake, at, starts, player: r.player, label: r.label, key: r.key, row: r, legs: r.legs });
LB.ledger = { a: led('KXMVE-A', GL, 100, 382, now - 3600e3), c: led('KXMVE-C', PEL, 300, 1050, now - 3600e3), d: led('KXMVE-D', PEL2, 149.97, 540, now - 3600e3) };
const of = (o, t) => (o.g.find(x => x.t.includes(t)) || { bets: [], usd: 0 });
console.log("1. the server's list: the accounts' combos, the ledger's words");
let o = list();
ok(of(o, 'LAC').bets.length === 2 && of(o, 'LAC').usd === 299.94, 'no board has the app-made bet: listed off Kalshi’s words under its game, $299.94', of(o, 'LAC'));
ok(of(o, 'LAC').bets.some(b => b.tk === 'KXMVE-B' && b.usd === 199.94 && b.gm === 1 && b.l === 'LAC team total Over 112.5 · Over 226.5'), 'its dollars with the fee, its legs off their tickers (half a point under the number: nvKline), its ticker', of(o, 'LAC').bets);
BOARDS.set('kalshinba3:0', { rows: new Map([GL, OLD, PEL, PEL2].map(r => [r.key, r])) });
o = list();
ok(of(o, 'LAC').bets.some(b => b.tk === 'KXMVE-B' && b.key === OLD.key && b.ks === 'lk:tot|227.5|over\nlk:tt|LAC|113.5|over' && b.pl === 'GSW @ LAC'), 'on a board, however old: the slip’s key, legs and name', of(o, 'LAC').bets);
BOARDS.clear();
ok(of(list(), 'LAC').bets.some(b => b.tk === 'KXMVE-B' && b.key === OLD.key), 'the row off the board since: still known by it');
ok(of(o, 'NOP').usd === 449.89 && of(o, 'NOP').bets.some(b => b.usd === 299.92), '$300 asked, $299.92 bought: the account’s dollars', of(o, 'NOP'));
LB.ledger.c2 = led('KXMVE-C', PEL, 50, 175, now - 7200e3);
ok(of(list(), 'NOP').bets.length === 2, 'a combo bought twice is one holding');
LB.ledger.c2.at = now;
ok(of(list(), 'NOP').usd === 499.97, 'bought again since the account’s list: the ledger’s own dollars', of(list(), 'NOP'));
delete LB.ledger.c2; KP.error = 'no answer';
ok(of(list(), 'LAC').usd === 100 && of(list(), 'NOP').usd === 449.97, 'an account not read: the ledger alone, as before');
KP.error = null;
const GAMES = list();

// --- the pages
const best = [GL, PEL, PEL2].map(r => Object.assign({}, r, { sport: 'nba', books: { kalshi: { x: r.slip_x, at: now - 60000, board: r.board, key: r.key, lk: lkOf(r) } } }));
const note = { id: 'aaaaaaa1', at: now - 3600e3, key: PEL.key, board: PEL.board, player: PEL.player, team: 'game', label: PEL.label, stake: 300, x: 3.5, fair: 200, starts, via: 'button', row: PEL };
let BESTROWS = best;
const board = rows => lg => ({ now, league: lg, wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: 4, done: 4, rows, out: 0, events: [], window: { from: now, to: now + 86400e3 },
  boards: [{ league: rows[0].board, scanning: false, started: now - 60e3, finished: now - 30e3, total: 4, done: 4, priced: 4 }] });
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), json = v => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
  if (u.pathname === '/api/nba/novig-scan') { const lg = u.searchParams.get('league') || ''; return json(board(/^kalshi/.test(lg) ? [GL, OLD, PEL, PEL2] : [NVG, NVP])(lg)); }
  if (u.pathname === '/api/nba/best') return json({ sport: 'nba', now, books: ['novig', 'kalshi', 'polymarket', 'prophetx'], status: [{ book: 'kalshi', finished: now - 60000 }], old: 0, oldH: 1, out: 0, rows: BESTROWS });
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: POS, file: [], synced: {}, at: now - 1000, now });
  if (u.pathname === '/api/nba/bet-ledger') return json({ now, notes: [], gone: [], legs: GAMES.legs, games: GAMES.g, canon: BOX.CANON });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`, browser = await chromium.launch();
  try {
    console.log('2. the same dollars on every tab');
    const look = async (what, url, league) => {
      const page = await browser.newPage({ viewport: { width: 400, height: 900 } }), errs = [];
      page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 400)));
      await page.addInitScript(a => { for (const k of ['nbaScanKey', 'nbaScanKalshiKey']) localStorage.setItem(k, 'k'); localStorage.setItem('cardsOpen', 'all');
        for (const k of ['nbaKalshiScan', 'nbaNovigScan']) localStorage.setItem(k, JSON.stringify({ league: a.league, minev: -20, sort: 'ev' }));
        localStorage.setItem('nbaScanMyBets', JSON.stringify([a.note])); }, { league, note });
      await page.goto(base + url);
      await page.waitForSelector('.p2', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2500);
      await page.evaluate(() => { OPEN_ALL = true; render(); });
      const heads = await page.$$eval('.p2', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
      const rows = await page.$$eval('.row.slip', els => els.map(e => (e.classList.contains('offbet') ? 'OFF ' : '') + e.innerText.replace(/\s+/g, ' ')));
      if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, what.replace(/\W+/g, '_') + '.png'), fullPage: true });
      ok(!errs.length, `${what}: no page error`, errs);
      const lac = heads.filter(h => /\$299\.94/.test(h)), pel = heads.filter(h => /\$449\.89/.test(h));
      ok(lac.length === 1 && pel.length === 1 && heads.length === 2, `${what}: $299.94 on Clippers, $449.89 on Pelicans`, heads);
      // every bet on one row and one only
      for (const v of ['$100', '$199.94', '$299.92', '$149.97']) ok(rows.filter(r => r.includes('In: ' + v) || r.includes('In ' + v)).length === 1, `${what}: the ${v} bet on one row`, rows);
      await page.close();
      return rows;
    };
    const k = await look('Kalshi NBA', '/nba_scan.html?kalshi=1', 'kalshinba3');
    ok(!k.some(r => r.startsWith('OFF')), 'Kalshi NBA: each bet on its slip', k);
    const c = await look('Compare', '/best.html', 'nba');
    ok(c.some(r => r.startsWith('OFF') && /\$199\.94/.test(r)) && c.filter(r => r.startsWith('OFF')).length === 1, 'Compare: the app-made bet on a row of its own, its slip not there', c);
    ok(!c.some(r => /GSW TT/.test(r) && /\$2\d\d left/.test(r)), 'Compare: the slip’s room is what the game has left, not its own QK $ again', c);
    BESTROWS = best.map(r => (r.key === GL.key ? Object.assign({}, r, { book: 'novig', board: 'nbaline', key: NVG.key, legs: NVG.legs, books: { novig: { x: 3.7, at: now - 60000, board: 'nbaline', key: NVG.key } } }) : r));
    const c2 = await look('Compare, no Kalshi price on the slip now', '/best.html', 'nba');
    ok(c2.some(r => !r.startsWith('OFF') && /GSW TT/.test(r) && /In: \$100/.test(r)), 'Compare: the $100 Kalshi bet on the slip Novig alone prices', c2);
    const v = await look('Novig NBA', '/nba_scan.html', 'nbaline');
    ok(v.some(r => !r.startsWith('OFF') && /GSW TT/.test(r) && /In: \$100/.test(r)), 'Novig NBA: a Kalshi bet on the same legs on that slip', v);
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} FAILED` : 'ALL CARD MONEY MATCH CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
