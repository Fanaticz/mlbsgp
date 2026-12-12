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
  const player = p === 117 ? 'Zebulon Quartermaine' : 'Player Number' + p + ' Lastname' + p;   // (one name the filter can tell apart: it reads letters only)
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
  // the first 30 cards only, then 30 more each time the foot of the list comes near (Max, 12-12: "Should we hide some
  // unless you scroll down?")
  const count = () => page.evaluate(() => ({ cards: document.querySelectorAll('.pc').length, slips: document.querySelectorAll('.row.slip').length,
    more: (document.getElementById('morecards') || {}).textContent || '' }));
  let c = await count();
  ok(c.cards === 30 && c.more === `${NP - 30} more cards`, `first draw: 30 cards, "${c.more}" at the foot`);
  ok(c.slips === 0, `every card comes up folded (Max, 12-12: "populate it auto folded"): ${c.slips} slip rows`);
  await page.evaluate(() => { OPEN_ALL = true; render(); });   // (every card open, for the heavy redraws below)
  c = await count();
  ok(/In:/.test(await page.evaluate(() => document.getElementById('rows').innerHTML)), 'the holdings are still found on their slips (In:)');
  const ms = await time();
  ok(ms < 400, `a redraw takes ${ms} ms (under 400; it was about 14 s for a third of these slips before the 12-12 fixes)`);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(800);
  c = await count();
  ok(c.cards >= 60 && c.cards < NP, `scrolled to the foot: ${c.cards} cards drawn`);
  await page.evaluate(async () => { for (let i = 0; i < 20 && document.getElementById('morecards'); i++) { window.scrollTo(0, document.documentElement.scrollHeight); await new Promise(r => setTimeout(r, 200)); } });
  c = await count();
  ok(c.cards === NP && !c.more, `scrolled all the way: every card (${c.cards}), no "more" line`);
  const all = await time();
  ok(all < 2000, `a redraw with every card drawn takes ${all} ms (under 2,000)`);
  // one card open at a time (Max, 12-12): opening a card folds the others, and it stays where it was on the screen
  const place = await page.evaluate(async () => {
    const hd = () => document.querySelectorAll('.pc')[20], key = hd().dataset.c, sel = `.pc[data-c="${CSS.escape(key)}"]`;
    hd().click();   // open: folds it
    window.scrollTo(0, 0); document.querySelector(sel).scrollIntoView(); window.scrollBy(0, -300);
    const before = document.querySelector(sel).getBoundingClientRect().top;
    document.querySelector(sel).click();   // folded: opens it, the 20 above fold
    const after = document.querySelector(sel).getBoundingClientRect().top;
    const open = [...document.querySelectorAll('.pc')].filter(e => !e.classList.contains('shut')).map(e => e.dataset.c);
    return { before: Math.round(before), after: Math.round(after), open, key };
  });
  ok(place.open.length === 1 && place.open[0] === place.key, `a card opened: the only one open (${place.open.length} open)`);
  ok(Math.abs(place.after - place.before) <= 1, `it stays in its place on the screen (${place.before}px from the top, then ${place.after}px)`);
  await page.evaluate(() => { CARDSTATE.clear(); render(); });   // (every card open again)
  // a redraw writes only the cards that changed (utils/slipview.js patchCards): none where nothing did, and a tap two
  await page.evaluate(() => { OPEN_ALL = false; CARDSTATE.clear(); LAZY.reset(); render(); window.scrollTo(0, 0); });   // (folded, as the page comes up)
  const wrote = await page.evaluate(() => { let n = 0; const w0 = wire; wire = function (b) { n++; return w0(b); };
    render(); const idle = n; n = 0;
    const pcs = [...document.querySelectorAll('.pc')].filter(e => e.classList.contains('shut')); pcs[5].click(); const one = n; n = 0;
    [...document.querySelectorAll('.pc')].filter(e => e.classList.contains('shut'))[9].click(); const two = n; wire = w0; return { idle, one, two }; });
  ok(wrote.idle === 0, `a redraw with nothing new writes no card (${wrote.idle})`);
  ok(wrote.one === 1 && wrote.two === 2, `a card opened writes itself (${wrote.one}); the next, itself and the one it folds (${wrote.two})`);
  // every card folded, as the page comes up, at a phone's speed (Chromium's CPU slowed 4x): a redraw, a tap, a letter
  await page.evaluate(() => { OPEN_ALL = false; CARDSTATE.clear(); LAZY.reset(); render(); window.scrollTo(0, 0); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const slow = await page.evaluate(() => { const t = f => { const a = []; for (let i = 0; i < 3; i++) { const t0 = performance.now(); f(i); document.body.offsetHeight; a.push(performance.now() - t0); } return Math.round(a.sort((x, y) => x - y)[1]); };
    const s = document.getElementById('search');
    return { redraw: t(() => render()), tap: t(i => document.querySelectorAll('.pc')[i + 2].click()), letter: t(i => { s.value = 'a'.repeat(i % 2 + 1); render(); }) }; });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  ok(slow.redraw < 250 && slow.tap < 300 && slow.letter < 400, `CPU slowed 4x, cards folded: a redraw ${slow.redraw} ms, a card tapped ${slow.tap} ms, a letter typed ${slow.letter} ms (under 250, 300, 400; they were 265, 333 and 1,427 for 4,500 slips)`);
  // a search: its first 30 cards, folded where it finds many; a name typed out, its few cards open
  await page.evaluate(() => { const i = document.getElementById('search'); i.value = 'Lastname1'; i.oninput(); });
  await page.waitForTimeout(400);
  c = await count();
  const openOf = () => page.evaluate(() => [...document.querySelectorAll('.pc')].filter(e => !e.classList.contains('shut')).length);
  ok(c.cards === 30 && /more cards/.test(c.more) && await openOf() <= 1, `a search that finds many: 30 cards drawn, folded ("${c.more}")`);
  await page.evaluate(() => { const i = document.getElementById('search'); i.value = 'Quartermaine'; i.oninput(); });
  await page.waitForTimeout(400);
  c = await count();
  const his = await page.evaluate(() => { const e = [...document.querySelectorAll('.pc')].find(e => /Quartermaine/.test(e.textContent)); return !!e && !e.classList.contains('shut'); });
  ok(c.cards > 1 && his && c.slips > 0, `a name typed out: his game's cards (${c.cards}), his own open (${c.slips} slip rows)`);
  ok(!errs.length, 'no page error ' + errs.slice(0, 3).join(' '));
  await browser.close(); srv.close();
  console.log(fails ? `${fails} FAILED` : 'ALL KALSHI TAB SPEED CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
