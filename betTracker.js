'use strict';
// Today's bets in one list, each with its games' scores, its legs' numbers so far and its chance now (Max, 1-1: "Let's make a Pikkit inside
// the tool instead of our bet history now ... The projecting is the hard part but I think it's doable"). GET /api/nba/tracker sends build()'s
// answer to the Today tab (public/utils/track_today.js). The open bets are My bets' (server.js nvOpenBets), the settled ones the ledger's.
//   liveGames.js    where each leg stands: the game, the clock, the number
//   liveProject.js  each leg's chance from that, and the slip's
// A bet's chance now is shown and added up here alone: no price, stake or fair value anywhere reads it.
const LIVE = require('./liveGames'), PROJ = require('./liveProject'), BOX = require('./boxScores');

const sure = p => (p > 0 && p < 1 ? p : null);
// The day a bet counts on: Bet history's rule (public/utils/track_history.js dayAt), the same words.
const dayAt = (b, now) => !b.res ? b.at : b.starts > 0 && b.starts <= now ? b.starts :
  b.settled > 0 && (b.graded === 'kalshi' || b.graded === 'polymarket' || b.src === 'kalshi' || b.via === 'history') ? b.settled : b.at;

// One open bet of My bets (o: nvOpenBets' out; o.raw: what it was made from) as a tracker bet, its legs as the scores read them.
function fromOpen(o, led, lgOf, klegs) {
  const it = o.raw || {}, row = it.row && Array.isArray(it.row.legs) && it.row.legs.length ? it.row : null, said = o.legs || [], dm = o.dummy || null;
  const own = row ? row.legs : it.legsPk && it.legsPk.length ? it.legsPk : klegs(it) || [];
  const legs = said.map((s, i) => {
    const L = !s.other && own[i] ? own[i] : null;   // (s.other: a leg of another game beside the slip, its words alone)
    return { text: !row && L && L.text && /^KX/.test(s.text || '') ? L.text : s.text, now: sure(s.p), pre: sure(s.p), L: L ? { text: L.text || s.text, stat: L.stat, side: L.side === 'under' || L.yes === false ? 'under' : 'over', line: L.line, yes: L.yes, id: L.id, tie_loses: L.tie_loses, who: L.who, team: L.team, pick: L.pick, codes: L.codes } : null, other: !!s.other };
  });
  const lg = (led && led.lg) || lgOf(o, it);
  return { id: o.id, book: o.book, bookName: o.bookName, lg, board: o.board, title: o.player || o.game || [...new Set(legs.map(x => x.L && x.L.who).filter(Boolean))].join(' + ') || o.title || '', label: o.label || o.title || '', game: o.game || '', team: o.team || '', player: o.player || '',
    starts: o.starts || null, at: (led && led.at) || null, stake: o.in, pays: o.all > 0 ? o.all : o.pays, dummy: dm, dx: dm && o.all > 0 && o.pays > 0 ? o.pays / o.all : 1,
    // the fair value now: today's, or the close of a game that has begun. One My bets does not count (over twice the fair payout) is not used.
    fair: o.skip || it.no ? null : sure(o.p), p0: sure(o.p0r) || sure(o.p0), row, legs, tag: (led && (led.tag || (Array.isArray(led.tags) ? led.tags.join(', ') : led.tags))) || undefined, why: o.why || '', no: !!it.no };
}
// One of the ledger's bets (or one kept outside the tool), settled or not
function fromLedger(b, words) {
  const legs = (b.legs || []).map((L, i) => ({ text: words && words[i] ? words[i] : L.text, now: sure(L.p), pre: sure(L.p), L: Object.assign({}, L), got: (b.got || [])[i] || null }));
  const x = b.xAll > 1 ? b.xAll : b.x;
  return { id: b.id, book: b.book, bookName: b.bookName, lg: b.lg, board: b.board, title: b.player || '', label: b.label || '', game: / @ | v /.test(b.game || '') ? b.game : '', team: b.team || '', player: b.player || '',
    starts: b.starts || null, at: b.at || null, stake: b.stake, pays: x > 1 ? b.stake * x : null, dummy: b.dummy || null, dx: b.dummy && b.xAll > 1 && b.x > 1 ? b.x / b.xAll : 1,
    fair: sure(b.close && b.close.p) || sure(b.p0), p0: sure(b.p0), row: b.row || null, legs, tag: b.tag || (Array.isArray(b.tags) ? b.tags.join(', ') : b.tags) || undefined, why: '',
    res: b.res, pnl: Number(b.pnl) || 0, settled: b.settled, acct: b.acct, outside: b.outside };
}
const slipOf = b => ({ player: b.player, label: b.label, game: b.game, team: b.team, starts: b.starts, legs: b.legs.filter(x => x.L).map(x => x.L) });

