// Pikkit's full read and budget (Max, 12-4 11:01 PM, a screenshot of My bets right after connecting Pikkit again:
// "Pikkit's budget is used (33 asks in 5 min): try again in 22 s"). A real server.js, a stand-in Pikkit with a long
// history (300 bets, 15 pages), and a budget kept from before the restart at its low (10, three hours ago).
// Covers: the budget comes back by the time gone by, not one tenth; the full read goes a few pages a sync and goes
// on where it stopped; connecting again keeps how far it got, and once done a reconnect does not read it all again;
// no sync answers 429; every bet ends up in the ledger.
// Expected final line: "ALL PIKKIT BUDGET CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pikkit-budget-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// ---- a stand-in Pikkit: 300 Novig NBA same-game parlays, one each 2 hours back, newest first ----
const SID = 'owner-session-' + crypto.randomBytes(12).toString('hex');
const NBA = '5fc19b4e542917b3cedce72d', N = 300, PAGE = 20;
const hex24 = (t, n) => Math.floor(t / 1000).toString(16).padStart(8, '0') + crypto.createHash('md5').update(String(n)).digest('hex').slice(0, 16);
const pick = (name, ev, t) => ({ pick_name: name, pick_context: [{ type: 'string', value: 'NYK' }, { type: 'string', value: 'BOS' }, { type: 'time', value: new Date(t + 3600000).toISOString() }],
  linking_context: { league: NBA, event: ev } });
const BETS = Array.from({ length: N }, (_, i) => {
  const t = Date.now() - (i + 1) * 2 * 3600000;
  return { _id: hex24(t, 'b' + i), type: 'parlay', institution_id: 'inst-novig', odds: 3 + (i % 7) / 10, is_sgp: true, status: i ? 'SETTLED_LOSS' : 'PLACED', amount: 10 + i, profit: i ? -(10 + i) : null,
    picks: [pick('Over 20.5 · Jalen Brunson Points', 'ev' + i, t), pick('Over 2.5 · Jalen Brunson Threes', 'ev' + i, t)] };
});
let ASKS = [];   // each /user/bets ask: { offset, open }
const pk = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (st, j) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  if (req.headers.authorization !== SID) return send(401, { message: 'Unauthorized' });
  if (u.pathname === '/login/validate') return send(200, { isWebsiteEligible: true });
  if (u.pathname === '/user/bets/filters') return send(200, [{ _id: 'f1', display_value: 'Bet Status', options: [{ _id: 'o1', display_value: 'Open' }] }]);
  if (u.pathname === '/user/bets') {
    const off = Number(u.searchParams.get('offset')) || 0, lim = Number(u.searchParams.get('limit')) || PAGE, open = u.searchParams.has('f1');
    ASKS.push({ offset: off, open });
    return send(200, (open ? BETS.filter(b => b.status === 'PLACED') : BETS).slice(off, off + lim));
  }
  if (u.pathname.startsWith('/bet/')) return send(200, { bet_details: [{ value: 'institution', display_name: 'Novig' }], bet_info: { events: [{ event_info: { league: 'NBA' }, picks: [{ linking_context: { league: NBA } }] }] } });
  send(404, { message: 'not here' });
});

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', DATABASE_URL: '',
    PIKKIT_API: 'http://127.0.0.1:' + pk.address().port, PIKKIT_GAP_MS: '100', PIKKIT_BG_GAP_MS: '100', PIKKIT_MAX_5MIN: '40' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'KALSHI_VAULT_KEY']) delete env[k];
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
  return { s: r.status, j };
}
const connect = () => call('POST', '/api/nba/pikkit-connect', { session: SID });
const sync = async () => { ASKS = []; return call('POST', '/api/nba/pikkit-sync', {}); };
const older = () => ASKS.filter(a => !a.open && a.offset >= 5 * PAGE);   // pages past the week (84 bets: pages 0 to 4)

(async () => {
  await new Promise(r => pk.listen(0, '127.0.0.1', r));
  // the budget a refusal three hours ago left: 10 of 40
  fs.writeFileSync(path.join(dir, 'pikkit_limits.json'), JSON.stringify({ hold: 0, cap: 10, capAt: Date.now() - 3 * 3600000, n429: 0, at429: 0, sent: [] }));
  let srv;
  try {
    srv = boot();
    await up();
    let r = await connect();
    ok(r.s === 200 && r.j.ok, 'Pikkit connects');
    r = await sync();
    ok(r.s === 200, 'the first sync answers 200 (' + r.s + (r.j.error ? ': ' + r.j.error : '') + ')');
    ok(older().length > 0, 'the budget came back by the hours gone by: the full read had room for ' + older().length + ' older pages (a tenth back would leave 11, none)');
    ok(r.j.full && !r.j.fullDone && r.j.fullPage > 5, 'the full read stopped part way, at page ' + r.j.fullPage);
    ok(older().length <= 8, 'a sync reads 8 older pages at most (' + older().length + ')');
    let at = r.j.fullPage, steps = 1, starts = [];
    while (!r.j.fullDone && steps < 6) {
      ok((await connect()).s === 200, 'connected again (step ' + (steps + 1) + ')');   // (a new session also lets the next sync through at once)
      r = await sync();
      steps++;
      if (r.s !== 200) { ok(false, 'sync ' + steps + ' answered ' + r.s + ': ' + (r.j.error || '')); break; }
      const first = Math.min(...older().map(a => a.offset));
      starts.push(first / PAGE);
      ok(first === (at - 1) * PAGE, 'sync ' + steps + ' went on a page before where the last stopped (page ' + (first / PAGE) + ', stopped at ' + at + ')');
      at = r.j.fullPage || at;
    }
    ok(r.j.fullDone, 'the full read finished in ' + steps + ' syncs');
    const led = (await call('GET', '/api/nba/bet-ledger')).j.bets || [];
    ok(led.filter(b => b.src === 'pikkit').length === N, 'every one of the ' + N + ' bets is in the ledger (' + led.filter(b => b.src === 'pikkit').length + ')');
    ok((await connect()).s === 200, 'connected once more, after the full read');
    r = await sync();
    ok(r.s === 200 && !r.j.full && older().length === 0, 'a reconnect after the full read reads the week only (' + ASKS.filter(a => !a.open).length + ' pages, ' + older().length + ' older)');
    ok(!/budget is used/.test(srv.out), 'no ask found the budget used');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); }
  finally {
    if (srv) srv.kill();
    pk.close();
    if (fails) console.log('--- server log ---\n' + (srv ? srv.out.split('\n').filter(l => /pikkit/i.test(l)).slice(-30).join('\n') : ''));
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(fails ? '\n' + fails + ' PIKKIT BUDGET CHECK(S) FAILED' : '\nALL PIKKIT BUDGET CHECKS PASS');
    process.exit(fails ? 1 : 0);
  }
})();
