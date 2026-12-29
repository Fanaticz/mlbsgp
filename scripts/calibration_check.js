// The model check (calibration.js, GET /api/calibration, public/calibration.html; Max, 12-18).
// 1. the arithmetic on rows made by hand; 2. made-up seasons with a known truth: a right model reads "in line", an r
// that is too strong reads "too high" while its legs stay in line; 3. the server's route and page.
// No network, no real key. CALIB_PG=postgres://... adds the database part (it makes a database of its own there,
// calib_check_<random>, and drops it at the end), else that part is skipped and said so.
// Expected final line: "ALL CALIBRATION CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const { calibrate } = require('../calibration');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const near = (a, b, e) => Math.abs(a - b) < (e || 1e-4);

const legs2 = who => [{ s: 'pts', l: 20.5, d: 'over', t: who + ' over 20.5 pts' }, { s: 'tpm', l: 2.5, d: 'over', t: who + ' over 2.5 3s' }];
const row = o => Object.assign({ lg: 'nba', day: '20261210', player: 'Ann Able', team: 'AAA', game: 'AAA @ BBB', build: 'pts3', legs: legs2('Ann Able'), res: 'won',
  got: [{ hit: true }, { hit: true }], p: 0.3, r: 0.2, x: 3.6, book: 'kalshi', at: 1000, legs_p: [0.5, 0.5] }, o);

