// The Parlays tab (Max, 12-31: "How can we find popular parlays or big $ parlays?"; "Just add a tab or something"):
// parlay-tracker/tracker.ts, server.js /api/parlays and nvParlayPush, pushAlerts.js tell, public/parlays.html. No network, no real key.
//   1. The tracker itself against a made-up Kalshi (needs bun; without it this part is said to be skipped): buys and dollars
//      by hand, a seller and a plain market left out, pages, a 429, nothing counted twice, alerts once, losers and winners logged.
//   2. The route: both passcodes; one read a minute; the tracker down is said, and its last answer still given.
//   3. A phone gets an alert once, never an old one, never more than the hour's share.
//   4. The page at phone size, off what the tracker made in 1 (or a kept copy of it). Its layout (Max, 1-1: "more tabs at the bottom. We don't need all the
//      words at the top"): the section's six tabs at the bottom of the screen, a one-line header, the words behind "?", the filters of the view on screen alone.
//   5. A leg's words. 6. A parlay's fair off its legs' (comboFair.js); the legs' own: combo_fv_check.py.
//   8. Copy bet on this tab, both books: a price, then one buy; the kinds not sold here say why.
//   7. Polymarket's beside Kalshi's (poly_combos.py's file; the count itself: poly_combos_check.py).
// Expected final line: "ALL PARLAY CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn, spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1', BUN = process.env.BUN || 'bun';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const T = Math.floor(Date.now() / 1000), iso = s => new Date(s * 1000).toISOString();
const near = (a, b) => Math.abs(a - b) < 1e-6;
const env0 = () => { const e = Object.assign({}, process.env); for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'ALL_PROXY', 'all_proxy']) delete e[k]; return e; };

