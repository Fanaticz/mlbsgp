// End to end: one fair value a leg on Compare and the boards (legFair.js; Max, 12-5: "I'm confused. We should be
// pretty tight on how we are calcing FV of individual legs"). A real server.js, a stand-in for every Python script
// (scripts/fixtures/kalshi_group_stub.py), two NFL boards saved in a temporary state directory: Max's screenshot.
// Isaiah Likely's U4.5 receptions · U49.5 yards on Kalshi, priced 15 minutes ago with receptions at -107, and
// U4.5 receptions · U50.5 yards on Novig, priced 10 minutes ago with receptions at +144 (the books had moved). No
// network, no real key.
// The Kalshi slip must come back at +144 on its receptions leg, its EV with it, nothing held (Max, 12-5: "Why can't
// we just update it if the FV changes?"); its Bet sent at that leg; the Novig slip as it was; the board files untouched.
// Expected final line: "ALL LEG FAIR E2E CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const F = require('../legFair.js');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leg-fair-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const prob = o => (o > 0 ? 100 / (o + 100) : -o / (-o + 100));
const now = Date.now(), starts = now + 20 * 3600e3;
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const kp = [prob(-107), prob(-126)], np = [prob(144), prob(-103)];
const kj = F.joint(0.87, kp[0], kp[1]), nj = F.joint(0.87, np[0], np[1]);
const kal = { key: 'KXMVE-LIKELY', type: 'row', book: 'kalshi', player: 'Isaiah Likely', team: 'NYG', label: 'under 5 receptions · under 50 receiving yards',
  r: 0.87, j: kj, fair: 121, fair_x: 1 / kj, slip_x: 2.68, ev: kj * 2.68 - 1, qk: 319, wager: 797.5, at: now / 1000 - 900, starts, combo: 'KXMVENFLSINGLEGAME-LIKELY',
  legs: [{ id: 'KXNFLREC-26DEC06NYGIND-NYGILIKELY80-5', event: 'E1', stat: 'rec', line: 4.5, side: 'under', yes: false, p: kp[0], no: kp[0], fair: -107, text: 'under 5 receptions' },
         { id: 'KXNFLRECYDS-26DEC06NYGIND-NYGILIKELY80-50', event: 'E1', stat: 'yds', line: 49.5, side: 'under', yes: false, p: kp[1], no: kp[1], fair: -126, text: 'under 50 receiving yards' }] };
const nov = { key: `${U(1)},${U(2)}`, type: 'row', player: 'Isaiah Likely', team: 'NYG', label: 'U4.5 REC · U50.5 YDS',
  r: 0.87, j: nj, fair: 172, fair_x: 1 / nj, slip_x: 2.99, ev: nj * 2.99 - 1, qk: 120, wager: 301, at: now / 1000 - 600, starts,
  legs: [{ id: U(1), stat: 'rec', line: 4.5, side: 'under', p: np[0], fair: 144, text: 'U4.5 REC' },
         { id: U(2), stat: 'yds', line: 50.5, side: 'under', p: np[1], fair: -103, text: 'U50.5 YDS' }] };
// Compare's 3 hours (Max, 12-6: "Old bets are hanging out"): the same kind of slip for two other players, one priced
// 8 hours ago and one 40 minutes ago. The first must not be listed (and is counted), the second must (the limit an hour since 12-10).
const aged = (who, h, n) => Object.assign({}, nov, { key: 'nv-' + who, player: who, at: now / 1000 - h * 3600,
  legs: nov.legs.map((L, i) => Object.assign({}, L, { id: U(n + i) })) });
