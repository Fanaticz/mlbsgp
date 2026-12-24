#!/usr/bin/env node
// The other books' prices under a leg are shown and never used (Max, 12-9: "i liked showing the FVs from the other
// books. i just dont know if i want them used"). A real server.js, a stand-in for every Python script and for Pikkit,
// boards saved in a temporary state directory. No network, no real key. About a minute (the read-ahead goes round
// every 6 seconds here: PIKKIT_AHEAD_MIN).
//   1. The scanners cannot read a sportsbook's price: no Python file of the scanner names sharp.py, the server's old
//      internal routes or their key, and the server has no such route (404) and hands its children no such key.
//   2. Made-up book prices for a prop, a teammate's prop, a game line and a moneyline (pikkit_lines.json,
//      pikkit_game_lines.json, as the read-ahead keeps them): every row a board tab and Compare serve is the row
//      served with none, to the byte, but for the note on the leg (L.sharp). So is the row with BOOK_PRICES=0, which
//      has no note. A leg's p and fair, the slip's j, fair, ev, qk and wager are compared by name too.
//   3. The note itself: each book's fair Over / Under with its vig out, the average, the names; an Under's and a No's
//      the right way round; the away team's moneyline off the home team's line; the nearest line where no book has the
//      leg's own; none on an NHL "points" of the same name, none on soccer (its sharp: true is Pinnacle's mark, kept);
//      an old blend's note on a saved row is taken off; the board file on disk is not changed.
//      A book whose no-vig price is more than 0.15 off the leg's fair (BOOK_PRICES_FAR) is left out: a wrong read.
//   4. fvb, the logos after "fair", lists the exchanges only (Pinnacle on soccer): never a sportsbook.
//   5. The page (utils/legbooks.js in utils/slipview.js legList, run with a bare `window`): the line is drawn under
//      the leg, says "other books (not in fair)", each book's logo and no-vig price, and nothing about a blend.
//   6. Pikkit's budget: the read-ahead stops at two thirds of it (40 asks of 60 in 5 minutes; a third until 12-17), asks nothing where 40
//      asks have gone already or with BOOK_PRICES=0, and a bets' sync still runs and keeps its bet in each case.
//   7. Fewer asks a player (Max, 12-9: "is this something we can pull all at once from pikkit?"): a player's second
//      read is his two slips, no search and no list of markets (4 asks, then 2); a name Pikkit does not have is not
//      searched again; a kept pick the slip no longer prices has the list read again; after a restart no player is
//      searched for again (pikkit_ids.json).
//   8. One slip across players (PIKKIT_SLIP_PLAYERS=3, the default from 12-17): each slip is the next three players of
//      three games (one player a game), Overs and Unders never in one
//      slip, each price from its own `straight` entry and never the slip's parlay price; where Pikkit leaves picks
//      out of `straight`, or refuses the slip, the round goes on with one player a slip, says so once, and every
//      player is still priced.
//   9. The slips' EV decides the order (12-17): the player on the best slip is asked first, and only the lines his
//      slips are on (a stat no slip of his is on is not asked).
// Expected final line: "BOOK PRICES CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), vm = require('vm'), crypto = require('crypto'), { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SKILL = path.join(ROOT, '.claude', 'skills', 'nba-sgp-fv');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// ---- 1. nothing a scanner could read a sportsbook's price through
const py = fs.readdirSync(SKILL).filter(f => f.endsWith('.py'));
const hits = py.filter(f => /import sharp\b|sharp\.blend|SHARP_PK|SHARP_BLEND|pikkit-lines|pikkit-game-lines|BOOK_PRICES/.test(fs.readFileSync(path.join(SKILL, f), 'utf8')));
ok(py.length > 20 && !hits.length && !fs.existsSync(path.join(SKILL, 'sharp.py')), `no scanner file reads the sportsbooks (${py.length} files${hits.length ? ': ' + hits.join(', ') : ''})`);
const SRV = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
ok(!/SHARP_PK|api\/internal\/pikkit|x-sharp-key|SHARP_BLEND/i.test(SRV), 'the server has no route or key for a scanner to ask the books\' prices with');
let changed = '';
try { changed = execFileSync('git', ['status', '--porcelain', '--', '.claude/skills'], { cwd: ROOT, encoding: 'utf8' }); } catch (_) { changed = ''; }
console.log('     (scanner files changed in the working tree: ' + (changed.trim() ? changed.trim().split('\n').length : 0) + ')');

// ---- the boards
const prob = o => (o > 0 ? 100 / (o + 100) : -o / (-o + 100));
const now = Date.now(), starts = now + 3 * 3600e3;
const U = n => `0000000${n % 10}-aaaa-4bbb-8ccc-${String(n).padStart(12, '0')}`;
const leg = (n, stat, line, side, am, text, more) => Object.assign({ id: U(n), stat, line, side, p: prob(am), fair: am, width: 0.02, text }, more || {});
const row = (key, player, team, legs, more) => { const j = legs.reduce((a, L) => a * L.p, 1) * 1.2, x = 1 / j * 1.08;
  return Object.assign({ key, type: 'row', player, team, label: legs.map(L => L.text).join(' · '), r: 0.3, j, fair: Math.round(100 * (1 / j - 1)), fair_x: 1 / j, slip_x: x, ev: j * x - 1, qk: 0.42, wager: 105, at: now / 1000 - 300, starts, legs }, more || {}); };
const duren = row(`${U(1)},${U(2)}`, 'Jalen Duren', 'DET', [leg(1, 'pts', 19.5, 'over', -112, 'o19.5 PTS'), leg(2, 'reb', 9.5, 'under', 104, 'u9.5 REB')]);
const stale = row(`${U(3)},${U(4)}`, 'Cade Cunningham', 'DET', [leg(3, 'pts', 24.5, 'over', -105, 'o24.5 PTS', { sharp: { ex: 0.52, bk: 0.5, warn: true, nm: { fd: 'FD' } } }), leg(4, 'ast', 8.5, 'over', 110, 'o8.5 AST')]);
const mates = row('KXA,KXB', 'Jalen Johnson + CJ McCollum', 'ATL', [
  { id: 'KXNBAPTS-A-25', event: 'E1', stat: 'pts', line: 24.5, side: 'over', yes: true, p: 0.5, fair: 100, width: 0.02, src: 'both', text: '25+ points' },
  { id: 'KXNBAPTS-B-20', event: 'E1', stat: 'pts', line: 19.5, yes: false, p: 0.47, fair: 113, width: 0.02, src: 'kalshi', text: '20+ points' }], { book: 'kalshi', kind: 'mates' });
