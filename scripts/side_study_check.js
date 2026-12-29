// Overs against Unders through the day (sideStudy.js, scanDb.sideStudyRows, GET /api/side-study, the end of
// public/calibration.html; Max, 12-23). No network, no real key.
//   1. The sums: the two sides' EV at the close, the verdict's error counted by day, none under five days.
//   2. SIDE_PG=postgres://... adds the database part (it makes and drops a database of its own there): the last row kept by
//      the hour is that hour's fair; a line first seen later, one with no late row, a game line, a row after the start and
//      another sport are left out; the route, its passcode and the page.
// Expected final line: "ALL SIDE STUDY CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), { sideStudy } = require('../sideStudy');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + what); };
const nr = (a, b) => Math.abs(a - b) < 1e-4;
(async () => {
  const mk = (day, h, n, mv) => ({ h, day, stat: 'pts', band: 2, n, over: mv / 0.5, under: -mv / 0.5, mv, up: mv > 0 ? n : 0, down: mv < 0 ? n : 0 });
  let s = sideStudy([-1, -1.2, -0.8, -1.1, -0.9].map((m, i) => mk('d' + i, 8, 100, m)));
  ok(s.first === 8 && s.byHour[0].n === 500 && nr(s.byHour[0].move, -0.01) && nr(s.byHour[0].under, 0.02) && nr(s.byHour[0].over, -0.02) && s.byHour[0].z < -2.5, 'five days of Overs falling: the Unders held up ' + JSON.stringify(s.byHour[0]));
  ok(sideStudy([1, -1, 1, -1, 0.2].map((m, i) => mk('d' + i, 8, 100, m))).byHour[0].z < 2, 'days that go both ways: no clear side');
  ok(sideStudy([-1, -1.1].map((m, i) => mk('d' + i, 8, 100, m))).byHour[0].z === null, 'two days: no verdict');
  ok(sideStudy([]).byHour.length === 0, 'no rows: nothing');
  if (!process.env.SIDE_PG) { console.log('skip the database part (no SIDE_PG)'); return end(); }
  const { Pool } = require('pg'), admin = new Pool({ connectionString: process.env.SIDE_PG }), name = 'side_study_check_' + process.pid;
  await admin.query(`CREATE DATABASE ${name}`);
  const u = new URL(process.env.SIDE_PG); u.pathname = '/' + name;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'side-study-')), port = 20000 + Math.floor(Math.random() * 20000);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: '/bin/true', LEG_REFRESH: '0', BOOK_PRICES: '0', PUSH: '0',
    NOVIG_SCAN_KEY: 'scan-pass-1', KALSHI_TAB_KEY: 'owner-pass-1', KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', DATABASE_URL: u.toString(), DISCORD_WEBHOOK_URL: '' });
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: 'ignore' }), db = new Pool({ connectionString: u.toString() }); db.on('error', () => {});   // (a dropped idle connection at the end is not a failure)
  let br = null;
  try {
    const base = `http://127.0.0.1:${port}`, H = { 'X-Scan-Key': 'scan-pass-1', 'X-Kalshi-Key': 'owner-pass-1' };
    for (let i = 0; i < 100; i++) { try { await fetch(base); break; } catch (_) { await sleep(200); } }
    await fetch(base + '/api/depth-study', { headers: H });   // (makes the tables)
    // yesterday in Chicago, a 7 PM start; at: Chicago hours of that day
    const T = h => `((date_trunc('day', now() AT TIME ZONE 'America/Chicago') - interval '1 day' + interval '${Math.round(h * 60)} minutes') AT TIME ZONE 'America/Chicago')`;
    const put = (key, h, fair, sport = 'nba') => db.query(`INSERT INTO depth_study (at, sport, key, starts, fair) VALUES (${T(h)}, '${sport}', '${key}', ${T(19)}, ${fair})`);
    await put('nba|a|pts|9.5', 7, .52); await put('nba|a|pts|9.5', 7.5, .50); await put('nba|a|pts|9.5', 9, .48); await put('nba|a|pts|9.5', 18.9, .45); await put('nba|a|pts|9.5', 19.5, .99);
    await put('nba|late|pts|9.5', 11, .60); await put('nba|late|pts|9.5', 18.8, .63);
    await put('nba|gone|pts|9.5', 7, .50); await put('nba|gone|pts|9.5', 13, .40);
    await put('nba|o|01a2-x', 7, .50); await put('nba|o|01a2-x', 18.9, .70);
    await put('nfl|b|rec|4.5', 7, .40, 'nfl'); await put('nfl|b|rec|4.5', 18.9, .50, 'nfl');
    const r = await fetch(base + '/api/side-study?days=7&lg=nba', { headers: H }), j = await r.json(), at = h => j.byHour.find(l => l.k === h) || {};
    ok(r.status === 200 && at(8).n === 1 && nr(at(8).move, -0.05) && nr(at(8).over, -0.1) && nr(at(8).under, 0.1), '8 AM: the last row by then (0.50) against the close (0.45), nothing else in it ' + JSON.stringify(at(8)));
    ok(at(10).n === 1 && nr(at(10).move, -0.03), '10 AM: the 9 AM row (0.48)');
    ok(at(12).n === 2 && nr(at(12).move, 0) && at(15).n === 2, 'noon: the line first seen at 11 is in');
    const all = await (await fetch(base + '/api/side-study?days=7', { headers: H })).json();
    ok(all.byHour[0].n === 2 && all.byStat.length === 2, 'all sports: the NFL line too');
    ok((await fetch(base + '/api/side-study')).status !== 200, 'not without a passcode');
    br = await require('playwright').chromium.launch();
    const pg = await br.newPage({ viewport: { width: 390, height: 844 } });
    await pg.addInitScript(() => { localStorage.setItem('nbaScanKey', 'scan-pass-1'); localStorage.setItem('nbaScanKalshiKey', 'owner-pass-1'); });
    const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(base + '/calibration.html'); await pg.waitForSelector('#sides table', { timeout: 10000 });
    const t = await pg.textContent('#sides');
    ok(/8 AM/.test(t) && /Noon/.test(t) && /3 PM/.test(t) && /too few days/.test(t) && !errs.length, 'the page draws it, no error ' + errs.join());
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the phone');
    if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT, fullPage: true });
  } finally {
    if (br) await br.close();
    srv.kill(); await sleep(300); await db.end(); await admin.query(`DROP DATABASE ${name} WITH (FORCE)`).catch(() => {}); await admin.end(); fs.rmSync(dir, { recursive: true, force: true });
  }
  end();
  function end() { console.log(fails ? `${fails} SIDE STUDY CHECK(S) FAILED` : 'ALL SIDE STUDY CHECKS PASS'); process.exit(fails ? 1 : 0); }
})().catch(e => { console.error(e); process.exit(1); });
