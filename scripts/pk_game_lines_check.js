#!/usr/bin/env node
// The other books' prices under a game line, every sport (Max, 12-9, a CBB card, "Utah State TT o79.5 · o164.5", with no
// line under its legs: "still dont see FV from pikkit"; "we need to be smart how we get them, remember?"; "you can do
// mutiple ask at a time i thought? just cant do same game"; "add all sports that we have"). A real server.js, a stand-in
// Pikkit and Python, no network.
//   1. lineKey.gamePicks reads a college game's markets by Novig's names: "Utah St" is Utah State, "Kansas St" is not
//      Kansas, the spread and moneyline by home / away.
//   2. The read-ahead reads only the games with a slip at 0% EV or better, only the lines their slips are on, and
//      prices them in shared slips: one pick a game in a slip, never a game's two sides or two lines together.
//   3. The slips' prices land under the legs (L.sharp), each side the right way round, and nothing else on the row moves:
//      CBB; the NFL (a player's slip whose game is in its leg's words: "DAL @ SEA Under 45.5", "SEA moneyline");
//      the NBA (a Kalshi player + line slip, the game off its event ticker; a Novig game row by its line keys); the NHL
//      (a game row: ML, puck line, team total); soccer (its goals total beside Pinnacle's sharp mark, in obk; corners
//      at the same number are not read as goals; its 3-way moneyline not read).
//   4. Where Pikkit leaves picks out of a shared slip, they are asked again one game a slip, and still priced.
//   5. A second round reads no list of markets again (the game's id and list are kept).
// Expected final line: "PK GAME LINES CHECKS PASS"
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

// ---- the boards: four CBB games (one with no slip at 0% EV or better), and a game of each other sport
const now = Date.now(), starts = now + 3 * 3600e3;
const prob = a => (a > 0 ? 100 / (a + 100) : -a / (-a + 100));
let n = 0;
const leg = (stat, line, side, am, team, text, more) => Object.assign({ id: 'o' + (++n), stat, line, side, p: prob(am), fair: am, width: 0.02, team, half: false, text }, more || {});
const row = (player, legs, ev, more) => Object.assign({ key: legs.map(L => L.id).join(','), type: 'row', player, team: 'NCAAB', label: legs.map(L => L.text).join(' · '), r: 0.3, j: 0.3, fair: 233, fair_x: 3.33,
  slip_x: 3.6, ev, qk: 0.2, wager: 50, at: now / 1000 - 60, starts, legs }, more || {});
const rows = [
  row('Utah State @ BYU', [leg('tt', 79.5, 'over', -115, 'Utah State', 'Utah State TT o79.5'), leg('tot', 164.5, 'over', 100, null, 'o164.5')], 0.106),
  row('Utah State @ BYU', [leg('cover', 6.5, 'over', -110, 'Utah State', 'Utah State +6.5'), leg('tot', 164.5, 'under', 100, null, 'u164.5')], 0.02),
  row('Duke @ UNC', [leg('ml', 0, 'over', -150, 'Duke', 'Duke ML'), leg('tot', 150.5, 'under', -105, null, 'u150.5')], 0.05),
  row('Kansas @ Kansas State', [leg('tt', 70.5, 'over', -110, 'Kansas State', 'Kansas State TT o70.5'), leg('cover', -3.5, 'over', -110, 'Kansas', 'Kansas -3.5')], 0.01),
  row('Ohio @ Akron', [leg('tot', 140.5, 'over', -110, null, 'o140.5'), leg('cover', 2.5, 'over', -110, 'Ohio', 'Ohio +2.5')], -0.04),   // under 0%: not read
];
// the NFL: Novig's player slip, the game named only in a leg's words; its moneyline leg's side is "under" (the market's second)
const nfl = row('Dak Prescott', [leg('ptd', 1.5, 'under', -120, undefined, 'U1.5 PASS TD'), leg('over', 45.5, 'under', -105, undefined, 'DAL @ SEA Under 45.5'),
  leg('win', 0, 'under', 120, undefined, 'SEA moneyline'), leg('cover', 3.5, 'over', -110, undefined, 'DAL -3.5')], 0.03, { team: 'DAL' });
