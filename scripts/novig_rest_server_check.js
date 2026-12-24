#!/usr/bin/env node
// The server's side of Novig's resting slips (Max, 12-22; scan.py's "rest" event, rules.py NOVIG_REST_*): an Auto-scan
// pass is told to rest known losers and a Fetch is not; a resting slip's row stays on the board when the pass ends, a row
// neither priced nor resting goes; the log's pass line counts them; a pass a redeploy cuts off says so in the log.
// A stand-in for scan.py; no network, no key. Last line: ALL NOVIG REST SERVER CHECKS PASS
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), PORT = 7000 + Math.floor(Math.random() * 2000), SCAN = 'scanpass-123';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvrest-')), STUB = path.join(dir, 'py.js');
const starts = Date.now() + 5 * 3600e3;
const row = (key, ev) => ({ key, player: 'Slip ' + key, id: key, label: 'A ML · Over 50.5', kind: 'win', event: 'g1', starts, legs: [{ id: key + '1', p: 0.5, stat: 'ml', line: 0, side: 'over', text: 'A ML' }, { id: key + '2', p: 0.5, stat: 'total', line: 50.5, side: 'over', text: 'Over 50.5' }],
  j: 0.3, r: 0.2, fair: 233, fair_x: 3.33, slip_x: (1 + ev) / 0.3, slip: 200, ev, qk: 0, wager: 0, at: Date.now() / 1000 - 1200 });
// The stand-in: the games list; a pass that prices "asked", rests "resting" and never says a word of "gone"; a Fetch that hangs.
fs.writeFileSync(STUB, `#!${process.execPath}
const a = process.argv.slice(2), say = o => console.log(JSON.stringify(o));
if (a.includes('--games')) { console.log(JSON.stringify([{ id: 'g1', name: 'A @ B', starts: ${starts} }])); }
else if (/scan\\.py$/.test(a[0]) && a.includes('--json')) {
  require('fs').appendFileSync(${JSON.stringify(path.join(dir, 'ran'))}, JSON.stringify({ rest: process.env.NV_REST }) + '\\n');
  const R = Object.assign(${JSON.stringify(row('asked', -0.02))}, { type: 'row', at: Date.now() / 1000 });
  say({ type: 'start', total: 1, players: 1, league: 'cfb', data: '2026-12-22', at: Date.now() / 1000, built: null });
  say({ type: 'rest', keys: ['resting'] }); say(R);
  if (process.env.NV_REST === '1') setTimeout(() => say({ type: 'done', quoted: 1, priced: 1, seconds: 1, resting: 1, moved: 4, at: Date.now() / 1000, novig_cache: { reused: 0, asked: 1 } }), 300);
  else setTimeout(() => {}, 60000);
}
`);
fs.chmodSync(STUB, 0o755);
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'cfb:0': { started: 1, finished: 1, total: 3, done: 3, rows: [row('asked', -0.02), row('resting', -0.09), row('gone', -0.09)] } }));
fs.writeFileSync(path.join(dir, 'novig_cycle.json'), JSON.stringify({ since: 1, v: 3, tz: 'America/New_York', books: { novig: { on: true, sports: ['cfb'] } } }));
const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, NOVIG_SCAN_KEY: SCAN, DATABASE_URL: '',
  KALSHI_TAB_KEY: '', KALSHI_KEY_ID: '', KALSHI_PRIVATE_KEY: '', KALSHI_VAULT_KEY: '', NOVIG_READ_KEY_ID: '', NOVIG_READ_KEY: '', PROPHETX_ACCESS_KEY: '', POLYMARKET_KEY_ID: '', LEG_REFRESH: '0', PX_LIST: '0' });
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; srv.stdout.on('data', c => { out += c; }); srv.stderr.on('data', c => { out += c; });
const get = async q => (await fetch(`http://127.0.0.1:${PORT}/api/nba/novig-scan?league=cfb&min=-100${q || ''}`, { headers: { 'X-Scan-Key': SCAN } })).json();
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await f(); if (v) return v; } catch (_) { /* not up yet */ } await sleep(200); } return null; };
const ran = () => { try { return fs.readFileSync(path.join(dir, 'ran'), 'utf8').trim().split('\n').map(l => JSON.parse(l).rest); } catch (_) { return []; } };
(async () => {
  try {
    const line = await until(() => (out.match(/\[novig\] pass (\{.*\})/) || [])[1], 40000);
    const L = line ? JSON.parse(line) : {};
    ok(L.auto === true && ran()[0] === '1', 'an Auto-scan pass is told to rest known losers (NV_REST)');
    ok(L.resting === 1 && L.moved === 4 && L.priced === 1, 'the log counts the resting slips and those a leg\'s move put back: ' + line);
    const keys = (await get()).rows.map(r => r.key).sort();
    ok(keys.includes('resting') && keys.includes('asked'), 'the resting slip\'s row stays when the pass ends (' + keys + ')');
    ok(!keys.includes('gone'), 'a row neither priced nor resting is off the board');
    await get('&wide=1&now=1');   // (the wide board: a Fetch on one priced a moment ago is not run)
    ok(await until(() => ran().length === 2, 8000) && ran()[1] === '', 'a Fetch is not told to rest: it asks everything');
    await sleep(500);
    srv.kill('SIGTERM');
    await new Promise(r => srv.once('exit', r));
    const cut = (out.match(/\[novig\] cut off by a restart (\{.*\})/) || [])[1];
    ok(cut && JSON.parse(cut).board === 'cfb:1' && JSON.parse(cut).done === 1, 'a pass a redeploy cuts off is in the log: ' + cut);
    ok(!JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, 'novig_scan_boards.json'), 'utf8'))['cfb:0'].rest || null).includes('{'), 'the boards file carries no list of them');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); }
  if (fails) console.log(out.slice(-1500));
  if (srv.exitCode === null) srv.kill();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  console.log(fails ? `${fails} FAILED` : 'ALL NOVIG REST SERVER CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
