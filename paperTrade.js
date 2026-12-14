'use strict';
// The paper account (Max, 12-4: "add a paper trading account to see if you auto bet poly and Kalshi. I'll let you use
// your judgement on what rules to give it ... every new scan, it'll make a decision"; "Just those 2 books because those
// can be auto bet"). Nothing here buys anything. After each Kalshi or Polymarket pass, the rows that pass priced are
// run through RULES below; a slip that clears them is "bought" at the price the pass quoted (after the fee) and kept
// as a ticket. Tickets are graded off ESPN's box scores (boxScores.js), and a later pass's price for the same slip
// before the game starts is kept as its closing price (CLV).
//
//   create({ file, write, box, stats }) -> { onPass, grade, view, set }
//     onPass({ board, book, sport, rows: [{ row, hidden, gtd, game, sigs, others }] }, now?)
//       hidden: the board itself hides the row (player out, a leg under the board's floor); gtd: a questionable
//       player's note, or null; game: the game's name; sigs: the slip's signatures (the same slip on another board
//       has one of them); others: the other books' last prices for it, { kalshi: { x, at }, polymarket: { x, at } }.
//     grade(now?) -> Promise: settles the tickets whose games are over.
//     view(now?) -> the account for the page.  set({ on?, reset? }).
//     toReprice({ ids?, fresh?, now? }) -> [{ id, board, row }]: the open tickets whose game has not started, to be priced
//       again (fresh: leave out a ticket priced within that many minutes).  mark(id, row | null, why?, now?): a new price.
//
// Each ticket keeps its EV trail (Max, 12-4: "add reprice so I can see if EV is moving with you"): every later price of
// its slip on its own book, from a later pass or a reprice, as { at, x, ev, fx, src }, or { at, why } when no price came.
// The last price before the start is also the ticket's close (CLV).
//
// db (scanDb.js; Max, 12-4: "save this data so we can track it"): { paperTicket(k, run), paperMark(id, m), paperPass(rec, run) }
// is told of every new or changed ticket, every price on a trail, and every decision. run is when the account was
// started (S.since): a Reset starts a new run, and the database keeps the old ones. restore({ run, tickets, passes })
// puts the latest run back where the file is gone.
//
// The rules are one object so the page can show them as they are.
const RULES = {
  bank0: 50000,          // the account starts at $50,000 (Max, 12-4: "Change bankroll to $50k and let's use $100 units"; was $25,000)
  unit: 100,             // stakes: quarter Kelly in $100 units (was $250, the boards' unit), as a board's wager is in its units
  minStake: 5,
  freshMin: 15,          // the quote is at most this many minutes old when the decision is made
  startMinMin: 10,       // the game starts at least this many minutes from now...
  startMaxH: 36,         // ...and at most this many hours
  // A slip with a player's leg at most this many hours out (12-14; Max: "review the paper trader, update any rules you
  // think to make it better"). On the first 494 tickets, our own fair value had moved against a player prop taken over
  // 12 h out until it kept 58% of its edge by the start (76-89% nearer the game): the night before, a prop's fair value
  // has not yet heard the morning's injury and lineup news. A game line's fair value held (89%), so it keeps 36 h.
  propMaxH: 12,
  minX: 1.5, maxX: 12,   // the payout (after the fee) is in this window
  evBase: 0.05,          // the edge a two-leg slip needs
  evPerLeg: 0.02,        // more for each leg past two
  evLongX: 6, evLong: 0.03,   // more for a payout over 6x
  evMax: 0.35,           // over this, the likelier story is a wrong fair value (a stale leg, news), not the edge
  // Stake on the edge the close confirms (12-14). On the first 494 tickets the edge left at the start, by our own fair
  // value then, was about 4% + 0.36 x the edge taken: +5% held about +6%, +10% about +8%, +20% about +11%. A bigger
  // edge is partly a fair value not yet caught up. So the edge past a slip's own floor counts at this share in its
  // Kelly stake (the floor itself still reads the whole edge). The tickets' ROI barely moves; the money at risk for it
  // falls about a fifth, and quarter Kelly is no longer sized on edge that is not there.
  edgeKeep: 0.5,
  betterMin: 30,         // the other book paid more for the same slip within this many minutes: taken there, not here
  perPlayer: 2,          // open tickets on one player in one game
  // A game and a sport's day (Max, 12-7: "Update rules however you think", after the review of 12-6's NFL Sunday: 71
  // tickets on one slate, 13 on CIN @ CLE, most of them on the passing game, 12 won where 20.8 were expected). Slips on
  // one game win and lose together, and quarter Kelly sizes each as if alone; the edges were real (the books' price came
  // in 8% to ours by the start), so the fix is in how much rides on one game and one slate, not in the edge.
  perGame: 3,            // open tickets on one game, both books, every board
  perGameRisk: 300,      // dollars open on one game; a stake past it is cut to what is left
  slateShare: 0.06,      // of the bankroll, open on one sport's day (the start's day in New York); cut the same way
  // Sports the account does not take: none. NHL and college football were off for an hour on 12-7 on thin numbers
  // (NHL's +EV slips 4 won of 9.2 on paper, 10 of 18.1 on Novig, but 7 of 7.2 on Kalshi); back on (Max, 12-7: "why
  // not? that seems important"): paper costs nothing, and its point is to measure every sport, these two included.
  offSports: [],
  openShare: 0.25,       // at most this share of the bankroll at risk at once
  voidAfterDays: 4,      // a ticket the box scores can't settle in this many days is void
};
// Why a slip is passed over, as the page lists the counts.
const WHY = {
  wide: 'the wide board',
  sport: `a sport the account does not take (${RULES.offSports.join(', ').toUpperCase()})`,
  stale: `quote over ${RULES.freshMin} min old`,
  hidden: 'hidden on the board (player out, or a leg under the floor)',
  gtd: 'a player is questionable',
  rough: 'a leg priced off a wide book or a shifted line',
  started: `starts in under ${RULES.startMinMin} min`,
  far: `starts over ${RULES.startMaxH} h away`,
  farprop: `a player's slip starting over ${RULES.propMaxH} h away`,
  payout: `pays outside ${RULES.minX}x–${RULES.maxX}x`,
  edge: 'edge under its floor',
  toogood: `edge over ${RULES.evMax * 100}%`,
  better: 'the other book pays more',
  ungradable: 'not a slip the box scores settle',
  held: 'already a ticket on this slip',
  player: 'player limit',
  leg: 'same stat and side already held on this player or game',
  game: `game limit (${RULES.perGame} tickets, $${RULES.perGameRisk} open)`,
  slate: `a sport's day over ${RULES.slateShare * 100}% of the bankroll`,
  open: 'open-risk limit',
  pass: 'a pass limit (none since 12-4)',   // (kept so an older decision's count still reads)
  stake: 'stake under $5',
};
const BOOKS = ['kalshi', 'polymarket'];
const r2 = v => Math.round(v * 100) / 100;
// a game's start as its sport's day, in New York (a 7 pm ET Sunday game is Sunday's, though it is Monday in UTC)
const etDay = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms || 0));

