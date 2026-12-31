// What this account holds, said on a parlay wherever one is listed (Max, 12-31: "If I have a bet, indicate it already with how much"): the Bettors page and the Parlays tab.
// Off the account's own positions on Kalshi and Polymarket (server.js /api/bettors/mine), so a bet made in the book's own app counts. The same parlay is the same ticker, or
// the same legs on the same sides on that book. A read that failed says so, and never reads as "nothing held".
// myBets(headers, changed) -> { load(fresh), line(book, ticker, legs), leg(tks), some(book, ticker, legs), bad() }; legs: "KX...-LAL,-KX...-DAL", a "-" before a No. One bought with Kalshi's player protection pays otherwise: its own ticker alone.
"use strict";
function myBets(headers, changed) {
  let J = null, busy = null, at = 0, failed = false;
  const usd = v => "$" + Math.round(v).toLocaleString("en-US"), xOf = x => (x >= 100 ? Math.round(x).toLocaleString("en-US") : x.toFixed(x >= 10 ? 1 : 2)) + "x";
  const key = l => (Array.isArray(l) ? l : String(l || "").split(",")).filter(Boolean).slice().sort().join(","), bk = b => (b === "poly" ? "poly" : "kalshi");
  const sum = l => ({ usd: l.reduce((a, b) => a + b.usd, 0), pays: l.reduce((a, b) => a + b.pays, 0), n: l.length });
  const same = (b, book, t, k) => b.book === bk(book) && (b.t === t || (!!k && !b.prot && b.k === k));
  async function load(fresh) {
    if (busy) { await busy; if (!fresh) return; }
    if (!fresh && Date.now() - at < 30000) return;
    at = Date.now();
    busy = (async () => {
      try {
        const r = await fetch("/api/bettors/mine" + (fresh ? "?fresh=1" : ""), { cache: "no-store", headers: headers() });
        if (!r.ok) throw new Error();
        J = await r.json(); for (const b of J.bets) b.k = key(b.legs); failed = false;
      } catch (_) { failed = true; }
      busy = null; changed();
    })();
    await busy;
  }
  const held = (book, t, legs) => { const k = key(legs), l = J ? J.bets.filter(b => same(b, book, t, k)) : []; return l.length ? sum(l) : null; };
  return {
    load, held,
    line(book, t, legs) { const h = held(book, t, legs); return h ? `<div class="you">You have ${usd(h.usd)} at ${xOf(h.pays / h.usd)}</div>` : ""; },
    leg(tks) { const l = J ? J.bets.filter(b => b.legs.some(x => tks.includes(x))) : [], h = sum(l); return l.length ? `<div class="you">You have ${usd(h.usd)} on it, in ${h.n} parlay${h.n > 1 ? "s" : ""}</div>` : ""; },
    // the other parlays held with a leg of this one, for before a bet
    some(book, t, legs) { const k = key(legs), L = k.split(","), l = J ? J.bets.filter(b => b.book === bk(book) && !same(b, book, t, k) && b.legs.some(x => L.includes(x))) : [], h = sum(l); return l.length ? `You have ${usd(h.usd)} on ${h.n} other parlay${h.n > 1 ? "s" : ""} with a leg of this one. ` : ""; },
    // "" once this book's bets have been read
    bad: book => (!J ? (failed ? "Your own bets could not be read." : "Reading your bets\u2026") : failed || J.err[bk(book)] ? "Your own bets could not be read just now, so this may be missing one." : ""),
    err: () => failed || !!(J && (J.err.kalshi || J.err.poly)),
  };
}
if (typeof module !== "undefined" && module.exports) module.exports = myBets;
