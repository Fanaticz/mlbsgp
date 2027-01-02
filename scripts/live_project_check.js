// A bet's chance while its game is played (Max, 2027-01-01: "The projecting is the hard part but I think it's doable").
// liveProject.js legNow, slipNow, guessLegs: a leg starts at its fair chance, moves the right way with its number and the
// clock, and ends in or out; a slip is its legs joined as it was priced. No network, no server, no key.
// Expected final line: "ALL LIVE PROJECT CHECKS PASS". How well the chances came out: scripts/live_project_backtest.py.
'use strict';
const P = require('../liveProject'), LF = require('../legFair');
let fails = 0;
const ok = (c, what, got) => { if (!c) { fails++; console.log('FAIL ' + what + (got !== undefined ? ' ' + JSON.stringify(got) : '')); } else console.log('ok   ' + what); };
const near = (a, b, d) => Math.abs(a - b) <= d;
const LEN = { nba: 2880, wnba: 2400, cbb: 2400, nfl: 3600, cfb: 3600, nhl: 3600, soccer: 5400 };
// a leg f of the way through: its stat, line, number so far (the game ten apart: no overtime in sight)
const at = (lg, st, line, v, f, o) => Object.assign({ st, per: null, v, line, side: 'over', hit: null, pfrac: f, g: { state: 'in', lg, frac: f, left: LEN[lg] * (1 - f), clock: 300, home: 60, away: 50 } }, o || {});
const now = (lg, st, line, v, f, p0, o, L) => P.legNow(lg, Object.assign({ stat: st, side: (o && o.side) || 'over', line }, L), at(lg, st, line, v, f, o), p0);

// before, after, decided
ok(P.legNow('nba', { stat: 'pts', line: 20.5, side: 'over' }, at('nba', 'pts', 20.5, 0, 0, { g: { state: 'pre' } }), 0.47).p === 0.47, 'not started: its fair chance');
ok(P.legNow('nba', {}, null, 0.47).p === 0.47, 'no game found: its fair chance');
for (const [h, p] of [[true, 1], [false, 0]]) { const r = P.legNow('nba', {}, at('nba', 'pts', 20.5, 25, 1, { hit: h, g: { state: 'post' } }), 0.5); ok(r.p === p && r.locked, 'decided: ' + (h ? 'in' : 'out')); }
ok(P.legNow('nba', {}, at('nba', 'tot', 220, 220, 1, { g: { state: 'post' } }), 0.5).p === null, 'a push: no chance said');
ok(now('nba', 'pts', 20.5, 21, 0.5, 0.5).p === 1 && now('nba', 'pts', 20.5, 21, 0.5, 0.5).locked, 'an Over passed at the half: in');
ok(now('nba', 'reb', 4.5, 5, 0.5, 0.5, { side: 'under' }).p === 0, 'an Under passed: out');
ok(!now('nfl', 'yds', 49.5, 52, 0.5, 0.5).locked && now('nfl', 'yds', 49.5, 52, 0.5, 0.5).p > 0.95, 'yards passed: near certain, not locked (a loss takes them back)');

