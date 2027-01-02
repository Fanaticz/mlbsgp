// Small helpers the Compare page (best.html) and the scanner's book tabs (nba_scan.html) both use.
// Plain script, no modules: load it before the page's own script. Each name is declared here only.

// A phone: its links open the apps, not the sites.
const PHONE = /iphone|ipad|ipod|android/i.test(navigator.userAgent);
// A Kalshi combo's own page, off its ticker (Max, 12-23: "make Kalshi links work on phone. It opens Kalshi but doesn't put
// in legs"). A phone gets the address Kalshi's app shares a combo with, kalshi.com/s/m/<event>/<market>: the ticker with
// its last dash a slash. The app opened the other address, combos?marketTicker=, on an empty builder. A computer keeps
// that one (its browser is sent there from /s/m/ too).
const isKalshiCombo = t => /^KXMVE[A-Z0-9-]+$/.test(t || "");
const kalshiCombo = t => (PHONE && /-[A-Z0-9]+$/.test(t) ? "https://kalshi.com/s/m/" + t.replace(/-([A-Z0-9]+)$/, "/$1") : "https://kalshi.com/combos?marketTicker=" + t);

// A leg bought with Kalshi's player protection says so: another market than the plain one, at other odds (Max, 12-31, of one parlay on the list at 1.89x and at 1.81x: "Why twice")
const protTag = x => (x && x.prot ? ' <em class="prot">Protected</em>' : "");
// A parlay's legs onto the phone's clipboard, a line each, for building it in a book's app that no link of ours opens it in. Says on the button how it went.
async function copyLegs(btn, legs) {
  const text = legs.map(x => x.text + (x.lg ? " (" + x.lg + ")" : "") + (x.prot ? ", protected" : "")).join("\n"), was = btn.innerHTML; let ok = true;
  try { await navigator.clipboard.writeText(text); } catch (_) {
    const a = document.createElement("textarea"); a.value = text; a.style.cssText = "position:fixed;top:0;opacity:0"; document.body.appendChild(a); a.select();
    try { ok = document.execCommand("copy"); } catch (_) { ok = false; } a.remove(); btn.focus();
  }
  btn.textContent = ok ? "Copied" : "Could not copy"; setTimeout(() => { btn.innerHTML = was; }, 1600);
}

// On screen: the browser's tab is visible and, inside the site's tab bar (index.html), this page's frame is the one
// displayed. A page reads its board only while it is (Max, 12-13, a full NFL slate: "Very slow this morning"): Compare,
// Synth and the Scanner page went on reading after their tab was left, Compare its whole list every 4 seconds through a
// scan, on every device that had opened it once.
const frameShown = () => {
  if (document.visibilityState !== "visible") return false;
  try { return !window.frameElement || window.frameElement.offsetParent !== null; } catch (_) { return true; }
};
// fn is called when the page comes back on screen (looked at four times a second: a tab tapped reads its board at
// once, where the book tabs waited for their next 4-second turn).
const onShown = fn => { let was = frameShown(); setInterval(() => { const s = frameShown(); if (s && !was) fn(); was = s; }, 250); };

// The tab bar around this page is today's (Max, 12-19: "Sometimes when I load app, the old format shows up. It's hidden
// somewhere"): a phone bringing the saved app back restored index.html from a copy it had kept, days old, around
// today's boards. The server stamps that page (data-v, server.js appPage) and today's checks itself (its own appFresh).
// A copy from before has no check, so each board asks for it: a tab bar with no stamp, or another, is loaded again
// from the server. Once a stamp (kept on the tab bar's sessionStorage), so a page that can't be made right is left alone.
const appFresh = () => {
  let top;
  try { top = window.parent; if (top === window || !top.document || typeof top.appFresh === "function") return; } catch (_) { return; }
  fetch("/api/app-version", { cache: "no-store" }).then(r => r.ok ? r.json() : null).then(j => {
    if (!j || !j.v || top.document.documentElement.getAttribute("data-v") === j.v) return;
    if (top.sessionStorage.getItem("appFreshTried") === j.v) return;
    top.sessionStorage.setItem("appFreshTried", j.v);
    top.location.reload();
  }).catch(() => {});
};
appFresh();

