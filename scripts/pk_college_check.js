#!/usr/bin/env node
// The other books' prices under a college game line (Max, 12-9, a CBB card, "Utah State TT o79.5 · o164.5", with no line
// under its legs: "still dont see FV from pikkit"; "we need to be smart how we get them, remember?"; "you can do mutiple
// ask at a time i thought? just cant do same game"). A real server.js, a stand-in Pikkit and Python, no network.
//   1. lineKey.gamePicks reads a college game's markets by Novig's names: "Utah St" is Utah State, "Kansas St" is not
//      Kansas, the spread and moneyline by home / away.
//   2. The read-ahead reads only the college games with a slip at 0% EV or better, only the lines their slips are on,
//      and prices them in shared slips: one pick a game in a slip, never a game's two sides or two lines together.
//   3. The slips' prices land under the legs (L.sharp), each side the right way round, and nothing else on the row moves.
//   4. Where Pikkit leaves picks out of a shared slip, they are asked again one game a slip, and still priced.
//   5. A second round reads no list of markets again (the game's id and list are kept).
// Expected final line: "PK COLLEGE CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const LK = require(path.join(ROOT, 'lineKey'));

// ---- 1. the words
{
  const T = LK.college('Utah State', 'BYU', { 'Utah State': 'Utah State Aggies' });
  const mk = (id, name, disp, outs) => ({ _id: id, name, display_name: disp, outcomes: outs });
  const o = (id, side, v, sdn) => ({ _id: id, name: side, value: v, odds: 1.9, short_display_name: sdn });
  const data = [
    mk('m1', 'spread', 'Spread', [o('s-a', 'away', 6.5, 'Utah St'), o('s-h', 'home', -6.5, 'BYU')]),
    mk('m2', 'total', 'Total Points', [o('t-o', 'over', 164.5), o('t-u', 'under', 164.5)]),
    mk('m3', 'team_total', 'Utah St Aggies Team Total', [o('u-o', 'over', 79.5), o('u-u', 'under', 79.5)]),
    mk('m4', 'moneyline', 'Moneyline', [o('w-a', 'away', null, 'Utah St'), o('w-h', 'home', null, 'BYU')]),
  ];
  const { picks } = LK.gamePicks(data, 'Utah State', 'BYU', T), by = Object.fromEntries(picks.map(p => [p.id, p.key + (p.yes ? '' : '~n')]));
  ok(by['s-h'] === 'cover|BYU|6.5' && by['s-a'] === 'cover|BYU|6.5~n', `the spread by home / away: "BYU -6.5", its No "Utah State +6.5" (${by['s-h']}, ${by['s-a']})`);
  ok(by['t-o'] === 'over||164.5' && by['t-u'] === 'over||164.5~n', 'the game total');
  ok(by['u-o'] === 'tt|Utah State|79.5' && by['u-u'] === 'tt|Utah State|79.5~n', `"Utah St Aggies Team Total" is Utah State's (${by['u-o']})`);
  ok(by['w-h'] === 'win|BYU|0' && by['w-a'] === 'win|Utah State|0', 'the moneyline by home / away');
  const K = LK.college('Kansas', 'Kansas State');
  ok(LK.teamIn('Kansas St Wildcats Team Total', ['Kansas', 'Kansas State'], K) === 'Kansas State' && LK.teamIn('Kansas Jayhawks Team Total', ['Kansas', 'Kansas State'], K) === 'Kansas',
    '"Kansas St" is Kansas State and not Kansas; "Kansas Jayhawks" is Kansas');
  ok(LK.teamIn('Saint Mary\'s Gaels', ['St. Mary\'s', 'Gonzaga'], LK.college('St. Mary\'s', 'Gonzaga')) === 'St. Mary\'s', '"Saint Mary\'s" is "St. Mary\'s"');
}

// ---- the boards: four CBB games, one with no slip at 0% EV or better
const now = Date.now(), starts = now + 3 * 3600e3;
const prob = a => (a > 0 ? 100 / (a + 100) : -a / (-a + 100));
let n = 0;
const leg = (stat, line, side, am, team, text) => ({ id: 'o' + (++n), stat, line, side, p: prob(am), fair: am, width: 0.02, team, half: false, text });
const row = (player, legs, ev) => ({ key: legs.map(L => L.id).join(','), type: 'row', player, team: 'NCAAB', label: legs.map(L => L.text).join(' · '), r: 0.3, j: 0.3, fair: 233, fair_x: 3.33,
  slip_x: 3.6, ev, qk: 0.2, wager: 50, at: now / 1000 - 60, starts, legs });
