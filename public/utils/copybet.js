// Copy bet, on a parlay wherever one is listed: the Bettors page (Max, 12-31: "Also need. Way to copy bets on bettor page") and the Parlays tab (Max, 12-31: "Just let me bet inside app").
// Two taps, always: Get price asks the book what it pays for the stake typed, and only the Bet button then shown buys (server.js /api/bettors/copy). Nothing is ever bought by itself.
// liveFv(book, ticker), if given: a live parlay's FV off its legs' prices this moment, or null.
// Needs utils/booklogos.js, utils/fmt.js (kalshiCombo, copyLegs, zeroAsk) and utils/copybet.css. The page gives: you (utils/mybets.js), headers(), draw(), listed(book, ticker) -> its legs' words.
// box(book, ticker, { theirs: the odds they got, lk: "KX...,-KX...", L: its legs' words, no: why it can't be bought here, live: a game of it is on, got: the words under those odds }) -> the buttons, and the open box; tap(e), typed(e), key(e): the list's own events.
// Bet on Novig (Max, 1-2: "Can we have a bet on novig button where it opens it up in Novig?"): a link that opens Novig's app with the parlay's legs in its slip, where Novig has every one of them
// (server.js /api/bettors/novig, asked as a parlay is opened). The stake and the bet are made there, never here. Where Novig has not got them all, the row says which it lacks.
"use strict";
function copyBet(o) {
  const oddsOf = x => (x >= 100 ? Math.round(x).toLocaleString("en-US") : x.toFixed(x >= 10 ? 1 : 2)) + "x", cash = v => "$" + Math.round(v).toLocaleString("en-US"), pct1 = v => `<span class="${v >= 0 ? "up" : "dn"}">${v >= 0 ? "+" : "\u2212"}${Math.abs(100 * v).toFixed(Math.abs(v) >= 0.1 ? 0 : 1)}%</span>`;
  let C = null;
  const mark = book => bookLogo(book === "poly" ? "polymarket" : "kalshi", "bk");
  const openOn = (book, t) => book === "kalshi" ? `<a class="tbtn" href="${esc(kalshiCombo(t))}" target="_blank" rel="noopener">${mark(book)}Open on Kalshi</a>` : `<button type="button" class="tbtn" data-legs="${esc(book + "|" + t)}">${mark(book)}Copy legs</button>`;
  const NV = new Map();   // a parlay -> what Novig has of it: { at, ids } or { at, miss } or, while it is asked, { at }
  function novigAsk(k, book, lk, L) {
    const h = NV.get(k); if (h && Date.now() - h.at < (h.bad ? 30000 : 10 * 60000)) return h;
    const T = Array.isArray(lk) ? lk : String(lk || "").split(","), n = { at: Date.now() }; if (!L || !L.length || T.length !== L.length || typeof fetch !== "function") return n;
    if (h) Object.assign(n, { ids: h.ids, miss: h.miss });
    NV.set(k, n);
    fetch(`/api/bettors/novig?book=${book}&legs=${encodeURIComponent(JSON.stringify(L.map((x, i) => [T[i], x.text, x.lg || "", x.start || 0])))}`, { cache: "no-store", headers: o.headers() })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error()))).then(j => { n.ids = j.ids; n.miss = j.miss; }, () => { n.bad = true; })
      .then(() => { if (!(document.activeElement && document.activeElement.id === "cpS")) o.draw(); });
    return n;
  }
  function onNovig(k, book, lk, L) {
    const n = novigAsk(k, book, lk, L), ids = n.ids;
    if (ids && ids.every(i => /^[0-9a-f-]{36}$/i.test(i))) return [`<a class="tbtn" href="${PHONE ? "novigapp://events/" : "/n/"}${ids.join(",")}"${PHONE ? "" : ' target="_blank" rel="noopener"'}>${bookLogo("novig", "bk")}Bet on Novig</a>`, /(^|,)-?KX[A-Z0-9]+PROT-/.test(String(lk || "")) ? '<span class="cant">On Novig it comes without player protection.</span>' : ""];
    const over = new Set((L || []).filter(x => x.won != null).map(x => x.text)), m = n.miss || [];
    if (m.some(x => over.has(x))) return ["", '<span class="cant">Not on Novig: some of its legs are already over.</span>'];
    return ["", m.length ? `<span class="cant">Not on Novig: ${esc(m.slice(0, 2).join(", "))}${m.length > 2 ? ` and ${m.length - 2} more` : ""}.</span>` : ""];
  }
  function box(book, t, { theirs, lk, L, no, live, got }) {
    const k = book + "|" + t, on = C && C.k === k, q = on && C.q, nm = book === "poly" ? "Polymarket" : "Kalshi", nv = onNovig(k, book, lk, L);
    // (the odds to beat, by the buttons: on a long parlay the slip's own are off the screen by here. Max, 1-2: "Show odds at the bottom when copying a bet. Hard to know target odds". Once a price is read they stand beside it)
    const aim = theirs > 1 && !q ? `<div class="aim"><span>${got ? got[0].toUpperCase() + got.slice(1) : "They got"}</span><b>${oddsOf(on ? C.x : theirs)}</b></div>` : "";
    const acts = `${on ? "" : aim}<div class="acts">${no ? `<span class="cant">Can't bet here: ${esc(no)}.</span>` : on ? "" : `<button type="button" class="tbtn main" data-copy="${esc(k)}" data-x="${theirs}">Copy bet</button>`}${openOn(book, t)}${nv[0]}${nv[1]}</div>`;
    if (!on || (no && !C.busy && !C.msg)) return acts;
    const st = C.busy ? " disabled" : "", ageOut = q && Date.now() - q.at > q.good;
    const you = o.you.bad(book), have = o.you.line(book, t, lk, L), some = o.you.some(book, t, lk, L);
    const lp = q && q.begun && o.liveFv ? o.liveFv(book, t) : null, fv = q && (q.fv || lp), ev = q && (q.ev != null ? q.ev : lp ? lp * q.x - 1 : null);   // (lp: the live FV of the legs' own prices, only said: the press is held to its price as before)
    const on_ = (q ? q.live : live) ? `<p class="lv"><b>LIVE</b> ${q && q.score && q.score.length ? `${q.score.map(esc).join(". ")}. ` : "A game in this parlay has started. "}${q ? "This price is good for 10 seconds." : "Prices move fast: one is good for 10 seconds."}</p>` : "";   // (live: a game being played with its leg not decided. q.begun: one of its games has started, over or not, so our pregame FV is gone)
    return `<div class="cp">${aim}${on_}${have}${some || you ? `<p style="margin:0 0 8px">${some}${esc(you)}</p>` : have ? '<div style="height:8px"></div>' : ""}<div class="in"><label for="cpS">Stake $</label><input id="cpS" type="text" inputmode="decimal" autocomplete="off" value="${esc(C.stake)}"${st}><button type="button" class="tbtn${q ? "" : " get"}" data-cp="price"${st}>${C.busy === "price" ? "Asking…" : q ? "New price" : "Get price"}</button><button type="button" class="tbtn" data-cp="close"${st}>Close</button></div>` +
      (q ? `<div class="q"><div><b>${oddsOf(q.x)}</b><span class="c">${nm} now</span></div><div><b>${oddsOf(C.x)}</b><span class="c">${got || "they got"}</span></div><div><b>${fv ? oddsOf(1 / fv) : "—"}</b><span class="c">${lp ? "live FV" : "our FV"}</span></div><div><b>${ev == null ? "—" : pct1(ev)}</b><span class="c">EV%</span></div></div>` +
        (ageOut ? "<p>That price is too old to bet. Get it again.</p>" : `<button type="button" class="go" data-cp="bet"${st}>${C.busy === "bet" ? "Betting…" : `Bet ${cash2(q.stake)}${q.live ? " live" : ""} at ${oddsOf(q.x)}`}</button>`) +
        `<p>${ev != null && ev < 0 ? `By ${lp ? "the live" : "our"} FV this is a losing bet at these odds. ` : lp ? "Live FV is Kalshi's own price on each leg, multiplied. " : q.fv ? `QK is ${cash(q.qk)}. ` : `No FV: ${esc(q.why || "not read")}. `}Pays ${cash(q.stake * q.x)}. Bought only if it still pays about that, up to 3% less${q.live ? ", and not if it jumps, as something may have just happened in the game" : ""}.${q.first ? " The first Polymarket bet from here is $2, to see it land on the right side." : ""}</p>` : C.msg ? "" : `<p>This asks ${nm} what it pays for that stake now. Nothing is bought until you tap Bet.</p>`) +
      (C.msg ? `<p class="${C.ok ? "up" : "err"}" role="status">${esc(C.msg)}</p>` : "") + `</div>` + acts;
  }
  // (betTicket, betSend: as nba_scan.html's; a press the phone lost is asked after, never sent again)
  const betTicket = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12));
  async function betSend(url, H, body, onWait) {
    const ticket = betTicket();
    try {
      const r = await fetch(url, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, H), body: JSON.stringify(Object.assign({}, body, { ticket, soon: true })) });
      const j = await r.json().catch(() => ({}));
      if (!j.pending) return { code: r.status, body: j };
    } catch (_) { /* the phone gave up on the request: the server may well be placing it */ }
    if (onWait) onWait();
    const t0 = Date.now();
    while (Date.now() - t0 < 3 * 60000) {
      await new Promise(ok => setTimeout(ok, 3000));
      try {
        const r = await fetch("/api/nba/bet-late?t=" + encodeURIComponent(ticket), { cache: "no-store", headers: H });
        const j = await r.json().catch(() => ({}));
        if (r.status === 404 && Date.now() - t0 > 30000) return { lost: "never" };
        if (r.ok && !j.busy) return { code: j.code || 200, body: j.body || {} };
      } catch (_) { /* no connection for now: ask again */ }
    }
    return { lost: "unknown" };
  }
  const cash2 = v => "$" + Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 }), stakeOf = () => Math.round(Number(String(C.stake).replace(/[$,\s]/g, "")) * 100) / 100;
  async function copyDo(what) {
    if (!C || C.busy) return;
    if (what === "close") { C = null; return o.draw(); }
    const c = C, [book, t] = c.k.split("|"), H = o.headers(), nm = book === "poly" ? "Polymarket" : "Kalshi"; c.msg = ""; c.ok = false;
    if (what === "price") {
      const stake = stakeOf(); c.q = null;
      if (!(stake >= 1)) { c.msg = "Type a stake of $1 or more."; return o.draw(); }
      c.busy = "price"; o.draw(); const mine = o.you.load(true);
      try {
        const r = await fetch("/api/bettors/copy", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, H), body: JSON.stringify({ book, t, stake }) }), j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `error ${r.status}`);
        await mine; c.q = Object.assign(j, { at: Date.now() }); if (j.stake !== stake) c.stake = String(j.stake);
        setTimeout(() => { if (C === c && c.q === j) o.draw(); }, j.good + 200);
      } catch (e) { c.msg = e.message; }
    } else {
      const q = c.q; if (!q || stakeOf() !== q.stake) return;
      const ask = zeroAsk(c.k, q.stake, q.qk); if (ask) { c.msg = ask; return o.draw(); }
      c.busy = "bet"; o.draw();
      const r = await betSend("/api/bettors/copy", H, { book, t, stake: q.stake, x: q.x, buy: true }, () => { c.msg = "Still going. Don't bet it again yet."; c.ok = true; if (C === c) o.draw(); });
      const b = r.body && r.body.bet; c.q = null; c.ok = !!b;
      c.msg = b ? `Bought: ${cash2(b.cost || b.stake)} at ${oddsOf(b.x)}.${b.side === "yes" ? "" : ` ${nm} does not show the position yet: check it there.`}` : r.lost === "never" ? "The server never got this press. Nothing was bought." : r.lost ? `No word of how it ended. Look at your ${nm} positions before trying again.` : (r.body && r.body.error) || `error ${r.code}`;
      if (b) { o.you.load(true); setTimeout(() => o.you.load(true), 12000); }   // (a new parlay can take Kalshi a while to list)
    }
    c.busy = ""; o.draw();
  }
  return {
    box, openOn, typing: () => !!(document.activeElement && document.activeElement.id === "cpS"),
    tap(e) {
      // (from the top window: the page sits in a frame, where an iPhone does nothing with a novigapp:// link; as best.html)
      const nv = e.target.closest('a[href^="novigapp:"]'); if (nv) { e.preventDefault(); try { window.top.location.href = nv.href; } catch (_) { location.href = nv.href; } return true; }
      const cl = e.target.closest("[data-legs]"); if (cl) { const [book, t] = cl.dataset.legs.split("|"), L = o.listed(book, t); if (L) copyLegs(cl, L); return true; }
      const cb = e.target.closest("[data-copy]"); if (cb) { if (!C || !C.busy) C = { k: cb.dataset.copy, x: Number(cb.dataset.x), stake: "100", q: null, busy: "", msg: "" }; o.draw(); return true; }
      const cp = e.target.closest("[data-cp]"); if (cp) copyDo(cp.dataset.cp);
      return !!cp || !!e.target.closest(".cp");
    },
    // (a stake changed after a price was shown: the price is for the old one, so it goes)
    typed(e) { if (e.target.id !== "cpS" || !C) return; C.stake = e.target.value; if (C.q || C.msg) { C.q = null; C.msg = ""; const at = e.target.selectionStart; o.draw(); const i = document.getElementById("cpS"); i.focus(); try { i.setSelectionRange(at, at); } catch (_) {} } },
    key(e) { if (e.target.id === "cpS" && e.key === "Enter") copyDo("price"); },
  };
}
