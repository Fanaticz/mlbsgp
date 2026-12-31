// A slip's view, the same on every book's tab (nba_scan.html) and on Compare (best.html): the row's rules (a
// play, a stale price, the age column), the leg list, the other venues and the ticket of the slip picked (Max, 12-8:
// "Redesign the Novig tab", then "All 4 tabs please ... consistency is key"). Only what no page owns is here; each page
// passes in its own links, buttons and numbers. Plain script, after utils/fmt.js (esc, am, amx, pct, ago, STALE_MS),
// utils/legtext.js and utils/legbooks.js. Its look is utils/slipview.css.

// A play: priced, at fair or better, and at Min EV or better (Max, 12-8: "Green pill only on playable slips").
const isPlayable = (c, minev) => !!c && c.ev >= 0 && c.ev * 100 >= (Number(minev) || 0);
// Priced over 30 minutes ago (STALE_MS): its age in amber, and its bet becomes "Rescan first" (Max, 12-8).
const isStale = (c, now) => !!c && c.at > 0 && now - c.at * 1000 > STALE_MS;

// The line under a slip's name: pre (the r, tonight's line), then its age, then post (the board, the makers). keep: an
// age that is a note ("saved bet, not priced"), always shown; any other age is hidden on a PC, where it has its
// own column (.agein). old: the age in amber.
function slipSub(pre, age, keep, old, post) {
  pre = pre.filter(Boolean); post = post.filter(Boolean);
  if (age && keep) { post.unshift(age); age = ""; }
  const a = age ? `<span class="agein">${pre.length ? " · " : ""}${old ? `<span class="stale" title="Priced over ${STALE_MS / 60000} minutes ago">${age}</span>` : age}${!pre.length && post.length ? " · " : ""}</span>` : "";
  return pre.join(" · ") + a + (post.length ? (pre.length ? " · " : "") + post.join(" · ") : "");
}
// The price box: green on a play only; a slip under Min EV has its price plain (Max, 12-8). o: { play, old, title, other }.
const priceCellHtml = (c, price, o) => `<div class="px ${price ? (o.play ? "top" : "plain") : "none"}${o.old ? " old" : ""}" title="${esc(o.title || "")}"><b>${price || "—"}</b>${o.other ? `<small>${o.other}</small>` : ""}</div>`;
// The EV: a play's in green (a pill on a phone, text on a PC); under Min EV in text, red under fair, grey above it.
const evHtml = (c, play) => play ? `<span class="evb pos">${pct(c.ev)}</span>` : `<span class="evt ${c.ev < 0 ? "neg" : "lo"}">${pct(c.ev)}</span>`;
// A bet of his that no slip on the card is (offLine, Compare's and the book tabs'), drawn as the slips over it are (Max, 12-31, a
// bet in one bold run-on line, its price nowhere on a phone and its EV under the prices: "[Show] the taken bets in same
// formats"): one leg a line, fair, the price he got in the price box (green where it is a play at that price), its EV, and
// his dollars where a slip has its bet size. o: { t (its legs), c (a slip of the card, for its teams' names), lg, p (its fair
// chance now), x (the price he got), usd, at (that price in words), book, key (the book's), min (Min EV), last }
// (kept by what it says: a redraw asks for the same rows again)
const OFFROWS = new Map();
const offRow = o => { const k = JSON.stringify([o.t, (o.c || {}).team_names, (o.c || {}).board, (o.c || {}).game, (o.c || {}).player, o.lg, o.p, o.x, o.usd, o.at, o.book, o.key, o.min, !!o.last]); let h = OFFROWS.get(k);
  if (h === undefined) { if (OFFROWS.size > 5000) OFFROWS.clear(); OFFROWS.set(k, h = offRow0(o)); } return h; };
const offRow0 = o => { const p = o.p > 0 && o.p < 1 ? o.p : 0, ev = p && o.x > 1 ? p * o.x - 1 : null, play = ev != null && ev > 0 && isPlayable({ ev }, o.min);
  return `<div class="row slip grid offbet has${o.last ? " last" : ""}" title="A bet of yours on this card that no slip on the board is now: not built, or not priced since. The fair value is My bets' last; the price is the one you got.">` +
    `<div class="cbet"><span class="slab">${slipHtml(o.t, o.c, o.lg)}</span><small class="csub">not on the board now</small><small class="mine">In: <b>${usd(o.usd)}</b>${o.x > 1 ? " at " + esc(o.at) : ""} · ${esc(o.book)}</small></div>` +
    `<div class="c cfair"><b>${p ? am(p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p) : "—"}</b><small>fair</small></div>` +
    priceCellHtml({}, o.x > 1 ? (window.bookLogo && o.key ? window.bookLogo(o.key, "vlg") : "") + axc(o.x) : "", { play, title: "The price you got" }) +
    `<div class="c cev">${ev != null ? evHtml({ ev }, play) : "<b>—</b>"}<small>your price</small></div>` +
    `<div class="c csz" title="What you have in on it"><b>$${Math.round(o.usd).toLocaleString()}</b><small>in</small></div><div class="c cage">—</div><div class="chev"></div></div>`; };
