// The book study's record (Max, 12-21: "Should we use book fair value in the morning weighted with PM?", then "Yes
// add that record"): each leg's own side at the app's fair beside the sportsbooks' no-vig price on its line, kept in
// Postgres (scanDb's book_study) by server.js nvBookStudy. A real server.js with a stand-in for leg_refresh.py (every
// other script exits at once), one NFL board and made-up book prices (pikkit_lines.json) in a temporary state
// directory. No network, no real key.
//   BOOK_PG=postgres://... adds the database part (it makes a database of its own there, and drops it). Without it
//   only part 1 runs: with no database nothing is kept and nothing breaks.
//   1. No database: nothing is said or kept, and the leg's fair is the refresh's own.
//   2. A leg with a book on its own line is kept once: its side's fair (the live read), the books' average and each
//      book's, how many, the exchanges and their dollars, the read's age, its sport and start. An Under is kept at
//      the Under's prices. A leg the books have on another line alone, one with no book, one more than a day off: never.
//   3. The same numbers again: no new row. BOOK_STUDY=0: no row.
//   4. GET /api/book-study (the read key): the rows against each leg's close, by hours ahead and exchanges.
//   5. scanDb.bookStudyPrune takes out rows older than BOOK_STUDY_DAYS; a row with no key or no price is not queued.
// Expected final line: "ALL BOOK STUDY CHECKS PASS"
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
const under = r => { r.legs[0].side = 'under'; r.legs[0].p = 0.55; return r; };
const rows = [row(`${U(1)},${U(2)}`, 'Isaiah Likely', starts), row(`${U(3)},${U(4)}`, 'Far Away', now + 30 * 3600e3), under(row(`${U(5)},${U(6)}`, 'Under Guy', starts))];
const UREC = K('nfl|under guy|rec|4.5');
const REC = K('nfl|isaiah likely|rec|4.5'), YDS = K('nfl|isaiah likely|yds|50.5'), FAR = K('nfl|far away|rec|4.5', now + 30 * 3600e3), FARY = K('nfl|far away|yds|50.5', now + 30 * 3600e3);
const fv = study => ({ legs: { [REC]: { over: 0.4404, under: 0.5596 }, [YDS]: { over: 0.5, under: 0.5 }, [FAR]: { over: 0.4, under: 0.6 }, [FARY]: { over: 0.5, under: 0.5 }, [UREC]: { over: 0.44, under: 0.56 } },
  src: { [UREC]: 'kalshi+novig', [REC]: 'novig', [YDS]: 'novig', [FAR]: 'novig', [FARY]: 'novig' }, books: { [UREC]: { novig: [0.43, 0.45, 0.43, 0.45, 500, 0.4, 300, true], kalshi: [0.43, 0.45, 0.43, 0.45, 900, 0.6, 700, true] } }, study });
const S1 = { [REC]: [0.4592, 0.4547, 0.4478, 0.4404], [FAR]: [0.41, 0.405, 0.402, 0.4] };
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

const READ = 'read-key-0123456789';
const names = { fd: 'FD', dk: 'DK' };
// (as the read-ahead keeps them: pikkit_lines.json. Likely's 5+ REC at two books; Far Away's too; no book on anyone's yards)
const PK = { 'isaiahlikely': { at: now - 120e3, lg: 'nfl', names, lines: { rec: { 4.5: { fd: [0.5, 0.55], dk: [0.48, 0.57] }, 5.5: { fd: [0.4, 0.65] } } } },
  'faraway': { at: now, lg: 'nfl', names, lines: { rec: { 4.5: { fd: [0.5, 0.55] } } } },
  'underguy': { at: now, lg: 'nfl', names, lines: { rec: { 4.5: { fd: [0.47, 0.58] } }, yds: { 49.5: { fd: [0.5, 0.55] } } } } };
