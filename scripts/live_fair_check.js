#!/usr/bin/env node
// The live FV of a parlay with a game on (liveFair.js), and the "Has both sides" label (bettorViews.js bothSides). No network, no key.
//   1. The product of the legs' no-vig prices; what has none, and why. 2. One read at most every 8 seconds, off 150 legs at most; an old read says nothing. 3. Both sides of a leg.
// Expected final line: "ALL LIVE FAIR CHECKS PASS"
const LF = require('../liveFair.js'), ok = (c, m) => { if (!c) { console.log('FAIL ' + m); process.exit(1); } console.log('ok   ' + m); };
const devig = (a, b) => [a / (a + b), b / (a + b)], m = (ticker, b, a, x) => Object.assign({ ticker, status: 'active', result: '', yes_bid_dollars: String(b), yes_ask_dollars: String(a) }, x);
const SUNS = 'KXNBAGAME-26DEC31NYKPHX-PHX', CIN = 'KXNFLGAME-26DEC31BALCIN-CIN', BAL = 'KXNFLGAME-26DEC31BALCIN-BAL', TOT = 'KXNFLTOTAL-26DEC31BALCIN-66', LAL = 'KXNBAGAME-26DEC31LALDAL-LAL', NYR = 'KXNHLGAME-26DEC31NYRWSH-NYR', CBA = 'KXCBAGAME-27JAN030635GLLSHAD-SHA';
(async () => {
  const M = l => new Map(l.map(x => [x.ticker, x])), say = (lk, l, more) => LF.price(Object.assign({ lk, misses: 0 }, more), M(l), devig), near = (a, b) => Math.abs(a - b) < 1e-9;
  const two = [m(SUNS, 0.9, 0.92), m(CIN, 0.59, 0.61)];
  ok(near(say(SUNS + ',' + CIN, two).p, 0.92 / 1.02 * (0.61 / 1.02)), '1. two games: the two no-vig prices multiplied');
  ok(near(say(SUNS + ',-' + CIN, two).p, 0.92 / 1.02 * (0.41 / 1.02)), '1. a No leg is the other side of its market');
  ok(near(say(LAL + ',' + CIN, [m(LAL, 0, 0, { status: 'finalized', result: 'yes' }), two[1]]).p, 0.61 / 1.02), '1. a leg won is out of it');
  ok(say(LAL + ',' + CIN, [m(LAL, 0, 0, { status: 'finalized', result: 'no' }), two[1]]).why === 'a leg has lost' && near(say('-' + LAL + ',' + CIN, [m(LAL, 0, 0, { status: 'finalized', result: 'no' }), two[1]]).p, 0.61 / 1.02), '1. a leg lost, and a No that won');
  ok(/one game/.test(say(CIN + ',' + TOT, [two[1], m(TOT, 0.5, 0.52)]).why) && near(say(CIN + ',' + TOT, [two[1], m(TOT, 1, 1, { status: 'determined', result: 'yes' })]).p, 0.61 / 1.02), '1. two legs of one game: none, until one of them is settled');
  ok(/too wide$/.test(say(SUNS + ',' + CIN, [two[0], m(CIN, 0.5, 0.56)]).why) && /wide together/.test(say(SUNS + ',' + CIN, [two[0], m(CIN, 0.01, 0.02)]).why) && /wide/.test(say(SUNS + ',' + CIN, [two[0], m(CIN, 0, 1)]).why), '1. a wide leg, a 1 to 2 cent leg, an empty book: none');
  ok(say(SUNS + ',' + CIN, [m(SUNS, 0.99, 1), two[1]]).p > 0.58, '1. a leg all but won, with nobody selling, still counts');
  ok(/closed/.test(say(SUNS + ',' + CIN, [two[0], m(CIN, 0.5, 0.52, { status: 'inactive' })]).why) && /not read/.test(say(SUNS + ',' + CIN, [two[0]]).why) && /not read/.test(say(SUNS + ',' + CIN, [two[0], { ticker: CIN, status: 'active', result: '' }]).why), '1. a market paused, not read, or with no price: none');
  ok(/protection/.test(say('KXNBAPTSPROT-26DEC31NYKPHX-PHXX1-20,' + CIN, two).why) && /missed/.test(say(SUNS + ',' + CIN, two, { misses: 1 }).why) && /not on one game/.test(say('KXNBA-27-PHX,' + CIN, [m('KXNBA-27-PHX', 0.1, 0.11), two[1]]).why), '1. player protection, a pick with a miss allowed, a title winner: none');
  ok(LF.gameOf(CBA) === '27JAN03GLLSHAD' && LF.gameOf(CIN) === LF.gameOf(TOT) && LF.gameOf('KXNBA-27-PHX') === null, '1. the game off a ticker, with its hour or without');

  let t = 1e6, asked = [], down = false;
  const V = LF.create({ now: () => t, devig, get: async l => { asked.push(l); if (down) throw new Error('429'); return two.concat(m(NYR, 0.5, 0.52)); } }), c = { t: 'A', lk: SUNS + ',' + CIN }, same = { t: 'S', lk: CIN + ',' + TOT };
  const a = await V.of([same, c]); ok(a.fv.A && /one game/.test(a.why.S) && a.at === t && asked.length === 1 && asked[0].join() === [SUNS, CIN].join(), `2. one read, and a parlay that can have none is not asked about (${JSON.stringify(a)})`);
  t += 5000; const b = await V.of([c]); ok(asked.length === 1 && b.now - b.at === 5000, '2. five seconds on: the same read, and its age');
  t += 4000; await Promise.all([V.of([c]), V.of([c])]); ok(asked.length === 2, '2. nine seconds on: one new read for two who ask');
  down = true; t += 9000; const d = await V.of([c]); ok(d.fv.A && asked.length === 3 && d.now - d.at === 9000, '2. a read refused: the last one stands, at its own age');
  t += 5000; await V.of([c]); ok(asked.length === 3, '2. and nothing is asked for a while'); t += 8000; const e = await V.of([c]); ok(!e.fv.A && /not being read/.test(e.why.A), '2. over 20 seconds old it says nothing');
  down = false; t += 60000; const many = Array.from({ length: 200 }, (_, i) => ({ t: 'P' + i, lk: `KXNBAGAME-26DEC31AAA${String.fromCharCode(65 + i % 26)}${String.fromCharCode(65 + Math.floor(i / 26))}B-X,${CIN}` })); await V.of(many); ok(asked[asked.length - 1].length === 150 && asked[asked.length - 1][1] === CIN, '2. 150 legs a read at most, the first parlays first');

  const B = require('../bettorViews.js').create({ log: () => {}, ask: async () => null, legText: () => ({}), last: () => null, tell: async () => {} }), T = Math.floor(Date.now() / 1000);
  const P = (t_, tk, id, paid) => ({ book: 'kalshi', t: t_, tk, misses: 0, start: T - 9, legs: tk.split(',').map(x => ({ tk: x.replace(/^-/, ''), no: x[0] === '-', settle: null })), L: tk.split(',').map(x => ({ text: x.split('-').pop(), lg: 'X', tk: x, start: T - 9 })), bets: [{ id, me: false, ts: T, k: 2 * paid, paid, strong: 1 }] });
  B.S.open = [P('a', SUNS + ',' + CIN, 'x', 6663), P('b', SUNS + ',' + BAL, 'x', 6118), P('c', LAL + ',' + CIN, 'y', 5000), P('d', LAL + ',' + BAL, 'z', 5000), P('e', TOT + ',' + LAL, 'w', 5000), P('f', '-' + TOT + ',' + SUNS, 'w', 400), P('g', '-' + TOT + ',' + NYR, 'w', 200)];
  const got = Object.fromEntries(B.view(false).bets.map(b_ => [b_.t, b_.both]));
  ok(got.a && got.a.usd === 6118 && got.a.n === 1 && got.a.text === 'BAL' && got.b && got.b.text === 'CIN', `3. Suns + Bengals and Suns + Ravens under one ID: both are marked (${JSON.stringify(got.a)})`);
  B.S.scores = { 'kalshi/x': { bot: 77 } }; ok(B.view(false).bets.filter(b_ => b_.bot).map(b_ => b_.t).sort().join() === 'a,b', '3. a bot is called one'); ok(B.liveOnes(50, []).map(x_ => x_.t).slice(-2).sort().join() === 'a,b', '3. the live parlays only bots hold are read last'); B.S.scores = {};
  ok(!got.c && !got.d, '3. two IDs on the two sides: neither is'); ok(got.e && got.e.usd === 600 && got.e.n === 2 && got.e.text === '66', '3. Over and its No, two small ones added up');
  B.S.open = B.S.open.slice(); B.S.open[5] = P('f', '-' + TOT + ',' + SUNS, 'w', 100);   // (a read makes every parlay new)
  ok(!B.view(false).bets.find(b_ => b_.t === 'e').both, '3. under a tenth of the bet: not said'); ok(B.view(false).bets.length === 5, '3. nothing is taken off the list');
  B.S.open = B.S.open.concat(P('big', SUNS + ',' + NYR, 'v', 5001)); B.S.open[B.S.open.length - 1].bets[0].ts = T - 999; ok(B.liveOnes(50, ['g']).map(x => x.t).join() === 'g,a,b,c,d,e,big,f', '3. the opened one, then $5,000 and up however old, then the rest'); B.S.open.pop();
  ok(B.liveOnes(5000, ['g']).map(x => x.t).join() === 'g,a,b,c,d,e' && !B.liveOnes(6500, []).some(x => x.t !== 'a'), '3. the live parlays to read: the one opened first, then the size asked for');
  const nm = i => `KXNBATOTAL-26DEC31${'ABCDEFGHIJ'[i % 10]}AA${'ABCDEFGHIJ'[Math.floor(i / 10) % 10]}BB-`; B.S.open = Array.from({ length: 13000 }, (_, i) => P('b' + i, `${i % 3 ? '' : '-'}${nm(i)}${i % 7},${nm(i + 1)}${i % 5},${nm(i + 3)}1`, i % 2 ? 'bot' : 'p' + i, 1000 + i));
  const s0 = Date.now(), n = B.view(false).bets.length, s1 = Date.now(); B.view(false); B.liveOnes(1000, []); const s2 = Date.now(); ok(n && s1 - s0 < 1500 && s2 - s1 < 800, `3. 13,000 open parlays, half of them one bot's: ${s1 - s0} ms, then ${s2 - s1} ms`);
  console.log('ALL LIVE FAIR CHECKS PASS');
})().catch(e => { console.log(e.stack); process.exit(1); });
