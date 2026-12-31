#!/usr/bin/env node
// BestBook's sportsbook prices in Pikkit's place (bestBook.js, bestBookWorker.js, server.js NV_BB; Max, 12-24: "Let's add
// FVs into app though instead of using Pikkit"). Made-up prices, a stand-in BestBook and Pikkit on this machine, a real
// server.js. No network, no real key. Under half a minute.
//   1. A game made small (shrink): two-way prices alone, the exchanges and the repeated books out, a "+" spread turned
//      round, a moneyline by the team its outcome names, each half's and quarter's lines, no other period's.
//   2. Schools: "Ohio State" is not "Ohio", "Miami (OH)" is not "Miami"; one man under two names in the feed is joined, and
//      a book that prices the two names differently is on neither.
//   3. The server with BESTBOOK_KEY: the note under a prop, a game line, the away moneyline and a college line is
//      BestBook's and says so; the old Pikkit read of the same player is not used; soccer's is still Pikkit's; Pikkit is
//      asked for no NBA player. No p, fair, EV or stake moves. The college line goes to book_lines.json.
//      A half's or quarter's winner where a tie loses (Kalshi's, Polymarket's) reads the team's -0.5; Novig's, where a tie
//      is no bet, reads nothing, and a college one never goes to book_lines.json.
//   4. A stale feed, a refused key and a book gone quiet: nothing shown from them. The key is in no log line.
// Expected final line: "BESTBOOK CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), BB = require('../bestBook.js'), LK = require('../lineKey.js');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py'), KEY = 'made-up-bestbook-key-1234567890', SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const until = async (f, s) => { for (let i = 0; i < s * 5; i++) { if (await f()) return true; await sleep(200); } return false; };

const now = Date.now(), starts = Math.floor(now / 1000) * 1000 + 3 * 3600e3, iso = t => new Date(t).toISOString();
const two = (book, y, n, since) => [{ book, side: 'yes', prob: y, since: since || now - 60e3 }, { book, side: 'no', prob: n, since: since || now - 60e3 }];
const oc = (y, n) => [{ side: 'yes', name: y }, { side: 'no', name: n }];
const prop = (name, type, line, prices, period) => ({ type, period: period || 'full', line, player: { id: 'x', name }, outcomes: oc('Over', 'Under'), prices });
const EVENTS = [
  // (a neutral site: the id has the teams the other way round)
  { id: 'nba:2026-12-24-DAL-SAS', league: 'nba', start: iso(starts), away: { id: 'SAS', name: 'San Antonio Spurs' }, home: { id: 'DAL', name: 'Dallas Mavericks' } },
  { id: 'cbb:2026-12-24-USU-BYU', league: 'cbb', start: iso(starts), away: { id: 'USU', name: 'Utah State' }, home: { id: 'BYU', name: 'BYU' } },
  { id: 'cbb:2026-12-24-UTAH-BYU', league: 'cbb', start: iso(starts), away: { id: 'UTAH', name: 'Utah' }, home: { id: 'BYU', name: 'BYU' } },
  { id: 'nba:2026-12-29-OKC-MIN', league: 'nba', start: iso(starts + 5 * 86400e3), away: { id: 'OKC', name: 'Oklahoma City Thunder' }, home: { id: 'MIN', name: 'Minnesota Timberwolves' } },
  { id: 'nfl:2026-12-25-BUF-DEN', league: 'nfl', start: iso(starts), away: { id: 'BUF', name: 'Buffalo Bills' }, home: { id: 'DEN', name: 'Denver Broncos' } }];
