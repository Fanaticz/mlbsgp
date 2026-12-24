// Fetch PM on the scanner tabs (Max, 12-5: "When I hit fetch PM, takes a time. Often doesn't work."), and the other slow
// buttons answered the same way (Max, 12-5: "Fix everywhere"). A real server.js,
// a stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py), a Novig NBA board saved in a temporary
// state directory. No network, no real key. Checks:
//   - the slip's own ↻ and the other books are asked at once: a 3 s ↻ and 3 s books take about 3 s, not 6;
//   - with soon, a fetch still going at PIKKIT_ROUTE_MS (1 s here) is answered pending, and the board's read
//     (/api/nba/novig-scan, late) says it is busy, then how it ended;
//   - a second press on the same slip while it runs waits for that fetch's answer (no "another slip's books" 429);
//     a press on another slip meanwhile is still refused;
//   - the ↻ with soon: pending at 1 s, its end (and why) on the board's read under rq|;
//   - a Bet with a ticket and soon: pending at 1 s, /api/nba/bet-late says busy, then the bet as the route answered it;
//     a ticket the server has no word of is a 404, and the board's read never carries a bet;
//   - My bets with soon answers as before when it is quick;
//   - the scans make way for a pressed Fetch PM (Max, 12-5: "can all the other scans pause for 5 seconds then fetch"):
//     the hold file is there while it runs, with a time ahead, and gone after; the Fetch PM's own scripts start
//     NV_HOLD_MS (0.6 s here) after the press and are not given the file; a scan pass is given it.
// Expected final line: "ALL FETCH PM CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-pm-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3;
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const nvRow = (key, player, n) => ({ key, type: 'row', player, team: 'MEM', label: '10+ PTS · 10+ REB', j: 0.143, fair_x: 7, r: 0.42,
  slip_x: 8.4, ev: 0.2, qk: 0.7, wager: 175, at: now / 1000, starts,
  legs: [{ id: U(n), stat: 'pts', line: 9.5, side: 'over', p: 0.415, fair: 141, text: '10+ PTS' },
         { id: U(n + 1), stat: 'reb', line: 9.5, side: 'over', p: 0.31, fair: 223, text: '10+ REB' }] });   // 31%: Polymarket's NBA boards hide a leg under 30% (Max, 12-8)
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  'nba:0': { started: now, finished: now, total: 2, done: 2, rows: [nvRow('edey', 'Zach Edey', 1), nvRow('other', 'Pat Other', 3)] } }));
fs.writeFileSync(LOG + '.books', JSON.stringify({ books: { kalshi: { x: 6.5, at: now / 1000 }, prophetx: { why: 'ProphetX turned the quote away (403): press Fetch PM again in a minute', at: now / 1000, soft: true, again: true },
  polymarket: { x: 8.2, at: now / 1000, legs: [{ id: 'aec-nba-edey-pts-9pt5', sell: false }, { id: 'aec-nba-edey-reb-9pt5', sell: false }] } } }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', STUB_BETOK: '1', PIKKIT_ROUTE_MS: '1000', NV_HOLD_MS: '600',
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

    // ---- 1b. the hold: the scans make way, the Fetch PM starts 0.6 s later ----
    const HOLD = path.join(os.tmpdir(), `nv_scan_hold_${srv.pid}`);
    ok(!fs.existsSync(HOLD), 'no hold file once the Fetch PM ended');
    const runs = () => fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
    const before = runs().length;
    t0 = Date.now();
    const held = call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'edey' });
    await sleep(300);
    let until = 0; try { until = Number(fs.readFileSync(HOLD, 'utf8')) * 1000; } catch (_) {}
    ok(until > Date.now() + 60e3, 'while it runs, the hold file holds a time ahead (' + (until ? Math.round((until - Date.now()) / 1000) + ' s' : 'none') + ')');
    ok(runs().length === before, 'and nothing of the Fetch PM has started 0.3 s after the press');
    r = await held;
    ok(r.s === 200, 'the held Fetch PM answered (' + r.s + ')');
    ok(!fs.existsSync(HOLD), 'the hold file is gone after it');
    const mine = runs().slice(before);
    ok(mine.length >= 2 && mine.every(x => x.t * 1000 >= t0 + 550), 'its ↻ and books began 0.6 s after the press: ' + mine.map(x => (x.t * 1000 - t0).toFixed(0) + ' ms').join(', '));
    ok(mine.every(x => !x.hold), 'and were not given the hold file (only the passes wait there)');
    const pass0 = runs().length;
    await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100&now=1');
    for (let i = 0; i < 50 && !runs().slice(pass0).some(x => x.args.includes('--league')); i++) await sleep(100);
    const pass = runs().slice(pass0).find(x => x.args.includes('--league'));
    ok(pass && pass.hold === HOLD, 'a scan pass is given the hold file (' + (pass ? pass.hold : 'no pass started') + ')');
    for (let i = 0; i < 60 && (await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100')).j.scanning; i++) await sleep(100);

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
    ok(row && row.books && row.books.prophetx && row.books.prophetx.again === true && /403/.test(row.books.prophetx.why),
      'a book that turned the ask away is marked again on the row (the page says busy, not the plain dash): ' + JSON.stringify(row && row.books && row.books.prophetx));
    b = await call('GET', '/api/nba/best?sport=nba');
    const cl = (b.j.rows || []).find(x => x.player === 'Zach Edey');
    ok(cl && cl.books && cl.books.prophetx && cl.books.prophetx.again === true, 'and on Compare\'s line');

    // ---- 4. nothing running: the other slip is fetched ----
    r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'other' });
    ok(r.s === 200, 'the other slip, once the first ended (' + r.s + ')');

    // ---- 5. the ↻ with soon ----
    r = await call('POST', '/api/nba/novig-requote', { league: 'nba', wide: false, key: 'edey', soon: true });
    ok(r.s === 202 && r.j.pending === true, 'the ↻ with soon: pending at 1 s (' + r.s + ')');
    b = await board();
    ok(b.j.late && b.j.late['rq|nba|edey'] && b.j.late['rq|nba|edey'].busy === true, 'the board\'s read says the ↻ is going on');
    await sleep(3000);
    b = await board();
    const q = b.j.late && b.j.late['rq|nba|edey'];
    ok(q && q.busy === false && q.why === 'stub: no requote', 'then that it ended, and why it was not priced again: ' + JSON.stringify(q));

    // ---- 6. a Bet with a ticket ----
    b = await call('GET', '/api/nba/novig-scan?league=kalshipolynbaall&min=-100');
    const pmRow = (b.j.rows || []).find(x => x.book === 'polymarket');
    ok(!!pmRow, 'Fetch PM put the slip on the Polymarket board (nvPolyAdopt), to bet on');
    fs.writeFileSync(LOG + '.slowbet', '');
    const ticket = 'tkt-' + Math.random().toString(36).slice(2, 14);
    r = await call('POST', '/api/nba/poly-bet', { league: 'kalshipolynbaall', wide: false, key: pmRow && pmRow.key, stake: 20, x: pmRow && pmRow.slip_x, soon: true, ticket });
    ok(r.s === 202 && r.j.pending === true, 'a 3 s bet with soon: pending at 1 s (' + r.s + ' ' + (r.j.error || '') + ')');
    let t = await call('GET', '/api/nba/bet-late?t=' + ticket);
    ok(t.s === 200 && t.j.busy === true, 'bet-late: still going');
    b = await board();
    ok(!Object.keys(b.j.late || {}).some(k => k.startsWith('bet|')), 'the board\'s read carries no bet');
    await sleep(3500);
    t = await call('GET', '/api/nba/bet-late?t=' + ticket);
    ok(t.s === 200 && t.j.busy === false && t.j.code === 200 && t.j.body && t.j.body.bet && t.j.body.bet.side === 'yes', 'bet-late: the bet as the route answered it: ' + JSON.stringify(t.j).slice(0, 120));
    const bets = fs.readFileSync(LOG, 'utf8').split('\n').filter(l => l.includes('"--bet"')).length;
    ok(bets === 1, 'one bet placed (' + bets + ')');
    t = await call('GET', '/api/nba/bet-late?t=tkt-nobodyeverasked');
    ok(t.s === 404, 'a ticket the server has no word of: 404 (' + t.s + ')');
    t = await call('GET', '/api/nba/bet-late?t=..%2F..');
    ok(t.s === 404, 'a malformed ticket: 404 (' + t.s + ')');
    fs.unlinkSync(LOG + '.slowbet');

    // ---- 7. My bets with soon, when quick: as before ----
    r = await call('POST', '/api/nba/open-bets', { bets: [], soon: true });
    ok(r.s === 200 && Array.isArray(r.j.bets), 'My bets with soon: answered at once when quick (' + r.s + ')');

    ok(!/KALSHI_PRIVATE_KEY|owner pem|owner-secret/.test(srv.out), 'the server log shows no key');
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
  } finally {
    if (srv) srv.kill();
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) {}
  }
  console.log(fails ? `${fails} FETCH PM CHECK(S) FAILED` : 'ALL FETCH PM CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
