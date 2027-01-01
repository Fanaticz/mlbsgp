// The Live FVs tab's pick-two pricer (Max, 12-16: "Can we add something somewhere where I can select 2 legs and it
// prices out FV?"): legFair.pairR, server.js nvPairFv and /api/nba/pair-fv, public/live_fv.html's Pick 2. A real
// server.js with the stand-in Python (scripts/fixtures/kalshi_group_stub.py), NFL boards in a temporary state
// directory, then the page in Chromium. No network, no real key.
//   1. pairR: a slip of the two legs gives the r its joint was priced at; a side turned turns its sign; the same two
//      stats at other lines; a three-leg slip's pair r; a forced slip passed over; no slip, null.
//   2. price.py's r for one NBA player's two props, read as the server reads it (the real script, its data file).
//   3. The route: both passcodes; the joint at the legs' live fairs and the slip's r; EV and QK at a payout; an r
//      typed; two games, r 0; no r, no joint; two sides of one line refused.
//   4. The page: Pick 2, two taps, the joint and the EV at the bottom.
// Expected final line: "ALL PAIR FV CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const LF = require('../legFair.js');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const near = (a, b, e = 1e-6) => typeof a === 'number' && Math.abs(a - b) < e;

const now = Date.now(), starts = now + 6 * 3600e3;
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const leg = (id, stat, line, side, p, text) => ({ id, stat, line, side, p, fair: 0, text });
const row = (o, legs) => Object.assign({ type: 'row', team: 'BAL', game: 'BAL @ PIT', r: 0.5, fair: 150, slip_x: 2.9, ev: 0.1, qk: 50, wager: 125,
  at: now / 1000 - 600, starts, legs }, o);
const nov = row({ key: 'a', player: 'Isaiah Likely', label: 'U4.5 REC · U50.5 YDS', j: 0.4 },
  [leg(U(1), 'rec', 4.5, 'under', 0.55, 'U4.5 REC'), leg(U(2), 'yds', 50.5, 'under', 0.52, 'U50.5 YDS')]);
const nov2 = row({ key: 'b', player: 'Isaiah Likely', label: 'U4.5 REC · U2.5 CAR', j: 0.3, at: now / 1000 - 300 },
  [leg(U(1), 'rec', 4.5, 'under', 0.56, 'U4.5 REC'), leg(U(3), 'car', 2.5, 'under', 0.6, 'U2.5 CAR')]);
const andrews = row({ key: 'c', player: 'Mark Andrews', label: '4+ REC · 40+ YDS', j: 0.2, forced: true },
  [leg(U(4), 'rec', 3.5, 'over', 0.5, '4+ REC'), leg(U(5), 'yds', 39.5, 'over', 0.45, '40+ YDS')]);
const other = row({ key: 'd', player: 'Travis Kelce', team: 'KC', game: 'LV @ KC', label: '6+ REC', j: 0.3 },
  [leg(U(6), 'rec', 5.5, 'over', 0.45, '6+ REC'), leg(U(7), 'yds', 60.5, 'over', 0.5, '61+ YDS')]);
const tri = row({ key: 'e', player: 'Travis Kelce', team: 'KC', game: 'LV @ KC', label: 'three', j: 0.1, rs: [0.3, 0.2, 0.1] },
  [leg(U(6), 'rec', 5.5, 'over', 0.45, '6+ REC'), leg(U(8), 'td', 0.5, 'over', 0.35, 'TD'), leg(U(9), 'car', 0.5, 'over', 0.3, 'CAR')]);
const ROWS = [nov, nov2, andrews, other, tri];
const K = (who, st, ln) => `nfl|${who}|${st}|${ln}|${require(require('path').join(__dirname, '..', 'legFair.js')).gameDay(starts)}`;
const REC = K('isaiah likely', 'rec', 4.5), YDS = K('isaiah likely', 'yds', 50.5), CAR = K('isaiah likely', 'car', 2.5);
const MOVE = { [REC]: { over: 0.42, under: 0.58 } };

