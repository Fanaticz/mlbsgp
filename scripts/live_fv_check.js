// The Live FVs tab (Max, 12-15: "Do 1", after the mockup): every leg on a sport's boards, its fair now, the books it
// came from and each book's book on it (server.js nvLiveFv, /api/nba/live-fv; public/live_fv.html). A real server.js,
// a stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py) whose leg refresh writes leg_fv.json
// with a "books" list, two NFL boards in a temporary state directory, then the page in Chromium. No network, no real key.
//   1. Both passcodes are needed.
//   2. One line a leg and side, with how many slips it is on: Likely's U4.5 receptions on both boards counted twice.
//   3. A refreshed leg: its live fair, its books (an Under's turned to its own side), its sources, the pass's fair.
//   4. A leg the refresh didn't price: the boards' own fair, not live, no books.
//   5. The page draws one card for the game, the leg's books in American odds, and its breakdown on a tap.
//   6. Nothing on the boards changes (the page is read only).
// Expected final line: "ALL LIVE FV CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1', READKEY = 'read-key-0123456789';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const near = (a, b, e = 1e-9) => typeof a === 'number' && Math.abs(a - b) < e;

const now = Date.now(), starts = now + 6 * 3600e3;
const K = (k, st = starts) => k + '|' + require(require('path').join(__dirname, '..', 'legFair.js')).gameDay(st);   // a prop's key has its game's day (12-22)
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const leg = (id, stat, line, side, p, text) => ({ id, stat, line, side, p, fair: 0, text });
const nov = { key: `${U(1)},${U(2)}`, type: 'row', player: 'Isaiah Likely', team: 'BAL', game: 'BAL @ PIT', label: 'U4.5 REC · U50.5 YDS',
  r: 0.8, j: 0.4, fair: 150, slip_x: 2.9, ev: 0.12, qk: 100, wager: 250, at: now / 1000 - 600, starts,
  legs: [leg(U(1), 'rec', 4.5, 'under', 0.55, 'U4.5 REC'), leg(U(2), 'yds', 50.5, 'under', 0.52, 'U50.5 YDS')] };
const nov2 = { key: `${U(1)},${U(3)}`, type: 'row', player: 'Isaiah Likely', team: 'BAL', game: 'BAL @ PIT', label: 'U4.5 REC · U2.5 CAR',
  r: 0.2, j: 0.3, fair: 230, slip_x: 3.6, ev: 0.08, qk: 60, wager: 150, at: now / 1000 - 300, starts,
  legs: [leg(U(1), 'rec', 4.5, 'under', 0.56, 'U4.5 REC'), leg(U(3), 'car', 2.5, 'under', 0.6, 'U2.5 CAR')] };
const nov3 = { key: 'K-ANDREWS', type: 'row', player: 'Mark Andrews', team: 'BA', label: '4+ REC', r: 0.1, j: 0.3, fair: 200, slip_x: 3.5, ev: 0.05,
  qk: 40, wager: 100, at: now / 1000 - 200, starts, legs: [leg(U(4), 'rec', 3.5, 'over', 0.5, '4+ receptions')] };   // no game, the team's code another book's
const KEY = K('nfl|isaiah likely|rec|4.5');
// the refresh: receptions read at 0.58 Under (0.42 Over); Novig 40 / 44 on the Over (size 800), Kalshi 41 / 43 (2,000), Polymarket 30 / 45 (wide)
const MOVE = { [KEY]: { over: 0.42, under: 0.58 },
  __books__: { [KEY]: { novig: [0.40, 0.44, 0.395, 0.445, 800, 0.4], kalshi: [0.41, 0.43, 0.405, 0.435, 2000, 0.6], polymarket: [0.30, 0.45, 0.29, 0.46, 50, null] } } };

