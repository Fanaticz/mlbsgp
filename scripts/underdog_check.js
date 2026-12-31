// The Underdog slip finder (Max, 12-30: "I basically want to tell it what boost I have, it does the matching to our FVs, and it gives me
// the best [p]lay. These will be non SGPs"): udslip.js and ud_print.js of .claude/skills/underdog-boost, on Claude since 12-31. No network, no key.
//   1. A slip's EV by hand: standard, flex, each kind of boost, the boost's extra counted as credit.
//   2. The slip found is the best there is, set beside every slip on made-up boards; one pick a game, always.
//   3. ud_print.js prints them: the best EV first, a started game and a pick left out not in it, a boost typed wrong said.
//   4. The app has none of it: no tab, no page, no route.
// Expected final line: "ALL UNDERDOG CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), DIR = path.join(ROOT, '.claude', 'skills', 'underdog-boost');
const U = require(path.join(DIR, 'udslip.js'));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

// 1. by hand
const L = (p, m, gid) => ({ p, m, gid, starts: gid });
const two = [L(0.55, 1, 1), L(0.5, 1.1, 2)];   // hits 0.275, pays 3.85
let s = U.price(two, false, { kind: 'none' });
ok(near(s.hit, 0.275) && near(s.pays, 3.85) && near(s.ev, 0.275 * 3.85 - 1), `1. no boost (${s.ev})`);
s = U.price(two, false, { kind: 'profit', pct: 50 }, 0.7);
ok(near(s.ev, 0.275 * (3.85 + 2.85 * 0.5 * 0.7) - 1) && near(s.pays, 5.275) && near(s.cash, 3.85), `1. a 50% profit boost: the profit alone is boosted, the extra at 70c (${s.ev})`);
s = U.price(two, false, { kind: 'fixed', x: 5 }, 0.7);
ok(near(s.pays, 5.5) && near(s.ev, 0.275 * (3.85 + 1.65 * 0.7) - 1), `1. "pays 5x" in place of 3.5x (${s.pays})`);
s = U.price(two, false, { kind: 'nosweat' }, 0.7);
ok(near(s.ev, 0.275 * 3.85 + 0.725 * 0.7 - 1), `1. no sweat: the entry back in credit when it loses (${s.ev})`);
s = U.price(two, false, { kind: 'free' });
ok(near(s.ev, 0.275 * 2.85), `1. a bonus entry: the profit alone, nothing put in (${s.ev})`);
const three = [L(0.5, 1, 1), L(0.5, 1, 2), L(0.6, 0.9, 3)];
s = U.price(three, true, { kind: 'none' });   // all: 0.15 at 3.25 x 0.9; the third lost: 0.1 at 1.09; one of the others: 0.15 each at 1.09 x 0.9
ok(near(s.ev, 0.15 * 2.925 + 0.1 * 1.09 + 0.3 * 0.981 - 1) && near(s.any, 0.55), `1. flex: a losing pick's multiplier is out (${s.ev})`);

// 2. beside every slip
let seed = 5; const R = () => (seed = seed * 16807 % 2147483647) / 2147483647;
let missed = 0, twice = 0, tried = 0;
for (let k = 0; k < 60; k++) {
  const all = [];
  for (let g = 0; g < 6; g++) for (let j = 0; j < 4; j++) { const p = 0.1 + 0.6 * R(); all.push(L(p, (R() < 0.5 ? 1 : 0.534 / p) * (0.95 + 0.12 * R()), g)); }
  for (const b of [{ kind: 'none' }, { kind: 'profit', pct: 50 }, { kind: 'nosweat' }, { kind: 'free' }]) for (const flex of [false, true]) for (const n of [2, 3, 4]) {
    if (flex && n < 3) continue;
    let top = -9;
    const go = (g, a) => { if (a.length === n) { top = Math.max(top, U.price(a, flex, b).ev); return; } for (let h = g; h < 6; h++) for (const x of all) if (x.gid === h) go(h + 1, a.concat(x)); };
    go(0, []);
    const got = U.bestOf(all, n, flex, b);
    tried++; if (top - got.ev > 1e-9) missed++;
    if (new Set(got.legs.map(x => x.gid)).size !== n) twice++;
  }
}
ok(!missed && !twice, `2. the best of every slip, one pick a game (${tried} tried, ${missed} missed, ${twice} with a game twice)`);
ok(U.bestOf([L(0.6, 1, 1), L(0.6, 1, 1)], 2, false, { kind: 'none' }) === null, '2. two picks on one game make no slip');
ok(!U.best([L(0.1, 9, 1), L(0.1, 9, 2)], {}).length && U.best([L(0.1, 9, 1), L(0.1, 9, 2)], { long: true }).length === 1, '2. long shots only when asked for');

