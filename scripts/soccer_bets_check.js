// Pikkit's soccer bets and NHL pairs matched to the boards' slips (Max, 12-11: "Pikkit and app don't match all soccer
// games"; the Alavés v Levante card said "No bets" under a flagged slip Pikkit had at $100, and My bets said "Synced from
// Pikkit, and not priced: no slip on the boards has these legs"). No server, no network: the functions are read out of
// server.js and run on Pikkit's rows as readPikkit reads them (betExport.js) and on the boards' rows as scan.py writes them.
//   1. Alavés: Pikkit's four legs (3-way ML, o1.5, ALA U4.5 corners, LEV O4.5 corners) are the board's slip, in any order
//   2. the same with the corners turned round, or another line, is not
//   3. Toronto FC v Austin FC: "AUX" fits neither name and is read as the other team
//   4. the flagged note takes Pikkit's bet though the price moved past 3% (+871 on the board, +914 at Pikkit)
//   5. Brentford v Fulham with Over 5.5 total corners and BTTS; a note with no legs read is left to the old rule
//   6. NHL pairs: "Laferriere 1+ PTS · Panarin 2+ PTS" is its own slip, not the one with the lines the other way round
// Expected final line: "SOCCER BETS CHECKS PASS"
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const BE = require(path.join(ROOT, 'betExport.js'));
const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const BF = fs.readFileSync(path.join(ROOT, 'betFile.js'), 'utf8');   // (the matching by legs is there since 12-24)
const cut = (a, b, t = src) => { const i = t.indexOf(a), j = t.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return t.slice(i, j); };
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const body = cut('const NV_SOCCER_KINDS', 'const NV_EXPORT_SAME_MS', BF) + cut('const nvFlagCross', '// Of the bets a note may be');
const F = new Function('NV_PY_LEAGUE', 'NV_STAT1', 'nvLastName', 'nvBetSig', 'NV_PK_SYNC', 'NV_EXPORT_SAME_MS',
  body + '\nreturn { nvSoccerLeg, nvSoccerSame, nvSoccerTeams, nvAbbrFit, nvPairSig, nvIsSoccer, nvSameBet };')(
  l => ({ soccer: 'soccer', pxsoccer: 'soccer', kalshisoccer: 'soccer', nhl: 'nhl' }[l] || l), { points: 'pts', assists: 'ast' },
  n => String(n || '').toLowerCase().split(/[^a-z]+/).filter(Boolean).pop() || '', () => '', new Set(['novig', 'prophetx']), 3 * 3600 * 1000);

// ---- Pikkit's rows, as its /user/bets answers (the screenshot of 12-11) ----
const SOC = 'lg-laliga', START = Date.parse('2026-12-12T12:00:00Z');
const hex24 = (t, n) => Math.floor(t / 1000).toString(16).padStart(8, '0') + String(n).padStart(16, '0').slice(-16);
const pick = (name, a, h) => ({ pick_name: name, pick_context: [{ type: 'string', value: a }, { type: 'string', value: h }, { type: 'time', value: new Date(START).toISOString() }], linking_context: { league: SOC, event: 'ev-' + a + h } });
const BETAT = START - 22 * 3600000;
const row = (picks, odds, n) => ({ _id: hex24(BETAT, n), type: 'parlay', institution_id: 'inst-nv', odds, is_sgp: true, status: 'PLACED', amount: 100, profit: null, picks });
const read = rows => BE.readPikkit(rows, { books: { 'inst-nv': 'Novig' }, leagues: { [SOC]: 'La Liga' } }).bets;
const [ala] = read([row(['ALA · Moneyline (3-Way)', 'Over 1.5 · Total', 'Under 4.5 · ALA Team Total Corners', 'Over 4.5 · LEV Team Total Corners'].map(p => pick(p, 'LEV', 'ALA')), 10.1372, 1)]);
ok(ala && ala.lg === 'soccer' && ala.legs.length === 4, 'Pikkit\'s Alavés bet read: soccer, four legs');
ok(ala.legs[2].stat === 'team total corners' && ala.legs[2].who === 'ALA', 'a team\'s corners read as corners, not its goals (' + ala.legs[2].stat + ', ' + ala.legs[2].who + ')');

// ---- the boards' rows (scan.py soccer_leg_text) ----
const L = (stat, side, line, text) => ({ stat, side, line, text });
const boardRow = (legs, player) => ({ player: player || 'Deportivo Alavés v Levante', legs, starts: START });
const ALA = boardRow([L('ml', 'over', 0, 'Deportivo Alavés win'), L('crn', 'under', 4.5, 'Deportivo Alavés U4.5 corners'), L('crn', 'over', 4.5, 'Levante O4.5 corners'), L('tot', 'over', 1.5, 'Over 1.5')]);
ok(F.nvSoccerSame(ala, ALA) === true, '1. Pikkit\'s Alavés bet is the board\'s slip');
ok(F.nvSoccerSame(ala, boardRow(ALA.legs.slice().reverse())) === true, '1. in any order');
const flip = boardRow([L('ml', 'over', 0, 'Deportivo Alavés win'), L('crn', 'under', 4.5, 'Levante U4.5 corners'), L('crn', 'over', 4.5, 'Deportivo Alavés O4.5 corners'), L('tot', 'over', 1.5, 'Over 1.5')]);
ok(F.nvSoccerSame(ala, flip) === false, '2. the corners turned round are another slip');
ok(F.nvSoccerSame(ala, boardRow([ALA.legs[0], ALA.legs[1], ALA.legs[2], L('tot', 'over', 2.5, 'Over 2.5')])) === false, '2. o2.5 for o1.5 is another slip');
ok(F.nvSoccerSame(ala, boardRow(ALA.legs.slice(0, 3))) === false, '2. three of its legs are another slip');
ok(F.nvSoccerSame(ala, boardRow([L('ml', 'over', 0, 'Levante win')].concat(ALA.legs.slice(1)))) === false, '2. the other team to win is another slip');

