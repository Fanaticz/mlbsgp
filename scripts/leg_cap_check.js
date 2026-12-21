// The leg cap and the game cap (Max, 12-20: "Cap the dollars on one leg across all books", "yes. Add that"; "Do $500 per
// leg. And $1,000 per game"): the server's dollars on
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
const S = new Function('BOX', 'nvLb', 'nvGameName', cut('const NV_ALIAS = {', 'const nvLegSide') + cut('const nvLegSide', 'const NV_SIGS') +
  cut('const nvLegOnText', 'const nvAmerOf') + '; return { nvLegOnKeys, nvLegsOn, nvNorm };')(BOX, () => LB, (board, row) => (/ @ /.test(row.game || '') ? row.game : / @ /.test(row.player || '') ? row.player : /^\d\d[A-Z]{3}\d\d[A-Z]{6}$/.test(row.event || '') ? row.event.slice(7, 10) + ' @ ' + row.event.slice(10) : ''));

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
  j: { via: 'button', board: 'kalshinbaall', lg: 'nba', player: 'GSW @ MIL', stake: 300, at: now - H, starts: now + 3 * H, row: { legs: [{ stat: 'tt', line: 113.5, side: 'over', lk: 'tt|MIL|113.5|over' }, { stat: 'tot', line: 231.5, side: 'over', lk: 'tot|231.5|over' }] }, legs: [] },
};
const games = [], on = S.nvLegsOn(games);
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
vm.runInContext(fs.readFileSync(path.join(root, 'public/utils/fmt.js'), 'utf8') + ';this.T = { legKeys, legOn, legRoom, legCapTitle, legsOnKeep, LEG_CAP_U, GAME_CAP_U, gameOn, gameRoom, capRoom, capSub, gameMeter, bust: () => { LEGSON = null; } };', ctx);
const T = ctx.T;
console.log('2. the pages: the same keys, and a slip\'s room');
ok(T.LEG_CAP_U === 2 && T.GAME_CAP_U === 4, 'two units a leg ($500), four a game ($1,000)');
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

console.log('3. the game cap');
const gOf = (lg, t) => (games.find(g => g.lg === lg && g.t.join('|') === t) || {}).usd;
ok(gOf('nfl', 'IND|TEN') === 298 && gOf('nfl', 'IND') === 275, 'the server: IND @ TEN by its Kalshi event and by Pikkit\'s name, $298; two bets that know only IND, $275', games);
ok(gOf('nba', 'GSW|MIL') === 300 && gOf('nba', 'DEN') === 80, 'the NBA games apart', games);
T.bust(); store.nbaScanMyBets = '[]';
const g1 = { player: 'Calvin Ridley', team: 'TEN', game: 'IND @ TEN', legs: [{ stat: 'rec', line: 4.5, side: 'over' }] };
ok(T.gameOn(g1, 'kalshinfl') === 573, 'a Titans slip: every bet on the game, the ones that name only IND too: $573', T.gameOn(g1, 'kalshinfl'));
ok(T.gameRoom(g1, 'kalshinfl', 250) === 427, '$427 left of $1,000', T.gameRoom(g1, 'kalshinfl', 250));
ok(T.gameOn({ player: 'Tony Pollard', team: 'TEN', legs: g1.legs }, 'nfl') === 298, 'a slip that knows only TEN: the bets that name TEN', T.gameOn({ player: 'Tony Pollard', team: 'TEN', legs: g1.legs }, 'nfl'));
ok(T.gameOn({ player: 'X Y', team: 'IND', legs: g1.legs }, 'kalshinba') === 0 && T.gameOn({ player: 'X Y', team: 'MIL', legs: g1.legs }, 'pxnba') === 300, 'another sport\'s IND is not this game; "MIL" finds GSW @ MIL');
ok(T.gameOn({ player: 'A B', team: 'GS', legs: g1.legs }, 'nba') === 300, 'two books\' codes for one team: GS and GSW');
// the game meter: a ring filled to the game's share of its cap
const gm = T.gameMeter(g1, 'kalshinfl', 250), C = 2 * Math.PI * 7;
ok(/^<svg class="gm" data-on="573"/.test(gm) && gm.includes(`stroke-dasharray="${(0.573 * C).toFixed(2)} ${C.toFixed(2)}"`) && gm.includes('#e0a82e') && gm.includes('$573 of $1,000'), 'the meter on a Titans card: 57% of the ring, amber, "$573 of $1,000"', gm);
const gm0 = T.gameMeter({ player: 'X Y', team: 'BOS', legs: g1.legs }, 'nba', 250);
ok(/data-on="0"/.test(gm0) && !gm0.includes('stroke-dasharray') && gm0.includes('nothing on this game yet'), 'a game with no bet: the empty ring', gm0);
const gmF = T.gameMeter(g1, 'kalshinfl', 100), gmL = T.gameMeter({ player: 'A B', team: 'GS', legs: g1.legs }, 'nba', 250);
ok(/class="gm full"/.test(gmF) && gmF.includes('#e5534b') && gmF.includes('Full.'), 'over the cap ($573 of a member\'s $400): the whole ring, red', gmF);
ok(gmL.includes('#3fb950') && gmL.includes('$300 of $1,000'), 'under half: green', gmL);
ok(T.gameMeter({ player: 'X Y', legs: g1.legs }, 'nba', 250) === '' && T.gameMeter(g1, 'golf', 250) === '', 'no game or no sport on the row: no meter');
const cr = T.capRoom(g1, 'kalshinfl', 250);
ok(cr.room === 427 && cr.why === 'game' && /\$573 already rides on this game/.test(cr.title) && /\$1,000 a game/.test(cr.title), 'the game cap holds this slip, and says so', cr);
ok(/\$427 left · game cap/.test(T.capSub(cr, 427)) && /game full/.test(T.capSub(cr, 0)), 'under the stake: "$427 left · game cap", "game full"');
const cr0 = T.capRoom(rows[0], 'kalshinfl', 250);
ok(cr0.room === 0 && cr0.why === 'leg', 'his attempts slip: the leg cap is the one that holds it', cr0);
store.nbaScanMyBets = JSON.stringify([{ id: 'y1', via: 'button', board: 'kalshinhl', at: now, starts: now + 3 * H, player: 'Jordan Eberle + Kaapo Kakko', team: 'SEA', stake: 900, row: { player: 'Jordan Eberle + Kaapo Kakko', team: 'SEA', game: 'SEA @ COL', legs: [{ stat: 'pts', line: 0.5, side: 'over' }, { stat: 'pts', line: 0.5, side: 'over' }] } }]);
T.bust();
ok(T.gameRoom({ player: 'Martin Necas', team: 'COL', game: 'SEA @ COL', legs: [{ stat: 'g', line: 0.5, side: 'over' }] }, 'nhl', 250) === 100, 'a Bet just made on this device counts on its game at once', T.gameOn({ player: 'Martin Necas', team: 'COL', game: 'SEA @ COL', legs: [] }, 'nhl'));

