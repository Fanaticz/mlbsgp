#!/usr/bin/env node
// A ProphetX pass leaves a line in the server's log (Max, 12-6: "seems like prophetX isn't getting any plays", and
// the log said nothing about ProphetX's passes): "[prophetx] pass" with the slips priced, how many +EV, the commonest
// reasons a slip got no price, and the error a pass ended on. The server runs the stand-in script
// (scripts/fixtures/kalshi_group_stub.py) in place of scan_prophetx.py; no network, no real key.
//
//   node scripts/px_pass_log_check.js      # last line: ALL PX PASS LOG CHECKS PASS
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const PORT = 3000 + Math.floor(Math.random() * 2000) + 4000, SCAN = 'scanpass-123', TAB = 'tabkey-12345';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

function boot(dir, extra) {
  fs.chmodSync(STUB, 0o755);
  const MISS = path.join(dir, 'miss');
  fs.writeFileSync(MISS, 'kalshinfl-owner-1');
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'log'), STUB_MISS: MISS,
    STUB_SECS: '0.5', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: TAB, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem',
    PX_LIST: '0', PROPHETX_ACCESS_KEY: 'px-a', PROPHETX_SECRET_KEY: 'px-s', DATABASE_URL: '', KALSHI_VAULT_KEY: '' }, extra);
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
const fetchBoard = league => fetch(`http://127.0.0.1:${PORT}/api/nba/novig-scan?league=${league}&min=-100&now=1`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': TAB } });
const lines = srv => srv.out.split('\n').filter(l => l.startsWith('[prophetx] pass ')).map(l => JSON.parse(l.slice('[prophetx] pass '.length)));
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 15000)) { const v = f(); if (v) return v; await sleep(200); } return null; }

(async () => {
  let srv;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pxlog-')), dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'pxlog-'));
  try {
    srv = boot(dir);
    await up();
    const r = await fetchBoard('pxnfl');
    ok(r.status === 200, 'the ProphetX NFL board is fetched');
    let L = await until(() => lines(srv)[0]);
    ok(L && L.league === 'pxnfl' && L.auto === false, 'a ProphetX pass is logged, with its board: ' + JSON.stringify(L));
    ok(L && L.priced === 1 && L.plus === 1, 'the slips it priced, and how many +EV');
    ok(L && Array.isArray(L.why) && L.why.length === 1 && L.why[0][0] === 'no maker answered' && L.why[0][1] === 1, 'why a slip got no price, counted');
    ok(L && !('error' in L) && typeof L.seconds === 'number', 'no error on a pass that finished');
    ok(!srv.out.includes('px-s') && !srv.out.includes('px-a'), 'no key in the log');
    srv.kill(); await sleep(500);

    srv = boot(dir2, { STUB_PXFAIL: '1' });   // (its own state: the first board was just priced, and isn't priced again at once)
    await up();
    const r2 = await fetchBoard('pxnfl');
    L = await until(() => lines(srv)[0]);
    ok(r2.status === 200, 'fetched again');
    ok(L && L.priced === 0 && /refusing the quotes/.test(L.error || ''), 'a pass ProphetX turned away is logged with its error: ' + JSON.stringify(L));
    ok(!srv.out.includes('[kalshi] pass'), 'no Kalshi pass line for it');
  } catch (e) {
    fails++; console.log('FAIL ' + e.message);
  } finally {
    if (srv) srv.kill();
    await sleep(300);
    for (const d of [dir, dir2]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log(fails ? `${fails} FAILED` : 'ALL PX PASS LOG CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