// A percent with its sign: "+4.5%".
const pct = v => (v >= 0 ? "+" : "−") + Math.abs(100 * v).toFixed(1) + "%";
// Dollars, to the cent, with commas.
const usd = v => "$" + (Math.round(v * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
// A time of day, and the same with its weekday ("" with no time).
const clock = ms => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
// (kept by its time: a page's slips share a few start times, and the browser's date words are slow to make, 2,200 times a redraw)
const TIPS = new Map();
const tip = ms => { if (!ms) return ""; let t = TIPS.get(ms); if (t === undefined) { if (TIPS.size > 2000) TIPS.clear(); t = new Date(ms).toLocaleDateString([], { weekday: "short" }) + " " + clock(ms); TIPS.set(ms, t); } return t; };

// A name with no accents, lower case, letters and single spaces only: for matching one book's words to another's.
// Each answer is kept (Max, 12-8, a screen recording of Compare: "There is like a 2-3 second delay clicking around"):
// a redraw asked for the same few hundred names and titles half a million times, over half of its time.
const PLAINS = new Map();
const plain = v => { v = String(v); let t = PLAINS.get(v); if (t === undefined) { if (PLAINS.size > 20000) PLAINS.clear();
  t = v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim(); PLAINS.set(v, t); } return t; };
// A position is on a card when every name of the card is in its title: a two-player card's name ("Dylan Holloway +
// Robert Thomas") is never in Kalshi's words for the combo whole, and its bets were counted nowhere (Max, 12-4).
const inTitle = (x, who) => { const t = plain(x.title || ""), ws = String(who || "").split("+").map(plain).filter(Boolean); return ws.length > 0 && ws.every(w => t.includes(w)); };
// A bet's player-prop legs as one key, whatever their order and however a book words them ("Jamal Murray U5.5 AST",
// Kalshi's "Jamal Murray under 6 assists", a two-player slip's "Murray U5.5 AST"): each leg its player's last name, its
// line and stat, sorted. who: the card's player, for a slip whose legs name no one ("14+ REB"). sides: the line left
// out, its Over or Under kept (the build's way round). '' where a leg is not a player's prop (a game line).
// (a last name without its "III" or "Jr.": Kenneth Walker III's own legs are "Walker" in a bet's words)
const LEGSIGS = new Map();
const lastOf = v => plain(v).split(" ").filter((w, i) => !i || !/^(jr|sr|ii|iii|iv|v)$/.test(w)).pop() || "";
function legSig(s, who, sides) {
  const k = String(s || "") + "\u0001" + String(who || "") + "\u0001" + (sides ? 1 : 0);
  let v = LEGSIGS.get(k);
  if (v !== undefined) return v;
  const own = String(who || "").includes("+") ? "" : lastOf(who || "");
  const parts = String(typeof legText === "function" ? legText(s || "") : s || "").split(" · ").map(t => {
    const m = /^(.*?)\s*\b(U\d+(?:\.\d+)?|\d+(?:\.\d+)?\+)\s+([A-Z0-9][A-Z0-9+ ]*)$/.exec(String(t).trim());
    if (!m) return null;
    const nm = lastOf(m[1]) || own;
    return nm ? nm + "|" + (sides ? (m[2][0] === "U" ? "u" : "o") : m[2]) + "|" + m[3].trim() : null;
  });
  v = parts.length && parts.every(Boolean) ? parts.sort().join("/") : "";
  if (LEGSIGS.size > 20000) LEGSIGS.clear();
  LEGSIGS.set(k, v);
  return v;
}
// A two-player bet's legs as a two-player slip words them: each player by his last name ("Jamal Murray under 6 assists"
// is "Murray under 6 assists", "Jokić" as the boards spell him, "Jokic"), so legText puts them in the slip's order (Max, 12-15: the Usage swap's bets under its card)
const lastNames = s => String(s || "").split(" · ").map(t => { const m = /^(.+?)\s+((?:under |over )?\d.*|U\d.*)$/.exec(t.trim());
  return m && /[a-z]/.test(m[1]) ? m[1].trim().split(/\s+/).pop().normalize("NFD").replace(/[\u0300-\u036f]/g, "") + " " + m[2] : t; }).join(" · ");
// Which way round a two-player bet goes (Max, 12-15, his Usage swap bets on Murray and Jokić: Compare has a card
// "Jamal Murray + Nikola Jokic", Murray's points Over and assists Under, and "Nikola Jokic + Jamal Murray", the other
// way round, and both cards counted and listed both bets). Every card whose players the bet names (inTitle) is a
// candidate; with two or more, the bet goes on the one whose slips have its legs' players, stats and sides (legSig),
// else the most of them, else the first. dirFits(title, who, rows): is the card `who` the bet's own? rows: the page's slips.
const DIRS = new WeakMap();
function dirFits(title, who, rows) {
  if (!String(who || "").includes("+") || !Array.isArray(rows)) return true;
  let m = DIRS.get(rows);
  if (!m) { m = new Map(); DIRS.set(rows, m); }
  let w = m.get(title);
  if (w === undefined) {
    const names = new Map();   // card -> its slips' signatures, sides only
    for (const c of rows) if (c && String(c.player || "").includes("+") && inTitle({ title }, c.player)) {
      if (!names.has(c.player)) names.set(c.player, new Set());
      const g = legSig(c.label, c.player, true);
      if (g) names.get(c.player).add(g);
    }
    w = null;
    if (names.size > 1) {
      const mine = legSig(title, "", true), bits = mine ? mine.split("/") : [];
      let top = -1;
      for (const [n, gs] of names) {
        let sc = 0;
        for (const g of gs) { const gb = g.split("/"), hit = bits.filter(b => gb.includes(b)).length; sc = Math.max(sc, g === mine ? 1e6 : hit); }
        if (sc > top) { top = sc; w = n; }
      }
    }
    m.set(title, w);
  }
  return !w || w === who;
}
// A slip's legs as one key, whatever their order.
const legKey = legs => legs.map(L => `${L.id}:${L.side}`).sort().join("|");
// The slip's fair chance: a book's EV is fairP x its price - 1.
const fairP = c => (c.j > 0 && c.j < 1 ? c.j : c.fair_x > 1 ? 1 / c.fair_x : null);

// ProphetX's add-to-slip link (Max, 12-2: ProphetX links don't work). prophetx.co's own code (its web bundle,
// read 12-2) reads ?action=addtobetslip&line_ids=<market line ids>&partner_id=<code>, needs a partner_id, looks
// each line up and puts it on the trade slip. That page is a "better on your phone" wall on a phone (Max, 12-3),
// and the app does not take prophetx.co links there, so a phone gets the app's own link instead: ProphetX's
// OneLink, app.prophetx.co/E5Yi (its web bundle's oneLinkUrl, read 12-3), whose apple-app-site-association gives
// /E5Yi/* to the app. The app reads deep_link_value=addtobetslip, deep_link_sub1 = partner, deep_link_sub2 = line
// ids, as the site does; pid sends a phone without the app to the store.
const pxUrl = ids => !(Array.isArray(ids) && ids.length && ids.every(i => /^[0-9A-Za-z-]{8,64}$/.test(i || ""))) ? "" :
  PHONE ? "https://app.prophetx.co/E5Yi/?pid=ProphetX&deep_link_value=addtobetslip&deep_link_sub1=ProphetX&deep_link_sub2=" + ids.map(encodeURIComponent).join(",") :
  "https://www.prophetx.co/?action=addtobetslip&line_ids=" + ids.map(encodeURIComponent).join(",") + "&partner_id=ProphetX";

// Text into HTML, quotes too ("" for null).
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
// Teams in full, the way DraftKings writes them, on a card's header, a slip's legs and the ticket (Max, 12-9: "its really
// hard to figure out the team names? idk who rmu is duq is", then "do the same for all games (besides soccer, soccer is
// fine)", "like this would say NY Knicks -5.5"). A college row has its own team_names (scan.py: Novig's names, on every
// book's college rows): "Robert Morris" for "RMU". NBA, NFL and NHL: utils/teamnames.js by the board's league, "NY
// Knicks" for "NYK". lg: the board's key, where the row has none of its own. Only what is shown: a row's player, label
// and legs stay as the scanner wrote them, which cards, bets and flags are matched on.
const TEAM_CODE = {};
const teamLg = (c, lg) => { const b = String((c && c.board) || lg || ""); return /nfl/.test(b) ? "nfl" : /nhl/.test(b) ? "nhl" : /nba/.test(b) ? "nba" : ""; };
const teamName = (L, code) => { const T = typeof window !== "undefined" && window.TEAM_FULL; if (!T || !T[L]) return "";
  if (!TEAM_CODE[L]) { TEAM_CODE[L] = {}; for (const [codes, name] of Object.entries(T[L])) for (const k of codes.split(" ")) TEAM_CODE[L][k] = name; }
  return TEAM_CODE[L][code] || ""; };
// the game in full ("NY Knicks @ CHA Hornets"), else as it is
const gameFull = (c, lg) => { const n = (c && c.team_names) || {}, g = String((c && c.player) || ""); if (!/ @ /.test(g)) return g;
  const L = teamLg(c, lg); return g.split(/( @ )/).map(p => n[p.trim()] || teamName(L, p.trim()) || p).join(""); };
// The line under a player's name: his game (Max, 12-12: "Always show game"), each team by its nickname in the NBA, NFL
// and NHL, "Panthers @ Chiefs", and by its school in college, "LSU @ Florida" (Max: "For NFL and NBA, you can just say
// Panthers @ Chiefs. For college, say LSU @ Florida"; the school is the row's team_names, Novig's own name), off the game
// the server names for his row (server.js nvServeGame). His team alone where no game is known; a game's own card, as before.
const nickName = (L, code) => { const f = teamName(L, code); return f ? f.split(" ").slice(1).join(" ") : ""; };
const gameLine = (c, lg) => { const g = String((c && c.game) || "");
  if (!/ @ | v /.test(g) || / @ | v /.test(String(c.player || ""))) return String((c && c.team) || "");
  const n = c.team_names || {}, L = teamLg(c, lg);
  // The NBA, NFL and NHL by their codes since 12-16, beside the two logos (Max, with Omarion Hampton's card saying his
  // team alone: "Instead of just saying Chargers, say SF @ LAC with logos"); a college still by its school.
  return g.split(/( @ | v )/).map(p => / @ | v /.test(p) ? p : L ? p.trim() : n[p.trim()] || p.trim()).join(""); };
// One card a game, one name for it (Max, 12-12: "Inconsistent naming. Falcons etc", the Kalshi NFL tab with Falcons @
// Browns as three cards: "CLE vs ATL", "ATL vs CLE" and "ATL Falcons @ CLE Browns · game"). rowGame(c): a game's own row
// (a game line, "ATL @ CLE"; a team's quarter and half lines, "CLE vs ATL", builds.nflq1_candidates) is its game, away @
// home; "" for a player's row, a pair of players, soccer and tennis. gameCard(c): the card that game's rows share, by its
// game and day. gameNick(c, lg): its title, "Falcons @ Browns" in the NBA, NFL and NHL, the schools in college ("LSU @
// Florida"), as under a player's name (Max: "For NFL and NBA, you can just say Panthers @ Chiefs. For college, say LSU @
// Florida").
const rowGame = c => { const p = String((c && c.player) || ""), g = String((c && c.game) || "");
  if (/ @ /.test(p)) return p.trim();
  return / vs /.test(p) && / @ /.test(g) ? g.trim() : ""; };
const gameCard = c => { const g = rowGame(c); if (!g) return "";
  const t = c.starts ? new Date(typeof c.starts === "number" && c.starts < 1e12 ? c.starts * 1000 : c.starts) : null;
  return "g|" + g + "|" + (t && !isNaN(t) ? new Date(t.getTime() - 5 * 3600e3).toISOString().slice(0, 10) : ""); };
// One card two players, both ways round (Max, 12-17, "Why 2 groups": Compare had "Nikola Jokic + Jamal Murray" and "Jamal
// Murray + Nikola Jokic" as two cards, the Usage swap's two ways and the pairs a builder names Jokic first). pairName(p):
// the pair's names in A-Z order, "Jamal Murray + Nikola Jokic", any other name as it is. pairCard(c): the card a two-player
// row shares with the same two the other way round, "" for any other row. Each way round keeps its own QK $ inside the
// card (a side, as a game card's teams: best.html moneyLine, nba_scan.html ncardMoney, kcardMoney); a bet goes on its
// own way's slips (dirFits).
const pairName = p => { const s = String(p || ""); return s.includes(" + ") ? s.split(" + ").map(x => x.trim()).sort((a, b) => a.localeCompare(b)).join(" + ") : s; };
const pairCard = c => { const p = String((c && c.player) || ""); return p.includes(" + ") && !rowGame(c) ? "2|" + plain(pairName(p)) : ""; };
const gameNick = (c, lg) => { const g = rowGame(c); if (!g) return "";
  const n = c.team_names || {}, L = teamLg(c, lg);
  return g.split(" @ ").map(p => (L && nickName(L, p.trim())) || n[p.trim()] || p.trim()).join(" @ "); };
// Team logos beside a game (Max, 12-16, another site's "WAS @ ARI" with both logos: "Can we add logos?", "Team logos like
// that"): public/logos/teams/<league>/<code>.png, a file a team under the first code utils/teamnames.js has for it. NBA,
// NFL and NHL here, college below: "" in soccer and tennis. gameLogos(c, lg): both teams' of a row's game, away then home;
// his team's alone where no game is known. HTML, not text: beside esc(...), never inside it.
const TEAM_LOGO = {};
const teamLogo = (L, code) => { const T = typeof window !== "undefined" && window.TEAM_FULL; if (!T || !T[L] || !code) return "";
  if (!TEAM_LOGO[L]) { TEAM_LOGO[L] = {}; for (const codes of Object.keys(T[L])) for (const k of codes.split(" ")) TEAM_LOGO[L][k] = codes.split(" ")[0]; }
  const f = TEAM_LOGO[L][code]; return f ? `<img class="tlogo" src="logos/teams/${L}/${f}.png" alt="">` : ""; };
// College (Max, 12-16: "Now do college"): a school by the name Novig gives it (the row's team_names), then by its
// code read as a name ("Siena"), then by the code itself where one school has it: utils/collegelogos.js, written by
// scripts/college_logos_fetch.py with the 365 Division I schools' logos. collegeKey is that script's norm(): small
// letters, no marks, "St." State where it ends the name or follows Cal, Saint elsewhere. A school not found: no logo.
const collegeKey = s => { const w = String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.'’`]/g, "").replace(/&/g, " and ")
  .replace(/[^a-z0-9]+/g, " ").trim().split(" "); return w.map((x, i) => x === "st" ? (i === w.length - 1 || (i && w[i - 1] === "cal") ? "state" : "saint") : x).join(" "); };
const collegeLogo = (code, names) => { const T = typeof window !== "undefined" && window.COLLEGE_LOGO; if (!T || !code) return "";
  const id = T.names[collegeKey((names || {})[code])] || T.names[collegeKey(code)] || T.codes[String(code).toUpperCase()];
  return id ? `<img class="tlogo" src="logos/teams/ncaa/${id}.png" alt="">` : ""; };
// Soccer (Max, 12-16: "So big team soccer logos"): a club by its name on the row ("Arsenal v Chelsea"), off
// utils/soccerlogos.js, the clubs of the eight leagues the soccer boards scan. soccerKey is the fetch script's
// soccer_norm(): collegeKey less the words every club has (FC, CF ...).
const soccerKey = s => collegeKey(s).split(" ").filter(x => !/^(fc|cf|afc|sc|cd|club|de)$/.test(x)).join(" ");
// (soccerId: ESPN's id for the club. Kalshi's "Stade Brest 29" and "Levante UD", and "Vallecano", are Brest, Levante and Rayo Vallecano there.)
const soccerId = name => { const T = typeof window !== "undefined" && window.SOCCER_LOGO, k = name ? soccerKey(name) : ""; return T && k ? T.names[k] || T.names[k.replace(/^stade | ud$| \d+$/g, "")] || T.names["rayo " + k] : undefined; };
const soccerLogo = name => { const T = typeof window !== "undefined" && window.SOCCER_LOGO; if (!T || !name) return "";
  const id = soccerId(name); return id ? `<img class="tlogo" src="logos/teams/soccer/${id}.png" alt="">` : ""; };
// gameSides(c, lg): each side's logo, away then home ("" for a side with none); his team's alone where no game is known.
const gameSides = (c, lg) => { if (!c) return [];
  const b = String(c.board || lg || ""), L = teamLg(c, lg), col = !L && /cbb|cfb/.test(b), soc = !L && !col && /soccer/.test(b); if (!L && !col && !soc) return [];
  const g = rowGame(c) || [c.player, c.game].map(x => String(x || "")).find(x => / @ | v /.test(x)) || "";
  return (g ? g.split(/ @ | v /) : [c.team]).map(p => String(p || "").trim()).map(p => soc ? soccerLogo(p) : col ? collegeLogo(p, c.team_names) : teamLogo(L, p)); };
const gameLogos = (c, lg) => gameSides(c, lg).join("");
// gameHtml(text, c, lg): a game as the page words it with a logo at each end, the away team's before it and the home
// team's after: "[LAC] LAC @ SF [SF]" (Max, 12-16: "Logo LAC @ SF logo"; that day it was first both logos in front,
// then one before each team's name). The home logo stays on the line of the last word (.tside). Where the words are
// not two sides (his team alone), the logos go first. The words are text, escaped here.
// A soccer game's clubs are said by their short names, "Gladbach v Frankfurt" (soccerShort; Max, 12-17: "Can we shorten
// some of these soccer names? The names don't really matter to me"); a club the table does not know keeps its name.
const soccerShort = name => { const T = typeof window !== "undefined" && window.SOCCER_LOGO, id = soccerId(name);
  return (id && T.short && T.short[id]) || name; };
// soccerCode: the club's code for a slip's legs, "RBL" (ESPN's); its short name where the table has no code.
const soccerCode = name => { const T = typeof window !== "undefined" && window.SOCCER_LOGO, id = soccerId(name);
  return (id && T.code && T.code[id]) || soccerShort(name); };
const gameHtml = (text, c, lg) => { const s = gameSides(c, lg), soc = c && /soccer/.test(String(c.board || lg || "")) && !teamLg(c, lg);
  const t0 = String(text == null ? "" : text), t = soc && / v /.test(t0) ? t0.split(" v ").map(x => soccerShort(x.trim())).join(" v ") : t0;
  if (s.length !== 2 || !/ @ | v /.test(t) || !s[1]) return s.join("") + esc(t);
  const k = t.lastIndexOf(" ");
  return s[0] + esc(t.slice(0, k + 1)) + `<span class="tside">${esc(t.slice(k + 1))}${s[1].replace('class="tlogo"', 'class="tlogo tend"')}</span>`; };
// A page's sport tabs as pills with each league's logo, in a row that slides (utils/theme.css .toggle.pills; Max, 12-17:
// "Kinda like espn? Where you can slide it"). The logo is read off the tab's own words, so "NBA Team" has the NBA's.
// Called once the page has worded its tabs; the tab picked is slid into view.
const SPORT_IC = [[/\bNBA\b/, "nba"], [/\bNFL\b/, "nfl"], [/\bNHL\b/, "nhl"], [/\bCBB\b/, "cbb"], [/\bCFB\b/, "cfb"], [/soccer/i, "soccer"], [/tennis/i, "tennis"]];
const sportPills = el => { if (!el) return;
  el.classList.add("pills");
  el.querySelectorAll("button").forEach(b => { if (b.querySelector(".lgic")) return;
    const m = SPORT_IC.find(x => x[0].test(b.textContent)); if (!m) return;
    const i = document.createElement("img"); i.className = "lgic"; i.alt = ""; i.src = `logos/leagues/${m[1]}.png`; i.onerror = () => i.remove();
    b.insertBefore(i, b.firstChild); });
  const show = () => { const on = el.querySelector("button.on"); if (on) el.scrollLeft = on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2; };
  show(); el.addEventListener("click", () => setTimeout(show, 0)); };
// a row that is a game itself (its lines; soccer's "A v B"): its logos go in the card's title, a player's under his name
const gameRow = c => !!rowGame(c) || / v /.test(String((c && c.player) || ""));
// slipHtml: slipWords as html, each leg in a piece that is never broken across two lines; a row wraps between legs
// only (Max, 12-17, "27+ PA, 18+ CMP, PHI" over "+11.5": "Don't ever break up a leg"). utils/rows.css .leg1.
// (later that day: "Let's always do one line per leg": each leg a line of its own, no comma)
const slipHtml = (t, c, lg) => slipWords(t, c, lg).split(", ").map(x => `<span class="leg1">${esc(x)}</span>`).join("");
// fitLegs: a leg wider than its line set smaller until it fits, down to 9.5px (Max, 12-17, "RB Leipzig U5.5 corn…":
// "cuts off"). Run after anything is drawn (a watch on the page's own changes, once a frame): the widths are all read
// first, then the sizes written, so a page of slips is laid out once.
// Then measured again, and set smaller again, until it does fit (Max, 12-24, "Stroud 225+ pass yar…": "Words getting cut
// off"): an iPhone's font spaces its letters wider the smaller it is set, so the size worked out from the first width was
// still too big. A leg too long even at 9.5px says "yds" for "yards", and then goes down to 8.5px,
// and last has its letters set closer. Still never broken onto two lines ("Don't ever break up a leg").
const legWide = e => { const r = document.createRange(); r.selectNodeContents(e);   // (scrollWidth is in whole px: a leg cut by half a px read as fitting)
  return Math.max(r.getBoundingClientRect().width, e.scrollWidth > e.clientWidth ? e.scrollWidth : 0); };
// Each slip's answer is kept by its words, its width and its letters, so a redraw sets the same slip at once and measures
// only a new one (12-31: 80 bets a card made every redraw measure thousands of legs again). Dropped when a font comes in.
const FITS = new Map();
if (typeof document !== "undefined" && document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", () => FITS.clear());
const fitLegs = () => { const els = [...document.querySelectorAll(".leg1:not([data-fit])")].filter(e => e.clientWidth > 0);
  // (every leg of the slip the size of its widest, so a row's legs are one size)
  let ps = [...new Set(els.map(e => e.parentNode))]; const low = new Map();
  const was = ps.map(p => { const ls = [...p.querySelectorAll(".leg1")]; return { p, ls, k: ls.map(e => e.textContent).join("\n") + "|" + ls[0].clientWidth + "|" + getComputedStyle(ls[0]).fontSize + "|" + ls[0].style.cssText }; });
  const news = [];
  was.forEach(x => { const f = FITS.get(x.k); if (!f) return news.push(x);
    x.ls.forEach((e, i) => { if (e.style.cssText !== f[i][0]) e.style.cssText = f[i][0]; if (e.textContent !== f[i][1]) e.textContent = f[i][1]; }); });
  ps = news.map(x => x.p);
  for (let i = 0; ps.length && i < 12; i++) {
    const need = ps.map(p => { const ls = [...p.querySelectorAll(".leg1")].filter(e => e.clientWidth > 0);
      const k = Math.min(1, ...ls.map(e => { const w = legWide(e), b = e.getBoundingClientRect().width; return w > b + 0.05 ? (b - 0.5) / w : 1; }));
      return { p, ls, k, f: ls.length ? parseFloat(getComputedStyle(ls[0]).fontSize) || 12 : 12 }; }).filter(x => x.k < 1);
    ps = [];
    // (how far over each of the smallest is, read before any is written: one at a time, thousands of too-wide legs hung the page)
    need.forEach(x => { if (x.f <= (low.get(x.p) || 9.5) && (low.get(x.p) || 9.5) <= 8.5) x.over = x.ls.map(e => [legWide(e) - e.getBoundingClientRect().width, parseFloat(getComputedStyle(e).letterSpacing) || 0]); });
    need.forEach(x => { const min = low.get(x.p) || 9.5;
      if (x.f > min) { const f = Math.max(min, Math.floor(x.f * x.k * 10) / 10); x.ls.forEach(e => { e.style.fontSize = (f < x.f ? f : x.f - 0.1) + "px"; }); }
      else if (min > 8.5) { low.set(x.p, 8.5); x.ls.forEach(e => { if (/\byards\b/.test(e.textContent)) e.textContent = e.textContent.replace(/\byards\b/g, "yds"); }); }
      else { x.ls.forEach((e, n) => { const [over, sp] = x.over[n]; if (over <= 0) return;   // the last of it: its letters closer, 0.7px at most
        e.style.letterSpacing = sp - Math.min(0.7, (over + 1) / e.textContent.length) + "px"; }); return; }
      ps.push(x.p); });
  }
  if (FITS.size > 5000) FITS.clear();
  news.forEach(x => FITS.set(x.k, x.ls.map(e => [e.style.cssText, e.textContent])));
  els.forEach(e => e.setAttribute("data-fit", "1")); };
if (typeof document !== "undefined" && typeof MutationObserver !== "undefined") { let due = 0;
  const go = () => { if (due) return; due = requestAnimationFrame(() => { due = 0; try { fitLegs(); } catch (e) {} }); };
  const start = () => { new MutationObserver(go).observe(document.body, { childList: true, subtree: true }); go(); };
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start); }
// a label's or a leg's game lines with the team in full: "NY Knicks -5.5", "NY Knicks ML", "NY Knicks TT o110.5"
const TEAM_AT = "(?= (?:ML\\b|moneyline\\b|[+-]\\d|team total|TT\\b))";
// slipWords: a slip's row and title as shown (Max, 12-17: "30+ PA, 21+ CMP"): legtext.js legShow's words, a team in
// full as teamLegs writes it, "PHI Eagles +10.5" (the code alone, "PHI +10.5", for a few hours that day; then: "Legs
// add back team in the bets PHI Eagles +10.5").
// A team total keeps the team's code, "SEA TT o27.5" (Max, 12-17, "SEA Seahawks TT o..." cut short on a phone: "cuts
// off"; his own wording that morning was "SF TT 31+"): the name in full does not fit the row's one line.
const slipWords = (t, c, lg) => { const w = typeof legShow === "function" ? legShow : x => x;
  let s = w(teamLegs(String(t == null ? "" : t).replace(/ TT\b/g, "\u00a0TT"), c, lg));
  // Soccer (Max, 12-17: "Soccer is weird"): a club by its code, "RBL U5.5 corners" (the card's title and logos say the
  // clubs; the legs set smaller to fit were "ugly", and of a picture of the three ways he chose "B", the codes), and
  // a bare goals total said as one, "o2.5 goals".
  const g = c && /soccer/.test(String(c.board || lg || "")) ? String(c.game || c.player || "") : "";
  if (/ v /.test(g)) { g.split(" v ").map(x => x.trim()).filter(Boolean).forEach(n => { const sh = soccerCode(n); if (sh !== n) s = s.split(n).join(sh); });
    s = s.split(", ").map(x => x.replace(/^([ou]\d+(?:\.\d+)?)( 1H)?$/, "$1 goals$2")).join(", "); }
  // Any other sport: a game's total says it is one, "Total o50.5", "1H total o22.5" (Max, 12-17, "o50.5" alone under a
  // receiver's name: "What does [it] mean? Bug").
  else s = s.split(", ").map(x => x.replace(/^([ou]\d+(?:\.\d+)?)(?: (1H|1Q))?$/, (m, a, h) => (h ? h + " total " : "Total ") + a)).join(", ");
  return s; };
const teamLegs = (t, c, lg) => { const n = (c && c.team_names) || {}, L = teamLg(c, lg); let s = String(t == null ? "" : t);
  for (const [k, v] of Object.entries(n)) if (k && v) s = s.replace(new RegExp("(^| )" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + TEAM_AT, "g"), (m, a) => a + v);
  return L ? s.replace(new RegExp("(^| )([A-Z]{2,4})" + TEAM_AT, "g"), (m, a, k) => a + (teamName(L, k) || k)) : s; };
// The name filter, one rule on every page (Max, 12-9, Compare's NHL tab: "king" found nothing beside "SJ Sharks @ LA
// Kings", "la" found it: "search doesnt work"). It read only the row's player and label, which hold a team's code ("LAK",
// "LA") and not the name on the page. slipFind(c, lg) is every word a row can be found by, small letters: the player
// (or the game), the label as written and as shown, each team's code, its name in full ("LA Kings", a college's own
// name), and its city ("Los Angeles"). slipHit(c, q, lg): every word of q is somewhere in it, so "la kings", "kempe
// la", "kings" and "angeles" all find the game. Kept a row (rows are new objects each read).
const FIND = typeof WeakMap !== "undefined" ? new WeakMap() : null;
const teamCity = name => { const C = typeof window !== "undefined" && window.TEAM_CITY; return C && C[String(name).split(" ")[0]] || ""; };
const slipFind = (c, lg) => {
  if (!c || typeof c !== "object") return String(c == null ? "" : c).toLowerCase();
  if (FIND && FIND.has(c)) return FIND.get(c);
  const n = c.team_names || {}, L = teamLg(c, lg), lt = typeof legText === "function" ? legText(c.label) : "";
  const out = [c.player, c.label, lt, gameFull(c, lg), teamLegs(lt || c.label, c, lg), c.team, c.gameName, c.game];
  // every team in the row (the game's, the player's, a game line's: not a stat's "CAR"), in full and with its city
  const codes = new Set(String([c.player, c.team, c.game].join(" ")).match(/\b[A-Z]{2,4}\b/g) || []);
  for (const m of String(lt || c.label || "").matchAll(new RegExp("(?:^| )([A-Z]{2,4})" + TEAM_AT, "g"))) codes.add(m[1]);
  const full = new Set(Object.values(n));
  for (const k of codes) { const f = n[k] || teamName(L, k); if (f) full.add(f); }
  for (const f of full) if (f) out.push(f, teamCity(f));
  const s = out.filter(Boolean).join(" | ").toLowerCase();
  if (FIND) FIND.set(c, s);
  return s;
};
const slipHit = (c, q, lg) => { const ws = String(q || "").toLowerCase().split(/\s+/).filter(Boolean); if (!ws.length) return true;
  const s = slipFind(c, lg); return ws.every(w => s.includes(w)); };
// American odds, rounded: "+115", "−122" ("—" for none).
const am = v => v == null ? "—" : (v > 0 ? "+" : "−") + Math.abs(Math.round(v));
// A decimal price as American odds.
const amx = x => (x > 1 ? am(x >= 2 ? 100 * (x - 1) : -100 / (x - 1)) : "—");
// A slip price, American first with the multiplier beside it (Max, 12-3): "+115 · 2.15x". In a price box (axc) the
// multiplier is in brackets beside it on a PC and on a small line under it on a phone (utils/rows.css).
const ax = x => { x = Number(x); return x > 1 ? amx(x) + " · " + x.toFixed(2) + "x" : (x || 0).toFixed(2) + "x"; };
const axc = x => { x = Number(x); return x > 1 ? `${amx(x)}<small class="axx"><span class="pp"> (</span>${x.toFixed(2)}x<span class="pp">)</span></small>` : (x || 0).toFixed(2) + "x"; };

// The ledgers' numbers (My bets, Bet history: they were each page's own copies, 12-8). A fair chance as
// American odds ("—" outside 0 to 1); a percent or "—" where there is none; dollars to the cent with a minus sign
// ("−$1,234.56") and the same with its sign ("+$12.00"); dollars as the eye reads them, whole from $100 up, cents
// under ("$1,283", "$62.50"), and the same with its sign.
const amp = p => (p > 0 && p < 1 ? amx(1 / p) : "—");
const pctOr = v => (v == null || !Number.isFinite(v) ? "—" : pct(v));
const cents = v => (v < 0 ? "−$" : "$") + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const scents = v => (v >= 0 ? "+" : "−") + cents(Math.abs(v));
const dol = v => { const a = Math.abs(v); return (v < 0 ? "−$" : "$") + (a >= 100 ? Math.round(a).toLocaleString() : a.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })); };
const sdol = v => (v >= 0 ? "+" : "−") + dol(Math.abs(v));

