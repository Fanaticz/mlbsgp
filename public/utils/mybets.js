// What this account holds, said on a parlay wherever one is listed (Max, 12-31: "If I have a bet, indicate it already with how much"): the Bettors page and the Parlays tab.
// Off the account's own positions on Kalshi and Polymarket (server.js /api/bettors/mine), so a bet made in the book's own app counts; Novig's and ProphetX's off Pikkit, read again as the page is opened (heldBets.js). The same parlay is the same ticker, or
// the same legs on the same sides on that book. A read that failed says so, and never reads as "nothing held".
// The same legs held in another version (with or without Kalshi's player protection) or on the other book are said too, and which (Max, 12-31, of a parlay he had with nothing said on it).
// myBets(headers, changed) -> { load(fresh), line(book, ticker, legs, L), leg(tks), each(book, ticker, legs, L), some(book, ticker, legs, L), bad() }; L: the legs' words, [{ text, lg }], in the order of legs. legs: "KX...-LAL,-KX...-DAL", a "-" before a No. One bought with Kalshi's player protection pays otherwise: its own ticker alone.
"use strict";
const MB_MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"], MB_LG = /^(nba|wnba|nfl|nhl|cbb|wcbb|cfb)$/;
// a leg by its words and its game's day (KX...-27JAN01BYUUGA-..., aec-cfb-byu-uga-2027-01-01): the same on every book, plain or protected
function mbDay(tk) { const k = /-(\d\d)([A-Z]{3})(\d\d)/.exec(tk), p = /-\d\d(\d\d)-(\d\d)-(\d\d)/.exec(tk); return k ? k[1] + String(MB_MON.indexOf(k[2]) + 1).padStart(2, "0") + k[3] : p ? p[1] + p[2] + p[3] : ""; }
function mbKey(text, lg, day) {
  const m = /^([^/]+)\/(.+?) ((?:\d\w )?[ou][\d.]+)$/.exec(text), t = m ? [m[1], m[2]].sort().join("/") + " " + m[3] : text, l = String(lg || "").toLowerCase();   // (the two teams of a total, either way round)
  return [t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['\u2019]/g, "").replace(/([a-z])\./g, "$1").replace(/ (?:jr|sr|ii|iii|iv)(?= (?:u?\d|double|triple|no ))/, ""), MB_LG.test(l) ? l : "", day].join("|");
}
const mbWord = (x, tk) => x && x.text && !/loading$/i.test(x.text) && mbDay(tk) ? mbKey(x.text, x.lg, mbDay(tk)) : "";   // (one leg, "" where its name or day is not known)
// every leg's, or null; a held bet made ready; and whether it is this whole parlay. alts: a Novig or ProphetX bet's legs, each in every wording it may have (heldBets.js)
function mbKeys(L, legs) { const T = Array.isArray(legs) ? legs : String(legs || "").split(","); if (!L || !L.length || L.length !== T.length) return null; const w = L.map((x, i) => mbWord(x, T[i])); return w.every(Boolean) ? w : null; }
function mbReady(b) { if (!b.alts) { const w = mbKeys(b.L, b.legs); b.w = w ? w.sort().join("\n") : ""; } return b; }
function mbSame(b, w) { if (!w) return false; if (!b.alts) return !!b.w && b.w === w.slice().sort().join("\n"); return b.n === w.length && b.alts.length === w.length && new Set(w).size === w.length && w.every(k => b.alts.some(a => a.includes(k))) && b.alts.every(a => a.some(k => w.includes(k))); }
const MB_BOOK = { kalshi: "Kalshi", poly: "Polymarket", novig: "Novig", prophetx: "ProphetX" };
function myBets(headers, changed) {
  let J = null, busy = null, at = 0, failed = false, want = true, again = 0, left = 0;   // want: the page was just opened, or come back to after a minute, so Pikkit is asked too
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.hidden) left = Date.now(); else if (left && Date.now() - left > 60000) want = true; });
  const usd = v => "$" + Math.round(v).toLocaleString("en-US"), xOf = x => (x >= 100 ? Math.round(x).toLocaleString("en-US") : x.toFixed(x >= 10 ? 1 : 2)) + "x";
  const key = l => (Array.isArray(l) ? l : String(l || "").split(",")).filter(Boolean).slice().sort().join(","), bk = b => (b === "poly" ? "poly" : "kalshi");
  const sum = l => ({ usd: l.reduce((a, b) => a + b.usd, 0), pays: l.every(b => b.pays) ? l.reduce((a, b) => a + b.pays, 0) : 0, n: l.length });
  const same = (b, book, t, k) => b.book === bk(book) && (b.t === t || (!!k && !b.prot && b.k === k));
  const plain = tk => tk.replace(/^(-?KX[A-Z0-9]+)PROT-/, "$1-");   // (a leg held counts with or without the protection: Max, 12-31, "I think match even without protection")
  const twins = (book, t, legs, L) => { const k = key(legs), w = mbKeys(L, legs); return J && w ? J.bets.filter(b => mbSame(b, w) && !same(b, book, t, k)) : []; };
  async function load(fresh) {
    if (busy) { await busy; if (!fresh) return; }
    if (!fresh && !want && Date.now() - at < 30000) return;
    at = Date.now();
    busy = (async () => {
      try {
        const sync = want; want = false;
        const r = await fetch("/api/bettors/mine" + (fresh ? "?fresh=1" : "?") + (sync ? "&sync=1" : ""), { cache: "no-store", headers: headers() });
        if (!r.ok) throw new Error();
        J = await r.json(); for (const b of J.bets) { b.k = key(b.legs); mbReady(b); } failed = false;
        if (sync) again = 5; if (J.syncing && again-- > 0) setTimeout(() => { at = 0; load(); }, 6000);   // (Pikkit is being read: Novig's newest bets come with the next answer)
      } catch (_) { failed = true; }
      busy = null; changed();
    })();
    await busy;
  }
  const held = (book, t, legs) => { const k = key(legs), l = J ? J.bets.filter(b => same(b, book, t, k)) : []; return l.length ? sum(l) : null; };
  return {
    load, held,
    // The legs of a parlay we have in some other parlay, each beside its leg (Max, 1-1: "Let's make it clear if I have one leg"): one(i) is leg i's mark, rest(l) the words for the legs
    // past the first n, when they are not shown. A leg is the same by its ticker, or by its words and day on the other book. A parlay held itself says so in line(), and its legs say nothing.
    each(book, t, legs, L) {
      const T = Array.isArray(legs) ? legs : String(legs || "").split(","), on = T.map(() => 0);
      if (J && !held(book, t, legs) && !twins(book, t, legs, L).length) T.forEach((tk, i) => {
        const p = plain(tk), w = mbWord((L || [])[i], tk);
        if (tk) on[i] = J.bets.reduce((a, b) => a + (b.book === bk(book) && b.legs.some(x => plain(x) === p) || w && (b.alts ? b.alts.some(a => a.includes(w)) : b.legs.some((x, n) => mbWord((b.L || [])[n], x) === w)) ? b.usd : 0), 0);
      });
      return { one: i => on[i] ? ` <em class="have">You have ${usd(on[i])}</em>` : "", rest: l => { const k = l.filter(i => on[i]).length; return k ? `, <em class="have">you have ${k}</em>` : ""; } };
    },
    line(book, t, legs, L) {
      const h = held(book, t, legs), out = h ? [`You have ${usd(h.usd)}${h.pays ? ` at ${xOf(h.pays / h.usd)}` : ""}`] : [], by = {}, prot = /(^|,)-?KX[A-Z0-9]+PROT-/.test(String(legs || ""));
      for (const b of twins(book, t, legs, L)) { const how = (b.book !== bk(book) ? " on " + MB_BOOK[b.book] : "") + (b.prot ? " with player protection" : prot && !b.alts ? " without player protection" : ""); (by[how] = by[how] || []).push(b); }
      for (const how of Object.keys(by)) { const s = sum(by[how]); out.push(`You have ${usd(s.usd)}${s.pays ? ` at ${xOf(s.pays / s.usd)}` : ""}${how}`); }
      return out.map(x => `<div class="you">${x}</div>`).join("");
    },
    leg(tks) { tks = tks.map(plain); const l = J ? J.bets.filter(b => b.legs.some(x => tks.includes(x))) : [], h = sum(l); return l.length ? `<div class="you">You have ${usd(h.usd)} on it, in ${h.n} parlay${h.n > 1 ? "s" : ""}</div>` : ""; },
    // the other parlays held with a leg of this one, on any book, for before a bet (by ticker, or by words and day, as each() has it: the two said $1,656 and $1,306 of one leg, 1-2)
    some(book, t, legs, W) { const k = key(legs), L = k.split(",").map(plain), tw = twins(book, t, legs, W), V = mbKeys(W, legs) || [], l = J ? J.bets.filter(b => b.alts ? !tw.includes(b) && b.alts.some(a => a.some(x => V.includes(x))) : !same(b, book, t, k) && !tw.includes(b) && (b.book === bk(book) && b.legs.some(x => L.includes(x)) || b.legs.some((x, n) => { const w = mbWord((b.L || [])[n], x); return !!w && V.includes(w); }))) : [], h = sum(l); return l.length ? `You have ${usd(h.usd)} on ${h.n} other parlay${h.n > 1 ? "s" : ""} with a leg of this one. ` : ""; },
    // "" once this book's bets have been read
    bad: book => (!J ? (failed ? "Your own bets could not be read." : "Reading your bets\u2026") : failed || J.err[bk(book)] ? "Your own bets could not be read just now, so this may be missing one." : ""),
    err: () => failed || !!(J && (J.err.kalshi || J.err.poly)),
  };
}
if (typeof module !== "undefined" && module.exports) module.exports = Object.assign(myBets, { key: mbKey, day: mbDay, keysOf: mbKeys, ready: mbReady, sameParlay: mbSame, BOOK: MB_BOOK });
