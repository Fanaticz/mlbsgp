// A Kalshi parlay's legs as a bettor says them (Max, 12-31, the Parlays tab: "What does 1+ mean? And just say Lakers -3.5 vs
// whetever this is"). Kalshi's title gives "yes Los Angeles L wins by over 3.5 points" and "yes Jamal Murray: 1+", with no
// stat and no league; the leg's own market has both ("KXNBA3PT-26DEC31DENMIN-DENJMURRAY27-1"). So:
//   Lakers -3.5 · Jamal Murray 1+ 3PM · UCLA ML · KC-LAC u66.5 · Cavaliers TT u135.5 · Lakers 1H ML · BTC above $50,702.97
// A No is turned round: a spread's is the other side's plus, an Over's the under, a 6+'s U5.5. Words as utils/legtext.js has them.
// parlayLegs(title, tk): [{ text, lg, prot }], tk the markets as parlay-tracker/tracker.ts writes them ("-" before a No). A leg this
// does not know stays in Kalshi's words. For the page and the phone alerts (server.js nvParlayPush); nothing is priced off it.
(function () {
  var TEAMS = typeof require === "function" ? require("./teamnames.js") : window.TEAM_FULL;
  // Kalshi's name for a league: [the tag shown, the table of teams, can end level]
  var LG = { NCAAWB: ["WCBB"], NCAAMB: ["CBB"], NCAAF: ["CFB"], WNBA: ["WNBA"], NBA: ["NBA", "nba"], NFL: ["NFL", "nfl", 1], NHL: ["NHL", "nhl"], MLB: ["MLB"], EFLCHAMPIONSHIP: ["EFL", "", 1], EPL: ["EPL", "", 1],
    LALIGA: ["La Liga", "", 1], LIGUE1: ["Ligue 1", "", 1], SERIEA: ["Serie A", "", 1], BUNDESLIGA: ["Bundesliga", "", 1], SAUDIPL: ["Saudi", "", 1], ALEAGUE: ["A-League", "", 1], MLS: ["MLS", "", 1], UCL: ["UCL", "", 1],
    CBA: ["CBA"], KBL: ["KBL"], BBL: ["BBL"], ITFW: ["ITF"], ITF: ["ITF"], ATPCHALLENGER: ["ATP"], ATP: ["ATP"], WTA: ["WTA"] };
  var STAT = { PTS: "PTS", REB: "REB", AST: "AST", "3PT": "3PM", STL: "STL", BLK: "BLK", PRA: "PRA", PR: "PTS+REB", PA: "PTS+AST", RA: "REB+AST", STOCK: "STL+BLK", TD: "TD", REC: "REC", RECYDS: "REC YDS", RSHYDS: "RUSH YDS",
    RSHATT: "CAR", RRYDS: "RUSH+REC YDS", PASSYDS: "PASS YDS", PASSTDS: "PASS TD", PASSINT: "INT", PASSCOMP: "CMP", PASSATT: "PASS ATT", LONGREC: "LONG REC", GOAL: "G", SAVE: "SV", SOG: "SOG" };
  var KIND = Object.keys(STAT).concat(["2D", "3D", "GAME", "MATCH", "DOUBLES", "SPREAD", "TEAMTOTAL", "TOTAL", "BTTS"]).sort(function (a, b) { return b.length - a.length; });
  var SER = new RegExp("^KX(" + Object.keys(LG).sort(function (a, b) { return b.length - a.length; }).join("|") + ")(1H|2H|[1-4]Q|[1-3]P)?(" + KIND.join("|") + ")?(PROT)?$");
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
  function leg(said, tk) {
    var no = /^no /.test(said), t = said.replace(/^(yes|no) /, ""), was = { text: (no ? "No: " : "") + t, lg: "", prot: false };
    if (!tk || (tk[0] === "-") !== no) return was;
    var p = tk.replace(/^-/, "").split("-"), c = /^KX([A-Z0-9]+)15M$/.exec(p[0]), n = /(\d+(?:\.\d+)?)/.exec(t.replace(/^.*(?:over|than|:) (?=\d)/, "")), m = SER.exec(p[0]);
    if (c) { var at = /^Target (?:Price|Yield): (\S+)$/i.exec(t); return at ? { text: c[1] + (no ? " below " : " above ") + at[1], lg: "15 min", prot: false } : was; }
    if (!m || p.length < 3) return was;
    var L = LG[m[1]], per = m[2] ? m[2] + " " : "", kind = m[3] || (per ? "GAME" : ""), out = { text: "", lg: L[0], prot: !!m[4] }, g = sides(L[1], p[1]), code = p[2].replace(/\d+$/, "");
    var nick = team(L[1], code), other = nick && g.length === 2 ? team(L[1], g[0] === code ? g[1] : g[1] === code ? g[0] : "") : "";
    var num = n ? Number(n[1]) : NaN, x;
    if (kind === "GAME" || kind === "MATCH" || kind === "DOUBLES") {
      if (/^(tie|draw)$/i.test(t)) out.text = (no ? "No " : "") + per + "tie (" + g.join("-") + ")";
      else if (!no) out.text = (nick || t) + " " + per + "ML";
      else out.text = !per && !L[2] ? (other ? other + " ML" : t + " to lose") : (nick || t) + " not to win" + (per ? " " + per.trim() : "");
    } else if (kind === "SPREAD") {
      if (!(x = /^(.+) wins\b.* by (?:over|more than) \d/.exec(t)) || !(num > 0)) return was;
      out.text = !no ? (nick || x[1]) + " " + per + "-" + num : other ? other + " " + per + "+" + num : per + "+" + num + " vs " + (nick || x[1]);
    } else if (kind === "TOTAL") { if (!(num > 0)) return was; out.text = g.join("-") + " " + per + (no ? "u" : "o") + num; }
    else if (kind === "TEAMTOTAL") { if (!(num > 0) || !(x = /^(.+?) over \d/i.exec(t))) return was; out.text = (nick || x[1]) + " " + per + "TT " + (no ? "u" : "o") + num; }
    else if (kind === "BTTS") out.text = (no ? "No " : "") + "BTTS (" + g.join("-") + ")";
    else if (kind === "2D" || kind === "3D") out.text = t.replace(/:.*$/, "") + (no ? " no " : " ") + (kind === "2D" ? "double-double" : "triple-double");
    else if (STAT[kind] && (x = /^(.+): (\d+)\+$/.exec(t))) out.text = x[1] + " " + per + (no ? "U" + (x[2] - 0.5) : x[2] + "+") + " " + STAT[kind];
    else return was;
    return out;
  }
  function parlayLegs(title, tk) {
    var L = title ? String(title).split(/,(?=(?:yes|no) )/) : [], K = tk ? String(tk).split(",") : [];
    return L.map(function (s, i) { return leg(s, K.length === L.length ? K[i] : ""); });
  }
  if (typeof module !== "undefined" && module.exports) module.exports = parlayLegs; else window.parlayLegs = parlayLegs;
})();
