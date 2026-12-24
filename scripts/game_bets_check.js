// Pikkit's bets on a game's lines matched to the boards' slips and to "I bet" flags by their legs (Max, 12-15, his
// North Texas -12.5 + 1H -7.5 on Novig, flagged on the CFB board and synced from Pikkit as "UNT -12.5 · Spread",
// "UNT -7.5 · 1st Half Spread": "Not matching"; My bets had it under "Can't price": "no slip on the boards has these
// legs"). And a player's props flag never joined to a game-line bet at a like price and time (the same night, his
// Clingan 13+ PTS · 13+ REB flag took that North Texas bet: "Dumb rule"). No server, no network: the functions are read
// out of server.js and run on Pikkit's rows as readPikkit reads them (betExport.js) and on rows as the CFB board has them.
//   1. Pikkit's North Texas legs are the board's "1H North Texas -7.5 · North Texas -12.5", in any order; UNT is read as
//      North Texas though its code is not a start of the name (BUFF is Buffalo's)
//   2. another number, the other side, or another team is not
//   3. team totals ("Over 35.5 · Team Total - BUFF"), totals and first-half totals, moneylines, each the right way round
//   4. the North Texas flag takes Pikkit's bet by its legs though the price is far past 3% (+171 against +263)
//   5. a game-line flag of another game at the same time and price is not that bet; a props flag never is
//   6. a note with no row is left to the old rule (game and price)
//   7. My bets prices the bet off the board's row of its legs (its own book's board first)
//   8. Pikkit's wrong team on a Novig alt line ("BUFF -13.5 · Spread", "Team Total - BUFF" for the board's North Texas
//      -13.5 and North Texas TT o35.5, at the board's price to the cent): the same slip at the same price, not at another
//   9. NHL: a moneyline leg by its team (the board's side is only Novig's name order); a team total worded either way
// Expected final line: "GAME BETS CHECKS PASS"
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const BE = require(path.join(ROOT, 'betExport.js'));
const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const BF = fs.readFileSync(path.join(ROOT, 'betFile.js'), 'utf8');   // (the matching by legs is there since 12-24)
const cut = (a, b, t = src) => { const i = t.indexOf(a), j = t.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return t.slice(i, j); };
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const body = cut('const NV_SOCCER_KINDS', 'const NV_EXPORT_SAME_MS', BF) + cut('const NV_SAME_LG', 'return { NV_STAT1', BF) + cut('const NV_GAME_LG', '// Of the bets a note may be') + cut('function nvExportRow(b)', '// ---- Every scan');
const BOARDS = new Map();   // the boards, as NV_BOARDS: 'cfb:…' -> { rows }
const F = new Function('NV_PY_LEAGUE', 'NV_STAT1', 'nvLastName', 'nvBetSig', 'NV_PK_SYNC', 'NV_EXPORT_SAME_MS', 'require', 'NV_BOARDS', 'nvBookOf', 'nvLegSide', 'nvLegText',
  body + '\nreturn { nvGameSlipSame, nvGameLegOrder, nvSameBet, nvExportRow, nvForcedTotal };')(
  l => l, { points: 'pts', rebounds: 'reb' }, n => String(n || '').toLowerCase().split(/[^a-z]+/).filter(Boolean).pop() || '',
  b => (b && b.player && Array.isArray(b.legs) && b.legs.length && b.legs.every(L => L.stat && Number.isFinite(L.line)) ? b.player + ':' + b.legs.map(L => L.stat + L.line).sort().join(',') : ''),
  new Set(['novig', 'prophetx']), 3 * 3600 * 1000, p => require(path.join(ROOT, p)), BOARDS,
  l => (/^kalshi/.test(l) ? 'kalshi' : /^px/.test(l) ? 'prophetx' : 'novig'), L => L.side, L => L.text || '');

