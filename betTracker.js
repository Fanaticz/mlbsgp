'use strict';
// Today's bets in one list, each with its games' scores, its legs' numbers so far and its chance now (Max, 1-1: "Let's make a Pikkit inside
// the tool instead of our bet history now ... The projecting is the hard part but I think it's doable"). GET /api/nba/tracker sends build()'s
// answer to the Today tab (public/utils/track_today.js). The open bets are My bets' (server.js nvOpenBets), the settled ones the ledger's.
//   liveGames.js    where each leg stands: the game, the clock, the number
//   liveProject.js  each leg's chance from that, and the slip's
//   live_odds.py    a live leg's price on Kalshi, used first where its book is tight (Max, 1-2, "Sure")
// A bet's chance now is shown and added up here alone: no price, stake or fair value anywhere reads it.
const LIVE = require('./liveGames'), PROJ = require('./liveProject'), BOX = require('./boxScores'), { gamesN } = require('./public/utils/betwords');

const sure = p => (p > 0 && p < 1 ? p : null);
// The day a bet counts on: History's rule (public/utils/track_history.js dayAt), the same words.
const dayAt = (b, now) => (b.last || b.starts) > 0 && !b.res ? b.last || b.starts : !b.res ? b.at : (b.last || b.starts) > 0 && (b.last || b.starts) <= now && !(b.last > 0 && b.settled > 0 && b.settled < b.last) ? b.last || b.starts :
  b.settled > 0 && (b.graded === 'kalshi' || b.graded === 'polymarket' || b.src === 'kalshi' || b.via === 'history') ? (b.last > b.settled ? b.settled - 4 * 3600000 : b.settled) : b.at;

