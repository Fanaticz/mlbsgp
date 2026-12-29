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
    { keys: ['receptions', 'receivingYards', 'receivingTouchdowns', 'longReception'], athletes: [{ athlete: { displayName: 'Chris Olave' }, stats: ['5', '71', '1', '31'] }, { athlete: { displayName: 'Juwan Johnson' }, stats: ['2', '18', '0'] }] },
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
  g = await box.got('nfl', { player: 'Chris Olave', label: '4+ REC · 25+ LONG REC', starts,
    legs: [{ stat: 'rec', line: 3.5, side: 'over', text: '4+ REC' }, { stat: 'long', line: 24.5, side: 'over', text: '25+ LONG REC' }] });
  ok(g.got && g.got.map(x => x.v).join() === '5,31' && box.resOf(g.got) === 'won', 'his longest reception (12-29): ' + JSON.stringify(g.got));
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
  // (12-28, Max: "Fix all") a leg is graded in its slip's own game or not at all. The four college games below were
  // graded on another school's; the scoreboard lists that school first, as ESPN's did.
  now = Date.parse('2026-12-29T05:00:00Z');
  const T = (abbr, loc, name, score, ls) => ({ score: String(score), linescores: (ls || [score - 30, 30]).map(v => ({ value: v })), team: { abbreviation: abbr, displayName: loc + ' ' + name, shortDisplayName: loc, location: loc, name } });
  const G = (id, a, b) => ({ id, status: { type: { completed: true } }, competitions: [{ competitors: [Object.assign(a, { homeAway: 'away' }), Object.assign(b, { homeAway: 'home' })] }] });
  const L = (stat, line, side, text, more) => Object.assign({ stat, line, side, text }, more);
  let boards = {}, sums = {}, seenUrl = [];
  global.fetch = async u => {
    seenUrl.push(u);
    if (u.includes('summary')) return { ok: true, json: async () => sums[u.split('event=')[1]] || NONE };
    const k = Object.keys(boards).find(x => u.includes(x)), v = k && boards[k];
    return v === 'down' ? { ok: false, status: 503 } : { ok: true, json: async () => ({ events: v || [] }) };
  };
  const vals = g => (g.got ? g.got.map(x => (x ? x.v : null)).join() : g.wait ? 'wait' : 'none');
  const ask = (lg, player, day, legs) => box.got(lg, { player, label: legs.map(l => l.text).join(' · '), starts: Date.parse(day + 'T23:00:00Z'), legs });
  boards = { 'dates=20261213': [G('c1', T('ACU', 'Abilene Christian', 'Wildcats', 96), T('UTAH', 'Utah', 'Utes', 100)), G('c2', T('UTA', 'UT Arlington', 'Mavericks', 71), T('ARK', 'Arkansas', 'Razorbacks', 101))],
    'dates=20261222': [G('c3', T('NAU', 'Northern Arizona', 'Lumberjacks', 58), T('COLO', 'Colorado', 'Buffaloes', 106)), G('c4', T('BUF', 'Buffalo', 'Bulls', 59), T('URI', 'Rhode Island', 'Rams', 67)),
      G('c5', T('WHIT', 'Whittier', 'Poets', 44), T('CSUF', 'Cal State Fullerton', 'Titans', 108)), G('c6', T('CSUB', 'Cal State Bakersfield', 'Roadrunners', 72), T('USD', 'San Diego', 'Toreros', 76))],
    'dates=20261205': [G('c7', T('SOU', 'Southern', 'Jaguars', 69), T('FRES', 'Fresno State', 'Bulldogs', 87)), G('c8', T('USM', 'Southern Miss', 'Golden Eagles', 85), T('ORST', 'Oregon State', 'Beavers', 99))] };
  const four = (a, b) => [L('cover', 9.5, 'over', a + ' +9.5'), L('tt', 70.5, 'over', a + ' team total Over 70.5'), L('tt', 70.5, 'over', b + ' team total Over 70.5'), L('tot', 150.5, 'over', 'Over 150.5')];
  g = await ask('cbb', 'UTA @ ARK', '2026-12-13', four('UTA', 'ARK')); ok(vals(g) === '-30,71,101,172', 'UTA @ ARK: UT Arlington, not Utah: ' + vals(g));
  g = await ask('cbb', 'BUFF @ URI', '2026-12-22', four('BUFF', 'URI')); ok(vals(g) === '-8,59,67,126', "BUFF @ URI: Buffalo, not Colorado's Buffaloes: " + vals(g));
  g = await ask('cbb', 'Cal State @ USD', '2026-12-22', four('Cal State', 'USD')); ok(vals(g) === '-4,72,76,148', 'Cal State @ USD: the Cal State that played there: ' + vals(g));
  g = await ask('cbb', 'Southern Mississippi @ ORST', '2026-12-05', four('Southern Mississippi', 'ORST')); ok(vals(g) === '-14,85,99,184', 'Southern Mississippi @ ORST: not Southern: ' + vals(g));
  g = await ask('cbb', 'Cal State @ ZZZ', '2026-12-22', [L('ml', 0, 'over', 'Cal State moneyline')]); ok(vals(g) === 'none', 'two Cal States and an opponent nobody has: none, not a guess: ' + vals(g));
  g = await ask('cbb', 'URI @ USD', '2026-12-22', [L('ml', 0, 'over', 'USD moneyline')]); ok(vals(g) === 'none', 'two teams each in a game of its own: none: ' + vals(g));
  // the final score's legs that were "not a leg ESPN gives"
  const score = (type, team) => ({ scoringType: { name: type === 'TD' ? 'touchdown' : 'field-goal', abbreviation: type }, team: { abbreviation: team } });
  const passer = (n, i) => ({ keys: ['completions/passingAttempts', 'passingYards', 'passingTouchdowns', 'interceptions'], athletes: [{ athlete: { displayName: n }, stats: ['20/30', '210', '1', String(i)] }] });
  boards = { 'football/nfl': [G('n1', T('IND', 'Indianapolis', 'Colts', 20, [3, 7, 3, 7]), T('TEN', 'Tennessee', 'Titans', 24, [7, 7, 3, 7])), G('n2', T('NYJ', 'New York', 'Jets', 6, [3, 0, 3, 0]), T('NE', 'New England', 'Patriots', 9, [3, 3, 0, 3]))],
    'hockey/nhl': [G('k1', T('TB', 'Tampa Bay', 'Lightning', 2, [1, 0, 1]), T('FLA', 'Florida', 'Panthers', 4, [1, 1, 2]))] };
  sums = { n1: { scoringPlays: [score('FG', 'IND'), score('TD', 'TEN'), score('TD', 'IND')], boxscore: { players: [{ statistics: [passer('Al Arm', 2), { keys: ['interceptions', 'interceptionYards'], athletes: [{ athlete: { displayName: 'Dee Back' }, stats: ['1', '9'] }] }] }] } },
    n2: { scoringPlays: [score('FG', 'NYJ'), score('FG', 'NE')], boxscore: { players: [{ statistics: [passer('Bo Arm', 0)] }] } },
    k1: { boxscore: { players: [{ statistics: [{ keys: ['goalsAgainst', 'shotsAgainst', 'saves', 'timeOnIce'], athletes: [{ athlete: { displayName: 'Gil Net' }, stats: ['4', '30', '26', '58:30'] }, { athlete: { displayName: 'Ben Bench' }, stats: ['0', '0', '0', '00:00'] }] },
      { keys: ['goals', 'assists', 'shotsTotal', 'timeOnIce'], athletes: [{ athlete: { displayName: 'Sam Skate' }, stats: ['1', '0', '3', '18:00'] }] }] }] } } };
  g = await ask('nfl', 'Al Arm', '2026-12-20', [L('int', 0.5, 'over', '1+ interceptions'), L('over', 43.5, 'over', 'Over 43.5'), L('over', 43.5, 'under', 'IND @ TEN Under 43.5')]);
  ok(vals(g) === '2,44,44' && g.got[1].hit === true && g.got[2].hit === false, "a quarterback's interceptions; his game's total, named or not: " + JSON.stringify(g.got));
  g = await ask('nfl', 'Dee Back', '2026-12-20', [L('int', 0.5, 'over', '1+ interceptions')]); ok(!g.got || g.got[0].hit === null, "a defender's interception is not a thrown one: " + vals(g));
  g = await ask('nfl', 'IND vs TEN', '2026-12-20', [L('h1cov', 3.5, 'over', 'IND +3.5 1H'), L('q1cov', -2.5, 'over', 'TEN -2.5 1Q'), L('h1tot', 25.5, 'under', '1H Under 25.5'), L('tt', 21.5, 'under', 'IND Under 21.5 pts')]);
  ok(vals(g) === '-4,4,24,20' && g.got.map(x => x.hit).join() === 'false,true,true,true', 'NFL half and quarter spreads, "IND vs TEN" 1H total, "IND Under 21.5 pts": ' + JSON.stringify(g.got));
  g = await ask('nfl', 'TEN vs IND', '2026-12-20', [L('ftd', 0, 'over', 'TEN scores first TD'), L('ftd', 0, 'over', 'IND scores first TD')]);
  ok(g.got && g.got.map(x => x.hit).join() === 'true,false', 'the first touchdown (after a field goal): ' + JSON.stringify(g.got));
  g = await ask('nfl', 'NYJ vs NE', '2026-12-20', [L('ftd', 0, 'over', 'NE scores first TD')]); ok(g.got && g.got[0].hit === false, 'no touchdown in the game: lost');
  sums.n3 = { boxscore: sums.n1.boxscore }; boards['football/nfl'] = [G('n3', T('IND', 'Indianapolis', 'Colts', 20), T('TEN', 'Tennessee', 'Titans', 24))]; now += 2 * 60000;
  g = await ask('nfl', 'TEN vs IND', '2026-12-20', [L('ftd', 0, 'over', 'TEN scores first TD')]); ok(g.got && g.got[0].hit === null, 'ESPN gave no list of the scores: no result, not a loss: ' + vals(g));
  g = await ask('nfl', 'Al Arm', '2026-12-20', [L('ptd', 0.5, 'over', 'Sr. O0.5 PASS TD')]); ok(g.got && g.got[0].v === 1 || !g.got, 'a leg that names only "Sr.": never the first player in the box');
  g = await ask('nhl', 'Sam Skate', '2026-12-20', [L('pts', 0.5, 'over', '1+ PTS'), L('m15', 1.5, 'under', 'FLA -1.5'), L('p15', -1.5, 'under', 'TB +1.5')]);
  ok(vals(g) === '1,2,-2' && g.got.map(x => x.hit).join() === 'true,true,false', 'the NHL puck line, the team and line its text gives: ' + JSON.stringify(g.got));
  g = await ask('nhl', 'Gil Net', '2026-12-20', [L('sv', 24.5, 'over', '25+ SV'), L('over', 6.5, 'under', 'TB @ FLA Under 6.5'), L('win', 0, 'over', 'FLA ML')]);
  ok(vals(g) === '26,6,2' && box.resOf(g.got) === 'won', "a goalie's saves with the total and the winner: " + JSON.stringify(g.got));
  g = await ask('nhl', 'Ben Bench', '2026-12-20', [L('sv', 24.5, 'over', '25+ SV')]); ok(g.dnp === true, 'a goalie who never went on: did not play, not 0 saves');
  ok(!box.canon('over') && !box.canon('m15') && !box.GAME.has('ftd'), "the server's own names for a leg (which match a bet to a slip) are as they were");
  // the later quarters and the second half (12-28): tied 20-20 after four, IND wins in overtime
  boards = { 'football/nfl': [G('q1', T('PIT', 'Pittsburgh', 'Steelers', 20, [7, 3, 3, 7, 0]), T('JAX', 'Jacksonville', 'Jaguars', 23, [3, 7, 7, 3, 3])),
    G('q2', T('CIN', 'Cincinnati', 'Bengals', 23, [3, 7, 7, 3]), T('KC', 'Kansas City', 'Chiefs', 20, [7, 3, 3, 7]))] }; now += 2 * 60000;
  g = await ask('nfl', 'JAX vs PIT', '2026-12-20', [L('q2win', 0, 'over', 'JAX wins 2Q'), L('q3cov', -4.5, 'over', 'JAX -4.5 3Q'), L('q4win', 0, 'over', 'PIT wins 4Q'), L('q2tot', 10.5, 'under', '2Q Under 10.5'), L('q4tot', 10.5, 'over', '4Q Over 10.5')]);
  ok(vals(g) === '4,4,4,10,10' && g.got.map(x => x.hit).join() === 'true,false,true,true,false', 'the second, third and fourth quarters, the fourth without its overtime: ' + JSON.stringify(g.got));
  g = await ask('nfl', 'JAX vs PIT', '2026-12-20', [L('h2win', 0, 'over', 'JAX wins 2H'), L('h2cov', 3.5, 'over', 'PIT +3.5 2H'), L('h2tot', 20.5, 'over', '2H Over 20.5'), L('h2tt', 13.5, 'under', 'JAX 2H Under 13.5')]);
  ok(vals(g) === '3,-3,23,13' && box.resOf(g.got) === 'won', 'the second half, its overtime with it: ' + JSON.stringify(g.got));
  boards['football/nfl'].push(G('q3', T('NE', 'New England', 'Patriots', 14, [7, 0, 7, 0]), T('MIN', 'Minnesota', 'Vikings', 10, [0, 3, 7, 0]))); now += 2 * 60000;
  g = await ask('nfl', 'NE vs MIN', '2026-12-20', [L('q3win', 0, 'over', 'NE wins 3Q')]); ok(g.got && g.got[0].v === 0 && g.got[0].hit === false, 'a tied quarter: its winner lost');
  g = await ask('nfl', 'KC vs CIN', '2026-12-20', [L('h2tot', 17.5, 'over', '2H Over 17.5'), L('ml', 0, 'over', 'CIN moneyline')]);
  ok(g.got && g.got[0].hit === null && g.got[1].hit === true, 'quarters that do not add up to the final score (an overtime missing): no result for the half, the game still has one: ' + JSON.stringify(g.got));
  ok(!box.canon('q2win') && !box.GAME.has('q2win') && !box.GAME.has('h2tot'), "... and the server's own names are as they were");
  // the FCS playoffs: a scoreboard of their own
  const sf = [L('cover', -6.5, 'over', 'MTST -6.5')], fcs = G('f2', T('SFA', 'Stephen F. Austin', 'Lumberjacks', 20), T('MTST', 'Montana State', 'Bobcats', 41)), fbs = G('f1', T('IND', 'Indiana', 'Hoosiers', 30), T('BYU', 'BYU', 'Cougars', 10));
  boards = { 'groups=80': [fbs], 'groups=81': [fcs, fbs] }; seenUrl = [];
  g = await ask('cfb', 'SFA @ MTST', '2026-12-19', sf); ok(vals(g) === '21', 'an FCS playoff game is found: ' + vals(g));
  ok(seenUrl.filter(u => u.includes('summary?event=f1')).length === 1, 'a game on both scoreboards is read once');
  boards = { 'groups=80': [fbs], 'groups=81': 'down' };
  g = await ask('cfb', 'SFA @ MTST', '2026-12-18', sf); ok(g.wait === true, 'the FCS scoreboard not read: its slip waits, not n/a: ' + JSON.stringify(g));
  g = await ask('cfb', 'IND @ BYU', '2026-12-18', [L('ml', 0, 'over', 'IND moneyline')]); ok(vals(g) === '20', '... and an FBS slip is graded all the same');
  Date.now = realNow;
  console.log(fails ? `${fails} FAILED` : 'ALL BOX STACK CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
