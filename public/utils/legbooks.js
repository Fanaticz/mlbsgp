// The other books' prices on a leg, shown under it on every book tab, Compare and My bets (Max, 12-3: "add these FVs
// from books to the compare tab"; 12-9: "i liked showing the FVs from the other books. i just dont know if i want them
// used"). For reference only: they are NOT in the leg's fair value, which is the exchanges' alone (the logos after
// "fair": utils/slipview.js fvBooks). Until 12-9 they were blended into it; that is gone, and this line says so.
// The server writes the note on the row it sends a page (server.js nvLegNotes, from BestBook, s.src, or Pikkit's read-ahead):
//   L.sharp = { bk, bu: the books' average fair Over / Under, fv: { fd: [Over, Under] fair, ... },
//               books: { fd: [Over, Under] American as posted }, nm: { fd: "FD" }, at: when read (ms) }
//   as: the books' own name for the bet where it is not the leg's ("DEN 1H -0.5" under "DEN 1H ML", a tie losing)
//   or, where no book posts the leg's own number, { near: { fd: { line, fv: [Over, Under] } }, nm, at }: each book's
//   nearest line within 3.
// legBooks(L) is the line: "other books (not in fair)", the books' equal average, then each book's logo (utils/booklogos.js; its short name
// where there is no logo); hover: each book's own no-vig price and posted price, how old
// the read is. "" where the leg has no note (L.sharp true or false is soccer's own mark, not a note; soccer's is L.obk). o.bare: no
// "· " before it. Needs booklogos.js first.
(function () {
  var SHORT = { pin: "Pinny", fd: "FD" };   // a note with no names (nm)
  var LABEL = 'other books <span class="lgno">(not in fair)</span>';
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); };
  var amOf = function (q) { return q > 0 && q < 1 ? (q >= 0.5 ? Math.round(-100 * q / (1 - q)) : Math.round(100 * (1 - q) / q)) : null; };
  var amTxt = function (v) { return v == null ? "" : (v > 0 ? "+" : "−") + Math.abs(v); };
  window.legBooks = function (L, o) {
    // (soccer: L.sharp true / false is Pinnacle's mark, so its books' note is L.obk, the same shape: server.js nvLegNotes)
    var s = L && (L.sharp && typeof L.sharp === "object" ? L.sharp : L.obk); if (!s || typeof s !== "object") return "";
    o = o || {};
    var dot = o.bare ? "" : "· ";
    var i = (L.side || (L.yes === false || L.sell ? "under" : "over")) === "under" ? 1 : 0;   // the leg's side, as server.js nvLegSide
    var nm = function (b) { return (s.nm && s.nm[b]) || SHORT[b] || b; };
    var rank = function (b) { return b === "pin" ? -2 : b === "fd" ? -1 : 0; };
    // Pinny and FD first, then the rest as they came
    var order = function (x) { return Object.keys(x || {}).sort(function (a, b) { return rank(a) - rank(b); }); };
    var mark = function (b) { return (window.bookLogo && window.bookLogo(b, "lgbki")) || " " + esc(nm(b)) + " "; };   // a name has a space each side: two ran together as "CircaBetOnline" (12-24)
    var mins = s.at > 0 ? Math.max(0, Math.round((Date.now() - s.at) / 60000)) : null;
    var age = mins == null ? "" : " Read from " + (s.src === "BestBook" ? "BestBook " : "Pikkit ") + (mins < 1 ? "under a minute" : mins + " min") + " ago.";
    // a read an hour old or more says so on the line itself (server.js keeps one shown up to PIKKIT_LINES_SHOW_H, 6 hours)
    var old = mins != null && mins >= 60 ? ' <span class="lgold">' + (mins < 120 ? "1h" : Math.floor(mins / 60) + "h") + " old</span>" : "";
    var NOT = "For reference only: these are not part of the leg's fair value, which is the exchanges' alone.";
    // a line as the slip says it (Max, 12-3: "instead of showing 20.5, show 21+"): Over 20.5 is 21+, Under 20.5 is ≤20;
    // a whole number stays o20 / u20 (a push there)
    var lineTxt = function (ln) { ln = Number(ln); return ln % 1 === 0.5 ? (i ? "≤" + (ln - 0.5) : (ln + 0.5) + "+") : (i ? "u" : "o") + ln; };
    if (s.fv) {
      var bks = order(s.fv).filter(function (b) { return s.fv[b] && amOf(s.fv[b][i]) != null; });
      if (!bks.length) return "";
      var each = bks.map(function (b) { return nm(b) + " " + amTxt(amOf(s.fv[b][i])) + (s.books && s.books[b] ? " (posted " + amTxt(s.books[b][i]) + ")" : ""); }).join(", ");
      var tip = "Other books' prices on this line" + (s.as ? " (they post it as " + s.as + ": a tie loses, the same bet)" : "") + ", each with its vig out: " + each + "." + (bks.length > 1 ? " Shown: their equal average." : "") + " " + NOT + age;
      // one number, the books' equal average (each book's no-vig chance, averaged), then every book's logo (Max, 12-9:
      // "Just show the average of the other books. Equal is fine. And all logos"); each book's own price in the hover
      var q = bks.reduce(function (a, b) { return a + s.fv[b][i]; }, 0) / bks.length;
      var shown = '<span class="lgbk lgavg">' + esc(amTxt(amOf(q))) + "</span> " + bks.map(mark).join("");
      return ' <small class="lgsh" title="' + esc(tip) + '">' + dot + LABEL + " " + shown + old + "</small>";
    }
    if (s.near) {
      // no book on the leg's own number: each book's nearest line, the books of one line together and averaged
      var by = {};
      order(s.near).forEach(function (b) { var n = s.near[b]; if (n && n.fv && amOf(n.fv[i]) != null) (by[n.line] = by[n.line] || []).push(b); });
      var ls = Object.keys(by).sort(function (a, b) { return Math.abs(a - L.line) - Math.abs(b - L.line) || a - b; }).slice(0, 2);
      var t = ls.map(function (ln) { var bs = by[ln], q = bs.reduce(function (a, b) { return a + s.near[b].fv[i]; }, 0) / bs.length;
        return '<span class="lgbk">' + esc(lineTxt(ln)) + " " + esc(amTxt(amOf(q))) + " " + bs.map(mark).join("") + "</span>"; }).join(" · ");
      var all = order(s.near).filter(function (b) { return s.near[b] && s.near[b].fv; }).map(function (b) { return nm(b) + " " + lineTxt(s.near[b].line) + " " + amTxt(amOf(s.near[b].fv[i])); }).join(", ");
      return t ? ' <small class="lgsh near" title="' + esc("No other book posts this leg's own line. Their nearest lines, vig out: " + all + ". Another line is another price. " + NOT + age) + '">' + dot + LABEL + " " + t + old + "</small>" : "";
    }
    return "";
  };
})();
