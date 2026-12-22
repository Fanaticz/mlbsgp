'use strict';
// The model against what happened (Max, 12-18: "What else can we add", then "1) yes": a check of whether our fair
// chances are right). Every slip the scans priced and the box scores settled, at its last reading before the start:
// the chance we gave it beside how often it hit. By chance band, sport, build, number of legs, the r, and the EV it
// showed; and each leg by itself, so a leg's fair value and the correlation are told apart.
//
//   calibrate(rows) -> { slips, n, all, byP, byLg, byBuild, byLegs, byR, byEv, byRPlay, legs: { n, all, byP, byStat } }
//
// rows: scanDb.calibRows: { lg, day, player, team, game, build, legs: [{ s, l, d, t }], res: 'won' | 'lost',
//   got: [{ hit } | null], p, r, x, book, at, legs_p, last }
//   last: false is another book's reading of a slip already given: the EV tables read it, nothing else does.
// Reads only, and pure: no database here (the check runs it on made-up rows).
//
// A line: { k, n, exp, hit, pred, real, z }. pred: the average chance we gave; real: the share that hit; z: how many
// standard errors real sits from pred. Slips of one game stand or fall together (ten slips on one player's points are
// close to one bet), so the error is counted by game, not by slip: each game's hits less its expected hits, squared.
// |z| under 2 is noise.

const P_EDGES = [0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5];
const P_NAMES = ['under 5%', '5 to 10%', '10 to 15%', '15 to 20%', '20 to 30%', '30 to 40%', '40 to 50%', '50% and up'];
const LEG_EDGES = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
const LEG_NAMES = ['under 20%', '20 to 30%', '30 to 40%', '40 to 50%', '50 to 60%', '60 to 70%', '70 to 80%', '80% and up'];
// (0.35 and up was one band until 12-18: over half the slips. Split so a strong r, 0.70 and up, is read by itself: the
// play rating takes no notch off for one, Max: "take the ding off for strong r", then "Can you go review the data?")
const R_EDGES = [-0.1, 0, 0.1, 0.2, 0.35, 0.5, 0.7];
const R_NAMES = ['r under -0.10', '-0.10 to 0', '0 to 0.10', '0.10 to 0.20', '0.20 to 0.35', '0.35 to 0.50', '0.50 to 0.70', '0.70 and up'];
const EV_EDGES = [-0.05, 0, 0.03, 0.08];
const EV_NAMES = ['under -5%', '-5 to 0%', '0 to +3%', '+3 to +8%', '+8% and up'];
const band = (v, edges) => { let i = 0; while (i < edges.length && v >= edges[i]) i++; return i; };

const acc = () => ({ n: 0, exp: 0, hit: 0, cl: new Map(), alt: 0, altN: 0, ev: 0, pay: 0 });
function add(a, p, y, cluster) {
  a.n++; a.exp += p; a.hit += y;
  a.cl.set(cluster, (a.cl.get(cluster) || 0) + y - p);
}
const r4 = v => Math.round(v * 10000) / 10000;
function line(k, a, more) {
  let v = 0;
  for (const d of a.cl.values()) v += d * d;
  const o = { k, n: a.n, exp: Math.round(a.exp * 10) / 10, hit: a.hit, pred: a.n ? r4(a.exp / a.n) : null, real: a.n ? r4(a.hit / a.n) : null,
    games: a.cl.size, z: a.cl.size >= 5 && v > 0 ? Math.round((a.hit - a.exp) / Math.sqrt(v) * 100) / 100 : null };
  return more ? Object.assign(o, more(a)) : o;
}
const lines = (map, order, more) => [...map.entries()].sort(order || ((x, y) => y[1].n - x[1].n)).map(([k, a]) => line(k, a, more));
const into = (map, k) => { let a = map.get(k); if (!a) map.set(k, a = acc()); return a; };
const banded = (names, more) => { const m = new Map(names.map(k => [k, acc()])); return { m, out: () => lines(m, () => 0, more).filter(l => l.n) }; };

const legKey = L => String((L && (L.t || [L.s, L.l, L.d].join(':'))) || '').toLowerCase();
// One slip a game day, whichever books listed it: a slip of other players' or a game's legs is kept under each book's
// own key (server.js nvDbNote), so it is known here by its sport, day, player and legs' words.
const slipKey = o => [o.lg, o.day, String(o.player || '').toLowerCase(), (o.legs || []).map(legKey).sort().join('|')].join('~');
const gameOf = o => [o.lg, o.day, String(o.game || o.team || o.player || '').toLowerCase()].join('~');

