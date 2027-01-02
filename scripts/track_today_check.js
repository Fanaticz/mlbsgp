// The bet tracker's Today tab (public/utils/track_today.js, .css; Max, 1-1: "Let's make a Pikkit inside the tool").
// Drawn in Chromium on a page made here, off made-up bets: no server.js, no network, no key. --shots <dir> saves pictures.
// Expected final line: "ALL TRACK TODAY CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = path.join(__dirname, '..', 'public'), SH = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
let fails = 0;
const ok = (c, what, got) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + what + (c || got === undefined ? '' : ': ' + JSON.stringify(got))); };
const U = ['theme.css', 'bar.css', 'slipview.css', 'track_today.css'], J = ['booklogos', 'legtext', 'teamnames', 'collegelogos', 'soccerlogos', 'boardnames', 'fmt', 'bettag', 'betsay', 'track_today'];
const PAGE = `<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${U.map(f => `<link rel="stylesheet" href="utils/${f}">`).join('')}
<style>*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--txt);font:14px/1.45 -apple-system,"Segoe UI",Roboto,sans-serif}#t{padding:14px 16px 40px}</style><div id="t"></div>${J.map(f => `<script src="utils/${f}.js"></script>`).join('')}`;
const srv = http.createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname;
  if (p === '/') { r.writeHead(200, { 'Content-Type': 'text/html' }); return r.end(PAGE); }
  const f = path.join(PUB, decodeURIComponent(p));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
const now = Date.now(), noon = new Date().setHours(12, 0, 0, 0);
const games = [
  { id: 'g1', lg: 'nba', state: 'in', starts: now - 5400e3, detail: '5:00 - 3rd', away: { abbr: 'BOS', name: 'Boston Celtics', score: 88, periods: [35, 39, 14] }, home: { abbr: 'UTAH', name: 'Utah Jazz', score: 81, periods: [28, 36, 17] } },
  { id: 'g2', lg: 'nba', state: 'post', starts: noon, detail: 'Final', away: { abbr: 'DAL', name: 'Dallas Mavericks', score: 114 }, home: { abbr: 'HOU', name: 'Houston Rockets', score: 104 } },
  { id: 'g3', lg: 'cfb', state: 'pre', starts: now + 60e3, detail: '', away: { abbr: 'OU', name: 'Oklahoma Sooners' }, home: { abbr: 'WIS', name: 'Wisconsin Badgers' } },
  { id: 'g4', lg: 'nhl', state: 'post', starts: noon, detail: 'Final/OT', away: { abbr: 'MIN', name: 'Minnesota Wild', score: 5 }, home: { abbr: 'PIT', name: 'Pittsburgh Penguins', score: 2 } },
  { id: 'g5', lg: 'nfl', state: 'pre', starts: now + 2 * 864e5, detail: '', away: { abbr: 'PHI', name: 'Philadelphia Eagles' }, home: { abbr: 'SF', name: 'San Francisco 49ers' } }];
const leg = (who, stat, side, line, o) => Object.assign({ text: `${side} ${line} ${stat}`, who, stat, side, line, v: null, p: 0.5, p0: 0.5, hit: null, locked: false, prog: null, g: 0 }, o);
const face = id => 'https://a.espncdn.com/i/headshots/nba/players/full/' + id + '.png';
let n = 0;
const bet = o => { const b = Object.assign({ id: 'b' + ++n, book: 'novig', bookName: 'Novig', lg: 'nba', board: 'nba', label: '', game: '', starts: now - 5400e3, at: now - 9000e3, stake: 200, x: 3, state: 'live', day: 'today', res: null, pnl: null, p: 0.5, p0: 0.34, basis: 'live', why: null, legs: [] }, o);
  b.pays = b.stake * b.x; b.ev = b.p === null ? null : b.p * b.pays - b.stake; b.proj = b.res ? b.pnl : b.ev; return b; };