// The Kalshi market a leg is, or was priced off beside its own book: { id, yes }, or undefined
const kxOf = L => L.kx || (/^KX/.test(L.id || '') ? { id: L.id, yes: L.yes !== false } : L.ex && L.ex.kalshi && /^KX/.test(L.ex.kalshi.id || '') ? { id: L.ex.kalshi.id, yes: L.ex.kalshi.yes !== false } : undefined);
// A single, a parlay across games, or a parlay of one game (every play off the four books is in since 1-1: "Make it bring in all plays from the 4 PMs")
const kindOf = (b, legs, title) => (legs.length === 1 || (b && b.outside === 'single') ? 'single' : (b && b.outside === 'not one game') || gamesN(legs.map(x => x.L || x)) > 1 || /^\d+-leg parlay$/.test(title || '') ? 'parlay' : 'sgp');
// One open bet of My bets (o: nvOpenBets' out; o.raw: what it was made from) as a tracker bet, its legs as the scores read them.
function fromOpen(o, led, lgOf, klegs) {
  const it = o.raw || {}, row = it.row && Array.isArray(it.row.legs) && it.row.legs.length ? it.row : null, said = o.legs || [], dm = o.dummy || null;
  const own = row ? row.legs : klegs(it) || (it.legsPk && it.legsPk.length ? it.legsPk : (led && led.legs) || []);
  // (a parlay across games may be kept with no legs read out: the ones its account gave)
  const legs = (said.length ? said : own.map(L => ({ text: L.text }))).map((s, i) => {
    const L = !s.other && own[i] ? own[i] : null;   // (s.other: a leg of another game beside the slip, its words alone)
    return { text: !row && L && L.text && (!s.text || /^KX/.test(s.text)) ? L.text : s.text, now: sure(s.p), pre: sure(s.p), L: L ? { text: L.text || s.text, stat: L.stat, side: L.side === 'under' || L.yes === false ? 'under' : 'over', line: L.line, yes: L.yes, id: L.id, tie_loses: L.tie_loses, who: L.who, team: L.team, pick: L.pick, codes: L.codes, kx: kxOf(L), lg: L.lg, ev: L.ev, game: L.game, st: L.st } : null, other: !!s.other };
  });
  const lg = (led && led.lg) || lgOf(o, it);
  return { id: o.id, led, ticker: o.ticker, book: o.book, bookName: o.bookName, lg, board: o.board, title: o.player || o.game || [...new Set(legs.map(x => x.L && x.L.who).filter(Boolean))].join(' + '), label: o.label || o.title || '', game: o.game || '', team: o.team || '', player: o.player || '',
    starts: o.starts || null, ask: (led && led.ask) || '', at: (led && led.at) || null, stake: o.in, pays: o.all > 0 ? o.all : o.pays, dummy: dm, dx: dm && o.all > 0 && o.pays > 0 ? o.pays / o.all : 1,
    // the fair value now: today's, or the close of a game that has begun. One My bets does not count (over twice the fair payout) is not used.
    fair: o.skip || it.no ? null : sure(o.p), p0: sure(o.p0r) || sure(o.p0), row, legs, kind: kindOf(led, legs, o.player), why: o.why || '', no: !!it.no };
}
// One of the ledger's bets (or one kept outside the tool), settled or not
function fromLedger(b, words, legs0) {
  const said = (words && words.said) || null, legs = (legs0 || b.legs || []).map((L, i) => ({ text: said && said[i] ? said[i] : L.text, now: sure(L.p), pre: sure(L.p), L: Object.assign({}, L), got: (b.got || [])[i] || null }));
  const x = b.xAll > 1 ? b.xAll : b.x;
  return { id: b.id, book: b.book, bookName: b.bookName, lg: b.lg, board: b.board, title: (words && words.title) || b.player || '', label: (words && words.label) || b.label || '', game: / @ | v /.test(b.game || '') ? b.game : '', team: b.team || '', player: b.player || '',
    starts: b.starts || null, ask: b.ask || '', at: b.at || null, stake: b.stake, pays: x > 1 ? b.stake * x : null, dummy: b.dummy || null, dx: b.dummy && b.xAll > 1 && b.x > 1 ? b.x / b.xAll : 1,
    fair: sure(b.close && b.close.p) || sure(b.p0), p0: sure(b.p0), row: b.row || null, legs, kind: kindOf(b, legs, words && words.title), why: '',
    led: b, res: b.res, pnl: Number(b.pnl) || 0, settled: b.settled, acct: b.acct, outside: b.outside };
}
// What liveGames.js is asked for a bet: its legs, or, across games, each game's legs alone: [{ lg, slip, at: the bet's leg each is }]
function slipsOf(b) {
  const mine = b.legs.map((x, i) => ({ x, i })).filter(o => o.x.L), by = new Map(), apart = b.kind === 'parlay' || new Set(mine.map(o => o.x.L.ev).filter(Boolean)).size > 1;
  if (!apart) { const E = (mine.find(o => o.x.L.game) || { x: { L: {} } }).x.L; return [{ lg: E.lg || b.lg, at: mine.map(o => o.i), slip: { player: b.player, label: b.label, game: b.game || E.game || '', team: b.team, starts: b.starts || E.starts, legs: mine.map(o => o.x.L) } }]; }
  for (const o of mine) {
    const L = o.x.L, pair = L.game || (Array.isArray(L.codes) && L.codes.length === 2 ? L.codes.join(' @ ') : ''), k = L.ev || pair || L.who || 'leg ' + o.i;
    // (loose: nothing says which day this leg's game is on, only when the bet's first one starts)
    if (!by.has(k)) by.set(k, { lg: L.lg || b.lg, at: [], loose: !L.starts && !L.st && !L.day, slip: { player: L.who || '', label: '', game: pair, team: L.team || '', starts: L.starts || L.st || L.day || b.starts, legs: [] } });
    // (alt: a college leg with no league of its own may be the other sport's. Pikkit's bet has one league, its first leg's: 1-2, basketball and football in one parlay)
    if (!L.lg && !L.ev && /^(cbb|cfb)$/.test(b.lg)) by.get(k).alt = b.lg === 'cbb' ? 'cfb' : 'cbb';
    by.get(k).at.push(o.i); by.get(k).slip.legs.push(L);
  }
  return [...by.values()];
}

// Both of a pair's teams are in this game ("OU @ WISC" is not Kentucky at Oklahoma, the basketball game of that day)
const fits = (g, pair) => { const k = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''), c = String(pair || '').split(' @ ').map(k), is = (s, x) => !!s && !!x && (k(s.abbr) === x || (x.length > 2 && k(s.name).startsWith(x)));
  return !!g && c.length === 2 && ((is(g.away, c[0]) && is(g.home, c[1])) || (is(g.away, c[1]) && is(g.home, c[0]))); };