// a Usage swap: two players on four legs, no name in a leg's own words, the label's pieces say whose each is (Max, 12-24: "Why no other books")
const swap = row('KXC,KXD,KXE,KXF', 'Jamal Murray + Nikola Jokic', 'DEN', [['ast', 5.5, false, 0.435, 'under 6 assists'], ['pts', 24.5, true, 0.431, '25+ points'], ['ast', 9.5, true, 0.448, '10+ assists'], ['pts', 24.5, false, 0.535, 'under 25 points']]
  .map(([stat, line, yes, p, text], i) => ({ id: 'KXNBA-SW' + i, event: 'E2', stat, line, side: yes ? 'over' : 'under', yes, p, fair: 130, width: 0.02, src: 'both', text })),
  { book: 'kalshi', kind: 'swap', build: 'swap', label: 'Murray under 6 assists · Murray 25+ points · Jokic 10+ assists · Jokic under 25 points' });
const kelce = row(`${U(5)},${U(6)}`, 'Travis Kelce', 'KC', [leg(5, 'cmp', 21.5, 'over', -110, 'Mahomes 22+ CMP'), leg(6, 'rec', 3.5, 'over', -130, '4+ REC')]);
const mahomes = row(`${U(7)},${U(8)}`, 'Patrick Mahomes', 'KC', [leg(7, 'pyds', 249.5, 'over', -110, 'o249.5 PASS YDS'), leg(8, 'ptd', 1.5, 'over', -140, 'o1.5 PASS TD')]);
const game = row(`${U(9)},${U(10)},${U(11)},${U(12)}`, 'SAS @ DAL', 'SAS @ DAL', [
  leg(9, 'tt', 108.5, 'over', -108, 'DAL over 108.5', { lk: 'tt|DAL|108.5', src: 'kalshi' }),
  leg(10, 'ml', 0, 'over', -300, 'SAS wins', { lk: 'win|SAS|0' }),
  leg(11, 'tot', 224.5, 'under', -104, 'Under 224.5', { lk: 'over||224.5~n' }),
  leg(12, 'cover', 8.5, 'over', -102, 'DAL +8.5', { lk: 'cover|SAS|8.5~n' })], { kind: 'game' });
const mcdavid = row(`${U(21)},${U(22)}`, 'Connor McDavid', 'EDM', [leg(21, 'g', 0.5, 'over', 120, '1+ G'), leg(22, 'sog', 3.5, 'over', -110, 'o3.5 SOG')]);
const hockey = row(`${U(13)},${U(14)}`, 'Jalen Duren', 'DET', [leg(13, 'pts', 0.5, 'over', -120, '1+ PTS'), leg(14, 'sog', 2.5, 'over', -110, 'o2.5 SOG')]);
const soccer = row(`${U(15)},${U(16)}`, 'Arsenal @ Lens', 'Arsenal @ Lens', [leg(15, 'win', 0, 'over', -150, 'Arsenal win', { sharp: true, src: 'pinnacle' }), leg(16, 'tot', 2.5, 'over', 105, 'Over 2.5', { sharp: false })], { kind: 'goals' });
// college basketball (Max, 12-9: "still dont see FV from pikkit"): no line key on the legs, the teams as Novig names them
const cbb = row(`${U(17)},${U(18)},${U(19)},${U(20)}`, 'Utah State @ BYU', 'NCAAB', [
  leg(17, 'tt', 79.5, 'over', -115, 'Utah State team total Over 79.5', { team: 'Utah State', half: false }),
  leg(18, 'tot', 164.5, 'under', 100, 'Under 164.5', { team: null, half: false }),
  leg(19, 'cover', 6.5, 'over', -110, 'Utah State +6.5', { team: 'Utah State', half: false }),
  leg(20, 'ml', 0, 'over', 200, 'Utah State ML', { team: 'Utah State', half: false })]);
// a book far off the leg's own fair (Max, 12-15, North Texas @ Buffalo: FD +991 on a TT o35.5 at +106, Buffalo's price):
// FD left out, DK kept beside it; a leg whose only book is far off has no line (BOOK_PRICES_FAR, 0.15)
const cbbFar = row(`${U(23)},${U(24)}`, 'Utah State @ BYU', 'NCAAB', [
  leg(23, 'tt', 70.5, 'over', 106, 'BYU team total Over 70.5', { team: 'BYU', half: false }),
  leg(24, 'cover', 12.5, 'over', -105, 'BYU -12.5', { team: 'BYU', half: false })]);
const board = rows => ({ started: now - 400e3, finished: now - 300e3, total: rows.length, done: rows.length, rows });
const BOARDS = { 'nba:0': board([duren, stale]), 'kalshinba:0': board([mates, swap]), 'nfl:0': board([kelce, mahomes]), 'nbateam:0': board([game]), 'nhl:0': board([hockey, mcdavid]), 'soccer:0': board([soccer]), 'cbb:0': board([cbb, cbbFar]) };
// the books' prices, as the read-ahead keeps them: [q Over, q Under] with the vig in (a game line: [q Yes, q No])
const NM = { fd: 'FD', dk: 'DK', pin: 'Pinny', kalshi: 'Kalshi' };
const LINES = {
  'jalenduren': { at: now - 4 * 60000, names: NM, lines: { pts: { 19.5: { fd: [0.56, 0.49], dk: [0.55, 0.5], one: [0.6, 0.38] } }, reb: { 10.5: { fd: [0.45, 0.6] }, 8.5: { pin: [0.66, 0.37] }, 14.5: { dk: [0.2, 0.84] } } } },
  'jalenjohnson': { at: now - 60000, names: NM, lines: { pts: { 24.5: { fd: [0.51, 0.54] } } } },
  'cjmccollum': { at: now - 60000, names: NM, lines: { pts: { 19.5: { pin: [0.52, 0.51] } } } },
  'jamalmurray': { at: now - 60000, names: NM, lines: { ast: { 5.5: { fd: [0.6, 0.45] } }, pts: { 24.5: { fd: [0.45, 0.6] } } } },
  'nikolajokic': { at: now - 60000, names: NM, lines: { ast: { 9.5: { dk: [0.47, 0.58] } }, pts: { 24.5: { dk: [0.5, 0.55] } } } },
  'patrickmahomes': { at: now - 60000, names: NM, lines: { cmp: { 21.5: { dk: [0.55, 0.5] } } } },
  'connormcdavid': { at: now - 60000, lg: 'nhl', names: NM, lines: { g: { 0.5: { fd: [0.47, 0.57] } }, sog: { 3.5: { dk: [0.52, 0.52] } } } },   // an NHL read (12-9)
  'cadecunningham': { at: now - 7 * 3600e3, names: NM, lines: { pts: { 24.5: { fd: [0.5, 0.55] } } } },   // read 7 hours ago: past PIKKIT_LINES_SHOW_H (6), too old to show
};
const GAMES = { 'SAS@DAL': { at: now - 2 * 60000, names: NM, lines: { 'tt|DAL|108.5': { fd: [0.53, 0.51] }, 'win|DAL|0': { fd: [0.27, 0.76], dk: [0.28, 0.75] }, 'over||224.5': { pin: [0.5, 0.525] }, 'cover|SAS|8.5': { fd: [0.52, 0.52] } } },
  'cbb:Utah State@BYU': { at: now - 2 * 60000, names: NM, lines: { 'tt|Utah State|79.5': { fd: [0.55, 0.5] }, 'over||164.5': { dk: [0.47, 0.57] }, 'cover|BYU|6.5': { fd: [0.56, 0.48] }, 'win|BYU|0': { fd: [0.74, 0.3] },
    'tt|BYU|70.5': { fd: [0.09, 0.95], dk: [0.5, 0.54] }, 'cover|BYU|12.5': { fd: [0.27, 0.78] } } } };

