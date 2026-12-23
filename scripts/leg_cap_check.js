// The leg cap (Max, 12-20: "Cap the dollars on one leg across all books", "yes. Add that"; "Do $500 per leg"), and no
// cap on a game (Max, 12-21: "Remove game cap from everything"): the server's dollars on
// each leg of the login's open bets (server.js nvLegsOn), the pages' same keys and a slip's room under the cap
// (utils/fmt.js legKeys, legOn, legRoom). No server, no network.
//   node scripts/leg_cap_check.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
let bad = 0;
const ok = (t, what, got) => { if (t) console.log('ok   ' + what); else { bad++; console.log('FAIL ' + what + (got !== undefined ? ': ' + JSON.stringify(got) : '')); } };

// --- the server's side, cut out of server.js
const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return src.slice(i, j); };
const BOX = require(path.join(root, 'boxScores.js'));
const LB = { ledger: {} };
const KP = { at: 0, list: [], error: null };   // the account's last list of Kalshi positions (server.js nvKposOf)
const S = new Function('BOX', 'nvLb', 'nvGameName', 'nvLbAcct', 'nvKposOf', 'BET_WORDS', cut('const NV_ALIAS = {', 'const nvLegSide') + cut('const nvLegSide', 'const NV_SIGS') +
  cut('const nvLegOnText', 'const nvAmerOf') + '; return { nvLegOnKeys, nvLegsOn, nvNorm, nvKHeldShare };')(BOX, () => LB, (board, row) => (/ @ /.test(row.game || '') ? row.game : / @ /.test(row.player || '') ? row.player : /^\d\d[A-Z]{3}\d\d[A-Z]{6}$/.test(row.event || '') ? row.event.slice(7, 10) + ' @ ' + row.event.slice(10) : ''), () => ({ owner: true }), () => KP, require(path.join(root, 'public/utils/betwords')));

const now = Date.now(), H = 3600e3;
const QB = 'Anthony Richardson Sr.';
LB.ledger = {
  a: { via: 'button', book: 'kalshi', board: 'kalshinfl', lg: 'nfl', game: '26DEC20INDTEN', player: QB, stake: 250, at: now - H, starts: now + 3 * H, legs: [{ stat: 'att', line: 27.5, side: 'over' }, { stat: 'pyds', line: 199.5, side: 'over' }] },
  b: { via: 'button', book: 'kalshi', board: 'kalshinfltri', lg: 'nfl', team: 'IND', player: QB, stake: 100, at: now - H, starts: now + 3 * H, row: { legs: [{ stat: 'att', line: 27.5, side: 'over' }, { stat: 'cmp', line: 16.5, side: 'over' }, { stat: 'pyds', line: 199.5, side: 'over' }] }, legs: [] },
  c: { via: 'button', book: 'polymarket', board: 'kalshipolynflline', lg: 'nfl', team: 'IND', player: 'Anthony Richardson', stake: 175, at: now - 30 * H, starts: now + 3 * H, legs: [{ stat: 'att', line: 28.5, side: 'over' }, { stat: 'h1ml', line: null, side: 'over', text: 'TEN 1H moneyline' }] },
  // Pikkit's words for the same leg
  d: { via: 'export', book: 'novig', board: 'nfl', lg: 'nfl', player: QB + ' + IND @ TEN', stake: 48, at: now - H, starts: now + 3 * H, legs: [{ who: QB, stat: 'pass yards', line: 196.5, side: 'over' }, { who: QB, stat: 'pass TD', line: 1.5, side: 'over' }, { who: 'IND @ TEN', stat: 'total', line: 46.5, side: 'over', text: 'Over 46.5' }] },
  // not counted: settled, a flag, long over, the other side
  e: { via: 'button', player: QB, stake: 500, res: 'lost', at: now - H, starts: now + 3 * H, legs: [{ stat: 'att', line: 27.5, side: 'over' }] },
  f: { via: 'note', flag: true, player: QB, stake: 0, at: now - H, starts: now + 3 * H, legs: [{ stat: 'att', line: 27.5, side: 'over' }] },
  g: { via: 'button', player: QB, stake: 500, at: now - 40 * H, starts: now - 6 * H, legs: [{ stat: 'att', line: 27.5, side: 'over' }] },
  h: { via: 'button', player: QB, stake: 60, at: now - H, starts: now + 3 * H, legs: [{ stat: 'att', line: 33.5, side: 'under' }] },
  // two players, each his leg; a game line by its key
  i: { via: 'button', board: 'kalshinba', lg: 'nba', team: 'DEN', player: 'Nikola Jokic + Jamal Murray', stake: 80, at: now - H, starts: now + 3 * H, legs: [{ stat: 'pts', line: 26.5, side: 'under' }, { stat: 'pts', line: 23.5, side: 'over' }] },
  j: { via: 'button', board: 'kalshinbaall', lg: 'nba', player: 'GSW @ MIL', stake: 300, at: now - H, starts: now + 3 * H, book: 'kalshi', ticker: 'KXJ', x: 3.4, label: 'MIL TT o113.5 · Total o231.5', row: { legs: [{ stat: 'tt', line: 113.5, side: 'over', lk: 'tt|MIL|113.5|over' }, { stat: 'tot', line: 231.5, side: 'over', lk: 'tot|231.5|over' }] }, legs: [] },
};
const games = [], on = S.nvLegsOn(games, new Map([['k:KXJ', { p: 0.31, at: now }]]));
console.log('1. the server: dollars on each leg of the open bets');
ok(on['anthonyrichardson|att|over'] === 525, 'his attempts Over, 27.5 and 28.5, Kalshi and Polymarket: $525', on);
ok(on['anthonyrichardson|pyds|over'] === 398, 'his passing yards, 199.5 and Pikkit\'s "pass yards" 196.5: $398', on['anthonyrichardson|pyds|over']);
ok(on['anthonyrichardson|att|under'] === 60, 'the Under is another leg', on['anthonyrichardson|att|under']);
ok(on['anthonyrichardson|ptd|over'] === 48 && on['anthonyrichardson|cmp|over'] === 100, 'Pikkit\'s "pass TD", and a row\'s legs where the bet has one');
ok(on['nikolajokic|pts|under'] === 80 && on['jamalmurray|pts|over'] === 80, 'two players: each his own leg');
ok(on['lk:tt|MIL|113.5|over'] === 300 && on['lk:tot|231.5|over'] === 300, 'a game line by its line key');
ok(!Object.keys(on).some(k => on[k] >= 1000), 'a settled bet, a flag and a game long over are not counted');