// level at the end of a stretch: no jump in the chance with no score (an independent reviewer, 1-2)
{
  const lv = (lg, st, line, clock, period, ot, p0) => P.legNow(lg, { stat: st, line, side: 'over' }, { st, per: null, v: 0, line, side: 'over', hit: null, pfrac: 1, own: 'home', g: { state: 'in', lg, frac: 1, left: 0, clock, period, ot, home: 100, away: 100 } }, p0).p;
  ok(['nba', 'wnba', 'cbb'].every(lg => [-2.5, -4.5, -6.5].every(l => near(lv(lg, 'cover', l, 0, 5, true, 0.5), lv(lg, 'cover', l, 300, 6, true, 0.5), 0.01))), 'a spread, level as an overtime ends: the chance the next one starts at');
  ok([[0, 3, false], [300, 4, true], [0, 4, true]].every(([c, n, ot]) => lv('nhl', 'ml', null, c, n, ot, 0.75) > 0.56), 'a hockey favourite, level: still the likelier', lv('nhl', 'ml', null, 0, 3, false, 0.75));
}
// every stat of every league starts where it was priced, rises with its number, is a mirror on the Under, and runs out
const STATS = { nba: [['pts', 20.5, 20], ['reb', 7.5, 7], ['ast', 5.5, 5], ['tpm', 2.5, 2], ['pra', 32.5, 30], ['stk', 1.5, 1], ['tot', 224.5, 200], ['tt', 112.5, 100]], cbb: [['tot', 145.5, 130], ['pts', 12.5, 11]],
  nfl: [['rec', 4.5, 4], ['yds', 55.5, 50], ['ryds', 60.5, 50], ['pyds', 240.5, 220], ['td', 0.5, 0], ['ptd', 1.5, 1], ['tot', 44.5, 40]], cfb: [['tot', 52.5, 45]], nhl: [['sog', 2.5, 2], ['g', 0.5, 0], ['pts', 0.5, 0], ['tot', 5.5, 5]], soccer: [['tot', 2.5, 2], ['tt', 1.5, 1]] };
for (const [lg, list] of Object.entries(STATS)) for (const [st, line, most] of list) {
  const bad = [];
  for (const p0 of [0.2, 0.5, 0.8]) {
    const a = now(lg, st, line, 0, 0.0001, p0).p; if (!near(a, p0, 0.02)) bad.push(['start', p0, a]);
    const lo = now(lg, st, line, 0, 0.5, p0).p, hi = now(lg, st, line, most, 0.5, p0).p; if (!(hi > lo || most === 0)) bad.push(['number', lo, hi]);
    if (!(lo < p0)) bad.push(['nothing by the half', lo]);
    const u = now(lg, st, line, most, 0.5, 1 - p0, { side: 'under' }).p; if (!near(u + hi, 1, 0.01)) bad.push(['under', u, hi]);
    const end = now(lg, st, line, most, 0.999, p0).p; if (!(end < 0.06)) bad.push(['end', end]);
    let was = 1; for (const f of [0.1, 0.3, 0.5, 0.7, 0.9, 0.98]) { const q = now(lg, st, line, 0, f, p0).p; if (q > was + 1e-9) bad.push(['clock', f, q, was]); was = q; }
  }
  ok(!bad.length, `${lg} ${st} ${line}: starts at its fair chance, moves with the number and the clock, Over and Under add to one`, bad.slice(0, 3));
}
// margins: the line given, the team's margin so far
for (const lg of ['nba', 'cbb', 'nfl', 'cfb', 'nhl', 'soccer']) {
  const big = lg === 'nhl' || lg === 'soccer', bad = [], ln = big ? -1.5 : -5.5, up = big ? 2 : 14;
  for (const st of ['cover', 'ml']) for (const p0 of [0.3, 0.55]) {
    const line = st === 'cover' ? ln : null;
    const a = now(lg, st, line, 0, 0.0001, p0).p, h = now(lg, st, line, up, 0.5, p0).p, l = now(lg, st, line, -up, 0.5, p0).p, e = now(lg, st, line, up, 0.995, p0).p;
    if (!near(a, p0, 0.02) || !(l < p0 && p0 < h) || !(e > 0.93)) bad.push([st, p0, a, l, h, e]);
  }
  ok(!bad.length, `${lg} spread and moneyline: start at the fair chance, a lead lifts them, a lead at the end is in`, bad);
}
ok(now('nba', 'ml', null, 20, 0.5, 0.5).p > now('nba', 'ml', null, 20, 0.25, 0.5).p, 'a 20-point lead is worth more later');
ok(now('soccer', 'ml', null, 0, 0.95, 0.5).p < 0.15, 'soccer: a level game late is not a win (three-way)');
ok(now('soccer', 'ml', null, 0, 0.95, 0.5, {}, { yes: false }).p > 0.85, 'soccer: "not to win" in a level game late is nearly in');
ok(near(now('nhl', 'ml', null, 0, 0.97, 0.6).p, 0.5, 0.05), 'NHL: level late is a coin toss (overtime counts)');
// halves and quarters
ok(P.legNow('nba', { stat: 'h1tot' }, at('nba', 'h1tot', 110.5, 108, 1, { per: 'h1' }), 0.5).p === 0, 'a first half over under its line: out');
ok(P.legNow('nba', { stat: 'q1win' }, at('nba', 'q1win', null, 0, 1, { per: 'q1' }), 0.5).p === 0 && P.legNow('nba', { stat: 'q1win', yes: false }, at('nba', 'q1win', null, 0, 1, { per: 'q1' }), 0.5).p === 1, 'a level first quarter: no winner, and its No is in');
ok(P.legNow('nba', { stat: 'q3tot' }, at('nba', 'q3tot', 56.5, 0, 0, { per: 'q3' }), 0.44).p === 0.44, 'a quarter not begun: its fair chance');
ok(near(P.legNow('nba', { stat: 'h1cover' }, at('nba', 'h1cover', -2.5, 0, 0.001, { per: 'h1' }), 0.5).p, 0.5, 0.02), 'a half just begun: its fair chance');
// Moments of games, each with the range its chance must fall in. secs: left in regulation; ot: in overtime, its seconds left (0 in college
// football, which has no clock). The home side's leg; h, a: the score
const sit = (lg, st, line, h, a, secs, p0, o) => { const ot = o && o.ot !== undefined, b = st.replace(/^(h[12]|q\d)/, '');
  return P.legNow(lg, { stat: st, side: (o && o.side) || 'over' }, Object.assign({ st, per: null, v: b === 'tot' ? h + a : b === 'tt' ? h : b === 'btts' ? (h > 0) + (a > 0) : h - a, line, side: 'over', hit: null, me: h, them: a, own: 'home', pfrac: ot ? 1 : 1 - secs / LEN[lg],
    g: { state: 'in', lg, ot, left: ot ? 0 : secs, frac: ot ? 1 : 1 - secs / LEN[lg], clock: ot ? o.ot : secs % 720, home: { score: h }, away: { score: a } } }, o), p0); };