// ---- a stand-in Pikkit, for 6: one settled bet for the sync, and any other ask counted by session (a read-ahead's)
const hex24 = (t, n) => Math.floor(t / 1000).toString(16).padStart(8, '0') + crypto.createHash('md5').update(String(n)).digest('hex').slice(0, 16);
const NBA = '5fc19b4e542917b3cedce72d';
const pick = name => ({ pick_name: name, pick_context: [{ type: 'string', value: 'ATL' }, { type: 'string', value: 'OKC' }, { type: 'time', value: new Date(now - 20 * 3600000).toISOString() }], linking_context: { league: NBA, event: 'ev1' } });
const BET = { _id: hex24(now - 26 * 3600000, 'px1'), type: 'parlay', institution_id: 'inst-px', odds: 3.05, is_sgp: true, status: 'SETTLED_WIN', amount: 146, profit: 299.3,
  picks: [pick('Over 20.5 · Nickeil Alexander-Walker Points'), pick('Over 3.5 · Nickeil Alexander-Walker Threes')] };
const ASKS = {};   // session -> { ahead, sync }
const pk = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), sid = String(req.headers.authorization || ''), a = ASKS[sid] || (ASKS[sid] = { ahead: 0, sync: 0, paths: [], log: [] });
  const send = (st, j) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  if (u.pathname === '/login/validate') return send(200, { region_code: 'KS' });
  if (u.pathname === '/user/bets/filters') { a.sync++; return send(200, [{ _id: 'f1', display_value: 'Bet Status', options: [{ _id: 'o1', display_value: 'Open' }] }]); }
  if (u.pathname === '/user/bets') { a.sync++; return send(200, u.searchParams.get('f1') || Number(u.searchParams.get('offset')) ? [] : [BET]); }
  if (u.pathname.startsWith('/bet/')) { a.sync++; return send(200, { bet_details: [{ value: 'institution', display_name: 'ProphetX' }], bet_info: { events: [{ event_info: { league: 'NBA' }, picks: [{ linking_context: { league: NBA } }] }] } }); }
  a.ahead++; a.paths.push(u.pathname);
  // 7 and 8: six players of three games, known to this Pikkit by name; two markets each, a pick's id its player, stat,
  // side and the list's version (bumped: his old picks are no longer priced)
  const ver = pid => ((a.ver || {})[pid] || 1);
  if (u.pathname === '/search') { const q = u.searchParams.get('q') || ''; a.log.push({ t: Date.now(), kind: 'search' }); return send(200, ROSTER.includes(q) ? [{ _id: pidOf(q), name: q }] : []); }
  if (u.pathname.startsWith('/player/odds/')) {
    const pid = decodeURIComponent(u.pathname.split('/').pop()); a.log.push({ t: Date.now(), kind: 'odds' });
    const mk = (nm, disp, st, ln) => ({ _id: pid + '-' + st, name: nm, display_name: disp, display_type: 'binary_single', outcomes: ['over', 'under'].map(sd => ({ _id: `${pid}|${st}|${sd[0]}|v${ver(pid)}`, name: sd, value: ln, odds: 1.9 })) });
    return send(200, [mk('player_points', 'Points', 'pts', 19.5), mk('player_rebounds', 'Rebounds', 'reb', 7.5)]);
  }
  if (u.pathname === '/betslip') {
    let body = ''; req.on('data', c => { body += c; });
    return req.on('end', () => {
      const ids = (JSON.parse(body || '{}').outcomes || []).map(o => String(o.outcome_id)), who = [...new Set(ids.map(id => id.split('|')[0]))];
      a.log.push({ t: Date.now(), kind: 'slip', ids });
      if (who.length > 1 && a.mode === 'refuse') return send(400, { message: 'too many events' });
      const priced = ids.filter(id => { const [pid, , , v] = id.split('|'); return v === 'v' + ver(pid) && !(who.length > 1 && a.mode === 'drop' && pid !== who[0]); });
      send(200, { straight: priced.map(id => ({ outcome_id: id, options: [{ institution_name: 'FanDuel', odds: 1.87 }, { institution_name: 'DraftKings', odds: id.includes('|o|') ? 1.8 : 2.0 }, { institution_name: 'Novig', odds: 2.0 }] })),
        parlay: { odds: 50, options: [{ institution_name: 'FanDuel', odds: 50 }] }, sgp: [{ odds: 9, options: [{ institution_name: 'FanDuel', odds: 9 }] }] });
    });
  }
  send(200, []);   // a game's search: nothing found
});
const ROSTER = ['Adam One', 'Brad One', 'Carl Two', 'Dean Two', 'Evan Three', 'Fred Three'];
const pidOf = name => 'pl-' + name.toLowerCase().replace(/ /g, '');
const session = (sid, mode) => { ASKS[sid] = { ahead: 0, sync: 0, paths: [], log: [], mode, ver: {} }; return sid; };

let PORT = 20000 + Math.floor(Math.random() * 12000);
function boot(files, extra, dir) {
  dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'book-prices-'));
  for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(++PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '',
    DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0', PIKKIT_API: 'http://127.0.0.1:' + pk.address().port, PIKKIT_GAP_MS: '100', PIKKIT_BG_GAP_MS: '100', PIKKIT_SYNC_MIN: '600' }, extra || {});
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'BOOK_PRICES'].filter(k => !(extra && k in extra))) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.dir = dir; p.port = PORT; p.at = Date.now(); p.rounds = [];   // rounds: when each of the read-ahead's rounds was done
  p.stdout.on('data', c => { p.out += c; for (let i = (String(c).match(/round done: /g) || []).length; i > 0; i--) p.rounds.push(Date.now()); }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(p) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${p.port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start:\n' + p.out.slice(-2000)); }
async function call(p, method, url) {
  const r = await fetch(`http://127.0.0.1:${p.port}${url}`, { method, headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined, cache: 'no-store' });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j };
}
const stop = p => { if (p) { p.kill('SIGKILL'); fs.rmSync(p.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } };
// every row a board tab and Compare serve, by where it was served
async function served(p) {
  const out = {};
  for (const lg of ['nba', 'kalshinba', 'nfl', 'nbateam', 'nhl', 'soccer', 'cbb']) { const r = await call(p, 'GET', '/api/nba/novig-scan?league=' + lg); for (const x of r.j.rows || []) out[lg + '|' + x.key] = x; }
  for (const sp of ['nba', 'nfl', 'cbb']) { const r = await call(p, 'GET', '/api/nba/best?sport=' + sp); for (const x of r.j.rows || []) out['best-' + sp + '|' + x.board + '|' + x.key] = x; }
  return out;
}
const bare = rows => JSON.stringify(Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, Object.assign({}, r, { legs: (r.legs || []).map(L => { const o = Object.assign({}, L); if (o.sharp && typeof o.sharp === 'object') delete o.sharp; return o; }) })])));
const notes = rows => Object.values(rows).reduce((n, r) => n + (r.legs || []).filter(L => L.sharp && typeof L.sharp === 'object').length, 0);

