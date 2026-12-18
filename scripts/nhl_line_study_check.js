// Check for nhlLineStudy.js: Daily Faceoff's lines on the saved NHL slips set beside the shift charts (12-18).
//   node scripts/nhl_line_study_check.js     # last line: PASS
'use strict';
const { study, status } = require('../nhlLineStudy');

const FAILS = [];
const ok = (c, what) => { console.log((c ? 'ok   ' : 'FAIL ') + what); if (!c) FAILS.push(what); };

ok(JSON.stringify(status('F1, PP1 tonight · Daily Faceoff, 3h ago')) === '[1,1]', 'status: one line and one PP unit');
ok(JSON.stringify(status('F2 tonight (game-time decision) · Daily Faceoff')) === '[1,0]', 'status: one line');
ok(JSON.stringify(status('PP1 tonight (5-on-5 F1/F3) · Daily Faceoff')) === '[0,1]', 'status: one PP unit only');
ok(status('F2 + F3 tonight, not on one power-play unit · x') === null && status(null) === null, 'status: apart or no note: none');

const skaters = { 'andrewcopp|F': { name: 'Andrew Copp', team: 'DET', grp: 'F' }, 'lucasraymond|F': { name: 'Lucas Raymond', team: 'DET', grp: 'F' },
  'viktorarvidsson|F': { name: 'Viktor Arvidsson', team: 'DET', grp: 'F' }, 'jurajslafkovsky|F': { name: 'Juraj Slafkovský', team: 'MTL', grp: 'F' },
  'nicksuzuki|F': { name: 'Nick Suzuki', team: 'MTL', grp: 'F' } };
const shifts = { dates: { 2026020500: '20261210', 2026020520: '20261212', 2026020530: '20261212' },
  pairs: { 'andrewcopp|F|viktorarvidsson|F': { r: [[2026020500, 400, 1000], [2026020520, 700, 1000]] },
    'andrewcopp|F|lucasraymond|F': { r: [[2026020520, 850, 1000]] },
    'jurajslafkovsky|F|nicksuzuki|F': { r: [[2026020530, 300, 1000]] } } };
const note = (u, s, usual) => `${u} tonight · Daily Faceoff, 2h ago · r 0.14 → 0.33, ${s}% of ice time together tonight (usually ${usual}%)`;
const rows = [
  { day: '20261210', player: 'Andrew Copp + Viktor Arvidsson', team: 'DET', line: 'DET F1', tonight: note('F1', 50, 22) },
  { day: '20261212', player: 'Viktor Arvidsson + Andrew Copp', team: 'DET', line: 'DET F1', tonight: note('F1', 50, 22) },
  { day: '20261212', player: 'Andrew Copp + Viktor Arvidsson', team: 'DET', line: 'DET F1', tonight: note('F1', 50, 22) },   // the same pair, one night
  { day: '20261212', player: 'Andrew Copp + Lucas Raymond', team: 'DET', line: 'DET F1', tonight: note('F1, PP1', 84, 28) },
  { day: '20261212', player: 'Juraj Slafkovsky + Nick Suzuki', team: 'MTL', line: 'MTL F1', tonight: note('F1', 66, 40) },   // no accent on the slip
  { day: '20261213', player: 'Andrew Copp + Lucas Raymond', team: 'DET', line: 'DET F1', tonight: note('F1, PP1', 84, 28) },   // no chart that night
  { day: '20261212', player: 'A + B + C', team: 'DET', line: 'DET F1', tonight: 'F1 tonight, all three' } ];
const s = study(rows, shifts, skaters);
ok(s.pairs === 5 && s.matched === 4, `pairs once a night each (5), four with a chart that night: ${s.pairs} / ${s.matched}`);
const line = s.by.find(g => g.k === 'FF one line');
ok(line && line.n === 3 && Math.abs(line.real - (0.4 + 0.7 + 0.3) / 3) < 1e-3 && line.floor === 0.5 && line.mid === 0.69,
  `one line: 3 pairs, real share the nights' average, floor 0.50, middle 0.69: ${JSON.stringify(line)}`);
ok(line && Math.abs(line.under - 0.67) < 0.01, 'one line: two of three nights under the floor');
const pp = s.by.find(g => g.k === 'FF one line and one PP unit');
ok(pp && pp.n === 1 && pp.real === 0.85 && pp.priced === 0.84, `one line and one PP unit: ${JSON.stringify(pp)}`);
const fl = s.floor.find(g => g.k === 'FF one line, priced at the floor');
ok(fl && fl.n === 2 && Math.abs(fl.real - 0.55) < 1e-3, `priced at the floor: Copp and Arvidsson's two nights alone: ${JSON.stringify(fl)}`);
const e = study(rows, { pairs: shifts.pairs }, skaters);
ok(e.matched === 0 && e.pairs === 5, 'a shift file with no dates: nothing matched, nothing thrown');

console.log(FAILS.length ? 'FAIL: ' + FAILS.join('; ') : 'PASS');
process.exit(FAILS.length ? 1 : 0);