// A bet scored and given its chance now
async function score(b, now, games, live) {
  const S = slipOf(b), at = S.legs.length && b.starts ? await live.place(b.lg, S) : [];
  let k = 0;
  const ats = b.legs.map(x => (x.L ? at[k++] || null : null));
  const gs = ats.filter(Boolean).map(a => a.g).concat(b.starts && !ats.some(Boolean) ? [await live.gameOf(b.lg, S)] : []).filter(Boolean);
  const gi = g => { if (!games.has(g.id)) games.set(g.id, Object.assign({}, g, { i: games.size })); return games.get(g.id).i; };
  const main = gs[0] || null, state = b.res ? 'settled' : gs.some(g => g.state === 'in') ? 'live' : main && gs.every(g => g.state === 'post') ? 'pending'
    : !main && b.starts > 0 && b.starts <= now ? (now - b.starts > 4 * 3600000 ? 'pending' : 'live') : 'up';
  // each leg's chance before the game; a leg with none kept: the rest of the slip's, split evenly
  const j0 = b.fair || b.p0, paid = b.stake > 0 && b.pays > b.stake ? b.stake / b.pays / b.dx : null;
  const from = j0 || (paid && !b.no ? paid * 0.96 : null);   // (no fair value at all: the price paid, a little less for the book's cut)
  const known = b.legs.filter(x => x.pre), left = b.legs.length - known.length;
  const even = left && from ? PROJ.guessLegs(left, Math.min(0.97 ** left, Math.max(0.01 ** left, from / known.reduce((t, x) => t * x.pre, 1))))[0] : null;
  const legs = b.legs.map((x, i) => {
    const a = ats[i], pre = x.pre || even, n = a ? PROJ.legNow(b.lg, x.L, a, pre) : { p: pre, locked: false }, got = !a && x.got ? x.got : null;
    const hit = a && a.hit !== null && a.hit !== undefined ? a.hit : got && typeof got.hit === 'boolean' ? got.hit : n.locked && n.p !== null ? n.p === 1 : null;
    const v = a && a.v !== null ? a.v : got && got.v !== null && got.v !== undefined ? got.v : null, line = a && a.line !== null ? a.line : x.L && Number.isFinite(Number(x.L.line)) && x.L.line !== null ? Number(x.L.line) : null;
    return { text: x.text, who: (a && a.name) || (x.L && x.L.who) || undefined, stat: (a && a.st) || BOX.canon(x.L && x.L.stat) || (x.L && x.L.stat) || '', per: (a && a.per) || undefined, side: (a && a.side) || (x.L && x.L.side) || 'over', line, v, p: hit === true ? 1 : hit === false ? 0 : n.p, p0: pre, hit, locked: n.locked || hit !== null,
      prog: v !== null && line > 0 ? Math.max(0, v / line) : null, head: (a && a.head) || undefined, dnp: (a && a.dnp && a.g.state === 'post') || undefined, g: a ? gi(a.g) : b.dummy || x.other || !main ? null : gi(main), a: x.L ? true : undefined };
  });
  const begun = state === 'live' || state === 'pending', moved = ats.some(a => a && a.g.state !== 'pre');
  let p = null, basis = 'none', why = '';
  if (state === 'settled') basis = 'box';
  else if (b.no) why = 'on the No side of the combo: its chance is not worked out';
  else if (!from) why = 'no fair value and no price kept';
  else {
    p = begun && moved ? PROJ.slipNow({ legs: legs.map(L => ({ p0: L.p0, p: L.p, locked: L.locked })), j0: from, row: b.row }) : from;
    basis = begun && moved ? (state === 'pending' ? 'box' : 'live') : j0 ? 'pregame' : 'price';
    if (p === null) { basis = 'none'; why = 'a leg landed on its number, its player sat out, or its number was not read: the book says what it pays'; }
    else if (b.dx < 1 && p > 0) p *= b.dx;   // (the dummy leg beside it, at what it added to the price)
    if (basis === 'live' && !j0) why = 'no fair value was kept, so its chance before the game is taken from the price paid';
  }
  const ev = p !== null && b.pays > 0 ? p * b.pays - b.stake : null;
  return { id: b.id, book: b.book, bookName: b.bookName, lg: b.lg, board: b.board, title: b.title || (main ? main.away.abbr + ' @ ' + main.home.abbr : ''), label: b.label, game: b.game || (main ? main.away.abbr + ' @ ' + main.home.abbr : ''), starts: b.starts || (main && main.starts) || null, at: b.at, stake: b.stake, x: b.pays > 0 && b.stake > 0 ? b.pays / b.stake : null, pays: b.pays,
    state, res: b.res, pnl: b.res ? b.pnl : undefined, settled: b.settled, acct: b.acct, outside: b.outside, dummy: b.dummy || undefined, tag: b.tag, p, p0: b.p0, pPre: from ? from * b.dx : null, ev, proj: b.res ? b.pnl : ev, basis, why: why || (begun ? '' : b.why) || '', legs };
}