const soon = Date.now() + 6 * 3600e3;
const leg = (id, player, game, stat, line, side, p, m, ud, more) => Object.assign({ id, sport: 'nba', player, team: game.slice(0, 3), game, gid: game, starts: soon, stat, line, side, m, ud, p, src: 'novig' }, more);
const DATA = { at: 0, board: 40, known: 20, errors: [], seconds: 1, legs: [
  leg('a', 'Jayson Tatum', 'BOS @ CHI', 'pts', 27.5, 'over', 0.58, 1, '-112'), leg('b', 'Nikola Vucevic', 'BOS @ CHI', 'reb', 9.5, 'under', 0.57, 1, '-112'),
  leg('c', 'Shai Gilgeous-Alexander', 'OKC @ DEN', 'pra', 41.5, 'under', 0.56, 1, '-118'), leg('d', 'Dee Dee', 'NOP @ DET', 'dd', 0.5, 'over', 0.45, 1.2, '+160'),
  leg('e', 'David Pastrnak', 'BOS @ NYR', 'sog', 3.5, 'over', 0.5, 1.11, '+125', { sport: 'nhl' }), leg('z', 'Gone Already', 'LAL @ UTA', 'pts', 20.5, 'over', 0.9, 1, '-112', { starts: Date.now() - 1000 })] };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'underdog-')), file = path.join(dir, 'picks.json');
DATA.at = Date.now() / 1000;
fs.writeFileSync(file, JSON.stringify(DATA));
const run = (...a) => { const r = spawnSync(process.execPath, [path.join(DIR, 'ud_print.js'), file, ...a], { encoding: 'utf8' }); return { c: r.status, o: r.stdout, e: r.stderr }; };
let r = run('--boost', 'profit', '--pct', '50');
const evs = [...r.o.matchAll(/EV ([+-][\d.]+)%/g)].map(x => Number(x[1]));
const want = U.best(DATA.legs.filter(x => x.id !== 'z'), { boost: { kind: 'profit', pct: 50 }, credit: 0.7, min: 2, max: 6 });
ok(!r.c && evs.length === want.length && evs.every((v, i) => near(v, 100 * want[i].ev, 0.051)), `3. the best EV first (${evs}) ${r.e}`);
ok(/Jayson Tatum \| Higher 27\.5 PTS \| BOS @ CHI/.test(r.o) && !/Gone Already/.test(r.o), "3. a pick in Underdog's words; a started game is out");
r = run('--boost', 'profit', '--pct', '50', '--leave', 'jayson tatum');
ok(!/Tatum/.test(r.o) && /Vucevic/.test(r.o), "3. --leave: he is out, and his game's next pick comes in");
r = run('--boost', 'fixed', '--x', '20', '--picks', '3');
ok(!r.c && (r.o.match(/EV /g) || []).length === 1 && /pays 2[0-9]\.\d\dx/.test(r.o), '3. "pays 20x" on 3 picks');
r = run('--boost', 'fixed', '--x', '3', '--picks', '3');
ok(r.c && /more than the usual 6\.5x/.test(r.e), '3. a set multiplier under the usual is asked again');
r = run('--boost', 'profit');
ok(r.c && /--pct/.test(r.e), '3. a profit boost with no percent is asked again');
fs.rmSync(dir, { recursive: true, force: true });

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
ok(!/setSport\('underdog'\)|underdogFrame/.test(read('public/index.html')) && !fs.existsSync(path.join(ROOT, 'public', 'underdog.html')) && !read('server.js').includes('/api/nba/underdog'), '4. no tab, page or route in the app');
console.log(fails ? `${fails} FAILED` : 'ALL UNDERDOG CHECKS PASS');
process.exit(fails ? 1 : 0);