// the NBA: Kalshi's player + line slip, its game only in the event ticker (BOS @ ATL); and a Novig game row by line keys
const nbaline = row('Jalen Johnson', [leg('pra', 39.5, 'over', -110, undefined, '40+ pts + reb + ast'), leg('cover', 4.5, 'under', -110, undefined, 'ATL +4.5', { yes: false }),
  leg('tot', 227.5, 'over', -110, undefined, 'Over 227.5', { yes: true })], 0.04, { team: 'ATL', event: '26DEC08BOSATL', book: 'kalshi' });
const nbagame = row('SAS @ DAL', [leg('tt', 108.5, 'over', -108, undefined, 'DAL over 108.5', { lk: 'tt|DAL|108.5' }), leg('ml', 0, 'over', 110, undefined, 'SAS wins', { lk: 'win|SAS|0' })], 0.02, { team: 'SAS @ DAL' });   // SAS at +110: the books' -100 / -122 within 0.15 of it (BOOK_PRICES_FAR)
// the NHL: a game row
const nhl = row('TB @ EDM', [leg('win', 0, 'over', 110, 'TB', 'TB ML'), leg('p15', 1.5, 'over', 160, 'EDM', 'EDM -1.5'), leg('tt', 3.5, 'over', -110, 'TB', 'TB team total Over 3.5')], 0.05, { team: 'TB @ EDM' });
// soccer: "HOME v AWAY", Pinnacle's sharp mark on every leg
const soc = row('Arsenal v Chelsea', [leg('ml', 0, 'over', -150, undefined, 'Arsenal win', { sharp: true }), leg('tot', 2.5, 'over', -110, undefined, 'Over 2.5', { sharp: true }),
  leg('ctot', 9.5, 'over', -110, undefined, 'O9.5 total corners', { sharp: true })], 0.06, { team: 'EPL' });
const board = rs => ({ started: now - 400e3, finished: now - 300e3, total: rs.length, done: rs.length, rows: rs });
const BOARDS = { 'cbb:0': board(rows), 'nfl:0': board([nfl]), 'kalshinbaline:0': board([nbaline]), 'nbateam:0': board([nbagame]), 'nhllines:0': board([nhl]), 'soccer:0': board([soc]) };

