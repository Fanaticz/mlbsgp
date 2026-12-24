// End to end: a Polymarket price asked off another book's NBA slip can be bought from Compare (Max, 12-5: "Don't see a
// way to bet with poly either on that SGP ... doesn't let me bet through site"). A real server.js, a stand-in for every
// Python script (scripts/fixtures/kalshi_group_stub.py), a Novig NBA board saved in a temporary state directory. No
// network, no real key. Fetch PM on the Novig slip gets a Polymarket price with its markets: the slip goes on the
// Polymarket NBA board (nvPolyAdopt), Compare's line for it names that board, and Polymarket's Bet buys that row's
// markets. An Under slip, and the board's own row for the same slip, are left as they were.
// Expected final line: "ALL POLY ADOPT CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poly-adopt-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3;
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const nvRow = (key, player, side, n) => ({ key, type: 'row', player, team: 'MEM', label: `10+ PTS · 10+ REB`, j: 0.143, fair_x: 7, r: 0.42,
  slip_x: 8.4, ev: 0.2, qk: 0.7, wager: 175, at: now / 1000, starts,
  legs: [{ id: U(n), stat: 'pts', line: 9.5, side, p: 0.415, fair: 141, text: '10+ PTS' },
         { id: U(n + 1), stat: 'reb', line: 9.5, side, p: 0.31, fair: 223, text: '10+ REB' }] });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  'nba:0': { started: now, finished: now, total: 2, done: 2, rows: [nvRow('edey', 'Zach Edey', 'over', 1), nvRow('under1', 'Pat Under', 'under', 3)] } }));
const books = legs => JSON.stringify({ books: { polymarket: { x: 8.51, at: now / 1000, url: 'https://polymarket.us/sports/nba/nba-mem-det-2026-12-05', legs } } });

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', STUB_BETOK: '1',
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
const runs = () => fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const line = (b, who) => b.j.rows.find(r => r.player === who);

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    let r = await call('GET', '/api/nba/best?sport=nba');
    ok(r.s === 200 && line(r, 'Zach Edey') && !line(r, 'Zach Edey').books.polymarket, 'Compare: Edey\'s slip, no Polymarket price yet');

    // ---- 1. Fetch PM: a Polymarket price with its markets goes on the Polymarket NBA board ----
    fs.writeFileSync(LOG + '.books', books([{ id: 'aec-nba-edey-pts-9pt5', sell: false }, { id: 'aec-nba-edey-reb-9pt5', sell: false }]));
    r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'edey' });
    ok(r.s === 200, 'Fetch PM on the Novig slip answered (' + r.s + ' ' + (r.j.error || '') + ')');
    r = await call('GET', '/api/nba/best?sport=nba');
    const pm = line(r, 'Zach Edey') && line(r, 'Zach Edey').books.polymarket;
    ok(pm && pm.x === 8.51 && pm.board === 'kalshipolynbaall' && pm.key === 'pm:aec-nba-edey-pts-9pt5,aec-nba-edey-reb-9pt5',
      'Compare\'s Polymarket price now names the Polymarket board\'s row (the Bet button\'s board and key): ' + JSON.stringify(pm && { board: pm.board, key: pm.key }));
    ok(pm && /^https:\/\/polymarket\.us\/sports\/nba\//.test(pm.url || ''), 'and keeps the game\'s link');
    ok(line(r, 'Zach Edey').board === 'nba', 'the line\'s fair value is still the Novig row\'s');
    r = await call('GET', '/api/nba/novig-scan?league=kalshipolynbaall&min=-100');
    const row = (r.j.rows || []).find(x => x.key === pm.key);
    ok(row && row.book === 'polymarket' && row.legs.every(L => !L.sell) && row.legs[0].nv === U(1) && Math.abs(row.ev - (0.143 * 8.51 - 1)) < 1e-9,
      'the row on the Polymarket board: Polymarket\'s markets, Novig\'s ids, EV at the Novig fair value');

    // ---- 2. Bet: Polymarket's markets are what is bought ----
    fs.writeFileSync(LOG, '');
    r = await call('POST', '/api/nba/poly-bet', { league: pm.board, wide: false, key: pm.key, stake: 50, x: pm.x });
    const bet = runs().find(x => x.args.includes('--bet'));
    ok(r.s === 200 && r.j.bet && r.j.bet.side === 'yes', 'Polymarket\'s Bet on it went through (' + r.s + ' ' + (r.j.error || '') + ')');
    ok(bet && bet.script === 'scan_polymarket.py' && JSON.stringify(bet.legs) === JSON.stringify([['aec-nba-edey-pts-9pt5', false], ['aec-nba-edey-reb-9pt5', false]]),
      'scan_polymarket.py --bet was given the Polymarket markets, both bought: ' + JSON.stringify(bet && bet.legs));

    // ---- 3. an Under slip is not put on the board (the NBA Bet re-reads Overs only) ----
    fs.writeFileSync(LOG + '.books', books([{ id: 'aec-nba-under-pts-9pt5', sell: true }, { id: 'aec-nba-under-reb-9pt5', sell: true }]));
    r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'under1' });
    r = await call('GET', '/api/nba/best?sport=nba');
    const pu = line(r, 'Pat Under') && line(r, 'Pat Under').books.polymarket;
    ok(pu && pu.x === 8.51 && !pu.board, 'an Under slip: its Polymarket price shows, with no board row (no Bet button)');
    fs.unlinkSync(LOG + '.books');

    ok(!/owner-secret|owner pem/.test(srv.out), 'the server log shows no key');
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
    if (srv) console.log('--- server log (tail) ---\n' + srv.out.split('\n').slice(-30).join('\n'));
  } finally {
    if (srv) srv.kill();
    await sleep(300);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) {}
  }
  console.log(fails ? `\n${fails} POLY ADOPT CHECK(S) FAILED` : '\nALL POLY ADOPT CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
