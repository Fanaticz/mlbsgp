// End to end: every leg priced again each minute (leg_refresh.py; Max, 12-5: "What if we just updated every FV every
// 1 minute?"). A real server.js, a stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py), boards
// saved in a temporary state directory, the refresh every second (LEG_REFRESH_S=1). No network, no real key.
//   1. The server writes leg_watch.json: the distinct legs of the boards' rows, not a wide board's, not a started
//      game's, each with what leg_refresh.py needs (a prop's sport, player, stat, line, side; a game line's Novig
//      outcome, Kalshi ticker and side).
//   2. It runs leg_refresh.py --once, never two at once; the stub moves Isaiah Likely's U4.5 receptions and a game
//      line (leg_fv.json).
//   3. Within a cycle Compare (/api/nba/best?sport=nfl), the Novig and Kalshi NFL tabs and the Kalshi Bet serve the
//      slips at the new fair values; the board files are not changed.
//   4. The Scanner page's state shows the run and Kalshi's feed (its status file) beside Novig's; Polymarket's,
//      with no keys, is off.
//   5. With no boards nothing is written and nothing runs.
// Expected final line: "ALL LEG REFRESH E2E CHECKS PASS"
'use strict';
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
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const kp = [prob(-107), prob(-126)], np = [prob(144), prob(-103)];
const kj = F.joint(0.87, kp[0], kp[1]), nj = F.joint(0.87, np[0], np[1]);
const kal = { key: 'KXMVE-LIKELY', type: 'row', book: 'kalshi', player: 'Isaiah Likely', team: 'NYG', label: 'under 5 receptions · under 50 receiving yards',
  r: 0.87, j: kj, fair: 121, fair_x: 1 / kj, slip_x: 2.68, ev: kj * 2.68 - 1, qk: 319, wager: 797.5, at: now / 1000 - 900, starts, combo: 'KXMVENFLSINGLEGAME-LIKELY',
  legs: [{ id: 'KXNFLREC-26DEC06NYGIND-NYGILIKELY80-5', event: 'E1', stat: 'rec', line: 4.5, side: 'under', yes: false, p: kp[0], no: kp[0], fair: -107, text: 'under 5 receptions' },
         { id: 'KXNFLRECYDS-26DEC06NYGIND-NYGILIKELY80-50', event: 'E1', stat: 'yds', line: 49.5, side: 'under', yes: false, p: kp[1], no: kp[1], fair: -126, text: 'under 50 receiving yards' }] };
// a game line with a prop: NYG +3.5 is a No on Kalshi's IND -3.5 market, Novig's outcome U(5)
const gp = [0.52, 0.55], gj = F.joint(0.2, gp[0], gp[1]);
const line = { key: 'KXMVE-LIKELY-LINE', type: 'row', book: 'kalshi', player: 'Isaiah Likely', team: 'NYG', label: 'NYG +3.5 · Likely 4+ receptions',
  r: 0.2, j: gj, fair: 250, fair_x: 1 / gj, slip_x: 3.8, ev: gj * 3.8 - 1, qk: 50, wager: 125, at: now / 1000 - 900, starts, combo: 'KXMVENFLSINGLEGAME-LINE',
  legs: [{ id: 'KXNFLSPREAD-26DEC06NYGIND-IND3', event: 'E1', stat: 'cover', line: 3.5, side: 'under', yes: false, nv: U(5), p: gp[0], fair: -108, text: 'NYG +3.5' },
         { id: 'KXNFLREC-26DEC06NYGIND-NYGILIKELY80-4', event: 'E1', stat: 'rec', line: 3.5, side: 'over', yes: true, p: gp[1], no: 0.44, fair: -122, text: 'Likely 4+ receptions' }] };
const nov = { key: `${U(1)},${U(2)}`, type: 'row', player: 'Isaiah Likely', team: 'NYG', label: 'U4.5 REC · U50.5 YDS',
  r: 0.87, j: nj, fair: 172, fair_x: 1 / nj, slip_x: 2.99, ev: nj * 2.99 - 1, qk: 120, wager: 301, at: now / 1000 - 600, starts,
  legs: [{ id: U(1), stat: 'rec', line: 4.5, side: 'under', p: np[0], fair: 144, text: 'U4.5 REC' },
         { id: U(2), stat: 'yds', line: 50.5, side: 'under', p: np[1], fair: -103, text: 'U50.5 YDS' }] };