// ---- a stand-in Pikkit: each game's markets at its lines and the next ones, every pick priced straight
const ASKS = {};
const gid = (a, h) => 'ev-' + (a + '@' + h).toLowerCase().replace(/[^a-z@]/g, '');
// each game: away, home, the words Pikkit names each team by (its search finds a game by either), its lines
const G2 = [
  { a: 'Utah State', h: 'BYU', w: ['Utah St', 'BYU'], tot: 164.5, tt: [0, 79.5], sp: 6.5 },
  { a: 'Duke', h: 'UNC', w: ['Duke', 'North Carolina'], s: ['Duke', 'UNC'], tot: 150.5, tt: [0, 75.5], sp: -2.5 },
  { a: 'Kansas', h: 'Kansas State', w: ['Kansas', 'Kansas St'], tot: 140.5, tt: [1, 70.5], sp: -3.5 },
  { a: 'Ohio', h: 'Akron', w: ['Ohio', 'Akron'], tot: 140.5, tt: [0, 68.5], sp: 2.5 },
  { a: 'DAL', h: 'SEA', w: ['Dallas Cowboys', 'Seattle Seahawks'], s: ['Cowboys', 'Seahawks'], tot: 45.5, tt: [1, 21.5], sp: -3.5 },
  { a: 'BOS', h: 'ATL', w: ['Boston Celtics', 'Atlanta Hawks'], s: ['Celtics', 'Hawks'], tot: 227.5, tt: [1, 111.5], sp: -4.5 },
  { a: 'SAS', h: 'DAL', w: ['San Antonio Spurs', 'Dallas Mavericks'], s: ['Spurs', 'Mavericks'], tot: 224.5, tt: [1, 108.5], sp: -8.5 },
  { a: 'TB', h: 'EDM', w: ['Tampa Bay Lightning', 'Edmonton Oilers'], s: ['Lightning', 'Oilers'], tot: 6.5, tt: [0, 3.5], sp: 1.5, ttw: 'Total Goals', spw: 'Puck Line' },
  { a: 'Chelsea', h: 'Arsenal', w: ['Chelsea FC', 'Arsenal FC'], s: ['Chelsea', 'Arsenal'], tot: 2.5, tt: [1, 1.5], sp: 0.5, soccer: true },
];
const GAMES = G2.map(g => [g.a, g.h]);
const searchHits = q => G2.filter(g => (g.s || [g.a, g.h]).concat([g.a, g.h]).some(x => x.toLowerCase() === q));
function markets(a, h) {
  const L = G2.find(g => g.a === a && g.h === h), e = gid(a, h);
  const o = (id, side, v, sdn) => ({ _id: e + '|' + id, name: side, value: v, odds: 1.91, short_display_name: sdn });
  const out = [];
  for (const d of [0, 1]) {   // its line and the next one up: only the slips' line is to be asked
    out.push({ _id: e + 'sp' + d, name: 'spread', display_name: L.spw || 'Spread', outcomes: [o('sa' + d, 'away', L.sp + d, L.w[0]), o('sh' + d, 'home', -(L.sp + d), L.w[1])] });
    out.push({ _id: e + 'to' + d, name: 'total', display_name: 'Total Points', outcomes: [o('to' + d, 'over', L.tot + d), o('tu' + d, 'under', L.tot + d)] });
    out.push({ _id: e + 'tt' + d, name: 'team_total', display_name: L.w[L.tt[0]] + ' ' + (L.ttw ? L.ttw : 'Team Total'), outcomes: [o('uo' + d, 'over', L.tt[1] + d), o('uu' + d, 'under', L.tt[1] + d)] });
  }
  if (L.soccer) {   // corners at the goals' number, priced apart (0.70): never to be read as the goals total
    out.push({ _id: e + 'cr', name: 'total_corners', display_name: 'Total Corners', outcomes: [o('co0', 'over', L.tot), o('cu0', 'under', L.tot)] });
    out.push({ _id: e + 'mr', name: 'match_result', display_name: 'Match Result', outcomes: [o('wa', 'away', null, L.w[0]), o('wh', 'home', null, L.w[1]), o('wd', 'draw', null, 'Draw')] });
  } else out.push({ _id: e + 'ml', name: 'moneyline', display_name: 'Moneyline', outcomes: [o('wa', 'away', null, L.w[0]), o('wh', 'home', null, L.w[1])] });
  return out;
}
const pk = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), sid = String(req.headers.authorization || ''), A = ASKS[sid] || (ASKS[sid] = { log: [], mode: '' });
  const send = (st, j) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  if (u.pathname === '/login/validate') return send(200, { region_code: 'KS' });
  if (u.pathname === '/user/bets/filters' || u.pathname === '/user/bets') return send(200, []);
  if (u.pathname === '/events/search' && process.env.PK_EMPTY_EVENTS === '1') return send(200, []);   // 12-9: Pikkit's answer all day
  if (u.pathname === '/search' && process.env.PK_EMPTY_EVENTS === '1') {
    const q = (u.searchParams.get('q') || '').toLowerCase(); A.log.push({ kind: 'search', q });
    return send(200, { players: [{ _id: 'p1', name: 'Someone' }], events: searchHits(q).map(g => ({ _id: gid(g.a, g.h), home_team: g.w[1], away_team: g.w[0], start_time: new Date(starts).toISOString() })) });
  }
  if (u.pathname === '/events/search') {
    const q = (u.searchParams.get('q') || '').toLowerCase(); A.log.push({ kind: 'search', q });
    return send(200, searchHits(q).map(g => ({ _id: gid(g.a, g.h), start_time: new Date(starts).toISOString(), name: g.w[0] + ' @ ' + g.w[1] })));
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
      const q = id => (/\|c[ou]0$/.test(id) ? 0.7 : /\|(to|uo|sh)\d$|\|wh$/.test(id) ? 0.55 : 0.5);
      send(200, { straight: priced.map(id => ({ outcome_id: id, options: [{ institution_name: 'FanDuel', odds: 1 / q(id) }, { institution_name: 'DraftKings', odds: 1 / (q(id) - 0.02) }, { institution_name: 'Novig', odds: 2 }] })),
        parlay: { odds: 50, options: [{ institution_name: 'FanDuel', odds: 50 }] } });
    });
  }
  send(200, []);
});

