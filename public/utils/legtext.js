// One wording for every slip, leg and bet line, whichever board or book wrote it (Max, 12-3, Compare's Stafford rows:
// "U20.5 CMP · U214.5 PASS YDS", "under 21 completions · under 225 passing yards", "215+ passing yards · 21+
// completions · 32+ pass attempts", "32+ PASS ATT · KC -1.5": "make all of this consistent"). Novig's short style:
//   an Over     21+ CMP          (Kalshi's "21+ completions", a bet's "over 20.5 completions")
//   an Under    U20.5 CMP        (Kalshi's "under 21 completions", a bet's "under 20.5 completions")
//   a TD        1+ TD / U0.5 TD  ("anytime touchdown" / "no touchdown")
//   a moneyline NYK ML           ("NYK moneyline"; Max, 12-9)
//   a total     o44.5 1H         (Novig's "KC @ LAR 1H Over 44.5", Kalshi's "Over 44.5 1H")
//   a team total DAL TT o3.5     ("DAL team total Over 3.5"; Max, 12-9: "TT for "team total", o3.5 for over 3.5")
// Only what is shown: a row's own label, which bets and Kalshi's holdings are matched by, stays as the scanner wrote it.
// legText(s) is the text shown for s (a label "a · b", or one leg's text); needs nothing else on the page.
(function () {
  // longer names first, so "pts + reb + ast" is not read as "pts + reb"
  var WORD = [["pts + reb + ast", "PRA"], ["rush + rec yards", "RUSH+REC YDS"], ["steals + blocks", "STL+BLK"], ["receiving yards", "YDS"],
    ["passing yards", "PASS YDS"], ["rushing yards", "RUSH YDS"], ["pass attempts", "PASS ATT"], ["passing TDs", "PASS TD"], ["passing TD", "PASS TD"],
    ["pass yards", "PASS YDS"], ["rec yards", "YDS"], ["rush yards", "RUSH YDS"], ["pass att", "PASS ATT"], ["pass TD", "PASS TD"],
    ["interceptions", "INT"], ["completions", "CMP"], ["longest reception", "LONG REC"], ["receptions", "REC"], ["touchdowns", "TD"], ["pts + reb", "PTS+REB"], ["pts + ast", "PTS+AST"], ["reb + ast", "REB+AST"],
    ["carries", "CAR"], ["rebounds", "REB"], ["assists", "AST"], ["points", "PTS"], ["threes", "3PM"], ["steals", "STL"], ["blocks", "BLK"],
    // NHL: Kalshi's "1+ goal", "1+ assist", "2+ points" read as Novig's "1+ G", "1+ AST", "2+ PTS" (Max, 12-4, Compare's
    // Snuggerud + Holloway card: "Snuggerud 1+ goal · Holloway 1+ assist" over "Holloway 1+ AST · Snuggerud 1+ G": "Consistency
    // is important. These aren't. Goal vs G")
    ["shots on goal", "SOG"], ["saves", "SV"], ["goals", "G"], ["goal", "G"], ["assist", "AST"], ["point", "PTS"],
    ["PRA", "PRA"], ["TD", "TD"]];
  var AB = {}; WORD.forEach(function (w) { AB[w[0].toLowerCase()] = w[1]; });
  var ALT = WORD.map(function (w) { return w[0].replace(/\+/g, "\\+"); }).join("|");
  // Kalshi's milestones: "21+ completions" (over 20.5), "under 21 completions" (under 20.5)
  var MILE = new RegExp("\\b(under )?(\\d+)(\\+?) (" + ALT + ")(?![A-Za-z])", "gi");
  // a bet's or Pikkit's: "over 20.5 completions", "under 3.5 receptions", "over 0.5 TD"
  var OU = new RegExp("\\b(over|under) (\\d+(?:\\.\\d+)?) (" + ALT + ")(?![A-Za-z])", "gi");
  var ab = function (w) { return AB[String(w).toLowerCase()] || String(w).toUpperCase(); };
  var num = function (n) { return String(Math.round(n * 10) / 10); };
  function part(t) {
    t = String(t).trim()
      // a game's total: Novig's "KC @ LAR 1H Over 44.5" reads as Kalshi's "Over 44.5 1H"
      .replace(/^[A-Z]{2,4} @ [A-Z]{2,4}( 1H)? (Over|Under) (\d+(?:\.\d+)?)$/, function (m, h, s, n) { return s + " " + n + (h || ""); })
      .replace(/^(over|under) (\d+(?:\.\d+)?)( 1[HQ])?$/i, function (m, s, n, h) { return s.charAt(0).toLowerCase() + n + (h || ""); })
      .replace(/\bteam total (over|under) (\d+(?:\.\d+)?)/gi, function (m, s, n) { return "TT " + s.charAt(0).toLowerCase() + n; })
      .replace(/\bteam total\b/gi, "TT")
      .replace(/\bPTS\+REB\+AST\b/g, "PRA")
      .replace(/\bmoneyline\b/gi, "ML")   // (Max, 12-9: "ML = moneyline")
      .replace(/\banytime touchdown\b/gi, "1+ TD").replace(/\bno touchdown\b/gi, "U0.5 TD")
      .replace(/\b(no )?double-double\b/gi, function (m, no) { return no ? "No double-double" : "Double-double"; })
      .replace(OU, function (m, s, n, w) {
        var x = Number(n), under = /under/i.test(s);
        if (x % 1 === 0.5) return under ? "U" + num(x) + " " + ab(w) : num(x + 0.5) + "+ " + ab(w);
        return under ? m : "O" + num(x) + " " + ab(w);   // (a whole number under: Kalshi's milestone, read below)
      })
      .replace(MILE, function (m, under, n, plus, w) { return under ? "U" + num(Number(n) - 0.5) + " " + ab(w) : plus ? n + "+ " + ab(w) : m; });
    return t;
  }
  // One order for a slip's legs (the same legs came "32+ PASS ATT · 21+ CMP" from one book and "21+ CMP · 32+ PASS ATT"
  // from another): a teammate's leg ("Mahomes 23+ CMP" on Kelce's slip) first, then the player's own by stat, then
  // the game's lines. Legs of the same rank keep their order.
  // NHL's goal comes before its points and assists, so a goal with a linemate's assist reads "Snuggerud 1+ G · Holloway 1+ AST"
  // from either book.
  var ORDER = ["PASS ATT", "CMP", "PASS YDS", "PASS TD", "INT", "CAR", "RUSH YDS", "RUSH+REC YDS", "REC", "YDS", "LONG REC", "TD",
    "SV", "G", "SOG", "PTS", "REB", "AST", "3PM", "PRA", "PTS+REB", "PTS+AST", "REB+AST", "STL", "BLK", "STL+BLK", "Double-double", "No double-double"];
  var NAME = /^(?=[A-Z][A-Za-z'.-]*[a-z])[A-Z][A-Za-z'.-]+ /, NAMED = /^(?=[A-Z][A-Za-z'.-]*[a-z])[A-Z][A-Za-z'.-]+ (?=\S*\d)/;
  function rank(t) {
    // a game line: a team's (ML, spread, TT) before the game's total, so the same two legs never flip (Max, 12-9, Compare's
    // DET @ NJ card: "DET Red Wings -1.5 · o5.5" over "o5.5 · NJ Devils -1.5": "make them consistent. Team, O/U. it flip flops")
    if (/^(Over|Under) \d|^[ou]\d/.test(t)) return 1010;
    if (/moneyline|\bML\b|team total|\bTT\b|^[A-Z]{2,4} [+-]\d/.test(t)) return 1000;
    // a name may have a capital inside it (McDavid, DeBrusk, LaVine), but has a small letter (a team's "KC" is not one)
    var mate = NAME.test(t) && !/^(Over|Under|Double|No|Yes) /.test(t) ? 0 : 100;
    var st = t.replace(NAMED, "").replace(/^(U?\d+(?:\.\d+)?\+?|O\d+(?:\.\d+)?) /, "");
    var i = ORDER.indexOf(st);
    return mate + (i < 0 ? 50 : i);
  }
  window.legRank = function (t) { return rank(part(t)); };
  // Kept by its words (a page's redraw asks for the same slips' words many times over; Max, 12-12: "Slow today")
  var SEEN = new Map();
  window.legText = function (s) {
    if (s == null) return "";
    s = String(s);
    var v = SEEN.get(s);
    if (v === undefined) { if (SEEN.size > 20000) SEEN.clear(); v = legText0(s); SEEN.set(s, v); }
    return v;
  };
  // legShow(s): a slip's words as a page shows them, from legText's (Max, 12-17, the Novig tab's rows, "30+ PASS ATT ·
  // 21+ CMP · LA Chargers +10.5" on three lines: "The bet looks a little crowded over there. And I don't like the all
  // caps. 30+ PA, 21+ CMP, LAC +10.5 ... 65+ rush yards, 1+ TD"). A comma between legs; a stat that was two words in
  // capitals is said short or in small letters (ATT: Max, 12-17, "Should be CMP & ATT"; it was PA; pass yards, rush yards, rec yards, pass TD); a stat's own short
  // name stays (CMP, TD, PTS, REB). Shown only: legText's words are what slips are matched and ordered by.
  // (later, with a line to each leg: "Might as well spell out attempts and completions?": "30+ attempts", "21+ completions")
  var SHOW = [[/\bRUSH\+REC YDS\b/g, "rush+rec yards"], [/\bREC YDS\b/g, "rec yards"], [/\bPASS ATT\b/g, "attempts"], [/\bCMP\b/g, "completions"], [/\bPASS YDS\b/g, "pass yards"], [/\bRUSH YDS\b/g, "rush yards"],
    [/\bPASS TD\b/g, "pass TD"], [/\bYDS\b/g, "rec yards"],
    [/(\d+)(\+?) LONG REC\b/g, "$1$2 yd longest catch"]];
  window.legShow = function (s) {
    var t = String(s == null ? "" : s);
    SHOW.forEach(function (w) { t = t.replace(w[0], w[1]); });
    return t.split(" · ").join(", ");
  };
  // A bet's legs under a player's card, as that card's slips word them: the card's player's name taken off each leg, then
  // the one order (Max, 12-16, a bet under Khaman Maluach's card read "Khaman Maluach 2+ AST · Khaman Maluach 5+ PTS"
  // over slips reading "10+ PTS · 1+ STL": "Worded weird"). who: the card's player. A card of two players ("A + B") or a
  // game ("A @ B") keeps the names. The name is matched without accents or case, whole or by the last name alone.
  var bare = function (t) { return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim(); };
  window.legTextOn = function (s, who) {
    var w = bare(who);
    if (!w || / \+ | @ | vs?\.? /.test(w)) return window.legText(s);   // (" v ": a soccer match, 12-17: "Dortmund O4.5 corners" lost its club under "RB Leipzig v Dortmund")
    // (his last name without "III" or "Jr.": a bet on Kenneth Walker III and his quarterback says "Walker 3+ REC")
    var last = w.split(/\s+/).filter(function (x, i) { return !i || !/^(jr|sr|ii|iii|iv|v)\.?$/.test(x); }).pop();
    return window.legText(String(s == null ? "" : s).split(" · ").map(function (t) {
      var b = bare(t), cut = b.indexOf(w + " ") === 0 ? w.length + 1 : b.indexOf(last + " ") === 0 && last !== w ? last.length + 1 : 0;
      if (cut && !/^(u|o|over |under )?\d|^(no )?double-double/.test(b.slice(cut))) cut = 0;   // (only a stat after it: "James Harden 20+ PTS" stays on LeBron James's card)
      // (cut off the plain copy: a name with accents is longer in the leg's own letters, the stat after it is not)
      return cut ? t.trim().normalize("NFD").replace(/[̀-ͯ]/g, "").slice(cut) : t;
    }).join(" · "));
  };
  function legText0(s) {
    var ps = String(s).split(" · ").map(part);
    return ps.map(function (t, i) { return [rank(t), i, t]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; })
      .map(function (x) { return x[2]; }).join(" · ");
  }
  // An NHL teammates slip's note on tonight's lines (row.tonight, written by nhl_tonight.py: "F2 tonight · Daily Faceoff,
  // 5h ago (Andre Leal)"; Max, 12-5: "They play together?"). {text, full, ok}: text is short for under the slip, full
  // the whole note for its title (with the r moved to tonight's share of ice time together, scan.nhl_share_r:
  // a pair new to its line, 12-22, says "new line": builds.nhl_mate_slip;
  // "r +0.38 → +0.12, 21% of ice time together tonight (usually 63%)"). ok (row.tonight_ok) is false when the pair was not judged: the lines were not read,
  // or a forward with a defenceman not on one power-play unit (kept as before). null: no note.
  window.nhlTonight = function (c) {
    if (!c || !c.tonight) return null;
    var full = String(c.tonight), head = full.split(" · ")[0];
    var ok = c.tonight_ok === undefined ? / tonight/.test(head) : c.tonight_ok === true;
    var text = /^(F|D|PP)\d/.test(head) && / tonight/.test(head) ? head.replace(/ \(.*\)/, "").replace(/ tonight.*$/, "").replace(/ \+ /g, "+") + (ok ? " tonight" : " tonight?") +
      (/game-time/.test(full) ? " (GTD)" : "") + (/new line:/.test(full) ? " · new line" : "") : "lines ?";
    return { text: text, full: full, ok: ok };
  };
})();
