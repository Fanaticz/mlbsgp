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
console.log(fails ? `${fails} NOVIG NEAR CHECK(S) FAILED` : 'ALL NOVIG NEAR CHECKS PASS');
process.exit(fails ? 1 : 0);
