// Synth SGPs (Max, 12-7: "Lamb over 4.5 and under 100 yards +400, and Lamb under 4.5 and under 100 yards +200. Focus
// on under 100 yards"; then "Make a synth tab ... 2 columns with the 2 bets and then a 3rd showing the focused single vs
// FV of it ... It doesn't have to be the same book").
//
// Two slips that are the same but for one leg, taken Over on one and Under on the other, can't both win, and one of
// them wins whenever the legs they share do. Bet both, each sized so it pays the same, and you hold the legs they share
// (the focus) at a price the two books' SGP prices make:
//   synth x = 1 / (1/xA + 1/xB),   EV = p(focus) * synth x - 1
// Stakes: S * synth x / xA on A and S * synth x / xB on B, so either one pays S * synth x.
// The fair chance of the focus is its leg's own fair value (the boards' devigged read). The fair chance of a piece is
// its row's joint (the copula); a piece no board has priced is the focus less the other piece, which is exact under the
// same copula: P(F and S over) + P(F and S under) = P(F).
//
// This file is the pairing and the arithmetic only; server.js reads the boards and asks the books (scan_books.py).

const KELLY = 0.25 * 100;   // quarter Kelly, in units
// The owner's unit: Synth is the owner's only (Max, 12-17: "Change my units to $500. Just mine"; server.js NV_OWNER_UNIT)
const UNIT = parseFloat(process.env.OWNER_UNIT) > 0 ? parseFloat(process.env.OWNER_UNIT) : 500;

const sideOf = L => L.side || (L.yes === false || L.sell ? 'under' : 'over');
const flip = s => (s === 'under' ? 'over' : 'under');
const legKey = L => `${L.stat}|${Number(L.line)}|${sideOf(L)}`;

// The slip's key: the player, its day in New York, and each leg's stat, line and side. norm: server.js's nvNorm.
function sig(norm, player, starts, legs) {
  const day = Number(starts) > 0 ? new Date(Number(starts) - 5 * 3600e3).toISOString().slice(0, 10) : '';
  return norm(String(player || '')) + '@' + day + ':' + legs.map(legKey).sort().join(',');
}