// A bet scored and given its chance now
// odds(want): Kalshi's live price of a leg as last read, a chance, or null (server.js nvLiveOdds): used in place of the stats' where there is one
// kept: what its final scores said when last read ({ res, pnl, at, got }, server.js nvScoredKeep), shown where they can't be read now (ESPN down after a restart)
async function score(b, now, games, live, odds, kept) {
  const ats = b.legs.map(() => null), own = b.legs.map(() => null), gs = [];   // (own: the game a leg is on, where its number can't be read)
  const parts = slipsOf(b);
  await Promise.all(parts.map(async P => {
    if (!P.slip.starts) return;
    // A leg of a parlay across games with no day of its own is looked for by its two teams, over the four days from the bet's first game, and by nothing else: by its
    // team or player alone, Saturday's Celtics leg was read off Friday's Celtics game.
    if (P.loose && parts.length > 1) {
      let g = null;
      const look = async lg => { for (let d = 0; d < 4 && P.slip.game; d++) { const x = await live.gameOf(lg, { player: '', label: '', legs: [], game: P.slip.game, starts: P.slip.starts + d * 86400000 }); if (x) return x; } return null; };
      g = await look(P.lg);
      if (P.alt && !fits(g, P.slip.game)) { const x = await look(P.alt); if (fits(x, P.slip.game)) { g = x; [P.lg, P.alt] = [P.alt, P.lg]; } }
      if (!g) return;
      P.slip.starts = g.starts;
    }
    const read = async () => { const at = P.slip.legs.length ? await live.place(P.lg, P.slip) : []; return [at, at.some(Boolean) ? at.find(Boolean).g : await live.gameOf(P.lg, P.slip)]; };
    let [at, g] = await read();
    if (P.alt && !fits(g, P.slip.game)) { const had = [P.lg, at, g]; P.lg = P.alt; [at, g] = await read(); if (!fits(g, P.slip.game)) [P.lg, at, g] = had; }
    if (g && P.alt) for (const L of P.slip.legs) L.lg = P.lg;
    P.at.forEach((i, k) => { ats[i] = at[k] || null; own[i] = at[k] ? at[k].g : g; });
    if (g) gs.push(...new Set([g].concat(at.filter(Boolean).map(a => a.g))));
  }));
  const lost = parts.some(P => P.slip.starts && P.at.some(i => !own[i]));   // a leg whose game was not found
  const gi = g => { if (!games.has(g.id)) games.set(g.id, Object.assign({}, g, { i: games.size })); return games.get(g.id).i; };
  const main = gs.slice().sort((x, y) => (x.starts || 0) - (y.starts || 0))[0] || null, many = new Set(gs.map(g => g.id)).size > 1, done = g => g.state === 'post';
  // the start of its last game, the day it is decided (Max, 1-1: "Projected profit should just be for today"). A leg whose game is not found: the day in its market's ID.
  const ends = Math.max(0, ...gs.map(g => g.starts || 0), ...(lost || !main ? b.legs.map(x => (x.L && (x.L.starts || x.L.st || x.L.day)) || 0) : []), b.starts || 0) || null;
  // Live: a game of it is being played now (Max, 1-1, of a parlay with two games over and three to come: "These aren't live"). One whose game ESPN does not give, for four hours from its start.
  let state = b.res ? 'settled' : gs.some(g => g.state === 'in') ? 'live' : main && gs.every(done) && (!lost || now - ends > 8 * 3600000) ? 'pending'
    : !main && b.starts > 0 && b.starts <= now ? (now - ends > 8 * 3600000 ? 'pending' : ends > now ? 'up' : now - ends < 4 * 3600000 ? 'live' : 'pending') : 'up';
  // whether every leg's game, and its number where that is over, was really read: where not, nothing said here stands over a result kept
  const blind = !gs.length || parts.some(P => (live.down && P.slip.starts && live.down(P.lg, P.slip.starts)) || P.at.some(i => !own[i])) || ats.some(a => a && a.g.state === 'post' && a.v === null && typeof a.hit !== 'boolean' && !a.dnp && !a.push);
  // (a loss kept goes once every leg it was lost on is read again and is no loss: a box score put right, with another leg not found)
  const out0 = kept && Array.isArray(kept.got) ? kept.got.map((q, i) => (q && q.hit === false ? i : -1)).filter(i => i >= 0) : [];
  const righted = out0.length > 0 && out0.every(i => ats[i] && ats[i].g.state === 'post' && ats[i].hit !== false && (ats[i].v !== null || ats[i].push)), unread = blind && !righted;
  const was = unread && !b.res && kept && kept.res ? kept : null;
  // each leg's chance before the game; a leg with none kept: the rest of the slip's, split evenly
  const j0 = b.fair || b.p0, paid = b.stake > 0 && b.pays > b.stake ? b.stake / b.pays / b.dx : null;
  const from = j0 || (paid && !b.no ? paid * 0.96 : null);   // (no fair value at all: the price paid, a little less for the book's cut)
  const known = b.legs.filter(x => x.pre), left = b.legs.length - known.length;
  const even = left && from ? PROJ.guessLegs(left, Math.min(0.97 ** left, Math.max(0.01 ** left, from / known.reduce((t, x) => t * x.pre, 1))))[0] : null;
  const legs = b.legs.map((x, i) => {
    const a = ats[i], pre = x.pre || even, n0 = a ? PROJ.legNow(x.L.lg || b.lg, x.L, a, pre) : { p: pre, locked: false },
      on = !!a && a.g.state === 'in',
      // (Kalshi's price: of a leg being played, and of one to come with no fair value kept)
      lo = odds && x.L && !n0.locked && !(a && (a.hit === true || a.hit === false)) && (a ? on || (a.g.state === 'pre' && !x.pre) : x.L.kx && (state === 'live' || !x.pre)) ? odds({ lg: x.L.lg || b.lg, kx: x.L.kx, at: a }) : null, n = sure(lo) ? { p: lo, locked: false } : n0, got = was ? (was.got || [])[i] : !a && x.got ? x.got : null;
    const hit = a && a.hit !== null && a.hit !== undefined ? a.hit : got && typeof got.hit === 'boolean' ? got.hit : n.locked && n.p !== null ? n.p === 1 : null;
    const v = a && a.v !== null ? a.v : got && got.v !== null && got.v !== undefined ? got.v : null, line = a && a.line !== null ? a.line : x.L && Number.isFinite(Number(x.L.line)) && x.L.line !== null ? Number(x.L.line) : null;
    return { text: x.text, who: (a && a.name) || (x.L && x.L.who) || undefined, stat: (a && a.st) || BOX.canon(x.L && x.L.stat) || (x.L && x.L.stat) || '', per: (a && a.per) || undefined, side: (a && a.side) || (x.L && x.L.side) || 'over', line, v, p: hit === true ? 1 : hit === false ? 0 : n.p, p0: pre, hit, locked: n.locked || hit !== null, odds: (sure(lo) && hit === null) || undefined, guess: (!x.pre && !sure(lo) && hit === null && !on) || undefined,
      // (a spread's number is a margin, no count on its way to the line)
      prog: v !== null && line > 0 && !/cov(er)?$/.test((a && a.st) || (x.L && x.L.stat) || '') ? Math.max(0, v / line) : null, head: (a && a.head) || undefined, dnp: (a && a.dnp && a.g.state === 'post') || undefined, own: (a && a.own) || undefined,
      // (who plays and when by the bet's own words, for a leg whose game is not found)
      game: (x.L && (x.L.game || (Array.isArray(x.L.codes) && x.L.codes.length === 2 && x.L.codes.join(' @ ')))) || (many || b.kind === 'parlay' ? '' : b.game) || undefined, st: (x.L && (x.L.starts || x.L.st)) || (many || b.kind === 'parlay' ? null : b.starts) || undefined, lg: (x.L && x.L.lg) || undefined, g: a ? gi(a.g) : own[i] ? gi(own[i]) : b.dummy || x.other || !main || many || lost ? null : gi(main) };
  });
  // Over by the final score, the book's own word not in yet (Max, 1-1, of Novig bets the page had Pending: "It has settled already on novig". Novig's results come with Pikkit,
  // asked on a press alone): lost with a leg lost in a finished game, won with every leg in and its games over. Shown so; the ledger keeps the book's results alone (12-3).
  let by, old;
  if (!b.res) {
    const out = legs.map((L, i) => (L.hit === false && ats[i] && ats[i].g.state === 'post' ? ats[i].g.starts || 0 : null)).filter(t => t !== null), all = state === 'pending' && legs.length && legs.every(L => L.hit === true) && !b.dummy && b.pays > 0;
    // (the No side of a combo: won when a leg loses, lost with every leg in)
    const won = b.no ? out.length > 0 && b.pays > 0 : all;
    // (not read now: as kept, unless a leg was just read as lost)
    if (was && !out.length) { old = true; by = { res: was.res, pnl: was.res === 'lost' ? -b.stake : b.pays > 0 ? Math.round((b.pays - b.stake) * 100) / 100 : was.pnl, at: was.at }; state = 'settled'; }
    else if (out.length || all) { by = { res: won ? 'won' : 'lost', pnl: won ? Math.round((b.pays - b.stake) * 100) / 100 : -b.stake, at: out.length ? Math.min(...out) : ends }; state = 'settled'; }
  }
  const moved = ats.some(a => a && a.g.state !== 'pre') || legs.some(L => L.odds), begun = state === 'live' || state === 'pending' || (moved && (ats.some(a => a && a.g.state !== 'pre') || (!j0 && !legs.some(L => L.guess))));
  let p = null, basis = 'none', why = '';
  if (state === 'settled') basis = 'box';
  else if (b.no) why = 'on the No side of the combo: its chance is not worked out';
  else if (!from) why = 'no fair value and no price kept';
  else {
    // (legs of different games, each with a price of its own: one times the next)
    const open = legs.filter(L => L.hit === null), apart = parts.every(P => P.at.filter(i => legs[i].hit === null).length < 2) && open.every(L => !L.guess && sure(L.p)) && !legs.some(L => L.hit === false || (L.hit === null && L.locked));
    p = begun && moved && apart && open.length ? open.reduce((t, L) => t * L.p, 1) : begun && moved ? PROJ.slipNow({ legs: legs.map(L => ({ p0: L.p0, p: L.p, locked: L.locked })), j0: from, row: b.row }) : from;
    basis = begun && moved ? (state === 'pending' ? 'box' : state === 'up' && open.length && open.every(L => L.odds) ? 'odds' : 'live') : j0 ? 'pregame' : 'price';
    // (not begun, a leg of it with no price of its own: an even share is no chance. It said 58%, then 63% once Kalshi's prices were in)
    if (state === 'up' && !j0 && open.some(L => L.guess)) basis = 'price';
    if (p === null && basis !== 'price') { basis = 'none'; why = 'a leg landed on its number, its player sat out, or its number was not read: the book says what it pays'; }
    // (no fair value, no price on its legs, no game begun: the price paid is no chance of its own. It was shown less 4%, a loss of 4% made up on each such bet)
    else if (basis === 'price') { p = null; why = `no fair value yet: at its price it needs ${Math.round(100 * paid * b.dx)}% to break even`; }
    else if (b.dx < 1 && p > 0) p *= b.dx;   // (the dummy leg beside it, at what it added to the price)
    if (basis === 'live' && !j0 && legs.some(L => L.guess || (L.hit === null && !L.odds))) why = 'no fair value was kept, so its chance before the game is taken from the price paid';
  }
  // a game put off: no chance to show until it has a day
  const off = state !== 'settled' && gs.find(g => g.off && g.state === 'pre');
  if (off) { p = null; basis = 'none'; why = `${off.away.abbr} @ ${off.home.abbr} is ${String(off.detail || 'postponed').toLowerCase()}: the book says what it pays`; }
  const ev = p !== null && b.pays > 0 ? p * b.pays - b.stake : null;
  return { id: b.id, book: b.book, bookName: b.bookName, lg: b.lg, board: b.board, kind: b.kind, no: b.no || undefined, ask: b.ask || undefined, title: main && !many && (!b.title || / @ | vs? /.test(b.title)) && main.away && main.home ? main.away.abbr + ' @ ' + main.home.abbr : b.title || b.label, label: b.label, game: b.game || (main && !many ? main.away.abbr + ' @ ' + main.home.abbr : ''), starts: b.starts || (main && main.starts) || null, at: b.at, stake: b.stake, x: b.pays > 0 && b.stake > 0 ? b.pays / b.stake : null, pays: b.pays,
    state, res: by ? by.res : b.res, pnl: by ? by.pnl : b.res ? b.pnl : undefined, byScore: by ? true : undefined, ends: by ? by.at : ends, settled: b.settled, acct: b.acct, outside: b.outside, dummy: b.dummy || undefined, p, p0: b.p0, pPre: j0 ? j0 * b.dx : null, ev, proj: by ? by.pnl : b.res ? b.pnl : ev, basis, why: why || (begun ? '' : b.why) || '', legs, unread, old, first: lost || !main ? null : main.starts };
}
// The game each leg is on, for History's cards: [{ lg, a, h (its teams' codes), an, hn (their names, soccer's logos go by them), as, hs (the score), st (its start), f: 1 over }], null for a leg with none
function onOf(legs, list) {
  const on = legs.map(L => { const g = L.g === null || L.g === undefined ? null : list[L.g], soc = g && g.lg === 'soccer'; return g && g.away && g.home ? { lg: g.lg, a: g.away.abbr, h: g.home.abbr, an: soc ? g.away.name : undefined, hn: soc ? g.home.name : undefined, as: g.state === 'pre' ? undefined : g.away.score, hs: g.state === 'pre' ? undefined : g.home.score, st: g.starts || undefined, f: g.state === 'post' ? 1 : undefined } : null; });
  return on.some(Boolean) ? on : undefined;
}
const BLIND = { place: async (lg, s) => s.legs.map(() => null), gameOf: async () => null };   // (the scores not waited for: score() with no game read)
// One more bet of a day's count (the day before's: build's prev), as History counts it (track_history.js stats): a sold one in the dollars, not in the record
function tally(P, b) {
  P.n++; P.pnl = Math.round((P.pnl + (Number(b.pnl) || 0)) * 100) / 100;
  if (b.res === 'won') P.w++; else if (b.res === 'lost') P.l++; else if (b.res === 'void') P.v++;
}

