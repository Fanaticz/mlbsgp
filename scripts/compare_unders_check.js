// Compare's Overs / Unders filter (Max, 12-7: NBA player-prop Unders on Kalshi, ProphetX and Novig, "push to combined
// tab too"). An Under + Under slip is its own line beside its Over + Over. The Overs / Unders menu was taken out
// (Max, 12-8: "I have never used those"): every slip shows.
// public/best.html in Chromium, served from public/, every /api/ call answered here: no server.js, no network, no key.
// Expected final line: "ALL COMPARE UNDERS CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), starts = now + 3 * 3600e3;
const leg = (id, stat, line, side, yes) => ({ id, stat, line, side, ...(yes === false ? { yes: false } : {}), fair: 100 });
const row = (key, build, label, legs) => ({ board: 'kalshinbaall', key, player: 'Jalen Green', team: 'HOU', label, j: 0.3, r: 0.6, starts,
  at: now / 1000, build, legs, books: { kalshi: { x: 4.0, at: now, board: 'kalshinbaall', key } } });
const NBA = [
  row('o', 'pts3', '20+ points · 2+ threes', [leg('P', 'pts', 19.5, 'over'), leg('T', 'tpm', 1.5, 'over')]),
  row('u', 'pts3', 'under 20 points · under 2 threes', [leg('P', 'pts', 19.5, 'under', false), leg('T', 'tpm', 1.5, 'under', false)]),
  row('s', 'star_total', 'under 20 points · HOU team total Under 110.5', [leg('P', 'pts', 19.5, 'under', false), leg('TT', 'tt', 110.5, 'over')]),
];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/best') return json({ sport: u.searchParams.get('sport'), now, books: ['novig', 'kalshi', 'prophetx'], status: [],
    rows: u.searchParams.get('sport') === 'nba' ? JSON.parse(JSON.stringify(NBA)) : [] });
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: [], synced: {}, at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/best.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 0 })); });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.goto(base + '/best.html');
    await page.waitForSelector('.pc');
    await page.waitForTimeout(500);
    const slips = () => page.$$eval('.slip', els => els.map(e => e.dataset.k).sort());
    ok(!errs.length, 'no page error ' + errs.join(' '));
    ok(!(await page.$('#side')) && !(await page.$('#build')), 'no Overs / Unders or builds menu (Max, 12-8: "I have never used those")');
    ok(JSON.stringify(await slips()) === JSON.stringify(['kalshinbaall|o', 'kalshinbaall|s', 'kalshinbaall|u']), 'the Over, the Under and the line slip, each a line: ' + JSON.stringify(await slips()));
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL COMPARE UNDERS CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