// --- the pages' side
const store = {};
const ctx = { localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }, document: { addEventListener() {}, querySelector() { return null; } },
  navigator: {}, location: {}, console, Date, Math, JSON, Map, Set, WeakMap, Number, String, Array, Object, Intl, setTimeout, clearTimeout, fetch: () => {} };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'public/utils/fmt.js'), 'utf8') + ';this.T = { legKeys, legOn, legRoom, legCapTitle, legsOnKeep, LEG_CAP_U, capRoom, capSub, capLeft, moneyText, gameBets, gameOff, extraZero, zeroAsk, bust: () => { LEGSON = null; } };', ctx);
const T = ctx.T;
console.log('2. the pages: the same keys, and a slip\'s room');
ok(T.LEG_CAP_U === 2, 'two units a leg ($500)');
ok(T.legRoom({ player: QB, legs: [{ stat: 'att', line: 27.5, side: 'over' }] }, 250) === 500, 'no read of the ledger yet: nothing held');
ok(T.legsOnKeep({ legs: on, games, canon: BOX.CANON }) === true && T.legsOnKeep({ legs: on, games, canon: BOX.CANON }) === false, 'the server\'s answer kept, a redraw only when it changed');
const rows = [
  { player: QB, legs: [{ stat: 'att', line: 29.5, side: 'over', text: '30+ pass attempts' }, { stat: 'cmp', line: 17.5, side: 'over' }] },
  { player: QB, legs: [{ stat: 'pass yards', line: 210.5, side: 'over' }, { stat: 'TD', line: 0.5, side: 'over' }] },
  { player: 'Jamal Murray + Nikola Jokic', legs: [{ stat: 'points', line: 24.5, side: 'over' }, { stat: 'points', line: 27.5, side: 'under' }] },
  { player: 'GSW @ MIL', legs: [{ stat: 'tt', line: 113.5, side: 'over', lk: 'tt|MIL|113.5|over' }, { stat: 'cover', line: -2.5, side: 'over', lk: 'cover|MIL|-2.5' }] },
  { player: 'Kingston Flemings', legs: [{ stat: 'pts', line: 9.5, side: 'under' }, { stat: 'reb', line: 3.5, side: 'under' }] },
];
for (const r of rows) ok(JSON.stringify(T.legKeys(r.player, r.legs, BOX.CANON)) === JSON.stringify(S.nvLegOnKeys(r.player, r.legs)), 'the page\'s keys are the server\'s: ' + r.player, T.legKeys(r.player, r.legs, BOX.CANON));
ok(T.legOn(rows[0]).on === 525 && T.legOn(rows[0]).i === 0 && T.legRoom(rows[0], 250) === 0, 'another line of his attempts: $525 on the leg, past $500, no room');
ok(/\$525 already rides on .30\+ pass attempts/.test(T.legCapTitle(rows[0], 250)) && /\$500 a leg/.test(T.legCapTitle(rows[0], 250)), 'the words name the leg and the cap', T.legCapTitle(rows[0], 250));
ok(T.legRoom(rows[1], 250) === 102 && T.legOn(rows[1]).on === 398, 'his yards under Pikkit\'s name for the stat: $398 on, $102 left');
ok(T.legRoom(rows[2], 250) === 420, 'the pair the other way round: $80 on each leg, $420 left', T.legRoom(rows[2], 250));
ok(T.legRoom(rows[3], 250) === 200, 'a game line with $300 on it: $200 left');
ok(T.legRoom(rows[4], 250) === 500 && T.legRoom(rows[4], 500) === 1000, 'a slip with nothing on its legs: the whole cap, at the viewer\'s unit');
ok(T.legRoom(rows[2], 500) === 920, 'a $500 unit: $920 left on the pair');
// this device's own bet, before the server has it: the larger of the two, never the sum
store.nbaScanMyBets = JSON.stringify([{ id: 'x1', via: 'button', at: now, starts: now + 3 * H, player: 'Kingston Flemings', stake: 100, row: { player: 'Kingston Flemings', legs: rows[4].legs } },
  { id: 'x2', via: 'button', at: now, starts: now + 3 * H, player: QB, stake: 100, row: { player: QB, legs: [{ stat: 'att', line: 27.5, side: 'over' }] } }]);
