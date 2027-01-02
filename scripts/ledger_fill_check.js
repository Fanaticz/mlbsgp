// A bet with no fair value kept, given one off the scans' readings (server.js nvLedgerFill; Max, 12-15, seven open bets
// on My bets with "no fair value kept when bet": "Can you guess when I placed them? Match with closest bet on database",
// "Combo of bet time and odds"). No server, no database, no network: nvLedgerFill is read out of server.js and run on a
// made-up ledger and made-up readings.
//   1. a Pikkit bet of an NHL game's lines (CAR · Moneyline · Under 1.5 · Team Total - NJ) finds the slip by its row
//   2. with no reading in the six hours before the bet, the reading nearest it in time and price together is taken,
//      and marked a guess (p0guess); a reading at the bet's price an hour off beats one at another price ten minutes off
//   3. a reading inside the six hours before the bet is still taken as before, not a guess
//   4. a bet already given up on (fill 2, or 15 tries) is looked up once more (fillv 3; 5 since 12-20: the mended game-line match, then the legs' fair values)
//   7. a bet with its board's row, found by the row's key: each leg's fair value too, and one filled before without them
//      again; a lower game Over beside both team totals on the board's higher one, and what My bets shows of it
//   8. a settled bet with a fair value and none on its legs: given them back off the very reading it came from
//   5. a slip matched with its teams left out (Pikkit's wrong team) is taken only at the bet's price
// Expected final line: "LEDGER FILL CHECKS PASS"
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const BE = require(path.join(ROOT, 'betExport.js'));
const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found in server.js: ' + a); return src.slice(i, j); };
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const body = cut('const NV_GAME_LG', 'function nvGameSame(') + cut('function nvLegsKept(', 'if (NV_LEDGER_FILE) {') + cut('function nvDummyOn(', '// Undo nvExportOnto') + cut('function nvForcedTotal(', 'function nvExportRowOf(') + cut('function nvExportWas(', '// Each leg\'s fair chance when the bet was made');
const DB = { on: true, sigs: [], slips: [], reads: [] };
const LB = { ledger: {} };
const SCAN_DB = {
  get on() { return DB.on; },
  readings: async sigs => DB.reads.filter(o => o.sig && sigs.includes(o.sig)),
  depthAt: async keys => Object.fromEntries(keys.filter(k => DB.depth && DB.depth[k]).map(k => [k, DB.depth[k]])),
  readingsOf: async ids => DB.reads.filter(o => ids.includes(o.slip)),
  slipsOn: async (days, lgs) => DB.slips.filter(s => days.includes(s.day) && lgs.includes(s.lg)),
};
const BOX = { canon: s => s, nm: n => String(n || '').toLowerCase() };
const etDay = t => new Date(t - 5 * 3600000).toISOString().slice(0, 10);
const F = new Function('SCAN_DB', 'nvLb', 'nvBetSig', 'nvBookOf', 'nvEtDay', 'nvNflSig', 'nvLedgerSave', 'BOX', 'require', 'LEG_FAIR', 'nvPriceAsk',
  cut('const NV_PIECE_MS', "app.get('/api/nba/novig-scan'") + body + '\nreturn { nvLedgerFill, nvGameSlipSame, nvDummyOn, nvExportWas, nvLegsKept, nvLedgerLegs };')(
  SCAN_DB, () => LB, () => '', l => (/^kalshi/.test(l) ? 'kalshi' : 'novig'), etDay, () => '', () => {}, BOX, p => require(path.join(ROOT, p)), require(path.join(ROOT, 'legFair.js')), b => b.ask);

const NOW = Date.now(), START = NOW + 2 * 3600000, BETAT = NOW - 30 * 60000, H = 3600000;
const hex24 = (t, n) => Math.floor(t / 1000).toString(16).padStart(8, '0') + String(n).padStart(16, '0').slice(-16);
const nrow = (n, names, odds) => ({ _id: hex24(BETAT, n), type: 'parlay', institution_id: 'inst-nv', odds, is_sgp: true, status: 'PLACED', amount: 200, profit: null,
  picks: names.map(x => ({ pick_name: x, pick_context: [{ type: 'string', value: 'CAR' }, { type: 'string', value: 'NJ' }, { type: 'time', value: new Date(START).toISOString() }], linking_context: { league: 'lg-nhl', event: 'e' } })) });
