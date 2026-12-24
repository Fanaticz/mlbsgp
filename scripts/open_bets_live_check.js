#!/usr/bin/env node
// My bets at the same leg reads the boards show (Max, 12-14: "I'm getting a lot of bad Down EV movement"). The review
// (scan.py --review) read each Novig leg off Novig's catalog, the top of its book, where the boards price it off each
// side walked to $1,000 and the minute's refresh blends the exchanges. server.js nvOpenLegsLive puts the boards' newest
// read on each leg the review priced and moves the joint with it (legFair.moveJoint).
// A real server.js, the stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py, STUB_REVIEW: the review
// gives each row back as sent), the refresh every second. No network, no real key.
//   1. a Novig "I bet" note on a board's slip: the leg the refresh moved is at the refresh's read, the joint moved with it
//      at the slip's r, the leg marked live; the leg it did not move is the review's; the fair value when bet (p0r) is there.
//   2. LEG_REFRESH=0: the review's numbers alone, as before.
//   3. college (Max, 12-17, My bets' college bets at +0.0 since they were bet: "Why can't these be matched"): a Novig CBB
//      note is reviewed now (it was never sent to the review), its moved leg at the refresh's read; a ProphetX CBB note
//      (no review: its own book's script) is priced at the boards' newest read of its legs (nvLegFresh), the joint moved.
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const F = require('../legFair.js');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const prob = o => (o > 0 ? 100 / (o + 100) : -o / (-o + 100));
const now = Date.now(), starts = now + 20 * 3600e3;
const K = (k, st = starts) => k + '|' + require(require('path').join(__dirname, '..', 'legFair.js')).gameDay(st);   // a prop's key has its game's day (12-22)
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const np = [prob(144), prob(-103)], nj = F.joint(0.87, np[0], np[1]);
const nov = { key: `${U(1)},${U(2)}`, type: 'row', player: 'Isaiah Likely', team: 'NYG', label: 'U4.5 REC · U50.5 YDS',
  r: 0.87, j: nj, fair: 172, fair_x: 1 / nj, slip_x: 2.99, ev: nj * 2.99 - 1, qk: 120, wager: 301, at: now / 1000 - 600, starts,
  legs: [{ id: U(1), stat: 'rec', line: 4.5, side: 'under', p: np[0], fair: 144, text: 'U4.5 REC' },
         { id: U(2), stat: 'yds', line: 50.5, side: 'under', p: np[1], fair: -103, text: 'U50.5 YDS' }] };
// a college game's two team totals Under (Novig's outcome ids; ProphetX's row carries them as L.nv)
const cp = [0.52, 0.50], cj = F.joint(0.35, cp[0], cp[1]);
const cbbLegs = nv => [{ id: nv ? 'px-1' : U(3), nv: nv ? U(3) : undefined, stat: 'tt', line: 78.5, side: 'under', p: cp[0], text: 'LIB TT u78.5' },
                       { id: nv ? 'px-2' : U(4), nv: nv ? U(4) : undefined, stat: 'tt', line: 58.5, side: 'under', p: cp[1], text: 'COPP TT u58.5' }];
const cbbRow = nv => ({ key: nv ? 'px-1,px-2' : `${U(3)},${U(4)}`, type: 'row', player: 'COPP @ LIB', team: '', label: 'LIB TT u78.5 · COPP TT u58.5',
  r: 0.35, j: cj, fair_x: 1 / cj, slip_x: 2.77, ev: cj * 2.77 - 1, qk: 50, wager: 125, at: now / 1000 - 900, starts, legs: cbbLegs(nv) });
const MOVE = { [K('nfl|isaiah likely|rec|4.5')]: { over: 0.69, under: 0.30 }, ['cbb|o|' + U(3)]: { x: 0.60 } };
const ncbb = cbbRow(false), pcbb = cbbRow(true);
const cnote = { id: 'cbb123def', stake: 100, x: 2.77, fair: 150, board: 'cbb', key: ncbb.key, player: ncbb.player, label: ncbb.label, starts, at: now - 900e3, row: ncbb };
const pnote = { id: 'pxc123def', stake: 100, x: 2.77, fair: 150, board: 'pxcbb', key: pcbb.key, player: pcbb.player, label: pcbb.label, starts, at: now - 900e3, row: pcbb };
const note = { id: 'abc123def', stake: 100, x: 2.99, fair: 172, board: 'nfl', key: nov.key, player: 'Isaiah Likely', team: 'NYG', label: nov.label,
  starts, at: now - 600e3, row: nov };