// a wide-book board's leg, and a slip whose game has started: neither is watched
const wide = Object.assign({}, nov, { key: `${U(3)},${U(2)}`, legs: [{ id: U(3), stat: 'rec', line: 7.5, side: 'over', p: 0.2, fair: 400, text: 'O7.5 REC' }, nov.legs[1]] });
const gone = Object.assign({}, nov, { key: `${U(4)},${U(2)}`, starts: now - 60e3, player: 'Zay Flowers',
  legs: [{ id: U(4), stat: 'rec', line: 5.5, side: 'over', p: 0.5, fair: 100, text: 'O5.5 REC' }, { id: U(6), stat: 'yds', line: 60.5, side: 'over', p: 0.5, fair: 100, text: 'O60.5 YDS' }] });
const MOVE = { 'nfl|isaiah likely|rec|4.5': { over: 0.69, under: 0.30 }, [`nfl|o|${U(5)}`]: { x: 0.40 }, 'nfl|nobody|rec|1.5': { over: 0.5 } };

function boot(dir, boards, extra) {
  fs.chmodSync(STUB, 0o755);
  if (boards) fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify(boards));
  fs.writeFileSync(path.join(dir, 'moves.json'), JSON.stringify(MOVE));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const env = Object.assign({}, process.env, { PORT: String(port), NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'),
    STUB_SECS: '1', STUB_BETOK: '1', STUB_LEGFV: path.join(dir, 'moves.json'), STUB_LEGSECS: '1.6', LEG_REFRESH_S: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '' }, extra || {});
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.port = port; p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(p) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${p.port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function call(p, method, url, body) {
  const h = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(`http://127.0.0.1:${p.port}${url}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j, t };
}
const notes = dir => (fs.existsSync(path.join(dir, 'stub.log')) ? fs.readFileSync(path.join(dir, 'stub.log'), 'utf8') : '').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
async function until(f, secs) { const end = Date.now() + secs * 1000; while (Date.now() < end) { try { const v = await f(); if (v) return v; } catch (_) {} await sleep(250); } return null; }

(async () => {
  const servers = [], dirs = [];
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leg-refresh-')); dirs.push(dir);
    const saved = {
      'nfl:0': { started: now, finished: now, total: 2, done: 2, rows: [nov, gone] },
      'nfl:1': { started: now, finished: now, total: 1, done: 1, rows: [wide] },
      'kalshinfl:0': { started: now, finished: now, total: 2, done: 2, rows: [kal, line] } };
    const s = boot(dir, saved); servers.push(s);
    await up(s);
    const t0 = Date.now();

    // 1. the watch
    const run = await until(() => notes(dir).find(x => x.script === 'leg_refresh.py' && x.watch), 15);
    ok(!!run, `the server runs leg_refresh.py --once (${run ? ((Date.now() - t0) / 1000).toFixed(1) + ' s after boot' : 'never'})`);
    const w = (run && run.watch) || {};
    const rec = w['nfl|isaiah likely|rec|4.5'];
    ok(rec && rec.sport === 'nfl' && rec.player === 'Isaiah Likely' && rec.stat === 'rec' && rec.line === 4.5 && rec.sides.join() === 'under' && rec.starts === starts,
      'the watch has a prop once, with its sport, player, stat, line, side and start: ' + JSON.stringify(rec));
    const gl = w[`nfl|o|${U(5)}`];
    ok(gl && gl.nv === U(5) && gl.kalshi && gl.kalshi.id === 'KXNFLSPREAD-26DEC06NYGIND-IND3' && gl.kalshi.yes === false && gl.sides.join() === 'x',
      'a game line by Novig\'s outcome, with Kalshi\'s ticker and its No side: ' + JSON.stringify(gl));
    ok(w['nfl|isaiah likely|rec|3.5'] && w['nfl|isaiah likely|rec|3.5'].sides.sort().join() === 'over,under', 'a Kalshi Yes leg is watched on both sides (its No is kept too)');
    ok(w['nfl|isaiah likely|yds|49.5'] && w['nfl|isaiah likely|yds|50.5'] && Object.keys(w).length === 5, `every distinct leg (${Object.keys(w).length})`);
    ok(!w['nfl|isaiah likely|rec|7.5'] && !w['nfl|zay flowers|rec|5.5'], 'not a wide board\'s leg, nor one whose game has started');
    ok(JSON.parse(fs.readFileSync(path.join(dir, 'leg_watch.json'), 'utf8')).legs['nfl|isaiah likely|rec|4.5'], 'leg_watch.json is beside the boards (the feeds\' directory)');

    // 3. served at the new fair values within a cycle
    const best = await until(async () => {
      const r = await call(s, 'GET', '/api/nba/best?sport=nfl');
      const rows = (r.j.rows || []).filter(x => x.player === 'Isaiah Likely');
      const n = rows.find(x => x.board === 'nfl'), k = rows.find(x => x.key === kal.key || (x.books && x.books.kalshi && x.legs.some(L => L.line === 49.5)));
      return n && n.legs[0].p === 0.30 && { n, k };
    }, 10);
    ok(!!best, `Compare serves the Novig slip's U4.5 REC at the refresh's read within a cycle (${((Date.now() - t0) / 1000).toFixed(1)} s after boot)`);
    if (best) {
      const want = F.joint(0.87, 0.30, np[1]);
      ok(Math.abs(best.n.j - want) < 2e-4 && best.n.legfair && best.n.legfair.moved[0].board === 'live', `its joint moved at r 0.87: ${best.n.j.toFixed(4)} (was ${nj.toFixed(4)})`);
      const kr = best.k && best.k.legs.find(L => L.stat === 'rec');
      ok(kr && kr.p === 0.30, 'the Kalshi slip on Compare: the same leg at the same read');
    }
    let r = await call(s, 'GET', '/api/nba/novig-scan?league=nfl&min=-100');
    const nb = (r.j.rows || []).find(x => x.key === nov.key);
    ok(nb && nb.legs[0].p === 0.30 && nb.legs[1].p === np[1], 'the Novig NFL tab: the same (its yards leg, not moved, as it was)');
    r = await call(s, 'GET', '/api/nba/novig-scan?league=kalshinflall&min=-100');
    const lb = (r.j.rows || []).find(x => x.key === line.key);
    ok(lb && lb.legs[0].p === 0.40 && lb.legs[1].p === gp[1] && Math.abs(lb.j - F.joint(0.2, 0.40, gp[1])) < 2e-4,
      `the Kalshi NFL tab: the game line at the refresh's read (${lb && lb.legs[0].p}), the joint with it`);

    fs.appendFileSync(path.join(dir, 'stub.log'), '');
    const before = notes(dir).length;
    r = await call(s, 'POST', '/api/nba/kalshi-bet', { league: 'kalshinfl', wide: false, key: kal.key, stake: 50, x: 2.68 });
    const sent = notes(dir).slice(before).find(x => (x.args || []).includes('--bet'));
    ok(sent && sent.ps[0] === 0.30 && !sent.legfair, 'the Kalshi Bet is sent at the refresh\'s read: ' + JSON.stringify(sent && sent.ps));
    // (Max, 12-8: "I thought FV was updated all the time with the websockets"): the refreshed leg carries the run's
    // read time as read_at, so the Bet's HELD_S counts from it, not from the row's pass 15 minutes ago; the yards
    // leg, which the run didn't price, carries none; the row's own "at" is as it was
    const ra = sent && sent.reads && sent.reads[0];
    ok(ra > t0 / 1000 - 1 && ra <= Date.now() / 1000 && ra > kal.at + 600 && sent.reads[1] == null && sent.at === kal.at,
      `... its refreshed leg with read_at the run's read (${ra && (Date.now() / 1000 - ra).toFixed(1)} s ago), the other leg none, the row's at unchanged`);

    // 4. the Scanner page's state
    fs.writeFileSync(path.join(dir, 'kalshi_live_status.json'), JSON.stringify({ book: 'kalshi', gen: 2, at: Date.now() / 1000, state: 'live', why: null, n: 12 }));
    r = await call(s, 'GET', '/api/nba/scanner');
    ok(r.s === 200 && r.j.legs && r.j.legs.on && r.j.legs.last && r.j.legs.last.priced === 2 && r.j.legs.last.legs === 5 && r.j.legs.every === 1,
      'the Scanner state has the refresh: ' + JSON.stringify(r.j.legs && r.j.legs.last));
    ok(r.j.feeds && r.j.feeds.kalshi.on && r.j.feeds.kalshi.state === 'live' && r.j.feeds.kalshi.n === 12, 'and Kalshi\'s feed, from its status file: ' + JSON.stringify(r.j.feeds && r.j.feeds.kalshi));
    ok(r.j.feeds && r.j.feeds.polymarket.on === false && r.j.live && r.j.live.on === false, 'Polymarket\'s feed off with no keys, as Novig\'s is with no read key');
    const kl = await until(() => s.out.match(/\[kalshi-live\] stopped/g), 10);
    ok(kl && kl.length >= 1, 'Kalshi\'s feed is started with Kalshi\'s keys set (and again when it stops)');
    ok(!/\[poly-live\]/.test(s.out), 'Polymarket\'s is not, with no keys');
    ok(!s.out.includes('owner pem'), 'the server log never shows a key');

    // never two at once; the stored rows untouched
    const runs = await until(() => { const n = notes(dir).filter(x => x.script === 'leg_refresh.py').length; return n >= 2 && n; }, 10);
    ok(runs >= 2, `it runs again each cycle (${runs} runs)`);
    const ts = notes(dir).filter(x => x.script === 'leg_refresh.py').map(x => x.t);
    ok(ts.every((t, i) => !i || t - ts[i - 1] >= 1.55), 'never two at once: a run that takes 1.6 s holds the next (each 1 s) until it ends');
    await sleep(6000);   // a save, if any, has landed
    const disk = JSON.parse(fs.readFileSync(path.join(dir, 'novig_scan_boards.json'), 'utf8'));
    const dn = (disk['nfl:0'].rows || []).find(x => x.key === nov.key), dk = (disk['kalshinfl:0'].rows || []).find(x => x.key === line.key);
    ok(dn && dn.j === nj && dn.legs[0].p === np[0] && dk && dk.legs[0].p === gp[0], 'the stored rows are not changed: the repricing is on what is served');
    s.kill('SIGTERM');

    // 5. no boards: nothing written, nothing run
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'leg-refresh2-')); dirs.push(dir2);
    const s2 = boot(dir2, null, { KALSHI_KEY_ID: '', KALSHI_PRIVATE_KEY: '' }); servers.push(s2);
    await up(s2);
    await sleep(4500);
    ok(!fs.existsSync(path.join(dir2, 'leg_watch.json')) && !notes(dir2).some(x => x.script === 'leg_refresh.py'), 'with no boards: no watch written, leg_refresh.py not run');
    r = await call(s2, 'GET', '/api/nba/scanner');
    ok(r.j.feeds && r.j.feeds.kalshi.on === false && r.j.feeds.polymarket.on === false && r.j.legs && !r.j.legs.last, 'no keys: both feeds off; no run to show');
    ok(!/\[kalshi-live\]|\[poly-live\]/.test(s2.out), 'and no feed started');

    // 6. faster while Novig's live feed is up (Max, 12-8: "speed everything up"): with the minute's cycle at 60 s, a
    //    fresh novig_live.json has a run every LEG_FAST_S (here 1); a feed gone stale stops them.
    s2.kill('SIGTERM');
    const dir3 = fs.mkdtempSync(path.join(os.tmpdir(), 'leg-refresh3-')); dirs.push(dir3);
    const feed = path.join(dir3, 'novig_live.json');
    fs.writeFileSync(feed, JSON.stringify({ state: 'live', at: Date.now() }));
    const touch = setInterval(() => { try { fs.writeFileSync(feed, JSON.stringify({ state: 'live', at: Date.now() })); } catch (_) {} }, 500);
    const s3 = boot(dir3, { 'nfl:0': { started: now, finished: now, total: 1, done: 1, rows: [nov] } }, { LEG_REFRESH_S: '60', LEG_FAST_S: '1', STUB_LEGSECS: '0' }); servers.push(s3);
    await up(s3);
    const fast = await until(() => { const n = notes(dir3).filter(x => x.script === 'leg_refresh.py').length; return n >= 4 && n; }, 12);
    ok(fast >= 4, `with the feed fresh, runs come every second or so, not each minute (${fast || notes(dir3).filter(x => x.script === 'leg_refresh.py').length} runs)`);
    const ts3 = notes(dir3).filter(x => x.script === 'leg_refresh.py').map(x => x.t);
    ok(ts3.every((t, i) => !i || t - ts3[i - 1] >= 0.9), 'no faster than LEG_FAST_S');
    r = await call(s3, 'GET', '/api/nba/scanner');
    ok(r.j.legs && r.j.legs.fast === 1, 'the Scanner state says how fast: ' + JSON.stringify(r.j.legs && r.j.legs.fast));
    clearInterval(touch);
    await sleep(11000);   // the feed is now over 10 s old
    const n0 = notes(dir3).filter(x => x.script === 'leg_refresh.py').length;
    await sleep(3000);
    ok(notes(dir3).filter(x => x.script === 'leg_refresh.py').length === n0, 'a stale feed: no more fast runs (the minute\'s cycle goes on)');
  } catch (e) {
    fails++; console.log('FAIL ' + e.stack);
    for (const s of servers) console.log(s.out.slice(-3000));
  } finally {
    for (const s of servers) try { s.kill('SIGKILL'); } catch (_) {}
    await sleep(300);
    for (const d of dirs) try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {}
  }
  console.log(fails ? `\n${fails} LEG REFRESH E2E CHECK(S) FAILED` : '\nALL LEG REFRESH E2E CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
