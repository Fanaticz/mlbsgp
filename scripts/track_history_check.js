// My bets' History tab (public/utils/track_history.js, track_history.css; Max, 1-1, with recordings of Pikkit's app: "Let's make a
// Pikkit inside the tool instead of our bet history now"). The totals against sums made here; the day a bet counts on; the
// ranges, a day tapped on the calendar, the filters, tags where a bet has one; a bet's legs and its hand grade; a second
// draw keeps what was picked; 6,000 bets draw fast; nothing scrolls sideways on a phone.
// Chromium on a stand-in page with made-up bets: no server.js, no network, no key. --shots writes pictures to /tmp/shots.
// Expected final line: "ALL TRACK HISTORY CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = path.join(__dirname, '..', 'public'), SHOTS = process.argv.includes('--shots') ? '/tmp/shots' : null;
let fails = 0;
const ok = (c, what, x) => { if (!c) { fails++; console.log('FAIL ' + what + (x === undefined ? '' : ' ' + JSON.stringify(x))); } else console.log('ok   ' + what); };
const PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${['theme', 'bar', 'slipview', 'track_history'].map(f => `<link rel="stylesheet" href="utils/${f}.css">`).join('')}
<style>body{margin:0;background:var(--bg);color:var(--txt);font:14px/1.45 -apple-system,"Segoe UI",Roboto,sans-serif}#el{padding:12px}</style></head><body><div id="el"></div>
${['booklogos', 'legtext', 'teamnames', 'collegelogos', 'soccerlogos', 'boardnames', 'fmt', 'bettag', 'betsay', 'track_history'].map(f => `<script src="utils/${f}.js"></script>`).join('')}</body></html>`;
const srv = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/t.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(PAGE); }
  const f = path.join(PUB, p);
  if (p.startsWith('/api/') || !f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
// The clock is held at noon on Jan 20, 2027, so a month is part way through.
const NOW = new Date(2027, 0, 20, 12).getTime(), DAY = 86400000, H = 3600000;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)];
const KINDS = [
  () => { const w = pick(['Derrick White', 'Cam Thomas', 'Payton Pritchard', 'Shai Gilgeous-Alexander', 'Naji Marshall']); return { lg: 'nba', board: pick(['nba', 'kalshinba', 'kalshinba3']), player: w, team: 'BOS', label: 'over 29.5 PRA · over 14.5 points', legs: [{ text: 'over 29.5 PRA', stat: 'PRA', side: 'over', line: 29.5 }, { text: 'over 14.5 points', stat: 'points', side: 'over', line: 14.5 }] }; },
  () => ({ lg: 'nba', board: 'kalshinbagame', player: 'BOS @ UTA', label: 'BOS -3.5 · Over 224.5', legs: [{ text: 'BOS -3.5', stat: 'cover', side: 'over', line: -3.5 }, { text: 'Over 224.5', stat: 'total', side: 'over', line: 224.5 }] }),
  () => ({ lg: 'nfl', board: 'nfl', player: 'Rashee Rice', team: 'KC', label: 'over 5.5 receptions · over 62.5 rec yards · TD', legs: [{ text: 'over 5.5 receptions', stat: 'receptions', side: 'over', line: 5.5 }, { text: 'over 62.5 rec yards', stat: 'rec yards', side: 'over', line: 62.5 }, { text: 'TD', stat: 'TD', side: 'over', line: 0.5 }] }),
  () => ({ lg: 'cbb', board: 'cbb', player: 'DUKE @ UNC', label: 'DUKE +2.5 · Under 157.5', legs: [{ text: 'DUKE +2.5', stat: 'cover', side: 'over', line: 2.5 }, { text: 'Under 157.5', stat: 'total', side: 'under', line: 157.5 }] })];
function mk(i, t, o) {
  const k = pick(KINDS)(), x = Math.round((1.9 + rnd() * 3) * 100) / 100, win = rnd() < 1.02 / x, stake = Math.round(40 + rnd() * 400);
  const got = k.legs.map((L, j) => { const hit = win || (j > 0 && rnd() < 0.5), m = L.stat === 'cover'; return { v: m ? (hit ? 9 : -14) : Math.round(L.line + (hit === (L.side === 'over') ? 4 : -4)), hit }; });
  return Object.assign({ id: 'b' + i, book: pick(['novig', 'kalshi', 'polymarket', 'prophetx']), via: 'button', at: t - 3 * H, starts: t, stake, x, p0: 1.05 / x, r: 0.31, res: win ? 'won' : 'lost', pnl: Math.round((win ? stake * (x - 1) : -stake) * 100) / 100, graded: 'export', got }, k, o);
}
const many = n => { const out = []; for (let i = 0; i < n; i++) out.push(mk(i, NOW - 17 * H - Math.floor(rnd() * 200) * DAY + Math.floor(rnd() * 5) * H)); return out; };
const sum = l => l.reduce((a, b) => a + (b.pnl || 0), 0), money = v => (v < 0 ? '−$' : '+$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const from = (y, m, d) => new Date(y, m, d).getTime();
(async () => {
  await new Promise(r => srv.listen(0, r));
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto('http://127.0.0.1:' + srv.address().port + '/t.html');
  const draw = D => page.evaluate(D => { window.GRADED = window.GRADED || []; const t = performance.now(); TrackHistory.draw(document.getElementById('el'), D, { grade: (id, res) => window.GRADED.push([id, res]) }); document.body.offsetHeight; return performance.now() - t; }, D);
  const txt = s => page.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : null; }, s), click = s => page.click(s);
  const shot = async (n, full) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: `${SHOTS}/history_${n}.png`, fullPage: !!full }); };
  const top = () => txt('.th-top');

  // 1. the totals, on bets told apart by hand
  const T = from(2027, 0, 12) + 19 * H, one = (id, o) => Object.assign({ id, book: 'novig', lg: 'nba', board: 'nba', via: 'button', player: 'Derrick White', label: 'over 14.5 points', legs: [{ text: 'over 14.5 points', stat: 'points', side: 'over', line: 14.5 }], at: T - DAY, starts: T, stake: 100, x: 3, p0: 0.35 }, o);
  const few = [one('w', { res: 'won', pnl: 200, got: [{ v: 17, hit: true }] }), one('l', { res: 'lost', pnl: -100, got: [{ v: 9, hit: false }] }), one('s', { res: 'sold', pnl: -10 }), one('v', { res: 'void', pnl: 0, got: [{ v: null, hit: null, dnp: true }] }), one('vp', { res: 'void', pnl: -40 }),
    one('open', {}), one('season', { starts: null, at: T, player: 'Carnell Tate', label: 'Single', legs: [], outside: 'single' }), one('dec', { starts: from(2026, 11, 30), at: from(2026, 11, 29), res: 'won', pnl: 50 }), one('dummy', { dummy: 'GTWN ML', xAll: 4, res: 'lost', pnl: -100 })];
  await draw({ now: NOW, kept: true, bets: few });
  let t = await top();
  ok(/−\$50\.00/.test(t) && /1–2–2/.test(t) && /−10\.0%/.test(t), 'January: +200 −100 −10 −40 −100 is −$50, 1–2 with 2 voids, over the $500 that has a result', t);
  ok((await page.$$('.th-bet')).length === 8, 'its bets listed, the open one on its game\'s day, December\'s not');
  ok(await txt('.th-d[data-day="2027-01-12"]') .then(s => /−\$50/.test(s)), 'the calendar has them on the game\'s day, not the day bought');
  ok(!(await page.$('.th-d[data-day="2027-01-11"]:not([disabled])')), 'nothing on the day they were bought (Max, 1-1: "Friday should just be Friday bets. This is a later bet")');
  ok(/No date/.test(await page.evaluate(() => [...document.querySelectorAll('.th-day')][0].innerText)) && await page.evaluate(() => document.querySelector('.th-bet').dataset.k === 'season'), 'an open season bet has no day: a group of its own, not the day it was bought');
  ok(/Over 14\.5 · Derrick White Points/.test(await txt('[data-k="w"]')) && /✗ 9 · Out/.test(await txt('[data-k="l"]')), 'a leg in the words Today has');
  ok(await page.evaluate(() => { const d = [...document.querySelectorAll('.th-d')].map(e => e.dataset.day); return d[d.length - 1] === '2027-01-23'; }) && /\+\$|−\$/.test(await txt('.th-d[data-day="2027-01-12"]')), 'the calendar ends with this week: no bet is later');
  ok(/✓ 17 · In/.test(await txt('[data-k="w"]')) && (await page.$('[data-k="w"] .th-leg.hit')) && (await page.$('[data-k="l"] .th-leg.miss')) && /did not play/.test(await txt('[data-k="v"]')), 'a leg\'s number, green hit, red missed, a player who sat');
  await click('[data-k="l"] .th-bh');
  ok(/Lost \$100\.00/.test(await txt('[data-k="l"] .th-more')) && /\+5\.0%/.test(await txt('[data-k="l"] .th-more')), 'a tap opens the bet: its result and its edge when bet');
  await click('[data-k="l"] [data-res="won"]'); await click('[data-k="l"] [data-res=""]');
  ok(JSON.stringify(await page.evaluate(() => GRADED)) === '[["l","won"],["l",""]]', 'a result set by hand, and the one on taken off');
  await click('[data-k="s"] .th-bh'); ok(/Sold −\$10\.00/.test(await txt('[data-k="s"] .th-more')), 'a bet cashed out says Sold');
  ok(!/Board\s*none|\dx\b/.test(await txt('#el')) && /\$100\.00 at \+200/.test(await txt('[data-k="l"] .th-more')), 'prices in American odds');
  await click('[data-open]'); ok((await page.$$('.th-bet')).length === 2 && await page.$('[data-k="open"]'), 'only bets with no result'); await click('[data-open]');
  await click('.th-steps [data-at="2026-12-01"]'); t = await top();
  ok(/\+\$50\.00/.test(t) && /December 2026/.test(await txt('[data-part="cal"]')), 'December: its pill, its total, its calendar');
  await click('[data-mode="all"]'); ok(/\+\$0\.00/.test(await top()), 'all time');
  ok(!(await page.$('[data-f="tag"]')) && !(await page.$('[data-f="acct"]')), 'no tag and no account to pick where there is none');

  // 2. a season of bets, tags and the Wife account
  const bets = many(700); bets.forEach((b, i) => { if (i % 3 === 0) b.tag = i % 2 ? 'scanner' : 'whale'; });
  bets.push(mk('hers', from(2027, 0, 10), { acct: 'wife', via: 'outside', outside: 'Ann\'s account', src: 'kalshi', book: 'kalshi', label: 'yes Derrick White: 6+,no Jaylen Brown: 20+', player: '', legs: [{ text: 'KXNBAAST-27JAN10BOSUTA-BOSDWHITE9-6' }, { text: 'KXNBAPTS-27JAN10BOSUTA-BOSJBROWN7-20' }], got: undefined, p0: null }));
  const D = { now: NOW, kept: true, wife: 'Ann', bets }, jan = bets.filter(b => b.starts >= from(2027, 0, 1));
  await draw(D); ok(await page.$('[data-mode="all"].on'), 'drawn again: the range picked stays');
  await click('[data-mode="month"]'); ok((await top()).includes(money(sum(jan))), 'the month\'s profit is its bets\' sum', [await top(), money(sum(jan))]);
  await shot('month');
  await page.hover('#th-chart svg', { position: { x: 180, y: 80 } }); ok(/Jan/.test(await txt('.th-tip')), 'a touch on the line reads a day', await txt('.th-tip')); await shot('hover');
  const day = await page.evaluate(() => document.querySelector('.th-d.dn, .th-d.up').dataset.day), dl = jan.filter(b => b.starts >= from(...day.split('-').map((v, i) => v - (i === 1))) && b.starts < from(...day.split('-').map((v, i) => v - (i === 1))) + DAY);
  await click(`[data-day="${day}"]`); ok((await txt('.th-pick')).includes(money(sum(dl))) && (await page.$$('.th-bet')).length === dl.length, 'a day tapped: its bets and its result', day);
  await page.waitForTimeout(500); await shot('day'); await click('[data-clear="day"]');
  await page.selectOption('[data-f="tag"]', 'whale'); ok((await top()).includes(money(sum(jan.filter(b => b.tag === 'whale')))), 'a tag picked');
  ok(await page.evaluate(() => document.querySelectorAll('.th-src button').length === 3 && !!document.querySelector('[data-src="whale"].on')), 'the sources stay in sight, the one picked lit');
  await draw(D); ok(await page.evaluate(() => document.querySelector('[data-f="tag"]').value === 'whale') && (await top()).includes(money(sum(jan.filter(b => b.tag === 'whale')))), 'drawn again: the tag stays'); await click('[data-clear="f"]');
  // by source: each one's bets, and a tap for it alone
  const sc = jan.filter(b => b.tag === 'scanner'), ss = await txt('[data-src="scanner"]'), ex = sc.filter(b => b.p0 * b.x - 1 <= 1).reduce((a, b) => a + b.stake * (b.p0 * b.x - 1), 0), d0 = v => (v < 0 ? '−$' : '+$') + Math.round(Math.abs(v)).toLocaleString('en-US');
  ok(ss.includes(sc.length + ' bet') && ss.includes(d0(sum(sc))) && ss.includes('expected ' + d0(ex)), 'the Scanner row: bets, profit, expected', [ss, sc.length, sum(sc), ex]);
  await click('[data-src="scanner"]'); ok((await top()).includes(money(sum(sc))), 'tapped: its bets alone'); await click('[data-src="scanner"]'); ok((await top()).includes(money(sum(jan))), 'tapped again: every one');
  // the search: a city finds the team's code; the numbers and the list go with it
  ok(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.th-q')).fontSize) >= 16), 'the search is 16px: an iPhone does not zoom');
  await page.fill('.th-q', 'boston utah'); await page.waitForTimeout(250); const bu = jan.filter(b => b.player === 'BOS @ UTA' || b.id === 'bhers');   // (hers: its Kalshi market's id says BOS @ UTA)
   ok((await top()).includes(money(sum(bu))) && (await txt('.th-lh')).includes(bu.length + ' bet'), 'a search: its bets, its numbers', [bu.length, await top()]);
  await page.fill('.th-q', 'zzz'); await page.waitForTimeout(250); ok(/No bet matches/.test(await txt('[data-part="body"]')), 'nothing found: said'); await page.fill('.th-q', ''); await page.waitForTimeout(250);
  await page.selectOption('[data-f="acct"]', 'wife'); ok((await page.$$('.th-bet')).length === 1 && /Over 5\.5 · Derrick White Assists/.test(await txt('.th-bet')) && /Under 19\.5 · Jaylen Brown Points/.test(await txt('.th-bet')) && !/KXNBA/.test(await txt('.th-bet')), 'her account alone, its legs in words', await txt('.th-bet')); await click('[data-clear="f"]');
  await click('[data-mode="custom"]'); ok(/Jan 19/.test(await txt('.th-foot')), 'custom starts at yesterday'); await click('[data-shift="-1"]'); ok(/Jan 18/.test(await txt('.th-foot')), 'and steps a day back'); await shot('custom');
  await page.fill('[data-date="to"]', '2027-01-19'); ok(/Jan 18 – .*Jan 19/.test(await txt('.th-foot')), 'two dates: a range', await txt('.th-foot'));
  await click('[data-mode="week"]'); ok(/Jan 17 – 23/.test(await txt('.th-foot')), 'a week, Sunday to Saturday'); await click('[data-mode="month"]');
  await page.evaluate(() => document.querySelector('.th-seg.two').scrollIntoView()); await shot('bets');
  const n = (await page.$$('.th-bet')).length; await click('[data-next]'); ok(n === 50 && (await page.$$('.th-bet')).length > 50, '50 at a time, then more');
  await click('[data-tab="cuts"]'); const c = await page.evaluate(() => [...document.querySelectorAll('.th-ch span')].map(e => e.textContent));
  ok(c.slice(0, 3).join() === 'By tag,By league,By book', 'tag, league, book first', c);
  ok(['Book', 'Tag', 'League', 'Board', 'Legs', 'Price', 'Sides'].every(k => c.includes('By ' + k.toLowerCase())), 'the breakdowns, tags with them', c);
  await page.evaluate(() => document.querySelector('.th-seg.two').scrollIntoView()); await shot('breakdowns', true);
  // a row opens its bets, and the chip goes back
  const nfl = jan.filter(b => b.lg === 'nfl'); await click('.th-row[data-only="NFL"]'); ok(/NFL/.test(await txt('.th-only')) && (await txt('.th-lh')).includes(nfl.length + ' bet'), 'a breakdown\'s row tapped: its bets', [nfl.length, await txt('.th-lh')]); await shot('only');
  await click('.th-only'); ok(await page.$('.th-row') && !(await page.$('.th-only')), 'the chip goes back to the breakdowns');
  ok(await page.evaluate(() => [...document.querySelectorAll('.th-row')].every(r => { const n = (r.innerText.match(/(\d+)–(\d+)/) || []).slice(1).reduce((a, x) => a + +x, 0); return !n || (n < 20) === /few bets/.test(r.innerText); })), 'under 20 settled: few bets');
  // Today's line for the day before opens that day, whatever was picked
  await page.evaluate(() => TrackHistory.pick('2027-01-12')); const dp = jan.filter(b => b.starts >= from(2027, 0, 12) && b.starts < from(2027, 0, 13)); ok((await page.$$('.th-bet')).length === dp.length && /Jan 12/.test(await txt('.th-pick')), 'a day asked for from Today', dp.length);
  await click('[data-clear="day"]'); await click('[data-tab="cuts"]');
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(await wide() <= 0, 'no sideways scroll at 390'); await page.setViewportSize({ width: 320, height: 640 }); await page.waitForTimeout(200); ok(await wide() <= 0, 'nor at 320');
  ok(await page.evaluate(() => [...document.querySelectorAll('.th *')].filter(e => e.offsetParent && !e.closest('.th-steps') && e.getBoundingClientRect().right > innerWidth + 0.5).length === 0), 'nothing past the side at 320');
  await page.setViewportSize({ width: 1200, height: 900 }); await click('[data-tab="bets"]'); await page.evaluate(() => scrollTo(0, 0)); await shot('desktop');

  // the day turns at 4 AM, as Today's
  await page.clock.setFixedTime(new Date(2027, 0, 21, 2)); await draw(D); ok(await page.evaluate(() => document.querySelector('.th-d.now').dataset.day) === '2027-01-20', 'at 2 AM it is still the night before'); await page.clock.setFixedTime(NOW);
  // no fair value kept: no edge column, no edge tiles
  await draw({ now: NOW, kept: true, bets: many(60).map(b => Object.assign(b, { p0: null })) }); await click('[data-mode="all"]'); await click('[data-tab="cuts"]'); ok(!/edge|expected/i.test(await txt('.th-tiles')) && await page.evaluate(() => [...document.querySelectorAll('.th-row')].every(r => !/edge/.test(r.innerText))), 'no fair values: no edges shown'); await click('[data-tab="bets"]'); await click('[data-mode="month"]');

  // 3. speed, and nothing kept yet
  const ms = await draw({ now: NOW, kept: true, bets: many(6000) }); ok(ms < 900, '6,000 bets drawn in ' + Math.round(ms) + ' ms');
  await draw({ now: NOW, kept: false, bets: [] }); ok(/No bet has been kept/.test(await txt('#el')) && /not keeping its files/.test(await txt('#el')), 'no bets; no volume');
  ok(!errs.length, 'no page error', errs);
  await br.close(); srv.close();
  console.log(fails ? fails + ' FAILED' : 'ALL TRACK HISTORY CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
