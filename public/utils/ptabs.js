// The Parlays section's views as one row of tabs, on parlays.html and bettors.html alike (Max, 1-1, of the two pages: "Make these consistent. Rethink all of how we show it.
// And then make it more tabs at the bottom. We don't need all the words at the top. Look at our scanner board. More like that"). On a phone the row is at the bottom of the
// screen, just above the app's own bar (the page is in index.html's frame, which stops there); on a wide screen it is in the header. A tab of the other file opens that file
// at that view. The words that were above each list are behind the header's "?" (#help shows #say).
//   const T = parlayTabs({ page: "parlays" | "bettors", now: () => the tab on screen ("" for none, as on one bettor's page), go: key => { show that view } });
//   T.draw() after the view changes, T.back() once after the first list is drawn. parlayTabs.want("v" | "m") -> the tab the address asked for (?v=log, ?m=bets), taken off the address; "" when none.
// Tabs: open, alerts (parlays.html); all, bets (bettors.html). Same legs was one until 1-2 (Max: "I don't care about same leg tab"). Results (how each big parlay ended) was one until 1-1 (Max: "I don't care to look at plays as they hit").
function parlayTabs(o) {
  const TABS = [["open", "Parlays", "parlays"], ["alerts", "Alerts", "parlays"], ["all", "Bettors", "bettors"], ["bets", "Big bets", "bettors"]];
  const nav = document.createElement("nav");
  nav.className = "ptabs"; nav.id = "ptabs"; nav.setAttribute("aria-label", "Parlays and bettors");
  nav.innerHTML = TABS.map(([k, name]) => `<button type="button" data-tab="${k}">${name}</button>`).join("");
  (document.querySelector(".pghead") || document.body).appendChild(nav);
  document.body.classList.add("has-ptabs");
  nav.onclick = e => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    const t = TABS.find(x => x[0] === b.dataset.tab);
    const was = o.now(); if (was) put(was, scrollY);   // (each list is come back to where it was left; the tab you are on, tapped, goes to its top)
    if (t[2] !== o.page) { try { sessionStorage.setItem("ptabsGo", t[0]); } catch (_) {} location.href = t[2] === "parlays" ? "parlays.html?v=" + t[0] : "bettors.html?m=" + t[0]; return; }
    if (was && was !== t[0]) history.pushState({ tab: t[0] }, "");   // (so Back is the tab before, not the page before)
    o.go(t[0]); if (!was) history.replaceState({ tab: t[0] }, ""); draw(); scrollTo(0, was === t[0] ? 0 : got(t[0]));
  };
  const saved = () => { try { return JSON.parse(sessionStorage.getItem("ptabsY")) || {}; } catch (_) { return {}; } }, got = k => Number(saved()[k]) || 0;
  const put = (k, y) => { try { sessionStorage.setItem("ptabsY", JSON.stringify(Object.assign(saved(), { [k]: Math.round(y) }))); } catch (_) {} };
  addEventListener("popstate", e => { const k = e.state && e.state.tab, was = o.now(); if (!k || !was || k === was || !TABS.some(t => t[0] === k && t[2] === o.page)) return; put(was, scrollY); o.go(k); draw(); scrollTo(0, got(k)); });
  // The page calls this once its first list is drawn: opened by a tab of the other page, or by Back, the list is where it was left
  const back = () => { try { const k = sessionStorage.getItem("ptabsGo"); sessionStorage.removeItem("ptabsGo"); const nav = performance.getEntriesByType("navigation")[0], gone = nav && nav.type === "back_forward";
    if ((gone || k === o.now()) && got(o.now())) scrollTo(0, got(o.now())); } catch (_) {} };
  addEventListener("pagehide", () => { const k = o.now(); if (k) put(k, scrollY); });   // (so Back from the other page finds the place too)
  const help = document.getElementById("help"), say = document.getElementById("say");
  if (help && say) {
    say.classList.add("help"); help.setAttribute("aria-expanded", "false"); help.setAttribute("aria-controls", "say"); help.setAttribute("aria-label", "What this list shows");
    help.onclick = () => { const on = document.body.classList.toggle("helping"); help.setAttribute("aria-expanded", on); help.classList.toggle("on", on); };
  }
  function draw() { const now = o.now(); for (const b of nav.children) { const on = b.dataset.tab === now; b.classList.toggle("on", on); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); } }
  draw(); if (o.now() && !(history.state && history.state.tab === o.now())) history.replaceState({ tab: o.now() }, "");
  return { draw, back };
}
// The list while nothing has come yet: grey rows; or, where the read failed, what is wrong in plain words and a button that reads again (#again, the page's own)
parlayTabs.wait = err => err ? `<div class="empty fail"><b>${parlayTabs.fail(err)}</b><span>Trying again every few seconds.</span><button type="button" class="tbtn" id="again">Try now</button></div>`
  : `<div class="wait" role="status" aria-label="Loading">${'<div><i></i><i></i><i></i></div>'.repeat(6)}</div>`;
// A browser's own words for no connection, and a bare error number, said plainly; the server's own words stay
parlayTabs.fail = e => /^(Failed to fetch|Load failed|NetworkError.*|The network connection was lost.*|error (429|5\d\d))\.?$/i.test(e) ? "Can't reach the server." : esc(e);
parlayTabs.want = name => {
  try {
    const u = new URL(location.href), v = u.searchParams.get(name) || "";
    if (v) { u.searchParams.delete(name); history.replaceState(null, "", u.pathname + u.search + u.hash); }
    return v;
  } catch (_) { return ""; }
};
