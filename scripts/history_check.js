// The database read back (server.js GET /api/bets/history, /api/slips/history): what comes out, and who gets it: both
// passcodes, or the read key alone, which opens nothing else. A real server.js, no network, no real key.
// HIST_PG=postgres://... adds the database part, else it is skipped and said so. It makes a database of its own there
// (history_check_<random>) and drops it at the end.
// Expected final line: "ALL HISTORY CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'history-check-')), PORT = require('./_port')(), SCAN = 'scan-pass-1', OWNER = 'owner-pass-1', READKEY = 'paper-read-key-0123456789';
  fs.chmodSync(STUB, 0o755);
  let PG = '', pgAdmin = null, pgName = '';
  if (process.env.HIST_PG) {
    const { Pool } = require('pg');
    pgAdmin = new Pool({ connectionString: process.env.HIST_PG });
    pgName = 'history_check_' + require('crypto').randomBytes(4).toString('hex');
    await pgAdmin.query('CREATE DATABASE ' + pgName);
    const u = new URL(process.env.HIST_PG); u.pathname = '/' + pgName; PG = u.toString();
  }
  // a bet outside the tool, a single (counted again since 1-1), as nvOthersKeep keeps them
  fs.writeFileSync(path.join(dir, 'bet_others.json'), JSON.stringify({ o1: { id: 'o1', outside: 'league', book: 'novig', at: 1, stake: 40, x: 3, res: 'lost', pnl: -40, src: 'pikkit', legs: [{ text: 'a' }, { text: 'b' }] },
    o2: { id: 'o2', outside: 'single', book: 'novig', at: 1, stake: 40, x: 2, src: 'pikkit', legs: [{ text: 'a' }] } }));
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB,
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', DATABASE_URL: PG, PAPER_READ_KEY: READKEY }) });
  srv.out = ''; srv.stdout.on('data', c => { srv.out += c; }); srv.stderr.on('data', c => { srv.out += c; });
  const get = async (url, headers) => { const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { headers }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
  const both = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER }, read = { 'X-Paper-Key': READKEY };
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch (_) { await sleep(200); } }
    for (const url of ['/api/bets/history', '/api/slips/history']) {
      ok((await get(url, {})).s === 403 && (await get(url, { 'X-Paper-Key': READKEY + 'x' })).s === 403, url + ': no key or a wrong one, refused');
      ok((await get(url, { 'X-Scan-Key': SCAN })).s === 423, url + ' without the Kalshi passcode: refused');
      if (!PG) ok((await get(url, both)).s === 503 && (await get(url, read)).s === 503, url + ' with the passcodes or the read key: let in, and says there is no database');
    }
    ok((await get('/api/nba/novig-scan?league=kalshinbaall', read)).s === 403, 'the read key does not open a board');
    if (PG) {
      const { Pool } = require('pg'), pg = new Pool({ connectionString: PG }); pg.on('error', () => {});   // (a dropped idle connection at the end is not a failure)
      let b = await get('/api/bets/history', read);   // (the first read makes the tables)
      ok(b.s === 200 && b.j.bets.length === 0, 'an empty database: no bets');
      ok(!(await pg.query(`SELECT 1 FROM pg_class WHERE relname LIKE 'paper%'`)).rows.length, 'no paper table is made');
      await pg.query(`INSERT INTO bets (acct, id, book, at, stake, x, res, pnl, data) VALUES ('owner', 'b1', 'kalshi', now(), 100, 3, 'lost', -100, '{"id":"b1","book":"kalshi","stake":100}'),
        ('m1', 'b2', 'polymarket', now(), 50, 2, 'won', 50, '{"id":"b2","book":"polymarket","stake":50}')`);
      b = await get('/api/bets/history', read);
      ok(b.s === 200 && b.j.bets.length === 2 && b.j.bets.some(x => x.acct === 'm1' && x.book === 'polymarket' && x.name === 'a former member') && b.j.bets.some(x => x.acct === 'owner' && x.name),
        'the read key: every account\'s bets, each with its name: ' + JSON.stringify(b.j.bets));
      const o = b.j.others || [];
      ok(o.length === 2 && o[0].id === 'o1' && o[0].stake === 40 && o[0].pnl === -40 && o.every(x => x.tag === 'other') && b.j.bets.every(x => x.tag || x.acct === 'm1'), 'the read key: the owner\'s bets outside the tool beside them, a single too, each with its tag: ' + JSON.stringify(o));
      const sl = (await pg.query(`INSERT INTO slips (sig, day, lg, player, label, legs, starts, res) VALUES ('s1', '20261206', 'nba', 'A B', 'A 20+ Pts', '[]', now() - interval '1 day', 'won') RETURNING id`)).rows[0].id;
      await pg.query(`INSERT INTO scans (slip, at, board, book, p, x) VALUES ($1, now() - interval '2 days', 'kalshinbaall', 'kalshi', 0.3, 3.2), ($1, now() - interval '30 hours', 'kalshinbaall', 'kalshi', 0.31, 3.5), ($1, now(), 'kalshinbaall', 'kalshi', 0.9, 1.1)`, [sl]);
      const h = await get('/api/slips/history?days=3', both);
      ok(h.s === 200 && h.j.slips.length === 1 && h.j.slips[0].res === 'won' && h.j.slips[0].last.length === 1 && Math.abs(h.j.slips[0].last[0].x - 3.5) < 1e-6, 'the settled slip, its board\'s last reading before the start');
      await pg.end();
    } else console.log('skip the database part (no HIST_PG)');
  } catch (e) { fails++; console.log('FAIL ' + e.stack + '\n' + srv.out.slice(-1500)); }
  finally {
    srv.kill();
    if (pgAdmin) { await sleep(800); await pgAdmin.query('DROP DATABASE IF EXISTS ' + pgName + ' WITH (FORCE)').catch(() => {}); await pgAdmin.end(); }
  }
  console.log(fails ? `${fails} HISTORY CHECK(S) FAILED` : 'ALL HISTORY CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
