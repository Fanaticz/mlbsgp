// The depth study's record (12-19): each leg's fair with its counted books at the top, $250, $500 and $1,000, kept in
// Postgres (scanDb's depth_study) by the minute's full leg refresh (server.js nvDepthStudy). A real server.js with a
// stand-in for leg_refresh.py written here (it writes ctl.json's leg_fv.json; every other script exits at once), one
// NFL board in a temporary state directory. No network, no real key.
//   DEPTH_PG=postgres://... adds the database part (it makes a database of its own there, and drops it). Without it
//   only part 1 runs: with no database nothing is kept and nothing breaks.
//   1. No database: the refresh's "study" is read and nothing is said or kept; no fair on the board moves.
//   2. A leg's row is kept once: its four fairs, the fair the app used, its sport and start.
//   3. The same numbers again: no new row. A number moved, inside the step: no new row. A leg with no study, and one
//      starting more than a day off: never. A new server keeps the leg as it is now (the last row kept is in memory).
//   4. scanDb.depthStudyPrune takes out rows older than DEPTH_STUDY_DAYS.
// Expected final line: "ALL DEPTH STUDY CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 30 * 60e3;   // (inside the hour: the short step)
const K = (k, st = starts) => k + '|' + require(require('path').join(__dirname, '..', 'legFair.js')).gameDay(st);   // a prop's key has its game's day (12-22)
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const leg = (id, stat, line, side, p, text) => ({ id, stat, line, side, p, fair: 0, text });
const row = (key, player, st) => ({ key, type: 'row', player, team: 'BAL', game: 'BAL @ PIT', label: 'x', r: 0.8, j: 0.4, fair: 150, slip_x: 2.9, ev: 0.12, qk: 100, wager: 250,
  at: now / 1000 - 60, starts: st, legs: [leg(key.split(',')[0], 'rec', 4.5, 'over', 0.45, '5+ REC'), leg(key.split(',')[1], 'yds', 50.5, 'over', 0.5, '51+ YDS')] });
const rows = [row(`${U(1)},${U(2)}`, 'Isaiah Likely', starts), row(`${U(3)},${U(4)}`, 'Far Away', now + 30 * 3600e3)];
const REC = K('nfl|isaiah likely|rec|4.5'), YDS = K('nfl|isaiah likely|yds|50.5'), FAR = K('nfl|far away|rec|4.5', now + 30 * 3600e3), FARY = K('nfl|far away|yds|50.5', now + 30 * 3600e3);
const fv = study => ({ legs: { [REC]: { over: 0.4404, under: 0.5596 }, [YDS]: { over: 0.5, under: 0.5 }, [FAR]: { over: 0.4, under: 0.6 }, [FARY]: { over: 0.5, under: 0.5 } },
  src: { [REC]: 'novig', [YDS]: 'novig', [FAR]: 'novig', [FARY]: 'novig' }, books: {}, study });
const S1 = { [REC]: [0.4592, 0.4547, 0.4478, 0.4404, 0.4581], [FAR]: [0.41, 0.405, 0.402, 0.4, 0.409] };
const done = { type: 'done', legs: 4, priced: 4, kept: 0, props: 4, lines: 0, left: 0, started: 0, seconds: 0.01, timed_out: false, errors: [], top: 0, novig_unread: [] };
const STUB = `#!/usr/bin/env python3
import json, os, sys, time
if not any(a.endswith("leg_refresh.py") for a in sys.argv[1:]):
    sys.exit(0)
t0 = time.time()
d = os.environ["NBA_DATA_DIR"]
c = json.load(open(os.path.join(d, "ctl.json")))
tmp = os.path.join(d, "leg_fv.json.stub.tmp")
json.dump(dict(c["fv"], at=t0, read={k: t0 for k in c["fv"]["legs"]}), open(tmp, "w"))
os.replace(tmp, os.path.join(d, "leg_fv.json"))
print(json.dumps(c["done"]))
`;

async function boot(db) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'depth-study-'));
  const stub = path.join(dir, 'py_stub.py');
  fs.writeFileSync(stub, STUB); fs.chmodSync(stub, 0o755);
  const ctl = o => { const t = path.join(dir, 'ctl.tmp'); fs.writeFileSync(t, JSON.stringify(o)); fs.renameSync(t, path.join(dir, 'ctl.json')); };
  ctl({ fv: fv(S1), done });
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'nfl:0': { started: now, finished: now, total: 2, done: 2, rows } }));
  const port = 20000 + Math.floor(Math.random() * 12000);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: stub,
    LEG_REFRESH_S: '1', LEG_FAST: '0', BOOK_PRICES: '0', PUSH: '0', DEPTH_STUDY_STEP_S: '60', FV_TREND: '0',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', PROPHETX_ACCESS_KEY: '', PROPHETX_SECRET_KEY: '', NOVIG_READ_KEY_ID: '', NOVIG_READ_KEY: '',
    DATABASE_URL: db || '', DISCORD_WEBHOOK_URL: '' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.out = ''; srv.port = port;
  srv.stdout.on('data', c => { srv.out += c; }); srv.stderr.on('data', c => { srv.out += c; });
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/`); break; } catch (_) { await sleep(200); } }
  const get = async url => { const r = await fetch(`http://127.0.0.1:${port}${url}`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  return { srv, dir, ctl, get, stop: async () => { srv.kill(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } };
}
const nr = (a, b) => Math.abs(Number(a) - b) < 1e-4;
const until = async (f, secs) => { for (let i = 0; i < secs * 5; i++) { if (await f()) return true; await sleep(200); } return false; };