// The PRICED column (a PC): "20m", amber when stale.
const ageCellHtml = (c, old, now) => `<div class="c cage${old ? " stale" : ""}"${c.at ? ` title="Priced ${esc(ago(now - c.at * 1000, "ago"))}"` : ""}>${!c.at ? "—" : ago(now - c.at * 1000)}</div>`;
// Expected log bankroll growth, in dollars, of a stake of qk units at price x with fair chance p: bankroll x
// (p ln(1 + f(x - 1)) + (1 - p) ln(1 - f)), a unit 1% of the bankroll, f the stake's share of it. NaN where it can't be.
const logGrowth = (p, x, qk, unit) => { const f = qk / 100;
  return x > 1 && p > 0 && p < 1 && f > 0 && f < 1 ? 100 * unit * (p * Math.log(1 + f * (x - 1)) + (1 - p) * Math.log(1 - f)) : NaN; };
// A card's slips: those at Min EV or better; the rest are not listed (Max, 12-10: "remove the 'show 3 below min EV'
// button. only show all the legs if i search that player. trying to make it feel less cluttered"). o.open, a page's
// name filter matching the card (or a card with no slip at Min EV, which is only drawn then): its slips under Min EV
// are listed too, dimmed and by EV, under the rest. draw(c, last, below) draws one slip; every slip is drawn, a
// folded card's too, so a page can keep each slip's pieces. o: { open, shut (the card folded to its header), ev (a
// slip's EV, where it is not c.ev: Compare's is its best price's), lazy (Compare: draw only what is shown), order (how
// the slips under Min EV are listed, where not best EV first: the book tabs put a stale price under the fresh ones,
// as their card's header does) }.
// (Until 12-10 the rest sat behind a "Show N below min EV (+2.0% to −1.0%)" button, Max, 12-8.)
function belowFold(card, slips, below, draw, o) {
  const ev = o.ev || (c => c.ev), lo = below.slice().sort(o.order || ((a, b) => ev(b) - ev(a)));
  if (o.lazy && o.shut) return "";
  const a = slips.map((c, i) => draw(c, i === slips.length - 1 && !(o.open && lo.length), false));
  const b = o.lazy && !o.open ? [] : lo.map((c, i) => draw(c, i === lo.length - 1, true));
  if (o.shut) return "";
  return a.join("") + (o.open ? b.join("") : "");
}
// The slips a card's Rescan prices again (Max, 12-9: "On rescan, just refresh ones EV of -1% or something"): those at
// RESCAN_FLOOR (−1%) or better, or with no EV yet. A slip well under fair is left alone, so a press asks the books
// for the slips that could be a play, not the whole card. A card with none that close is rescanned whole, so the
// button still does something. ev(c): a slip's EV (Compare's is its best price's).
const RESCAN_FLOOR = -0.01;
function rescanWorth(slips, ev) {
  ev = ev || (c => c.ev);
  const near = slips.filter(c => { const v = ev(c); return !Number.isFinite(v) || v >= RESCAN_FLOOR; });
  return near.length ? near : slips;
}
// A name search's Rescan prices the whole game (Max, 12-12: "make rescan rescan the whole game when i search a
// team/player and hit rescan"). gameSlips(found, all): every slip in all on the same game as any slip in found. A slip's
// teams are its game's ("LAL @ BOS", "PSG v Lyon", row.teams), else its player's team; two slips are on one game when they
// share a team and start within GAME_SAME_MS. A player's slips find his opponent's through the game's own rows (a game
// line, a pair across the two teams), so "Jokic" takes the Nuggets' and the other team's slips both. all is the tab's
// rows before the search, so the slips the search hides are in it, the losers too (12-24 left out those
// at −5% or worse; Max, 12-25: "I think a rescan for Kalshi should look at every combo", "turn that off for Novig as well").
const GAME_SAME_MS = 6 * 3600e3;
const GAME_SPLIT = / @ | v | vs\.? /;
const TEAMS_OF = typeof WeakMap !== "undefined" ? new WeakMap() : null;
function slipTeams(c) {
  if (TEAMS_OF && TEAMS_OF.has(c)) return TEAMS_OF.get(c);
  const out = new Set(), add = t => { t = String(t == null ? "" : t).trim(); if (t) out.add(t.toUpperCase()); };
  const g = [c.game, c.gameName, c.player].map(x => String(x || "")).find(x => GAME_SPLIT.test(x));
  if (g) g.split(GAME_SPLIT).forEach(add);
  if (Array.isArray(c.teams)) c.teams.forEach(add);
  if (!out.size) add(c.team);   // (a game row's team is its league, "NBA": only a player's own team counts)
  if (TEAMS_OF) TEAMS_OF.set(c, out);
  return out;
}
function gameSlips(found, all) {
  const at = new Map();   // team -> the start times it was found at
  const note = c => { for (const t of slipTeams(c)) (at.get(t) || at.set(t, []).get(t)).push(c.starts || 0); };
  const near = (t, s) => (at.get(t) || []).some(x => !x || !s || Math.abs(x - s) < GAME_SAME_MS);
  const inGame = c => { const s = c.starts || 0; for (const t of slipTeams(c)) if (near(t, s)) return true; return false; };
  (found || []).forEach(note);
  for (const c of all || []) if (slipTeams(c).size > 1 && inGame(c)) note(c);   // the game's rows bring the other team in
  const out = (all || []).filter(inGame), have = new Set(out);
  for (const c of found || []) if (!have.has(c)) out.push(c);
  return out;
}
// A search's own cards first (Max, 12-16, the Kalshi NBA tab searched "Kevin": "Search doesn't work"). gameSlips brings
// in every slip of each game the name is in, and on a tab with a card a player that is every other player of those
// games: the cards were in EV order, the name's own card among them, and one with no slip at Min EV under all of them,
// past the 30 drawn. Now the cards holding a slip the name found come first (those at Min EV, then those under it,
// marked low), then the rest of the games' cards; the cards under Min EV that the name did not find stay at the foot.
// cards, lows: the card lists; hits: the rows the name found (null: no search); slipsOf(card): its slips.
function hitsFirst(cards, lows, hits, slipsOf) {
  if (!hits) return [cards, lows];
  const on = new Set(hits), hit = d => slipsOf(d).some(c => on.has(c));
  return [cards.filter(hit).concat(lows.filter(hit).map(d => Object.assign({}, d, { low: true })), cards.filter(d => !hit(d))),
    lows.filter(d => !hit(d))];
}
// (The line at the foot of the list, "1 player below min EV hidden: … · Show", is gone since 12-10, with the button
// above: a card with no slip at Min EV is drawn only when the name filter finds it. Max: "only show all the legs if i
// search that player".)