(async () => {
  await new Promise(r => pk.listen(0, '127.0.0.1', r));
  const servers = [];
  try {
    // ---- 2 to 4, and 6's three servers started now (their read-ahead begins a minute in)
    const files = { 'novig_scan_boards.json': BOARDS, 'pikkit_lines.json': LINES, 'pikkit_game_lines.json': GAMES };
    const A = boot(files), B = boot(files, { BOOK_PRICES: '0' }), C = boot({ 'novig_scan_boards.json': BOARDS });
    servers.push(A, B, C);
    // 6: 40 players on a board, a Pikkit session each; X with nothing asked yet, Y with 40 asks gone, Z switched off
    const many = { 'nba:0': board(Array.from({ length: 40 }, (_, i) => row(`${U(100 + 2 * i)},${U(101 + 2 * i)}`, 'Player Number' + String.fromCharCode(65 + (i % 26)) + (i >= 26 ? 'x' : ''), 'DET',
      [leg(100 + 2 * i, 'pts', 19.5, 'over', -110, 'o19.5 PTS'), leg(101 + 2 * i, 'reb', 7.5, 'over', -110, 'o7.5 REB')]))) };
    const sess = sid => ({ sid, at: now, backfilled: now, lgv: 5, books: {}, leagues: {} });
    const lim = sent => ({ hold: 0, cap: 60, capAt: now, n429: 0, at429: 0, sent });
    const gone = Array.from({ length: 40 }, (_, i) => [now - 20000 + i * 100, 0]);
    const FAST = { PIKKIT_AHEAD_MIN: '0.1' };   // the read-ahead goes round every 6 seconds
    const X = boot({ 'novig_scan_boards.json': many, 'pikkit_session.json': sess('sid-x'), 'pikkit_limits.json': lim([]) }, FAST);
    const Y = boot({ 'novig_scan_boards.json': many, 'pikkit_session.json': sess('sid-y'), 'pikkit_limits.json': lim(gone) }, FAST);
    const Z = boot({ 'novig_scan_boards.json': many, 'pikkit_session.json': sess('sid-z'), 'pikkit_limits.json': lim([]) }, Object.assign({ BOOK_PRICES: '0' }, FAST));
    servers.push(X, Y, Z);
    // 7, 8: three games of two players each (a game's players share its event), the first of each on two slips, and
    // a name Pikkit does not have, in a later game. A big budget, a read again after a second.
    const prow = (n, who, ev, at, slipEv) => Object.assign(row(`${U(n)},${U(n + 1)}`, who, { 1: 'ONE', 2: 'TWO', 3: 'THR', 9: 'NIN' }[ev.slice(-1)], [leg(n, 'pts', 19.5, 'over', -110, 'o19.5 PTS'), leg(n + 1, 'reb', 7.5, 'under', -110, 'u7.5 REB')], { event: ev, starts: at }), slipEv == null ? {} : { ev: slipEv });
    const six = { 'nba:0': board([prow(300, 'Fred Three', 'EV3', starts + 2000), prow(302, 'Brad One', 'EV1', starts), prow(304, 'Adam One', 'EV1', starts), prow(306, 'Dean Two', 'EV2', starts + 1000), prow(308, 'Carl Two', 'EV2', starts + 1000),
      prow(310, 'Evan Three', 'EV3', starts + 2000), prow(312, 'Ghost Nobody', 'EV9', starts + 9000)]),
      'kalshinba:0': board([prow(320, 'Adam One', 'KEV1', starts), prow(322, 'Carl Two', 'KEV2', starts + 1000), prow(324, 'Evan Three', 'KEV3', starts + 2000)].map(r => Object.assign(r, { book: 'kalshi' }))) };
    const QUICK = { PIKKIT_AHEAD_MIN: '0.1', PIKKIT_LINES_TTL_MIN: '0.02', PIKKIT_MAX_5MIN: '900', PIKKIT_GAP_MS: '20', PIKKIT_BG_GAP_MS: '20' };
    const pfiles = sid => ({ 'novig_scan_boards.json': six, 'pikkit_session.json': sess(sid), 'pikkit_limits.json': Object.assign(lim([]), { cap: 900 }) });
    let P1 = boot(pfiles(session('sid-p1')), Object.assign({ PIKKIT_SLIP_PLAYERS: '1' }, QUICK));   // one player a slip (the default is 3 from 12-17)
    const P2 = boot(pfiles(session('sid-p2')), Object.assign({ PIKKIT_SLIP_PLAYERS: '3' }, QUICK));
    const P3 = boot(pfiles(session('sid-p3', 'drop')), Object.assign({ PIKKIT_SLIP_PLAYERS: '3' }, QUICK));
    const P4 = boot(pfiles(session('sid-p4', 'refuse')), Object.assign({ PIKKIT_SLIP_PLAYERS: '3' }, QUICK));
    // 9: three players of three games, the slips' EV 3%, -5% and 12% in the order of their starts; Fred's slip is on
    // his points and his assists, so his rebounds are on no slip
    const evs = { 'nba:0': board([prow(400, 'Adam One', 'EV1', starts, 0.03), prow(402, 'Carl Two', 'EV2', starts + 1000, -0.05)].concat(
      [Object.assign(row(`${U(404)},${U(405)}`, 'Fred Three', 'THR', [leg(404, 'pts', 19.5, 'over', -110, 'o19.5 PTS'), leg(405, 'ast', 5.5, 'over', -110, 'o5.5 AST')], { event: 'EV3', starts: starts + 2000 }), { ev: 0.12 })])) };
    const P5 = boot({ 'novig_scan_boards.json': evs, 'pikkit_session.json': sess(session('sid-p5')), 'pikkit_limits.json': Object.assign(lim([]), { cap: 900 }) }, Object.assign({ PIKKIT_SLIP_PLAYERS: '1' }, QUICK));
    servers.push(P1, P2, P3, P4, P5);
    await Promise.all(servers.map(up));
    ok((await call(A, 'GET', '/api/internal/pikkit-lines?name=Jalen%20Duren')).s === 404 && (await call(A, 'GET', '/api/internal/pikkit-game-lines?away=SAS&home=DAL')).s === 404,
      'the old internal routes a scanner asked are gone (404)');

    const a = await served(A), b = await served(B), c = await served(C);
    ok(Object.keys(a).length >= 12 && Object.keys(a).join() === Object.keys(c).join(), `the same rows with the books' prices and with none (${Object.keys(a).length} rows: every board and Compare)`);
    ok(notes(a) >= 12 && notes(b) === 0 && notes(c) === 0, `notes on the legs with the prices (${notes(a)}), none without them or with BOOK_PRICES=0 (${notes(c)}, ${notes(b)})`);
    ok(bare(a) === bare(c), 'every row with the books\' prices is the row with none, to the byte, the note aside');
    ok(JSON.stringify(b) === JSON.stringify(c), 'BOOK_PRICES=0: every row is the row with none, to the byte');
    let same = 0, diff = [];
    for (const [k, r] of Object.entries(a)) { const r0 = c[k];
      for (const f of ['j', 'fair', 'fair_x', 'slip_x', 'ev', 'qk', 'wager', 'r']) { if (r[f] === r0[f]) same++; else diff.push(k + ' ' + f); }
      r.legs.forEach((L, i) => { for (const f of ['p', 'fair', 'width', 'src', 'no']) { if (L[f] === r0.legs[i][f]) same++; else diff.push(k + ' leg ' + i + ' ' + f); } if (JSON.stringify(L.fvb) !== JSON.stringify(r0.legs[i].fvb)) diff.push(k + ' leg ' + i + ' fvb'); }); }
    ok(!diff.length && same > 100, `by name: each leg's p, fair, width, src and fvb, each slip's j, fair, ev, qk and wager (${same} values the same${diff.length ? '; differ: ' + diff.slice(0, 5).join(', ') : ''})`);
    const stored = duren.legs[0], got = a['nba|' + duren.key];
    ok(got && got.legs[0].p === stored.p && got.legs[0].fair === stored.fair && got.j === duren.j && got.ev === duren.ev && got.wager === duren.wager && got.qk === duren.qk,
      'and they are the numbers the scanner wrote on the row');

    // ---- 3. the note
    const near4 = (x, y) => Math.abs(x - y) < 6e-5;
    const n1 = got.legs[0].sharp, n2 = got.legs[1].sharp;
    // sgp.devig_worst(0.56, 0.49) and (0.55, 0.5): each side the lowest of four devigs (python3: 0.5333, 0.4641; 0.5238, 0.4744)
    ok(n1 && near4(n1.fv.fd[0], 0.5333) && near4(n1.fv.fd[1], 0.4641) && near4(n1.fv.dk[0], 0.5238) && near4(n1.fv.dk[1], 0.4744), `a prop: each book's fair Over / Under, vig out as sgp.devig_worst (FD ${n1 && n1.fv.fd})`);
    ok(n1 && near4(n1.bk, (n1.fv.fd[0] + n1.fv.dk[0]) / 2) && n1.books.fd.join() === '-127,104' && n1.nm.fd === 'FD' && n1.nm.dk === 'DK' && n1.at === LINES.jalenduren.at && !n1.fv.one,
      `their average, the posted prices, the names, when read; a pair under 100% is left out (${n1 && n1.bk}, ${n1 && n1.books.fd})`);
    ok(n1 && !('ex' in n1) && !('warn' in n1) && !('shift' in n1), 'nothing of the old blend on it (no ex, warn or shift)');
    ok(n2 && !n2.fv && n2.near && n2.near.fd.line === 10.5 && n2.near.pin.line === 8.5 && !n2.near.dk, `no book on 9.5 rebounds: each book's nearest line within 3 (${n2 && JSON.stringify(n2.near)})`);
    const m = a['kalshinba|' + mates.key];
    ok(m && m.legs[0].sharp && m.legs[0].sharp.fv.fd && m.legs[1].sharp && m.legs[1].sharp.fv.pin && !m.legs[0].sharp.fv.pin, 'two players on a slip: each leg its own player\'s books');
    const sw = a['kalshinba|' + swap.key], sb = sw ? sw.legs.map(L => L.sharp && L.sharp.books && Object.entries(L.sharp.books).map(([b, o]) => b + ' ' + o.join()).join()) : [];
    ok(JSON.stringify(sb) === JSON.stringify(['fd -150,122', 'fd 122,-150', 'dk 113,-138', 'dk -100,-122']), 'a Usage swap (two players, four legs): each leg its own player\'s books, off the label (' + sb.join(' | ') + ')');
    const kc = a['nfl|' + kelce.key];
    ok(kc && kc.legs[0].sharp && kc.legs[0].sharp.fv.dk && !kc.legs[1].sharp, '"Mahomes 22+ CMP" on Kelce\'s slip: Mahomes\'s books; Kelce\'s leg with no read has none');
    const g = a['nbateam|' + game.key], gl = g ? g.legs.map(L => L.sharp) : [];
    ok(gl[0] && near4(gl[0].fv.fd[0], 0.5096) && gl[0].fv.fd[0] > gl[0].fv.fd[1], `a game line by its key: DAL's team total Over first (${gl[0] && gl[0].fv.fd})`);
    ok(gl[1] && gl[1].fv.fd[0] > 0.7 && gl[1].fv.fd[1] < 0.3 && gl[1].fv.dk && gl[1].books.fd[0] < 0, `the away team's moneyline is the home line's No: SAS first (${gl[1] && gl[1].fv.fd})`);
    ok(gl[2] && gl[2].fv.pin[1] > gl[2].fv.pin[0] && gl[2].books.pin.join() === '-100,-111', `an Under: the Over first, the Under second, as the page reads it (${gl[2] && gl[2].books.pin})`);
    ok(gl[3] && gl[3].fv.fd && near4(gl[3].fv.fd[0], gl[3].fv.fd[1]), '"DAL +8.5": the No of "SAS -8.5"');
    const cb = a['cbb|' + cbb.key], cl = cb ? cb.legs.map(L => L.sharp) : [];
    ok(cl[0] && cl[0].fv.fd[0] > cl[0].fv.fd[1] && cl[0].books.fd.join() === '-122,-100', `CBB: a team total by Novig's team name, the Over first (${cl[0] && cl[0].books.fd})`);
    ok(cl[1] && cl[1].fv.dk[1] > cl[1].fv.dk[0] && cl[1].books.dk.join() === '113,-133', `CBB: an Under, the Over first and the Under second as the page reads it (${cl[1] && cl[1].books.dk})`);
    ok(cl[2] && cl[2].fv.fd[0] < cl[2].fv.fd[1] && cl[2].books.fd.join() === '108,-127', `CBB: "Utah State +6.5" is the No of "BYU -6.5", turned round to read first (${cl[2] && cl[2].books.fd})`);
    ok(cl[3] && cl[3].fv.fd[0] < 0.3 && cl[3].books.fd.join() === '233,-285', `CBB: the away team's moneyline off the home team's line (${cl[3] && cl[3].books.fd})`);
    const cf = a['cbb|' + cbbFar.key], fl = cf ? cf.legs.map(L => L.sharp) : [];
    ok(cf && fl[0] && fl[0].fv.dk && !fl[0].fv.fd && !fl[0].books.fd && !fl[0].nm.fd && near4(fl[0].bk, fl[0].fv.dk[0]) && !fl[1],
      `a book far off the leg's fair (FD's o70.5 at +900-odd, the leg +106): left out, DK kept and the average DK's alone; a leg with only a far book: no note (${cf && JSON.stringify(fl[0] && fl[0].fv)}, ${cf && JSON.stringify(fl[1])})`);
    const mc = a['nhl|' + mcdavid.key];
    ok(mc && mc.legs[0].sharp && mc.legs[0].sharp.books.fd.join() === '113,-133' && mc.legs[1].sharp && mc.legs[1].sharp.fv.dk, `NHL props: McDavid's goal and shots off his NHL read (${mc && mc.legs[0].sharp && mc.legs[0].sharp.books.fd})`);
    ok(notes({ x: a['nhl|' + hockey.key] }) === 0, 'an NHL "points" on a player of the same name: no NBA books under it');
    const so = a['soccer|' + soccer.key];
    ok(so && so.legs[0].sharp === true && so.legs[1].sharp === false, 'soccer: sharp true / false is Pinnacle\'s mark, left as it is');
    const st = a['nba|' + stale.key], st0 = c['nba|' + stale.key];
    ok(st && !('sharp' in st.legs[0]) && !('sharp' in st0.legs[0]), 'a row saved before 12-9 with the blend\'s note: taken off (and a read 7 hours old is not shown)');
    const disk = fs.readFileSync(path.join(A.dir, 'novig_scan_boards.json'), 'utf8');
    ok(!/"fv":|"near":/.test(disk), 'the board file on disk has no note: only the copy sent to a page does');

    // ---- 4. fvb
    const SPORTSBOOK = /^(fd|dk|pin|mgm|czr|fan|score|espn|365|hr|br|circa|bally|parx|st|fliff|bov|bol|books)$/;
    const fvb = Object.entries(a).flatMap(([k, r]) => r.legs.flatMap(L => (L.fvb || []).map(x => [k, x])));
    ok(fvb.length > 0 && fvb.every(([k, x]) => ['novig', 'kalshi', 'polymarket'].includes(x) || (x === 'pinnacle' && k.startsWith('soccer|'))) && !fvb.some(([, x]) => SPORTSBOOK.test(x)),
      `fvb lists the exchanges only, Pinnacle on soccer alone (${[...new Set(fvb.map(x => x[1]))].join(', ')})`);
    ok(JSON.stringify(g.legs[0].fvb) === '["kalshi"]' && g.legs[0].sharp.fv.fd && JSON.stringify(so.legs[0].fvb) === '["pinnacle"]', 'a leg with FD\'s price under it: its fair value\'s book is still Kalshi alone');

    // ---- 5. the page
    const Uf = f => fs.readFileSync(path.join(ROOT, 'public', 'utils', f), 'utf8');
    const win = { legText: t => t, legRank: () => 0 };
    const ctx = vm.createContext({ window: win, navigator: { userAgent: '' }, location: { search: '' }, localStorage: { getItem() { return null; }, setItem() {} },
      document: { addEventListener() {}, getElementById() { return null; }, readyState: 'complete' }, console, Date, Math });
    for (const f of ['fmt.js', 'booklogos.js', 'legbooks.js']) vm.runInContext(Uf(f), ctx);
    vm.runInContext(Uf('slipview.js') + '\nwindow.__legList = legList;', ctx);
    const html = legs => win.__legList(legs), tlb = h => (h.match(/<span class="tlb">(.*?)<\/span><\/div>/) || [])[1] || '';
    const txt = h => h.replace(/<img[^>]*alt="([^"]*)"[^>]*>/g, '[$1]').replace(/ title="[^"]*"/g, '').replace(/<[^>]+>/g, '');
    let h = html([got.legs[0]]);
    console.log('     the line: ' + txt(tlb(h)).trim());
    ok(/other books/.test(tlb(h)) && /\(not in fair\)/.test(tlb(h)), 'the line is drawn under the leg and says "other books (not in fair)"');
    // (Max, 12-9: "Just show the average of the other books. Equal is fine. And all logos")
    ok(/class="lgbk lgavg">[−-]112<\/span>/.test(tlb(h)) && /logos\/fanduel\.png/.test(tlb(h)) && /logos\/draftkings\.png/.test(tlb(h)) && !/png[^>]*> [−-]11[04]/.test(tlb(h)), 'one number, the books\' equal average (FD −114, DK −110: −112), then every book\'s logo with no price of its own');
    ok(/FD [−-]114 \(posted/.test(tlb(h)) && /DK [−-]110 \(posted/.test(tlb(h)), 'each book\'s own price in the hover');
    ok(/not part of the leg&#39;s fair value/.test(tlb(h)) && /posted [−-]127/.test(tlb(h)) && /Read from Pikkit 4 min ago/.test(tlb(h)), 'the hover: not part of the fair value, each posted price, how old the read is');
    ok(!/blend|lower of the two|books disagree|⚠/i.test(h), 'nothing about a blend, a lower price or a warning');
    ok(!/ old</.test(h), 'a read 4 minutes old: no age on the line');
    { const L2 = JSON.parse(JSON.stringify(got.legs[0])); L2.sharp.at = Date.now() - 135 * 60000;
      ok(/<span class="lgold">2h old<\/span>/.test(tlb(html([L2]))), 'a read over an hour old (kept up to PIKKIT_LINES_SHOW_H, 6 h): still shown, "2h old" on the line'); }
    const fair = h.match(/<span class="tlf">.*?<\/span><span class="tlb">/)[0];
    ok(/fair<\/small> <b>[−-]112<\/b>/.test(fair) && !/fanduel|draftkings/.test(fair), 'the fair value beside it is the leg\'s own, with no sportsbook\'s logo after it');
    h = html([g.legs[2]]);
    ok(/class="lgbk lgavg">[−-]105<\/span>/.test(tlb(h)) && /logos\/pinnacle\.png/.test(tlb(h)), 'an Under shows the books\' Under (Pinny alone: −105)');
    h = html([got.legs[1]]);
    ok(/other books/.test(tlb(h)) && /≤10 /.test(tlb(h)) && /≤8 /.test(tlb(h)) && /No other book posts this leg&#39;s own line/.test(tlb(h)), 'no book on the line: the nearest lines, named as lines (≤10, ≤8)');
    ok(tlb(html([so.legs[0]])) === '' && tlb(html([{ text: 'A', fair: -110 }])) === '' && tlb(html([{ text: 'A', fair: -110, sharp: { ex: 0.5, warn: true } }])) === '', 'no note, soccer\'s mark, or an old blend\'s note with no prices: no line');
    for (const f of ['nba_scan.html', 'best.html', 'open_bets.html']) ok(/<script src="utils\/legbooks\.js"><\/script>/.test(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')), f + ' loads utils/legbooks.js');

    // ---- 6. Pikkit's budget
    const wait = Math.max(0, X.at + 16000 - Date.now());
    console.log('     (waiting ' + Math.round(wait / 1000) + ' s for the read-ahead\'s first round)');
    await sleep(wait);
    const x = ASKS['sid-x'] || { ahead: 0 }, y = ASKS['sid-y'] || { ahead: 0 }, z = ASKS['sid-z'] || { ahead: 0 };
    ok(x.ahead === 40, `40 players to read, nothing else asked: the read-ahead stops at two thirds of the budget (${x.ahead} asks of 60)`);
    ok(y.ahead === 0, `40 asks gone in the last 5 minutes: the read-ahead asks nothing (${y.ahead})`);
    ok(z.ahead === 0 && !/reading ahead/.test(Z.out) && /reading ahead/.test(X.out), `BOOK_PRICES=0: no read-ahead (${z.ahead})`);
    for (const [nm, p, sid] of [['after the read-ahead\'s 40', X, 'sid-x'], ['with 40 asks gone', Y, 'sid-y'], ['with BOOK_PRICES=0', Z, 'sid-z']]) {
      const r = await call(p, 'POST', '/api/nba/pikkit-sync');
      let bet = null;
      for (let i = 0; i < 30 && !bet; i++) { bet = ((await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || []).find(q => q.pnl === 299.3); if (!bet) await sleep(300); }
      ok(r.s === 200 && bet && bet.res === 'won' && (ASKS[sid] || {}).sync >= 2, `the bets' sync runs ${nm} and keeps its bet (${r.s}${r.j.error ? ': ' + r.j.error : ''}, ${(ASKS[sid] || {}).sync} asks)`);
    }
    await sleep(3000);
    ok((ASKS['sid-x'] || {}).ahead === 40 && (ASKS['sid-y'] || {}).ahead === 0, 'and the read-ahead has asked nothing more since');

    // ---- 7. fewer asks a player
    // a round's line in the log, and what Pikkit was asked during it
    const round = async (p, n) => { for (let i = 0; i < 300 && p.rounds.length < n; i++) await sleep(100); if (p.rounds.length < n) throw new Error('round ' + n + ' did not finish:\n' + p.out.slice(-1500)); return (p.out.match(/round done: [^\n]*/g) || [])[n - 1]; };
    const take = (p, sid, n) => { const log = ASKS[sid].log.filter(x => x.t >= p.at && x.t <= p.rounds[n - 1] && (n < 2 || x.t > p.rounds[n - 2])), c = k => log.filter(x => x.kind === k).length;
      return { n: log.length, search: c('search'), odds: c('odds'), slip: c('slip'), slips: log.filter(x => x.kind === 'slip').map(x => x.ids) }; };
    const logOf = (p, n) => p.out.split(/round done: [^\n]*\n/)[n - 1] || '';   // the log's lines of round n
    const whoIn = ids => [...new Set(ids.map(id => id.split('|')[0].slice(3)))];
    const clean = slips => slips.every(ids => !ids.some(id => id.includes('|o|')) || !ids.some(id => id.includes('|u|')));
    let line = await round(P1, 1), t = take(P1, 'sid-p1', 1);
    console.log('     ' + line);
    ok(t.search === 8 && t.odds === 6 && t.slip === 12 && /7 players read, 6 priced, 26 asks/.test(line), `a first read: a search, the list of markets and two slips a player, 4 asks (${t.search} searches, ${t.odds} lists, ${t.slip} slips: ${t.n} asks for 6 players and a name Pikkit does not have)`);
    ok(t.slips.every(ids => whoIn(ids).length === 1) && clean(t.slips), 'one player a slip (PIKKIT_SLIP_PLAYERS=1), his Overs in one and his Unders in another');
    line = await round(P1, 2); t = take(P1, 'sid-p1', 2);
    console.log('     ' + line);
    ok(t.search === 0 && t.odds === 0 && t.slip === 12 && /6 players read, 6 priced, 12 asks \(2\.0 a player\)/.test(line), `the second read of the same players: the two slips alone, 2 asks a player (${t.search} searches, ${t.odds} lists, ${t.slip} slips)`);
    ok(/Ghost Nobody/.test(logOf(P1, 1)) && !/Ghost Nobody/.test(logOf(P1, 2)), 'a name Pikkit\'s search does not have is not searched again');
    let nr = P1.rounds.length + 1; await round(P1, nr);   // (just after a round, so the next one is whole)
    ASKS['sid-p1'].ver[pidOf('Adam One')] = 2;   // Adam's picks are new ones: his kept list's are not priced any more
    line = await round(P1, ++nr); t = take(P1, 'sid-p1', nr);
    const adam = ((await call(P1, 'GET', '/api/nba/novig-scan?league=nba')).j.rows || []).find(r => r.player === 'Adam One');
    ok(t.odds === 1 && t.search === 0 && t.slip === 14 && adam && adam.legs[0].sharp && adam.legs[0].sharp.fv, `a kept pick the slip no longer prices: his list is read again at once, and he is priced (${t.odds} list, ${t.slip} slips)`);
    const n0 = adam.legs[0].sharp, n1u = adam.legs[1].sharp;
    ok(n0.books.fd.join() === '-115,-115' && n0.books.dk.join() === '-125,-100' && !n0.fv.novig && n1u && n1u.fv.fd, `his note is each book's own straight price (DK ${n0.books.dk}), never the slip's parlay or SGP price, and no exchange's`);
    await sleep(6500);   // (the ids are written a few seconds after a read)
    const ids = JSON.parse(fs.readFileSync(path.join(P1.dir, 'pikkit_ids.json'), 'utf8'));
    ok(Object.keys(ids.players).length === 6 && ids.players.adamone.id === pidOf('Adam One') && ids.none.ghostnobody > 0, 'pikkit_ids.json: each player\'s Pikkit id, and the name it does not have');
    P1.kill('SIGKILL'); fs.rmSync(path.join(P1.dir, 'pikkit_lines.json'), { force: true });
    const P1b = boot({}, Object.assign({ PIKKIT_SLIP_PLAYERS: '1' }, QUICK), P1.dir); servers[servers.indexOf(P1)] = P1b; P1 = P1b;
    await up(P1b);
    line = await round(P1b, 1); t = take(P1b, 'sid-p1', 1);
    console.log('     ' + line);
    ok(t.search === 0 && t.odds === 6 && t.slip === 12, `after a restart: no player searched for again, 3 asks a player (${t.search} searches, ${t.odds} lists, ${t.slip} slips)`);

    // ---- 8. one slip across players
    const want = [['adamone', 'carltwo', 'evanthree'], ['braddone', 'deantwo', 'fredthree']].map(x => x.join().replace('braddone', 'bradone'));
    const multi = t2 => t2.slips.filter(ids => whoIn(ids).length > 1).map(ids => whoIn(ids).sort().join());
    line = await round(P2, 1); t = take(P2, 'sid-p2', 1);
    console.log('     ' + line);
    (logOf(P2, 1).match(/\[pikkit-lines\] slip \d[^\n]*/g) || []).slice(0, 2).forEach(l => console.log('     ' + l));
    const m1 = multi(t);
    // (12-17: the line is in the order of the slips' EV, here all one, so the plan's: a slip is the next three players of
    // three games. Ghost Nobody, whom Pikkit does not have, takes a place in the second, so Fred Three is asked alone.)
    const two = 'bradone,deantwo';
    ok(t.slip === 6 && m1.join(' / ') === [want[0], want[0], two, two].join(' / '), `PIKKIT_SLIP_PLAYERS=3: three players of three games in one pair of slips, then the next (${m1.join(' / ')})`);
    ok(clean(t.slips) && t.slips.every(ids => ids.length === 2 * whoIn(ids).length), 'Overs in one slip and Unders in another, never both sides of a line; one player a game');
    ok(t.n === 20 && /6 priced, 20 asks/.test(line), `20 asks where one player a slip took 26 (${t.n})`);
    ok(/slip 1: nba, one player a game · ONE: Adam One · TWO: Carl Two · THR: Evan Three/.test(logOf(P2, 1)) && /slip 2: nba, one player a game · ONE: Brad One · TWO: Dean Two/.test(logOf(P2, 1)), 'the log names each slip\'s games and players');
    line = await round(P2, 2); t = take(P2, 'sid-p2', 2);
    console.log('     ' + line);
    ok(multi(t).join(' / ') === [want[0], want[0], want[1], want[1]].join(' / ') && t.n === 4 && /6 priced, 4 asks \(0\.7 a player\)/.test(line), `the next round, the name Pikkit does not have left out: the six in two pairs of slips, 4 asks (${t.n})`);
    const carl = ((await call(P2, 'GET', '/api/nba/novig-scan?league=nba')).j.rows || []).find(r => r.player === 'Carl Two');
    ok(carl && carl.legs[0].sharp && carl.legs[0].sharp.books.dk.join() === '-125,-100' && carl.legs[0].sharp.books.fd.join() === '-115,-115', `each pick's price is its own straight entry's (${carl && carl.legs[0].sharp && JSON.stringify(carl.legs[0].sharp.books)}), not the slip's parlay (49.00x)`);
    for (const [P, sid, re, what] of [[P3, 'sid-p3', /was not priced whole: Pikkit answered 200, 4 of 6 picks with no straight entry \(Carl Two o19\.5 pts/, 'leaves other players\' picks out of straight'], [P4, 'sid-p4', /was not priced whole: Pikkit answered 400, 6 of 6 picks/, 'refuses a slip of several players']]) {
      line = await round(P, 1); t = take(P, sid, 1);
      console.log('     ' + (P.out.match(/\[pikkit-lines\] a slip of[^\n]*/) || ['(no fallback line)'])[0]);
      ok(re.test(logOf(P, 1)) && (logOf(P, 1).match(/was not priced whole/g) || []).length === 1 && !P.out.includes(sid), `Pikkit ${what}: said once in the log, without the session`);
      ok(/7 players read, 6 priced/.test(line) && /then one player a slip/.test(line) && multi(t).length <= 2 && clean(t.slips), `and the round goes on one player a slip: all six priced (${line.replace(/^round done: /, '')})`);
    }

    // ---- 9. the slips' EV decides who is asked first, and only the slips' own lines are asked (Max, 12-17: "i would
    // like it to pull all FVs for lines we have high EV combos for")
    line = await round(P5, 1); t = take(P5, 'sid-p5', 1);
    console.log('     ' + line);
    const order = t.slips.map(ids => whoIn(ids)[0]).filter((w, i, a2) => a2.indexOf(w) === i).join(' > ');
    ok(order === 'fredthree > adamone > carltwo', `the player on the best slip is asked first, whatever his game's start (12%, 3%, -5%: ${order})`);
    const fred = t.slips.filter(ids => whoIn(ids)[0] === 'fredthree'), adam9 = t.slips.filter(ids => whoIn(ids)[0] === 'adamone');
    ok(fred.length === 2 && fred.every(ids => ids.length === 1 && ids[0].includes('|pts|')) && adam9.every(ids => ids.length === 2), `a stat none of his slips is on is not asked (Fred's rebounds: ${fred.map(ids => ids.join()).join(' / ')})`);
    ok(/3 players of 3 on the boards, 2 on a slip at 0% EV or better first/.test(P5.out), 'the log says how many players are on a slip at the EV or better');

    // ---- 10. the books' price on a college line, written for the scanners (book_lines.json; Max, 12-17: "for far our
    // games, like CFB, its a good help for FV"): by Novig's outcome id, the leg's own side, FanDuel's where it has the line
    const bl = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'book_lines.json'), 'utf8')); } catch (_) { return null; } };
    for (let i = 0; i < 100 && !bl(A.dir); i++) await sleep(300);
    const fa = bl(A.dir) || { legs: {} }, fb = bl(B.dir), E = n => fa.legs[U(n)];
    // sgp.devig_worst(0.55, 0.5)[0], (0.56, 0.48)[1], (0.74, 0.3)[1]: each the lowest of the four devigs
    ok(E(17) && near4(E(17).p, n1.fv.dk[0]) && E(17).bk.join() === 'fd' && E(17).n === 1 && near4(E(17).w, 0.05), `a college team total FanDuel has: its no-vig Over (${E(17) && E(17).p}, width ${E(17) && E(17).w})`);
    ok(E(19) && E(19).p > 0.44 && E(19).p < 0.47 && E(20) && E(20).p > 0.27 && E(20).p < 0.29, `"Utah State +6.5" and its moneyline: the other team's line turned round (${E(19) && E(19).p}, ${E(20) && E(20).p})`);
    ok(!E(18), 'a line only DraftKings has: not written (Pinnacle or FanDuel, else three books)');
    ok(!E(23), 'two books 0.4 apart on a line: neither is written');
    ok(Object.keys(fa.legs).every(id => [17, 19, 20, 24].some(n => U(n) === id)), `no prop, NBA, NFL, NHL or soccer leg is in the file (${Object.keys(fa.legs).length} college sides)`);
    ok(!fb || !Object.keys(fb.legs || {}).length, 'BOOK_PRICES=0: nothing written');
  } catch (e) {
    fails++; console.log('FAIL the check stopped: ' + (e && e.stack || e));
    for (const p of servers) if (/Error|error/.test(p.out)) console.log(p.out.slice(-1500));
  } finally {
    servers.forEach(stop); pk.close();
  }
  console.log(fails ? `${fails} BOOK PRICES CHECK(S) FAILED` : 'BOOK PRICES CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
