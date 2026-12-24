// One row a slip on a board, whatever the order of its legs (Max, 12-18, the Kalshi NBA tab's Cavaliers @ Pistons card
// with DET TT o111.5 + CLE TT o112.5 and CLE TT o112.5 + DET TT o111.5 one under the other: "Showed up twice").
// Part 1 runs server.js's own nvLegSet, nvRowPut and nvDropTwins (cut out of the file) on boards in memory: a pass's row
// of the same legs in the other order takes the older one's place; other legs, another side, an implied leg stay apart.
// Part 2 boots a real server.js (the Python scripts a stand-in, scripts/fixtures/kalshi_group_stub.py) on saved boards
// with the slip twice on the Kalshi NBA board: one row is left, the newer. A Fetch PM on the Novig slip, its Kalshi legs in
// the other order, makes no second row. No network, no real key.
// Expected final line: "ALL BOARD TWINS CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// ---- 1. the helpers, as server.js has them ----
const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const from = src.indexOf('const nvLegSet = '), to = src.indexOf('\n}\n', src.indexOf('function nvDropTwins(')) + 3;
ok(from > 0 && to > from, 'server.js has nvLegSet ... nvDropTwins');
const gone = [];
const H = new Function('NV_BOARDS', 'nvGone', src.slice(from, to) + '\nreturn { nvLegSet, nvRowPut, nvDropTwins, nvTwinOf };');
const NV_BOARDS = new Map();
const h = H(NV_BOARDS, (k, r) => gone.push(k + '|' + r.key));
const DET = 'KXNBATEAMTOTAL-26DEC18CLEDET-DET112', CLE = 'KXNBATEAMTOTAL-26DEC18CLEDET-CLE113';
const L = (id, extra) => Object.assign({ id, stat: 'tt', yes: true }, extra || {});
const row = (key, legs, at) => ({ key, legs, at, book: 'kalshi' });
{
  const B = { rows: new Map() };
  NV_BOARDS.set('kalshinbaall:0', B);
  h.nvRowPut('kalshinbaall:0', B, row(`${DET},${CLE}`, [L(DET), L(CLE)], 100));
  h.nvRowPut('kalshinbaall:0', B, row(`${CLE},${DET}`, [L(CLE), L(DET)], 200));
  ok(B.rows.size === 1 && B.rows.has(`${CLE},${DET}`), 'a pass\'s row of the same legs in the other order takes the older one\'s place');
  ok(gone.includes(`kalshinbaall:0|${DET},${CLE}`), 'the row taken off is kept as gone (a page still holding it can bet or ↻ it)');
  h.nvRowPut('kalshinbaall:0', B, row(`${CLE},${DET}`, [L(CLE), L(DET)], 300));
  ok(B.rows.size === 1 && B.rows.get(`${CLE},${DET}`).at === 300, 'the same key priced again: the one row, the new price');
  h.nvRowPut('kalshinbaall:0', B, row(`${CLE},${DET}:n`, [L(CLE), L(DET, { yes: false })], 400));
  ok(B.rows.size === 2, 'the other side of a leg is another slip');
  h.nvRowPut('kalshinbaall:0', B, row(`${DET}`, [L(DET)], 400));
  ok(B.rows.size === 3, 'a one-leg row is left alone');
  const N = { rows: new Map() };
  h.nvRowPut('nba:0', N, { key: 'a', legs: [{ id: 'u1', side: 'over' }, { id: 'u2', side: 'over' }, { id: 'u3', side: 'over', implied: true }], at: 1 });
  h.nvRowPut('nba:0', N, { key: 'b', legs: [{ id: 'u1', side: 'over' }, { id: 'u2', side: 'over' }, { id: 'u3', side: 'over' }], at: 2 });
  ok(N.rows.size === 2, 'a forced slip (a leg implied) and the plain one stay two rows');
  h.nvRowPut('nba:0', N, { key: 'c', legs: [{ id: 'u3', side: 'over' }, { id: 'u1', side: 'over' }, { id: 'u2', side: 'over' }], at: 3 });
  ok(N.rows.size === 2 && N.rows.has('c') && !N.rows.has('b') && N.rows.has('a'), 'a Novig three-leg slip in another order: one row, the newer');
  N.rows.set('d', { key: 'd', legs: [{ id: 'u2' }, { id: 'u3' }, { id: 'u1' }], at: 9 });   // (set past nvRowPut: the boot sweep's case)
  NV_BOARDS.set('nba:0', N);
  ok(h.nvDropTwins() === 1 && N.rows.has('d') && !N.rows.has('c'), 'the boot sweep keeps the newer of two rows already saved');
}