const trades = [];
const tr = (ticker, ago, k, p, side) => trades.push({ trade_id: 'x' + trades.length, ticker, count_fp: k.toFixed(2), yes_price_dollars: p.toFixed(4), no_price_dollars: (1 - p).toFixed(4), taker_outcome_side: side || 'yes', created_time: iso(T - ago), is_block_trade: false });
for (let i = 0; i < 1600; i++) tr('KXMVEX-CROWD-1', 100 + i, 100, 0.02);        // 1,600 buys, $3,200
tr('KXMVEX-WHALE-1', 200, 100000, 0.2);                                            // one $20,000 buy
tr('KXMVEX-LATE-1', 200, 40000, 0.97);                                             // $38,800 at 97c: nearly won, no alert
tr('KXMVEX-SOLD-1', 200, 100000, 0.5, 'no');                                       // a seller
tr('KXNBAGAME-1', 200, 100000, 0.5);                                               // not a parlay
tr('KXMVEX-SMALL-1', 200, 10, 0.1);
const mk = (ticker, n, title) => ({ ticker, status: 'active', result: '', yes_sub_title: title, allowed_leg_misses: 0, mve_selected_legs: title.split(/,(?=(?:yes|no) )/).map((x, i) => ({ market_ticker: i ? 'KXLEG-' + i : 'KXNCAAFSPREAD-26DEC31FLANEB-FLA8', side: x.split(' ')[0] })) });
const M = { a: mk('KXMVEX-CROWD-1', 3, 'yes Boston,yes <b>Bad</b> Name: 1+,no Over 192.5'), b: mk('KXMVEX-WHALE-1', 2, 'yes Cincinnati,yes Over 3.5 goals scored'), c: mk('KXMVEX-LATE-1', 2, 'yes Texas,yes Iowa') };
const asked = [], startsAsked = [];
let slow = 2, broken = false, gone = null;
const kalshi = http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), g = k => u.searchParams.get(k), send = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
  if (slow-- > 0) return send(429, {});
  if (u.pathname === '/markets/trades') {
    if (broken) return send(200, { trades: [{ trade_id: 'z', ticker: 'KXMVEX-Z', created_time: iso(Date.now() / 1000 - 30) }], cursor: '' });
    const a = trades.filter(t => { const x = Date.parse(t.created_time) / 1000; return x >= +g('min_ts') && x <= +g('max_ts'); }), o = +(g('cursor') || 0);
    return send(200, { trades: a.slice(o, o + 50), cursor: o + 50 < a.length ? String(o + 50) : '' });
  }
  if (g('event_ticker')) { asked.push(g('event_ticker')); return send(200, { markets: ['FLA:Florida', 'NEB:Nebraska', 'TIE:Tie'].map(x => ({ ticker: g('event_ticker') + '-' + x.split(':')[0], yes_sub_title: x.split(':')[1] })), cursor: '' }); }
  if (/^KX(NCAAFSPREAD|LEG)/.test(g('tickers') || '')) { startsAsked.push(g('tickers')); return send(200, { markets: [{ ticker: 'KXNCAAFSPREAD-26DEC31FLANEB-FLA8', occurrence_datetime: iso(T - 3600 + 3 * 3600) }], cursor: '' }); }
  const w = (g('tickers') || '').split(','), old = u.pathname.startsWith('/historical');
  send(200, { markets: Object.values(M).filter(m => w.includes(m.ticker) && (m.ticker === gone) === old), cursor: '' });
});

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parlay-')), dbp = path.join(dir, 'p.db');
  await new Promise(r => kalshi.listen(0, '127.0.0.1', r));
  const track = more => new Promise(r => { const p = spawn(BUN, [path.join(ROOT, 'parlay-tracker', 'tracker.ts')], { env: Object.assign(env0(), { KALSHI_API: `http://127.0.0.1:${kalshi.address().port}`, DB_PATH: dbp, PORT: '0', RUN_ONCE: '1', PAUSE_MS: '0', BACKFILL_MINUTES: '40' }, more) });
    let o = '', e = ''; p.stdout.on('data', c => { o += c; }); p.stderr.on('data', c => { e += c; }); p.on('close', () => { try { r(JSON.parse(o.trim().split('\n').pop())); } catch (_) { r({ dead: o + e }); } }); });
  let D = null;
  if (spawnSync(BUN, ['--version']).status !== 0) console.log('(no bun here: the tracker itself is not run)');
  else {
    // 1. the tracker
    D = await track();
    ok(D.games && JSON.stringify(D.games) === '{"NCAAFGAME-26DEC31FLANEB":{"FLA":"Florida","NEB":"Nebraska"}}' && asked.join() === 'KXNCAAFGAME-26DEC31FLANEB', `1. who plays in a leg's game, asked once a game (${asked})`);
    ok(D.combos && D.lists, '1. a pass ends in an answer' + (D.dead ? ': ' + D.dead.slice(-600) : ''));
    const row = (l, t) => (D.lists[l].find(r => r[0] === t) || []);
    ok(row('n1', 'KXMVEX-CROWD-1')[1] === 1600 && row('n1', 'KXMVEX-CROWD-1')[2] === 3200 && D.lists.n24[0][0] === 'KXMVEX-CROWD-1', `1. 1,600 buys at $2 are $3,200, over 32 pages and two 429s (${row('n1', 'KXMVEX-CROWD-1')})`);
    ok(row('usd1', 'KXMVEX-WHALE-1')[2] === 20000 && D.lists.usd24[0][0] === 'KXMVEX-LATE-1', '1. most dollars first');
    ok(!D.combos['KXMVEX-SOLD-1'] && !D.combos['KXNBAGAME-1'] && !D.combos['KXMVEX-SMALL-1'], '1. a seller, a plain market and a small one are not listed');
    ok(D.alerts.map(a => a.t + a.kind).sort().join() === 'KXMVEX-CROWD-1buys,KXMVEX-WHALE-1one', `1. an alert each for the crowd and the big buy, none at 97c (${D.alerts.map(a => a.t + a.kind)})`);
    D = await track();
    ok(D.combos['KXMVEX-CROWD-1'].n === 1600 && D.alerts.length === 2, '1. a second pass counts nothing twice and alerts nothing twice');
    ok(near(D.combos['KXMVEX-CROWD-1'].st[0], Math.floor(T - 3600)) && D.combos['KXMVEX-CROWD-1'].last >= T - 700 && startsAsked.length === 1, `1. a game's start is Kalshi's time less three hours, read once, and the last bet's time (${JSON.stringify(D.combos['KXMVEX-CROWD-1'].st)}, ${startsAsked})`);
    broken = true; const was = D.through; await sleep(2100); D = await track(); broken = false;   // (2 s on, so there is a stretch to read)
    ok(/format changed/.test(D.error) && D.through === was, `1. a changed format is said and nothing is skipped (${D.error})`);
    const sql = q => spawnSync(BUN, ['-e', `const {Database}=require("bun:sqlite");new Database(${JSON.stringify(dbp)}).exec(${JSON.stringify(q)})`]);
    Object.assign(M.a, { status: 'finalized', result: 'no', settlement_value_dollars: '0.0000', settlement_ts: iso(T) });
    Object.assign(M.b, { status: 'determined', result: 'yes', settlement_value_dollars: '1.0000' });
    Object.assign(M.c, { status: 'finalized', result: 'yes', settlement_value_dollars: '1.0000', settlement_ts: iso(T) }); gone = 'KXMVEX-LATE-1';
    sql('UPDATE combos SET checked_ts=0'); D = await track();
    ok(D.total.n === 2 && D.total.won === 1 && near(D.total.usd, 42000) && near(D.total.paid, 40000) && D.total.open === 1, `1. the loser and the winner (moved to Kalshi's old markets) logged, one not final yet still open (${JSON.stringify(D.total)})`);
    ok(D.settled.length === 2 && D.won.join() === 'KXMVEX-LATE-1' && !D.lists.n24.some(r => r[0] === 'KXMVEX-CROWD-1'), '1. an ended one leaves the open lists');
    sql(`UPDATE state SET v='${T - 90000}' WHERE k='through'`); D = await track({ BACKFILL_MINUTES: '5' });
    ok(D.gaps === 1 && D.combos['KXMVEX-CROWD-1'].n >= 1600, '1. a long stop is said as a gap');
  }
  // what the page and the route are given: made here, so they are checked with or without bun
  const C = (title, x) => Object.assign({ title, tk: '', legs: title.split(/,(?=(?:yes|no) )/).length, misses: 0, price: 0.02, n: 1600, usd: 3200, pays: 160000, big: 2, first: T - 4000, last: T - 660, st: [T + 9000] }, x);
  const G = { at: T, through: T, started: T - 7200, gaps: 0, error: '', bars: { buys: 1500, usd: 25000, one: 15000, logBuys: 100, logUsd: 2500 }, total: { n: 2, won: 1, usd: 42000, paid: 40000, open: 7 },
    combos: { 'KXMVEX-A-1': C('yes Boston,yes <b>Bad</b> Name: 1+,no Over 192.5', { tk: 'KXNBAGAME-26DEC31BOSLAL-BOS,KXNBA3PTPROT-26DEC31BOSLAL-BOSBNAME1-1,-KXNBATOTAL-26DEC31BOSLAL-193' }), 'KXMVEX-B-1': C('yes Cincinnati,yes Dallas', { tk: 'KXNFLGAME-27JAN02BALCIN-CIN,KXNFLGAME-27JAN03DALNYG-DAL', price: 0.2, n: 1, usd: 20000, pays: 100000, big: 20000, st: [T - 3600, T + 90000] }),
      'KXMVEX-D-1': C('yes Dallas,yes Baltimore', { tk: 'KXNFLGAME-27JAN03DALNYG-DAL,KXNFLGAME-27JAN02BALPIT-BAL', st: [T - 7200, T + 90000] }),
      'KXMVEX-W-1': C('yes Texas,yes Iowa', { settle: 1, settled: T - 60, usd: 38800, pays: 40000 }), 'KXMVEX-L-1': C('yes Utah,yes Miami', { settle: 0, settled: T - 90 }),
      'KXMVEX-M-1': C(Array.from({ length: 75 }, (_, i) => `yes A Rather Long Player Name ${i}: 1+`).join(',')) },
    games: {}, lists: {}, settled: ['KXMVEX-W-1', 'KXMVEX-L-1'], won: ['KXMVEX-W-1'],
    alerts: [{ t: 'KXMVEX-B-1', kind: 'one', level: 0, ts: T - 60, value: 20000 }, { t: 'KXMVEX-A-1', kind: 'buys', level: 0, ts: T - 60, value: 1600 }, { t: 'KXMVEX-M-1', kind: 'buys', level: 0, ts: T - 7200, value: 1700 }] };
  for (const h of [1, 4, 12, 24]) { G.lists['n' + h] = [['KXMVEX-A-1', 1600, 3200, 160000, 2], ['KXMVEX-M-1', 900, 1000, 900000, 5], ['KXMVEX-B-1', 1, 20000, 100000, 20000]]; G.lists['usd' + h] = [G.lists['n' + h][2], G.lists['n' + h][0]]; }
  if (D && D.combos) ok(Object.keys(G).every(k => k in D) && Object.keys(D.combos['KXMVEX-WHALE-1']).join() === Object.keys(G.combos['KXMVEX-B-1']).join() , '1. the tracker\'s answer has the shape the page is checked with');

  // 5. a leg's words, off Kalshi's title and its market (public/utils/parlaylegs.js), each as Kalshi had it 12-31
  {
    const legs = require(path.join(ROOT, 'public', 'utils', 'parlaylegs.js')), bad = [];
    const W = [['yes Los Angeles L wins by over 3.5 points', 'KXNBASPREAD-26DEC31LALNOP-LAL4', 'Lakers -3.5'], ['no Denver wins by over 13.5 points', '-KXNBASPREAD-26DEC31DENMIN-DEN14', 'Timberwolves +13.5'],
      ['no Georgia wins by over 17.5 points', '-KXNCAAFSPREAD-27JAN01BYUUGA-UGA18', '+17.5 vs Georgia'], ['yes Jamal Murray: 1+', 'KXNBA3PTPROT-26DEC31DENMIN-DENJMURRAY27-1', 'Jamal Murray 1+ 3PM'],
      ['no CJ McCollum: 6+', '-KXNBAAST-26DEC31MILATL-ATLCMCCOLLUM3-6', 'CJ McCollum U5.5 AST'], ['yes UCLA', 'KXNCAAFGAME-26DEC31SMUUCLA-UCLA', 'UCLA ML'], ['no Al-Fayha', '-KXSAUDIPLGAME-26DEC31ITTFAY-FAY', 'Al-Fayha not to win'],
      ['no Los Angeles C', '-KXNBAGAME-26DEC31LACCLE-LAC', 'Cavaliers ML'], ['yes Brooklyn', 'KXNBA1H-26DEC31BKNSAC-BKN', 'Nets 1H ML'], ['no Cleveland over 135.5 points', '-KXNBATEAMTOTAL-26DEC31LACCLE-CLE136', 'Cavaliers TT u135.5'],
      ['no Over 66.5 points', '-KXNFLTOTAL-27JAN02KCLAC-67', 'Chiefs/Chargers u66.5'], ['no Tie', '-KXNFL1Q-26DEC31BALCIN-TIE', 'No 1Q tie, Ravens/Bengals'], ['yes Nikola Jokić', 'KXNBA2DPROT-26DEC31DENMIN-DENNJOKIC15', 'Nikola Jokić double-double'],
      ['no Target Price: $50,633.05', '-KXBTC15M-26DEC311015-15', 'BTC below $50,633'], ['no Target Price: $0.0477578', '-KXDOGE15M-26DEC311000-00', 'DOGE below $0.04776'], ['no Florida wins by over 7.5 points', '-KXNCAAFSPREAD-26DEC31FLANEB-FLA8', 'Nebraska +7.5'], ['no Over 56.5 points', '-KXNCAAFTOTAL-26DEC31FLANEB-57', 'Florida/Nebraska u56.5'],
      ['yes Dino Prizmic', 'KXUNITEDCUPMATCH-26DEC31PRISHE-PRI', 'Dino Prizmic ML'], ['yes Kristina Liutova', 'KXWTAMATCH-26DEC31CABLIU-LIU', 'Kristina Liutova ML'], ['yes Jil Teichmann', 'KXWTASETWINNER-26DEC31TEIKAW-2-TEI', 'Jil Teichmann to win set 2'], ['yes Ajax', 'KXEREDIVISIEGAME-27JAN02AJAPSV-AJA', 'Ajax ML'],
      // (Max, 1-1, "What is this": a title that is a name or a number alone)
      ['yes Derrick Henry', 'KXNFLFIRSTTD-26DEC31BALCIN-BALDHENRY22', 'Derrick Henry first TD'], ['no Mark Andrews', '-KXNFLTEAMFIRSTTD-26DEC31BALCIN-BAL-MANDREWS89', 'Mark Andrews not first Ravens TD'], ['yes Cincinnati', 'KXNFLFIRSTTDTEAM-26DEC31BALCIN-CIN', 'Bengals first TD'],
      ['yes Cutter Gauthier', 'KXNHLFIRSTGOAL-27JAN01NJANA-ANACGAUTHIER61', 'Cutter Gauthier first goal'], ['yes Miami', 'KXNBARACE-26DEC31MIAOKC-10-MIA', 'Heat first to 10'], ['yes Everton: 4+', 'KXEPLTCORNERS-27JAN01LEEEVE-EVE4', 'Everton 4+ corners'],
      ['no 8+ corners', '-KXEPLCORNERS-27JAN01LEEEVE-8', 'LEE-EVE U7.5 corners'], ['yes Goal in first 10 min', 'KXNHLF10G-27JAN01MINPIT-Y', 'Wild/Penguins goal in first 10 min'], ['no Game goes to overtime', '-KXNFLOT-26DEC31BALCIN-Y', 'Ravens/Bengals no overtime'],
      ['yes Leeds United wins 1st Half', 'KXEPL1H-27JAN01LEEEVE-LEE', 'Leeds United 1H ML'], ['no Everton wins 1st Half', '-KXEPL1H-27JAN01LEEEVE-EVE', 'Everton not to win 1H'], ['no Both teams to score', '-KXEPL1HBTTS-27JAN01LEEEVE-BTTS', 'No 1H BTTS, LEE-EVE'], ['yes San Francisco', 'KXRAIN-27JAN01-SFO', 'Rain in San Francisco'],
      ['no Something new', '-KXNEWTHING-1-A', 'No: Something new'], ['yes Boston', '', 'Boston'], ['no Boston', 'KXNBAGAME-26DEC31BOSLAL-BOS', 'No: Boston']];
    for (const [t, k, w] of W) { const g = legs(t, k, { 'NCAAFGAME-26DEC31FLANEB': { NEB: 'Nebraska', FLA: 'Florida' } })[0].text; if (g !== w) bad.push(`${t}: ${g}, not ${w}`); }
    ok(!bad.length, `5. ${W.length} kinds of leg read as said: ${bad.join('; ') || 'Lakers -3.5'}`);
    const U = { 'KXNBASPREAD-26DEC31DENMIN-MIN13': 'Timberwolves -12.5', '-KXNFLSPREAD-26DEC31BALCIN-BAL4': 'Bengals +3.5', 'KXNCAAFGAME-27JAN02OHIONDSU-NDSU': 'NDSU ML', '-KXNFLREC-26DEC31BALCIN-CINCBROWN30-2': 'C. Brown U1.5 REC', '-KXNFLTOTAL-26DEC31BALCIN-51': 'Ravens/Bengals u50.5', '-KXNEWTHING-1-A': 'Name loading' };
    ok(Object.keys(U).every(k => legs.unread(k, {}).text === U[k]), `5. a leg with no title yet, off its ticker: ${Object.keys(U).map(k => legs.unread(k, {}).text).join(', ')}`);
    ok(legs('yes A,yes B', 'KXNBAGAME-26DEC31BOSLAL-BOS').map(l => l.text).join() === 'A,B', "5. markets that don't match the legs are not used");
  }

  // 6. a parlay's fair off its legs' (comboFair.js)
  {
    const fair = require(path.join(ROOT, 'comboFair.js')), LF = require(path.join(ROOT, 'legFair.js')), st = 1798800000000, day = LF.gameDay(st), asked = [];
    const pr = (g, player, stat, line, side, p) => ({ sport: 'nba', game: 'nba|' + g, starts: st, player, stat, line, side, p });
    const L = { a: { sport: 'nfl', game: 'nfl|X', starts: st, p: 0.6 }, b: { sport: 'nfl', game: 'nfl|Y', starts: st, p: 0.5 }, c: { sport: 'nba', game: 'nba|G', starts: st, p: 0.5, key: 'nba|o|u1' },
      p1: pr('G', 'jamalmurray', 'pts', 14.5, 'over', 0.8), p2: pr('G', 'jamalmurray', 'pts', 19.5, 'over', 0.5), q: pr('G', 'nikolajokic', 'ast', 9.5, 'over', 0.5) };
    const c = (tk, title, x) => Object.assign({ tk, title, legs: tk.split(',').length }, x), none = () => null, r5 = (s, a, b) => { asked.push(a, b); return 0.5; };
    ok(near(fair(c('a,b', ''), L, none).p, 0.3), '6. legs of two games multiply');
    ok(near(fair(c('a,p1,p2', 'yes A,yes Jamal Murray: 15+,yes Jamal Murray: 20+'), L, none).p, 0.3), "6. a player's 15+ and 20+ are the 20+");
    ok(near(fair(c('p2,q', 'yes Jamal Murray: 20+,yes Nikola Jokić: 10+'), L, r5).p, LF.joint(0.5, 0.5, 0.5)) && asked.join() === `nba|jamal murray|pts|19.5|${day}#over,nba|nikola jokic|ast|9.5|${day}#over`, `6. two legs of one game at the boards' r, asked as the boards key them (${asked})`);
    ok(near(fair(c('p2,q,c', 'yes Jamal Murray: 20+,yes Nikola Jokić: 10+,yes Denver'), L, r5).p, LF.triSafe([0.5, 0.5, 0.5], [0.5, 0.5, 0.5])), '6. three legs of one game');
    const PT = 'KXNBAPTSPROT-26DEC31LALNOP-LALLDONCIC77-30'; ok(/player protection/.test(fair(c('a,' + PT, ''), Object.assign({ [PT]: L.b }, L), none).why), '6. player protection: another bet than the plain one, so no fair of ours');
    ok(/we have no r for them/.test(fair(c('p2,c', 'yes Jamal Murray: 20+,yes Denver'), L, none).why) && /1 of its 2 legs has no FV/.test(fair(c('a,z', ''), L, none).why) && /missed/.test(fair(c('a,b', '', { misses: 1 }), L, none).why) && /not read/.test(fair(c('', ''), L, none).why),
      '6. no r, a leg with no fair, a leg that may miss, legs not read: no fair, and why');
  }

  // 3. the phones (pushAlerts.js tell)
  {
    const sent = [], wp = { generateVAPIDKeys: () => ({ publicKey: 'a', privateKey: 'b' }), setVapidDetails() {}, sendNotification: async (s, m) => { sent.push(JSON.parse(m)); } };
    const P = require(path.join(ROOT, 'pushAlerts.js')).create({ env: {}, webpush: wp, log() {} }), sub = n => ({ endpoint: 'https://push.example/' + n, keys: { p256dh: 'x', auth: 'y' } });
    P.subscribe(sub(1), {}); P.subscribe(sub(2), { books: ['novig'] });
    await P.tell('k1', { title: 'one' }, 2); await P.tell('k1', { title: 'one' }, 2);
    ok(sent.length === 1, `3. once, and only to a phone with Kalshi picked (${sent.length})`);
    await P.tell('k2', { title: 'two' }, 2); await P.tell('k3', { title: 'three' }, 2);
    ok(sent.length === 2, `3. no more than the hour's share (${sent.length})`);
    await P.tell('k4', { title: 'four' }, 2, true); await P.tell('k4', { title: 'four' }, 2, true); ok(sent.length === 3 && sent[2].title === 'four', '3. a followed bettor\'s goes past the share, once');
  }

  // 2. the route
  const PL = { at: T, through: T, started: T - 7200, gaps: 0, error: '', total: { n: 1, won: 0, usd: 500, paid: 0, open: 3 }, settled: ['caoc-l'], won: [], lists: {},
    alerts: [{ t: 'crossd-a', kind: 'one', level: 0, ts: T - 7000, value: 16000 }], legs: { 'asc-nba-mil-atl-2026-12-31-pos-3pt5': { sport: 'nba', game: 'nba-mil-atl-2026-12-31', starts: (T + 9000) * 1000 }, '-astatc-nba-mil-atl-2026-12-31-ast-dysdan-gte2': { sport: 'nba', game: 'nba-mil-atl-2026-12-31', starts: (T + 9000) * 1000 } },
    combos: { 'crossd-a': C('', { book: 'poly', title: 'Bucks +3.5 · Dyson Daniels 2+ AST', L: [{ text: 'Bucks +3.5', lg: 'NBA' }, { text: 'Dyson Daniels 2+ AST', lg: 'NBA' }], who: ['', 'Dyson Daniels'], tk: 'asc-nba-mil-atl-2026-12-31-pos-3pt5,-astatc-nba-mil-atl-2026-12-31-ast-dysdan-gte2', legs: 2, price: 0.25, n: 40, usd: 16000, pays: 64000, big: 16000 }),
      'caoc-l': C('', { book: 'poly', title: 'x', L: [{ text: 'Hawks ML', lg: 'NBA' }], who: [''], tk: 'aec-nba-mil-atl-2026-12-31-v2', legs: 1, settle: 0, settled: T - 10, usd: 500 }) } };
  for (const k of Object.keys(G.lists)) PL.lists[k] = [['crossd-a', 40, 16000, 64000, 16000]];
  let reads = 0, up = true;
  const box = http.createServer((q, s) => { if (/\/markets\?/.test(q.url)) { s.writeHead(200, { 'content-type': 'application/json' }); return s.end(JSON.stringify({ markets: [{ ticker: 'KXNFLGAME-27JAN03DALNYG-DAL', status: 'finalized', result: 'yes', settlement_value_dollars: '1.0000' }, { ticker: 'KXNFLGAME-27JAN02BALCIN-CIN', status: 'active', result: '' }, { ticker: 'KXNFLGAME-27JAN02BALPIT-BAL', status: 'finalized', result: 'no', settlement_value_dollars: '0.0000' }] })); } reads++; if (!up) { s.writeHead(500); return s.end(); } s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify(G)); });
  await new Promise(r => box.listen(0, '127.0.0.1', r));
  const port = require('./_port')(), base = `http://127.0.0.1:${port}`;
  const STUB2 = path.join(dir, 'py'); fs.writeFileSync(STUB2, `#!/bin/sh\ncase "$1" in *copy_bet.py) echo "$2 $(cat)" >> ${dir}/copy.log; if [ "$2" = --buy ]; then echo '{"bet":{"ticker":"x","stake":2,"cost":2,"x":2.4,"side":"yes"}}'; elif tail -1 ${dir}/copy.log | grep -q '"live":true,"on":false'; then echo '{"x":2.4,"makers":2,"asked":100,"live":true,"on":false}'; else echo '{"x":2.4,"makers":2,"asked":100}'; fi; exit 0;; esac\nexec ${STUB} "$@"\n`, { mode: 0o755 });
  const srvEnv = Object.assign(env0(), { NOVIG_HOST: 'http://127.0.0.1:9', PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), LEG_REFRESH: '0', STUB_COMBO: JSON.stringify({ 'KXNFLGAME-27JAN02BALCIN-CIN': { p: 0.6, sport: 'nfl', game: 'nfl|1', starts: T * 1000 + 9e6 }, 'KXNFLGAME-27JAN03DALNYG-DAL': { p: 0.4, sport: 'nfl', game: 'nfl|2', starts: T * 1000 + 9e7 } }),
    PARLAY_URL: `http://127.0.0.1:${box.address().port}/`, KALSHI_HOST: `http://127.0.0.1:${box.address().port}`, NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '' });
  let srv2 = null; const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: srvEnv });
  let said = ''; srv.stdout.on('data', c => { said += c; }); srv.stderr.on('data', c => { said += c; });
  const get = async h => { const r = await fetch(base + '/api/parlays', { headers: h }); return { s: r.status, j: await r.json().catch(() => null) }; }, both = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base); break; } catch (_) { await sleep(200); } }
    let r = await get({ 'X-Scan-Key': SCAN });
    ok([401, 403, 423].includes(r.s) && !reads, `2. the scanner passcode alone is turned away (${r.s})`);
    const [a, b] = await Promise.all([get(both), get(both)]); await get(both);
    ok(a.s === 200 && b.j.total.n === 2 && reads === 1, `2. three asks at once are one read (${reads})`);
    await sleep(1500); const w = (await get(both)).j; ok(w.fvWait === true && w.combos['KXMVEX-B-1'].fv === undefined && !w.combos['KXMVEX-B-1'].why, '2. Kalshi\'s feed not back yet: loading is said, not a reason');
    let f = null; for (let i = 0; i < 60 && !(f && f.fv); i++) { await sleep(250); f = (await get(both)).j.combos['KXMVEX-B-1']; }
    const noFv = (await get(both)).j.combos['KXMVEX-A-1'];
    ok(near(f.fv, 0.24) && noFv.fv === undefined && /3 of its 3 legs have no FV/.test(noFv.why) && reads <= 3, `2. our fair on a parlay, and why on one without (${f.fv}; ${noFv.why})`);
    { let w = null; for (let i = 0; i < 50 && !w; i++) { await sleep(500); w = (await get(both)).j.combos['KXMVEX-B-1'].lw; } ok(JSON.stringify(w) === '[null,1]', `2. a leg that is over says so at the next read, one still to play does not (${JSON.stringify(w)})`); const d = (await get(both)).j.combos['KXMVEX-D-1']; ok(d.settle === 0 && d.settled > T - 60, `2. ... and a parlay with a leg lost is over, whatever the book says of it yet (${d.settle})`); }
    // 4. the page
    let chromium = null; try { ({ chromium } = require('playwright')); } catch (_) {}
    if (!chromium) console.log('(no Playwright here: the page is not drawn)');
    else {
      const br = await chromium.launch(), pg = await (await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage(), errs = []; pg.setDefaultTimeout(8000);
      pg.on('pageerror', e => errs.push(e.message));
      await pg.addInitScript(([k, kk]) => { localStorage.setItem('nbaScanKey', k); localStorage.setItem('nbaScanKalshiKey', kk); }, [SCAN, OWNER]);
      const wide = () => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), text = q => pg.$$eval(q, x => x.map(e => e.textContent)), shot = n => process.env.SHOT ? pg.screenshot({ path: process.env.SHOT + n + '.png' }) : null;
      const usd = () => text('.bs-h .m b'), bets = async () => (await text('.bs-h .w > small')).map(x => x.split(' bet')[0]), foot = () => text('.bs-f'), odds = () => text('.bs-h .m small'), tap = k => press(`[data-k="${k}"]`);
      await pg.goto(base + '/parlays.html'); await pg.waitForSelector('[data-t]');
      // the layout: the tab row, the header, the words behind "?"
      const seen = q => pg.$eval(q, e => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; }), tab = k => pg.click(`#ptabs [data-tab="${k}"]`), on = () => text('#ptabs button.on');
      const box = q => pg.$eval(q, e => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height }; });
      const press = async q => { if (!(await pg.$('body.filt'))) await pg.click('#filt'); await pg.click(q); };
      ok((await text('#ptabs button')).join() === 'Parlays,Alerts,Bettors,Big bets' && (await on()).join() === 'Parlays' && await pg.$('#ptabs [data-tab="open"][aria-current="page"]'), `4. the four tabs, the one on screen marked (${await text('#ptabs button')}; ${await on()})`);
      const tb = await box('#ptabs'); ok(Math.abs(tb.bottom - 844) < 1 && tb.left === 0 && tb.right === 390 && await pg.$eval('#ptabs', e => getComputedStyle(e).position === 'fixed') && await wide(), `4. the tab row is at the bottom of the screen, nothing off the side (${JSON.stringify(tb)})`);
      const hd = await box('.pghead'), h1 = await box('.pghead h1'), sb = await box('#sub'), hp = await box('#help');
      ok(hd.h < 50 && Math.abs((h1.top + h1.bottom) - (sb.top + sb.bottom)) < 8 && Math.abs((h1.top + h1.bottom) - (hp.top + hp.bottom)) < 8 && hp.right <= 390 && /^Last 2\.0h, to \d+:\d\d/.test((await text('#sub'))[0]) && !(await pg.$('.hlinks')) && !(await pg.$('#tabs')), `4. the header is one line: the name, a few words, "?" (${hd.h}px; ${await text('#sub')})`);
      ok(!(await seen('#say')) && (await text('#say'))[0].length > 80 && !(await seen('#note')) && (await box('#list')).top - (await box('#bar')).bottom < 10, `4. no words above the list: the explaining is hidden, and nothing is said when nothing is wrong (${await text('#note')}; ${(await box('#list')).top} ${(await box('#bar')).bottom})`);
      await pg.click('#help'); ok(await seen('#say') && /Those odds against our FV now/.test((await text('#say'))[0]) && await pg.$('#help[aria-expanded="true"]') && await wide(), '4. "?" shows the words'); await shot('10');
      await pg.click('#help'); ok(!(await seen('#say')) && await pg.$('#help[aria-expanded="false"]'), '4. and a second tap puts them away');
      await pg.evaluate(() => scrollTo(0, 1e6)); const last = await pg.$$eval('.bs', x => x[x.length - 1].getBoundingClientRect().bottom); ok(last <= (await box('#ptabs')).top + 1, `4. the last row is clear of the tab row (${last} ${(await box('#ptabs')).top})`); await pg.evaluate(() => scrollTo(0, 0));
      ok((await text('.bs-l .t')).slice(0, 3).join('|') === '<b>Bad</b> Name 1+ 3PM Protected|Celtics ML|Celtics/Lakers u192.5' && (await pg.$$('.prot')).length === 1 && !(await pg.$('.bs-l .t b')) && (await usd()).join('|').replace(/,/g, '') === '1600 bets|900 bets|1 bet', `4. most bets first, the legs as a bettor says them, a name is text (${(await text('.bs-l .t')).slice(0, 3)})`);
      ok((await bets()).map(x => x.split(' in')[0]).join() === '$3,200,$1,000,$20,000' && (await odds()).join() === '46.8x,841x,4.73x · +14% EV' && !(await foot()).length, `4. the dollars, the average odds and EV% where there is one on each slip, no more numbers until it is tapped (${await odds()}; ${await foot()})`);
      await press('.bs-sort [data-k="fv"]'); ok((await foot()).filter(x => /^Biggest \$20,000\s*FV 4\.17x$/.test(x)).length === 1 && (await foot()).length === 3, `4. sorted by FV, each slip shows it, a multiplier; EV% is against the average odds after Kalshi\'s fee (${await foot()})`);
      await tap('ev'); const e1 = (await odds())[0]; await tap('ev'); ok(/\+14%/.test(e1) && /\+14%/.test((await odds())[0]), '4. by EV%: one with none is last either way');
      await tap('n');
      await tap('usd'); ok((await usd())[0] === '$20,000' && await pg.$('.bs-sort [data-k="usd"][title="Most first"]'), '4. a tap on $: the most first');
      await tap('usd'); ok((await usd())[0] === '$1,000' && await pg.$('.bs-sort [data-k="usd"][title="Least first"]'), '4. a second tap: the least first');
      await tap('avg'); ok((await odds())[0] === '841x', '4. by average odds'); await tap('big'); ok((await usd())[0] === '$20,000', '4. by the biggest bet');
      await pg.addStyleTag({ content: 'body.has-ptabs{padding-bottom:2000px}' }); await pg.evaluate(() => scrollTo(0, 160)); ok(await pg.evaluate(() => Math.abs(document.querySelector('.bs-sort').getBoundingClientRect().top - document.getElementById('bar').getBoundingClientRect().bottom) < 2), '4. the headings hold under the bar');
      await pg.reload(); await pg.waitForSelector('[data-t]'); ok((await usd())[0] === '$20,000', '4. the sort is kept'); await shot('2'); await tap('n');
      ok(/^last 2\.0h, /i.test((await text('#sub'))[0]), '4. it says when it has less than the hours asked');
      await pg.click('[data-h="4"]'); ok((await pg.$$('#hours button')).length === 4 && (await pg.$$('[data-t]')).length === 3, '4. 1, 4, 12 and 24 hours, a parlay in both lists once');
      ok((await text('.bs-h')).map(t => [/LIVE/.test(t), / 11m ago/.test(t)].join()).join('|') === 'false,true|false,true|true,true', `4. LIVE where a game has started, and how long ago the last bet was (${await text('.bs-h')})`); await shot('7');
      await press('#live'); ok((await pg.$$('[data-t]')).length === 2 && !/LIVE/.test((await text('.bs-h')).join()) && await wide(), '4. Hide live'); await shot('8');
      ok(await seen('#hours') && await seen('#live') && (await pg.$$('#bar button')).length === 6, '4. the filters of Parlays: the hours, and Hide live behind Filters');
      await pg.reload(); await pg.waitForSelector('[data-t]'); ok((await pg.$$('[data-t]')).length === 2 && await pg.$('#live.on'), '4. it stays hidden'); await press('#live');
      const more = (await text('.bs'))[1]; await pg.click('[data-t="KXMVEX-M-1"]');
      ok((await pg.$$('.bs.open .bs-l')).length === 75 && /\+ 71 more/.test(more) && /marketTicker=KXMVEX-M-1|s\/m\/KXMVEX-M\/1/.test(await pg.$eval('.legs a', e => e.href)) && await wide(), '4. a tap opens all 75 legs and the link to Kalshi, nothing off the side'); await shot('1');
      ok(!(await pg.$('#ptabs [data-tab="log"]')) && !(await pg.$('#which')), '4. no Results tab (Max, 1-1: "I don\'t care to look at plays as they hit")');
      await tab('alerts'); ok((await pg.$$('[data-t]')).length === 3 && (await usd()).join() === '$20,000,1,600 bets,1,700 bets' && /in one bet/.test((await text('.bs-h .w > small'))[0]) && /in an hour/.test((await text('.bs-h .w > small'))[1]) && /^\$20,000 in all/.test((await odds())[0]) && await wide() && (await on()).join() === 'Alerts', `4. Alerts: what set each off is the bold number (${await usd()}; ${await odds()})`); await shot('4');
      await pg.addStyleTag({ content: 'body.has-ptabs{padding-bottom:2000px}' }); await pg.evaluate(() => scrollTo(0, 300));
      ok(!(await seen('#bar')) && !(await pg.$('.bs-sort')), '4. Alerts has no filter and no sort: the newest first');
      await pg.click('#help'); ok(/bell sends these to your phone/.test((await text('#say'))[0]) && await seen('#say'), '4. its words are behind "?" too'); await pg.click('#help');
      await pg.reload(); await pg.waitForSelector('[data-t]'); ok((await on()).join() === 'Alerts' && !(await seen('#say')), '4. the view is kept, the words are not left open');
      await pg.goto(base + '/parlays.html?v=open'); await pg.waitForSelector('[data-t]'); ok((await on()).join() === 'Parlays' && !/[?&]v=/.test(pg.url()) && await seen('#hours'), `4. parlays.html?v=open opens Parlays, over the view kept (${pg.url()})`);
      await pg.goto(base + '/parlays.html?v=alerts'); await pg.waitForSelector('[data-t]');
      await pg.goto(base + '/parlays.html?v=log'); await pg.waitForSelector('[data-t]'); ok((await on()).join() === 'Alerts', '4. a view it does not have (Results, once) is not taken');
      await pg.evaluate(() => localStorage.setItem('parlaysView', JSON.stringify({ v: 'log' }))); await pg.goto(base + '/parlays.html'); await pg.waitForSelector('[data-t]'); ok((await on()).join() === 'Parlays' && (await pg.$$('[data-t]')).length === 3, '4. a phone that was left on Results opens on Parlays');
      await tab('open'); await pg.waitForSelector('#hours button.on'); ok((await on()).join() === 'Parlays' && (await pg.$$('[data-t]')).length === 3, '4. and back to Parlays');
      // (what must be seen is said in #note, with no tap)
      await pg.route('**/api/parlays', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"the tracker is not answering"}' })); await pg.evaluate(() => load()); await pg.waitForFunction(() => /not answering/.test(document.getElementById('note').textContent));
      ok(await seen('#note .err') && !(await seen('#say')) && await wide(), `4. an error is said above the list with no tap (${await text('#note')})`); await pg.unroute('**/api/parlays');
      // opened with the server away: said in plain words in the middle, with a button; the grey rows until then
      await pg.route('**/api/parlays', r => r.abort()); await pg.reload(); await pg.waitForSelector('.fail'); ok(/^Can't reach the server\./.test((await text('.fail'))[0]) && !(await seen('#note')) && await wide(), `4. a page that could not load says so (${await text('.fail')})`); await shot('fail');
      await pg.unroute('**/api/parlays'); await pg.click('#again'); await pg.waitForSelector('[data-t]'); ok(!(await pg.$('.fail')), '4. Try now reads again');
      let go; await pg.route('**/api/parlays', async r => { await new Promise(f => { go = f; }); await r.continue(); }); await pg.reload(); ok(await pg.$('.wait'), '4. grey rows while the first read is on its way'); while (!go) await new Promise(f => setTimeout(f, 20)); go(); await pg.waitForSelector('[data-t]'); ok(!(await pg.$('.wait')), '4. and gone with it'); await pg.unroute('**/api/parlays');
      const [went] = await Promise.all([pg.waitForRequest(q => q.isNavigationRequest()), tab('all')]); ok(/\/bettors\.html\?m=all$/.test(went.url()), `4. the Bettors tab goes to bettors.html?m=all (${went.url()})`);   // (the page asked for: bettors.html takes ?m= off its address once read)
      await pg.goto(base + '/?sport=parlays');
      const fr = await (await pg.waitForSelector('#parlaysFrame')).contentFrame(); await fr.waitForSelector('[data-t]');
      ok(await pg.$eval('#page-parlays', e => e.classList.contains('active')) && await pg.$eval('#sportBtnParlays', e => e.style.display !== 'none'), '4. its tab opens, in the ☰ menu');
      // inside the app the section's row of tabs is whole, just above the app's own bar, neither over the other
      await pg.waitForFunction(() => document.documentElement.classList.contains('frame-fit'));
      const inApp = await pg.evaluate(() => { const f = document.getElementById('parlaysFrame'), r = f.getBoundingClientRect(), t = f.contentDocument.getElementById('ptabs').getBoundingClientRect(), b = document.getElementById('sportBar').getBoundingClientRect(); return { tabs: r.top + t.bottom, top: r.top + t.top, bar: b.top, h: t.height }; });
      ok(inApp.h >= 44 && inApp.tabs <= inApp.bar + 1 && inApp.bar - inApp.tabs < 12, `4. in the app the tabs sit on the app's bar (${JSON.stringify(inApp)})`);
      if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + 'app.png' });
      ok(!errs.length, `4. no page error (${errs})`);
      await br.close();
    }
    // 7. Polymarket's beside them
    {
      fs.writeFileSync(path.join(dir, 'poly_combos.json'), JSON.stringify(PL));
      // (Kalshi's own schedule, for the second server: one of KXMVEX-B-1's games begun three hours ago and its leg won, the other hours away)
      fs.writeFileSync(path.join(dir, 'kalshi_games.json'), JSON.stringify({ at: T, games: { 'KXNFLGAME-27JAN03DALNYG': T - 10800, 'KXNFLGAME-27JAN02BALCIN': T + 18000 } }));
      const port2 = port + 1, at2 = `http://127.0.0.1:${port2}`;
      srv2 = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, srvEnv, { PORT: String(port2), PYTHON: STUB2, POLYMARKET_KEY_ID: 'POLY-1234', POLYMARKET_SECRET_KEY: 'c2VjcmV0', POLY_LIVE: '0' }) });
      srv2.stdout.on('data', c => { said += c; }); srv2.stderr.on('data', c => { said += c; });
      for (let i = 0; i < 100; i++) { try { await fetch(at2); break; } catch (_) { await sleep(200); } }
      const j = await (await fetch(at2 + '/api/parlays', { headers: both })).json();
      ok(j.combos['crossd-a'] && j.combos['KXMVEX-A-1'] && j.lists.n1.length === 4 && j.total.n === 3 && j.total.usd === 42500 && j.settled[0] === 'caoc-l' && j.settled.length === 3 && j.alerts.map(x => x.t).join() === 'KXMVEX-B-1,KXMVEX-A-1,crossd-a,KXMVEX-M-1', `7. the two together, the newest first (${j.alerts.map(x => x.t)})`);
      ok(!r.j || !(await get(both)).j.poly, '7. with no Polymarket key: Kalshi\'s alone');
      { let w = null; for (let i = 0; i < 50 && !w; i++) { w = (await (await fetch(at2 + '/api/parlays', { headers: both })).json()).combos['KXMVEX-B-1'].lw; if (!w) await sleep(500); } ok(w && w[1] === 1, `8. its leg won is known (${w})`); }
      if (chromium) {
        const br = await chromium.launch(), pg = await (await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage(), errs = []; pg.setDefaultTimeout(8000); pg.on('pageerror', e => errs.push(e.message));
        await pg.addInitScript(([k, kk]) => { localStorage.setItem('nbaScanKey', k); localStorage.setItem('nbaScanKalshiKey', kk); }, [SCAN, OWNER]);
        await pg.goto(at2 + '/parlays.html'); await pg.waitForSelector('[data-t]');
        const text = q => pg.$$eval(q, x => x.map(e => e.textContent));
        ok(!(await pg.$('.bk')) && !(await pg.$('[data-b]')), '7. one list, no logo until one is opened'); if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + '5.png' });
        ok((await text('.bs'))[2].includes('Bucks +3.5') && (await text('.bs'))[2].includes('Dyson Daniels 2+ AST') && (await text('.bs-h .m small'))[2] === '3.73x', `7. its legs, its odds after its own fee (${await text('.bs-h .m small')})`);
        await pg.click('[data-t="crossd-a"]'); ok((await pg.$$eval('.legs .acts .bk', x => x.map(e => e.alt))).join() === 'Polymarket', '7. opened: its book\'s logo');
        // 8. Copy bet on this tab (Max, 12-31: "Just let me bet inside app"): a price, then Bet, on Kalshi's and on Polymarket's; the kinds it does not sell say why, and the server says the same
        const calls = () => fs.readFileSync(path.join(dir, 'copy.log'), 'utf8').trim().split('\n').map(l => ({ how: l.split(' ')[0], said: JSON.parse(l.slice(l.indexOf(' ') + 1)) }));
        const cp = async b => { const x = await fetch(at2 + '/api/bettors/copy', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, both), body: JSON.stringify(Object.assign({ stake: 2 }, b)) }); return { s: x.status, j: await x.json() }; };
        ok((await text('.legs .acts'))[0].includes('Copy bet') && await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '8. Copy bet on a Polymarket parlay'); if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + '6.png' });
        const bet = async (t, st) => { await pg.click(`[data-copy$="|${t}"]`); await pg.fill('#cpS', st); await pg.click('[data-cp="price"]'); await pg.waitForSelector('[data-cp="bet"]'); if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + '9.png' }); await pg.click('[data-cp="bet"]'); await pg.waitForFunction(() => /Bought: \$/.test((document.querySelector('.cp') || {}).textContent || '')); };
        await bet('crossd-a', '2'); let L = calls();
        ok(L.map(x => x.how).join() === '--price,--buy' && L[1].said.book === 'poly' && L[1].said.legs.map(x => (x.no ? '-' : '') + x.tk).join() === PL.combos['crossd-a'].tk && L[1].said.starts === (T + 9000) * 1000 && L[1].said.min_x > 2.3, `8. Polymarket: priced, then bought at the second tap alone (${JSON.stringify(L[1].said)})`);
        await pg.click('[data-t="KXMVEX-A-1"]'); await bet('KXMVEX-A-1', '100'); L = calls();
        ok(L.length === 4 && L[3].said.book === 'kalshi' && L[3].said.legs.length === 3 && /PROT/.test(L[3].said.legs[1].tk) && L[3].said.legs[2].no, `8. Kalshi: the very version shown, the protected leg and the No with it (${L.map(x => x.how + ' ' + x.said.legs.map(y => (y.no ? '-' : '') + y.tk))})`);
        await pg.click('[data-t="KXMVEX-B-1"]'); ok(!(await text('.cant')).length, `8. one with a game on has the button too (${await text('.cant')})`); await pg.click('[data-copy$="KXMVEX-B-1"]'); ok(!(await text('.cp .lv')).length, '8. a leg won and the next game hours away: not said to be live (Max, 1-2: "Fix it")');
        { const n = calls().length, x = await cp({ book: 'kalshi', t: 'KXMVEX-B-1', stake: 3 }), q = calls().pop().said; ok(x.s === 200 && x.j.begun && !x.j.live && x.j.good === 90000 && x.j.fv === null && /already over/.test(x.j.why) && q.live && q.on === false && q.legs[1].over && !q.legs[0].over && q.legs[0].start === (T + 18000) * 1000, `8. and its price is good for 90 seconds, with no FV (${JSON.stringify(x.j)})`);
          fs.writeFileSync(path.join(dir, 'copy.log'), fs.readFileSync(path.join(dir, 'copy.log'), 'utf8').trim().split('\n').slice(0, n).join('\n') + '\n'); }
        const nos = await Promise.all(['caoc-l', 'KXMVEX-NONE-1'].map(t => cp({ book: t[0] === 'K' ? 'kalshi' : 'poly', t }))); ok(nos.every(x => x.s === 409) && /ended/.test(nos[0].j.error) && calls().length === 4, `8. the server says no to it too, and asks no book (${nos.map(x => x.j.error)})`);
        ok((await cp({ book: 'kalshi', t: 'crossd-a' })).s === 409 && calls().length === 4, '8. nor to one said to be on the other book'); if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + '6.png' });
        await pg.click('#ptabs [data-tab="alerts"]'); ok((await pg.$$('[data-t]')).length === 4 && !errs.length, `7. Alerts, no page error (${errs})`);
        await br.close();
      }
    }
  } catch (e) { fails++; console.log('FAIL ' + e.stack + '\n' + said.slice(-1500)); }
  finally { srv.kill('SIGKILL'); if (srv2) srv2.kill('SIGKILL'); box.close(); kalshi.close(); kalshi.closeAllConnections(); box.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(fails ? `${fails} FAILED` : 'ALL PARLAY CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