function calibrate(rows) {
  // A slip with a leg that has no result (a push, a tied half, a leg not found) is left out, lost ones too: where its
  // other legs won it has no result and is never here, so the ones that lost made its build look worse than it is (12-22).
  const whole = o => !Array.isArray(o.got) || !o.got.length || o.got.every(g => g && typeof g.hit === 'boolean');
  rows = (rows || []).filter(o => o && (o.res === 'won' || o.res === 'lost') && o.p > 0 && o.p < 1 && whole(o));
  // the newest reading of a slip stands for it; the EV tables take each book's
  const one = new Map(), perBook = new Map();
  for (const o of rows) {
    const k = slipKey(o), had = one.get(k);
    if (o.last === false) { /* a book's own reading: the EV tables' alone */ }
    else if (!had || (o.at || 0) > (had.at || 0)) one.set(k, o);
    if (o.x > 1) { const kb = k + '~' + o.book, h2 = perBook.get(kb); if (!h2 || (o.at || 0) > (h2.at || 0)) perBook.set(kb, o); }
  }
  const all = acc(), byP = banded(P_NAMES), byLg = new Map(), byBuild = new Map(), byLegs = new Map();
  const alt = a => ({ indep: a.altN ? r4(a.alt / a.altN) : null });
  const byR = banded(R_NAMES, alt), rAll = acc();
  const legSeen = new Map();
  for (const o of one.values()) {
    const y = o.res === 'won' ? 1 : 0, g = gameOf(o), legs = Array.isArray(o.legs) ? o.legs : [];
    add(all, o.p, y, g);
    add(byP.m.get(P_NAMES[band(o.p, P_EDGES)]), o.p, y, g);
    add(into(byLg, o.lg || '?'), o.p, y, g);
    add(into(byBuild, (o.lg || '?') + ' · ' + (o.build || '?')), o.p, y, g);
    add(into(byLegs, legs.length + ' legs'), o.p, y, g);
    // The r: the slip's chance with the legs taken as unrelated (their chances multiplied) beside ours and the result.
    // Where the result sits nearer ours, the r is earning its place.
    const lp = Array.isArray(o.legs_p) ? o.legs_p : [];
    if (Number.isFinite(o.r) && legs.length >= 2 && lp.length === legs.length && lp.every(p => p > 0 && p < 1)) {
      const ind = lp.reduce((t, p) => t * p, 1);
      for (const a of [byR.m.get(R_NAMES[band(o.r, R_EDGES)]), rAll]) { add(a, o.p, y, g); a.alt += ind; a.altN++; }
    }
    // each leg of a player's (or a pair's, or a game's) slips once a day, at its newest reading
    const got = Array.isArray(o.got) ? o.got : [];
    legs.forEach((L, i) => {
      const p = lp[i], h = got[i];
      if (!(p > 0 && p < 1) || !h || typeof h.hit !== 'boolean' || h.push) return;
      const k = [o.lg, o.day, String(o.player || '').toLowerCase(), legKey(L)].join('~'), had = legSeen.get(k);
      if (!had || (o.at || 0) > had.at) legSeen.set(k, { at: o.at || 0, p, y: h.hit ? 1 : 0, g, stat: String(L.s || '?'), side: /under|no/i.test(String(L.d || '')) ? 'Under' : 'Over', lg: o.lg });
    });
  }
  const lAll = acc(), lP = banded(LEG_NAMES), lStat = new Map();
  for (const L of legSeen.values()) {
    add(lAll, L.p, L.y, L.g);
    add(lP.m.get(LEG_NAMES[band(L.p, LEG_EDGES)]), L.p, L.y, L.g);
    add(into(lStat, (L.lg || '?') + ' · ' + L.stat + ' ' + L.side), L.p, L.y, L.g);
  }
  // The EV a slip showed on a book, and what one unit on every such slip returned at that price. This is the table
  // that says whether a +EV slip is one: the slips our chance is too high on are the ones that show the most EV.
  const money = a => ({ ev: a.n ? r4(a.ev / a.n) : null, roi: a.n ? r4(a.pay / a.n - 1) : null });
  const byEv = banded(EV_NAMES, money);
  // The plays (a slip a book showed at 0% EV or better) by their r: whether a play that leans on a strong r pays as one.
  const byRPlay = banded(R_NAMES, money);
  for (const o of perBook.values()) {
    const y = o.res === 'won' ? 1 : 0, ev = o.p * o.x - 1, a = byEv.m.get(EV_NAMES[band(ev, EV_EDGES)]);
    add(a, o.p, y, gameOf(o)); a.ev += ev; a.pay += y * o.x;
    if (ev >= 0 && Number.isFinite(o.r)) { const b = byRPlay.m.get(R_NAMES[band(o.r, R_EDGES)]); add(b, o.p, y, gameOf(o)); b.ev += ev; b.pay += y * o.x; }
  }
  return { slips: rows.filter(o => o.last !== false).length, n: one.size, all: line('All slips', all), byP: byP.out(), byLg: lines(byLg), byBuild: lines(byBuild), byLegs: lines(byLegs, (x, y) => (x[0] < y[0] ? -1 : 1)),
    byR: byR.out().concat(rAll.n ? [line('All with an r', rAll, alt)] : []), byEv: byEv.out(), byRPlay: byRPlay.out(),
    legs: { n: legSeen.size, all: line('All legs', lAll), byP: lP.out(), byStat: lines(lStat).filter(l => l.n >= 20) } };
}
module.exports = { calibrate, slipKey };