const sp = (period, team, line, them, prices) => ({ type: 'spread', period, team, line, outcomes: oc(`${team} ${line}`, `${them} +${-line}`), prices });
const old = now - 5 * 3600e3;
const LINES = {
  [EVENTS[0].id]: [
    prop('Victor Wembanyama', 'player_points', 24.5, two('fd', 0.56, 0.49).concat(two('dk', 0.55, 0.5), two('kalshi', 0.6, 0.42), two('bally', 0.5, 0.55), two('bov', 0.52, 0.52, old), [{ book: 'mgm', side: 'yes', prob: 0.5, since: now }])),
    prop('Victor Wembanyama', 'player_points', 12.5, two('fd', 0.5, 0.55), '1h'),
    { type: 'moneyline', period: 'full', outcomes: oc('SAS', 'DAL'), prices: two('fd', 0.76, 0.27) },
    { type: 'spread', period: 'full', team: 'DAL', line: 8.5, outcomes: oc('DAL +8.5', 'SAS -8.5'), prices: two('fd', 0.6, 0.45) },
    { type: 'total', period: '1q', line: 54.5, outcomes: oc('Over', 'Under'), prices: two('dk', 0.608, 0.446) },
    { type: 'spread', period: '1q', team: 'DAL', line: 1.5, outcomes: oc('DAL +1.5', 'SAS -1.5'), prices: two('dk', 0.545, 0.5) },
    { type: 'team_total', period: '1h', team: 'SAS', line: 55.5, outcomes: oc('Over', 'Under'), prices: two('dk', 0.55, 0.5) },
    { type: 'team_total', period: '1q', team: 'SAS', line: 27.5, outcomes: oc('Over', 'Under'), prices: two('dk', 0.55, 0.5) },
    { type: 'total', period: '2q', line: 54.5, outcomes: oc('Over', 'Under'), prices: two('fd', 0.3, 0.75) },
    { type: 'total', period: 'm3', line: 14.5, outcomes: oc('Over', 'Under'), prices: two('fd', 0.5, 0.55) },
    prop('Victor Wembanyama', 'player_steals_blocks', 3.5, two('dk', 0.5, 0.55)), prop('Victor Wembanyama', 'player_double_double', 0.5, two('dk', 0.8, 0.25)),
    prop('Victor Wembanyama', 'player_blocks', 2.5, two('dk', 0.5, 0.55)), prop('Victor Wembanyama', 'player_steals', 0.5, two('dk', 0.6, 0.45)),
    { type: 'total', period: 'full', line: 224.5, outcomes: oc('Over', 'Under'), prices: two('pin', 0.5, 0.525) }],
  [EVENTS[1].id]: [{ type: 'moneyline', period: 'full', outcomes: oc('USU', 'BYU'), prices: two('pin', 0.3, 0.74) },
    { type: 'team_total', period: 'full', team: 'USU', line: 79.5, outcomes: oc('Over', 'Under'), prices: two('fd', 0.55, 0.5) },
    { type: 'team_total', period: '1h', team: 'USU', line: 36.5, outcomes: oc('Over', 'Under'), prices: two('pin', 0.55, 0.5) },
    sp('1h', 'USU', -0.5, 'BYU', two('pin', 0.35, 0.69))],
  [EVENTS[4].id]: [sp('1h', 'DEN', -0.5, 'BUF', two('fd', 0.4, 0.65).concat(two('bov', 0.38, 0.66))), sp('1h', 'BUF', -0.5, 'DEN', two('fd', 0.55, 0.5)),
    sp('1q', 'DEN', -0.5, 'BUF', two('dk', 0.33, 0.71)), sp('1q', 'DEN', -3.5, 'BUF', two('dk', 0.2, 0.85)),
    { type: 'total', period: '1q', line: 9.5, outcomes: oc('Over', 'Under'), prices: two('dk', 0.55, 0.5) },
    { type: 'team_total', period: '1h', team: 'BUF', line: 13.5, outcomes: oc('Over', 'Under'), prices: two('dk', 0.6, 0.45) },
    sp('3q', 'BUF', -0.5, 'DEN', two('dk', 0.55, 0.5)), sp('2q', 'DEN', -0.5, 'BUF', two('dk', 0.4, 0.64)),
    { type: 'total', period: '4q', line: 10.5, outcomes: oc('Over', 'Under'), prices: two('dk', 0.5, 0.55) },
    { type: 'team_total', period: '2h', team: 'DEN', line: 9.5, outcomes: oc('Over', 'Under'), prices: two('dk', 0.6, 0.45) },
    prop('Josh Allen', 'player_interceptions_thrown', 0.5, two('dk', 0.55, 0.5)), prop('Khalil Shakir', 'player_longest_reception', 19.5, two('dk', 0.5, 0.55))],
  [EVENTS[2].id]: [{ type: 'moneyline', period: 'full', outcomes: oc('UTAH', 'BYU'), prices: two('pin', 0.6, 0.45) }] };