// ---- Pikkit's rows (the screenshot of 12-15: "BUFF - UNT · 8:00 PM") ----
const CFB = 'lg-ncaaf', START = Date.parse('2026-12-16T01:00:00Z'), BETAT = START - 5 * 3600000;
const hex24 = (t, n) => Math.floor(t / 1000).toString(16).padStart(8, '0') + String(n).padStart(16, '0').slice(-16);
const pick = (name, a, h) => ({ pick_name: name, pick_context: [{ type: 'string', value: a }, { type: 'string', value: h }, { type: 'time', value: new Date(START).toISOString() }], linking_context: { league: CFB, event: 'ev-' + a + h } });
const prow = (names, odds, n, a, h) => ({ _id: hex24(BETAT, n), type: 'parlay', institution_id: 'inst-nv', odds, is_sgp: true, status: 'PLACED', amount: 344, profit: null, picks: names.map(p => pick(p, a || 'BUFF', h || 'UNT')) });
const read = rows => BE.readPikkit(rows, { books: { 'inst-nv': 'Novig' }, leagues: { [CFB]: 'NCAAF' } }).bets;
const [unt] = read([prow(['UNT -12.5 · Spread', 'UNT -7.5 · 1st Half Spread'], 3.63, 1)]);
ok(unt && unt.lg === 'cfb' && unt.legs.length === 2 && unt.legs[0].pick === 'UNT -12.5 · Spread' && String(unt.legs[0].codes) === 'BUFF,UNT', 'Pikkit\'s North Texas bet read with its picks\' own words and the game\'s codes');

// ---- the CFB board's rows (Novig's names; "North Texas @ Buffalo") ----
const NAMES = { 'North Texas': 'North Texas Mean Green', Buffalo: 'Buffalo Bulls' };
const L = (stat, team, line, side, half) => ({ stat, team, line, side: side || 'over', half: !!half });
const brow = legs => ({ player: 'North Texas @ Buffalo', team_names: NAMES, legs, starts: START });
const S = F.nvGameSlipSame;
const nt = brow([L('cover', 'North Texas', -7.5, 'over', true), L('cover', 'North Texas', -12.5)]);
ok(S(nt, unt.legs) === true, '1. the board\'s 1H North Texas -7.5 · North Texas -12.5 is Pikkit\'s bet');
ok(S(brow([L('cover', 'North Texas', -12.5), L('cover', 'North Texas', -7.5, 'over', true)]), unt.legs) === true, '... in either order');
ok(S(brow([L('cover', 'North Texas', -7.5, 'over', true), L('cover', 'North Texas', -13.5)]), unt.legs) === false, '2. North Texas -13.5 is not');
ok(S(brow([L('cover', 'Buffalo', 7.5, 'over', true), L('cover', 'Buffalo', 12.5)]), unt.legs) === false, '... nor Buffalo +7.5 · +12.5 (the other side)');
ok(S(brow([L('cover', 'North Texas', -12.5), L('cover', 'North Texas', -7.5)]), unt.legs) === false, '... nor the full game\'s -7.5 for the first half\'s');
const [tt] = read([prow(['Over 35.5 · Team Total - BUFF', 'Buffalo +13.5 · Spread'.replace('Buffalo', 'BUFF')], 3.5, 2)]);
ok(S(brow([L('tt', 'Buffalo', 35.5), L('cover', 'Buffalo', 13.5)]), tt.legs) === true, '3. Over 35.5 · Team Total - BUFF with BUFF +13.5 is Buffalo team total o35.5 · Buffalo +13.5');
ok(S(brow([L('tt', 'North Texas', 35.5), L('cover', 'Buffalo', 13.5)]), tt.legs) === 'price', '... North Texas\'s team total only at the same price (case 8)');
ok(S(brow([L('tt', 'Buffalo', 35.5, 'under'), L('cover', 'Buffalo', 13.5)]), tt.legs) === false, '... nor its Under');
const [tot] = read([prow(['Over 57.5 · Total', 'Over 28.5 · 1st Half Total', 'UNT · Moneyline'], 4.1, 3)]);
ok(S(brow([L('tot', null, 57.5), L('tot', null, 28.5, 'over', true), L('ml', 'North Texas', 0)]), tot.legs) === true, '... o57.5 · 1H o28.5 · North Texas ML');
ok(S(brow([L('tot', null, 57.5), L('tot', null, 28.5, 'over', true), L('ml', 'Buffalo', 0)]), tot.legs) === false, '... not with Buffalo ML');
ok(S(brow([L('tot', null, 57.5, 'under'), L('tot', null, 28.5, 'over', true), L('ml', 'North Texas', 0)]), tot.legs) === false, '... nor with u57.5');

// (12-20, Max's LA moneyline + BUF team total Under 3.5 priced as the board's SEA ML + COL team total Under 3.5: codes that
// read as neither of a row's teams are that slip only at the same price, never surely)
const nhlRow = (away, home, mlTeam, ttTeam) => ({ player: away + ' @ ' + home, team_names: {}, starts: START, slip_x: 5.78,
  legs: [{ stat: 'tt', team: ttTeam, line: 3.5, side: 'under', text: ttTeam + ' team total Under 3.5' }, { stat: 'win', team: mlTeam, line: 0, side: mlTeam === home ? 'under' : 'over', text: mlTeam + ' ML' }] });