function boot(dir) {
  fs.chmodSync(STUB, 0o755);
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
    'nfl:0': { started: now, finished: now, total: 2, done: 2, rows: [nov, nov2, nov3] } }));
  fs.writeFileSync(path.join(dir, 'moves.json'), JSON.stringify(MOVE));
  const port = require('./_port')();
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'),
    STUB_SECS: '1', STUB_LEGFV: path.join(dir, 'moves.json'), STUB_LEGSECS: '0', LEG_REFRESH_S: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', PAPER_READ_KEY: READKEY });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.port = port; p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(p) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${p.port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function get(p, url, keys = true) {
  const r = await fetch(`http://127.0.0.1:${p.port}${url}`, { headers: keys ? { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } : { 'X-Scan-Key': SCAN } });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { s: r.status, j };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-fv-'));
  const srv = boot(dir);
  try {
    await up(srv);
    const before = fs.readFileSync(path.join(dir, 'novig_scan_boards.json'), 'utf8');
    let r = await get(srv, '/api/nba/live-fv?sport=nfl', false);
    ok([401, 403, 423].includes(r.s), `1. the scanner passcode alone is turned away (${r.s})`);
    // the read key alone reads it (Max, 12-17: "i'm fine claude reading the FVs"); a wrong one does not, and it opens no other route
    const byKey = async (url, k) => { const q = await fetch(`http://127.0.0.1:${srv.port}${url}`, { headers: { 'x-paper-key': k } }); let j = null; try { j = await q.json(); } catch (_) {} return { s: q.status, j }; };
    let rk = await byKey('/api/nba/live-fv?sport=nfl', READKEY);
    ok(rk.s === 200 && Array.isArray(rk.j && rk.j.legs), `1a. the read key alone reads Live FVs (${rk.s})`);
    // ... and the verify skill's read, each book's last pass (12-24)
    const he = await byKey('/api/nba/health', READKEY), nv = he.j && he.j.books && he.j.books.find(b => b.book === 'novig');
    ok(he.s === 200 && he.j.books.length === 4 && nv.boards.some(b => b.league === 'nfl' && b.finished === now && b.error === null), `1b. the read key alone reads each book's last pass (${he.s}: ${he.j && he.j.books && he.j.books.map(b => b.book).join(', ')})`);
    const hx = await byKey('/api/nba/health', READKEY + 'x');
    ok([401, 403, 423].includes(hx.s) && !(hx.j && hx.j.books), `1b. a wrong key does not (${hx.s})`);
    rk = await byKey('/api/nba/live-fv?sport=nfl', READKEY + 'x');
    ok([401, 403, 423].includes(rk.s), `1b. a wrong read key is turned away (${rk.s})`);
    rk = await byKey('/api/nba/pair-fv?sport=nfl&a=x&b=y', READKEY);
    ok([401, 403, 423].includes(rk.s), `1c. the read key does not open the pick-two pricer (${rk.s})`);
    // the Novig boards' slips for the promo finder (/api/nba/novig-slips): the read key or both passcodes, one game's by its teams
    rk = await byKey('/api/nba/novig-slips?sport=nfl', READKEY);
    const sl = (rk.j && rk.j.slips) || [];
    const s1 = sl.find(z => z.label === 'U4.5 REC · U50.5 YDS');
    ok(rk.s === 200 && sl.length === 2 && s1 && s1.j > 0 && s1.j < 1 && s1.x === 2.9 && s1.r === 0.8 && s1.game === 'BAL @ PIT' &&
       s1.legs.length === 2 && s1.legs[0].id === U(1) && s1.legs[0].who === 'Isaiah Likely' && s1.legs[0].key === KEY && s1.legs[0].side === 'under',
       `1d. the read key reads the Novig slips: two-leg rows with ids, j, r and price (${rk.s}, ${sl.length} slips)`);
    rk = await byKey('/api/nba/novig-slips?sport=nfl&game=SF @ LAC', READKEY);
    ok(rk.s === 200 && rk.j.slips.length === 0, '1e. another game asked for: none of these');
    rk = await byKey('/api/nba/novig-slips?sport=nfl&game=pit', READKEY);
    ok(rk.s === 200 && rk.j.slips.length === 2, '1f. the game by one team\'s code');
    rk = await byKey('/api/nba/novig-slips?sport=nfl', READKEY + 'x');
    r = await get(srv, '/api/nba/novig-slips?sport=nfl', false);
    ok([401, 403, 423].includes(rk.s) && [401, 403, 423].includes(r.s), `1g. a wrong read key and the scanner passcode alone are turned away (${rk.s}, ${r.s})`);
    r = await get(srv, '/api/nba/novig-slips?sport=nfl');
    ok(r.s === 200 && r.j.slips.length === 2, '1h. both passcodes read it too');
    let x = null;
    for (let i = 0; i < 40 && !(x && x.live); i++) {
      await sleep(250);
      r = await get(srv, '/api/nba/live-fv?sport=nfl');
      x = r.j && (r.j.legs || []).find(L => L.key === KEY);
    }
    ok(r.s === 200 && r.j.sport === 'nfl', `the read answered (${r.s})`);
    const legs = (r.j && r.j.legs) || [];
    ok(legs.length === 4, `2. one line a leg and side: Likely's receptions, yards, carries, Andrews' receptions (${legs.length})`);
    const an = legs.find(L => L.who === 'Mark Andrews');
    ok(an && an.game === 'BAL @ PIT', `... a leg whose rows name no game takes it off its start and team ("BA" for BAL: ${an && an.game})`);
    ok(x && x.slips === 2 && x.side === 'under' && x.who === 'Isaiah Likely' && x.game === 'BAL @ PIT', `... receptions on both slips, counted twice (${x && x.slips})`);
    ok(x && x.top.length === 2 && x.top[0].ev === 0.12, '... its slips, best EV first');
    ok(x && x.live && near(x.p, 0.58), `3. a refreshed leg: its live fair, the Under's (${x && x.p})`);
    ok(x && x.read > 0 && r.j.now - x.read < 30, '... read seconds ago');
    ok(x && x.pass && near(x.pass.p, 0.56) && x.pass.board === 'nfl', `... the pass's own fair, the newest board read (${x && x.pass && x.pass.p})`);
    ok(x && x.src.join('+') === 'kalshi+novig', `... the books its fair came from (${x && x.src})`);
    const k = x && x.books.kalshi, n = x && x.books.novig, pm = x && x.books.polymarket;
    ok(k && near(k[0], 0.57, 1e-9) && near(k[1], 0.59, 1e-9) && near(k[2], 0.565) && near(k[3], 0.595) && k[4] === 2000 && k[5] === 0.6,
       `... Kalshi's book turned to the Under's side: 57 / 59 (${k})`);
    ok(n && near(n[0], 0.56) && near(n[1], 0.60) && n[5] === 0.4, `... Novig's: 56 / 60, 40% of the weight (${n})`);
    ok(pm && pm[5] === null, '... Polymarket listed, not counted');
    const y = legs.find(L => L.key === K('nfl|isaiah likely|yds|50.5'));
    ok(y && !y.live && near(y.p, 0.52) && !Object.keys(y.books).length && !y.src.length, `4. a leg the refresh didn't price: the boards' fair, not live, no books (${y && y.p})`);
    ok(r.j.feeds && 'novig' in r.j.feeds && 'kalshi' in r.j.feeds && r.j.refresh && r.j.refresh.on, '... the feeds and the refresh beside it');
    r = await get(srv, '/api/nba/live-fv?sport=nba');
    ok(r.s === 200 && Array.isArray(r.j.legs) && !r.j.legs.length, 'another sport: no legs');

    // 5. the page
    let chromium = null;
    try { ({ chromium } = require('playwright')); } catch (_) {}
    if (!chromium) console.log('(no Playwright here: the page is not drawn)');
    else {
      const b = await chromium.launch();
      const pg = await b.newPage({ viewport: { width: 390, height: 844 } });
      const errs = [];
      pg.on('pageerror', e => errs.push(e.message));
      await pg.addInitScript(([a, c]) => { localStorage.setItem('nbaScanKey', a); localStorage.setItem('nbaScanKalshiKey', c); localStorage.setItem('liveFv', JSON.stringify({ sport: 'nfl' })); }, [SCAN, OWNER]);
      await pg.goto(`http://127.0.0.1:${srv.port}/live_fv.html`);
      pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
      await pg.waitForSelector('.r', { timeout: 8000 }).catch(() => console.log('(no rows drawn: ' + errs.join('; ') + ')'));
      let cards = await pg.$$eval('.card h3', hs => hs.map(h => h.textContent));
      const sub = await pg.$eval('.card .sub', e => e.textContent).catch(() => '');
      ok(cards.length === 2 && cards[0] === 'Isaiah Likely' && /BAL/.test(sub) && /Ravens @ Steelers/.test(sub), `5. by player (the first look): one card for Likely, his team and game under his name (${cards}; ${sub})`);
      const row = await pg.$$eval('.r', rs => rs.map(r => r.textContent));
      ok(row.length === 4 && row.some(t => /^U4\.5 REC/.test(t) && /on 2 slips/.test(t) && /−133−144/.test(t) && /−127−150/.test(t) && /~−122−233/.test(t) && !/[½%]|\d·\d/.test(t)),
         `... the leg in Novig's words off its stat and line, its books in American odds (bid, ask), no cents or percents, the wide one marked ~ (${row[0]})`);
      ok(row.some(t => /^U2\.5 CAR/.test(t)) && row.some(t => /^U50\.5 rec yards/.test(t)), '... every leg worded off its stat, line and side');
      await pg.selectOption('#sort', 'stat');
      cards = await pg.$$eval('.card h3', hs => hs.map(h => h.textContent));
      ok(cards.join(',') === 'YDS,REC,CAR' && true, `by stat: one card a stat (${cards})`);
      await pg.selectOption('#sort', 'game');
      cards = await pg.$$eval('.card h3', hs => hs.map(h => h.textContent));
      ok(cards.length === 1 && cards[0] === 'Ravens @ Steelers', `by game: one card for the game (${cards})`);
      await pg.selectOption('#sort', 'player');
      await pg.click('.r:has-text("U4.5 REC")');
      const det = await pg.$eval('.det', d => d.textContent).catch(() => '');
      ok(/Kalshi/.test(det) && /60%/.test(det) && /Fair \(Under\)/.test(det) && /On slips/.test(det) && /−130\/−147/.test(det) && /wideFair/.test(det) && /was −127 when/.test(det),
         `... a tap opens its books in full, in American odds, what its fair was, and its slips (${det})`);
      ok(!errs.length, `... no page errors (${errs.join('; ')})`);
      if (process.env.LIVE_FV_SHOT) await pg.screenshot({ path: process.env.LIVE_FV_SHOT, fullPage: true });
      await b.close();
    }
    ok(fs.readFileSync(path.join(dir, 'novig_scan_boards.json'), 'utf8') === before, '6. the boards are not changed');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); console.log(srv.out.slice(-2000)); }
  finally { srv.kill(); }
  console.log(fails ? `${fails} LIVE FV CHECK(S) FAILED` : 'ALL LIVE FV CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
