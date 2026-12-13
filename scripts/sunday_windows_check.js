#!/usr/bin/env node
// Sunday mornings, Novig's NFL Auto-scan prices one kickoff window a pass (Max, 12-13: "Just on Sunday mornings,
// change the scans to focus on the 3 game windows"): server.js nvSundayMorning, nvKickWindows, nvWindowTurn, read out
// of server.js and run on made-up games. No server, no network.
//
//   node scripts/sunday_windows_check.js      # last line: ALL SUNDAY WINDOW CHECKS PASS
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const grab = name => src.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`))[0];
const consts = ['NV_SUNDAY_END_H', 'NV_WINDOW_GAP_MS'].map(n => src.match(new RegExp(`const ${n} = [^\\n]*\\n`))[0]).join('');
const F = new Function('process', consts + grab('nvSundayMorning') + grab('nvKickWindows') + grab('nvWindowTurn') + grab('nvDayEnd') +
  '; return { nvSundayMorning, nvKickWindows, nvWindowTurn, nvDayEnd };')(process);
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const TZ = 'America/New_York';
// Sunday 2026-12-13 in New York (UTC-5): 10 AM is 15:00 UTC.
const et = (h, m = 0, day = 13) => Date.UTC(2026, 11, day, h + 5, m);
ok(F.nvSundayMorning(TZ, et(10)), 'Sunday 10 AM ET: morning');
ok(F.nvSundayMorning(TZ, et(0, 5)), 'Sunday 12:05 AM ET: morning');
ok(!F.nvSundayMorning(TZ, et(13)), 'Sunday 1 PM ET: over');
ok(!F.nvSundayMorning(TZ, et(10, 0, 12)), 'Saturday 10 AM ET: not Sunday');
ok(!F.nvSundayMorning(TZ, et(10, 0, 14)), 'Monday 10 AM ET: not Sunday');
ok(!F.nvSundayMorning('UTC', et(21)), "Sunday 9 PM ET is Monday 2 AM UTC: Auto-scan's own time zone decides");
// The slate of 12-13: nine at 1, two at 4:05, two at 4:25, the night game, and Monday night.
const games = [];
for (let i = 0; i < 9; i++) games.push({ id: 'e' + i, starts: et(13) });
games.push({ id: 'l1', starts: et(16, 5) }, { id: 'l2', starts: et(16, 5) }, { id: 'l3', starts: et(16, 25) }, { id: 'l4', starts: et(16, 25) });
games.push({ id: 'snf', starts: et(20, 20) }, { id: 'mnf', starts: et(20, 15, 14) });
const now = et(10), end = F.nvDayEnd(TZ, now);
ok(end === et(24), "the day's end is midnight ET");
const w = F.nvKickWindows(games, now, end);
ok(w.length === 3, 'three windows (Monday night left out): ' + w.length);
ok(w[0].ids.length === 9 && w[0].starts === et(13), 'the early window: the nine 1 PM games');
ok(w[1].ids.join() === 'l1,l2,l3,l4', '4:05 and 4:25 are one window');
ok(w[2].ids.join() === 'snf', 'the night game alone');
ok(F.nvKickWindows(games.concat([{ id: 'old', starts: et(9) }]), now, end).every(x => !x.ids.includes('old')), 'a game already started is left out');
const turns = [0, 1, 2, 3, 4, 5].map(t => F.nvWindowTurn(3, t));
ok(turns.join() === '0,1,0,2,0,1', 'three windows: early, late, early, night, ...: ' + turns.join());
ok([0, 1, 2].map(t => F.nvWindowTurn(2, t)).join() === '0,1,0', 'two windows: in turn');
ok(F.nvWindowTurn(1, 7) === 0, 'one window: always it');
// Wired into the tick: the NFL board first on a Sunday morning, a window's games as the pass's events.
const tick = grab('nvCycleTick');
ok(/due\.sort\(\(a, b\) => \(b\.league === 'nfl'\) - \(a\.league === 'nfl'\)\)/.test(tick), 'the NFL board goes first on a Sunday morning');
ok(/startNovigScan\(league, C\.wide, w\.ids, true, 0, 0\)/.test(tick), "the pass prices the window's games only");
ok(/process\.env\.NV_SUNDAY_NFL !== '0'/.test(src), 'NV_SUNDAY_NFL=0 turns it off');
console.log(fails ? `${fails} SUNDAY WINDOW CHECK(S) FAILED` : 'ALL SUNDAY WINDOW CHECKS PASS');
process.exit(fails ? 1 : 0);
