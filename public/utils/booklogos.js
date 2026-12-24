// The books' logos (Max, 12-3: "can we start using logos instead of words? ... make all of these logos as well.
// Fanatics, Score, etc"): their site icons in public/logos/. bookLogo(name) is an <img> for a book's name as the
// scanner or Pikkit writes it ("theScore Bet", "Draftkings", "Hard Rock Bet"), or a leg's book key (fd, pin, dk, fan, czr,
// mgm, br, hr, bov, bol, circa: server.js nvPkBook's), or "" for a book with no logo here. Pinnacle's is its site icon (12-3).
// Bovada's and BetOnline's are the B of their own wordmarks; Circa's is a plain C in its site's colours, not its logo (12-24).
(function () {
  var LOGOS = [
    [/^novig/, "novig", "Novig"], [/^kalshi/, "kalshi", "Kalshi"], [/^poly/, "polymarket", "Polymarket"], [/^prophet/, "prophetx", "ProphetX"],
    [/fanatics|^fan$/, "fanatics", "Fanatics"], [/score/, "thescore", "theScore Bet"], [/mgm/, "betmgm", "BetMGM"], [/fan ?duel|^fd$/, "fanduel", "FanDuel"],
    [/draft ?kings|^dk$/, "draftkings", "DraftKings"], [/caesars|william ?hill|^czr$/, "caesars", "Caesars"], [/espn/, "espnbet", "ESPN BET"],
    [/rivers|sugar ?house|^br$/, "betrivers", "BetRivers"], [/hard ?rock|^hr$/, "hardrock", "Hard Rock Bet"], [/365/, "bet365", "bet365"],
    [/pinn|^pin$/, "pinnacle", "Pinnacle"],
    [/fliff/, "fliff", "Fliff"], [/parx/, "betparx", "betPARX"], [/bally/, "ballybet", "Bally Bet"],
    [/bovada|^bov$/, "bovada", "Bovada"], [/bet ?online|^bol$/, "betonline", "BetOnline"], [/circa/, "circa", "Circa"]   // (12-24)
  ];
  function find(name) { var n = String(name || "").toLowerCase().trim(); for (var i = 0; i < LOGOS.length; i++) if (LOGOS[i][0].test(n)) return LOGOS[i]; return null; }
  window.bookLogo = function (name, cls) {
    var l = find(name);
    return l ? '<img class="logo' + (cls ? " " + cls : "") + '" src="logos/' + l[1] + '.png" alt="' + l[2] + '" title="' + l[2] + '" />' : "";
  };
  // The logo, or the name itself where there is none.
  window.bookMark = function (name, cls) { return window.bookLogo(name, cls) || String(name || "").replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); };
})();