const pkNhl = (ml, tt, codes) => [{ pick: ml + ' · Moneyline', codes }, { pick: 'Under 3.5 · Team Total - ' + tt, codes }];
ok(S(nhlRow('SEA', 'COL', 'SEA', 'COL'), pkNhl('SEA', 'COL', ['SEA', 'COL'])) === true, '3b. SEA · Moneyline with Under 3.5 · Team Total - COL is the board\'s SEA ML · COL team total Under 3.5');
ok(S(nhlRow('SEA', 'COL', 'SEA', 'COL'), pkNhl('LA', 'BUF', ['LA', 'BUF'])) === 'price', '... LA · Moneyline with BUF\'s Under 3.5 is not surely that slip (another game)');
ok(S(nhlRow('SEA', 'COL', 'SEA', 'COL'), pkNhl('NSH', 'NJ', ['NSH', 'NJ'])) === 'price', '... nor NSH with NJ\'s');
ok(S(nhlRow('LAK', 'BUF', 'LAK', 'BUF'), pkNhl('LA', 'BUF', ['LA', 'BUF'])) === true, '... and is its own game\'s, the book wording a code its own way (LAK)');
// (12-20, "Not showing which EV moved": which of the row's legs each of the bet's is. The row lists COL TT u3.5 then SEA ML;
// Pikkit lists the moneyline first)
ok(String(F.nvGameLegOrder(nhlRow('SEA', 'COL', 'SEA', 'COL'), pkNhl('SEA', 'COL', ['SEA', 'COL']))) === '1,0', '3c. the bet\'s moneyline is the row\'s second leg, its team total the first');
ok(String(F.nvGameLegOrder(nt, unt.legs)) === String(unt.legs.map(L => (/1st Half/.test(L.pick) ? 0 : 1))), '... North Texas: the first-half spread is the row\'s first leg');
ok(F.nvGameLegOrder(nhlRow('SEA', 'COL', 'COL', 'SEA'), pkNhl('SEA', 'COL', ['SEA', 'COL'])) === null, '... no order for a slip that is not the bet');
ok(S(nhlRow('SEA', 'COL', 'COL', 'SEA'), pkNhl('SEA', 'COL', ['SEA', 'COL'])) === false, '... the other side of the right game is still not it');

// ---- notes (the ledger's "I bet" flags) against Pikkit's bet ----
const SB = F.nvSameBet;
const flag = o => Object.assign({ id: 'n:f', book: 'novig', via: 'note', board: 'cfb', lg: 'cfb', at: BETAT - 10 * 60000, stake: 0, flag: true, x: 2.71, player: 'North Texas @ Buffalo', starts: START,
  legs: nt.legs.map(x => ({ stat: x.stat, line: x.line, side: x.side })), row: nt }, o);
ok(SB(flag(), unt) === true && SB(unt, flag()) === true, '4. the North Texas flag (2.71x) takes Pikkit\'s bet (3.63x) by its legs, either way round');
const other = brow([L('cover', 'North Texas', -7.5, 'over', true), L('cover', 'North Texas', -13.5)]);
ok(SB(flag({ x: 3.63, row: other }), unt) === false, '5. a flag of North Texas -13.5 at the same price and time is not that bet');
const cbbRow = { player: 'UNC @ Clemson', team_names: {}, legs: [L('cover', 'UNC', 1.5), L('tot', null, 150.5)], starts: START };
ok(SB(flag({ lg: 'cbb', board: 'cbb', x: 3.63, row: cbbRow }), unt) === false, '... nor a CBB game\'s flag at its price and time');
const clingan = { id: 'n:c', book: 'novig', via: 'note', board: 'nba', lg: 'nba', at: BETAT, stake: 0, flag: true, x: 3.66, player: 'Donovan Clingan', starts: START + 2 * 3600000 + 5 * 60000,
  legs: [{ stat: 'pts', line: 12.5, side: 'over' }, { stat: 'reb', line: 12.5, side: 'over' }] };
ok(SB(clingan, unt) === false, '... nor a player\'s props flag (Clingan 3.66x, two hours later: the 12-15 join)');
ok(SB(flag({ row: null, x: 3.6 }), unt) === true && SB(flag({ row: null, x: 2.71 }), unt) === false, '6. a note with no row: the old rule (the price within 3%)');

