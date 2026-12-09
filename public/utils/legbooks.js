// A leg's sportsbooks, as a scanner tab and the Compare tab show them (Max, 12-3: "add these FVs from books to the
// compare tab"). The sportsbooks beside the exchanges (Hield Over 3.5 rebounds at +126 off Novig's book with the books
// at +135): with SHARP_BLEND=1 only (off since 12-9; Max: "Only FV we use pinny for is soccer"), a leg's fair value is
// blended with the sportsbooks' two-way price on the same line (sharp.py), and the leg
// carries what they posted (L.sharp: { ex, bk, bu, warn, books: { fd: [over, under], ... }, fv, nm }). Every book
// Pikkit links ("pull all books lines via Pikkit instead of just fd and pinny. And just do average FV. Say which
// books"): the books' FV is the average of each one's, vig out, and the leg shows which books as their logos
// ("books −122" then Pinny, FD, Fanatics; utils/booklogos.js), a name where there is no logo; hover: each book's FV
// and posted price. Where no book posts the leg's own number, the books' nearest lines within 3, each line's books
// averaged (L.sharp.near): shown, never blended in. legBooks(L) is that text, "" where the leg has none; needs
// booklogos.js first. o (the book tabs' legs, 12-8): o.bare, no "· " before it; o.why / o.whyShift, the reason in
// words in place of the ⚠ (Max, 12-8: "Replace the warning triangle on a leg with its reason in text").
(function () {
  var SHARPBK = { pin: "Pinny", fd: "FD" };   // a row from before the books were named (L.sharp.nm)
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); };
  var amOf = function (q) { return q > 0 && q < 1 ? (q >= 0.5 ? Math.round(-100 * q / (1 - q)) : Math.round(100 * (1 - q) / q)) : null; };
  var amTxt = function (v) { return v == null ? "" : (v > 0 ? "+" : "\u2212") + Math.abs(v); };
  window.legBooks = function (L, o) {
    var s = L && L.sharp; if (!s) return "";
    o = o || {};
    var dot = o.bare ? "" : "\u00b7 ";
    var warn = function (t) { return t ? ' <span class="lgwhy">' + esc(t) + "</span>" : " \u26a0"; };
    var i = L.side === "under" || L.yes === false ? 1 : 0;
    // the reason with the exchanges' own number in front (Max, 12-8, a leg reading fair -110, books -110: "that one was
    // just weird because the FVs showed the same thing?"): priced at the lower, the fair value is the books', so the
    // number it disagreed with was nowhere on the leg
    var exq = i ? 1 - s.ex : s.ex;
    var why = function (t) { return t && exq > 0 && exq < 1 ? "exchanges " + amTxt(amOf(exq)) + " \u00b7 " + t : t; };
    var nm = function (b) { return (s.nm && s.nm[b]) || SHARPBK[b] || b; };
    var rank = function (b) { return b === "pin" ? -2 : b === "fd" ? -1 : 0; };
    // Pinny and FD first, then the rest as they came
    var order = function (o) { return Object.keys(o || {}).sort(function (a, b) { return rank(a) - rank(b); }); };
    // a line as the slip says it (Max, 12-3: "instead of showing 20.5, show 21+"): Over 20.5 is 21+, Under 20.5 is \u226420;
    // a whole number stays o20 / u20 (a push there)
    var lineTxt = function (ln) { ln = Number(ln); return ln % 1 === 0.5 ? (i ? "\u2264" + (ln - 0.5) : (ln + 0.5) + "+") : (i ? "u" : "o") + ln; };
    var logos = function (bs) { return '<span class="lgbk">' + bs.map(function (b) { return (window.bookLogo && window.bookLogo(b, "lgbki")) || " " + esc(nm(b)); }).join("") + "</span>"; };
    if (s.fv || s.books) {
      var bks = order(s.fv || s.books), avg = i ? s.bu : s.bk;
      var each = s.fv ? bks.filter(function (b) { return s.fv[b]; }).map(function (b) {
        return nm(b) + " " + amTxt(amOf(s.fv[b][i])) + (s.books && s.books[b] ? " (posted " + amTxt(s.books[b][i]) + ")" : ""); }).join(", ") : "";
      if (!(avg > 0 && avg < 1)) return "";
      var tip = "The sportsbooks' fair value on this line: the average of each book's own, vig out (" + bks.map(nm).join(", ") + ")" + (each ? ". " + each : "") +
        (s.only ? ". No exchange's book prices this line within its spread, so the leg's fair value is this alone." :
        ". The leg's fair value is a blend of the exchanges' books and this" + (s.warn ? "; here they are over 3 points apart, so the leg is priced at the lower of the two" : "") + ".");
      return ' <small class="lgsh" title="' + esc(tip) + '">' + dot + 'books ' + esc(amTxt(amOf(avg))) + " " + logos(bks) + (s.warn ? warn(why(o.why)) : "") + "</small>";
    }
    if (s.shift && s.shift.from) {
      // an NFL yards leg no book posts, the books' own lines carried to it and over 3 points from the exchanges'
      // (Max, 12-6, Doubs 29+ yards at +103 with the books on 19.5 and 20.5): priced at the lower, flagged
      var sh = s.shift, fb = order(sh.from), q = i ? sh.bu : sh.bk;
      var from = fb.map(function (b) { return nm(b) + " " + lineTxt(sh.from[b].line) + " " + amTxt(amOf(sh.from[b].fv[i])); }).join(", ");
      var lns = Array.from(new Set(fb.map(function (b) { return lineTxt(sh.from[b].line); }))).join(" / ");
      return q > 0 && q < 1 ? ' <small class="lgsh" title="' + esc("No sportsbook posts this line. Their own lines (" + from + "), carried to this one on the yards curve, put it at " +
        amTxt(amOf(q)) + ", over 3 points from the exchanges' " + amTxt(amOf(i ? 1 - s.ex : s.ex)) + ": the leg is priced at the lower of the two. The line has likely moved (news, a role).") +
        '">' + dot + 'books ' + esc(lns) + " \u2192 " + esc(amTxt(amOf(q))) + " " + logos(fb) + warn(why(o.whyShift)) + "</small>" : "";
    }
    if (s.near) {
      // the leg's line is L.line (Over x.5 is "x+1+"); the books' nearest lines, each line's books averaged: o / u that line
      var by = {};
      order(s.near).forEach(function (b) { var n = s.near[b]; (by[n.line] = by[n.line] || []).push(b); });
      var ls = Object.keys(by).sort(function (a, b) { return Math.abs(a - L.line) - Math.abs(b - L.line) || a - b; }).slice(0, 2);
      var t = ls.map(function (ln) { var bs = by[ln], q = bs.reduce(function (a, b) { return a + s.near[b].fv[i]; }, 0) / bs.length;
        return esc(lineTxt(ln)) + " " + esc(amTxt(amOf(q))) + " " + logos(bs); }).join(" \u00b7 ");
      var all = order(s.near).map(function (b) { return nm(b) + " " + lineTxt(s.near[b].line) + " " + amTxt(amOf(s.near[b].fv[i])); }).join(", ");
      return t ? ' <small class="lgsh near" title="' + esc("No sportsbook posts this leg's own line: the books' nearest lines, each line's books averaged, vig out (" + all + "). Another line is another price, so it is shown only, not blended in.") + '">' + dot + t + "</small>" : "";
    }
    return "";
  };
})();
