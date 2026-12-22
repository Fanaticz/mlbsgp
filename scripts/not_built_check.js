// A Novig pass's start takes a row it did not build off the board at once (server.js nvNotBuilt, scan.py's "built"; 12-17,
// Max: a Leafs three-forward slip 56 minutes old still listed while the NHL pass ran). Reads the function out of
// server.js and runs it on a made-up board: no server, no network.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const at = src.indexOf('function nvNotBuilt(');
if (at < 0) { console.log('FAIL nvNotBuilt not found in server.js'); process.exit(1); }
let i = src.indexOf('{', at), d = 0, end = i;
for (; end < src.length; end++) { if (src[end] === '{') d++; else if (src[end] === '}' && --d === 0) break; }
const gone = [];
const nvNotBuilt = new Function('nvGone', src.slice(at, end + 1) + '\nreturn nvNotBuilt;')((k, r) => gone.push(r.key));
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const T = 1e12;
const board = () => ({ rows: new Map([
  ['a,b,c', { key: 'a,b,c', event: 'tor', starts: T }],      // the Leafs slip, not built this pass
  ['d,e', { key: 'd,e', event: 'tor', starts: T }],          // built: stays
  ['f,g', { key: 'f,g', event: 'bos', starts: T }],          // another game, not picked
  ['h,i', { key: 'h,i', event: 'tor', starts: T + 9e6 }],    // a later game than --before
]) });
let B = board(); gone.length = 0;
nvNotBuilt('nhl', B, new Set(['d,e']), [], 0, 0);
ok(!B.rows.has('a,b,c') && B.rows.has('d,e'), 'a whole-board pass: the row not built is gone, the built one stays');
ok(!B.rows.has('f,g') && !B.rows.has('h,i') && gone.length === 3, 'every row not built is gone, each through nvGone');
B = board(); gone.length = 0;
nvNotBuilt('nhl', B, new Set(['d,e']), ['tor'], 0, 0);
ok(!B.rows.has('a,b,c') && B.rows.has('f,g'), 'games picked: another game\'s row stays');
B = board(); gone.length = 0;
nvNotBuilt('nhl', B, new Set(['d,e']), [], T + 1, 0);
ok(!B.rows.has('a,b,c') && B.rows.has('h,i'), '--before: a later game\'s row stays');
B = board(); gone.length = 0;
nvNotBuilt('nhl', B, new Set(['d,e']), [], 0, T + 1);
ok(B.rows.has('h,i'), '--full-before: a later game\'s row stays');
const py = fs.readFileSync(path.join(__dirname, '..', '.claude/skills/nba-sgp-fv/scan.py'), 'utf8');
ok(/built = \[c\["key"\] for c in cands \+ moved\][\s\S]*"built": built if whole else None/.test(py), 'scan.py sends the built keys at the start');
ok(/Array\.isArray\(e\.built\)\) nvNotBuilt\(/.test(src), 'the pass\'s start event calls nvNotBuilt');
console.log(bad ? `${bad} NOT BUILT CHECK(S) FAILED` : 'ALL NOT BUILT CHECKS PASS');
process.exit(bad ? 1 : 0);
