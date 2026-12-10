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
// The slips a card shows, in its order: what belowFold lists (a card's "Other slips in this group" on a phone's page).
const cardShown = (slips, below, open, ev, order) => { ev = ev || (c => c.ev);
  return slips.concat(open ? below.slice().sort(order || ((a, b) => ev(b) - ev(a))) : []); };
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
const FVB_NAME = { novig: "Novig", kalshi: "Kalshi", polymarket: "Polymarket", pinnacle: "Pinnacle" };
function fvBooks(L) {
  const order = Object.keys(FVB_NAME);   // Novig first, as the venues are listed
  const b = Array.isArray(L.fvb) ? L.fvb.filter(x => FVB_NAME[x]).sort((x, y) => order.indexOf(x) - order.indexOf(y)) : [];
  if (!b.length || !window.bookLogo) return "";
  const names = b.map(x => FVB_NAME[x]);
  const tip = b.length > 1 ? `Fair value from ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}: each book's own, vig out, weighed by its size over its width`
    : `Fair value from ${names[0]}'s ${b[0] === "pinnacle" ? "no-vig price" : "book alone: no other exchange has a tight book on this line"}`;
  return ` <span class="lgbk fvb" title="${esc(tip)}">${b.map(x => window.bookLogo(x, "lgbki")).join("")}</span>`;
}
function legList(legs, o) {
  o = o || {};
  const name = o.name || (L => window.legText(L.text || ""));
  const rows = [...(legs || [])].sort((a, b) => window.legRank(a.text || "") - window.legRank(b.text || "")).map(L => {
    // (a leg's "Pinnacle +144, Novig's book says +158" line is not drawn since 12-9: Max, "Don't care about that.
    // Just put FV and pinny logo". The logos after the fair value say where it came from.)
    const how = L.from != null ? `from ${L.src ? esc(L.src) : L.from}` : "";
    const bk = window.legBooks ? window.legBooks(L, { bare: true }) : "";
    return `<div class="tleg"><span class="tln">${esc(name(L))}${how ? `<small>${how}</small>` : ""}</span><span class="tlf">${o.fair ? o.fair(L) : `<small class="lbl">fair</small> <b>${am(L.fair)}</b>`}${fvBooks(L)}</span><span class="tlb">${bk}</span></div>`;
  }).join("");
  return rows ? `<div class="tlegs">${rows}</div>` : "";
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

// The ticket of the slip picked (a PC; Max, 12-8: "Right (sticky, ~440px): the ticket for the selected slip, top to
// bottom: slip name + player/game, four stats (fair, Novig, EV, stake), priced age + Rescan, 'Open on Novig at <price> ·
// <stake>', I bet + Discord, legs, other venues, sportsbooks via Pikkit"). t: { name, marks, who, book (the price's
// name), fair, price, x, ev, evCls, growth, stake, stakeSub, priced (html), rescan, primary, primaryForm (the stake box
// is in it), ibet, dc, msg, mine, form, r, legs, more (makers, Kalshi's words), venues, venuesHead (Compare: "Venues", all
// four), pikkit }.
function ticketHtml(t) {
  const st = (k, v, sub, cls, logo) => `<div><span class="k">${logo || ""}${esc(k)}</span><b${cls ? ` class="${cls}"` : ""}>${v}</b><small>${sub || "&nbsp;"}</small></div>`;
  return `<div class="tk"><div class="tkl">Selected slip</div><div class="tkn">${esc(t.name)}${t.marks || ""}</div><div class="tks">${esc(t.who)}</div>` +
    `<div class="tkst">${st("Fair", t.fair)}${st(t.book, t.price, t.x, t.play ? "pos" : "", window.bookLogo ? window.bookLogo(t.book, "vlg") : "")}${st("EV", t.ev, t.growth, t.evCls)}${st("Stake", t.stake, t.stakeSub)}</div>` +
    `<div class="tkp"><span>${t.priced}</span>${t.rescan || ""}</div>` +
    (t.primary ? `<div class="tka${t.primaryForm ? " s3 kbetrow betform" : ""}">${t.primary}</div>` : "") +
    (t.ibet || t.dc ? `<div class="tkb">${t.ibet || ""}${t.dc || ""}</div>` : "") +
    `<div class="tkm">${t.msg ? esc(t.msg) : ""}</div>${t.mine || ""}${t.form || ""}` +
    (t.legs ? `<div class="tkh">Legs<span>${t.r || ""}</span></div>${t.legs}` : "") + (t.more || "") +
    (t.venues ? `<div class="tkh">${t.venuesHead || "Other venues"}</div>${t.venues}` : "") + (t.pikkit || "") + `</div>`;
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
// A tap on a slip opens it as a page of its own, in place of the slip unfolding under its row inside its card (Max,
// 12-10, with two mock-ups: "i was kinda brainstorming what it would look like to click into a bet instead of everthing
// expanding 3 times. i like this besides the ability to scroll through differnt Joe bets at the top"). So no "Slip 1 of
// 4" or arrows at the top: the card's other slips are a list on the page ("Other slips in this group"), each one a tap
// into its own page. Top to bottom: back, the name and the game, Rescan; the slip's numbers as its row has them (fair,
// the price, the edge, the QK $) and what is in; the slip's legs as pills; the legs with their fair values (the other books'
// prices on each leg under it, utils/legbooks.js); the other books' prices with one Fetch all; the card's other slips; the bet, "I bet" and Discord held at the foot. A PC keeps its
// ticket beside the list (ticketHtml). The book tabs and Compare draw the same page from their own numbers.
// s: { title, sub, rescan (html), pills [leg], book, price, x, play, ev, evCls, growth, fair, floor, floorLbl,
// stake: { qk, left, units, wins, mine (html), on }, form (a bet's notes), legs (html), legRows [[k, v]], more (html),
// sibs [{ k, legs [leg], ev, evCls, sub, size }], prices (html), fetchAll (html), pikkit (html), primary, primaryCls,
// ibet, dc, msg }.
function sheetHtml(s) {
  const pill = (t, dim) => `<span class="shp${dim ? " dim" : ""}">${esc(t)}</span>`;
  const own = new Set(s.pills || []);
  const st = (k, v, cls) => `<div><span>${esc(k)}</span><b${cls ? ` class="${cls}"` : ""}>${v}</b></div>`;
  const k = s.stake || {};
  // the stake: what is in on the name, a bar of it against the QK $, and what is left; nothing in, the QK $ and what it wins
  const stake = k.on > 0 && k.qk > 0 ? `<div class="shbar"><i style="width:${Math.min(100, Math.round(100 * k.on / Math.max(k.qk, k.on)))}%"></i></div>` +
      `<div class="shin">${k.mine || ""}<span class="shleft">${k.left > 0 ? `<b>$${k.left.toLocaleString()} left</b> of $${k.qk.toLocaleString()}` : `<b>full</b> · QK $${k.qk.toLocaleString()}`}</span></div>`
    : k.mine ? `<div class="shin">${k.mine}</div>` : "";
  const sibs = (s.sibs || []).map(o => `<button type="button" class="shsib" data-shk="${esc(o.k)}"><span class="shsl"><span class="shps">${o.legs.map(t => pill(t, own.has(t))).join("")}</span>` +
    `<small>${o.sub}</small></span><span class="shsr"><b class="${o.evCls || ""}">${o.ev}</b><small>${o.size || ""}</small></span></button>`).join("");
  return `<div class="shtop"><button type="button" class="shback" data-shback="1" aria-label="Back to the list">‹</button>` +
    `<div class="shti"><b>${esc(s.title)}</b><small>${esc(s.sub)}</small></div>${s.rescan || ""}</div>` +
    `<div class="shbody">` +
    // The slip's numbers at the top, as its row has them (Max, 12-10, with the row: "This should be all at the top when you
    // click into it"): fair; the price, boxed, with its x; the edge with its $ EV; the QK $ with its units.
    `<div class="shcard shpx"><span class="shk">${window.bookLogo ? window.bookLogo(s.book, "vlg") : ""}${esc(s.book)}</span><div class="shsum">` +
    `<div class="c"><b>${s.fair}</b><small>fair</small></div>` +
    `<div class="px ${s.price && s.price !== "—" ? (s.play ? "top" : "plain") : "none"}"><b>${s.price}</b><small>${s.x || ""}</small></div>` +
    `<div class="c">${s.play ? `<span class="evb pos">${s.ev}</span>` : `<span class="evt ${s.evCls || "lo"}">${s.ev}</span>`}<small>${s.growth || ""}</small></div>` +
    `<div class="c"><b>${k.qk > 0 ? "$" + k.qk.toLocaleString() : "—"}</b><small>${k.qk > 0 && k.units ? k.units + "u" : ""}</small></div></div>` +
    stake + (s.form || "") + `</div>` +
    (s.pills && s.pills.length > 1 ? `<div class="shps shpills">${s.pills.map(t => pill(t)).join("")}</div>` : "") +
    (s.legs ? `<div class="shcard"><div class="shh">Legs<span>Fair</span></div>${s.legs}` +
      ((s.legRows || []).length ? `<div class="shkv">${s.legRows.map(r => `<div><span>${r[0]}</span><b>${r[1]}</b></div>`).join("")}</div>` : "") + (s.more || "") + `</div>` : "") +
    // (Other prices above the other slips: Max, 12-10, "Move other PMs above other slips")
    (s.prices ? `<div class="shcard"><div class="shh shhb">Other prices${s.fetchAll || ""}</div>${s.prices}${s.pikkit || ""}</div>` : "") +
    (sibs ? `<div class="shcard"><div class="shh">Other slips in this group</div><div class="shsibs">${sibs}</div></div>` : "") +
    `</div>` +
    `<div class="shfoot">${s.msg ? `<div class="shmsg">${esc(s.msg)}</div>` : ""}<div class="shacts">` +
    (s.primary ? `<div class="sha1 ${s.primaryCls || ""}">${s.primary}</div>` : "") + (s.ibet || "") + (s.dc || "") + `</div></div>`;
}
// The other books' last prices as tiles, one a book (the page's own left out), then Pikkit's best sportsbook: the
// slip's page's "Other prices". o: venueList's { books, names, order, p, x, now, link, mark }, and pikkit: { val, sub,
// best } or null. Green: a price under 30 minutes old that pays more than the slip's own (or Compare's best), as in
// venueList; an older one muted, its age in amber.
function venueTiles(o) {
  const got = o.books || {}, has = b => got[b] && got[b].x > 1, nm = b => (o.names || {})[b] || b;
  const lg = b => (window.bookLogo ? window.bookLogo(b, "vlg") : "");
  const tile = (name, val, sub, cls, tip) => `<div class="shv${cls ? " " + cls : ""}"${tip ? ` title="${esc(tip)}"` : ""}><span class="shvn">${name}</span><b>${val}</b><small>${sub}</small></div>`;
  const t = o.order.map(b => {
    const e = got[b];
    if (!has(b)) return tile(lg(b) + esc(nm(b)), e && e.again ? (/new combos/.test(e.why || "") ? "week's limit" : "busy") : "—",
      e && e.why ? esc(e.why) : "Not fetched", "none", e && e.why ? e.why : "");
    const old = o.now - e.at > STALE_MS, best = !old && ("mark" in o ? b === o.mark : e.x > (o.x || 0) + 1e-9);
    return tile(lg(b) + esc(nm(b)), o.link ? o.link(b, e, amx(e.x)) : amx(e.x),
      (o.p ? pct(o.p * e.x - 1) + " · " : "") + (old ? `<span class="vage">${ago(o.now - e.at)} old</span>` : ago(o.now - e.at)), best ? "best" : old ? "old" : "");
  });
  if (o.pikkit !== undefined) t.push(o.pikkit ? tile("Pikkit", o.pikkit.val, o.pikkit.sub, o.pikkit.best ? "best" : "", o.pikkit.tip) : tile("Pikkit", "—", "Not fetched", "none"));
  return `<div class="shvs">${t.join("")}</div>${o.msg ? `<div class="vmsg">${esc(o.msg)}</div>` : ""}`;
}
// (The pills are a slip's legs as its name has them, "17+ PTS"; in "Other slips in this group" the legs a slip
// shares with the one open are dimmed, so what differs stands out.)
// The page's state: SHEET.k, the slip open (a page's own key for it), or null. sheetInit(redraw) once a page; the
// page's render calls sheetDraw(html, wire) with the page's html for SHEET.k (null closes it). The phone's back gesture
// closes it too (a history entry while it is open).
const SHEET = { k: null, html: "", redraw: null };
function sheetInit(redraw) {
  SHEET.redraw = redraw;
  window.addEventListener("popstate", () => { if (SHEET.k) { SHEET.k = null; SHEET.redraw(); } });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && SHEET.k) sheetClose(); });
}
function sheetEl() {
  let el = document.getElementById("sheet");
  if (!el) { el = document.createElement("div"); el.id = "sheet"; el.hidden = true; document.body.appendChild(el); }
  return el;
}
function sheetOpen(k) {
  const was = SHEET.k;
  SHEET.k = k;
  try { if (was) history.replaceState({ sheet: k }, ""); else history.pushState({ sheet: k }, ""); } catch (_) {}
  SHEET.html = ""; SHEET.redraw();
  sheetEl().scrollTop = 0;
}
function sheetClose() {
  if (!SHEET.k) return;
  if (history.state && history.state.sheet) { history.back(); return; }   // (popstate draws the list again)
  SHEET.k = null; SHEET.redraw();
}
function sheetDraw(html, wire) {
  const el = sheetEl();
  document.documentElement.classList.toggle("sheeton", !!html);
  if (!html) { el.hidden = true; if (SHEET.html) { el.innerHTML = ""; SHEET.html = ""; } return; }
  el.hidden = false;
  // a stake being typed, or a press on its way: drawn again once it is left
  const ae = document.activeElement;
  if (ae && ae.tagName === "INPUT" && el.contains(ae)) return;
  if (html === SHEET.html) return;
  const top = el.scrollTop;
  el.innerHTML = html; SHEET.html = html; el.scrollTop = top;
  el.querySelectorAll("[data-shback]").forEach(b => b.onclick = e => { e.stopPropagation(); sheetClose(); });
  el.querySelectorAll("[data-shk]").forEach(b => b.onclick = e => { e.stopPropagation(); sheetOpen(b.dataset.shk); });
  wire(el);
}
