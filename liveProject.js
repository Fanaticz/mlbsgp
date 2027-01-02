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
//   pts: a usual game's points, both teams. el: football's e comes down by this much from the half to the end (late scores are
//   worth a touchdown, however little time there is); late: how much faster than the clock its last minutes score.
// nba: 4,435 games. cbb: 19,641, cfb: 8,129, at the half only. nfl and wnba's whole-game spreads: not fitted (the closing
// line's known spread, and the nearest league's shape). Football's el and late: 241 NFL games and 280 college ones of 2026,
// play by play at 30, 15, 10, 5, 2 and 1 minutes left (live_project_backtest.py --late).
const T = {
  nba: { margin: 13.8, total: 17.8, team: 11.3, e: 0.40, give: 0.35, fade: [0.33, 3], tgive: 0.17, lag: 0, pts: 228 },
  wnba: { margin: 12.5, total: 16.5, team: 10.3, e: 0.40, give: 0.35, fade: [0.33, 3], tgive: 0.17, lag: 0, pts: 164 },
  cbb: { margin: 11.4, total: 16.5, team: 10.0, e: 0.41, give: 0.33, fade: [0.27, 3], tgive: 0.05, lag: 0.14, pts: 145 },
  cfb: { margin: 15.4, total: 16.0, team: 11.1, e: 0.51, give: 0.09, fade: [0.38, 2], tgive: 0.03, lag: -0.06, pts: 53, el: 0.12, late: 0.35 },
  nfl: { margin: 12.8, total: 13.3, team: 9.5, e: 0.51, give: 0.09, fade: [0.20, 2], tgive: 0.03, lag: 0, pts: 45.5, el: 0.12, late: 0.6 },
  // goals: Poisson a side. total: a game's goals where the leg does not say them (a moneyline, a spread)
  // (the NHL's: before its late goals and its overtime's, which NET and lowP add: 6.1 in all)
  nhl: { goals: 5.6 }, soccer: { goals: 2.7 } };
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
// Hockey's last minutes, the trailing goalie pulled: where the score would end a goal or two apart, how often the leader gets one
// more, and how often the other does. Off 400 games of 2026 (up one with 2:00 left: 17% ended level, 36% won by two or more).
const NET = { 1: [0.28, 0.14], 2: [0.38, 0.08] }, NET_S = 150;
// Overtime. OTS: its length, seconds (college football has no clock: 0). OTP: the share of a player's game that a whole one
// adds (minutes of it in basketball and the NFL; college football's from the 25 and hockey's three on three: judgment).
const OTS = { nba: 300, wnba: 300, cbb: 300, nfl: 600, cfb: 0, nhl: 300 }, OTP = { nba: 300 / 2880, wnba: 1 / 8, cbb: 1 / 8, nfl: 0.11, cfb: 0.1, nhl: 0.08 };
// Football's, as it ends: [the winner's points, the loser's, how often]. Judgment, leaned on the 28 overtimes of 2026 in the sample.
const OTF = { nfl: [[3, 0, 0.44], [6, 0, 0.17], [7, 0, 0.13], [6, 3, 0.08], [7, 6, 0.07], [6, 6, 0.01], [0, 0, 0.05], [3, 3, 0.05]],
  cfb: [[3, 0, 0.2], [7, 0, 0.16], [6, 3, 0.14], [7, 3, 0.04], [7, 6, 0.1], [8, 7, 0.1], [8, 6, 0.1], [10, 7, 0.06], [13, 7, 0.05], [15, 14, 0.05]] };