const GAMES = [['Utah State', 'BYU'], ['Duke', 'UNC'], ['Kansas', 'Kansas State'], ['Ohio', 'Akron']];
const rows = [
  row('Utah State @ BYU', [leg('tt', 79.5, 'over', -115, 'Utah State', 'Utah State TT o79.5'), leg('tot', 164.5, 'over', 100, null, 'o164.5')], 0.106),
  row('Utah State @ BYU', [leg('cover', 6.5, 'over', -110, 'Utah State', 'Utah State +6.5'), leg('tot', 164.5, 'under', 100, null, 'u164.5')], 0.02),
  row('Duke @ UNC', [leg('ml', 0, 'over', -150, 'Duke', 'Duke ML'), leg('tot', 150.5, 'under', -105, null, 'u150.5')], 0.05),
  row('Kansas @ Kansas State', [leg('tt', 70.5, 'over', -110, 'Kansas State', 'Kansas State TT o70.5'), leg('cover', -3.5, 'over', -110, 'Kansas', 'Kansas -3.5')], 0.01),
  row('Ohio @ Akron', [leg('tot', 140.5, 'over', -110, null, 'o140.5'), leg('cover', 2.5, 'over', -110, 'Ohio', 'Ohio +2.5')], -0.04),   // under 0%: not read
];
const board = rs => ({ started: now - 400e3, finished: now - 300e3, total: rs.length, done: rs.length, rows: rs });
const BOARDS = { 'cbb:0': board(rows) };

// ---- a stand-in Pikkit: each game's markets at its lines and the next ones, every pick priced straight
const ASKS = {};
const gid = (a, h) => 'ev-' + (a + '@' + h).toLowerCase().replace(/[^a-z@]/g, '');
const LINES = { 'Utah State@BYU': { tot: 164.5, tt: ['Utah State', 79.5], sp: 6.5 }, 'Duke@UNC': { tot: 150.5, tt: ['Duke', 75.5], sp: -2.5 },
  'Kansas@Kansas State': { tot: 140.5, tt: ['Kansas State', 70.5], sp: -3.5 }, 'Ohio@Akron': { tot: 140.5, tt: ['Ohio', 68.5], sp: 2.5 } };
const SHORT = { 'Utah State': 'Utah St', 'Kansas State': 'Kansas St', BYU: 'BYU', Duke: 'Duke', UNC: 'North Carolina', Kansas: 'Kansas', Ohio: 'Ohio', Akron: 'Akron' };
function markets(a, h) {
  const L = LINES[a + '@' + h], e = gid(a, h);
  const o = (id, side, v, sdn) => ({ _id: e + '|' + id, name: side, value: v, odds: 1.91, short_display_name: sdn });
  const out = [];
  for (const d of [0, 1]) {   // its line and the next one up: only the slips' line is to be asked
    out.push({ _id: e + 'sp' + d, name: 'spread', display_name: 'Spread', outcomes: [o('sa' + d, 'away', L.sp + d, SHORT[a]), o('sh' + d, 'home', -(L.sp + d), SHORT[h])] });
    out.push({ _id: e + 'to' + d, name: 'total', display_name: 'Total Points', outcomes: [o('to' + d, 'over', L.tot + d), o('tu' + d, 'under', L.tot + d)] });
    out.push({ _id: e + 'tt' + d, name: 'team_total', display_name: SHORT[L.tt[0]] + ' Team Total', outcomes: [o('uo' + d, 'over', L.tt[1] + d), o('uu' + d, 'under', L.tt[1] + d)] });
  }
  out.push({ _id: e + 'ml', name: 'moneyline', display_name: 'Moneyline', outcomes: [o('wa', 'away', null, SHORT[a]), o('wh', 'home', null, SHORT[h])] });
  return out;
}
const pk = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), sid = String(req.headers.authorization || ''), A = ASKS[sid] || (ASKS[sid] = { log: [], mode: '' });
  const send = (st, j) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  if (u.pathname === '/login/validate') return send(200, { region_code: 'KS' });
  if (u.pathname === '/user/bets/filters' || u.pathname === '/user/bets') return send(200, []);
  if (u.pathname === '/events/search') {
    const q = (u.searchParams.get('q') || '').toLowerCase(); A.log.push({ kind: 'search', q });
    return send(200, GAMES.filter(([a, h]) => a.toLowerCase() === q || h.toLowerCase() === q).map(([a, h]) => ({ _id: gid(a, h), start_time: new Date(starts).toISOString(), name: a + ' @ ' + h })));
  }
  if (u.pathname.startsWith('/event/odds/')) {
    const ev = decodeURIComponent(u.pathname.split('/').pop()), g = GAMES.find(([a, h]) => gid(a, h) === ev); A.log.push({ kind: 'odds', ev });
    return send(g ? 200 : 404, g ? markets(g[0], g[1]) : {});
  }
  if (u.pathname === '/betslip') {
    let body = ''; req.on('data', c => { body += c; });
    return req.on('end', () => {
      const ids = (JSON.parse(body || '{}').outcomes || []).map(o => String(o.outcome_id)), evs = [...new Set(ids.map(id => id.split('|')[0]))];
      A.log.push({ kind: 'slip', ids });
      // 'drop': a slip of several games prices the first game's pick alone
      const priced = A.mode === 'drop' && evs.length > 1 ? ids.filter(id => id.startsWith(evs[0] + '|')) : ids;
      // FanDuel: 0.55 on a Yes side (an Over, a home pick), 0.50 on the other; DraftKings the same less 0.02
      const q = id => (/\|(to|uo|sh)\d$|\|wh$/.test(id) ? 0.55 : 0.5);
      send(200, { straight: priced.map(id => ({ outcome_id: id, options: [{ institution_name: 'FanDuel', odds: 1 / q(id) }, { institution_name: 'DraftKings', odds: 1 / (q(id) - 0.02) }, { institution_name: 'Novig', odds: 2 }] })),
        parlay: { odds: 50, options: [{ institution_name: 'FanDuel', odds: 50 }] } });
    });
  }
  send(200, []);
});