// open: nvOpenBets' bets (or null, not read yet); ledger, others: the bets kept; from, to: the day on the phone that asks.
// more(b): what History adds to a bet of the ledger (its last day, its result by score: server.js nvScoreMore). keep(scored): keeps the results by score. wait: how long
// the scores are waited for, 5 seconds: a bet not scored by then is sent without (ESPN hanging held the page past the 20 seconds it waits), and late says so.
// -> { bets, games, slips (id -> what series() needs), scored (id or ticker -> { res, pnl, at, got, starts, unread }), late, prev: the day before's { from, n, w, l, v, pnl } or null }
async function build(o) {
  const now = o.now || Date.now(), led = o.ledger || {}, side = new Map((o.others || []).filter(Boolean).map(b => [b.id, b])), all = Object.values(led), live = o.live || LIVE, list = [], seen = new Set(), tick = new Set();
  // every bet kept of a position, the closest first, one with no result before one with
  const entries = x => [...new Set([led[x.id], led['px:' + String(x.id).slice(2)], side.get('pk:' + String(x.id).slice(2)), side.get((x.book === 'kalshi' ? 'ks:' : 'ps:') + x.ticker)]
    .concat(x.ticker ? all.filter(b => b.ticker === x.ticker || b.combo === x.ticker).sort((a, b) => a.at - b.at) : []).filter(Boolean))].sort((a, b) => !!a.res - !!b.res);
  for (const x of o.open || []) {
    const E = entries(x), e = E[0] || null, last = E.reduce((a, b) => (a && a.at > b.at ? a : b), null);
    // (settled since My bets was last priced: the ledger's own line says how it went. One sold and then bought again is open.)
    if ((e && e.res) || (last && last.res && last.res !== 'sold')) continue;
    if (!(x.in > 0)) continue;
    const open = E.filter(b => !b.res);
    for (const b of open) seen.add(b.id);
    if (x.ticker) tick.add(x.ticker);
    list.push(Object.assign(fromOpen(x, e, o.lgOf, o.klegs), { also: open.map(b => b.id) }));
  }
  const inDay = t => t >= o.from && t < o.to, prev = { from: o.from - 24 * 3600000, n: 0, w: 0, l: 0, v: 0, pnl: 0 }, before = t => t >= prev.from && t < o.from, full = b => (o.more ? Object.assign({}, b, o.more(b)) : b);
  for (const b of all.concat(o.others || [])) {
    if (!b || !(b.stake > 0)) continue;
    // (its words are read out only for a bet of the day: over the whole ledger they held the page up)
    const add = () => list.push(fromLedger(b, o.words ? o.words(b) : null, o.legsOf ? o.legsOf(b) : null));
    if (b.res) { const t = dayAt(full(b), now); if (inDay(t)) add(); else if (before(t)) tally(prev, b); continue; }
    // kept, with no result, and no longer on My bets: its game is over and its book has not said, or the accounts were not read yet.
    // (A Kalshi or Polymarket bet must have its combo's ticker: a plain note there is no record of a buy.)
    const pm = b.book === 'kalshi' || b.book === 'polymarket';
    // (a single or a parlay across games off Pikkit is here too: My bets lets it go five hours after its game, and it went from Today with its result)
    const end = Math.max(b.starts || 0, (o.lastOf && o.lastOf(b)) || 0);
    if (seen.has(b.id) || (b.outside && b.src !== 'pikkit') || !(b.starts > 0) || b.starts > now + (o.open ? 0 : 36 * 3600000) || end < o.from || (pm && !(b.ticker || b.combo)) || tick.has(b.ticker || b.combo)) continue;
    add();
  }
  const games = new Map(), slips = new Map(), bets = [], LATE = {};
  let timer, late = false;
  const stop = new Promise(done => { timer = setTimeout(done, o.wait || 5000, LATE); });
  const begin = b => { if (!b.starts) { const t = Math.min(...b.legs.map(x => (x.L && x.L.starts) || Infinity)); b.starts = Number.isFinite(t) ? t : null; } return b; };
  const kept = b => (o.kept ? o.kept({ id: b.id, ticker: b.ticker || (b.led && (b.led.ticker || b.led.combo)) }) : null);
  const one = async b => {
    // the game of a leg known by its market alone (a Kalshi ticker, a Polymarket slug): who plays and when
    if (o.spot) await Promise.all(b.legs.filter(x => x.L && x.L.ev).map(async x => { if (o.dayOf) x.L.day = o.dayOf(x.L.ev); const g = await o.spot(x.L).catch(() => null); if (g) { x.L.game = g.game; x.L.starts = g.starts; } }));
    return score(begin(b), now, games, live, o.odds, kept(b));
  };
  // (the day's first read asks for each league once: every bet waits on the same one. One not scored, or not in time, is still sent, its legs listed)
  const got = await Promise.all(list.map(async b => {
    let r = await Promise.race([one(b).catch(e => { console.log('[tracker] a bet not scored: ' + (e && e.message)); return null; }), stop]);
    if (r === LATE) { late = true; r = null; }
    return r || score(begin(b), now, games, BLIND, o.odds, kept(b)).catch(() => null);
  }));
  clearTimeout(timer);
  // (the bets over by the final score, for History: by their own ID, the ledger's and the market's. One still open: its legs already in or out alone)
  const scored = new Map();
  got.forEach((r, i) => {
    if (!r) return;
    const { unread, old, first } = r, b = list[i];
    delete r.unread; delete r.old; delete r.first;   // (not for the page)
    if (!b.res && !old) for (const k of new Set([r.id, b.led && b.led.id, b.ticker].concat(b.also || []))) if (k) scored.set(k, { res: r.byScore ? r.res : undefined, pnl: r.byScore ? r.pnl : undefined, at: r.ends, got: r.legs.map(L => (r.byScore ? L.v === null && L.hit === null : L.hit === null) ? null : { v: L.v, hit: L.hit }), starts: first || undefined, on: onOf(r.legs, [...games.values()]), unread: unread || undefined });
    // today's: what today's games decide. A bet with a game on a later day is that day's; one with no day known (a season's) is none of today's.
    if (r.byScore && r.ends < o.from) return;   // (over on an earlier day: History has it)
    r.day = r.state === 'settled' || r.state === 'pending' || (r.ends && r.ends < o.to) ? 'today' : 'later';
    const t = o.tagOf && o.tagOf(r.id, list[i].led); if (t) Object.assign(r, t);
    slips.set(r.id, slipsOf(list[i]));
    bets.push(r);
  });
  // the day before's: the bets with no result of their own counted once the scores just read are kept
  if (o.keep) o.keep(scored);
  if (o.more) for (const b of all.concat(o.others || [])) if (b && b.stake > 0 && !b.res) { const y = full(b); if (y.res && before(dayAt(y, now))) tally(prev, y); }
  const gl = [...games.values()].sort((a, b) => a.i - b.i).map(g => ({ id: g.id, lg: g.lg, state: g.state, starts: g.starts, off: g.off || undefined, delay: (g.state === 'pre' && /delay/i.test(g.detail || '')) || undefined, detail: g.detail, period: g.period, home: g.home, away: g.away }));
  return { bets, games: gl, slips, scored, late, prev: prev.n ? prev : null };
}
module.exports = { build, score, dayAt };
