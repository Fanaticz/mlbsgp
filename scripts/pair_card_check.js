// One card for two players both ways round (Max, 12-17, "Why 2 groups": "Nikola Jokic + Jamal Murray" and "Jamal Murray +
// Nikola Jokic" as two cards). On the Novig and Kalshi NBA tabs (public/nba_scan.html cardOf, utils/fmt.js pairCard) the
// pair's slips both ways are one card, named A-Z; each way keeps its own QK $ (a side, as a game card's teams), so the
// header adds them up; a pair seen one way only keeps its own order. Compare: scripts/swap_bets_check.js.
// public/nba_scan.html in Chromium, served from public/, every /api/ call answered here: no server.js, no network, no key.
// Part 2 (Max, 12-28, "Not showing I have these bets"): a bet on Jokic alone is not in the pair's header (it was, twice), nor
// off its slips' stakes; a bet on the pair is counted once, on its own way round, on the board or not, any book.
// Expected final line: "ALL PAIR CARD CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const row = (board, book, player, label, qk, x, ev) => ({ board, book, key: 'k' + (++n), id: player.split(' + ').map(p => p.replace(/ /g, '').toLowerCase()).join('+'),
  player, team: 'DEN', label, tier: 1, kind: 'mates', build: 'swap', legs: [{ id: 'L' + n + 'a', text: 'x', p: 0.3, fair: 233 }, { id: 'L' + n + 'b', text: 'y', p: 0.4, fair: 150 }],
  ev, qk, slip_x: x, kalshi_x: x, j: (1 + ev) / x, r: 0.2, starts, at: now / 1000 });
const make = (board, book) => [
  row(board, book, 'Nikola Jokic + Jamal Murray', 'Murray U29.5 PTS · Jokic U9.5 AST', 1.16, 2.35, 0.062),
  row(board, book, 'Jamal Murray + Nikola Jokic', 'Murray 25+ PTS · Jokic U24.5 PTS · Murray U5.5 AST · Jokic 10+ AST', 0.57, 18.03, 0.193),
  row(board, book, 'Josh Hart + Jalen Brunson', 'Hart 10+ REB · Brunson 25+ PTS', 0.4, 6, 0.1)];
