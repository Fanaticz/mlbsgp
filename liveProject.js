'use strict';
// A bet's chance while its game is played, for the Today tab's projected profit (Max, 2027-01-01: "The projecting is the
// hard part but I think it's doable"). Shown only: no price, stake or r on a board reads anything here.
//
//   legNow(lg, L, at, p0) -> { p, locked }   one leg, off the number it has so far and how much of the game is left
//   slipNow({ legs, j0, row }) -> p          the slip: its legs' chances now, joined at the correlation it was priced with
//   guessLegs(n, j0) -> [p0]                 the legs' chances where only the slip's was kept
//
// How a leg is read. Its fair chance before the game and its line say what the market expected of it (meanOf: the mean
// that gives that chance). What is still to come is that mean's share of the time left, moved part of the way to the pace
// so far, with the spread such a stat has. So a leg at its start is at its fair chance, and one with no time left is in or out.
//
// The numbers are in T below, each with where it came from: scripts/live_project_backtest.py fits the NBA's and the
// colleges' on finished games and prints how the chances came out. The ones marked "not fitted" are judgment.
const LF = require('./legFair');

const LEN = { nba: 2880, wnba: 2400, cbb: 2400, nfl: 3600, cfb: 3600, nhl: 3600, soccer: 5400 };   // seconds of regulation
// Team points. sd: how far the final margin, total and a team's points fall from the closing line; e: what is left of that
// at a point in the game, (time left)^e (.5 would be even scoring; basketball's late fouls and overtime keep it wider).
//   give: of a lead past what the line said, how much is given back, x (time left)^.7 (backups, the leader slowing down);
//   fade: how much less of the pregame edge is left late, [at three quarters, the power it grows by];
//   tgive: the same as give, for a team's own points. lag: the scoring a half behind the clock (college: 46.5% by halftime).
// nba: 4,435 games. cbb: 19,641, cfb: 8,129, at the half only. nfl, wnba: not fitted (the closing line's known spread, and
// the nearest league's shape).
const T = {
  nba: { margin: 13.8, total: 17.8, team: 11.3, e: 0.40, give: 0.35, fade: [0.33, 3], tgive: 0.17, lag: 0 },
  wnba: { margin: 12.5, total: 16.5, team: 10.3, e: 0.40, give: 0.35, fade: [0.33, 3], tgive: 0.17, lag: 0 },
  cbb: { margin: 11.4, total: 16.5, team: 10.0, e: 0.41, give: 0.33, fade: [0.27, 3], tgive: 0.05, lag: 0.14 },
  cfb: { margin: 15.4, total: 16.0, team: 11.1, e: 0.51, give: 0.09, fade: [0.38, 2], tgive: 0.03, lag: -0.06 },
  nfl: { margin: 12.8, total: 13.3, team: 9.5, e: 0.51, give: 0.09, fade: [0.20, 2], tgive: 0.03, lag: 0 },
  // goals: Poisson a side. total: a game's goals where the leg does not say them (a moneyline, a spread)
  nhl: { goals: 6.1 }, soccer: { goals: 2.7 } };
// A player's stat: [vr, k]. vr: its variance over its mean in one game (around his own last games); k: how many games' worth
// his pregame mean counts for beside the pace so far (the higher, the less a hot start means).
// NBA vr off 53,000 player games, k off play-by-play (a little above the fit: a book's line knows more than the last 20
// games did). NFL and NHL vr off the app's own logs; their k, and steals, blocks and the rest, not fitted.
const STAT = {
  nba: { pts: [3.0, 2.8], reb: [1.3, 4], ast: [1.23, 5], tpm: [1.15, 9], pra: [3.0, 2.2], pr: [2.9, 2.4], pa: [3.0, 2.4], ra: [1.5, 3.5], stl: [1.1, 9], blk: [1.2, 6], stk: [1.2, 7] },
  nfl: { rec: [1.18, 4], yds: [20, 3], car: [2.3, 2.5], ryds: [20, 3], rry: [20, 3], att: [1.9, 3], cmp: [1.5, 3], pyds: [21, 3], ptd: [1.0, 8], td: [1.0, 15], int: [1.0, 15] },
  nhl: { g: [1.0, 15], ast: [1.0, 15], pts: [1.0, 12], sog: [1.03, 5], blk: [1.0, 6], sv: [1.5, 3] } };
