// ProphetX board: old slips go even when passes are stopped part-way (Max, 12-4: Compare showed ProphetX prices 11 h
// old). Runs server.js with a stand-in for scan_prophetx.py (scripts/fixtures/px_stub.py) and a temporary state
// directory. No network, no real key. Checks:
//   - a slip the script no longer lists comes off at the start of the next pass, though that pass is stopped;
//   - a stopped pass's next one asks the slips not asked since first (--asked), so a cut-off pass doesn't leave the
//     end of the list at its old prices for good;
//   - a pass that runs to its end keeps what it priced.
// Expected final line: "ALL PX STALE CHECKS PASS"
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'px_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pxstale-'));
const LOG = path.join(dir, 'stub.log'), KEYS = path.join(dir, 'keys.txt');
let PORT = 20000 + Math.floor(Math.random() * 20000); const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

function boot() {
  PORT++;
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_PX_KEYS: KEYS, STUB_PX_SECS: '0.05',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem',
    PROPHETX_ACCESS_KEY: 'px-a', PROPHETX_SECRET_KEY: 'px-s', DATABASE_URL: '', KALSHI_VAULT_KEY: '' });
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function board(q) {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/nba/novig-scan?league=pxnba&min=-100${q || ''}`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } });
  return r.json();
}
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 15000)) { const v = await f(); if (v) return v; await sleep(150); } return null; }
const orders = () => fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
// The saved board's last pass two minutes back: a Fetch within a minute of the last pass is not run (NV_SCAN_NOW_MS).
function age() {
  const f = fs.readdirSync(dir).map(n => path.join(dir, n)).find(n => { try { return 'pxnba:0' in JSON.parse(fs.readFileSync(n, 'utf8')); } catch (_) { return false; } });
  const j = JSON.parse(fs.readFileSync(f, 'utf8')), B = j['pxnba:0'];
  B.started -= 120000; if (B.finished) B.finished -= 120000;
  fs.writeFileSync(f, JSON.stringify(j));
}
const keysOf = j => new Set((j.rows || []).map(r => String(r.key)));

(async () => {
  let srv;
  try {
    fs.writeFileSync(KEYS, ['A', 'B', 'C', 'D', 'E'].join('\n'));
    srv = boot(); await up();
    // 1. a full pass: every slip on the board
    let j = await board('&now=1');
    await until(async () => !(await board()).scanning);
    j = await board();
    ok(['A', 'B', 'C', 'D', 'E'].every(k => keysOf(j).has(k)), 'a full pass prices every slip: ' + [...keysOf(j)].join(','));
    srv.kill(); await sleep(400); age();

    // 2. C is no longer built; the next pass prices two slips and is stopped
    fs.writeFileSync(KEYS, ['A', 'B', 'D', 'E', 'F'].join('\n'));
    srv = spawnWith({ STUB_PX_N: '2' }); await up();
    const st = await board('&now=1');
    if (!st.scanning) console.log('     (the Fetch answered: ' + JSON.stringify(st).slice(0, 400) + ')');
    await until(async () => (await board()).rows.some(r => r.key === 'F'), 8000);
    await sleep(300);
    j = await board();
    ok(j.scanning, 'the second pass is still running (it will be stopped)');
    ok(!keysOf(j).has('C'), 'the slip the script no longer lists (C) came off at the pass\'s start');
    ok(['A', 'B', 'D', 'E'].every(k => keysOf(j).has(k)), 'the slips still listed stay at their prices until asked');
    const o2 = orders().pop();
    ok(o2 && o2[0] === 'F', 'a slip never asked goes first: ' + (o2 || []).join(','));
    await board('&stop=1');
    await until(async () => !(await board()).scanning, 5000);
    j = await board();
    ok(j.rows.length === 5, 'a stopped pass keeps its rows: ' + j.rows.length);
    srv.kill(); await sleep(400); age();

    // 3. the next pass starts with the slips the stopped pass didn't reach
    srv = spawnWith({ STUB_PX_N: '1' }); await up();
    await board('&now=1');
    await until(async () => orders().length >= 3, 5000);
    const o3 = orders().pop();
    ok(o3 && o3.slice(0, 3).sort().join(',') === 'B,D,E' && o3.slice(3).join(',') === 'F,A', 'then the slips asked longest ago (B, D, E), the two just asked last: ' + (o3 || []).join(','));
    await board('&stop=1');
  } catch (e) {
    fails++; console.log('FAIL ' + e.stack);
  } finally {
    if (srv) srv.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }
  console.log(fails ? `\n${fails} PX STALE CHECK(S) FAILED` : '\nALL PX STALE CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();

function spawnWith(extra) {
  PORT++;   // (a new port each boot: the last server may still hold its own a moment after kill)
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_PX_KEYS: KEYS, STUB_PX_SECS: '0.05',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem',
    PROPHETX_ACCESS_KEY: 'px-a', PROPHETX_SECRET_KEY: 'px-s', DATABASE_URL: '', KALSHI_VAULT_KEY: '' }, extra);
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
