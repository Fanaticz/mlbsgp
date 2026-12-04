// Grading legs off ESPN box scores (boxScores.js), against a stand-in for ESPN's scoreboard and summary. No network.
// Checks three fixes: a game whose summary failed is read again next cycle (not kept with no players); a first-half
// total with a team's half missing is not graded (a + null was 0, so a 1H Under won); a running back with no catch
// has 0 receptions, not no number.
//   node scripts/box_scores_check.js [path to a boxScores.js, default the repo's]
const path = require('path');
const BOX = require(path.resolve(process.argv[2] || path.join(__dirname, '..', 'boxScores.js')));

const starts = Date.parse('2026-12-03T23:00:00Z');   // Eastern 20261203
const team = (abbr, name, score, periods, home) => ({ homeAway: home ? 'home' : 'away', score: String(score),
  team: { abbreviation: abbr, displayName: name, shortDisplayName: name.split(' ').pop(), location: name.split(' ')[0], name: name.split(' ').pop() },
  linescores: periods.map(v => ({ value: v })) });
const game = (id, a, h) => ({ id, status: { type: { completed: true } }, competitions: [{ competitors: [a, h] }] });
const BOARD = {
  nba: { events: [
    game('n1', team('BOS', 'Boston Celtics', 110, [28, 27, 30, 25]), team('NYK', 'New York Knicks', 104, [25, 26, 27, 26], true)),
    game('n2', team('MEM', 'Memphis Grizzlies', 101, [24]), team('DET', 'Detroit Pistons', 99, [22], true)),   // short linescores
  ] },
  nfl: { events: [game('f1', team('KC', 'Kansas City Chiefs', 24, [7, 7, 3, 7]), team('DEN', 'Denver Broncos', 17, [3, 7, 0, 7], true))] },
};
const SUMMARY = {
  n1: { boxscore: { players: [{ statistics: [{ keys: ['minutes', 'points', 'rebounds', 'assists'], athletes: [{ athlete: { displayName: 'Jayson Tatum' }, stats: ['38', '31', '9', '6'] }] }] }] } },
  n2: { boxscore: { players: [] } },
  // the running back is only in the rushing group: no catch
  f1: { boxscore: { players: [{ statistics: [{ keys: ['rushingAttempts', 'rushingYards', 'rushingTouchdowns'], athletes: [{ athlete: { displayName: 'Isiah Pacheco' }, stats: ['18', '77', '1'] }] }] }] } },
};
let failN1 = 1;   // n1's summary fails once (a timeout or a 5xx), then answers
const res = (status, body) => ({ ok: status === 200, status, json: async () => body });
global.fetch = async u => {
  u = String(u);
  const lg = u.includes('/nba/') ? 'nba' : 'nfl';
  if (u.includes('/scoreboard')) return res(200, BOARD[lg]);
  const id = (u.match(/event=([^&]+)/) || [])[1];
  if (id === 'n1' && failN1 > 0) { failN1--; return res(503, {}); }
  return res(200, SUMMARY[id] || {});
};

(async () => {
  let fail = 0;
  const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
  const pts = { player: 'Jayson Tatum', label: 'Points', starts, legs: [{ stat: 'pts', line: 25.5, side: 'over' }] };
  const a = await BOX.got('nba', pts);
  ok(!a.got || !a.got[0], 'summary failed: the leg is not graded this cycle: ' + JSON.stringify(a));
  const b = await BOX.got('nba', pts);
  ok(b.got && b.got[0] && b.got[0].v === 31 && b.got[0].hit === true, 'next cycle reads the game again and grades it: ' + JSON.stringify(b));

  const h1 = { player: 'MEM @ DET', label: '1H total', starts, legs: [{ stat: 'h1tot', line: 100.5, side: 'under', text: 'MEM @ DET 1H Under 100.5' }] };
  const c = await BOX.got('nba', h1);
  ok(!(c.got && c.got[0] && c.got[0].hit === true), '1H Under with a missing half is not a win: ' + JSON.stringify(c));
  ok(c.got && c.got[0] && c.got[0].v === null && c.got[0].hit === null, '1H total with a missing half: v and hit null: ' + JSON.stringify(c));
  const full = { player: 'MEM @ DET', label: 'Total', starts, legs: [{ stat: 'tot', line: 215.5, side: 'under', text: 'MEM @ DET Under 215.5' }] };
  const d = await BOX.got('nba', full);
  ok(d.got && d.got[0] && d.got[0].v === 200 && d.got[0].hit === true, 'full-game total still grades: ' + JSON.stringify(d));
  const h1ok = { player: 'BOS @ NYK', label: '1H total', starts, legs: [{ stat: 'h1tot', line: 105.5, side: 'over', text: 'BOS @ NYK 1H Over 105.5' }] };
  const e = await BOX.got('nba', h1ok);
  ok(e.got && e.got[0] && e.got[0].v === 106 && e.got[0].hit === true, '1H total with both halves grades: ' + JSON.stringify(e));

  const rb = { player: 'Isiah Pacheco', label: 'Receptions + Rush yards', starts, legs: [{ stat: 'rec', line: 2.5, side: 'over' }, { stat: 'ryds', line: 60.5, side: 'over' }] };
  const f = await BOX.got('nfl', rb);
  ok(f.got && f.got[0] && f.got[0].v === 0 && f.got[0].hit === false, 'RB with no catch: 0 receptions, Over 2.5 lost: ' + JSON.stringify(f));
  ok(f.got && f.got[1] && f.got[1].v === 77 && f.got[1].hit === true, 'his rush yards: ' + JSON.stringify(f));
  ok(BOX.resOf(f.got) === 'lost', 'slip result lost');

  console.log(fail ? `FAIL (${fail})` : 'PASS');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