STAT.wnba = STAT.cbb = STAT.nba; STAT.cfb = STAT.nfl;
STAT.soccer = { g: [1, 15], ast: [1, 15], sog: [1.15, 6] };
// A regular's share of his numbers left: 4% under the clock's (stars sit late), and less in a blowout. Off 228 players' fourth
// quarters begun 18 or more apart: 29% short of their share there. Basketball alone.
const REST = 0.96, BLOW = { from: 12, over: 12, cut: 0.35 };
const YARDS = new Set(['yds', 'ryds', 'rry', 'pyds']);   // (a loss can take yards back: passed is not yet in)
const HOOPS = new Set(['nba', 'wnba', 'cbb']), LOW = new Set(['nhl', 'soccer']);
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// ---- the distributions
function ncdf(x) {
  const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.3275911 * z);
  const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-z * z);
  return x >= 0 ? 1 - y / 2 : y / 2;
}
function nppf(p) { let lo = -8, hi = 8; for (let n = 0; n < 50; n++) { const m = (lo + hi) / 2; if (ncdf(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; }
// P(a count over `line`) and P(exactly line), its mean m and variance over mean vr (1: Poisson, over 1: negative binomial)
function count(m, vr, line) {
  if (line < 0) return { over: 1, at: 0 };
  if (!(m > 0)) return { over: 0, at: line === 0 ? 1 : 0 };
  const top = Math.floor(line), nb = vr > 1.0001, r = nb ? m / (vr - 1) : 0, q = nb ? (vr - 1) / vr : 0;
  let f = nb ? Math.exp(-r * Math.log(vr)) : Math.exp(-m), sum = f;
  for (let i = 1; i <= top; i++) { f *= nb ? q * (r + i - 1) / i : m / i; sum += f; }
  return { over: clamp(1 - sum, 0, 1), at: Number.isInteger(line) ? f : 0 };
}
// over, with a push (a whole line landed on) taken out, as the bet is
const noPush = c => (c.at < 1 ? clamp(c.over / (1 - c.at), 0, 1) : 0.5);
// P(a normal number, landing on whole points, over `line`)
function points(m, sd, line) {
  const up = Math.floor(line) + 0.5, over = 1 - ncdf((up - m) / sd);
  return noPush({ over, at: Number.isInteger(line) ? 1 - ncdf((line - 0.5 - m) / sd) - over : 0 });
}
// P(goals for less goals against over `line`), two Poissons; tie: a level score's own chance
function goals(a, b, line) {
  const pa = [Math.exp(-a)], pb = [Math.exp(-b)];
  for (let i = 1; i <= 20; i++) { pa[i] = pa[i - 1] * a / i; pb[i] = pb[i - 1] * b / i; }
  let over = 0, at = 0;
  for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) { if (i - j > line) over += pa[i] * pb[j]; else if (i - j === line) at += pa[i] * pb[j]; }
  return { over, at };
}
// the mean at which f(mean) is p, f rising
function solve(f, p, lo, hi) { for (let n = 0; n < 45; n++) { const m = (lo + hi) / 2; if (f(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; }

const baseOf = st => (/^(h[12]|q[1-4])/.test(st) ? st.slice(2) : st).replace(/^win$/, 'ml');
// P(the number over `line`) for a stat expected at mu, before the game (the backtest asks it too). fam: { lg, st }
function overAt(fam, mu, line) {
  const lg = fam.lg, b = baseOf(fam.st), t = T[lg] || T.nba;
  if (['cover', 'ml', 'tot', 'tt'].includes(b)) {
    if (LOW.has(lg)) return b === 'tot' || b === 'tt' ? noPush(count(mu, 1, line)) : noPush(goals(Math.max(0.05, (t.goals + mu) / 2), Math.max(0.05, (t.goals - mu) / 2), line));
    return points(mu, b === 'tot' ? t.total : b === 'tt' ? t.team : t.margin, line);
  }
  const s = (STAT[lg] || STAT.nba)[fam.st] || [1.3, 5];
  return noPush(count(mu, s[0], line));
}

// How much of the leg's period has been played and of a whole game how long it is
const SHARE = { h1: 0.5, h2: 0.5, q1: 0.25, q2: 0.25, q3: 0.25, q4: 0.25 };
function teamLeg(lg, L, at, p0, over) {
  const t = T[lg] || T.nba, b = baseOf(at.st), g = at.g || {}, per = at.per, v = Number(at.v) || 0;
  const share = per ? (lg === 'nhl' ? 1 / 3 : SHARE[per] || 0.5) : 1;
  // the time left as a share of the leg's own stretch; overtime: what is left of it, of a whole game
  let f = clamp(Number(at.pfrac) || 0, 0, 1), left = 1 - f;
  const ot = !per && (g.ot || f >= 1) && g.state === 'in';
  if (ot) { left = clamp((Number(g.clock) || 0) / (LEN[lg] || 2880), 0, 0.12); f = 1; }
  // a winner: no line, but a three-way one (a period's "win", soccer's) loses a tie and its No wins on one
  const three = b === 'ml' && (/win$/.test(at.st) || lg === 'soccer' || (per && (L.tie_loses === true || /\bwins 1H\b|\b1H winner\b/i.test(String(L.text || '')) || /^KX[A-Z0-9]*1H-/i.test(String(L.id || '')))));
  const no = three && (L.yes === false || !over), line = Number(at.line);
  const p = no ? 1 - p0 : over || b === 'ml' ? p0 : 1 - p0;   // the chance on the Over, or on the team
  let q;
  if (LOW.has(lg)) {
    if (b === 'tot' || b === 'tt') { const mu = solve(m => noPush(count(m, 1, line)), p, 0.01, 15); q = v > line ? 1 : noPush(count(mu * left, 1, line - v)); }
    else {
      // the goals of both teams as a usual game has them, split so the pregame chance comes out
      const G = t.goals * share, win = (d, k, now, cut) => { const c = goals(Math.max(0.02, (G + d) / 2) * k, Math.max(0.02, (G - d) / 2) * k, cut - now); return b === 'cover' ? noPush(c) : three ? c.over : per ? noPush(c) : c.over + c.at / 2; };   // (a level game's overtime: even)
      const cut = b === 'cover' ? -line : 0, d = solve(x => win(x, 1, 0, cut), p, -G * 0.98, G * 0.98);
      q = win(d, left, v, cut);
    }
  } else {
    const what = b === 'tot' ? 'total' : b === 'tt' ? 'team' : 'margin', sd0 = t[what] * Math.pow(share, t.e);
    const cut = b === 'cover' ? -line : b === 'ml' ? 0 : line;
    const mine = (m, sd, now) => (three ? 1 - ncdf((0.5 - now - m) / sd) : points(now + m, sd, cut));
    const mu = solve(m => mine(m, sd0, 0), p, cut - 6 * sd0, cut + 6 * sd0);
    // (the clock's share put on the scoring's: a college half)
    const s = !per && t.lag ? clamp(f - t.lag * f * (1 - f), 0, 1) : f, gone = v - mu * s;
    let m = mu * (1 - s), sd = Math.max(0.35, sd0 * Math.pow(left, per ? 0.5 : t.e));
    if (ot) m = mu * left;
    else if (!per && what === 'margin') m = mu * (1 - s) * (1 - t.fade[0] * Math.pow(f / 0.75, t.fade[1]) * 0.9) - gone * (f > 0 ? t.give * Math.pow(left, 0.7) * Math.min(1, f / 0.15) : 0);
    else if (!per && what === 'team') m -= gone * t.tgive * left;
    // (basketball's overtimes are a long tail: the usual game lands under the average. Said even
    // at the end of the third quarter, a total went over 41 times in 100 before this)
    if (what !== 'margin' && !per && HOOPS.has(lg)) m -= (what === 'total' ? 0.22 : 0.16) * sd * Math.min(1, Math.pow(f / 0.75, 2.5));
    if (what !== 'margin') m = Math.max(0, m);
    q = left <= 0 ? mine(0, 0.35, v) : mine(m, sd, v);
  }
  if (no) return 1 - q;
  return over || b === 'ml' ? q : 1 - q;
}
function playerMean(lg, st, p0over, line) {
  const s = (STAT[lg] || STAT.nba)[st] || [1.3, 5];
  return solve(m => noPush(count(m, s[0], line)), clamp(p0over, 0.002, 0.998), 0.005, Math.max(4, line * 4 + 12));
}
// The share of a player's numbers still to come
function shareLeft(lg, at) {
  const g = at.g || {}, f = clamp(Number(at.pfrac != null ? at.pfrac : g.frac) || 0, 0, 1);
  if (g.ot || (f >= 1 && g.state === 'in')) return clamp((Number(g.clock) || 0) / (LEN[lg] || 2880), 0, 0.12);
  if (!HOOPS.has(lg)) return 1 - f;
  const num = x => Number(x && typeof x === 'object' ? x.score : x), lead = Number.isFinite(g.lead) ? g.lead : Math.abs(num(g.home) - num(g.away)) || 0;
  return (1 - f) * (1 - (1 - REST) * Math.min(1, f * 4)) * (1 - BLOW.cut * clamp((lead - BLOW.from) / BLOW.over, 0, 1) * f);
}
function playerLeft(lg, st, mu, v, at) {   // the mean of what he still adds
  const s = (STAT[lg] || STAT.nba)[st] || [1.3, 5], g = at.g || {}, f = clamp(Number(at.pfrac != null ? at.pfrac : g.frac) || 0, 0, 1);
  return shareLeft(lg, at) * (mu * s[1] + Math.max(0, v)) / (s[1] + f);
}
function playerLeg(lg, L, at, p0, over) {
  const st = at.st, v = Number(at.v) || 0, line = Number(at.line), po = over ? p0 : 1 - p0;
  let q;
  if (st === 'dd') {
    // Two of points, rebounds, assists at ten. His points are put at 18 a game and the better of the other two at what
    // makes the pregame chance; steals and blocks never counted. Rough.
    const ps = at.ps || {}, c = ['pts', 'reb', 'ast', 'stl', 'blk'], in10 = c.filter(k => ps[k] >= 10).length;
    if (in10 >= 2) return over ? 1 : 0;
    const two = (Number(ps.ast) || 0) > (Number(ps.reb) || 0) ? 'ast' : 'reb', pPts = overAt({ lg, st: 'pts' }, 18, 9.5);
    const mu = playerMean(lg, two, clamp(po / pPts, 0.002, 0.995), 9.5);
    const need = (k, m) => { const x = Number(ps[k]) || 0; return x >= 10 ? 1 : count(playerLeft(lg, k, m, x, at), STAT[lg][k][0], 9.5 - x).over; };
    q = need('pts', 18) * need(two, mu);
  } else if (st === 'long') {
    // a longest catch: each stretch of the game as likely as the next to have one past the line
    if (v > line) return over ? 1 : 0;
    q = 1 - Math.pow(1 - clamp(po, 0, 0.999), shareLeft(lg, at));
  } else {
    if (!Number.isFinite(line)) return null;
    const mu = playerMean(lg, st, po, line), vr = ((STAT[lg] || STAT.nba)[st] || [1.3, 5])[0];
    q = v > line ? (YARDS.has(st) ? 0.99 : 1) : noPush(count(playerLeft(lg, st, mu, v, at), vr, line - v));
  }
  return over ? q : 1 - q;
}

const GAMES = new Set(['cover', 'ml', 'tot', 'tt']);
function legNow(lg, L, at, p0) {
  L = L || {};
  const P0 = p0 > 0 && p0 < 1 ? p0 : null, pre = { p: P0, locked: false };
  if (!at) return pre;
  const g = at.g || {};
  if (at.hit === true || at.hit === false) return { p: at.hit ? 1 : 0, locked: true };
  if (g.state === 'post') return { p: null, locked: false };   // (over with no win or loss: a push, or a number ESPN did not give)
  if (g.state !== 'in') return pre;
  const st = String(at.st || ''), b = baseOf(st), over = (at.side || L.side) !== 'under', v = Number(at.v), line = Number(at.line);
  const has = at.v != null && Number.isFinite(v), game = GAMES.has(b);
  if (!game && g.state === 'in' && st === 'ftd') return pre;   // (the first touchdown: known only when it is)
  if (!has && st !== 'dd') return pre;
  // passed: no time can take it back
  if ((b === 'tot' || b === 'tt' || (!game && st !== 'dd' && !YARDS.has(st))) && Number.isFinite(line) && v > line) return { p: over ? 1 : 0, locked: true };
  if (st === 'dd' && at.ps && ['pts', 'reb', 'ast', 'stl', 'blk'].filter(k => at.ps[k] >= 10).length >= 2) return { p: over ? 1 : 0, locked: true };
  // the leg's own period over, its result not said yet
  if (at.per && at.pfrac >= 1 && game) {
    const d = b === 'cover' ? v + line : b === 'ml' ? v : v - line;
    if (d === 0) return b === 'ml' && /win$/.test(st) ? { p: L.yes === false ? 1 : 0, locked: true } : { p: null, locked: false };
    const up = b === 'ml' ? (L.yes === false && /win$/.test(st) ? d < 0 : d > 0) : over ? d > 0 : d < 0;
    return { p: up ? 1 : 0, locked: true };
  }
  if (at.pfrac === 0 && at.per) return pre;   // (its period has not begun)
  if (P0 === null) return { p: null, locked: false };
  if (game && b !== 'ml' && !Number.isFinite(line)) return pre;
  const p = game ? teamLeg(lg, L, at, P0, over) : playerLeg(lg, L, at, P0, over);
  return p === null || !Number.isFinite(p) ? pre : { p: clamp(p, 0.001, 0.999), locked: false };
}

// ---- the slip
// the r that gives the joint j of two legs
function rOf(a, b, j) { let lo = -0.99, hi = 0.99; for (let n = 0; n < 26; n++) { const m = (lo + hi) / 2; if (LF.joint(m, a, b) < j) lo = m; else hi = m; } return (lo + hi) / 2; }
// all the legs on one shared pull of strength r (0 to 1): P(every leg in)
function shared(ps, r) {
  const x = ps.map(nppf), a = Math.sqrt(r), b = Math.sqrt(1 - r);
  let tot = 0;
  for (let i = 0; i <= 80; i++) { const z = -6 + i * 0.15; tot += Math.exp(-z * z / 2) * x.reduce((t, xi) => t * ncdf((xi + a * z) / b), 1) * (i === 0 || i === 80 ? 1 : i % 2 ? 4 : 2); }
  return tot * 0.05 / Math.sqrt(2 * Math.PI);
}
function slipNow(s) {
  const legs = (s && s.legs) || [], n = legs.length;
  if (!n) return null;
  if (legs.some(L => L.p === 0)) return 0;
  if (!legs.every(L => L.p != null && L.p >= 0 && L.p <= 1)) return null;
  const open = legs.filter(L => L.p < 1), now = open.map(L => L.p);
  if (!open.length) return 1;
  if (open.length === 1) return now[0];
  const edge = p => clamp(p, Math.max(0, now.reduce((a, b) => a + b, 0) - now.length + 1), Math.min(...now));
  const flat = now.reduce((a, b) => a * b, 1), j0 = Number(s.j0), old = legs.map(L => Number(L.p0));
  if (!(j0 > 0 && j0 < 1) || !old.every(p => p > 0 && p < 1)) return edge(flat);
  const row = s.row && Array.isArray(s.row.legs) && s.row.legs.length === n ? s.row : null;
  if (row && row.forced && n === 2) return edge(Math.min(...now));   // (one leg cannot miss while the other is in)
  if (n === 2) return edge(LF.joint(rOf(old[0], old[1], clamp(j0, Math.max(1e-6, old[0] + old[1] - 1), Math.min(...old))), now[0], now[1]));
  if (row) try {   // the board's own rule for its slip (pair r's, a forced leg); a leg already in stays as good as certain
    const at = (Array.isArray(row.rs) || row.forced || row.kind === 'dd') ? LF.moveJoint(Object.assign({}, row, { j: j0 }), old, legs.map(L => clamp(L.p, 0.0005, 0.9995))) : null;
    if (at > 0 && at <= 1) return edge(at);
  } catch (_) { /* as below */ }
  // No pair r's: the legs tied as tightly as the slip's pregame chance says they were. Legs that pull apart (under their
  // product) keep that cut, less of it with each leg in.
  const was = old.reduce((a, b) => a * b, 1);
  if (j0 <= was) return edge(flat * Math.pow(j0 / was, (open.length - 1) / (n - 1)));
  const key = old.join(',') + '|' + j0;
  let r = R_MEMO.get(key);
  if (r === undefined) { r = solve(x => shared(old, x), j0, 0, 0.98); if (R_MEMO.size > 2000) R_MEMO.clear(); R_MEMO.set(key, r); }
  return edge(shared(now, r));
}
const R_MEMO = new Map();
// Legs kept with no chances of their own: an even split of the slip's
const guessLegs = (n, j0) => Array.from({ length: n }, () => (j0 > 0 && j0 < 1 ? Math.pow(j0, 1 / n) : 0.5));

module.exports = { legNow, slipNow, guessLegs, overAt, T, STAT };
