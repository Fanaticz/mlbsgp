'use strict';
// The model against what happened (Max, 12-18: "What else can we add", then "1) yes": a check of whether our fair
// chances are right). Every slip the scans priced and the box scores settled, at its last reading before the start:
// the chance we gave it beside how often it hit. By chance band, sport, build, number of legs, the r, and the EV it
// showed; and each leg by itself, so a leg's fair value and the correlation are told apart.
//
//   calibrate(rows) -> { slips, n, all, byP, byLg, byBuild, byVer, byLegs, byR, byEv, byRPlay, plays, vs, legs: { n, all, byP, byStat } }
//
// rows: scanDb.calibRows: { lg, day, player, team, game, build, legs: [{ s, l, d, t }], res: 'won' | 'lost',
//   got: [{ hit } | null], p, r, x, book, at, legs_p, pv, last }
//   pv: which pricing made the reading (pricingVersion.js); 'before 12-24' for the ones kept before it was written down.
//   last: false is another book's reading of a slip already given: the EV tables read it, nothing else does.
//   firsts: [{ book, p, x, at }], on the newest reading: each book's first reading of the slip at +3% EV or better. Only
//   `plays` reads it.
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
// A play: a slip a book showed at +3% EV or better, what Builds counts as one (scanDb.buildStats). scanDb.calibRows reads
// this number too.
const PLAY_EV = 0.03;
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

