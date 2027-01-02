// A Kalshi card's header with the Wife button on (Max, 12-14, Taylor Hendricks' card: "$450 / QK $471", "$471 left",
// over U9.5 PTS · U3.5 REB with $200 in and U9.5 PTS · U5.5 REB with $250 in: "The math isn't right"). With the button
// on, a Bet stakes her whole QK $ (nba_scan.html kbetStake), and the header took its "left" from that. The money in is
// his account's, so the header's room is his too (kbetOwn): "$21 left", the button on or off. Her Bet still says $471.
// And what a slip's row says is left is the header's, to the dollar (Max, 1-2, Jeremiah Fears' card, "$249.92 / QK $524 ·
// $274 left" over a slip at "$250 left": "Not adding"); only the Bet is to the nearest $50.
// public/nba_scan.html in Chromium off two made-up slips and two notes of bets: no server.js, no network, no key.
// Expected final line: "ALL KALSHI WIFE HEADER CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = path.join(__dirname, '..', 'public');
const now = Date.now(), starts = now + 3 * 3600e3;
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const player = 'Taylor Hendricks';
const slip = (key, reb, x, ev, qk) => ({ board: 'kalshinba', book: 'kalshi', key, id: 'th', player, team: 'MEM', game: 'GSW @ MEM',
  label: `U9.5 PTS · U${reb} REB`, tier: 1, kind: 'b:pr', ev, qk, slip_x: x, kalshi_x: x, j: (1 + ev) / x, r: 0.33, starts, at: now / 1000 - 180, makers: 7,
  legs: [{ id: key + 'a', stat: 'PTS', line: 9.5, side: 'under', name: player, text: 'U9.5 PTS', p: 0.55, fair: -120, fvb: ['kalshi'] },
         { id: key + 'b', stat: 'REB', line: reb, side: 'under', name: player, text: `U${reb} REB`, p: 0.6, fair: -150, fvb: ['kalshi'] }] });
const rows = [slip('k1', 3.5, 3.77, 0.209, 471 / 250), slip('k2', 5.5, 2.24, 0.088, 443 / 250),
  Object.assign(slip('k3', 6.5, 2.24, 0.06, 524 / 250), { id: 'jf', player: 'Jeremiah Fears', team: 'NOP', game: 'MIA @ NOP' }),
  Object.assign(slip('k4', 7.5, 2.24, 0.05, 323 / 250), { id: 'nb', player: 'Nobody Betson', team: 'NOP', game: 'MIA @ NOP' })];
const body = JSON.stringify({ now, league: 'kalshinbaall', wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: 4, done: 4, rows, out: 0, events: [], why: {} });
let POS = [];   // what the account holds: nothing at first, then Fears' $249.92
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(typeof o === 'string' ? o : JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') return json(body);
  if (u.pathname === '/api/nba/kalshi-alt') return json({ name: 'Wife', id: 'spouse' });
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: POS, file: [], synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/nba_scan.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 402, height: 874 } });
  const errs = []; page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 400)));
  await page.addInitScript(([p]) => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
    localStorage.setItem('nbaKalshiScan', JSON.stringify({ league: 'kalshinbaall', minev: 3 }));
    localStorage.setItem('nbaScanMyBets', JSON.stringify([
      { id: 'b1', board: 'kalshinba', key: 'k1', player: p, label: 'U9.5 PTS · U3.5 REB', stake: 200, x: 3.77, at: Date.now() - 6e5, via: 'button' },
      { id: 'b2', board: 'kalshinba', key: 'k2', player: p, label: 'U9.5 PTS · U5.5 REB', stake: 250, x: 2.19, at: Date.now() - 6e5, via: 'button' }])); }, [player]);
  await page.goto(`http://127.0.0.1:${srv.address().port}/nba_scan.html?kalshi`);
  await page.waitForFunction(() => document.querySelectorAll('.pc').length > 0 && window.KALT && KALT.name, null, { timeout: 60000 });
  const read = () => page.evaluate(() => { OPEN_ALL = true; render();
    const pc = document.querySelector('.pc'), p2 = pc.querySelector('.p2');
    return { head: p2 ? p2.textContent.replace(/\s+/g, ' ').trim() : '', bets: S.rows.filter(c => c.id === 'th').map(kbetText), rooms: [...document.querySelectorAll('.csz small, .csz span')].map(e => e.textContent.trim()) }; });
  const off = await read();
  // (his $21 left is under $25: in for max since 12-21, Max: "Let's call this good. $1 left"; utils/fmt.js roomLeft)
  ok(/\$450 \/ (his )?QK \$471/.test(off.head) && /In for max/.test(off.head) && !/left/.test(off.head), `button off: the header "${off.head}"`);
  ok(off.bets.every(t => !/^Bet \$/.test(t)), `button off: no Bet for his $21, under $25 (${off.bets.join(' | ')})`);
  await page.evaluate(() => KALT.flip());
  const on = await read();
  ok(/\$450 \/ (his )?QK \$471/.test(on.head) && /In for max/.test(on.head) && !/\$471 left/.test(on.head), `button on: the header "${on.head}", his room (was "$471 left")`);
  // (QK $471 and $443, each Bet to the nearest $50 since 12-20: utils/fmt.js bet50; no leg cap since 12-23)
  ok(on.bets.length >= 2 && on.bets.every(t => /^Wife: Bet \$450\b/.test(t)), `button on: her Bets stake her whole QK $ (${on.bets.join(' | ')})`);
  POS = [{ ticker: 'KX9', title: 'Jeremiah Fears: 20+ points · 4+ rebounds', contracts: 1322, cost: 249.92, legs: [{ id: 'zz1', side: 'yes' }, { id: 'zz2', side: 'yes' }] }];
  await page.evaluate(() => { KALT.flip(); return kposLoad(true); });
  const card = who => page.evaluate(w => { const pc = [...document.querySelectorAll('.pc')].find(e => e.textContent.includes(w)), c = S.rows.find(r => r.player === w);
    return { head: pc.querySelector('.p2').textContent.replace(/\s+/g, ' ').trim(), left: document.querySelector(`.row.slip[data-k="${CSS.escape(rk(c))}"] .csz small`).textContent.trim(), bet: kbetText(c) }; }, who);
  const jf = await card('Jeremiah Fears'), nb = await card('Nobody Betson');
  ok(/\$249\.92 \/ (his )?QK \$524/.test(jf.head) && /\$274 left/.test(jf.head), `some in: the header "${jf.head}"`);
  ok(jf.left === '$274 left', `some in: his slip's row says the same, "${jf.left}" (was "$250 left")`);
  ok(jf.bet === 'Bet $250 more', `some in: the Bet is still to the nearest $50 (${jf.bet})`);
  ok(/u$/.test(nb.left) && nb.bet === 'Bet $300', `nothing in: the row says its units, not "$300 left" (${nb.left}; ${nb.bet})`);
  ok(!errs.length, 'no page error ' + errs.slice(0, 3).join(' '));
  await browser.close(); srv.close();
  console.log(fails ? `${fails} FAILED` : 'ALL KALSHI WIFE HEADER CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
