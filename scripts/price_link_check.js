// The price box is a link on a phone where the price is Novig's or ProphetX's (Max, 12-9: "Make the green box of the
// odds a link for Novig and PX. I click it all the time thinking it is"). Compare (public/best.html) on an iPhone, in
// Chromium, every /api/ call answered here: no server.js, no network, no key. A tap anywhere in the box, not only on
// its number, lands on the link; Kalshi's too where the row has its combo (12-23). A stale price stays part of the row (the row opens).
// Expected final line: "ALL PRICE LINK CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium, devices } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), starts = now + 3 * 3600e3;
const NV = ['11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222'];
const leg = (id, stat, line) => ({ id, nv: id, stat, line, side: 'over', fair: 100 });
const row = (key, player, books) => ({ board: 'nba', key, player, team: 'HOU', label: '20+ points · 2+ threes', j: 0.3, r: 0.6, starts,
  at: now / 1000, build: 'pts3', legs: [leg(NV[0], 'pts', 19.5), leg(NV[1], 'tpm', 1.5)], books });
const ROWS = [
  row('n', 'Ann Novig', { novig: { x: 4.0, at: now, ids: NV } }),
  row('p', 'Bob Prophet', { prophetx: { x: 4.0, at: now, ids: ['pxleg0001', 'pxleg0002'] } }),
  row('k', 'Cal Kalshi', { kalshi: { x: 4.0, at: now, combo: 'KXMVETEST-S2026ABC-123DEF' } }),
  row('g', 'Eve Game', { kalshi: { x: 4.0, at: now, url: 'https://kalshi.com/markets/kxnbagame/game/kxnbagame-26dec23okcnop' } }),
  row('o', 'Dee Old', { novig: { x: 4.0, at: now - 40 * 60e3, ids: NV } }),
];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/best') return json({ sport: u.searchParams.get('sport'), now, books: ['novig', 'kalshi', 'prophetx'], status: [],
    rows: u.searchParams.get('sport') === 'nba' ? JSON.parse(JSON.stringify(ROWS)) : [] });
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: [], synced: {}, at: now, now });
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
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });
    const page = await ctx.newPage();
    await page.addInitScript(() => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: -100 })); });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.goto(base + '/best.html');
    await page.waitForSelector('.slip');
    await page.waitForTimeout(500);
    // what a tap near the box's bottom-right corner (off the number) lands on
    const hit = k => page.evaluate(k => {
      const box = document.querySelector(`.slip[data-k$="|${k}"] .px`);
      if (!box) return 'no box';
      const r = box.getBoundingClientRect(), el = document.elementFromPoint(r.right - 3, r.bottom - 3), a = el && el.closest('a');
      return a ? a.getAttribute('href') : 'row';
    }, k);
    ok(!errs.length, 'no page error ' + errs.join(' '));
    const n = await hit('n'), p = await hit('p'), kk = await hit('k'), o = await hit('o'), g = await hit('g');
    ok(n === 'novigapp://events/' + NV.join(','), "Novig's box, its corner: the Novig app with the legs: " + n);
    ok(/prophetx/i.test(p), "ProphetX's box, its corner: ProphetX with the legs: " + p);
    ok(kk === 'https://kalshi.com/s/m/KXMVETEST-S2026ABC/123DEF', "Kalshi's box, its corner: the Kalshi app with the legs (Max, 12-23): " + kk);
    ok(g === 'row', "a Kalshi price with no combo to open: part of the row: " + g);
    // Kalshi's combo link: the address its app shares a combo with on a phone, the other on a computer (Max, 12-23)
    const T = 'KXMVETEST-S2026ABC-123DEF', kh = () => { const c = ROWS.find(c => c.key === 'k'); return hrefOf(c, 'kalshi', c.books.kalshi); };
    const inPage = pg => pg.evaluate(`(() => { const ROWS = ${JSON.stringify(ROWS)}; return (${kh})(); })()`);
    const kp = await inPage(page);
    ok(kp === 'https://kalshi.com/s/m/KXMVETEST-S2026ABC/123DEF', "a phone's Kalshi link: the app's share address: " + kp);
    const pc = await browser.newPage();
    await pc.goto(base + '/best.html');
    const kc = await inPage(pc);
    ok(kc === 'https://kalshi.com/combos?marketTicker=' + T, "a computer's Kalshi link, as before: " + kc);
    ok(o === 'row', 'a stale Novig price: part of the row ("Rescan first"): ' + o);
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL PRICE LINK CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
