// Where each leg of a bet stands now (Max, 1-1: "Let's make a Pikkit inside the tool"): liveGames.js place, series, games, gameOf, norm, on boxScores.js placeLegs. A game in its
// third quarter, at the half, in overtime, over, not begun; Pikkit's words; soccer's halves; a leg's number step by step off the plays; how often ESPN is asked; ESPN not answering.
// ESPN is a stand-in here: no network, no key. Expected final line: "ALL LIVE GAMES CHECKS PASS"
'use strict';
let fails = 0;
const ok = (c, what, got) => { if (!c) { fails++; console.log('FAIL ' + what + (got === undefined ? '' : ': ' + JSON.stringify(got))); } else console.log('ok   ' + what); };
const team = (abbr, name, score, ls, home, id) => ({ homeAway: home ? 'home' : 'away', score: String(score), linescores: ls && ls.map(v => ({ value: v })), team: { id, abbreviation: abbr, displayName: name, shortDisplayName: name, name, logo: abbr + '.png' } });
const ST = { in: ['STATUS_IN_PROGRESS', 'in', false], half: ['STATUS_HALFTIME', 'in', false], post: ['STATUS_FINAL', 'post', true], pre: ['STATUS_SCHEDULED', 'pre', false], off: ['STATUS_POSTPONED', 'post', false] };
const ev = (id, date, st, period, clock, detail, teams, details) => ({ id, date, status: { period, clock, type: { name: ST[st][0], state: ST[st][1], completed: ST[st][2], shortDetail: detail } }, competitions: [{ competitors: teams, details }] });
const T0 = '2027-01-02T02:30Z', goal = (t, s) => ({ scoringPlay: true, team: { id: t }, clock: { value: s } });
const BOARD = {
  'basketball/nba': [
    ev('1', T0, 'in', 3, 300, '5:00 - 3rd', [team('UTAH', 'Utah Jazz', 81, [28, 36, 17], true), team('BOS', 'Boston Celtics', 88, [35, 39, 14], false)]),
    ev('2', T0, 'half', 2, 0, 'Halftime', [team('HOU', 'Houston Rockets', 50, [25, 25], true), team('DAL', 'Dallas Mavericks', 60, [30, 30], false)]),
    ev('3', T0, 'in', 5, 120, '2:00 - OT', [team('MIL', 'Milwaukee Bucks', 110, [25, 25, 25, 30, 5], true), team('PHI', 'Philadelphia 76ers', 108, [26, 24, 25, 30, 3], false)]),
    ev('4', T0, 'post', 4, 0, 'Final', [team('TOR', 'Toronto Raptors', 130, [30, 30, 35, 35], true), team('LAC', 'LA Clippers', 95, [20, 25, 25, 25], false)]),
    ev('5', T0, 'pre', 0, 0, '1/1 - 9:30 PM EST', [team('SA', 'San Antonio Spurs', 0, null, true), team('NY', 'New York Knicks', 0, null, false)]),
    ev('6', T0, 'off', 0, 0, 'Postponed', [team('CHA', 'Charlotte Hornets', 0, null, true), team('MIA', 'Miami Heat', 0, null, false)])],
  'hockey/nhl': [ev('7', T0, 'in', 2, 600, '10:00 - 2nd', [team('PIT', 'Pittsburgh Penguins', 1, [1, 0], true), team('MIN', 'Minnesota Wild', 2, [2, 0], false)])],
  'football/nfl': [ev('10', T0, 'post', 4, 0, 'Final', [team('CIN', 'Bengals', 20, [7, 3, 3, 7], true), team('BAL', 'Ravens', 17, [0, 10, 0, 7], false)])],
  'soccer/all': [
    ev('8', T0, 'in', 2, 3600, "60'", [team('LEE', 'Leeds United', 2, null, true, 'L'), team('EVE', 'Everton', 1, null, false, 'E')], [goal('L', 600), goal('E', 2700), goal('L', 3000)]),
    ev('9', '2027-01-02T12:00Z', 'pre', 0, 0, 'x', [team('LEE', 'Leeds United', 0, null, true, 'L'), team('EVE', 'Everton', 0, null, false, 'E')])],
};
const K = ['minutes', 'points', 'rebounds', 'assists'];
const man = (n, stats, dnp) => ({ athlete: { displayName: n, id: 'id ' + n, headshot: dnp ? undefined : { href: 'https://a.espncdn.com/i/headshots/' + n + '.png' } }, didNotPlay: !!dnp, stats });
const SUM = { 1: [{ keys: K, athletes: [man('Derrick White', ['25', '17', '7', '4']), man('Bench Man', [], true)] }], 4: [{ keys: K, athletes: [man('Scottie Barnes', ['30', '20', '8', '5']), man('Hurt Man', [], true)] }],
  10: [{ keys: ['receptions', 'receivingYards'], athletes: [man('Some Catcher', ['4', '50'])] }] };
