// A Kalshi parlay's legs as a bettor says them (Max, 12-31, the Parlays tab: "What does 1+ mean? And just say Lakers -3.5 vs
// whetever this is"). Kalshi's title gives "yes Los Angeles L wins by over 3.5 points" and "yes Jamal Murray: 1+", with no
// stat and no league; the leg's own market has both ("KXNBA3PT-26DEC31DENMIN-DENJMURRAY27-1"). So:
//   Lakers -3.5 · Jamal Murray 1+ 3PM · UCLA ML · Chiefs/Chargers u66.5 · Cavaliers TT u135.5 · Lakers 1H ML · BTC above $50,703
// A No is turned round: a spread's is the other side's plus, an Over's the under, a 6+'s U5.5. Words as utils/legtext.js has them.
// parlayLegs(title, tk, games): [{ text, lg, prot }], tk the markets as parlay-tracker/tracker.ts writes them ("-" before a No). games: who plays
// in each (the tracker's: { "NCAAFGAME-26DEC31FLANEB": { FLA: "Florida", NEB: "Nebraska" } }); without it a side is its code. A leg this
// does not know stays in Kalshi's words. For the page and the phone alerts (server.js nvParlayPush); nothing is priced off it.
(function () {
  var TEAMS = typeof require === "function" ? require("./teamnames.js") : window.TEAM_FULL;
  // Kalshi's name for a league: [the tag shown, the table of teams, can end level]
  var LG = { NCAAWB: ["WCBB"], NCAAMB: ["CBB"], NCAAF: ["CFB"], WNBA: ["WNBA"], NBA: ["NBA", "nba"], NFL: ["NFL", "nfl", 1], NHL: ["NHL", "nhl"], MLB: ["MLB"], EFLCHAMPIONSHIP: ["EFL", "", 1], EPL: ["EPL", "", 1],
    LALIGA: ["La Liga", "", 1], LIGUE1: ["Ligue 1", "", 1], SERIEA: ["Serie A", "", 1], BUNDESLIGA: ["Bundesliga", "", 1], SAUDIPL: ["Saudi", "", 1], ALEAGUE: ["A-League", "", 1], MLS: ["MLS", "", 1], UCL: ["UCL", "", 1],
    CBA: ["CBA"], KBL: ["KBL"], BBL: ["BBL"], ITFW: ["ITF"], ITF: ["ITF"], ATPCHALLENGER: ["ATP"], ATP: ["ATP"], WTA: ["WTA"], UNITEDCUP: ["Tennis"],
    JBLEAGUE: ["B League"], SCOTTISHPREM: ["Scotland", "", 1], UAEPL: ["UAE", "", 1], MYSL: ["Malaysia", "", 1], LALIGA2: ["La Liga 2", "", 1], EFLL1: ["EFL L1", "", 1], EFLL2: ["EFL L2", "", 1], ENGNL: ["England", "", 1], WT20: ["T20"], DARTS: ["Darts"] };
  var STAT = { PTS: "PTS", REB: "REB", AST: "AST", "3PT": "3PM", STL: "STL", BLK: "BLK", PRA: "PRA", PR: "PTS+REB", PA: "PTS+AST", RA: "REB+AST", STOCK: "STL+BLK", TD: "TD", REC: "REC", RECYDS: "REC YDS", RSHYDS: "RUSH YDS",
    RSHATT: "CAR", RRYDS: "RUSH+REC YDS", PASSYDS: "PASS YDS", PASSTDS: "PASS TD", PASSINT: "INT", PASSCOMP: "CMP", PASSATT: "PASS ATT", LONGREC: "LONG REC", GOAL: "G", SAVE: "SV", SOG: "SOG" };
  var KIND = Object.keys(STAT).concat(["2D", "3D", "GAME", "EXACTMATCH", "MATCH", "DOUBLES", "GTOTAL", "SPREAD", "TEAMTOTAL", "TOTAL", "BTTS"]).sort(function (a, b) { return b.length - a.length; });
  var SER = new RegExp("^KX(" + Object.keys(LG).sort(function (a, b) { return b.length - a.length; }).join("|") + ")(1H|2H|[1-4]Q|[1-3]P)?(" + KIND.join("|") + ")?(PROT)?$");
  // a league not listed: its own name for the tag, and it may end level
  var ANY = new RegExp("^KX([A-Z0-9]+?)(1H|2H|[1-4]Q|[1-3]P)?(GAME|MATCH|DOUBLES|SPREAD|TEAMTOTAL|TOTAL|BTTS)(PROT)?$");
  function team(table, code) {
    var T = (table && TEAMS[table]) || {};
    for (var k in T) if (k.split(" ").indexOf(code) >= 0) return T[k].replace(/^\S+ /, "");
    return "";
  }
  // "LACCLE" -> ["LAC", "CLE"]: by the league's own codes, else three and three, else as it came
  function sides(table, g) {
    g = g.replace(/^\d{2}[A-Z]{3}\d{2}/, "").replace(/^\d{4}/, "");
    if (table) for (var i = 2; i <= 4; i++) if (team(table, g.slice(0, i)) && team(table, g.slice(i))) return [g.slice(0, i), g.slice(i)];
    return g.length === 6 ? [g.slice(0, 3), g.slice(3)] : [g];
  }
  // what a 15-minute market is on, and its strike short enough to read: $50,703, $467.43, $0.04680
  var ON = { INX: "S&P 500", NDX: "Nasdaq", "2YRRATE": "2Y yield", "5YRRATE": "5Y yield", "10YRRATE": "10Y yield", "30YRRATE": "30Y yield", GOLD: "Gold", SILVER: "Silver", PALLADIUM: "Palladium", PLATINUM: "Platinum", BRENT: "Brent oil", WTI: "WTI oil", NATGAS: "Nat gas" };
  function strike(s) {
    var v = Number(s.replace(/[$,%]/g, "")); if (!(v > 0)) return s;
    return (s[0] === "$" ? "$" : "") + (v >= 1000 ? Math.round(v).toLocaleString("en-US") : v >= 1 ? v.toFixed(2) : v.toPrecision(4)) + (/%$/.test(s) ? "%" : "");
  }
  // The kinds whose Kalshi title is a name or a number alone, "Derrick Henry", "Miami", "Everton: 4+" (Max, 1-1, of legs that left out what they were: "What is this"): the market's own name says what.
  var ODD = new RegExp("^KX(" + Object.keys(LG).sort(function (a, b) { return b.length - a.length; }).join("|") + ")(TEAMFIRSTTD|FIRSTTDTEAM|FIRSTTD|FIRSTGOAL|RACE|TCORNERS|CORNERS|F10G|OT)(PROT)?$");
  // Who plays, off Kalshi's own name of the game ("Arizona at Iowa St.", combo_ids.py), for the legs that name one team or none: names(tk, "Arizona at Iowa St.") -> { key, T } as games has it
  // ({ ARIZ: "Arizona", ISU: "Iowa St." }), or null. The codes run together in a ticker ("ARIZISU"): cut where the leg's own side says, else where each half best spells its team.
  function names(tk, title) {
    var p = String(tk).replace(/^-/, "").split("-"), m = SER.exec(p[0]) || ODD.exec(p[0]) || ANY.exec(p[0]), two = /^(.+?) (?:at|vs\.?) (.+)$/.exec(title || ""), g, c, i, best = -1, at = 0, n, T = {};
    if (!m || !two || !p[1]) return null;
    g = p[1].replace(/^\d{2}[A-Z]{3}\d{2}/, "").replace(/^\d{4}/, ""); c = (p[2] || "").replace(/\d+$/, "");
    if (c.length > 1 && g.length - c.length > 1 && (g.indexOf(c) === 0) !== (g.slice(-c.length) === c)) at = g.indexOf(c) === 0 ? c.length : g.length - c.length;
    else {
      var spells = function (code, name) { var s = name.toUpperCase().replace(/[^A-Z0-9]/g, ""), j = 0, k = 0; for (; k < code.length; k++) { var x = s.indexOf(code[k], j); if (x < 0) break; j = x + 1; } return k / code.length + (s[0] === code[0] ? 0.5 : 0); };
      for (i = 2; i <= g.length - 2; i++) { n = spells(g.slice(0, i), two[1]) + spells(g.slice(i), two[2]) - Math.abs(2 * i - g.length) / 100; if (n > best) { best = n; at = i; } }
    }
    if (!at || g.slice(0, at) === g.slice(at)) return null;
    T[g.slice(0, at)] = two[1]; T[g.slice(at)] = two[2];
    return { key: m[1] + "GAME-" + p[1], T: T };
  }
  function special(p, t, no, games) {
    var m = ODD.exec(p[0]), L, g, T, two, both, x, nm, end, own;
    if (!m) return null;
    L = LG[m[1]]; T = (games && games[m[1] + "GAME-" + p[1]]) || {}; two = Object.keys(T); g = sides(L[1], p[1]);
    if (two.length === 2) g = p[1].indexOf(two[1]) > p[1].indexOf(two[0]) ? two : [two[1], two[0]];
    nm = function (k) { return team(L[1], k) || T[k] || ""; };
    both = g.length === 2 && nm(g[0]) && nm(g[1]) ? nm(g[0]) + "/" + nm(g[1]) : g.join("-");
    if (m[2] === "FIRSTTD" || m[2] === "FIRSTGOAL") end = t + (no ? " not" : "") + (m[2] === "FIRSTTD" ? " first TD" : " first goal");
    else if (m[2] === "TEAMFIRSTTD") end = t + (no ? " not" : "") + " first " + (nm(p[2]) || p[2]) + " TD";
    else if (m[2] === "FIRSTTDTEAM") end = (nm(p[2]) || t) + (no ? " not" : "") + " first TD";
    else if (m[2] === "RACE") { own = p[3] || ""; if (!own || !(Number(p[2]) > 0)) return null; end = (nm(own) || t) + (no ? " not" : "") + " first to " + p[2]; }
    else if (m[2] === "TCORNERS") { if (!(x = /^(.+): (\d+)\+$/.exec(t))) return null; end = x[1] + " " + (no ? "U" + (x[2] - 0.5) : x[2] + "+") + " corners"; }
    else if (m[2] === "CORNERS") { if (!(x = /^(\d+)\+ corners$/i.exec(t))) return null; end = both + " " + (no ? "U" + (x[1] - 0.5) : x[1] + "+") + " corners"; }
    else if (m[2] === "F10G") end = both + (no ? " no" : "") + " goal in first 10 min";
    else end = both + (no ? " no" : "") + " overtime";
    return { text: end, lg: L[0], prot: !!m[3] };
  }
  function leg(said, tk, games) {
    var no = /^no /.test(said), t = said.replace(/^(yes|no) /, ""), was = { text: (no ? "No: " : "") + t, lg: "", prot: false };
    if (!tk || (tk[0] === "-") !== no) return was;
    var p = tk.replace(/^-/, "").split("-"), c = /^KX([A-Z0-9]+)15M$/.exec(p[0]), n = /(\d+(?:\.\d+)?)/.exec(t.replace(/^.*(?:over|than|:) (?=\d)/, "")), m = SER.exec(p[0]) || ANY.exec(p[0]);
    if (c) { var at = /^Target (?:Price|Yield): (\S+)$/i.exec(t); return at ? { text: (ON[c[1]] || c[1]) + (no ? " below " : " above ") + strike(at[1]), lg: "15 min", prot: false } : was; }
    if (/^KX(ATP|WTA|ITFW?|ATPCHALLENGER)SETWINNER$/.test(p[0]) && p.length === 4) return { text: t + (no ? " to lose set " : " to win set ") + p[2], lg: LG[p[0].slice(2, -9)][0], prot: false };
    var s1 = !m && p.length >= 3 && special(p, t, no, games); if (s1) return s1;
    var coin = /^KX(BTC|ETH|SOL|XRP|DOGE|BNB)D?$/.exec(p[0]), up = /^(\$[\d.,]+) or above$/i.exec(t), h = /^\d\d[A-Z]{3}\d\d(\d\d)$/.exec(p[1] || "");
    if (coin && up) return { text: coin[1] + (no ? " below " : " above ") + up[1] + (h ? ", " + (h[1] % 12 || 12) + (h[1] < 12 ? " AM" : " PM") + " ET" : ""), lg: "Crypto", prot: false };
    if (/^KXRAIN/.test(p[0])) return { text: (no ? "No rain in " : "Rain in ") + t, lg: "", prot: false };
    if (!m || p.length < 3) return was;
    var L = LG[m[1]] || [m[1], "", 1], per = m[2] ? m[2] + " " : "", kind = m[3] || (per ? "GAME" : ""), out = { text: "", lg: L[0], prot: !!m[4] }, g = sides(L[1], p[1]), code = p[2].replace(/\d+$/, "");
    var T = (games && games[m[1] + "GAME-" + p[1]]) || {}, two = Object.keys(T), name = function (k) { return team(L[1], k) || T[k] || ""; };
    if (two.length === 2) g = p[1].indexOf(two[0] + two[1]) > 0 || p[1].indexOf(two[1]) > p[1].indexOf(two[0]) ? two : [two[1], two[0]];
    var nick = team(L[1], code), other = g.length === 2 ? name(g[0] === code ? g[1] : g[1] === code ? g[0] : "") : "";
    var both = g.length === 2 && name(g[0]) && name(g[1]) ? name(g[0]) + "/" + name(g[1]) : g.join("-");
    var num = n ? Number(n[1]) : NaN, x;
    if (kind === "EXACTMATCH") return { text: (no ? "No: " : "") + t, lg: L[0], prot: false };   // ("Ben Shelton wins 2-0")
    if (kind === "GTOTAL") { if (!(num > 0)) return was; return { text: both + " " + (no ? "u" : "o") + num + " games", lg: L[0], prot: false }; }
    if (kind === "GAME" || kind === "MATCH" || kind === "DOUBLES") {
      if (per) t = t.replace(/ wins (?:the )?(?:1st|2nd) Half$/i, "");   // (soccer's: "Leeds United wins 1st Half")
      if (/^(tie|draw)( (1st|2nd) half)?$/i.test(t)) out.text = (no ? "No " : "") + per + "tie, " + both;
      else if (!no) out.text = (nick || t) + " " + per + "ML";
      else out.text = !per && !L[2] ? (other ? other + " ML" : t + " to lose") : (nick || t) + " not to win" + (per ? " " + per.trim() : "");
    } else if (kind === "SPREAD") {
      if (!(x = /^(.+) wins\b.* by (?:over|more than) \d/.exec(t)) || !(num > 0)) return was;
      out.text = !no ? (nick || x[1]) + " " + per + "-" + num : other ? other + " " + per + "+" + num : per + "+" + num + " vs " + (nick || x[1]);
    } else if (kind === "TOTAL") { if (!(num > 0)) return was; out.text = both + " " + per + (no ? "u" : "o") + num; }
    else if (kind === "TEAMTOTAL") { if (!(num > 0) || !(x = /^(.+?) over \d/i.exec(t))) return was; out.text = (nick || x[1]) + " " + per + "TT " + (no ? "u" : "o") + num; }
    else if (kind === "BTTS") out.text = (no ? "No " : "") + per + "BTTS, " + both;
    else if (kind === "2D" || kind === "3D") out.text = t.replace(/:.*$/, "") + (no ? " no " : " ") + (kind === "2D" ? "double-double" : "triple-double");
    else if (STAT[kind] && (x = /^(.+): (\d+)\+$/.exec(t))) out.text = x[1] + " " + per + (no ? "U" + (x[2] - 0.5) : x[2] + "+") + " " + STAT[kind];
    else return was;
    return out;
  }
  function parlayLegs(title, tk, games) {
    var L = title ? String(title).split(/,(?=(?:yes|no) )/) : [], K = tk ? String(tk).split(",") : [];
    return L.map(function (s, i) { return leg(s, K.length === L.length ? K[i] : "", games); });
  }
  // A leg whose Kalshi title is not read yet, off its ticker alone (Max, 12-31, of the Bettors page listing "KXNBASPREAD-26DEC31DENMIN-MIN13":
  // "Fix this"): a line's number is half a point over it (LAL4 is by over 3.5), a player his initial and last name (BALMANDREWS89-2: M. Andrews 2+ REC).
  function unread(tk, games) {
    var no = tk[0] === "-", p = tk.replace(/^-/, "").split("-"), m = SER.exec(p[0]) || ANY.exec(p[0]), L = (m && LG[m[1]]) || [m ? m[1] : ""], t = "", g, code, num, kind, T, k;
    if (m && p.length >= 3) {
      T = (games && games[m[1] + "GAME-" + p[1]]) || {}; g = sides(L[1], p[1]); kind = m[3] || "GAME"; code = p[2].replace(/\d+$/, ""); num = (/(\d+)$/.exec(p[2]) || [])[1] - 0.5;
      if (/^(GAME|MATCH|DOUBLES)$/.test(kind)) t = code === "TIE" ? "tie" : T[p[2]] || p[2];
      else if (kind === "SPREAD") t = (T[code] || code) + " wins by over " + num + " points";
      else if (kind === "TOTAL" || kind === "GTOTAL") t = "Over " + num + " points";
      else if (kind === "TEAMTOTAL") t = (T[code] || code) + " over " + num + " points";
      else if (kind === "BTTS") t = "Both teams to score";
      else if (g.length === 2 && (k = g.filter(function (x) { return code.indexOf(x) === 0 && code.length > x.length + 2; })[0])) {
        code = code.slice(k.length); t = code[0] + ". " + code[1] + code.slice(2).toLowerCase() + ": " + (p[3] || "1") + "+";
      }
    }
    var out = t && leg((no ? "no " : "yes ") + t, tk, games);
    return out && out.lg ? out : { text: "Name loading", lg: L[0] || "", prot: false };
  }
  // The game a leg is on, "Suns @ Lakers" (a ticker has the visitors first); "" where its teams can't be told apart
  parlayLegs.game = function (tk, games) {
    var p = String(tk).replace(/^-/, "").split("-"), m = SER.exec(p[0]) || ANY.exec(p[0]), L = m && (LG[m[1]] || [m[1], "", 1]);
    if (!m || !p[1]) return "";
    var g = sides(L[1], p[1]), T = (games && games[m[1] + "GAME-" + p[1]]) || {}, two = Object.keys(T);
    if (two.length === 2) g = p[1].indexOf(two[0] + two[1]) > 0 || p[1].indexOf(two[1]) > p[1].indexOf(two[0]) ? two : [two[1], two[0]];
    return g.length === 2 ? g.map(function (k) { return team(L[1], k) || T[k] || k; }).join(" @ ") : "";
  };
  parlayLegs.unread = unread; parlayLegs.names = names;
  if (typeof module !== "undefined" && module.exports) module.exports = parlayLegs; else window.parlayLegs = parlayLegs;
})();
