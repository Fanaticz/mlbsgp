#!/usr/bin/env node
// Novig's Auto-scan prices sooner games more often (Max, 12-10: "Scan sooner games more often"): server.js nvNearPlan,
// read out of server.js and run on made-up games. No server, no network.
//
//   node scripts/novig_near_check.js      # last line: ALL NOVIG NEAR CHECKS PASS
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const m = src.match(/function nvNearPlan\([\s\S]*?\n}\n/);
const nvNearPlan = new Function(m[0] + '; return nvNearPlan;')();
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const H = 3600e3, NOW = Date.UTC(2026, 11, 10, 20), NEAR = 8 * H, FAR = 90 * 60e3;
const g = (...hours) => hours.map(h => ({ starts: NOW + h * H }));

let p = nvNearPlan(0, g(2, 30), NOW + 48 * H, NOW, NEAR, FAR);
ok(p.whole && p.before === NOW + 48 * H, 'never a whole pass: the whole window');
p = nvNearPlan(NOW - 10 * 60e3, g(2, 30), NOW + 48 * H, NOW, NEAR, FAR);
ok(!p.whole && !p.rest && p.before === NOW + NEAR, 'whole pass 10 min ago, a match in 2 h: only the next 8 hours');
p = nvNearPlan(NOW - 10 * 60e3, g(20, 30), NOW + 48 * H, NOW, NEAR, FAR);
ok(p.rest, 'whole pass 10 min ago, nothing in the next 8 hours: the board rests');
p = nvNearPlan(NOW - 91 * 60e3, g(20, 30), NOW + 48 * H, NOW, NEAR, FAR);
ok(p.whole && p.before === NOW + 48 * H, '90 minutes on: the whole window again');
p = nvNearPlan(NOW - 10 * 60e3, g(1, 3), NOW + 4 * H, NOW, NEAR, FAR);
ok(p.whole && p.before === NOW + 4 * H, "a window that ends inside the 8 hours (tonight's games): the whole window, as before");
p = nvNearPlan(NOW - 10 * 60e3, g(1, 30), 0, NOW, NEAR, FAR);
ok(!p.whole && p.before === NOW + NEAR, 'an open window (CFB): only the next 8 hours between whole passes');
p = nvNearPlan(NOW - 10 * 60e3, null, NOW + 48 * H, NOW, NEAR, FAR);
ok(p.whole, "Novig's games not read: the whole window, as before");
p = nvNearPlan(NOW - 10 * 60e3, g(-1, 30), NOW + 48 * H, NOW, NEAR, FAR);
ok(p.before === NOW + NEAR, 'a game already started counts as near');
// Today's games in every pass (Max, 12-15: "Don't do the 8 hour scan thing for games today"): today is Auto-scan's
// midnight; the near cut is the later of it and now + 8 hours.
const MID = NOW + 8 * H + 4 * H;   // 4 PM ET now (20:00 UTC), midnight ET 8 hours on; made 12 hours out to clear the 8
p = nvNearPlan(NOW - 10 * 60e3, g(2, 10, 30), NOW + 48 * H, NOW, NEAR, FAR, MID);
ok(!p.whole && !p.rest && p.before === MID, "a game today 10 hours out: in the near pass (the cut is today's midnight)");
p = nvNearPlan(NOW - 10 * 60e3, g(11, 30), NOW + 48 * H, NOW, NEAR, FAR, MID);
ok(!p.rest && p.before === MID, '... and a board whose only near game is today but past 8 hours does not rest');
p = nvNearPlan(NOW - 10 * 60e3, g(13, 30), NOW + 48 * H, NOW, NEAR, FAR, MID);
ok(p.rest, "nothing today or in 8 hours (tomorrow's games): the board rests as before");
p = nvNearPlan(NOW - 10 * 60e3, g(2, 30), NOW + 48 * H, NOW, NEAR, FAR, NOW + 1 * H);
ok(p.before === NOW + NEAR, 'late at night (midnight 1 hour out): the 8 hours still reach tomorrow');
p = nvNearPlan(NOW - 10 * 60e3, g(1, 3), NOW + 10 * H, NOW, NEAR, FAR, NOW + 10 * H);
ok(p.whole && p.before === NOW + 10 * H, "a window that ends at today's midnight: the whole window");
// A whole pass counts only once it has run to its end (Max, 12-12: Curry's slips "6h ago" after a whole pass was stopped).
const mf = src.match(/function nvFarEnd\([\s\S]*?\n}\n/);
const nvFarEnd = new Function(mf[0] + '; return nvFarEnd;')();
let B = { farAt: NOW - 6 * H, farTry: NOW - 11 * 60e3 };
nvFarEnd(B, false);
ok(B.farAt === NOW - 6 * H && !B.farTry, 'a whole pass stopped part-way: the last whole pass is still the old one');
p = nvNearPlan(B.farAt, g(11, 30), NOW + 48 * H, NOW, NEAR, FAR);
ok(p.whole, '... so the next turn prices the whole window, games 11 hours out included');
B = { farAt: NOW - 6 * H, farTry: NOW - 11 * 60e3 };
nvFarEnd(B, true);
ok(B.farAt === NOW - 11 * 60e3 && !B.farTry, 'a whole pass run to its end counts from its start');
B = { farAt: NOW - 30 * 60e3, farTry: 0 };
nvFarEnd(B, true);
ok(B.farAt === NOW - 30 * 60e3, 'a near pass run to its end leaves the last whole pass alone');
// A Fetch while Novig's Auto-scan runs the board prices Auto-scan's window (Max, 12-15, picked "Fetch prices today only").
{
  const grab = name => src.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`))[0];
  const DAYEND = NOW + 4 * H, GAMES = { cbb: g(1, 5, 30), cfb: g(1, 30), nfl: g(20, 70) };
  const mk = new Function('env', `const { NV_CYCLE_OPEN, NV_CYCLE_DAY_BEFORE, nvCycleEnd, nvDayEnd, nvCycleBoards, NV_AUTO, nvGames, NV_PY_LEAGUE } = env; const Date = { now: () => env.now };
    ${grab('nvCycleWindow')}${grab('nvFetchWindow')} return nvFetchWindow;`);
  let on = ['cbb', 'cfb', 'nfl', 'nhl'];
  const env = { now: NOW, NV_CYCLE_OPEN: ['cfb'], NV_CYCLE_DAY_BEFORE: ['nfl'], nvCycleEnd: (l, tz, t) => (l === 'nfl' ? DAYEND + 5 * 86400000 : t < DAYEND ? DAYEND : DAYEND + 86400000),
    nvDayEnd: () => DAYEND, nvCycleBoards: () => on, NV_AUTO: { tz: 'America/New_York' }, nvGames: (lg, cb) => cb(GAMES[lg] || null), NV_PY_LEAGUE: l => l };
  const fw = mk(env), run = (l, ev) => { let r; fw(l, ev || [], (b, f) => { r = [b, f]; }); return r; };
  ok(run('cbb')[0] === DAYEND, "Fetch on CBB with Auto-scan on: today's games only");
  ok(run('cbb', ['abc'])[0] === 0, 'a game picked: that game, no window');
  ok(run('cfb')[0] === 0, 'CFB (open window): every game, as Auto-scan does');
  ok(run('nfl')[0] === DAYEND + 5 * 86400000 && run('nfl')[1] === DAYEND + 86400000, "NFL: Auto-scan's week, one slip a game after tomorrow");
  ok(run('nhl')[0] === 0, "Novig's games not read: the whole board");
  on = ['nfl'];
  ok(run('cbb')[0] === 0, 'Auto-scan off for CBB: the whole board, as before');
}
console.log(fails ? `${fails} NOVIG NEAR CHECK(S) FAILED` : 'ALL NOVIG NEAR CHECKS PASS');
process.exit(fails ? 1 : 0);