const saved = JSON.stringify({
  'nfl:0': { started: now, finished: now, total: 1, done: 1, rows: [nov, aged('Old Eight', 8, 3), aged('Old Two', 2 / 3, 5)] },
  'kalshinfl:0': { started: now, finished: now, total: 1, done: 1, rows: [kal] } });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), saved);

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', STUB_BETOK: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '' });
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

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    let r = await call('GET', '/api/nba/best?sport=nfl');
    ok(r.s === 200, 'Compare NFL answered (' + r.s + ')');
    const rows = (r.j.rows || []).filter(x => x.player === 'Isaiah Likely');
    ok(!(r.j.rows || []).some(x => x.player === 'Old Eight') && r.j.old === 1 && r.j.oldH === 1, `a slip priced 8 hours ago is not on Compare, and is counted (old ${r.j.old}, over ${r.j.oldH} h)`);
    ok((r.j.rows || []).some(x => x.player === 'Old Two'), 'a slip priced 40 minutes ago still is');
    const k = rows.find(x => x.books && x.books.kalshi), n = rows.find(x => x.board === 'nfl');
    ok(rows.length === 2 && k && n, 'two lines for Likely: the Kalshi slip and the Novig slip');
    const rec = k && k.legs.find(L => L.stat === 'rec');
    ok(rec && Math.abs(rec.p - np[0]) < 1e-12 && rec.fair === 144, `the Kalshi slip's U4.5 REC is the newer read, +144 (${rec && rec.fair})`);
    const want = F.joint(0.87, np[0], kp[1]);
    ok(k && Math.abs(k.j - want) < 2e-4, `its joint moved at r 0.87: ${k && k.j.toFixed(4)} (was ${kj.toFixed(4)})`);
    const ev = k ? (1 / k.fair_x) * 2.68 - 1 : null;
    ok(ev !== null && ev < 0.05, `its EV at Kalshi's 2.68x: ${ev && (100 * ev).toFixed(1)}% (was ${(100 * (kj * 2.68 - 1)).toFixed(1)}%)`);
    ok(k && !('legMoved' in k) && k.legfair && k.legfair.moved.length === 1, 'not held: just the new numbers');
    ok(n && n.j === nj && !n.legfair, 'the Novig slip (the newer read) is as it was');

    r = await call('GET', '/api/nba/novig-scan?league=kalshinflall&min=-100');
    const kb = (r.j.rows || []).find(x => x.key === kal.key);
    ok(kb && Math.abs(kb.j - want) < 2e-4, 'the Kalshi NFL tab shows the same fair value');
    ok(kb && kb.ev < 0.05, `and its own EV with it: ${kb && (100 * kb.ev).toFixed(1)}%`);

    fs.writeFileSync(LOG, '');
    r = await call('POST', '/api/nba/kalshi-bet', { league: 'kalshinfl', wide: false, key: kal.key, stake: 50, x: 2.68 });
    ok(r.s !== 409 || !/moved/.test(r.j.error || ''), 'Kalshi\'s Bet is not held for the move (' + r.s + ' ' + (r.j.error || '') + ')');
    const sent = (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).find(x => (x.args || []).includes('--bet'));
    ok(sent && Math.abs(sent.ps[0] - np[0]) < 1e-12 && Math.abs(sent.j - want) < 2e-4 && !sent.legfair,
      'the bet process gets the slip at the newer read: ' + JSON.stringify(sent && { ps: sent.ps, j: sent.j }));

    await sleep(6000);   // a save, if any, has landed
    const disk = JSON.parse(fs.readFileSync(path.join(dir, 'novig_scan_boards.json'), 'utf8'));
    const dk = (disk['kalshinfl:0'].rows || []).find(x => x.key === kal.key);
    ok(dk && dk.j === kj && dk.legs[0].p === kp[0] && !dk.legMoved, 'the stored row is not changed: the repricing is on what is served');
  } catch (e) {
    fails++; console.log('FAIL ' + e.stack);
    if (srv) console.log(srv.out.slice(-3000));
  } finally {
    if (srv) srv.kill();
    await sleep(300);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) {}
  }
  console.log(fails ? `\n${fails} LEG FAIR E2E CHECK(S) FAILED` : '\nALL LEG FAIR E2E CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