// How long ago, from a span in ms (Max, 12-8: "Make this flawless and consistent"; there were five wordings). "short",
// for a tight column: "now", "10m", "2h", "3d". "ago", in a sentence: "just now", "10m ago", "2h ago" (never "now ago":
// Max, 12-8, Compare's "5 rescanned · now ago").
const ago = (ms, style) => {
  const m = Math.round(Math.max(0, ms) / 60000), t = m < 1 ? "now" : m < 90 ? m + "m" : m < 2880 ? Math.round(m / 60) + "h" : Math.round(m / 1440) + "d";
  return style !== "ago" ? t : t === "now" ? "just now" : t + " ago";
};

// A price over 30 minutes old (Max, 12-3 on Compare, 12-8 "Yes" to the same on the book tabs): its box dimmed, its age
// in amber, and its card under every card priced since.
const STALE_MS = 30 * 60000;

// "Over" a QK is said only past 15% (Max, 12-1: Allen, $157 in of QK $186, "Bet $29" pressed, then "$13 over his QK
// $173"). The bet itself moves the price a tick, the QK $ follows the price down, and the stake the button offered a
// second ago reads as too much. Inside 15% the header says the QK $ is on.
const QK_OVER = 1.15;
// One NHL line, one stake (Max, 12-5): the pairs on a line tonight are held together to 1.25x the line's largest QK
// (best.html setLines has the reasoning).
const LINE_CAP = 1.25;
// A card's money line under its name, the same on Compare and the book tabs (Max, 12-10, a phone screenshot of
// "$181 in of QK $446 · $265 to go" and "Nothing in yet · QK $310" circled: "Can we show this better?", then "And
// which ones don't have any"). A short bar of the QK $ filled by what is in, "$181 / QK $446" beside it, and the one
// number to act on at the right: "$265 left" in green, "$418 over" in red (the bar red, a tick where the QK $ is), or
// "Full ✓" where the QK $ is in (within 15%). A card with nothing in says "No bets" in a quiet outlined chip before
// its QK $, so it is told apart at a glance without shouting. The bar and chip are utils/rows.css .mrow.
// on: dollars in; cap: the QK $ (or an NHL line's max); togo: what is left to bet, shown from $1. Options: label, what
// the cap is called ("QK $120", or the line's "line max $150" with its title); line, an NHL line (over and full
// whatever the cap); his, before the label where it is over or full ("his " on a Kalshi tab); none, the end of the
// line when nothing on the card is above fair; flag, a slip on the card is flagged "I bet" and Pikkit's sync has not
// brought its dollars yet: a small green check in place of "No bets" (Max, 12-15: "Can we show a little green check
// where I bet it but no sync yet", the North Texas @ Buffalo card saying "No bets" over its flagged slip; then "Don't
// say flagged. Just a small little check").
function moneyText(on, cap, togo, o) {
  o = o || {};
  const d = v => "$" + Math.round(v).toLocaleString(), pin = `<span class="pin">${usd(on)}</span>`;
  const max = o.label || `QK ${d(cap)}`, his = o.his || "";
  const bar = (w, cls, tick) => `<span class="mbar${cls ? " " + cls : ""}"><i style="width:${Math.round(Math.max(0, Math.min(1, w)) * 100)}%"></i>` +
    (tick ? `<u style="left:${Math.round(tick * 100)}%"></u>` : "") + `</span>`;
  const row = (b, txt, key) => `<span class="mrow">${b} <span class="mtx">${txt}</span>${key ? ` <b class="mkey ${key[0]}">${key[1]}</b>` : ""}</span>`;
  if (on <= 0 && o.flag) return `<span class="mrow mflag"><span class="mck" title="Flagged as bet: Pikkit's sync brings the stake, the price and the book">✓</span>${cap > 0 ? ` <span class="mtx">${max}</span>` : ""}</span>`;
  if (on <= 0) return cap > 0 ? `<span class="mrow mnone"><span class="mno">No bets</span> <span class="mtx">${max}</span></span>` : "";
  // Over his QK $ and full read the same: a green check in place of the bar, and "In for max" (Max, 12-15: "I don't
  // like the red bar", then "Rather just say In for Max in green vs grey bar"; 12-17: "When the bar is full, do a check
  // instead of show the bar", then "Make it [the] check mark but a like bolder and bigger": the plain
  // check, not a disc). How far over is in the title. .mdone is also what puts the green stripe on the card.
  const done = `<span class="mdone" title="In for max"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg></span>`;
  if ((o.line || cap > 0) && on > cap * QK_OVER) return row(done, `${pin} / ${his}${max}`, ["pgo", `<span title="${d(on - cap)} over">In for max</span>`]);
  if (togo >= LEFT_MIN) return row(bar(on / (on + togo)), `${pin} / ${max}`, ["pgo", `${d(togo)} left`]);   // (under $25 left: in for max, roomLeft)
  if (o.line || cap > 0) return row(done, `${pin} / ${his}${max}`, ["pgo", "In for max"]);
  return `${pin} in · ${o.none || "no slip here is above fair now"}`;
}
// An NHL line card's "line max $150", its title saying why: pairs, how many pairs on the line; where, "TB F2 tonight".
const lineMax = (pairs, where, cap) => `<span class="pln" title="${esc(`${pairs} pair${pairs > 1 ? "s" : ""} on ${where}: ${pairs > 1 ?
  `their stakes together are capped at ${LINE_CAP}x the largest QK. They win and lose together.` : "capped at its QK."} Counted: every bet on two of these skaters.`)}">line max $${Math.round(cap).toLocaleString()}</span>`;