for (const [what, lo, hi, r] of [
  ['NFL up 7, 5:00 left', 0.87, 0.92, sit('nfl', 'ml', null, 24, 17, 300, 0.5)],
  ['NFL up 3, 5:00 left', 0.71, 0.78, sit('nfl', 'ml', null, 20, 17, 300, 0.5)],
  ['NFL up 3, 2:00 left', 0.83, 0.87, sit('nfl', 'ml', null, 20, 17, 120, 0.5)],
  ['NFL up 1, 2:00 left', 0.67, 0.79, sit('nfl', 'ml', null, 24, 23, 120, 0.5)],
  ['NFL down 3, 2:00 left, a 65% favourite', 0.15, 0.20, sit('nfl', 'ml', null, 17, 20, 120, 0.65)],
  ['NFL level at 0:00, a 65% favourite', 0.52, 0.60, sit('nfl', 'ml', null, 20, 20, 0, 0.65)],
  ['NFL over 44.5 at 20-20, 0:00', 0.40, 0.60, sit('nfl', 'tot', 44.5, 20, 20, 0, 0.5)],
  ['college football up 7, 5:00 left', 0.86, 0.92, sit('cfb', 'ml', null, 24, 17, 300, 0.5)],
  ['college football overtime, level', 0.49, 0.51, sit('cfb', 'ml', null, 24, 24, 0, 0.5, { ot: 0 })],
  ['college football overtime, up 7 with the other side to bat', 0.62, 0.78, sit('cfb', 'ml', null, 31, 24, 0, 0.5, { ot: 0 })],
  ['college football overtime, over 55.5 at 24-24', 0.50, 0.75, sit('cfb', 'tot', 55.5, 24, 24, 0, 0.5, { ot: 0 })],
  ['NHL -1.5 up 1, 2:00 left', 0.25, 0.35, sit('nhl', 'cover', -1.5, 3, 2, 120, 0.4)],
  ['NHL moneyline up 1, 2:00 left', 0.87, 0.94, sit('nhl', 'ml', null, 3, 2, 120, 0.5)],
  ['NHL team over 2.5 at 2-2 in overtime', 0.45, 0.55, sit('nhl', 'tt', 2.5, 2, 2, 0, 0.5, { ot: 200 })],
  ['NBA over 224.5 at 110-110, 0:00', 0.97, 1, sit('nba', 'tot', 224.5, 110, 110, 0, 0.5)],
  ['NBA -3.5 level at 0:00', 0.22, 0.40, sit('nba', 'cover', -3.5, 110, 110, 0, 0.5)],
  ['NBA up 3, 2:00 left', 0.73, 0.83, sit('nba', 'ml', null, 110, 107, 120, 0.5)],
  ['NBA 25 points, on 24, level at 0:00', 0.60, 0.90, P.legNow('nba', {}, at('nba', 'pts', 24.5, 24, 1, { g: { state: 'in', frac: 1, clock: 0, home: 110, away: 110 } }), 0.5)],
  ['soccer, both to score, 1-0 at 60', 0.25, 0.45, sit('soccer', 'btts', null, 1, 0, 1800, 0.55)],
  ['soccer, the draw, 0-0 at 75', 0.60, 0.75, sit('soccer', 'draw', null, 0, 0, 900, 0.27)],
  ['soccer, the draw, 1-0 at 75', 0.08, 0.22, sit('soccer', 'draw', null, 1, 0, 900, 0.27)],
]) ok(r.p >= lo && r.p <= hi && !r.locked, `${what}: ${lo} to ${hi}`, r);
// hockey's overtime is worth exactly one goal: what is certain is said so
for (const [what, want, r] of [['over 6.5 at 3-3', 1, sit('nhl', 'tot', 6.5, 3, 3, 300, 0.5)], ['under 5.5 at 2-2 in overtime', 1, sit('nhl', 'tot', 5.5, 2, 2, 0, 0.5, { ot: 200, side: 'under' })], ['+1.5 at 2-2 in overtime', 1, sit('nhl', 'cover', 1.5, 2, 2, 0, 0.7, { ot: 200 })], ['-1.5 there', 0, sit('nhl', 'cover', -1.5, 2, 2, 0, 0.3, { ot: 200 })],
  ['both to score at 1-1', 1, sit('soccer', 'btts', null, 1, 1, 1800, 0.55)], ['its No', 0, sit('soccer', 'btts', null, 1, 1, 1800, 0.45, { side: 'under' })]]) ok(r.p === want && r.locked, `${what}: decided`, r);
