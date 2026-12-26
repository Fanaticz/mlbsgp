// My bets as short rows under each game (Max, 12-26: "Let's redesign this"; "Show fair when bet with arrow to fair now.
// Show ev% when bet with arrow to ev% now"; "Expected profit is blah"). public/open_bets.html byGame, card, more.
// The page in Chromium at a phone's size, every /api/ call answered here: no server.js, no network, no key.
// SHOT=<folder> also saves pictures of it. Expected final line: "ALL OPEN BETS ROWS CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = path.join(__dirname, '..', 'public'), SHOT = process.env.SHOT || '';
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const H = 3600e3, now = Date.now(), P = o => (o > 0 ? 100 / (o + 100) : -o / (100 - o));
const bet = (id, player, label, team, game, h, stake, pays, was, fair, more) => Object.assign({ id, book: 'kalshi', board: 'kalshinba', player, label, team, game, starts: now + h * H, in: stake, pays,
  p0: was ? P(was) : null, p: fair ? P(fair) : null, fresh: true, at: now, legs: label.split(' · ').map(t => ({ text: t, p: 0.4, p0: 0.38, read: true })) }, more || {});
const BETS = [
  bet('b1', 'Naz Reid', '4+ AST · 3+ 3PM', 'CHA', 'MIN @ CHA', 4, 150, 885, 425, 486),
  bet('b2', 'Dennis Schroder', '4+ REB · 6+ AST', 'CHA', 'MIN @ CHA', 4, 200, 1475, 531, 589),
  bet('b3', 'Team Alone', '6+ REB · 2+ STL', 'CHA', undefined, 4, 100, 510, 375, 362, { book: 'novig', board: '' }),
  bet('b4', 'Michael Porter Jr.', '20+ PTS · 3+ 3PM', 'BKN', 'NOP @ BKN', 7, 600, 2011, 190, 166, { x_now: 2.92, x_at: now - 2 * H, r: 0.75, fees: 28.63 }),
  bet('b5', 'Other Code', '20+ PTS · 6+ REB', 'NO', 'NO @ BKN', 7, 100, 300, 190, 195, { book: 'polymarket', board: 'kalshipolynba' }),
  bet('b6', 'NOP @ BKN', 'NOP TT o110.5 · BKN TT o108.5 · o220.5', '', 'NOP @ BKN', 7, 250, 1250, 330, 310, { book: 'novig', board: 'nbateam' }),
  bet('b11', 'Zion Williamson + Michael Porter Jr.', 'Williamson 20+ PTS · Porter Jr. 20+ PTS', '', 'NOP @ BKN', 7, 200, 920, 300, 267),
  bet('b7', 'Never Priced When Bet', '10+ REB · 15+ PTS', 'LAL', 'LAL @ DEN', 10, 100, 400, null, 280),
  bet('b8', 'Live One', '8+ AST · 2+ 3PM', 'SEA', 'SEA @ SF', -1, 150, 930, 470, 455, { board: 'nfl', book: 'prophetx', fresh: false, begun: true, closed: true }),
  bet('b9', 'No Fair', '7+ AST · 2+ 3PM', 'MIA', 'MIA @ ATL', 8, 50, 300, null, null, { why: 'no slip on the boards has these legs' }),
  bet('b10', 'Won Already', '7+ AST · 2+ 3PM', 'BOS', 'BOS @ NYK', -4, 50, 300, 400, 390, { begun: true, done: 'won' }),
];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(u.pathname === '/api/nba/open-bets' ? { now, priced: now, kalshi: { asked: true, at: now }, poly: { read: true, at: now }, bets: BETS } : {})); }
  const f = path.join(PUB, decodeURIComponent(u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, r));
  const br = await chromium.launch(), page = await br.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 }), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const base = 'http://127.0.0.1:' + srv.address().port + '/open_bets.html';
  await page.goto(base); await page.evaluate(() => { localStorage.clear(); localStorage.setItem(KEYLS, 'pass'); }); await page.reload();
  await page.waitForSelector('.bet');
  const flat = t => t.replace(/\s+/g, ' ').trim();
  const row = async k => flat(await page.$eval(`.bet[data-k="${k}"]`, e => e.innerText));
  const games = () => page.$$eval('.gh', els => els.map(e => ({ t: e.innerText.replace(/\s+/g, ' '), ids: [...e.parentElement.querySelectorAll('.bet')].map(b => b.dataset.k).sort().join() })));
  const shot = async n => { if (SHOT) await page.screenshot({ path: path.join(SHOT, n + '.png') }); };
  let g = await games();
  ok(g.some(x => x.ids === 'b1,b2,b3'), 'a bet with his team alone is under his team\'s game (' + g.map(x => x.ids).join(' | ') + ')');
  ok(g.some(x => x.ids === 'b11,b4,b5,b6'), 'one game in two books\' codes (NO, NOP) is one group');
  ok(g.length === 4, 'four games');
  ok(/Hornets/.test(g.find(x => x.ids === 'b1,b2,b3').t) && /%.*→.*%/.test(g[1].t), 'a game\'s head: nicknames, EV% when bet → now ("' + g[1].t + '")');
  const r1 = await row('b1');
  ok(/\$150 at \+490/.test(r1) && /Fair \+425 → \+486/.test(r1) && /^Naz Reid \+12\.\d% → \+0\.7%/.test(r1), 'a row: stake and price, fair → fair, EV → EV ("' + r1 + '")');
  ok(await page.$eval('.bet[data-k="b1"] .ev i', e => e.className) === 'neg' && await page.$eval('.bet[data-k="b4"] .ev i', e => e.className) === 'pos', 'the arrow red where the EV fell, green where it rose');
  const r7 = await row('b7'); ok(/Fair \+280/.test(r7) && !r7.includes('→'), 'no fair kept when bet: now alone, no arrow');
  ok(/^NOP TT o110\.5/.test(await row('b6')), 'a game\'s own bet is titled by its legs');
  ok(/^Williamson \+ Porter Jr\. \+15.*% Williamson 20\+ PTS, Porter Jr\. 20\+ PTS/.test(await row('b11')), 'a bet on two players says their last names, its legs under');
  ok(/Fair at close/.test(await row('b8')), 'a started bet: its fair at the close');
  await shot('built');
  await page.click('.bet[data-k="b4"]');
  const r4 = await row('b4'); ok(/Pays \$2,011/.test(r4) && /Price now, 2h ago \+192/.test(r4) && /CLV \+14\.\d%/.test(r4) && /r \+0\.75/.test(r4), 'opened: payout, CLV, r');
  await page.$eval('.bet[data-k="b4"]', e => e.scrollIntoView({ block: 'center' })); await shot('built-open');
  await page.click('[data-sort="move"]');
  ok((await games()).length === 0 && await page.$eval('.bet', e => e.dataset.k) === 'b1' && /MIN @ CHA/.test(await row('b1')), 'by EV moves: one list, biggest first, the game on the row');
  ok(/^NOP @ BKN \+.*NOP TT o110\.5.*[AP]M/.test(await row('b6')), 'by EV moves: a game\'s own bet is titled by the game, its legs under');
  await page.$eval('.sum', e => e.scrollIntoView()); await shot('built-moves');
  for (const id of ['off']) await page.click(`.sec[data-sec="${id}"]`);
  ok(/No slip on the boards/.test(await row('b9')) && /Won \+\$250/.test(await row('b10')), 'can\'t price says why; a finished one its result');
  const t = await page.evaluate(() => document.body.innerText);
  ok(!/expected/i.test(t) && !/NaN|undefined/.test(t), 'no expected profit on the page, nothing unread');
  for (const w of [393, 360, 320]) { await page.setViewportSize({ width: w, height: 800 }); ok(await page.evaluate(() => [...document.querySelectorAll('.bet, .gh, .sum, .ln > span, .ev, .trio')].every(e => e.getBoundingClientRect().right <= innerWidth && e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === 'inline')), 'nothing past the side at ' + w + 'px'); }
  ok(!errs.length, 'no page error' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await br.close(); srv.close();
  console.log(fails ? fails + ' FAILED' : 'ALL OPEN BETS ROWS CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