// ---- 9. NHL (Max, 12-15: "CAR · Moneyline · Under 1.5 · Team Total" left with no fair value kept): Novig's NHL game row
// names each moneyline leg's team, its side only which of Novig's two names it was (scan.py nhl_game_legs) ----
const NHL = 'lg-nhl';
const nrow = (names, a, h) => ({ _id: hex24(BETAT, 9), type: 'parlay', institution_id: 'inst-nv', odds: 4.3, is_sgp: true, status: 'PLACED', amount: 200, profit: null,
  picks: names.map(n => ({ pick_name: n, pick_context: [{ type: 'string', value: a }, { type: 'string', value: h }, { type: 'time', value: new Date(START).toISOString() }], linking_context: { league: NHL, event: 'nhl-ev' } })) });
const nhlRead = rows => BE.readPikkit(rows, { books: { 'inst-nv': 'Novig' }, leagues: { [NHL]: 'NHL' } }).bets;
const [car] = nhlRead([nrow(['CAR · Moneyline', 'Under 1.5 · Team Total - NJ'], 'CAR', 'NJ')]);
const NL = (stat, team, line, side, text) => ({ stat, team, line, side, text });
const nj = (mlTeam, mlSide) => ({ player: 'CAR @ NJ', legs: [NL('win', mlTeam, null, mlSide, mlTeam + ' ML'), NL('tt', 'NJ', 1.5, 'under', 'NJ team total Under 1.5')] });
ok(car && car.lg === 'nhl', 'Pikkit\'s NHL bet read as NHL');
ok(S(nj('CAR', 'over'), car.legs) === true, '9. CAR ML · NJ team total u1.5 is Pikkit\'s CAR · Moneyline · Under 1.5 · Team Total - NJ');
ok(S(nj('CAR', 'under'), car.legs) === true, '... with CAR the second of Novig\'s names (its side "under")');
ok(S(nj('NJ', 'under'), car.legs) === false && S(nj('NJ', 'over'), car.legs) === false, '... and NJ ML is not, either side');
const [la] = nhlRead([nrow(['LA · Moneyline', 'Under 2.5 · SEA Team Total'], 'SEA', 'LA')]);
ok(S({ player: 'SEA @ LA', legs: [NL('win', 'LA', null, 'under', 'LA ML'), NL('tt', 'SEA', 2.5, 'under', 'SEA team total Under 2.5')] }, la.legs) === true, '... and "Under 2.5 · SEA Team Total" (the team before the words)');
const [more] = BE.readPikkit([{ _id: hex24(BETAT, 10), type: 'parlay', institution_id: 'inst-nv', odds: 5.2, is_sgp: true, status: 'PLACED', amount: 94, profit: null,
  picks: ['MORE · Moneyline', 'MORE · 1st Half Moneyline'].map(n => ({ pick_name: n, pick_context: [{ type: 'string', value: 'MORE' }, { type: 'string', value: 'IND' }, { type: 'time', value: new Date(START).toISOString() }], linking_context: { league: 'lg-cbb', event: 'cbb-ev' } })) }],
  { books: { 'inst-nv': 'Novig' }, leagues: { 'lg-cbb': 'NCAAB' } }).bets;
ok(S({ player: 'Morehead St @ Indiana', legs: [L('ml', 'Morehead St', 0), L('ml', 'Morehead St', 0, 'over', true)] }, more.legs) === true, '... a CBB moneyline with its first half\'s');

// ---- My bets: Pikkit's bet priced off the board's row of its legs ("Can't price" before) ----
BOARDS.set('cfb:novig', { rows: new Map([['a', Object.assign({ key: 'a', at: 1 }, brow([L('cover', 'North Texas', -7.5, 'over', true), L('cover', 'North Texas', -13.5)]))], ['b', Object.assign({ key: 'b', at: 1 }, nt)]]) });
BOARDS.set('kalshicfb:x', { rows: new Map([['c', Object.assign({ key: 'c', at: 9 }, nt)]]) });
const ex = Object.assign({}, unt, { at: BETAT, starts: START });
const hit = F.nvExportRow(ex);
ok(hit && hit.row && hit.row.key === 'b' && hit.league === 'cfb', '7. My bets finds the Novig CFB board\'s row of the bet\'s legs, its own book\'s first (' + (hit ? hit.league + ' ' + hit.row.key : 'none') + ')');
ok(!F.nvExportRow(Object.assign({}, ex, { starts: START + 5 * 3600000 })), '... and not a row of another start');


