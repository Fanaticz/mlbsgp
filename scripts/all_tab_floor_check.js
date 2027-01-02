// The All tab's Min EV floor is on the row as the NHL tab shows it (Max, 12-15: "Why is hockey play not on newest tab":
// DET TT u2.5 · LA TT o2.5 at +5.4% on the Novig NHL tab, Min EV 3, and not on the All tab at the same Min EV).
// The NHL tab served the row at the newest price kept for its legs (server.js nvSeenCap: a later Rescan or Fetch PM
// of the slip), while the All tab's floor was worked out on the row as its pass stored it, at +1%.
// A real server.js, a stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py), one NHL game-line slip
// on Novig's NHL board stored at 3.55x (+1%) and a newer Novig price of 3.73x (+5.4%) kept for its legs
// (novig_books.json). No network, no real key. Checked: the NHL tab and the All tab (min=3) both list it, at the same EV.
// And a slip with an open bet on it is sent under the floor (Max, 12-15: "Again. Not showing plays under player", the All
// tab's Wembanyama card with his bets in its header and neither slip on it): a flag on a slip at -5% (server.js nvBetRowKeys).
// And a Kalshi NBA slip with an open bet on it stays listed when a leg slips under the 30% floor (Max, 1-2, Fears' 20+ points at
// 29.98%, both his slips off the board right after the Bets: "I bet them normal"; server.js nvBetHeld), by the slip's key or its markets.
// Expected final line: "ALL TAB FLOOR CHECK PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'all-floor-'));
const PORT = require('./_port')();
const SCAN = 'scan-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3, at = now / 1000 - 19 * 60;
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const j = 1 / 3.54, x0 = 3.55, x1 = 3.73;
const legs = [
  { id: U(1), event: 'E1', player: 'DET Red Wings', team: 'DET', stat: 'team_total', line: 2.5, side: 'under', p: 0.55, fair: -122 },
  { id: U(2), event: 'E1', player: 'LA Kings', team: 'LA', stat: 'team_total', line: 2.5, side: 'over', p: 0.48, fair: 108 },
];
const qk = x => Math.max(0, (j * (x - 1) - (1 - j)) / (x - 1)) * 25;
const row = { key: 'nhl-g1', type: 'row', book: 'novig', kind: 'game', player: 'Kings @ Red Wings', label: 'DET Red Wings TT u2.5 · LA Kings TT o2.5',
  r: 0.26, j, fair: Math.round(100 * (1 / j - 1)), fair_x: 1 / j, slip_x: x0, ev: j * x0 - 1, qk: qk(x0), wager: qk(x0) * 2.5, at, starts, legs };
const nba = (key, p, n) => Object.assign({}, row, { key, book: 'kalshi', kind: undefined, player: 'Jeremiah Fears', label: `20+ points · ${n}+ assists`, slip_x: 5, j: 0.227, ev: 0.135, at: now / 1000 - 60,
  legs: [{ id: 'KXNBAPTS-' + key, event: 'E2', stat: 'pts', line: 19.5, side: 'over', text: '20+ points', p, fair: 234 }, { id: 'KXNBAAST-' + key, event: 'E2', stat: 'ast', line: n - 0.5, side: 'over', text: n + '+ assists', p: 0.7, fair: -233 }] });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  'kalshinbaall:0': { started: now - 30 * 60e3, finished: now - 20 * 60e3, total: 4, done: 4, rows: [nba('BET', 0.2998, 2), nba('ACCT', 0.2998, 3), nba('NOBET', 0.2998, 4), nba('OVER', 0.3001, 5), nba('DONE', 0.2998, 6)] },
  'nhl:0': { started: now - 30 * 60e3, finished: 0, total: 300, done: 120, rows: [row,
    Object.assign({}, row, { key: 'nhl-g2', label: 'DET Red Wings TT u2.5 · LA Kings TT o3.5', slip_x: 3.1, ev: j * 3.1 - 1, legs: legs.map((L, i) => Object.assign({}, L, { id: U(3 + i) })) }),
    Object.assign({}, row, { key: 'nhl-g4', label: 'DET Red Wings TT u1.5 · LA Kings TT o3.5', at: now / 1000 - 2 * 3600, legs: legs.map((L, i) => Object.assign({}, L, { id: U(7 + i), line: L.line + 1 + i })) }),
    Object.assign({}, row, { key: 'nhl-g5', label: 'DET Red Wings TT u4.5 · LA Kings TT o4.5', at: now / 1000 - 2 * 3600, legs: legs.map((L, i) => Object.assign({}, L, { id: U(9 + i), line: L.line + 3 + i })) }),
    Object.assign({}, row, { key: 'nhl-g3', label: 'DET Red Wings TT u3.5 · LA Kings TT o3.5', slip_x: 3.1, ev: j * 3.1 - 1, legs: legs.map((L, i) => Object.assign({}, L, { id: U(5 + i) })) })] } }));