// Our chance against another on the same slips (12-22, Max: "Add"): the legs with no r, or what a book's price says.
//   { k, n, games, ours, other, z, w, pm }
// ours, other: the log loss, slip by slip (lower is better). A book's price carries its cut, so that is taken off first, as
// one step in log-odds over all its slips (cut: true): the best its price could do. z: how far ours is ahead, by game.
// w: our share in the mix of the two that fits what happened best (in log-odds, any one step for the cut): 1, the other
// adds nothing to ours; 0, ours adds nothing to it. pm: about 95% either way. Both null on too few games.
const VS_SLIPS = 200, VS_GAMES = 30;
const lgt = p => { const q = Math.min(1 - 1e-4, Math.max(1e-4, p)); return Math.log(q / (1 - q)); };
const loss = (t, y) => Math.log(1 + Math.exp(y ? -t : t));   // t: log-odds
function versus(k, rows, cut) {   // rows: [our chance, the other's, 1 or 0, game]
  const n = rows.length, T = rows.map(o => { const b = lgt(o[1]); return [lgt(o[0]) - b, b, o[2], o[3]]; });
  // chance = 1 / (1 + e^-(b + c + w * (ours - b))), by Newton's steps; free: w fitted too, else 0
  const fit = free => {
    let c = 0, w = 0;
    for (let it = 0; it < 50; it++) {
      let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
      for (const [d, b, y] of T) { const q = 1 / (1 + Math.exp(-(b + c + w * d))), v = q * (1 - q); g0 += y - q; g1 += (y - q) * d; h00 += v; h01 += v * d; h11 += v * d * d; }
      const det = h00 * h11 - h01 * h01;
      if (!(h00 > 1e-9) || (free && !(det > 1e-9 * h00 * h00))) return null;
      const s0 = free ? (h11 * g0 - h01 * g1) / det : g0 / h00, s1 = free ? (h00 * g1 - h01 * g0) / det : 0;
      c += s0; w += s1;
      if (!Number.isFinite(c + w) || Math.abs(c) > 20 || Math.abs(w) > 50) return null;
      if (Math.abs(s0) + Math.abs(s1) < 1e-9) return { c, w, h00, h01, det };
    }
    return null;
  };
  const off = cut ? fit(false) : { c: 0 };
  if (!n || !off) return null;
  let ours = 0, other = 0;
  const D = T.map(([d, b, y]) => { const a = loss(b + d, y), o = loss(b + off.c, y); ours += a; other += o; return o - a; });
  const mu = (other - ours) / n, cl = new Map();
  T.forEach((t, i) => cl.set(t[3], (cl.get(t[3]) || 0) + D[i] - mu));
  let v = 0;
  for (const s of cl.values()) v += s * s;
  const enough = n >= VS_SLIPS && cl.size >= VS_GAMES, f = enough ? fit(true) : null;
  let pm = null;
  if (f) {   // the error on w, each game's slips taken together
    const S = new Map();
    for (const [d, b, y, g] of T) { const e = y - 1 / (1 + Math.exp(-(b + f.c + f.w * d))); S.set(g, (S.get(g) || 0) + e * (f.h00 * d - f.h01) / f.det); }
    let s2 = 0;
    for (const s of S.values()) s2 += s * s;
    pm = 1.96 * Math.sqrt(s2);
  }
  return { k, n, games: cl.size, ours: r4(ours / n), other: r4(other / n), z: enough && v > 0 ? Math.round(mu * n / Math.sqrt(v) * 100) / 100 : null,
    w: f ? Math.round(f.w * 100) / 100 : null, pm: pm == null ? null : Math.round(pm * 100) / 100 };
}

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
  const all = acc(), byP = banded(P_NAMES), byLg = new Map(), byBuild = new Map(), byVer = new Map(), byLegs = new Map();
  const alt = a => ({ indep: a.altN ? r4(a.alt / a.altN) : null });
  const byR = banded(R_NAMES, alt), rAll = acc();
  const legSeen = new Map(), noR = [], priced = new Map();   // versus()'s rows: the legs multiplied; each book's price
  for (const o of one.values()) {
    const y = o.res === 'won' ? 1 : 0, g = gameOf(o), legs = Array.isArray(o.legs) ? o.legs : [];
    add(all, o.p, y, g);
    add(byP.m.get(P_NAMES[band(o.p, P_EDGES)]), o.p, y, g);
    add(into(byLg, o.lg || '?'), o.p, y, g);
    add(into(byBuild, (o.lg || '?') + ' · ' + (o.build || '?')), o.p, y, g);
    add(into(byVer, o.pv || 'before 12-24'), o.p, y, g);
    add(into(byLegs, legs.length + ' legs'), o.p, y, g);
    // The r: the slip's chance with the legs taken as unrelated (their chances multiplied) beside ours and the result.
    // Where the result sits nearer ours, the r is earning its place.
    const lp = Array.isArray(o.legs_p) ? o.legs_p : [];
    if (Number.isFinite(o.r) && legs.length >= 2 && lp.length === legs.length && lp.every(p => p > 0 && p < 1)) {
      const ind = lp.reduce((t, p) => t * p, 1);
      noR.push([o.p, ind, y, g]);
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
    if (!priced.has(o.book)) priced.set(o.book, []);
    priced.get(o.book).push([o.p, 1 / o.x, y, gameOf(o)]);
    add(a, o.p, y, gameOf(o)); a.ev += ev; a.pay += y * o.x;
    if (ev >= 0 && Number.isFinite(o.r)) { const b = byRPlay.m.get(R_NAMES[band(o.r, R_EDGES)]); add(b, o.p, y, gameOf(o)); b.ev += ev; b.pay += y * o.x; }
  }
  // The plays by themselves (12-26, Max: "Sure. If it'll help"): most slips priced are far under 0% EV and nobody bets
  // them, so the check over all of them says little about the ones that get bet. first: each play once a book, at the
  // price and chance it had when that book first showed it at +3%. last: the ones still at +3% at the last reading.
  // pm: about 95% either way on the return, a game's plays taken together; gz: how many standard errors the return is
  // from the EV shown. Both null on under five games.
  const pMoney = a => {
    let v = 0;
    for (const d of a.mcl.values()) v += d * d;
    const m = money(a), se = a.mcl.size >= 5 && v > 0 ? Math.sqrt(v) / a.n : null;
    return Object.assign(m, { pm: se ? r4(1.96 * se) : null, gz: se ? Math.round((a.pay - a.n - a.ev) / a.n / se * 100) / 100 : null });
  };
  const pAcc = () => Object.assign(acc(), { mcl: new Map() });
  const pInto = (m, k) => { let a = m.get(k); if (!a) m.set(k, a = pAcc()); return a; };
  const pAdd = (a, o, y, g) => { add(a, o.p, y, g); a.ev += o.p * o.x - 1; a.pay += y * o.x; a.mcl.set(g, (a.mcl.get(g) || 0) + (y - o.p) * o.x); };
  const firsts = new Map();   // slip and book -> its first reading as a play (a slip can be kept under two keys: the earlier)
  for (const o of rows) for (const f of (o.last === false ? null : o.firsts) || []) {
    if (!(f.p > 0 && f.p < 1 && f.x > 1)) continue;
    const k = slipKey(o) + '~' + f.book, had = firsts.get(k);
    if (!had || f.at < had.f.at) firsts.set(k, { f, o });
  }
  const pf = pAcc(), pl = pAcc(), pEv = new Map(EV_NAMES.slice(-2).map(k => [k, pAcc()])), pBook = new Map(), pLg = new Map(), pBuild = new Map();
  for (const { f, o } of firsts.values()) {
    const y = o.res === 'won' ? 1 : 0, g = gameOf(o);
    for (const a of [pf, pInto(pEv, EV_NAMES[f.p * f.x - 1 >= 0.08 ? 4 : 3]), pInto(pBook, f.book), pInto(pLg, o.lg || '?'), pInto(pBuild, (o.lg || '?') + ' · ' + (o.build || '?'))]) pAdd(a, f, y, g);
  }
  for (const o of perBook.values()) if (o.p * o.x - 1 >= PLAY_EV) pAdd(pl, o, o.res === 'won' ? 1 : 0, gameOf(o));
  const plays = { at: PLAY_EV, first: line('When first shown', pf, pMoney), last: line('At the last reading', pl, pMoney),
    byEv: lines(pEv, () => 0, pMoney).filter(l => l.n), byBook: lines(pBook, null, pMoney), byLg: lines(pLg, null, pMoney), byBuild: lines(pBuild, null, pMoney) };
  const vs = [versus('No r', noR, false), ...[...priced.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, l]) => versus(k, l, true))].filter(Boolean);
  return { slips: rows.filter(o => o.last !== false).length, n: one.size, all: line('All slips', all), byP: byP.out(), byLg: lines(byLg), byBuild: lines(byBuild), byVer: lines(byVer), byLegs: lines(byLegs, (x, y) => (x[0] < y[0] ? -1 : 1)),
    byR: byR.out().concat(rAll.n ? [line('All with an r', rAll, alt)] : []), byEv: byEv.out(), byRPlay: byRPlay.out(), plays, vs,
    legs: { n: legSeen.size, all: line('All legs', lAll), byP: lP.out(), byStat: lines(lStat).filter(l => l.n >= 20) } };
}
module.exports = { calibrate, slipKey, PLAY_EV };
