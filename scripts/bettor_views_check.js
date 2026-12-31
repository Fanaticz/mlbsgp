#!/usr/bin/env node
// Following sharp bettors (Max, 12-31): bettorViews.js, server.js /api/bettors?view=open and /follow, public/bettors.html's Big bets, Same legs, star and score; the phone
// alert's address (public/index.html ?bettor=). Off files bettor_fv_check.py makes (MAKE=dir), the legs' fairs a stand-in's. No network, no real key.
//   4. Copy bet: a price first, then one buy at it, off the recorder's legs, never the page's.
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
  let bad = ''; try { V.follow('kalshi', '../x', true); } catch (e) { bad = e.message; } ok(bad, '1. a made-up ID is not followed');

  execFileSync(PY, [path.join(__dirname, 'bettor_fv_check.py')], { env: Object.assign({}, process.env, { MAKE: dir }), stdio: ['ignore', 'ignore', 'inherit'] });
  const fairs = { at: T, ready: true, novig: true, why: {}, errors: [], legs: { 'KXNBAGAME-27JAN01LALBOS-LAL': { p: 0.7, sport: 'nba', game: 'nba|27JAN01LALBOS' }, 'KXNFLGAME-27JAN03DALNYG-DAL': { p: 0.65, sport: 'nfl', game: 'nfl|27JAN03DALNYG' }, '-KXNBAGAME-27JAN01LALBOS-LAL': { p: 0.3, sport: 'nba', game: 'nba|27JAN01LALBOS' }, 'aec-nba-lal-bos-2027-01-01': { p: 0.7, sport: 'nba', game: 'nba|x' } } };
  const stub = path.join(dir, 'py'); fs.writeFileSync(path.join(dir, 'fairs.json'), JSON.stringify(fairs) + '\n');
  fs.writeFileSync(stub, `#!/bin/sh\ncase "$1" in *bettor_fv.py) exec ${PY} "$@";; *combo_fv.py) cat ${dir}/fairs.json; exit 0;; *copy_bet.py) echo "$2 $(cat)" >> ${dir}/copy.log; if [ "$2" = --buy ]; then echo '{"bet":{"ticker":"KXMVE-1","stake":100,"cost":100,"x":2.4,"side":"yes"}}'; else echo '{"x":2.4,"fv":0.455,"ev":0.092,"qk":164,"makers":2,"asked":100}'; fi; exit 0;; *combo_ids.py) case "$2" in --stream) exit 0;; esac; exec ${PY} "$@";; esac\nexit 0\n`, { mode: 0o755 });
  const port = require('./_port')(), base = `http://127.0.0.1:${port}`, SCAN = 'scan-pass-1234', OWNER = 'owner-pass-1234', both = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' };
  const env = { PATH: process.env.PATH, HOME: dir, PORT: String(port), PYTHON: stub, NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: dir, INJURY_REPORT: '0', LEG_REFRESH: '0', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_LIVE: '0', COMBO_IDS_HOURS: '1', BETTOR_FV_FIRST_MS: '300' };
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base); break; } catch (_) { await sleep(200); } }
    const get = async (q, h) => { const r = await fetch(base + '/api/bettors' + q, { headers: h || both }); return { s: r.status, j: await r.json().catch(() => null) }; };
    let v; for (let i = 0; i < 60; i++) { v = await get('?view=open'); if (v.j && v.j.fvAt) break; await sleep(300); }
    ok([401, 403, 423].includes((await get('?view=open', { 'X-Scan-Key': SCAN })).s), '2. behind both passcodes');
    ok(v.j.bets.length === 4 && v.j.bets.find(b => b.t === 'KXMVE-1').fv.toFixed(3) === '0.455', `2. four big bets, two games' legs multiplied (${v.j.bets.map(b => b.t + ' ' + b.fv)})`);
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
      const br = await chromium.launch(), pg = await (await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage(), errs = []; pg.setDefaultTimeout(8000);
      pg.on('pageerror', e => { errs.push(e.message); console.log('page error: ' + e.message); });
      await pg.addInitScript(([k, kk]) => { localStorage.setItem('nbaScanKey', k); localStorage.setItem('nbaScanKalshiKey', kk); }, [SCAN, OWNER]);
      const text = q => pg.$$eval(q, x => x.map(e => e.textContent.trim())), wide = () => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), shot = n => process.env.SHOT ? pg.screenshot({ path: process.env.SHOT + n + '.png' }) : null;
      await pg.goto(base + '/bettors.html'); await pg.waitForSelector('tr.r'); ok(await wide(), '3. the list fits a phone'); await shot('1');
      await pg.click('[data-m="bets"]'); await pg.waitForSelector('tr.nums');
      ok((await text('tr.nums')).length === 4 && /%/.test((await text('tr.nums td:nth-child(5)'))[0]) && await wide(), `3. Big bets, the best EV first (${await text('tr.nums td:nth-child(5)')})`);
      await pg.click('tr.nums'); await pg.waitForSelector('td.more'); ok(/Good only at/.test((await text('td.more'))[0]), '3. a tap says how far down it is good'); await shot('2');
      await pg.click('td.more [data-copy]'); await pg.click('[data-cp="price"]'); await pg.waitForSelector('.cp .err'); ok(/Polymarket key/.test((await text('.cp .err'))[0]), '4. no key for the book: it says so');
      await pg.click('tr.nums[data-w*="KXMVE-1"]'); await pg.click('[data-copy*="KXMVE-1"]'); await pg.fill('#cpS', '100'); await pg.click('[data-cp="price"]'); await pg.waitForSelector('[data-cp="bet"]'); await shot('5');
      ok(/Bet \$100 at 2\.40x/.test((await text('.go'))[0]) && calls().length === 3 && await wide(), '4. the page: a price, then a button that says the stake and the odds');
      await pg.type('#cpS', '0'); ok(!(await pg.$('[data-cp="bet"]')), '4. a stake changed takes the price away'); await pg.fill('#cpS', '100'); await pg.click('[data-cp="price"]'); await pg.click('[data-cp="bet"]');
      await pg.waitForFunction(() => /Bought: \$100 at 2\.40x/.test((document.querySelector('.cp') || {}).textContent || '')); ok(calls().length === 5, '4. bought once, and it says so'); await shot('6');
      await pg.click('[data-m="legs"]'); await pg.click('tr.nums'); ok(/^3/.test((await text('tr.nums'))[0]) && await wide(), '3. Same legs, the most bettors first'); await shot('3');
      await pg.click(`td.more [data-id="kalshi/${A}"]`); await pg.waitForSelector('#proof'); ok(/Too early/.test((await text('#proof'))[0]) && /edge when they bet, 1 parlay/.test((await text('.tot'))[1]) && await wide(), `3. a bettor's page, too early to say (${await text('#proof')})`);
      await pg.click('[data-star]'); await pg.waitForSelector('.star.on'); await shot('4'); await pg.goBack(); await pg.waitForSelector('tr.nums');
      await pg.click('[data-m="bets"]'); await pg.click('#mine'); ok((await text('tr.nums')).length === 1, '3. Following leaves who is starred');
      await pg.click('[data-m="all"]'); await pg.waitForSelector('tr.r'); ok((await text('tr.r')).length === 1 && /★/.test((await text('tr.r'))[0]), '3. on the list of bettors too');
      await pg.goto(base + `/?sport=parlays&bettor=kalshi%2F${A}`); await pg.waitForTimeout(500); ok((await pg.getAttribute('#parlaysFrame', 'src')) === `bettors.html#kalshi/${A}`, '3. a phone alert opens the bettor');
      ok(!errs.length, `3. no page error (${errs})`);
      await br.close();
    }
    console.log('ALL BETTOR VIEWS CHECKS PASS');
  } finally { srv.kill('SIGKILL'); }
})().catch(e => { console.log(e.message); process.exit(1); });