ok(!sit('nhl', 'tot', 5.5, 2, 2, 60, 0.5, { side: 'under' }).locked && !sit('nhl', 'tot', 6.5, 4, 2, 60, 0.5).locked && !sit('soccer', 'btts', null, 0, 0, 60, 0.5).locked && !sit('soccer', 'draw', null, 3, 0, 60, 0.3).locked, 'and nothing else before the end');
for (const p0 of [0.1, 0.18, 0.27, 0.35, 0.55]) for (const st of ['btts', 'draw', 'h1draw', 'h1btts']) { const q = sit('soccer', st, null, 0, 0, 5399, p0, { per: st[0] === 'h' ? 'h1' : null }).p; if (!near(q, p0, 0.01)) ok(false, `soccer ${st} starts at its fair chance`, [p0, q]); }
ok(near(sit('soccer', 'draw', null, 1, 0, 900, 0.27).p + sit('soccer', 'draw', null, 1, 0, 900, 0.73, { side: 'under' }).p, 1, 1e-6), 'the draw and its No add to one');
for (const [lg, st] of [['nba', 'mystery'], ['soccer', 'corners'], ['nba', 'pts'], ['nba', 'cover'], ['nba', 'btts']]) { const r = now(lg, st, null, 3, 0.5, 0.4); ok(r.p === 0.4 && !r.locked, `${lg} ${st} with no line, or no model: its fair chance, not in or out`, r); }
ok(now('nba', 'mystery', 2.5, 3, 0.5, 0.4).p === 0.4 && near(P.legNow('nba', {}, at('nba', 'q3cov', -2.5, 0, 0.001, { per: 'q3' }), 0.5).p, 0.5, 0.02), 'a stat not handled, its line passed: the same; a third quarter spread is read as a spread');
// no jump where overtime begins, and a second half runs on into it
for (const [lg, st, line, h, clock] of [['nba', 'tot', 236.5, 110, 300], ['nba', 'cover', -3.5, 110, 300], ['nba', 'ml', null, 110, 300], ['cbb', 'tot', 150.5, 65, 300], ['nfl', 'tot', 44.5, 20, 600], ['nfl', 'cover', -2.5, 20, 600], ['cfb', 'tot', 54.5, 20, 0], ['nhl', 'tot', 6.5, 2, 300], ['nhl', 'ml', null, 2, 300]]) {
  const a = sit(lg, st, line, h, h, 0, 0.45).p, b = sit(lg, st, line, h, h, 0, 0.45, { ot: clock }).p, c = sit(lg, st, line, h, h, 5, 0.45).p; ok(near(a, b, 0.03) && near(a, c, 0.15), `${lg} ${st} level: 0:05, 0:00 and overtime's start agree`, [c, a, b]); }
{ const r = sit('nba', 'h2tot', 112.5, 110, 110, 0, 0.5, { per: 'h2', v: 105, ot: 300 }); ok(r.p > 0.9 && !r.locked, 'a second half total in overtime: still on', r); }
ok(P.legNow('nhl', {}, at('nhl', 'g', 0.5, 0, 1, { g: { state: 'in', ot: true, so: true, frac: 1, clock: 0, home: 2, away: 2 } }), 0.4).p < 0.01, 'a shootout gives a player no goal');
// a blowout, overtime, a double-double, a longest catch
ok(now('nba', 'pts', 24.5, 17, 0.75, 0.5, { g: { state: 'in', frac: 0.75, home: 100, away: 70 } }).p < now('nba', 'pts', 24.5, 17, 0.75, 0.5, { g: { state: 'in', frac: 0.75, home: 100, away: 98 } }).p - 0.03, 'up 30 after three quarters: fewer points to come than up 2');
{ const q = now('nba', 'pts', 24.5, 24, 1, 0.5, { g: { state: 'in', ot: true, frac: 1, left: 0, clock: 240, home: 110, away: 110 } }).p; ok(q > 0.5 && q < 1, 'overtime: one point short with four minutes left is likely', q); }
const dd = (ps, f) => now('nba', 'dd', null, null, f, 0.4, { ps }).p;
ok(near(dd({ pts: 0, reb: 0, ast: 0 }, 0.0001), 0.4, 0.02) && dd({ pts: 14, reb: 8, ast: 2 }, 0.6) > 0.7 && dd({ pts: 12, reb: 10, ast: 1 }, 0.6) === 1 && dd({ pts: 6, reb: 2, ast: 1 }, 0.8) < 0.05, 'double-double: starts at its fair chance, near with 14 and 8, in with 12 and 10', [dd({ pts: 0, reb: 0, ast: 0 }, 0.0001), dd({ pts: 14, reb: 8, ast: 2 }, 0.6)]);
ok(now('nfl', 'long', 19.5, 24, 0.3, 0.5).p === 1 && near(now('nfl', 'long', 19.5, 10, 0.5, 0.5).p, 1 - Math.SQRT1_2, 0.001), 'longest catch: in once one is long enough, else the time left\'s share');
ok(now('nba', 'mystery', 5.5, 2, 0.5, null).p === null, 'no fair chance kept and not decided: none said');

