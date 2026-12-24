// The NFL builds of 12-7 on Compare, the combined tab (Max, 12-7: "Push to combined tab too"): a real server.js, the
// boards saved as a pass leaves them, no network, no key's value.
//  - a QB's passing TDs with the other QB's attempts (scan.STACK_VERSUS) on Novig's NFL board and Kalshi's: one line on
//    Compare with both books' prices (joined by Novig's leg ids, which the Kalshi row's legs carry as `nv`)
//  - a 1Q / 1H slip (scan_kalshi.nflq1_candidates) on Kalshi's and Polymarket's boards: one line, both prices (the
//    `q:` signature: team, day, each leg's kind, line and side)
//  - another 1Q / 1H slip on the same team with other legs stays its own line.
// Expected final line: "ALL NFL COMPARE CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nfl-compare-'));
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 10 * 3600e3, at = now / 1000 - 60;
const U = i => `01a23405-dad3-7032-9970-c0c98575760${i}`;   // Novig's ids are UUIDs
const vLegs = [{ stat: 'ptd', line: 1.5, side: 'over', yes: true, p: 0.65, text: 'Darnold 2+ passing TDs' },
               { stat: 'att', line: 36.5, side: 'over', yes: true, p: 0.49, text: 'Prescott 37+ pass attempts' }];
const base = { type: 'row', player: 'Sam Darnold', team: 'SEA', kind: 'stack', r: 0.164, j: 0.3428, fair: 192, starts, at,
               label: 'Darnold 2+ passing TDs · Prescott 37+ pass attempts' };
const novig = Object.assign({}, base, { key: `${U(1)},${U(2)}`, book: 'novig', slip_x: 3.1, ev: 0.3428 * 3.1 - 1,
  legs: vLegs.map((L, i) => Object.assign({}, L, { id: U(i + 1) })) });
const kal = Object.assign({}, base, { key: 'KXNFLPASSTDS-X-SEA2,KXNFLPASSATT-X-DAL37', book: 'kalshi', slip_x: 3.3, ev: 0.3428 * 3.3 - 1,
  combo: 'KXMVE-VS', legs: vLegs.map((L, i) => Object.assign({}, L, { id: ['KXNFLPASSTDS-X-SEA2', 'KXNFLPASSATT-X-DAL37'][i], nv: U(i + 1) })) });
const q = (book, key, legs, x, label) => ({ type: 'row', book, key, player: 'SEA vs DAL', team: 'SEA', kind: 'game', shape: 'nfl:q1win+ftd',
  r: 0.798, j: 0.4272, fair: 134, starts, at, slip_x: x, ev: 0.4272 * x - 1, label, legs });
const qLegs = ids => [{ id: ids[0], stat: 'q1win', line: 0, side: 'over', yes: true, p: 0.48, text: 'SEA wins 1Q' },
                      { id: ids[1], stat: 'ftd', line: 0, side: 'over', yes: true, p: 0.6, text: 'SEA scores first TD' }];
const qk = q('kalshi', 'KXNFL1Q-26DEC07DALSEA-SEA,KXNFLFIRSTTDTEAM-26DEC07DALSEA-SEA', qLegs(['KXNFL1Q-26DEC07DALSEA-SEA', 'KXNFLFIRSTTDTEAM-26DEC07DALSEA-SEA']), 2.6, 'SEA wins 1Q · SEA scores first TD');
const qp = q('polymarket', 'q1-sea,ftd-sea', qLegs(['q1-sea', 'ftd-sea']), 2.75, 'SEA wins 1Q · SEA scores first TD');
const q2 = Object.assign(q('polymarket', 'q2-sea,h1-sea', [{ id: 'q2-sea', stat: 'q2win', line: 0, side: 'over', yes: true, p: 0.55, text: 'SEA wins 2Q' },
  { id: 'h1-sea', stat: 'h1win', line: 0, side: 'over', yes: true, p: 0.62, text: 'SEA wins 1H' }], 2.4, 'SEA wins 2Q · SEA wins 1H'), { shape: 'nfl:q2win+h1win', r: 0.794 });
const board = rows => ({ started: now, finished: now, total: rows.length, done: rows.length, rows });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  'nfl:0': board([novig]), 'kalshinfl:0': board([kal]), 'kalshinflq1:0': board([qk]), 'kalshipolynflq1:0': board([qp, q2]) }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: 'POLYKEY-1', POLYMARKET_SECRET_KEY: 'poly secret', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0',
    KALSHI_LIVE: '0', POLY_LIVE: '0' });
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    const r = await fetch(`http://127.0.0.1:${PORT}/api/nba/best?sport=nfl`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER }, cache: 'no-store' });
    const j = await r.json(), rows = j.rows || [];
    for (const c of rows) console.log('  ' + c.label + '  ' + Object.entries(c.books || {}).filter(([, e]) => e && e.x > 1).map(([b, e]) => `${b} ${e.x}`).join(', '));
    const vs = rows.filter(c => c.label === base.label);
    ok(vs.length === 1, `QB TDs vs the other QB's attempts: one line on Compare (${vs.length})`);
    const v = vs[0] || { books: {} };
    ok(v.books.novig && v.books.novig.x === 3.1 && v.books.kalshi && v.books.kalshi.x === 3.3, 'with Novig\'s and Kalshi\'s prices');
    const qs = rows.filter(c => /SEA wins 1Q/.test(c.label));
    ok(qs.length === 1 && qs[0].books.kalshi && qs[0].books.kalshi.x === 2.6 && qs[0].books.polymarket && qs[0].books.polymarket.x === 2.75,
      `SEA wins 1Q + SEA first TD: one line, Kalshi's and Polymarket's prices (${qs.length})`);
    const o = rows.filter(c => c.label === 'SEA wins 2Q · SEA wins 1H');
    ok(o.length === 1 && o[0].books.polymarket && o[0].books.polymarket.x === 2.4 && !(o[0].books.kalshi && o[0].books.kalshi.x > 1),
      'SEA wins 2Q + SEA wins 1H: its own line, Polymarket\'s alone (Kalshi has no 2Q)');
    ok(rows.length === 3, `three lines in all (${rows.length})`);
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
    if (srv) console.log(srv.out.slice(-2000));
  } finally {
    if (srv) srv.kill();
  }
  console.log('\n' + (fails ? `${fails} NFL COMPARE CHECK(S) FAILED` : 'ALL NFL COMPARE CHECKS PASS'));
  process.exit(fails ? 1 : 0);
})();
