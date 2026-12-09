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
// A slip's legs the sportsbooks and the exchanges are over 3 points apart on (sharp.py: priced at the lower of the two;
// only with SHARP_BLEND=1, off since 12-9: no leg carries their note without it), named on the row in words (Max, 12-8: "Replace the warning triangle on a leg with its reason in text"). stat(L): the
// leg's short name ("REB").
const booksApart = (legs, stat) => { const w = (legs || []).filter(L => L.sharp && L.sharp.warn);
  return w.length ? `<span class="wtag" title="The sportsbooks and the exchanges are over 3 points apart on ${w.length > 1 ? "these legs" : "this leg"}: priced at the lower of the two.">books disagree on ${esc([...new Set(w.map(stat))].join(", "))}</span>` : ""; };
// A card's slips: those at Min EV or better, then the rest behind "Show N below min EV", dimmed and by EV when shown
// (Max, 12-8: "Min EV filters per slip, not per player"). draw(c, last, below) draws one slip; every slip is drawn,
// a folded card's too, so a page can keep each slip's pieces. o: { open (the below-min slips shown), shut (the card
// folded to its header, ev (a slip's EV, where it is not c.ev: Compare's is its best price's) }.
function belowFold(card, slips, below, draw, o) {
  const ev = o.ev || (c => c.ev), lo = below.slice().sort((a, b) => ev(b) - ev(a));
  // (o.lazy, Compare: its draw keeps nothing, so a folded card's slips and the below-min ones not shown are not drawn
  // at all. 2,200 slips, nearly all of them folded away, were each drawn on every tap.)
  if (o.lazy && o.shut) return "";
  const a = slips.map((c, i) => draw(c, i === slips.length - 1 && !below.length, false));
  const b = o.lazy && !o.open ? [] : lo.map((c, i) => draw(c, i === lo.length - 1, true));
  if (o.shut) return "";
  const range = lo.length > 1 ? `${pct(ev(lo[0]))} to ${pct(ev(lo[lo.length - 1]))}` : lo.length ? pct(ev(lo[0])) : "";
  const tg = lo.length && slips.length ? `<button type="button" class="belowtg${o.open ? "" : " last"}" data-bt="${esc(card)}" title="${o.open ? "Fold the slips under Min EV again" : "The card's slips under Min EV, dimmed, best first"}">${o.open ? "Hide" : "Show"} ${lo.length} below min EV (${range})</button>` : "";
  return a.join("") + tg + (o.open ? b.join("") : "");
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
// The line at the foot of the list for the cards with no slip at Min EV (Max, 12-8: "1 game below min EV hidden: HOF @
// COLU −1.5% · Show"); shown, they are drawn under it, dimmed and in EV order. low: [[name, its best EV]], by EV.
function belowLine(low, shown) {
  if (!low.length) return "";
  const noun = low.every(d => / @ /.test(d[0] || "")) ? "game" : low.every(d => !/ @ /.test(d[0] || "")) ? "player" : "card";
  return `<div class="lowline">${low.length} ${noun}${low.length > 1 ? "s" : ""} below min EV ${shown ? "shown, dimmed" : "hidden: " +
    low.slice(0, 3).map(d => `${esc(d[0])} ${pct(d[1])}`).join(", ") + (low.length > 3 ? ", …" : "")} · <button type="button" data-lowall="1">${shown ? "Hide" : "Show"}</button></div>`;
}

// The legs, one line each: the leg, its fair value, and the sportsbooks' price with their logos (utils/legbooks.js),
// each number labelled ("fair -111", "books -103": Max, 12-8). The fair value's own sources (Novig, Kalshi, Polymarket;
// Pinnacle on soccer) are logos after it (L.fvb, server.js nvLegBooks; Max, 12-9: "Can we add to site where FV is
// coming from. What exchanges ... with their logos like we do for the other books fair value?"). Where the books and the exchanges are over 3 points apart, the reason in words, not a ⚠.
// o: { name(L), the leg's words; fair(L), the html of its number in place of "fair -111" (My bets: its fair when bet →
// now) }.
const LEG_WHY = { why: "3+ pts apart: priced at the lower", whyShift: "no book posts this line: priced at the lower" };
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
    const bk = window.legBooks ? window.legBooks(L, Object.assign({ bare: true }, LEG_WHY)) : "";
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