// A Bet turned down in the last 30 minutes at less than the price shown (server.js nvSeenCap; Max, 12-10: "Not
// consistent": Compare showed Kalshi +286 at +31.4% on a slip his Bet had just been offered 2.84x on). Every page shows
// the newest price for the legs, a Bet's offer or a scan's ("any rescan anywhere should change it on all the boards");
// this line says a Bet was offered less, and when. s: the row's bet_seen or a book's seen; book: its name; now: the
// server's clock.
const seenNote = (s, book, now) => {
  if (!s || !(s.x > 1)) return "";
  const am1 = x => ax(x).split(" · ")[0], when = ago(now - s.at, "ago");
  const scan = s.scan_x > 1 ? am1(s.scan_x) : "";
  return `<small class="seen stale" title="${esc(`A Bet on ${book} was offered ${s.x.toFixed(2)}x ${when} and turned it down.` +
    (scan ? ` A scan since, on the group's key, was offered ${s.scan_x.toFixed(2)}x: makers do not answer every account alike, so the Wife button may get a price yours does not.` : "") +
    " Said for 30 minutes, or until a Bet on it goes in.")}">⚠ Bet offered ${am1(s.x)} ${when}${scan ? ` · scan ${scan}` : ""}</small>`;
};
// The book a board is on, by the board's name.
const bookOfBoard = l => (/^kalshipoly/.test(l || "") ? "Polymarket" : /^kalshi/.test(l || "") ? "Kalshi" : /^px/.test(l || "") ? "ProphetX" : "Novig");
// A note's book, by name: the one Pikkit's sync found the bet on where the server says (SYNCED[id].book, put on the
// note as b.book), else the board it was noted on.
const BOOK_OF = { novig: "Novig", kalshi: "Kalshi", polymarket: "Polymarket", prophetx: "ProphetX" };
const noteBook = b => BOOK_OF[b && b.book] || bookOfBoard(b && b.board);
// A slip whoever lists it (Max, 12-8: "I don't care what book I bet it on. Tag it as both and when Pikkit sync comes
// through, match it"): the player or players, and each leg by its line key (L.lk, a game line) or its stat, line and
// side, as the server's nvSlipSig / nvBetSig say it. '' where a leg can't be said that way. A two-player slip keeps
// its players in order, each with his leg, so "A 1+ G · B 1+ AST" is not "A 1+ AST · B 1+ G".
const SLIP_STAT = { points: "pts", rebounds: "reb", assists: "ast", threes: "tpm", PRA: "pra", "pts + reb": "pr", "pts + ast": "pa", "reb + ast": "ra",
  steals: "stl", blocks: "blk", "steals + blocks": "stk", "double-double": "dd" };