(async () => {
  // 1. no database
  let A = await boot('');
  try {
    const live = async () => { const r = await A.get('/api/nba/live-fv?sport=nfl'); return r.j && (r.j.legs || []).find(l => l.key === REC && l.side === 'over'); };
    ok(await until(async () => { const l = await live(); return l && Math.abs((l.fair != null ? l.fair : l.p) - 0.4404) < 1e-6; }, 20), 'no database: the refresh is read, the leg at its own fair (0.4404), not a study number');
    ok(!/\[depth-study\]/.test(A.srv.out), '... and nothing is said or kept');
  } finally { await A.stop(); }

  if (!process.env.DEPTH_PG) { console.log('skip the database part (no DEPTH_PG)'); return end(); }
  const { Pool } = require('pg');
  const admin = new Pool({ connectionString: process.env.DEPTH_PG });
  const name = 'depth_study_check_' + process.pid;
  await admin.query(`CREATE DATABASE ${name}`);
  const u = new URL(process.env.DEPTH_PG); u.pathname = '/' + name;
  const db = new Pool({ connectionString: u.toString() }); db.on('error', () => {});   // (a dropped idle connection at the end is not a failure)
  const count = async k => { try { return (await db.query('SELECT count(*)::int AS n FROM depth_study WHERE key = $1', [k.replace(/\|\d{4}-\d\d-\d\d$/, '')])).rows[0].n; } catch (_) { return -1; } };
  A = await boot(u.toString());
  try {
    // 2. one row
    ok(await until(async () => (await count(REC)) === 1, 30), 'a leg with a study is kept once');
    const r = (await db.query('SELECT * FROM depth_study WHERE key = $1', [REC.replace(/\|\d{4}-\d\d-\d\d$/, '')])).rows[0] || {};
    ok(nr(r.f0, 0.4592) && nr(r.f250, 0.4547) && nr(r.f500, 0.4478) && nr(r.f1000, 0.4404) && nr(r.near, 0.4581) && nr(r.fair, 0.4404) && r.sport === 'nfl'
       && Math.abs(new Date(r.starts).getTime() - starts) < 2000, `its five fairs, the app's own, its sport and start (${JSON.stringify(r)})`);
    ok((await count(YDS)) === 0, 'a leg with no study (a counted book without its walks): no row');
    ok((await count(FAR)) === 0, 'a leg starting more than a day off: no row');
    ok(/\[depth-study\] 1 legs kept this run/.test(A.srv.out), 'the log says it once');
    // 3. the same again, and a move inside the step
    await sleep(4000);
    ok((await count(REC)) === 1, 'the same numbers on the next runs: no new row');
    A.ctl({ fv: fv(Object.assign({}, S1, { [REC]: [0.47, 0.4547, 0.4478, 0.4404, 0.4581] })), done });
    await sleep(4000);
    ok((await count(REC)) === 1, 'a number moved, inside the step: no new row yet');
  } finally { await A.stop(); }
  // (the step passed: a server with a 1 s... DEPTH_STUDY_STEP_S has a floor of 60, so the step is shown by a second boot,
  // whose memory of the last row is empty: it keeps the leg's row as it is now)
  A = await boot(u.toString());
  try {
    ok(await until(async () => (await count(REC)) === 2, 30), 'a new server keeps the leg as it is now (its last row is not remembered across a restart)');
    // 4. the prune
    await db.query(`UPDATE depth_study SET at = now() - interval '40 days' WHERE id = (SELECT min(id) FROM depth_study)`);
    process.env.DATABASE_URL = u.toString();
    const SD = require(path.join(ROOT, 'scanDb.js'));
    // the read (GET /api/depth-study): a started leg's last row before its start, and its last 3 hours or more before
    await db.query(`INSERT INTO depth_study (at, sport, key, starts, fair, f0, f250, f500, f1000, near) VALUES
      (now() - interval '9 hours', 'nba', 'nba|x|pts|9.5', now() - interval '4 hours', .5, .51, .50, .49, .48, .505),
      (now() - interval '5 hours', 'nba', 'nba|x|pts|9.5', now() - interval '4 hours', .6, .61, .60, .59, .58, .605),
      (now() - interval '3 hours', 'nba', 'nba|x|pts|9.5', now() - interval '4 hours', .9, .91, .90, .89, .88, .905)`);
    const dr = (await A.get('/api/depth-study?days=5')).j || {};
    ok(dr.close && dr.close.length === 1 && nr(dr.close[0][3], 0.6) && nr(dr.close[0][8], 0.605) && dr.early.length === 1 && nr(dr.early[0][3], 0.5) && Math.abs(dr.early[0][2] - 5) < 0.05,
      'GET /api/depth-study: a started leg at its last row before the start and at 3+ hours before; none after it, none not started: ' + JSON.stringify(dr));
    ok((await fetch(`http://127.0.0.1:${A.srv.port}/api/depth-study`).catch(() => ({ status: 0 }))).status !== 200, '... and not without a passcode');
    await db.query("DELETE FROM depth_study WHERE key = 'nba|x|pts|9.5'");
    const gone = await SD.depthStudyPrune();
    ok(gone === 1 && (await count(REC)) === 1, `rows older than DEPTH_STUDY_DAYS are deleted (${gone})`);
    ok(SD.depthStudy([{ key: 'k', f: [0.5, 0.5] }, null, { f: [1, 2, 3, 4] }]) === 0, 'a row with no key or fewer than four fairs is not queued');
  } finally { await A.stop(); await db.end(); await admin.query(`DROP DATABASE ${name} WITH (FORCE)`).catch(() => {}); await admin.end(); }
  end();
  function end() { console.log(fails ? `${fails} DEPTH STUDY CHECK(S) FAILED` : 'ALL DEPTH STUDY CHECKS PASS'); process.exit(fails ? 1 : 0); }
})().catch(e => { console.error(e); process.exit(1); });
