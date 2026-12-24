#!/usr/bin/env node
// legFair.js: one fair value a leg (12-5). Max's screenshot as the case: Isaiah Likely U4.5 receptions on two
// Compare slips, -107 on the Kalshi slip (priced first) and +144 on the Novig slip (priced 5 minutes later, after the
// books moved). The Kalshi slip must come back at the newer read, its EV down from +21.5%, nothing held (Max,
// 12-5: "Why can't we just update it if the FV changes?"); the Novig slip as it was. No network, no server. Prints PASS.
'use strict';
const assert = require('assert');
const F = require('../legFair.js');

const prob = o => (o > 0 ? 100 / (o + 100) : -o / (-o + 100));
const t0 = 1796000000;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const near = (a, b, tol, m) => { assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b}`); n++; };

// 1. the joint is sgp.joint's (values from sgp.py)
near(F.joint(0.87, 0.517, 0.558), 0.454216, 2e-6, 'joint 0.87');
near(F.joint(0.3, 0.4, 0.6), 0.284927, 2e-6, 'joint 0.3');
near(F.joint(-0.2, 0.7, 0.2), 0.119627, 2e-6, 'joint -0.2');

// 2. Max's case
const recU = (p, extra) => Object.assign({ stat: 'rec', side: 'under', line: 4.5, p, fair: 0, text: 'under 5 receptions' }, extra || {});
const ydsU = (line, p) => ({ stat: 'yds', side: 'under', line, p, fair: 0, text: `under ${line + 0.5} receiving yards` });
const pK = [prob(-107), prob(-126)], pN = [prob(144), prob(-103)];
const jK = F.joint(0.87, pK[0], pK[1]), jN = F.joint(0.87, pN[0], pN[1]);
const kal = { key: 'K1', player: 'Isaiah Likely', at: t0, legs: [recU(pK[0], { yes: false, no: pK[0] }), ydsU(49.5, pK[1])], r: 0.87, j: jK,
  slip_x: 2.68, ev: (1 / (1 / jK)) * 2.68 - 1, qk: 319, wager: 797.5 };
const nov = { key: 'N1', player: 'Isaiah Likely', at: t0 + 300, legs: [recU(pN[0]), ydsU(50.5, pN[1])], r: 0.87, j: jN, slip_x: 2.99, ev: 0.096, qk: 120, wager: 301 };
const idx = F.build([{ league: 'kalshinfl', sport: 'nfl', row: kal }, { league: 'nfl', sport: 'nfl', row: nov }]);
ok(idx.get('nfl|isaiah likely|rec|4.5').under.board === 'nfl', 'the newer read of U4.5 REC is the Novig board\'s');

const k = F.reprice('nfl', kal, idx);
ok(k.row !== kal && k.moved.length === 1 && k.moved[0].i === 0, 'the Kalshi slip\'s receptions leg is repriced');
near(k.row.legs[0].p, pN[0], 1e-12, 'at the Novig slip\'s read');
ok(k.row.legfair.moved[0].was === pK[0] && k.row.legs[1] === kal.legs[1] && !('was' in k.row.legs[0]), 'what it was is on legfair only; the yards leg is the same object');
const jWant = F.joint(0.87, pN[0], pK[1]);   // two legs: the r that gave the joint (0.87 here), at the new legs
near(k.row.j, jWant, 2e-4, 'the joint moved at the slip\'s own r');
ok(k.row.ev < 0.05 && kal.ev > 0.2, `EV ${kal.ev.toFixed(3)} -> ${k.row.ev.toFixed(3)}`);
ok(!('legMoved' in k.row), 'a big move is not held: just the new numbers');
ok(kal.j === jK && kal.legs[0].p === pK[0] && !kal.legMoved, 'the stored row is never changed');
near(k.row.wager / k.row.qk, kal.wager / kal.qk, 1e-9, 'the stake is the row\'s own unit');

const nv = F.reprice('nfl', nov, idx);
ok(nv.row === nov && !nv.moved.length, 'the Novig slip (the newest read) is as it was');

// 3. a small move: repriced, not held
const nov2 = Object.assign({}, nov, { key: 'N2', legs: [recU(pK[0] - 0.01), ydsU(50.5, pN[1])] });
const s = F.reprice('nfl', kal, F.build([{ league: 'kalshinfl', sport: 'nfl', row: kal }, { league: 'nfl', sport: 'nfl', row: nov2 }]));
ok(s.moved.length === 1 && s.row.j < kal.j, 'a 1-point move reprices too');

// 4. what is not kept
const wide = F.build([{ league: 'nfl', sport: 'nfl', row: nov, wide: true }]);
ok(!wide.size, 'a wide-book board\'s legs are not kept');
const shifted = F.build([{ league: 'kalshinfl', sport: 'nfl', row: Object.assign({}, nov, { legs: [recU(0.4, { from: 5.5 }), ydsU(50.5, 0.5)] }) }]);
ok(!shifted.has('nfl|isaiah likely|rec|4.5'), 'a leg read off another line is not kept');
const mate = { player: 'Isaiah Likely', at: t0 + 600, legs: [{ stat: 'ptd', side: 'over', line: 1.5, p: 0.4, text: 'McCarthy 2+ passing TDs' }, { stat: 'td', side: 'over', line: 0.5, p: 0.3, text: 'anytime touchdown' }] };
const mi = F.build([{ league: 'kalshinfl', sport: 'nfl', row: mate }]);
ok(!mi.has('nfl|isaiah likely|ptd|1.5') && mi.has('nfl|isaiah likely|td|0.5'), 'a teammate\'s leg named by last name is not his');
const named = { player: 'Rasheen Ali + Isaiah Likely', kind: 'mates', at: t0, legs: [{ stat: 'rec', side: 'over', line: 2.5, p: 0.5, text: 'Ali 3+ receptions' }, { stat: 'yds', side: 'over', line: 30.5, p: 0.5, text: 'Likely 31+ receiving yards' }] };
const ni = F.build([{ league: 'nfl', sport: 'nfl', row: named }]);
ok(ni.has('nfl|rasheen ali|rec|2.5') && ni.has('nfl|isaiah likely|yds|30.5'), 'a teammates slip\'s legs are each player\'s');
ok(!F.build([{ league: 'nfl', sport: 'nba', row: Object.assign({}, nov, { legs: [{ stat: 'spread', side: 'over', line: -3.5, p: 0.5 }, recU(0.4)] }) }]).has('nba|isaiah likely|spread|-3.5'), 'a game line with no Novig outcome is not kept');

// 4b. a game line, every sport: kept by Novig's outcome id (a Novig board's leg is the outcome; the others carry it as nv)
const OC = '11111111-2222-4333-8444-555555555555';
const cbbK = { key: 'KC', player: 'Duke at UNC', at: t0, j: F.joint(0.3, 0.52, 0.5), r: 0.3, slip_x: 4.2, qk: 10, wager: 25,
  legs: [{ stat: 'cover', side: 'over', yes: true, line: 7.5, p: 0.52, id: 'KXNCAAMBSPREAD-X-DUKE7', nv: OC }, { stat: 'over', side: 'over', line: 150.5, p: 0.5, id: 'KXNCAAMBTOTAL-X-150' }] };
const cbbN = { key: 'NC', player: 'Duke at UNC', at: t0 + 120, legs: [{ stat: 'cover', side: 'over', line: 7.5, p: 0.47, id: OC }, { stat: 'over', side: 'under', line: 150.5, p: 0.49, id: '99999999-2222-4333-8444-555555555555' }] };
const gi = F.build([{ league: 'kalshicbb', sport: 'cbb', row: cbbK }, { league: 'cbb', sport: 'cbb', row: cbbN }]);
ok(gi.get(`cbb|o|${OC}`).x.board === 'cbb', 'a CBB spread is kept by Novig\'s outcome id, the newer read the Novig board\'s');
const gk = F.reprice('cbb', cbbK, gi);
ok(gk.moved.length === 1 && gk.row.legs[0].p === 0.47 && gk.row.j < cbbK.j, 'the Kalshi CBB slip\'s spread leg is repriced at it');
ok(!gi.has('cbb|o|undefined') && F.reprice('cbb', cbbN, gi).row === cbbN, 'the Novig slip (the newer read) is as it was');

// 5. a Kalshi Yes leg carries its No (pick_leg's L.no): the Under is kept off the same read
const yes = { player: 'Isaiah Likely', at: t0 + 900, legs: [{ stat: 'rec', side: 'over', yes: true, line: 4.5, p: 0.58, no: 0.41 }, ydsU(50.5, 0.5)] };
const yi = F.build([{ league: 'kalshinfl', sport: 'nfl', row: yes }]).get('nfl|isaiah likely|rec|4.5');
ok(yi.over.p === 0.58 && yi.under.p === 0.41, 'a Yes leg\'s No is kept as the Under');

// 6. three legs: moved with the legs, never above the least likely one
const tri = { player: 'X', at: t0, legs: [{ stat: 'pts', side: 'over', line: 20.5, p: 0.5 }, { stat: 'reb', side: 'over', line: 5.5, p: 0.5 }, { stat: 'ast', side: 'over', line: 4.5, p: 0.5 }], j: 0.3, slip_x: 4, qk: 10, wager: 25 };
const triN = { player: 'X', at: t0 + 100, legs: [{ stat: 'pts', side: 'over', line: 20.5, p: 0.4 }, { stat: 'stl', side: 'over', line: 0.5, p: 0.6 }] };
const t3 = F.reprice('nba', tri, F.build([{ league: 'kalshinbaall', sport: 'nba', row: tri }, { league: 'nba', sport: 'nba', row: triN }]));
near(t3.row.j, 0.3 * 0.4 / 0.5, 1e-12, 'three legs: the joint scaled by the leg\'s move');
ok(t3.moved.length === 1, 'the three-leg slip\'s moved leg is noted');

// 6b. three legs with their pair r's (Max, 12-6, Isaiah Likely 5+ rec, 50+ yds, TD at +362 on Compare: "Can we check
// FV. Looks high"): the three-way copula again at the new legs, not the old lift. Priced at longer legs, then the
// legs shortened to -121, -103, +259: his r's (0.868, 0.427, 0.410) give +449 there; the old rule gave about +366.
near(F.triJoint([0.5, 0.4, 0.3], 0.5, 0.3, 0.2), 0.11649864, 1e-6, 'triJoint is price.tri_joint (0.11649864 from price.py)');
const LR = [0.868, 0.427, 0.41], lOld = [0.5, 0.45, 0.22], lNow = [prob(-121), prob(-103), prob(259)];
near(F.triSafe(lNow, LR), 0.1822963, 1e-6, 'triSafe is scan.tri_safe (0.1822963 from scan.py)');
const lk3 = { player: 'Isaiah Likely', kind: 'own3', at: t0, rs: LR, tri_fix: 1, j: F.triSafe(lOld, LR), slip_x: 5.66, qk: 1, wager: 250,
  legs: [{ stat: 'rec', side: 'over', line: 4.5, p: lOld[0] }, { stat: 'yds', side: 'over', line: 49.5, p: lOld[1] }, { stat: 'td', side: 'over', line: 0.5, p: lOld[2] }] };
const lkLive = F.build([{ league: 'kalshinfl', sport: 'nfl', row: lk3 }]);
F.addReads(lkLive, { 'nfl|isaiah likely|rec|4.5': { over: lNow[0] }, 'nfl|isaiah likely|yds|49.5': { over: lNow[1] }, 'nfl|isaiah likely|td|0.5': { over: lNow[2] } }, t0 + 60);
const lr = F.reprice('nfl', lk3, lkLive);
ok(lr.moved.length === 3, 'all three of Likely\'s legs are repriced');
near(lr.row.j, F.triSafe(lNow, LR), 1e-9, 'the joint is the three-way copula at the new legs');
ok(lr.row.fair === 449 && lr.row.ev < 0.05, `+449, EV at 5.66x ${(lr.row.ev * 100).toFixed(1)}% (was +366 and 22%)`);
const cut = Object.assign({}, lk3, { kind: 'stackline', tri_fix: 0.95, j: 0.95 * F.triSafe(lOld, LR) });
near(F.moveJoint(cut, lOld, lNow), 0.95 * F.triSafe(lNow, LR), 1e-9, 'a row\'s cut over the three-way joint is kept');
const dd = Object.assign({}, lk3, { kind: 'dd' });
near(F.moveJoint(dd, lOld, lNow), Math.min(dd.j * lNow.reduce((x, y) => x * y) / lOld.reduce((x, y) => x * y), Math.min(...lNow)), 1e-12, 'a double-double slip is moved with its legs, as before');
// A forced three-leg slip (points beside threes: the points leg is implied) is the other two legs' joint, as
// book_util.forced_again prices it: the implied leg's move changes nothing.
{
  const fl = [{ stat: 'pts', p: 0.80 }, { stat: 'tpm', p: 0.35 }, { stat: 'reb', p: 0.50 }];
  const fr = { forced: true, legs: fl, j: F.joint(0.2, 0.35, 0.50) };
  near(F.moveJoint(fr, [0.80, 0.35, 0.50], [0.88, 0.35, 0.50]), fr.j, 1e-6, 'a forced three-leg slip: the implied points leg moving leaves the joint where it was');
  near(F.moveJoint(fr, [0.80, 0.35, 0.50], [0.80, 0.40, 0.50]), F.joint(0.2, 0.40, 0.50), 1e-6, 'and a leg that counts moves it at the same r');
  const nf = { forced: true, legs: [{ stat: 'rec', p: 0.9 }, { stat: 'yds', p: 0.3 }, { stat: 'td', p: 0.4 }], j: F.joint(0.6, 0.3, 0.4) };
  ok(F.moveJoint(nf, [0.9, 0.3, 0.4], [0.2, 0.3, 0.4]) <= 0.2 + 1e-12, 'an NFL forced slip is never above its least likely leg');
  const py = require('child_process').spawnSync(process.env.PYTHON || 'python3', ['-c',
    'import sys,json; sys.path.insert(0, sys.argv[1]); import book_util; print(json.dumps([list(x) for x in book_util.IMPLIED]))',
    require('path').join(__dirname, '..', '.claude', 'skills', 'nba-sgp-fv')], { encoding: 'utf8' });
  ok(py.status === 0 && JSON.stringify(JSON.parse(py.stdout)) === JSON.stringify(F.IMPLIED), 'legFair.IMPLIED is book_util.IMPLIED');
}

// 7. every leg each minute (leg_refresh.py; Max, 12-5: "What if we just updated every FV every 1 minute?"): its answers
// are the newest reads (board "live"), a board's later read still wins, and the stored rows are not touched
const live = F.build([{ league: 'kalshinfl', sport: 'nfl', row: kal }, { league: 'nfl', sport: 'nfl', row: nov }]);
const before = JSON.stringify(kal);
F.addReads(live, { 'nfl|isaiah likely|rec|4.5': { over: 0.45, under: 0.56 }, 'nfl|isaiah likely|yds|50.5': { under: 2 },
  [`cbb|o|${OC}`]: { x: 0.5 } }, t0 + 1000);
ok(live.get('nfl|isaiah likely|rec|4.5').under.board === 'live' && live.get('nfl|isaiah likely|rec|4.5').under.p === 0.56 &&
   live.get('nfl|isaiah likely|rec|4.5').over.p === 0.45, 'addReads: the run\'s Over and Under are the newest reads, board "live"');
ok(live.get('nfl|isaiah likely|yds|50.5').under.p === pN[1], '... a value outside 0..1 is not taken');
ok(live.get(`cbb|o|${OC}`).x.p === 0.5, '... a game line\'s x');
const lk = F.reprice('nfl', kal, live), ln = F.reprice('nfl', nov, live);
ok(lk.row.legs[0].p === 0.56 && ln.row.legs[0].p === 0.56 && ln.moved[0].board === 'live', 'both slips are repriced at the live read');
ok(JSON.stringify(kal) === before && nov.legs[0].p === pN[0], '... the stored rows unchanged');
F.addReads(live, { 'nfl|isaiah likely|rec|4.5': { under: 0.3 } }, t0 + 100);
ok(live.get('nfl|isaiah likely|rec|4.5').under.p === 0.56, 'an older run does not replace a newer read');
const later = Object.assign({}, nov, { at: t0 + 2000, legs: [recU(0.61), ydsU(50.5, pN[1])] });
const li = F.build([{ league: 'nfl', sport: 'nfl', row: later }]);
F.addReads(li, { 'nfl|isaiah likely|rec|4.5': { under: 0.56 } }, t0 + 1000);
ok(li.get('nfl|isaiah likely|rec|4.5').under.p === 0.61, 'a board that read the leg after the run keeps its own read');
ok(F.addReads(li, null, t0) === li && F.addReads(li, {}, 0) === li, 'nothing to add: the index as it was');

// 8. the watch: distinct legs of the non-wide rows, each with what leg_refresh.py needs to price it
const gK = { key: 'G1', player: 'BOS at NYK', at: t0, starts: 1796100000000, legs: [
  { stat: 'cover', side: 'over', yes: false, line: 3.5, p: 0.49, id: 'KXNBASPREAD-X-BOS3', nv: OC }, recU(0.5)] };
const gP = { key: 'G2', player: 'BOS at NYK', at: t0, starts: 1796090000000, legs: [
  { stat: 'cover', side: 'over', sell: true, line: 3.5, p: 0.49, id: 'nba-bos-nyk-spread-3pt5', nv: OC }, ydsU(50.5, 0.5)] };
const w = F.watch([{ league: 'kalshinbaall', sport: 'nba', row: gK, book: 'kalshi' }, { league: 'kalshipolynbaall', sport: 'nba', row: gP, book: 'polymarket' },
  { league: 'nfl', sport: 'nfl', row: nov, book: 'novig' }, { league: 'kalshinfl', sport: 'nfl', row: kal, book: 'kalshi' },
  { league: 'nfl', sport: 'nfl', row: Object.assign({}, nov, { legs: [recU(0.4, { line: 9.5 }), ydsU(50.5, 0.5)] }), wide: true, book: 'novig' },
  { league: 'cbb', sport: 'cbb', row: cbbN, book: 'novig' }]);
const g = w[`nba|o|${OC}`];
ok(g && g.nv === OC && g.sides.join() === 'x' && g.kalshi.id === 'KXNBASPREAD-X-BOS3' && g.kalshi.yes === false &&
   g.polymarket.id === 'nba-bos-nyk-spread-3pt5' && g.polymarket.yes === false && g.starts === 1796090000000,
   'watch: a game line by Novig\'s outcome, with the Kalshi ticker and Polymarket slug and their side, the soonest start');
const wr = w['nfl|isaiah likely|rec|4.5'];
ok(wr && wr.player === 'Isaiah Likely' && wr.stat === 'rec' && wr.line === 4.5 && wr.sides.join() === 'under' && wr.sport === 'nfl',
   'watch: a prop by sport, player, stat, line and side, once for the two slips');
ok(w['nfl|isaiah likely|yds|49.5'] && w['nfl|isaiah likely|yds|50.5'] && !w['nfl|isaiah likely|rec|9.5'], '... every distinct line; a wide board\'s legs left out');
ok(w[`cbb|o|${OC}`] && !w[`cbb|o|${OC}`].kalshi, '... a Novig board\'s game line is its outcome, no exchange market');

// 9. The Bet's read_at (Max, 12-8: "I thought FV was updated all the time with the websockets"): with opt.stamp a
// leg the live refresh read after the leg's own read carries that read's time, so the Bet's HELD_S counts from it.
const sr = { key: 'S1', player: 'Isaiah Likely', at: t0, r: 0.87, j: F.joint(0.87, 0.5, 0.45), slip_x: 4, qk: 10, wager: 25,
  legs: [recU(0.5), ydsU(49.5, 0.45)] };
const si = F.build([{ league: 'kalshinfl', sport: 'nfl', row: sr }]);
F.addReads(si, { 'nfl|isaiah likely|rec|4.5': { under: 0.42 }, 'nfl|isaiah likely|yds|49.5': { under: 0.45 + 0.0001 } }, t0 + 600);
const s1 = F.reprice('nfl', sr, si, { stamp: true });
ok(s1.moved.length === 1 && s1.row.legs[0].p === 0.42 && s1.row.legs[0].read_at === t0 + 600, 'a moved leg carries the live read\'s time as read_at');
ok(s1.row.legs[1].read_at === t0 + 600 && s1.row.legs[1].p === sr.legs[1].p && s1.moved.every(m => m.i !== 1),
   'a leg the read found where it was: read_at stamped, its value as it was, not reported as moved');
ok(!('read_at' in sr.legs[0]) && !('read_at' in sr.legs[1]), '... the row given is not changed');
const s0 = F.reprice('nfl', sr, si);
ok(!('read_at' in s0.row.legs[0]) && !('read_at' in s0.row.legs[1]) && s0.row.legs[1] === sr.legs[1], 'without stamp (the pages): no read_at, as before');
// nothing moved, a newer read: with stamp a copy with read_at and moved empty; without, the same object
const si2 = F.build([{ league: 'kalshinfl', sport: 'nfl', row: sr }]);
F.addReads(si2, { 'nfl|isaiah likely|rec|4.5': { under: 0.5 } }, t0 + 300);
const s2 = F.reprice('nfl', sr, si2, { stamp: true });
ok(s2.row !== sr && !s2.moved.length && s2.row.legs[0].read_at === t0 + 300 && s2.row.legs[1] === sr.legs[1] && s2.row.j === sr.j && !s2.row.legfair,
   'nothing moved, the read confirms a leg: stamped on a copy, nothing else changed, no legfair');
ok(F.reprice('nfl', sr, si2).row === sr, '... without stamp: the same object (nothing changed)');
// an older read, or one no newer than the leg's own read_at, doesn't stamp
const own = Object.assign({}, sr, { legs: [recU(0.5, { read_at: t0 + 400 }), sr.legs[1]] });
ok(F.reprice('nfl', own, si2, { stamp: true }).row === own, 'a read older than the leg\'s own read_at stamps nothing');
const si3 = F.build([{ league: 'kalshinfl', sport: 'nfl', row: sr }]);
F.addReads(si3, { 'nfl|isaiah likely|rec|4.5': { under: 0.5 } }, t0 - 60);
ok(F.reprice('nfl', sr, si3, { stamp: true }).row === sr, 'a read older than the row\'s "at" stamps nothing');
// a leg read off another line (L.from) is never stamped
const fr = Object.assign({}, sr, { legs: [recU(0.5, { from: 5.5 }), sr.legs[1]] });
ok(!('read_at' in F.reprice('nfl', fr, si2, { stamp: true }).row.legs[0]), 'a leg read off another line (from) is not stamped');
// another board's newer read moves the leg but doesn't stamp it (its time is that row's, not always a book read)
const brd = F.build([{ league: 'kalshinfl', sport: 'nfl', row: sr }, { league: 'nfl', sport: 'nfl', row: Object.assign({}, sr, { at: t0 + 900, legs: [recU(0.4), ydsU(49.5, 0.45)] }) }]);
const s4 = F.reprice('nfl', sr, brd, { stamp: true });
ok(s4.moved.length === 1 && s4.row.legs[0].p === 0.4 && !('read_at' in s4.row.legs[0]), 'a board\'s newer read moves a leg, with no read_at');
// a fast run's kept leg: its own read time (leg_fv.json "read"), not the run's
const si5 = F.build([{ league: 'kalshinfl', sport: 'nfl', row: sr }]);
F.addReads(si5, { 'nfl|isaiah likely|rec|4.5': { under: 0.5 }, 'nfl|isaiah likely|yds|49.5': { under: 0.45 } }, t0 + 900,
  'live', { 'nfl|isaiah likely|rec|4.5': t0 + 840, 'nfl|isaiah likely|yds|49.5': 0 });
const s5 = F.reprice('nfl', sr, si5, { stamp: true });
ok(s5.row.legs[0].read_at === t0 + 840 && !('read_at' in s5.row.legs[1]), 'a kept leg is stamped at its own read, one with no good read time not at all');
ok(si5.get('nfl|isaiah likely|rec|4.5').under.at === t0 + 900, '... the index\'s "at" (what the pages show) is the run\'s, as before');
// 10. which read is the newest goes by when a book was read (12-22). A pass's row is stamped at its quote, minutes after
// its legs were read (L.read_at; a Novig row's fv_at): the refresh's read in between is the newer one
const pass = at => Object.assign({}, sr, { at, legs: [recU(0.5, { read_at: t0 }), Object.assign(ydsU(49.5, 0.45), { read_at: t0 })] });
const p1 = pass(t0 + 1200), pi = F.build([{ league: 'kalshinfl', sport: 'nfl', row: p1 }]);
ok(pi.get('nfl|isaiah likely|rec|4.5').under.at === t0, 'a leg is indexed at its own read, not at the row\'s quote');
F.addReads(pi, { 'nfl|isaiah likely|rec|4.5': { under: 0.42 } }, t0 + 1100);
const pr1 = F.reprice('nfl', p1, pi);
ok(pr1.moved.length === 1 && pr1.row.legs[0].p === 0.42 && pr1.row.ev < p1.j * 4 - 1 && pr1.row.at === t0 + 1200, 'a slip quoted after the refresh is priced at the refresh\'s read of its leg, its "at" still the quote\'s');
const n1 = Object.assign({}, sr, { at: t0 + 1200, fv_at: t0 }), n1i = F.build([{ league: 'nfl', sport: 'nfl', row: n1 }]);
F.addReads(n1i, { 'nfl|isaiah likely|rec|4.5': { under: 0.42 } }, t0 + 1100);
ok(F.reprice('nfl', n1, n1i).row.legs[0].p === 0.42 && F.legAt(n1.legs[0], n1) === t0, '... and a Novig row by its fv_at');
ok(F.legAt({ p: 0.5 }, { at: t0, fv_at: t0 + 50 }) === t0 && F.legAt({ p: 0.5, read_at: 7 }, { at: t0 }) === 7 && F.legAt({ p: 0.5 }, { at: t0 }) === t0, 'legAt: read_at, else fv_at where it is before "at", else "at"');
// a leg the refresh kept from an earlier run (its "read") does not beat a pass that has read it since
const ki = F.build([{ league: 'kalshinfl', sport: 'nfl', row: pass(t0 + 3) }]);
F.addReads(ki, { 'nfl|isaiah likely|rec|4.5': { under: 0.40 } }, t0 + 5, 'live', { 'nfl|isaiah likely|rec|4.5': t0 - 55 });
ok(ki.get('nfl|isaiah likely|rec|4.5').under.p === 0.5, 'a kept read from before the pass\'s loses to it, however new the run');
const old = Object.assign({}, sr, { at: t0 - 30 });
F.addReads(ki, { 'nfl|isaiah likely|yds|49.5': { under: 0.40 } }, t0 + 5, 'live', { 'nfl|isaiah likely|yds|49.5': t0 + 4 });
ok(F.reprice('nfl', old, ki).row.legs[1].p === 0.40, '... one read after it wins');

// "St. Brown 71+ REC YDS" on a teammates slip: "St." was read as the last name, so his leg had no key (12-22)
const sb = { player: 'Jared Goff + Amon-Ra St. Brown', kind: 'mate', legs: [{ stat: 'pyds', line: 250.5, text: 'Goff 251+ PASS YDS' }, { stat: 'yds', line: 70.5, text: 'St. Brown 71+ REC YDS' }] };
ok(F.legPlayer(sb.legs[1], sb, 1) === 'Amon-Ra St. Brown' && F.legPlayer(sb.legs[0], sb, 0) === 'Jared Goff', 'St. Brown\'s leg is his');

// A double-double with two of his other legs, moved: price.dd_three's own answers at the old legs and the new (12-22).
// Scaled by the legs' move, the first came back 6% too likely.
for (const [r, rs, was, j, now, want] of [   // r of his other two, the row's rs, the legs, the joint, the new legs, the joint there
  [0.1757, null, [0.58239, 0.62823, 0.32839], 0.214685, [0.61333, 0.65805, 0.3578], 0.242198],
  [0.1757, null, [0.58239, 0.62823, 0.32839], 0.214685, [0.55092, 0.59761, 0.30001], 0.18906],
  [0.1948, null, [0.56031, 0.40843, 0.45963], 0.214197, [0.59163, 0.43976, 0.49148], 0.242415],
  [0.05, [0.05, 0.75, 0.12], [0.6, 0.5, 0.59149], 0.293311, [0.63056, 0.53188, 0.62224], 0.326971],
  [0.05, [0.05, 0.75, 0.12], [0.6, 0.5, 0.59149], 0.293311, [0.56881, 0.46812, 0.56016], 0.261097],
]) {
  const row = { kind: 'dd', r, j, legs: ['a', 'b', 'dd'].map(stat => ({ stat })) };
  if (rs) row.rs = rs;
  near(F.moveJoint(row, was, now) / want, 1, 0.01, 'a double-double slip moved');
}

// two teammates with one last name (Max, 12-9, Jack Hughes 2+ PTS + Luke Hughes 1+ PTS: Luke's leg priced as Jack's):
// each leg is its own skater's, by its place; where that can't be told, nobody's
const hh = { player: 'Jack Hughes + Luke Hughes', kind: 'mate', legs: [{ stat: 'pts', line: 1.5, text: 'Hughes 2+ PTS' }, { stat: 'pts', line: 0.5, text: 'Hughes 1+ PTS' }] };
// a Usage swap: two players on four legs, whose each is only in the label (Max, 12-24)
{
  const t0 = 1798130000, sw = { key: 'sw', build: 'swap', kind: 'swap', player: 'Jamal Murray + Nikola Jokic', starts: 1798252500000, at: t0, j: 0.0573, fair: 1645, fair_x: 17.45, slip_x: 19.95, ev: 0.143, qk: 0.19, wager: 47, r: -0.01,
    label: 'Murray under 6 assists · Murray 25+ points · Jokic 10+ assists · Jokic under 25 points',
    legs: [['ast', 5.5, false, 0.435, 'under 6 assists'], ['pts', 24.5, true, 0.431, '25+ points'], ['ast', 9.5, true, 0.448, '10+ assists'], ['pts', 24.5, false, 0.535, 'under 25 points']]
      .map(([stat, line, yes, p, text], n) => ({ id: 'KX' + n, stat, line, yes, p, fair: 100, text })) };
  const ks = sw.legs.map((L, n) => F.legKey('nba', L, sw, n));
  ok(ks.join() === ['nba|jamal murray|ast|5.5', 'nba|jamal murray|pts|24.5', 'nba|nikola jokic|ast|9.5', 'nba|nikola jokic|pts|24.5'].map(k => k + '|2026-12-25').join(), 'a Usage swap: each leg keyed to its own player (' + ks.join(' ') + ')');
  const idx = F.addReads(new Map(), { [ks[0]]: { over: 0.6, under: 0.4 }, [ks[3]]: { over: 0.465, under: 0.535 } }, t0 + 60), m = F.reprice('nba', sw, idx);
  ok(m.moved.length === 1 && m.row.legs[0].p === 0.4 && m.row.legs[1].p === 0.431 && Math.abs(m.row.j - sw.j * 0.4 / 0.435) < 1e-9 && m.row.r === sw.r, 'its Under moves on the refresh\'s Under and the joint with it, its r as it was');
  ok(F.legPlayer(sw.legs[0], Object.assign({}, sw, { label: 'Murray under 6 assists' }), 0) === null, '... a label with a piece missing: not guessed');
}
ok(F.legPlayer(hh.legs[0], hh, 0) === 'Jack Hughes' && F.legPlayer(hh.legs[1], hh, 1) === 'Luke Hughes', 'two Hughes on one slip: each leg its own skater');
ok(F.legKey('nhl', hh.legs[1], hh, 1) === 'nhl|luke hughes|pts|0.5', '... Luke\'s leg is kept under Luke');
ok(F.legPlayer(hh.legs[1], Object.assign({}, hh, { legs: hh.legs.concat([{ stat: 'g', line: 0.5, text: 'Hughes 1+ G' }]) }), 1) === null, '... three legs on the two: not told, so not priced again');

// a game line Novig doesn't list (12-12, Max: "It should cover ALL FVs"; TEN wins 1Q sat at its pass's read): keyed by
// the exchange's market and side, Kalshi's first, so the refresh prices it and a leg on both boards is one key
const kq = { stat: 'q1win', line: 0, yes: true, id: 'KXNFL1Q-26DEC14TENDET-TEN', ex: { polymarket: { id: 'pm-q1-ten', yes: true } } };
const pq = { stat: 'q1win', line: 0, sell: false, yes: true, id: 'pm-q1-ten', ex: { kalshi: { id: 'KXNFL1Q-26DEC14TENDET-TEN', yes: true } } };
ok(F.legKey('nfl', kq, {}, 0) === 'nfl|o|k:KXNFL1Q-26DEC14TENDET-TEN:y' && F.legKey('nfl', pq, {}, 0) === F.legKey('nfl', kq, {}, 0), 'a 1Q winner on Kalshi\'s and Polymarket\'s boards: one key, Kalshi\'s ticker');
ok(F.keySide(F.legKey('nfl', kq, {}, 0), kq) === 'x', '... kept as a game line (side x)');
ok(F.legKey('nfl', { stat: 'q1cov', line: 0.5, yes: false, id: 'KXNFL1QSPREAD-26DEC14TENDET-DET0' }, {}, 0) === 'nfl|o|k:KXNFL1QSPREAD-26DEC14TENDET-DET0:n', '... a No on Kalshi\'s market is its own key');
ok(F.legKey('nfl', { stat: 'ftd', line: 0, sell: true, id: 'pm-ftd-ten' }, {}, 0) === 'nfl|o|p:pm-ftd-ten:n', '... Polymarket alone: its slug, a sold side n');
ok(F.legKey('nfl', { stat: 'cover', line: 2.5, nv: '0a1b2c3d-0000-4000-8000-000000000001', id: 'KXNFLSPREAD-X' }, {}, 0) === 'nfl|o|0a1b2c3d-0000-4000-8000-000000000001', '... a line with a Novig outcome keeps Novig\'s key');
ok(F.legKey('cbb', { stat: 'cover', line: 9.5, yes: true, id: 'KXNCAAMBSPREAD-X' }, {}, 0) === '', '... not a college line (its refresh reads only the pass\'s books)');
ok(F.legKey('nba', { stat: 'dd', line: 0.5, yes: true, id: 'KXNBA2D-X' }, { player: 'Jalen Johnson' }, 0) === 'nba|jalen johnson|dd|0.5', 'a double-double is a prop like the rest (12-12)');

// 12-22: a player's same line in two games on the boards at once is two legs
{
  const d1 = Date.UTC(2026, 11, 23, 1), d2 = d1 + 7 * 86400000, mk = (starts, p, at) => ({ key: 'g' + starts, player: 'Two Games', starts, at, j: p * 0.5, r: 0,
    slip_x: 3, legs: [{ stat: 'pts', line: 20.5, side: 'over', p }, { stat: 'ast', line: 5.5, side: 'over', p: 0.5 }] });
  const A = mk(d1, 0.40, 1000), B = mk(d2, 0.60, 2000), it = [A, B].map(row => ({ league: 'nba', sport: 'nba', row, book: 'novig' })), x = F.build(it);
  ok(F.legKey('nba', A.legs[0], A, 0) === 'nba|two games|pts|20.5|2026-12-22' && F.legKey('nba', B.legs[0], B, 0) === 'nba|two games|pts|20.5|2026-12-29', 'the key ends with its game\'s day (ET)');
  ok(F.reprice('nba', A, x).row === A, 'the later game\'s newer read does not price tonight\'s leg');
  F.addReads(x, { 'nba|two games|pts|20.5|2026-12-22': { over: 0.45 } }, 3000);
  ok(F.reprice('nba', A, x).moved.length === 1 && F.reprice('nba', B, x).row === B, 'the refresh\'s read of tonight\'s moves tonight\'s alone');
  const w = F.watch(it);
  ok(w['nba|two games|pts|20.5|2026-12-22'].starts === d1 && w['nba|two games|pts|20.5|2026-12-29'].starts === d2, 'each game\'s leg is asked for by itself, at its own start');
}

console.log(`leg_fair_check: ${n} checks · PASS`);