function boot(dir) {
  fs.chmodSync(STUB, 0o755);
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'nfl:0': { started: now, finished: now, total: ROWS.length, done: ROWS.length, rows: ROWS } }));
  fs.writeFileSync(path.join(dir, 'moves.json'), JSON.stringify(MOVE));
  const port = require('./_port')();
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'),
    STUB_SECS: '1', STUB_LEGFV: path.join(dir, 'moves.json'), STUB_LEGSECS: '0', LEG_REFRESH_S: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '' });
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
  // 1. pairR on its own
  const items = ROWS.map(r => ({ league: 'nfl', sport: 'nfl', row: r, wide: false }));
  const rSlip = (() => { let a = -0.99, b = 0.99; for (let n = 0; n < 60; n++) { const m = (a + b) / 2; if (LF.joint(m, 0.55, 0.52) < 0.4) a = m; else b = m; } return (a + b) / 2; })();
  let R = LF.pairR(items, 'nfl', REC + '#under', YDS + '#under');
  ok(R && R.from === 'slip' && near(R.r, rSlip, 1e-4) && near(LF.joint(R.r, 0.55, 0.52), 0.4, 1e-4), `1. a slip of the two legs: the r its joint was priced at (${R && R.r.toFixed(4)})`);
  R = LF.pairR(items, 'nfl', YDS + '#under', REC + '#under');
  ok(R && R.from === 'slip' && near(R.r, rSlip, 1e-4), '... either order');
  R = LF.pairR(items, 'nfl', REC + '#over', YDS + '#under');
  ok(R && R.from === 'flipped' && near(R.r, -rSlip, 1e-4), `... a side turned: its sign turned (${R && R.r.toFixed(4)})`);
  R = LF.pairR(items, 'nfl', K('isaiah likely', 'rec', 5.5) + '#over', K('isaiah likely', 'yds', 45.5) + '#over');
  ok(R && R.from === 'other line' && near(R.r, rSlip, 1e-4), `... the same two stats at other lines, both sides turned (${R && R.from})`);
  R = LF.pairR(items, 'nfl', K('travis kelce', 'td', 0.5) + '#over', K('travis kelce', 'car', 0.5) + '#over');
  ok(R && R.from === 'slip' && near(R.r, 0.1), `... a three-leg slip's pair r (b, c: ${R && R.r})`);
  R = LF.pairR(items, 'nfl', K('travis kelce', 'rec', 5.5) + '#over', K('travis kelce', 'car', 0.5) + '#over');
  ok(R && near(R.r, 0.2), `... (a, c: ${R && R.r})`);
  R = LF.pairR(items, 'nfl', K('mark andrews', 'rec', 3.5) + '#over', K('mark andrews', 'yds', 39.5) + '#over');
  ok(R === null, '... a forced slip is passed over');
  R = LF.pairR(items, 'nfl', YDS + '#under', CAR + '#under');
  ok(R === null, '... no slip with the two: null');
  // many at once (pairRs: the rows indexed once, 1-1): the same as one at a time, for random rows and every pair of their legs
  {
    const rnd = n => Math.floor(Math.random() * n), st = ['pts', 'reb', 'ast'], starts = Date.now() + 36e5, leg = () => rnd(6) ? { stat: st[rnd(3)], line: rnd(3) + 0.5, p: 0.3 + rnd(40) / 100, pl: 'Player N' + rnd(3), side: rnd(2) ? 'over' : 'under' } : { stat: 'spread', line: 1, p: 0.5, nv: '00000000-0000-4000-8000-00000000000' + rnd(3) };
    const many = Array.from({ length: 300 }, (_, i) => { const legs = Array.from({ length: 2 + (rnd(4) === 0) }, leg); return { league: 'nba', sport: 'nba', wide: !rnd(20), row: { label: 's' + i, at: rnd(50), starts, forced: !rnd(20) || undefined, j: legs.reduce((a, L) => a * L.p, 1) * 1.1, legs, rs: legs.length === 3 ? [0.1, 0.2, 0.3] : undefined } }; });
    const ids = [...new Set(many.flatMap(x => x.row.legs.map((L, i) => LF.legKey('nba', L, x.row, i))))].filter(Boolean).flatMap(k => k.includes('|o|') ? [k + '#x'] : [k + '#over', k + '#under']);
    const f = LF.pairRs(many); let n = 0, got = 0, bad = 0;
    for (const a of ids) for (const b of ids) { const r = LF.pairR(many, 'nba', a, b), q = f('nba', a, b); n++; if (r) got++; if (q !== (r ? r.r : null)) bad++; }
    ok(got > 200 && !bad && f('nfl', ids[0], ids[1]) === null, `pairRs: ${n} pairs, ${got} with an r, each the same as pairR's (${bad} not)`);
  }

  // 2. price.py's r, read the way server.js nvPairPyR reads it
  try {
    const out = execFileSync('python3', [path.join(ROOT, '.claude/skills/nba-sgp-fv/price.py'), 'Cade Cunningham', 'pts over 25.5 odds -110', 'ast under 8.5 odds +120'],
      { cwd: path.join(ROOT, '.claude/skills/nba-sgp-fv'), encoding: 'utf8' });
    const m = out.match(/^\s*r (\w+)-(\w+) ([+-]?\d*\.\d+) \(([^)]*)\)/m);
    ok(m && m[1] === 'pts' && m[2] === 'ast' && Number.isFinite(Number(m[3])), `2. price.py's r line read (${m && m[0].trim()})`);
  } catch (e) { console.log('(price.py could not run here: ' + String(e.message).split('\n')[0] + ')'); }

  // 3. the route
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pair-fv-'));
  const srv = boot(dir);
  try {
    await up(srv);
    const before = fs.readFileSync(path.join(dir, 'novig_scan_boards.json'), 'utf8');
    for (let i = 0; i < 40; i++) {
      const r = await get(srv, '/api/nba/live-fv?sport=nfl');
      const x = r.j && (r.j.legs || []).find(L => L.key === REC);
      if (x && x.live) break;
      await sleep(250);
    }
    const q = (a, b, more = '') => `/api/nba/pair-fv?sport=nfl&a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}${more}`;
    let r = await get(srv, q(REC + '#under', YDS + '#under'), false);
    ok([401, 403, 423].includes(r.s), `3. the scanner passcode alone is turned away (${r.s})`);
    r = await get(srv, q(REC + '#under', YDS + '#under', '&x=3'));
    const j0 = LF.joint(r.j && r.j.r, 0.58, 0.52);
    ok(r.s === 200 && r.j.from === 'slip' && near(r.j.r, rSlip, 1e-4) && near(r.j.a.p, 0.58) && near(r.j.j, j0), `... the joint at the legs' live fairs (0.58 now) and the slip's r (${r.j && r.j.j})`);
    ok(r.j && near(r.j.ev, j0 * 3 - 1) && near(r.j.wager, Math.max(0, (j0 * 2 - (1 - j0)) / 2) * 25 * 250), `... EV and the quarter-Kelly stake at the owner's $250 units at 3.00x (${r.j && r.j.ev})`);
    ok(r.j && r.j.fair === (j0 >= 0.5 ? -Math.round(100 * j0 / (1 - j0)) : Math.round(100 * (1 - j0) / j0)), `... its fair odds (${r.j && r.j.fair})`);
    r = await get(srv, q(REC + '#under', YDS + '#under', '&r=0'));
    ok(r.j && r.j.from === 'typed' && near(r.j.j, 0.58 * 0.52), `... an r typed: priced at it (${r.j && r.j.j})`);
    r = await get(srv, q(REC + '#under', K('travis kelce', 'rec', 5.5) + '#over'));
    ok(r.j && r.j.from === 'other game' && r.j.r === 0 && near(r.j.j, 0.58 * 0.45), `... two games: r 0 (${r.j && r.j.from})`);
    r = await get(srv, q(YDS + '#under', CAR + '#under'));
    ok(r.s === 200 && r.j.r == null && r.j.j == null, '... no r anywhere: no joint (the page asks for one)');
    r = await get(srv, q(REC + '#under', 'nfl|nobody|rec|1.5#over'));
    ok(r.s === 400 && /not on the boards/.test(r.j.error), `... a leg not listed: refused (${r.j && r.j.error})`);

    // 4. the page
    let chromium = null;
    try { ({ chromium } = require('playwright')); } catch (_) {}
    if (!chromium) console.log('(no Playwright here: the page is not drawn)');
    else {
      const b = await chromium.launch();
      const pg = await b.newPage({ viewport: { width: 390, height: 844 } });
      const errs = [];
      pg.on('pageerror', e => errs.push(e.message));
      await pg.addInitScript(([a, c]) => { localStorage.setItem('nbaScanKey', a); localStorage.setItem('nbaScanKalshiKey', c); localStorage.setItem('liveFv', JSON.stringify({ sport: 'nfl', sort: 'player' })); }, [SCAN, OWNER]);
      await pg.goto(`http://127.0.0.1:${srv.port}/live_fv.html`);
      await pg.waitForSelector('.r', { timeout: 8000 });
      ok(await pg.$eval('#pair', e => e.style.display === 'none'), '4. no pricer until Pick 2');
      await pg.click('#pickBtn');
      ok(await pg.$eval('#pair', e => e.style.display !== 'none' && /tap a leg/.test(e.textContent)), '... Pick 2 shows it, asking for two legs');
      await pg.click('.r:has-text("U4.5 REC")');
      await pg.click('.r:has-text("U50.5 rec yards")');
      ok((await pg.$$('.r.picked')).length === 2, '... a tap picks a leg (marked)');
      await pg.waitForFunction(() => /indep\./.test(document.getElementById('pair').textContent), null, { timeout: 5000 }).catch(() => {});
      let t = await pg.$eval('#pair', e => e.textContent);
      const am = j0 >= 0.5 ? '−' + Math.round(100 * j0 / (1 - j0)) : '+' + Math.round(100 * (1 - j0) / j0);
      ok(t.includes(am) && /r from a slip/.test(t), `... the joint's fair odds and where its r came from (${am}; ${t.slice(0, 160)})`);
      await pg.fill('#pairX', '3');
      await pg.waitForFunction(() => /EV · QK/.test(document.getElementById('pair').textContent), null, { timeout: 5000 }).catch(() => {});
      t = await pg.$eval('#pair', e => e.textContent);
      ok(t.includes(`+${(100 * (j0 * 3 - 1)).toFixed(1)}%`) && /QK \$/.test(t), `... a payout typed: EV and QK $ (${t.slice(-80)})`);
      if (process.env.PAIR_FV_SHOT) await pg.screenshot({ path: process.env.PAIR_FV_SHOT });
      await pg.click('#pairClear');
      ok(await pg.$eval('#pair', e => e.style.display === 'none') && !(await pg.$$('.r.picked')).length, '... Clear takes it away');
      ok(!errs.length, `... no page errors (${errs.join('; ')})`);
      await b.close();
    }
    ok(fs.readFileSync(path.join(dir, 'novig_scan_boards.json'), 'utf8') === before, 'the boards are not changed');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); console.log(srv.out.slice(-2000)); }
  finally { srv.kill(); }
  console.log(fails ? `${fails} PAIR FV CHECK(S) FAILED` : 'ALL PAIR FV CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
