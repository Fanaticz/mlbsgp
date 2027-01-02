// The Parlays section's views as one row of tabs, on parlays.html and bettors.html alike (Max, 1-1, of the two pages: "Make these consistent. Rethink all of how we show it.
// And then make it more tabs at the bottom. We don't need all the words at the top. Look at our scanner board. More like that"). On a phone the row is at the bottom of the
// screen, just above the app's own bar (the page is in index.html's frame, which stops there); on a wide screen it is in the header. A tab of the other file opens that file
// at that view. The words that were above each list are behind the header's "?" (#help shows #say).
//   const T = parlayTabs({ page: "parlays" | "bettors", now: () => the tab on screen ("" for none, as on one bettor's page), go: key => { show that view } });
//   T.draw() after the view changes. parlayTabs.want("v" | "m") -> the tab the address asked for (?v=log, ?m=bets), taken off the address; "" when none.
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
    if (t[2] === o.page) { o.go(t[0]); draw(); scrollTo(0, 0); } else location.href = t[2] === "parlays" ? "parlays.html?v=" + t[0] : "bettors.html?m=" + t[0];
  };
  const help = document.getElementById("help"), say = document.getElementById("say");
  if (help && say) {
    say.classList.add("help"); help.setAttribute("aria-expanded", "false"); help.setAttribute("aria-controls", "say"); help.setAttribute("aria-label", "What this list shows");
    help.onclick = () => { const on = document.body.classList.toggle("helping"); help.setAttribute("aria-expanded", on); help.classList.toggle("on", on); };
  }
  function draw() { const now = o.now(); for (const b of nav.children) { const on = b.dataset.tab === now; b.classList.toggle("on", on); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); } }
  draw();
  return { draw };
}
parlayTabs.want = name => {
  try {
    const u = new URL(location.href), v = u.searchParams.get(name) || "";
    if (v) { u.searchParams.delete(name); history.replaceState(null, "", u.pathname + u.search + u.hash); }
    return v;
  } catch (_) { return ""; }
};
