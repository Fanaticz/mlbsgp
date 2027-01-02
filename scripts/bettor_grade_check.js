#!/usr/bin/env node
// A bettor's letter grade (bettorGrade.js): off the money alone. No network, no real key. Expected final line: "ALL BETTOR GRADE CHECKS PASS"
const G = require('../bettorGrade'), ok = (c, m) => { if (!c) { console.log('FAIL ' + m); process.exit(1); } console.log('ok   ' + m); };
const g = (profit, risked, done, best, more = {}) => G.of({ bets: done, staked: risked, risked, profit, done, out: 0, ...more }, { done, best: best === undefined ? profit / 4 : best, bot: more.bot }, 2);
ok(g(33868, 21301, 10).g === 'A+' && g(3000, 30000, 20).g === 'B', '1. a big ROI and a lot won is an A+; $3,000 on $30,000 a B');
ok(g(40000, 100000, 15).at > g(12000, 12000, 15).at, '1. $40,000 won at 40% on a lot of money beats $12,000 at 100%');
ok(g(1, 1000, 50).g === 'C-' && g(-1, 1000, 50).g === 'D+' && g(0, 1000, 50).g === 'D+', '1. up a dollar is a C-, down one a D+');
ok(g(-169370, 449230, 12).g === 'F' && g(-47742, 300000, 12).g === 'F' && g(-300, 20000, 12).g === 'D+', '1. a whale that loses is an F: size does not help it');
ok(g(9000, 9000, 4).g === 'New' && g(9000, 9000, 4).at === undefined && g(9000, 0, 9).g === 'New' && G.of({ bets: 1, risked: 0, profit: 0 }, null).g === 'New' && G.of(null) === null, '2. under 5 finished parlays, no score or nothing over: no letter');
ok(g(33868, 21301, 9).g === 'A' && g(33868, 21301, 9).cap === 'few', '2. an A+ takes 10');
ok(g(50758, 72000, 12, 60000).g === 'B' && g(50758, 72000, 12, 60000).cap === 'one' && g(20, 2000, 12, 900).g === 'C-', '2. one win that made all the profit: B at most, and it lifts nobody');
ok(g(50758, 72000, 12, 0.6 * 50758).g === 'A+' && g(50758, 72000, 12, 0.9 * 50758).g === 'A-' && g(50758, 72000, 12, 0.96 * 50758).g === 'B+' && g(50758, 72000, 12, 0.99 * 50758).g === 'B+' && !g(50758, 72000, 12, 0.6 * 50758).cap, '2. most of it from one win comes off a little at a time, with no step at the end');
ok(G.of({ bets: 11, staked: 2e4, risked: 2e4, profit: -18050, done: 2, out: 9 }, null, 2).g === 'F' && G.of({ bets: 5, staked: 2e4, risked: 2e4, profit: 9000, done: 3, out: 2, best: 9000 }, { done: 1, best: 10 }, 2).cap === 'one', '2. a cashed out parlay is a finished one, for the count and for the best win');
ok(g(5000, 9000, 50, 900, { bets: 2000 }).g === 'Shared' && g(5000, 9000, 50, 900, { bot: 424 }).g === 'Shared' && g(5000, 9000, 50, 900, { bets: 1300, bot: 130 }).g !== 'Shared', '3. 1,000 bets a day, or 400 in an hour, is many people on one ID; a plain bot has a grade');
const run = [g(33868, 21301, 10), g(33868, 21301, 9), g(8128, 270000, 20), g(1, 1000, 50), g(-1, 1000, 50), g(-5000, 20000, 12), g(-169370, 449230, 12)].map(x => x.at);
ok(run.every((x, i) => !i || run[i - 1] > x), `4. sorted by letter, then by how good (${run})`);
ok(JSON.stringify(G.of({ bets: 9, staked: 9e3, risked: 9e3, profit: 4e3, done: 9 }, { done: 9, best: 900, edge: 0.3, label: 'sharp' }, 2)) === JSON.stringify(G.of({ bets: 9, staked: 9e3, risked: 9e3, profit: 4e3, done: 9 }, { done: 9, best: 900, edge: -0.3, label: 'no' }, 2)), '5. our FV is not in it');
console.log('ALL BETTOR GRADE CHECKS PASS');