// ---- 2. a real server ----
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'board-twins-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now(), starts = now + 3 * 3600e3;
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const kRow = (key, legs, at) => ({ key, type: 'row', book: 'kalshi', kind: 'game', build: 'game', player: 'CLE @ DET', team: 'NBA', label: legs.map(x => x.text).join(' · '),
  j: 0.285, fair_x: 3.51, r: 0.4, slip_x: 3.86, ev: 0.1, qk: 0.5, wager: 125, at, starts, legs });
const kDet = { id: DET, event: 'KXNBATEAMTOTAL-26DEC18CLEDET', yes: true, stat: 'tt', line: 111.5, side: 'over', p: 0.53, fair: -113, text: 'DET TT o111.5', lk: 'tt|DET|111.5' };
const kCle = { id: CLE, event: 'KXNBATEAMTOTAL-26DEC18CLEDET', yes: true, stat: 'tt', line: 112.5, side: 'over', p: 0.53, fair: -113, text: 'CLE TT o112.5', lk: 'tt|CLE|112.5' };
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  // (named apart from the Kalshi row, so Compare doesn't join the two by name and the Fetch PM asks Kalshi for the slip itself)
  'nba:0': { started: now, finished: now, total: 1, done: 1, rows: [{ key: 'clegame', type: 'row', kind: 'game', build: 'game', player: 'Cavaliers @ Pistons', team: 'NBA',
    label: 'CLE TT o112.5 · DET TT o111.5', j: 0.285, fair_x: 3.51, r: 0.4, slip_x: 3.7, ev: 0.05, qk: 0.4, wager: 100, at: now / 1000, starts,
    legs: [{ id: U(1), stat: 'tt', line: 112.5, side: 'over', p: 0.53, fair: -113, text: 'CLE TT o112.5', lk: 'tt|CLE|112.5' },
           { id: U(2), stat: 'tt', line: 111.5, side: 'over', p: 0.53, fair: -113, text: 'DET TT o111.5', lk: 'tt|DET|111.5' }] }] },
  'kalshinbaall:0': { started: now, finished: now, total: 2, done: 2, rows: [
    kRow(`${CLE},${DET}`, [kCle, kDet], now / 1000 - 1440), kRow(`${DET},${CLE}`, [kDet, kCle], now / 1000 - 60)] } }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', STUB_BETOK: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    DATABASE_URL: '', DISCORD_WEBHOOK_URL: '' });
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function call(method, url, body) {
  const hd = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
  if (body) hd['Content-Type'] = 'application/json';
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: hd, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j, t };
}

(async () => {
  let srv = null;
  try {
    srv = boot();
    await up();
    let r = await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100');
    let rows = (r.j.rows || []).filter(x => x.player === 'CLE @ DET');
    ok(rows.length === 1 && rows[0].key === `${DET},${CLE}`, 'saved twice on the Kalshi NBA board: one row at boot, the newer: ' + JSON.stringify(rows.map(x => x.key)));
    ok(/in another order taken off/.test(srv.out), 'the log says so');
    // Fetch PM on the Novig slip (its legs CLE first): Kalshi's legs in that order, the board's own row DET first
    fs.writeFileSync(LOG + '.books', JSON.stringify({ books: { kalshi: { x: 3.9, yes: 0.256, combo: 'KXMVE-STUB-9', at: now / 1000,
      legs: [{ id: CLE, event: kCle.event, yes: true }, { id: DET, event: kDet.event, yes: true }] } } }));
    r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'clegame' });
    ok(r.s === 200, 'Fetch PM on the Novig slip answered (' + r.s + ' ' + (r.j.error || '') + ')');
    r = await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100');
    rows = (r.j.rows || []).filter(x => x.player === 'CLE @ DET');
    ok(rows.length === 1 && rows[0].key === `${DET},${CLE}` && !rows[0].adopted, 'Fetch PM made no second row: the board\'s own is the one bought: ' + JSON.stringify(rows.map(x => x.key)));
    fs.unlinkSync(LOG + '.books');
    ok(!/owner-secret|owner pem/.test(srv.out), 'the server log shows no key');
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
    if (srv) console.log('--- server log (tail) ---\n' + srv.out.split('\n').slice(-30).join('\n'));
  } finally {
    if (srv) srv.kill();
    await sleep(300);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log(fails ? `${fails} BOARD TWINS CHECK(S) FAILED` : 'ALL BOARD TWINS CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
