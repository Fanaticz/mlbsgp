// The four books' prices for one slip, as Compare draws them (best.html), shared with the book tabs (nba_scan.html)
// so an opened slip reads the same on both (Max, 12-8: "Make this flawless and consistent. Not more patchwork").
// Compare's boxes won over the tabs' list of four lines ("Prediction markets · the same legs · last pull"): the same
// box as the row's own price, the best outlined in green, four across on a phone with nothing wrapping; the list spent
// a line on each book that had no price and wrapped its "10 min ago". The list's one extra, each price's age, is the
// box's last line. Plain script, after utils/fmt.js and utils/booklogos.js.
const BOOK_NAMES = { novig: "Novig", kalshi: "Kalshi", polymarket: "Polymarket", prophetx: "ProphetX" };

// One book's price box. e: the book's last answer for the slip, { x, at (ms) } or { why, again, at }, or none.
// o: { p, the slip's fair chance; top, the best price of the books shown; now, the server's time in ms; link, the
// price as a link into the book (text => html); age, the price's age on a line under it }.
function priceBox(b, e, o) {
  const name = BOOK_NAMES[b] || b;
  // (a book that has the legs but turned the ask away for now, a 429 or a refusal, says "busy": Max, 12-5, "Px has it")
  if (!(e && e.x > 1)) return `<div class="px none" title="${esc(e && e.why ? e.why : name + " has no price for these legs yet: open the slip and press Fetch PM")}"><b>—</b>` +
    `<small>${e && e.again ? (/new combos/.test(e.why || "") ? "week's limit" : "busy") : ""}</small></div>`;
  // the best price outlined in green; one over 30 minutes old dimmed (STALE_MS); its EV at the slip's fair value under it
  const best = o.top && e.x >= o.top - 1e-9, old = o.now - e.at > STALE_MS, ev = o.p ? pct(o.p * e.x - 1) : "", when = ago(o.now - e.at, "ago");
  return `<div class="px${best ? " top" : ""}${old ? " old" : ""}" title="${name} ${ax(e.x)}${ev ? ", " + ev + " EV" : ""}, asked ${when}">` +
    `<b>${o.link ? o.link(axc(e.x)) : axc(e.x)}</b>${ev ? `<small${best ? ' class="bev"' : ""}>${ev}</small>` : ""}${o.age ? `<small class="pxage">${when}</small>` : ""}</div>`;
}
// The opened slip's boxes, each book's logo over its box. books: [[book, e, link]] in the order to show.
function books4(books, p, now) {
  const top = Math.max(0, ...books.map(([, e]) => (e && e.x > 1 ? e.x : 0)));
  return `<div class="books4" style="--nb:${books.length}">` +
    books.map(([b, e, link]) => `<div>${window.bookLogo(b)}${priceBox(b, e, { p, top, now, link, age: true })}</div>`).join("") + `</div>`;
}