function create(opt) {
  const box = opt.box, write = opt.write || (() => {}), log = opt.log || (() => {}), db = opt.db || {};
  const tell = (f, ...a) => { try { if (typeof db[f] === 'function') db[f](...a); } catch (e) { log('[paper] not sent to the database: ' + e.message); } };
  // a leg's stat as the box scores know it: the boards' long names, and the game lines' own words
  const STAT = Object.assign({}, opt.stats || {}, { over: 'tot', h1over: 'h1tot', total: 'tot', win: 'ml', h1win: 'h1ml', fg3m: 'tpm', spread: 'cover' });
  let S = { on: true, since: Date.now(), tickets: [], passes: [] }, hadFile = false;
  if (opt.file) {
    try { S = Object.assign(S, JSON.parse(require('fs').readFileSync(opt.file, 'utf8'))); hadFile = true; } catch (_) { /* a new account */ }
  }
  // Once: the tickets voided as "a leg not found" before box.findTeam knew the books' own team codes ("SAS" for
  // ESPN's "SA") are graded again. A real push comes back void.
  if (!S.regradedCodes) {
    for (const k of S.tickets) if (k.res === 'void' && k.note === 'a push, or a leg not found') Object.assign(k, { res: null, pnl: 0, settledAt: undefined, got: undefined, note: undefined });
    S.regradedCodes = true;
  }
  // Once more (12-7): a stack's QB leg ("Rattler 22+ completions" on the receiver's row) was read off the receiver, so
  // those tickets could only lose or be void. The void ones are graded again with boxScores.js's fix.
  if (!S.regradedStacks) {
    for (const k of S.tickets) if (k.res === 'void' && k.note === 'a push, or a leg not found') Object.assign(k, { res: null, pnl: 0, settledAt: undefined, got: undefined, note: undefined });
    S.regradedStacks = true;
  }
  let dirty = false;
  const save = () => { if (dirty || !opt.file) return; dirty = true; setImmediate(() => { dirty = false; write(opt.file, JSON.stringify(S)); }); };

  const sideOf = L => (L.side === 'under' || L.yes === false || L.sell ? 'under' : 'over');
  const legsOf = row => (row.legs || []).map(L => ({ stat: STAT[L.stat] || L.stat, line: Number.isFinite(Number(L.line)) ? Number(L.line) : null,
    side: sideOf(L), who: typeof L.who === 'string' ? L.who : undefined, text: L.text ? String(L.text).slice(0, 80) : undefined }));
  const names = row => String(row.player || '').split(' + ').map(s => s.trim()).filter(s => s && !s.includes(' @ '));
  // the legs a ticket holds on each player: "player|stat|side" (a two-player slip's leg is its own player's when the leg names him)
  // A game line has no player (Max, 12-5: four Kalshi "SAS @ DAL" tickets, 1H total Over 114.5/116.5 with SAS team
  // total Over 115.5/117.5, "4-5 bets on the same bet practically"): its leg is the team's ("SAS|tt|over"), or the
  // game's for a total ("@game|h1tot|over"), so the same stat and side on one game is held once, as on a player.
  const legOwners = (row, legs) => { const ns = names(row); return legs.map(L => {
    if (box.GAME.has(box.canon(L.stat)) && !L.who) { const t = box.legTeam(L).team; return `${t ? box.nm(t) : '@game'}|${box.canon(L.stat)}|${L.side}`; }
    const who = L.who || (ns.length === 1 ? ns[0] : null); return who ? `${box.nm(who)}|${L.stat}|${L.side}` : null; }).filter(Boolean); };
  // an open ticket's owners as the rule reads them now (a ticket taken before 12-5 held none for its game lines)
  const ownersOf = k => legOwners({ player: k.player }, k.legs || []);
  const bank = () => RULES.bank0 + S.tickets.reduce((t, k) => t + (k.res ? k.pnl : 0), 0);
  const open = () => S.tickets.filter(k => !k.res);
  // the edge a slip needs: more for each leg past two, and for a long payout
  const need = (n, x) => RULES.evBase + RULES.evPerLeg * Math.max(0, n - 2) + (x > RULES.evLongX ? RULES.evLong : 0);

  // Is this row a candidate at all? null, or the reason it is not.
  function rowWhy(c, now, wide) {
    const row = c.row;
    if (wide) return 'wide';
    if (RULES.offSports.includes(c.sport)) return 'sport';
    if (!(row.at > 0) || now - row.at * 1000 > RULES.freshMin * 60000) return 'stale';
    if (c.hidden) return 'hidden';
    if (c.gtd) return 'gtd';
    if (row.rough || row.model) return 'rough';
    const t = (row.starts || 0) - now;
    if (t < RULES.startMinMin * 60000) return 'started';
    if (t > RULES.startMaxH * 3600000) return 'far';
    if (t > RULES.propMaxH * 3600000 && legsOf(row).some(L => !(box.GAME.has(box.canon(L.stat)) && !L.who))) return 'farprop';
    const x = row.slip_x;
    if (!(x >= RULES.minX && x <= RULES.maxX)) return 'payout';
    const n = (row.legs || []).length, ev = row.ev;
    if (!(ev >= need(n, x) - 1e-9)) return 'edge';
    if (ev > RULES.evMax) return 'toogood';
    for (const b of BOOKS) {
      const o = c.others && c.others[b];
      if (o && o.x > x * 1.005 && now - o.at < RULES.betterMin * 60000) return 'better';
    }
    if (!box.SPORT[c.sport] || !box.gradable(legsOf(row))) return 'ungradable';
    return null;
  }

  function onPass(P, now) {
    now = now || Date.now();
    const rows = (P.rows || []).filter(c => c && c.row && Array.isArray(c.row.legs));
    // CLV: an open ticket's slip priced again on its own book before the start (the last such price is its close)
    for (const k of open()) {
      if (k.book !== P.book || k.starts <= now) continue;
      const c = rows.find(c => c.row.key === k.key || (c.sigs || []).some(s => k.sigs.includes(s)));
      if (c && c.row.slip_x > 1) addMark(k, { at: Math.round(c.row.at * 1000), x: Math.round(c.row.slip_x * 1000) / 1000, ev: c.row.ev, fx: c.row.fair_x || null, src: 'pass' });
    }
    const rec = { at: now, board: P.board, book: P.book, sport: P.sport, priced: rows.length, took: [], why: {}, near: [] };
    if (!S.on) { rec.off = true; return keep(rec); }
    const skip = (c, w) => { rec.why[w] = (rec.why[w] || 0) + 1; if (!['wide', 'held'].includes(w)) rec.near.push({ player: c.row.player, label: c.row.label, ev: c.row.ev, x: c.row.slip_x, why: WHY[w] }); };
    const cands = [];
    for (const c of rows) {
      const w = rowWhy(Object.assign({ sport: P.sport }, c), now, P.wide);
      if (w) skip(c, w); else cands.push(c);
    }
    // No cap on a pass's tickets (Max, 12-4: "Is there a reason to only take x bets from a scan? Could be leaving good
    // bets as taking more bad ones"): a cap ranks by when a slip shows up, not by how good it is. The player, game and
    // open-risk limits hold the risk; within a pass the best go first, so a limit reached passes the worst.
    // best first: furthest above its own floor, then the larger edge
    cands.sort((a, b) => (b.row.ev - need(b.row.legs.length, b.row.slip_x)) - (a.row.ev - need(a.row.legs.length, a.row.slip_x)) || b.row.ev - a.row.ev);
    const B = bank();
    for (const c of cands) {
      const row = c.row, legs = legsOf(row), game = String(c.game || row.event || row.starts), mine = open();
      const sigs = (c.sigs || []).slice(0, 4);
      if (S.tickets.some(k => (k.book === P.book && k.key === row.key && k.board === P.board) || (sigs.length && k.sigs.some(s => sigs.includes(s))))) { skip(c, 'held'); continue; }
      const ns = names(row).map(box.nm);
      if (ns.some(n => mine.filter(k => k.game === game && k.names.includes(n)).length >= RULES.perPlayer)) { skip(c, 'player'); continue; }
      const owners = legOwners(row, legs);
      if (owners.some(o => mine.some(k => k.game === game && ownersOf(k).includes(o)))) { skip(c, 'leg'); continue; }
      // quarter Kelly in RULES.unit units (the boards' QK, in this account's units), with no cap on a ticket (Max, 12-4:
      // "Don't do at most $100 ticket")
      // (12-14: on the edge past the slip's own floor counted at RULES.edgeKeep; p stays the fair chance, kept on the ticket)
      const p = row.fair_x > 1 ? 1 / row.fair_x : row.j, x = row.slip_x, fl = need(legs.length, x);
      const evK = Math.min(p * x - 1, fl + RULES.edgeKeep * (p * x - 1 - fl));
      const kelly = Math.max(0, evK / (x - 1)) * 0.25 * 100 * RULES.unit;
      let stake = Math.round(kelly);
      if (stake < RULES.minStake) { skip(c, 'stake'); continue; }
      // A game, then a sport's day (12-7): a stake past either is cut to what is left, and passed if under $5. The game
      // limit was off from 12-4 to 12-7 (Max, 12-4: "Same with limiting a game"); 12-6's NFL slate is why it is back.
      const inGame = mine.filter(k => k.game === game);
      if (inGame.length >= RULES.perGame) { skip(c, 'game'); continue; }
      const gameLeft = RULES.perGameRisk - inGame.reduce((t, k) => t + k.stake, 0);
      if (gameLeft < RULES.minStake) { skip(c, 'game'); continue; }
      const day = etDay(row.starts), slateLeft = RULES.slateShare * B - mine.filter(k => k.sport === P.sport && etDay(k.starts) === day).reduce((t, k) => t + k.stake, 0);
      if (slateLeft < RULES.minStake) { skip(c, 'slate'); continue; }
      stake = Math.round(Math.min(stake, gameLeft, slateLeft));
      if (mine.reduce((t, k) => t + k.stake, 0) + stake > RULES.openShare * B) { skip(c, 'open'); continue; }
      const k = { id: `${P.book}:${now}:${S.tickets.length}`, at: now, book: P.book, board: P.board, sport: P.sport, key: row.key, sigs, player: row.player, label: row.label,
        legs, game, gameName: c.game || null, starts: row.starts, names: ns, owners, x: Math.round(x * 1000) / 1000, p, ev: row.ev, need: need(legs.length, x), stake,
        quotedAt: Math.round(row.at * 1000), combo: row.combo || null, url: row.url || null, res: null, pnl: 0, marks: [], row: copyRow(row) };
      S.tickets.push(k);
      tell('paperTicket', k, S.since);
      rec.took.push({ id: k.id, player: k.player, label: k.label, ev: k.ev, x: k.x, stake });
    }
    rec.near = rec.near.sort((a, b) => b.ev - a.ev).slice(0, 5);
    if (rec.took.length) log(`[paper] ${P.board}: ${rec.took.length} ticket(s), $${rec.took.reduce((t, k) => t + k.stake, 0)}`);
    return keep(rec);
  }
  function keep(rec) {
    S.passes.push(rec);
    tell('paperPass', rec, S.since);
    if (S.passes.length > 60) S.passes = S.passes.slice(-60);
    if (S.tickets.length > 5000) S.tickets = S.tickets.slice(-5000);
    save();
    return rec;
  }

  // The box scores: a ticket whose game ended (3 hours after its start) is won, lost, or void (a player who didn't
  // play, a push, a leg not found), and void after RULES.voidAfterDays when the box scores never settle it.
  let grading = false;
  async function grade(now) {
    if (grading) return;
    grading = true;
    now = now || Date.now();
    try {
      for (const k of S.tickets.filter(k => !k.res && k.starts + 3 * 3600000 < now)) {
        let g;
        try { g = await box.got(k.sport, { player: k.player, label: k.label, legs: k.legs, starts: k.starts }); } catch (e) { log('[paper] box scores not read: ' + e.message); break; }
        const late = now - k.starts > RULES.voidAfterDays * 86400000;
        if (g.wait && !late) continue;
        const res = g.wait ? 'void' : g.dnp ? 'void' : box.resOf(g.got) || 'void';
        Object.assign(k, { res, pnl: res === 'won' ? r2(k.stake * (k.x - 1)) : res === 'lost' ? -k.stake : 0, settledAt: now, got: g.got || null,
          note: g.wait ? 'the box scores never settled it' : g.dnp ? 'a player did not play' : res === 'void' ? 'a push, or a leg not found' : undefined });
        tell('paperTicket', k, S.since);
        save();
      }
    } finally { grading = false; }
  }

  function sum(list) {
    const s = { n: list.length, staked: 0, open: 0, risk: 0, w: 0, l: 0, v: 0, pnl: 0, settled: 0, exp: 0, expClose: 0, clvN: 0, clv: 0, clvBeat: 0 };
    for (const k of list) {
      if (!k.res) { s.open++; s.risk += k.stake; } else { s[k.res[0]]++; if (k.res !== 'void') { s.settled += k.stake; s.pnl += k.pnl; s.exp += k.stake * k.ev; const c = closeEv(k); s.expClose += k.stake * (c == null ? k.ev : c); } }
      s.staked += k.stake;
      if (k.last && k.last.x > 1) { s.clvN++; s.clv += k.x / k.last.x - 1; if (k.x > k.last.x) s.clvBeat++; }
    }
    s.roi = s.settled ? s.pnl / s.settled : null;
    s.clv = s.clvN ? s.clv / s.clvN : null;
    s.expRoi = s.settled ? s.exp / s.settled : null; s.closeRoi = s.settled ? s.expClose / s.settled : null;
    s.pnl = r2(s.pnl); s.exp = r2(s.exp); s.expClose = r2(s.expClose);
    return s;
  }
  // Expected at the close (12-14): the ticket's own price against our fair value at the last price on its trail before
  // the start, x / fair x - 1. The EV taken reads about 3 points high (a fair value still catching up); this is the
  // honest expectation to hold the ROI against. null with no fair value on the trail.
  function closeEv(k) {
    const m = (k.marks || []).filter(m => m.fx > 1 && m.at < k.starts).pop();
    return m ? k.x / m.fx - 1 : null;
  }
  // the row a ticket was taken off, kept to price it again once the board has moved on (without the other books' prices)
  function copyRow(row) {
    try { const t = JSON.stringify(Object.assign({}, row, { books: undefined, via: undefined })); return t.length < 20000 ? JSON.parse(t) : null; } catch (_) { return null; }
  }
  function addMark(k, m) {
    k.marks = (k.marks || []).concat(m).slice(-40);
    if (m.x > 1 && m.at < k.starts) k.last = { x: m.x, ev: m.ev, at: m.at };
    tell('paperMark', k.id, m);
    tell('paperTicket', k, S.since);
  }
  function toReprice(o) {
    o = o || {};
    const now = o.now || Date.now();
    return open().filter(k => k.starts > now + 2 * 60000 && (!o.ids || o.ids.includes(k.id)) &&
        !(o.fresh && (k.marks || []).length && now - k.marks[k.marks.length - 1].at < o.fresh * 60000))
      .map(k => ({ id: k.id, board: k.board, key: k.key, row: k.row || null }));
  }
  function mark(id, r, why, now) {
    const k = S.tickets.find(t => t.id === id);
    if (!k) return null;
    now = now || Date.now();
    addMark(k, r && r.slip_x > 1 ? { at: Math.round((r.at || now / 1000) * 1000), x: Math.round(r.slip_x * 1000) / 1000, ev: r.ev, fx: r.fair_x || null, src: 'reprice' }
      : { at: now, why: String(why || 'no price').slice(0, 160), src: 'reprice' });
    if (r && r.slip_x > 1) k.row = copyRow(r);   // the next reprice starts from these legs
    save();
    return k;
  }
  function view(now) {
    now = now || Date.now();
    const by = (f) => { const m = {}; for (const k of S.tickets) (m[f(k)] = m[f(k)] || []).push(k); return Object.fromEntries(Object.entries(m).map(([a, l]) => [a, sum(l)])); };
    return { now, on: S.on, since: S.since, bank0: RULES.bank0, bank: r2(bank()), all: sum(S.tickets), byBook: by(k => k.book), bySport: by(k => k.sport),
      tickets: S.tickets.slice(-300).reverse().map(k => Object.assign({}, k, { sigs: undefined, owners: undefined, names: undefined, row: undefined, canReprice: !k.res && k.starts > now + 2 * 60000 })),
      passes: S.passes.slice(-40).reverse(), rules: RULES, need: { two: need(2, 3), three: need(3, 3), long: need(2, 7) } };
  }
  function set(b) {
    if (typeof b.on === 'boolean') S.on = b.on;
    if (b.reset) S = { on: S.on, since: Date.now(), tickets: [], passes: [] };
    save();
  }
  // The latest run read back from the database, where the file was lost (a redeploy with no volume). Only where there was
  // no file at all: an account just reset has a file, and its old run stays in the database only.
  function restore(d) {
    if (hadFile || !d || !Array.isArray(d.tickets) || !d.tickets.length || S.tickets.length) return false;
    S.since = d.run || S.since; S.tickets = d.tickets; S.passes = Array.isArray(d.passes) ? d.passes : [];
    save();
    return true;
  }
  return { onPass, grade, view, set, toReprice, mark, restore, all: () => S.tickets, hadFile: () => hadFile, RULES };
}
module.exports = { create, RULES, WHY };