let PORT = 20000 + Math.floor(Math.random() * 20000);
function boot(sid, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-college-'));
  const files = { 'novig_scan_boards.json': BOARDS, 'pikkit_session.json': { sid, at: now, backfilled: now, lgv: 5, books: {}, leagues: {} }, 'pikkit_limits.json': { hold: 0, cap: 900, capAt: now, n429: 0, at429: 0, sent: [] } };
  for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(++PORT), NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '',
    DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0', PIKKIT_API: 'http://127.0.0.1:' + pk.address().port, PIKKIT_SYNC_MIN: '600',
    PIKKIT_AHEAD_MIN: '0.1', PIKKIT_MAX_5MIN: '900', PIKKIT_GAP_MS: '20', PIKKIT_BG_GAP_MS: '20', PIKKIT_LINES_TTL_MIN: '0.05' }, extra || {});
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'BOOK_PRICES']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.dir = dir; p.port = PORT;
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(p) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${p.port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start:\n' + p.out.slice(-2000)); }
async function rowsOf(p) {
  const r = await fetch(`http://127.0.0.1:${p.port}/api/nba/novig-scan?league=cbb`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } });
  return ((await r.json()).rows || []);
}
const stop = p => { if (p) { p.kill('SIGKILL'); fs.rmSync(p.dir, { recursive: true, force: true }); } };
const rounds = p => (p.out.match(/college: \d+ of \d+ games priced/g) || []).length;
async function until(p, k, ms) { const t = Date.now(); while (rounds(p) < k && Date.now() - t < ms) await sleep(200); }

