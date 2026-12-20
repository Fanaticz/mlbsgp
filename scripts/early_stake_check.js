// Two things for NBA bets placed early (Max, 12-20: "Do both"). His NBA bets many hours before the tip lose in one
// group: Over slips on a player whose night changes before the start (of 678 settled bets read in their last hour, the
// 115 whose fair fell 10% or more lost $8,345 and the rest made $23,037).
// 1. "Mate GTD": the server's note that a regular teammate is questionable (a row's mate), an amber tag beside GTD on
//    the book tabs' cards and Compare's, the note in its title.
// 2. A smaller stake shown on an early NBA Over slip (utils/fmt.js earlyCut): half the quarter-Kelly dollars and units
//    on an NBA player's slip, every leg an Over, more than 6 hours before its start, "½: early Over" under it; the Bet
//    box's default dollars and the card's header follow. The EV and the fair value are not moved.
// public/best.html and public/nba_scan.html in Chromium, served from public/, every /api/ call answered here: no
// server.js, no network, no key. Expected final line: "EARLY STAKE CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), H = 3600e3;
const MATE = 'Domantas Sabonis questionable (31 min a game)', GTD = 'Questionable: knee <soreness>';
// Every slip: 5.00x at a fair chance of 0.2256, so +12.8% EV and a quarter Kelly of 0.8 units ($200 at $250 a unit).
const X = 5, P = 0.2256, QK = 0.8;
let n = 0;
const leg = (id, text, side) => Object.assign({ id, text, stat: 'points', line: 24.5, p: 0.5, fair: 100 }, side);
function row(board, book, player, hours, o) {
  const k = 'k' + (++n);
  return Object.assign({ board, book, key: k, id: 'p' + n, player, team: 'DEN', game: 'DEN @ SAC', label: 'A 25+ PTS · B 8+ AST', tier: 1,
    legs: [leg(k + 'a', '25+ PTS', { side: 'over' }), leg(k + 'b', '8+ AST', { side: 'over' })],
    ev: P * X - 1, qk: QK, slip_x: X, kalshi_x: X, j: P, fair: Math.round(100 * (1 / P - 1)), r: 0.3, starts: hours == null ? undefined : now + hours * H, at: now / 1000,
    books: { [book]: { x: X, at: now, board, key: k } } }, o || {});
}
// The slate, on one book's board: the early Over (with GTD and a questionable teammate), the same inside 6 hours, an
// early slip with an Under, an early game's lines.
const slate = (board, book) => [
  row(board, book, 'Nikola Jokic', 8, { gtd: GTD, mate: MATE }),
  row(board, book, 'Jalen Brunson', 3, { team: 'NYK', game: 'NYK @ BOS' }),
  (() => { const c = row(board, book, 'Devin Booker', 8, { team: 'PHX', game: 'PHX @ LAL', mate: MATE }); c.legs[1] = leg(c.key + 'b', 'under 8 AST', { side: 'under' }); c.label = 'A 25+ PTS · under 8 AST'; return c; })(),
  row(board, book, 'SAC @ MIA', 8, { kind: 'game', team: 'SAC @ MIA', game: 'SAC @ MIA', label: 'SAC ML · over 220.5' }),
];
const NFL = (board, book) => [row(board, book, 'Patrick Mahomes', 8, { team: 'KC', game: 'KC @ DEN' })];

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/best') {
    const sport = u.searchParams.get('sport');
    const rows = sport === 'nba' ? slate('kalshinba', 'kalshi') : sport === 'nfl' ? NFL('kalshinfl', 'kalshi') : [];
    return json({ sport, now, books: ['novig', 'kalshi', 'polymarket', 'prophetx'], status: [], old: 0, oldH: 1, out: 0, rows });
  }
  if (u.pathname === '/api/nba/novig-scan') {
    const league = u.searchParams.get('league');
    const rows = league === 'nba' ? slate('nba', 'novig') : league === 'kalshinbaall' ? slate('kalshinba', 'kalshi') : league === 'nfl' ? NFL('nfl', 'novig') : [];
    const boards = league === 'kalshinbaall' ? [{ league: 'kalshinba', priced: rows.length, finished: now - 30e3, total: rows.length, done: rows.length }] : undefined;
    return json({ now, league, boards, wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length,
      rows, out: 0, events: [], why: {} });
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: [], synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/best.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

// What a page shows for each player: his slip's row (the stake cell, the EV cell) and his card's header.
const read = async page => {
  const out = {}, n = await page.$$eval('#rows .pc', e => e.length);
  for (let i = 0; i < n; i++) {
    // (cards come up folded, and opening one folds the rest: each is opened and read in turn)
    const chv = await page.evaluateHandle(i => { const pc = document.querySelectorAll('#rows .pc')[i]; return pc && pc.classList.contains('shut') ? pc.querySelector('.chv, .pchev') || pc : null; }, i);
    if (chv.asElement()) { await chv.asElement().click(); await page.waitForTimeout(200); }
    Object.assign(out, await page.evaluate(i => {
      const pc = document.querySelectorAll('#rows .pc')[i]; if (!pc) return {};
      const box = pc.closest('.cw') || pc.parentElement, r = box.querySelector('.row.slip');
      const name = ['Jokic', 'Brunson', 'Booker', 'Mahomes', 'Heat'].find(x => pc.textContent.includes(x)) || pc.textContent.slice(0, 30);
      const q = s => (r && r.querySelector(s)) || {}, e = r && r.querySelector('.csz .early');
      return { [name]: { stake: q('.csz b').textContent, sub: q('.csz small').textContent, early: e ? e.textContent : '', earlyTitle: e ? e.getAttribute('title') : '',
        ev: q('.cev .evb').textContent, fair: q('.cfair b').textContent, head: box.textContent.replace(/\s+/g, ' '), tags: [...pc.querySelectorAll('.tag.q')].map(t => [t.textContent, t.getAttribute('title')]), k: r ? r.dataset.k : '' } };
    }, i));
  }
  return out;
};
// a slip picked for the ticket: its card opened first
const pick = async (page, key) => {
  if (!(await page.$(`.row.slip[data-k="${key}"]`))) {
    const n = await page.$$eval('#rows .pc', e => e.length);
    for (let i = 0; i < n && !(await page.$(`.row.slip[data-k="${key}"]`)); i++) {
      const chv = await page.evaluateHandle(i => { const pc = document.querySelectorAll('#rows .pc')[i]; return pc && pc.classList.contains('shut') ? pc.querySelector('.chv, .pchev') || pc : null; }, i);
      if (chv.asElement()) { await chv.asElement().click(); await page.waitForTimeout(200); }
    }
  }
  await page.click(`.row.slip[data-k="${key}"] .cfair`);
};
const TITLE = /Half the quarter-Kelly stake: an NBA Over slip more than 6 hours before the start\. Early Overs are the bets whose fair value falls most by the start\./;

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 1600 } });
    const errs = [];
    const keys = () => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k'); };

    // ── 1. earlyCut itself (utils/fmt.js, as the pages load it) ──
    const cmp = await ctx.newPage();
    cmp.on('pageerror', e => errs.push('Compare: ' + String(e.stack || e).slice(0, 400)));
    await cmp.addInitScript(keys);
    await cmp.addInitScript(() => { localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: -100 })); });
    await cmp.goto(base + '/best.html');
    await cmp.waitForFunction(() => /Jokic/.test(document.getElementById('rows').textContent), null, { timeout: 15000 });
    const fn = await cmp.evaluate(() => {
      const now = 1e12, H = 3600e3, over = [{ side: 'over' }, { side: 'over' }];
      const r = (h, o) => Object.assign({ player: 'Nikola Jokic', legs: over, starts: h == null ? undefined : now + h * H }, o || {});
      return { EARLY_H, EARLY_CUT,
        a: earlyCut(r(7), 'nba', now), b: earlyCut(r(5), 'nba', now), six: earlyCut(r(6), 'nba', now),
        under: earlyCut(r(7, { legs: [{ side: 'over' }, { side: 'under' }] }), 'nba', now),
        no: earlyCut(r(7, { legs: [{ side: 'over', yes: true }, { yes: false }] }), 'nba', now),
        game: earlyCut(r(7, { player: 'SAC @ MIA', kind: 'game' }), 'nba', now), at: earlyCut(r(7, { player: 'SAC @ MIA' }), 'nba', now), kind: earlyCut(r(7, { kind: 'game' }), 'nba', now),
        nfl: earlyCut(r(7), 'nfl', now), cbb: earlyCut(r(7), 'kalshicbb', now), nhl: earlyCut(r(7), 'nhl', now), none: earlyCut(r(null), 'nba', now), nolegs: earlyCut(r(7, { legs: [] }), 'nba', now),
        boards: ['nba', 'kalshinba3', 'kalshinbatri', 'kalshipolynba', 'kalshipolynbaall', 'pxnba'].map(b => earlyCut(r(7), b, now)),
        yes: earlyCut(r(7, { legs: [{ yes: true }, { yes: true }] }), 'kalshinba', now), nul: earlyCut(null, 'nba', now) };
    });
    ok(fn.EARLY_H === 6 && fn.EARLY_CUT === 0.5, `EARLY_H ${fn.EARLY_H}, EARLY_CUT ${fn.EARLY_CUT}`);
    ok(fn.a === 0.5, 'an NBA Over player slip 7 hours out: 0.5');
    ok(fn.b === 1 && fn.six === 1, 'the same 5 hours out, and at 6 hours to the minute: 1');
    ok(fn.under === 1, 'with an Under leg: 1');
    ok(fn.no === 1, 'with a yes:false leg: 1');
    ok(fn.game === 1 && fn.at === 1 && fn.kind === 1, 'a game\'s lines ("SAC @ MIA", kind game; either alone too): 1');
    ok(fn.nfl === 1 && fn.cbb === 1 && fn.nhl === 1, 'NFL, college basketball, NHL: 1');
    ok(fn.none === 1 && fn.nolegs === 1 && fn.nul === 1, 'no start time, no legs, no row: 1');
    ok(fn.boards.every(v => v === 0.5) && fn.yes === 0.5, 'every NBA board\'s key reads as NBA (nba, kalshinba3, kalshinbatri, kalshipolynba, kalshipolynbaall, pxnba); yes:true legs are Overs');

    // ── 2. Compare, NBA ──
    let v = await read(cmp);
    const J = v.Jokic || {}, B = v.Brunson || {}, K = v.Booker || {}, G = v.Heat || {};
    ok(J.stake === '$100' && /^0\.4u/.test(J.sub || ''), `Compare: the early Over's stake is half, $100 and 0.4u (was $200, 0.8u): ${J.stake} ${J.sub}`);
    ok(/early Over/.test(J.early) && TITLE.test(J.earlyTitle || ''), `Compare: "${J.early}" under it, the reason in its title`);
    ok(B.stake === '$200' && /^0\.8u$/.test(B.sub || '') && !B.early, `Compare: 3 hours out, the whole stake: ${B.stake} ${B.sub}`);
    ok(K.stake === '$200' && !K.early, `Compare: an early slip with an Under, the whole stake: ${K.stake} ${K.sub}`);
    ok(G.stake === '$200' && !G.early, `Compare: an early game's lines, the whole stake: ${G.stake} ${G.sub}`);
    ok(J.ev === B.ev && J.fair === B.fair && /12\.8%/.test(J.ev || ''), `Compare: the EV and the fair are the same on both (${J.ev}, ${J.fair})`);
    const jt = Object.fromEntries(J.tags || []);
    ok(jt.GTD === GTD && jt['Mate GTD'] === MATE, 'Compare: Jokic\'s card has GTD and "Mate GTD", each note in its title: ' + JSON.stringify(J.tags));
    ok((K.tags || []).length === 1 && K.tags[0][0] === 'Mate GTD' && K.tags[0][1] === MATE, 'Compare: a card with a questionable teammate alone has "Mate GTD" only');
    ok(!(B.tags || []).length, 'Compare: no tag with neither');
    ok(/QK \$100/.test(J.head) && /QK \$200/.test(B.head), 'Compare: his card\'s header counts room against the stake shown: ' + String(J.head).slice(0, 140));
    // the ticket: the slip picked, its stake and the Bet box's dollars
    await pick(cmp, J.k);
    await cmp.waitForSelector('#ticket .tkst', { timeout: 5000 });
    let tk = await cmp.evaluate(() => { const t = document.getElementById('ticket'), s = [...t.querySelectorAll('.tkst > div')].find(d => /stake/i.test(d.querySelector('.k').textContent));
      const i = t.querySelector('input.stk'), b = t.querySelector('[data-bet]');
      return { stake: s.querySelector('b').textContent, sub: s.querySelector('small').textContent, ph: i ? i.placeholder : null, bet: b ? b.textContent : null, grade: (t.querySelector('.grd, .gbox, [class*="grade"]') || {}).textContent || '' }; });
    ok(tk.stake === '$100' && /0\.4u/.test(tk.sub) && /early Over/.test(tk.sub), `Compare's ticket: $100, 0.4u, "early Over": ${tk.stake} | ${tk.sub}`);
    ok(tk.ph === '$100' && /Bet \$100 on Kalshi/.test(tk.bet || ''), `Compare's Bet: the box and the button at $100 by default: ${tk.ph} | ${tk.bet}`);
    await cmp.fill('#ticket input.stk', '333');
    await cmp.waitForTimeout(200);
    const typed = await cmp.evaluate(() => document.querySelector('#ticket [data-bet]').textContent);
    ok(/\$333/.test(typed), 'Compare\'s Bet: a typed stake is still what the button bets: ' + typed);
    await pick(cmp, B.k);
    await cmp.waitForFunction(() => /Bet \$200/.test((document.querySelector('#ticket [data-bet]') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
    tk = await cmp.evaluate(() => (document.querySelector('#ticket [data-bet]') || {}).textContent || '');
    ok(/Bet \$200 on Kalshi/.test(tk), 'Compare\'s Bet on the slip 3 hours out: the whole $200: ' + tk);
    // the growth under the EV (what the rating starts from) does not read the cut
    const gr = await cmp.evaluate(() => { const c = S.rows.find(r => r.player === 'Nikola Jokic');
      return { growth: growthOf(c), want: logGrowth(fairP(c), c._best.x, qkAt(fairP(c), c._best.x), UNIT) }; });
    ok(Number.isFinite(gr.growth) && Math.abs(gr.growth - gr.want) < 1e-9, `Compare: the growth under the EV is at the whole QK (${gr.growth.toFixed(2)})`);

    // ── 3. Compare, NFL: no cut ──
    await cmp.click('#sport button[data-sport="nfl"]');
    await cmp.waitForFunction(() => /Mahomes/.test(document.getElementById('rows').textContent), null, { timeout: 10000 });
    v = await read(cmp);
    ok(v.Mahomes && v.Mahomes.stake === '$200' && !v.Mahomes.early, `Compare NFL: an Over slip 8 hours out keeps its stake: ${v.Mahomes && v.Mahomes.stake}`);

    // ── 4. The Novig NBA tab ──
    const tab = await ctx.newPage();
    tab.on('pageerror', e => errs.push('book tab: ' + String(e.stack || e).slice(0, 400)));
    await tab.addInitScript(keys);
    await tab.addInitScript(() => { if (!localStorage.getItem('nbaNovigScan')) localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: -100 }));
      if (!localStorage.getItem('nbaKalshiScan')) localStorage.setItem('nbaKalshiScan', JSON.stringify({ league: 'kalshinbaall', minev: -100 })); });
    await tab.goto(base + '/nba_scan.html');
    await tab.waitForFunction(() => /Jokic/.test(document.getElementById('rows').textContent), null, { timeout: 15000 });
    await tab.waitForTimeout(400);
    v = await read(tab);
    let j = v.Jokic || {}, b = v.Brunson || {}, k = v.Booker || {}, g = v.Heat || {};
    ok(j.stake === '$100' && /^0\.4u/.test(j.sub || '') && /early Over/.test(j.early) && TITLE.test(j.earlyTitle || ''), `Novig NBA: the early Over at $100, 0.4u, "${j.early}": ${j.stake} ${j.sub}`);
    ok(b.stake === '$200' && /^0\.8u$/.test(b.sub || '') && !b.early, `Novig NBA: 3 hours out, the whole stake: ${b.stake} ${b.sub}`);
    ok(k.stake === '$200' && !k.early && g.stake === '$200' && !g.early, `Novig NBA: an Under slip and a game's lines keep theirs: ${k.stake}, ${g.stake}`);
    ok(j.ev === b.ev && j.fair === b.fair, `Novig NBA: the EV and the fair are the same on both (${j.ev}, ${j.fair})`);
    const nt = Object.fromEntries(j.tags || []);
    ok(nt.GTD === GTD && nt['Mate GTD'] === MATE, 'Novig NBA: Jokic\'s card has GTD and "Mate GTD", each note in its title: ' + JSON.stringify(j.tags));
    ok((k.tags || []).length === 1 && k.tags[0][0] === 'Mate GTD' && !(b.tags || []).length, 'Novig NBA: "Mate GTD" alone on Booker\'s card, none on Brunson\'s');
    ok(/QK \$100/.test(j.head) && /QK \$200/.test(b.head), 'Novig NBA: the card\'s header says the stake shown: ' + j.head.slice(0, 120) + ' | ' + b.head.slice(0, 120));
    await pick(tab, j.k);
    await tab.waitForSelector('#ticket .tkst', { timeout: 5000 });
    tk = await tab.evaluate(() => { const t = document.getElementById('ticket'), s = [...t.querySelectorAll('.tkst > div')].find(d => /stake/i.test(d.querySelector('.k').textContent));
      return { stake: s.querySelector('b').textContent, sub: s.querySelector('small').textContent }; });
    ok(tk.stake === '$100' && /0\.4u/.test(tk.sub) && /early Over/.test(tk.sub), `Novig NBA's ticket: $100, 0.4u, "early Over": ${tk.stake} | ${tk.sub}`);
    const gw = await tab.evaluate(() => { const c = S.rows.find(r => r.player === 'Nikola Jokic'); return { g: growth(c), want: logGrowth((1 + c.ev) / c.slip_x, c.slip_x, c.qk, UNIT), qk: c.qk }; });
    ok(Math.abs(gw.g - gw.want) < 1e-9 && gw.qk === QK, 'Novig NBA: growth is at the row\'s whole qk, and the row itself is not changed');

    // ── 5. The Kalshi NBA tab: the Bet's default dollars ──
    await tab.goto(base + '/nba_scan.html?kalshi');
    await tab.waitForFunction(() => /Jokic/.test(document.getElementById('rows').textContent), null, { timeout: 15000 });
    await tab.waitForTimeout(400);
    v = await read(tab);
    j = v.Jokic || {}; b = v.Brunson || {};
    ok(j.stake === '$100' && /early Over/.test(j.early) && b.stake === '$200' && !b.early, `Kalshi NBA: the early Over at $100 with the words, the other at $200: ${j.stake} ${j.sub} | ${b.stake} ${b.sub}`);
    ok(Object.fromEntries(j.tags || [])['Mate GTD'] === MATE, 'Kalshi NBA: "Mate GTD" on Jokic\'s card');
    ok(/QK \$100/.test(j.head) && /QK \$200/.test(b.head), 'Kalshi NBA: the card\'s header says the stake shown: ' + j.head.slice(0, 120));
    const betOf = async key => { await pick(tab, key); await tab.waitForTimeout(300);
      return tab.evaluate(() => { const b = document.querySelector('#ticket [data-kbet]'), i = document.querySelector('#ticket input.stk'); return b ? { stake: b.dataset.stake, text: b.textContent, ph: i && i.placeholder } : null; }); };
    let bj = await betOf(j.k);
    ok(bj && bj.stake === '100' && /Bet \$100/.test(bj.text) && bj.ph === '$100', 'Kalshi NBA: the early Over\'s Bet stakes $100 by default: ' + JSON.stringify(bj));
    await tab.fill('#ticket input.stk', '333');
    await tab.waitForTimeout(250);
    const kt = await tab.evaluate(() => document.querySelector('#ticket [data-kbet]').textContent);
    ok(/\$333/.test(kt), 'Kalshi NBA: a typed stake is still what the button bets: ' + kt);
    const bb = await betOf(b.k);
    ok(bb && bb.stake === '200' && /Bet \$200/.test(bb.text), 'Kalshi NBA: the slip 3 hours out bets $200: ' + JSON.stringify(bb));

    // ── 6. Novig NFL: no cut ──
    await tab.evaluate(() => localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nfl', minev: -100 })));
    await tab.goto(base + '/nba_scan.html');
    await tab.waitForFunction(() => /Mahomes/.test(document.getElementById('rows').textContent), null, { timeout: 15000 });
    v = await read(tab);
    ok(v.Mahomes && v.Mahomes.stake === '$200' && !v.Mahomes.early, `Novig NFL: an Over slip 8 hours out keeps its stake: ${v.Mahomes && v.Mahomes.stake}`);

    ok(!errs.length, 'no page error ' + errs.join(' | '));
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} EARLY STAKE CHECK(S) FAILED` : 'EARLY STAKE CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