// The legs, one line each: the leg and its fair value, labelled ("fair -111": Max, 12-8). The fair value's own sources (Novig, Kalshi, Polymarket;
// Pinnacle on soccer) are logos after it (L.fvb, server.js nvLegBooks; Max, 12-9: "Can we add to site where FV is
// coming from. What exchanges ... with their logos like we do for the other books fair value?"). Under it, on a line of
// its own, the other books' prices on the leg (utils/legbooks.js: "other books (not in fair)" and each book's no-vig
// price), for reference: they are not in the fair value (Max, 12-9: "i liked showing the FVs from the other books. i
// just dont know if i want them used").
// o: { name(L), the leg's words; fair(L), the html of its number in place of "fair -111" (My bets: its fair when bet →
// now) }.
// "books": the sportsbooks' no-vig price counted in a college game line's fair where the exchanges are thin (Max, 12-17:
// "for far our games, like CFB, its a good help for FV"; server.js nvBookFvWrite). No logo: the word "+books".
const FVB_NAME = { novig: "Novig", kalshi: "Kalshi", polymarket: "Polymarket", prophetx: "ProphetX", pinnacle: "Pinnacle", books: "the sportsbooks (through Pikkit)" };
// A leg with L.own (builds.shift_leg): the books whose own bid or ask on the line set its fair, in L.fvb's place.
function fvBooks(L) {
  const own = legOwn(L);
  const order = Object.keys(FVB_NAME);   // Novig first, as the venues are listed
  const b = Array.isArray(own || L.fvb) ? (own || L.fvb).filter(x => FVB_NAME[x]).sort((x, y) => order.indexOf(x) - order.indexOf(y)) : [];
  if (!b.length || !window.bookLogo) return "";
  const names = b.map(x => FVB_NAME[x]);
  const tip = own ? `Fair value from ${names.join(" and ")}'s own bid and ask on this line, a wide book: no exchange has a tight one` : b.length > 1 ? `Fair value from ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}: each book's own, vig out, weighed by its size over its width`
    : `Fair value from ${names[0]}'s ${b[0] === "pinnacle" ? "no-vig price" : "book alone: no other exchange has a tight book on this line"}`;
  // L.fvtop (server.js nvLegBooks, 12-19): Novig's book is in this fair off the top of its book, not walked to $1,000
  // (its live feed does not hold the market). A small "top" after the logos, as the Live FVs page marks it.
  const top = L.fvtop === true ? '<small class="fvbsb" title="Novig priced off the top of its book: the live feed does not hold this market">top</small>' : "";
  return ` <span class="lgbk fvb" title="${esc(tip)}">${b.map(x => (x === "books" ? '<small class="fvbsb">+books</small>' : window.bookLogo(x, "lgbki"))).join("")}${top}</span>`;
}
// A leg's words where it has none of its own (L.text), the same on every tab and Compare (Max, 12-10, a phone's slip page
// from Compare read "7+ PTS · 2+ TPM" and one from the Novig tab "PTS o7.5": "Why are these views different"): the way
// the slip's name says it, Over 7.5 points "8+ PTS", Under 7.5 "U7.5 PTS", a whole line "o7 PTS" / "u7 PTS".
const LEG_STAT = { pts: "PTS", reb: "REB", ast: "AST", tpm: "3PM", dd: "DD", rec: "REC", yds: "YDS", td: "TD",
  att: "PASS ATT", cmp: "CMP", pyds: "PASS YDS", ptd: "PASS TD", int: "INT", car: "CAR", ryds: "RUSH YDS", rry: "RUSH+REC YDS", long: "LONG REC",
  g: "G", sog: "SOG", sv: "SV", blk: "BLK", pra: "PTS+REB+AST", stl: "STL", stk: "STL+BLK" };
