// A bet slip as Pikkit draws one and as My bets' tracker does (utils/track_today.js), for the four lists of Whale Watcher and a bettor's page (Max, 1-1: "let's redesign the slips to match the
// new Pikkit like tool going in and the other pages. logos. Etc."): the teams' logos and the players' pictures, "3-leg parlay", the dollars and the odds at the right, then a line a leg. Plain on purpose
// (Max, 1-2, of a first one with a box a leg, the matchup under each and a row of numbers: "It all feels a little busy"): the games and the numbers are there once it is tapped.
//   BetSlip.html({ L, games, attrs, open, title, sub, right: [the big one, the small one, its color: "pos", "neg"], foot: [[name, html]...], on: the foot's name sorted by, have(i), more, moreKey, under, tap: the word that says a tap opens it, boxes: false for none })
//     L: [{ text, lg, start, won, prot, g, on, head }]; games: the server's (betGames.js), { g: { lg, a: { k, n, s, l }, h, st, d } }. have(i): html beside leg i; sub, right, foot, more, under: html already.
//   BetSlip.sorts(cols, key, dir) -> the row of sort buttons (data-k); gameLine(x, games); titleOf(L)
// Needs utils/fmt.js (esc, teamLogo, collegeLogo, soccerLogo, soccerShort, protTag), teamnames.js, collegelogos.js, soccerlogos.js. Looks: betslip.css.
"use strict";
window.BetSlip = (function () {
  const ESPN = /^https:\/\/a\.espncdn\.com\//, PRO = /^(nba|nfl|nhl)$/, COL = /^(cbb|cfb|wcbb)$/, GONE = ' alt="" loading="lazy" onerror="this.remove()"';
  // A side's logo: the app's own file by its code or its name, else the one ESPN gave. None for a team only guessed at.
  const logo = (lg, s) => !s ? "" : (PRO.test(lg) ? teamLogo(lg, s.k) : COL.test(lg) ? (s.n ? collegeLogo(s.n) : "") : lg === "soccer" && s.n ? soccerLogo(s.n) : "") || (ESPN.test(s.l || "") ? `<img class="tlogo" src="${esc(s.l)}"${GONE}>` : "");
  // (ESPN's small cut of the picture: the whole one is 200 KB)
  const face = (h, who) => h && /^(nba|nfl|nhl)$/.test(h[0]) && /^\d+$/.test(h[1]) ? `<img class="hd" src="https://a.espncdn.com/combiner/i?img=/i/headshots/${h[0]}/players/full/${h[1]}.png&amp;w=96&amp;h=70&amp;cb=1" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('i'),{textContent:'${/^[A-Z]/i.test(who || "") ? who[0].toUpperCase() : "?"}'}))">` : "";
  const LEAGUE = [[/^(NBA|WNBA)$/, "nba"], [/^NFL$/, "nfl"], [/^NHL$/, "nhl"], [/^(CBB|WCBB)$/, "cbb"], [/^CFB$/, "cfb"], [/^(ATP|WTA|ITF\w*|UTR|Tennis)$/, "tennis"], [/^(EPL|EFL|La Liga|Ligue 1|Serie A|Bundesliga|MLS|UCL|Saudi|A-League|Liga MX)$/, "soccer"]];
  const league = lg => { const f = (LEAGUE.find(x => x[0].test(lg || "")) || [])[1]; return f ? `<img src="logos/leagues/${f}.png" alt="">` : ""; };
  // Up to three pictures: each leg's player, or the team it is on; a total's two teams; a league's logo where its teams are not known
  function pics(L, games) {
    const out = [], add = x => { if (x && !out.includes(x) && out.length < 3) out.push(x); };
    for (const x of L) { const g = games && games[x.g]; add(face(x.head, x.text) || (g ? x.on ? logo(g.lg, g[x.on]) : "" : league(x.lg))); }
    for (const x of L) { const g = games && games[x.g]; if (g && !x.head && !x.on) { add(logo(g.lg, g.a)); add(logo(g.lg, g.h)); } }
    if (!out.length) add(L.map(x => league(x.lg)).find(Boolean));
    if (!out.length && L.length === 1) out.push(`<i>${esc(String(L[0].text || "?").trim().charAt(0).toUpperCase())}</i>`);   // (crypto, or a league with no logo: its first letter, so the names still line up)
    return `<span class="bs-pics n${out.length}" aria-hidden="true">${out.join("")}</span>`;
  }
  const now = () => Date.now() / 1000, when = t => { const d = new Date(t * 1000), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5), c = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return days === 0 ? c : days > 0 && days < 7 ? d.toLocaleDateString([], { weekday: "short" }) + " " + c : d.toLocaleDateString([], { month: "short", day: "numeric" }); };
  const codeOf = (g, s) => g.lg === "soccer" && s.n ? soccerShort(s.n) : COL.test(g.lg) && !g.st ? s.n || s.k : s.k || s.n;
  const cols = x => /^W?C[BF]B$/.test(x.lg || "") ? esc(x.lg) : "";   // (a college's logo and name are the same in football and basketball, on the same day)
  // "BOS 88 – 91 UTA · Q4 4:11", "KC @ LAC · Sat 4:30 PM"; the league alone where the two teams are not known. quiet: a bet that is over, where no leg is live.
  function gameLine(x, games, quiet) {
    const g = games && games[x.g], t = (g && g.t) || x.start, on = t && t <= now(), late = on && t < now() - 4 * 3600, play = g && g.st && g.st !== "pre";
    const at = play ? g.st === "in" && !quiet ? `<span class="lv">${esc(g.d || "Live")}</span>` : esc(g.d || "Final") : !t ? "" : !on ? esc(when(t)) : x.won != null ? "" : quiet ? "no result yet" : late ? "Started" : '<span class="lv">Live</span>';
    const mid = g && (play && g.a.s !== undefined && g.h.s !== undefined ? `<b>${esc(g.a.s)} – ${esc(g.h.s)}</b>` : g.lg === "soccer" ? "v" : "@");
    return [g && cols(x), g ? `<span class="gm">${esc(codeOf(g, g.a))} ${mid} ${esc(codeOf(g, g.h))}</span>` : esc(x.lg || ""), at].filter(Boolean).join(" · ");
  }
  const leg = (x, games, have, quiet, open) => { const r = x.won == null ? "" : x.won >= 0.99 ? "in" : x.won <= 0.01 ? "out" : "void";
    return `<div class="bs-l ${r}">${pics([x], games)}<div><div class="t">${esc(x.text)}${typeof protTag === "function" ? protTag(x) : ""}${have || ""}</div>${open ? `<div class="s">${gameLine(x, games, quiet)}</div>` : ""}</div><span class="r">${r ? (r === "in" ? "Won" : r === "out" ? "Lost" : Math.abs(x.won - 0.5) < 0.005 ? "Void" : `Paid ${Math.round(100 * x.won)}¢`) : open ? "" : [cols(x), brief(x, games, quiet)].filter(Boolean).join(" · ")}</span></div>`; };
  // on(x): this leg is being played now: begun in the last four hours with no result, or in play on the scoreboard. The LIVE tag, Hide live and the leg's own word go by this one
  // rule (1-2: a slip was LIVE over a leg that said Started)
  const on = (x, games) => { const g = games && games[x.g], t = (g && g.t) || x.start; if (x.won != null) return false; return g && g.st && g.st !== "pre" ? g.st === "in" : !!t && t <= now() && t >= now() - 4 * 3600; };
  const titleOf = L => L.length < 2 ? (L[0] ? L[0].text : "Parlay") : `${L.length}-leg ${L[0].g && L.every(x => x.g === L[0].g) ? "SGP" : "parlay"}`;
  const tally = L => { const w = L.filter(x => x.won != null && x.won >= 0.99).length, l = L.filter(x => x.won != null && x.won <= 0.01).length; return [w ? `${w} won` : "", l ? `${l} lost` : ""].filter(Boolean).join(", "); };
  // The line a leg gets while its slip is shut: one line, the game's score or start at the right (Max, 1-2: "It all feels a little busy"); the matchup comes with a tap
  function brief(x, games, quiet) {
    const g = games && games[x.g], t = (g && g.t) || x.start, on = t && t <= now(), play = g && g.st && g.st !== "pre", score = play && g.a.s !== undefined && g.h.s !== undefined ? `${esc(g.a.s)}–${esc(g.h.s)}` : "";
    if (play && g.st === "in" && !quiet) return `${score} <span class="lv">${esc(g.d || "Live")}</span>`;
    return score || (!t || quiet ? "" : !on ? esc(when(t)) : t < now() - 4 * 3600 ? "Started" : '<span class="lv">Live</span>');
  }
  const FEW = 4;   // (a long parlay shows its first four legs until it is tapped)
  function html(o) {
    // A long open parlay's legs still to be decided come first, those on now before the rest (1-2: four legs Won, and the one that mattered under "+ 3 more legs"). at: where a leg was in L
    const was = o.L || [], rank = x => x.won != null ? 2 : on(x, o.games) ? 0 : 1, at = was.map((x, i) => i), first = !o.quiet && was.length > FEW + 1 && was.some(x => rank(x) !== 1);
    if (first) at.sort((a, b) => rank(was[a]) - rank(was[b]) || a - b);
    const L = at.map(i => was[i]), all = o.open || L.length <= FEW + 1 ? L : L.slice(0, FEW), rest = L.length - all.length, [big, small, col] = o.right || [];
    const tap = o.more && o.moreKey, btn = o.boxes === false ? "" : rest || (o.open && o.moreKey) || o.more ? `<button type="button" class="bs-more"${o.moreKey ? ` data-more="${esc(o.moreKey)}"` : ""} aria-expanded="${!!o.open}">${o.open ? o.less || "Show fewer legs" : rest ? `+ ${rest} more leg${rest > 1 ? "s" : ""}${o.rest ? o.rest(at.slice(all.length)) : ""}${o.more ? " and details" : ""}` : o.more}</button>` : "", last = tap && o.open;   // (opened for its details, what closes it is under them; its top opens and closes it too, as on the other lists)
    return `<div class="bs${o.open ? " open" : ""}${tap ? " tap" : ""}"${o.attrs ? " " + o.attrs : ""}><div class="bs-h">${o.boxes === false ? pics(L, o.games) : ""}<div class="w"><b>${o.title || esc(titleOf(L))}</b><small>${o.sub || ""}</small></div>${o.right ? `<div class="m"><b class="${col || ""}">${big}</b><small>${small || "&nbsp;"}</small></div>` : ""}</div>` +
      (o.over || "") + (o.boxes === false ? "" : L.length ? all.map((x, i) => leg(x, o.games, o.have && o.have(at[i]), o.quiet, o.open)).join("") : '<div class="bs-l"><div class="t">Legs not read yet</div></div>') +
      (last ? "" : btn) +
      ((o.foot && o.foot.length) || o.tap ? `<div class="bs-f">${(o.foot || []).map(([k, v]) => `<span${k && k === o.on ? ' class="on"' : ""}>${k ? `<i>${k}</i> ` : ""}${v}</span>`).join("")}${o.tap ? `<button type="button" class="bs-tap" aria-expanded="${!!o.open}">${o.open ? "Close" : o.tap}</button>` : ""}</div>` : "") + (o.under || "") + (last ? btn : "") + `</div>`;
  }
  // The sort: cols are the lists' own, [key, name, the cell, what it sorts by]
  const sorts = (cols, k, d) => `<div class="bs-sort" role="group" aria-label="Sort by">${cols.filter(c => c[3]).map(c => `<button type="button" data-k="${c[0]}"${c[0] === k ? ` class="on" aria-pressed="true" title="${d < 0 ? "Most first" : "Least first"}"` : ' aria-pressed="false"'}>${c[1]}${c[0] === k ? (d < 0 ? " ▼" : " ▲") : ""}</button>`).join("")}</div>`;
  // The page's Filters button: what is set once and left (Following, Hide bots, Hide live, the sort) is behind it, so the list starts under one row. changed(): draw again.
  function filters(bar, changed) {
    const b = document.createElement("button"); b.type = "button"; b.className = "tbtn"; b.id = "filt"; b.textContent = "Filters"; b.setAttribute("aria-expanded", "false"); bar.appendChild(b);
    b.onclick = () => { b.setAttribute("aria-expanded", document.body.classList.toggle("filt")); changed(); };
    return { draw(show, on) { b.style.display = show ? "" : "none"; b.classList.toggle("on", !!on); } };
  }
  // A new read drawn under your finger: the slip that is open, else the one at the top of the screen, stays where it is as new ones come in above it. At the top of the page with none open, the new ones show.
  const nameOf = e => e.dataset.w || e.dataset.t || e.dataset.id || ((e.querySelector("[data-more]") || { dataset: {} }).dataset.more) || "";
  function steady(list, draw) {
    const all = () => [...list.children].filter(e => e.matches(".bs, .br") && nameOf(e)), box = e => e.getBoundingClientRect(), on = all().filter(e => box(e).bottom > 90 && box(e).top < innerHeight);
    const e = on.find(e => e.classList.contains("open")) || (scrollY > 40 ? on[0] : null), k = e && nameOf(e), was = e && box(e).top;
    draw();
    const then = k && all().find(e => nameOf(e) === k); if (then) { const by = box(then).top - was; if (Math.abs(by) > 1) scrollBy(0, by); }
  }
  // change() draws the lists again with the slip el open or shut. One shut from far down is brought back under the page's bars, not left screens above (1-2)
  function turn(el, change) {
    const l = el.closest("#list"), i = l ? [...l.querySelectorAll(".bs")].indexOf(el) : -1, was = el.classList.contains("open"); change();
    const now = was && i >= 0 && l.querySelectorAll(".bs")[i], bar = document.getElementById("bar"), top = bar ? bar.getBoundingClientRect().bottom : 0;
    if (now && now.getBoundingClientRect().top < top) scrollBy(0, now.getBoundingClientRect().top - top - 50);
  }
  return { html, turn, sorts, filters, steady, gameLine, on, titleOf, tally, FEW };
})();
