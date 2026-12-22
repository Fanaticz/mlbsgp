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
  // (12-22) a finished game whose players ESPN did not give: the request failed, or its answer had none. The clock is made up.
  const realNow = Date.now, H = 3600000;
  let now = Date.parse('2026-12-11T05:00:00Z'), asked = [], sum = {};   // sum: event id -> 'down', or its answer
  Date.now = () => now;
  const NONE = { boxscore: { players: [] } }, box1 = (n, pts) => ({ boxscore: { players: [{ statistics: [{ keys: ['minutes', 'points'], athletes: [{ athlete: { displayName: n }, stats: pts == null ? [] : ['30', String(pts)] }] }] }] } });
  const game = (id, a, b) => ({ id, status: { type: { completed: true } }, competitions: [{ competitors: [team(a, a, 101, [50, 51], false), team(b, b, 110, [55, 55], true)] }] });
  let events = [game('g1', 'AAA', 'BBB'), game('g2', 'CCC', 'DDD')];
  global.fetch = async u => {
    if (!u.includes('summary')) return { ok: true, json: async () => ({ events }) };
    const id = u.split('event=')[1]; asked.push(id);
    return sum[id] === 'down' ? { ok: false, status: 503 } : { ok: true, json: async () => sum[id] || NONE };
  };
  const tip = Date.parse('2026-12-11T00:00:00Z');   // 7 PM ET on the 10th
  const pts = (who, when) => box.got('nba', { player: who, label: 'over 20.5 pts', starts: when || tip, legs: [{ stat: 'pts', line: 20.5, side: 'over', text: 'over 20.5 pts' }] });
  const side = (t, when) => box.got('nba', { player: 'AAA @ BBB', label: t + ' moneyline', starts: when || tip, legs: [{ stat: 'ml', line: 0, side: 'over', text: t + ' moneyline' }] });
  sum = { g1: 'down', g2: box1('Cy Cole', 25) };
  g = await pts('Ann Able');
  ok(g.wait === true && !g.got, 'a finished game whose box score request failed: its player\'s slip waits, not n/a: ' + JSON.stringify(g));
  g = await pts('Cy Cole');
  ok(g.got && g.got[0].v === 25 && g.got[0].hit === true, 'a player of the day\'s other game is graded meanwhile');
  g = await side('BBB');
  ok(g.got && g.got[0].v === 9 && g.got[0].hit === true, 'a game leg on the game itself too, off its score');
  g = await side('ZZZ');
  ok(!g.wait && !g.got, 'a game leg on a team not on the day does not wait for the players');
  asked = []; now += 2 * 60000; await pts('Ann Able');
  ok(asked.length === 0, 'the day read again two minutes on: the game not asked again yet (at most every 5 minutes)');
  sum.g1 = box1('Ann Able'); now += 4 * 60000; g = await pts('Ann Able');
  ok(g.wait === true && asked.join() === 'g1', 'asked again after 5 minutes, alone; its names there with no numbers yet: waits, not void as did not play: ' + JSON.stringify(g));
  sum.g1 = NONE; now += 6 * 60000; g = await pts('Ann Able');
  ok(g.wait === true, 'an answer with no players: waits');
  sum.g1 = box1('Ann Able', 30); now += 6 * 60000; g = await pts('Ann Able');
  ok(g.got && g.got[0].v === 30 && box.resOf(g.got) === 'won', 'ESPN gives the players: graded off them, no restart: ' + JSON.stringify(g));
  asked = []; now += 6 * 60000; await pts('Ann Able');
  ok(asked.length === 0, 'and the game is kept from then on');
  // a game ESPN never gives players for: given up
  const tip2 = Date.parse('2026-12-12T00:00:00Z');
  events = [game('g3', 'AAA', 'BBB')]; sum = { g3: NONE }; now = tip2 + 5 * H;
  g = await pts('Ann Able', tip2); ok(g.wait === true, 'a game with no box score, 5 hours after its start: waits');
  now = tip2 + 40 * H; g = await pts('Ann Able', tip2); ok(g.wait === true, '... 40 hours after: still waits');
  now = tip2 + 70 * H; g = await pts('Ann Able', tip2);
  ok(!g.wait && !g.got, '... three days from its day: given up, so the day\'s grading ends: ' + JSON.stringify(g));
  asked = []; now += H; await pts('Ann Able', tip2); ok(asked.length === 0, '... and asked no more');
  // an old day first read now (after a restart): one failed request is not the end of it either
  const tip3 = Date.parse('2026-12-01T00:00:00Z');
  events = [game('g4', 'AAA', 'BBB')]; sum = { g4: 'down' };
  g = await pts('Ann Able', tip3); ok(g.wait === true, 'a game two weeks old, its first request failed: waits');
  now += 2 * H; g = await pts('Ann Able', tip3); ok(g.wait === true, '... two hours on, still failing: waits');
  now += 2 * H; g = await pts('Ann Able', tip3); ok(!g.wait && !g.got, '... after three hours of asking: given up');
  // ESPN down with a full slate: three failed requests a read, not one a game
  const tip4 = Date.parse('2026-12-14T00:00:00Z');
  events = Array.from({ length: 12 }, (_, i) => game('h' + i, 'T' + i, 'U' + i)); sum = Object.fromEntries(events.map(e => [e.id, 'down'])); asked = []; now = tip4 + 5 * H;
  g = await pts('Ann Able', tip4); ok(g.wait === true && asked.length === 3, 'ESPN down, 12 games: three asked in one read, the rest left for the next (' + asked.length + ')');
  sum = Object.fromEntries(events.map((e, i) => [e.id, box1(i === 11 ? 'Ann Able' : 'P' + i, 22)])); now += 6 * 60000;
  g = await pts('Ann Able', tip4); ok(g.got && g.got[0].v === 22, '... back up: all read, graded');
  Date.now = realNow;
  console.log(fails ? `${fails} FAILED` : 'ALL BOX STACK CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
