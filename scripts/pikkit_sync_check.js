// The Pikkit sync gets its turn (Max, 12-5: ProphetX bets of 12-4 "Aren't graded", "Novig missing a lot of bets from
// Pikkit too"). From the evening of 12-4 nearly every sync was refused "Pikkit's budget is used (60 asks in 5 min)":
// the scans' line reads used the whole budget and a sync's ask gave up after 15 s. And the sync ran only when Open
// bets was opened. A real server.js, a stand-in for every Python script and a stand-in Pikkit with one settled
// ProphetX NBA parlay. Covers:
//   1. a full budget that frees in ~20 s: the page is answered "pending" at once, and the sync goes on, waits, and
//      keeps the bet with its result (before: refused, 502; then, waiting minutes, cut off on the phone)
//   2. 45 asks in the window: a sync still runs (its room), and a line read is then refused (the room is the sync's)
//   3. no page at all: the server syncs on its own (PIKKIT_SYNC_MIN) and the bet is kept with its result
//   4. a new session's history (25 pages), the budget running out on its third page: the two pages read are kept,
//      and where it stopped (before: the sync failed whole and the next began again at the first page)
//   5. the next sync goes on from there, 8 pages a sync
//   6. "I bet" notes (Max, 12-5: "after 24 hours it can't find a match, you can delete it"): one Pikkit has is
//      matched; one Pikkit never had, made 30 h ago, is let go and not brought back when the device sends it again;
//      one made 2 h ago, one graded by hand, and one whose bet Pikkit has in a league not kept (Novig NHL) stay
//   7, 8. a flag made on another book's board; a dummy leg
//   9. an NBA props flag never joined to a college football bet at a like price and time (12-15, Clingan and North
//      Texas), and a join the old rule made let go of at the next sync
//      and an open Novig bet at Pikkit's price, no fee taken off again (12-22)
//   11. notes older than the week a sync reads (12-22: nine Novig wins on slips that lost): read again once, and one
//      joined by game and price to a bet that is not its own lets go of it; the bet is kept under its own legs
//   12. that reading cut short (an error of Pikkit's, then a restart): it goes on by itself from where it was (12-22)
//   13. receiving yards worded "Rec. Yards" (12-22), and the bets kept without them
//   15. bets on one slip Pikkit now has as one (12-24): one bet at all the dollars, the others let go, none counted twice
// Expected final line: "PIKKIT SYNC CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// ---- a stand-in Pikkit: one settled ProphetX NBA same-game parlay, won ----
const SID = 'owner-session-' + crypto.randomBytes(12).toString('hex');
const hex24 = (t, n) => Math.floor(t / 1000).toString(16).padStart(8, '0') + crypto.createHash('md5').update(String(n)).digest('hex').slice(0, 16);
const NBA = '5fc19b4e542917b3cedce72d';
const pick = name => ({ pick_name: name, pick_context: [{ type: 'string', value: 'ATL' }, { type: 'string', value: 'OKC' }, { type: 'time', value: new Date(Date.now() - 20 * 3600000).toISOString() }],
  linking_context: { league: NBA, event: 'ev1' } });
const BET = { _id: hex24(Date.now() - 26 * 3600000, 'px1'), type: 'parlay', institution_id: 'inst-px', odds: 3.05, is_sgp: true, status: 'SETTLED_WIN', amount: 146, profit: 299.3,
  picks: [pick('Over 20.5 · Nickeil Alexander-Walker Points'), pick('Over 3.5 · Nickeil Alexander-Walker Threes')] };
// the account's history, newest first: the bet above, then 499 older ones (10 days back and more)
const HIST = [BET].concat(Array.from({ length: 499 }, (_, i) => Object.assign({}, BET, { _id: hex24(Date.now() - (10 * 24 + i) * 3600000, 'old' + i), amount: 10 + (i % 7), profit: 20 })));
let FAIL_AT = Infinity;   // unfiltered asks from this offset on answer 500 (test 12)
let asks = 0, FRONT = [];   // FRONT: bets ahead of the history (test 6)
const offsets = [];   // the offset of each unfiltered /user/bets ask
const pk = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  asks++;
  const send = (st, j) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  if (req.headers.authorization !== SID) return send(401, { message: 'Unauthorized' });
  if (u.pathname === '/login/validate') return send(200, { region_code: 'KS' });
  if (u.pathname === '/user/bets/filters') return send(200, [{ _id: 'f1', display_value: 'Bet Status', options: [{ _id: 'o1', display_value: 'Open' }] }]);
  if (u.pathname === '/user/bets') {
    if (u.searchParams.get('f1')) return send(200, []);
    const off = Number(u.searchParams.get('offset')) || 0;
    offsets.push(off);
    if (off >= FAIL_AT) return send(500, {});
    return send(200, FRONT.concat(HIST).slice(off, off + Number(u.searchParams.get('limit') || 20)));
  }
  if (u.pathname.startsWith('/bet/')) return send(200, { bet_details: [{ value: 'institution', display_name: 'ProphetX' }], bet_info: { events: [{ event_info: { league: 'NBA' }, picks: [{ linking_context: { league: NBA } }] }] } });
  send(404, { message: 'not here' });
});

