// Which games the other books' prices are read ahead for (pkWindow.js). No server, no network.
//   node scripts/pk_window_check.js
const W = require('../pkWindow');
let n = 0, bad = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log('FAIL: ' + what); } };
const H = 3600e3, D = 24 * H, at = s => Date.parse(s);
// NBA: Wednesday noon ET, no game today, one Thursday 6:05 PM CT and one Friday
let now = at('2026-12-09T17:00:00Z');
let thu = at('2026-12-11T00:05:00Z'), thuLate = at('2026-12-11T03:30:00Z'), fri = at('2026-12-12T00:00:00Z');
let e = W.until('nba', [thu, thuLate, fri], now);
ok(e >= thuLate && e < fri, 'NBA, none tonight: the next day\'s games are read, the day after\'s are not');
ok(W.until('nba', [now + 3 * H, thu], now) === now + 12 * H, 'NBA, a game tonight: the games within 12 hours only');
ok(W.until('nba', [now + 5 * D], now) === 0, 'NBA: a game five days out is not read');
ok(W.until('nba', [], now) === 0 && W.until('nba', [now - H], now) === 0, 'no game ahead: nothing');
ok(W.until('cbb', [thu], now) >= thu, 'another league goes by the NBA\'s rule');
// NFL: Tuesday, the week is Thursday to Monday night
now = at('2026-12-08T18:00:00Z');   // Tuesday
const tnf = at('2026-12-11T01:15:00Z'), sun = at('2026-12-13T18:00:00Z'), mnf = at('2026-12-15T01:15:00Z'), tnf2 = at('2026-12-18T01:15:00Z');
e = W.until('nfl', [tnf, sun, mnf, tnf2], now);
ok(e >= mnf && e < tnf2, 'NFL on a Tuesday: Thursday\'s, Sunday\'s and Monday\'s games, not the next Thursday\'s');
now = at('2026-12-14T20:00:00Z');   // Monday afternoon
e = W.until('nfl', [mnf, tnf2], now);
ok(e >= mnf && e < tnf2, 'NFL on a Monday: Monday night\'s game, not next week\'s Thursday');
now = at('2026-12-15T12:00:00Z');   // Tuesday, after Monday night
e = W.until('nfl', [tnf2, tnf2 + 3 * D], now);
ok(e >= tnf2 + 3 * D, 'NFL the next Tuesday: the new week\'s games');
ok(W.until('nfl', [now + 9 * D], now) === 0, 'NFL: nothing over a week out');
now = at('2026-12-13T15:00:00Z');   // Sunday morning
e = W.until('nfl', [sun, mnf, tnf2], now);
ok(e >= mnf && e < tnf2, 'NFL on a Sunday: through Monday night');
console.log(bad ? bad + ' of ' + n + ' FAILED' : 'pk_window_check: ' + n + ' checks · PASS');
process.exit(bad ? 1 : 0);