const SLIP_ALIAS = { alexandresarr: "alexsarr", kevinconcepcion: "kcconcepcion", kennethgainwell: "kennygainwell", irvincharles: "irvcharles" };   // (server.js NV_ALIAS)
const SLIPNAMES = new Map();   // (kept by name: a redraw asks for each player's many times)
const slipName = n => { n = String(n || ""); let v = SLIPNAMES.get(n); if (v === undefined) { if (SLIPNAMES.size > 20000) SLIPNAMES.clear(); v = slipName0(n); SLIPNAMES.set(n, v); } return v; };
const slipName0 = n => { const k = String(n || "").normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase().replace(/['.]/g, "").replace(/[^a-z0-9 ]/g, " ")
  .split(/\s+/).filter(w => w && !["jr", "sr", "ii", "iii", "iv", "v"].includes(w)).join(""); return SLIP_ALIAS[k] || k; };
function slipSig(r) {
  const legs = r && Array.isArray(r.legs) ? r.legs : [];
  if (!r || !r.player || !legs.length) return "";
  const who = String(r.player).split(" + ").map(slipName), two = who.length > 1 && who.length === legs.length;
  const one = (L, i) => {
    if (!L) return null;
    if (typeof L.lk === "string" && L.lk) return "lk:" + L.lk;
    const st = SLIP_STAT[L.stat] || L.stat, ln = Number(L.line);
    if (!st || !(L.line !== null && L.line !== "" && Number.isFinite(ln)) && st !== "dd") return null;
    return (two ? who[i] + "|" : "") + st + "|" + (Number.isFinite(ln) && st !== "dd" ? ln : "") + "|" + (L.side === "under" || L.yes === false || L.sell ? "under" : "over");
  };
  const parts = legs.map(one);
  return parts.includes(null) ? "" : (two ? who.join("+") : who.sort().join("+")) + ":" + parts.sort().join(",");
}
const SLIP_SAME_MS = 12 * 3600e3;   // one game's start on two books' boards is within this (server.js NV_XSAME_MS)
// Is note b (this device's list, nbaScanMyBets) on slip c? Its own row (board and key), one of its books' rows of the
// same legs (a Compare row carries each book's board and key), or the same slip by its legs (slipSig) on any book's
// board, for the same game. One reading for Compare and every book tab, so a note made on one shows on all.
function noteOn(b, c) {
  if (!b || !c || !b.key) return false;
  if (b.key === c.key && (!c.board || !b.board || b.board === c.board)) return true;
  if (Object.values(c.books || {}).some(e => e && e.key === b.key && e.board === b.board)) return true;
  const a = slipSig(b.row && Array.isArray(b.row.legs) ? Object.assign({}, b.row, { player: b.row.player || b.player }) : null);
  return !!a && a === slipSig(c) && !(b.starts > 0 && c.starts > 0 && Math.abs(b.starts - c.starts) > SLIP_SAME_MS);
}
const notesOn = (list, c) => (Array.isArray(list) ? list : []).filter(b => noteOn(b, c));
// The "I bet" flags on a slip (Max, 12-8: "\"I bet this\" flag not carrying over to compare"): its notes flagged with
// no dollars yet. A flag is the slip's, not a book's: it shows on Compare and on every book's tab that lists the slip.
const flagsOn = (list, c) => notesOn(list, c).filter(b => b.flag && !(b.stake > 0));
// Every "I bet" flag on a slip, with Pikkit's dollars or not, for the button's ✓ and its undo. Pikkit's sync gives a
// flag its dollars, and flagsOn then leaves it out: the button went back to plain "I bet" on Compare while the line
// under it said what was in (Max, 12-15: "Says not kept but pretty sure I hit I bet when I bet it earlier").
const flagsAll = (list, c) => notesOn(list, c).filter(b => b.flag);
// What is in on a flagged slip, under its legs (Pikkit's sync brings the dollars, and the book it was bet on).
// Is any slip of a card's flagged with no dollars yet (moneyText's flag)? list: the device's notes; cs: the card's slips.
// (the flags are picked out first: with none, which is most redraws, no slip is read)
const cardFlagged = (list, cs) => { const fl = (Array.isArray(list) ? list : []).filter(b => b && b.flag && !(b.stake > 0));
  return !!fl.length && (cs || []).some(c => notesOn(fl, c).length > 0); };
const flagIn = fl => (fl && fl.length ? `<small class="mine" title="Flagged as bet: Pikkit's sync brings the stake, the price and the book">In: ✓ flagged · $ from Pikkit</small>` : "");

// The "I bet" notes are the login's, not the device's (Max, 12-9: "can you make \"bets i flagged\" same on phone and PC?
// we have logins, so should be able to save them that way vs locally"). Each device still keeps its list here
// (nbaScanMyBets) and sends it to the server's ledger as before; pullNotes reads the login's notes back
// (GET /api/nba/bet-ledger?notes=1, both passcodes) and puts them in this device's list: a note made on another device
// is added, and one taken off anywhere (the server's `gone`, or noteGone on this device) is dropped. A note in the
// list stays as this device has it (its row is the newest it saw). At most every 20 seconds across this device's pages.
// Returns true when the list changed. With no Kalshi passcode on the device, nothing is asked: its notes stay its own.
// Dollars a unit for whoever's passcode is on this device: the owner's (server.js OWNER_UNIT; $250, $500 on 12-17 only),
// a Kalshi group member's $250. The server says which (/api/kalshi/group/me,
// me.unit: server.js nvUnitOf); the answer is kept on the device against the Kalshi passcode (a tag of it, not the
// passcode), so a page draws the right stake at once. $250 until the server has said, and with no Kalshi passcode here.
// The Kalshi and Polymarket Bet button's dollars, to the nearest $50 (Max, 12-20: "round the 'bet on Kalshi' and poly
// button to nearest $50? Looks better to bet $150 than $163"). Only the amount the button bets: the QK $, the room left
// and the card's header stay exact. Under $25 (nearest $50 would be nothing) the exact dollars are bet. A typed stake
// is bet as typed.
// cap: a hard limit (an NHL line's room) that the $50 is never rounded past: down to the $50 under
// it instead. The QK $ itself is not one (nearest, so up to $25 past it).
const bet50 = (n, cap) => { let r = Math.round(n / 50) * 50; if (cap >= 0 && r > cap) r = Math.floor(cap / 50) * 50;
  return r > 0 ? r : Math.max(0, Math.round(n)); };
// A typed stake is bet as typed, past any cap (Max, 12-21: "i dont want a cap at all"), but for one that looks like a
// slip of the finger: "a cap if i clearly added another 0. like a $100 rec and i bet $1000, $50 and i bet $500". Ten
// times the slip's QK $ or more (a QK $ under $50 counts as $50) is asked once more before it is bet: zeroAsk says so,
// and the same stake pressed again goes through (ZERO_OK, by slip).
const ZERO_OK = new Map();
const extraZero = (typed, rec) => typed > 0 && typed >= 10 * Math.max(50, Number(rec) || 0);
function zeroAsk(key, typed, rec) {
  if (!extraZero(typed, rec) || ZERO_OK.get(key) === typed) { ZERO_OK.delete(key); return ""; }
  ZERO_OK.set(key, typed);
  return `$${Math.round(typed).toLocaleString()} is ${Math.floor(typed / Math.max(1, rec))}\u00d7 this slip\u2019s QK $${Math.round(rec).toLocaleString()}: an extra 0? Nothing was bought. Press Bet again to bet $${Math.round(typed).toLocaleString()}.`;
}
// Under $25 left on a slip with money already on it is all in (Max, 12-21, a card at "$250 / QK $251 · $1 left": "Let's
// call this good"): the card says "In for max", and its Bet has nothing to add (a typed stake still bets). Half of the
// Bet's $50 step, so the button and the card agree. A slip with nothing on it bets its QK $ however small.
const LEFT_MIN = 25;
const roomLeft = (room, on) => (on > 0 && room < LEFT_MIN ? 0 : room);
const UNIT_BASE = 250, UNIT_LS = "nbaUnitOf";
const unitTag = k => { let h = 7; for (const ch of String(k)) h = (h * 31 + ch.charCodeAt(0)) | 0; return String(h); };
function unitNow() {
  try {
    const k = localStorage.getItem("nbaScanKalshiKey") || "", j = JSON.parse(localStorage.getItem(UNIT_LS) || "null");
    return k && j && j.k === unitTag(k) && Number(j.u) > 0 ? Number(j.u) : UNIT_BASE;
  } catch (_) { return UNIT_BASE; }
}
// Ask the server once a passcode (again after a new one is typed); fn(unit) when the answer differs from what was drawn.
let UNIT_ASKED = "";
function unitAsk(fn) {
  let k1 = "", k2 = "";
  try { k1 = localStorage.getItem("nbaScanKey") || ""; k2 = localStorage.getItem("nbaScanKalshiKey") || ""; } catch (_) {}
  if (!k1 || !k2 || UNIT_ASKED === k2) return;
  UNIT_ASKED = k2;
  const was = unitNow();
  fetch("/api/kalshi/group/me", { cache: "no-store", headers: { "X-Scan-Key": k1, "X-Kalshi-Key": k2 } })
    .then(r => (r.ok ? r.json() : r.status === 401 || r.status === 403 ? {} : null))
    .then(j => {
      if (!j) { UNIT_ASKED = ""; return; }   // the server busy or down: asked again next time
      const u = j.me && Number(j.me.unit) > 0 ? Number(j.me.unit) : UNIT_BASE;
      try { localStorage.setItem(UNIT_LS, JSON.stringify({ k: unitTag(k2), u })); } catch (_) {}
      if (u !== was && fn) fn(u);
    }).catch(() => { UNIT_ASKED = ""; });
}
// ---- The login's open bets by game, as the server lists them with the notes (server.js nvLegsOn), kept on the device ----
// A slip's stake was held to $500 less what already rode on any one of its legs from 12-20 to 12-23 (Max: "Remove the $500 leg
// cap"), and a game to $1,000 from 12-20 to 12-21 ("Remove game cap from everything"). What holds a stake now: the slip's QK $
// less what is on the name, and an NHL line's max. The bets by game stay, for the list under a game's card (gameOff).
const LEGSON_LS = "nbaScanLegsOn";
let LEGSON = null;   // { at, raw, games, canon }, read again at most every 2 seconds
function legsOnKeep(j) {
  if (!j || !Array.isArray(j.games)) return false;
  const v = JSON.stringify({ games: Array.isArray(j.games) ? j.games : [], canon: j.canon || {} });
  try { if (localStorage.getItem(LEGSON_LS) === v) return false; localStorage.setItem(LEGSON_LS, v); } catch (_) { return false; }
  LEGSON = null;
  return true;
}
const legOnText = t => String(t || "").toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim();
const LEG_GAME = new Set(["tt", "tot", "cover", "ml", "h1cover", "h1tot", "h1ml", "h1tt", "q1win", "q1cover", "q1tot"]);   // (boxScores.js GAME)
function legKeys(player, legs, canon) {
  const who = String(player || "").split(" + ").map(slipName), n = (legs || []).length;
  return (legs || []).map((L, i) => {
    if (!L) return null;
    if (typeof L.lk === "string" && L.lk) return "lk:" + L.lk;
    const st = canon[L.stat] || canon[String(L.stat || "").toLowerCase()] || String(L.stat || "").toLowerCase();
    if (!st) return null;
    const side = L.side || (L.yes === false || L.sell ? "under" : "over");
    if (LEG_GAME.has(st)) return who.join("+") + "|" + st + "|" + legOnText(L.text || L.pick || (side + " " + L.line));
    const w = L.who ? slipName(L.who) : who.length === 1 ? who[0] : who.length === n ? who[i] : "";
    return w ? w + "|" + st + "|" + (side === "under" ? "under" : "over") : null;
  });
}
// A slip's sport and teams, to find its game's bets (gameBets): the game's name where the row has one ("CIN @ CAR"), else its team alone.
const CAP_SPORTS = ["nba", "nfl", "nhl", "cbb", "cfb", "soccer", "tennis"];   // (server.js NV_CAP_SPORTS)
const capSport = s => CAP_SPORTS.find(k => String(s || "").toLowerCase().includes(k)) || "";
const capGame = v => String(v || "").split(" + ").find(p => / @ | vs\.? | v /.test(p)) || "";   // ("Anthony Richardson Sr. + IND @ TEN": the part with the teams)
const capTeams = c => { const g = capGame(c && c.game) || capGame(c && c.player);
  return g ? g.split(/ @ | vs\.? | v /).map(t => t.trim().toUpperCase()).filter(Boolean) : c && c.team ? [String(c.team).trim().toUpperCase()] : []; };
// two books' codes for one team: "SA" and "SAS", "NO" and "NOP", "UTAH" and "UTA"
const CAP_ALIAS = { JAC: "JAX", WSH: "WAS", PHO: "PHX", NOR: "NO", SAN: "SA" };
const capTeamSame = (a, b) => { a = CAP_ALIAS[a] || a; b = CAP_ALIAS[b] || b; return a === b || (a.length >= 2 && b.length >= 2 && (a.startsWith(b) || b.startsWith(a))); };
function legsOnMap() {
  const now = Date.now();
  if (LEGSON && now - LEGSON.at < 2000 && now >= LEGSON.at) return LEGSON;
  let kept = {}, raw = "";
  try { raw = localStorage.getItem(LEGSON_LS) || "{}"; } catch (_) {}
  if (LEGSON && LEGSON.raw === raw) { LEGSON.at = now; return LEGSON; }   // (nothing new on the device)
  try { kept = JSON.parse(raw) || {}; } catch (_) {}
  return (LEGSON = { at: now, raw, canon: kept.canon && typeof kept.canon === "object" ? kept.canon : {}, games: Array.isArray(kept.games) ? kept.games : [] });
}

// The login's open bets on a slip's game, every book, as the server lists them (server.js
// nvLegsOn's `bets`): { l: its legs in words, usd, x, bk: the book, p: its fair chance now, key, ks: its leg keys, gm: 1
// where it is a bet on the game's own lines, no player's }.
function gameBets(row, sport) {
  const o = legsOnMap(), lg = capSport(sport), t = lg ? capTeams(row) : [];
  if (!t.length) return [];
  return o.games.filter(g => g && g.lg === lg && Array.isArray(g.t) && g.t.some(a => t.some(b => capTeamSame(String(a), b)))).flatMap(g => (Array.isArray(g.bets) ? g.bets : []));
}
// A game's card lists, under its slips, the bets on the game's lines that no slip of the card is: one not built, or not
// priced this pass (Max, 12-21: "Like if I have the nuggets -9.5 and over, show it here. Even if combo isn't priced this
// pass", "Want to make sure bets don't contradict themselves"). A slip is the bet by its key, by its legs' keys (legKeys) or by the page's own test (same).
function gameOff(row, sport, slips, same) {
  const list = gameBets(row, sport).filter(b => b && b.gm && Number(b.usd) > 0);
  if (!list.length) return [];
  const canon = legsOnMap().canon, ks = (slips || []).map(c => legKeys(c.player, c.legs, canon).filter(Boolean).sort().join("\n"));
  return list.filter(b => !(slips || []).some((c, i) => (b.key && b.key === c.key) || (b.ks && b.ks === ks[i]) || (same && same(b, c))));
}

// The game's bets as dollars (Max, 12-23, "Not Matching": the same game said $100 on Compare and $299.94 on the Kalshi tab,
// another $749.89 and $449.97). Every page counts a name's bets off the accounts and the notes, then adds the ones on the
// server's list it has not counted. offCounted(b, had): is bet b among those counted, had [{ usd, bk, tk }]? By the account's combo (tk), else
// the same dollars on the same book; an account's bet beside a Bet button's note within 2% ($300 asked, $299.92 bought).
// One counted bet stands for one on the list, so it is taken out of had.
function offCounted(b, had) {
  if (b.p2) return false;   // (the second account's: never among this account's)
  const bk = String(b.bk || "").toLowerCase(), usd = Number(b.usd);
  let i = b.tk ? had.findIndex(h => h.tk === b.tk) : -1;
  if (i < 0) i = had.findIndex(h => !(h.tk && b.tk) && String(h.bk || "").toLowerCase() === bk && Math.abs(h.usd - usd) < (b.tk && !h.tk ? Math.max(0.02, usd * 0.02) : 0.02));
  if (i < 0) return false;
  had.splice(i, 1);
  return true;
}
// Whose slips a game's bet counts on: a side's ("SF vs LAR") on that side's, any other on the game's own ("LAR @ SF").
const gameSide = (b, c) => (/ vs /.test(b.pl || "") ? c.player === b.pl : / @ /.test(c.player || ""));
// The bets on a game's lines that a slip's name has not counted (had), the second account's left out: hers take no room of his.
function gameMore(c, sport, had) {
  if (!c || !rowGame(c)) return [];
  return gameBets(c, sport).filter(b => b && b.gm && Number(b.usd) > 0 && !b.p2 && gameSide(b, c)).filter(b => !offCounted(b, had));
}
// ... and those no name on the card can count: a side with no slip on it, the second account's. In the header alone.
const gameRest = (head, sport, slips, same) => gameOff(head, sport, slips, same).filter(b => b.p2 || !slips.some(c => gameSide(b, c)));
// Is a slip the game's bet: by its key, its legs' keys, or the page's own test (same)
const gameIs = (b, c, same) => !!((b.key && b.key === c.key) || (b.ks && b.ks === legKeys(c.player, c.legs, legsOnMap().canon).filter(Boolean).sort().join("\n")) || (same && same(b, c)));

const NOTES_GONE_LS = "nbaScanNotesGone", NOTES_PULL_LS = "nbaScanNotesPulled";
function notesGone() {
  try { const m = JSON.parse(localStorage.getItem(NOTES_GONE_LS) || "{}"); return m && typeof m === "object" ? m : {}; } catch (_) { return {}; }
}
// A note taken off on this device: not added back by a pull that set out before the server heard of it.
function noteGone(id) {
  const m = notesGone(), now = Date.now();
  m[String(id)] = now;
  for (const k of Object.keys(m)) if (!(m[k] > now - 3 * 86400000)) delete m[k];
  try { localStorage.setItem(NOTES_GONE_LS, JSON.stringify(m)); } catch (_) {}
}
async function pullNotes(headers, force) {
  if (!headers || !headers["X-Scan-Key"] || !headers["X-Kalshi-Key"]) return false;
  try {
    const last = Number(localStorage.getItem(NOTES_PULL_LS)) || 0;
    if (!force && last > Date.now() - 20000 && last <= Date.now()) return false;
    localStorage.setItem(NOTES_PULL_LS, String(Date.now()));
  } catch (_) {}
  let j = null;
  try { const r = await fetch("/api/nba/bet-ledger?notes=1", { headers }); if (!r.ok) return false; j = await r.json(); } catch (_) { return false; }
  if (!j || !Array.isArray(j.notes)) return false;
  const legsNew = legsOnKeep(j);   // the login's open bets by game, for the list under a game's card
  let list = [];
  try { list = JSON.parse(localStorage.getItem("nbaScanMyBets") || "[]"); } catch (_) {}
  if (!Array.isArray(list)) list = [];
  const gone = new Set((Array.isArray(j.gone) ? j.gone : []).map(String).concat(Object.keys(notesGone())));
  const have = new Set(list.map(b => b && String(b.id)));
  const n0 = list.length;
  list = list.filter(b => !(b && b.via !== "button" && gone.has(String(b.id))));
  let changed = list.length !== n0;
  for (const b of j.notes) {
    if (!b || !b.id || have.has(String(b.id)) || gone.has(String(b.id)) || !((b.starts || b.at) > Date.now() - 3 * 86400000)) continue;
    list.push(Object.assign({}, b, { row: b.row ? Object.assign({}, b.row, { board: undefined }) : null }));
    changed = true;
  }
  if (changed) try { localStorage.setItem("nbaScanMyBets", JSON.stringify(list)); } catch (_) { return false; }
  return changed || legsNew;
}

// Slips swiped away (Max, 12-8: "One app. One rule"): kept on this device (localStorage nbaScanHidden: a key -> until
// when, the game's start), read the same way by the book tabs and Compare. A swipe keeps the row's key and its slip
// (s:<slipSig>), so the same slip is hidden on every book's tab and on Compare. "Unhide" brings them all back.
const HIDLS = "nbaScanHidden";
function hiddenSlips() {
  try { return new Map(Object.entries(JSON.parse(localStorage.getItem(HIDLS) || "{}")).filter(([, t]) => t > Date.now())); } catch (_) { return new Map(); }
}
const saveHiddenSlips = m => { try { localStorage.setItem(HIDLS, JSON.stringify(Object.fromEntries(m))); } catch (_) {} };
function hideSlip(m, c) {
  const until = c.starts || Date.now() + 86400000, sig = slipSig(c);
  m.set(c.key, until);
  if (sig) m.set("s:" + sig, until);
  saveHiddenSlips(m);
}
const slipHidden = (m, c) => !!c && m.size > 0 && (m.has(c.key) || Object.values(c.books || {}).some(e => e && e.key && m.has(e.key)) ||
  (() => { const g = slipSig(c); return !!g && m.has("s:" + g); })());

// The server's open Novig and ProphetX bets for the cards' "in" lines (/api/nba/kalshi-positions `file`): Pikkit's, and
// the notes other devices made. A note this device made (nid, in its own list) is left out: the page counts its own.
function fileBets(file) {
  let mine = [];
  try { mine = JSON.parse(localStorage.getItem("nbaScanMyBets") || "[]") || []; } catch (_) {}
  const ids = new Set((Array.isArray(mine) ? mine : []).map(b => b && String(b.id)));
  return (Array.isArray(file) ? file : []).filter(b => b && b.player && b.stake > 0 && !(b.nid && ids.has(String(b.nid))));
}

// A status chip's reason on a phone (Max, 12-8, Compare's Kalshi chip: "why did kalsi fail. doenst say"): the longer
// story is each chip's tooltip, and a phone never shows one. A tap on a chip shows its tooltip in a box under it; a
// tap anywhere else, or 15 seconds, closes it. One listener on the page, so a status line drawn again keeps it.
function tapTips(sel) {
  let box = null, timer = 0;
  const close = () => { if (box) box.remove(); box = null; clearTimeout(timer); };
  document.addEventListener("click", e => {
    const el = e.target.closest && e.target.closest(sel);
    if (!el || !el.title || (box && box._for === el.title)) return close();
    close();
    const r = el.getBoundingClientRect();
    box = document.createElement("div");
    box.className = "taptip"; box.textContent = el.title; box._for = el.title;
    document.body.appendChild(box);
    const w = box.offsetWidth;
    box.style.left = Math.max(6, Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - w - 6)) + "px";
    box.style.top = (r.bottom + window.scrollY + 4) + "px";
    timer = setTimeout(close, 15000);
  });
}

// NFL's Slate switch (Max, 12-10: "Add a slate button for nfl. Want to just look at today's game"): an NFL board holds
// the whole week, Thursday to Monday. With Slate on, a page lists only the slips of the next game day still to start,
// on this device's calendar: today while a game today is still to come, else the next day with one (Sunday's, on a
// Friday). Every NFL tab and Compare read the one switch, kept on this device. Other sports never see it.
const SLATE_LS = "nflSlate";
let SLATE = false;
try { SLATE = localStorage.getItem(SLATE_LS) === "1"; } catch (_) {}
const slateSet = on => { SLATE = !!on; try { localStorage.setItem(SLATE_LS, SLATE ? "1" : "0"); } catch (_) {} };
const slateMidnight = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
// the day the slate is (midnight, local), off the slips' start times; null when no slip has a start still to come
function slateDay(rows, now) {
  let m = Infinity;
  for (const c of rows || []) if (c && c.starts > now && c.starts < m) m = c.starts;
  return m < Infinity ? slateMidnight(m) : null;
}
const onSlate = (c, day) => day == null || (c.starts > 0 && slateMidnight(c.starts) === day);
// the button's words: "Slate" off; on, the day it shows ("Slate: today", "Slate: Sun")
const slateText = day => !SLATE ? "Slate" : day == null ? "Slate: none" :
  day === slateMidnight(Date.now()) ? "Slate: today" : "Slate: " + new Date(day).toLocaleDateString(undefined, { weekday: "short" });
// The last account read kept on this device, so a page's first draw has the bets' dollars (Max, 12-15, two screenshots
// of the Novig All tab the same minute, Kennesaw State @ Tulsa "$676.99 / QK $249" and then "✓ QK $249": "Takes a
// second to load"). The cards were drawn from the board before /api/nba/kalshi-positions and /poly-positions came
// back, so for a second or two every synced dollar (Pikkit's, Kalshi's, Polymarket's) was missing and a card said ✓ or
// "No bets". The page now starts from the last answer it had (kind: "k" or "p"; who: the passcodes it was read with,
// kept only as a hash) and the fresh read replaces it as before. at: the read's time on this device's clock (readAt),
// so a Bet made after it is still counted from its note. Kept 12 hours.
const POSKEEP_LS = "posKept1", POSKEEP_MS = 12 * 3600000;
const posWho = (...keys) => { let h = 5381; for (const ch of keys.join("|")) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0; return h.toString(36); };
function posKept(kind, who) {
  try {
    const all = JSON.parse(localStorage.getItem(POSKEEP_LS) || "{}"), v = all[kind];
    return v && v.who === who && v.at > Date.now() - POSKEEP_MS && v.j && typeof v.j === "object" ? v : null;
  } catch (_) { return null; }
}
function posKeep(kind, who, j, at) {
  try {
    const all = JSON.parse(localStorage.getItem(POSKEEP_LS) || "{}");
    if (j) all[kind] = { who, at: at || Date.now(), j }; else delete all[kind];
    localStorage.setItem(POSKEEP_LS, JSON.stringify(all));
  } catch (_) { try { localStorage.removeItem(POSKEEP_LS); } catch (__) {} }   // (full: dropped, the page reads as before)
}
// feedWho: the top line of a slip on the Newest sort, across the whole row (Max, 12-17, "Deebo Samuel / Sr. GTD"
// broken over two lines in the legs' column: "Need to redesign this now"): whose slip it is, as his card's title
// says it (a game with its logos), GTD beside it, and at the right the game by its codes with the logos, and its time
// where there is room. utils/rows.css .fwho.
const feedWho = (c, lg) => { const g = gameRow(c), n = gameNick(c, lg) || gameFull(c, lg) || (c && c.player) || "";
  const sub = rowGame(c) ? "" : g ? esc(gameLine(c, lg)) : gameHtml(gameLine(c, lg), c, lg);
  return `<span class="fn">${g ? gameHtml(n, c, lg) : esc(n)}</span>${c.gtd ? `<span class="tag q" title="${esc(c.gtd)}">GTD</span>` : ""}` +
    `<span class="fg">${sub}${c.starts ? `<span class="ft">${sub ? " · " : ""}${esc(tip(c.starts))}</span>` : ""}</span>`; };
