// My bets, the bet tracker (Max, 1-1: "Let's make a Pikkit inside the tool instead of our bet history now"; "Just need a today tab and a history tab").
// Part 1: betTracker.js build and score over made-up games: which bets are on the day, each one's state, its chance now, a dummy leg, a No side, a player out.
// Part 3: a finished game, then ESPN hanging and ESPN down after a restart: the dollars of two bets on one combo, the results kept, the time the answer takes.
// Part 2: a real server.js with the stand-in for every Python script and a stand-in for ESPN: /api/nba/tracker (the Kalshi account's combos that no board has a
// row of, a Novig bet of the ledger, the day's results), /api/nba/tracker/series, the two passcodes; then public/bet_review.html on it in Chromium.
// No network, no real key. Expected final line: "ALL BET TRACKER CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const TRACK = require('../betTracker');
let fails = 0;
const ok = (c, what, got) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + what + (c || got === undefined ? '' : ': ' + JSON.stringify(got))); };
const H = 3600000, near = (a, b, e) => Math.abs(a - b) < (e || 1e-6);

async function unit() {
  console.log('1. the day, the state, the chance');
  const now = Date.parse('2027-01-02T04:00:00Z'), from = Date.parse('2027-01-01T06:00:00Z'), to = from + 24 * H;
  const G = { in: { id: '1', lg: 'nba', state: 'in', starts: now - 2 * H, period: 4, clock: 300, frac: 0.9, left: 300, home: { abbr: 'UTAH', score: 80 }, away: { abbr: 'BOS', score: 100 } } };
  G.post = Object.assign({}, G.in, { id: '2', state: 'post', frac: 1, left: 0 }); G.pre = Object.assign({}, G.in, { id: '3', state: 'pre', frac: 0, left: 2880 });
  const GM = s => G[String(s.game).split(' @ ')[1]];
  // (a stand-in for liveGames: the bet's game and numbers are in its own legs)
  const live = { place: async (lg, s) => s.legs.map(L => (L.at ? Object.assign({ st: L.stat, per: null, v: null, line: L.line, side: L.side, hit: null, g: GM(s), pfrac: GM(s).frac }, L.at) : null)), gameOf: async (lg, s) => GM(s) || null };
  const L = (v, hit, more) => Object.assign({ text: 'o20.5 pts', stat: 'pts', line: 20.5, side: 'over', p: 0.5, who: 'A B', at: Object.assign({ v, hit: hit === undefined ? null : hit, ps: { pts: v, min: 34 } }, more) });
  const B = (id, o) => Object.assign({ id, book: 'novig', lg: 'nba', board: 'nba', player: 'A B', stake: 100, x: 3, p0: 0.3, at: now - 5 * H, starts: now - 2 * H }, o);
  const led = {}; const add = (id, o) => { led[id] = B(id, o); };
  add('in', { game: 'X @ in', legs: [L(25), L(12)] }); add('over', { game: 'X @ post', legs: [L(25, true), L(22, true)] }); add('dead', { game: 'X @ post', legs: [L(25, true), L(9, false)] });
  add('push', { game: 'X @ post', legs: [L(25, true), L(21, null, { push: true })] });
  add('dummy', { game: 'X @ post', legs: [L(25, true), L(22, true)], dummy: 'HOU ML', x: 2, xAll: 3 });
  add('won', { game: 'X @ post', legs: [L(25, true)], res: 'won', pnl: 200 }); add('old', { game: 'X @ post', legs: [L(25, true)], res: 'won', pnl: 200, at: from - 30 * H, starts: from - 20 * H });
  add('late', { book: 'kalshi', ticker: 'T0', game: '', legs: [], res: 'lost', pnl: -100, at: from - 30 * H, starts: null, settled: now - H, graded: 'kalshi' });
  add('note', { book: 'kalshi', game: 'X @ in', legs: [L(25)] }); add('stale', { game: 'X @ post', legs: [L(1)], starts: from - 40 * H });
  const open = [{ id: 'k:T1', ticker: 'T1', book: 'kalshi', board: 'kalshinbaall', in: 50, pays: 200, p: 0.3, p0: 0.25, game: 'X @ pre', starts: to + H, legs: [{ text: 'a', p: 0.6 }, { text: 'b', p: 0.5 }], raw: { legsPk: [] } },
    { id: 'k:T2', ticker: 'T2', book: 'kalshi', board: 'kalshinbaall', in: 50, pays: 200, p: null, game: 'X @ pre', starts: now + H, legs: [{ text: 'a', p: null }, { text: 'b', p: null }], raw: { no: true } },
    { id: 'k:T0', ticker: 'T0', book: 'kalshi', board: 'kalshinbaall', in: 50, pays: 200, p: 0.3, game: 'X @ pre', starts: now, legs: [], raw: {} }];
  const T = await TRACK.build({ now, from, to, open, ledger: led, others: [B('out', { res: 'lost', pnl: -100, outside: 'Pikkit', legs: [] })], lgOf: () => 'nba', klegs: () => null, live });
  const b = id => T.bets.find(x => x.id === id), st = id => b(id) && b(id).state;
  ok(st('in') === 'live' && b('in').legs[0].p === 1 && b('in').legs[0].locked && b('in').p > 0.001 && b('in').p < 0.15 && near(b('in').p, b('in').legs[1].p, 0.02) && b('in').basis === 'live', 'on now: the leg already over is in, the slip is the other leg’s chance', b('in') && [b('in').p, b('in').legs.map(x => x.p)]);
  ok(near(b('in').ev, b('in').p * 300 - 100) && b('in').proj === b('in').ev, 'projected: its chance × what it pays, less what is in');
  ok(st('over') === 'settled' && b('over').res === 'won' && b('over').byScore && b('over').pnl === 200 && b('over').proj === 200, 'game over, every leg in: won by the final score (Max, 1-1: "It has settled already on novig")', b('over'));
  ok(st('dead') === 'settled' && b('dead').res === 'lost' && b('dead').pnl === -100 && !led.dead.res && !led.over.res, 'a leg lost in a finished game: lost; the ledger itself keeps the book’s word alone', b('dead'));
  ok(st('push') === 'pending' && st('dummy') === 'pending', 'a push, or a dummy leg beside it: the book’s to say');
  ok(b('push').p === null && b('push').ev === null && /number/.test(b('push').why), 'a push: no chance made up, the reason said', b('push'));
  ok(near(b('dummy').p, 2 / 3) && near(b('dummy').pays, 300) && near(b('dummy').ev, 100), 'a dummy leg beside it is taken as fair at what it added', b('dummy') && [b('dummy').p, b('dummy').pays]);
  ok(st('won') === 'settled' && b('won').proj === 200 && !b('old'), 'the day’s result counted, an older day’s not');
  ok(st('late') === 'settled' && !b('k:T0'), 'a Kalshi bet with no start: on the day it settled; its open line is not shown beside it');
  ok(st('out') === 'settled', 'one kept outside the tool: its result counted');
  ok(!b('note') && !b('stale'), 'a Kalshi note with no ticker, and a bet of an older day with no result: not open bets');
  ok(st('k:T1') === 'up' && b('k:T1').day === 'later' && near(b('k:T1').p, 0.3) && b('k:T1').basis === 'pregame', 'tomorrow’s: its fair value now, under later', b('k:T1'));
  ok(b('k:T2').p === null && /No side/.test(b('k:T2').why) && b('k:T2').day === 'today', 'the No side of a combo: not projected, the reason said');
  const asked = [], O = await TRACK.build({ now, from, to, open: [], ledger: { in: led.in, over: led.over }, others: [], lgOf: () => 'nba', klegs: () => null, live, odds: w => { asked.push(w); return 0.2; } }), oi = O.bets.find(x => x.id === 'in');
  ok(asked.length === 1 && asked[0].at.v === 12 && oi.legs[1].p === 0.2 && oi.legs[1].odds && oi.legs[0].p === 1 && !oi.legs[0].odds && near(oi.p, 0.2, 0.01), 'a live leg takes its live price (Max, 1-2); one already in, or in a game over, asks for none', [asked.length, oi.legs]);
  // a parlay with a game over and games to come (Max, 1-1: "These aren't live. None of these games are currently on"; "Projected profit should just be for today")
  const LG = (g, p, v, hit, off) => Object.assign(L(v, hit), { p, game: 'X @ ' + g, ev: g + (off || 0), starts: now + (off || (g === 'post' ? -3 : g === 'in' ? -1 : 0)) * H }), X = (id, legs, o) => B(id, Object.assign({ player: '', label: '', p0: null, x: 2.5, legs }, o));
  const pl = { ahead: X('ahead', [LG('post', null, 25, true), LG('pre', null, null, null, 40), LG('pre', null, null, null, 64)]), lost: X('lost', [LG('post', null, 5, false), LG('pre', null, null, null, 40)]), on: X('on', [LG('in', null, 12), LG('pre', null, null, null, 40)]) };
  const gm = { ...live, place: async (lg, s) => s.legs.map(y => { const g = Object.assign({}, GM(s), { id: y.ev, starts: y.starts }); return Object.assign({ st: y.stat, per: null, line: y.line, side: y.side, g, pfrac: g.frac }, y.at); }) };
  const run = odds => TRACK.build({ now, from, to, open: [], ledger: pl, others: [], lgOf: () => 'nba', klegs: () => null, live: gm, odds, words: () => ({ title: '3-leg parlay', label: '' }) }), P0 = await run(null), P1 = await run(w => (w.at.g.state === 'in' ? 0.4 : 0.7)), of = (T, id) => T.bets.find(x => x.id === id);
  const a0 = of(P0, 'ahead'), a1 = of(P1, 'ahead'), l0 = of(P0, 'lost'), n1 = of(P1, 'on');
  ok(a0 && a0.state === 'up' && a0.day === 'later' && a0.legs[1].guess && !a0.legs[0].guess && a0.p === null && /break even/.test(a0.why), 'one game over, two to come: not live, not today’s, its later legs have no price of their own, so no chance is made up', a0);
  ok(a1 && a1.legs[1].p === 0.7 && a1.legs[1].odds && !a1.legs[1].guess && near(a1.p, 0.49) && a1.basis === 'odds', 'each leg to come at its own price on Kalshi, one times the next', a1);
  ok(l0 && l0.state === 'settled' && l0.res === 'lost' && l0.day === 'today', 'a leg lost with a game to come: lost today', l0);
  ok(n1 && n1.state === 'live' && n1.day === 'later' && near(n1.p, 0.28), 'a game of it on now: live, counted on its last game’s day', n1);
  const D = await TRACK.build({ now, from, to, open: [], ledger: { z: B('z', { game: 'X @ in', legs: [L(25)] }) }, others: [], lgOf: () => 'nba', klegs: () => null, live: { place: async () => { throw new Error('down'); }, gameOf: async () => null } });
  ok(D.bets.length === 1 && D.bets[0].legs.length === 1 && D.bets[0].legs[0].hit === null && !D.late, 'a bet that cannot be scored is listed with its legs, and takes nothing else down', D.bets);
  // an independent reviewer's finds (1-2)
  const go = (ledger, o) => TRACK.build(Object.assign({ now, from, to, open: [], ledger, others: [], lgOf: () => 'nba', klegs: () => [L(25)], live }, o)), pos = { id: 'k:S1', ticker: 'S1', book: 'kalshi', in: 50, pays: 150, p: 0.3, game: 'X @ in', starts: now - H, legs: [{ text: 'a', p: 0.5 }], raw: {} };
  const KB = (id, o) => B(id, Object.assign({ book: 'kalshi', ticker: 'S1', game: 'X @ in', legs: [L(12)] }, o)), sold = KB('s1', { at: now - 9 * H, res: 'sold', pnl: -10, settled: now - 6 * H, graded: 'kalshi' });
  const S1 = await go({ s1: sold, s2: KB('s2') }, { open: [pos] }), S2 = await go({ s1: sold }, { open: [pos] }), S3 = await go({ s1: KB('s1', { at: now - 9 * H }), s2: KB('s2', { res: 'lost', pnl: -100 }) }, { open: [pos] });
  ok(S1.bets.filter(x => !x.res).map(x => x.id).join() === 'k:S1' && S1.bets.length === 2 && of(S1, 's1').res === 'sold' && S1.scored.has('s2') && !S1.scored.has('s1'), 'a combo sold and then bought again: open once, the sale beside it', S1.bets.map(x => [x.id, x.res]));
  ok(!of(S2, 'k:S1') && !of(S3, 'k:S1'), 'every bet on it sold, or its newest one settled: no open position');
  const slow = { place: (lg, s) => (/ post$/.test(s.game) ? new Promise(() => {}) : live.place(lg, s)), gameOf: live.gameOf }, t0 = Date.now(), W1 = await go({ q: B('q', { game: 'X @ post', legs: [L(25, true)] }), r: B('r', { game: 'X @ in', legs: [L(25)] }) }, { live: slow, wait: 300 });
  ok(Date.now() - t0 < 1500 && W1.late && of(W1, 'q').legs.length === 1 && !of(W1, 'q').res && of(W1, 'r').legs[0].v === 25, 'scores that never come: that bet sent without them in time, the others scored', [Date.now() - t0, W1.late]);
  const keep = { res: 'won', pnl: 999, at: now - 3 * H, got: [{ v: 25, hit: true }] }, one = { q: B('q', { game: 'X @ post', legs: [L(25, true)] }) }, none = { place: async (lg, s) => s.legs.map(() => null), gameOf: async () => null };
  const K1 = await go(one, { live: none, kept: () => keep }), K2 = await go({ q: B('q', { game: 'X @ post', legs: [L(9, false)] }) }, { kept: () => keep }), K3 = await go(one, { live: Object.assign({ down: () => true }, live), kept: () => null });
  {
    // (a third review, 1-2: one leg put right, another never found)
    const half = { place: async (lg, s) => (/gone/.test(s.game) ? s.legs.map(() => null) : live.place(lg, s)), gameOf: async (lg, s) => (/gone/.test(s.game) ? null : live.gameOf(lg, s)) };
    const two = hit => ({ q: B('q', { lg: 'nba', game: '', label: '', starts: now - 3 * H, legs: [Object.assign(L(hit ? 25 : 9, hit), { game: 'X @ post', ev: 'a', lg: 'nba', starts: now - 3 * H }), Object.assign(L(5), { game: 'P @ gone', ev: 'b', lg: 'nba', starts: now + 20 * H })] }) }), was = { res: 'lost', pnl: -100, at: now - 3 * H, got: [{ v: 9, hit: false }, null] };
    const R1 = await go(two(true), { live: half, kept: () => was }), R2 = await go(two(false), { live: half, kept: () => was });
    ok(!of(R1, 'q').res && R1.scored.get('q') && !R1.scored.get('q').unread && !R1.scored.get('q').res, 'a loss kept goes when its leg is put right, with another leg not found', of(R1, 'q'));
    ok(of(R2, 'q').res === 'lost', 'and stays while that leg is a loss');
  }
  ok(of(K1, 'q').state === 'settled' && of(K1, 'q').res === 'won' && of(K1, 'q').byScore && of(K1, 'q').pnl === 200 && of(K1, 'q').legs[0].v === 25 && !K1.scored.has('q') && !('unread' in of(K1, 'q')), 'the scores not read: the result kept is shown, at the bet’s own price', of(K1, 'q'));
  ok(of(K2, 'q').res === 'lost' && K2.scored.get('q').res === 'lost' && !K2.scored.get('q').unread && K3.scored.get('q').unread, 'a stat corrected: the new result stands over the one kept; ESPN down: marked as not read', [...K2.scored]);
  const sp = (await go({ z: B('z', { legs: [Object.assign(L(-4), { stat: 'cover', line: 7.5 }), L(12)], game: 'X @ in' }) })).bets[0];
  ok(sp.legs[0].v === -4 && sp.legs[0].prog === null && near(sp.legs[1].prog, 12 / 20.5), 'a spread leg has no share of its line reached; a player’s has', sp.legs);
  const dl = Object.assign({}, G.pre, { detail: 'Delayed' }), DL = await go({ q: B('q', { game: 'X @ pre', starts: now - H, legs: [L(null)] }) }, { live: { place: async (lg, s) => s.legs.map(() => ({ st: 'pts', per: null, v: null, line: 20.5, side: 'over', hit: null, g: dl, pfrac: 0 })), gameOf: async () => dl } });
  ok(DL.games[0].delay === true && DL.games[0].detail === 'Delayed' && !T.games.some(g => g.delay), 'a game delayed before its start says so', DL.games);
  const day = id => B(id, { at: from - 9 * H, starts: from - 5 * H, legs: [L(1)] }), yb = { a: Object.assign(day('a'), { res: 'won', pnl: 200 }), b: Object.assign(day('b'), { res: 'lost', pnl: -100 }), c: day('c'), d: Object.assign(day('d'), { res: 'void', pnl: 0 }), e: Object.assign(day('e'), { res: 'won', pnl: 50, starts: from - 30 * H }), f: day('f') };
  const Y = await go(yb, { more: x => (x.id === 'c' ? { res: 'lost', pnl: -40, last: from - 5 * H, byScore: true } : {}) }), Y0 = await go({ e: yb.e }, { more: () => ({}) });
  ok(JSON.stringify(Y.prev) === JSON.stringify({ from: from - 24 * H, n: 4, w: 1, l: 2, v: 1, pnl: 60 }) && Y0.prev === null, 'the day before: its results, one by score with them; none: null', Y.prev);
  // the reviewers' finds (Max, 1-1: "Have 5 agents use it like they would")
  const day1 = { id: 'd1', state: 'post', starts: now - 3 * H }, day2 = { id: 'd2', state: 'pre', starts: now + 21 * H }, T2 = a => ({ abbr: a, score: 1 });
  const two = { place: async (lg, s) => s.legs.map(y => { const g = s.starts > now ? day2 : day1; return { st: 'ml', per: null, v: g === day1 ? 9 : null, line: 0, side: 'over', hit: g === day1 ? true : null, g: Object.assign({ lg: 'nba', away: T2('A'), home: T2('B'), frac: g === day1 ? 1 : 0 }, g), pfrac: 1 }; }),
    gameOf: async (lg, s) => (/POR/.test(s.game) ? (s.starts > now ? Object.assign({ lg: 'nba', away: T2('BOS'), home: T2('POR') }, day2) : null) : /DET/.test(s.game) ? Object.assign({ lg: 'nba', away: T2('ORL'), home: T2('DET') }, day1) : null) };
  const ml = (text, codes, o) => Object.assign({ text, stat: 'ml', side: 'over', line: null, codes }, o), PK = (id, legs, o) => Object.assign({ id, src: 'pikkit', outside: 'not one game', book: 'novig', lg: 'nba', label: '', player: '', stake: 100, x: 4, at: now - 6 * H, starts: now - 3 * H, legs }, o);
  const W = await TRACK.build({ now, from, to, open: [], ledger: {}, others: [PK('pk:a', [ml('DET ML', ['ORL', 'DET']), ml('BOS ML', ['BOS', 'POR'])]), PK('pk:b', [ml('DET ML', ['ORL', 'DET']), { text: 'o9.5 pts', stat: 'pts', line: 9.5, side: 'over', who: 'C D' }]), PK('pk:d', [ml('DET ML', ['ORL', 'DET'], { st: now - 3 * H }), { text: 'o9.5 pts', stat: 'pts', line: 9.5, side: 'over', who: 'C D', st: now + 21 * H }]),
    PK('pk:c', [ml('DET ML', ['ORL', 'DET'])], { outside: 'single' })], lgOf: () => 'nba', klegs: () => null, live: two, words: () => ({ title: '2-leg parlay', label: '' }) }), wa = of(W, 'pk:a'), wb = of(W, 'pk:b'), wc = of(W, 'pk:c');
  ok(wa && wa.state === 'up' && wa.day === 'later' && wa.legs[0].hit === true && wa.legs[1].hit === null, 'a Pikkit parlay over two nights: Saturday’s leg is not read off Friday’s game of its team', wa);
  ok(wb && !wb.res && wb.legs[1].hit === null, 'a player’s leg with no day of its own is not read off the first night', wb);
  {
    // Max's bet of 1-2, shown as one game's: five legs over four games, which Pikkit calls a same-game parlay and a basketball one
    const t = new Date(now + 5 * H).toISOString(), pick = (n, a, b, ev, lg) => ({ pick_name: n, pick_context: [{ type: 'string', value: a }, { type: 'string', value: b }, { type: 'time', value: t }], linking_context: { league: lg, event: ev } });
    const [P] = require('../betExport').readPikkit([{ _id: 'a'.repeat(24), type: 'parlay', institution_id: 'i', odds: 1.42, is_sgp: true, status: 'PLACED', amount: 249.99, profit: null, picks: [pick('ISU +13.5 · Spread', 'ARIZ', 'ISU', 'e1', 'B'), pick('SYR -2.5 · Spread', 'GT', 'SYR', 'e2', 'B'), pick('Over 20.5 · Total', 'OU', 'WISC', 'e3', 'F'), pick('WISC +20.5 · Spread', 'OU', 'WISC', 'e3', 'F')] }], { books: { i: 'Novig' }, leagues: { B: 'NCAAB', F: 'NCAAF' } }).bets;
    ok(P.sgp && P.legs.map(L => L.game + ' ' + L.lg).join() === 'ARIZ @ ISU cbb,GT @ SYR cbb,OU @ WISC cfb,OU @ WISC cfb' && P.legs.every(L => L.st === Date.parse(t)), 'each leg of it has its own game, league and start', P.legs);
    const G = (id, lg, a, h) => ({ id, lg, state: 'pre', starts: now + 5 * H, frac: 0, away: { abbr: a, name: a === 'OU' ? 'Oklahoma' : a }, home: { abbr: h, name: h === 'WIS' ? 'Wisconsin' : h } }), on = { cbb: [G('1', 'cbb', 'ARIZ', 'ISU'), G('2', 'cbb', 'GT', 'SYR'), G('3', 'cbb', 'UK', 'OU')], cfb: [G('4', 'cfb', 'OU', 'WIS')] };
    const gOf = async (lg, s) => (on[lg] || []).find(g => String(s.game).split(' @ ').some(c => c === g.away.abbr || c === g.home.abbr)) || null, four = { gameOf: gOf, place: async (lg, s) => { const g = await gOf(lg, s); return s.legs.map(() => g && { st: 'cover', per: null, v: null, line: 1, side: 'over', hit: null, g, pfrac: 0 }); } };
    const words = require('../public/utils/betwords').betWords, run = async legs => of(await TRACK.build({ now, from, to, open: null, ledger: { 'px:5': { id: 'px:5', via: 'export', src: 'pikkit', book: 'novig', lg: 'cbb', label: 'x', player: '', stake: 249.99, x: 1.42, at: now - H, starts: now + 5 * H, legs } }, others: [], lgOf: () => 'cbb', klegs: () => null, live: four, words }), 'px:5');
    for (const [what, legs] of [['as read now', P.legs], ['as kept before (no game, start or league on a leg)', P.legs.map(({ game, st, lg, ...L }) => L)]]) { const b = await run(legs); ok(b && b.kind === 'parlay' && b.title === '4-leg parlay' && b.legs.every(L => L.g !== null) && new Set(b.legs.map(L => L.g)).size === 3 && b.legs[2].g === b.legs[3].g, 'a parlay, each leg on its own game, football beside basketball: ' + what, b); }
  }
  const won0 = W.scored.get('pk:a').on; ok(won0 && won0[0].a === 'A' && won0[0].h === 'B' && won0[0].f === 1 && won0[0].as === 1 && !won0[1].f && won0[1].as === undefined && won0[1].st === now + 21 * H, 'each leg’s game, start and score are kept for History', won0);
  const wd = of(W, 'pk:d'); ok(wd && !wd.res && wd.day === 'later' && wd.ends === now + 21 * H && wd.legs[1].g !== null && wd.legs[1].hit === null, 'with Pikkit’s own start of each leg: on its own night’s game', wd);
  ok(wc && wc.res === 'won' && wc.byScore, 'a Novig single, gone from My bets five hours after its game, is still on Today with its result', wc);
  const N = await TRACK.build({ now, from, to, open: [{ id: 'k:N1', ticker: 'N1', book: 'kalshi', in: 60, pays: 100, p: null, game: 'X @ post', starts: now - 3 * H, legs: [{ text: 'a' }, { text: 'b' }], raw: { no: true } }], ledger: {}, others: [], lgOf: () => 'nba', klegs: () => [L(25), L(3)],
    live: { place: async (lg, x) => x.legs.map((y, i) => ({ st: 'pts', per: null, v: i ? 3 : 25, line: 20.5, side: 'over', hit: !i, g: G.post, pfrac: 1 })), gameOf: async () => G.post } }), n0 = of(N, 'k:N1');
  ok(n0 && n0.state === 'settled' && n0.res === 'won' && near(n0.pnl, 40) && n0.no, 'the No side of a combo: won when a leg loses', n0);
  const off = Object.assign({}, G.pre, { off: true, detail: 'Postponed', starts: now + H }), F = await TRACK.build({ now, from, to, open: [], ledger: { q: B('q', { starts: now - H, legs: [L(null)] }), z: B('z', { starts: now - H, p0: null, legs: [Object.assign(L(null), { p: null })] }) }, others: [], lgOf: () => 'nba', klegs: () => null,
    live: { place: async (lg, s) => s.legs.map(y => ({ st: 'pts', per: null, v: null, line: 20.5, side: 'over', hit: null, g: y.p ? off : G.pre, pfrac: 0 })), gameOf: async () => off } }), q0 = of(F, 'q'), z0 = of(F, 'z');
  ok(q0 && q0.p === null && q0.proj === null && /postponed/.test(q0.why) && F.games.some(g => g.off), 'a game put off: no chance and no projected dollars, the reason said', q0);
  ok(z0 && z0.p === null && z0.proj === null && /needs 33% to break even/.test(z0.why), 'no fair value kept and no price on its legs: not projected, the chance it needs said', z0);
  // the day rule is Bet history's own, kept twice (the page's and the server's): the same answers
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'utils', 'track_history.js'), 'utf8'), m = /const dayAt = ([\s\S]*?);\n/.exec(src);
  const page = m && Function('return ' + m[1])();
  ok(page && [led.won, led.late, led.in, { at: 5, res: 'won', starts: now + 9e9, settled: 7, via: 'history' }, { at: 5, last: now + 9e9 }, { at: 5, starts: 9 }, { at: 5, res: 'lost', settled: 7, last: 9, graded: 'kalshi' }, { at: 5, res: 'won', settled: 11, last: 9, graded: 'kalshi' }].every(x => page(x) === TRACK.dayAt(x, Date.now())), 'the same day as on the History tab');
  ok(TRACK.dayAt({ at: 5, last: 9 }, 20) === 9 && TRACK.dayAt({ at: 5, starts: 9 }, 7) === 9 && TRACK.dayAt({ at: 5 }, 7) === 5 && TRACK.dayAt({ at: 5, res: 'lost', settled: 7 + 4 * H, last: 9 + 9 * H, graded: 'kalshi' }, 20 * H) === 7, 'an open bet on its last game’s day (Max, 1-1: "Friday should just be Friday bets"), one lost sooner on the day it lost');
}