async function boot(db, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'book-study-'));
  const stub = path.join(dir, 'py_stub.py');
  fs.writeFileSync(stub, STUB); fs.chmodSync(stub, 0o755);
  const ctl = o => { const t = path.join(dir, 'ctl.tmp'); fs.writeFileSync(t, JSON.stringify(o)); fs.renameSync(t, path.join(dir, 'ctl.json')); };
  ctl({ fv: fv(S1), done });
  fs.writeFileSync(path.join(dir, 'pikkit_lines.json'), JSON.stringify(PK));
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'nfl:0': { started: now, finished: now, total: 2, done: 2, rows } }));
  const port = 20000 + Math.floor(Math.random() * 12000);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: stub,
    LEG_REFRESH_S: '1', LEG_FAST: '0', PUSH: '0', DEPTH_STUDY: '0', BOOK_STUDY_STEP_S: '60', BOOK_STUDY_TICK_S: '1', PIKKIT_AHEAD_MIN: '999', PAPER_READ_KEY: READ, FV_TREND: '0',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', PROPHETX_ACCESS_KEY: '', PROPHETX_SECRET_KEY: '', NOVIG_READ_KEY_ID: '', NOVIG_READ_KEY: '',
    DATABASE_URL: db || '', DISCORD_WEBHOOK_URL: '' }, extra);
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.out = '';
  srv.stdout.on('data', c => { srv.out += c; }); srv.stderr.on('data', c => { srv.out += c; });
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/`); break; } catch (_) { await sleep(200); } }
  const get = async url => { const r = await fetch(`http://127.0.0.1:${port}${url}`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  return { srv, dir, ctl, get, url: `http://127.0.0.1:${port}`, stop: async () => { srv.kill(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } };
}
const until = async (f, secs) => { for (let i = 0; i < secs * 5; i++) { if (await f()) return true; await sleep(200); } return false; };