// A server on a fresh data folder: the owner's Pikkit session kept, and the budget's asks of the last 5 minutes as
// a redeploy would leave them (pikkit_limits.json: [when, read-ahead?]).
function boot(port, sent, extra, opt) {
  const dir = (opt && opt.dir) || fs.mkdtempSync(path.join(os.tmpdir(), 'pikkit-sync-'));
  if (opt && opt.ledger) fs.writeFileSync(path.join(dir, 'bet_ledger.json'), JSON.stringify(opt.ledger));
  if (!(opt && opt.dir)) fs.writeFileSync(path.join(dir, 'pikkit_session.json'), JSON.stringify(Object.assign({ sid: SID, at: Date.now(), backfilled: Date.now(), lgv: 5, books: {}, leagues: {} }, opt && opt.session)));
  fs.writeFileSync(path.join(dir, 'pikkit_limits.json'), JSON.stringify({ hold: 0, cap: 60, capAt: Date.now(), n429: 0, at429: 0, sent }));
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', DATABASE_URL: '',
    PIKKIT_API: 'http://127.0.0.1:' + pk.address().port, PIKKIT_GAP_MS: '100', PIKKIT_BG_GAP_MS: '100', PIKKIT_SYNC_MIN: '600' }, extra || {});
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'KALSHI_VAULT_KEY']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.dir = dir; p.port = port;
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(p) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${p.port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start:\n' + p.out.slice(-2000)); }
async function call(p, method, url) {
  const r = await fetch(`http://127.0.0.1:${p.port}${url}`, { method, headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j };
}
const pxBets = async p => ((await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || []).filter(b => b.book === 'prophetx' && b.src === 'pikkit');
const pxBet = async p => (await pxBets(p)).find(b => b.pnl === 299.3);
const stop = (p, keep) => { if (p) { p.kill('SIGKILL'); if (!keep) require('./_rmdir')(p.dir); } };
const session = p => {   // (read while the server is writing it, it is cut short: read again)
  for (let i = 0; ; i++) try { return JSON.parse(fs.readFileSync(path.join(p.dir, 'pikkit_session.json'), 'utf8')); } catch (e) { if (i >= 20) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); }
};
const port0 = require('./_port')();

(async () => {
  await new Promise(r => pk.listen(0, '127.0.0.1', r));
  let p;
  try {
    // 1. the budget full (60 asks 280 s ago, the page's kind): room again in ~20 s. The page is answered in 3 s
    //    (PIKKIT_ROUTE_MS; 25 s on the server) that the sync goes on, and it does (12-5: the phone's "Load failed")
    const t = Date.now();
    p = boot(port0, Array.from({ length: 60 }, () => [t - 280000, 0]), { PIKKIT_ROUTE_MS: '3000' });
    await up(p);
    const t1 = Date.now(), r1 = await call(p, 'POST', '/api/nba/pikkit-sync'), took = Date.now() - t1;
    ok(r1.s === 200 && r1.j.pending === true && took < 6000, 'a sync waiting on the budget answers the page at once, pending (' + r1.s + (r1.j.error ? ': ' + r1.j.error : '') + ', ' + Math.round(took / 1000) + ' s)');
    let b1 = null;
    for (let i = 0; i < 60 && !b1; i++) { await sleep(500); b1 = await pxBet(p); }
    ok(b1 && b1.res === 'won' && b1.pnl === 299.3, '... goes on, and keeps the settled ProphetX bet with its result (' + (b1 ? b1.res + ' ' + b1.pnl + ', ' + Math.round((Date.now() - t1) / 1000) + ' s' : 'none') + ')');
    stop(p); p = null;

    // 2. 45 line reads in the last minute: the sync has its room; a line read then has none
    p = boot(port0 + 1, Array.from({ length: 45 }, (_, i) => [Date.now() - 60000 + i * 100, 0]));
    await up(p);
    const r2 = await call(p, 'POST', '/api/nba/pikkit-sync');
    ok(r2.s === 200 && r2.j.saved >= 1, 'with 45 asks used, the sync runs (' + r2.s + ', ' + r2.j.saved + ' kept)');
    const before = asks, r3 = await call(p, 'GET', '/api/nba/pikkit-lines-probe?name=' + encodeURIComponent('Nickeil Alexander-Walker'));
    ok(r3.s === 502 && /budget is used/.test(r3.j.error || '') && asks === before, 'a line read past 45 is refused, nothing asked (' + r3.s + (r3.j.error ? ': ' + r3.j.error : '') + ')');
    stop(p); p = null;

    // 3. no page: the server syncs on its own (every 3 s here)
    p = boot(port0 + 2, [], { PIKKIT_SYNC_MIN: '0.05' });
    await up(p);
    let b3 = null;
    for (let i = 0; i < 40 && !b3; i++) { await sleep(500); b3 = await pxBet(p); }
    ok(b3 && b3.res === 'won', 'the server syncs with no page open (' + (b3 ? b3.res : 'nothing kept') + ')');
    ok(/Pikkit read: \d+ rows/.test(p.out), '... and says so in the log');
    ok(!p.out.includes(SID), 'the session ID is not in the log');
    stop(p); p = null;

    // 4. a new session (its history not read yet; its book and league already named), 40 asks in the last minute:
    //    the open bets and the week (3 asks, the sync's turn) go, then 2 history pages at the line reads' turn (45)
    p = boot(port0 + 3, Array.from({ length: 40 }, () => [Date.now() - 60000, 0]), {}, { session: { backfilled: 0, lgv: 0, books: { 'inst-px': 'ProphetX' }, leagues: { [NBA]: 'NBA' } } });
    await up(p);
    offsets.length = 0;
    const r4 = await call(p, 'POST', '/api/nba/pikkit-sync');
    ok(r4.s === 200 && r4.j.cut === true && r4.j.history === 40, 'the history read stops at the budget, kept so far (' + r4.s + ', cut ' + r4.j.cut + ', ' + r4.j.history + ' in' + (r4.j.error ? ': ' + r4.j.error : '') + ')');
    const n4 = (await pxBets(p)).length, s4 = session(p);
    ok(n4 === 40 && (await pxBet(p)) && (await pxBet(p)).res === 'won', 'the 40 bets read are kept, the settled one won (' + n4 + ')');
    ok(s4.backOff === 40 && !s4.backfilled, 'where it stopped is kept with the session (' + s4.backOff + ')');
    stop(p, true);

    // 5. the next sync (a restart, the budget free) goes on from offset 40, 8 pages
    const dir5 = p.dir; p = null;
    fs.writeFileSync(path.join(dir5, 'pikkit_session.json'), JSON.stringify(Object.assign(s4, { synced: 0 })));   // (past the once-a-minute answer)
    p = boot(port0 + 4, [], {}, { dir: dir5 });
    await up(p);
    offsets.length = 0;
    const r5 = await call(p, 'POST', '/api/nba/pikkit-sync');
    const back5 = offsets.slice(1);   // (the first: the week's page)
    ok(r5.s === 200 && back5[0] === 40 && back5.length === 8 && r5.j.history === 200, 'the next sync goes on from 40 (' + back5.join(',') + '; ' + r5.j.history + ' in)');
    ok((await pxBets(p)).length === 200, 'the bets of those pages are kept (' + (await pxBets(p)).length + ')');
    stop(p); p = null;

    // 6. "I bet" notes, 24 hours on
    const NHL = '5fc19b4e542917b3cedce72e', H = 3600000, now6 = Date.now();
    FRONT = [{ _id: hex24(now6 - 29 * H, 'nhl1'), type: 'parlay', institution_id: 'inst-nv', odds: 8.55, is_sgp: true, status: 'PLACED', amount: 50, profit: null,
      picks: [Object.assign(pick('Over 1.5 · Matthew Schaefer Points'), { linking_context: { league: NHL, event: 'ev9' } }), Object.assign(pick('Over 1.5 · Mathew Barzal Points'), { linking_context: { league: NHL, event: 'ev9' } })] }];
    const note = (id, o) => Object.assign({ id, book: 'prophetx', via: 'note', board: 'pxnba', lg: 'nba', stake: 100, x: 4.35, label: 'note ' + id, starts: now6 - 20 * H }, o);
    const L6 = {
      'n:match1': note('n:match1', { at: now6 - 26 * H - 5 * 60000, player: 'Nickeil Alexander-Walker', x: 3.05, stake: 146,
        legs: [{ stat: 'pts', line: 20.5, side: 'over' }, { stat: 'tpm', line: 3.5, side: 'over' }] }),
      'n:never1': note('n:never1', { at: now6 - 30 * H, player: 'Jalen Brunson', legs: [{ stat: 'pts', line: 24.5, side: 'over' }, { stat: 'ast', line: 6.5, side: 'over' }] }),
      'n:young1': note('n:young1', { at: now6 - 2 * H, player: 'Stephon Castle', legs: [{ stat: 'pts', line: 17.5, side: 'over' }, { stat: 'reb', line: 5.5, side: 'over' }] }),
      'n:hand01': note('n:hand01', { at: now6 - 30 * H, player: 'Dylan Harper', legs: [{ stat: 'pts', line: 17.5, side: 'over' }], res: 'lost', pnl: -100, graded: 'hand' }),
      'n:nhl001': note('n:nhl001', { at: now6 - 29 * H - 10 * 60000, book: 'novig', board: 'nhl', lg: 'nhl', player: 'Matthew Schaefer + Mathew Barzal', legs: [], x: 8.55, stake: 50 }),
    };
    p = boot(port0 + 5, [], {}, { ledger: L6, session: { books: { 'inst-px': 'ProphetX', 'inst-nv': 'Novig' }, leagues: { [NBA]: 'NBA', [NHL]: 'NHL' } } });
    await up(p);
    const r6 = await call(p, 'POST', '/api/nba/pikkit-sync');
    const ids6 = new Map(((await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || []).map(b => [b.id, b]));
    ok(r6.s === 200 && r6.j.unbet === 1, 'one note let go (' + r6.s + ', ' + r6.j.unbet + (r6.j.error ? ': ' + r6.j.error : '') + ')');
    ok(!ids6.has('n:never1'), '... the one Pikkit never had, made 30 h ago');
    ok(ids6.has('n:match1') && ids6.get('n:match1').res === 'won', 'the one Pikkit has is matched, and won (' + (ids6.get('n:match1') || {}).res + ')');
    ok(ids6.has('n:young1') && ids6.has('n:hand01') && ids6.has('n:nhl001'), 'kept: made 2 h ago, graded by hand, and the Novig NHL one Pikkit has');
    const re = await call(p, 'POST', '/api/nba/bet-ledger');   // (the device sending its notes again)
    await fetch(`http://127.0.0.1:${p.port}/api/nba/bet-ledger`, { method: 'POST', headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: [{ id: 'never1', at: now6 - 30 * H, stake: 100, x: 4.35, player: 'Jalen Brunson', board: 'pxnba', key: 'k1', label: 'note never1' }] }) });
    const back6 = ((await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || []).some(b => b.id === 'n:never1');
    ok(re.s === 200 && !back6, 'sent again by the device, it does not come back');
    ok(/not found on Pikkit after 24 h, let go: prophetx Jalen Brunson/.test(p.out), '... and the log says which note went');
    const ob = await fetch(`http://127.0.0.1:${p.port}/api/nba/open-bets`, { method: 'POST', headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bets: [{ id: 'never1', at: now6 - 30 * H, starts: now6 + 48 * H, stake: 100, x: 4.35, player: 'Jalen Brunson', board: 'pxnba', key: 'k1', label: 'note never1' }] }) }).then(r => r.json()).catch(e => ({ error: e.message }));
    const shown = JSON.stringify(ob).includes('Jalen Brunson');
    ok(ob && !ob.error && !shown, 'nor on My bets, its game days off (' + (ob.error || (shown ? 'shown' : 'not shown')) + ')');
    stop(p); p = null;

    // 7. A flag is the slip's, not a book's (Max, 12-8: "I don't care what book I bet it on. Tag it as both and when
    //    Pikkit sync comes through, match it"): "I bet" flagged with no dollars on Kalshi's board, the same legs bet on
    //    Novig and brought by Pikkit's sync. One bet: the flag, now Novig's, at Pikkit's dollars; no second copy.
    const now7 = Date.now(), game7 = new Date(now7 + 3 * H).toISOString();
    const pick7 = name => ({ pick_name: name, pick_context: [{ type: 'string', value: 'PHX' }, { type: 'string', value: 'DEN' }, { type: 'time', value: game7 }], linking_context: { league: NBA, event: 'ev7' } });
    FRONT = [{ _id: hex24(now7 - 2 * H + 5 * 60000, 'nvflag'), type: 'parlay', institution_id: 'inst-nv', odds: 4.2, is_sgp: true, status: 'PLACED', amount: 80, profit: null,
      picks: [pick7('Over 22.5 · Devin Booker Points'), pick7('Over 2.5 · Devin Booker Threes')] }];
    const L7 = {
      'n:flag01': { id: 'n:flag01', book: 'kalshi', via: 'note', board: 'kalshinbaall', lg: 'nba', at: now7 - 2 * H, stake: 0, flag: true, x: 3.5, player: 'Devin Booker', label: 'flag01',
        starts: now7 + 3 * H, legs: [{ stat: 'pts', line: 22.5, side: 'over' }, { stat: 'tpm', line: 2.5, side: 'over' }] },
    };
    // (and a Pikkit bet on two players, its slip found before: the positions reply sends that slip's key; Max, 12-30: "Not matching")
    L7['x:novig-kelce'] = { id: 'x:novig-kelce', xid: 'novig-kelce', via: 'export', src: 'pikkit', acct: 'owner', book: 'novig', lg: 'nfl', board: 'nfl', at: Date.now() - H, starts: Date.now() + 40 * H, stake: 25, x: 4.215, p0: 0.27,
      player: 'Patrick Mahomes II + Travis Kelce', label: 'Mahomes over 242.5 pass yards · Kelce over 4.5 receptions', key: 'KM,KR',
      legs: [{ stat: 'pyds', line: 242.5, side: 'over', text: 'over 242.5 pass yards' }, { stat: 'rec', line: 4.5, side: 'over', text: 'over 4.5 receptions' }],
      row: { key: 'KM,KR', player: 'Travis Kelce', label: 'Mahomes 243+ PASS YDS · 5+ REC', j: 0.27, legs: [{ id: 'KM', stat: 'pyds', line: 242.5, side: 'over', p: 0.5 }, { id: 'KR', stat: 'rec', line: 4.5, side: 'over', p: 0.5 }] } };
    p = boot(port0 + 6, [], {}, { ledger: L7, session: { books: { 'inst-px': 'ProphetX', 'inst-nv': 'Novig' }, leagues: { [NBA]: 'NBA' } } });
    await up(p);
    const r7 = await call(p, 'POST', '/api/nba/pikkit-sync');
    const all7 = ((await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || []).filter(b => b.player === 'Devin Booker');
    const f7 = all7.find(b => b.id === 'n:flag01');
    ok(r7.s === 200 && all7.length === 1 && f7, `one bet for the flagged slip (${r7.s}, ${all7.length}: ${all7.map(b => b.id + ' ' + b.book).join(', ')})`);
    ok(f7 && f7.book === 'novig' && f7.stake === 80 && f7.xid && f7.x > 1 && f7.x !== 3.5, `... the flag, now on Novig at Pikkit's $${f7 && f7.stake} and price ${f7 && f7.x} (not the 3.5 Kalshi showed)`);
    const kp7 = await call(p, 'GET', '/api/nba/kalshi-positions');
    const sy7 = kp7.j && kp7.j.synced && kp7.j.synced.flag01;
    ok(kp7.s === 200 && sy7 && sy7.book === 'novig' && sy7.stake === 80, 'the positions reply\'s synced names its book: ' + JSON.stringify(sy7 || kp7.j));
    const fk7 = ((kp7.j && kp7.j.file) || []).find(b => /Kelce/.test(b.player));
    ok(fk7 && fk7.key === 'KM,KR' && fk7.stake === 25, 'a bet on two players goes with its slip\'s key: ' + JSON.stringify(fk7 || (kp7.j && kp7.j.file)));
    stop(p); p = null;

    // 8. A dummy leg (Max, 12-9, a Novig SGP+ of Over 130.5 + Robert Morris O 60.5 with GTWN to win beside them,
    //    3.66x, $170: "Do bets with dummy legs map to main SGP?"): the note made on the slip of the two RMU @ DUQ legs
    //    takes Pikkit's bet, keeps the price its board showed for those two legs, and names the dummy. (Pikkit gives the
    //    slip's own price, its fee in it: 12-22.)
    const CBB = '5fc19b4e542917b3cedce7cb', now8 = Date.now(), game8 = new Date(now8 + 3 * H).toISOString(), early8 = new Date(now8 + H).toISOString();
    const pick8 = (name, a, b, t, ev) => ({ pick_name: name, pick_context: [{ type: 'string', value: a }, { type: 'string', value: b }, { type: 'time', value: t }], linking_context: { league: CBB, event: ev } });
    FRONT = [{ _id: hex24(now8 - 40 * 60000, 'nvdummy'), type: 'parlay', institution_id: 'inst-nv', odds: 3.66, is_sgp: false, status: 'PLACED', amount: 170, profit: null,
      picks: [pick8('Over 130.5 · Total', 'RMU', 'DUQ', game8, 'ev-rmu'), pick8('Robert Morris O 60.5 · Team Total', 'RMU', 'DUQ', game8, 'ev-rmu'), pick8('GTWN · Winner', 'RID', 'GTWN', early8, 'ev-gtwn')] }];
    const L8 = {
      'n:dummy1': { id: 'n:dummy1', book: 'novig', via: 'note', board: 'cbb', lg: 'cbb', at: now8 - 45 * 60000, stake: 170, x: 3.45, p0: 0.31, player: '', team: 'Robert Morris', label: 'Over 130.5 · Robert Morris O 60.5',
        starts: now8 + 3 * H, legs: [{ stat: 'total', line: 130.5, side: 'over' }, { stat: 'team total', line: 60.5, side: 'over' }] },
    };
    p = boot(port0 + 7, [], {}, { ledger: L8, session: { books: { 'inst-px': 'ProphetX', 'inst-nv': 'Novig' }, leagues: { [CBB]: 'NCAAB' } } });
    await up(p);
    const r8 = await call(p, 'POST', '/api/nba/pikkit-sync');
    const all8 = ((await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || []).filter(b => b.book === 'novig' && b.stake === 170);
    const d8 = all8.find(b => b.id === 'n:dummy1');
    ok(r8.s === 200 && all8.length === 1 && d8 && d8.xid, `the dummy bet is the note's slip, one bet (${r8.s}, ${all8.map(b => b.id).join(', ')})`);
    ok(d8 && d8.x === 3.45 && Math.abs(d8.xAll - 3.66) < 0.001 && d8.dummyX === 1.061 && /GTWN/.test(d8.dummy || ''), `... at the board's 3.45x for the two legs, 3.66x in all, the dummy named (${d8 && [d8.x, d8.xAll, d8.dummyX, d8.dummy].join(' | ')})`);
    ok(d8 && Math.abs(d8.p0 * d8.x - 1 - 0.0695) < 1e-3, '... so its EV is the slip\'s own, 6.95%, not ' + (0.31 * 3.66 - 1).toFixed(4) + ' at the whole price');
    stop(p); p = null;
    // 8b. The same bet with no flag (Max, 12-22: "Make sure you account for dummy legs"): the dummy kept and named, the whole
    //     price not taken for the parlay's own, before and after a second read, and no win said while the dummy may lose.
    p = boot(port0 + 7, [], {}, { ledger: {}, session: { books: { 'inst-px': 'ProphetX', 'inst-nv': 'Novig' }, leagues: { [CBB]: 'NCAAB' } } });
    await up(p);
    for (const w of ['read', 'read again']) {
      await call(p, 'POST', '/api/nba/pikkit-sync');
      const u8 = ((await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || []).filter(b => b.stake === 170);
      ok(u8.length === 1 && u8[0].via === 'export' && /GTWN/.test(u8[0].dummy || '') && u8[0].xAll === 3.66 && !u8[0].x, `8b. ${w}, no flag: the dummy named, 3.66x in all, no price of its own yet (${u8.map(b => [b.dummy, b.xAll, b.x].join(' | ')).join(', ')})`);
    }
    const o8 = ((await call(p, 'POST', '/api/nba/open-bets', { bets: [] })).j.bets || [])[0];
    ok(o8 && /GTWN/.test(o8.dummy || '') && Math.abs(o8.all - 170 * 3.66) < 0.01 && !o8.pays && /dummy leg/.test(o8.why || ''), `... My bets says so, $622 if all hit, no EV off the whole price (${o8 && [o8.dummy, o8.all, o8.pays, o8.why].join(' | ')})`);
    stop(p); p = null;

    // 9. Two sports are never one bet (Max, 12-15: his Clingan 13+ PTS · 13+ REB flag, 3.66x on Novig's board, took
    //    his $344 North Texas -12.5 + 1H -7.5 at +263: the games two hours apart and the prices within 3%, so the
    //    rule for legs it can't read joined them; "Why 2 of these", "Dumb rule"). (a) A fresh sync: the flag takes
    //    the Clingan bet, and North Texas is its own bet. (b) The ledger as the bad match left it: the flag lets go of
    //    North Texas, takes Clingan, and North Texas comes back as its own bet.
    const CFB = '5fc19b4e542917b3cedce7cf', now9 = Date.now();
    const pk9 = (name, lg, a, b, t, ev) => ({ pick_name: name, pick_context: [{ type: 'string', value: a }, { type: 'string', value: b }, { type: 'time', value: new Date(t).toISOString() }], linking_context: { league: lg, event: ev } });
    const nbaT = now9 + 4 * H + 5 * 60000, cfbT = now9 + 2 * H;
    const UNTID = hex24(now9 - 90 * 60000, 'unt9'), CLID = hex24(now9 - 60 * 60000, 'cl9');
    const UNT = { _id: UNTID, type: 'parlay', institution_id: 'inst-nv', odds: 3.63, is_sgp: true, status: 'PLACED', amount: 344, profit: null,
      picks: [pk9('UNT -12.5 · Spread', CFB, 'BUFF', 'UNT', cfbT, 'ev-unt'), pk9('UNT -7.5 · 1st Half Spread', CFB, 'BUFF', 'UNT', cfbT, 'ev-unt')] };
    const CLN = { _id: CLID, type: 'parlay', institution_id: 'inst-nv', odds: 3.68, is_sgp: true, status: 'PLACED', amount: 250, profit: null,
      picks: [pk9('Over 12.5 · Donovan Clingan Rebounds', NBA, 'DEN', 'POR', nbaT, 'ev-por'), pk9('Over 12.5 · Donovan Clingan Points', NBA, 'DEN', 'POR', nbaT, 'ev-por')] };
    const flag9 = o => Object.assign({ id: 'n:clin01', book: 'novig', via: 'note', board: 'nba', lg: 'nba', at: now9 - 70 * 60000, stake: 0, flag: true, x: 3.66, p0: 0.29, player: 'Donovan Clingan',
      label: '13+ PTS · 13+ REB', starts: nbaT, legs: [{ stat: 'pts', line: 12.5, side: 'over' }, { stat: 'reb', line: 12.5, side: 'over' }] }, o);
    const sess9 = { session: { books: { 'inst-nv': 'Novig' }, leagues: { [NBA]: 'NBA', [CFB]: 'NCAAF' } } };
    const look9 = async p9 => { const all = (await call(p9, 'GET', '/api/nba/bet-ledger')).j.bets || []; return { all, cl: all.find(b => b.id === 'n:clin01'), unt: all.filter(b => b.xid === 'novig-' + UNTID) }; };
    FRONT = [CLN, UNT];
    p = boot(port0 + 8, [], {}, Object.assign({ ledger: { 'n:clin01': flag9() } }, sess9));
    await up(p);
    const r9 = await call(p, 'POST', '/api/nba/pikkit-sync'), a9 = await look9(p);
    ok(r9.s === 200 && a9.cl && a9.cl.stake === 250 && a9.cl.xid === 'novig-' + CLID, `(a) the Clingan flag takes the $250 Clingan bet (${a9.cl && [a9.cl.stake, a9.cl.xid].join(' ')})`);
    ok(a9.unt.length === 1 && a9.unt[0].id !== 'n:clin01' && a9.unt[0].stake === 344, `... and North Texas is its own bet (${a9.unt.map(b => b.id + ' $' + b.stake).join(', ') || 'none'})`);
    stop(p); p = null;
    // (b) the bad match kept: the flag at North Texas's dollars and xid; Clingan's Pikkit bet kept apart
    const bad9 = flag9({ stake: 344, x: 3.66, xid: 'novig-' + UNTID, noted: { stake: 0, x: 3.66, book: 'novig' } });
    const cl9 = { id: 'px:novig-' + CLID, book: 'novig', via: 'export', board: '', lg: 'nba', at: now9 - 60 * 60000, stake: 250, x: 3.432, rawX: 3.68, xid: 'novig-' + CLID, src: 'pikkit', sgp: true,
      player: 'Donovan Clingan', label: '13+ REB · 13+ PTS', starts: nbaT, legs: [{ stat: 'rebounds', line: 12.5, side: 'over' }, { stat: 'points', line: 12.5, side: 'over' }] };
    p = boot(port0 + 9, [], {}, Object.assign({ ledger: { 'n:clin01': bad9, [cl9.id]: cl9 } }, sess9));
    await up(p);
    const r9b = await call(p, 'POST', '/api/nba/pikkit-sync'), b9 = await look9(p);
    ok(r9b.s === 200 && b9.cl && b9.cl.stake === 250 && b9.cl.xid === 'novig-' + CLID, `(b) the flag lets go of North Texas and takes Clingan's $250 (${b9.cl && [b9.cl.stake, b9.cl.xid].join(' ')})`);
    ok(b9.unt.length === 1 && b9.unt[0].id !== 'n:clin01' && b9.unt[0].stake === 344, `... North Texas back as its own bet (${b9.unt.map(b => b.id + ' $' + b.stake).join(', ') || 'none'})`);
    ok(b9.all.filter(b => b.player === 'Donovan Clingan').length === 1, '... one Clingan bet, not two');
    ok(b9.unt[0] && b9.unt[0].x === 3.63 && a9.unt[0] && a9.unt[0].x === 3.63, `... North Texas, open, at Pikkit's own 3.63x, no fee taken off again (${[a9.unt[0], b9.unt[0]].map(b => b && b.x).join(', ')})`);
    ok(/1 Novig bets put back to the price Pikkit has/.test(p.out), '... and a bet kept at the fee taken twice (3.432x) is put back to 3.68x when the ledger is read');
    ok(/let go of a Pikkit bet that was not its own/.test(p.out), '... and the log says so');
    stop(p); p = null;

    // 10. The bets outside the tool (Max, 12-15: Bet history 126 bets, +$8,279, Pikkit 138, +$11,403: "Let's match
    //     them all"): a Novig tennis SGP is kept apart (the "others"
    //     of the bet ledger's answer: Bet history counts them), never in the ledger's bets; a Fanatics parlay is not
    //     ("Ignore fanatics and all other books we don't focus on"), nor a Kalshi bet Pikkit has (the account's
    //     history has it); a second sync keeps it once. A Novig single and a parlay across games are kept there too (Max, 1-1:
    //     "Make it bring in all plays from the 4 PMs", which replaced his 12-23 "just SGPs").
    const now10 = Date.now(), T10 = '5fc19b4e542917b3cedce999';
    const pk10 = (name, lg, ev) => ({ pick_name: name, pick_context: [{ type: 'string', value: 'AAA' }, { type: 'string', value: 'BBB' }, { type: 'time', value: new Date(now10 - 5 * H).toISOString() }], linking_context: { league: lg, event: ev } });
    const b10 = (n, inst, picks, o) => Object.assign({ _id: hex24(now10 - 8 * H, n), type: 'parlay', institution_id: inst, odds: 2.5, status: 'SETTLED_WIN', amount: 100, profit: 150, picks }, o);
    FRONT = [
      b10('single10', 'inst-nv', [pk10('MCNS +4.5 · Spread', CBB, 'e1')], { type: 'straight', odds: 1.9, profit: 90 }),
      b10('cross10', 'inst-nv', [pk10('Over 20.5 · Jalen Brunson Points', NBA, 'e2'), pk10('Over 20.5 · Trae Young Points', NBA, 'e3')], { is_sgp: false }),
      b10('tennis10', 'inst-nv', [pk10('H. Grenier · Winner', T10, 'e4'), pk10('Over 22.5 · Total Games', T10, 'e4')], { is_sgp: true, status: 'SETTLED_LOSS', profit: -100 }),
      b10('fan10', 'inst-fan', [pk10('Over 20.5 · Jalen Brunson Points', NBA, 'e2'), pk10('Over 5.5 · Jalen Brunson Assists', NBA, 'e2')], { is_sgp: true, amount: 200, status: 'SETTLED_LOSS', profit: -200 }),
      b10('ks10', 'inst-ks', [pk10('Over 20.5 · Jalen Brunson Points', NBA, 'e2'), pk10('Over 5.5 · Jalen Brunson Assists', NBA, 'e2')], { is_sgp: true }),
    ];
    p = boot(port0 + 10, [], {}, { session: { books: { 'inst-px': 'ProphetX', 'inst-nv': 'Novig', 'inst-fan': 'Fanatics Sportsbook', 'inst-ks': 'Kalshi' }, leagues: { [CBB]: 'NCAAB', [NBA]: 'NBA', [T10]: 'Tennis' } } });
    await up(p);
    const r10 = await call(p, 'POST', '/api/nba/pikkit-sync');
    let g10 = (await call(p, 'GET', '/api/nba/bet-ledger')).j;
    const o10 = id => (g10.others || []).find(o => o.id === 'pk:' + id), ids10 = ['single10', 'cross10', 'tennis10'].map(n => hex24(now10 - 8 * H, n));
    ok(r10.s === 200 && (o10('novig-' + ids10[0]) || {}).outside === 'single' && (o10('novig-' + ids10[1]) || {}).outside === 'not one game' && (o10('novig-' + ids10[2]) || {}).outside === 'league tennis',
      'the tennis SGP, the single and the cross-game parlay are kept outside the tool: ' + JSON.stringify((g10.others || []).map(o => [o.book, o.outside, o.stake, o.pnl])));
    ok(!(g10.others || []).some(o => o.book === 'kalshi' || o.book === 'fanatics') && !(g10.bets || []).some(b => ids10.some(n => String(b.xid || '').endsWith(n))), '... none in the ledger\'s bets, and the Fanatics and Kalshi bets in neither');
    const s10 = (g10.others || []).reduce((t, o) => t + (o.pnl || 0), 0);
    ok(Math.abs(s10 - 140) < 0.01, '... their results Pikkit\'s: ' + s10);
    await call(p, 'POST', '/api/nba/pikkit-sync');
    g10 = (await call(p, 'GET', '/api/nba/bet-ledger')).j;
    ok((g10.others || []).length === 3, '... a second sync keeps each once (' + (g10.others || []).length + ')');
    ok(fs.existsSync(path.join(p.dir, 'bet_others.json')), '... and it is saved beside the ledger');
    // singles and cross-game parlays kept before 12-23, left in the file since (one marked notSgp): all count again
    stop(p, true);
    const KL = (...e) => e.map((g, i) => ({ text: 'KXNBAPTS-' + g + '-P' + (20 + i), stat: '', side: 'over' })), old = (id, src, outside, legs, o) => [id, Object.assign({ id, src, outside, book: src === 'pikkit' ? 'novig' : 'kalshi', lg: 'nba', at: now10 - 20 * 24 * H, stake: 10, x: 2, res: 'won', pnl: 10, legs }, o)];
    const two = [{ text: 'a' }, { text: 'b' }], keep10 = ['pk:novig-oldsingle', 'pk:novig-oldtsingle', 'pk:novig-oldcross', 'pk:novig-oldtennis', 'ks:KXMVE-CROSS', 'ks:KXMVE-DUMMY', 'ks:KXMVE-NOLEGS', 'ks:KXMVE-NO', 'kw:KXNBAPTS-G1-P20', 'kw:KXMVE-HERS', 'kw:KXMVE-HERCROSS', 'ks+:KXMVE-REST'];
    fs.writeFileSync(path.join(p.dir, 'bet_others.json'), JSON.stringify(Object.fromEntries([
      old('pk:novig-oldsingle', 'pikkit', 'single', two.slice(1), { notSgp: true }), old('pk:novig-oldtsingle', 'pikkit', 'league tennis', two.slice(1)), old('pk:novig-oldcross', 'pikkit', 'not one game', two), old('pk:novig-oldtennis', 'pikkit', 'league tennis', two),
      old('ks:KXMVE-CROSS', 'kalshi', 'not one game', KL('G1', 'G2')), old('ks:KXMVE-DUMMY', 'kalshi', 'not one game', KL('G1', 'G1', 'G2')), old('ks:KXMVE-NOLEGS', 'kalshi', 'not one game', []), old('ks:KXMVE-NO', 'kalshi', 'the No side', KL('G1', 'G1')),
      old('kw:KXNBAPTS-G1-P20', 'kalshi', 'hers', [], { acct: 'wife' }), old('kw:KXMVE-HERS', 'kalshi', 'hers', KL('G1', 'G1'), { acct: 'wife' }), old('kw:KXMVE-HERCROSS', 'kalshi', 'hers', KL('G1', 'G2'), { acct: 'wife' }), old('ks+:KXMVE-REST', 'kalshi', 'bought again on Kalshi', two)])));
    p = boot(port0 + 10, [], {}, { dir: p.dir });
    await up(p);
    g10 = (await call(p, 'GET', '/api/nba/bet-ledger')).j;
    ok(JSON.stringify((g10.others || []).map(o => o.id).sort()) === JSON.stringify(keep10.slice().sort()), 'the singles and cross-game parlays kept before count again, with the combos: ' + (g10.others || []).map(o => o.id).join(', '));
    ok(Object.keys(JSON.parse(fs.readFileSync(path.join(p.dir, 'bet_others.json'), 'utf8'))).length === 12, '... and none is deleted from the file');
    stop(p); p = null;

    // 11. Old notes: (a) a flag on "UAB team total Over 76.5 · Over 146.5" that lost, holding a win of another slip of the
    //     game; (b) one on two skaters who had no point, holding a won bet whose legs say no player it can read;
    //     (c) one that has its own bet, left as it is; (d) an old bet the ledger let go of does not come back.
    const now11 = Date.now(), t11 = now11 - 9 * 24 * H, g11 = t11 + 3 * H;
    const id11 = n => hex24(t11 + 5 * 60000, n);
    const pk11 = (n, lg, a, b, names, o) => Object.assign({ _id: id11(n), type: 'parlay', institution_id: 'inst-nv', odds: 2.9, is_sgp: true, status: 'SETTLED_WIN', amount: 200, profit: 350.78,
      picks: names.map(x => pk9(x, lg, a, b, g11, 'ev-' + n)) }, o);
    const new11 = Array.from({ length: 90 }, (_, i) => Object.assign({}, BET, { _id: hex24(now11 - (30 + i * 2) * H, 'new11' + i), type: 'straight', is_sgp: false, picks: BET.picks.slice(0, 1) }));   // (newer bets, so the old ones are past the pages of a week)
    FRONT = new11.concat([pk11('uab', CBB, 'BEL', 'UAB', ['Under 146.5 · Total', 'Under 76.5 · Team Total - UAB']),
      pk11('ana', NHL, 'ANA', 'OTT', ['Some Market · Winner', 'Other Market · Winner'], { amount: 170, profit: 452.52 }),
      pk11('own', NBA, 'ATL', 'OKC', ['Over 20.5 · Trae Young Points', 'Over 7.5 · Trae Young Assists'], { amount: 90, profit: 100 }),
      // (e): the note's own bet, seen by Pikkit 3.5 hours after it, its game over: Pikkit gives no start (12-22, WMU @ TXST)
      pk11('late', CBB, 'WMU', 'TXST', ['Over 57.5 · Total', 'Over 35.5 · Team Total - TXST'], { _id: hex24(t11 + 3.5 * H, 'late'), amount: 60, profit: 100, picks: ['Over 57.5 · Total', 'Over 35.5 · Team Total - TXST'].map(x => { const q = pk9(x, CBB, 'WMU', 'TXST', g11, 'ev-late'); q.pick_context = q.pick_context.filter(c => c.type !== 'time'); return q; }) }),
      pk11('gone', NBA, 'ATL', 'OKC', ['Over 20.5 · Jalen Johnson Points', 'Over 7.5 · Jalen Johnson Rebounds'], { amount: 77, profit: 100 })]);
    const n11 = (n, o) => Object.assign({ id: 'n:' + n + '11', book: 'novig', via: 'note', at: t11, x: 2.75, flag: true, starts: g11, xid: 'novig-' + id11(n), res: 'won', graded: 'export', settled: t11 + 9 * H, noted: { stake: 0, x: 2.75, book: 'novig' } }, o);
    const uabL = [{ stat: 'tt', side: 'over', line: 76.5, text: 'UAB team total Over 76.5' }, { stat: 'tot', side: 'over', line: 146.5, text: 'Over 146.5' }];
    const opt11 = { ledger: {
      'n:uab11': n11('uab', { board: 'cbb', lg: 'cbb', player: 'Belmont @ UAB', team: 'NCAAB', stake: 200, pnl: 350.78, label: 'UAB team total Over 76.5 · Over 146.5', legs: uabL, got: [{ v: 62, hit: false }, { v: 130, hit: false }] }),
      'n:ana11': n11('ana', { board: 'nhl', lg: 'nhl', player: 'ANA @ OTT', stake: 170, pnl: 452.52, label: 'two legs', legs: [{ stat: 'tt', side: 'over', line: 3.5, text: 'ANA team total Over 3.5' }, { stat: 'tot', side: 'over', line: 6.5, text: 'Over 6.5' }], got: [{ v: 0, hit: false }, { v: 0, hit: false }] }),
      'n:own11': n11('own', { board: 'nba', lg: 'nba', player: 'Trae Young', stake: 90, pnl: 100, label: '21+ PTS · 8+ AST', legs: [{ stat: 'pts', line: 20.5, side: 'over' }, { stat: 'ast', line: 7.5, side: 'over' }] }),
      'n:late11': n11('late', { xid: 'novig-' + hex24(t11 + 3.5 * H, 'late'), board: 'cbb', lg: 'cbb', player: 'WMU @ TXST', stake: 60, x: 2.6667, noted: { stake: 0, x: 2.7, book: 'novig' }, pnl: 100, label: 'Over 57.5 · TXST TT Over 35.5', legs: [{ stat: 'tot', side: 'over', line: 57.5, text: 'Over 57.5' }, { stat: 'tt', side: 'over', line: 35.5, text: 'TXST team total Over 35.5' }] }),
    }, session: { books: { 'inst-px': 'ProphetX', 'inst-nv': 'Novig' }, leagues: { [NBA]: 'NBA', [NHL]: 'NHL', [CBB]: 'NCAAB' }, lgv: 8 } };
    p = boot(port0 + 11, [], {}, opt11);
    await up(p);
    const r11 = await call(p, 'POST', '/api/nba/pikkit-sync');
    for (let i = 0; i < 100 && !/notes read again/.test(p.out); i++) await sleep(300);
    const b11 = (await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || [], of11 = id => b11.find(b => b.id === id), px11 = n => of11('px:novig-' + id11(n));
    ok(r11.s === 200 && /notes read again: 4 of 4, 2 let go of a bet not theirs, 2 of those/.test(p.out), 'the four old notes\' bets read again, two let go (' + ((p.out.match(/.*notes (?:not )?read again.*/) || [''])[0]) + ')');
    ok(!of11('n:uab11'), 'the UAB flag, no bet of its own on Pikkit, is gone');
    ok(px11('uab') && px11('uab').res === 'won' && px11('uab').pnl === 350.78 && /Under 146.5/.test(px11('uab').label), '... the win is kept under its own legs: ' + (px11('uab') || {}).label);
    ok(!of11('n:ana11') && px11('ana') && px11('ana').pnl === 452.52, 'legs that can\'t be compared: the box score rules the win out, and it is let go');
    ok(of11('n:own11') && of11('n:own11').xid && of11('n:own11').pnl === 100, 'the note with its own bet is left as it is');
    ok(of11('n:late11') && of11('n:late11').xid && of11('n:late11').pnl === 100, 'nor is a note let go of its own bet where Pikkit gives no start (the game over) and saw it hours later');
    ok(!px11('gone'), 'an old bet not in the ledger is not brought back');
    // (Kalshi's history, the stand-in's own $6.90 win, may be in by now: it is none of these)
    ok(b11.filter(b => b.via !== 'history').reduce((t, b) => t + (b.pnl || 0), 0).toFixed(2) === '1003.30', 'the profit is the same in all: ' + b11.reduce((t, b) => t + (b.pnl || 0), 0).toFixed(2));
    const asks11 = offsets.length;
    await call(p, 'POST', '/api/nba/pikkit-sync');
    ok((p.out.match(/notes read again/g) || []).length === 1, 'and only once (' + (offsets.length - asks11) + ' asks on the next sync)');
    stop(p); p = null;

    // 12. the same, cut short part way (Pikkit answers 500, then the server is started again): it goes on by itself, from
    //     where it was, with no sync asked (12-22: four restarts in an hour, each putting it back to the start).
    const i12 = FRONT.findIndex(b => b._id === id11('ana'));
    FRONT = FRONT.slice(0, i12).concat(Array.from({ length: 70 }, (_, i) => Object.assign({}, BET, { _id: hex24(t11 + 4 * 60000 - i * 1000, 'mid12' + i), type: 'straight', is_sgp: false, picks: BET.picks.slice(0, 1) })), FRONT.slice(i12));
    FAIL_AT = i12 + 45;
    p = boot(port0 + 12, [], { PIKKIT_REJOIN_MS: '600000' }, opt11);
    await up(p);
    await call(p, 'POST', '/api/nba/pikkit-sync');
    for (let i = 0; i < 60 && !/notes not read again/.test(p.out); i++) await sleep(300);
    const dir12 = p.dir, re12 = JSON.parse(fs.readFileSync(path.join(dir12, 'pikkit_session.json'), 'utf8')).re;
    ok(/notes not read again/.test(p.out) && re12 && re12.off > 0 && re12.n >= 1, 'cut short: its place is kept: ' + JSON.stringify(re12));
    const gone12 = new Promise(done => p.once('exit', done));
    p.kill('SIGTERM'); await Promise.race([gone12, sleep(8000)]);
    FAIL_AT = Infinity; offsets.length = 0;
    p = boot(port0 + 13, [], { PIKKIT_REJOIN_MS: '1000' }, { dir: dir12 });
    await up(p);
    for (let i = 0; i < 60 && !/notes read again/.test(p.out); i++) await sleep(300);
    const b12 = (await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || [], of12 = id => b12.find(b => b.id === id);
    ok(/notes read again: 4 of 4, 2 let go of a bet not theirs, 2 of those/.test(p.out), 'started again, it goes on with no sync and comes to the same end (' + ((p.out.match(/.*notes read again.*/) || [''])[0]) + ')');
    ok(offsets.length && Math.min(...offsets) > 0, '... from where it was, not the start: ' + offsets.join(', '));
    ok(!of12('n:uab11') && !of12('n:ana11') && of12('n:own11').xid && of12('n:late11').xid && !b12.some(b => b.off) && b12.filter(b => b.via !== 'history').reduce((t, b) => t + (b.pnl || 0), 0).toFixed(2) === '1003.30', '... the same flags let go, the same profit in all');
    await sleep(2500);
    ok((p.out.match(/notes read again/g) || []).length === 1 && JSON.parse(fs.readFileSync(path.join(dir12, 'pikkit_session.json'), 'utf8')).re === undefined, '... once, and its place let go');
    stop(p); p = null;

    // 13. Pikkit's "Rec. Yards", with its period, read as receiving yards; a bet kept before that (no stat on the leg, 12-22, Max's
    //     Ayomanor and Meyers flags) is read again when the server starts, and the flag of its legs takes it.
    const BX = require(path.join(ROOT, 'betExport.js')), t13 = now11 - 16 * 24 * H, pick13 = x => ({ pick_name: x, pick_context: [{ type: 'string', value: 'WAS' }, { type: 'string', value: 'TEN' }], linking_context: { league: '5fc19b66542917b3cedce72f', event: 'e13' } });
    const new13 = BX.readPikkit([{ _id: hex24(t13 + 2 * H, 'rec13'), type: 'parlay', institution_id: 'nv', odds: 2.9412, is_sgp: true, status: 'SETTLED_LOSS', amount: 98, profit: -98, picks: ['Over 25.5 · Elic Ayomanor Rec. Yards', 'Over 2.5 · Elic Ayomanor Receptions'].map(pick13) }], { books: { nv: 'Novig' } }).bets[0];
    ok(new13.player === 'Elic Ayomanor' && new13.legs[0].stat === 'rec yards' && new13.legs[0].line === 25.5 && new13.label === 'over 25.5 rec yards · over 2.5 receptions', 'Rec. Yards is read: ' + new13.label);
    ok(BX.legOf('Over 89.5 · Bhayshul Tuten Rush + Rec. Yards JAX @ TB').stat === 'rush + rec yards' && BX.legOf('Over 19.5 · Khalil Shakir Long Rec. BUF @ KC').stat === 'longest reception', '... Rush + Rec. Yards too, and his longest catch is its own stat (12-29), not his yards');
    const old13 = Object.assign({}, new13, { id: 'px:' + new13.xid, via: 'export', acct: 'owner', board: 'nfl', graded: 'export', starts: null, label: 'Over 25.5 · Elic Ayomanor Rec. Yards WAS · over 2.5 receptions',
      legs: [{ text: 'Over 25.5 · Elic Ayomanor Rec. Yards WAS', stat: '', side: 'over', line: 25.5, p: null, who: 'Elic Ayomanor Rec. Yards WAS' }, new13.legs[1]] });
    const again13 = JSON.parse(JSON.stringify(old13));
    ok(BX.recAgain(again13) && JSON.stringify(again13.legs) === JSON.stringify(new13.legs) && again13.label === new13.label && !BX.recAgain(again13), '... and a kept one is put as a new one is, once');
    p = boot(port0 + 14, [], {}, { ledger: { [old13.id]: old13,
      'n:rec13': { id: 'n:rec13', via: 'note', book: 'novig', lg: 'nfl', board: 'nfl', acct: 'owner', at: t13, starts: t13 + 3 * H, stake: 98, x: 2.94126, player: 'Elic Ayomanor', label: '3+ REC · 26+ YDS', legs: [{ stat: 'rec', line: 2.5, side: 'over', text: '3+ REC' }, { stat: 'yds', line: 25.5, side: 'over', text: '26+ YDS' }] } } });
    await up(p); await sleep(500);
    const b13 = (await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || [];
    ok(b13.length === 1 && b13[0].id === 'n:rec13' && b13[0].xid === new13.xid && b13[0].res === 'lost' && b13[0].pnl === -98, 'the flag has its own bet and its result, one bet of the two: ' + JSON.stringify(b13.map(b => [b.id, b.stake, b.res, b.pnl])));
    stop(p); p = null;

    // 14. a bet's legs keep their fair values when bet once it has settled and its board row is gone (12-22, Max: "Fix the
    //     settled bets missing leg fairs too": the next sync wrote Pikkit's bare legs over them).
    FRONT = []; offsets.length = 0;
    const new14 = BX.readPikkit([BET], { books: { 'inst-px': 'ProphetX' }, leagues: { [NBA]: 'NBA' } }).bets[0];
    p = boot(port0 + 15, [], {}, { ledger: { ['px:' + new14.xid]: Object.assign({}, new14, { id: 'px:' + new14.xid, via: 'export', acct: 'owner', board: 'pxnba', res: null, pnl: null, p0: 0.35, p0at: new14.at, p0src: 'scan', row: null,
      legs: new14.legs.map((L, i) => Object.assign({}, L, { p: [0.51, 0.47][i], psrc: 'scan' })) }) } });
    await up(p);
    await call(p, 'POST', '/api/nba/pikkit-sync');
    let b14 = null;
    for (let i = 0; i < 40 && !(b14 && b14.res); i++) { await sleep(300); b14 = await pxBet(p); }
    ok(b14 && b14.res === 'won' && b14.p0 === 0.35 && String(b14.legs.map(L => L.p)) === '0.51,0.47', '14. settled by a sync, its legs keep their fair values when bet: ' + JSON.stringify(b14 && [b14.res, b14.legs.map(L => L.p)]));
    // 15. bets on one slip Pikkit has as one (Max, 12-24, WYO @ TULN, $568 at +316: "This was 4-5 bets. Not just 1"): four
    //     Novig bets and a second note kept, then Pikkit has the first at all their dollars and the average price. A bet on
    //     another slip of the game, still listed, and one gone with no bet to be in, stay.
    const CFB15 = '5fc19b4e542917b3cedce7cf', now15 = Date.now(), t15 = i => now15 - 5 * H + i * 600000, game15 = new Date(now15 + 3 * H).toISOString();
    const pk15 = name => ({ pick_name: name, pick_context: [{ type: 'string', value: 'WYO' }, { type: 'string', value: 'TULN' }, { type: 'time', value: game15 }], linking_context: { league: CFB15, event: 'ev15' } });
    const three = ['Over 47.5 · Total', 'Over 23.5 · Team Total - WYO', 'Over 23.5 · Team Total - TULN'];
    const bet15 = (n, i, amount, odds, legs, o) => Object.assign({ _id: hex24(t15(i), n), type: 'parlay', institution_id: 'inst-nv', odds, is_sgp: true, status: 'PLACED', amount, profit: null, picks: legs.map(pk15) }, o);
    const one = [bet15('a', 0, 100, 4.3, three), bet15('b', 1, 100, 4.2, three), bet15('c', 2, 168, 4.1, three), bet15('d', 3, 200, 4.1, three)];
    const other = bet15('e', 4, 50, 3.1, ['Over 47.5 · Total', 'Over 23.5 · Team Total - WYO']), lone = bet15('f', 5, 60, 3.4, ['Over 50.5 · Total', 'Over 24.5 · Team Total - WYO']);
    const top15 = bet15('g', 6, 25, 2.9, ['Over 49.5 · Total', 'Over 26.5 · Team Total - WYO']);
    const nv15 = async () => ((await call(p, 'GET', '/api/nba/bet-ledger')).j.bets || []).filter(b => b.book === 'novig');
    const sync15 = async () => { const r = await fetch(`http://127.0.0.1:${p.port}/api/nba/pikkit-sync`, { method: 'POST', headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, body: '{"force":true}' }); return r.json(); };
    const sess15 = { session: { books: { 'inst-px': 'ProphetX', 'inst-nv': 'Novig' }, leagues: { [NBA]: 'NBA', [CFB15]: 'NCAAF' } } };
    const sum = l => l.reduce((s, b) => s + b.stake, 0), slip15 = l => l.filter(b => b.legs.length === 3);
    FRONT = [top15, lone, other, ...one.slice().reverse()];
    p = boot(port0 + 16, [], {}, Object.assign({ ledger: {} }, sess15));
    await up(p); await sync15();
    let l15 = await nv15();
    ok(slip15(l15).length === 4 && sum(slip15(l15)) === 568, '15. four bets on one slip, four on Pikkit: four kept, $' + sum(slip15(l15)));
    FRONT = [top15, other, bet15('a', 0, 568, 4.16, three)];
    const m15 = await sync15(); l15 = await nv15();
    ok(m15.merged === 3 && slip15(l15).length === 1 && slip15(l15)[0].stake === 568 && slip15(l15)[0].x === 4.16 && slip15(l15)[0].parts === 4, '... then one on Pikkit: one bet, $' + sum(slip15(l15)) + ' at the average price (' + JSON.stringify(slip15(l15).map(b => [b.stake, b.x, b.parts])) + ', ' + m15.merged + ')');
    ok(l15.some(b => b.stake === 50) && l15.some(b => b.stake === 60) && /no longer lists.*\$60 open/.test(p.out), "... the game's other slip stays, and so does the one gone with no bet to be in, said in the log");
    FRONT = [top15, other, bet15('a', 0, 568, 4.16, three, { status: 'SETTLED_WIN', profit: 1794.88 })];
    await sync15(); l15 = await nv15();
    ok(slip15(l15).length === 1 && slip15(l15)[0].res === 'won' && slip15(l15)[0].pnl === 1794.88 && l15.length === 4, '... won once, for all of it (' + JSON.stringify(slip15(l15).map(b => [b.res, b.pnl])) + ', ' + l15.length + ' bets)');
    stop(p); p = null;
    // 15b. combined before this was here (the kept one already at $568): the other goes at the second sync that has not got it;
    //      two $100 bets, one of them gone and the other still $100, are both left
    const kept15 = Object.fromEntries(BX.readPikkit([bet15('a', 0, 568, 4.16, three), one[1], bet15('h', 1, 100, 3.1, ['Over 47.5 · Total', 'Over 23.5 · Team Total - WYO']), bet15('i', 2, 100, 3.1, ['Over 47.5 · Total', 'Over 23.5 · Team Total - WYO'])],
      { books: { 'inst-nv': 'Novig' }, leagues: { [CFB15]: 'NCAAF' } }).bets.map(b => ['px:' + b.xid, Object.assign({}, b, { id: 'px:' + b.xid, via: 'export', acct: 'owner', res: null })]));
    FRONT = [top15, bet15('i', 2, 100, 3.1, ['Over 47.5 · Total', 'Over 23.5 · Team Total - WYO']), bet15('a', 0, 568, 4.16, three)];
    p = boot(port0 + 17, [], {}, Object.assign({ ledger: kept15 }, sess15));
    await up(p); await sync15();
    const n1 = slip15(await nv15()).length; await sleep(20); await sync15(); l15 = await nv15();
    ok(n1 === 2 && slip15(l15).length === 1 && slip15(l15)[0].stake === 568, '15b. combined before: gone at the second sync, not the first (' + n1 + ', then ' + slip15(l15).length + ')');
    ok(l15.filter(b => b.stake === 100).length === 2, '... two like bets, one gone and the other no larger: both left');
    stop(p); p = null;
    // 15d. two like bets read together, then one skipped by a reading: kept, whatever their dollars
    const like = [bet15('j', 1, 100, 3.1, three), bet15('k', 2, 100, 3.1, three), bet15('l', 3, 40, 3.1, three)];
    FRONT = [top15, like[2], like[1], like[0]];
    p = boot(port0 + 19, [], {}, Object.assign({ ledger: {} }, sess15));
    await up(p); await sync15();
    FRONT = [top15, like[1]]; await sync15();
    l15 = slip15(await nv15());
    ok(l15.length === 3 && sum(l15) === 240, '15d. like bets missing from one reading, no dollars added to the other: all kept (' + l15.length + ', $' + sum(l15) + ')');
    stop(p); p = null;
    // 15e. the same as 15b, with 230 newer bets on Pikkit by the second sync, past the ten pages a sync reads (12-25)
    const old15 = [bet15('a', 0, 568, 4.16, three), one[1]], kept15e = Object.fromEntries(Object.entries(kept15).filter(([, b]) => b.legs.length === 3));
    FRONT = [top15, old15[0]];
    p = boot(port0 + 20, [], {}, Object.assign({ ledger: kept15e }, sess15));
    await up(p); await sync15();
    FRONT = Array.from({ length: 230 }, (_, i) => Object.assign({}, BET, { _id: hex24(now15 - i * 1000, 'new' + i) })).concat([top15, old15[0]]);
    const n15e = slip15(await nv15()).length; await sleep(20); await sync15(); l15 = slip15(await nv15());
    ok(n15e === 2 && l15.length === 1 && l15[0].stake === 568, '15e. ... and with 230 newer bets by then, still found (' + n15e + ', then ' + l15.length + ')');
    stop(p); p = null;
    // 15f. an old bet come up among the new ones (12-26: 734 bets only not read were taken for gone): 40 older bets kept, on
    //      Pikkit past what is read, one of them $30 on the slip of a new $568 bet; two syncs, and every one stays
    const oldies = Array.from({ length: 40 }, (_, i) => Object.assign({}, one[1], { _id: hex24(now15 - (30 + i) * H, 'oldie' + i), amount: 30, picks: i ? BET.picks : one[1].picks }));
    const kept15f = Object.fromEntries(BX.readPikkit(oldies, { books: { 'inst-nv': 'Novig' }, leagues: { [CFB15]: 'NCAAF', [NBA]: 'NBA' } }).bets.map(b => ['px:' + b.xid, Object.assign({}, b, { id: 'px:' + b.xid, via: 'export', acct: 'owner', res: null })]));
    const news15 = Array.from({ length: 230 }, (_, i) => Object.assign({}, BET, { _id: hex24(now15 - i * 1000, 'nf' + i) }));
    FRONT = [bet15('a', 0, 568, 4.16, three), news15[0], Object.assign({}, BET, { _id: hex24(now15 - 40 * 24 * H, 'risen') }), ...news15.slice(1), ...oldies];
    p = boot(port0 + 21, [], {}, Object.assign({ ledger: kept15f }, sess15));
    await up(p); await sync15(); await sleep(20); await sync15(); l15 = await nv15();
    ok(l15.length === 41 && l15.filter(b => b.stake === 30).length === 40, '15f. an old bet among the new: the ones not read all stay (' + l15.length + ')');
    ok(!/no longer lists/.test(p.out), '... and none is said to be gone');
    stop(p); p = null;
    // 15c. "I bet" notes: two on one slip, at $100 and $150; Pikkit's one bet of $250 is the first's, the second goes for good
    const booker = ['Over 22.5 · Devin Booker Points', 'Over 2.5 · Devin Booker Threes'];
    const bk = (amount, odds) => ({ _id: hex24(now15 - 2 * H, 'bk'), type: 'parlay', institution_id: 'inst-nv', odds, is_sgp: true, status: 'PLACED', amount, profit: null, picks: booker.map(pick7) });
    const nt = (id, m, stake, x) => ({ id, book: 'novig', via: 'note', board: 'nba', lg: 'nba', at: now15 - 2 * H + m * 60000, stake, x, player: 'Devin Booker', label: id, starts: now7 + 3 * H, legs: [{ stat: 'pts', line: 22.5, side: 'over' }, { stat: 'tpm', line: 2.5, side: 'over' }] });
    FRONT = [bk(100, 4.2)];
    p = boot(port0 + 18, [], {}, Object.assign({ ledger: { 'n:one15': nt('n:one15', 0, 100, 4.2), 'n:two15': nt('n:two15', 30, 150, 3.9) } }, sess15));
    await up(p); await sync15();
    const had15c = (await nv15()).length;
    FRONT = [bk(250, 4.02)];
    await sync15(); l15 = await nv15();
    ok(had15c === 2 && l15.length === 1 && l15[0].id === 'n:one15' && l15[0].stake === 250 && l15[0].x === 4.02, '15c. two notes, one bet on Pikkit: ' + had15c + ', then ' + JSON.stringify(l15.map(b => [b.id, b.stake, b.x])));
    ok((session(p).unbet || {})['n:two15'] > 0, '... and the second does not come back from the phone');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); if (p) console.log(p.out.slice(-3000)); }
  finally { stop(p); pk.close(); }
  console.log(fails ? fails + ' PIKKIT SYNC CHECK(S) FAILED' : 'PIKKIT SYNC CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
