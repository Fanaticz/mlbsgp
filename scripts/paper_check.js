// The paper account (paperTrade.js): each rule against made-up rows and a fake box-score reader, then a real
// server.js with the stand-in scripts (scripts/fixtures/kalshi_group_stub.py): a Kalshi tab's Fetch is decided on,
// GET /api/paper shows the tickets, and the routes want both passcodes. No network, no real key.
// PAPER_PG=postgres://... adds the database part (tables written; the account read back with its file gone), else it
// is skipped and said so. It makes a database of its own there (paper_check_<random>) and drops it at the end.
// Expected final line: "ALL PAPER CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const P = require('../paperTrade');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const NOW = Date.parse('2026-12-05T20:00:00Z');
const nm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
let GOT = {};   // player -> the box score's answer
const box = { SPORT: { nba: 1, nfl: 1, cbb: 1 }, nm, gradable: legs => legs.every(L => ['pts', 'tpm', 'reb', 'ast', 'tot', 'cover'].includes(L.stat)),
  got: async (lg, s) => GOT[s.player] || { wait: true }, resOf: l => (l.some(g => g && g.hit === false) ? 'lost' : l.every(g => g && g.hit) ? 'won' : null) };
// a game line's leg is read the way the real reader reads it
{ const real = require('../boxScores'); Object.assign(box, { GAME: real.GAME, canon: real.canon, legTeam: real.legTeam }); }
const leg = (stat, line, side) => ({ stat, line, side: side || 'over', text: `${stat} ${side === 'under' ? 'u' : 'o'}${line}` });
let n = 0;
// a row as a Kalshi pass gives it: 2 legs, 3.6x, fair 3.2x (EV +12.5%), starts in 3 h
const row = o => Object.assign({ key: 'k' + (++n), player: 'Ann Able', label: 'Pts o20.5 · 3s o2.5', legs: [leg('points', 20.5), leg('threes', 2.5)], slip_x: 3.6, fair_x: 3.2,
  ev: 3.6 / 3.2 - 1, at: NOW / 1000 - 60, starts: NOW + 3 * 3600000, event: 'KXNBAPTS-26DEC05AAABBB' }, o);
const C = (r, o) => Object.assign({ row: r, hidden: false, gtd: null, game: 'AAA @ BBB', sigs: [], others: {} }, o);
const fresh = () => P.create({ box, stats: { points: 'pts', threes: 'tpm', rebounds: 'reb', assists: 'ast' } });
const pass = (A, rows, o) => A.onPass(Object.assign({ board: 'kalshinba3', book: 'kalshi', sport: 'nba', rows }, o), NOW);