const bet = (n, names, odds, extra) => {
  const e = BE.readPikkit([nrow(n, names, odds)], { books: { 'inst-nv': 'Novig' }, leagues: { 'lg-nhl': 'NHL' } }).bets[0];
  return Object.assign({ id: 'px:' + e.xid, book: 'novig', via: 'export', board: '', p0: null, key: '', row: null }, e, extra || {});
};
const NL = (stat, team, line, side, text) => ({ stat, team, line, side, text });
const slip = (id, legs) => ({ id, sig: 'novig:nhl:' + id, day: etDay(START), lg: 'nhl', player: 'CAR @ NJ', label: '', legs, row: { player: 'CAR @ NJ', legs } });
const CARNJ = [NL('win', 'CAR', null, 'under', 'CAR ML'), NL('tt', 'NJ', 1.5, 'under', 'NJ team total Under 1.5')];

(async () => {
  // ---- 1, 2: no reading in the six hours before the bet; readings after it, one at its price an hour off ----
  DB.slips = [slip(1, CARNJ), slip(2, [NL('win', 'NJ', null, 'over', 'NJ ML'), NL('tt', 'NJ', 1.5, 'under', 'NJ team total Under 1.5')])];
  DB.reads = [
    { slip: 1, at: BETAT + 10 * 60000, board: 'nhl', book: 'novig', p: 0.21, x: 3.6 },   // ten minutes after, another price
    { slip: 1, at: BETAT + 60 * 60000, board: 'nhl', book: 'novig', p: 0.24, x: 4.3 },   // an hour after, at the bet's price
    { slip: 2, at: BETAT + 5 * 60000, board: 'nhl', book: 'novig', p: 0.5, x: 4.3 },     // NJ ML's slip: not the bet's
  ];
  const a = bet(1, ['CAR · Moneyline', 'Under 1.5 · Team Total - NJ'], 4.3, { at: BETAT - 7 * H });
  LB.ledger = { [a.id]: a };
  await F.nvLedgerFill();
  ok(a.p0 === 0.24 && a.p0guess === true && a.p0at === BETAT + 60 * 60000, '1, 2. the NHL bet given its slip\'s reading at its price an hour off (p0 ' + a.p0 + '), marked a guess');

  // ---- 3: a reading in the six hours before the bet: taken as before, not a guess ----
  DB.reads.push({ slip: 1, at: BETAT - 2 * H, board: 'nhl', book: 'novig', p: 0.2, x: 3.9 });
  const b = bet(2, ['CAR · Moneyline', 'Under 1.5 · Team Total - NJ'], 4.3);
  LB.ledger = { [b.id]: b };
  await F.nvLedgerFill();
  ok(b.p0 === 0.2 && !b.p0guess, '3. a reading two hours before the bet is its fair value when bet, as before (p0 ' + b.p0 + ')');

  // ---- 4: a bet already given up on ----
  DB.reads = DB.reads.filter(o => o.at > BETAT);
  const c = bet(3, ['CAR · Moneyline', 'Under 1.5 · Team Total - NJ'], 4.3, { at: BETAT - 7 * H, p0tries: 15, p0try: NOW - 60000 });
  LB.ledger = { [c.id]: c };
  await F.nvLedgerFill();
  ok(c.p0 === 0.24 && c.fillv === 5, '4. a bet past its 15 tries is looked up once more');

  // ---- 5: Pikkit's wrong team: the slip only at the bet's price ----
  DB.slips = [slip(5, [NL('over', null, 5.5, 'over', 'Over 5.5'), NL('tt', 'CAR', 2.5, 'over', 'CAR team total Over 2.5')])];
  DB.reads = [{ slip: 5, at: BETAT + 20 * 60000, board: 'nhl', book: 'novig', p: 0.3, x: 3.0 }];
  const d = bet(4, ['Over 5.5 · Total', 'Over 2.5 · Team Total - NJ'], 4.3, { at: BETAT - 7 * H });
  LB.ledger = { [d.id]: d };
  ok(F.nvGameSlipSame(DB.slips[0].row, d.legs) === 'price', '5. o5.5 · CAR TT o2.5 read as NJ\'s: the same slip only at the same price');
  await F.nvLedgerFill();
  ok(!(d.p0 > 0), '... at 3.0x against the bet\'s 4.3x, not taken');
  DB.reads.push({ slip: 5, at: BETAT + 40 * 60000, board: 'nhl', book: 'novig', p: 0.23, x: 4.31 });
  d.p0try = 0;
  await F.nvLedgerFill();
  ok(d.p0 === 0.23, '... at 4.31x, taken');

  // ---- 6: a bet Pikkit first showed after its game began has no start time: its slip's, then its close (12-20) ----
  const GAME = NOW - 2 * H, pslip = (id, legs, day) => Object.assign(slip(id, legs), { day, starts: GAME });
  DB.slips = [pslip(6, CARNJ, etDay(GAME))];
  DB.reads = [
    { slip: 6, at: GAME - 4 * H, board: 'nhl', book: 'novig', p: 0.3, x: 4.3 },
    { slip: 6, at: GAME - 5 * 60000, board: 'nhl', book: 'novig', p: 0.27, x: 3.9 },
    { slip: 6, at: GAME + 10 * 60000, board: 'nhl', book: 'novig', p: 0.6, x: 1.5 },   // after the start: not a close
  ];
  const e = bet(6, ['CAR · Moneyline', 'Under 1.5 · Team Total - NJ'], 4.3, { at: GAME - 4 * H + 60000, starts: null });
  LB.ledger = { [e.id]: e };
  await F.nvLedgerFill();
  ok(e.starts === GAME && e.startsSrc === 'scan', '6. a bet with no start time is given its slip\'s');
  ok(e.closeScan && e.closeScan.p === 0.27 && e.close && e.close.p === 0.27, '... and its close: the last reading before the start (' + (e.closeScan && e.closeScan.p) + ')');
  ok(e.p0 === 0.3, '... and its fair value when bet');
  // (each leg's fair when bet, in the bet's own order: Pikkit lists the moneyline first, the slip its team total second)
  DB.reads[0].legs_p = [0.44, 0.61]; DB.reads[1].legs_p = [0.41, 0.6];
  const e2 = bet(9, ['Under 1.5 · Team Total - NJ', 'CAR · Moneyline'], 4.3, { at: GAME - 4 * H + 60000, starts: null });
  LB.ledger = { [e2.id]: e2 };
  await F.nvLedgerFill();
  ok(e2.legs[0].p === 0.61 && e2.legs[1].p === 0.44 && e2.legs[0].psrc === 'scan', '... and each leg\'s fair when bet, the bet\'s team total first (' + e2.legs.map(L => L.p) + ')');
  ok(e2.closeScan && String(e2.closeScan.legs) === '0.6,0.41', '... and at the close, in the same order');

  // (a slip matched with the teams left out says nothing of which game: no start from it)
  DB.slips = [pslip(7, [NL('over', null, 5.5, 'over', 'Over 5.5'), NL('tt', 'CAR', 2.5, 'over', 'CAR team total Over 2.5')], etDay(GAME))];
  const f = bet(7, ['Over 5.5 · Total', 'Over 2.5 · Team Total - NJ'], 4.3, { at: GAME - 4 * H, starts: null });
  LB.ledger = { [f.id]: f };
  await F.nvLedgerFill();
  ok(!f.starts && f.startTries === 1, '... not from a slip matched with its teams left out; tried once');
  // (nor a game that began before the bet was made)
  DB.slips = [pslip(8, CARNJ, etDay(GAME))];
  const g2 = bet(8, ['CAR · Moneyline', 'Under 1.5 · Team Total - NJ'], 4.3, { at: GAME + 3 * H / 2, starts: null });
  LB.ledger = { [g2.id]: g2 };
  await F.nvLedgerFill();
  ok(!g2.starts, '... nor from a game that began more than an hour before the bet');

  // ---- a dummy leg of another game beside the parlay (Max, 12-22: "Make sure you account for dummy legs") ----
  DB.slips = [slip(1, CARNJ)];
  DB.reads = [{ slip: 1, at: BETAT - 5 * 60000, board: 'kalshinhl', book: 'kalshi', p: 0.25, x: 4.6 }, { slip: 1, at: BETAT - 8 * 60000, board: 'nhl', book: 'novig', p: 0.25, x: 4.2 }];
  const dm = bet(9, ['CAR · Moneyline', 'Under 1.5 · Team Total - NJ'], 5.46);
  F.nvDummyOn(dm, 'HOU · Moneyline', 5.46);
  ok(dm.x === null && dm.xAll === 5.46, 'a dummy leg in the price: no price of the parlay\'s own at first');
  LB.ledger = { [dm.id]: dm };
  await F.nvLedgerFill();
  ok(dm.x === 4.2 && dm.xAll === 5.46 && dm.dummyX === 1.3 && dm.p0 === 0.25, '... then its own book\'s price when bet, 4.20x of 5.46x: +5.0%, not +36.5% (' + [dm.x, dm.xAll, dm.dummyX, dm.p0].join(' | ') + ')');
  F.nvDummyOn(dm, 'HOU · Moneyline', 5.46);
  ok(dm.x === 4.2, '... kept when Pikkit is read again');
  F.nvDummyOn(dm, 'STAN · Moneyline', 7.1);
  ok(dm.x === null, '... and none where the dummy would be 1.69x of it: the board\'s price is not the one he got');

  // ---- 7: a bet with its board's row is found by the row's key (Max, 12-22: "Why doesn't it show why the EV went down") ----
  const L3 = [NL('tt', 'CAR', 2.5, 'over', 'CAR TT o2.5'), NL('tt', 'NJ', 1.5, 'over', 'NJ TT o1.5'), NL('over', null, 4.5, 'over', 'Over 4.5')];
  const row3 = { player: 'CAR @ NJ', key: 'k3', legs: L3 };
  DB.slips = [];
  DB.reads = [{ slip: 30, sig: 'novig:nhl:k3', legs: L3, at: BETAT - 5 * 60000, board: 'nhl', book: 'novig', p: 0.237, x: 4.7, legs_p: [0.46, 0.49, 0.44] }];
  for (const [n, tot, extra] of [[31, '4.5', {}], [32, '3.5', {}], [33, '4.5', { p0: 0.237, p0src: 'scan', fillv: 5, p0tries: 15, p0try: NOW }]]) {
    const w = bet(n, ['Over ' + tot + ' · Total', 'Over 1.5 · Team Total - NJ', 'Over 2.5 · Team Total - CAR'], 4.7, Object.assign({ board: 'nhl', key: 'k3', row: row3 }, extra));
    LB.ledger = { [w.id]: w };
    await F.nvLedgerFill();
    const was = F.nvExportWas(w, row3);
    ok(w.p0 === 0.237 && String(w.legs.map(L => L.p)) === '0.44,0.49,0.46', '7. o' + tot + (extra.p0 ? ', filled before without its legs' : '') + ': each leg\'s fair when bet (' + w.legs.map(L => L.p) + ')');
    ok(was && String([0, 1, 2].map(i => was.of('', i))) === '0.46,0.49,0.44', '... and on My bets in the row\'s order');
  }

  // ---- 8: the settled bets that lost their legs' fair values (Max, 12-22: "Fix the settled bets missing leg fairs too") ----
  const AT = GAME - 3 * H, legs8 = ['Under 1.5 · Team Total - NJ', 'CAR · Moneyline'];
  DB.slips = [pslip(40, CARNJ, etDay(GAME))];
  DB.reads = [{ slip: 40, at: AT - 60000, board: 'nhl', book: 'novig', p: 0.3, x: 4.3, legs_p: [0.4, 0.5] },
    { slip: 40, at: AT, board: 'nhl', book: 'novig', p: 0.3, x: 4.3, legs_p: [0.44, 0.61] }];
  const done8 = (n, o) => bet(n, legs8, 4.3, Object.assign({ at: AT + 60000, starts: GAME, res: 'lost', p0: 0.3, p0at: AT, p0src: 'scan', fill: 2, fillv: 5, close: { p: 0.29 } }, o));
  const run8 = async b => { LB.ledger = { [b.id]: b }; await F.nvLedgerLegs(); return String(b.legs.map(L => L.p)); };
  const h1 = done8(41);
  ok(await run8(h1) === '0.61,0.44' && h1.p0 === 0.3 && h1.close.p === 0.29, '8. a settled bet given its legs\' back, in its own order, off its own reading; its fair value and close as they were');
  const two8 = DB.reads; DB.reads = [];
  ok(!/0\./.test(await run8(done8(42))), '... none where there is no reading'); DB.reads = two8;
  ok(!/0\./.test(await run8(done8(43, { p0: 0.31 }))), '... nor off one of another chance');
  DB.reads = [DB.reads[1]]; DB.reads[0].legs_p = [0.25, 0.61];
  const h4 = done8(44);
  ok(!/0\./.test(await run8(h4)) && h4.legTries === 1, '... nor legs that could not make that chance (a leg at 0.25, the slip 0.30)');
  await F.nvLedgerLegs(); await F.nvLedgerLegs(); await F.nvLedgerLegs();
  ok(h4.legTries === 3, '... and it is tried three times, no more');
  // one player's NBA slip, on two books: before the legs were kept in one order, only the book whose legs are stored
  const NB = [{ stat: 'pts', line: 20.5, side: 'over', text: '', id: 'KXNBAPTS-1' }, { stat: 'ast', line: 7.5, side: 'over', text: '', id: 'KXNBAAST-1' }], OLD = Date.parse('2026-12-20T20:00:00Z');
  const nb = (n, at) => ({ id: 'nb' + n, via: 'export', book: 'novig', board: 'nba', lg: 'nba', key: '', player: 'Trae Young', at, starts: at + 2 * H, res: 'won', p0: 0.3, p0at: at, p0src: 'scan', legs: NB.map(L => ({ stat: L.stat, line: L.line, side: L.side, p: null })) });
  const nbs = (at, book) => { DB.slips = [{ id: 50, sig: 'trae young:pts,ast', day: etDay(at + 2 * H), lg: 'nba', player: 'Trae Young', legs: NB, row: null }]; DB.reads = [{ slip: 50, at, board: 'nba', book, p: 0.3, x: 3.4, legs_p: [0.55, 0.45] }]; };
  nbs(OLD, 'novig');
  ok(await run8(nb(1, OLD)) === '0.55,0.45', '... an old reading of a slip first scanned on another book: taken, the legs as first scanned not saying otherwise');
  DB.slips[0].legs = NB.map((L, i) => Object.assign({}, L, { p: [0.44, 0.56][i] }));
  ok(!/0\./.test(await run8(nb(2, OLD))), '... left alone where they say it is the other way round');
  const NEW = Date.parse('2026-12-22T20:00:00Z');
  nbs(NEW, 'novig');
  ok(await run8(nb(3, NEW)) === '0.55,0.45', '... and any book\'s since the order is kept');
  // no reading of its own with legs: the nearest of its slip that comes to its chance, then the legs as first scanned
  const LFJ = require(path.join(ROOT, 'legFair.js')).joint, nr = (n, o) => Object.assign(nb(n, NEW), { r: 0.2, p0: LFJ(0.2, 0.55, 0.45) }, o);
  nbs(NEW + 40 * 60000, 'novig');
  let w8 = nr(6);
  ok(await run8(w8) === '0.55,0.45' && w8.legs[0].psrc === 'near', '... the nearest reading of its slip, marked near');
  DB.reads[0].legs_p = [0.6, 0.5];
  ok(!/0\./.test(await run8(nr(7))), '... not one that comes to another chance');
  DB.reads = []; DB.slips[0].legs = NB.map((L, i) => Object.assign({}, L, { p: [0.551, 0.45][i] }));
  ok(await run8(nr(8)) === '0.551,0.45', '... then the legs as first scanned');
  // Pikkit's own words for a leg (soccer's corners, a moneyline): by line and side; another game's slip never
  const SL = [{ stat: 'crn', line: 4.5, side: 'under', text: 'a' }, { stat: 'ml', line: null, side: 'over', text: 'b' }, { stat: 'crn', line: 4.5, side: 'over', text: 'c' }];
  const sc = n => ({ id: 'sc' + n, via: 'export', book: 'novig', board: 'soccer', lg: 'soccer', key: 'sk', player: '', at: NEW, starts: NEW + 2 * H, res: 'lost', p0: 0.12, p0at: NEW, p0src: 'scan',
    legs: [{ stat: 'moneyline', line: null, side: 'over', p: null }, { stat: 'team total corners', line: 4.5, side: 'over', p: null }, { stat: 'team total corners', line: 4.5, side: 'under', p: null }] });
  DB.slips = [{ id: 60, sig: 'novig:soccer:sk', day: etDay(NEW + 2 * H), lg: 'soccer', player: 'Toulouse @ Auxerre', legs: SL, row: null }];
  DB.reads = [{ slip: 60, at: NEW, board: 'soccer', book: 'novig', p: 0.12, x: 7, legs_p: [0.46, 0.52, 0.48] }];
  ok(await run8(sc(1)) === '0.52,0.48,0.46', '... a soccer slip\'s legs by line and side');
  DB.slips = [pslip(40, [NL('win', 'SEA', null, 'over', 'SEA ML'), NL('tt', 'COL', 1.5, 'under', 'COL team total Under 1.5')], etDay(GAME))];
  DB.slips[0].player = 'SEA @ COL'; DB.slips[0].row.player = 'SEA @ COL';
  DB.reads = [{ slip: 40, at: AT, board: 'nhl', book: 'novig', p: 0.3, x: 4.3, legs_p: [0.44, 0.61] }];
  ok(!/0\./.test(await run8(done8(46))), '... another game\'s slip of the same lines, at the same time and chance: never');
  // priced off its legs' kept fairs
  const LF = require(path.join(ROOT, 'legFair.js')), seen = (n, r) => Object.assign(nb(n, NEW), { p0src: 'seen', r, p0: LF.joint(0.2, 0.55, 0.4), ask: { legs: [{ player: 'Trae Young', stat: 'pts', line: 20.5, side: 'over' }, { player: 'Jalen Johnson', stat: 'reb', line: 9.5, side: 'under' }] } });
  DB.depth = { [LF.legKey('nba', { stat: 'pts', line: 20.5 }, { player: 'Trae Young' }, 0)]: { p: 0.55 }, [LF.legKey('nba', { stat: 'reb', line: 9.5 }, { player: 'Jalen Johnson' }, 0)]: { p: 0.6 } };
  ok(await run8(seen(4, 0.2)) === '0.55,0.4', '... one priced off its legs\' kept fairs takes them again, an Under\'s its own side');
  ok(!/0\./.test(await run8(seen(5, 0.6))), '... not where they do not come to its chance');
  // a sync's bare legs over the bet's
  const had8 = [{ stat: 'pts', line: 20.5, side: 'over', who: 'A', p: 0.5, psrc: 'scan' }, { stat: 'ast', line: 7.5, side: 'over', p: 0.4 }], bare8 = had8.map(L => ({ stat: L.stat, line: L.line, side: L.side, p: null, text: 'new' }));
  ok(String(F.nvLegsKept(had8, bare8).map(L => L.p + L.text)) === '0.5new,0.4new', '... Pikkit\'s legs again, the fair values kept on them');
  ok(F.nvLegsKept(had8, [bare8[1], bare8[0]]).every(L => L.p === null), '... other legs, or another order: none');

  console.log(fails ? fails + ' LEDGER FILL CHECK(S) FAILED' : 'LEDGER FILL CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