function boot(dir, extra) {
  fs.chmodSync(STUB, 0o755);
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'nfl:0': { started: now, finished: now, total: 1, done: 1, rows: [nov] },
    'cbb:0': { started: now, finished: now, total: 1, done: 1, rows: [ncbb] }, 'pxcbb:0': { started: now, finished: now, total: 1, done: 1, rows: [pcbb] } }));
  fs.writeFileSync(path.join(dir, 'moves.json'), JSON.stringify(MOVE));
  const port = 20000 + Math.floor(Math.random() * 12000);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'),
    STUB_SECS: '1', STUB_LEGFV: path.join(dir, 'moves.json'), STUB_LEGSECS: '0.5', STUB_REVIEW: '1', LEG_REFRESH_S: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: '', KALSHI_PRIVATE_KEY: '', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', PIKKIT_SYNC_MIN: '' }, extra || {});
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.port = port; p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(p) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${p.port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function bets(p, which) {
  const r = await fetch(`http://127.0.0.1:${p.port}/api/nba/open-bets`, { method: 'POST', headers: { 'X-Scan-Key': SCAN, 'Content-Type': 'application/json' }, body: JSON.stringify({ bets: [note, cnote, pnote] }) });
  const j = await r.json().catch(() => ({}));
  return (j.bets || []).find(b => b.id === 'n:' + (which || note).id) || null;
}
async function until(f, secs) { const end = Date.now() + secs * 1000; while (Date.now() < end) { try { const v = await f(); if (v) return v; } catch (_) {} await sleep(400); } return null; }

(async () => {
  const servers = [], dirs = [];
  try {
    // 1. the refresh's read on the leg it moved
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bets-live-')); dirs.push(dir);
    const s = boot(dir); servers.push(s);
    await up(s);
    // (the page's same question inside a minute gets the same answer: asked once the refresh has run)
    const ran = await until(() => fs.existsSync(path.join(dir, 'leg_fv.json')) && JSON.parse(fs.readFileSync(path.join(dir, 'leg_fv.json'), 'utf8')).legs[K('nfl|isaiah likely|rec|4.5')], 20);
    ok(!!ran, 'the minute\'s refresh ran and moved the leg');
    await sleep(1500);
    let last = null;
    const b = await until(async () => { await sleep(1200); const x = last = await bets(s); return x && x.fresh && x.legs[0].p === 0.30 && x; }, 20);
    if (!b) console.log(JSON.stringify(last), s.out.slice(-1500));
    ok(!!b, 'the bet\'s U4.5 REC is at the refresh\'s read (0.30), not the review\'s (' + np[0].toFixed(3) + ')');
    if (b) {
      const want = F.moveJoint(nov, np, [0.30, np[1]]);
      ok(Math.abs(b.p - want) < 1e-6, `its fair value moved with the leg at the slip's r: ${b.p.toFixed(4)} (want ${want.toFixed(4)}, the review had ${nj.toFixed(4)})`);
      ok(b.legs[0].live === true && b.legs[0].read === true, 'the leg says it is the live read');
      ok(Math.abs(b.legs[1].p - np[1]) < 1e-9 && !b.legs[1].live, 'the leg the refresh did not move is the review\'s');
    }
    // 3. college: the Novig CBB note reviewed, the ProphetX one at the boards' newest reads
    const cwant = F.moveJoint(ncbb, cp, [0.60, cp[1]]);
    let cl = null, pl = null;
    const c = await until(async () => { const x = cl = await bets(s, cnote); return x && x.fresh && Math.abs(x.legs[0].p - 0.60) < 1e-9 && x; }, 20);
    if (!c) console.log(JSON.stringify(cl));
    ok(!!c && Math.abs(c.p - cwant) < 1e-6, `Novig CBB: reviewed (fresh), LIB TT u78.5 at the refresh's 0.60, fair ${c ? c.p.toFixed(4) : '?'} (want ${cwant.toFixed(4)}, bet at ${cj.toFixed(4)})`);
    const px = await until(async () => { const x = pl = await bets(s, pnote); return x && Math.abs(x.legs[0].p - 0.60) < 1e-9 && x; }, 20);
    if (!px) console.log(JSON.stringify(pl));
    ok(!!px && Math.abs(px.p - cwant) < 2e-3 && !px.fresh, `ProphetX CBB: at the boards' newest read of its leg, fair ${px ? px.p.toFixed(4) : '?'} (want ${cwant.toFixed(4)}, to the fair odds' rounding)`);
    ok(!!px && /newest read of one leg/.test(px.why || ''), 'ProphetX CBB: the bet says where its fair value came from: ' + (px && px.why));
    ok(!!px && Math.abs(px.legs[1].p - cp[1]) < 1e-9, 'ProphetX CBB: the leg with no newer read keeps its own');
    // 2. LEG_REFRESH=0: the review's alone
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bets-live-')); dirs.push(dir2);
    const s2 = boot(dir2, { LEG_REFRESH: '0' }); servers.push(s2);
    await up(s2);
    const b2 = await until(async () => { const x = await bets(s2); return x && x.fresh && x; }, 20);
    ok(b2 && Math.abs(b2.p - nj) < 1e-9 && Math.abs(b2.legs[0].p - np[0]) < 1e-9 && !b2.legs[0].live, 'LEG_REFRESH=0: the review\'s fair value and legs, as before');
  } catch (e) {
    fails++; console.log('FAIL ' + e.stack);
  } finally {
    for (const p of servers) p.kill();
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log(fails ? `FAIL (${fails})` : 'PASS');
  process.exit(fails ? 1 : 0);
})();