// ---- 1. a game made small
const s = BB.shrink({ lines: LINES[EVENTS[0].id] }), W = s.players['Victor Wembanyama'], G = k => s.games.find(g => g[0] === k);
ok(Object.keys(W.pts).join() === '24.5' && Object.keys(W.pts[24.5]).sort().join() === 'bov,dk,fd', `a prop: the books with both sides, no exchange, no Bally (${Object.keys(W.pts[24.5])}), no first-half line`);
ok(G('cover')[1] === 'SAS' && G('cover')[2] === 8.5 && G('cover')[3].fd.join() === '0.45,0.6', `"DAL +8.5" is kept as SAS by over 8.5, turned round (${G('cover')[3].fd})`);
ok(G('win')[1] === 'SAS' && G('win')[3].fd[0] === 0.76, 'a moneyline is its named team\'s');
ok(s.games.filter(g => /(^|\d)over$/.test(g[0])).map(g => g[0] + g[2]).sort().join() === 'over224.5,q1over54.5,q2over54.5', 'a quarter\'s total is kept as its own, the opening three minutes\' left out');
const N = BB.shrink({ lines: [prop('A Goalie', 'player_saves', 24.5, two('dk', 0.5, 0.55)), prop('A Man', 'player_blocked_shots', 1.5, two('dk', 0.5, 0.55))] }).players;
ok(N['A Goalie'].sv[24.5].dk && N['A Man'].blk[1.5].dk, "the NHL's saves and blocked shots go by the boards' own names for them");
ok(G('q1cover')[1] === 'SAS' && G('q1cover')[2] === 1.5 && G('q1cover')[3].dk.join() === '0.5,0.545', 'a first quarter\'s "DAL +1.5" is kept as SAS by over 1.5');

// ---- 2. schools
const same = (a, b) => BB.sameSchool(a, [LK.cnorm(b)], LK.cnorm) > 0;
ok(same('Ohio State', 'Ohio State') && same('Miami', 'Miami Hurricanes') && same("St. John's", 'St Johns'.replace('Johns', "John's")), 'a school by its name, with or without its nickname');
ok(!same('Ohio State', 'Ohio') && !same('Miami (OH)', 'Miami') && !same('Utah', 'Utah State') && !same('Texas A&M', 'Texas') && !same('North Carolina', 'North Carolina Central') && !same('Virginia Tech', 'Virginia'), 'not a longer school\'s name for a shorter one');

const J = BB.byName({ 'KC Concepcion Jr.': { rec: { 4.5: { fd: [0.5, 0.55], dk: [0.4, 0.65] } } }, 'Kevin Concepcion': { rec: { 4.5: { br: [0.51, 0.54], dk: [0.6, 0.45] }, 5.5: { br: [0.4, 0.65] } } } }, x => (/Concepcion/.test(x) ? 'kc' : x));
ok(J.size === 1 && Object.keys(J.get('kc').rec[4.5]).sort().join() === 'br,fd' && J.get('kc').rec[5.5].br, `one man under two names: joined, the book that prices him two ways left out (${Object.keys(J.get('kc').rec[4.5])})`);

