// The state directory does not fill up with what redeploys leave behind (12-23, Railway: "Volume of mlbsgp is 81% full").
// A real server.js on a directory holding leftovers (a split pass's slate and lists, half-written files) and state:
// the leftovers go at start, every other file stays as it was, and the log says what is kept. Then the Novig feed's
// write_markets beside an earlier run's lists: the old ones go, the newest three and a fresh one of the last run stay.
// Expected final line: "ALL STATE SWEEP CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'state-sweep-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + what); };
const put = (n, t) => fs.writeFileSync(path.join(dir, n), t || '{}');
const LEFT = ['shard_0123456789ab_slate.pkl', 'shard_0123456789ab_1.json', 'shard_0123456789ab_2.json.77', 'shard_0123456789ab_slate.pkl.4242',
  'kalshi_combos.json.991', '.novig_live.json.12.34.tmp', 'novig_scan_boards.json.5.6.7.tmp'];
const KEEP = ['kalshi_combos.json', 'kalshi_created.abc123def.json', 'poly_settled.json', 'kalshi_game_keys.json', 'kalshi_members.json', 'push_vapid.json',
  'polymarket_live_index.41.json', 'novig_live_markets.41.json', 'bet_unbet.json', 'some_notes.pkl'];
(async () => {
  LEFT.forEach(n => put(n, 'x'.repeat(200000))); KEEP.forEach(n => put(n));
  fs.mkdirSync(path.join(dir, 'nhl_lines')); put('nhl_lines/history.jsonl', '{}\n');
  const env = Object.assign({}, process.env, { PORT: String(20000 + Math.floor(Math.random() * 12000)), NBA_DATA_DIR: dir, INJURY_REPORT: '0', DATABASE_URL: '',
    BOOK_PRICES: '0', NOVIG_LIVE: '0', LEG_REFRESH: '0' });
  for (const k of ['NOVIG_SCAN_KEY', 'KALSHI_TAB_KEY', 'KALSHI_KEY_ID', 'POLYMARKET_KEY_ID', 'PROPHETX_ACCESS_KEY']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; p.stdout.on('data', c => { out += c; }); p.stderr.on('data', c => { out += c; });
  for (let i = 0; i < 100 && !/State kept in/.test(out); i++) await sleep(100);
  await sleep(300);
  p.kill();
  const now = new Set(fs.readdirSync(dir));
  ok(LEFT.every(n => !now.has(n)), 'a cut-off pass\'s slate and lists and the half-written files go at start');
  ok(KEEP.every(n => now.has(n)) && fs.existsSync(path.join(dir, 'nhl_lines', 'history.jsonl')), 'every other file stays' + KEEP.filter(n => !now.has(n)).join(' '));
  ok(/\[state\] 7 left-over file\(s\) removed, 1\.3 MB/.test(out) && /\[state\] .* kept.*: /.test(out), 'the log says what went and what is kept');

  const py = `
import os, sys, time
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, '.claude/skills/nba-sgp-fv'))})
import novig_live
d = sys.argv[1]
def put(g, age):
    f = os.path.join(d, f"novig_live_markets.{g}.json"); open(f, "w").write("{}"); os.utime(f, (time.time() - age,) * 2)
F = novig_live.Feed("k", None, ["NBA"], d)
for g in (41, 87, 88): put(g, 7200)
put(9, 30)
for _ in range(5): F.write_markets()
print(sorted(int(n.split(".")[1]) for n in os.listdir(d) if n.startswith("novig_live_markets.")))
`;
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'state-sweep-py-'));
  const r = spawnSync('python3', ['-c', py, d2], { encoding: 'utf8' });
  ok(r.stdout.trim() === '[3, 4, 5, 9]', 'the Novig feed clears an earlier run\'s market lists: ' + (r.stdout.trim() || r.stderr.slice(-400)));
  console.log(fails ? `${fails} STATE SWEEP CHECK(S) FAILED` : 'ALL STATE SWEEP CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
