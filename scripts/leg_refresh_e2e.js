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
//   6. Faster runs while Novig's live feed is up.
//   7. ↻ with the refresh fresh: each of the four books' boards sends the row at the refresh's reads with --price-only;
//      the stored row takes the new price and a page read after it moves nothing twice. A Ladder or wide-book board,
//      a stale refresh and LEG_REFRESH=0 send the stored row with no flag (server.js nvPriceOnly).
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
    ok(nb && Array.isArray(nb.legs[0].fvb) && nb.legs[0].fvb.join() === 'kalshi,novig', 'the leg says which books its fair value came from (the refresh\'s src): ' + JSON.stringify(nb && nb.legs[0].fvb));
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
    s3.kill('SIGTERM');

    // 7. ↻ pulls a new price from the book and nothing else (Max, 12-8: "Refresh button should just pull new quote form
    //    the PMs"; "PMs is all 4"). With the live refresh fresh, each of the four books' boards sends its scanner the
    //    row at the refresh's reads (read_at stamped) with --price-only; the stored row takes the new price and EV, and
    //    a page read after it moves nothing again. A board the refresh doesn't watch (a Ladder, a wide-book board), a
    //    refresh gone stale and LEG_REFRESH=0 send the stored row without the flag, as before (server.js nvPriceOnly).
    const dir4 = fs.mkdtempSync(path.join(os.tmpdir(), 'leg-refresh4-')); dirs.push(dir4);
    const pmRow = Object.assign({}, kal, { key: 'pm:LIKELY', book: 'polymarket', combo: 'pm-combo',
      legs: kal.legs.map(L => Object.assign({}, L, { id: 'pm-' + L.stat + '-' + L.line, sell: true, yes: undefined, no: undefined })) });
    const pxRow = Object.assign({}, kal, { key: 'px:LIKELY', book: 'prophetx', event: 99, combo: undefined,
      legs: kal.legs.map((L, i) => Object.assign({}, L, { id: 'pxline' + i, market: 'm' + i, outcome: 'u' + i, yes: undefined, no: undefined })) });
    const lad = Object.assign({}, nov, { key: `${U(1)},${U(7)}` });
    const saved4 = {
      'nfl:0': { started: now, finished: now, total: 1, done: 1, rows: [nov] },
      'nfl:1': { started: now, finished: now, total: 1, done: 1, rows: [wide] },
      'kalshinfl:0': { started: now, finished: now, total: 1, done: 1, rows: [kal] },
      'kalshipolynfl:0': { started: now, finished: now, total: 1, done: 1, rows: [pmRow] },
      'pxnfl:0': { started: now, finished: now, total: 1, done: 1, rows: [pxRow] },
      'nflladder:0': { started: now, finished: now, total: 1, done: 1, rows: [lad] } };
    const s4 = boot(dir4, saved4, { LEG_LIVE_MAX_S: '3', STUB_LEGSECS: '0.2' }); servers.push(s4);
    await up(s4);
    const LOG4 = path.join(dir4, 'stub.log');
    const live = await until(async () => { const q = await call(s4, 'GET', '/api/nba/novig-scan?league=kalshinflall&min=-100'); const x = (q.j.rows || []).find(y => y.key === kal.key); return x && x.legs[0].p === 0.30; }, 15);
    ok(!!live, 'the live refresh is running: the Kalshi slip is served at its read');
    fs.writeFileSync(LOG4 + '.requote', '3.1');
    const rq = async (league, key, wide) => {
      const n0 = notes(dir4).length, o0 = s4.out.length;
      const q = await call(s4, 'POST', '/api/nba/novig-requote', { league, wide: !!wide, key });
      const sent = notes(dir4).slice(n0).find(x => (x.args || []).includes('--requote'));
      return { q, sent, log: s4.out.slice(o0) };
    };
    const t4 = Date.now() / 1000;
    const want = F.joint(0.87, 0.30, kp[1]);
    const books4 = [['nfl', nov.key, 'scan.py', F.joint(0.87, 0.30, np[1])], ['kalshinfl', kal.key, 'scan_kalshi.py', want],
                    ['kalshipolynfl', pmRow.key, 'scan_polymarket.py', want], ['pxnfl', pxRow.key, 'scan_prophetx.py', want]];
    const got4 = {};
    for (const [league, key, script, j] of books4) {
      const { q, sent, log } = await rq(league, key);
      got4[league] = { q, sent };
      ok(q.s === 200 && sent && sent.script === script && sent.args.includes('--price-only'),
        `${league}: ↻ runs ${script} --requote --price-only (${q.s} ${JSON.stringify(sent && sent.args)})`);
      ok(sent && sent.ps[0] === 0.30 && Math.abs(sent.j - j) < 2e-4 && !sent.legfair && sent.reads[0] >= t4 - 5 && sent.reads[0] > kal.at + 600,
        `${league}: the row sent is the refreshed one (the leg at 0.30, j ${sent && sent.j && sent.j.toFixed(4)}, read_at the run's read, no page notes)`);
      ok(/\[requote\] \S+ .*price only, the legs at the live refresh's reads/.test(log), `${league}: the log says the ↻ was price only`);
      const row = q.j && q.j.row;
      ok(row && row.slip_x === 3.1 && Math.abs(row.ev - (row.j > 0 ? 1 / row.fair_x : 0) * 3.1 + 1) < 1e-9 && row.legs[0].p === 0.30 && !row.legfair,
        `${league}: the page gets the new price and its EV at the refreshed fair value (${row && row.slip_x}x, ${row && (row.ev * 100).toFixed(1)}%), nothing moved on it again`);
    }
    // Fetch PM (and Compare's rescans, which are Fetch PMs one after another): its own book's ↻ is price only too
    const nf = notes(dir4).length;
    const fq = await call(s4, 'POST', '/api/nba/books-fetch', { league: 'kalshinfl', wide: false, key: kal.key });
    const fsent = notes(dir4).slice(nf).find(x => (x.args || []).includes('--requote'));
    ok(fq.s === 200 && fsent && fsent.args.includes('--price-only') && fsent.ps[0] === 0.30 && notes(dir4).slice(nf).some(x => x.script === 'scan_books.py'),
      'Fetch PM: the slip\'s own ↻ is price only, the other books asked beside it: ' + JSON.stringify(fsent && fsent.args));
    if (fsent) got4.kalshinfl.sent = fsent;   // (the stored row is now this one's)
    await sleep(2600);   // the save (every 2 s)
    const disk4 = JSON.parse(fs.readFileSync(path.join(dir4, 'novig_scan_boards.json'), 'utf8'));
    for (const [league, key] of books4) {
      const st = (disk4[league + ':0'].rows || []).find(x => x.key === key), sent = got4[league].sent;
      ok(st && st.slip_x === 3.1 && st.at >= t4 - 1 && st.legs[0].p === 0.30 && st.legs[0].read_at === sent.reads[0] && st.j === sent.j && !st.legfair,
        `${league}: the stored row records the new price, EV and at, from the refreshed row (leg 0.30, read_at kept)`);
      const lg = league === 'kalshinfl' ? 'kalshinflall' : league === 'kalshipolynfl' ? 'kalshipolynflall' : league;
      const pg = await call(s4, 'GET', `/api/nba/novig-scan?league=${lg}&min=-100`);
      const sv = (pg.j.rows || []).find(x => x.key === key);
      ok(sv && !sv.legfair && sv.j === st.j && sv.ev === st.ev && sv.legs[0].p === 0.30,
        `${league}: the next page read moves nothing twice (j ${sv && sv.j && sv.j.toFixed(4)} as stored, no legfair)`);
    }
    // no live coverage: a Ladder board and a wide-book board keep today's path
    let o = await rq('nflladder', lad.key);
    ok(o.q.s === 200 && o.sent && !o.sent.args.includes('--price-only') && o.sent.ps[0] === np[0] && o.sent.at === lad.at,
      'a Ladder row: no --price-only, the stored row sent (its leg as it was): ' + JSON.stringify(o.sent && o.sent.args));
    ok(/legs read again \(the live leg refresh does not watch this board\)/.test(o.log), '... and the log says why');
    o = await rq('nfl', wide.key, true);
    ok(o.q.s === 200 && o.sent && !o.sent.args.includes('--price-only') && o.sent.args.includes('--max-spread'), 'a wide-book board: the same');
    // the refresh gone stale: today's path
    fs.writeFileSync(LOG4 + '.leghang', '');
    await until(() => notes(dir4).some(x => x.hang), 10);
    await sleep(3600);
    o = await rq('kalshinfl', kal.key);
    ok(o.q.s === 200 && o.sent && !o.sent.args.includes('--price-only'), 'the refresh stale (no answer for over LEG_LIVE_MAX_S): no --price-only');
    ok(/legs read again \(the live leg refresh is \d+ s old\)/.test(o.log), '... and the log says how old: ' + (o.log.match(/\[requote\][^\n]*/) || [''])[0]);
    s4.kill('SIGTERM');
    // LEG_REFRESH=0: today's path
    const dir5 = fs.mkdtempSync(path.join(os.tmpdir(), 'leg-refresh5-')); dirs.push(dir5);
    const s5 = boot(dir5, { 'kalshinfl:0': { started: now, finished: now, total: 1, done: 1, rows: [kal] } }, { LEG_REFRESH: '0' }); servers.push(s5);
    await up(s5);
    fs.writeFileSync(path.join(dir5, 'stub.log.requote'), '3.1');
    const n5 = notes(dir5).length;
    const q5 = await call(s5, 'POST', '/api/nba/novig-requote', { league: 'kalshinfl', wide: false, key: kal.key });
    const sent5 = notes(dir5).slice(n5).find(x => (x.args || []).includes('--requote'));
    ok(q5.s === 200 && sent5 && !sent5.args.includes('--price-only') && sent5.ps[0] === kp[0] && /legs read again \(the live leg refresh is off\)/.test(s5.out),
      'LEG_REFRESH=0: no --price-only, the stored row sent');
    s5.kill('SIGTERM');

    // 8. The Novig tab's All view floors on the EV it serves, not the stored one (Max, 12-8: "Slip gets lost on novig
    //    page": a slip stored at +2%, served at +5.7%, was left off All under a floor of 3). A row stored at +1% whose
    //    O4.5 REC the refresh moves from 0.50 to 0.69 is listed under min=3; one stored at +5% whose U4.5 REC it moves
    //    from 0.41 to 0.30 is not (server.js: nvLegFresh(league, r).ev >= floor).
    const dir6 = fs.mkdtempSync(path.join(os.tmpdir(), 'leg-refresh6-')); dirs.push(dir6);
    const ju = F.joint(0.5, 0.5, 0.5), xu = 1.01 / ju;
    const upRow = Object.assign({}, nov, { key: `${U(8)},${U(9)}`, label: 'O4.5 REC · O50.5 YDS', r: 0.5, j: ju, fair_x: 1 / ju, slip_x: xu, ev: ju * xu - 1,
      legs: [{ id: U(8), stat: 'rec', line: 4.5, side: 'over', p: 0.5, fair: 100, text: 'O4.5 REC' }, { id: U(9), stat: 'yds', line: 50.5, side: 'over', p: 0.5, fair: 100, text: 'O50.5 YDS' }] });
    const xd = 1.05 / nj;
    const downRow = Object.assign({}, nov, { slip_x: xd, ev: nj * xd - 1 });
    const s6 = boot(dir6, { 'nfl:0': { started: now, finished: now, total: 2, done: 2, rows: [upRow, downRow] } }); servers.push(s6);
    await up(s6);
    const all = await until(async () => {
      const q = await call(s6, 'GET', '/api/nba/novig-scan?league=all&min=3');
      const x = (q.j.rows || []).find(y => y.key === upRow.key);
      return x && x.legs[0].p === 0.69 && q.j;
    }, 15);
    const upAll = all && all.rows.find(y => y.key === upRow.key);
    ok(!!upAll && upAll.board === 'nfl' && upAll.ev >= 0.03 && upRow.ev < 0.03,
      `All, min=3: the slip stored at +${(100 * upRow.ev).toFixed(1)}% that the refresh moved to +${upAll ? (100 * upAll.ev).toFixed(1) : '?'}% is listed`);
    const one = await call(s6, 'GET', '/api/nba/novig-scan?league=nfl&min=-100');
    const dn6 = (one.j.rows || []).find(y => y.key === downRow.key);
    ok(all && dn6 && dn6.legs[0].p === 0.30 && dn6.ev < 0.03 && downRow.ev >= 0.03 && !all.rows.some(y => y.key === downRow.key),
      `All, min=3: the slip stored at +${(100 * downRow.ev).toFixed(1)}% that the refresh moved to ${dn6 ? (100 * dn6.ev).toFixed(1) : '?'}% is not`);
    ok(all && one.j.oldH === 3 && all.oldH === 3, `the Novig tab's answers carry Compare's hours (oldH ${one.j.oldH}, All ${all && all.oldH})`);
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