const bets = () => { n = 0; return [
  bet({ title: 'BOS @ UTA', stake: 200, x: 3.01, p: 0.8, legs: [leg('', 'h1tot', 'over', 115.5, { text: '1H Over 115.5', v: 138, hit: true, locked: true, prog: 1.2, p: 1 }), leg('', 'tot', 'over', 224.5, { text: 'Over 224.5', v: 169, p: 0.8, prog: 0.75 })] }),
  bet({ title: 'Derrick White', book: 'kalshi', bookName: 'Kalshi', stake: 150, x: 2.9, p: 0.5, legs: [leg('Derrick White', 'pra', 'over', 29.5, { head: face(3078576), v: 28, p: 0.94, prog: 0.95 }), leg('Derrick White', 'pts', 'over', 14.5, { head: face(3078576), v: 17, p: 1, hit: true, locked: true, prog: 1.1 })] }),
  bet({ title: 'Payton Pritchard', book: 'prophetx', bookName: 'ProphetX', stake: 250, x: 4.6, p: 0.02, legs: [leg('Payton Pritchard', 'pra', 'over', 29.5, { head: face(4066354), v: 8, p: 0.03, prog: 0.27 }), leg('Payton Pritchard', 'reb', 'over', 3.5, { head: face(4066354), v: 1, p: 0.38, prog: 0.28 })] }),
  bet({ title: 'Cam Thomas', book: 'polymarket', bookName: 'Polymarket', stake: 100, x: 3.48, p: 0, legs: [leg('Cam Thomas', 'ast', 'under', 1.5, { v: 3, p: 0, hit: false, locked: true, prog: 2 }), leg('Cam Thomas', 'pts', 'over', 14.5, { v: 7, p: 0.4, prog: 0.5 })] }),
  bet({ title: 'UTA spread', stake: 60, x: 2.6, p: 0.44, legs: [leg('', 'cover', 'over', 11.5, { text: 'UTA +11.5', v: -7, p: 0.66 }), leg('', 'ml', 'over', null, { text: 'BOS moneyline', v: 7, p: 0.8 })] }),
  bet({ title: 'Evgeni Malkin', lg: 'nhl', state: 'pending', starts: noon, stake: 100, x: 3, p: 1, basis: 'box', legs: [leg('Evgeni Malkin', 'pts', 'over', 0.5, { v: 1, p: 1, hit: true, locked: true, prog: 2, g: 3 }), leg('', 'tot', 'over', 6.5, { text: 'Over 6.5', v: 7, p: 1, hit: true, locked: true, prog: 1.1, g: 3 })] }),
  bet({ title: 'OU @ WIS', lg: 'cfb', state: 'up', basis: 'pregame', starts: now + 60e3, stake: 158, x: 3, p: 0.36, legs: [leg('', 'cover', 'over', 11.5, { text: 'OU +11.5', p: 0.55, g: 2 }), leg('', 'tt', 'over', 13.5, { text: 'OU team total Over 13.5', p: 0.58, g: 2 })] }),
  bet({ title: 'Gunner Stockton <b>', lg: 'cfb', state: 'up', basis: 'none', starts: now + 60e3, stake: 50, x: 7.87, p: null, why: 'Not priced: no slip on the boards has these legs', legs: [leg('Gunner Stockton', 'ryds', 'over', 23.5, { p: null, g: 2 }), leg('Gunner Stockton', 'pyds', 'over', 214.5, { p: null, g: 2 })] }),
  bet({ title: 'Naji Marshall', state: 'settled', res: 'won', pnl: 200, stake: 100, x: 3, starts: noon, legs: [leg('Naji Marshall', 'ast', 'under', 3.5, { v: 2, hit: true, locked: true, g: 1 }), leg('Naji Marshall', 'reb', 'under', 3.5, { v: 3, hit: true, locked: true, g: 1 })] }),
  bet({ title: 'Max Christie', state: 'settled', res: 'lost', pnl: -300, stake: 300, x: 4.73, starts: noon, tag: 'whale', legs: [leg('Max Christie', 'ast', 'under', 1.5, { v: 1, hit: true, locked: true, g: 1 }), leg('Max Christie', 'pts', 'under', 9.5, { v: 14, hit: false, locked: true, g: 1 })] }),
  bet({ title: 'Cooper Flagg', state: 'settled', res: 'void', pnl: 0, stake: 75, starts: noon }),
  bet({ title: 'PHI @ SF', lg: 'nfl', state: 'up', day: 'later', basis: 'pregame', starts: now + 2 * 864e5, stake: 400, x: 2.98, p: 0.35, legs: [leg('', 'ml', 'over', null, { text: 'SF moneyline', g: 4 }), leg('', 'tot', 'under', 47.5, { text: 'Under 47.5', g: 4 })] })]; };