// ---- the stand-ins
const bb = { mode: '', asks: 0, auth: new Set(), paths: [] };
const bbSrv = http.createServer((q, r) => {
  bb.asks++; bb.auth.add(q.headers.authorization); const u = new URL(q.url, 'http://x'), send = (c, j) => { r.writeHead(c, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(j)); };
  if (bb.mode === '401') return send(401, { error: 'no' });
  if (u.pathname === '/events') return send(200, { events: EVENTS, live: bb.mode !== 'stale' });
  bb.paths.push(decodeURIComponent(u.pathname));
  send(200, { lines: LINES[decodeURIComponent(u.pathname.split('/')[2])] || [], live: true });
});
const pkAsks = [];
const pk = http.createServer((q, r) => { pkAsks.push(q.url); r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(q.url === '/login/validate' ? '{"region_code":"KS"}' : '[]'); });
const U = n => `0000000${n % 10}-aaaa-4bbb-8ccc-${String(n).padStart(12, '0')}`;
const leg = (n, stat, line, side, p, text, more) => Object.assign({ id: U(n), stat, line, side, p, fair: 100, width: 0.02, text }, more || {});
const row = (player, team, legs, more) => Object.assign({ key: legs.map(l => l.id).join(','), type: 'row', player, team, label: legs.map(l => l.text).join(' · '), r: 0.3, j: 0.3, fair: 233, fair_x: 3.33, slip_x: 3.6, ev: 0.08, qk: 0.42, wager: 105, at: now / 1000 - 300, starts, legs }, more || {});
const board = rows => ({ started: now - 400e3, finished: now - 300e3, total: rows.length, done: rows.length, rows });
const BOARDS = {
  'nba:0': board([row('Victor Wembanyama', 'SAS', [leg(1, 'pts', 24.5, 'over', 0.53, 'o24.5 PTS'), leg(2, 'reb', 10.5, 'over', 0.5, 'o10.5 REB')])]),
  'nbastk:0': board([row('Victor Wembanyama', 'SAS', [leg(31, 'stk', 3.5, 'over', 0.48, '4+ STL+BLK'), leg(32, 'dd', 0.5, 'over', 0.77, 'double-double'), leg(33, 'blk', 2.5, 'over', 0.48, '3+ BLK'), leg(34, 'stl', 0.5, 'over', 0.57, '1+ STL')])]),
  'nbateam:0': board([row('SAS @ DAL', 'SAS @ DAL', [leg(3, 'ml', 0, 'over', 0.74, 'SAS wins', { lk: 'win|SAS|0' }), leg(4, 'cover', 8.5, 'over', 0.57, 'DAL +8.5', { lk: 'cover|SAS|8.5~n' })], { kind: 'game' })]),
  'kalshinbagame:0': board([row('SAS @ DAL', 'SAS @ DAL', [leg(21, 'q1tot', 54.5, 'over', 0.58, '1Q Over 54.5', { lk: 'q1over||54.5' }), leg(22, 'q1tot', 54.5, 'under', 0.41, '1Q Under 54.5', { lk: 'q1over||54.5~n', yes: false }),
    leg(23, 'q1cover', 1.5, undefined, 0.52, 'DAL +1.5 1Q', { lk: 'q1cover|SAS|1.5~n', yes: false }),
    leg(26, 'h1tt', 55.5, 'over', 0.53, 'SAS 1H team total Over 55.5', { lk: 'h1tt|SAS|55.5' })], { kind: 'game' })]),
  'kalshipolynflq1:0': board([row('Josh Allen', 'BUF', [leg(24, 'q1cov', 3.5, undefined, 0.8, 'BUF +3.5 1Q', { yes: false }), leg(25, 'q1tot', 9.5, 'under', 0.48, '1Q Under 9.5', { yes: false }),
    leg(27, 'h1tt', 13.5, 'under', 0.43, 'BUF 1H Under 13.5', { team: 'BUF', yes: false }),
    leg(35, 'q3cov', -0.5, 'over', 0.52, 'BUF -0.5 3Q', { yes: true }), leg(36, 'q4tot', 10.5, 'under', 0.52, '4Q Under 10.5', { yes: false }),
    leg(37, 'h2tt', 9.5, 'over', 0.57, 'DEN 2H Over 9.5', { yes: true }), leg(38, 'q2win', 0, 'over', 0.38, 'DEN wins 2Q', { yes: true })], { game: 'BUF @ DEN' })]),
  'cbb:0': board([row('Utah State @ BYU', 'NCAAB', [leg(5, 'tt', 79.5, 'over', 0.52, 'Utah State team total Over 79.5', { team: 'Utah State', half: false }), leg(6, 'ml', 0, 'over', 0.29, 'Utah State ML', { team: 'Utah State', half: false })])]),
  'kalshicbb:0': board([row('Utah State @ BYU', 'NCAAB', [leg(11, 'ml', 0, 'over', 0.33, 'Utah State 1H winner', { team: 'Utah State', half: true, tie_loses: true, nv: U(12) }), leg(13, 'ml', 0, 'over', 0.35, 'Utah State 1H ML', { team: 'Utah State', half: true, nv: U(14) }), leg(28, 'tt', 36.5, 'over', 0.52, '1H Utah State team total Over 36.5', { team: 'Utah State', half: true, nv: U(29) })])]),
  'kalshinfl:0': board([row('Josh Allen', 'BUF', [leg(15, 'h1win', 0, 'over', 0.37, 'DEN wins 1H'), leg(16, 'q1win', 0, 'over', 0.31, 'DEN wins 1Q')], { game: 'BUF @ DEN' })]),
  'nfl:0': board([row('Josh Allen', 'BUF', [leg(17, 'h1win', 0, 'over', 0.42, 'DEN 1H moneyline'), leg(18, 'h1ml', 0, 'over', 0.42, 'DEN 1H ML')], { game: 'BUF @ DEN' })]),
  'kalshipolynfl:0': board([row('Josh Allen + Khalil Shakir', 'BUF', [leg(39, 'int', 0.5, 'over', 0.52, 'Allen 1+ interceptions', { pl: 'Josh Allen' }), leg(40, 'long', 19.5, 'under', 0.52, 'Shakir under 20 longest reception', { pl: 'Khalil Shakir' })], { game: 'BUF @ DEN' })]),
  'soccer:0': board([row('Arsenal @ Lens', 'Arsenal @ Lens', [leg(7, 'win', 0, 'over', 0.6, 'Arsenal win', { sharp: true, src: 'pinnacle' }), leg(8, 'tot', 2.5, 'over', 0.49, 'Over 2.5', { sharp: false })], { kind: 'goals' })]) };
