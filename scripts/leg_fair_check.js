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

console.log(`leg_fair_check: ${n} checks · PASS`);