// The leg's player when a leg's text starts with another player's last name ("Mahomes 22+ completions"), else null:
// scan_books.py's leg_owner, without its "U26.5" slip (a leg like that is the row's player's).
function owner(L) {
  const w = String((L && L.text) || '').trim().split(' ')[0] || '';
  return /^[A-Z][A-Za-z'.-]+$/.test(w) && !['Under', 'Over', 'Anytime', 'No', 'Yes', 'U', 'O'].includes(w) && String(L.text).trim().includes(' ') ? w : null;
}

// Synth x from the two pieces' prices (what $1 pays on each, after the book's fee).
const synthX = (xa, xb) => (xa > 1 && xb > 1 ? 1 / (1 / xa + 1 / xb) : null);
// The least piece B must pay for the pair to break even at the focus's fair chance p, given A's price (null: no price of
// B makes it).
const needX = (p, xa) => (xa > 1 && p > 1 / xa ? 1 / (p - 1 / xa) : null);
// Quarter Kelly on the whole position, in units and dollars, and each piece's stake.
function stakes(p, x, xa, xb) {
  if (!(x > 1)) return { qk: 0, wager: 0, a: 0, b: 0 };
  const qk = Math.max(0, (p * x - 1) / (x - 1)) * KELLY, wager = qk * UNIT;
  return { qk, wager, a: wager * x / xa, b: wager * x / xb };
}

// A half pair's synth EV with the missing piece at its fair value f (1/f a $1 bet on it), or null.
const ifFair = (p, got, f) => (got && got.x > 1 && f > 0 ? p / (1 / got.x + f) - 1 : null);

// The best price a piece has: { book, x, at, link } or null. books: { book: { x, at, ... } }.
function best(books, oldMs, now) {
  let top = null;
  for (const [b, e] of Object.entries(books || {})) {
    if (!(e && e.x > 1)) continue;
    if (oldMs && e.at && e.at < now - oldMs) continue;
    if (!top || e.x > top.x) top = Object.assign({ book: b }, e);
  }
  return top;
}

// The pairs. entries: one a slip, { sig, player, team, starts, legs: [{ stat, line, side, p }], j, books, rows }, where
// sig is sig() and books each book's newest price { x, at, ... } or reason { why, at }. Only two-leg slips on one player
// are paired. A pair is listed when at least one of its pieces is priced; it is "full" when both are.
// Returns [{ key, player, team, starts, focus: leg, split: { stat, line }, p, a: piece, b: piece, x, ev, need, ... }],
// pieces { sig, legs, j, fair, books, best, have } with a the split leg's Over and b its Under. An entry marked fetched
// (a piece the Synth tab asked of the books itself) is only ever the other half of a board's slip.
function pairs(entries, opts) {
  const o = opts || {}, now = o.now || Date.now(), norm = o.norm || (s => String(s).toLowerCase().replace(/[^a-z0-9]/g, ''));
  const by = new Map();
  for (const e of entries) if (e && e.sig) by.set(e.sig, e);
  const seen = new Map();
  for (const e of entries) {
    if (e.fetched) continue;   // a piece only the Synth tab has asked is looked up, not paired from (it has no fair joint)
    const legs = e.legs || [];
    if (legs.length !== 2 || !legs.every(L => L && L.stat && Number.isFinite(Number(L.line)))) continue;
    for (let i = 0; i < 2; i++) {
      const S = legs[i], F = legs[1 - i];
      const key = norm(e.player) + '@' + String(e.sig).split(':')[0].split('@')[1] + '|' + legKey(F) + '|' + S.stat + '|' + Number(S.line);
      if (seen.has(key)) continue;
      const mk = side => {
        const ls = [Object.assign({}, F), Object.assign({}, S, { side })];
        const s = sig(norm, e.player, e.starts, ls), have = by.get(s) || null;
        return { sig: s, side, legs: have ? have.legs : ls, j: have && have.j > 0 && have.j < 1 ? have.j : null, books: have ? have.books || {} : {}, have: !!have, rows: have ? have.rows || [] : [] };
      };
      const a = mk('over'), b = mk('under');
      // the focus's fair chance: its leg on whichever piece has it read
      const fl = [a, b].filter(x => x.have).map(x => x.legs.find(L => legKey(L) === legKey(F))).find(L => L && L.p > 0 && L.p < 1);
      const p = fl ? fl.p : null;
      if (!(p > 0 && p < 1)) continue;
      // each piece's fair chance: its own joint, else the focus less the other's
      for (const [x, y] of [[a, b], [b, a]]) x.fair = x.j || (y.j && p - y.j > 0.002 ? p - y.j : null);
      for (const x of [a, b]) x.best = best(x.books, o.oldMs, now);
      if (!a.best && !b.best) continue;
      const X = a.best && b.best ? synthX(a.best.x, b.best.x) : null;
      const st = X ? stakes(p, X, a.best.x, b.best.x) : null;
      // what the missing piece must pay to break even, from the one priced
      const need = !X ? (a.best ? needX(p, a.best.x) : needX(p, b.best.x)) : null;
      seen.set(key, {
        key, player: e.player, team: e.team || '', starts: e.starts || 0, gtd: e.gtd || null,
        focus: Object.assign({}, fl, { side: sideOf(F) }), split: { stat: S.stat, line: Number(S.line) }, p, fair_x: 1 / p,
        a, b, x: X, ev: X ? p * X - 1 : null, need, missing: X ? null : (a.best ? 'b' : 'a'),
        qk: st ? st.qk : 0, wager: st ? st.wager : 0, stake_a: st ? st.a : 0, stake_b: st ? st.b : 0,
        // the priced piece's own EV at its fair value (a lead for the one not priced yet)
        lead: [a, b].filter(x => x.best && x.fair).map(x => x.fair * x.best.x - 1).sort((m, n) => n - m)[0] ?? null,
        // a half pair's synth EV if the missing piece came in at its fair value (shown on the card; not the sort)
        if_fair: X ? null : ifFair(p, a.best || b.best, a.best ? b.fair : a.fair),
        // the missing piece was asked in the last hour and no book priced it: Fetch top 10 passes it over
        asked: X ? false : Object.values((a.best ? b : a).books || {}).some(e => e && e.at > now - 3600e3),
      });
    }
  }
  // full pairs by synth EV, then half pairs by the priced bet's own EV (Max, 12-7: "I think it should just sort by EV.
  // Those have the best chance to be plays")
  return [...seen.values()].sort((m, n) => (n.x ? 1 : 0) - (m.x ? 1 : 0) || (n.x ? n.ev - m.ev : (n.lead ?? -9) - (m.lead ?? -9)));
}

module.exports = { ifFair, sig, owner, sideOf, flip, legKey, synthX, needX, stakes, best, pairs, KELLY, UNIT };
