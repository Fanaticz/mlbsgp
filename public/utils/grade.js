// A play's rating, A+ to F, on every book tab and Compare (Max, 12-18: "Can we come up with a play rating? A+, B-, etc
// Based on liquidity, ev%, bankroll growth"). Shown only: it moves no fair value, EV, stake or ranking.
//
// The base grade is bankroll growth: the expected log growth of the bankroll at the slip's quarter Kelly stake, which
// is about edge² / (payout − 1). It holds the EV%, the odds and the stake in one number, whatever the viewer's unit.
// 3.5 hundredths of a percent of the bankroll is a B; each step up or down is 1.45 times that.
// Then notches up or down for how far the number can be trusted (each a line in the open slip):
//   fair     each leg's fair off three exchanges: up. Off one book alone: down. A leg moved off another line, or a
//            wide book: down.
//   liq      the dollars on the books behind the thinnest leg's fair (Max, 12-18: "Can we add liquidity $$ as
//            adjustment"): each counted book's thinner side, the whole book within 15c of its top ("Count deeper, the
//            whole thing"; an order far from the top is not counted: "People often put dumb money on the end, let's
//            ignore that"). $3,000 or more up, under $750 down, under $200 down a whole notch.
//   r        how much of the EV is the correlation's. The lift (the joint over the legs multiplied) is cut by 15%
//            (less with many games behind the r, more with few; less the stronger the r, by 1 - r²: a strong r is
//            a surer one); the share of the EV that is left decides. An r of 0.7 or more: no notch.
//   start    a game far off: its fair is shaky (Max, 12-18: "Minn play is a day out. So FV shakey").
//   trend    the slip's fair moving against the bet in the last hour (server.js nvTrend): down. With it: up.
//   books    the sportsbooks' no-vig price on a leg (utils/legbooks.js; shown, not in the fair) beside our fair
//            (Max, 12-18: "if FV from book matches, another indicator"): they agree, up; they say less likely, down.
// Not in it: the price's age (Max, 12-18: "I don't want price age. That'll change constantly"), how many makers answered
// (Max, 12-18: "I don't care about makers thing. Remove that") and the room left on a name (the viewer's position, not
// the play).
//
// playGrade(c, o) -> { g: "B+", i: 7, s: 7.4 (the score the letter is cut from: the Sort control's Grade), bp: growth in 1/100 %, parts: [{ k, d, why }] } or null where the slip has no
// price or fair. c: the row (legs, r, starts, tr ...). o: { p: fair chance, x: decimal price, now: ms }.
// gradeBadge(g) / gradeBox(g): the row's pill and the open slip's lines. Plain script; also loads in Node (the check).
(function (root) {
  var LADDER = ["F", "D", "C−", "C", "C+", "B−", "B", "B+", "A−", "A", "A+"];
  var B_BP = 3.5, STEP = 1.45;          // a B's growth (1/100 % of the bankroll), and a step's ratio
  var EXCH = { novig: 1, kalshi: 1, polymarket: 1, prophetx: 1 };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) { return "&#" + ch.charCodeAt(0) + ";"; }); };
  var num = function (v) { return typeof v === "number" && isFinite(v); };

  // Growth at quarter Kelly, in 1/100 % of the bankroll.
  function growthBp(p, x) {
    var ev = p * x - 1, f = 0.25 * ev / (x - 1);
    if (!(ev > 0) || !(f > 0 && f < 1)) return 0;
    return 1e4 * (p * Math.log(1 + f * (x - 1)) + (1 - p) * Math.log(1 - f));
  }
  // The books' average no-vig chance of the leg's side, off its note (as legbooks.js reads it), or null.
  function bookChance(L) {
    var s = L && (L.sharp && typeof L.sharp === "object" ? L.sharp : L.obk);
    if (!s || typeof s !== "object" || !s.fv) return null;
    var i = (L.side || (L.yes === false || L.sell ? "under" : "over")) === "under" ? 1 : 0, sum = 0, n = 0;
    Object.keys(s.fv).forEach(function (b) { var q = s.fv[b] && s.fv[b][i]; if (q > 0 && q < 1) { sum += q; n++; } });
    return n ? { q: sum / n, n: n } : null;
  }

  function playGrade(c, o) {
    o = o || {};
    var p = o.p, x = o.x;
    if (!c || !(p > 0 && p < 1) || !(x > 1)) return null;
    var ev = p * x - 1, bp = growthBp(p, x), parts = [], legs = Array.isArray(c.legs) ? c.legs : [];
    var add = function (k, d, why) { parts.push({ k: k, d: d, why: why }); };
    if (!(ev > 0)) return { g: "F", i: 0, s: -1, bp: 0, parts: [{ k: "growth", d: 0, why: "Under fair value at this price" }] };
    var base = 6 + Math.log(bp / B_BP) / Math.log(STEP);
    add("growth", 0, "Growth " + bp.toFixed(1) + " (EV " + (ev >= 0 ? "+" : "") + (100 * ev).toFixed(1) + "% at " + x.toFixed(2) + "x): " + LADDER[Math.max(1, Math.min(10, Math.floor(base)))] + " before the rest");

    // fair: the fewest exchanges behind any leg (Pinnacle's no-vig price, soccer's, counts as two; the sportsbooks' as one)
    var cnt = legs.map(function (L) { var b = Array.isArray(L.fvb) ? L.fvb : [];
      return b.reduce(function (a, k) { return a + (EXCH[k] ? 1 : k === "pinnacle" ? 2 : k === "books" ? 1 : 0); }, 0); });
    var known = legs.length && legs.some(function (L) { return Array.isArray(L.fvb); });
    if (known) {
      var m = Math.min.apply(null, cnt);
      if (m >= 3) add("fair", 0.5, "Every leg's fair off three books or more");
      else if (m === 2) add("fair", 0, "Every leg's fair off two books or more");
      else add("fair", -1, "A leg's fair is off one book alone");
    }
    if (c.model || legs.some(function (L) { return L.from != null; })) add("fair", -1, legs.some(function (L) { return L.from != null; }) && legs.every(function (L) { return L.from == null || (Array.isArray(L.own) && L.own.length); }) ? "A leg's fair is off its own wide book" : "A leg's fair is moved off another line");
    else if (c.rough) add("fair", -0.5, "A leg's book is wide");

    // liquidity: the dollars behind the thinnest leg's fair (L.liq: server.js nvLegLiq, the counted books' thinner sides)
    var liqs = legs.map(function (L) { return L.liq; }).filter(function (v) { return num(v) && v >= 0; });
    if (liqs.length) {
      var lq = Math.min.apply(null, liqs), usd = "$" + Math.round(lq).toLocaleString("en-US");
      add("liq", lq >= 3000 ? 0.5 : lq >= 750 ? 0 : lq >= 200 ? -0.5 : -1,
        (lq >= 3000 ? "Deep books: " : lq >= 750 ? "" : "Thin books: ") + "about " + usd + " behind " + (liqs.length > 1 ? "the thinnest leg's fair" : "a leg's fair"));
    }

    // r: the EV left with part of the correlation's lift taken away
    var prod = legs.reduce(function (a, L) { return a * (L.p > 0 && L.p < 1 ? L.p : NaN); }, 1);
    if (legs.length > 1 && prod > 0 && !c.forced) {
      var lift = p / prod, n = Number(c.games);
      var cut = n > 0 ? Math.max(0.05, Math.min(0.25, 1.5 / Math.sqrt(n))) : 0.15;
      // A strong r is a surer r (Max, 12-18, McCain's points with his threes at r +0.81: "that's about as strong of
      // correlation you can get. Idk if it should be dinged"): an r's error shrinks as 1 - r², so the cut does too.
      // At r 0.3 or under it is the whole cut; at 0.81 about a third of it; never under 3%. And an r of 0.7 or more
      // costs nothing (Max, 12-18: "take the ding off for strong r"): the thin edge is already in the growth.
      var strong = false;
      var rs = [c.rs, c.pair_rs].filter(function (a) { return Array.isArray(a) && a.length && a.every(num); })[0] || (num(c.r) ? [c.r] : []);
      if (rs.length) {
        var sure = rs.reduce(function (a, v) { return a + (1 - Math.min(1, v * v)); }, 0) / rs.length;
        cut = Math.max(0.03, cut * Math.min(1, sure / 0.91));
        strong = sure <= 0.51;
      }
      var ev2 = (1 + ev) * Math.exp(-cut * Math.abs(Math.log(lift))) - 1, kept = ev2 / ev;
      var d = kept >= 0.75 ? 0 : kept >= 0.5 ? -0.5 : kept >= 0.25 ? -1 : kept > 0 ? -1.5 : -2;
      if (strong) d = 0;
      add("r", d, strong ? "A strong correlation: no notch" : d === 0 ? "The EV barely leans on the correlation" :
        "The EV leans on the correlation: " + (ev2 >= 0 ? "+" : "") + (100 * ev2).toFixed(1) + "% with " + Math.round(100 * cut) + "% of its lift gone");
    }

    // start: how far off the game is
    var h = num(c.starts) && c.starts > 0 && num(o.now) ? (c.starts - o.now) / 3.6e6 : null;
    if (h != null && h > 6) add("start", h > 30 ? -1.5 : h > 16 ? -1 : -0.5, "Starts in " + (h >= 48 ? Math.round(h / 24) + " days" : Math.round(h) + " hours") + ": the fair is shakier this far out");

    // trend: the slip's fair against an hour ago, else a leg's
    var t = c.tr;
    if (t && t.j > 0 && t.j < 1 && p !== t.j) add("trend", p < t.j ? -1 : 0.5, p < t.j ? "Its fair is moving against the bet" : "Its fair is moving with the bet");
    else if (legs.some(function (L) { return L.tr && L.tr.p > 0 && L.p < L.tr.p; })) add("trend", -0.5, "A leg's fair is moving against the bet");

    // books: the sportsbooks' price on each leg beside our fair, in points of chance (books less ours)
    var diffs = [];
    legs.forEach(function (L) { var b = bookChance(L); if (b && L.p > 0 && L.p < 1) diffs.push(100 * (b.q - L.p)); });
    if (diffs.length) {
      var worst = Math.min.apply(null, diffs), all = diffs.length === legs.length;
      if (worst <= -6) add("books", -1.5, "The other books have a leg " + (-worst).toFixed(1) + " points less likely than our fair");
      else if (worst <= -3) add("books", -1, "The other books have a leg " + (-worst).toFixed(1) + " points less likely than our fair");
      else if (all) add("books", 0.5, "The other books' prices match our fair on every leg");
      else add("books", 0, "The other books' prices match our fair on the legs they post");
    }

    var score = base + parts.reduce(function (a, q) { return a + q.d; }, 0);
    var i = Math.max(1, Math.min(10, Math.floor(score + 1e-9)));
    return { g: LADDER[i], i: i, s: Math.max(1, Math.min(10.99, score)), bp: bp, parts: parts };   // s: the score before it is cut to a letter (the Grade sort)
  }

  var cls = function (g) { return g.i >= 8 ? "ga" : g.i >= 5 ? "gb" : g.i >= 2 ? "gc" : "gd"; };
  var sign = function (d) { return d > 0 ? "+" + d : d < 0 ? "−" + Math.abs(d) : ""; };
  // The row's pill. Its hover says every line.
  function gradeBadge(g) {
    if (!g) return "";
    var tip = "Play rating " + g.g + ". " + g.parts.map(function (q) { return q.why + (q.d ? " (" + sign(q.d) + ")" : ""); }).join(". ") + ".";
    return ' <span class="grd ' + cls(g) + '" title="' + esc(tip) + '">' + g.g + "</span>";
  }
  // The open slip's line: the grade; a tap opens what moved it (kept open across redraws: root.GRADEOPEN).
  function gradeBox(g) {
    if (!g) return "";
    return '<details class="grdbox"' + (root && root.GRADEOPEN ? " open" : "") + ' ontoggle="window.GRADEOPEN=this.open"><summary><span class="grd big ' + cls(g) + '">' + g.g + "</span><b>Play rating</b><small>why</small></summary>" +
      g.parts.map(function (q) { return '<div class="grdl"><span>' + esc(q.why) + "</span>" + (q.d ? '<b class="' + (q.d > 0 ? "up" : "dn") + '">' + sign(q.d) + "</b>" : "<b></b>") + "</div>"; }).join("") + "</details>";
  }

  var api = { playGrade: playGrade, gradeBadge: gradeBadge, gradeBox: gradeBox, growthBp: growthBp };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) { root.playGrade = playGrade; root.gradeBadge = gradeBadge; root.gradeBox = gradeBox; }
})(typeof window !== "undefined" ? window : null);
