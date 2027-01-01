#!/usr/bin/env node
// Following sharp bettors (Max, 12-31): bettorViews.js, server.js /api/bettors?view=open and /follow, public/bettors.html's Big bets, Same legs, star and score; the phone
// alert's address (public/index.html ?bettor=). Off files bettor_fv_check.py makes (MAKE=dir), the legs' fairs a stand-in's. No network, no real key.
//   4. Copy bet: a price first, then one buy at it, off the recorder's legs, never the page's.
//   5. "You have $100 at 1.88x" (public/utils/mybets.js, /api/bettors/mine): off the account's positions, the same ticker or the same legs and sides alone, on every list, in Copy bet and on the Parlays tab.
//   13. The live FV (liveFair.js) in the list, its words and Copy bet, off a stand-in for Kalshi's markets.
//   8. If you'd copied them. 9. The record by sport and odds. 10. Hide bots.
//   11. The tabs it shares with the Parlays page (utils/ptabs.js): Big bets and Same legs are tabs at the bottom, bettors.html?m=bets opens Big bets, the words are behind "?".
//   1. A followed bettor's new bet is told once, a small, old or started one never. 2. The lists, their sums and a leg's other side. 3. The page at phone size.
// SHOT=/tmp/x saves pictures. Expected final line: "ALL BETTOR VIEWS CHECKS PASS"
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bviews-')), PY = process.env.PYTHON || 'python3', A = 'a'.repeat(16), B = 'b'.repeat(16), C = 'c'.repeat(16);
const ok = (c, m) => { if (!c) { console.log('FAIL ' + m); process.exitCode = 1; throw new Error(m); } console.log('ok   ' + m); }, sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const T = Math.floor(Date.now() / 1000), told = [], asked = []; let SALES = [];
  const bet = (id, ts, paid, k) => ({ id, me: false, ts, k: k || paid * 2, paid, strong: 1 });
  const parlay = (t, start, bets) => ({ book: 'kalshi', t, misses: 0, start, bets, legs: [{ tk: 'KXNBAGAME-1-LAL', title: 'Lakers', no: false, start }] });
  const list = [parlay('NEW', T + 3600, [bet(A, T - 60, 300), bet(B, T - 60, 5000)]), parlay('SMALL', T + 3600, [bet(A, T - 60, 100)]), parlay('OLD', T + 3600, [bet(A, T - 3600, 900)]), parlay('ON', T - 5, [bet(A, T - 60, 900)])];
  const V = require('../bettorViews.js').create({ file: path.join(dir, 'f.json'), log: () => {}, ask: async (s, a) => s === 'combo_fv.py' ? { ready: true, legs: { x: 1 }, why: {} } : a[0] === '--open' ? { at: T, big_bet: 1000, parlays: JSON.parse(JSON.stringify(list)), poly: {} } : a[0] === '--sales' ? (asked.push(Number(a[1])), JSON.parse(JSON.stringify(SALES))) : {}, held: async () => ['-KXNFLGAME-1-DAL,KXNBAGAME-1-LAL'], score: async (legs, ts) => { if (legs.length === 3) return ['DAL 7, LAL 10, Q2 4:11']; if (legs[0].tk === 'KXNFLGAME-1-DAL') throw new Error('ESPN is down'); return []; },
    fair: () => ({ p: 0.55 }), rOf: () => () => null, legText: () => ({ text: 'Lakers ML', lg: 'NBA' }), last: () => null, tell: async (k, m) => { told.push([k, m]); } });
  await V.tick(); ok(!told.length, '1. nobody followed, nothing told');
  V.follow('kalshi', A, true); V.S.open = []; const F = JSON.parse(fs.readFileSync(path.join(dir, 'f.json'))); ok(F['kalshi/' + A] > 0, '1. a follow is kept in its file');
  await V.tick(); ok(!told.length, '1. a bet from before the follow is not told');
  for (const c of list) for (const b of c.bets) if (b.ts === T - 60) b.ts = Math.floor(Date.now() / 1000) + 2;
  await V.tick();
  ok(told.length === 1 && told[0][0] === `bettor|kalshi/${A}|NEW` && /^#aaaaaa bet \$300 at 2\.00x$/.test(told[0][1].title) && /EV \+10\.0%/.test(told[0][1].body) && told[0][1].topic.length <= 32, `1. a new one is told, the small, the old and the one started are not (${JSON.stringify(told[0])})`);
  let bad = ''; try { V.follow('kalshi', '../x', true); } catch (e) { bad = e.message; } ok(bad, '1. a made-up ID is not followed');
  // anybody's bet of $10,000 or more is told, after the followed ones; and a cash-out by someone followed, of such a bet, or of a parlay our own account holds
  const soon = Math.floor(Date.now() / 1000) + 2; told.length = 0;
  list.push(parlay('WHALE', T + 3600, [bet(C, soon, 12000), bet(B, soon, 9999)]), parlay('NEW2', T + 3600, [bet(A, soon, 400)]), parlay('LIVE', T - 5, [bet(C, soon, 50000)]));
  await V.tick(); const t2 = told.filter(x => !/\|NEW$/.test(x[0]));   // (the first one's again: the phones take a key once, this stand-in every time)
  ok(t2.map(x => x[0]).join() === `bettor|kalshi/${A}|NEW2,big|kalshi/${C}|WHALE` && told.findIndex(x => /^big/.test(x[0])) === told.length - 1 && /^#cccccc bet \$12,000 at 2\.00x$/.test(t2[1][1].title) && V.view(true).alertAt === 10000, `1. a $12,000 bet from anybody is told, after a followed one's; $9,999 and one with a game on are not (${t2.map(x => x[0])})`);
  const sleg = (tk, no, start, settle) => ({ tk, no: !!no, title: 'x', start, settle }), sale = (id, t, paid, legs, more) => Object.assign({ book: 'kalshi', id, me: false, t, ts: soon, sold: 1000, back: 800, k: 1000, paid, left: 0, misses: 0, legs }, more);
  const two = [sleg('KXNBAGAME-1-LAL', false, T - 600, 1), sleg('KXNFLGAME-1-DAL', true, T - 60, null)];
  SALES = [sale(A, 'S1', 500, two.concat(sleg('KXNHLGAME-1-X', false, T + 600, null))), sale(B, 'S2', 500, [sleg('KXNBAGAME-9-X', false, T + 600, null)]), sale(B, 'S3', 500, [two[1], two[0]], { sold: 250, back: 100, left: 750 }), sale(C, 'S4', 12000, two, { k: 24000, sold: 24000, back: 3000 }), sale(C, 'S5', 50000, two, { me: true }), sale(B, 'S6', 500, two, { legs: [sleg('KXNBAGAME-1-LAL', false, T - 600, 0)] })];
  told.length = 0; await V.tick(); const outs = told.filter(x => /^out\|/.test(x[0]));
  ok(outs.map(x => x[0]).join() === `out|kalshi/${A}|S1|${soon},out|kalshi/${B}|S3|${soon},out|kalshi/${C}|S4|${soon}` && asked.length && asked[asked.length - 1] <= soon && asked[asked.length - 1] > T - 400, `1. a cash-out is told for someone followed, a parlay we hold and a $10,000 bet; not a small stranger's, and not ours (${outs.map(x => x[0])})`);
  ok(outs[0][1].title === '#aaaaaa cashed out $800' && /^All of \$500 at 2\.00x\. Paid 50¢ a contract, sold at 80¢: \+60%\.\nDAL 7, LAL 10, Q2 4:11\nLakers ML won · Lakers ML started · Lakers ML not started$/.test(outs[0][1].body), `1. what it cost and went for, and where each leg stood (${JSON.stringify(outs[0][1])})`);
  ok(outs[1][1].title === '#bbbbbb cashed out $100 of a parlay we hold' && /^25% of \$500/.test(outs[1][1].body) && /sold at 40¢: -20%/.test(outs[1][1].body) && /sold at 13¢: -75%/.test(outs[2][1].body) && outs.every(x => x[1].topic.length <= 32), `1. a part sold, the same legs in another order (told with no score when ESPN fails), and one sold at a loss (${outs[1][1].body}; ${outs[2][1].body})`);
  const V0 = require('../bettorViews.js').create({ bigAlert: 0, log: () => {}, ask: async (s_, a) => s_ === 'combo_fv.py' ? { ready: true, legs: { x: 1 }, why: {} } : a[0] === '--open' ? { at: T, big_bet: 1000, parlays: JSON.parse(JSON.stringify(list)), poly: {} } : a[0] === '--sales' ? JSON.parse(JSON.stringify(SALES)) : {},
    fair: () => ({ p: 0.55 }), rOf: () => () => null, legText: () => ({ text: 'Lakers ML', lg: 'NBA' }), last: () => null, tell: async (k, m) => { told.push([k, m]); } });
  told.length = 0; await V0.tick(); ok(!told.length && V0.view(true).alertAt === 0, '1. BETTOR_BIG_ALERT=0 and nobody followed: nothing told');
  // 1b. the score of a leg's game at a past minute (gameScore.js), off a stand-in for ESPN
  {
    const GS = require('../gameScore.js'), t0 = Date.parse('2026-12-31T20:00:00Z') / 1000, iso = t => new Date(t * 1000).toISOString(), urls = [];
    const ev = (id, away, home) => ({ id, competitions: [{ competitors: [{ homeAway: 'home', team: { abbreviation: home } }, { homeAway: 'away', team: { abbreviation: away } }] }] });
    const play = (t, a, h, n, c) => ({ wallclock: iso(t), awayScore: a, homeScore: h, period: { number: n }, clock: { displayValue: c } });
    let over = false, down = false;
    const S = GS.make({ get: async u => {
      urls.push(u); if (down) throw new Error('ESPN answered 503');
      if (/scoreboard/.test(u)) return /nfl/.test(u) ? { events: [ev('1', 'BAL', 'CIN'), ev('2', 'KC', 'DEN')] } : /nba/.test(u) ? { events: [ev('3', 'GS', 'NO'), ev('4', 'NY', 'NO')] } : { events: [] };
      if (/event=1$/.test(u)) return { header: { competitions: [{ status: { type: { completed: over } } }] }, drives: { previous: [{ plays: [play(t0 + 60, 0, 0, 1, '15:00'), play(t0 + 600, 0, 7, 1, '4:11')] }], current: { plays: [play(t0 + 1200, 3, 7, 2, '9:30')] } } };
      if (/event=3$/.test(u)) return { plays: [play(t0 + 100, 2, 0, 1, '11:40'), play(t0 + 50, 0, 0, 1, '12:00')] };
      return {};
    } });
    ok(JSON.stringify(GS.gameOf('-KXNFLGAME-26DEC31BALCIN-BAL')) === '{"lg":"nfl","ymd":"20261231","teams":"BALCIN"}' && GS.gameOf('KXNBA3PT-26DEC31DENMIN-DENJMURRAY27-3').teams === 'DENMIN' && !GS.gameOf('KXMVE-1') && !GS.gameOf('aec-nba-lal-nop') && !GS.gameOf(''), '1b. a Kalshi ticker names its league, day and teams; another names none');
    ok(GS.pair('GSWNOP', 'GS', 'NO') && GS.pair('BALCIN', 'CIN', 'BAL') && !GS.pair('BALCIN', 'BAL', 'DEN') && !GS.pair('CONNBUT', 'CONN', 'BTLR'), '1b. the two teams by abbreviation, one beginning with the other; not a half fit');
    const nfl = [{ tk: '-KXNFLGAME-26DEC31BALCIN-BAL' }, { tk: 'KXNFLTOTAL-26DEC31BALCIN-44' }];
    ok(JSON.stringify(await S.at(nfl, t0 + 700)) === '["BAL 0, CIN 7, Q1 4:11"]' && JSON.stringify(await S.at(nfl, t0 + 5000)) === '["BAL 3, CIN 7, Q2 9:30"]', `1b. the last play at or before the minute, one line a game (${await S.at(nfl, t0 + 700)})`);
    ok(!(await S.at(nfl, t0)).length, '1b. not started by then: no line');
    ok(JSON.stringify(await S.at([{ tk: 'KXNBAGAME-26DEC31GSWNOP-GSW' }], t0 + 75)) === '["GS 0, NO 0, Q1 12:00"]', '1b. plays out of order are put in order');
    ok(!(await S.at([{ tk: 'KXNBAGAME-26DEC31NYKNOP-NYK' }, { tk: 'KXNHLGAME-26DEC31PITOTT-PIT' }, { tk: 'KXMVE-9' }], t0 + 700)).length, '1b. a game with no plays, one not on the scoreboard and a leg that names none: no line');
    ok(!(await S.at([{ tk: 'KXNBAGAME-26DEC31NONO-NO' }], t0 + 700)).length, '1b. two games fit: no guess');
    const n = urls.length; await S.at(nfl, t0 + 700); ok(urls.length === n, '1b. asked again within the half minute: ESPN is not');
    over = true; const S2 = GS.make({ get: async u => /scoreboard/.test(u) ? { events: [ev('1', 'BAL', 'CIN')] } : { header: { competitions: [{ status: { type: { completed: true } } }] }, plays: [play(t0 + 60, 0, 0, 1, '15:00'), play(t0 + 9000, 10, 17, 4, '0:00')] } });
    ok(JSON.stringify(await S2.at(nfl, t0 + 9999)) === '["BAL 10, CIN 17, final"]' && JSON.stringify(await S2.at(nfl, t0 + 100)) === '["BAL 0, CIN 0, Q1 15:00"]', '1b. over by then: final; earlier in a game now over: the score then');
    down = true; const S3 = GS.make({ get: async () => { throw new Error('ESPN answered 503'); } }); ok(!(await S3.at(nfl, t0 + 700)).length, '1b. ESPN down: no line, no throw');
  }
  SALES = [];

  execFileSync(PY, [path.join(__dirname, 'bettor_fv_check.py')], { env: Object.assign({}, process.env, { MAKE: dir }), stdio: ['ignore', 'ignore', 'inherit'] });
  const fairs = { at: T, ready: true, novig: true, why: {}, errors: [], legs: { 'KXNBAGAME-27JAN01LALBOS-LAL': { p: 0.7, sport: 'nba', game: 'nba|27JAN01LALBOS' }, 'KXNFLGAME-27JAN03DALNYG-DAL': { p: 0.65, sport: 'nfl', game: 'nfl|27JAN03DALNYG' }, '-KXNBAGAME-27JAN01LALBOS-LAL': { p: 0.3, sport: 'nba', game: 'nba|27JAN01LALBOS' }, 'aec-nba-lal-bos-2027-01-01': { p: 0.7, sport: 'nba', game: 'nba|x' } } };
  const stub = path.join(dir, 'py'); fs.writeFileSync(path.join(dir, 'fairs.json'), JSON.stringify(fairs) + '\n');
  fs.writeFileSync(stub, `#!/bin/sh\ncase "$1" in *bettor_fv.py) exec ${PY} "$@";; *scan_kalshi.py) if [ "$2" = --positions ]; then cat ${dir}/held.json; fi; exit 0;; *combo_fv.py) cat ${dir}/fairs.json; exit 0;; *copy_bet.py) echo "$2 $(cat)" >> ${dir}/copy.log; if [ "$2" = --buy ]; then echo '{"bet":{"ticker":"KXMVE-1","stake":100,"cost":100,"x":2.4,"side":"yes"}}'; elif tail -1 ${dir}/copy.log | grep -q '"live":true'; then echo '{"x":2.4,"makers":2,"asked":100,"live":true}'; else echo '{"x":2.4,"fv":0.455,"ev":0.092,"qk":164,"makers":2,"asked":100}'; fi; exit 0;; *combo_ids.py) case "$2" in --stream) exit 0;; esac; exec ${PY} "$@";; esac\nexit 0\n`, { mode: 0o755 });
  const LAL = 'KXNBAGAME-27JAN01LALBOS-LAL', DAL = 'KXNFLGAME-27JAN03DALNYG-DAL', leg = (id, side, prot) => Object.assign({ id, side: side || 'yes' }, prot ? { prot } : {});
  const hold = l => fs.writeFileSync(path.join(dir, 'held.json'), JSON.stringify(l) + '\n');   // the account's own positions: the same legs under another ticker, a leg alone, the other side, one sold short, a protected one
  hold([{ ticker: 'KXMVE-ELSE', contracts: 188, cost: 98, fees: 2, title: 'yes Dallas,yes Los Angeles L', legs: [leg(DAL), leg(LAL)] }, { ticker: 'KXMVE-Z', contracts: 150, cost: 50, fees: 0, legs: [leg(LAL), leg('KXNHLGAME-1-X')] },
    { ticker: 'KXMVE-N', contracts: 90, cost: 40, fees: 0, legs: [leg(DAL, 'no'), leg(LAL)] }, { ticker: 'KXMVE-S', contracts: -90, cost: 40, fees: 0, legs: [leg(DAL), leg(LAL)] }, { ticker: 'KXMVE-P', contracts: 70, cost: 30, fees: 0, title: 'yes Dallas,yes Los Angeles L', legs: [leg(DAL), leg(LAL, 'yes', true)] }]);
  const port = require('./_port')(), base = `http://127.0.0.1:${port}`, SCAN = 'scan-pass-1234', OWNER = 'owner-pass-1234', both = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' };
  const env = { PATH: process.env.PATH, HOME: dir, PORT: String(port), PYTHON: stub, NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: dir, INJURY_REPORT: '0', LEG_REFRESH: '0', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_LIVE: '0', COMBO_IDS_HOURS: '1', BETTOR_FV_FIRST_MS: '300', PAPER_READ_KEY: 'read-key-1234567890' };
  let wideLive = false;
  const kal = require('http').createServer((q, r) => {
    const tk = (new URL(q.url, 'http://x').searchParams.get('tickers') || '').split(',').filter(Boolean);
    r.end(JSON.stringify({ markets: tk.map(ticker => ({ ticker, status: 'active', result: '', yes_bid_dollars: wideLive ? '0.40' : '0.69', yes_ask_dollars: '0.71' })) }));
  });
  await new Promise(up => kal.listen(0, '127.0.0.1', up)); kal.unref(); env.KALSHI_HOST = 'http://127.0.0.1:' + kal.address().port;
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base); break; } catch (_) { await sleep(200); } }
    const get = async (q, h) => { const r = await fetch(base + '/api/bettors' + q, { headers: h || both }); return { s: r.status, j: await r.json().catch(() => null) }; };
    let v; for (let i = 0; i < 60; i++) { v = await get('?view=open'); if (v.j && v.j.fvAt) break; await sleep(300); }
    ok([401, 403, 423].includes((await get('?view=open', { 'X-Scan-Key': SCAN })).s), '2. behind both passcodes');
    const on = v.j.bets.find(b => b.t === 'KXMVE-3'), off = v.j.bets.find(b => b.t === 'KXMVE-1');
    ok(on.live && on.fv === null && /has started/.test(on.why) && on.L.some(x => x.start < T) && !off.live && !v.j.legs.some(g => g.text === 'Nuggets ML'), `2. one with a game on is listed, with no FV, and is in no Same legs (${JSON.stringify(on.L)})`);
    ok(v.j.bets.length === 5 && off.fv.toFixed(3) === '0.455', `2. five big bets, two games' legs multiplied (${v.j.bets.map(b => b.t + ' ' + b.fv)})`);
    const rk = { 'x-paper-key': 'read-key-1234567890', 'Content-Type': 'application/json' }, say = async (p, h) => (await fetch(base + '/api/bettors' + p, { method: 'POST', headers: h, body: JSON.stringify({ book: 'kalshi', id: A, t: 'KXMVE-1', stake: 100, on: true }) })).status;
    ok((await get('', rk)).s === 200 && (await get('?view=open', rk)).j.bets.length === 5 && (await get('?book=kalshi&id=' + A, rk)).s === 200 && (await get('/mine', rk)).j.bets.length && [401, 403].includes((await get('', { 'x-paper-key': 'read-key-1234567891' })).s) && [401, 403].includes((await get('/mine', { 'x-paper-key': 'x' })).s), '7. the read key opens the page\'s reads, a wrong one does not');
    ok([401, 403].includes(await say('/follow', rk)) && [401, 403].includes(await say('/copy', rk)), '7. it neither follows nor asks a price nor bets');
    const lal = v.j.legs.find(g => g.text === 'Lakers ML'); ok(lal && lal.n === 3 && lal.against === 1 && lal.p === 0.7, `2. the Lakers, on both books, and one against (${JSON.stringify(v.j.legs.map(g => [g.text, g.n, g.against]))})`);
    const po = async body => { const r = await fetch(base + '/api/bettors/follow', { method: 'POST', headers: both, body: JSON.stringify(body) }); return r.status; };
    ok(await po({ book: 'kalshi', id: 'nope', on: true }) === 400, '2. a made-up ID is turned away');
    const cp = async body => { const r = await fetch(base + '/api/bettors/copy', { method: 'POST', headers: both, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
    const calls = () => fs.existsSync(path.join(dir, 'copy.log')) ? fs.readFileSync(path.join(dir, 'copy.log'), 'utf8').trim().split('\n') : [], one = { book: 'kalshi', t: 'KXMVE-1', stake: 100 }, tk = n => 'ticket-000000-' + n;
    ok((await cp(Object.assign({ x: 2.4, buy: true, ticket: tk(1) }, one))).s === 409 && !calls().length, '4. no buy before a price is shown');
    ok((await cp({ book: 'kalshi', t: 'KXMVE-NONE', stake: 100 })).s === 409 && (await cp(Object.assign({}, one, { stake: 0 }))).s === 400 && !calls().length, '4. one not listed, or no stake, is not asked for');
    const pr = await cp(Object.assign({ legs: [{ tk: 'EVIL', no: false }] }, one)); ok(pr.s === 200 && pr.j.x === 2.4 && calls().length === 1 && /^--price/.test(calls()[0]) && /KXNFLGAME/.test(calls()[0]) && !/EVIL/.test(calls()[0]), "4. a price, off the recorder's own legs");
    ok((await cp(Object.assign({}, one, { x: 2.6, buy: true, ticket: tk(2) }))).s === 409 && (await cp(Object.assign({}, one, { stake: 900, x: 2.4, buy: true, ticket: tk(3) }))).s === 409 && (await cp(Object.assign({}, one, { x: 2.4, buy: true }))).s === 400 && calls().length === 1, '4. not at another price, for another stake, or with no ticket');
    const by = await Promise.all([4, 4].map(n => cp(Object.assign({}, one, { x: 2.4, buy: true, ticket: tk(n) })))), sent = JSON.parse(calls()[1].replace('--buy ', ''));
    ok(by.every(b => b.s === 200 && b.j.bet) && calls().length === 2 && sent.min_ev === 0 && Math.abs(sent.min_x - 2.4 * 0.97) < 1e-9, '4. the same press twice is one buy, at the price less 3%, never under our FV');
    ok((await cp(Object.assign({}, one, { x: 2.4, buy: true, ticket: tk(5) }))).s === 409 && calls().length === 2, '4. a price is good for one buy');
    // 12. a parlay with a game on (Max, 1-1: "I can take live bets"; "Make live links work"): its price says so and is good for ten seconds, with no FV
    const liv = { book: 'kalshi', t: 'KXMVE-3', stake: 100 }, lp = await cp(liv); ok(lp.s === 200 && lp.j.live && lp.j.good === 10000 && lp.j.fv === null && lp.j.ev === null && Array.isArray(lp.j.score) && /"live":true/.test(calls()[2]) && /"t":"KXMVE-3"/.test(calls()[2]), `12. a live price (${JSON.stringify(lp.j)})`);
    const lb = await cp(Object.assign({}, liv, { x: 2.4, buy: true, ticket: tk(6) })), ls = JSON.parse(calls()[3].replace('--buy ', '')); ok(lb.s === 200 && lb.j.bet && ls.live === true && ls.min_ev === -1, '12. bought at the second press');
    await cp(liv); await sleep(10200); const late = await cp(Object.assign({}, liv, { x: 2.4, buy: true, ticket: tk(7) })); ok(late.s === 409 && /too old/.test(late.j.error) && calls().length === 5, `12. ten seconds on it is too old (${late.j.error})`);
    const keep2 = () => fs.writeFileSync(path.join(dir, 'copy.log'), calls().slice(0, 2).join('\n') + '\n'); keep2();   // (the counts below are of the other one's)
    let chromium = null; try { ({ chromium } = require('playwright')); } catch (_) {}
    if (!chromium) console.log('(no Playwright here: the page is not drawn)');
    else {
      const br = await chromium.launch(), pg = await (await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] })).newPage(), errs = []; pg.setDefaultTimeout(8000);
      pg.on('pageerror', e => { errs.push(e.message); console.log('page error: ' + e.message); });
      await pg.addInitScript(([k, kk]) => { localStorage.setItem('nbaScanKey', k); localStorage.setItem('nbaScanKalshiKey', kk); }, [SCAN, OWNER]);
      const text = q => pg.$$eval(q, x => x.map(e => e.textContent.trim())), wide = () => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), seen = q => pg.$eval(q, e => !!(e.offsetWidth || e.offsetHeight) && getComputedStyle(e).visibility !== 'hidden'), tabOn = () => pg.$$eval('#ptabs .on', x => x.map(e => e.dataset.tab).join()), shot = n => process.env.SHOT ? pg.screenshot({ path: process.env.SHOT + n + '.png' }) : null;
      await pg.goto(base + '/bettors.html'); await pg.waitForSelector('tr.r'); ok(await wide(), '3. the list fits a phone'); await shot('1');
      await pg.click('#ptabs [data-tab="bets"]'); await pg.waitForSelector('tr.nums');
      ok(await tabOn() === 'bets' && (await text('#sub'))[0] === '$1,000+, newest first' && !(await seen('#say')) && !(await seen('#note')) && (await text('#bar button')).length && (await pg.$$eval('#bar > *', x => x.filter(e => e.offsetWidth).map(e => e.id).join())) === 'mine,live,atleast', `11. the Big bets tab: marked, one line in the header, its own filters, no paragraph (${await text('#sub')})`);
      ok(await pg.evaluate(() => { const t = document.getElementById('ptabs').getBoundingClientRect(), b = document.getElementById('bar').getBoundingClientRect(), h = document.querySelector('#list th').getBoundingClientRect(); return Math.round(t.bottom) === innerHeight && t.left === 0 && Math.round(t.width) === innerWidth && h.top >= b.bottom - 1 && h.top - b.bottom <= 8; }), '11. the tabs along the bottom of a phone, the table right under the toolbar');
      await pg.evaluate(() => scrollTo(0, 400)); await pg.waitForTimeout(100); ok(await pg.evaluate(() => scrollY < 50 || Math.abs(document.querySelector('#list th').getBoundingClientRect().top - document.getElementById('bar').getBoundingClientRect().bottom) <= 1), '11. scrolled, the table\'s header stays right under the toolbar'); await pg.evaluate(() => scrollTo(0, 0));
      await pg.click('#help'); ok(await seen('#say') && /the newest first/.test((await text('#say'))[0]) && await wide(), '11. "?" shows the words'); await shot('bighelp'); await pg.click('#help'); ok(!(await seen('#say')), '11. and hides them');
      ok((await text('tr.nums')).length === 5 && (await text('tr.lg .live')).join() === 'LIVE' && await wide(), '12. a live one is listed, its game marked'); await shot('live');
      await pg.click('tr.nums[data-w*="KXMVE-3"]'); ok((await pg.$$('td.more a[href*="KXMVE-3"]')).length === 1, '12. Open on Kalshi is there');
      await pg.waitForFunction(() => /live, \d+s/.test((document.querySelector('[data-lf]') || {}).textContent || ''));
      ok(/^2\.0\dxlive, \d+s$/.test((await text('[data-lf]'))[0]) && /Live FV 2\.0\dx: Kalshi's price on each leg \d+s ago, multiplied\. .*so there is no EV%/.test((await text('td.more'))[0]) && await wide(), `13. a live FV with its age (${await text('[data-lf]')}; ${await text('[data-lfw]')})`); await shot('live3');
      await pg.click('td.more [data-copy]'); ok(/LIVE A game in this parlay has started\./.test((await text('.cp .lv'))[0]), '12. Copy bet says it is live before a price');
      await pg.click('#cpS'); await pg.waitForTimeout(1500); ok(await pg.evaluate(() => document.activeElement.id === 'cpS'), '13. its age ticks on, and the stake box keeps the cursor');
      await pg.click('[data-cp="price"]'); await pg.waitForSelector('[data-cp="bet"]'); ok(/Bet \$100 live at 2\.40x/.test((await text('.go'))[0]) && /good for 10 seconds/.test((await text('.cp .lv'))[0]) && await wide(), `12. and on the button (${await text('.cp')})`);
      ok(/live FV\+1\d%EV%/.test((await text('.cp .q'))[0]) && /Live FV is Kalshi's own price on each leg/.test((await text('.cp'))[0]), `13. the live FV and EV% beside the price (${await text('.cp .q')})`); await shot('live2');
      await pg.waitForFunction(() => !document.querySelector('[data-cp="bet"]'), null, { timeout: 15000 }); ok(/too old to bet/.test((await text('.cp'))[0]), '12. the button goes after ten seconds');
      wideLive = true; await pg.waitForFunction(() => /too wide/.test((document.querySelector('[data-lfw]') || {}).textContent || ''), null, { timeout: 25000 }); ok((await text('[data-lf]'))[0] === '—', '13. a wide leg: a dash, and why');
      await pg.click('[data-cp="close"]'); await pg.click('tr.nums[data-w*="KXMVE-3"]'); keep2();
      await pg.click('#live'); await pg.reload(); await pg.waitForSelector('tr.nums'); ok((await pg.$eval('#live', e => e.getAttribute('aria-pressed'))) === 'true' && !(await pg.$('tr.lg .live')), '12. Hide live takes it off, and is remembered');
      ok((await text('tr.nums')).length === 4 && /%/.test((await text('tr.nums td:nth-child(5)'))[0]) && await wide(), `3. Big bets (${await text('tr.nums td:nth-child(5)')})`);
      const ago = await pg.$$eval('tr.nums td:nth-child(2)', x => x.map(e => e.textContent.trim())), mins = a => a === 'now' ? 0 : parseFloat(a) * (/h/.test(a) ? 60 : /d/.test(a) ? 1440 : 1);
      ok(ago.every((a, i) => !i || mins(ago[i - 1]) <= mins(a)) && /the newest first/.test((await text('#say'))[0]) && /told of each bet of \$10,000 or more, and when one of those, someone you follow, or a bettor in a parlay we hold cashes out/.test((await text('#say'))[0]), `3. the newest first, and what the phones are told (${ago})`);
      await pg.click('[data-b="10000"]'); ok(!(await text('tr.nums')).length && /No bets of \$10,000 or more with every game still to start\./.test((await text('.empty'))[0]) && /Parlays with \$10,000 or more/.test((await text('#say'))[0]), '3. $10k+: none of these four');
      await pg.reload(); await pg.waitForSelector('.empty'); ok((await pg.$eval('[data-b="10000"]', e => e.classList.contains('on'))), '3. the least bet is remembered'); await pg.click('[data-b="1000"]'); await pg.waitForSelector('tr.nums'); ok((await text('tr.nums')).length === 4 && await wide(), '3. $1k+: all four again'); await shot('big');
      await pg.waitForSelector('.you'); ok(JSON.stringify(await text('tr.lg .you')) === '["You have $100 at 1.88x","You have $30 at 2.33x with player protection"]', `5. Big bets: the parlay with the same legs and no other (${await text('tr.lg .you')})`);
      await pg.click('tr.nums'); await pg.waitForSelector('td.more'); ok(/Good only at/.test((await text('td.more'))[0]), '3. a tap says how far down it is good'); await shot('2');
      await pg.click('td.more [data-copy]'); await pg.click('[data-cp="price"]'); await pg.waitForSelector('.cp .err'); ok(!(await text('#list')).join().includes('Open Polymarket'), '6. no link that only opens Polymarket\'s front page'); await pg.click('[data-legs]'); await pg.waitForFunction(() => document.querySelector('[data-legs]').textContent === 'Copied'); ok(/^\S.* ML \((NBA|NFL)\)/.test(await pg.evaluate(() => navigator.clipboard.readText())), `6. Copy legs (${await pg.evaluate(() => navigator.clipboard.readText())})`); ok(/Polymarket key/.test((await text('.cp .err'))[0]), '4. no key for the book: it says so');
      await pg.click('tr.nums[data-w*="KXMVE-1"]'); await pg.click('[data-copy*="KXMVE-1"]'); await pg.fill('#cpS', '100'); await pg.click('[data-cp="price"]'); await pg.waitForSelector('[data-cp="bet"]'); await shot('5');
      ok(/You have \$100 at 1\.88x/.test((await text('.cp'))[0]) && /You have \$90 on 2 other parlays with a leg of this one/.test((await text('.cp'))[0]), '5. Copy bet says what is held already, and what else is on its legs');
      ok(/Bet \$100 at 2\.40x/.test((await text('.go'))[0]) && calls().length === 3 && await wide(), '4. the page: a price, then a button that says the stake and the odds');
      await pg.type('#cpS', '0'); ok(!(await pg.$('[data-cp="bet"]')), '4. a stake changed takes the price away'); await pg.fill('#cpS', '100'); await pg.click('[data-cp="price"]'); await pg.click('[data-cp="bet"]');
      await pg.waitForFunction(() => /Bought: \$100 at 2\.40x/.test((document.querySelector('.cp') || {}).textContent || '')); ok(calls().length === 5, '4. bought once, and it says so'); await shot('6');
      await pg.click('#ptabs [data-tab="legs"]'); await pg.waitForSelector('tr.lg'); ok(await tabOn() === 'legs' && !(await seen('#say')) && !(await seen('#note')) && (await pg.$$eval('#bar > *', x => x.filter(e => e.offsetWidth).map(e => e.id).join())) === 'mine' && (await text('#sub'))[0] === 'Legs two or more big bettors hold', `11. the Same legs tab (${await text('#sub')})`);
      await pg.click('tr.nums'); ok(/^3/.test((await text('tr.nums'))[0]) && await wide(), '3. Same legs, the most bettors first'); await shot('3'); ok(/You have \$220 on it, in 4 parlays/.test((await text('tr.lg .you'))[0]), `5. Same legs: what is on the leg (${await text('tr.lg .you')})`);
      await pg.click(`td.more [data-id="kalshi/${A}"]`); await pg.waitForSelector('#proof'); ok((await text('.bet .you')).length >= 1, '5. on a bettor\'s page'); ok(await tabOn() === '' && !(await seen('#say')) && (await pg.$$eval('#bar > *', x => x.filter(e => e.offsetWidth).map(e => e.id).join())) === 'tabs', '11. one bettor\'s page: no tab marked, Pending and Settled its only filter'); ok(!/Asked for/.test((await text('#say'))[0]) && /Too early/.test((await text('#proof'))[0]) && /edge when they bet, 1 parlay/.test((await text('.tot'))[1]) && await wide(), `3. a bettor's page, too early to say (${await text('#proof')})`);
      await pg.click('[data-star]'); await pg.waitForSelector('.star.on'); await shot('4'); await pg.goBack(); await pg.waitForSelector('tr.nums');
      await pg.click('#ptabs [data-tab="bets"]'); await pg.click('#mine'); ok((await text('tr.nums')).length === 1, '3. Following leaves who is starred');
      await pg.click('#ptabs [data-tab="all"]'); await pg.waitForSelector('tr.r'); ok((await text('tr.r')).length === 1 && /★/.test((await text('tr.r'))[0]), '3. on the list of bettors too');
      await pg.goto(base + '/bettors.html?m=bets'); await pg.waitForSelector('tr.nums'); ok(await tabOn() === 'bets' && !/[?&]m=/.test(pg.url()), `11. bettors.html?m=bets opens Big bets, over the view remembered (${pg.url()})`);
      await pg.reload(); await pg.waitForSelector('tr.nums'); ok(await tabOn() === 'bets', '11. and it is the view remembered from then on');
      await pg.goto(base + `/bettors.html?m=legs#kalshi/${A}`); await pg.waitForSelector('#proof'); await pg.click('#ptabs [data-tab="bets"]'); await pg.waitForSelector('tr.nums'); ok(await tabOn() === 'bets' && !/#./.test(pg.url()), '11. a tab tapped on one bettor\'s page leaves it for that view');
      { const [asked] = await Promise.all([pg.waitForRequest(r => /\/parlays\.html/.test(r.url())), pg.click('#ptabs [data-tab="alerts"]')]); ok(/\/parlays\.html\?v=alerts$/.test(asked.url()), `11. a tab of the Parlays page opens it at that view (${asked.url()})`); }
      await pg.goto(base + '/bettors.html?m=all'); await pg.waitForSelector('tr.r');
      await pg.goto(base + `/?sport=parlays&bettor=kalshi%2F${A}`); await pg.waitForTimeout(500); ok((await pg.getAttribute('#parlaysFrame', 'src')) === `bettors.html#kalshi/${A}`, '3. a phone alert opens the bettor');
      const S0 = { n0: 3, edge0: 0.02, n: 0, edge: null, games: 0, days: 0, label: 'early', label2: '', weak: 0, done: 61, won: 33, exp: 30.2, profit: 900, best: 400, bot: 77, copy: { asked: 40, priced: 36, odds: -0.031, evn: 30, ev: -0.012, done: 34, ret: 0.064 }, sp: [['NBA', 41, 25, 20.1, 0.182, 1200], ['Mixed', 20, 8, 10.1, -0.21, -300]], od: [['1.5x to 2x', 45, 27, 24.8, 0.09, 700], ['4x to 10x', 16, 6, 5.4, 0.31, 200]] };
      await pg.route('**/api/bettors?book=*', async q => { const r = await q.fetch(), j = await r.json(); await q.fulfill({ json: Object.assign(j, { score: S0 }) }); });
      await pg.goto(base + '/bettors.html#kalshi/' + C); await pg.waitForSelector('.sec'); ok(/\+6\.4%return, 34 ended/.test((await text('.sec'))[0]) && /−3\.1%those odds vs theirs/.test((await text('.sec'))[0]) && /Based on 36 of 40 parlays/.test((await text('.sec'))[0]) && !(await pg.$('.split')) && await wide(), `8. if you'd copied them (${(await text('.sec'))[0]})`); await shot('8');
      await pg.click('[data-v="done"]'); ok((await pg.$$('.split')).length === 2 && (await pg.$$('.split .few')).length === 2 && !(await pg.$('.few .up, .few .dn')) && /77 bets within an hour/.test((await text('#proof'))[0]) && await wide(), '9. the record by sport and odds under Settled, gray under 30'); await shot('9'); await pg.unroute('**/api/bettors?book=*');
      await pg.route('**/api/bettors', async q => { const r = await q.fetch(), j = await r.json(); for (const b of Object.values(j.books)) { b.bets = 90; b.matched = 88; } for (const x of j.rows) if (x.id !== A) x.score = { bot: 50 }; await q.fulfill({ json: j }); });
      await pg.goto(base + '/bettors.html'); await pg.waitForSelector('tr.r'); const few = (await pg.$$('tr.r')).length; ok(/^\d+ bots? hidden$/.test((await text('#note'))[0]) && await seen('#note') && !(await seen('#say')) && /bots? (are|is) hidden, with 40 or more bets within an hour/.test((await text('#say'))[0]) && await wide(), `10. bots are hidden, and it says how many with no tap (${await text('#note')})`); await shot('10'); await pg.click('#bots');
      ok((await pg.$$('tr.r')).length > few && /Bot, /.test((await text('#list'))[0]) && await wide(), '10. one tap shows them, marked'); await pg.unroute('**/api/bettors');
      const now = Math.floor(Date.now() / 1000), c = (tk, x) => Object.assign({ tk, title: 'yes Los Angeles L,yes Dallas', legs: 2, misses: 0, n: 200, usd: 900, pays: 2000, price: 0.45, first: now - 999, last: now - 60, st: [now + 9000] }, x), row = t => [t, 200, 900, 2000, 90], both2 = [row('KXMVE-ELSE'), row('KXMVE-Q'), row('caoc-1'), row('KXMVE-PR')], L2 = [{ text: 'Lakers ML', lg: 'NBA' }, { text: 'Cowboys ML', lg: 'NFL' }];
      await pg.route('**/api/parlays', q => q.fulfill({ json: { started: now - 90000, through: now, games: {}, combos: { 'KXMVE-ELSE': c(LAL + ',' + DAL), 'KXMVE-Q': c(LAL + ',-' + DAL), 'caoc-1': c('aec-nba-lal-bos-2027-01-01,aec-nfl-dal-nyg-2027-01-03', { book: 'poly', L: L2 }), 'KXMVE-PR': c('KXNBAPTSPROT-27JAN01LALBOS-LALLDONCIC77-30,' + DAL, { title: 'yes Luka Dončić: 30+,yes Dallas' }) }, lists: { n24: both2, usd24: both2 }, bars: {}, total: {}, alerts: [], gaps: 0 } }));
      await pg.goto(base + '/parlays.html?v=open'); await pg.waitForSelector('.you');   // (?v=open: step 11 left the Parlays page on Results, which it remembers)
       ok(JSON.stringify(await text('.you')) === '["You have $100 at 1.88x","You have $30 at 2.33x with player protection","You have $40 at 2.25x","You have $100 at 1.88x on Kalshi","You have $30 at 2.33x on Kalshi with player protection"]' && await wide() && JSON.stringify((await text('.when')).filter(x => /^On /.test(x))) === '["On Kalshi","On Polymarket"]' && (await text('.prot')).join() === 'Protected', `5. the Parlays tab, the same legs on both books, and one with player protection (${await text('.you')})`); await shot('7');
      await pg.route('**/api/bettors/mine**', q => q.fulfill({ status: 502, json: {} })); await pg.goto(base + '/bettors.html'); await pg.click('#ptabs [data-tab="bets"]'); await pg.waitForSelector('tr.nums[data-w*="KXMVE-1"]'); if (!(await pg.$('[data-copy*="KXMVE-1"]'))) await pg.click('tr.nums[data-w*="KXMVE-1"]'); await pg.click('[data-copy*="KXMVE-1"]');
      ok(/could not be read/.test((await text('.cp'))[0]), '5. a read that failed says so in Copy bet, never nothing held');
      ok(!errs.length, `3. no page error (${errs})`);
      await br.close();
    }
    console.log('ALL BETTOR VIEWS CHECKS PASS');
  } finally { srv.kill('SIGKILL'); }
})().catch(e => { console.log(e.message); process.exit(1); });
