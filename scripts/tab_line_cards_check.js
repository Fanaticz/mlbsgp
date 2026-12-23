// NHL line cards on the book tabs (Max, 12-7: "Make NHL lines everywhere", "Line cards on every tab"): on the Novig,
// Kalshi and ProphetX NHL tabs the teammates slips on one line tonight (nhl_line) are one card, headed by the whole
// line (nhl_line_names), and what is in on any two of its skaters counts against 1.25x its largest QK (its QK for one
// pair). Each slip's stake and Bet are held to what is left on the line.
// public/nba_scan.html in Chromium, served from public/, every /api/ call answered here: no server.js, no network,
// no key. Expected final line: "ALL TAB LINE CARD CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3;
const NJ = ['Jesper Bratt', 'Timo Meier', 'Connor Brown'];
let n = 0;
// a teammates slip: qk in units, x the price, ev its EV
const row = (board, book, player, team, qk, x, ev, line, names) => ({ board, book, key: 'k' + (++n), id: player.replace(/ /g, '').toLowerCase(), player, team,
  label: player.split(' + ').map((p, i) => p.split(' ').pop() + (i ? ' 1+ AST' : ' 1+ G')).join(' · '), tier: 1, kind: 'mates',
  legs: [{ id: 'L' + n + 'a', text: '1+ G', p: 0.3, fair: 233 }, { id: 'L' + n + 'b', text: '1+ AST', p: 0.4, fair: 150 }],
  ev, qk, slip_x: x, kalshi_x: x, j: (1 + ev) / x, r: 0.45, starts, at: now / 1000, nhl_line: line || null, ...(names ? { nhl_line_names: names } : {}) });
