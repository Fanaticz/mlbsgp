// The best Underdog slip for a boost (Max, 12-30: "I basically want to tell it what boost I have, it does the matching to our
// FVs, and it gives me the best [p]lay. These will be non SGPs"). The page's (public/underdog.html) and the check's
// (scripts/underdog_check.js). The picks come priced (server.js /api/nba/underdog): p our fair, m the pick's multiplier.
//
// One pick a game, so the picks are unrelated and a slip's chance is its picks' chances multiplied. What it pays is
// Underdog's base for that many picks times each winning pick's multiplier. The bases are its help page's
// (help.underdogsports.com, "Pick'em Standard & Flex Entry Payouts", read 12-30); the entry fee is in them.
(function (root) {
"use strict";
const STANDARD = { 2: 3.5, 3: 6.5, 4: 12, 5: 20, 6: 35, 7: 65, 8: 120 };
const FLEX = { 3: [3.25, 1.09], 4: [6, 1.4], 5: [10, 2.5], 6: [25, 2.6, 0.25], 7: [40, 2.75, 0.5], 8: [80, 3, 1] };   // [none lost, one, two]
// What a boost adds comes as bonus credit, not cash (Underdog's promotion terms), and a credit entry gives back its
// profit alone. At a break-even 2-pick a dollar of it is worth about 1 - 1/3.5, 70c: the page's default.
const CREDIT = 0.7;

// What $1 in is worth when the slip returns M times (0: lost), all its picks right or not. b: { kind, pct, x }.
//   none     as it pays
//   profit   a Boost token: the profit up by pct %, the extra in credit
//   fixed    "pays 50x": the base is x in place of the usual, the extra in credit (every pick right)
//   nosweat  the entry back in credit if it loses
//   free     a bonus entry: nothing in, the profit alone out
function worth(M, b, c, base) {
  if (b.kind === "profit") return M + Math.max(0, M - 1) * (b.pct / 100) * c;
  if (b.kind === "fixed") return M > 0 ? M + M / base * Math.max(0, b.x - base) * c : 0;
  if (b.kind === "nosweat") return M > 0 ? M : c;
  if (b.kind === "free") return Math.max(0, M - 1);
  return M;
}

// A slip priced: { ev (a dollar in), hit (every pick right), any (it pays something), pays (every pick right, the boost's extra in), cash (the part of it in cash) }.
function price(legs, flex, b, credit) {
  const n = legs.length, t = flex ? FLEX[n] : STANDARD[n] && [STANDARD[n]];
  if (!t || (flex && b.kind === "fixed")) return null;
  const c = credit == null ? CREDIT : credit;
  let P = 1, X = 1;
  for (const L of legs) { P *= L.p; X *= L.m; }
  let v = P * worth(t[0] * X, b, c, t[0]), any = P;
  if (t.length > 1) for (let i = 0; i < n; i++) {
    const Pi = P / legs[i].p * (1 - legs[i].p), Xi = X / legs[i].m;   // (a losing pick's multiplier is out)
    v += Pi * worth(t[1] * Xi, b, c, t[1]); any += Pi;
    if (t.length > 2) for (let k = i + 1; k < n; k++) {
      const Pk = Pi / legs[k].p * (1 - legs[k].p);
      v += Pk * worth(t[2] * Xi / legs[k].m, b, c, t[2]); any += Pk;
    }
  }
  v += (1 - any) * worth(0, b, c, t[0]);
  const cash = b.kind === "free" ? t[0] * X - 1 : t[0] * X;
  return { ev: v - (b.kind === "free" ? 0 : 1), hit: P, any, cash, pays: b.kind === "free" ? cash : worth(t[0] * X, b, 1, t[0]) };
}

// The best slip of n picks, one a game, or null. (The check sets it beside every slip there is.)
function bestOf(legs, n, flex, b, credit) {
  const by = f => legs.slice().sort((x, y) => f(y) - f(x));
  const start = order => { const g = new Set(), s = []; for (const L of order) if (s.length < n && !g.has(L.gid)) { g.add(L.gid); s.push(L); } return s; };
  const worthy = by(L => L.p * L.m), byP = by(L => L.p), seen = new Set();
  // each pick swapped, one at a time, for whichever makes the slip best, until none does
  const climb = (s, now) => {
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < n; i++) {
        const used = new Set(s.filter((_, k) => k !== i).map(L => L.gid));
        for (const L of legs) {
          if (L === s[i] || used.has(L.gid)) continue;
          const was = s[i]; s[i] = L;
          const q = price(s, flex, b, credit);
          if (q.ev > now.ev + 1e-12) { now = q; again = true; } else s[i] = was;
        }
      }
    }
    return now;
  };
  const starts = [worthy, byP, by(L => L.p * L.m - 0.3 * L.p), by(L => -L.p)];
  for (const L of worthy.slice(1, 12)) starts.push([L].concat(worthy));   // (each of the best picks held in turn)
  let top = null, s0 = null;
  for (const order of starts) {
    const s = start(order), key = s.map(L => legs.indexOf(L)).sort().join();
    if (s.length < n) return null;
    if (seen.has(key)) continue;
    seen.add(key);
    let now = price(s, flex, b, credit);
    if (!now) return null;
    now = climb(s, now);
    if (!top || now.ev > top.ev + 1e-12) { top = now; s0 = s; }
  }
  // then two at a time, off the picks nearest the top: the swap one at a time can't see
  const near = [...new Set(worthy.slice(0, 24).concat(byP.slice(0, 6), byP.slice(-6)))];
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < n && !again; i++) for (let k = i + 1; k < n && !again; k++) {
      const used = new Set(s0.filter((_, j) => j !== i && j !== k).map(L => L.gid));
      for (const A of near) { if (again || used.has(A.gid)) continue;
        for (const B of near) { if (B.gid === A.gid || used.has(B.gid)) continue;
          const s = s0.slice(); s[i] = A; s[k] = B;
          const q = price(s, flex, b, credit);
          if (q.ev > top.ev + 1e-12) { top = climb(s, q); s0 = s; again = true; break; } } }
    }
  }
  return Object.assign({ legs: s0.slice().sort((x, y) => x.starts - y.starts), n, flex }, top);
}

// Each size's best, the best EV first. o: { boost, credit, min, max (picks), type: "standard" | "flex" | "both", long
// (picks under LONG too) }. A "pays 50x" boost names its own number of picks: min and max are both it.
const LONG = 0.25;   // under it a pick is a long shot: our fair on one is a few cents either way, which is most of its price
function best(legs, o) {
  const out = [], use = o.long ? legs : legs.filter(L => L.p >= LONG);
  for (let n = Math.max(2, o.min || 2); n <= Math.min(8, o.max || 8); n++)
    for (const flex of [false, true]) {
      if (flex ? o.type === "standard" || !o.type : o.type === "flex") continue;
      const s = bestOf(use, n, flex, o.boost || { kind: "none" }, o.credit);
      if (s) out.push(s);
    }
  return out.sort((x, y) => y.ev - x.ev);
}
const api = { STANDARD, FLEX, CREDIT, LONG, price, bestOf, best };
if (typeof module === "object" && module.exports) module.exports = api; else root.UDSLIP = api;
})(this);