// A lead in football's overtime means the other side still has the ball (had it been stopped the game would be over): how often it
// draws level, and how often it goes past. Judgment: a college drive from the 25 is a touchdown about half the time and a field goal
// a quarter; an NFL one from its own side a touchdown about 3 in 10. So up 7 wins 72% in college (its level half is a coin toss), 83% in the NFL.
const BATS = { cfb: L => (L >= 9 ? [0, 0] : L === 8 ? [0.22, 0] : L === 7 ? [0.48, 0.04] : L > 3 ? [0, 0.52] : L === 3 ? [0.27, 0.52] : L === 2 ? [0.42, 0] : [0, 0.45]),
  nfl: L => (L >= 9 ? [0, 0] : L === 8 ? [0.13, 0] : L === 7 ? [0.26, 0.04] : L > 3 ? [0, 0.3] : L === 3 ? [0.3, 0.27] : [0, 0.5]) };
const YARDS = new Set(['yds', 'ryds', 'rry', 'pyds']);   // (a loss can take yards back: passed is not yet in)
const HOOPS = new Set(['nba', 'wnba', 'cbb']), LOW = new Set(['nhl', 'soccer']), FOOT = new Set(['nfl', 'cfb']);
const GAMES = new Set(['cover', 'ml', 'tot', 'tt', 'btts', 'draw']);   // (the last two: soccer's)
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
// Football's points by one team, `mean` of them to come: scores of 7 (`sevens` of them) and 3, a Poisson number of them. [P(0), P(1) ...]
function scored(mean, sevens) {
  const k = mean / (3 + 4 * sevens), f = [Math.exp(-k)];
  for (let n = 1; n <= 60; n++) f[n] = k / n * (7 * sevens * (f[n - 7] || 0) + 3 * (1 - sevens) * (f[n - 3] || 0));
  return f;
}
// What is still to come, its mean m and spread sd: a function of c, giving P(over c) and P(exactly c). Football's last ten minutes turn
// from the bell curve to its real scores (a 7-point lead is safer than the curve has it beside a 3-point one, and ends level
// far more often). For a margin, R: both teams' points to come; now: where it stands (a field goal does for a side three or
// fewer behind, so fewer of its scores are touchdowns: mix. Judgment).
const mix = behind => (behind === 3 ? 0.25 : behind > 0 && behind < 3 ? 0.1 : 0.6);
function rest(lg, what, m, sd, left, R, now) {
  // (a level basketball game: the last shot misses and it stays so, about a third of the time from 0:30. Judgment)
  const z = HOOPS.has(lg) && what === 'margin' && now === 0 ? Math.exp(-left * LEN[lg] / 27) : 0;
  const w = FOOT.has(lg) ? clamp((1 / 6 - left) * 12, 0, 1) : 0, f = new Map();
  if (w && what === 'margin') { const A = scored(Math.max(0, R + m) / 2, mix(-now)), B = scored(Math.max(0, R - m) / 2, mix(now)); A.forEach((a, i) => B.forEach((b, j) => { if (a * b > 1e-12) f.set(i - j, (f.get(i - j) || 0) + a * b); })); }
  else if (w) scored(m, 0.6).forEach((a, i) => f.set(i, a));
  return c => {
    let over = 1 - ncdf((Math.floor(c) + 0.5 - m) / sd), at = Number.isInteger(c) ? 1 - ncdf((c - 0.5 - m) / sd) - over : 0;
    if (w) { let o = 0, e = 0; for (const [k, q] of f) { if (k > c) o += q; else if (k === c) e += q; } over += w * (o - over); at += w * (e - at); }
    return { over: z * (c < 0 ? 1 : 0) + (1 - z) * over, at: z * (c === 0 ? 1 : 0) + (1 - z) * at };
  };
}
// the mean at which f(mean) is p, f rising
function solve(f, p, lo, hi) { for (let n = 0; n < 45; n++) { const m = (lo + hi) / 2; if (f(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; }

const baseOf = st => (/^(h[12]|q[1-4])/.test(st) ? st.slice(2) : st).replace(/^win$/, 'ml').replace(/^cov$/, 'cover');
// P(the number over `line`) for a stat expected at mu, before the game (the backtest asks it too). fam: { lg, st }
function overAt(fam, mu, line) {
  const lg = fam.lg, b = baseOf(fam.st), t = T[lg] || T.nba;
  if (GAMES.has(b)) {
    if (LOW.has(lg)) return lowP(lg, lowRates(b, mu, t.goals), 0, 0, LEN[lg], lowWins(b, b === 'cover' ? -line : line, false));
    return points(mu, b === 'tot' ? t.total : b === 'tt' ? t.team : t.margin, line);
  }
  const s = (STAT[lg] || STAT.nba)[fam.st] || [1.3, 5];
  return noPush(count(mu, s[0], line));
}

// ---- overtime
const num = x => Number(x && typeof x === 'object' ? x.score : x == null ? NaN : x), gap = g => num(g.home) - num(g.away);   // (the home side's lead)
const eOf = (t, f) => t.e - (t.el || 0) * clamp(f * 2 - 1, 0, 1), rush = (t, f) => 1 + (t.late || 0) * Math.pow(f, 4);
// How often a game's regulation (or its overtime) ends level, `left` of a game to go
function level(lg, lead, left) {
  const t = T[lg];
  if (!Number.isFinite(lead)) return 0;
  if (left <= 0) return lead === 0 ? 1 : 0;
  if (lg === 'nhl') return lowP(lg, [t.goals * left / 2, t.goals * left / 2], lead, 0, left * LEN.nhl, (x, y, ot) => (ot ? 1 : -1));
  return rest(lg, 'margin', 0, Math.max(0.35, t.margin * Math.pow(left, eOf(t, 1 - left))), left, t.pts * left * rush(t, 1 - left), lead)(lead ? -lead : 0).at;
}
// Mixed in from three quarters of the game on: before that the pregame numbers' own spread has the overtimes in it
const mixed = f => clamp((f - 0.75) / 0.15, 0, 1);
// The points an overtime still adds: [this side's, the other's, how often]. lead: this side's now; win: how often it wins one from level;
// a, b: each side's points in a whole one (basketball's); r: how much of it is left.
function overtime(lg, lead, win, a, b, r) {
  const out = [];
  if (FOOT.has(lg)) {
    const fresh = (x, y, p) => { for (const [w, l, q] of OTF[lg]) { out.push([x + w, y + l, p * q * win]); out.push([x + l, y + w, p * q * (1 - win)]); } };
    if (lg === 'cfb') r = 1;
    if (!lead) { const none = r < 1 ? 1 - Math.pow(0.05, r) : 1; fresh(0, 0, none); if (none < 1) out.push([0, 0, 1 - none]); return out; }   // (the NFL's runs out level more the less is left)
    const L = Math.abs(lead), [lev, past] = BATS[lg](L).map(q => q * (lg === 'nfl' ? Math.min(1, r * 3) : 1)), put = (n, f) => (lead > 0 ? f(0, n) : f(n, 0));   // (the side behind scores)
    out.push([0, 0, 1 - lev - past]);
    if (past) put(L < 6 ? 6 : 8, (x, y) => out.push([x, y, past]));
    if (lev) put(L, (x, y) => fresh(x, y, lev));
    return out;
  }
  const t = T[lg], one = (m, sd) => { const q = []; for (let i = 0; i <= m + 4 * sd; i++) q[i] = ncdf((i + 0.5 - m) / sd) - (i ? ncdf((i - 0.5 - m) / sd) : 0); return q; };
  const s = Math.max(0.2, t.margin * Math.pow(OTS[lg] / LEN[lg] * r, t.e) / Math.SQRT2), A = one(a * r, s), B = one(b * r, s);
  let lev = 0, sum = 0;
  A.forEach((p, i) => B.forEach((q, j) => { if (p * q < 1e-7) return; if (lead + i - j === 0) lev += p * q; else { out.push([i, j, p * q]); sum += p * q; } }));
  // (level again: another whole one. Said to be won by 5 each time, a spread of 2.5 went from 28% to 53% as the clock ran out)
  const on = Math.max(0, -lead), no = Math.max(0, lead);
  if (r >= 1) return out.map(([i, j, p]) => [i, j, p / sum]);
  for (const [x, y, p] of overtime(lg, 0, win, a, b, 1)) out.push([on + x, no + y, lev * p]);
  return out;
}

// ---- hockey and soccer: goals, each side's a Poisson number
const lowRates = (b, mu, G) => (b === 'tot' ? [mu / 2, mu / 2] : b === 'tt' ? [mu, G / 2] : b === 'btts' ? [mu, mu] : [(G + mu) / 2, (G - mu) / 2]).map(x => Math.max(0.005, x));
// over 0: in, under 0: out, 0: a push. x, y: each side's goals at the end (cut: a spread's is the margin it needs)
const lowWins = (b, cut, three) => (x, y) => (b === 'tot' ? x + y - cut : b === 'tt' ? x - cut : b === 'btts' ? (x > 0 && y > 0 ? 1 : -1) : b === 'draw' ? (x === y ? 1 : -1) : b === 'cover' ? x - y - cut : x - y || (three ? -1 : 0));
// P(in) with x and y on the board and a, b expected to come. secs: seconds of regulation left, where hockey's late goals and overtime
// count (null for a period, and soccer's 90 minutes): a level score adds exactly one goal, the winner's. 1 or 0 only where it is certain.
// part: this side's share of the goals, where none are left to come (a favourite level at the end of regulation went to an even chance)
function lowP(lg, [a, b], x, y, secs, wins, part) {
  const late = lg === 'nhl' && secs !== null, k = late ? Math.min(1, Math.sqrt(secs / NET_S)) : 0, win = 0.5 + 0.7 * ((a + b > 0 ? a / (a + b) : part || 0.5) - 0.5), pa = [Math.exp(-a)], pb = [Math.exp(-b)];
  for (let i = 1; i <= 18; i++) { pa[i] = pa[i - 1] * a / i; pb[i] = pb[i - 1] * b / i; }
  let yes = 0, no = 0;
  const add = (p, i, j, ot) => { const w = p > 0 ? wins(i, j, ot) : 0; if (w > 0) yes += p; else if (w < 0) no += p; };
  const end = (p, i, j) => { if (late && i === j) { add(p * win, i + 1, j, true); add(p * (1 - win), i, j + 1, true); } else add(p, i, j, false); };
  for (let i = 0; i <= 18; i++) for (let j = 0; j <= 18; j++) {
    const p = pa[i] * pb[j], X = x + i, Y = y + j, [e, s] = (late && NET[Math.abs(X - Y)]) || [0, 0], up = X > Y ? 1 : 0;
    end(p * (1 - (e + s) * k), X, Y);
    if (e) { end(p * e * k, X + up, Y + 1 - up); end(p * s * k, X + 1 - up, Y + up); }
  }
  return !no ? (yes ? 1 : 0.5) : !yes ? 0 : clamp(yes / (yes + no), 1e-9, 1 - 1e-9);
}
function lowLeg(lg, b, at, p, line, left, share, three, full) {
  const g = at.g || {}, v = Number(at.v) || 0, G = T[lg].goals * share, secs = full && lg === 'nhl' ? LEN.nhl : null, wins = lowWins(b, b === 'cover' ? -line : line, three);
  const pre = m => lowP(lg, lowRates(b, m, G), 0, 0, secs, wins);
  const now = r => lowP(lg, r.map(x => x * left), x, y, secs === null ? null : secs * left, wins, r[0] / (r[0] + r[1]));
  const adds = (p, q) => Number.isFinite(p) && Number.isFinite(q) && p + q === v, them = at.them == null ? NaN : Number(at.them), me = at.me == null ? NaN : Number(at.me);
  // the two scores now (a margin's legs need only the difference; a total's with neither side known is read as one side's, so nothing is called level)
  let x = v, y = 0;
  if (b === 'tot') { if (adds(me, them)) { x = me; y = them; } else if (!at.per && adds(num(g.home), num(g.away))) { x = num(g.home); y = num(g.away); } }
  else if (b === 'tt') y = Number.isFinite(them) ? them : v;
  else if (b === 'btts') { if (Number.isFinite(me) && Number.isFinite(them)) { x = me; y = them; } else { x = v > 0 ? 1 : 0; y = v > 1 ? 1 : 0; } }
  if (b === 'draw') {
    // the usual goals, one side as much the better as makes the draw's chance (which side is not known: both ways, half each);
    // a draw likelier than two even sides make it: fewer goals
    if (p >= pre(0)) { const r = solve(m => -lowP(lg, [m / 2, m / 2], 0, 0, null, wins), -p, 0.02, G); return now([r / 2, r / 2]); }
    const d = solve(m => -pre(m), -p, 0, G * 8);
    return (now(lowRates(b, d, G)) + now(lowRates(b, -d, G))) / 2;
  }
  return now(lowRates(b, b === 'tot' || b === 'tt' || b === 'btts' ? solve(pre, p, 0.01, 15) : solve(pre, p, -G * 0.98, G * 0.98), G));
}

// How much of the leg's period has been played and of a whole game how long it is
const SHARE = { h1: 0.5, h2: 0.5, q1: 0.25, q2: 0.25, q3: 0.25, q4: 0.25 };
function teamLeg(lg, L, at, p0, over) {
  const t = T[lg] || T.nba, b = baseOf(at.st), g = at.g || {}, per = at.per, v = Number(at.v) || 0;
  const share = per ? (lg === 'nhl' ? 1 / 3 : SHARE[per] || 0.5) : 1, full = !per || (per === 'h2' && !LOW.has(lg));   // (full: overtime counts)
  const f = clamp(Number(at.pfrac) || 0, 0, 1), left = 1 - f, gf = per ? (1 + f) / 2 : f;   // the time left as a share of the leg's own stretch; gf: the game's share played
  // a winner: no line, but a three-way one (a period's "win", soccer's) loses a tie and its No wins on one
  const three = b === 'ml' && (/win$/.test(at.st) || lg === 'soccer' || (per && (L.tie_loses === true || /\bwins 1H\b|\b1H winner\b/i.test(String(L.text || '')) || /^KX[A-Z0-9]*1H-/i.test(String(L.id || '')))));
  const no = three && (L.yes === false || !over), line = Number(at.line), up = !no && (over || b === 'ml');
  const p = up ? p0 : 1 - p0, said = q => (up ? q : 1 - q);   // the chance on the Over, or on the team
  if (LOW.has(lg)) return said(lowLeg(lg, b, at, p, line, left, share, three, full));
  const what = b === 'tot' ? 'total' : b === 'tt' ? 'team' : 'margin', margin = what === 'margin', sd0 = t[what] * Math.pow(share, t.e);
  const cut = b === 'cover' ? -line : b === 'ml' ? 0 : line;
  // (a level game's winner: overtime, even)
  const chance = c => (b !== 'ml' ? noPush(c) : three ? c.over : per ? noPush(c) : c.over + c.at / 2), ends = d => (d > 0 ? 1 : d < 0 || three ? 0 : 0.5);
  const mu = solve(m => chance(rest(lg, what, m, sd0, 1)(cut)), p, cut - 6 * sd0, cut + 6 * sd0);
  // (the clock's share put on the scoring's: a college half)
  const s = !per && t.lag ? clamp(f - t.lag * f * (1 - f), 0, 1) : f, gone = v - mu * s, sd = Math.max(0.35, sd0 * Math.pow(left, per ? 0.5 : eOf(t, f)));
  let m = mu * (1 - s);
  if (!per && margin) m = m * (1 - t.fade[0] * Math.pow(f / 0.75, t.fade[1]) * 0.9) - gone * (f > 0 ? t.give * Math.pow(left, 0.7) * Math.min(1, f / 0.15) : 0);
  else if (!per && what === 'team') m -= gone * t.tgive * left;
  if (!per && !margin) m *= rush(t, f);
  // (basketball's overtimes are a long tail: the usual game lands under the average. Said even
  // at the end of the third quarter, a total went over 41 times in 100 before this)
  if (!margin && !per && HOOPS.has(lg)) m -= (what === 'total' ? 0.22 : 0.16) * sd * Math.min(1, Math.pow(f / 0.75, 2.5));
  if (!margin) m = Math.max(0, m);
  // Overtime. lead: this side's now (a total's: the home side's)
  const home = gap(g), lead = !per && margin ? v : at.own === 'away' ? -home : at.own === 'home' || !margin ? home : NaN;
  const ot = OTS[lg] / LEN[lg] / (margin ? 1 : share), edge = margin ? mu : 0, mine = what === 'total' ? mu / 2 : what === 'team' ? mu : (t.pts + edge) / 2, other = what === 'total' ? mu / 2 : (t.pts - edge) / 2;
  const extra = (l, r) => overtime(lg, l, 0.5 + 0.4 * (ncdf(edge / t.margin) - 0.5), mine * ot, other * ot, r);
  const live = g.ot && full && Number.isFinite(lead);
  const come = rest(lg, what, m, sd, left, t.pts * left * rush(t, f), v), q = left <= 0 ? ends(margin ? v - cut : v - line) : chance(come(cut - v));
  const w = live ? 1 : full ? mixed(gf) * (!per && margin ? (left > 0 ? come(-v).at : v === 0 ? 1 : 0) : level(lg, lead, 1 - gf)) : 0;
  if (!w) return said(q);
  // a margin's leg, regulation level: overtime's margin and nothing else. A total's: what is still to come, and overtime's points
  let win = 0, lose = 0;
  if (margin) { const from = live ? v : v - lead; for (const [x, y, pr] of extra(live ? lead : 0, live ? clamp((Number(g.clock) || 0) / (OTS[lg] || 1), 0, 1) : 1)) { const d = from + x - y - cut; if (d > 0) win += pr; else if (d < 0 || three) lose += pr; } }
  else {
    const pts = new Map();
    for (const [x, y, pr] of extra(live ? lead : 0, live ? clamp((Number(g.clock) || 0) / (OTS[lg] || 1), 0, 1) : 1)) { const n = what === 'total' ? x + y : x; pts.set(n, (pts.get(n) || 0) + pr); }
    for (const [n, pr] of pts) { const c = live || left <= 0 ? { over: v + n > line ? 1 : 0, at: v + n === line ? 1 : 0 } : come(line - v - n); win += pr * c.over; lose += pr * (1 - c.over - c.at); }
  }
  const qo = win + lose > 0 ? win / (win + lose) : 0.5;
  return said(live ? qo : margin ? q + w * (qo - ends(v - lead - cut)) : q + w * (qo - q));
}
function playerMean(lg, st, p0over, line) {
  const s = (STAT[lg] || STAT.nba)[st] || [1.3, 5];
  return solve(m => noPush(count(m, s[0], line)), clamp(p0over, 0.002, 0.998), 0.005, Math.max(4, line * 4 + 12));
}
// The share of a player's numbers still to come, overtime's with it where the game may end level
function shareLeft(lg, at) {
  const g = at.g || {}, f = clamp(Number(at.pfrac != null ? at.pfrac : g.frac) || 0, 0, 1), lead = Number.isFinite(g.lead) ? g.lead : Math.abs(gap(g)), ot = OTP[lg] || 0;
  // (a shootout gives a player nothing; college football's overtime has no clock: with one side ahead it is about half done)
  if (g.ot) return g.so ? 0 : OTS[lg] ? ot * clamp((Number(g.clock) || 0) / OTS[lg], 0, 1) : ot * (lead === 0 ? 1 : 0.5);
  const more = ot * mixed(f) * level(lg, lead, 1 - f);
  if (!HOOPS.has(lg)) return 1 - f + more;
  return (1 - f) * (1 - (1 - REST) * Math.min(1, f * 4)) * (1 - BLOW.cut * clamp(((lead || 0) - BLOW.from) / BLOW.over, 0, 1) * f) + more;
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

function legNow(lg, L, at, p0) {
  L = L || {};
  const P0 = p0 > 0 && p0 < 1 ? p0 : null, pre = { p: P0, locked: false };
  if (!at) return pre;
  const g = at.g || {};
  if (at.hit === true || at.hit === false) return { p: at.hit ? 1 : 0, locked: true };
  if (g.state === 'post') return { p: null, locked: false };   // (over with no win or loss: a push, or a number ESPN did not give)
  if (g.state !== 'in') return pre;
  const st = String(at.st || ''), b = baseOf(st), over = (at.side || L.side) !== 'under', v = Number(at.v), line = at.line == null || at.line === '' ? NaN : Number(at.line);   // (no line is none, not 0)
  const has = at.v != null && Number.isFinite(v), game = GAMES.has(b);
  if (!game && g.state === 'in' && st === 'ftd') return pre;   // (the first touchdown: known only when it is)
  if (!has && st !== 'dd') return pre;
  // a leg this file has no model of: its fair chance, never in or out
  if (game ? (b === 'btts' || b === 'draw') && lg !== 'soccer' : st !== 'dd' && st !== 'long' && !(STAT[lg] && STAT[lg][st])) return pre;
  if (game ? ['cover', 'tot', 'tt'].includes(b) && !Number.isFinite(line) : st !== 'dd' && !Number.isFinite(line)) return pre;
  // passed: no time can take it back
  if ((b === 'tot' || b === 'tt' || (!game && st !== 'dd' && !YARDS.has(st))) && Number.isFinite(line) && v > line) return { p: over ? 1 : 0, locked: true };
  if (st === 'dd' && at.ps && ['pts', 'reb', 'ast', 'stl', 'blk'].filter(k => at.ps[k] >= 10).length >= 2) return { p: over ? 1 : 0, locked: true };
  // the leg's own period over, its result not said yet
  if (at.per && at.pfrac >= 1 && game && !(at.per === 'h2' && !LOW.has(lg))) {   // (a second half runs on into overtime)
    if (b === 'btts' || b === 'draw') return { p: (b === 'draw' ? v === 0 : v === 2) === over ? 1 : 0, locked: true };
    const d = b === 'cover' ? v + line : b === 'ml' ? v : v - line;
    if (d === 0) return b === 'ml' && /win$/.test(st) ? { p: L.yes === false ? 1 : 0, locked: true } : { p: null, locked: false };
    const up = b === 'ml' ? (L.yes === false && /win$/.test(st) ? d < 0 : d > 0) : over ? d > 0 : d < 0;
    return { p: up ? 1 : 0, locked: true };
  }
  if (at.pfrac === 0 && at.per) return pre;   // (its period has not begun)
  if (P0 === null) return { p: null, locked: false };
  const p = game ? teamLeg(lg, L, at, P0, over) : playerLeg(lg, L, at, P0, over);
  if (p === null || !Number.isFinite(p)) return pre;
  // goals: certain is certain before the end too (3-3 is over 6.5 whoever wins the overtime)
  if (game && LOW.has(lg) && (p === 0 || p === 1) && (at.pfrac < 1 || g.ot || gap(g) === 0)) return { p, locked: true };
  return { p: clamp(p, 0.001, 0.999), locked: false };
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