// open: nvOpenBets' bets (or null, not read yet); ledger, others: the bets kept; from, to: the day on the phone that asks.
// -> { bets, games, slips (id -> what series() needs) }
async function build(o) {
  const now = o.now || Date.now(), led = o.ledger || {}, all = Object.values(led), live = o.live || LIVE, list = [], seen = new Set(), tick = new Set();
  const entry = x => led[x.id] || led['px:' + String(x.id).slice(2)] || (x.ticker ? all.filter(b => b.ticker === x.ticker || b.combo === x.ticker).sort((a, b) => a.at - b.at)[0] : null) || null;
  for (const x of o.open || []) {
    const e = entry(x);
    // (settled since My bets was last priced: the ledger's own line says how it went)
    if (x.ticker ? all.some(b => b.res && (b.ticker === x.ticker || b.combo === x.ticker)) : e && e.res) continue;
    if (!(x.in > 0)) continue;
    if (e) seen.add(e.id);
    if (x.ticker) tick.add(x.ticker);
    list.push(fromOpen(x, e, o.lgOf, o.klegs));
  }
  const inDay = t => t >= o.from && t < o.to;
  for (const b of all.concat(o.others || [])) {
    if (!b || !(b.stake > 0)) continue;
    const words = o.words && b.via === 'export' ? o.words(b) : null;
    if (b.res) { if (inDay(dayAt(b, now))) list.push(fromLedger(b, words)); continue; }
    // kept, with no result, and no longer on My bets: its game is over and its book has not said, or the accounts were not read yet.
    // (A Kalshi or Polymarket bet must have its combo's ticker: a plain note there is no record of a buy.)
    const pm = b.book === 'kalshi' || b.book === 'polymarket';
    if (seen.has(b.id) || b.outside || !(b.starts > 0) || b.starts > now + (o.open ? 0 : 36 * 3600000) || b.starts < o.from || (pm && !(b.ticker || b.combo)) || tick.has(b.ticker || b.combo)) continue;
    list.push(fromLedger(b, words));
  }
  const games = new Map(), slips = new Map(), bets = [];
  // (the day's first read asks for each league once: every bet waits on the same one)
  const got = await Promise.all(list.map(b => score(b, now, games, live).catch(e => { console.log('[tracker] a bet not scored: ' + (e && e.message)); return null; })));
  got.forEach((r, i) => {
    if (!r) return;
    r.day = r.state === 'settled' || r.state === 'live' || r.state === 'pending' || !(r.starts >= o.to) ? 'today' : 'later';
    let k = 0;
    slips.set(r.id, { lg: list[i].lg, slip: slipOf(list[i]), at: list[i].legs.map(x => (x.L ? k++ : -1)) });
    r.legs.forEach(L => delete L.a);
    bets.push(r);
  });
  const gl = [...games.values()].sort((a, b) => a.i - b.i).map(g => ({ id: g.id, lg: g.lg, state: g.state, starts: g.starts, detail: g.detail, period: g.period, home: g.home, away: g.away }));
  return { bets, games: gl, slips };
}
module.exports = { build, score, dayAt };