T.bust();
ok(T.legRoom(rows[4], 250) === 400, 'a Bet just made on this device counts at once: $400 left', T.legRoom(rows[4], 250));
ok(T.legOn(rows[0]).on === 525, 'a bet the server already has is not counted twice', T.legOn(rows[0]).on);

console.log('3. no cap on a game; its bets listed under its card');
const gOf = (lg, t) => (games.find(g => g.lg === lg && g.t.join('|') === t) || {}).usd;
ok(gOf('nfl', 'IND|TEN') === 298 && gOf('nfl', 'IND') === 275, 'the server: IND @ TEN by its Kalshi event and by Pikkit\'s name, $298; two bets that know only IND, $275', games);
ok(gOf('nba', 'GSW|MIL') === 300 && gOf('nba', 'DEN') === 80, 'the NBA games apart', games);
T.bust(); store.nbaScanMyBets = '[]';
const g1 = { player: 'Calvin Ridley', team: 'TEN', game: 'IND @ TEN', legs: [{ stat: 'rec', line: 4.5, side: 'over' }] };
const nBets = (c, sp) => T.gameBets(c, sp).length;
ok(nBets(g1, 'kalshinfl') === 4, 'a Titans slip: every bet on the game, the ones that name only IND too', nBets(g1, 'kalshinfl'));
ok(nBets({ player: 'Tony Pollard', team: 'TEN', legs: g1.legs }, 'nfl') === 2, 'a slip that knows only TEN: the bets that name TEN', nBets({ player: 'Tony Pollard', team: 'TEN', legs: g1.legs }, 'nfl'));
ok(nBets({ player: 'X Y', team: 'IND', legs: g1.legs }, 'kalshinba') === 0 && nBets({ player: 'X Y', team: 'MIL', legs: g1.legs }, 'pxnba') === 1, 'another sport\'s IND is not this game; "MIL" finds GSW @ MIL');
ok(nBets({ player: 'A B', team: 'GS', legs: g1.legs }, 'nba') === 1, 'two books\' codes for one team: GS and GSW');
// a game's card lists the game's own bets no slip of it is (Max, 12-21: "Like if I have the nuggets -9.5 and over, show it here")
const gB = (games.find(g => g.lg === 'nba' && g.t.join('|') === 'GSW|MIL') || {}).bets || [];
ok(gB.length === 1 && gB[0].usd === 300 && gB[0].gm === 1 && gB[0].bk === 'Kalshi' && gB[0].x === 3.4 && gB[0].p === 0.31 && gB[0].ks === 'lk:tot|231.5|over\nlk:tt|MIL|113.5|over', 'the server lists the game\'s bet: its dollars, price, book, fair, leg keys; a game\'s own', gB);
ok(((games.find(g => g.lg === 'nba' && g.t.join('|') === 'DEN') || {}).bets || []).every(b => !b.gm), 'a players\' bet is not the game\'s own');
const gRow = { player: 'GSW @ MIL', game: 'GSW @ MIL', legs: [] };
const gSame = { player: 'GSW @ MIL', key: 'k1', legs: [{ stat: 'tot', line: 231.5, side: 'over', lk: 'tot|231.5|over' }, { stat: 'tt', line: 113.5, side: 'over', lk: 'tt|MIL|113.5|over' }] };
const gOther = { player: 'GSW @ MIL', key: 'k2', legs: [{ stat: 'tot', line: 229.5, side: 'under', lk: 'tot|229.5|under' }, { stat: 'tt', line: 113.5, side: 'over', lk: 'tt|MIL|113.5|over' }] };
ok(T.gameOff(gRow, 'kalshinba', [gOther]).length === 1 && T.gameOff(gRow, 'kalshinba', []).length === 1, 'no slip of the card is the bet: listed under it, the combo priced this pass or not');
ok(T.gameOff(gRow, 'kalshinba', [gOther, gSame]).length === 0, 'a slip of its legs on the card: not listed twice');
ok(T.gameOff(gRow, 'kalshinba', [gOther], (b, c) => c === gOther).length === 0 && T.gameOff({ player: 'BOS @ NYK', legs: [] }, 'nba', []).length === 0, 'the page\'s own match; another game\'s card lists nothing');
ok(T.gameOff({ player: 'IND @ TEN', legs: [] }, 'kalshinfl', []).every(b => b.gm) , 'a player\'s bets are not on the game\'s card');
const big = games.map(g => Object.assign({}, g, { usd: 5000 }));
T.legsOnKeep({ legs: on, games: big, canon: BOX.CANON }); T.bust();
const cr = T.capRoom(g1, 250), cg = T.capLeft([g1], 250, 5000);
ok(cr.room === 500 && !cg.full && cg.room === 500, '$5,000 on the game, none on the slip\'s leg: the whole $500, and no "full" on the card', [cr, cg]);
T.legsOnKeep({ legs: on, games, canon: BOX.CANON }); T.bust();
const cr0 = T.capRoom(rows[0], 250), cr1 = T.capRoom(rows[1], 250);
ok(cr0.room === 0 && /leg full/.test(T.capSub(cr0, 0)) && /\$102 left · leg cap/.test(T.capSub(cr1, cr1.room)) && /already rides on/.test(cr1.title), 'the leg cap still holds a slip, and says so', [cr0, cr1]);
// the card's header (12-21: "$132 left" over slips that each said "full"; "Fix the top five")
const txt = h => h.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const cl0 = T.capLeft([rows[0]], 250, 0), cl1 = T.capLeft([rows[0], rows[1]], 250, 0);
ok(cl0.full === 'Leg full' && cl0.room === 0 && !cl1.full && cl1.room === 102, 'a card is full only where no slip of it has room', [cl0, cl1]);
ok(!T.capLeft([], 250, 0).full && T.capLeft([], 250, 0).room === Infinity, 'no slip above fair: nothing said of the caps');
ok(txt(T.moneyText(450, 582, 132, { full: 'Leg full' })) === '$450 / QK $582 Leg full', 'short of its QK $, the leg full: "Leg full", not "$132 left"', txt(T.moneyText(450, 582, 132, { full: 'Leg full' })));
ok(!/mdone/.test(T.moneyText(450, 582, 0, { full: 'Leg full' })) && txt(T.moneyText(0, 241, 0, { full: 'Leg full' })) === 'No bets QK $241 Leg full', 'no green check for it; said beside "No bets" too');
ok(/In for max/.test(T.moneyText(700, 582, 0, { full: 'Leg full' })) && /\$132 left/.test(T.moneyText(450, 582, 132, {})), 'in for max and "$132 left" as before');

