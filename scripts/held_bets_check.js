#!/usr/bin/env node
// A Novig or ProphetX bet said on the same parlay on Whale Watcher (heldBets.js, betGames.js same, public/utils/mybets.js), off Pikkit's rows as it sends them. No network, no real key.
// Expected final line: "ALL HELD BETS CHECKS PASS"
const ok = (c, m) => { if (!c) { console.log('FAIL ' + m); process.exit(1); } console.log('ok   ' + m); };
const B = require('../betGames').create({}), H = require('../heldBets').create({ games: B.games, same: B.same }), MY = require('../public/utils/mybets.js');
const AT = Date.parse('2027-01-02T05:51:00Z'), G = (p, c, w) => ({ text: p, pick: p, stat: '', side: /^Under/.test(p) ? 'under' : 'over', line: undefined, codes: c, who: w }), bet = (legs, more) => ({ id: 'pk:novig-1', book: 'novig', lg: 'cbb', at: AT, stake: 249.99, x: 2.6375, outside: 'not one game', legs, ...more });
// what the bettors hold, as the page has it
const W = (book, lk, T, lg) => ({ book, lk, L: T.map((text, i) => ({ text, lg: Array.isArray(lg) ? lg[i] : lg })) });
const whale = W('kalshi', 'KXNCAAMBGAME-27JAN02ILLWIS-ILL,KXNCAAMBTOTAL-27JAN02ILLWIS-158,-KXNCAAMBSPREAD-27JAN02VANTENN-TENN5,KXNCAAMBTOTAL-27JAN02VANTENN-136', ['Illinois ML', 'Illinois/Wisconsin o157.5', 'Vanderbilt +4.5', 'Vanderbilt/Tennessee o135.5'], 'CBB');
const five = W('kalshi', 'KXNCAAMBGAME-27JAN02DAYDAV-DAV,' + whale.lk, ['Davidson ML'].concat(whale.L.map(x => x.text)), 'CBB');
const poly = W('poly', '-aec-nfl-was-jax-2027-01-02,aec-cbb-ill-wisc-2027-01-02', ['Jaguars ML', 'Illinois ML'], ['NFL', 'CBB']);
const prop = W('kalshi', 'KXNFLRSHYDS-27JAN02WASJAC-JACBTUTEN33-50,KXNFLGAME-27JAN02WASJAC-JAC', ['Bhayshul Tuten 50+ RUSH YDS', 'Jaguars ML'], 'NFL');
const all = [whale, five, poly, prop]; B.put(all.flatMap(b => b.L.map((leg, i) => ({ book: b.book, tk: b.lk.split(',')[i], leg }))));
const same = (b, w) => MY.sameParlay(MY.ready(b), MY.keysOf(w.L, w.lk));
const IW = ['ILL', 'WIS'], VT = ['VAN', 'TENN'], mine = [G('ILL · Moneyline', IW, 'ILL'), G('Over 157.5 · Total', IW), G('Over 135.5 · Total', VT), G('VAN +4.5 · Spread', VT, 'VAN')];
const [h] = H.of([bet(mine)]);
ok(same(h, whale) && h.usd === 249.99 && Math.abs(h.pays / h.usd - 2.6375) < 1e-9, `1. Max's Novig bet of 1-1 is #6b4d52's Kalshi parlay, its legs in another order (${h.alts.map(a => a[0]).join('; ')})`);
ok(!same(h, five) && MY.keysOf(five.L, five.lk).filter(k => h.alts.some(a => a.includes(k))).length === 4, '1. it is not the five-leg one, and four of that one\'s legs are his');
ok(same(H.of([bet([G('ILL · Winner', IW, 'ILL Winner WIS')].concat(mine.slice(1)))])[0], whale), '1. Pikkit\'s "Winner" is the moneyline');
ok(!same(H.of([bet(mine.slice(0, 3).concat(G('TENN -4.5 · Spread', VT, 'TENN')))])[0], whale) && !same(H.of([bet(mine.slice(0, 3).concat(G('VAN +5.5 · Spread', VT, 'VAN')))])[0], whale) && !same(H.of([bet(mine.slice(0, 2).concat(G('Under 135.5 · Total', VT), mine[3]))])[0], whale), '2. the other side, another number or the under is another bet');
ok(H.of([bet(mine, { at: AT + 3 * 86400000 })])[0].alts.every(a => !a.length), '2. a game over before the bet was made is not its game');
ok(H.of([bet([G('ILL · Moneyline', ['ILL', 'PUR'], 'ILL')])])[0].alts[0].length === 0 && H.of([bet([G('ILL · Moneyline', undefined, 'ILL')])])[0].alts[0].length === 0, '2. a game nobody listed has, or no codes: nothing is said');
ok(H.of([bet(mine, { res: 'won' }), bet(mine, { stake: 0 }), bet(mine, { book: 'kalshi' })]).length === 0, '2. a bet that is over, a note with no dollars and the other books are left out');
ok(same(H.of([bet([G('ILL · Moneyline', IW, 'ILL'), G('JAX · Moneyline', ['WSH', 'JAX'], 'JAX')])])[0], poly), '3. a parlay across two sports, on Polymarket, with the books\' codes unlike');
const tut = { text: 'over 49.5 rush yards', stat: 'rush yards', side: 'over', line: 49.5, who: 'Bhayshul Tuten Jr.' }, st = Date.parse('2027-01-02T21:30:00Z');
ok(same(H.of([bet([tut, G('JAX · Moneyline', ['WSH', 'JAX'], 'JAX')], { lg: 'nfl', outside: undefined, starts: st })])[0], prop) && H.of([bet([tut], { lg: 'nfl' })])[0].alts[0].length === 0 && H.of([bet([{ ...tut, st }], { lg: 'nfl' })])[0].alts[0].length === 1, '4. a player\'s leg, by the day its game starts; none where that is not known');
ok(!same(H.of([bet(mine, { dummy: 'GTWN · Winner' })])[0], whale), '4. one with a leg Pikkit keeps apart is not the whole parlay');
// the page's words
const J = { bets: [h], err: {} }; global.fetch = async u => ({ ok: true, json: async () => JSON.parse(JSON.stringify(J)), u: urls.push(u) }); const urls = [];
(async () => {
  const Y = MY(() => ({}), () => {}); await Y.load(); await Y.load(true);
  ok(Y.line('kalshi', 'KXMVE-1', whale.lk, whale.L).includes('You have $250 at 2.64x on Novig') && Y.each('kalshi', 'KXMVE-1', whale.lk, whale.L).one(0) === '', '5. "You have $250 at 2.64x on Novig", and its legs say nothing more');
  const e = Y.each('kalshi', 'KXMVE-2', five.lk, five.L); ok(!Y.line('kalshi', 'KXMVE-2', five.lk, five.L) && e.one(0) === '' && [1, 2, 3, 4].every(i => e.one(i).includes('You have $250')), '5. on the five-leg one, four legs are marked');
  ok(Y.some('kalshi', 'KXMVE-2', five.lk, five.L).includes('$250 on 1 other parlay') && /[?&]sync=1/.test(urls[0]) && !/sync/.test(urls[1]), '5. said before a bet too; Pikkit is asked as the page opens, not at each look');
  console.log('ALL HELD BETS CHECKS PASS');
})();