function legWords(L) {
  if (L.text) return window.legText(L.text);
  const st = LEG_STAT[L.stat] || String(L.stat || "").toUpperCase(), ln = Number(L.line), u = L.side === "under";
  return !Number.isFinite(ln) ? st : Math.abs(ln % 1) === 0.5 ? (u ? "U" + ln : (ln + 0.5) + "+") + " " + st : (u ? "u" : "o") + ln + " " + st;
}
// ── Which way a fair value is moving (Max, 12-16: "Do you think we should show a trend of what the FV is doing? Like if
// it's going up or down?", 12-17 after the mock-up: "Sure. Let's do it"). The server keeps every leg's fair for two
// hours and writes on a row what it was (server.js nvTrend): L.tr = { p, m } on a leg that has moved 1.5 points of
// chance or more in 30 minutes, c.tr = { j, m } on a slip 2% or more off its chance of an hour ago. Shown only, the
// same on every book tab and Compare. Red: less likely than it was (a bet on it is worth less at any price); green:
// more likely. The arrow says it too.
const trAgo = m => (m >= 60 ? (m >= 120 ? Math.round(m / 60) + " hours" : "an hour") : m + " minutes");
function legTrend(L) {
  const t = L && L.tr, p = Number(L && L.p);
  if (!t || !(t.p > 0 && t.p < 1) || !(p > 0 && p < 1) || p === t.p) return "";
  const up = p > t.p;
  return `<span class="tlt" title="This leg's fair chance ${trAgo(t.m)} ago: ${(100 * t.p).toFixed(1)}%. Now ${(100 * p).toFixed(1)}%."><b class="${up ? "up" : "dn"}">${up ? "▲" : "▼"} ${(100 * Math.abs(p - t.p)).toFixed(1)} pts</b> in ${t.m}m · was ${amx(1 / t.p)}</span>`;
}
// A slip's trend for its ticket. c: the slip; p: its fair chance now; x: the price shown (decimal), or 0; ev: its EV at
// that price as the ticket shows it. { sub: under the Fair box's number, box: the line over "Priced ..." }, or null.
function slipTrend(c, p, x, ev) {
  const t = c && c.tr;
  if (!t || !(t.j > 0 && t.j < 1) || !(p > 0 && p < 1) || p === t.j) return null;
  const up = p > t.j, cls = up ? "up" : "dn", ar = up ? "▲" : "▼", was = amx(1 / t.j), ago = trAgo(t.m);
  const evs = x > 1 && Number.isFinite(ev) ? ` At ${amx(x)} the EV was ${pct(t.j * x - 1)}, now ${pct(ev)}.` : "";
  return { sub: `<span class="trs ${cls}">${ar} ${was} ${t.m >= 60 ? Math.round(t.m / 60) + "h" : t.m + "m"}</span>`,
    box: `<div class="tktr ${cls}"><b>${ar} ${up ? "More" : "Less"} likely than ${ago} ago</b><span>Fair ${was} ${ago} ago, ${amx(1 / p)} now.${evs}${up ? "" : " Rescan before betting."}</span></div>` };
}
// The books a moved leg's fair really came from: its own line's (L.own), where the moved fair fell outside their bid and
// ask and was not used. null: none.
function legOwn(L) { return L && L.from != null && Array.isArray(L.own) && L.own.length ? L.own : null; }
function legList(legs, o) {
  o = o || {};
  const name = o.name || (L => window.legText(L.text || ""));
  const rows = [...(legs || [])].sort((a, b) => window.legRank(a.text || "") - window.legRank(b.text || "")).map(L => {
    // (a leg's "Pinnacle +144, Novig's book says +158" line is not drawn since 12-9: Max, "Don't care about that.
    // Just put FV and pinny logo". The logos after the fair value say where it came from.)
    // A leg moved off another line (builds.shift_leg): the milestone it was read off, "30+". The logos after the fair
    // are that line's books (Max, 12-19: "from Novig 29.5" beside a Kalshi logo read as Novig's price; it was Kalshi's).
    // Where that fair was thrown out for the line's own wide book, it says so (12-24: Dosunmu 4+ rebounds, "Fair moved from 8+?").
    const how = legOwn(L) ? "fair from its own wide book" : L.from != null ? `fair moved from ${Number.isFinite(Number(L.from)) ? Math.round(Number(L.from) + 0.5) + "+" : esc(String(L.from))}` : "";
    const bk = window.legBooks ? window.legBooks(L, { bare: true }) : "";
    return `<div class="tleg"><span class="tln">${esc(name(L))}${how ? `<small>${how}</small>` : ""}</span><span class="tlf">${o.fair ? o.fair(L) : `<small class="lbl">fair</small> <b>${am(L.fair)}</b>`}${fvBooks(L)}</span><span class="tlb">${bk}</span>${legTrend(L)}</div>`;
  }).join("");
  return rows ? `<div class="tlegs">${rows}</div>` : "";
}

