// Pikkit's side of the one line key (lineKey.js, .claude/skills/nba-sgp-fv/line_key.json): the ways a book words a
// game's lines on Pikkit come out as the keys the scans use, and what isn't a board line is skipped, not guessed.
// Pikkit's real NBA wording had not been seen on 12-4: these are the usual ones. No network. Last line: PASS.
const K = require('../lineKey');
let bad = 0;
const ok = (c, what) => { console.log((c ? 'ok   ' : 'FAIL ') + what); if (!c) bad++; };

ok(K.code('SA') === 'SAS' && K.code('gs') === 'GSW' && K.code('WSH') === 'WAS' && K.code('BRK') === 'BKN' && K.code('XYZ') === null, 'a book\'s own codes -> the key\'s');
ok(K.teamIn('Dallas Mavericks', ['SAS', 'DAL']) === 'DAL' && K.teamIn('Mavs', ['SAS', 'DAL']) === 'DAL' && K.teamIn('San Antonio', ['SAS', 'DAL']) === 'SAS', 'a team from its name, nickname or city');
ok(K.teamIn('LA', ['LAL', 'LAC']) === null && K.teamIn('LA Clippers', ['LAL', 'LAC']) === 'LAC' && K.teamIn('Los Angeles Lakers', ['LAL', 'LAC']) === 'LAL', 'the two LA teams by nickname only');
ok(K.teamIn('Portland Trail Blazers', ['MEM', 'POR']) === 'POR' && K.teamIn('76ers', ['PHI', 'ATL']) === 'PHI' && K.teamIn('Sixers', ['PHI', 'ATL']) === 'PHI', 'Trail Blazers, 76ers, Sixers');

let n = 0;
const pick = (name, value, short, odds) => ({ _id: 'p' + (++n), name, value, short_display_name: short, odds: odds || 1.91 });
const mkt = (display_name, outcomes, name) => ({ display_name, name: name || '', outcomes });
const answer = { markets: [
  mkt('Moneyline', [pick('away', null, 'Spurs', 1.35), pick('home', null, 'Mavericks', 3.3)]),
  mkt('Point Spread', [pick('away', -8.5, 'SAS'), pick('home', 8.5, 'DAL')]),
  mkt('Total Points', [pick('over', 224.5, 'Over'), pick('under', 224.5, 'Under')]),
  mkt('Dallas Mavericks Team Total', [pick('over', 108.5, 'Over'), pick('under', 108.5, 'Under')]),
  mkt('Team Total Points', [{ value: 116.5, outcomes: [pick('over', null, 'Spurs Over'), pick('under', null, 'Spurs Under')] }]),
  mkt('1st Half Spread', [pick('away', -4.5, 'SAS'), pick('home', 4.5, 'DAL')]),
  mkt('1st Half Total', [pick('over', 113.5), pick('under', 113.5)]),
  mkt('1st Half Moneyline', [pick('away', null, 'Spurs'), pick('home', null, 'Mavericks')]),
  mkt('2nd Half Total', [pick('over', 112.5), pick('under', 112.5)]),
  mkt('1st Quarter Spread', [pick('away', -2.5), pick('home', 2.5)]),
  mkt('Race to 20 Points', [pick('home', null), pick('away', null)]),
  mkt('Player Points', [pick('over', 24.5, 'Wembanyama'), pick('under', 24.5, 'Wembanyama')]),
  mkt('Game Total', [pick('over', 226.5), pick('under', 226.5)], 'game_total_alt'),
] };
const { picks, skipped } = K.gamePicks(answer, 'SAS', 'DAL');
const keys = new Set(picks.map(p => p.key + (p.yes ? '' : ' No')));
const want = ['win|SAS|0', 'win|DAL|0', 'cover|SAS|8.5', 'cover|SAS|8.5 No', 'over||224.5', 'over||224.5 No', 'tt|DAL|108.5', 'tt|DAL|108.5 No',
  'tt|SAS|116.5', 'tt|SAS|116.5 No', 'h1cover|SAS|4.5', 'h1cover|SAS|4.5 No', 'h1over||113.5', 'h1over||113.5 No', 'over||226.5'];
for (const k of want) ok(keys.has(k), 'read as ' + k);
ok(picks.length === want.length + 1, picks.length + ' picks read, nothing else');
ok(Object.keys(skipped).some(w => /1st half moneyline/.test(w)) && Object.keys(skipped).some(w => /2nd half/.test(w)) &&
   Object.keys(skipped).some(w => /quarter/.test(w)) && Object.keys(skipped).some(w => /race/.test(w)) && Object.keys(skipped).some(w => /player/.test(w)),
   'skipped, and listed for the probe: first-half winner, second half, quarter, race, player');
const w = picks.filter(p => p.key.startsWith('win|'));
ok(w.length === 2 && w[0].other === w[1].id && w[1].other === w[0].id, 'the moneyline\'s two picks: each the other\'s No');
ok(!picks.some(p => /moneyline/.test(p.words) && p.key.startsWith('cover')), 'a moneyline is never read as a spread ("line" in its name)');
// Compare joins one game slip across books by the game's two codes (nvSigs' 'g:' signature in server.js): a board's
// game name ("SAS @ DAL", or a team's nickname or full name) gives the same code for every team.
const T = K.KEY.teams, miss = [];
for (const [c, t] of Object.entries(T)) for (const w of [c, t.nick, t.city + ' ' + t.nick].concat(t.also)) {
  const got = K.code(w) || K.teamIn(w);
  if (got !== c) miss.push(w + ' -> ' + got);
}
ok(Object.keys(T).length === 30 && !miss.length, 'every team\'s code, nickname, full name and other names give its code' + (miss.length ? ': ' + miss.slice(0, 5).join('; ') : ''));
console.log(bad ? bad + ' LINE KEY CHECK(S) FAILED' : 'PASS');
process.exit(bad ? 1 : 0);
