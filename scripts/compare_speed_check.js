// Compare with a big list stays quick to the touch (Max, 12-8, a screen recording of Compare on his phone with 2,179
// slips listed: "There is like a 2-3 second delay clicking around"). Every tap and every letter typed redraws the
// list, and so does each read while a pass runs (every 4 seconds). A redraw counted each player's bets again for every
// one of his slips, read the bets off the device for every slip row, and drew every folded card's slips: 600 ms here
// with the cards folded, 6.5 s with the CPU slowed 4x. Now about 20 ms.
// public/best.html in Chromium off 2,200 made-up slips (110 players, 20 each), 400 bets on the device and 80 Kalshi
// positions: no server.js, no network, no key. Expected final line: "ALL COMPARE SPEED CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const STATS = ['PTS', 'AST', 'REB', '3PM', 'PRA'];
const NP = 110, PER = 20;   // 2,200 slips
const rows = [];
for (let p = 0; p < NP; p++) for (let s = 0; s < PER; s++) {
  n++;
  const a = STATS[s % 5], b = STATS[(s + 1 + (s / 5 | 0)) % 5], la = 5 + s, lb = 2 + (s % 7);
  const x = 2.2 + (s % 9) * 0.3 + (p % 7) * 0.05, at = now - ((n % 40) + 1) * 60000;
  const books = { kalshi: { x, at, board: 'kalshinba', key: 'k' + n, combo: 'KX' + n, lk: 'lk' + n } };
  if (n % 2) books.novig = { x: x * 0.97, at, board: 'nba', key: 'n' + n };
  if (n % 3 === 0) books.polymarket = { x: x * 1.01, at, board: 'polynba', key: 'p' + n };
  if (n % 4 === 0) books.prophetx = { x: x * 0.99, at, board: 'pxnba', key: 'x' + n };
  rows.push({ board: 'kalshinba', key: 'k' + n, player: 'Player Number' + p + ' Lastname' + p, team: 'T' + (p % 30), label: `${la}+ ${a} · ${lb}+ ${b}`, j: 1 / (x * (0.9 + (s % 10) * 0.02)), r: 0.3, starts, at: at / 1000,
    fair: Math.round((x * (0.9 + (s % 10) * 0.02) - 1) * 100),
    legs: [{ id: 'L' + n + 'a', text: `${la}+ ${a}`, fair: 200 }, { id: 'L' + n + 'b', text: `${lb}+ ${b}`, fair: 200 }], books });
}
const positions = []; for (let i = 0; i < 80; i++) positions.push({ ticker: 'KX' + (i * 27 + 1), title: `yes Player Number${i} Lastname${i}: 10+ points, yes 3+ assists`, contracts: 100, cost: 40, legs: [] });
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/best') return json({ sport: u.searchParams.get('sport'), now, books: ['novig', 'kalshi', 'polymarket', 'prophetx'],
    status: [{ book: 'novig', busy: true }, { book: 'kalshi', scanning: true, done: 1834, total: 2016 }, { book: 'polymarket', finished: now - 360000 }, { book: 'prophetx', busy: true }], old: 0, oldH: 3, out: 0, rows });
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions, file: [], synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 402, height: 874 } });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 5 }));
      const bets = []; for (let i = 0; i < 400; i++) bets.push({ id: 'b' + i, board: i % 2 ? 'nba' : 'kalshinba', key: 'b' + i, player: 'Player Number' + (i % 150) + ' Lastname' + (i % 150), label: '10+ PTS · 3+ AST', stake: 100, x: 3, at: Date.now() - i * 60000 });
      localStorage.setItem('nbaScanMyBets', JSON.stringify(bets)); });
    await page.goto(base + '/best.html');
    await page.waitForFunction(() => /2200 slips/.test(document.getElementById('status').textContent), null, { timeout: 20000 });
    await page.waitForTimeout(2500);   // the positions are read 1.5 s after the page opens
    // the first 30 cards only, the rest as the list is scrolled (Max, 12-12: utils/slipview.js cardsUpTo); then every
    // card, for the checks below
    const lazy = await page.evaluate(() => ({ n: document.querySelectorAll('#rows .pc').length, more: (document.getElementById('morecards') || {}).textContent }));
    ok(lazy.n === 30 && lazy.more === '80 more cards', `first draw: 30 of the 110 cards, "${lazy.more}" at the foot`);
    ok(await page.$$eval('#rows .row.slip:not(.offbet)', e => e.length) === 0, 'every card comes up folded (Max, 12-12: "populate it auto folded")');
    await page.evaluate(() => { LAZY.n = 1000; OPEN_ALL = true; render(); });   // (every card open, for the heavy redraw)
    // the quickest of seven redraws: a busy machine only ever adds time (1-1: the middle one read 151 on GitHub, limit 150, and held up a deploy)
    const time = () => page.evaluate(() => { const a = []; for (let i = 0; i < 7; i++) { const t0 = performance.now(); render(); document.body.offsetHeight; a.push(performance.now() - t0); } return Math.round(a.sort((x, y) => x - y)[0]); });
    const money = () => page.$$eval('#rows .p2', es => es.map(e => e.dataset.n + ': ' + e.textContent).join('\n'));

    // every card open: the bets counted are the same with each name counted once a redraw as counted fresh each time
    const m1 = await money();
    const m0 = await page.evaluate(() => [...document.querySelectorAll('#rows .p2')].map(e => { const k = onName(e.dataset.n); return e.dataset.n + ' ' + Math.round(k.on * 100) + ' ' + k.lines.length; }).join('\n'));
    const mr = await page.evaluate(() => { let out = []; ONCE = new Map(); try { out = [...document.querySelectorAll('#rows .p2')].map(e => { const k = onName(e.dataset.n); return e.dataset.n + ' ' + Math.round(k.on * 100) + ' ' + k.lines.length; }); } finally { ONCE = null; } return out.join('\n'); });
    ok(m0.length > 500 && m0 === mr, `each card's bets counted once a redraw are the bets counted fresh (${m0.split('\n').length} cards)`);
    ok(/\$\d/.test(m1) && /Player Number3 /.test(m1), 'the cards say what is in on their player');
    const open = await time();
    ok(open < 600, `every card open (${await page.$$eval('#rows .row.slip:not(.offbet)', e => e.length)} slip rows): a redraw takes ${open} ms (under 600; it was about 340 here)`);

    // folded, as on the phone in the recording: one card open
    await page.evaluate(() => { OPEN_ALL = false; render(); });   // (folded again, as they come up)
    await page.waitForTimeout(300);
    ok(await page.$$eval('#rows .row.slip:not(.offbet)', e => e.length) === 0 && await page.$$eval('#rows .pc', e => e.length) === 110, 'folded: 110 cards, no slip row');
    await page.evaluate(() => document.querySelectorAll('#rows .pc')[3].click());
    const n1 = await page.$$eval('#rows .row.slip:not(.offbet)', e => e.length);
    ok(n1 > 0 && n1 <= 20, `a card tapped opens its own slips only (${n1} rows)`);
    ok(await money() !== '' && (await money()).split('\n').length === m1.split('\n').length, 'the folded cards still say what is in on them');
    // one card open at a time (Max, 12-12): another opened, the first folds, and the new one stays in its place
    const pl = await page.evaluate(() => { const pcs = () => [...document.querySelectorAll('#rows .pc')], n = pcs()[30].dataset.n, sel = `.pc[data-n="${CSS.escape(n)}"]`;
      window.scrollTo(0, 0); document.querySelector(sel).scrollIntoView(); window.scrollBy(0, -200);
      const before = document.querySelector(sel).getBoundingClientRect().top; document.querySelector(sel).click();
      return { before: Math.round(before), after: Math.round(document.querySelector(sel).getBoundingClientRect().top), open: pcs().filter(e => !e.classList.contains('shut')).map(e => e.dataset.n), n }; });
    ok(pl.open.length === 1 && pl.open[0] === pl.n && Math.abs(pl.after - pl.before) <= 1, `another card opened: the first folds, it the only one open, in its place (${pl.before}px, then ${pl.after}px)`);
    await page.evaluate(() => document.querySelectorAll('#rows .pc')[3].click());   // (the card the rest of the check opened, again)
    const shut = await time();
    ok(shut < 150, `the cards folded but one: a redraw takes ${shut} ms (under 150; it was about 600 here, 2 to 3 seconds on the phone)`);

    // the name filter still finds a folded player's slips, the below-min ones too
    await page.fill('#search', 'Number77 ');
    await page.waitForTimeout(200);
    // (his whole game since 12-12, "Always show game": his team T17's four players, 17, 47, 77 and 107)
    ok(await page.$$eval('#rows .pc', e => e.length) === 4, 'a name typed: his game\'s cards, his team\'s four players');
    await page.evaluate(() => { const h = document.querySelector('#rows .pc'); if (h.classList.contains('shut')) h.click(); });
    ok(await page.$$eval('#rows .row.slip:not(.offbet)', e => e.length) === 20, 'open, it lists his 20 slips, those under Min EV too');
    ok(!errs.length, `no page error (${errs.join('; ') || 'none'})`);
  } catch (e) { fails++; console.log('FAIL ' + (e && e.stack || e)); }
  await browser.close(); srv.close();
  console.log(fails ? `${fails} COMPARE SPEED CHECK(S) FAILED` : 'ALL COMPARE SPEED CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