// Pinnacle's own price on the whole slip (c.pin_sgp, scan.soccer_combo_check), under its legs: a soccer pair Pinnacle posts
// as one combo market ("Moneyline and Total Goals", "Both Teams To Score and Moneyline"), its outcomes devigged all at once
// (Max, 12-12: "Perform the 6 way devig on things we can and show SGP FV on app. I don't need to check the r"). Shown
// only: the slip's fair value and EV are the bot's own.
function pinSgp(c) {
  const s = c && c.pin_sgp;
  if (!s || !(s.p > 0 && s.p < 1)) return "";
  const lg = window.bookLogo ? window.bookLogo("pinnacle", "lgbki") : "";
  const tip = `Pinnacle's ${s.desc || "combo market"}: every outcome devigged at once, worst case of four devigs` +
    (s.price != null ? `; Pinnacle offers ${am(s.price)}` : "; the slip is more than one of its outcomes, summed") + ". Not in the slip's fair value.";
  return `<div class="tlegs pinsgp"><div class="tleg" title="${esc(tip)}"><span class="tln">Pinnacle SGP<small>${esc(s.desc || "")}${s.price != null ? " · offers " + am(s.price) : ""}</small></span>` +
    `<span class="tlf"><small class="lbl">fair</small> <b>${am(s.fair)}</b> <span class="lgbk fvb">${lg}</span></span></div></div>`;
}

// The other venues' last price for the slip's legs, one line a venue. o: { books: { venue: { x, at, why, again } },
// names: { venue: "Kalshi" }, order (the venues, the page's own left out), p (the slip's fair chance), x (its own
// price), now (server ms), link(venue, e, text), fetch (the Fetch PM button), fetchIn (the venue whose line holds it:
// Max, 12-8, "Fetch PM goes in the Polymarket venue cell"), msg, mark (Compare: the one venue to mark, its best fresh
// price, in place of "pays more than x") }. Green: a price under 30 minutes old that pays more than the slip's own.
// One older is muted with its age in amber, never green (Max, 12-8). Every venue a dash: one compact line (Max, 12-8:
// "Show venues that are all dashes as one compact line").
function venueList(o) {
  const got = o.books || {}, has = b => got[b] && got[b].x > 1, nm = b => (o.names || {})[b] || b;
  const msg = o.msg ? `<div class="vmsg">${esc(o.msg)}</div>` : "";
  // each venue's logo before its name (Max, 12-8: "add novog/poly/kalshi logos. i like the logos")
  const lg = b => (window.bookLogo ? window.bookLogo(b, "vlg") : "");
  const why = b => got[b] && got[b].why ? got[b].why + (got[b].again ? " (busy: ask again)" : "") : nm(b) + " has no price for these legs yet: press Fetch PM";
  if (!o.order.some(has)) return `<div class="vens"><div class="vn vone" title="${esc(o.order.map(b => nm(b) + ": " + why(b)).join("\n"))}">` +
    `<span class="vpx"><b>${o.order.map(b => lg(b) + esc(nm(b))).join(" · ")}</b> · no price yet</span><span class="vtl">${o.fetch || ""}</span></div></div>${msg}`;
  const fin = o.order.includes(o.fetchIn) ? o.fetchIn : o.order[o.order.length - 1];
  return `<div class="vens">` + o.order.map(b => {
    const e = got[b], old = has(b) && o.now - e.at > STALE_MS, best = has(b) && !old && ("mark" in o ? b === o.mark : e.x > (o.x || 0) + 1e-9);
    const px = has(b) ? `<b>${o.link ? o.link(b, e, amx(e.x)) : amx(e.x)}</b> · ${e.x.toFixed(2)}x${o.p ? " · " + pct(o.p * e.x - 1) : ""}` :
      `<span title="${esc(why(b))}">${e && e.again ? (/new combos/.test(e.why || "") ? "— week's limit" : "— busy") : "—"}</span>`;
    const age = !has(b) ? "" : old ? `<span class="vage" title="Asked ${esc(ago(o.now - e.at, "ago"))}: over ${STALE_MS / 60000} minutes, so not counted as a better price">${ago(o.now - e.at)} old</span>` :
      `<span title="Asked ${esc(ago(o.now - e.at, "ago"))}">${ago(o.now - e.at)}</span>`;
    return `<div class="vn${best ? " best" : ""}${old ? " old" : ""}"><span class="vnm">${lg(b)}${esc(nm(b))}</span><span class="vpx">${px}</span><span class="vtl">${age}${b === fin ? o.fetch || "" : ""}</span></div>`;
  }).join("") + `</div>${msg}`;
}