// the slip
const S = (p0, p, j0, row) => P.slipNow({ legs: p0.map((x, i) => ({ p0: x, p: p[i] })), j0, row });
ok(S([0.5, 0.5], [0.5, 0.5], 0.33) && near(S([0.5, 0.5], [0.5, 0.5], 0.33), 0.33, 0.002), 'two legs not moved: the slip\'s own chance');
ok(near(S([0.5, 0.6], [0.5, 0.6], 0.2), 0.2, 0.002), 'two that pull apart: the same');
ok(S([0.5, 0.5], [0, 0.9], 0.33) === 0 && S([0.5, 0.5], [1, 1], 0.33) === 1 && S([0.5, 0.5], [1, 0.7], 0.33) === 0.7, 'a leg out: 0; all in: 1; one in: the other\'s chance');
ok(S([0.5, 0.5], [null, 0.9], 0.33) === null, 'a leg with no chance: none for the slip');
ok(near(S([0.5, 0.5, 0.5], [0.5, 0.5, 0.5], 0.22), 0.22, 0.003) && near(S([0.5, 0.5, 0.5], [0.5, 0.5, 0.5], 0.08), 0.08, 0.003), 'three legs with no r\'s, not moved: the slip\'s own chance');
ok(S([0.5, 0.5, 0.5], [1, 0.6, 0.6], 0.22) > 0.36, 'three, one in: the two left stay tied together');
{ const row = { legs: [{}, {}, {}], rs: [0.3, 0.3, 0.2] }, j = LF.triSafe([0.5, 0.5, 0.5], row.rs), q = S([0.5, 0.5, 0.5], [0.7, 0.6, 0.5], j, row);
  ok(near(q, LF.triSafe([0.7, 0.6, 0.5], row.rs), 0.002), 'three legs on a board\'s row: its pair r\'s', q); }
{ let bad = 0; for (let i = 0; i < 300; i++) { const r = k => ((i * 7919 + k * 104729) % 997) / 1000 + 0.001, a = [r(1), r(2), r(3)], b = [r(4), r(5), r(6)], q = S(a, b, a[0] * a[1] * a[2] * (0.6 + r(7))); if (!(q <= Math.min(...b) + 1e-9 && q >= Math.max(0, b[0] + b[1] + b[2] - 2) - 1e-9)) bad++; }
  ok(!bad, 'never above the smallest leg, nor under what the legs leave possible (300 slips)', bad); }
ok(near(P.guessLegs(2, 0.25)[0], 0.5, 1e-9) && P.guessLegs(3, 0.125).length === 3, 'legs with no chance of their own: an even split');
{ const t0 = Date.now(); for (let i = 0; i < 400; i++) now('nba', 'pra', 30.5, i % 30, 0.5, 0.5); const ms = Date.now() - t0; ok(ms < 1500, '400 legs in ' + ms + ' ms'); }
{ const t0 = Date.now(); for (let i = 0; i < 400; i++) sit(['nba', 'nfl', 'nhl', 'cfb'][i % 4], i % 8 < 4 ? 'tot' : 'cover', i % 8 < 4 ? 220.5 : -3.5, 100, 100 + i % 3, 120, 0.5); const ms = Date.now() - t0; ok(ms < 3000, '400 game lines two minutes from the end in ' + ms + ' ms'); }
console.log(fails ? fails + ' FAILED' : 'ALL LIVE PROJECT CHECKS PASS');
process.exit(fails ? 1 : 0);