console.log('4. every page holds its stake to it; no Mate GTD tag on a page');
const scan = fs.readFileSync(path.join(root, 'public/nba_scan.html'), 'utf8'), best = fs.readFileSync(path.join(root, 'public/best.html'), 'utf8');
ok(/const kbetOwn[\s\S]{0,300}capRoom\(c, UNIT\)\.room/.test(scan), 'the Kalshi and Polymarket tabs\' Bet (kbetOwn)');
ok(/left = roomLeft\(Math\.min\(Math\.max\(0, Math\.round\(qk - on\)\), capRoom\(c, UNIT\)\.room\), on\)/.test(scan), 'the Novig and ProphetX cards\' room');
const fmtSrc = fs.readFileSync(path.join(root, 'public/utils/fmt.js'), 'utf8');
ok(!/GAME_CAP|gameCap|gameRoom|game cap"|cl\.game|Game full/.test(scan + best + fmtSrc), 'no game cap on any page');
ok(!/gameMeter/.test(scan + best + fmtSrc), 'no game ring on any page (Max, 12-21: "Remove game total circle and that stuff. I don\'t like it")');
ok((scan.match(/offLine\(gameCard\(head\) \? gameOffs\(head, every\) : off, head\.player\)/g) || []).length === 2 && /gameOff\(gh, spOf\(gh\), every \|\| cs/.test(best), 'a game\'s bets no slip is, under its card: the four book tabs and Compare');
ok(/const roomOf = [^\n]*capRoom\(c, UNIT\)\.room/.test(best), 'Compare (roomOf)');
ok(/capSub\(cap, room\)/.test(scan) && /capSub\(cap, room\)/.test(best), 'the cap said under the stake on both');
ok((scan.match(/full: cl\.full/g) || []).length === 3 && (best.match(/full: cl\.full/g) || []).length === 3, 'the cap said in every card\'s header: line, game and player, the book tabs and Compare');
ok(!/mateTag|Mate GTD/.test(scan + best + fs.readFileSync(path.join(root, 'public/utils/fmt.js'), 'utf8')), 'no Mate GTD tag on any page (Max, 12-20: "Remove teammate tag on the actual app. It\'s ugly")');
ok(/legs: nvLegsOn\(games, nvPosFairNow\(\), nvKHeldShare\(\)\), games, canon: BOX\.CANON/.test(src), 'the notes answer carries the legs and the stat names');

// --- a Kalshi bet cashed out (Max, 12-21: "i cashed out on one of his"): out of the caps once the account's list says so
console.log('5. a Kalshi bet sold before its game');
{
  const W = 'Keaton Wagler', mk = (t, stake, n, legs, at) => ({ via: 'button', book: 'kalshi', board: 'kalshinbaall', lg: 'nba', team: 'LAC', game: '26DEC21DENLAC', player: W, ticker: t, stake, contracts: n, at, starts: now + 3 * H, legs });
  const P = l => ({ stat: 'pts', line: l, side: 'under' }), A = { stat: 'ast', line: 3.5, side: 'under' }, T = { stat: 'tpm', line: 2.5, side: 'under' };
  LB.ledger = { w1: mk('KXMVE-A', 250, 640, [P(14.5), A], now - H), w2: mk('KXMVE-B', 250, 880, [P(9.5), T], now - H), w3: mk('KXMVE-C', 100, 460, [P(9.5), A], now - H) };
  const run = () => { const g = []; return { on: S.nvLegsOn(g, null, S.nvKHeldShare()), g }; };
  let r = run();
  ok(r.on['keatonwagler|pts|under'] === 600 && r.g[0].usd === 600, 'no list of positions read: every bet counts, $600', r.on);
  KP.at = now; KP.list = [{ ticker: 'KXMVE-A', contracts: 640 }, { ticker: 'KXMVE-C', contracts: 230 }];
  r = run();
  ok(r.on['keatonwagler|pts|under'] === 300 && r.on['keatonwagler|ast|under'] === 300 && !r.on['keatonwagler|tpm|under'], 'one sold whole, one half sold: $250 + $50 on his points Under, nothing on the threes', r.on);
  ok(r.g[0].usd === 300 && r.g[0].bets.length === 2 && r.g[0].bets.some(b => b.usd === 50), 'the game\'s dollars and its list of bets the same: $300, two bets', r.g[0]);
  KP.error = 'no answer'; ok(run().on['keatonwagler|pts|under'] === 600, 'a list that failed to read lets nothing go');
  KP.error = null; LB.ledger.w2.at = now - 60e3; ok(run().on['keatonwagler|pts|under'] === 550, 'a bet made in the list\'s last five minutes is not judged by it', run().on);
  LB.ledger.w2.at = now - H; LB.ledger.w4 = mk('KXMVE-B', 100, 350, [P(9.5), T], now + 1000);
  ok(run().on['keatonwagler|tpm|under'] === 350, 'bought again since the list: the combo is not judged, both bets count', run().on);
  delete LB.ledger.w4; LB.ledger.n1 = { via: 'export', book: 'novig', board: 'nba', lg: 'nba', team: 'LAC', player: W, stake: 40, at: now - H, starts: now + 3 * H, legs: [P(9.5)] };
  ok(run().on['keatonwagler|pts|under'] === 340, 'another book\'s bet is never judged by Kalshi\'s list', run().on);
  KP.at = 0; KP.list = [];
}
// --- the game's own total is its game's leg, not every game's (Max, 12-23, Warriors @ Clippers, "No bets" over "$200 left ·
// leg cap", $287 on OKC @ NOP's Over 227.5 made a minute before: "Says $200 left but no bets")
{
  const tot = l => ({ stat: 'tot', line: l, side: 'over', lk: 'over||' + l }), tt = (t, l) => ({ stat: 'tt', line: l, side: 'over', lk: 'tt|' + t + '|' + l });
  LB.ledger = { n1: { via: 'button', book: 'kalshi', board: 'kalshinbaall', lg: 'nba', player: 'OKC @ NOP', stake: 287, at: now - H, starts: now + 3 * H, legs: [tt('NOP', 114.5), tot(227.5)] } };
  const g = [], o = S.nvLegsOn(g, null, null), keep = (legs, mine) => { store.nbaScanMyBets = JSON.stringify(mine || []); T.legsOnKeep({ legs, games: g, canon: BOX.CANON }); T.bust(); };
  keep(o);
  const room = (player, legs, more) => T.legRoom(Object.assign({ player, legs }, more), 250);
  ok(room('GSW @ LAC', [tt('LAC', 113.5), tot(227.5)]) === 500, 'another game\'s Over 227.5: the whole $500', o);
  ok(room('OKC @ NOP', [tt('OKC', 116.5), tot(227.5)]) === 213 && room('OKC @ NO', [tot(227.5)]) === 213, 'the same game\'s: $213 left, whichever code the book has for New Orleans', o);
  ok(room('Zion Williamson', [tot(227.5)], { team: 'NO' }) === 213, 'a player\'s slip that knows only his team');
  const mine = { id: 'm1', via: 'button', at: now, starts: now + 3 * H, player: 'OKC @ NOP', stake: 287, row: { player: 'OKC @ NOP', legs: [tt('NOP', 114.5), tot(227.5)] } };
  keep({}, [mine]);
  ok(room('GSW @ LAC', [tot(227.5)]) === 500 && room('OKC @ NOP', [tot(227.5)]) === 213, 'this device\'s own bet of the last minutes the same');
  store.nbaScanMyBets = '[]'; T.bust();
}
ok(/!\(Number\(b\.at\) > now - OWN_BET_MS\)/.test(fs.readFileSync(path.join(root, 'public/utils/fmt.js'), 'utf8')), 'the pages count the device\'s own note of a bet for 15 minutes, then the server\'s count alone');
// --- a typed stake: no cap, but for an extra 0 (Max, 12-21: "a cap if i clearly added another 0. like a $100 rec and i bet $1000, $50 and i bet $500")
console.log('6. a typed stake ten times the QK $ is asked once more');
ok(T.extraZero(1000, 100) && T.extraZero(500, 50) && !T.extraZero(900, 100) && !T.extraZero(250, 100), '$1,000 on a $100 slip and $500 on a $50 one, not $900 or $250');
ok(!T.extraZero(100, 8) && T.extraZero(500, 8), 'a QK $ under $50 counts as $50: $100 on an $8 slip is no slip of the finger');
{ const a = T.zeroAsk('s1', 1000, 100), b = T.zeroAsk('s1', 1000, 100), c = T.zeroAsk('s1', 1000, 100);
  ok(/\$1,000 is 10\u00d7 this slip\u2019s QK \$100/.test(a) && /Nothing was bought/.test(a) && b === '' && /10\u00d7/.test(c), 'said once, the same stake pressed again goes through, a later one is asked again', [a, b, c]);
  T.zeroAsk('s2', 1000, 100); ok(T.zeroAsk('s2', 2000, 100) !== '', 'another number typed is asked for itself');
  ok(T.zeroAsk('s3', 300, 100) === '', 'three times the QK $: bet as typed, no question'); }
ok(/zeroAsk\(id, typed, kbetFull\(c\)\)/.test(scan) && /zeroAsk\(k, Number\(STK\.get\(k\)\), sizeOf\(c\)\)/.test(best), 'the book tabs\' Bet and Compare\'s both ask');
console.log(bad ? `\n${bad} FAILED` : '\nLEG CAP CHECKS PASS');
process.exit(bad ? 1 : 0);