// The r's the slip's fair value was built with, beside "Legs" in the open slip (Max, 12-17: "Add the correlation Rs when
// you click into a bet"; the same day he had them taken off the rows: "Remove the rs. I don't need them", so they are
// in the open slip only). One r for two legs; each pair's for three or more (c.rs, else c.pair_rs), else the one c.r.
// None on a slip priced without one (a nested slip, a saved bet not priced).
function slipRs(c) {
  const rs = [c && c.rs, c && c.pair_rs].find(a => Array.isArray(a) && a.length && a.every(Number.isFinite)) || (c && Number.isFinite(c.r) ? [c.r] : []);
  if (!rs.length) return "";
  const tip = rs.length > 1 ? "The correlation of each pair of legs the fair value was built with" : "The correlation of the two legs the fair value was built with";
  return `<span class="tkr" title="${tip}">r ${rs.map(v => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2)).join(" ")}</span>`;
}

// The ticket of the slip picked (a PC; Max, 12-8: "Right (sticky, ~440px): the ticket for the selected slip, top to
// bottom: slip name + player/game, four stats (fair, Novig, EV, stake), priced age + Rescan, 'Open on Novig at <price> ·
// <stake>', I bet + Discord, legs, other venues, sportsbooks via Pikkit"). t: { name, marks, who, book (the price's
// name), fair, price, x, ev, evCls, growth, stake, stakeSub, priced (html), rescan, primary, primaryForm (the stake box
// is in it), ibet, dc, msg, mine, form, r (slipRs: the legs' r's, html), legs, more (makers, Kalshi's words), venues (every book's, the slip's own
// among them: "Venues" on every tab and Compare, Max 12-10), pikkit, trend (slipTrend's: which way the fair is moving), grade (utils/grade.js gradeBox: the play's rating and what moved it) }.
function ticketHtml(t) {
  const st = (k, v, sub, cls, logo) => `<div><span class="k">${logo || ""}${esc(k)}</span><b${cls ? ` class="${cls}"` : ""}>${v}</b><small>${sub || "&nbsp;"}</small></div>`;
  return `<div class="tk"><div class="tkl">Selected slip${window.KALT && KALT.small ? KALT.small() : ""}</div><div class="tkn">${t.nameHtml || esc(t.name)}${t.marks || ""}</div><div class="tks">${t.whoHtml || esc(t.who)}</div>` +
    `<div class="tkst">${st("Fair", t.fair, t.trend ? t.trend.sub : "")}${st(t.book, t.price, t.x, t.play ? "pos" : "", window.bookLogo ? window.bookLogo(t.book, "vlg") : "")}${st("EV", t.ev, t.growth, t.evCls)}${st("Stake", t.stake, t.stakeSub)}</div>` +
    (t.trend ? t.trend.box : "") + (t.grade || "") +
    `<div class="tkp"><span>${t.priced}</span>${t.rescan || ""}</div>` +
    (t.primary ? `<div class="tka${t.primaryForm ? " s3 kbetrow betform" : ""}">${t.primary}</div>` : "") +
    (t.ibet || t.dc ? `<div class="tkb">${t.ibet || ""}${t.dc || ""}</div>` : "") +
    `<div class="tkm">${t.msg ? esc(t.msg) : ""}</div>${t.mine || ""}${t.form || ""}` +
    (t.legs ? `<div class="tkh">Legs<span>${t.r || ""}</span></div>${t.legs}` : "") + (t.more || "") +
    (t.venues ? `<div class="tkh">Venues</div>${t.venues}` : "") + (t.pikkit || "") + `</div>`;
}

