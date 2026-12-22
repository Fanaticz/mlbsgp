// boxScores.js got(): a QB stack's QB leg ("Rattler 22+ completions" on the receiver's row) is read off the QB, and a
// "1H" spread filed as a full game's spread is read off the first half (12-7: both read nothing before, so the slip
// could only lose or be void). ESPN is a stand-in here: no network.
// Expected final line: "ALL BOX STACK CHECKS PASS"
'use strict';
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const team = (abbr, name, score, ls, home) => ({ homeAway: home ? 'home' : 'away', score: String(score), linescores: ls.map(v => ({ value: v })),
  team: { abbreviation: abbr, displayName: name, shortDisplayName: name, location: name, name } });
const EV = {
  nfl: { id: '1', status: { type: { completed: true } }, competitions: [{ competitors: [team('NO', 'Saints', 17, [3, 7, 0, 7], false), team('TB', 'Buccaneers', 24, [7, 7, 3, 7], true)] }] },
  nba: { id: '3', status: { type: { completed: true } }, competitions: [{ competitors: [team('MEM', 'Grizzlies', 101, [28, 27, 20, 26], false), team('SA', 'Spurs', 110, [28, 27, 30, 25], true)] }] },
  cbb: { id: '2', status: { type: { completed: true } }, competitions: [{ competitors: [team('DET', 'Detroit Mercy', 60, [25, 35], false), team('PFW', 'Purdue Fort Wayne', 67, [36, 31], true)] }] },
};
const SUMMARY = { boxscore: { players: [
  { statistics: [
    { keys: ['completions/passingAttempts', 'passingYards', 'passingTouchdowns'], athletes: [{ athlete: { displayName: 'Spencer Rattler' }, stats: ['24/33', '241', '2'] }] },
    { keys: ['receptions', 'receivingYards', 'receivingTouchdowns'], athletes: [{ athlete: { displayName: 'Chris Olave' }, stats: ['5', '71', '1'] }, { athlete: { displayName: 'Juwan Johnson' }, stats: ['2', '18', '0'] }] },
  ] },
] } };
global.fetch = async u => {
  const j = u.includes('summary') ? (u.includes('event=1') ? SUMMARY : { boxscore: { players: [] } })
    : { events: [u.includes('football/nfl') ? EV.nfl : u.includes('basketball/nba') ? EV.nba : EV.cbb] };
  return { ok: true, json: async () => j };
};
const box = require('../boxScores');
(async () => {
  const starts = Date.parse('2026-12-06T18:00:00Z');
  let g = await box.got('nfl', { player: 'Chris Olave', label: 'Rattler 22+ completions · Rattler 200+ passing yards · 3+ receptions', starts,
    legs: [{ stat: 'cmp', line: 21.5, side: 'over', text: 'Rattler 22+ completions' }, { stat: 'pyds', line: 199.5, side: 'over', text: 'Rattler 200+ passing yards' }, { stat: 'rec', line: 2.5, side: 'over', text: '3+ receptions' }] });
  ok(g.got && g.got.map(x => x.v).join() === '24,241,5' && box.resOf(g.got) === 'won', 'a QB stack: the QB\'s legs off the QB, the receiver\'s off him, won: ' + JSON.stringify(g.got));
  g = await box.got('nfl', { player: 'Juwan Johnson', label: 'Rattler under 22 completions · under 3 receptions', starts,
    legs: [{ stat: 'cmp', line: 21.5, side: 'under', text: 'Rattler under 22 completions' }, { stat: 'rec', line: 2.5, side: 'under', text: 'under 3 receptions' }] });
  ok(g.got && g.got[0].v === 24 && box.resOf(g.got) === 'lost', 'an Under stack: "Rattler under 22 completions" read off the QB, lost: ' + JSON.stringify(g.got));
  g = await box.got('nfl', { player: 'Chris Olave', label: '4+ receptions · 50+ receiving yards', starts,
    legs: [{ stat: 'rec', line: 3.5, side: 'over', text: '4+ receptions' }, { stat: 'yds', line: 49.5, side: 'over', text: '50+ receiving yards' }] });
  ok(g.got && g.got.map(x => x.v).join() === '5,71', 'a slip on one player is read as before');
  g = await box.got('cbb', { player: 'DET @ PFW', label: '1H PFW -6.5 · PFW -5.5', starts,
    legs: [{ stat: 'cover', line: -6.5, side: 'over', text: '1H PFW -6.5' }, { stat: 'cover', line: -5.5, side: 'over', text: 'PFW -5.5' }] });
  ok(g.got && g.got[0].v === 11 && g.got[1].v === 7 && box.resOf(g.got) === 'won', 'a "1H PFW -6.5" leg filed as a spread: the first half (36-25), with the game (67-60), won: ' + JSON.stringify(g.got));
  // (12-8 review) the Grizzlies at the Spurs: 28-28 after one quarter, 55-55 at the half, Spurs 110-101.
  const one = async (lg, leg, player) => { const r = await box.got(lg, { player: player || 'MEM @ SAS', label: leg.text, starts, legs: [leg] }); return r.got && r.got[0]; };
  const K1H = 'KXNBA1H-26DEC06MEMSAS-', res = x => box.resOf([x]);
  let x = await one('nba', { stat: 'h1win', line: 0, side: 'over', yes: true, id: K1H + 'SAS', text: 'SAS wins 1H' });
  ok(x && x.v === 0 && x.hit === false && res(x) === 'lost', "Kalshi's three-way first-half winner, the half tied: lost, not void: " + JSON.stringify(x));
  x = await one('nba', { stat: 'h1win', line: 0, side: 'over', id: K1H + 'MEM', text: 'MEM 1H moneyline' });
  ok(x && x.hit === false, 'the same told by its Kalshi ticker alone: lost');
  x = await one('nba', { stat: 'h1ml', line: 0, side: 'over', id: 'nv-1', text: 'SAS 1H moneyline' });
  ok(x && x.v === 0 && x.hit === null && res(x) === null, 'the two-way first-half moneyline (h1ml), the half tied: no result, as before');
  x = await one('nba', { stat: 'h1win', line: 0, side: 'over', id: 'nv-2', text: 'SAS 1H moneyline' });
  ok(x && x.hit === null, "Novig's two-way leg under the name h1win (no Kalshi ticker, no \"wins 1H\"): no result, as before");
  x = await one('nfl', { stat: 'h1win', line: 0, side: 'over', id: 'KXNFL1H-26DEC06NOTB-TB', text: 'TB wins 1H' }, 'NO @ TB');
  ok(x && x.v === 4 && x.hit === true, 'a three-way first-half winner that led at the half (TB 14-10): won');
  x = await one('nba', { stat: 'q1win', line: 0, side: 'over', yes: true, id: 'KXNBA1Q-26DEC06MEMSAS-SAS', text: 'SAS wins 1Q' });
  ok(x && x.v === 0 && x.hit === false, 'a first-quarter winner, the quarter tied 28-28: lost: ' + JSON.stringify(x));
  x = await one('nfl', { stat: 'q1win', line: 0, side: 'over', id: 'KXNFL1Q-26DEC06NOTB-TB', text: 'TB wins 1Q' }, 'NO @ TB');
  ok(x && x.v === 4 && x.hit === true, 'a first-quarter winner (TB 7-3): won');
  x = await one('nba', { stat: 'q1cover', line: -2.5, side: 'over', text: 'SAS -2.5 1Q' });
  const y = await one('nba', { stat: 'q1cover', line: 2.5, side: 'over', text: 'MEM +2.5 1Q' });
  ok(x && x.v === 0 && x.hit === false && y && y.hit === true, 'a first-quarter spread off the quarter: SAS -2.5 lost, MEM +2.5 won');
  x = await one('nba', { stat: 'q1tot', line: 57.5, side: 'under', text: 'Under 57.5 1Q' });
  const z = await one('nba', { stat: 'q1tot', line: 55.5, side: 'under', text: 'Under 55.5 1Q' });
  ok(x && x.v === 56 && x.hit === true && z && z.hit === false, 'a first-quarter total off the quarter (56): Under 57.5 won, Under 55.5 lost');
  g = await box.got('cbb', { player: 'DET @ PFW', label: 'PFW wins 1Q', starts, legs: [{ stat: 'q1win', line: 0, side: 'over', text: 'PFW wins 1Q' }] });
  ok(g.got && g.got[0].hit === null && box.resOf(g.got) === null, 'college basketball has no quarters: a first-quarter leg has no result');
  ok(box.gradable([{ stat: 'q1win', line: 0 }, { stat: 'q1cover', line: -2.5 }, { stat: 'q1tot', line: 57.5 }]) && box.canon('h1win') === 'h1ml', 'the first-quarter kinds are legs ESPN gives; h1win keeps its name');
  // (12-22) what the scans' history showed ungraded, or graded on the wrong score
  g = await box.got('nfl', { player: 'Juwan Johnson', label: 'Rattler U245.5 PASS YDS · U2.5 REC', starts,
    legs: [{ stat: 'pyds', line: 245.5, side: 'under', text: 'Rattler U245.5 PASS YDS' }, { stat: 'rec', line: 2.5, side: 'under', text: 'U2.5 REC' }] });
  ok(g.got && g.got.map(x => x.v).join() === '241,2' && box.resOf(g.got) === 'won', '"Rattler U245.5 PASS YDS" on the receiver\'s row read off the QB, won: ' + JSON.stringify(g.got));
  g = await box.got('nfl', { player: 'Spencer Rattler', label: 'under 2 receptions', starts, legs: [{ stat: 'rec', line: 1.5, side: 'under', text: 'under 2 receptions' }] });
  ok(g.got && g.got[0].v === 0 && g.got[0].hit === true, 'a player who played and caught nothing: 0 receptions, not no result');
  x = await one('nba', { stat: 'h1tt', line: 54.5, side: 'over', text: 'SAS 1H team total Over 54.5' });
  ok(x && x.v === 55 && x.hit === true, 'a first-half team total off the half (55, not 110): ' + JSON.stringify(x));
  x = await one('nfl', { stat: 'h1tt', line: 10.5, side: 'under', text: 'NO 1H Under 10.5' }, 'NO vs TB');
  ok(x && x.v === 10 && x.hit === true, 'the same worded "NO 1H Under 10.5": ' + JSON.stringify(x));
  x = await one('cbb', { stat: 'tt', line: 30.5, side: 'over', text: 'PFW 1H team total Over 30.5' }, 'DET @ PFW');
  ok(x && x.v === 36, 'a 1H team total filed as a game\'s: the half (36, not 67)');
  x = await one('cbb', { stat: 'ml', line: 0, side: 'over', text: 'PFW 1H ML' }, 'DET @ PFW');
  ok(x && x.v === 11 && x.hit === true, 'a college "1H ML" filed as a moneyline: the half\'s margin (11), not the game\'s (7): ' + JSON.stringify(x));
  x = await one('nba', { stat: 'ml', line: 0, side: 'over', text: 'SAS 1H ML' });
  const w = await one('nba', { stat: 'ml', line: 0, side: 'over', id: 'KXNCAAMB1H-26DEC06MEMSAS-SAS', text: 'SAS 1H winner' });
  ok(x && x.hit === null && w && w.hit === false, 'the half tied: the two-way "1H ML" has no result, the three-way "1H winner" lost');
  x = await one('nba', { stat: 'ml', line: 0, side: 'over', text: 'SAS moneyline' });
  ok(x && x.v === 9 && x.hit === true, 'a game moneyline still on the final score');
  x = await one('cbb', { stat: 'tt', line: 66.5, side: 'over', text: 'IPFW team total Over 66.5' }, 'DET @ IPFW');
  ok(x && x.v === 67 && x.hit === true, 'a team ESPN spells another way: the other team of the slip\'s own game: ' + JSON.stringify(x));
  g = await box.got('cbb', { player: 'ABC @ XYZ', label: 'XYZ -3.5', starts, legs: [{ stat: 'cover', line: -3.5, side: 'over', text: 'XYZ -3.5' }] });
  ok(!g.got, 'neither team known: still not found, never a guess');
  console.log(fails ? `${fails} FAILED` : 'ALL BOX STACK CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