const BOARDS = { nba: () => make('nba', 'novig'), kalshinbaall: () => make('kalshinbaall', 'kalshi') };
let POS = [], FILE = [];
const MADE = {};
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const league = u.searchParams.get('league');
    const rows = MADE[league] || (MADE[league] = (BOARDS[league] || (() => []))());
    return json({ now, league, wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: 3, done: 3, rows, out: 0, events: [], why: {} });
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: POS, file: FILE, synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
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
    const open = async (q, ls, league) => {
      const page = await browser.newPage({ viewport: { width: 900, height: 1400 } });
      await page.addInitScript(([ls, league]) => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem(ls, JSON.stringify({ league, minev: 3 })); }, [ls, league]);
      const errs = [];
      page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
      await page.goto(base + '/nba_scan.html' + q);
      await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2500);
      const cards = await page.$$eval('.pc', els => els.map(e => ({ c: e.dataset.c, who: (e.querySelector('.pwho b') || {}).textContent,
        p2: ((e.querySelector('.p2') || {}).textContent || '').replace(/\s+/g, ' ').trim() })));
      const unit = await page.evaluate(() => UNIT);
      const slips = await page.$$eval('.row.slip', els => els.map(e => (e.classList.contains('offbet') ? 'OFF ' : '') + e.innerText.replace(/\s+/g, ' ')));
      await page.close();
      return { cards, errs, unit, slips };
    };
    for (const [nm, q, ls, league] of [['Novig', '', 'nbaNovigScan', 'nba'], ['Kalshi', '?kalshi', 'nbaKalshiScan', 'kalshinbaall']]) {
      const { cards, errs, unit } = await open(q, ls, league);
      ok(!errs.length, nm + ': no page error ' + errs.join(' '));
      const mj = cards.filter(c => /Murray/.test(c.who || ''));
      ok(mj.length === 1, nm + ': Murray and Jokic both ways round on one card: ' + JSON.stringify(cards));
      ok(mj[0] && mj[0].who === 'Jamal Murray + Nikola Jokic', nm + ': named A-Z: ' + (mj[0] || {}).who);
      const qk = Math.round(1.16 * unit) + Math.round(0.57 * unit);
      ok(mj[0] && new RegExp('QK \\$' + qk.toLocaleString().replace(',', ',?') + '\\b').test(mj[0].p2), nm + `: each way its own QK, the header adds them up (QK $${qk}): ` + (mj[0] || {}).p2);
      ok(cards.some(c => c.who === 'Josh Hart + Jalen Brunson'), nm + ': a pair seen one way only keeps its order: ' + JSON.stringify(cards.map(c => c.who)));
    }
    // 2. what is in on the pair
    const single = { ticker: 'KXS', title: 'Nikola Jokić 25+ points · Nikola Jokić 2+ threes', cost: 190.24, fees: 9.73, contracts: 707.21, legs: [{ id: 'SA', side: 'yes' }, { id: 'SB', side: 'yes' }] };
    const pair = { ticker: 'KXP', title: 'Jamal Murray under 7 assists · Nikola Jokić 11+ assists · Jamal Murray 25+ points · Nikola Jokić under 25 points', cost: 60, contracts: 1000, legs: [{ id: 'PA', side: 'no' }, { id: 'PB', side: 'yes' }] };
    const onB = { ticker: 'KXQ', title: 'Jamal Murray under 30 points · Nikola Jokić under 10 assists', cost: 40, contracts: 94, legs: null };
    const note = { player: 'Jamal Murray + Nikola Jokic', label: 'Murray 30+ PTS · Jokic U24.5 PTS · Murray U5.5 AST · Jokic 10+ AST', stake: 25, x: 20, book: 'novig' };
    for (const [nm, q, ls, league] of [['Novig', '', 'nbaNovigScan', 'nba'], ['Kalshi', '?kalshi', 'nbaKalshiScan', 'kalshinbaall']]) {
      delete MADE[league];
      const rows = MADE[league] = BOARDS[league](), solo = row(rows[0].board, rows[0].book, 'Nikola Jokic', '25+ PTS · 2+ 3PM', 0.8, 3.5, 0.08);
      solo.kind = 'x'; solo.legs[0].id = 'SA'; solo.legs[1].id = 'SB'; rows.push(solo);
      onB.legs = rows[0].legs.map(L => ({ id: L.id, side: 'yes' }));
      const mj = r => r.cards.find(c => /Murray/.test(c.who || '')) || {};
      POS = [single]; FILE = [];
      let r = await open(q, ls, league);
      ok(!r.errs.length && /No bets/i.test(mj(r).p2) && !/\$199\.97|\$399\.94/.test(mj(r).p2), nm + ': a bet on Jokic alone is not on the pair: ' + mj(r).p2 + r.errs.join(' '));
      ok(!r.slips.some(x => /Murray/.test(x) && /full/.test(x)), nm + ': nor off its slips\' room: ' + JSON.stringify(r.slips));
      ok(r.cards.some(c => c.who === 'Nikola Jokic' && /\$199\.97/.test(c.p2)), nm + ': it is on his own card');
      POS = [single, pair, onB]; FILE = [note];
      r = await open(q, ls, league);
      ok(/\$125\b/.test(mj(r).p2), nm + ': the pair\'s $60, $40 and $25 counted once each: ' + mj(r).p2);
      ok(r.slips.some(x => /^OFF .*Murray/.test(x) && /\$60\b/.test(x)) && r.slips.some(x => /^OFF .*Murray/.test(x) && /\$25\b/.test(x)) && r.slips.some(x => !/^OFF/.test(x) && /Murray/.test(x) && /\$40\b/.test(x)), nm + ': and each on a row: ' + JSON.stringify(r.slips));
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL PAIR CARD CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