const BOARDS = {
  nhl: () => [row('nhl', 'novig', 'Timo Meier + Connor Brown', 'NJ', 0.6, 6.67, 0.135, 'NJ F1', NJ),
    row('nhl', 'novig', 'Connor Brown + Timo Meier', 'NJ', 0.5, 6.9, 0.14, 'NJ F1', NJ),
    row('nhl', 'novig', 'Zemgus Girgensons + Ilya Mikheyev', 'TB', 0.4, 9.0, 0.25, null)],
  kalshinhl: () => [row('kalshinhl', 'kalshi', 'Timo Meier + Connor Brown', 'NJ', 0.6, 6.67, 0.135, 'NJ F1', NJ),
    row('kalshinhl', 'kalshi', 'Connor Brown + Timo Meier', 'NJ', 0.5, 6.9, 0.14, 'NJ F1', NJ),
    row('kalshinhl', 'kalshi', 'Zemgus Girgensons + Ilya Mikheyev', 'TB', 0.4, 9.0, 0.25, null)],
  pxnhl: () => [row('pxnhl', 'prophetx', 'Timo Meier + Connor Brown', 'NJ', 0.6, 6.67, 0.135, 'NJ F1', NJ)],
  nba: () => [Object.assign(row('nba', 'novig', 'Jalen Brunson + Josh Hart', 'NYK', 0.6, 6, 0.1, 'NJ F1', NJ), { label: 'Brunson 25+ PTS · Hart 10+ REB' })],
  // the Novig tab's All: the NHL board's slips beside an NBA one (Max, 12-11: "Group be line")
  all: () => [row('nhl', 'novig', 'Timo Meier + Connor Brown', 'NJ', 0.6, 6.67, 0.135, 'NJ F1', NJ),
    row('nhl', 'novig', 'Connor Brown + Timo Meier', 'NJ', 0.5, 6.9, 0.14, 'NJ F1', NJ),
    row('nhl', 'novig', 'Zemgus Girgensons + Ilya Mikheyev', 'TB', 0.4, 9.0, 0.25, null),
    Object.assign(row('nba', 'novig', 'Jalen Brunson + Josh Hart', 'NYK', 0.6, 6, 0.1, 'NJ F1', NJ), { label: 'Brunson 25+ PTS · Hart 10+ REB' })],
};
let POS = [];
// each board's slips made once, so a slip keeps its key from one read of the board to the next (an opened slip stays open)
const MADE = {};
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const league = u.searchParams.get('league');
    const rows = MADE[league] || (MADE[league] = (BOARDS[league] || (() => []))());
    // (an empty board says why on its count line, a long reason: the page must still not scroll sideways)
    return json({ now, league, wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: 3, done: 3,
      rows, out: 0, events: [], ...(league === 'all' ? { boards: [{ league: 'nhl', name: 'NHL', priced: 3, finished: now - 30e3 }, { league: 'nba', name: 'NBA', priced: 1, finished: now - 30e3 }] } : {}), why: rows.length ? {} : { 'Kalshi gave no price for these legs: no maker answered the request for quote in time, every one of them': 3 } });
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: POS, file: [], synced: {}, at: now, now });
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
  const d = v => '$' + Math.round(v).toLocaleString();
  try {
    const open = async (q, ls, league, pos, mine) => {
      POS = pos || [];
      const page = await browser.newPage({ viewport: { width: 900, height: 1400 } });
      await page.addInitScript(([ls, league, mine]) => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem(ls, JSON.stringify({ league, minev: 3 }));
        if (mine) { localStorage.setItem('nbaScanMyBets', JSON.stringify(mine)); localStorage.setItem('nvFlagged1', '1'); } }, [ls, league, mine || null]);
      const errs = [];
      page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
      await page.goto(base + '/nba_scan.html' + q);
      await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2500);   // positions are read after the page opens, then it redraws
      const cards = await page.$$eval('.pc', els => els.map(e => ({ c: e.dataset.c, who: (e.querySelector('.pwho b') || {}).textContent,
        sub: (e.querySelector('.pwho small') || {}).textContent, p2: ((e.querySelector('.p2') || {}).textContent || '').replace(/\s+/g, ' ').trim() })));
      return { page, cards, errs };
    };
    // The Bet buttons are in an opened slip only, as on Compare (Max, 12-8: "keep it like compare"); since 12-10 the slip
    // opens as a page of its own (#sheet), one at a time: each slip opened in turn (a tap on its label), its Bet read,
    // and back to the list. Returns [[key, stake]] for every Bet seen.
    const openSlips = async page => {
      const out = [];
      for (const k of await page.$$eval('.row.slip:not(.offbet)', els => els.map(e => e.dataset.k))) {   // (.offbet: a bet no slip is, 12-23)
        await page.click(`.row.slip[data-k="${k}"] .slab`);
        await page.waitForSelector('#sheet:not([hidden]) .shtop', { timeout: 5000 }).catch(() => {});
        out.push(...await page.$$eval('#sheet button[data-kbet]', els => els.map(e => [e.dataset.kbet, +e.dataset.stake])));
        await page.click('#sheet [data-shback]').catch(() => {});
        await page.waitForSelector('#sheet', { state: 'hidden', timeout: 5000 }).catch(() => {});
      }
      return out;
    };
    const NJCAP = Math.round(Math.max(0.6, 0.5) * 250 * 1.25);
    const NJNAMES = 'Jesper Bratt · Timo Meier · Connor Brown';

    // 1. Novig NHL: the two NJ slips (the pair both ways) are one card, headed by the whole line
    let { page, cards, errs } = await open('', 'nbaNovigScan', 'nhl');
    ok(!errs.length, 'Novig NHL: no page error ' + errs.join(' '));
    let nj = cards.filter(c => c.c === 'L|NJ F1');
    ok(nj.length === 1 && nj[0].who === NJNAMES, 'Novig: one NJ F1 card with the whole line: ' + JSON.stringify(nj));
    ok(nj[0] && /^NJ · F1 line · /.test(nj[0].sub), 'under the names, the team and the line: ' + (nj[0] || {}).sub);
    ok(nj[0] && nj[0].p2 === `No bets line max ${d(NJCAP)}`, 'its line max, 1.25x the larger QK: ' + (nj[0] || {}).p2);
    const tb = cards.find(c => c.who === 'Zemgus Girgensons + Ilya Mikheyev');
    ok(tb && /QK \$100/.test(tb.p2), 'a pair with no line read keeps its own card and QK: ' + JSON.stringify(tb));
    const slips = await page.$$eval('.row.slip', els => els.map(e => e.dataset.k));
    ok(slips.filter(k => /^nhl\|k[12]$/.test(k)).length === 2, 'both NJ slips under the card: ' + slips);
    await page.close();

    // 2. Kalshi NHL with $120 in on Bratt + Meier (no slip of theirs): counted on the line; each Bet held to the room
    ({ page, cards, errs } = await open('?kalshi', 'nbaKalshiScan', 'kalshinhl',
      [{ title: 'yes Jesper Bratt: 1+ goals,yes Timo Meier: 1+ assists', contracts: 10, cost: 120, fees: 0, ticker: 'KX1', legs: [{ id: 'KXM1', side: 'yes' }, { id: 'KXM2', side: 'yes' }] }]));
    ok(!errs.length, 'Kalshi NHL: no page error ' + errs.join(' '));
    nj = cards.filter(c => c.c === 'L|NJ F1');
    ok(nj.length === 1 && nj[0].who === NJNAMES, 'Kalshi: one NJ F1 card with the whole line: ' + JSON.stringify(nj));
    ok(nj[0] && nj[0].p2 === `$120 / line max ${d(NJCAP)} ${d(NJCAP - 120)} left`, 'a bet on Bratt + Meier counts on the line: ' + (nj[0] || {}).p2);
    const stakes = await openSlips(page);
    const room = NJCAP - 120;
    const njb = stakes.filter(([k]) => /^kalshinhl\|k[45]$/.test(k));
    ok(njb.length >= 1 && njb.every(([, s]) => s <= room), `the NJ slips' Bet at most the line's room (${d(room)}): ` + JSON.stringify(njb));
    ok(njb.some(([k, s]) => k.endsWith('k4') && s === Math.floor(Math.min(150, room) / 50) * 50), 'the best slip offers min(its QK, the room), to the $50 under the room (12-20: utils/fmt.js bet50): ' + JSON.stringify(njb));
    const tbb = stakes.find(([k]) => k.endsWith('k6'));
    ok(tbb && tbb[1] === 100, 'TB\'s slip (no line) its own QK: ' + JSON.stringify(tbb));
    await page.close();

    // 3. Kalshi NHL, the line full: no stake offered on the line's slips
    ({ page, cards } = await open('?kalshi', 'nbaKalshiScan', 'kalshinhl',
      [{ title: 'yes Connor Brown: 1+ goals,yes Jesper Bratt: 1+ assists', contracts: 10, cost: NJCAP, fees: 0, ticker: 'KX2', legs: [{ id: 'KXM3', side: 'yes' }, { id: 'KXM4', side: 'yes' }] }]));
    nj = cards.filter(c => c.c === 'L|NJ F1');
    ok(nj[0] && new RegExp(`line max \\${d(NJCAP)} In for max`).test(nj[0].p2), 'the line full: ' + (nj[0] || {}).p2);
    const full = await openSlips(page);
    const njf = full.filter(([k]) => /^kalshinhl\|k[45]$/.test(k));
    ok(njf.length >= 1 && njf.every(([, s]) => s === 0), 'nothing offered on its slips: ' + JSON.stringify(full));
    await page.close();

    // 4. ProphetX NHL: one pair alone on its line is a line card at its QK
    ({ page, cards, errs } = await open('?px', 'nbaPxScan', 'pxnhl'));
    ok(!errs.length, 'ProphetX NHL: no page error ' + errs.join(' '));
    nj = cards.filter(c => c.c === 'L|NJ F1');
    ok(nj.length === 1 && nj[0].who === NJNAMES && nj[0].p2 === `No bets line max ${d(150)}`, 'ProphetX: the line card at its one QK: ' + JSON.stringify(nj));
    await page.close();

    // 4b. On a phone, never wider than the screen (Max, 12-8: "Don't want to be able to scroll left or right"), with a
    // long status line (a board with no price, its reason on the count line) and a long line card's names
    for (const [q, ls, league] of [['?kalshi', 'nbaKalshiScan', 'kalshinhl'], ['?kalshi', 'nbaKalshiScan', 'kalshicbb']]) {
      const ph = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await ph.addInitScript(([ls, league]) => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem(ls, JSON.stringify({ league, minev: 3 })); }, [ls, league]);
      await ph.goto(base + '/nba_scan.html' + q);
      await ph.waitForTimeout(2500);
      const w = await ph.evaluate(() => { const d = document.documentElement; window.scrollTo(400, 0);
        return { sw: d.scrollWidth, cw: d.clientWidth, sx: window.scrollX, st: document.getElementById('status').innerText.replace(/\s+/g, ' '),
          out: [...document.querySelectorAll('header, #status, #status .ln, .pc, .row.slip')].filter(e => e.getBoundingClientRect().right > d.clientWidth + 1).length }; });
      ok(w.sw <= w.cw && w.sx === 0 && w.out === 0, `${league} on a phone: no sideways scroll (page ${w.sw}px in ${w.cw}px, scrolled ${w.sx}, ${w.out} pieces past the edge; "${w.st.slice(0, 90)}")`);
      await ph.close();
    }

    // 5. NBA is untouched (a stray nhl_line on an NBA slip makes no line card)
    ({ page, cards, errs } = await open('', 'nbaNovigScan', 'nba'));
    ok(!errs.length && !cards.some(c => String(c.c).startsWith('L|')), 'NBA: no line cards: ' + JSON.stringify(cards.map(c => c.c)));
    await page.close();
    // 6. Novig's All tab: the NJ slips are one line card there too, with the same line max; the NBA slip and the
    // pair with no line read keep their own cards
    ({ page, cards, errs } = await open('', 'nbaNovigScan', 'all'));
    ok(!errs.length, 'Novig All: no page error ' + errs.join(' '));
    nj = cards.filter(c => c.c === 'L|NJ F1');
    ok(nj.length === 1 && nj[0].who === NJNAMES, 'All: one NJ F1 card with the whole line: ' + JSON.stringify(cards));
    ok(nj[0] && nj[0].p2 === `No bets line max ${d(NJCAP)}`, 'All: its line max, as on the NHL tab: ' + (nj[0] || {}).p2);
    ok(cards.some(c => c.who === 'Zemgus Girgensons + Ilya Mikheyev' && !String(c.c).startsWith('L|')), 'All: the pair with no line keeps its card');
    ok(cards.filter(c => String(c.c).startsWith('L|')).length === 1, 'All: the NBA slip makes no line card: ' + JSON.stringify(cards.map(c => c.c)));
    await page.close();

    // 7. Novig NHL with $100 noted on Meier + Brown (k1, QK $150): the line has $88 left; that slip has $50 of its own QK
    // left, the smaller, and the other pair (QK $125) the line's $88 (Max, 12-11: "$162 left" on a slip with $72 in)
    ({ page, cards, errs } = await open('', 'nbaNovigScan', 'nhl', [], [{ id: 'b1', at: now, key: 'k1', board: 'nhl', player: 'Timo Meier + Connor Brown',
      team: 'NJ', label: 'Meier 1+ G · Brown 1+ AST', stake: 100, x: 6.67, starts, via: 'button' }]));
    ok(!errs.length, 'Novig NHL with a bet: no page error ' + errs.join(' '));
    nj = cards.filter(c => c.c === 'L|NJ F1');
    ok(nj[0] && nj[0].p2.startsWith(`$100 / line max ${d(NJCAP)}`), 'the bet counts on the line: ' + (nj[0] || {}).p2);
    const sz = Object.fromEntries(await page.$$eval('.row.slip', els => els.map(e => [e.dataset.k, ((e.querySelector('.csz small') || {}).textContent || '').trim()])));
    ok(sz['nhl|k1'] === '$50 left', 'the slip with $100 in: its own QK less that, $50 left: ' + JSON.stringify(sz));
    ok(sz['nhl|k2'] === `${d(NJCAP - 100)} left`, `the other pair: the line's room, ${d(NJCAP - 100)} left: ` + JSON.stringify(sz));
    await page.close();
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL TAB LINE CARD CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