// ---- 8. Pikkit's wrong team on Novig's alt lines (Max, 12-15: "Same thing", $246 at +364 and $199.99 at +355) ----
const [b246, b200] = read([prow(['BUFF -13.5 · Spread', 'Over 35.5 · Team Total - BUFF', 'UNT -7.5 · 1st Half Spread'], 4.64, 4),
  prow(['UNT -12.5 · Spread', 'Over 35.5 · Team Total - BUFF', 'UNT -7.5 · 1st Half Spread'], 4.55, 5)]);
const r364 = Object.assign({ key: 'd', at: 2, slip_x: 4.64 }, brow([L('cover', 'North Texas', -7.5, 'over', true), L('cover', 'North Texas', -13.5), L('tt', 'North Texas', 35.5)]));
const r355 = Object.assign({ key: 'e', at: 2, slip_x: 4.55 }, brow([L('cover', 'North Texas', -7.5, 'over', true), L('cover', 'North Texas', -12.5), L('tt', 'North Texas', 35.5)]));
const mirror = Object.assign({ key: 'f', at: 2, slip_x: 4.64 }, brow([L('cover', 'Buffalo', 7.5, 'over', true), L('cover', 'Buffalo', 13.5), L('tt', 'North Texas', 35.5, 'under')]));
ok(S(r364, b246.legs) === 'price' && S(r355, b200.legs) === 'price', '8. BUFF -13.5 · BUFF TT o35.5 · UNT 1H -7.5 read as the board\'s North Texas slips, at the same price only');
ok(S(mirror, b246.legs) === false && S(r355, b246.legs) === false, '... never the other side\'s slip (Buffalo +13.5 · NT TT u35.5) nor the -12.5 slip');
ok(SB(flag({ x: 4.64, row: r364 }), Object.assign({}, b246, { at: BETAT })) === true, '... the flag on the -13.5 slip (4.64x) takes the $246 bet (+364)');
ok(SB(flag({ x: 3.4, row: Object.assign({}, r364, { slip_x: 3.4 }) }), Object.assign({}, b246, { at: BETAT })) === false, '... not at another price');
BOARDS.set('cfb:novig', { rows: new Map([['d', r364], ['e', r355], ['f', mirror]]) });
BOARDS.delete('kalshicfb:x');
const h200 = F.nvExportRow(Object.assign({}, b200, { at: BETAT, starts: START }));
ok(h200 && h200.row.key === 'e', '... My bets and the board find the $199.99 bet\'s slip, -12.5 · TT o35.5 · 1H -7.5 (' + (h200 ? h200.row.key : 'none') + ')');

