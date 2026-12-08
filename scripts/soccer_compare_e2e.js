// Soccer on Compare (Max, 12-8: "lets add Soccer to main tab. all books that have it"): a real server.js, the boards
// saved as a pass leaves them, no network, no key's value.
//  - Compare's soccer is Novig's Soccer board and Kalshi Soccer; Polymarket (Max, 12-8: "no poly right now") and
//    ProphetX (no corners market) are not columns.
//  - one corner slip on both boards (the Kalshi row's legs carry Novig's ids as `nv`) is one line with both prices.
//  - a slip only Kalshi priced (its match not found on Novig: no `nv`) is its own line, Kalshi's price alone.
//  - the fair value is the boards' own (NV_BEST_OWN_FAIR): the Kalshi row was priced later with other leg values, and
//    the line still shows the Novig row's legs and joint, not those moved to the newer read (legFair is not used).
//  - the soccer boards' own tabs answer as before.
// Expected final line: "ALL SOCCER COMPARE CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soccer-compare-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 20 * 3600e3, at = now / 1000 - 600;
const U = i => `01a23405-dad3-7032-9970-c0c98575761${i}`;   // Novig's ids are UUIDs
// scan.soccer_candidates' shape: favourite to win + his corners Under + the underdog's corners Over
const sLegs = [{ stat: 'ml', side: 'over', line: 0, p: 0.62, text: 'Arsenal win' },
               { stat: 'crn', side: 'under', line: 6.5, p: 0.55, text: 'Arsenal U6.5 corners' },
               { stat: 'crn', side: 'over', line: 2.5, p: 0.58, text: 'Fulham O2.5 corners' }];
const label = sLegs.map(L => L.text).join(' · ');
const nv = Object.assign({ type: 'row', book: 'novig', key: [1, 2, 3].map(U).join(','), player: 'Arsenal v Fulham', id: 'ev1', team: 'EPL', tier: 5,
  starts, at, label, j: 0.2412, fair: 315, slip_x: 4.6, ev: 0.2412 * 4.6 - 1, pair_rs: [-0.2, 0.1, -0.1], rough: false,
  legs: sLegs.map((L, i) => Object.assign({}, L, { id: U(i + 1), fair: 0, sharp: true })) });
// Kalshi's row of the same slip, priced 5 minutes later with each leg read a little apart (Pinnacle moved)
const kids = ['KXEPLGAME-26DEC12ARSFUL-ARS', 'KXEPLTCORNERS-26DEC12ARSFUL-ARS7', 'KXEPLTCORNERS-26DEC12ARSFUL-FUL3'];
const kal = Object.assign({ type: 'row', book: 'kalshi', key: kids.map((k, i) => `${k}:${i === 1 ? 'no' : 'yes'}`).join(','), player: 'Arsenal v Fulham', id: 'ARSFUL',
  team: 'EPL', tier: 5, starts, at: at + 300, label, j: 0.2650, fair: 277, slip_x: 4.9, ev: 0.2650 * 4.9 - 1, combo: 'KXMVE-SOC1', kind: 'fav', rough: false,
  legs: sLegs.map((L, i) => Object.assign({}, L, { p: [0.66, 0.57, 0.6][i], id: kids[i], yes: i !== 1, nv: U(i + 1), src: 'pinnacle', sharp: true })) });
// a match Kalshi priced and Novig's board did not find (its legs carry no Novig id)
const kids2 = ['KXLALIGAGAME-26DEC13RMABET-RMA', 'KXLALIGATCORNERS-26DEC13RMABET-RMA7', 'KXLALIGATCORNERS-26DEC13RMABET-BET3'];
const kal2 = Object.assign({ type: 'row', book: 'kalshi', key: kids2.map((k, i) => `${k}:${i === 1 ? 'no' : 'yes'}`).join(','), player: 'Real Madrid v Real Betis',
  id: 'RMABET', team: 'La Liga', tier: 5, starts, at, j: 0.25, fair: 300, slip_x: 4.4, ev: 0.25 * 4.4 - 1, combo: 'KXMVE-SOC2', kind: 'fav', rough: false,
  label: 'Real Madrid win · Real Madrid U6.5 corners · Real Betis O2.5 corners',
  legs: [{ stat: 'ml', side: 'over', line: 0, p: 0.68, text: 'Real Madrid win', id: kids2[0], yes: true, nv: null, sharp: true },
         { stat: 'crn', side: 'under', line: 6.5, p: 0.52, text: 'Real Madrid U6.5 corners', id: kids2[1], yes: false, nv: null, sharp: true },
         { stat: 'crn', side: 'over', line: 2.5, p: 0.6, text: 'Real Betis O2.5 corners', id: kids2[2], yes: true, nv: null, sharp: true }] });
