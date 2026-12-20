// node scripts/mate_gtd_check.js
// The "Mate GTD" flag on an NBA player's row (server.js nvFlag, nvMateGtd, nvMateRoster): a regular teammate who is
// questionable on ESPN's or the NBA's own injury report. Off made-up teammate logs and reports: no network, no server.
//   1. a teammate at 20+ minutes a game who is questionable is named on the row (row.mate), with his minutes
//   2. not a bench teammate, not a player of another team, not the row's own player (that is gtd)
//   3. a two-player slip: either player's teammates, never the two themselves
//   4. a game's row, another sport's row, MATE_GTD=0: nothing
//   5. the NBA's own report counts as ESPN's does; a new report is read again
// Expected final line: "MATE GTD CHECKS PASS"
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('function nvFlag(league, row) {'), b = src.indexOf('\n// Discord alerts', a);
if (a < 0 || b < 0) { console.log('FAIL nvFlag not found in server.js'); process.exit(1); }
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const logs = (m, n) => Array.from({ length: n || 12 }, (_, i) => [i, 2027, m, 10, 4, 3, 1, 4]);
const DATA = { log_fields: ['game', 'season', 'min', 'pts', 'reb', 'ast', 'tpm', 'fgm'],
  players: [{ id: '1', name: 'Star One', team: 'SAC' }, { id: '2', name: 'Big Two Jr.', team: 'SAC' }, { id: '3', name: 'Bench Three', team: 'SAC' },
    { id: '4', name: 'Other Four', team: 'MIA' }, { id: '5', name: 'Guard Five', team: 'SAC' }, { id: '6', name: 'Heat Six', team: 'MIA' }],
  logs: { 1: logs(34), 2: logs(31), 3: logs(11), 4: logs(33), 5: logs(27), 6: logs(30) } };
const nvName = n => String(n || '').toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/ (jr|sr|ii|iii|iv|v)$/, '').replace(/\s+/g, ' ').trim();
const nvKeyX = n => nvName(n).replace(/ /g, '');
const NV_OUT = { nba: { maybe: new Map(), league: null, names: new Map() }, nfl: { maybe: new Map([[nvName('Big Two Jr.'), 'Questionable']]), league: null, names: new Map() } };
const fakeFs = { readFileSync: () => JSON.stringify(DATA) };
const env = {};
const F = new Function('NV_OUT', 'nvName', 'nvKeyX', 'NV_PY_LEAGUE', 'fs', 'path', '__dirname', 'process', 'console',
  src.slice(a, b) + '\nreturn { nvFlag, NV_MATE };')(NV_OUT, nvName, nvKeyX, l => (/nfl/.test(l) ? 'nfl' : /nba/.test(l) ? 'nba' : 'x'), fakeFs, path, __dirname, { env }, console);
const row = (player, extra) => Object.assign({ player, team: 'SAC', legs: [{ stat: 'pts', line: 19.5, side: 'over' }] }, extra);
const set = names => { NV_OUT.nba.maybe = new Map(names.map(n => [nvName(n), 'Questionable: knee'])); };

set(['Big Two Jr.', 'Bench Three', 'Other Four']);
let r = F.nvFlag('kalshinbaall', row('Star One'));
ok(r.mate === 'Big Two Jr. questionable (31 min a game)' && !r.gtd, '1. a questionable regular teammate is named with his minutes (' + r.mate + ')');
ok(!/Bench Three/.test(r.mate) && !/Other Four/.test(r.mate), '2. not the bench teammate (11 min), not another team\'s player');
r = F.nvFlag('nba', row('Big Two Jr.'));
ok(r.gtd && !r.mate, '... the questionable player\'s own row has gtd, and no mate (no other regular is questionable)');
set(['Big Two Jr.', 'Guard Five', 'Heat Six']);
r = F.nvFlag('nba', row('Star One'));
ok(r.mate === 'Big Two Jr. questionable (31 min a game) · Guard Five questionable (27 min a game)', '... two of them, the one with more minutes first');
r = F.nvFlag('nba', row('Star One + Guard Five'));
ok(r.mate === 'Big Two Jr. questionable (31 min a game)' && r.gtd, '3. a two-player slip: their teammate, never one of the two (Guard Five is its gtd)');
r = F.nvFlag('nba', row('Star One + Other Four'));
ok(/Big Two/.test(r.mate) && /Guard Five/.test(r.mate) && /Heat Six/.test(r.mate), '... players of two teams: each one\'s teammates');
ok(!F.nvFlag('nba', row('SAC @ MIA', { kind: 'game' })).mate, '4. a game\'s row: none');
ok(!F.nvFlag('kalshinfl', row('Star One')).mate, '... an NFL board\'s row: none');
ok(!F.nvFlag('nba', row('Nobody Known')).mate, '... a player the logs do not have: none');
env.MATE_GTD = '0';
ok(!F.nvFlag('nba', row('Star One')).mate, '... MATE_GTD=0: none');
delete env.MATE_GTD;
NV_OUT.nba.maybe = new Map([['zz', 'x']]);
NV_OUT.nba.league = { out: new Map(), maybe: new Map([[nvKeyX('Big Two Jr.'), 'Questionable (NBA injury report)']]) };
r = F.nvFlag('nba', row('Star One'));
ok(r.mate === 'Big Two Jr. questionable (31 min a game)', '5. the NBA\'s own report counts as ESPN\'s does');
NV_OUT.nba.league = { out: new Map(), maybe: new Map() };
ok(!F.nvFlag('nba', row('Star One')).mate, '... and a new report with him off it clears the flag');
const same = row('Star One');
ok(F.nvFlag('nba', same) === same, '... a row with nothing to flag goes out as it is');

console.log(fails ? fails + ' MATE GTD CHECK(S) FAILED' : 'MATE GTD CHECKS PASS');
process.exit(fails ? 1 : 0);
