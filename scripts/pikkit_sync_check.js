// The Pikkit sync gets its turn (Max, 12-5: ProphetX bets of 12-4 "Aren't graded", "Novig missing a lot of bets from
// Pikkit too"). From the evening of 12-4 nearly every sync was refused "Pikkit's budget is used (60 asks in 5 min)":
// the scans' line reads used the whole budget and a sync's ask gave up after 15 s. And the sync ran only when Open
// bets was opened. A real server.js, a stand-in for every Python script and a stand-in Pikkit with one settled
// ProphetX NBA parlay. Covers:
//   1. a full budget that frees in ~20 s: the sync waits and keeps the bet with its result (before: refused, 502)
//   2. 45 asks in the window: a sync still runs (its room), and a line read is then refused (the room is the sync's)
//   3. no page at all: the server syncs on its own (PIKKIT_SYNC_MIN) and the bet is kept with its result
// Expected final line: "PIKKIT SYNC CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// ---- a stand-in Pikkit: one settled ProphetX NBA same-game parlay, won ----
const SID = 'owner-session-' + crypto.randomBytes(12).toString('hex');
const hex24 = (t, n) => Math.floor(t / 1000).toString(16).padStart(8, '0') + crypto.createHash('md5').update(String(n)).digest('hex').slice(0, 16);
const NBA = '5fc19b4e542917b3cedce72d';
const pick = name => ({ pick_name: name, pick_context: [{ type: 'string', value: 'ATL' }, { type: 'string', value: 'OKC' }, { type: 'time', value: new Date(Date.now() - 20 * 3600000).toISOString() }],
  linking_context: { league: NBA, event: 'ev1' } });
const BET = { _id: hex24(Date.now() - 26 * 3600000, 'px1'), type: 'parlay', institution_id: 'inst-px', odds: 3.05, is_sgp: true, status: 'SETTLED_WIN', amount: 146, profit: 299.3,
  picks: [pick('Over 20.5 · Nickeil Alexander-Walker Points'), pick('Over 3.5 · Nickeil Alexander-Walker Threes')] };
let asks = 0;
const pk = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  asks++;
  const send = (st, j) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  if (req.headers.authorization !== SID) return send(401, { message: 'Unauthorized' });
  if (u.pathname === '/login/validate') return send(200, { region_code: 'KS' });
  if (u.pathname === '/user/bets/filters') return send(200, [{ _id: 'f1', display_value: 'Bet Status', options: [{ _id: 'o1', display_value: 'Open' }] }]);
  if (u.pathname === '/user/bets') return send(200, u.searchParams.get('f1') || Number(u.searchParams.get('offset')) > 0 ? [] : [BET]);
  if (u.pathname.startsWith('/bet/')) return send(200, { bet_details: [{ value: 'institution', display_name: 'ProphetX' }], bet_info: { events: [{ event_info: { league: 'NBA' }, picks: [{ linking_context: { league: NBA } }] }] } });
  send(404, { message: 'not here' });
});

// A server on a fresh data folder: the owner's Pikkit session kept, and the budget's asks of the last 5 minutes as
// a redeploy would leave them (pikkit_limits.json: [when, read-ahead?]).
function boot(port, sent, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pikkit-sync-'));
  fs.writeFileSync(path.join(dir, 'pikkit_session.json'), JSON.stringify({ sid: SID, at: Date.now(), backfilled: Date.now(), lgv: 5, books: {}, leagues: {} }));
  fs.writeFileSync(path.join(dir, 'pikkit_limits.json'), JSON.stringify({ hold: 0, cap: 60, capAt: Date.now(), n429: 0, at429: 0, sent }));
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(port), NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', DATABASE_URL: '',
    PIKKIT_API: 'http://127.0.0.1:' + pk.address().port, PIKKIT_GAP_MS: '100', PIKKIT_BG_GAP_MS: '100', PIKKIT_SYNC_MIN: '600' }, extra || {});
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'KALSHI_VAULT_KEY']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.dir = dir; p.port = port;
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(p) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${p.port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start:\n' + p.out.slice(-2000)); }
async function call(p, method, url) {
  const r = await fetch(`http://127.0.0.1:${p.port}${url}`, { method, headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j };
}
const pxBet = async p => ((await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || []).find(b => b.book === 'prophetx' && b.src === 'pikkit');
const stop = p => { if (p) { p.kill('SIGKILL'); fs.rmSync(p.dir, { recursive: true, force: true }); } };
const port0 = 20000 + Math.floor(Math.random() * 20000);

(async () => {
  await new Promise(r => pk.listen(0, '127.0.0.1', r));
  let p;
  try {
    // 1. the budget full (60 asks 280 s ago, the page's kind): room again in ~20 s
    const t = Date.now();
    p = boot(port0, Array.from({ length: 60 }, () => [t - 280000, 0]));
    await up(p);
    const t1 = Date.now(), r1 = await call(p, 'POST', '/api/nba/pikkit-sync');
    ok(r1.s === 200, 'a sync with the budget full waits for room (' + r1.s + (r1.j.error ? ': ' + r1.j.error : '') + ', ' + Math.round((Date.now() - t1) / 1000) + ' s)');
    const b1 = await pxBet(p);
    ok(b1 && b1.res === 'won' && b1.pnl === 299.3, 'the settled ProphetX bet is kept with its result (' + (b1 ? b1.res + ' ' + b1.pnl : 'none') + ')');
    stop(p); p = null;

    // 2. 45 line reads in the last minute: the sync has its room; a line read then has none
    p = boot(port0 + 1, Array.from({ length: 45 }, (_, i) => [Date.now() - 60000 + i * 100, 0]));
    await up(p);
    const r2 = await call(p, 'POST', '/api/nba/pikkit-sync');
    ok(r2.s === 200 && r2.j.saved === 1, 'with 45 asks used, the sync runs (' + r2.s + ', ' + r2.j.saved + ' kept)');
    const before = asks, r3 = await call(p, 'GET', '/api/nba/pikkit-lines-probe?name=' + encodeURIComponent('Nickeil Alexander-Walker'));
    ok(r3.s === 502 && /budget is used/.test(r3.j.error || '') && asks === before, 'a line read past 45 is refused, nothing asked (' + r3.s + (r3.j.error ? ': ' + r3.j.error : '') + ')');
    stop(p); p = null;

    // 3. no page: the server syncs on its own (every 3 s here)
    p = boot(port0 + 2, [], { PIKKIT_SYNC_MIN: '0.05' });
    await up(p);
    let b3 = null;
    for (let i = 0; i < 40 && !b3; i++) { await sleep(500); b3 = await pxBet(p); }
    ok(b3 && b3.res === 'won', 'the server syncs with no page open (' + (b3 ? b3.res : 'nothing kept') + ')');
    ok(/Pikkit read: 1 rows/.test(p.out), '... and says so in the log');
    ok(!p.out.includes(SID), 'the session ID is not in the log');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); if (p) console.log(p.out.slice(-3000)); }
  finally { stop(p); pk.close(); }
  console.log(fails ? fails + ' PIKKIT SYNC CHECK(S) FAILED' : 'PIKKIT SYNC CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
