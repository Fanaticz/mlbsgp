// The name filter on every page (utils/fmt.js slipHit; Max, 12-9, Compare's NHL tab: "king" found nothing beside "SJ
// Sharks @ LA Kings", "la" found it: "search doesnt work"). Loads utils/teamnames.js, legtext.js and fmt.js as the
// pages do, in a bare context: no server, no browser, no network. Expected final line: "ALL NAME FILTER CHECKS PASS"
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const U = path.join(__dirname, '..', 'public', 'utils');
const ctx = { navigator: { userAgent: 'node' }, document: { addEventListener() {}, querySelectorAll: () => [] }, setTimeout, clearTimeout, console };
ctx.window = ctx; vm.createContext(ctx);
for (const f of ['teamnames.js', 'legtext.js', 'fmt.js']) vm.runInContext(fs.readFileSync(path.join(U, f), 'utf8') + '\n;this.slipHit = typeof slipHit !== "undefined" ? slipHit : this.slipHit;', ctx, { filename: f });
const hit = ctx.slipHit;
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const game = { board: 'nhl', player: 'SJS @ LAK', label: 'SJS TT o2.5 · LAK TT u3.5' };
const kempe = { board: 'kalshinhl', player: 'Adrian Kempe', team: 'LA', label: 'Alex Laferriere 1+ goal · Adrian Kempe 1+ assist' };
for (const q of ['king', 'Kings', 'LA KINGS', 'la kings', 'shark', 'san jose', 'angeles', 'sjs', 'lak', 'sj sharks @ la']) ok(hit(game, q, 'nhl'), `the SJ @ LA game found by "${q}"`);
for (const q of ['kings', 'kempe', 'laferr', 'kempe kings', 'los angeles']) ok(hit(kempe, q, 'nhl'), `Kempe's slip found by "${q}"`);
ok(!hit(game, 'rangers', 'nhl'), 'the game not found by "rangers"');
ok(!hit(kempe, 'kempe sharks', 'nhl'), 'every word must match: "kempe sharks" does not find Kempe');
ok(hit(game, '', 'nhl') && hit(game, '   ', 'nhl'), 'an empty filter finds everything');
// NBA: a game line's team in full ("NYK -5.5" reads "NY Knicks -5.5"), nickname and city
const nba = { board: 'kalshinba', player: 'NYK @ CHA', label: 'NYK -5.5 · Over 220.5' };
for (const q of ['knicks', 'hornets', 'new york', 'charlotte', 'nyk']) ok(hit(nba, q, 'nba'), `NYK @ CHA found by "${q}"`);
// NFL: a stat's CAR (carries) is not the Panthers
const nfl = { board: 'nfl', player: 'Derrick Henry', team: 'BAL', label: '15+ carries · 80+ rush yards' };
ok(hit(nfl, 'ravens', 'nfl') && hit(nfl, 'baltimore', 'nfl'), "Henry's slip found by his team's nickname and city");
ok(!hit(nfl, 'panthers', 'nfl'), 'carries ("CAR") do not make it a Panthers slip');
// college: the row's own team names
const cbb = { board: 'cbb', player: 'RMU @ DUQ', label: 'RMU +4.5 · o140.5', team_names: { RMU: 'Robert Morris', DUQ: 'Duquesne' } };
ok(hit(cbb, 'robert', 'cbb') && hit(cbb, 'duquesne', 'cbb'), 'a college game found by its teams\' own names');
// soccer, and a ledger ticket's game name
ok(hit({ board: 'soccer', player: 'Arsenal @ Chelsea', label: 'Arsenal ML · o2.5' }, 'chel', 'soccer'), 'a soccer match by part of a club');
ok(hit({ sport: 'nhl', player: 'Kempe', label: '1+ G', gameName: 'SJ Sharks @ LA Kings' }, 'kings', 'nhl'), 'a paper ticket by its game name');
console.log(fails ? `${fails} NAME FILTER CHECK(S) FAILED` : 'ALL NAME FILTER CHECKS PASS');
process.exit(fails ? 1 : 0);
