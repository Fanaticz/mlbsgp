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

console.log(`leg_fair_check: ${n} checks · PASS`);