let PORT = 20000 + Math.floor(Math.random() * 12000);
function boot(sid, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-game-lines-'));
  const files = { 'novig_scan_boards.json': BOARDS, 'pikkit_session.json': { sid, at: now, backfilled: now, lgv: 5, books: {}, leagues: {} }, 'pikkit_limits.json': { hold: 0, cap: 900, capAt: now, n429: 0, at429: 0, sent: [] } };
  for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(++PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '',
    DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0', PIKKIT_API: 'http://127.0.0.1:' + pk.address().port, PIKKIT_SYNC_MIN: '600',
    PIKKIT_AHEAD_MIN: '0.1', PIKKIT_MAX_5MIN: '900', PIKKIT_GAP_MS: '20', PIKKIT_BG_GAP_MS: '20', PIKKIT_LINES_TTL_MIN: '0.05' }, extra || {});
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'BOOK_PRICES']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.dir = dir; p.port = PORT; p.env0 = env;
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
// the same state directory started again (a redeploy)
function again(p0, extra) {
  const env = Object.assign({}, p0.env0, { PORT: String(++PORT) }, extra || {});
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.dir = p0.dir; p.port = PORT;
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(p) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${p.port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start:\n' + p.out.slice(-2000)); }
async function rowsOf(p, lg) {
  const r = await fetch(`http://127.0.0.1:${p.port}/api/nba/novig-scan?league=${lg || 'cbb'}`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } });
  return ((await r.json()).rows || []);
}
const stop = p => { if (p) { p.kill('SIGKILL'); fs.rmSync(p.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } };
const rounds = p => (p.out.match(/pikkit-game\] \d+ of \d+ games priced/g) || []).length;
async function until(p, k, ms) { const t = Date.now(); while (rounds(p) < k && Date.now() - t < ms) await sleep(200); }