const board = rows => ({ started: now, finished: now, total: rows.length, done: rows.length, rows });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'soccer:0': board([nv]), 'kalshisoccer:0': board([kal, kal2]) }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0',
    KALSHI_LIVE: '0', POLY_LIVE: '0' });
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
const H = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    const j = await (await fetch(`http://127.0.0.1:${PORT}/api/nba/best?sport=soccer`, { headers: H, cache: 'no-store' })).json(), rows = j.rows || [];
    for (const c of rows) console.log('  ' + c.player + ': ' + c.label + '  ' + Object.entries(c.books || {}).filter(([, e]) => e && e.x > 1).map(([b, e]) => `${b} ${e.x}`).join(', '));
    ok(j.sport === 'soccer', `the soccer tab is answered as soccer (${j.sport})`);
    ok(JSON.stringify(j.books) === JSON.stringify(['novig', 'kalshi']), `its columns are Novig and Kalshi (${JSON.stringify(j.books)})`);
    ok(JSON.stringify((j.status || []).map(s => s.book)) === JSON.stringify(['novig', 'kalshi']), 'and its header the same two books');
    const a = rows.filter(c => c.label === label);
    ok(a.length === 1, `Arsenal's slip on both boards: one line (${a.length})`);
    const c = a[0] || { books: {}, legs: [] };
    ok(c.books.novig && c.books.novig.x === 4.6 && c.books.kalshi && c.books.kalshi.x === 4.9, 'with Novig\'s 4.6x and Kalshi\'s 4.9x');
    ok(c.board === 'soccer' && Math.abs(c.j - nv.j) < 1e-9 && c.fair === nv.fair && !c.legfair, `its fair value is the Novig board's own, not moved to Kalshi's newer read (j ${c.j}, ${c.fair})`);
    ok(c.legs.map(L => L.p).join() === sLegs.map(L => L.p).join(), `each leg as the Novig board priced it (${c.legs.map(L => L.p).join(', ')})`);
    const b = rows.filter(x => x.player === 'Real Madrid v Real Betis');
    ok(b.length === 1 && b[0].books.kalshi && b[0].books.kalshi.x === 4.4 && !(b[0].books.novig && b[0].books.novig.x > 1) && Math.abs(b[0].j - 0.25) < 1e-9,
      'a match only Kalshi priced: its own line, Kalshi\'s price and fair value alone');
    ok(rows.length === 2, `two lines in all (${rows.length})`);
    // the soccer tabs themselves, as before: each its own row at its own fair value
    const k = await (await fetch(`http://127.0.0.1:${PORT}/api/nba/novig-scan?league=kalshisoccer`, { headers: H, cache: 'no-store' })).json();
    const kr = (k.rows || []).find(x => x.key === kal.key);
    ok(kr && Math.abs(kr.j - kal.j) < 1e-9 && kr.legs.map(L => L.p).join() === '0.66,0.57,0.6', 'the Kalshi Soccer tab: its row at its own fair value, as before');
    const n = await (await fetch(`http://127.0.0.1:${PORT}/api/nba/novig-scan?league=soccer`, { headers: H, cache: 'no-store' })).json();
    const nr = (n.rows || []).find(x => x.key === nv.key);
    ok(nr && Math.abs(nr.j - nv.j) < 1e-9, 'the Novig Soccer tab: the same');
    // Clear all on Compare's soccer empties the two soccer boards only
    const cl = await (await fetch(`http://127.0.0.1:${PORT}/api/nba/clear-rows`, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, H), body: JSON.stringify({ sport: 'soccer' }) })).json();
    ok(cl.cleared === 3, `Clear all on Compare's soccer: the three soccer rows (${cl.cleared})`);
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
    if (srv) console.log(srv.out.slice(-2000));
  } finally {
    if (srv) srv.kill();
  }
  console.log('\n' + (fails ? `${fails} SOCCER COMPARE CHECK(S) FAILED` : 'ALL SOCCER COMPARE CHECKS PASS'));
  process.exit(fails ? 1 : 0);
})();
