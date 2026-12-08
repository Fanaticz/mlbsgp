// boxScores.js got(): a QB stack's QB leg ("Rattler 22+ completions" on the receiver's row) is read off the QB, and a
// "1H" spread filed as a full game's spread is read off the first half (12-7: both read nothing before, so the slip
// could only lose or be void). An NHL three-leg slip (two teammates' points with a game line, 12-8) off both skaters
// and the score. ESPN is a stand-in here: no network.
// Expected final line: "ALL BOX STACK CHECKS PASS"
'use strict';
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const team = (abbr, name, score, ls, home) => ({ homeAway: home ? 'home' : 'away', score: String(score), linescores: ls.map(v => ({ value: v })),
  team: { abbreviation: abbr, displayName: name, shortDisplayName: name, location: name, name } });
const EV = {
  nfl: { id: '1', status: { type: { completed: true } }, competitions: [{ competitors: [team('NO', 'Saints', 17, [3, 7, 0, 7], false), team('TB', 'Buccaneers', 24, [7, 7, 3, 7], true)] }] },
  cbb: { id: '2', status: { type: { completed: true } }, competitions: [{ competitors: [team('DET', 'Detroit Mercy', 60, [25, 35], false), team('PFW', 'Purdue Fort Wayne', 67, [36, 31], true)] }] },
};
EV.nhl = { id: '3', status: { type: { completed: true } }, competitions: [{ competitors: [team('PHI', 'Flyers', 2, [1, 0, 1], false), team('WPG', 'Jets', 4, [1, 2, 1], true)] }] };
const NHL_SUMMARY = { boxscore: { players: [{ statistics: [{ keys: ['goals', 'assists', 'shotsTotal', 'timeOnIce'], athletes: [
  { athlete: { displayName: 'Kyle Connor' }, stats: ['1', '1', '4', '21:30'] }, { athlete: { displayName: 'Mark Scheifele' }, stats: ['0', '2', '2', '20:10'] }] }] }] } };
const SUMMARY = { boxscore: { players: [
  { statistics: [
    { keys: ['completions/passingAttempts', 'passingYards', 'passingTouchdowns'], athletes: [{ athlete: { displayName: 'Spencer Rattler' }, stats: ['24/33', '241', '2'] }] },
    { keys: ['receptions', 'receivingYards', 'receivingTouchdowns'], athletes: [{ athlete: { displayName: 'Chris Olave' }, stats: ['5', '71', '1'] }, { athlete: { displayName: 'Juwan Johnson' }, stats: ['2', '18', '0'] }] },
  ] },
] } };
global.fetch = async u => {
  const j = u.includes('summary') ? (u.includes('event=1') ? SUMMARY : u.includes('event=3') ? NHL_SUMMARY : { boxscore: { players: [] } })
    : { events: [u.includes('football/nfl') ? EV.nfl : u.includes('hockey/nhl') ? EV.nhl : EV.cbb] };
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
  // NHL: two teammates' points with a game line (scan.py nhl_trio_candidates), each kind of line. WPG 4, PHI 2.
  const two = [{ stat: 'pts', line: 1.5, side: 'over', text: 'Connor 2+ PTS' }, { stat: 'pts', line: 1.5, side: 'over', text: 'Scheifele 2+ PTS' }];
  const trio = (L, want, vs) => box.got('nhl', { player: 'Kyle Connor + Mark Scheifele', kind: 'mateline', label: `Connor 2+ PTS · Scheifele 2+ PTS · ${L.text}`, starts, legs: [...two, L] })
    .then(g => ok(g.got && g.got.map(x => x.v).join() === '2,2,' + vs && box.resOf(g.got) === want, `NHL three legs with "${L.text}": ${want}: ` + JSON.stringify(g.got)));
  await trio({ stat: 'win', line: null, side: 'over', text: 'WPG ML', team: 'WPG' }, 'won', 2);
  await trio({ stat: 'm15', line: -1.5, side: 'under', text: 'WPG -1.5', team: 'WPG' }, 'won', 2);
  await trio({ stat: 'over', line: 5.5, side: 'over', text: 'PHI @ WPG Over 5.5', team: 'WPG' }, 'won', 6);
  await trio({ stat: 'over', line: 6.5, side: 'over', text: 'PHI @ WPG Over 6.5', team: 'WPG' }, 'lost', 6);
  await trio({ stat: 'tt', line: 3.5, side: 'over', text: 'WPG team total Over 3.5', team: 'WPG' }, 'won', 4);
  await trio({ stat: 'tt', line: 4.5, side: 'over', text: 'WPG team total Over 4.5', team: 'WPG' }, 'lost', 4);
  console.log(fails ? `${fails} FAILED` : 'ALL BOX STACK CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