// ---- 9. the bet in words, its game and its legs (Max, 12-22: "It's hard to read the plays. Can we change them to the game
// and legs under"): public/utils/betwords.js, off the board's row or Pikkit's own words ----
global.window = {}; require('../public/utils/legtext.js');
const W = require('../public/utils/betwords.js').betWords, say = b => { const w = W(b); return w ? w.title + ' | ' + global.window.legShow(global.window.legText(w.label)) : null; };
const lg = (pick, codes, who, text) => ({ pick, codes, who, stat: text ? 'points' : undefined, text: text || pick });
const words = (b, want, why) => ok(say(b) === want, '9. ' + why + ' (' + say(b) + ')');
words({ legs: [lg('Over 51.5 · Total', ['ASU', 'WASH']), lg('Over 20.5 · Team Total - ASU', ['ASU', 'WASH']), lg('Over 30.5 · Team Total - WASH', ['ASU', 'WASH'])] }, 'ASU @ WASH | ASU TT o20.5, WASH TT o30.5, o51.5', 'two team totals and the total');
words({ legs: [lg('Over 56.5 · Total'), lg('Over 28.5 · Team Total - DEL'), lg('Over 27.5 · Team Total - M-OH')] }, 'DEL / M-OH | DEL TT o28.5, M-OH TT o27.5, o56.5', 'kept with no team codes: the teams its legs name');
words({ legs: [lg('GA SO -6.5 · 1st Half Spread', ['GA SO', 'MRSH']), lg('Under 24.5 · 1st Half Total', ['GA SO', 'MRSH'])] }, 'GA SO @ MRSH | 1H GA SO -6.5, u24.5 1H', 'a first half');
words({ game: 'DEN @ LAC', legs: [lg('LAC +10.5 · Spread', ['DEN', 'LAC']), lg(undefined, undefined, 'Jamal Murray', 'over 24.5 points')] }, 'DEN @ LAC | Murray 25+ PTS, LAC +10.5', 'a player beside a line: his name on his leg');
words({ legs: [lg('VFB · Moneyline', ['VFB', 'SCF']), lg('Over 4.5 · SCF Team Total Corners', ['VFB', 'SCF'])] }, 'VFB @ SCF | SCF O4.5 corners, VFB ML', 'soccer corners keep their club');
words({ row: { player: 'Arizona State @ Washington', label: 'ASU team total Over 20.5 · Over 51.5' }, legs: [lg('x')] }, 'Arizona State @ Washington | ASU TT o20.5, o51.5', "the board's own words where its row is known");
ok(W({ player: 'Zach Edey', legs: [lg(undefined, undefined, 'Zach Edey', 'over 9.5 points')] }) === null, "... a player's props left as they were");
const deh = read([prow(['Over 28.5 · Team Total - DEL', 'Over 27.5 · Team Total - M-OH'], 4.31, 6)])[0];
ok(deh.legs[1].pick === 'Over 27.5 · Team Total - M-OH', '... a code with a hyphen read whole');
const RP = require('../betExport.js').readPikkit([{ _id: 'a'.repeat(24), amount: 1, odds: 4, status: 'PLACED', profit: null, picks: ['Over 56.5 · Total', 'Over 27.5 · Team Total - M-OH'].map(n => ({ pick_name: n, pick_context: [{ type: 'string', value: 'DEL' }, { type: 'string', value: 'M-OH' }, { type: 'string', value: 'FINAL' }], linking_context: { event: 'e' } })) }], {}).bets[0];
ok(JSON.stringify(RP.legs[0].codes) === '["DEL","M-OH"]', '... Pikkit\'s codes DEL and M-OH kept, the clock\'s word not one (' + JSON.stringify(RP.legs[0].codes) + ')');

// ---- 10. an old note whose board row is gone, known by its own legs' words (12-22: let go of its own $300 bet) ----
const nl = (stat, line, text, side) => ({ stat, line, side: side || 'over', text });
const old = { id: 'n:old', via: 'note', book: 'novig', lg: 'cfb', at: BETAT, starts: START, x: 3.73, player: 'UNT @ BUFF', legs: [nl('cover', -9.5, '1H UNT -9.5'), nl('cover', -12.5, 'UNT -12.5')], row: null };
const pkOld = (names, x, n) => Object.assign({ via: 'export' }, read([prow(names, x, n)])[0], { at: BETAT + 200000, starts: START, lg: 'cfb' });
ok(SB(old, pkOld(['UNT -9.5 · 1st Half Spread', 'UNT -12.5 · Spread'], 3.9584, 21)) === true, '10. an old flag with no row: its own legs, 6% off in price, still its bet');
ok(SB(old, pkOld(['UNT -9.5 · 1st Half Spread', 'UNT -13.5 · Spread'], 3.73, 22)) === false, '... another line at the same price is not');
ok(SB(old, pkOld(['BUFF -9.5 · 1st Half Spread', 'BUFF -12.5 · Spread'], 3.95, 23)) === false, '... nor the other team\'s at another price');

// ---- 11. both teams' totals Over with a lower game Over: the board's slip at their sum (12-22, ASU @ WASH o50.5) ----
const tt3 = (a, b, g) => [{ pick: 'Over ' + g + ' · Total' }, { pick: 'Over ' + a + ' · Team Total - ASU' }, { pick: 'Over ' + b + ' · Team Total - WASH' }];
const f11 = F.nvForcedTotal(tt3(20.5, 30.5, 50.5));
ok(!!f11 && f11[0].pick === 'Over 51.5 · Total' && f11[1].pick.includes('20.5'), '11. o20.5 and o30.5 with o50.5: priced as o51.5');
ok(F.nvForcedTotal(tt3(20.5, 30.5, 51.5)) === null && F.nvForcedTotal(tt3(20.5, 30.5, 52.5)) === null, '... o51.5 is itself, and o52.5 is not in with them');
ok(F.nvForcedTotal([{ pick: 'Over 50.5 · Total' }, { pick: 'Under 20.5 · Team Total - ASU' }, { pick: 'Over 30.5 · Team Total - WASH' }]) === null, '... nor with a team total Under');

console.log(fails ? fails + ' GAME BETS CHECK(S) FAILED' : 'GAME BETS CHECKS PASS');
process.exit(fails ? 1 : 0);