const PK = { 'victorwembanyama': { at: now - 60e3, lg: 'nba', names: { fd: 'FD' }, lines: { pts: { 24.5: { fd: [0.45, 0.6] } }, reb: { 10.5: { fd: [0.5, 0.55] } } } } };
let PORT = 20000 + (process.pid % 600) * 20;   // (its own twenty: a random start met book_prices_check.js's beside it on GitHub, 12-31)
async function boot(extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bestbook-'));
  for (const [f, v] of Object.entries({ 'novig_scan_boards.json': BOARDS, 'pikkit_lines.json': PK, 'pikkit_session.json': { sid: 'sid-1', at: now, backfilled: now, lgv: 5, books: {}, leagues: {} } })) fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(++PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER,
    KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0',
    PIKKIT_API: 'http://127.0.0.1:' + pk.address().port, PIKKIT_GAP_MS: '50', PIKKIT_BG_GAP_MS: '50', PIKKIT_SYNC_MIN: '600', PIKKIT_AHEAD_MIN: '0.05',
    BESTBOOK_KEY: KEY, BESTBOOK_URL: 'http://127.0.0.1:' + bbSrv.address().port, BESTBOOK_POLL_S: '1' }, extra || {});
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'BOOK_PRICES', 'BOOK_FV']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.dir = dir; p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  p.rows = async lg => { const r = await fetch(`http://127.0.0.1:${env.PORT}/api/nba/novig-scan?league=${lg}`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } }); return ((await r.json()).rows || []); };
  p.end = () => { p.kill('SIGKILL'); require('./_rmdir')(dir); };
  if (!await until(async () => { try { await fetch(`http://127.0.0.1:${env.PORT}/`); return true; } catch (_) { return false; } }, 25)) throw new Error('server did not start:\n' + p.out.slice(-2000));
  return p;
}
(async () => {
  await new Promise(r => bbSrv.listen(0, '127.0.0.1', r)); await new Promise(r => pk.listen(0, '127.0.0.1', r));
  const servers = [];
  try {
    // ---- 3
    const A = await boot(); servers.push(A);
    const sharp = async (lg, i) => { const r = (await A.rows(lg))[0]; return r && r.legs[i].sharp; };
    ok(await until(async () => await sharp('nba', 0), 20), 'a note comes under a prop');
    const n = await sharp('nba', 0) || { fv: {} };
    ok(n.src === 'BestBook' && Object.keys(n.fv).sort().join() === 'dk,fd' && Math.abs(n.fv.fd[0] - 0.5333) < 1e-4, `it is BestBook's, FD and DK, vig out; a book with nothing changed in 5 hours left out (${JSON.stringify(n.fv)})`);
    ok(!await sharp('nba', 1), 'the Pikkit read of the same player (his rebounds) is not used');
    const m = await sharp('nbateam', 0), c = await sharp('nbateam', 1);
    ok(m && m.fv.fd[0] > 0.7 && m.fv.fd[1] < 0.3, `the away team's moneyline, though the event's id is turned round (${m && m.fv.fd})`);
    ok(c && c.fv.fd[0] > 0.5 && c.fv.fd[1] < 0.5, `"DAL +8.5" by the No of "SAS -8.5" (${c && c.fv.fd})`);
    const u = await sharp('cbb', 1), t = await sharp('cbb', 0);
    ok(u && u.fv.pin[0] < 0.35 && t && t.fv.fd[0] > 0.5, `Utah State at BYU, not Utah at BYU (${u && u.fv.pin})`);
    const h = await sharp('kalshinfl', 0), q = await sharp('kalshinfl', 1), ch = await sharp('kalshicbb', 0);
    ok(h && Object.keys(h.fv).sort().join() === 'bov,fd' && Math.abs(h.fv.fd[0] - 0.375) < 0.03 && h.as === 'DEN 1H -0.5', `Kalshi's "DEN wins 1H", a tie losing: DEN 1H -0.5 (${JSON.stringify(h)})`);
    ok(q && Object.keys(q.fv).join() === 'dk' && q.fv.dk[0] < 0.33 && q.as === 'DEN 1Q -0.5', `and the first quarter's, not its -3.5 (${JSON.stringify(q && q.fv)})`);
    const qo = await sharp('kalshinbagame', 0), qu = await sharp('kalshinbagame', 1), qs = await sharp('kalshinbagame', 2);
    ok(qo && qo.fv.dk[0] > 0.55 && qo.fv.dk[0] < 0.6 && qo.books.dk.join() === '-155,124', `NBA 1Q Over 54.5 (his screenshot's): DraftKings' -155 / +124 (${JSON.stringify(qo)})`);
    ok(qu && qu.fv.dk[1] > 0.4 && qu.fv.dk[1] < 0.45 && qs && qs.fv.dk[1] > 0.5, `its Under and "DAL +1.5 1Q", each its own side (${JSON.stringify([qu && qu.fv, qs && qs.fv])})`);
    const nc = await sharp('kalshipolynflq1', 0), nt = await sharp('kalshipolynflq1', 1);
    ok(nc && nc.fv.dk[1] > 0.75 && nt && nt.fv.dk[1] < 0.5, `NFL's "BUF +3.5 1Q" and "1Q Under 9.5" (${JSON.stringify([nc && nc.fv, nt && nt.fv])})`);
    const hs = await sharp('kalshinbagame', 3), hb = await sharp('kalshipolynflq1', 2), hu = await sharp('kalshicbb', 2);
    ok(hs && hs.fv.dk[0] > 0.5 && hb && hb.fv.dk[1] > 0.4 && hb.fv.dk[1] < 0.45 && hu && hu.fv.pin[0] > 0.5 && hu.fv.pin[0] < 0.55, `a team's first-half points: NBA, NFL (its Under), college (${JSON.stringify([hs, hb, hu].map(x => x && x.fv))})`);
    const ps = [], qs2 = [], np = [];
    for (let i = 0; i < 4; i++) ps.push(await sharp('nbastk', i));
    for (let i = 3; i < 7; i++) qs2.push(await sharp('kalshipolynflq1', i));
    for (let i = 0; i < 2; i++) np.push(await sharp('kalshipolynfl', i));
    const at = (n, i, lo, hi) => !!(n && n.fv && n.fv.dk && n.fv.dk[i] > lo && n.fv.dk[i] < hi);
    ok(at(ps[0], 0, 0.45, 0.5) && at(ps[1], 0, 0.7, 0.8) && at(ps[2], 0, 0.45, 0.5) && at(ps[3], 0, 0.55, 0.6), `steals + blocks, a double-double, blocks, steals (${JSON.stringify(ps.map(x => x && x.fv))})`);
    ok(at(qs2[0], 0, 0.5, 0.55) && at(qs2[1], 1, 0.5, 0.55) && at(qs2[2], 0, 0.55, 0.6) && at(qs2[3], 0, 0.35, 0.4) && qs2[3].as === 'DEN 2Q -0.5', `the NFL's 3Q spread, 4Q Under, a team's second half, a 2Q winner by its -0.5 (${JSON.stringify(qs2.map(x => x && x.fv))})`);
    ok(at(np[0], 0, 0.5, 0.55) && at(np[1], 1, 0.5, 0.55), `interceptions thrown, longest reception (${JSON.stringify(np.map(x => x && x.fv))})`);
    ok(ch && ch.fv.pin[0] < 0.36 && ch.as === 'Utah State 1H -0.5' && !await sharp('kalshicbb', 1), 'a college one too; its two-way moneyline, a tie no bet, has none');
    ok(!await sharp('nfl', 0) && !await sharp('nfl', 1), "Novig's 1H moneyline, a tie no bet, has none");
    const r0 = (await A.rows('nba'))[0], w0 = BOARDS['nba:0'].rows[0];
    ok(['j', 'fair', 'fair_x', 'slip_x', 'ev', 'qk', 'wager', 'r'].every(f => r0[f] === w0[f]) && r0.legs.every((L, i) => L.p === w0.legs[i].p && L.fair === w0.legs[i].fair), 'no p, fair, EV or stake moved');
    ok(!bb.paths.some(p => p.includes('12-29')), 'a game no board has a slip on is not asked');
    ok([...bb.auth].join() === 'Bearer ' + KEY, 'the key goes in the header, and nowhere else');
    let bl = null; await until(() => { try { bl = JSON.parse(fs.readFileSync(path.join(A.dir, 'book_lines.json'), 'utf8')); } catch (_) { /* once a minute */ } return bl && JSON.stringify(bl).includes(U(6)); }, 90);
    ok(bl && JSON.stringify(bl).includes(U(6)), 'the college line is written for the scanners (book_lines.json)');
    ok(bl && !JSON.stringify(bl).includes(U(12)) && !JSON.stringify(bl).includes(U(14)) && !JSON.stringify(bl).includes(U(29)), 'nor its first-half team total; '+'the college half winner is not: its Novig id is a bet where a tie is no bet');
    ok(!pkAsks.some(q => /search|player|betslip/.test(q) && /embanyama|Utah|Spurs|SAS/i.test(q)), `Pikkit is asked for no NBA or college price (${pkAsks.length} asks)`);
    ok((A.out.match(/\[bestbook\] on:/g) || []).length === 1, 'one line in the log, not one a round');
    // ---- 4
    bb.mode = 'stale'; const B = await boot({ BESTBOOK_SHOW_MIN: '30' }); servers.push(B);
    ok(await until(() => /\[bestbook\] the feed says it is stale/.test(B.out), 15) && !(await B.rows('nba'))[0].legs[0].sharp, 'a feed that says it is stale: said, and nothing shown');
    bb.mode = '401'; const C = await boot(); servers.push(C);
    ok(await until(() => /\[bestbook\] not read: it answered 401/.test(C.out), 15) && !(await C.rows('nba'))[0].legs[0].sharp, 'a refused key: said, and nothing shown');
    B.end(); A.end(); const k = bb.asks; await sleep(3000);
    ok(bb.asks === k, 'and it is not asked again straight away');
    const D = await boot({ BESTBOOK_KEY: '' }); servers.push(D);
    const d = (await D.rows('nba'))[0].legs;
    ok(d[0].sharp && d[0].sharp.fv.fd[0] < 0.48 && !d[0].sharp.src && d[1].sharp && !/\[bestbook\]/.test(D.out), 'no BESTBOOK_KEY: Pikkit\'s reads, as before');
    ok(servers.every(p => !p.out.includes(KEY)), 'the key is in no log line');
  } catch (e) { fails++; console.log('FAIL ' + (e && e.stack || e)); }
  finally { for (const p of servers) p.end(); bbSrv.close(); pk.close(); }
  console.log(fails ? fails + ' FAILED' : 'BESTBOOK CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