// ---- 3. Toronto FC v Austin FC: "AUX" in neither name ----
const [tfc] = read([row(['TFC · Moneyline (3-Way)', 'Over 4.5 · AUX Team Total Corners'].map(p => pick(p, 'AUX', 'TFC')), 5.89, 2)]);
const TFC = boardRow([L('ml', 'over', 0, 'Toronto FC win'), L('crn', 'over', 4.5, 'Austin FC O4.5 corners')], 'Toronto FC v Austin FC');
ok(F.nvSoccerSame(tfc, TFC) === true, '3. TFC and AUX put to Toronto FC and Austin FC');
ok(F.nvSoccerSame(tfc, boardRow([L('ml', 'over', 0, 'Toronto FC win'), L('crn', 'over', 4.5, 'Toronto FC O4.5 corners')], 'Toronto FC v Austin FC')) === false, '3. Toronto\'s corners are not Austin\'s');
ok(F.nvAbbrFit('KOL', '1. FC Köln') > 0 && F.nvAbbrFit('RBL', 'RB Leipzig') > 0 && F.nvAbbrFit('MUN', 'Manchester United') > 0, '3. KOL, RBL, MUN fit their names');

// ---- 4. the flagged note (the board's legs, as the ledger keeps a note: nvLedgerSlip) takes Pikkit's bet ----
const note = { id: 'n:1', via: 'note', book: 'novig', board: 'soccer', lg: 'soccer', flag: true, stake: 0, x: 9.71, at: BETAT - 5 * 60000, starts: START,
  player: 'Deportivo Alavés v Levante', legs: ALA.legs.map(x => Object.assign({}, x, { text: x.text })) };
const pk = Object.assign({}, ala, { via: 'export', x: 10.1372, rawX: 10.1372 });
ok(F.nvSameBet(note, pk) === true && F.nvSameBet(pk, note) === true, '4. the flag is Pikkit\'s bet, the price 4.4% apart');
ok(F.nvSameBet(note, Object.assign({}, pk, { starts: START + 7 * 86400000, at: BETAT + 7 * 86400000 })) === false, '4. not a bet on next week\'s game');
const tfcNote = Object.assign({}, note, { player: TFC.player, legs: TFC.legs });
ok(F.nvSameBet(tfcNote, pk) === false, '4. another game\'s note is not taken');

// ---- 5. more markets; a note whose legs aren't soccer's ----
const [bre] = read([row(['BRE · Moneyline (3-Way)', 'Over 5.5 · Total Corners', 'Yes · Both Teams To Score', 'FUL -1.5 · Spread'].map(p => pick(p, 'FUL', 'BRE')), 7.72, 3)]);
const BRE = boardRow([L('ml', 'over', 0, 'Brentford win'), L('ctot', 'over', 5.5, 'O5.5 total corners'), L('btts', 'over', 0, 'Both teams score'), L('spr', 'over', 1.5, 'Fulham -1.5')], 'Brentford v Fulham');
ok(F.nvSoccerSame(bre, BRE) === true, '5. total corners, both teams to score and a spread read');
ok(F.nvSoccerSame(bre, boardRow(BRE.legs.slice(0, 2).concat([L('btts', 'under', 0, 'Both teams score: No'), BRE.legs[3]]), 'Brentford v Fulham')) === false, '5. BTTS No is not Yes');
ok(F.nvSoccerSame({ legs: [{ stat: '', text: 'something else' }] }, BRE) === null, '5. legs that can\'t be read: left to the old rule (null)');

// ---- 6. NHL pairs ----
const NHL = 'lg-nhl';
const nhl = BE.readPikkit([{ _id: hex24(BETAT, 6), type: 'parlay', institution_id: 'inst-nv', odds: 3.48, is_sgp: true, status: 'PLACED', amount: 22, profit: null,
  picks: ['Over 0.5 · Alex Laferriere Points', 'Over 1.5 · Artemi Panarin Points'].map(p => ({ pick_name: p, pick_context: [{ type: 'string', value: 'LA' }, { type: 'string', value: 'NYR' }], linking_context: { league: NHL, event: 'e' } })) }],
  { books: { 'inst-nv': 'Novig' }, leagues: { [NHL]: 'NHL' } }).bets[0];
ok(nhl && nhl.lg === 'nhl' && nhl.player === 'Alex Laferriere + Artemi Panarin', '6. Pikkit\'s NHL pair read (' + (nhl && nhl.player) + ')');
const mates = (a, b) => ({ player: 'Alex Laferriere + Artemi Panarin', legs: [L('pts', 'over', a, ''), L('pts', 'over', b, '')] });
ok(F.nvPairSig(nhl) && F.nvPairSig(nhl) === F.nvPairSig(mates(0.5, 1.5)), '6. the pair is the board\'s teammates slip');
ok(F.nvPairSig(nhl) !== F.nvPairSig(mates(1.5, 0.5)), '6. not the one with the lines the other way round');
ok(F.nvPairSig({ player: 'Artemi Panarin + Alex Laferriere', legs: [L('pts', 'over', 1.5, ''), L('pts', 'over', 0.5, '')] }) === F.nvPairSig(nhl), '6. the players named the other way round, each with his own line: the same');

console.log(fails ? fails + ' FAILED' : 'SOCCER BETS CHECKS PASS');
process.exit(fails ? 1 : 0);