(async () => {
  await new Promise(r => pk.listen(0, '127.0.0.1', r));
  const A = boot('sid-a'), B = boot('sid-b'); let C = null;
  ASKS['sid-b'] = { log: [], mode: 'drop' };
  try {
    await Promise.all([up(A), up(B)]);
    await Promise.all([until(A, 1, 40000), until(B, 1, 40000)]);
    const la = ASKS['sid-a'].log, slips = la.filter(x => x.kind === 'slip');
    // ---- 2. what was asked
    ok(!la.some(x => x.kind === 'odds' && /ohio/.test(x.ev)) && !la.some(x => x.kind === 'search' && /ohio|akron/.test(x.q)), 'Ohio @ Akron (its slip under 0% EV) is not read');
    ok(la.filter(x => x.kind === 'odds').length === 8, `each of the eight games' list of markets read once (${la.filter(x => x.kind === 'odds').length})`);
    const ev = id => id.split('|')[0];
    ok(slips.length > 0 && slips.every(s => new Set(s.ids.map(ev)).size === s.ids.length), 'one pick a game in each slip: never two of one game');
    ok(slips.some(s => new Set(s.ids.map(ev)).size >= 3), `a slip holds several games' picks (${slips.map(s => s.ids.length).join(', ')})`);
    const all = slips.flatMap(s => s.ids);
    ok(all.every(id => /\|(to|tu|uo|uu|sa|sh)0$|\|w[ah]$/.test(id)), 'only the slips\' own lines asked: never the next line up');
    ok(!all.some(id => /arsenal.*\|(w[ahd]|c[ou]0)$/.test(id)), 'soccer: no moneyline, no corners asked');
    // picks: Utah State 6, Duke 4, Kansas 4, DAL@SEA 6, BOS@ATL 4, SAS@DAL 4, TB@EDM 6, Arsenal 2 = 36; 6 slots, the
    // fullest of 8 games in 2 slips of 10 at most: 6 slots, each one or two slips
    ok(all.length === 36 && slips.length <= 8, `${all.length} picks of 8 games in ${slips.length} slips; a game a slip would be 16 or more`);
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
    const one = async lg => (await rowsOf(A, lg))[0], fd = x => x && x.books && x.books.fd && x.books.fd.join();
    const rn = await one('nfl'), rk = await one('kalshinbaline'), rg = await one('nbateam'), rh = await one('nhllines'), rs = await one('soccer');
    ok(rn && !rn.legs[0].sharp && fd(rn.legs[1].sharp) === '-122,-100' && fd(rn.legs[2].sharp) === '-100,-122' && fd(rn.legs[3].sharp) === '-100,-122',
      `NFL: Dak's slip, the game in its leg's words: the Under 45.5 (Over first), "SEA moneyline" (side "under": SEA's read second), "DAL -3.5" (${rn && rn.legs.slice(1).map(L => fd(L.sharp)).join(' | ')})`);
    ok(rk && !rk.legs[0].sharp && fd(rk.legs[1].sharp) === '-100,-122' && fd(rk.legs[2].sharp) === '-122,-100',
      `NBA: Kalshi's player + line slip, BOS @ ATL off its ticker: "ATL +4.5" read second, the total (${rk && rk.legs.slice(1).map(L => fd(L.sharp)).join(' | ')})`);
    ok(rg && fd(rg.legs[0].sharp) === '-122,-100' && fd(rg.legs[1].sharp) === '-100,-122', `NBA: a game row by its line keys, read in the same round (${rg && rg.legs.map(L => fd(L.sharp)).join(' | ')})`);
    ok(rh && fd(rh.legs[0].sharp) === '-100,-122' && fd(rh.legs[1].sharp) === '-122,-100' && fd(rh.legs[2].sharp) === '-122,-100',
      `NHL: TB ML (away), EDM -1.5 (the puck line), "Tampa Bay Lightning Total Goals" as TB's team total (${rh && rh.legs.map(L => fd(L.sharp)).join(' | ')})`);
    ok(rs && rs.legs.every(L => L.sharp === true) && !rs.legs[0].obk && fd(rs.legs[1].obk) === '-122,-100' && !rs.legs[2].obk,
      `soccer: Over 2.5 goals in obk beside Pinnacle's mark, not the corners at 2.5; no moneyline, no corners (${rs && fd(rs.legs[1].obk)})`);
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
    // ---- 6. a redeploy in the middle of a round (12-17: 20 in 100 minutes, and no round kept a line): the lines
    // priced so far are under their legs and in the file, and the server started again asks only the rest
    C = boot('sid-c', { PIKKIT_BG_GAP_MS: '1500', PIKKIT_GAP_MS: '1500' });
    ASKS['sid-c'] = { log: [], mode: '' };
    await up(C);
    const lc = ASKS['sid-c'].log, gslips = l => l.filter(x => x.kind === 'slip' && x.ids.every(id => id.startsWith('ev-'))), nslip = () => gslips(lc).length;   // the games' slips, not a player's
    for (let i = 0; i < 600 && nslip() < 3; i++) await sleep(100);
    await sleep(400);
    const mid = Object.fromEntries((await rowsOf(C)).map(r => [r.label, r])), tt6 = mid['Utah State +6.5 · u164.5'];   // its spread is the game's first line asked
    ok(nslip() >= 3 && !rounds(C) && tt6 && tt6.legs.some(L => L.sharp && L.sharp.fv && L.sharp.fv.fd), `mid-round, ${nslip()} slips in: a line with both sides read is under its leg already`);
    C.kill('SIGTERM'); await new Promise(r => C.once('exit', r));
    const total = g => Object.values(g).reduce((a, x) => a + Object.keys(x.lines).length, 0);
    const kept = JSON.parse(fs.readFileSync(path.join(C.dir, 'pikkit_game_lines.json'), 'utf8')), kg = Object.values(kept), keptN = total(kept), mark = lc.length;
    ok(kg.length && kg.every(g => g.part && Object.keys(g.lines).length), `the stop wrote them: ${keptN} lines of ${kg.length} games kept, each game marked part`);
    const C2 = again(C, { PIKKIT_BG_GAP_MS: '20', PIKKIT_GAP_MS: '20', PIKKIT_LINES_TTL_MIN: '5' });   // a line read seconds ago is not due again
    try {
      await up(C2); await until(C2, 1, 40000);
      const all2 = new Set(gslips(lc.slice(mark)).flatMap(x => x.ids));
      ok(rounds(C2) >= 1 && all2.size > 0 && all2.size <= 36 - 2 * keptN, `started again: the round asks ${all2.size} picks, the lines not kept (36 less the ${keptN} kept lines' two sides)`);
      await sleep(6000);
      const fin = JSON.parse(fs.readFileSync(path.join(C.dir, 'pikkit_game_lines.json'), 'utf8'));
      ok(Object.keys(fin).length === 8 && !Object.values(fin).some(g => g.part) && total(fin) === 18, `and at its end all 18 lines of the 8 games are kept, none marked part (${total(fin)} of ${Object.keys(fin).length})`);
    } finally { C2.kill('SIGKILL'); }
  } catch (e) { fails++; console.log('FAIL ' + e.stack); }
  finally { if (C) stop(C); if (fails) console.log(A.out.split('\n').filter(l => /pikkit-game/.test(l)).slice(-8).join('\n')); stop(A); stop(B); pk.close(); }
  console.log(fails ? fails + ' PK GAME LINES CHECK(S) FAILED' : 'PK GAME LINES CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
