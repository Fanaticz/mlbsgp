// A bet off Pikkit in the words a board's slip has: its game, and its legs under it (Max, 12-22, My bets' rows reading
// "Over 51.5 · Total · Over 2...": "It's hard to read the plays. Can we change them to the game and legs under").
//   betWords(bet) -> { title: "ASU @ WASH", label: "ASU team total Over 20.5 · WASH team total Over 30.5 · Over 51.5" }
// Off the board's row where the bet has one (row.player, row.label), else Pikkit's own words for each leg (legs[].pick,
// legs[].codes: betExport.js). null: a bet with nothing to put right (a player's props say who already). Shown only: a
// bet's own label is what it is matched by. The label goes through legtext.js (legText, legShow) as a slip's does.
// Read by the server too (My bets' rows, a game card's list of bets).
(function () {
  var CODE = "([A-Z][A-Z0-9&'. -]{0,7}?)", SKIP = /^(jr|sr|ii|iii|iv|v)\.?$/i;
  var last = function (n) { return String(n || "").split(" ").filter(function (w) { return w && !SKIP.test(w); }).slice(-1)[0] || ""; };
  function leg(L, one) {
    if (!L) return "";
    var t = String(L.pick || "").replace(/\s+/g, " ").trim(), m;
    // (a player's leg beside a game line: his name on it, unless the title is his)
    if (!t) return (L.who && L.stat && !one ? last(L.who) + " " : "") + String(L.text || "");
    var h = /\b(1st half|first half|1h)\b/i.test(t) ? "1H " : /\b(1st quarter|1q)\b/i.test(t) ? "1Q " : "";
    var ou = function (s) { return /^o/i.test(s) ? "Over " : "Under "; };
    if ((m = t.match(new RegExp("^(over|under) (\\d+(?:\\.\\d+)?) · " + CODE + " team total corners$", "i")))) return m[3] + " " + ou(m[1]).charAt(0) + m[2] + " corners";
    if ((m = t.match(new RegExp("^(over|under) (\\d+(?:\\.\\d+)?)\\b.*\\bteam total\\b *-? *" + CODE + "$", "i")))) return h + (m[3] ? m[3] + " " : "") + "team total " + ou(m[1]) + m[2];
    if ((m = t.match(new RegExp("^(over|under) (\\d+(?:\\.\\d+)?) · " + CODE + " team total$", "i")))) return h + m[3] + " team total " + ou(m[1]) + m[2];
    if ((m = t.match(/^(over|under) (\d+(?:\.\d+)?) · (?:1st (?:half|quarter) )?total(?: (?:goals|points))?$/i))) return ou(m[1]) + m[2] + (h ? " " + h.trim() : "");
    if ((m = t.match(new RegExp("^" + CODE + " ([+-]\\d+(?:\\.\\d+)?) · .*\\b(?:spread|puck line|handicap)$", "i")))) return h + m[1] + " " + m[2];
    if ((m = t.match(new RegExp("^" + CODE + " · .*\\b(?:moneyline|winner)\\b", "i")))) return h + m[1] + " ML";
    if ((m = t.match(/^(over|under) (\d+(?:\.\d+)?) · (.+?) (interceptions|receptions|rec\. yards|receiving yards|rush\. yards|rushing yards|pass\. yards|passing yards)$/i)))
      return last(m[3]) + " " + m[1].toLowerCase() + " " + m[2] + " " + m[4].toLowerCase().replace("rec. ", "rec ").replace("rush. ", "rush ").replace("pass. ", "pass ");
    return t.replace(/ · /g, " ");
  }
  // How many games a bet's legs are on, as far as they say (legs[].game, else Pikkit's two codes, either way round)
  function gamesN(legs) {
    var seen = {};
    (legs || []).forEach(function (L) { var c = L && (L.game ? String(L.game).split(" @ ") : Array.isArray(L.codes) && L.codes.length === 2 ? L.codes.slice() : null); if (c) seen[c.map(String).sort().join("|")] = 1; });
    return Object.keys(seen).length;
  }
  function betWords(b) {
    if (!b || b.player) return null;
    var row = b.row, legs = Array.isArray(b.legs) ? b.legs : [];
    if (row && row.player && row.label) return { title: String(row.player), label: String(row.label) };
    if (!legs.some(function (L) { return L && L.pick; })) return null;
    var codes = (legs.filter(function (L) { return L && Array.isArray(L.codes) && L.codes.length === 2; })[0] || {}).codes;
    var words = legs.map(function (L) { return leg(L, false); }).filter(Boolean);
    var game = codes ? codes.join(" @ ") : / @ | v /.test(String(b.game || "")) ? String(b.game) : "";
    if (!game) {   // (no codes on it, its game over or read before they were kept: the teams its legs name)
      var seen = [];
      legs.forEach(function (L) { var t = String((L && L.pick) || ""), m = t.match(/team total *- *([A-Z][A-Z0-9&'. -]*)$/i) || t.match(/^([A-Z][A-Z0-9&'. -]*?) (?:[+-]\d|· )/); if (m && !/^(over|under|yes|no)\b/i.test(m[1]) && seen.indexOf(m[1]) < 0) seen.push(m[1]); });
      game = seen.slice(0, 2).join(" / ");
    }
    if (gamesN(legs) > 1) game = legs.length + "-leg parlay";
    return words.length ? { title: game, label: words.join(" · ") } : null;
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { betWords: betWords, gamesN: gamesN };
  else window.betWords = betWords;
})();
