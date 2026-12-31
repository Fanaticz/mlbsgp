#!/usr/bin/env node
// Following sharp bettors (Max, 12-31): bettorViews.js, server.js /api/bettors?view=open and /follow, public/bettors.html's Big bets, Same legs, star and score; the phone
// alert's address (public/index.html ?bettor=). Off files bettor_fv_check.py makes (MAKE=dir), the legs' fairs a stand-in's. No network, no real key.
//   4. Copy bet: a price first, then one buy at it, off the recorder's legs, never the page's.
//   5. "You have $100 at 1.88x" (public/utils/mybets.js, /api/bettors/mine): off the account's positions, the same ticker or the same legs and sides alone, on every list, in Copy bet and on the Parlays tab.
//   8. If you'd copied them. 9. The record by sport and odds. 10. Hide bots.
//   1. A followed bettor's new bet is told once, a small, old or started one never. 2. The lists, their sums and a leg's other side. 3. The page at phone size.
// SHOT=/tmp/x saves pictures. Expected final line: "ALL BETTOR VIEWS CHECKS PASS"
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bviews-')), PY = process.env.PYTHON || 'python3', A = 'a'.repeat(16), B = 'b'.repeat(16), C = 'c'.repeat(16);
const ok = (c, m) => { if (!c) { console.log('FAIL ' + m); process.exitCode = 1; throw new Error(m); } console.log('ok   ' + m); }, sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const T = Math.floor(Date.now() / 1000), told = [], bet = (id, ts, paid, k) => ({ id, me: false, ts, k: k || paid * 2, paid, strong: 1 });
  const parlay = (t, start, bets) => ({ book: 'kalshi', t, misses: 0, start, bets, legs: [{ tk: 'KXNBAGAME-1-LAL', title: 'Lakers', no: false, start }] });
  const list = [parlay('NEW', T + 3600, [bet(A, T - 60, 300), bet(B, T - 60, 5000)]), parlay('SMALL', T + 3600, [bet(A, T - 60, 100)]), parlay('OLD', T + 3600, [bet(A, T - 3600, 900)]), parlay('ON', T - 5, [bet(A, T - 60, 900)])];
  const V = require('../bettorViews.js').create({ file: path.join(dir, 'f.json'), log: () => {}, ask: async (s, a) => s === 'combo_fv.py' ? { ready: true, legs: { x: 1 }, why: {} } : a[0] === '--open' ? { at: T, big_bet: 1000, parlays: JSON.parse(JSON.stringify(list)), poly: {} } : {},
    fair: () => ({ p: 0.55 }), rOf: () => () => null, legText: () => ({ text: 'Lakers ML', lg: 'NBA' }), last: () => null, tell: async (k, m) => { told.push([k, m]); } });
  await V.tick(); ok(!told.length, '1. nobody followed, nothing told');
  V.follow('kalshi', A, true); V.S.open = []; const F = JSON.parse(fs.readFileSync(path.join(dir, 'f.json'))); ok(F['kalshi/' + A] > 0, '1. a follow is kept in its file');
  await V.tick(); ok(!told.length, '1. a bet from before the follow is not told');
  for (const c of list) for (const b of c.bets) if (b.ts === T - 60) b.ts = Math.floor(Date.now() / 1000) + 2;
  await V.tick();
  ok(told.length === 1 && told[0][0] === `bettor|kalshi/${A}|NEW` && /^#aaaaaa bet \$300 at 2\.00x$/.test(told[0][1].title) && /EV \+10\.0%/.test(told[0][1].body) && told[0][1].topic.length <= 32, `1. a new one is told, the small, the old and the one started are not (${JSON.stringify(told[0])})`);
  {   // 8. what copying them would have paid (bettorViews.js asks)
    const asked = [], puts = [], t = Math.floor(Date.now() / 1000), two = p => Object.assign(p, { legs: [p.legs[0], p.legs[0]] }), weak = Object.assign(bet(C, t - 60, 900), { strong: 0 }), start = t + 3600;
    const L = [two(parlay('A1', start, [bet(A, t - 60, 300), bet(B, t - 50, 5000)])), two(parlay('NOBODY', start, [bet(A, t - 60, 500)])), two(parlay('BAD', start, [bet(A, t - 60, 400)])), two(parlay('LATE', start, [bet(A, t - 900, 900)])), two(parlay('ON', t - 5, [bet(A, t - 60, 900)])), two(parlay('WEAK', start, [weak])), two(parlay('LITTLE', start, [bet(A, t - 60, 50)])), parlay('ONE', start, [bet(A, t - 60, 900)])];
    const Q = require('../bettorViews.js').create({ file: path.join(dir, 'q.json'), log: () => {}, ask: async (s, a, i) => { if (a[0] === '--put') { puts.push(i.asked); return { ['kalshi/' + B]: { bot: 50 } }; } return s === 'combo_fv.py' ? { ready: true, legs: { x: 1 }, why: {} } : { at: t, big_bet: 1000, parlays: JSON.parse(JSON.stringify(L)), poly: {} }; },
      fair: () => ({ p: 0.55 }), rOf: () => () => null, legText: () => ({ text: 'Lakers ML', lg: 'NBA' }), last: () => null, tell: async () => {}, quote: async (book, said) => { asked.push(said); return said.t === 'A1' ? { x: 1.9 } : { error: said.t === 'NOBODY' ? 'no maker answered' : 'refused: 429' }; } });
    await Q.tick(); await sleep(50); await Q.tick(); await sleep(50); await Q.tick();
    ok(asked.map(x => x.t).join() === 'NOBODY,BAD,A1' && asked.every(x => x.stake === 250 && x.legs.length === 2), `8. each new bet asked once at $250; not a bot's, a weak match, a small, old, single or started one (${asked.map(x => x.t)})`);
    ok(!puts[0].length && puts[1].map(x => x.t + ' ' + x.x).join() === 'NOBODY null,A1 1.9' && puts[1][1].id === A && !puts[2].length, `8. kept once: a price, and nobody's answer; a refusal says nothing (${JSON.stringify(puts[1].map(x => [x.t, x.x, x.theirs]))})`);
  }
  let bad = ''; try { V.follow('kalshi', '../x', true); } catch (e) { bad = e.message; } ok(bad, '1. a made-up ID is not followed');

  execFileSync(PY, [path.join(__dirname, 'bettor_fv_check.py')], { env: Object.assign({}, process.env, { MAKE: dir }), stdio: ['ignore', 'ignore', 'inherit'] });
  const fairs = { at: T, ready: true, novig: true, why: {}, errors: [], legs: { 'KXNBAGAME-27JAN01LALBOS-LAL': { p: 0.7, sport: 'nba', game: 'nba|27JAN01LALBOS' }, 'KXNFLGAME-27JAN03DALNYG-DAL': { p: 0.65, sport: 'nfl', game: 'nfl|27JAN03DALNYG' }, '-KXNBAGAME-27JAN01LALBOS-LAL': { p: 0.3, sport: 'nba', game: 'nba|27JAN01LALBOS' }, 'aec-nba-lal-bos-2027-01-01': { p: 0.7, sport: 'nba', game: 'nba|x' } } };
  const stub = path.join(dir, 'py'); fs.writeFileSync(path.join(dir, 'fairs.json'), JSON.stringify(fairs) + '\n');
  fs.writeFileSync(stub, `#!/bin/sh\ncase "$1" in *bettor_fv.py) exec ${PY} "$@";; *scan_kalshi.py) if [ "$2" = --positions ]; then cat ${dir}/held.json; fi; exit 0;; *combo_fv.py) cat ${dir}/fairs.json; exit 0;; *copy_bet.py) echo "$2 $(cat)" >> ${dir}/copy.log; if [ "$2" = --buy ]; then echo '{"bet":{"ticker":"KXMVE-1","stake":100,"cost":100,"x":2.4,"side":"yes"}}'; else echo '{"x":2.4,"fv":0.455,"ev":0.092,"qk":164,"makers":2,"asked":100}'; fi; exit 0;; *combo_ids.py) case "$2" in --stream) exit 0;; esac; exec ${PY} "$@";; esac\nexit 0\n`, { mode: 0o755 });
  const LAL = 'KXNBAGAME-27JAN01LALBOS-LAL', DAL = 'KXNFLGAME-27JAN03DALNYG-DAL', leg = (id, side, prot) => Object.assign({ id, side: side || 'yes' }, prot ? { prot } : {});
  const hold = l => fs.writeFileSync(path.join(dir, 'held.json'), JSON.stringify(l) + '\n');   // the account's own positions: the same legs under another ticker, a leg alone, the other side, one sold short, a protected one
  hold([{ ticker: 'KXMVE-ELSE', contracts: 188, cost: 98, fees: 2, title: 'yes Dallas,yes Los Angeles L', legs: [leg(DAL), leg(LAL)] }, { ticker: 'KXMVE-Z', contracts: 150, cost: 50, fees: 0, legs: [leg(LAL), leg('KXNHLGAME-1-X')] },
    { ticker: 'KXMVE-N', contracts: 90, cost: 40, fees: 0, legs: [leg(DAL, 'no'), leg(LAL)] }, { ticker: 'KXMVE-S', contracts: -90, cost: 40, fees: 0, legs: [leg(DAL), leg(LAL)] }, { ticker: 'KXMVE-P', contracts: 70, cost: 30, fees: 0, title: 'yes Dallas,yes Los Angeles L', legs: [leg(DAL), leg(LAL, 'yes', true)] }]);
  const port = require('./_port')(), base = `http://127.0.0.1:${port}`, SCAN = 'scan-pass-1234', OWNER = 'owner-pass-1234', both = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' };
  const env = { PATH: process.env.PATH, HOME: dir, PORT: String(port), PYTHON: stub, NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: dir, INJURY_REPORT: '0', LEG_REFRESH: '0', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_LIVE: '0', COMBO_IDS_HOURS: '1', BETTOR_FV_FIRST_MS: '300', PAPER_READ_KEY: 'read-key-1234567890', COPY_ASKS: '0' };
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base); break; } catch (_) { await sleep(200); } }
    const get = async (q, h) => { const r = await fetch(base + '/api/bettors' + q, { headers: h || both }); return { s: r.status, j: await r.json().catch(() => null) }; };
    let v; for (let i = 0; i < 60; i++) { v = await get('?view=open'); if (v.j && v.j.fvAt) break; await sleep(300); }
    ok([401, 403, 423].includes((await get('?view=open', { 'X-Scan-Key': SCAN })).s), '2. behind both passcodes');
    ok(v.j.bets.length === 4 && v.j.bets.find(b => b.t === 'KXMVE-1').fv.toFixed(3) === '0.455', `2. four big bets, two games' legs multiplied (${v.j.bets.map(b => b.t + ' ' + b.fv)})`);
    const rk = { 'x-paper-key': 'read-key-1234567890', 'Content-Type': 'application/json' }, say = async (p, h) => (await fetch(base + '/api/bettors' + p, { method: 'POST', headers: h, body: JSON.stringify({ book: 'kalshi', id: A, t: 'KXMVE-1', stake: 100, on: true }) })).status;
    ok((await get('', rk)).s === 200 && (await get('?view=open', rk)).j.bets.length === 4 && (await get('?book=kalshi&id=' + A, rk)).s === 200 && (await get('/mine', rk)).j.bets.length && [401, 403].includes((await get('', { 'x-paper-key': 'read-key-1234567891' })).s) && [401, 403].includes((await get('/mine', { 'x-paper-key': 'x' })).s), '7. the read key opens the page\'s reads, a wrong one does not');
    ok([401, 403].includes(await say('/follow', rk)) && [401, 403].includes(await say('/copy', rk)), '7. it neither follows nor asks a price nor bets');
    const lal = v.j.legs.find(g => g.text === 'Lakers ML'); ok(lal && lal.n === 3 && lal.against === 1 && lal.p === 0.7, `2. the Lakers, on both books, and one against (${JSON.stringify(v.j.legs.map(g => [g.text, g.n, g.against]))})`);
    const po = async body => { const r = await fetch(base + '/api/bettors/follow', { method: 'POST', headers: both, body: JSON.stringify(body) }); return r.status; };
    ok(await po({ book: 'kalshi', id: 'nope', on: true }) === 400, '2. a made-up ID is turned away');
    const cp = async body => { const r = await fetch(base + '/api/bettors/copy', { method: 'POST', headers: both, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
    const calls = () => fs.existsSync(path.join(dir, 'copy.log')) ? fs.readFileSync(path.join(dir, 'copy.log'), 'utf8').trim().split('\n') : [], one = { book: 'kalshi', t: 'KXMVE-1', stake: 100 }, tk = n => 'ticket-000000-' + n;
    ok((await cp(Object.assign({ x: 2.4, buy: true, ticket: tk(1) }, one))).s === 409 && !calls().length, '4. no buy before a price is shown');
    ok((await cp({ book: 'kalshi', t: 'KXMVE-3', stake: 100 })).s === 409 && (await cp(Object.assign({}, one, { stake: 0 }))).s === 400 && !calls().length, '4. one with a game on, or no stake, is not asked for');
    const pr = await cp(Object.assign({ legs: [{ tk: 'EVIL', no: false }] }, one)); ok(pr.s === 200 && pr.j.x === 2.4 && calls().length === 1 && /^--price/.test(calls()[0]) && /KXNFLGAME/.test(calls()[0]) && !/EVIL/.test(calls()[0]), "4. a price, off the recorder's own legs");
    ok((await cp(Object.assign({}, one, { x: 2.6, buy: true, ticket: tk(2) }))).s === 409 && (await cp(Object.assign({}, one, { stake: 900, x: 2.4, buy: true, ticket: tk(3) }))).s === 409 && (await cp(Object.assign({}, one, { x: 2.4, buy: true }))).s === 400 && calls().length === 1, '4. not at another price, for another stake, or with no ticket');
    const by = await Promise.all([4, 4].map(n => cp(Object.assign({}, one, { x: 2.4, buy: true, ticket: tk(n) })))), sent = JSON.parse(calls()[1].replace('--buy ', ''));
    ok(by.every(b => b.s === 200 && b.j.bet) && calls().length === 2 && sent.min_ev === 0 && Math.abs(sent.min_x - 2.4 * 0.97) < 1e-9, '4. the same press twice is one buy, at the price less 3%, never under our FV');
    ok((await cp(Object.assign({}, one, { x: 2.4, buy: true, ticket: tk(5) }))).s === 409 && calls().length === 2, '4. a price is good for one buy');
    let chromium = null; try { ({ chromium } = require('playwright')); } catch (_) {}
    if (!chromium) console.log('(no Playwright here: the page is not drawn)');
    else {
      const br = await chromium.launch(), pg = await (await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] })).newPage(), errs = []; pg.setDefaultTimeout(8000);
      pg.on('pageerror', e => { errs.push(e.message); console.log('page error: ' + e.message); });
      await pg.addInitScript(([k, kk]) => { localStorage.setItem('nbaScanKey', k); localStorage.setItem('nbaScanKalshiKey', kk); }, [SCAN, OWNER]);
      const text = q => pg.$$eval(q, x => x.map(e => e.textContent.trim())), wide = () => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), shot = n => process.env.SHOT ? pg.screenshot({ path: process.env.SHOT + n + '.png' }) : null;
      await pg.goto(base + '/bettors.html'); await pg.waitForSelector('tr.r'); ok(await wide(), '3. the list fits a phone'); await shot('1');
      await pg.click('[data-m="bets"]'); await pg.waitForSelector('tr.nums');
      ok((await text('tr.nums')).length === 4 && /%/.test((await text('tr.nums td:nth-child(5)'))[0]) && await wide(), `3. Big bets, the best EV first (${await text('tr.nums td:nth-child(5)')})`);
      await pg.waitForSelector('.you'); ok(JSON.stringify(await text('tr.lg .you')) === '["You have $100 at 1.88x","You have $30 at 2.33x with player protection"]', `5. Big bets: the parlay with the same legs and no other (${await text('tr.lg .you')})`);
      await pg.click('tr.nums'); await pg.waitForSelector('td.more'); ok(/Good only at/.test((await text('td.more'))[0]), '3. a tap says how far down it is good'); await shot('2');
      await pg.click('td.more [data-copy]'); await pg.click('[data-cp="price"]'); await pg.waitForSelector('.cp .err'); ok(!(await text('#list')).join().includes('Open Polymarket'), '6. no link that only opens Polymarket\'s front page'); await pg.click('[data-legs]'); await pg.waitForFunction(() => document.querySelector('[data-legs]').textContent === 'Copied'); ok(/^\S.* ML \((NBA|NFL)\)/.test(await pg.evaluate(() => navigator.clipboard.readText())), `6. Copy legs (${await pg.evaluate(() => navigator.clipboard.readText())})`); ok(/Polymarket key/.test((await text('.cp .err'))[0]), '4. no key for the book: it says so');
      await pg.click('tr.nums[data-w*="KXMVE-1"]'); await pg.click('[data-copy*="KXMVE-1"]'); await pg.fill('#cpS', '100'); await pg.click('[data-cp="price"]'); await pg.waitForSelector('[data-cp="bet"]'); await shot('5');
      ok(/You have \$100 at 1\.88x/.test((await text('.cp'))[0]) && /You have \$90 on 2 other parlays with a leg of this one/.test((await text('.cp'))[0]), '5. Copy bet says what is held already, and what else is on its legs');
      ok(/Bet \$100 at 2\.40x/.test((await text('.go'))[0]) && calls().length === 3 && await wide(), '4. the page: a price, then a button that says the stake and the odds');
      await pg.type('#cpS', '0'); ok(!(await pg.$('[data-cp="bet"]')), '4. a stake changed takes the price away'); await pg.fill('#cpS', '100'); await pg.click('[data-cp="price"]'); await pg.click('[data-cp="bet"]');
      await pg.waitForFunction(() => /Bought: \$100 at 2\.40x/.test((document.querySelector('.cp') || {}).textContent || '')); ok(calls().length === 5, '4. bought once, and it says so'); await shot('6');
      await pg.click('[data-m="legs"]'); await pg.click('tr.nums'); ok(/^3/.test((await text('tr.nums'))[0]) && await wide(), '3. Same legs, the most bettors first'); await shot('3'); ok(/You have \$220 on it, in 4 parlays/.test((await text('tr.lg .you'))[0]), `5. Same legs: what is on the leg (${await text('tr.lg .you')})`);
      await pg.click(`td.more [data-id="kalshi/${A}"]`); await pg.waitForSelector('#proof'); ok((await text('.bet .you')).length >= 1, '5. on a bettor\'s page'); ok(!/Asked for/.test((await text('#say'))[0]) && /Too early/.test((await text('#proof'))[0]) && /edge when they bet, 1 parlay/.test((await text('.tot'))[1]) && await wide(), `3. a bettor's page, too early to say (${await text('#proof')})`);
      await pg.click('[data-star]'); await pg.waitForSelector('.star.on'); await shot('4'); await pg.goBack(); await pg.waitForSelector('tr.nums');
      await pg.click('[data-m="bets"]'); await pg.click('#mine'); ok((await text('tr.nums')).length === 1, '3. Following leaves who is starred');
      await pg.click('[data-m="all"]'); await pg.waitForSelector('tr.r'); ok((await text('tr.r')).length === 1 && /★/.test((await text('tr.r'))[0]), '3. on the list of bettors too');
      await pg.goto(base + `/?sport=parlays&bettor=kalshi%2F${A}`); await pg.waitForTimeout(500); ok((await pg.getAttribute('#parlaysFrame', 'src')) === `bettors.html#kalshi/${A}`, '3. a phone alert opens the bettor');
      const S0 = { n0: 3, edge0: 0.02, n: 0, edge: null, games: 0, days: 0, label: 'early', label2: '', weak: 0, done: 61, won: 33, exp: 30.2, profit: 900, best: 400, bot: 77, copy: { asked: 40, priced: 36, odds: -0.031, evn: 30, ev: -0.012, done: 34, ret: 0.064 }, sp: [['NBA', 41, 25, 20.1, 0.182, 1200], ['Mixed', 20, 8, 10.1, -0.21, -300]], od: [['1.5x to 2x', 45, 27, 24.8, 0.09, 700], ['4x to 10x', 16, 6, 5.4, 0.31, 200]] };
      await pg.route('**/api/bettors?book=*', async q => { const r = await q.fetch(), j = await r.json(); await q.fulfill({ json: Object.assign(j, { score: S0 }) }); });
      await pg.goto(base + '/bettors.html#kalshi/' + C); await pg.waitForSelector('.sec'); ok(/\+6\.4%return, 34 ended/.test((await text('.sec'))[0]) && /−3\.1%your odds vs theirs/.test((await text('.sec'))[0]) && /36 of 40 got a price/.test((await text('.sec'))[0]) && !(await pg.$('.split')) && await wide(), `8. if you'd copied them (${(await text('.sec'))[0]})`); await shot('8');
      await pg.click('[data-v="done"]'); ok((await pg.$$('.split')).length === 2 && (await pg.$$('.split .few')).length === 2 && !(await pg.$('.few .up, .few .dn')) && /77 bets within an hour/.test((await text('#proof'))[0]) && await wide(), '9. the record by sport and odds under Settled, gray under 30'); await shot('9'); await pg.unroute('**/api/bettors?book=*');
      await pg.route('**/api/bettors', async q => { const r = await q.fetch(), j = await r.json(); for (const b of Object.values(j.books)) { b.bets = 90; b.matched = 88; } for (const x of j.rows) if (x.id !== A) x.score = { bot: 50 }; await q.fulfill({ json: j }); });
      await pg.goto(base + '/bettors.html'); await pg.waitForSelector('tr.r'); const few = (await pg.$$('tr.r')).length; ok(/bots? (are|is) hidden/.test((await text('#say'))[0]), '10. bots are hidden, and it says how many'); await shot('10'); await pg.click('#bots');
      ok((await pg.$$('tr.r')).length > few && /Bot, /.test((await text('#list'))[0]) && await wide(), '10. one tap shows them, marked'); await pg.unroute('**/api/bettors');
      const now = Math.floor(Date.now() / 1000), c = (tk, x) => Object.assign({ tk, title: 'yes Los Angeles L,yes Dallas', legs: 2, misses: 0, n: 200, usd: 900, pays: 2000, price: 0.45, first: now - 999, last: now - 60, st: [now + 9000] }, x), row = t => [t, 200, 900, 2000, 90], both2 = [row('KXMVE-ELSE'), row('KXMVE-Q'), row('caoc-1'), row('KXMVE-PR')], L2 = [{ text: 'Lakers ML', lg: 'NBA' }, { text: 'Cowboys ML', lg: 'NFL' }];
      await pg.route('**/api/parlays', q => q.fulfill({ json: { started: now - 90000, through: now, games: {}, combos: { 'KXMVE-ELSE': c(LAL + ',' + DAL), 'KXMVE-Q': c(LAL + ',-' + DAL), 'caoc-1': c('aec-nba-lal-bos-2027-01-01,aec-nfl-dal-nyg-2027-01-03', { book: 'poly', L: L2 }), 'KXMVE-PR': c('KXNBAPTSPROT-27JAN01LALBOS-LALLDONCIC77-30,' + DAL, { title: 'yes Luka Dončić: 30+,yes Dallas' }) }, lists: { n24: both2, usd24: both2 }, bars: {}, total: {}, alerts: [], gaps: 0 } }));
      await pg.goto(base + '/parlays.html'); await pg.waitForSelector('.you'); ok(JSON.stringify(await text('.you')) === '["You have $100 at 1.88x","You have $30 at 2.33x with player protection","You have $40 at 2.25x","You have $100 at 1.88x on Kalshi","You have $30 at 2.33x on Kalshi with player protection"]' && await wide() && JSON.stringify((await text('.when')).filter(x => /^On /.test(x))) === '["On Kalshi","On Polymarket"]' && (await text('.prot')).join() === 'Protected', `5. the Parlays tab, the same legs on both books, and one with player protection (${await text('.you')})`); await shot('7');
      await pg.route('**/api/bettors/mine**', q => q.fulfill({ status: 502, json: {} })); await pg.goto(base + '/bettors.html'); await pg.click('[data-m="bets"]'); await pg.waitForSelector('tr.nums[data-w*="KXMVE-1"]'); if (!(await pg.$('[data-copy*="KXMVE-1"]'))) await pg.click('tr.nums[data-w*="KXMVE-1"]'); await pg.click('[data-copy*="KXMVE-1"]');
      ok(/could not be read/.test((await text('.cp'))[0]), '5. a read that failed says so in Copy bet, never nothing held');
      ok(!errs.length, `3. no page error (${errs})`);
      await br.close();
    }
    console.log('ALL BETTOR VIEWS CHECKS PASS');
  } finally { srv.kill('SIGKILL'); }
})().catch(e => { console.log(e.message); process.exit(1); });