(async () => {
  await new Promise(r => pk.listen(0, '127.0.0.1', r));
  const A = boot('sid-a'), B = boot('sid-b');
  ASKS['sid-b'] = { log: [], mode: 'drop' };
  try {
    await Promise.all([up(A), up(B)]);
    await Promise.all([until(A, 1, 40000), until(B, 1, 40000)]);
    const la = ASKS['sid-a'].log, slips = la.filter(x => x.kind === 'slip');
    // ---- 2. what was asked
    ok(!la.some(x => x.kind === 'odds' && /ohio/.test(x.ev)) && !la.some(x => x.kind === 'search' && /ohio|akron/.test(x.q)), 'Ohio @ Akron (its slip under 0% EV) is not read');
    ok(la.filter(x => x.kind === 'odds').length === 3, `each of the three games' list of markets read once (${la.filter(x => x.kind === 'odds').length})`);
    const ev = id => id.split('|')[0];
    ok(slips.length > 0 && slips.every(s => new Set(s.ids.map(ev)).size === s.ids.length), 'one pick a game in each slip: never two of one game');
    ok(slips.some(s => new Set(s.ids.map(ev)).size >= 3), `a slip holds several games' picks (${slips.map(s => s.ids.length).join(', ')})`);
    const all = slips.flatMap(s => s.ids);
    ok(all.every(id => /\|(to|tu|uo|uu|sa|sh)0$|\|w[ah]$/.test(id)), 'only the slips\' own lines asked: never the next line up');
    // Utah State: tt, tot, cover (2 sides each); Duke: ml, tot; Kansas: tt, cover = 4 + 2 + ... picks: 6 + 4 + 4 = 14; 6 slots
    ok(slips.length === 6 && all.length === 14, `6 slips for 14 picks of 3 games (${slips.length} slips, ${all.length} picks); a game a slip would be ${3 * 2}+`);
    // ---- 3. under the legs
    const ra = await rowsOf(A), by = Object.fromEntries(ra.map(r => [r.label, r])), s = (lbl, i) => by[lbl] && by[lbl].legs[i].sharp;
    const tt = s('Utah State TT o79.5 · o164.5', 0), ov = s('Utah State TT o79.5 · o164.5', 1), un = s('Utah State +6.5 · u164.5', 1), dog = s('Utah State +6.5 · u164.5', 0);
    ok(tt && tt.books.fd.join() === '-122,-100' && tt.fv.dk, `Utah State TT o79.5: FD and DK under it, the Over first (${tt && tt.books.fd})`);
    ok(ov && ov.books.fd.join() === '-122,-100' && un && un.books.fd.join() === '-122,-100', 'o164.5 and u164.5: one line, the page picks the side');
    ok(dog && dog.books.fd.join() === '-100,-122', `"Utah State +6.5": the No of "BYU -6.5", turned round (${dog && dog.books.fd})`);
    const ml = s('Duke ML · u150.5', 0), ks = s('Kansas State TT o70.5 · Kansas -3.5', 0), kc = s('Kansas State TT o70.5 · Kansas -3.5', 1);
    ok(ml && ml.books.fd.join() === '-100,-122', `Duke ML, the away team: off UNC's line, turned round (${ml && ml.books.fd})`);
    ok(ks && kc && kc.books.fd.join() === '-100,-122', `Kansas State's team total; "Kansas -3.5" is the away team laying points (${kc && kc.books.fd})`);
    ok(!by['o140.5 · Ohio +2.5'].legs.some(L => L.sharp), 'Ohio @ Akron: nothing under it');
    ok(ra.every(r => rows.find(x => x.key === r.key).ev === r.ev && r.legs.every((L, i) => L.p === rows.find(x => x.key === r.key).legs[i].p)), 'no leg\'s p and no slip\'s EV moved');
    // ---- 4. a Pikkit that prices one game a slip
    const lb = ASKS['sid-b'].log.filter(x => x.kind === 'slip'), rb = await rowsOf(B), bb = Object.fromEntries(rb.map(r => [r.label, r]));
    ok(/not priced whole/.test(B.out) && lb.some(x => new Set(x.ids.map(ev)).size === 1), 'picks left out of a shared slip: asked again one game a slip, and said once in the log');
    ok(['Utah State TT o79.5 · o164.5', 'Duke ML · u150.5', 'Kansas State TT o70.5 · Kansas -3.5'].every(l => bb[l] && bb[l].legs.every(L => L.sharp && L.sharp.fv && L.sharp.fv.fd)),
      'and every leg is still priced');
    // ---- 5. the next round
    const odds1 = la.filter(x => x.kind === 'odds').length, search1 = la.filter(x => x.kind === 'search').length;
    await until(A, 2, 40000);
    ok(rounds(A) >= 2 && la.filter(x => x.kind === 'odds').length === odds1 && la.filter(x => x.kind === 'search').length === search1,
      `a second round: no game searched again, no list of markets read again (${rounds(A)} rounds)`);
  } catch (e) { fails++; console.log('FAIL ' + e.stack); }
  finally { if (fails) console.log(A.out.split('\n').filter(l => /pikkit-game/.test(l)).slice(-8).join('\n')); stop(A); stop(B); pk.close(); }
  console.log(fails ? fails + ' PK COLLEGE CHECK(S) FAILED' : 'PK COLLEGE CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