// The ticket beside the list sticks under the toolbar and never scrolls inside itself (Max, 12-8: "i dont tihnk this
// needs to be scrollable inside the small table. thats annoying"). One taller than the window moves with the page's
// scroll, between its top and its last line.
function ticketStick(e) {
  const t = document.getElementById("ticket");
  if (!t || !t.offsetHeight) return;
  const tb = parseFloat(getComputedStyle(t).getPropertyValue("--tb")) || 60;
  // A ticket taller than the window: its top shows first. Scrolling the page down slides it up to its bottom, scrolling
  // up brings its top back. A new slip starts at the top again, so the ticket no longer jumps with each slip's height
  // (Max, 12-8: "right side shifts/changes just be clicking a new bet.").
  const low = Math.min(0, window.innerHeight - t.offsetHeight - 14 - (tb + 14)), y = window.scrollY;
  if (e && e.type === "scroll") ticketStick.o = Math.max(low, Math.min(0, (ticketStick.o || 0) - (y - (ticketStick.y || 0))));
  const n = t.querySelector(".tkn"), who = n ? n.textContent : "";
  if (who !== ticketStick.who) { ticketStick.who = who; ticketStick.o = 0; }   // another slip: from its top
  ticketStick.o = Math.max(low, ticketStick.o || 0); ticketStick.y = y;
  t.style.top = (tb + 14 + ticketStick.o) + "px";
}
(function () {
  const go = () => { const t = document.getElementById("ticket"); if (!t) return;
    if (window.ResizeObserver) new ResizeObserver(() => ticketStick()).observe(t);
    new MutationObserver(() => ticketStick()).observe(t, { childList: true, subtree: true });
    window.addEventListener("resize", ticketStick); window.addEventListener("scroll", ticketStick, { passive: true }); ticketStick(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();

// ── A slip's own page (a phone) ──
// A slip opened on a phone is its own page, and that page is the PC's ticket (Max, 12-10, with the PC's ticket: "oh,
// basically it needs to look like what we already have on PC"): the same ticketHtml, under a bar with only the way back.
// No "Slip 1 of 4" or arrows (Max, 12-10: "i like this besides the ability to scroll through differnt Joe bets at the
// top"): back goes to the list. At the bar's right, the Wife button where there is a second Kalshi account (KALT.small).
// gone: the slip has left the board since it was opened (a Rescan priced it under the board's floor). The page stays
// on it, at its last price, and says so (Max, 12-10: "I refreshed one slip, it dropped, but it took my back to Novig
// page instead of keeping me on the slip page").
// A pop-up since 12-16, not a page with a way back (Max, with another site's sheet: "I do like it popping up like a pop
// up and close it on the site. Instead of ours and back arrow", "Love that pop up"): the ticket slides up from the
// bottom over the dimmed list (.shpop inside #sheet, which is now the dimmed cover), an ✕ at its top right in place of
// "‹ Back". The ✕, a tap on the dimmed list, Escape and the phone's back gesture all close it. What is in it has not moved.
function sheetHtml(ticket, gone) {
  return `<div class="shpop" role="dialog" aria-modal="true" aria-label="Selected slip"><div class="shtop">${window.KALT && KALT.small ? KALT.small() : ""}<span class="shgrab"><i></i></span>` +
    `<button type="button" class="shx" data-shback="1" aria-label="Close">✕</button></div>` +
    `<div class="shbody">${gone ? `<div class="shgone">Off the board since its last price. Shown as last priced.</div>` : ""}<div class="shtk">${ticket}</div></div></div>`;
}
// The page's state: SHEET.k, the slip open (a page's own key for it), or null. sheetInit(redraw) once a page; the
// page's render calls sheetDraw(html, wire) with the page's html for SHEET.k (null closes it). The phone's back gesture
// closes it too (a history entry while it is open).
const SHEET = { k: null, html: "", redraw: null, row: null };   // row: the slip last drawn on the page, kept for when it leaves the board
function sheetInit(redraw) {
  SHEET.redraw = redraw;
  window.addEventListener("popstate", () => { if (SHEET.k) { SHEET.k = null; SHEET.redraw(); } });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && SHEET.k) sheetClose(); });
}
function sheetEl() {
  let el = document.getElementById("sheet");
  if (!el) { el = document.createElement("div"); el.id = "sheet"; el.hidden = true; document.body.appendChild(el);
    el.addEventListener("click", e => { if (e.target === el) sheetClose(); }); }   // a tap on the dimmed list, not on the pop-up
  return el;
}
function sheetOpen(k) {
  const was = SHEET.k;
  SHEET.k = k;
  try { if (was) history.replaceState({ sheet: k }, ""); else history.pushState({ sheet: k }, ""); } catch (_) {}
  SHEET.html = ""; SHEET.redraw();
  const pop = sheetEl().querySelector(".shpop"); if (pop) pop.scrollTop = 0;
}
function sheetClose() {
  if (!SHEET.k) return;
  if (history.state && history.state.sheet) { history.back(); return; }   // (popstate draws the list again)
  SHEET.k = null; SHEET.redraw();
}
function sheetDraw(html, wire) {
  const el = sheetEl(), moved = !!html === el.hidden;   // opening or closing now
  document.documentElement.classList.toggle("sheeton", !!html);
  if (moved && window.scrollSync) setTimeout(window.scrollSync, 0);   // the pop-up is put by the page's own scroll place (scrollsync.js)
  if (!html) { el.hidden = true; if (SHEET.html) { el.innerHTML = ""; SHEET.html = ""; } return; }
  el.hidden = false;
  // a stake being typed, or a press on its way: drawn again once it is left
  const ae = document.activeElement;
  if (ae && ae.tagName === "INPUT" && el.contains(ae)) return;
  if (html === SHEET.html) return;
  // (the pop-up is what scrolls; it slides up only as it opens, shnew, not each time its numbers are drawn again)
  const was = el.querySelector(".shpop"), top = was ? was.scrollTop : 0;
  el.classList.toggle("shnew", !SHEET.html);
  el.innerHTML = html; SHEET.html = html;
  const pop = el.querySelector(".shpop"); if (pop) pop.scrollTop = top;
  el.querySelectorAll("[data-shback]").forEach(b => b.onclick = e => { e.stopPropagation(); sheetClose(); });
  el.querySelectorAll("[data-shk]").forEach(b => b.onclick = e => { e.stopPropagation(); sheetOpen(b.dataset.shk); });
  wire(el);
}

// A long list draws its first 30 cards only, 30 more each time its foot comes within a screen or two, or is tapped
// (Max, 12-12: "Should we hide some unless you scroll down?"; the Kalshi NBA tab drew about 1,700 slip rows each tap,
// letter and read). The page's render: upTo = cardsUpTo(cards, searching, keep) cards, then moreCardsHtml(rest), then
// after the list is in, moreCards(redraw). The card of a slip in keep (the ticket's, the
// slip page's) is always drawn. LAZY.reset() on a new tab or sport.
const LAZY = { step: 30, n: 30, io: null, reset() { this.n = this.step; } };
function cardsUpTo(cards, searching, keep, slipsOf, opened) {
  // (a search is drawn 30 at a time too since the second 12-12 pass: one letter, "a", finds most of the list)
  const want = new Set((keep || []).filter(Boolean));
  let must = want.size ? cards.findIndex(d => slipsOf(d).some(c => want.has(rk(c)))) + 1 : 0;
  // (and down to the last card a search opens, fewCards: a name typed out is drawn however far down its card is)
  if (opened) cards.forEach((d, i) => { if (opened(d)) must = Math.max(must, i + 1); });
  return Math.min(cards.length, Math.max(LAZY.n, must));
}
const moreCardsHtml = rest => (rest > 0 ? `<button type="button" class="morecards" id="morecards">${rest} more ${rest === 1 ? "card" : "cards"}</button>` : "");
function moreCards(redraw) {
  if (LAZY.io) LAZY.io.disconnect();
  const el = document.getElementById("morecards");
  if (!el) return;
  const more = () => { LAZY.n += LAZY.step; redraw(); };
  el.onclick = e => { e.stopPropagation(); more(); };
  if (!("IntersectionObserver" in window)) return;
  LAZY.io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { LAZY.io.disconnect(); more(); } }, { rootMargin: "0px 0px 1500px 0px" });
  LAZY.io.observe(el);
}