(async () => {
  // ---- 1. by hand ----
  let c = calibrate([
    row(),                                                                   // Ann: won, 30%, Kalshi 3.6x (+8%)
    row({ book: 'novig', x: 3.2, at: 2000, p: 0.32 }),                       // the same slip on Novig, read later: 32%, 3.2x (+2.4%)
    row({ book: 'kalshi', x: 3.0, at: 500, p: 0.2 }),                        // an older Kalshi reading of it: not counted
    row({ player: 'Bob Baker', legs: legs2('Bob Baker'), game: 'CCC @ DDD', res: 'lost', got: [{ hit: true }, { hit: false }], p: 0.1, r: -0.05, x: 12, legs_p: [0.4, 0.3] }),
    row({ player: 'Cy Cole', legs: legs2('Cy Cole'), res: 'void', got: [null, null] }),   // a void: out
    row({ player: 'Di Dunn', legs: legs2('Di Dunn'), res: 'won', p: 0 }),                 // no chance kept: out
  ]);
  ok(c.slips === 4 && c.n === 2, 'four readings of two slips: a void and a slip with no chance are left out, a slip on two books is one');
  ok(c.all.n === 2 && c.all.hit === 1 && near(c.all.pred, 0.21) && near(c.all.real, 0.5) && c.all.games === 2 && c.all.z === null,
    'all: the newest reading stands for a slip (32% and 10%: 21% said, 1 of 2 hit); two games are too few for a z: ' + JSON.stringify(c.all));
  ok(c.byP.length === 2 && c.byP[0].k === '10 to 15%' && c.byP[1].k === '30 to 40%', 'by chance: 10% and 32% in their bands, the empty bands not listed');
  const ev = Object.fromEntries(c.byEv.map(l => [l.k, l]));
  ok(c.byEv.length === 2 && ev['+8% and up'].n === 2 && near(ev['+8% and up'].ev, (0.08 + 0.2) / 2) && near(ev['+8% and up'].roi, 3.6 / 2 - 1) && ev['0 to +3%'].n === 1 && near(ev['0 to +3%'].roi, 2.2),
    'by EV: a slip counts once a book at that book\'s newest price (Kalshi 3.6x at 30%: +8%; Novig 3.2x at 32%: +2.4%; Bob 12x at 10%: +20%), with what a unit on each returned: ' + JSON.stringify(c.byEv.map(l => [l.k, l.n, l.ev, l.roi])));
  const rr = Object.fromEntries(c.byR.map(l => [l.k, l]));
  ok(near(rr['0.20 to 0.35'].indep, 0.25) && near(rr['-0.10 to 0'].indep, 0.12) && rr['All with an r'].n === 2 && near(rr['All with an r'].indep, 0.185),
    'the r: each slip\'s legs multiplied beside our chance (0.5 x 0.5 = 25% against 32%; 0.4 x 0.3 = 12% against 10%)');
  const rp = Object.fromEntries(c.byRPlay.map(l => [l.k, l]));
  ok(rp['0.20 to 0.35'].n === 2 && rp['-0.10 to 0'].n === 1 && near(rp['-0.10 to 0'].ev, 0.2) && rp['0.20 to 0.35'].roi != null,
    'the plays by their r: a slip at 0% EV or better once a book, under its r (' + JSON.stringify(c.byRPlay.map(l => [l.k, l.n, l.ev, l.roi])) + ')');
  { const mk = r => ({ lg: 'nba', day: 'd', player: 'p' + r, res: 'won', p: 0.3, r, x: 3.6, book: 'kalshi', at: 1, legs: [{ t: 'a' + r }, { t: 'b' + r }], legs_p: [0.5, 0.5] });
    const hi = calibrate([mk(0.4), mk(0.6), mk(0.81)]).byR.map(l => l.k).join();
    ok(hi === '0.35 to 0.50,0.50 to 0.70,0.70 and up,All with an r', 'a strong r has its own band (0.70 and up), split from 0.35 and up: ' + hi); }
  ok(c.legs.n === 4 && c.legs.all.hit === 3 && near(c.legs.all.pred, (0.5 + 0.5 + 0.4 + 0.3) / 4), 'legs: four legs, each once though Ann\'s slip was read three times; 3 of 4 hit');
  ok(c.byBuild[0].k === 'nba · pts3' && c.byLegs[0].k === '2 legs' && c.byLg[0].k === 'nba', 'by build, legs and sport');
  { const k = calibrate([row(), row({ player: 'Ed Eads', legs: legs2('Ed Eads'), res: 'lost', got: [null, { hit: false }] }), row({ player: 'Fay Fox', legs: legs2('Fay Fox'), res: 'lost', got: [{ v: 0, hit: null }, { hit: false }] })]);
    ok(k.n === 1 && k.all.hit === 1, 'a lost slip with a leg not found, or pushed, is left out (12-22: the same slip with its other leg won has no result, so only the losses were counted)'); }
  // 12-22: another book's reading of a slip (last: false) is in the EV tables alone
  { const a = row({ book: 'novig', x: 3.2, at: 2000, p: 0.32, last: true }), b = row({ book: 'kalshi', x: 4, at: 1000, p: 0.3, last: false, legs_p: null }), one = calibrate([a]), two = calibrate([a, b]);
    const rest = o => JSON.stringify(Object.assign({}, o, { byEv: 0, byRPlay: 0, plays: 0 })), n = l => l.reduce((t, x) => t + x.n, 0);
    ok(rest(one) === rest(two) && two.slips === 1, 'another book\'s reading of a slip changes no table but the EV ones and the plays, and `slips` counts slips (' + two.slips + ')');
    ok(n(one.byEv) === 1 && n(two.byEv) === 2 && n(two.byRPlay) === 2, 'the EV tables count the slip once a book (' + JSON.stringify(two.byEv.map(l => [l.k, l.n])) + ')');
    ok(calibrate([Object.assign({}, a, { p: 0 }), b]).n === 0, 'a slip whose newest reading has no chance is not stood for by another book\'s'); }
  // 12-26: the plays by themselves, at the price each book first showed at +3%
  { const F = (book, p, x, at) => ({ book, p, x, at });
    const a = row({ p: 0.3, x: 3.0, last: true, firsts: [F('kalshi', 0.3, 4, 100), F('novig', 0.3, 3.5, 200)] });                        // won: +20% on Kalshi, +5% on Novig; -10% by the end
    const twin = row({ at: 900, p: 0.3, x: 3.0, last: true, firsts: [F('kalshi', 0.3, 5, 300)] });                                      // the same slip under another key, later: not counted
    const b = row({ player: 'Bob Baker', legs: legs2('Bob Baker'), game: 'CCC @ DDD', res: 'lost', got: [{ hit: true }, { hit: false }], p: 0.25, x: 4.4, last: true, firsts: [F('kalshi', 0.25, 4.4, 100)] });   // lost, +10% then and at the end
    const n = row({ player: 'Cy Cole', legs: legs2('Cy Cole'), p: 0.3, x: 3, last: true, firsts: null });                               // never a play
    const v = row({ player: 'Di Dunn', legs: legs2('Di Dunn'), res: 'lost', got: [null, { hit: false }], last: true, firsts: [F('kalshi', 0.3, 4, 100)] });   // a leg with no result: out
    const more = row({ book: 'novig', p: 0.3, x: 3.0, last: false, firsts: null });
    const q = calibrate([a, twin, b, n, v, more]), P = q.plays, by = l => l.map(o => [o.k, o.n]).join(' ');
    ok(P.first.n === 3 && P.first.hit === 2 && near(P.first.ev, (0.2 + 0.05 + 0.1) / 3) && near(P.first.roi, (4 + 3.5) / 3 - 1) && P.first.games === 2 && P.first.pm === null && P.first.gz === null,
      'the plays: once a book at the first +3% price, the earlier of two keys; no play, no result: out; two games are too few for a +-: ' + JSON.stringify(P.first));
    ok(P.last.n === 1 && near(P.last.ev, 0.1) && P.last.roi === -1, '... still a play at the last reading: Bob\'s alone: ' + JSON.stringify(P.last));
    ok(by(P.byBook) === 'kalshi,2 novig,1' && by(P.byEv) === '+3 to +8%,1 +8% and up,2' && by(P.byLg) === 'nba,3' && by(P.byBuild) === 'nba · pts3,3', '... by book, EV, sport and build: ' + by(P.byBook) + '; ' + by(P.byEv));
    const bare = calibrate([a, twin, b, n, v, more].map(o => Object.assign({}, o, { firsts: null })));
    ok(JSON.stringify(Object.assign({}, q, { plays: 0 })) === JSON.stringify(Object.assign({}, bare, { plays: 0 })) && bare.plays.first.n === 0, '... and no other table moves with them'); }
  ok(calibrate([]).n === 0 && calibrate([]).plays.first.n === 0 && calibrate(null).all.n === 0, 'no rows: empty tables, no throw');

  // ---- 2. made-up seasons ----
  // Two legs at 50% each. With the two tied at r, both hit 1/4 + asin(r) / (2 pi) of the time (exact).
  let seed = 12345;
  const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const gauss = () => { let t = -6; for (let i = 0; i < 12; i++) t += rnd(); return t; };   // near enough a normal: only its sign and its tie to the other leg are used
  const both = r => 0.25 + Math.asin(r) / (2 * Math.PI);
  const season = (games, trueR, saidR) => {
    const out = [];
    for (let g = 0; g < games; g++) {
      const a = gauss(), b = trueR * a + Math.sqrt(1 - trueR * trueR) * gauss(), h1 = a < 0, h2 = b < 0, who = 'P' + g;
      out.push(row({ day: 'd' + (g % 20), player: who, game: 'G' + g, legs: legs2(who), res: h1 && h2 ? 'won' : 'lost', got: [{ hit: h1 }, { hit: h2 }], p: both(saidR), r: saidR,
        x: 1.05 / both(saidR), legs_p: [0.5, 0.5] }));
    }
    return out;
  };
  c = calibrate(season(3000, 0.3, 0.3));
  ok(c.all.n === 3000 && Math.abs(c.all.z) < 2 && Math.abs(c.legs.all.z) < 2 && near(c.all.real, both(0.3), 0.02),
    'a right model (r 0.3 said, 0.3 true), 3,000 games: in line (z ' + c.all.z + '), the legs too (z ' + c.legs.all.z + ')');
  ok(Math.abs(c.all.real - c.all.pred) < Math.abs(c.all.real - c.byR[0].indep), 'and the result sits nearer our chance than the legs multiplied: the r earns its place');
  c = calibrate(season(3000, 0, 0.5));
  ok(c.all.z <= -2 && Math.abs(c.legs.all.z) < 2, 'an r too strong (0.5 said, none true): the slips read "too high" (z ' + c.all.z + ') while the legs stay in line (z ' + c.legs.all.z + ')');
  ok(c.byEv.length === 1 && c.byEv[0].k === '+3 to +8%' && near(c.byEv[0].ev, 0.05) && c.byEv[0].roi < -0.1, 'and its slips shown at +5% returned ' + Math.round(c.byEv[0].roi * 1000) / 10 + '%');
  // 12-26: the plays' return against the EV shown, on a season with a known truth
  { const S = (n, t, s) => season(n, t, s).map(o => Object.assign(o, { last: true, firsts: [{ book: 'kalshi', p: o.p, x: o.x, at: 1 }] }));
    const right = calibrate(S(3000, 0.3, 0.3)).plays.first, wrong = calibrate(S(3000, 0, 0.5)).plays.first;
    ok(Math.abs(right.gz) < 2 && near(right.ev, 0.05) && Math.abs(right.roi - right.ev) < right.pm, 'plays priced right, shown at +5%: the return is within its +- (' + [right.roi, right.pm, right.gz] + ')');
    ok(wrong.gz <= -2 && wrong.roi < wrong.ev - wrong.pm, 'plays priced too high: the return is past it (' + [wrong.roi, wrong.pm, wrong.gz] + ')');
    const one = S(400, 0.3, 0.3), ten = [];
    for (const o of one) for (let i = 0; i < 10; i++) ten.push(Object.assign({}, o, { legs: o.legs.map(L => Object.assign({}, L, { t: L.t + ' #' + i })) }));
    const a = calibrate(one).plays.first, b = calibrate(ten).plays.first;
    ok(b.n === 4000 && near(a.pm, b.pm, 2e-4) && near(a.gz, b.gz, 0.011), '... ten copies of each in its game: the same +- (' + [a.pm, b.pm] + ')'); }
  // 12-22: ours against no r and against a book's price (calibration.js versus)
  { const V = (l, k) => l.vs.find(o => o.k === k), lo = p => Math.log(p / (1 - p)), un = t => 1 / (1 + Math.exp(-t));
    const h = calibrate([row(), row({ player: 'Bob Baker', legs: legs2('Bob Baker'), game: 'CCC @ DDD', res: 'lost', got: [{ hit: true }, { hit: false }], p: 0.1, legs_p: [0.4, 0.3], x: 8 })]), v = V(h, 'No r');
    ok(near(v.ours, -(Math.log(0.3) + Math.log(0.9)) / 2) && near(v.other, -(Math.log(0.25) + Math.log(0.88)) / 2) && v.z === null && v.w === null, 'the score by hand: 30% won and 10% lost, against 25% and 12%; two games are too few for a z or a share: ' + JSON.stringify(v));
    const right = V(calibrate(season(3000, 0.5, 0.5)), 'No r'), wrong = V(calibrate(season(3000, 0, 0.5)), 'No r');
    ok(right.z >= 2 && right.ours < right.other, 'a right r scores better than no r (z ' + right.z + ')');
    ok(wrong.z <= -2 && wrong.ours > wrong.other, 'an r that is not there scores worse (z ' + wrong.z + ')');
    // what happens is a mix of ours and the price's, `share` ours, the book's cut (0.15 in log-odds) on its price
    const mixed = share => { const out = []; for (let g = 0; g < 20000; g++) { const a = lo(0.3) + 0.5 * gauss(), b = lo(0.3) + 0.5 * gauss(), won = rnd() < un(share * a + (1 - share) * b);
      out.push(row({ player: 'M' + g, game: 'M' + g, legs: legs2('M' + g), res: won ? 'won' : 'lost', got: [{ hit: won }, { hit: won }], p: un(a), x: 1 / un(b + 0.15), book: 'novig' })); } return V(calibrate(out), 'novig'); };
    for (const t of [1, 0.67, 0]) { const m = mixed(t); ok(Math.abs(m.w - t) <= 1.5 * m.pm && m.pm < 0.12, 'a book\'s price, our true share ' + t + ': read as ' + m.w + ' +- ' + m.pm + ' (z ' + m.z + ')'); }
    const s4 = season(400, 0.3, 0.3).map((o, i) => Object.assign(o, { x: 2 + (i % 7) / 2 })), t4 = [];
    for (const o of s4) for (let i = 0; i < 5; i++) t4.push(Object.assign({}, o, { legs: o.legs.map(L => Object.assign({}, L, { t: L.t + ' #' + i })) }));
    const v1 = V(calibrate(s4), 'kalshi'), v5 = V(calibrate(t4), 'kalshi');
    ok(v5.n === 5 * v1.n && near(v1.z, v5.z, 0.011) && near(v1.pm, v5.pm, 0.011), 'each slip five times in its game: the same z and +- (' + [v1.z, v5.z, v1.pm, v5.pm] + ')');
    ok(calibrate([]).vs.length === 0 && V(calibrate([row({ x: null })]), 'kalshi') === undefined, 'no rows, or no price: no line'); }
  // ten slips on one game are not ten bets: the z counts by game
  const one = season(400, 0.3, 0.3), ten = [];
  for (const o of one) for (let i = 0; i < 10; i++) ten.push(Object.assign({}, o, { legs: o.legs.map(L => Object.assign({}, L, { t: L.t + ' #' + i })) }));
  const z1 = calibrate(one).all.z, z10 = calibrate(ten).all.z;
    ok(calibrate(ten).all.n === 4000 && Math.abs(z1) < 2 && near(z1, z10, 0.011), 'each slip copied ten times in its game: ten times the slips, the same z (' + z1 + ', ' + z10 + ')');

  // ---- 3. the server ----
  const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calib-check-')), PORT = 20000 + Math.floor(Math.random() * 12000), SCAN = 'scan-pass-1', OWNER = 'owner-pass-1', READKEY = 'paper-read-key-0123456789';
  let PG = '', pgAdmin = null, pgName = '';
  if (process.env.CALIB_PG) {
    const { Pool } = require('pg');
    pgAdmin = new Pool({ connectionString: process.env.CALIB_PG });
    pgName = 'calib_check_' + require('crypto').randomBytes(4).toString('hex');
    await pgAdmin.query('CREATE DATABASE ' + pgName);
    const u = new URL(process.env.CALIB_PG); u.pathname = '/' + pgName; PG = u.toString();
  }
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB,
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', DATABASE_URL: PG, PAPER_READ_KEY: READKEY }) });
  srv.stdout.on('data', () => {}); srv.stderr.on('data', () => {});
  const call = async (url, keys) => { const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { headers: keys || {} }); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (_) { /* a page */ } return { s: r.status, j, t }; };
  const keys = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch (_) { await sleep(200); } }
    ok((await call('/api/calibration')).s === 403 && (await call('/api/calibration', { 'X-Scan-Key': SCAN })).s === 423, 'GET /api/calibration: refused with no passcode, and with the scanner\'s alone');
    let r = await call('/calibration.html');
    ok(r.s === 200 && r.t.includes('/api/calibration') && r.t.includes('By the EV a slip showed') && r.t.includes('Ours against the price') && r.t.includes('The plays by book'), 'the page is served');
    ok((await call('/open_bets.html')).t.includes('href="calibration.html"'), 'My bets links to it');
    if (!PG) {
      ok((await call('/api/calibration', keys)).s === 503, 'with no database: 503, as Builds');
      console.log('skip the database part (no CALIB_PG)');
    } else {
      const { Pool } = require('pg'), pg = new Pool({ connectionString: PG }); pg.on('error', () => {});   // (a dropped idle connection at the end is not a failure)
      for (let i = 0; i < 50; i++) { try { await pg.query('SELECT 1 FROM scans LIMIT 1'); break; } catch (_) { await sleep(200); } }
      const slip = async (sig, lg, player, res, got, row, when) => (await pg.query(`INSERT INTO slips (sig, day, lg, player, label, kind, legs, starts, res, got, row) VALUES ($1, '20261217', $2, $3, 'x', 'pair', $4, now() - $7::interval, $5, $6, $8) RETURNING id`,
        [sig, lg, player, JSON.stringify([{ stat: 'pts', line: 20.5, side: 'over', p: 0.5, text: player + ' over 20.5 pts', id: 'zz' }, { stat: 'tpm', line: 2.5, side: 'under', p: 0.5, text: player + ' under 2.5 3s' }]), res, got && JSON.stringify(got), when || '1 day', JSON.stringify(row || {})])).rows[0].id;
      const PV = require('../pricingVersion').version(ROOT);
      const scan = (id, ago, book, p, x, r) => pg.query(`INSERT INTO scans (slip, at, board, book, p, x, r, legs_p) VALUES ($1, now() - $2::interval, $3, $4, $5, $6, $7, '{0.5,0.6}')`, [id, ago, book + 'nba', book, p, x, r]);
      const a = await slip('s1', 'nba', 'Ann Able', 'won', [{ v: 22, hit: true }, { v: 1, hit: true }], { build: 'pts3', under: true, game: 'AAA @ BBB' });
      await scan(a, '3 days', 'kalshi', 0.2, 3, 0.2); await scan(a, '30 hours', 'novig', 0.31, 3.5, 0.2); await scan(a, '1 hour', 'kalshi', 0.9, 1.1, 0.2);   // (the last: after the start)
      const b = await slip('s2', 'nhl', 'Bob Baker', 'lost', [{ v: 10, hit: false }, { v: 5, hit: false }], {});
      await scan(b, '2 days', 'kalshi', 0.25, 4.4, null);
      const v = await slip('s3', 'nba', 'Cy Cole', 'void', null, {}); await scan(v, '2 days', 'kalshi', 0.25, 4.4, 0.1);
      const o = await slip('s4', 'nba', 'Di Dunn', 'won', [{ hit: true }, { hit: true }], {}, '90 days'); await scan(o, '91 days', 'kalshi', 0.25, 4.4, 0.1);
      const u = await slip('s5', 'nba', 'Ed Egan', null, null, {}); await scan(u, '2 days', 'kalshi', 0.25, 4.4, 0.1);
      r = await call('/api/calibration?days=14', keys);
      ok(r.s === 200 && r.j.n === 2 && r.j.days === 14 && r.j.lg === 'all' && r.j.all.hit === 1 && near(r.j.all.pred, (0.31 + 0.25) / 2),
        'GET /api/calibration: the two slips settled won or lost in the window, each at its last reading before the start (a void, an open slip and one 90 days old left out): ' + JSON.stringify(r.j.all));
      ok(r.j.byBuild.some(l => l.k === 'nba · pts3:u') && r.j.byBuild.some(l => l.k === 'nhl · pair') && r.j.byLg.length === 2, 'the build off the row (Unders marked), else the slip\'s kind: ' + JSON.stringify(r.j.byBuild.map(l => l.k)));
      ok(r.j.legs.n === 4 && r.j.legs.all.hit === 2 && near(r.j.legs.all.pred, 0.55) && r.j.byR.length === 2 && near(r.j.byR[0].indep, 0.3), 'the legs\' own chances and hits, and the r\'s table (the slip with no r is not in it)');
      ok(near(r.j.byEv.find(l => l.k === '+8% and up').roi, 3.5 / 2 - 1), 'the EV table at the reading\'s price');
      ok(r.j.slips === 2 && r.j.byEv.reduce((t, l) => t + l.n, 0) === 3 && (r.j.byEv.find(l => l.k === 'under -5%') || {}).n === 1,
        '12-22: Ann\'s slip is in the EV table on Kalshi (20% at 3x) and on Novig, `slips` still 2: ' + JSON.stringify(r.j.byEv.map(l => [l.k, l.n])));
      ok(r.j.byVer.length === 1 && r.j.byVer[0].k === 'before 12-24' && r.j.byVer[0].n === 2, 'readings with no pricing version stand together: ' + JSON.stringify(r.j.byVer.map(l => [l.k, l.n])));
      r = await call('/api/pricing/versions', { 'X-Paper-Key': READKEY });
      ok(r.s === 200 && r.j.now === PV.id && r.j.versions.length === 1 && r.j.versions[0].id === PV.id && r.j.versions[0].files['price.py'] === PV.files['price.py'], 'GET /api/pricing/versions: the one running, with its files: ' + r.j.now);
      r = await call('/api/calibration?days=14&lg=nhl', { 'X-Paper-Key': READKEY });
      ok(r.s === 200 && r.j.n === 1 && r.j.lg === 'nhl' && r.j.all.hit === 0, 'one sport, with the read key');
      // 12-22: a slip's legs listed the other way round on another board: that reading's legs_p kept in the slip's own order
      process.env.DATABASE_URL = PG;
      const SD = require(require('path').join(__dirname, '..', 'scanDb.js'));
      SD.legWords(L => ({ points: 'pts', assists: 'ast' }[L.stat] || L.stat) + '|' + L.line + '|' + L.side);
      const l1 = [{ stat: 'pts', line: 20.5, side: 'over' }, { stat: 'ast', line: 5.5, side: 'under' }], l2 = [{ stat: 'assists', line: 5.5, side: 'under' }, { stat: 'points', line: 20.5, side: 'over' }];
      const N = (board, legs, legs_p) => ({ sig: 'order1', day: '2026-12-22', lg: 'nba', player: 'Flip Flo', legs, starts: Date.now() + 3600e3, at: Date.now(), board, book: board, p: 0.2, x: 4, r: 0.1, legs_p });
      SD.scan(N('kalshi', l1, [0.4, 0.6])); await SD.flush();
      SD.pricing({ id: 'testpv01', commit: 'abc', files: { 'a.py': 'x' }, set: {} });   // 12-24: from here each reading carries the version
      SD.scan(N('novig', l2, [0.61, 0.41])); await SD.flush();
      const pvs = (await pg.query(`SELECT c.board, c.pv FROM scans c JOIN slips s ON s.id = c.slip WHERE s.sig = 'order1' ORDER BY c.board`)).rows.map(x => x.board + ' ' + x.pv).join(', ');
      ok(pvs === 'kalshi null, novig testpv01', 'a reading is kept with the pricing version that made it, none before one is given: ' + pvs);
      const hA = await SD.slipsHistory(3), hB = await SD.slipsHistory(3, 60), hC = await SD.slipsHistory(60, 60);
      ok(hA.length === 3 && hA.some(h => h.game === 'AAA @ BBB' && h.build === 'pts3:u' && 'pv' in h.last[0]) && hB.length === 0 && hC.length === 1, `slipsHistory: the build, the game and the version on each; a window that ends days back (${hA.length}, ${hB.length}, ${hC.length})`);
      const rd = await SD.readings(['order1'], Date.now() - 60000, Date.now() + 60000), nv = rd.find(o => o.board === 'novig');
      ok(rd.length === 2 && nv && near(nv.legs_p[0], 0.41) && near(nv.legs_p[1], 0.61) && nv.legs[0].stat === 'pts', 'two boards, the legs in either order: each chance beside its own leg (' + JSON.stringify(nv && nv.legs_p) + ')');
      ok(SD.inOrder([0.1, 0.2], l1, ['x|1|over', 'ast|5.5|under']) === null, '... legs that do not match: none kept');
      // 12-22: each book's last reading before the start, the last with a price for the EV tables; the newest of all stands for the slip
      const e = await slip('s6', 'cbb', 'Fay Fox', 'won', [{ hit: true }, { hit: true }], { build: 'zz' });
      await scan(e, '50 hours', 'kalshi', 0.2, 6, 0.3); await scan(e, '40 hours', 'kalshi', 0.21, 5, 0.3); await scan(e, '39 hours', 'polymarket', 0.22, null, 0.3);
      await scan(e, '35 hours', 'novig', 0.23, 4, 0.3); await scan(e, '30 hours', 'novig', 0.24, null, 0.4); await scan(e, '1 hour', 'prophetx', 0.9, 1.1, 0.3);
      const cr = await SD.calibRows(14, 'cbb'), show = o => [o.book, o.p, o.x, o.last].join(' ');
      ok(cr.map(show).sort().join() === 'kalshi 0.21 5 false,novig 0.23 4 false,novig 0.24  true' && cr.every(o => o.build === 'zz' && o.legs.length === 2 && o.got.length === 2 && Number.isFinite(o.at)),
        'calibRows: the newest reading (no price on it), and each book\'s last with one; not a book never priced, nor one after the start: ' + cr.map(show).join(', '));
      // 12-26: each book's first reading at +3%, on the slip's newest row alone
      await scan(e, '49 hours', 'kalshi', 0.3, 6, 0.3); await scan(e, '48 hours', 'novig', 0.25, 4.12, 0.3); await scan(e, '47 hours', 'prophetx', 0.25, 4.1, 0.3); await scan(e, '2 hours', 'polymarket', 0.5, 9, 0.3);
      const fr = (await SD.calibRows(14, 'cbb')), fx = fr.filter(o => o.firsts);
      ok(fx.length === 1 && fx[0].last === true && fx[0].firsts.map(f => [f.book, f.p, f.x].join(' ')).sort().join() === 'kalshi 0.2 6,novig 0.25 4.12' && fx[0].firsts.every(f => Number.isFinite(f.at)),
        'calibRows: each book\'s first reading at +3% (Kalshi\'s first, not its best; Novig at +3.0% just in; ProphetX at +2.5% and one after the start not): ' + JSON.stringify(fx.map(o => o.firsts)));
      const cc = calibrate(cr);
      ok(cc.slips === 1 && cc.n === 1 && near(cc.all.pred, 0.24) && cc.legs.n === 2 && cc.byEv.reduce((t, l) => t + l.n, 0) === 2 && cc.byEv.map(l => l.k).join() === 'under -5%,+3 to +8%', 'the slip at 24%, its EV at Kalshi\'s 5x (+5%) and Novig\'s 4x (-8%): ' + JSON.stringify(cc.byEv.map(l => [l.k, l.n])));
      // 12-22: the Builds page counts won and lost only where every leg has a result
      const T = { hit: true }, F = { hit: false }, B = [['won', [T, T]], ['lost', [T, F]], ['lost', [null, F]], ['lost', [{ v: 3, hit: null }, F]], ['lost', [F, {}]], ['lost', ['x', F]], ['lost', null], ['lost', []]];
      for (const [i, [res, got]] of B.entries()) await scan(await slip('b' + i, 'cfb', 'B' + i, res, got, { build: 'bb' }), '30 hours', 'kalshi', 0.25, 4.4, 0.1);
      for (const [i, j] of ['null', '{"hit":false}', '3'].entries()) { const id = await slip('bj' + i, 'cfb', 'J' + i, 'lost', null, { build: 'bb' }); await pg.query('UPDATE slips SET got = $2::jsonb WHERE id = $1', [id, j]); await scan(id, '30 hours', 'kalshi', 0.25, 4.4, 0.1); }
      const bs = await SD.buildStats(7, 'cfb'), cw = calibrate(await SD.calibRows(7, 'cfb'));
      ok(bs && bs.length === 1 && bs[0].slips === 11 && bs[0].at3 === 11 && bs[0].won === 1 && bs[0].lost === 6, 'buildStats: a lost slip with a leg of no result is in neither count (1 won, 6 lost of 11); no legs\' results kept (null, empty, not a list) as the model check has it: ' + JSON.stringify(bs));
      ok(cw.n === 7 && cw.all.hit === 1, 'the model check counts the same seven');
      // 12-28 (Max: "Fix all"): a reading taken after the start is in no build's count, nor a shape's; the first day kept is said
      const lt = await slip('late1', 'nhl', 'Lee Late', 'won', [T, T], { build: 'game', shape: 'zz' });
      await scan(lt, '30 hours', 'novig', 0.25, 3.8, 0.1); await scan(lt, '20 hours', 'novig', 0.5, 2.4, 0.1); await scan(lt, '20 hours', 'kalshi', 0.5, 2.4, 0.1);
      const ls = (await SD.buildStats(7, 'nhl')).filter(o => o.build === 'game'), sh = (await SD.shapeStats(7, 'nhl')).filter(o => o.shape === 'zz');
      ok(ls.length === 1 && ls[0].book === 'novig' && ls[0].slips === 1 && ls[0].at3 === 0 && ls[0].best_ev === -5, 'buildStats: -5% before the start and +20% after it is no +3% slip, and a book that priced it only after is not there: ' + JSON.stringify(ls));
      ok(sh.length === 1 && sh[0].at3 === 0 && sh[0].best_ev === -5, 'shapeStats: the same: ' + JSON.stringify(sh));
      const cd = await SD.calibRows(60, 'cbb');
      ok(cd.first === '20261217' && (await SD.calibRows(60, 'zzz')).first === null, 'calibRows: the first game day it holds, whatever days were asked: ' + cd.first);
      // the grader raised a version: which slips it reads again
      const G = async (sig, lg, res, v, note, got) => { const id = await slip(sig, lg, 'P ' + sig, res, got || null, {}); await pg.query('UPDATE slips SET graded_v = $2, note = $3 WHERE id = $1', [id, v, note || null]); return id; };
      const wn = await G('g1', 'cbb', 'won', 2, null, [T, T]), nba = await G('g2', 'nba', 'won', 2, null, [T, T]), na = await G('g3', 'nhl', 'n/a', 2, 'not a leg ESPN gives'), fresh = await G('g4', 'cbb', 'won', 99, null, [T, T]), nf = await G('g5', 'cfb', 'n/a', 2, 'no leg found in a final game');
      await SD.reopenPushes();
      const res = async id => (await pg.query('SELECT res, graded_v FROM slips WHERE id = $1', [id])).rows[0], ids = async lg => (await SD.ungraded(lg)).map(x => x.id);
      ok((await res(wn)).res === 'won' && (await res(nba)).res === 'won' && (await res(na)).res === null && (await res(nf)).res === null, 'a new grader: the slips with no result are opened again, the settled ones keep theirs');
      const cb = await ids('cbb');
      ok(cb.includes(wn) && !cb.includes(fresh) && !(await ids('nba')).includes(nba) && (await ids('nhl')).includes(na) && (await ids('cfb')).includes(nf), 'ungraded: those, and a college slip an older grader settled; not another league\'s, nor one this grader did');
      await SD.grade([{ id: wn, res: 'lost', note: null, got: [T, F] }]);
      ok((await res(wn)).res === 'lost' && !(await ids('cbb')).includes(wn), '... graded again once, and then left alone');
      await SD.end();
      await pg.end();
    }
  } finally {
    srv.kill();
    if (pgAdmin) { await sleep(800); await pgAdmin.query('DROP DATABASE IF EXISTS ' + pgName + ' WITH (FORCE)').catch(() => {}); await pgAdmin.end(); }
  }
  console.log(fails ? `${fails} CALIBRATION CHECK(S) FAILED` : 'ALL CALIBRATION CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
