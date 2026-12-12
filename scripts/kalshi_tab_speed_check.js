// The Kalshi NBA tab with a big list stays quick to the touch (Max, 12-12, a screen recording of the Kalshi tab on his
// phone, 2,380 slips priced: "Slow today"; a tap on the name box took seconds to bring up the keyboard, and each letter
// as long). Every tap, letter and read of the board (every 4 seconds) redraws the list, and a redraw matched every slip
// against every Kalshi holding and every note against every holding, working out each one's leg key again each time:
// 14 s here for 800 slips. Now each key is worked out once a read (nba_scan.html posKey, rowLegKey, posBy, liveBets),
// and a slip's words once (utils/legtext.js legText, utils/fmt.js slipName).
// public/nba_scan.html in Chromium off 2,400 made-up slips (120 players), 300 notes and 80 Kalshi positions: no
// server.js, no network, no key. Expected final line: "ALL KALSHI TAB SPEED CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = process.env.PUB || path.join(__dirname, '..', 'public');
const now = Date.now(), starts = now + 3 * 3600e3;
const STATS = ['PTS', 'AST', 'REB', '3PM', 'PRA'];
const NP = +process.env.NP || 120, PER = 20;
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const rows = []; let n = 0;
for (let p = 0; p < NP; p++) for (let s = 0; s < PER; s++) {
  n++;
  const a = STATS[s % 5], b = STATS[(s + 1 + (s / 5 | 0)) % 5], la = 5 + s, lb = 2 + (s % 7);
  const x = 2.2 + (s % 9) * 0.3 + (p % 7) * 0.05, ev = -0.05 + ((n * 37) % 30) / 100;
  const player = 'Player Number' + p + ' Lastname' + p;
  rows.push({ board: 'kalshinba', book: 'kalshi', key: 'k' + n, id: 'pl' + p, player, team: 'T' + (p % 30), game: 'T' + (p % 30) + ' @ T' + ((p + 1) % 30),
    label: `${la}+ ${a} · ${lb}+ ${b}`, tier: 1, kind: 'b:pa', ev, qk: Math.max(0, ev) * 3, slip_x: x, kalshi_x: x, j: (1 + ev) / x, r: 0.3, starts, at: now / 1000 - (n % 50) * 60,
    same: n % 6 === 0 ? 'same' + p + '_' + (s % 3) : undefined,
    legs: [{ id: 'KXL' + n + 'a', stat: a, line: la, side: 'over', name: player, text: `${la}+ ${a}`, p: 0.5, fair: 100, fvb: ['novig', 'kalshi'] },
           { id: 'KXL' + n + 'b', stat: b, line: lb, side: 'over', name: player, text: `${lb}+ ${b}`, p: 0.45, fair: 120, fvb: ['kalshi'] }] });
}
const positions = []; for (let i = 0; i < 80; i++) positions.push({ ticker: 'KX' + i, title: `yes Player Number${i} Lastname${i}: 10+ points,yes Player Number${i} Lastname${i}: 3+ assists`, contracts: 100, cost: 40, fees: 0, legs: [{ id: 'KXL' + (i * 20 + 1) + 'a', side: 'yes' }, { id: 'KXL' + (i * 20 + 1) + 'b', side: 'yes' }] });
const body = JSON.stringify({ now, league: 'kalshinbaall', wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length, rows, out: 0, events: [], why: {} });
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(typeof o === 'string' ? o : JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') return json(body);
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions, file: [], synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/nba_scan.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 402, height: 874 } });
  const errs = []; page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 400)));
  await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
    localStorage.setItem('nbaKalshiScan', JSON.stringify({ league: 'kalshinbaall', minev: 3 }));
    const bets = []; for (let i = 0; i < 300; i++) bets.push({ id: 'b' + i, board: 'kalshinba', key: 'k' + (i * 7 + 1), player: 'Player Number' + (i % 120) + ' Lastname' + (i % 120), label: '10+ PTS · 3+ AST', stake: 100, x: 3, at: Date.now() - i * 60000, via: 'button' });
    localStorage.setItem('nbaScanMyBets', JSON.stringify(bets)); });
  await page.goto(base + '/nba_scan.html?kalshi');
  await page.waitForFunction(() => document.querySelectorAll('.pc').length > 0, null, { timeout: 90000 });
  await page.waitForTimeout(3000);
  const time = () => page.evaluate(() => { const a = []; for (let i = 0; i < 3; i++) { const t0 = performance.now(); render(); document.body.offsetHeight; a.push(performance.now() - t0); } return Math.round(a.sort((x, y) => x - y)[1]); });
  const cards = await page.$$eval('.pc', e => e.length), slips = await page.$$eval('.row.slip', e => e.length);
  ok(cards === NP && slips > 1000, `${cards} cards, ${slips} slip rows drawn`);
  ok(/In:/.test(await page.evaluate(() => document.getElementById('rows').innerHTML)), 'the holdings are still found on their slips (In:)');
  const ms = await time();
  ok(ms < 2000, `a redraw takes ${ms} ms (under 2,000; it was about 14 s for a third of these slips)`);
  if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, await page.evaluate(() => document.getElementById('rows').innerHTML));
  ok(!errs.length, 'no page error ' + errs.slice(0, 3).join(' '));
  await browser.close(); srv.close();
  console.log(fails ? `${fails} FAILED` : 'ALL KALSHI TAB SPEED CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