console.log('4. every page holds its stake to it; no Mate GTD tag on a page');
const scan = fs.readFileSync(path.join(root, 'public/nba_scan.html'), 'utf8'), best = fs.readFileSync(path.join(root, 'public/best.html'), 'utf8');
ok(/const kbetOwn[\s\S]{0,300}capRoom\(c, c\.board \|\| LEAGUE, UNIT\)\.room/.test(scan), 'the Kalshi and Polymarket tabs\' Bet (kbetOwn)');
ok(/left = roomLeft\(Math\.min\(Math\.max\(0, Math\.round\(qk - on\)\), capRoom\(c, c\.board \|\| LEAGUE, UNIT\)\.room\), on\)/.test(scan), 'the Novig and ProphetX cards\' room');
ok((scan.match(/gameMeter\(head, head\.board \|\| LEAGUE, UNIT\)/g) || []).length === 2 && /gameMeter\(c, c\.board \|\| LEAGUE, UNIT\)/.test(scan), 'the meter on the book tabs\' card headers and the All combos rows');
ok(/gameMeter\(cs\.find\(c => c\.game\) \|\| h, spOf\(h\), UNIT\)/.test(best) && /gameMeter\(c, c\.board \|\| lg, unitNow\(\)\)/.test(fs.readFileSync(path.join(root, 'public/utils/fmt.js'), 'utf8')), 'the meter on Compare\'s cards and the Newest / Grade feed');
ok(/const roomOf = [^\n]*capRoom\(c, spOf\(c\), UNIT\)\.room/.test(best), 'Compare (roomOf)');
ok(/capSub\(cap, room\)/.test(scan) && /capSub\(cap, room\)/.test(best), 'the cap said under the stake on both');
ok(!/mateTag|Mate GTD/.test(scan + best + fs.readFileSync(path.join(root, 'public/utils/fmt.js'), 'utf8')), 'no Mate GTD tag on any page (Max, 12-20: "Remove teammate tag on the actual app. It\'s ugly")');
ok(/legs: nvLegsOn\(games\), games, canon: BOX\.CANON/.test(src), 'the notes answer carries the legs and the stat names');

console.log(bad ? `\n${bad} FAILED` : '\nLEG CAP CHECKS PASS');
process.exit(bad ? 1 : 0);
