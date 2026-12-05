// Fetch PM on the scanner tabs (Max, 12-5: "When I hit fetch PM, takes a time. Often doesn't work."). A real server.js,
// a stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py), a Novig NBA board saved in a temporary
// state directory. No network, no real key. Checks:
//   - the slip's own ↻ and the other books are asked at once: a 3 s ↻ and 3 s books take about 3 s, not 6;
//   - with soon, a fetch still going at PIKKIT_ROUTE_MS (1 s here) is answered pending, and the board's read
//     (/api/nba/novig-scan, late) says it is busy, then how it ended;
//   - a second press on the same slip while it runs waits for that fetch's answer (no "another slip's books" 429);
//     a press on another slip meanwhile is still refused.
// Expected final line: "ALL FETCH PM CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-pm-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 20000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3;
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const nvRow = (key, player, n) => ({ key, type: 'row', player, team: 'MEM', label: '10+ PTS · 10+ REB', j: 0.143, fair_x: 7, r: 0.42,
  slip_x: 8.4, ev: 0.2, qk: 0.7, wager: 175, at: now / 1000, starts,
  legs: [{ id: U(n), stat: 'pts', line: 9.5, side: 'over', p: 0.415, fair: 141, text: '10+ PTS' },
         { id: U(n + 1), stat: 'reb', line: 9.5, side: 'over', p: 0.22, fair: 354, text: '10+ REB' }] });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  'nba:0': { started: now, finished: now, total: 2, done: 2, rows: [nvRow('edey', 'Zach Edey', 1), nvRow('other', 'Pat Other', 3)] } }));
fs.writeFileSync(LOG + '.books', JSON.stringify({ books: { kalshi: { x: 6.5, at: now / 1000 }, prophetx: { why: 'ProphetX: refused', at: now / 1000 } } }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', PIKKIT_ROUTE_MS: '1000',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: 'owner-poly', POLYMARKET_SECRET_KEY: 'owner-secret', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '' });
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function call(method, url, body) {
  const h = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j, t };
}
const board = () => call('GET', '/api/nba/novig-scan?league=nba');

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    fs.writeFileSync(LOG + '.slow', ''); fs.writeFileSync(LOG + '.slowown', '');

    // ---- 1. the ↻ and the books at once ----
    let t0 = Date.now();
    let r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'edey' });
    const took = Date.now() - t0;
    ok(r.s === 200 && r.j.row && r.j.row.books && r.j.row.books.kalshi && r.j.row.books.kalshi.x === 6.5, 'Fetch PM answered with Kalshi\'s price (' + r.s + ' ' + (r.j.error || '') + ')');
    ok(r.j.own === 'stub: no requote', 'and says why the slip was not priced again here: ' + r.j.own);
    ok(took < 5500, `a 3 s ↻ and 3 s books took ${(took / 1000).toFixed(1)} s (at once, not one after the other)`);

    // ---- 2. soon: pending at 1 s, then the board's read says how it ended ----
    t0 = Date.now();
    r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'edey', soon: true });
    ok(r.s === 202 && r.j.pending === true && Date.now() - t0 < 2500, 'with soon, answered pending within the route\'s time (' + r.s + ')');
    let b = await board();
    ok(b.s === 200 && b.j.late && b.j.late['pm|nba|edey'] && b.j.late['pm|nba|edey'].busy === true, 'the board\'s read says the fetch is going on');

    // ---- 3. a press again on the same slip joins it; another slip is refused ----
    const again = call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'edey' });
    r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'other' });
    ok(r.s === 429, 'another slip meanwhile: refused, one slip at a time (' + r.s + ')');
    r = await again;
    ok(r.s === 200 && r.j.row && r.j.row.key === 'edey', 'the press again on the same slip got the running fetch\'s answer, not a 429 (' + r.s + ' ' + (r.j.error || '') + ')');
    b = await board();
    const e = b.j.late && b.j.late['pm|nba|edey'];
    ok(e && e.busy === false && !e.why, 'the board\'s read says it ended, with no error: ' + JSON.stringify(e));
    const row = (b.j.rows || []).find(x => x.key === 'edey');
    ok(row && row.books && row.books.kalshi && row.books.kalshi.x === 6.5, 'the board\'s row carries the price that came in');

    // ---- 4. nothing running: the other slip is fetched ----
    r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'other' });
    ok(r.s === 200, 'the other slip, once the first ended (' + r.s + ')');
    ok(!/KALSHI_PRIVATE_KEY|owner pem|owner-secret/.test(srv.out), 'the server log shows no key');
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
  } finally {
    if (srv) srv.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }
  console.log(fails ? `${fails} FETCH PM CHECK(S) FAILED` : 'ALL FETCH PM CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