(async () => {
  // 1. no database
  let A = await boot('');
  try {
    const live = async () => { const r = await A.get('/api/nba/live-fv?sport=nfl'); return r.j && (r.j.legs || []).find(l => l.key === REC && l.side === 'over'); };
    ok(await until(async () => { const l = await live(); return l && Math.abs((l.fair != null ? l.fair : l.p) - 0.4404) < 1e-6; }, 20), 'no database: the refresh is read, the leg at its own fair (0.4404)');
    await sleep(2500);
    ok(!/\[book-study\]/.test(A.srv.out), '... and nothing is said or kept');
  } finally { await A.stop(); }

  if (!process.env.BOOK_PG) { console.log('skip the database part (no BOOK_PG)'); return end(); }
  const { Pool } = require('pg');
  const admin = new Pool({ connectionString: process.env.BOOK_PG });
  const name = 'book_study_check_' + process.pid;
  await admin.query(`CREATE DATABASE ${name}`);
  const u = new URL(process.env.BOOK_PG); u.pathname = '/' + name;
  const db = new Pool({ connectionString: u.toString() }); db.on('error', () => {});   // (a dropped idle connection at the end is not a failure)
  const of = async (k, sd) => { try { return (await db.query('SELECT * FROM book_study WHERE key = $1 AND side = $2 ORDER BY id', [k.replace(/\|\d{4}-\d\d-\d\d$/, ''), sd])).rows; } catch (_) { return []; } };
  const nr = (a, b, e) => Math.abs(Number(a) - b) < (e || 1e-4);
  A = await boot(u.toString());
  try {
    // 2. one row a leg
    ok(await until(async () => (await of(REC, 'over')).length === 1 && Math.abs((await of(REC, 'over'))[0].fair - 0.4404) < 1e-4 && (await of(UREC, 'under')).length >= 1, 30), 'a leg with a book on its own line is kept');
    let r = (await of(REC, 'over')).pop() || {};
    ok(nr(r.fair, 0.4404) && r.bk > 0.44 && r.bk < 0.49 && r.nb === 2 && r.books && r.books.fd > r.books.dk && nr(r.bk, (r.books.fd + r.books.dk) / 2, 2e-4) && r.sport === 'nfl' && r.ex === 'novig'
       && Math.abs(new Date(r.starts).getTime() - starts) < 2000 && r.age >= 100 && r.age < 400, `the live fair, the books' average and each book's, the exchange, the read's age (${JSON.stringify(r)})`);
    r = (await of(UREC, 'under')).pop() || {};
    ok(nr(r.fair, 0.56) && r.bk > 0.5 && r.bk < 0.58 && r.nb === 1 && r.ex === 'kalshi+novig' && nr(r.liq, 1000, 1), `an Under at the Under's fair and the books' Under, both exchanges and their $1,000 (${JSON.stringify(r)})`);
    ok(!(await of(YDS, 'over')).length && !(await of(K('nfl|under guy|yds|50.5'), 'over')).length, 'no book on the leg, or the books on another line alone: no row');
    ok(!(await of(FAR, 'over')).length, 'a leg starting more than a day off: no row');
    ok(/\[book-study\] \d+ legs kept this run/.test(A.srv.out), 'the log says it');
    // 3. the same again
    const n0 = (await of(REC, 'over')).length;
    await sleep(4000);
    ok((await of(REC, 'over')).length === n0 && (await of(UREC, 'under')).length === 1, 'the same numbers on the next runs: no new row');
    // 4. the stats: a made-up leg of a game that has started, three rows and its close
    const ins = (minsBefore, fair, bk, ex) => db.query(`INSERT INTO book_study (at, sport, key, side, starts, fair, ex, bk, nb) VALUES (now() - make_interval(mins => $1), 'nba', 'nba|x y|pts|9.5', 'under', $5, $2, $3, $4, 3)`, [minsBefore + 10, fair, ex, bk, new Date(now - 10 * 60e3)]);
    await ins(600, 0.50, 0.46, 'kalshi'); await ins(120, 0.48, 0.46, 'kalshi+novig'); await ins(20, 0.46, 0.46, 'kalshi+novig+polymarket');
    const s = await (await fetch(A.url + '/api/book-study?days=7', { headers: { 'x-paper-key': READ } })).json();
    const g = (s.groups || []).find(x => x.sport === 'nba' && x.ahead === '8h+'), g2 = (s.groups || []).find(x => x.sport === 'nba' && x.ahead === '1-3h');
    ok(g && g.exch === 1 && g.n === 1 && nr(g.ex, 0.04) && nr(g.bk, 0) && nr(g.mix, 0.02) && nr(g.move, -0.04), `ten hours out on one exchange: our fair missed the close by 4 points, the books by none (${JSON.stringify(g)})`);
    ok(g2 && g2.exch === 2 && nr(g2.ex, 0.02) && !(s.groups || []).some(x => x.sport === 'nba' && x.ahead === '0-1h'), 'two hours out on two; the close itself is not set against itself');
    ok(s.kept && s.kept.rows >= 5 && !(s.groups || []).some(x => x.sport === 'nfl'), 'a game not yet started is in no group; the count of rows kept is said');
    ok((await fetch(A.url + '/api/book-study')).status === 403 || (await fetch(A.url + '/api/book-study')).status === 401, 'no key: not read');
  } finally { await A.stop(); }
  A = await boot(u.toString(), { BOOK_STUDY: '0' });
  try {
    const n1 = (await of(REC, 'over')).length;
    await sleep(5000);
    ok((await of(REC, 'over')).length === n1 && !/\[book-study\]/.test(A.srv.out), 'BOOK_STUDY=0: nothing kept');
    // 5. the prune
    await db.query(`UPDATE book_study SET at = now() - interval '40 days' WHERE id = (SELECT min(id) FROM book_study)`);
    const all0 = (await db.query('SELECT count(*)::int AS n FROM book_study')).rows[0].n;
    process.env.DATABASE_URL = u.toString();
    const SD = require(path.join(ROOT, 'scanDb.js'));
    const gone = await SD.bookStudyPrune();
    ok(gone === 1 && (await db.query('SELECT count(*)::int AS n FROM book_study')).rows[0].n === all0 - 1, `rows older than BOOK_STUDY_DAYS are deleted (${gone})`);
    ok(SD.bookStudy([{ key: 'k', side: 'over', fair: 0.5 }, null, { side: 'over', fair: 0.5, bk: 0.5 }, { key: 'k', side: 'over', fair: 0.5, bk: 1.2 }]) === 0, 'a row with no key or no price of the books is not queued');
    await SD.end();
  } finally { await A.stop(); await db.end(); await admin.query(`DROP DATABASE ${name} WITH (FORCE)`).catch(() => {}); await admin.end(); }
  end();
  function end() { console.log(fails ? `${fails} BOOK STUDY CHECK(S) FAILED` : 'ALL BOOK STUDY CHECKS PASS'); process.exit(fails ? 1 : 0); }
})().catch(e => { console.error(e); process.exit(1); });