const ESPN = `
const team = (abbr, name, score, ls, home) => ({ homeAway: home ? 'home' : 'away', score: String(score), linescores: ls.map(v => ({ value: v })), team: { id: abbr, abbreviation: abbr, displayName: name, shortDisplayName: name, name, logo: '' } });
const at = new Date(Date.now() - 2 * 3600000), man = (n, s) => ({ athlete: { displayName: n, id: 'id ' + n }, stats: s });
const play = (p, c, a, h, n) => ({ text: 'White makes layup', type: { text: 'x' }, period: { number: p, displayValue: '' }, clock: { displayValue: c }, awayScore: a, homeScore: h, participants: [{ athlete: { id: 'id Derrick White' } }], scoringPlay: true, shootingPlay: true, pointsAttempted: n, scoreValue: n });
const real = global.fetch;
const mode = () => { try { return require('fs').readFileSync(require('path').join(__dirname, 'espn.mode'), 'utf8'); } catch (_) { return 'in'; } };
global.fetch = async (u, o) => {
  if (/espn/.test(String(u)) && mode() === 'hang') return new Promise((_, no) => { if (o && o.signal) o.signal.addEventListener('abort', () => no(new Error('timeout'))); });
  if (/espn/.test(String(u)) && mode() === 'down') throw new Error('down');
  if (!/espn/.test(String(u))) return /127\\.0\\.0\\.1|localhost/.test(String(u)) ? real(u, o) : Promise.reject(new Error('no network in a check'));
  const j = /summary/.test(u) ? { boxscore: { players: [{ statistics: [{ keys: ['minutes', 'points', 'rebounds', 'assists'], athletes: [man('Derrick White', ['33', '26', '7', '4'])] }] }] }, plays: [play(1, '11:00', 2, 0, 2), play(4, '6:00', 109, 90, 2)] }
    : /basketball\\/nba/.test(u) ? { events: [{ id: '1', date: at.toISOString(), status: mode() === 'post' ? { period: 4, clock: 0, type: { name: 'STATUS_FINAL', state: 'post', completed: true, shortDetail: 'Final' } } : { period: 4, clock: 300, type: { name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, shortDetail: '5:00 - 4th' } }, competitions: [{ competitors: [team('UTAH', 'Utah Jazz', 90, [28, 36, 20, 6], true), team('BOS', 'Boston Celtics', 109, [35, 39, 23, 12], false)] }] }] } : { events: [] };
  return { ok: true, status: 200, json: async () => j };
};`;
async function e2e() {
  console.log('2. a running server and the page');
  const sleep = ms => new Promise(r => setTimeout(r, ms)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-tracker-')), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py'), SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
  fs.chmodSync(STUB, 0o755); fs.writeFileSync(path.join(dir, 'espn.js'), ESPN);
  const now = Date.now(), st = now - 2 * H, d = new Date(st - 5 * H), day = String(d.getUTCFullYear()).slice(2) + ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][d.getUTCMonth()] + String(d.getUTCDate()).padStart(2, '0');
  const leg = (id, side) => ({ id, side: side || 'yes' }), E = day + 'BOSUTA';
  const POS = [{ ticker: 'KXMVE-LINES', contracts: 500, cost: 125, fees: 5, title: 'yes Boston wins by over 11.5 Points,no Over 224.5 points', legs: [leg(`KXNBASPREAD-${E}-BOS12`), leg(`KXNBATOTAL-${E}-225`, 'no')] },
    { ticker: 'KXMVE-WHITE', contracts: 400, cost: 95, fees: 5, title: 'yes Derrick White: 25+,yes Derrick White: 8+', legs: [leg(`KXNBAPTS-${E}-BOSDWHITE9-25`), leg(`KXNBAREB-${E}-BOSDWHITE9-8`)] },
    { ticker: `KXNBASPREAD-${E}-BOS4`, single: true, contracts: 100, cost: 40, fees: 1, title: 'yes Boston wins by over 3.5 Points', legs: [leg(`KXNBASPREAD-${E}-BOS4`)] },
    { ticker: 'KXMVE-CROSS', contracts: 300, cost: 100, fees: 2, title: 'yes Derrick White: 25+,yes Nikola Jokić: 10+', legs: [leg(`KXNBAPTS-${E}-BOSDWHITE9-25`), leg(`KXNBAREB-${day}DENLAL-DENNJOKIC15-10`)] }];
  const L = (text, stat, line, p) => ({ text, stat, line, p, who: 'Derrick White', side: 'over', yes: true, id: 'nv-' + stat }), legs = [L('o20.5 pts', 'pts', 20.5, 0.55), L('o4.5 ast', 'ast', 4.5, 0.6)];
  const nv = { book: 'novig', board: 'nba', lg: 'nba', via: 'button', player: 'Derrick White', label: 'o20.5 pts · o4.5 ast', team: 'BOS', game: 'BOS @ UTA', x: 2.6, p0: 0.42, stake: 200, at: now - 4 * H, starts: st, legs,
    row: { key: 'r1', book: 'novig', player: 'Derrick White', team: 'BOS', game: 'BOS @ UTA', label: 'o20.5 pts · o4.5 ast', legs, j: 0.42, fair_x: 1 / 0.42, r: 0.2, at: now / 1000 - 9000, starts: st, slip_x: 2.6 } };
  fs.writeFileSync(path.join(dir, 'bet_ledger.json'), JSON.stringify({ 'n:1': Object.assign({ id: 'n:1' }, nv), 'n:2': Object.assign({ id: 'n:2' }, nv, { label: 'o9.5 pts · o1.5 ast', res: 'won', pnl: 320, graded: 'box', settled: now - 1000 }) }));
  const port = require('./_port')();
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1', STUB_REVIEW: '1', STUB_LEGFAIR: '0.5', STUB_ODDS: '0.66', STUB_POS: JSON.stringify(POS),
    LEG_REFRESH: '0', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', PIKKIT_SYNC_MIN: '', POS_REVIEW: '' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['-r', path.join(dir, 'espn.js'), 'server.js'], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', c => { log += c; }); p.stderr.on('data', c => { log += c; });
  const HD = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER }, base = `http://127.0.0.1:${port}`, from = now - 20 * H;
  const get = async (u, h) => { const r = await fetch(base + u, { headers: h || HD }); return { s: r.status, j: await r.json().catch(() => null) }; };
  let b = null;
  try {
    let up = false;
    for (let i = 0; i < 100 && !up; i++) { try { await fetch(base + '/'); up = true; } catch (_) { await sleep(200); } }
    ok(up, 'the server started');
    ok((await get('/api/nba/tracker', {})).s === 403 && (await get('/api/nba/tracker', { 'X-Scan-Key': SCAN })).s === 423 && (await get('/api/nba/tracker/series?id=x&leg=0', {})).s === 403, 'both passcodes asked, on both routes');
    let j = {};
    for (let i = 0; i < 30 && !((j.bets || []).some(x => x.id === 'k:KXMVE-CROSS' && x.legs[1].odds)); i++) { j = (await get('/api/nba/tracker?from=' + from)).j || {}; await sleep(500); }
    const of = id => (j.bets || []).find(x => x.id === id), a = of('k:KXMVE-LINES'), w = of('k:KXMVE-WHITE'), n = of('n:1'), s = of('n:2');
    if (!a) console.log(JSON.stringify(j).slice(0, 800), log.slice(-1500));
    ok(a && a.state === 'live' && a.game === 'BOS @ UTAH' && a.title === a.game && a.legs[0].text === 'BOS -11.5' && a.legs[0].v === 19 && a.legs[1].side === 'under' && a.legs[1].v === 199 && a.p < 0.66 && a.p > 0.4, 'a Kalshi combo of game lines no board has: its game off the ticker, its legs in words, the margin and the total so far', a);
    ok(w && w.state === 'live' && w.legs[0].v === 26 && w.legs[0].p === 1 && w.legs[1].v === 7 && w.legs[1].p === 0.66 && w.legs[1].odds && !w.legs[0].odds, 'one of a player’s numbers: points in, rebounds one short', w && w.legs);
    ok(w && near(w.stake, 100) && near(w.pays, 400) && near(w.ev, 164, 0.01) && !w.why, 'the dollars off the account; no fair value kept, its one leg left at Kalshi’s price', w && [w.stake, w.pays, w.ev, w.why]);
    ok(n && n.state === 'live' && n.basis === 'live' && n.legs[0].hit === true && n.legs[1].v === 4 && near(n.pPre, 0.42, 1e-3), 'the ledger’s Novig bet, once', n);
    ok(s && s.state === 'settled' && s.pnl === 320 && j.bets.length === 6, 'the day’s result beside them, and nothing twice', j.bets && j.bets.map(x => x.id));
    ok(j.games.length === 1 && j.games[0].home.score === 90 && j.games[0].detail === '5:00 - 4th', 'the one game', j.games);
    const od = fs.readFileSync(path.join(dir, 'stub.log'), 'utf8').split('\n').filter(l => l.includes('"odds"')).flatMap(l => JSON.parse(l).odds);
    ok(od.some(x => x.id === `KXNBASPREAD-${E}-BOS12` && x.yes === true) && od.some(x => x.id === `KXNBATOTAL-${E}-225` && x.yes === false) && od.some(x => !x.id && x.find && x.find.series === 'KXNBAAST' && x.find.who === 'Derrick White' && x.find.n === 5 && x.find.day === day) && !od.some(x => x.id && /DWHITE9-25/.test(x.id)),
      'live odds asked of Kalshi: its own markets as held, a Novig leg by his name, stat and number, none for a leg already in', od);
    const o1 = of(`k:KXNBASPREAD-${E}-BOS4`), cr = of('k:KXMVE-CROSS');
    ok(o1 && o1.kind === 'single' && o1.state === 'live' && o1.legs.length === 1 && o1.legs[0].v === 19 && o1.legs[0].line === -3.5 && near(o1.p, 0.66, 0.01) && /Celtics -3.5/.test(o1.label), 'a single (Max, 1-1: "Make it bring in all plays from the 4 PMs")', o1);
    ok(cr && cr.kind === 'parlay' && cr.title === '2-leg parlay' && cr.legs[0].hit === true && cr.legs[0].g === 0 && cr.legs[1].g === null && cr.legs[1].hit === null && cr.legs[1].odds && near(cr.p, 0.66, 0.01), 'a parlay across games: each leg on its own game, one ESPN does not have at its live price', cr);
    ok(w.tag === 'other' && n.tag === 'scanner', 'each with its tag', [w.tag, n.tag]);
    const q = (await get('/api/nba/tracker/series?id=k%3AKXMVE-WHITE&leg=0')).j, none = await get('/api/nba/tracker/series?id=nope&leg=0');
    ok(q && Array.isArray(q.pts) && q.pts[q.pts.length - 1][1] === 26 && q.now.period && none.s === 200 && none.j === null, 'a leg’s number through its game; a bet not there: null', q);
    ok(!/"raw"/.test(JSON.stringify((await (await fetch(base + '/api/nba/open-bets', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, HD), body: '{"bets":[]}' })).json()))), 'nothing new in the open bets’ own answer');

    b = await require('playwright').chromium.launch();
    const pg = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errs = [], asked = [];
    pg.on('pageerror', e => errs.push(e.message)); pg.on('request', r => { if (/\/api\//.test(r.url())) asked.push(r.method() + ' ' + r.url().replace(base, '').replace(/\?.*/, '')); });
    await pg.goto(base + '/bet_review.html');
    ok(await pg.isVisible('#pass') && !asked.length, 'no passcode: the lock, nothing asked');
    await pg.fill('#pass', SCAN); await pg.click('#lock button'); await pg.fill('#pass', OWNER); await pg.click('#lock button');
    await pg.waitForSelector('#today .tt-b', { timeout: 15000 });
    const words = await pg.innerText('#today');
    ok(/Live/.test(words) && /BOS/.test(words) && /Derrick White/.test(words) && /Settled/.test(words), 'Today is up first, with the live bets and the results');
    ok(!asked.some(x => /pikkit/.test(x)) && asked.filter(x => /bet-ledger/.test(x)).length === 1, 'opening it asks Pikkit nothing, nor the history (the first passcode is checked by one small ask)', asked);
    await pg.click('#today [data-tagf=scanner]');
    ok(await pg.locator('#today .tt-b').count() === 2, 'one tag alone'); await pg.click('#today [data-tagf=""]');
    await pg.locator('#today .tt-b[data-b="k:KXMVE-LINES"] [data-btag]').click(); await pg.locator('#today [data-to=whale]').click();
    await pg.waitForFunction(() => /Whale/.test(document.querySelector('#today .tt-b[data-b="k:KXMVE-LINES"]').innerText)); await sleep(300);
    ok((await get('/api/nba/tracker?from=' + from)).j.bets.find(x => x.id === 'k:KXMVE-LINES').tag === 'whale' && !(await pg.locator('#ttsheet:not([hidden])').count()), 'a tag tapped is kept, and the bet is not opened by it');
    await pg.locator('#today .tt-b').first().click(); await pg.waitForSelector('#ttsheet svg.tt-ch', { timeout: 8000 });
    ok(/Bet details/.test(await pg.innerText('#ttsheet')) && !(await pg.locator('#ttsheet .grab').count()), 'a bet tapped: its details and the graph; no drag handle (Max, 12-17: "Remove that")');
    await pg.keyboard.press('Escape');
    await pg.click('[data-t=history]'); await pg.waitForFunction(() => /ROI/.test(document.getElementById('history').innerText), null, { timeout: 10000 });
    ok(!(await pg.isVisible('#today')) && /320/.test(await pg.innerText('#history')), 'History: the same result counted');
    ok(await pg.evaluate(() => document.documentElement.scrollWidth) <= 390, 'no wider than the phone');
    asked.length = 0; await pg.click('#again'); await pg.waitForFunction(() => !document.getElementById('again').disabled, null, { timeout: 15000 });
    ok(asked.some(x => x === 'POST /api/nba/pikkit-sync'), 'Refresh asks Pikkit', asked);
    await pg.click('[data-t=today]'); await pg.goto(base + '/?sport=openbets');
    await pg.frameLocator('#openBetsFrame').locator('#today .tt-b').first().waitFor({ timeout: 15000 });
    ok(!errs.length, 'the My bets tab of the app is this page; no page error', errs);
  } finally { if (b) await b.close(); p.kill(); require('./_rmdir')(dir); }
}
// ESPN not answering, with a server.js of its own each time (one process keeps the last read)
async function outage() {
  console.log('3. a finished game, then ESPN hanging and down');
  const sleep = ms => new Promise(r => setTimeout(r, ms)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-tracker-')), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py'), HD = { 'X-Scan-Key': 'scan-pass-1', 'X-Kalshi-Key': 'owner-pass-1' };
  const mode = m => fs.writeFileSync(path.join(dir, 'espn.mode'), m), kept = path.join(dir, 'bet_scored.json');
  fs.writeFileSync(path.join(dir, 'espn.js'), ESPN); mode('post');
  const now = Date.now(), from = now - 20 * H, st = now - 2 * H, d = new Date(st - 5 * H), E = String(d.getUTCFullYear()).slice(2) + 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC'.substr(3 * d.getUTCMonth(), 3) + String(d.getUTCDate()).padStart(2, '0') + 'BOSUTA';
  const two = [{ id: `KXNBASPREAD-${E}-BOS12`, side: 'yes' }, { id: `KXNBATOTAL-${E}-225`, side: 'no' }], title = 'yes Boston wins by over 11.5 Points,no Over 224.5 points';
  const POS = [{ ticker: 'KXMVE-TWO', contracts: 800, cost: 195, fees: 5, title, legs: two }, { ticker: 'KXMVE-BACK', contracts: 100, cost: 49, fees: 1, title, legs: two }, { ticker: `KXNBATOTAL-${E}-225`, single: true, contracts: 100, cost: 40, fees: 1, title: 'no Under', legs: [two[1]] }];
  const k = (id, o) => ({ [id]: Object.assign({ id, book: 'kalshi', board: 'kalshinbagame', lg: 'nba', via: 'button', player: 'BOS @ UTA', game: 'BOS @ UTA', label: 'BOS -11.5 · Under 224.5', x: 4, p0: 0.3, stake: 50, at: now - 4 * H, starts: st, legs: [{ text: 'BOS -11.5', stat: 'cover', line: -11.5, side: 'over', team: 'BOS', p: 0.5 }, { text: 'Under 224.5', stat: 'tot', line: 224.5, side: 'under', p: 0.6 }] }, o) });
  fs.writeFileSync(path.join(dir, 'bet_ledger.json'), JSON.stringify(Object.assign(k('n:aaaaaa', { ticker: 'KXMVE-TWO' }), k('n:bbbbbb', { ticker: 'KXMVE-TWO', stake: 150, x: 3.9, at: now - 3 * H }), k('n:cccccc', { ticker: 'KXMVE-BACK', res: 'sold', pnl: -10, settled: now - 3 * H, graded: 'kalshi' }), k('n:dddddd', { ticker: 'KXMVE-BACK', x: 2, at: now - 2.5 * H }),
    k('n:eeeeee', { book: 'novig', board: 'nba', starts: from - 3 * H, at: from - 5 * H, res: 'lost', pnl: -50, graded: 'box', settled: from }))));
  fs.mkdirSync(path.join(kept, 'x'), { recursive: true });   // (nothing can be written over it)
  const env = port => { const e = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1', STUB_REVIEW: '1', STUB_LEGFAIR: '0.5', STUB_POS: JSON.stringify(POS), LEG_REFRESH: '0', NOVIG_SCAN_KEY: 'scan-pass-1', KALSHI_TAB_KEY: 'owner-pass-1', KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem',
    KALSHI_VAULT_KEY: '', POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', PIKKIT_SYNC_MIN: '', POS_REVIEW: '' }); for (const q of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete e[q]; return e; };
  const up = async fn => {
    const port = require('./_port')(), base = `http://127.0.0.1:${port}`, p = spawn(process.execPath, ['-r', path.join(dir, 'espn.js'), 'server.js'], { cwd: path.join(__dirname, '..'), env: env(port), stdio: 'ignore' }), gone = new Promise(r => p.on('exit', r));
    try { for (let i = 0; i < 100; i++) { try { await fetch(base + '/'); break; } catch (_) { await sleep(200); } } await fn(async u => (await fetch(base + u, { headers: HD })).json()); } finally { p.kill(); await gone; }
  };
  const of = (j, id) => ((j && j.bets) || []).concat((j && j.others) || []).find(x => x.id === id), read = () => { try { return new Map(JSON.parse(fs.readFileSync(kept, 'utf8'))); } catch (_) { return new Map(); } }, T = '/api/nba/tracker?from=' + from + '&to=' + (from + 25 * H);
  try {
    await up(async get => {
      let j = null; for (let i = 0; i < 40 && !(of(j, 'k:KXMVE-TWO') && of(j, 'k:KXMVE-TWO').byScore); i++) { j = await get(T); await sleep(300); }
      const t = of(j, 'k:KXMVE-TWO'), b = of(j, 'k:KXMVE-BACK');
      ok(t && t.res === 'won' && near(t.pnl, 600) && !of(j, 'n:aaaaaa') && !of(j, 'n:bbbbbb'), 'two bets on one combo: one position, won by score', t);
      ok(b && b.byScore && near(b.pnl, 50) && of(j, 'n:cccccc') && !of(j, 'n:dddddd'), 'a combo sold and bought again: its position, and the sale', (j.bets || []).map(x => [x.id, x.res]));
      ok(j.prev && j.prev.n === 1 && j.prev.l === 1 && j.prev.pnl === -50 && j.prev.from === from - 24 * H, 'the day before beside it', j.prev);
      const h = await get('/api/nba/bet-ledger'), A = of(h, 'n:aaaaaa'), B2 = of(h, 'n:bbbbbb'), R = of(h, 'n:dddddd'), S = of(h, 'n:cccccc'), O = of(h, `ks:KXNBATOTAL-${E}-225`);
      ok(A && A.byScore && A.pnl === 150 && B2.pnl === 435 && R.pnl === 50 && S.res === 'sold' && S.pnl === -10 && !S.byScore, 'History: each bet’s own dollars, its stake at its price', [A, B2, R, S].map(x => x && [x.stake, x.x, x.res, x.pnl]));
      ok(O && O.starts === Math.floor(O.starts) && Math.abs(O.starts - st) < 60000 && !(JSON.parse(fs.readFileSync(path.join(dir, 'bet_others.json'), 'utf8'))[O.id] || {}).starts, 'a Kalshi single has its game’s start in History, not in the file', O);
      ok(O && /u224\.5/.test(O.words.title), 'a total Kalshi’s title gives no number of: off the market’s ID', O && O.words);
      fs.rmSync(kept, { recursive: true }); await get(T);
      ok((read().get('KXMVE-TWO') || {}).res === 'won', 'results by score that could not be written are written at the next ask');
    });
    const file = fs.readFileSync(kept, 'utf8');
    for (const m of ['hang', 'down']) { mode(m); await up(async get => {
      let j = null, most = 0; for (let i = 0; i < 12 && !(of(j, 'k:KXMVE-TWO')); i++) { const t0 = Date.now(); j = await get(T); most = Math.max(most, Date.now() - t0); await sleep(300); }
      const t = of(j, 'k:KXMVE-TWO');
      ok(most < 6500 && (m !== 'hang' || j.more) && t && t.legs.length === 2, `ESPN ${m === 'hang' ? 'hanging' : 'down'} after a restart: answered in ${(most / 1000).toFixed(1)} s, its legs listed` + (m === 'hang' ? ', to be asked again' : ''), [most, j.more, t]);
      ok(t && t.state === 'settled' && t.res === 'won' && t.byScore && near(t.pnl, 600) && t.legs[0].v === 19, 'the result kept is shown', t);
      ok(['KXMVE-TWO', 'n:aaaaaa', 'KXMVE-BACK'].every(q => JSON.stringify(read().get(q)) === JSON.stringify(new Map(JSON.parse(file)).get(q))) && of(await get('/api/nba/bet-ledger'), 'n:aaaaaa').pnl === 150, 'and still kept, and in History');
    }); }
    ok(/bet_scored\.m_' \+ id/.test(/function nvLbDrop[\s\S]*?\n}/.exec(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'))[0]), 'a member taken out: their results by score go with their other files');
  } finally { require('./_rmdir')(dir); }
}
(async () => {
  for (const part of [unit, e2e, outage]) try { await part(); } catch (e) { fails++; console.log('FAIL ' + e.stack); }
  console.log(fails ? fails + ' FAILED' : 'ALL BET TRACKER CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