// ESPN's plays: text, period, clock, away, home, the men in it, points on a scoring play
const play = (text, p, c, a, h, men, n, type) => ({ text, type: { text: type || 'x' }, period: { number: p, displayValue: p === 5 && type === 'SO' ? 'SO' : '' }, clock: { displayValue: c }, awayScore: a, homeScore: h, participants: (men || []).map(m => ({ athlete: { id: 'id ' + m } })), scoringPlay: !!n && !/misses|blocks/.test(text), scoreValue: n || 0 });
const W = 'Derrick White', B2 = 'Other Man', PLAYS = {
  1: { plays: [play('White makes free throw 1 of 1', 1, '11:30', 1, 0, [W], 1), play('White misses 24-foot three point jumper', 1, '11:00', 1, 0, [W], 3),
    play('White makes 24-foot three point jumper (Other Man assists)', 2, '6:00', 74, 64, [W, B2], 3), play('White defensive rebound', 1, '10:00', 1, 0, [W]), play('Celtics offensive team rebound', 1, '9:00', 1, 0, [W]),
    play('Other Man makes dunk (Derrick White assists)', 3, '9:00', 76, 64, [B2, W], 2), play('Man bad pass turnover (Derrick White steals)', 3, '8:00', 76, 64, [B2, W]), play("Derrick White blocks Other Man 's 3-foot dunk", 3, '7:00', 76, 64, [B2, W], 2),
    play('Man makes layup', 3, '6:00', 88, 81, [B2], 2), play('Full timeout', 3, '5:00', 88, 81)] },
  7: { plays: [play('Goal', 1, '4:30', 1, 0, [], 1), play('Goal', 1, '12:00', 2, 0, [], 1), play('Goal', 1, '15:00', 2, 1, [], 1), play('Off-side', 2, '10:00', 2, 1)] },
  10: { scoringPlays: [play('TD', 1, '6:00', 0, 7), play('FG', 2, '9:00', 3, 7), play('TD', 2, '1:00', 10, 7), play('FG', 2, '0:00', 10, 10), play('FG', 3, '5:00', 10, 13), play('TD', 4, '10:00', 17, 13), play('TD', 4, '0:30', 17, 20)], drives: { previous: [{ plays: [play('END GAME', 4, '0:00', 17, 20)] }] } },
};
let asks = [], DOWN = false, BAD = null, clock = Date.parse('2027-01-02T04:00:00Z');
Date.now = () => clock;
global.fetch = async u => {
  asks.push(u);
  await new Promise(r => setImmediate(r));
  if (DOWN || (BAD && BAD.test(u))) throw new Error('down');
  const sum = u.match(/summary\?event=(\d+)/), sp = Object.keys(BOARD).find(k => u.includes(k));
  return { ok: true, json: async () => JSON.parse(JSON.stringify(sum ? Object.assign({ boxscore: { players: [{ statistics: SUM[sum[1]] || [] }] } }, PLAYS[sum[1]]) : { events: BOARD[sp] || [] })) };
};
const log = console.log; console.log = (...a) => { if (!/^\[live\]/.test(a[0])) log(...a); };
const LIVE = require('../liveGames');
const starts = Date.parse(T0), P = (who, stat, line, side) => ({ who, stat, line, side: side || 'over', text: `${side || 'over'} ${line} ${stat}` });
const leg = async (lg, L, more) => (await LIVE.place(lg, Object.assign({ player: '', label: '', legs: [L], starts }, more)))[0];
(async () => {
  // 1. a player's legs in a game in its third quarter, his game found by his name
  const many = await Promise.all([1, 2, 3].map(() => LIVE.place('nba', { player: 'Derrick White', label: '', starts, legs: [P('Derrick White', 'PRA', 29.5), P('Derrick White', 'reb', 3.5), P('Bench Man', 'ast', 1.5)] })));
  const [a, b, c] = many[0];
  ok(a.v === 28 && a.st === 'pra' && a.hit === null && a.line === 29.5 && a.ps.pts === 17 && a.ps.min === 25, 'his points, rebounds and assists so far, no result yet', a);
  ok(b.v === 7 && b.hit === null, 'an Over already past its line: still no result until the game is over (the projection says it is in)', b);
  ok(c && c.v === 0 && !c.dnp, 'a man on the bench of a game still on: 0, not out', c);
  ok(a.g.state === 'in' && a.g.period === 3 && a.g.clock === 300 && a.g.detail === '5:00 - 3rd' && Math.abs(a.g.frac - 31 / 48) < 1e-9 && a.g.left === 1020 && !a.g.ot, 'its game: the clock, the share played, the seconds left', a.g);
  ok(a.g.home.abbr === 'UTAH' && a.g.home.score === 81 && a.g.away.score === 88 && a.g.home.logo === 'UTAH.png' && a.g.home.periods.join() === '28,36,17', 'its teams and scores', a.g.home);
  ok(asks.filter(u => /scoreboard/.test(u)).length === 1 && new Set(asks).size === asks.length, 'three bets asked at once: each page of ESPN read once', asks.length);
  // 2. Pikkit's words for a game's lines
  const game = { game: 'BOS @ UTA' };
  let x = await leg('nba', { text: 'Over 115.5 · 1st Half Total', stat: 'total', line: 115.5, side: 'over' }, game);
  ok(x.v === 138 && x.per === 'h1' && x.hit === true && x.pfrac === 1, 'a first half total, the half over: won', x);
  x = await leg('nba', { text: 'Over 106.5 · UTA Team Total', stat: 'team total', line: 106.5, side: 'over' }, game); ok(x && x.st === 'tt' && Number.isFinite(x.v), 'a team total with the team named before the words (1-1: two of a final game had no result)', x);
  x = await leg('nba', { text: 'Over 106.5 · Team Total - UTA', stat: 'team total', line: 106.5, side: 'over' }, game);
  ok(x.v === 81 && x.hit === null && x.me === 81 && x.them === 88, 'a team total by the book\'s code (ESPN: UTAH)', x);
  x = await leg('nba', { text: 'UTA +3.5 · Spread', stat: 'spread', line: 3.5, side: 'over' }, game);
  ok(x.v === -7 && x.line === 3.5 && x.side === 'over' && x.hit === null, 'a spread: the margin so far and the team\'s own line', x);
  x = await leg('nba', { text: 'UTA +1.5 · 3rd Quarter Spread', stat: 'spread', line: 1.5, side: 'over' }, game);
  ok(x.v === 3 && x.per === 'q3' && Math.abs(x.pfrac - 7 / 12) < 1e-9 && x.hit === null, 'a third quarter spread, the quarter under way', x);
  x = await leg('nba', { text: 'BOS · Moneyline', stat: 'moneyline', side: 'over' }, game);
  ok(x.v === 7 && x.tie === 'push' && x.hit === null, 'a moneyline', x);
  x = await leg('nba', { text: '', pick: 'BOS -2.5 · 4th Quarter Spread', stat: 'spread', line: -2.5, side: 'over', codes: ['BOS', 'UTA'] });
  ok(x.v === 0 && x.pfrac === 0 && x.per === 'q4', 'a quarter not begun: 0 so far; the game by the pick\'s two codes', x);
  ok(LIVE.norm({ text: 'PHI -11.5', stat: 'cover', line: -11.5 }).text === 'PHI -11.5', 'the boards\' own words are left as they are');
  // 3. at the half, and in overtime
  x = await leg('nba', { text: 'DAL 1H -6.5', stat: 'h1cover', line: -6.5, side: 'over' }, { player: 'DAL @ HOU' });
  ok(x && x.v === 10 && x.pfrac === 1 && x.g.frac === 0.5, 'at halftime the first half is over', x);
  x = await leg('nba', { text: 'Over 100.5 1H', stat: 'h1over', line: 100.5, side: 'over' }, { player: 'DAL @ HOU' });
  ok(x.v === 110 && x.hit === true, 'a first half total at halftime: won', x);
  x = await leg('nba', { text: 'Under 215.5', stat: 'tot', line: 215.5, side: 'under' }, { player: 'PHI @ MIL' });
  ok(x.v === 218 && x.hit === null && x.g.ot === true && x.g.frac === 1 && x.g.left === 0, 'overtime: all of regulation played, no result yet', x);
  x = await leg('nba', { text: 'MIL -0.5 · 4th Quarter Spread', stat: 'spread', line: -0.5, side: 'over' }, { player: 'PHI @ MIL' });
  ok(x.v === 0 && x.hit === false, 'its fourth quarter is over, the overtime not in it: lost', x);
  // 4. over, not begun, called off
  x = (await LIVE.place('nba', { player: 'Scottie Barnes', label: '', starts: starts - 3600000, legs: [P('Scottie Barnes', 'pts', 19.5), P('Scottie Barnes', 'ast', 5.5, 'under'), P('Hurt Man', 'pts', 5.5)], team: 'TOR' }));
  ok(x[0].hit === true && x[1].hit === true && x[2].dnp === true && x[2].hit === null, 'a finished game: his legs won, a man who did not play', x);
  x = await leg('nba', P('Jalen Brunson', 'pts', 25.5), { player: 'Jalen Brunson', team: 'NYK' });
  ok(x && x.v === null && x.g.state === 'pre' && x.g.home.score === null && x.hit === null, 'a game not begun: no numbers, its game by the player\'s team', x);
  x = await leg('nba', { text: 'MIA moneyline', stat: 'ml' }, { player: 'MIA @ CHA' });
  ok(x && x.v === null && x.g.state === 'pre' && x.g.off === true, 'a game called off: no result', x);
  ok((await leg('nba', P('No Such Man', 'pts', 5.5), { player: 'No Such Man', starts: starts - 5 * 3600000 })) === null, 'a player with no game near: nothing');
  x = await leg('nfl', P('Zero Catches', 'rec', 1.5), { player: 'Zero Catches', team: 'CIN' });
  ok(x && x.v === null && !x.dnp, 'football\'s box score has only men with a number: nothing is said of one not on it', x);
  x = await leg('nhl', { text: 'PIT -0.5 · 1st Period Spread', stat: 'spread', line: -0.5, side: 'over' }, { game: 'MIN @ PIT' });
  ok(x.v === -1 && x.hit === false && x.per === 'h1' && Math.abs(x.g.frac - 0.5) < 1e-9, 'hockey\'s first period', x);
  // 5. soccer
  const S = t => leg('soccer', { text: t }, { player: 'Everton v Leeds' });
  x = await S('Leeds win'); ok(x.v === 1 && x.tie === 'lose' && x.hit === null && Math.abs(x.g.frac - 2 / 3) < 1e-9 && x.g.clock === 1800, 'a soccer winner, 60 minutes in (two games that day: the one at the bet\'s time)', x);
  x = await S('1H Over 1.5'); ok(x.v === 2 && x.hit === true, 'its first half\'s goals', x);
  x = await S('Everton U1.5 goals'); ok(x.v === 1 && x.side === 'under' && x.hit === null, 'a team\'s goals', x);
  x = await S('Both teams score: No'); ok(x.v === 2 && x.side === 'under', 'both teams to score', x);
  ok((await S('Everton O4.5 corners')) === null, 'corners are not on the scoreboard: nothing');
  // 5b. a leg's number through the game
  ok(a.name === W && a.head === 'https://a.espncdn.com/i/headshots/Derrick White.png' && c.name === 'Bench Man' && c.head === null, 'a player\'s name and picture, none where ESPN has none', [a.name, a.head, c]);
  const J = JSON.stringify, ser = (lg, L, more) => LIVE.series(lg, Object.assign({ player: '', label: '', legs: [L], starts }, more), 0), his = (st, line) => ser('nba', P(W, st, line), { player: W });
  asks = [];
  x = await his('PRA', 29.5);
  ok(J(x.pts) === J([[0, 0], [0.5, 1], [2, 2], [18, 5], [27, 6], [31, 28]]) && x.v === 28 && x.t0 === 0 && x.t1 === 48 && x.line === 29.5 && x.mark === 29.5 && x.statShort === 'PRA' && x.who === W && x.periods.map(q => q.label + q.t).join() === 'Q1,Q212,Q324,Q436'.replace('Q1,', 'Q10,'),
    'his points, rebounds and assists, a late-listed play put in its place; the plays short of the box score: it ends on the box score\'s', x);
  ok(x.now.period === 3 && x.now.clock === '5:00' && x.now.text === 'Full timeout' && asks.length === 0, 'the last play; ESPN not asked again for it', [x.now, asks]);
  ok((await his('ftm', 1.5)) === null, 'a number the plays do not give: nothing');
  x = await ser('nba', { text: 'Over 115.5 · 1st Half Total', stat: 'total', line: 115.5, side: 'over' }, game);
  ok(J(x.pts) === J([[0, 0], [0.5, 1], [18, 138]]) || J(x.pts) === J([[0, 0], [0.5, 1], [18, 138], [24, 138]]), 'a first half total ends with the half', x);
  x = await ser('nba', { text: 'UTA +1.5 · 3rd Quarter Spread', stat: 'spread', line: 1.5, side: 'over' }, game);
  ok(x.t0 === 24 && x.t1 === 36 && x.mark === -1.5 && x.who === 'UTAH' && x.statShort === 'Q3 SPREAD' && J(x.pts) === J([[24, 0], [27, -2], [30, 3], [31, 3]]), 'a third quarter spread counts from the half, its line drawn at the margin it needs', x);
  x = await ser('nhl', { text: 'PIT moneyline', stat: 'ml' }, { game: 'MIN @ PIT' });
  ok(J(x.pts) === J([[0, 0], [4.5, -1], [12, -2], [15, -1], [30, -1]]) && x.periods[1].label === 'P2', 'hockey\'s clock counts up', x);
  x = await ser('nfl', { text: 'CIN moneyline', stat: 'ml' }, { game: 'BAL @ CIN' });
  ok(x.pts.length === 9 && J(x.pts.slice(-2)) === J([[59.5, 3], [60, 3]]) && x.now.text === 'END GAME', 'football off its scoring plays', x);
  ok((await ser('nfl', P('Some Catcher', 'rec', 1.5), { player: 'Some Catcher', team: 'CIN' })) === null && (await ser('nba', P('Jalen Brunson', 'pts', 25.5), { player: 'Jalen Brunson', team: 'NYK' })) === null
    && (await ser('nba', { text: 'TOR moneyline', stat: 'ml' }, { game: 'LAC @ TOR' })) === null, 'a football player, a game not begun, a game with no plays: nothing');
  // 6. how often ESPN is asked, and ESPN down
  asks = []; clock += 10000; await leg('nba', P('Derrick White', 'pts', 19.5), { player: 'Derrick White', team: 'BOS' });
  ok(asks.length === 0, 'ten seconds on: nothing asked again', asks);
  clock += 11000; BOARD['basketball/nba'][0].competitions[0].competitors[1].score = '95'; BOARD['basketball/nba'][0].competitions[0].competitors[1].linescores[2].value = 21;
  x = await leg('nba', { text: 'BOS moneyline', stat: 'ml' }, game);
  ok(x.v === 14 && asks.length === 1, 'twenty one: the scores again, no player\'s page for a game line', [x.v, asks.length]);
  asks = []; await LIVE.place('nba', { player: 'Scottie Barnes', label: '', starts, team: 'TOR', legs: [P('Scottie Barnes', 'pts', 19.5)] });
  ok(asks.length === 0, 'a finished game\'s players are read once');
  DOWN = true; clock += 60000;
  x = await leg('nba', P('Derrick White', 'pts', 19.5), { player: 'Derrick White', team: 'BOS' });
  ok(x && x.v === 17 && x.g.away.score === 95, 'ESPN not answering: the last read stands', x);
  LIVE.clear(); ok((await leg('nba', P('Derrick White', 'pts', 19.5), { player: 'Derrick White' })) === null && (await LIVE.games('nba', '20270101')).length === 0, 'and with none yet: nothing, no throw');
  DOWN = false; clock += 60000;
  const g = await LIVE.gameOf('nba', { player: 'Derrick White', legs: [{ text: 'zzz' }], starts }), g2 = await LIVE.gameOf('nba', { player: '', game: 'LAC @ TOR', legs: [], starts });
  ok(g && g.id === '1' && g2 && g2.id === '4' && (await LIVE.games('nba', '20270101')).length === 6, 'a bet\'s game without its legs, and the day\'s games');
  // 7. a board not read: said so, the day before not asked, the last read kept; college football's two boards side by side
  const MIA = { player: 'NY @ SA', legs: [{ text: 'NY moneyline', stat: 'ml' }], starts };
  LIVE.clear(); ok(LIVE.down('nba', starts) === false, 'not asked yet: not down');
  DOWN = true; asks = []; await LIVE.place('nba', MIA);
  ok(LIVE.down('nba', starts) === true && asks.length === 1, 'a day not read is down, and the day before is not asked', asks);
  DOWN = false; clock += 16000; x = await LIVE.gameOf('nba', MIA);
  ok(x && x.id === '5' && LIVE.down('nba', starts) === false, 'read again: not down');
  DOWN = true; clock += 61000; x = await LIVE.gameOf('nba', MIA);
  ok(x && x.id === '5' && LIVE.down('nba', starts) === false, 'not answering after that: the last read is used, so not down', x);
  DOWN = false; asks = []; const two = LIVE.games('cfb', '20270101'); await Promise.resolve();
  ok(asks.length === 2, 'college football: both boards asked at once', asks); await two;
  BAD = /groups=81/; x = await LIVE.games('cfb', '20261225');
  ok(LIVE.down('cfb', Date.parse('2026-12-25T18:00Z')) === true, 'one of its two boards never read: down (a game not found may be on it)'); BAD = null;
  // a hundred days kept, the one asked longest ago let go first
  LIVE.clear(); const dayAt = i => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10).replace(/-/g, '');
  for (let i = 0; i < 100; i++) await LIVE.games('nhl', dayAt(i));
  await LIVE.games('nhl', dayAt(0)); await LIVE.games('nhl', dayAt(100)); asks = [];
  for (const i of [0, 2, 60, 100]) await LIVE.games('nhl', dayAt(i));
  ok(asks.length === 0, 'a hundred league-days are kept', asks); await LIVE.games('nhl', dayAt(1)); ok(asks.length === 1, 'the one asked longest ago was let go');
  // 8. the added time, and a shootout
  LIVE.clear(); const M8 = BOARD['soccer/all'][0].status, at8 = async (p, c) => { M8.period = p; M8.clock = c; clock += 16000; return (await LIVE.games('soccer', '20270101')).find(g => g.id === '8'); };
  x = [await at8(2, 5040), await at8(2, 5280), await at8(2, 5400), await at8(1, 2700)];
  ok(x.map(g => g.clock).join() === '360,240,240,120' && x[2].left === 240 && x[2].frac < 1, 'soccer at 84, 88 and 90 minutes: about 4 left till it is over; 2 at 45', x.map(g => g.clock));
  const H = BOARD['hockey/nhl'][0]; Object.assign(H.status, { period: 4, clock: 200 }); x = (await LIVE.games('nhl', '20270101'))[0]; ok(x.ot && !x.so, 'hockey\'s overtime is no shootout');
  H.status.period = 5; clock += 16000; x = (await LIVE.games('nhl', '20270101'))[0]; ok(x.ot && x.so === true, 'its fifth period is');
  ok((await LIVE.place('tennis', { legs: [{}] }))[0] === null, 'a sport with no scores here: nothing');
  log(fails ? fails + ' FAILED' : 'ALL LIVE GAMES CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { log(e); process.exit(1); });