// One card open at a time (Max, 12-12: "add an auto collapse when another card is opened. But can't do a weird shift
// when the one you close is way up top"): opening a card folds every other, and the card tapped stays where it was on
// the screen, the page scrolled by however much the cards above it shrank. keepPlace(sel, redraw): sel finds the
// tapped card's header again after the redraw (the list is drawn anew).
function keepPlace(sel, redraw) {
  const at = el => (el ? el.getBoundingClientRect().top : null);
  const before = at(document.querySelector(sel));
  redraw();
  const el = document.querySelector(sel), after = at(el);
  if (before == null || after == null || Math.abs(after - before) < 1) return;
  // the nearest box that scrolls (the list on a PC), else the page
  let box = el.parentElement;
  while (box && box !== document.body && !(box.scrollHeight > box.clientHeight && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (box && box !== document.body) box.scrollTop += after - before; else window.scrollBy(0, after - before);
}

// The list drawn a card at a time (Max, 12-12, a second recording, the Kalshi NFL tab with 4,450 slips: "Still a little
// slow. Should be instant like all sites"). A redraw wrote the whole list into the page again, on every tap, letter and
// 4-second read, though a tap changes two cards and most reads change none. Now each card sits in a box of its own
// (.cw, display:contents: the layout is as before) and only a box whose HTML is not what it holds is written and wired.
// parts: [[key, html], ...] in order (the column heads, each card, the foot); wire(box): the handlers of what was written.
function patchCards(el, parts, wire) {
  let by = el._cw;
  if (!by || el.children.length !== by.size || [...el.children].some(n => n._ck === undefined)) { el.innerHTML = ""; by = el._cw = new Map(); }
  const want = new Set(parts.map(p => p[0]));
  for (const [k, n] of by) if (!want.has(k)) { n.remove(); by.delete(k); }
  let at = el.firstChild;
  for (const [k, h] of parts) {
    let n = by.get(k);
    if (!n) { n = document.createElement("div"); n.className = "cw"; n._ck = k; by.set(k, n); }
    if (n._h !== h) { n.innerHTML = h; n._h = h; wire(n); }
    if (n === at) at = at.nextSibling; else el.insertBefore(n, at);
  }
}

// A search's cards come up open when the name itself is on a few of them (a name typed out), folded when on many (its
// first letter). The rest of the game's cards, which a search also lists, stay folded. hits: the slips the name is on;
// cards: [[key, its slips], ...]. Returns the keys of the cards to open.
const FEW_CARDS = 3;
function fewCards(hits, cards) {
  if (!hits || !hits.length) return new Set();
  const on = new Set(hits), keys = cards.filter(([, cs]) => cs.some(c => on.has(c))).map(([k]) => k);
  return new Set(keys.length <= FEW_CARDS ? keys : []);
}