const data = b => ({ now, priced: now, busy: false, errs: [], bets: b, games });
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const br = await chromium.launch(), pg = await br.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SH ? 2 : 1 }), errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('http://127.0.0.1:' + srv.address().port + '/');
  await pg.route('https://a.espncdn.com/**', q => q.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="15" r="9" fill="#c99"/><path d="M4 40c0-20 32-20 32 0" fill="#2a7"/></svg>' }));
  // the leg's line through the game, as the server would answer: a made-up climb to its number so far
  // (a page just scrolled is left to rest before new numbers go in, 150 ms: waited out here)
  const draw = async d => (await pg.waitForTimeout(200), pg.evaluate(x => { const t = performance.now(); window.ASK = window.ASK || []; TrackToday.draw(document.getElementById('t'), x, { day: d => { window.DAY = d; }, series: (id, i) => { ASK.push(id + ':' + i); const b = x.bets.find(o => o.id === id), L = b.legs[i], g = x.games[L.g];
    if (/Christie/.test(b.title) && i === 0) return Promise.resolve(null);
    if (L.v === null) return Promise.resolve(null);
    const n = Math.min(40, Math.abs(L.v)) || 1, end = g.state === 'in' ? 31 : 48, pts = [[0, 0]]; for (let k = 1; k <= n; k++) pts.push([end * (k - 0.4) / n, Math.round(L.v * k / n)]); pts.push([end, L.v]);
    return Promise.resolve({ pts, t0: 0, t1: 48, periods: ['Q1', 'Q2', 'Q3', 'Q4'].map((label, q) => ({ label, t: q * 12 })), now: { period: 'Q3', clock: '5:00', text: 'Mo Bamba defensive rebound' }, v: L.v, line: L.line, side: L.side, who: L.who, statShort: String(L.stat).toUpperCase() }); } }); return performance.now() - t; }, d));
  const text = s => pg.evaluate(q => [...document.querySelectorAll(q)].filter(e => e.offsetParent).map(e => e.innerText.replace(/\s+/g, ' ').trim()), s);
  const shot = (f, full) => SH ? (fs.mkdirSync(SH, { recursive: true }), pg.screenshot({ path: path.join(SH, f + '.png'), fullPage: !!full })) : null;
  const B = bets(); await draw(data(B)); await shot('today_top'); await shot('today_full', true);
  const open = B.filter(b => b.day === 'today' && !b.res), m = v => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const top = (await text('.tt-top'))[0], pj = (await text('.tt-pj'))[0];
  ok(top.includes('At risk $' + m(open.reduce((a, b) => a + b.stake, 0))) && top.includes('Max win $' + m(open.reduce((a, b) => a + b.pays - b.stake, 0))) && top.includes('1–1–1'), 'at risk, max win and the record: today\'s open bets, no later day\'s', top);
  ok(pj.includes('Projected profit 10 of 11 bets'), 'and how many it covers, when not all', pj);
  const proj = open.filter(b => b.p !== null).reduce((a, b) => a + b.ev, 0) - 100;
  ok(pj.includes(' bets ' + (proj < 0 ? '−' : '+') + '$' + m(Math.abs(proj))) && pj.includes('−$100.00'), 'projected: the settled at their results, the rest at their chance (' + m(proj) + '); actual −$100.00', pj);
  const bar = pj.match(/\$([\d,.]+) expected wins \$([\d,.]+) expected losses/).slice(1).map(x => Number(x.replace(/,/g, '')));
  ok(Math.abs(bar[0] - bar[1] - proj) < 0.02, 'the bar: won less lost is the projected profit', bar);
  ok(pj.includes('Leaves out 1 bet ($50.00)'), 'a bet with no chance to go by is left out, and said', pj);
  await pg.click('[data-how]'); ok((await text('.how')).length === 1, 'How it works opens');
  ok((await text('.tt-sh h3')).join() === 'Live,Pending,Upcoming,Settled,Later days', 'the five sections in order', await text('.tt-sh h3'));
  const body = await pg.evaluate(() => document.body.innerText);
  ok(body.includes('Over 29.5 · Derrick White PRA') && /28 · needs 2 more/.test(body) && /BOS\s+88 – 81\s+UTAH · 5:00 - 3rd/.test(body) && /✓ 17 · In/.test(body) && /✗ 14 · Out/.test(body), 'a leg in words, its number, what it needs, the score and the clock; in and out with their numbers');
  ok(await pg.evaluate(() => [{ text: 'ISU +13.5 · Spread' }, { text: 'Over 20.5 · Total' }, { text: 'Over 13.5 · Team Total - OU' }, { text: 'yes Oklahoma wins 1H by over 6.5 Points' }, { text: 'Oklahoma/Wisconsin u59.5' }, { text: 'KC ML' }, { text: 'OKLA -11.5', code: 'OU' }].map(betSay.leg).join('|')) === 'ISU +13.5 · Spread|Over 20.5 · Total|Over 13.5 · OU team total|Oklahoma −6.5 · 1H Spread|Under 59.5 · Total|KC · Moneyline|OU −11.5 · Spread', 'each leg says its market');
  const whites = (await text('[data-s="live"] .tt-b')).find(t => t.includes('Derrick White')); ok(whites.split('88 – 81').length === 3, 'each leg has its game and score under it, as Pikkit has (Max, 1-2)', whites);
  ok(/UTA spread/.test(body) && body.includes('covering by 4.5') && body.includes('up 7'), 'a spread and a winner in words');
  ok(await pg.evaluate(() => { const e = [...document.querySelectorAll('.tt-l')].find(x => x.innerText.includes('Derrick White PRA')), c = e.querySelectorAll('circle')[1]; return Math.abs(parseFloat(c.getAttribute('stroke-dasharray')) - 94) < 0.1; }), 'the ring beside a live leg is its chance, 94%');
  ok(await pg.evaluate(() => [betSay.need({ v: 14, line: 19.5, side: 'over', stat: 'pts' }), betSay.need({ v: 14, line: 19.5, side: 'under', stat: 'pts' }), betSay.need({ v: 20, line: 20, side: 'over', stat: 'pts' }), betSay.need({ v: 0, line: -3.5, side: 'over', stat: 'cover' }, 'nfl'), betSay.need({ v: 0, line: -1.5, side: 'over', stat: 'cover' }, 'nhl'), betSay.need({ v: -4, line: null, stat: 'ml' }), betSay.need({ v: 3, line: -3, stat: 'cover' }, 'nba')].join('|')) === 'needs 6 more|5 to spare|needs 1 more|needs 4 more points|needs 2 more goals|down 4|needs 1 more point', 'what a leg needs, whole numbers');
  ok(!/CLV|beat/i.test(body) && body.includes('Gunner Stockton <b>'), 'no CLV; a title\'s marks are shown, not run');
  ok(await pg.evaluate(() => document.querySelectorAll('[data-s="live"] .tt-l.in').length === 2 && document.querySelectorAll('[data-s="live"] .tt-l.dead').length === 1), 'a leg that is in has the green frame, a dead one the red');
  ok(!(await text('.tt-b')).some(t => t.includes('PHI @ SF')), 'later days are folded');
  await pg.click('[data-later]'); ok((await text('[data-s="later"] .tt-b')).length === 1, 'and open with a tap');
  // a tap on a game, on a bet; drawn again with a new score: all kept
  await pg.click('.tt-g >> nth=0'); ok((await text('.tt-b')).length === 5, 'a game tapped: its five bets alone', (await text('.tt-b')).length);
  await shot('today_game');
  await pg.evaluate(() => { document.querySelector('.tt-strip').scrollLeft = 60; window.scrollTo(0, 700); window.K = document.querySelector('.tt-b img'); });
  games[0].away.score = 91; await draw(data(bets()));
  const kept = await pg.evaluate(() => ({ y: Math.round(window.scrollY), x: document.querySelector('.tt-strip').scrollLeft, t: document.body.innerText.includes('91 – 81'), n: [...document.querySelectorAll('.tt-b')].filter(e => e.offsetParent).length }));
  ok(kept.y === 700 && kept.x === 60 && kept.t && kept.n === 5, 'drawn again with a new score: the scroll, the strip and the game picked stay', kept);
  await pg.click('.tt-g.on'); ok((await text('.tt-b')).length === B.length, 'tapped again: every bet');
  await pg.click('[data-sort="stake"]'); ok((await text('[data-s="live"] .tt-b .w b'))[0] === 'Payton Pritchard', 'by amount: the biggest first');
  // the sheet
  await pg.evaluate(() => window.scrollTo(0, 500)); const y0 = await pg.evaluate(() => scrollY);
  const open1 = async t => { await pg.evaluate(k => [...document.querySelectorAll('.tt-b')].find(e => e.innerText.includes(k)).click(), t); await pg.waitForTimeout(350); }, sh = () => pg.evaluate(() => { const e = document.getElementById('ttsheet'); return e && !e.hidden ? e.innerText.replace(/\s+/g, ' ') : ''; });
  await open1('Derrick White'); let t = await sh(); await shot('sheet_over');
  ok(/^Win probability 50%/.test(t) && t.includes('1 in, 1 open 2-leg same-game parlay') && t.includes('$150.00 to win $285.00 +190'), 'the sheet: the chance, the legs, the dollars and the odds', t);
  ok(/BOS 35 39 14 91 UTAH 28 36 17 81 LIVE 5:00 - 3rd/.test(t), 'the game with each period, LIVE and the clock', t);
  ok(t.includes('Stat progression') && t.includes('Q3 5:00 Mo Bamba') && t.includes('Edge when bet') && await pg.evaluate(() => !!document.querySelector('.tt-ch .win') && document.querySelectorAll('#ttsheet .tt-sl .hd').length === 2), 'the line through the game, the last play, the details, his face');
  const bars = () => pg.evaluate(() => [...document.querySelectorAll('#ttsheet .tt-tr')].map(e => [e.querySelector('.sp') && e.querySelector('.sp').className, e.querySelector('b') && e.querySelector('b').textContent, e.querySelector('span').textContent].join('|')));
  ok((await bars()).join() === 'sp r|28|29.5,sp g|17|14.5', 'the bars: red for what is missing, green past the line', await bars());
  await pg.evaluate(() => { document.querySelector('#ttsheet .bdy').scrollTop = 150; }); games[0].detail = '4:10 - 3rd'; const asks = await pg.evaluate(() => ASK.length); await draw(data(bets())); await pg.waitForTimeout(50);
  ok((await sh()).includes('4:10 - 3rd') && await pg.evaluate(n => document.querySelector('#ttsheet .bdy').scrollTop === 150 && ASK.length > n, asks), 'drawn again under it: the new clock, the sheet where it was, its line asked again');
  await pg.selectOption('#ttsheet select', '1'); await pg.waitForTimeout(50); ok(await pg.evaluate(() => ASK[ASK.length - 1].endsWith(':1') && document.querySelector('.tt-ch').getAttribute('aria-label').includes('14.5')), 'another leg picked: its line');
  await pg.evaluate(() => { document.querySelector('#ttsheet .bdy').scrollTop = 9999; }); await shot('sheet_details');
  await pg.click('#ttsheet .x'); await pg.waitForTimeout(100); ok(!(await sh()) && await pg.evaluate(y => scrollY === y, y0), 'the ✕ shuts it, the page where it was');
  await open1('Cam Thomas'); ok((await bars())[0] === 'sp r|3|1.5' && (await sh()).includes('✗ 3 · Out') && (await sh()).startsWith('Win probability 0%'), 'an Under past its line: red', await bars()); await shot('sheet_under'); await pg.mouse.click(195, 10); await pg.waitForTimeout(100); ok(!(await sh()), 'a tap outside shuts it');
  await open1('UTA spread'); ok((await bars()).join() === 'sp g|−7|line +11.5,sp g|+7|tied' && (await sh()).includes('Covering by 4.5') && (await sh()).includes('Up 7'), 'a spread and a winner: the margin', await bars()); await shot('sheet_spread'); await pg.goBack(); await pg.waitForTimeout(100); ok(!(await sh()), 'the back gesture shuts it');
  await open1('OU @ WIS'); t = await sh(); ok(!t.includes('Stat progression') && t.startsWith('Fair chance 36%'), 'not started: no line', t); await shot('sheet_up'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
  await open1('Max Christie'); t = await sh(); ok(t.startsWith('Lost −$300.00') && t.includes('Under 9.5') && await pg.evaluate(() => document.querySelector('#ttsheet select').value === '1'), 'a settled bet opens too, on the first leg with a line', t); await shot('sheet_settled');
  const swipe = d => pg.evaluate(d => { const p = document.querySelector('#ttsheet .top'), f = y => [new Touch({ identifier: 1, target: p, clientX: 100, clientY: y })]; p.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: f(100) })); p.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: f(100 + d) })); p.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [] })); }, d);
  await swipe(40); await pg.waitForTimeout(100); ok(!!(await sh()), 'a short swipe: it stays'); await swipe(160); await pg.waitForTimeout(100); ok(!(await sh()), 'a swipe down shuts it');
  ok(!/share|hedge|CLV|community|protection/i.test(t), 'none of Pikkit\'s extras');
  // closest: the fewest legs left, then the chance nearest even; a bet with a leg lost last
  await pg.click('[data-sort="near"]'); let w = await text('[data-s="live"] .tt-b .w b'); ok(w[0] === 'Derrick White' && w[w.length - 1] === 'Cam Thomas', 'closest: one leg left at 50% first, the dead one last', w); await pg.click('[data-sort="start"]');
  // the day before, and a game held up
  games[2].delay = true; games[2].detail = 'Delayed'; await draw(Object.assign(data(bets()), { prev: { from: new Date(2026, 11, 31).getTime(), n: 12, w: 7, l: 5, v: 0, pnl: 412 } }));
  ok(/7–5 · \+\$412\.00/.test((await text('.tt-prev'))[0]), 'the day before on one line', await text('.tt-prev')); await pg.click('.tt-prev'); ok(await pg.evaluate(() => DAY) === '2026-12-31', 'a tap asks History for that day');
  ok((await text('.tt-strip'))[0].includes('Delayed') && (await text('[data-s="up"] .tt-l .s')).some(t => t.includes('Delayed')), 'a delayed game says so'); games[2].delay = false; games[2].detail = '';
  ok((await text('.tt-g')).some(t => /DAL.*−\$100/.test(t)) && (await text('.tt-g')).some(t => /BOS.*\$760/.test(t)), 'your games: one all settled at its profit or loss, one with money on it at its stake', await text('.tt-g'));
  await draw(data(bets())); ok(!(await text('.tt-prev')).length, 'no day before sent: no line');
  // bets above settle and move: the card being read stays at its height
  const many0 = f => data([0, 1, 2].flatMap(i => bets().slice(0, 5).map(b => Object.assign(b, { id: i + b.id }, f && i === 0 ? { state: 'settled', res: 'lost', pnl: -b.stake } : {}))));
  await draw(many0()); await pg.evaluate(() => { const e = [...document.querySelectorAll('[data-s="live"] .tt-b')][8]; window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 200); window.C = e; }); await pg.waitForTimeout(300);
  const c0 = await pg.evaluate(() => C.getBoundingClientRect().top); await draw(many0(true)); await pg.waitForTimeout(300); const c1 = await pg.evaluate(() => C.getBoundingClientRect().top), moved = await pg.evaluate(() => document.querySelectorAll('[data-s="settled"] .tt-b').length);
  ok(moved === 5 && Math.abs(c1 - c0) < 2, 'five bets over it settle and move: the card stays where it was', [moved, c0, c1]);
  // a finger on the page: the new numbers wait for it
  await pg.evaluate(() => window.dispatchEvent(new Event('touchstart'))); await draw(many0()); await pg.waitForTimeout(300); const held = await pg.evaluate(() => document.querySelectorAll('[data-s="settled"] .tt-b').length);
  await pg.evaluate(() => window.dispatchEvent(new Event('touchend'))); await pg.waitForTimeout(400); ok(held === 5 && await pg.evaluate(() => document.querySelectorAll('[data-s="settled"] .tt-b').length) === 0, 'with a finger down nothing moves, and it is drawn once it lifts', held);
  // under an open sheet: live to settled reads the line once more, upcoming to live starts it
  await pg.evaluate(() => window.scrollTo(0, 0)); await pg.waitForTimeout(250); const turn = (id, o) => bets().map(b => (b.id === id ? Object.assign(b, o) : b));
  await draw(data(bets())); await open1('Derrick White'); let k0 = await pg.evaluate(() => ASK.length); const over = { state: 'settled', res: 'won', pnl: 285 }; await draw(data(turn('b2', over))); await pg.waitForTimeout(100); const k1 = await pg.evaluate(() => ASK.length); await draw(data(turn('b2', over))); await pg.waitForTimeout(100);
  ok(k1 === k0 + 1 && await pg.evaluate(() => ASK.length) === k1, 'settled under the sheet: its line read once more', [k0, k1]); await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
  await draw(data(bets())); await open1('OU @ WIS'); k0 = await pg.evaluate(() => ASK.length); games[2].state = 'in'; const on = bets(), ou = on.find(b => b.title === 'OU @ WIS'); ou.state = 'live'; ou.legs[0].v = 3; ou.legs[1].v = 7; await draw(data(on)); await pg.waitForTimeout(100);
  ok(await pg.evaluate(() => ASK.length) > k0 && (await sh()).includes('Stat progression'), 'begun under the sheet: its line starts'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(100); games[2].state = 'pre';
  // nothing open: one card
  await draw(data(bets().filter(b => b.res))); t = (await text('[data-p="head"]'))[0]; ok(/Result −\$100\.00 Record 1–1–1/.test(t) && !/At risk|Max win|Projected/.test(t), 'nothing open: the result and the record alone', t); await shot('today_over');
  // a full day
  const many = []; for (let i = 0; i < 15; i++) many.push(...bets().slice(0, 11).map(b => Object.assign(b, { id: i + b.id })));
  const ms = await draw(data(many)); ok(ms < 400, '165 bets drawn in ' + Math.round(ms) + ' ms');
  ok((await text('[data-s="live"] .tt-b')).length === 25, 'a long section stops at 25'); await pg.click('[data-more="live"]'); ok((await text('[data-s="live"] .tt-b')).length === 75, 'Show more: the rest');
  for (const w of [320, 390, 1100]) { await pg.setViewportSize({ width: w, height: 844 }); const o = await pg.evaluate(() => [...document.querySelectorAll('.tt *')].filter(e => e.offsetParent && !e.closest('.tt-strip') && e.getBoundingClientRect().right > innerWidth + 0.5).length); ok(!o, 'nothing past the side at ' + w, o); }
  await pg.evaluate(() => window.scrollTo(0, 0)); await draw(data(B)); await shot('today_wide');
  await pg.setViewportSize({ width: 390, height: 844 });
  await draw({ now, bets: [], games: [], errs: [] }); ok((await pg.evaluate(() => document.body.innerText)).includes('No bets today'), 'no bets: said'); ok(!(await text('.tt-pj')).length, 'and no empty card'); await shot('today_empty');
  ok(!errs.length, 'no page error', errs);
  await br.close(); srv.close();
  console.log(fails ? fails + ' FAILED' : 'ALL TRACK TODAY CHECKS PASS'); process.exit(fails ? 1 : 0);
})();
