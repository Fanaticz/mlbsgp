// The leg refresh's trouble said (12-19): which books were priced off the top of their book, a sport Novig could not be
// read for, a run's errors, and a refresh that has stopped. A real server.js with a stand-in for leg_refresh.py written
// here (it answers what ctl.json says; every other script exits at once), one NFL board in a temporary state directory.
// No network, no real key. About a minute (the stopped refresh's check comes round every 15 s).
//   1. leg_fv.json "books" with the 8th value (walked): /api/nba/live-fv passes it through, on an Under too, and counts
//      the legs whose fair has Novig off its top ("top"); the refresh's state has the run's "top" and "novig_unread".
//   2. A board's row carries L.fvtop on that leg (server.js nvLegBooks), and utils/slipview.js draws the small "top".
//   3. The log: one line when a run has Novig off its top, not one a run; a new line at once when an error and an
//      unread sport come; one more when all is well again.
//   4. The refresh stops writing: "[leg-refresh] no run in N s ..." once; and once when it is back.
//   5. The page (Chromium, where Playwright is installed): the "top" tag in the book's cell and in the breakdown,
//      and the count in the header line.
// Expected final line: "ALL LEG REFRESH LOG CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const near = (a, b, e = 1e-9) => typeof a === 'number' && Math.abs(a - b) < e;

const now = Date.now(), starts = now + 6 * 3600e3;
const K = (k, st = starts) => k + '|' + require(require('path').join(__dirname, '..', 'legFair.js')).gameDay(st);   // a prop's key has its game's day (12-22)
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const leg = (id, stat, line, side, p, text) => ({ id, stat, line, side, p, fair: 0, text });
const row = { key: `${U(1)},${U(2)}`, type: 'row', player: 'Isaiah Likely', team: 'BAL', game: 'BAL @ PIT', label: 'U4.5 REC · 51+ YDS',
  r: 0.8, j: 0.4, fair: 150, slip_x: 2.9, ev: 0.12, qk: 100, wager: 250, at: now / 1000 - 60, starts,
  legs: [leg(U(1), 'rec', 4.5, 'under', 0.55, 'U4.5 REC'), leg(U(2), 'yds', 50.5, 'over', 0.5, '51+ YDS')] };
const REC = K('nfl|isaiah likely|rec|4.5'), YDS = K('nfl|isaiah likely|yds|50.5');
// Novig off its catalog on receptions (walked false) beside Kalshi's feed book (true); yards on Novig's walked book
const books = top => ({
  [REC]: { novig: [0.40, 0.44, 0.40, 0.44, 800, 0.4, 350, !top], kalshi: [0.41, 0.43, 0.405, 0.435, 2000, 0.6, 900, true] },
  [YDS]: { novig: [0.48, 0.51, 0.475, 0.515, 3000, 1, 1400, true] } });
const fv = top => ({ legs: { [REC]: { over: 0.42, under: 0.58 }, [YDS]: { over: 0.5, under: 0.5 } }, src: { [REC]: 'kalshi+novig', [YDS]: 'novig' }, books: books(top) });
const done = o => Object.assign({ type: 'done', legs: 2, priced: 2, kept: 0, props: 2, lines: 0, left: 0, started: 0, seconds: 0.01, timed_out: false, errors: [], top: 0, novig_unread: [] }, o);