(async () => {
  // ---- 1. each rule on its own ----
  const one = (r, c, o) => { const A = fresh(); const rec = pass(A, [C(r, c)], o); return { took: rec.took.length, why: Object.keys(rec.why)[0], A }; };
  let t = one(row());
  ok(t.took === 1, 'a clean +12.5% two-leg slip is taken');
  const k = t.A.view(NOW).tickets[0];
  ok(k.stake === 84 && k.x === 3.6 && k.legs[0].stat === 'pts' && k.legs[1].stat === 'tpm', 'stake: quarter Kelly in $100 units on the edge past the 5% floor at half (+12.5% sized as +8.75% at 3.6x: $84); legs in box-score words: ' + JSON.stringify([k.stake, k.x, k.legs.map(L => L.stat)]));
  { const k0 = P.RULES.edgeKeep; P.RULES.edgeKeep = 1;
    ok(one(row()).A.view(NOW).tickets[0].stake === 120, 'with the whole edge counted (edgeKeep 1): $120, as before 12-14');
    P.RULES.edgeKeep = k0; }
  ok(one(row({ ev: 0.051, fair_x: 3.6 / 1.051 })).A.view(NOW).tickets[0].stake === 49, 'a slip just over its floor is sized on its whole edge ($49 at +5.1%)');
  ok(one(row({ starts: NOW + 20 * 3600000 })).why === 'farprop', 'a player\'s slip 20 h off is passed (props: 12 h)');
  ok(one(row({ starts: NOW + 11 * 3600000 })).took === 1, 'a player\'s slip 11 h off is taken');
  ok(one(row({ player: 'PHI @ ATL', label: 'o220.5', starts: NOW + 20 * 3600000, legs: [{ stat: 'tot', line: 220.5, side: 'over', text: 'Over 220.5' }, { stat: 'tot', line: 111.5, side: 'over', text: 'ATL team total Over 111.5' }] }), { game: 'PHI @ ATL' }).took === 1, 'a game-line slip 20 h off is taken (game lines: 36 h)');
  ok(one(row({ ev: 0.04, slip_x: 3.6, fair_x: 3.6 / 1.04 })).why === 'edge', 'a two-leg slip at +4% is under the 5% floor');
  ok(one(row({ legs: [leg('points', 20.5), leg('threes', 2.5), leg('rebounds', 5.5)], ev: 0.06 })).why === 'edge', 'a three-leg slip needs 7%: +6% is passed');
  ok(one(row({ legs: [leg('points', 20.5), leg('threes', 2.5), leg('rebounds', 5.5)], ev: 0.08 })).took === 1, 'a three-leg slip at +8% is taken');
  ok(one(row({ slip_x: 7, fair_x: 7 / 1.07, ev: 0.07 })).why === 'edge', 'a 7x slip needs 8%: +7% is passed');
  ok(one(row({ ev: 0.5, fair_x: 3.6 / 1.5 })).why === 'toogood', 'a +50% slip is passed as too good to trust');
  ok(one(row({ slip_x: 14, fair_x: 12, ev: 14 / 12 - 1 })).why === 'payout', 'a 14x slip is outside the payout window');
  ok(one(row({ at: NOW / 1000 - 20 * 60 })).why === 'stale', 'a quote 20 minutes old is passed');
  ok(one(row({ starts: NOW + 5 * 60000 })).why === 'started', 'a game five minutes off is passed');
  ok(one(row({ starts: NOW + 48 * 3600000 })).why === 'far', 'a game two days off is passed');
  ok(one(row({ rough: true })).why === 'rough' && one(row({ model: true })).why === 'rough', 'a rough or shifted leg is passed');
  ok(one(row(), { hidden: true }).why === 'hidden', 'a row the board hides is passed');
  ok(one(row(), { gtd: 'Questionable (ankle)' }).why === 'gtd', 'a questionable player is passed');
  ok(one(row(), { others: { polymarket: { x: 3.8, at: NOW - 60000 } } }).why === 'better', 'Polymarket paying 3.8x a minute ago: passed on Kalshi');
  ok(one(row(), { others: { polymarket: { x: 3.8, at: NOW - 3600000 } } }).took === 1, 'Polymarket\'s 3.8x an hour ago: taken on Kalshi');
  ok(one(row(), { others: { novig: { x: 4.5, at: NOW } } }).took === 1, 'a better Novig price does not stop it (Novig is not auto-bet)');
  ok(one(row({ legs: [leg('goals', 0.5), leg('points', 20.5)] })).why === 'ungradable', 'a slip the box scores can\'t settle is passed');
  ok(one(row(), {}, { wide: true }).why === 'wide', 'the wide board is passed');
  { const box0 = Object.assign({}, box.SPORT); box.SPORT.nhl = 1;
    ok(one(row(), {}, { sport: 'nhl', board: 'kalshinhl' }).took === 1 && one(row(), {}, { sport: 'nfl', board: 'kalshinfl' }).took === 1, 'NHL and NFL slips are taken (no sport off)');
    P.RULES.offSports.push('nhl');
    ok(one(row(), {}, { sport: 'nhl', board: 'kalshinhl' }).why === 'sport', 'a sport put in offSports is passed');
    P.RULES.offSports.length = 0; box.SPORT = box0; }
  const small = one(row({ ev: 0.051, slip_x: 11, fair_x: 11 / 1.051 }));
  ok(small.took === 0, 'a long slip just over its floor: passed (8% needed at 11x)');

  // ---- 2. limits ---- (sized on the whole edge, and a prop's day ahead let in, so the limits are tested alone)
  const keep0 = P.RULES.edgeKeep, prop0 = P.RULES.propMaxH; P.RULES.edgeKeep = 1; P.RULES.propMaxH = 36;
  let A = fresh();
  pass(A, [C(row({ key: 'same' }))]);
  let rec = pass(A, [C(row({ key: 'same' }))]);
  ok(rec.why.held === 1, 'the same slip (same key, same board) is not taken twice');
  A = fresh();
  rec = pass(A, [C(row({ key: 'x1' }), { sigs: ['s1'] })]);
  rec = pass(A, [C(row({ key: 'x2', legs: [leg('rebounds', 5.5), leg('assists', 4.5)] }), { sigs: ['s1'] })], { board: 'kalshipolynba3', book: 'polymarket' });
  ok(rec.why.held === 1, 'the same slip (same signature) on the other book is not taken');
  A = fresh();
  rec = pass(A, [C(row({ key: 'a' })), C(row({ key: 'b', legs: [leg('points', 25.5), leg('rebounds', 5.5)] }))]);
  ok(rec.took.length === 1 && rec.why.leg === 1, 'never the same stat and side twice on one player (Pts over 20.5 and Pts over 25.5)');
  rec = pass(A, [C(row({ key: 'c', legs: [leg('rebounds', 5.5), leg('assists', 4.5)] })), C(row({ key: 'd', legs: [leg('rebounds', 5.5, 'under'), leg('assists', 4.5, 'under')] }))]);
  ok(rec.took.length === 1 && rec.why.player === 1, 'two tickets on one player in a game, no more');
  A = fresh();
  const others = ['Bo', 'Cy', 'Di', 'Ed', 'Fa'].map((p, i) => C(row({ key: 'g' + i, player: p + ' Q', ev: 0.20, fair_x: 3.6 / 1.2 })));
  rec = pass(A, others);
  ok(rec.took.length === 2 && rec.why.game === 3 && rec.took.map(k => k.stake).join() === '192,108' && A.view(NOW).all.risk === 300, 'a game holds $300: five players\' +20% slips ($192 each by Kelly) on one game: $192, then $108 (cut to the room left), then passed: ' + JSON.stringify([rec.why, rec.took.map(k => k.stake)]));
  A = fresh();
  rec = pass(A, ['Bo', 'Cy', 'Di', 'Ed', 'Fa'].map((p, i) => C(row({ key: 'h' + i, player: p + ' Q', ev: 0.06, fair_x: 3.6 / 1.06 }))));
  ok(rec.took.length === 3 && rec.why.game === 2 && rec.took.every(k => k.stake === 58), 'three tickets on a game, no more (+6% slips at $58 each): ' + JSON.stringify([rec.why, rec.took.map(k => k.stake)]));
  A = fresh();
  rec = pass(A, [C(row({ key: 'i1', player: 'Bo Q', ev: 0.34, fair_x: 3.6 / 1.34 })), C(row({ key: 'i2', player: 'Cy Q', ev: 0.06, fair_x: 3.6 / 1.06 }))]);
  ok(rec.took.length === 1 && rec.took[0].stake === 300 && rec.why.game === 1, 'a +34% slip ($327 by Kelly) cut to the game\'s $300; the next slip on the game passed: ' + JSON.stringify([rec.took.map(k => k.stake), rec.why]));
  A = fresh();
  rec = pass(A, Array.from({ length: 20 }, (_, i) => C(row({ key: 'sl' + i, player: 'S' + i, ev: 0.2, fair_x: 3.6 / 1.2 }), { game: 'SG' + i })));
  ok(Math.round(A.view(NOW).all.risk) <= 3000 && rec.why.slate > 0 && A.view(NOW).all.risk > 2900, 'a sport\'s day holds 6% of the bankroll ($3,000) across games: $' + A.view(NOW).all.risk + ' ' + JSON.stringify(rec.why));
  ok(pass(A, [C(row({ key: 'sl-nfl', player: 'N Fl', ev: 0.2, fair_x: 3.6 / 1.2 }), { game: 'NFLG' })], { sport: 'nfl' }).took.length === 1, 'another sport the same day has its own 6%');
  ok(pass(A, [C(row({ key: 'sl-tmw', player: 'T Mw', ev: 0.2, fair_x: 3.6 / 1.2, starts: NOW + 30 * 3600000 }), { game: 'TMW' })]).took.length === 1, 'the same sport tomorrow has its own 6%');
  A = fresh();
  const many = Array.from({ length: 10 }, (_, i) => C(row({ key: 'm' + i, player: 'P' + i, ev: 0.06 + i / 100, fair_x: 3.6 / (1.06 + i / 100) }), { game: 'G' + i }));
  rec = pass(A, many);
  ok(rec.took.length === 10 && !rec.why.pass && rec.took[0].ev > rec.took[9].ev, 'no cap on a pass: all ten clear slips taken, the furthest above the floor first');
  rec = pass(A, [C(row({ key: 'nr', player: 'Nora Near', ev: 0.03, fair_x: 3.6 / 1.03 }), { game: 'GN' })]);
  ok(rec.near.length === 1 && rec.near[0].player === 'Nora Near' && rec.near[0].why === P.WHY.edge, 'the best ones passed over are listed with why');
  A = fresh();
  const slate0 = P.RULES.slateShare; P.RULES.slateShare = 1;   // (the day's cap out of the way: this is the open-risk rule alone)
  for (let i = 0; i < 10; i++) pass(A, Array.from({ length: 15 }, (_, j) => C(row({ key: `o${i}-${j}`, player: `P${i}-${j}`, ev: 0.3, fair_x: 3.6 / 1.3 }), { game: `G${i}-${j}` })));
  ok(A.view(NOW).all.risk <= 0.25 * 50000 && A.view(NOW).passes[0].why.open > 0, 'open risk held to a quarter of the bankroll: $' + A.view(NOW).all.risk);
  P.RULES.slateShare = slate0;

  // ---- 3. CLV, grading, off, reset ----
  A = fresh();
  pass(A, [C(row({ key: 'z' }))]);
  pass(A, [C(row({ key: 'z', slip_x: 3.3, at: NOW / 1000 }))]);
  let v = A.view(NOW);
  ok(v.tickets[0].last && v.tickets[0].last.x === 3.3 && v.all.clvBeat === 1, 'a later pass\'s price is the ticket\'s close: taken 3.6x, later 3.3x, CLV beaten');
  GOT = { 'Ann Able': { got: [{ v: 25, hit: true }, { v: 3, hit: true }] } };
  await A.grade(NOW + 4 * 3600000);
  ok(!A.view(NOW).tickets[0].res, 'an hour after the start: not graded yet');
  await A.grade(NOW + 7 * 3600000);
  v = A.view(NOW);
  ok(v.tickets[0].res === 'won' && v.tickets[0].pnl === 312 && v.bank === 50312, 'graded off the box score: won $312 on $120 at 3.6x');
  A = fresh();
  pass(A, [C(row({ key: 'y' }))]);
  GOT = {};
  await A.grade(NOW + 4 * 3600000);
  ok(!A.view(NOW).tickets[0].res, 'not final yet: still open');
  await A.grade(NOW + 5 * 86400000);
  ok(A.view(NOW).tickets[0].res === 'void' && A.view(NOW).bank === 50000, 'never settled in four days: void, stake back');
  // ---- reprice: the EV trail ----
  A = fresh();
  pass(A, [C(row({ key: 'rp' }))]);
  let id = A.view(NOW).tickets[0].id;
  ok(A.toReprice({ now: NOW }).length === 1 && A.toReprice({ now: NOW })[0].row && A.toReprice({ now: NOW })[0].row.key === 'rp', 'an open ticket is up for a reprice, with its own copy of the row');
  A.mark(id, row({ key: 'rp', slip_x: 3.9, ev: 3.9 / 3.2 - 1, at: NOW / 1000 }), null, NOW);
  A.mark(id, null, 'no maker answered', NOW + 60000);
  v = A.view(NOW).tickets[0];
  ok(v.marks.length === 2 && v.marks[0].x === 3.9 && v.marks[0].src === 'reprice' && v.marks[1].why === 'no maker answered', 'a reprice\'s price and a reprice with no price both go on the trail');
  ok(v.last.x === 3.9 && v.canReprice && !('row' in v && v.row), 'the reprice is the ticket\'s close for now; the page gets no row copy');
  ok(A.toReprice({ now: NOW + 120000, fresh: 20 }).length === 0 && A.toReprice({ now: NOW + 30 * 60000, fresh: 20 }).length === 1, 'the 30-minute round leaves out a ticket priced in the last 20 min');
  ok(A.toReprice({ now: NOW + 3 * 3600000 }).length === 0, 'a started game is not repriced');
  pass(A, [C(row({ key: 'rp', slip_x: 3.5, ev: 3.5 / 3.2 - 1, at: NOW / 1000 + 120 }))]);
  ok(A.view(NOW).tickets[0].marks.slice(-1)[0].src === 'pass', 'a later pass\'s price goes on the trail too');

  A = fresh();
  A.set({ on: false });
  ok(pass(A, [C(row())]).off && !A.view(NOW).tickets.length, 'switched off: no tickets');
  A.set({ on: true }); pass(A, [C(row())]); A.set({ reset: true });
  ok(!A.view(NOW).tickets.length && A.view(NOW).on, 'reset: empty, still on');
  // ---- game lines: the same stat and side on one game is held once (Max, 12-5: four SAS @ DAL tickets) ----
  { const gl = (h1, tt, side, ev) => C(row({ player: 'SAS @ DAL', label: `${side} ${h1} 1H · SAS team total ${side} ${tt}`, ev, slip_x: 3, fair_x: 3 / (1 + ev),
      legs: [{ stat: 'tot', line: h1, side: side.toLowerCase(), text: `${side} ${h1} 1H` }, { stat: 'tot', line: tt, side: side.toLowerCase(), text: `SAS team total ${side} ${tt}` }] }), { game: 'SAS @ DAL' });
    A = fresh();
    const rec = pass(A, [gl(116.5, 117.5, 'Over', 0.08), gl(114.5, 115.5, 'Over', 0.09), gl(116.5, 115.5, 'Over', 0.10), gl(114.5, 117.5, 'Over', 0.11), gl(116.5, 117.5, 'Under', 0.08)]);
    ok(rec.took.length === 2 && rec.why.leg === 3 && rec.took[0].label === 'Over 114.5 1H · SAS team total Over 117.5', 'four overs on one game\'s total: the best one is taken, the other three passed; the unders are their own: ' + JSON.stringify([rec.took.map(k => k.label), rec.why]));
    ok(pass(A, [C(row({ player: 'PHI @ ATL', label: 'o220.5', legs: [{ stat: 'tot', line: 220.5, side: 'over', text: 'Over 220.5' }, { stat: 'tot', line: 111.5, side: 'over', text: 'ATL team total Over 111.5' }] }), { game: 'PHI @ ATL' })]).took.length === 1, 'the same lines on another game: taken'); }
  // ---- once: a ticket voided as "a leg not found" is graded again ----
  { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'paper-regrade-')), 'paper.json'), base = { res: 'void', pnl: 0, settledAt: NOW, starts: NOW - 86400000, stake: 50, x: 3, legs: [], player: 'SAS @ DAL' };
    fs.writeFileSync(f, JSON.stringify({ on: true, since: NOW, passes: [], tickets: [Object.assign({ id: 'a', note: 'a push, or a leg not found' }, base), Object.assign({ id: 'b', note: 'a player did not play' }, base)] }));
    let saved = null;
    A = P.create({ box, file: f, write: (_, t) => { saved = t; } });
    const ts = A.view(NOW).tickets, a = ts.find(k => k.id === 'a'), b = ts.find(k => k.id === 'b');
    ok(!a.res && !a.note && b.res === 'void', '"a leg not found" is open again; a player who did not play stays void');
    GOT = { 'SAS @ DAL': { got: [{ hit: false }, { hit: true }] } };
    await A.grade(NOW); for (let i = 0; i < 400 && !saved; i++) await sleep(5);   // (until it is written: a busy machine took longer than one wait)
    ok(A.view(NOW).tickets.find(k => k.id === 'a').res === 'lost' && saved && JSON.parse(saved).regradedCodes, 'graded again: lost; and only once (marked in the file)');
    fs.writeFileSync(f, JSON.stringify(Object.assign(JSON.parse(saved), { tickets: [Object.assign({ id: 'c', note: 'a push, or a leg not found' }, base)] })));
    ok(P.create({ box, file: f }).view(NOW).tickets[0].res === 'void', 'a later "leg not found" is left as it is');
    // 12-7: a file graded again for the team codes but not since the stack fix: its "leg not found" opens once more
    fs.writeFileSync(f, JSON.stringify(Object.assign(JSON.parse(saved), { regradedStacks: undefined, tickets: [Object.assign({ id: 'd', note: 'a push, or a leg not found' }, base)] })));
    ok(!P.create({ box, file: f }).view(NOW).tickets[0].res, 'a file from before the stack fix: its "leg not found" is open again, once'); GOT = {}; }

  P.RULES.edgeKeep = keep0; P.RULES.propMaxH = prop0;
  // ---- expected at the close: the ticket's price against the last fair value on its trail before the start ----
  A = fresh();
  pass(A, [C(row({ key: 'ec' }))]);
  pass(A, [C(row({ key: 'ec', slip_x: 3.5, fair_x: 3.4, ev: 3.5 / 3.4 - 1, at: NOW / 1000 + 60 }))]);
  GOT = { 'Ann Able': { got: [{ v: 25, hit: false }, { v: 3, hit: true }] } };
  await A.grade(NOW + 7 * 3600000);
  v = A.view(NOW).all;
  ok(v.l === 1 && Math.abs(v.expClose - 84 * (3.6 / 3.4 - 1)) < 0.01 && Math.abs(v.closeRoi - (3.6 / 3.4 - 1)) < 1e-6 && Math.abs(v.expRoi - (3.6 / 3.2 - 1)) < 1e-6,
    'expected at the close: taken 3.6x on fair 3.2x, fair 3.4x by the start: +5.9%, not +12.5%: ' + JSON.stringify([v.l, v.exp, v.expClose, v.closeRoi, v.expRoi]));
  GOT = {};

  // ---- 4. the server ----
  const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-check-')), PORT = 20000 + Math.floor(Math.random() * 12000), SCAN = 'scan-pass-1', OWNER = 'owner-pass-1', READKEY = 'paper-read-key-0123456789';
  fs.chmodSync(STUB, 0o755);
  let PG = '', pgAdmin = null, pgName = '';
  if (process.env.PAPER_PG) {
    const { Pool } = require('pg');
    pgAdmin = new Pool({ connectionString: process.env.PAPER_PG });
    pgName = 'paper_check_' + require('crypto').randomBytes(4).toString('hex');
    await pgAdmin.query('CREATE DATABASE ' + pgName);
    const u = new URL(process.env.PAPER_PG); u.pathname = '/' + pgName; PG = u.toString();
  }
  const boot = d => { const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: d, PYTHON: STUB,
    STUB_SECS: '1', STUB_REQUOTE: '3.3', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', DATABASE_URL: PG, PAPER_READ_KEY: READKEY }) });
    p.out = ''; p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; }); return p; };
  const up = async () => { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } };
  let srv = boot(dir);
  const call = async (method, url, keys, body) => {
    const h = Object.assign({}, keys, body ? { 'Content-Type': 'application/json' } : {});
    const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, j: await r.json().catch(() => ({})) };
  };
  const both = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
  // GET /api/paper/history: both passcodes, or the read key alone
  try {
    await up();
    ok((await call('GET', '/api/paper', { 'X-Scan-Key': SCAN })).s === 423, 'GET /api/paper without the Kalshi passcode: refused');
    let r = await call('GET', '/api/paper', both);
    ok(r.s === 200 && r.j.on === true && r.j.all.n === 0 && r.j.bank === 50000, 'GET /api/paper: on, empty, $50,000');
    await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100&now=1', both);
    for (let i = 0; i < 60; i++) { r = await call('GET', '/api/paper', both); if (r.j.passes && r.j.passes.length >= 1) break; await sleep(250); }
    // the stand-in: the NBA scan, one board since 12-4: three builds, two slips a build, the same two players and legs on each (pts + threes over)
    ok(r.j.passes.length === 1 && r.j.passes[0].board === 'kalshinbaall', 'one decision for the NBA scan: ' + (r.j.passes || []).map(p => p.board).join(', '));
    ok(r.j.all.n === 2 && r.j.tickets.every(k => k.book === 'kalshi' && k.stake > 0), 'two tickets (one per player); the other builds\' copies of the same legs passed: ' + JSON.stringify(r.j.passes.map(p => p.why)));
    const id0 = r.j.tickets[0].id;
    r = await call('POST', '/api/paper/reprice', both, { id: id0 });
    let t0 = r.j.tickets && r.j.tickets.find(k => k.id === id0);
    ok(r.s === 200 && t0 && t0.marks.length === 1 && t0.marks[0].x === 3.3 && Math.abs(t0.marks[0].ev - (0.3 * 3.3 - 1)) < 1e-9, 'POST /api/paper/reprice { id }: the ticket repriced at 3.30x, EV -1.0% on its trail');
    r = await call('POST', '/api/paper/reprice', both, {});
    for (let i = 0; i < 40 && r.j.reprice; i++) { await sleep(250); r = await call('GET', '/api/paper', both); }
    ok(!r.j.reprice && r.j.tickets.every(k => k.marks.length === (k.id === id0 ? 2 : 1)), 'Reprice all: every open ticket repriced once more');
    ok((await call('POST', '/api/paper/reprice', { 'X-Scan-Key': SCAN }, {})).s === 423, 'reprice without the Kalshi passcode: refused');
    r = await call('POST', '/api/paper', both, { on: false });
    ok(r.s === 200 && r.j.on === false, 'POST /api/paper switches it off');
    ok(fs.existsSync(path.join(dir, 'paper.json')) || (await sleep(300), fs.existsSync(path.join(dir, 'paper.json'))), 'kept beside the boards (paper.json)');
    ok(!/\[paper\] pass not decided/.test(srv.out), 'no pass failed to be decided');
    // the CSV: a header and one line a ticket
    const csv = await (await fetch(`http://127.0.0.1:${PORT}/api/paper.csv`, { headers: both })).text();
    const cl = csv.trim().split('\n');
    ok(cl.length === 3 && cl[0].startsWith('taken,book,board') && /,kalshi,/.test(cl[1]) && /,open,/.test(cl[1]) && cl[1].split(',').length === cl[0].split(',').length, 'GET /api/paper.csv: a header and one line a ticket');
    ok((await fetch(`http://127.0.0.1:${PORT}/api/paper.csv`, { headers: { 'X-Scan-Key': SCAN } })).status === 423, 'the CSV wants the Kalshi passcode');

    // ---- the database ----
    if (PG) {
      const { Pool } = require('pg'), pg = new Pool({ connectionString: PG });
      const run = new Date(r.j.since).toISOString();
      let q = null;
      for (let i = 0; i < 60; i++) {
        q = { t: (await pg.query('SELECT * FROM paper_tickets WHERE run = $1', [run])).rows };
        q.m = (await pg.query('SELECT m.* FROM paper_marks m JOIN paper_tickets t ON t.id = m.ticket WHERE t.run = $1', [run])).rows;
        q.p = (await pg.query('SELECT * FROM paper_passes WHERE run = $1', [run])).rows;
        if (q.t.length === 2 && q.m.length === 3 && q.p.length === 1) break;
        await sleep(500);
      }
      ok(q.t.length === 2 && q.t.every(t => t.book === 'kalshi' && t.stake > 0 && t.x === 3.6 && t.close_x === 3.3 && t.data && !t.data.row), 'paper_tickets: both tickets, their close, without the row copy');
      ok(q.m.length === 3 && q.m.every(m => m.src === 'reprice' && m.x === 3.3), 'paper_marks: every reprice (three)');
      ok(q.p.length === 1 && q.p[0].took === 2 && q.p[0].why && q.p[0].why.leg === 4, 'paper_passes: the decision, with why (one pass for the NBA scan since 12-4; it was three): ' + JSON.stringify(q.p.map(p => [p.board, p.took, p.why])));
      const ev = (await pg.query('SELECT * FROM paper_ev WHERE run = $1', [run])).rows;
      ok(ev.length === 2 && ev.every(e => Math.abs(e.clv - (3.6 / 3.3 - 1)) < 1e-9 && e.prices >= 1), 'paper_ev: CLV per ticket');
      // GET /api/paper/history: every run from the database, with the read key or both passcodes; nothing else gets in
      let h = await call('GET', '/api/paper/history', { 'X-Paper-Key': READKEY });
      ok(h.s === 200 && h.j.runs.length === 1 && h.j.runs[0].tickets.length === 2 && h.j.runs[0].tickets.every(k => Array.isArray(k.legs) && k.legs.length)
        && h.j.marks.length === 3 && h.j.passes.length === 1 && h.j.passes[0].took === 2 && h.j.rules.unit === 100, 'GET /api/paper/history with the read key: the run, its tickets with legs, 3 prices, the decision: ' + JSON.stringify([h.s, h.j.runs && h.j.runs.length, h.j.marks && h.j.marks.length, h.j.passes && h.j.passes.map(p => p.board + ':' + p.took)]));
      ok((await call('GET', '/api/paper/history', both)).s === 200, 'GET /api/paper/history with both passcodes');
      ok((await call('GET', '/api/paper/history', { 'X-Paper-Key': READKEY + 'x' })).s === 403 && (await call('GET', '/api/paper/history', {})).s === 403, 'GET /api/paper/history: a wrong key or none, refused');
      ok((await call('GET', '/api/nba/novig-scan?league=kalshinbaall', { 'X-Paper-Key': READKEY })).s === 403, 'the read key opens nothing else');
      await pg.query(`INSERT INTO bets (acct, id, book, at, stake, x, res, pnl, data) VALUES ('owner', 'b1', 'kalshi', now(), 100, 3, 'lost', -100, '{"id":"b1","book":"kalshi","stake":100}'),
        ('m1', 'b2', 'polymarket', now(), 50, 2, 'won', 50, '{"id":"b2","book":"polymarket","stake":50}')`);
      h = await call('GET', '/api/bets/history', { 'X-Paper-Key': READKEY });
      ok(h.s === 200 && h.j.bets.length === 2 && h.j.bets.some(b => b.acct === 'm1' && b.book === 'polymarket' && b.name === 'a former member') && h.j.bets.some(b => b.acct === 'owner' && b.name), 'GET /api/bets/history with the read key: every account\'s bets, each with its name: ' + JSON.stringify(h.j.bets.map(b => [b.acct, b.name])));
      const sl = (await pg.query(`INSERT INTO slips (sig, day, lg, player, label, legs, starts, res) VALUES ('s1', '20261206', 'nba', 'A B', 'A 20+ Pts', '[]', now() - interval '1 day', 'won') RETURNING id`)).rows[0].id;
      await pg.query(`INSERT INTO scans (slip, at, board, book, p, x) VALUES ($1, now() - interval '2 days', 'kalshinbaall', 'kalshi', 0.3, 3.2), ($1, now() - interval '30 hours', 'kalshinbaall', 'kalshi', 0.31, 3.5), ($1, now(), 'kalshinbaall', 'kalshi', 0.9, 1.1)`, [sl]);
      h = await call('GET', '/api/slips/history?days=3', both);
      ok(h.s === 200 && h.j.slips.length === 1 && h.j.slips[0].res === 'won' && h.j.slips[0].last.length === 1 && Math.abs(h.j.slips[0].last[0].x - 3.5) < 1e-6, 'GET /api/slips/history: the settled slip, its board\'s last reading before the start');
      ok((await call('GET', '/api/bets/history', {})).s === 403 && (await call('GET', '/api/slips/history', {})).s === 403, 'bets and slips history refused with no key');
      // a redeploy with no volume: the file is gone, the account comes back from the database
      srv.kill(); await sleep(800);
      const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-check-'));
      srv = boot(dir2);
      await up();
      for (let i = 0; i < 40; i++) { r = await call('GET', '/api/paper', both); if (r.j.all && r.j.all.n) break; await sleep(250); }
      ok(r.j.all.n === 2 && r.j.since === new Date(run).getTime() && r.j.passes.length === 1 && r.j.tickets.every(k => k.marks.length >= 1) && r.j.kept.db, 'its file gone: the run read back from the database (tickets, trails, decisions)');
      // a Reset, then a redeploy with no volume: the file is there, so the old run is not brought back
      r = await call('POST', '/api/paper', both, { reset: true });
      await sleep(600);
      srv.kill(); await sleep(800);
      srv = boot(dir2);
      await up(); await sleep(1500);
      r = await call('GET', '/api/paper', both);
      ok(r.j.all.n === 0 && (await pg.query('SELECT count(*)::int AS n FROM paper_tickets')).rows[0].n === 2, 'reset, then restarted: the account stays empty, and the database keeps the old run');
      await pg.end();
    } else console.log('skip the database part (no PAPER_PG)');
  } finally {
    srv.kill();
    if (pgAdmin) { await sleep(800); await pgAdmin.query('DROP DATABASE IF EXISTS ' + pgName + ' WITH (FORCE)').catch(() => {}); await pgAdmin.end(); }
  }
  console.log(fails ? `${fails} PAPER CHECK(S) FAILED` : 'ALL PAPER CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