// the owner's flag on nhl-g2 (an "I bet" note of the NHL board's slip)
fs.writeFileSync(path.join(dir, 'bet_ledger.json'), JSON.stringify({ 'n:1': { id: 'n:1', via: 'note', flag: true, book: 'novig', board: 'nhl', key: 'nhl-g2',
  player: 'Kings @ Red Wings', label: 'DET Red Wings TT u2.5 · LA Kings TT o3.5', stake: 0, x: 3.1, at: now - 600e3, starts },
  'kb:1': { id: 'kb:1', via: 'button', book: 'kalshi', board: 'kalshinbaall', key: 'BET', player: 'Jeremiah Fears', label: 'x', stake: 99.99, x: 5.03, at: now - 30e3, starts },
  'ks:2': { id: 'ks:2', via: 'history', book: 'kalshi', key: '', legkey: 'KXNBAAST-ACCT:yes|KXNBAPTS-ACCT:yes', player: 'Jeremiah Fears', label: 'x', stake: 99.99, x: 5.03, at: now - 30e3, starts },
  'kb:3': { id: 'kb:3', via: 'button', book: 'kalshi', board: 'kalshinbaall', key: 'DONE', player: 'Jeremiah Fears', label: 'x', stake: 99.99, x: 5.03, res: 'lost', at: now - 30e3, starts },
  'n:2': { id: 'n:2', via: 'note', flag: true, book: 'novig', board: 'nhl', key: 'nhl-g4', player: 'Kings @ Red Wings', label: 'x', stake: 0, x: 3.55, at: now - 3 * 3600e3, starts } }));
// the newer price kept for these legs on Novig (a Rescan of the slip after the pass priced it)
fs.writeFileSync(path.join(dir, 'novig_books.json'), JSON.stringify({
  ['n:' + [U(1), U(2)].sort().join(',')]: { novig: { x: x1, at: now - 60e3, starts, league: 'nhl', key: 'nhl-g1' } } }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: 'kalshi-tab-1', KALSHI_KEY_ID: '', KALSHI_PRIVATE_KEY: '', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0', PUSH: '0', BOOK_PRICES: '0' });
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function get(url) {
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': 'kalshi-tab-1' } });
  return r.json();
}

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    const tab = await get('/api/nba/novig-scan?league=nhl');
    const t = (tab.rows || []).find(r => r.key === 'nhl-g1');
    ok(t && Math.abs(t.ev - (j * x1 - 1)) < 1e-6, `NHL tab: the slip at the newer price, +${t ? (t.ev * 100).toFixed(1) : '?'}%`);
    const all = await get('/api/nba/novig-scan?league=all&min=3');
    const a = (all.rows || []).find(r => r.key === 'nhl-g1');
    ok(!!a, 'All tab, Min EV 3: the slip is listed');
    ok(a && t && Math.abs(a.ev - t.ev) < 1e-9, 'All tab: the same EV as the NHL tab');
    const hi = await get('/api/nba/novig-scan?league=all&min=6');
    ok(!(hi.rows || []).some(r => r.key === 'nhl-g1'), 'All tab, Min EV 6: not listed');
    ok((all.rows || []).some(r => r.key === 'nhl-g2'), 'All tab, Min EV 3: the slip flagged "I bet" at -12% is sent (the page lists it under a card with a play)');
    ok(!(all.rows || []).some(r => r.key === 'nhl-g3'), '... and not its unflagged neighbour');
    const best = await get('/api/nba/best?sport=nhl');
    const bk = (best.rows || []).map(r => r.key);
    ok(bk.includes('nhl-g4'), 'Compare: a slip priced 2 h ago with a flag on it is listed (its price kept): ' + bk);
    ok(!bk.includes('nhl-g5'), '... and not a 2 h old slip with no bet');
    const kt = ((await get('/api/nba/novig-scan?league=kalshinbaall')).rows || []).map(r => r.key).sort();
    ok(kt.join() === 'ACCT,BET,OVER', 'Kalshi NBA: a leg at 29.98% and an open bet on the slip, by key or by its markets: listed; no bet, or one settled: not: ' + kt);
    const kc = ((await get('/api/nba/best?sport=nba')).rows || []).map(r => r.key).sort();
    ok(kc.join() === 'ACCT,BET,OVER', 'Compare: the same: ' + kc);
  } catch (e) { fails++; console.log('FAIL ' + (e && e.stack || e)); if (srv) console.log(srv.out.slice(-3000)); }
  finally { if (srv) srv.kill(); }
  console.log(fails ? `${fails} FAILED` : 'ALL TAB FLOOR CHECK PASS');
  process.exit(fails ? 1 : 0);
})();