// leg_refresh.py's place: writes ctl.json's "fv" as leg_fv.json (unless "stop") and prints its "done"
const STUB = `#!/usr/bin/env python3
import json, os, sys, time
if not any(a.endswith("leg_refresh.py") for a in sys.argv[1:]):
    sys.exit(0)
t0 = time.time()
d = os.environ["NBA_DATA_DIR"]
c = json.load(open(os.path.join(d, "ctl.json")))
if not c.get("stop"):
    tmp = os.path.join(d, "leg_fv.json.stub.tmp")
    json.dump(dict(c["fv"], at=t0, read={k: t0 for k in c["fv"]["legs"]}), open(tmp, "w"))
    os.replace(tmp, os.path.join(d, "leg_fv.json"))
print(json.dumps(c["done"]))
`;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leg-log-'));
  const stub = path.join(dir, 'py_stub.py');
  fs.writeFileSync(stub, STUB); fs.chmodSync(stub, 0o755);
  const ctl = o => { const t = path.join(dir, 'ctl.tmp'); fs.writeFileSync(t, JSON.stringify(o)); fs.renameSync(t, path.join(dir, 'ctl.json')); };
  ctl({ fv: fv(true), done: done({ top: 1 }) });
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'nfl:0': { started: now, finished: now, total: 1, done: 1, rows: [row] } }));
  const port = 20000 + Math.floor(Math.random() * 12000);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: stub,
    LEG_REFRESH_S: '1', LEG_LIVE_MAX_S: '3', LEG_FAST: '0', BOOK_PRICES: '0', PUSH: '0',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', PROPHETX_ACCESS_KEY: '', PROPHETX_SECRET_KEY: '', NOVIG_READ_KEY_ID: '', NOVIG_READ_KEY: '',
    DATABASE_URL: '', DISCORD_WEBHOOK_URL: '' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.out = '';
  srv.stdout.on('data', c => { srv.out += c; }); srv.stderr.on('data', c => { srv.out += c; });
  const get = async url => { const r = await fetch(`http://127.0.0.1:${port}${url}`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const lines = re => srv.out.split('\n').filter(l => l.startsWith('[leg-refresh]') && re.test(l));
  const until = async (f, secs) => { for (let i = 0; i < secs * 5; i++) { if (await f()) return true; await sleep(200); } return false; };
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/`); break; } catch (_) { await sleep(200); } }
    // 1. the mark through the API
    let r = null, x = null;
    await until(async () => { r = await get('/api/nba/live-fv?sport=nfl'); x = r.j && (r.j.legs || []).find(L => L.key === REC); return x && x.live && r.j.refresh.last; }, 15);
    const y = r.j && (r.j.legs || []).find(L => L.key === YDS);
    ok(x && x.side === 'under' && near(x.books.novig[0], 0.56) && near(x.books.novig[1], 0.60) && x.books.novig[6] === 350 && x.books.novig[7] === false,
       `1. Live FVs: Novig's book off its top is marked, on the Under's side too (${x && JSON.stringify(x.books.novig)})`);
    ok(x && x.books.kalshi[7] === true && y && y.books.novig[7] === true, '... a walked book is marked walked');
    ok(r.j.top === 1, `... the sport's count of legs with Novig off its top (${r.j.top})`);
    ok(r.j.refresh.last && r.j.refresh.last.top === 1 && Array.isArray(r.j.refresh.last.novig_unread) && !r.j.refresh.last.novig_unread.length,
       `... the refresh's state has the run's top and novig_unread (${JSON.stringify(r.j.refresh.last)})`);
    // 2. the tabs' leg
    r = await get('/api/nba/novig-scan?league=nfl&min=-100');
    const sr = r.j && (r.j.rows || []).find(z => z.key === row.key);
    ok(sr && sr.legs[0].fvtop === true && sr.legs[0].fvb.slice().sort().join() === 'kalshi,novig' && !sr.legs[1].fvtop,
       `2. a board's row: the leg with Novig off its top carries fvtop, the walked one does not (${sr && JSON.stringify(sr.legs.map(L => [L.fvb, L.fvtop]))})`);
    let drawn = '';
    try {   // (as scripts/fv_books_check.js loads the page's scripts)
      const vm = require('vm'), Uf = f => fs.readFileSync(path.join(ROOT, 'public', 'utils', f), 'utf8');
      const win = { legText: t => t, legRank: () => 0 };
      const ctx = vm.createContext({ window: win, navigator: { userAgent: '' }, location: { search: '' }, localStorage: { getItem() { return null; }, setItem() {} },
        document: { addEventListener() {}, getElementById() { return null; }, readyState: 'complete' }, console });
      vm.runInContext(Uf('fmt.js'), ctx); vm.runInContext(Uf('booklogos.js'), ctx);
      vm.runInContext(Uf('slipview.js') + '\nwindow.__legList = legList;', ctx);
      drawn = [win.__legList([{ text: 'A', fair: -110, fvb: ['novig', 'kalshi'], fvtop: true }]), win.__legList([{ text: 'A', fair: -110, fvb: ['novig', 'kalshi'] }])];
    } catch (e) { drawn = 'error: ' + e.message; }
    ok(Array.isArray(drawn) && />top<\/small><\/span>/.test(drawn[0]) && /does not hold this market/.test(drawn[0]) && !/top</.test(drawn[1]),
       `... utils/slipview.js draws a small "top" after the logos, and nothing without it (${Array.isArray(drawn) ? 'drawn' : drawn})`);
    // 3. the log
    await sleep(3500);   // three or so more runs
    let top = lines(/with Novig off its top/);
    ok(top.length === 1 && /full run: 2 priced, 1 with Novig off its top \(not walked\)$/.test(top[0]), `3. Novig off its top: one line, not one a run (${top.length}: ${top[0]})`);
    ctl({ fv: fv(true), done: done({ top: 1, priced: 1, kept: 1, novig_unread: ['nfl'], errors: ["Novig's nfl props were not read: 429 Too Many Requests"] }) });
    ok(await until(() => lines(/Novig unread: nfl/).length, 6), 'an unread sport and an error: said at once');
    const un = lines(/Novig unread: nfl/);
    ok(un.length === 1 && /1 priced, 1 kept at their last read/.test(un[0]) && /errors: Novig's nfl props were not read: 429/.test(un[0]), `... with the kept legs and the error (${un[0]})`);
    r = await get('/api/nba/live-fv?sport=nfl');
    ok(r.j.refresh.last.novig_unread.join() === 'nfl', '... and on the Live FVs answer');
    ctl({ fv: fv(false), done: done({ top: 0 }) });
    ok(await until(() => lines(/no Novig book off its top/).length, 6), 'all well again: said once');
    await sleep(2500);
    ok(lines(/no Novig book off its top/).length === 1 && lines(/full run/).length === 3, `... three lines in all for the three states (${lines(/full run/).length})`);
    r = await get('/api/nba/live-fv?sport=nfl');
    x = (r.j.legs || []).find(L => L.key === REC);
    ok(r.j.top === 0 && x.books.novig[7] === true, 'Live FVs: the count back at 0');

    // 5. the page (before the refresh is stopped)
    ctl({ fv: fv(true), done: done({ top: 1 }) });
    await until(async () => (await get('/api/nba/live-fv?sport=nfl')).j.top === 1, 6);
    let chromium = null;
    try { ({ chromium } = require('playwright')); } catch (_) {}
    if (!chromium) console.log('(no Playwright here: the page is not drawn)');
    else {
      const b = await chromium.launch();
      const pg = await b.newPage({ viewport: { width: 390, height: 844 } });
      const errs = [];
      pg.on('pageerror', e => errs.push(e.message));
      await pg.addInitScript(([a, c]) => { localStorage.setItem('nbaScanKey', a); localStorage.setItem('nbaScanKalshiKey', c); localStorage.setItem('liveFv', JSON.stringify({ sport: 'nfl' })); }, [SCAN, OWNER]);
      await pg.goto(`http://127.0.0.1:${port}/live_fv.html`);
      await pg.waitForSelector('.r', { timeout: 8000 }).catch(() => console.log('(no rows drawn: ' + errs.join('; ') + ')'));
      const tags = await pg.$$eval('.r .bk .tp', es => es.map(e => [e.textContent, e.title, e.closest('.r').textContent.slice(0, 9)]));
      ok(tags.length === 1 && tags[0][0] === 'top' && /top of the book/.test(tags[0][1]) && /^U4\.5 REC/.test(tags[0][2]), `5. the page: "top" in that book's cell alone (${JSON.stringify(tags)})`);
      const cnt = await pg.$eval('#cnt', e => e.textContent);
      ok(/1 with Novig off its top/.test(cnt), `... the count in the header line (${cnt})`);
      await pg.click('.r:has-text("U4.5 REC")');
      const det = await pg.$$eval('.det td .tp', es => es.map(e => e.closest('tr').textContent));
      ok(det.length === 1 && /Novig/.test(det[0]), `... and beside its "At $1k" in the breakdown (${det})`);
      const fit = await pg.$$eval('.r .bk', es => es.every(e => e.scrollWidth <= e.clientWidth + 1));
      ok(fit, '... the cell still fits on a phone');
      ok(!errs.length, `... no page errors (${errs.join('; ')})`);
      if (process.env.LIVE_FV_SHOT) await pg.screenshot({ path: process.env.LIVE_FV_SHOT, fullPage: true });
      await b.close();
    }

    // 4. the refresh stops (its runs write nothing): said once; back: said once
    ctl({ stop: true, done: done({ priced: 0 }) });
    ok(await until(() => lines(/no run in \d+ s: the boards show their passes' own reads/).length, 30), `4. the refresh stopped: "${(lines(/no run in/)[0] || '').slice(0, 90)}"`);
    ctl({ fv: fv(false), done: done({ top: 0 }) });
    ok(await until(() => lines(/running again/).length, 30), '... and when a run is in again');
    ok(lines(/no run in/).length === 1 && lines(/running again/).length === 1, '... each said once');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); console.log(srv.out.slice(-2000)); }
  finally { srv.kill(); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) {} }
  console.log(fails ? `${fails} LEG REFRESH LOG CHECK(S) FAILED` : 'ALL LEG REFRESH LOG CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
