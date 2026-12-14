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
// The whole pass comes round before the slips age off the board (Max, 12-13: "Why time out", Monday's games 42m old).
const NVF = src.match(/const NV_FAR_MS = [^\n]*\n/)[0] + src.match(/const NV_FAR_SPARE_MS = [^\n]*\n/)[0] + src.match(/const nvFarMs = [^\n]*\n/)[0];
const farFor = (env, oldH) => { const save = { ...process.env }; Object.assign(process.env, env); for (const k of ['NV_FAR_MIN', 'NV_FAR_SPARE_MIN']) if (!(k in env)) delete process.env[k];
  const f = new Function(NVF + '; return nvFarMs;')()(oldH); process.env = save; return f; };
ok(farFor({}, 1) === 40 * 60e3, 'slips shown for 1 hour: a whole pass every 40 minutes, not 90');
ok(farFor({}, 3) === 90 * 60e3, 'slips shown for 3 hours: every 90 minutes, as before');
ok(farFor({ NV_FAR_MIN: '90' }, 1) === 90 * 60e3, 'NV_FAR_MIN set: it is used as it is');
p = nvNearPlan(NOW - 41 * 60e3, g(13, 21), NOW + 48 * H, NOW, NEAR, farFor({}, 1));
ok(p.whole, "Sunday 10:35 PM, Monday's games 13 and 21 hours out, whole pass 41 min ago: the whole window (it rested before)");
console.log(fails ? `${fails} NOVIG NEAR CHECK(S) FAILED` : 'ALL NOVIG NEAR CHECKS PASS');
process.exit(fails ? 1 : 0);
