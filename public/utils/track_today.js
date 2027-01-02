// The Today tab of the bet tracker (public/bet_review.html; Max, 1-1, with two recordings of Pikkit's app: "Let's make a
// Pikkit inside the tool instead of our bet history now"; "Just need a today tab and a history tab").
//   TrackToday.draw(el, data, opt)   data: GET /api/nba/tracker's answer (server.js); opt.series(bet id, leg index): a
//   promise of the leg's number through its game, or null; opt.day("2027-01-01"): that day on History; opt.tag: a tag set
// Drawn again every 20 s while games are on: each block is changed only where its words changed, so the scroll, the
// games' strip, an opened bet and the sort stay as they were, and the card being read stays where it is on the screen (hold). No CLV here (Max, 12-29: "Remove anything about CLV").
// Uses utils/betsay.js (a leg's words), fmt.js, booklogos.js, teamnames.js, collegelogos.js, soccerlogos.js, legtext.js; its looks: track_today.css.
window.TrackToday = (function () {
  const SORTLS = "ttSort", STEP = 25;
  const S = { sort: "start", game: null, tag: "", more: {}, later: false, how: false };
  try { const s = localStorage.getItem(SORTLS); if (["start", "at", "stake", "near"].includes(s)) S.sort = s; } catch (_) {}
  let DATA = null, OPT = {};
  const TURN = 4 * 3600e3;   // (the page's day turns at 4 AM)
  const quiet = e => /not set|not connected|no .{0,24}key|switched off/i.test(e);   // (an account not set up is no failure: said, not in red)
  const num = v => typeof v === "number" && Number.isFinite(v);
  const cls = v => (v > 0.004 ? "pos" : v < -0.004 ? "neg" : "mut");
  const money = v => (Math.abs(v) < 0.005 ? "$0.00" : scents(v));
  const am0 = x => (x > 1 ? amx(x) : "");
  const many = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const pc = p => (p > 0 && p < 0.01 ? "<1%" : p < 1 && p > 0.99 ? ">99%" : Math.round(100 * p) + "%");
  // A leg's colour is its chance alone; a bet's is its chance against the price it was taken at (a +300 slip at 30% is
  // doing well, a −200 one at 30% is not).
  const legCol = p => (p >= 0.6 ? "var(--pos)" : p >= 0.3 ? "var(--accent)" : "var(--neg)");
  const betCol = (p, x) => (p >= 0.6 || p * x >= 1 ? "var(--pos)" : p * x >= 0.5 ? "var(--accent)" : "var(--neg)");
  const ring = (share, col, w) => { const s = Math.max(0, Math.min(1, share || 0));
    return `<svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="${18 - w / 2}" fill="none" stroke="var(--dim)" stroke-width="${w}"/>` +
      (s > 0 ? `<circle cx="18" cy="18" r="${18 - w / 2}" fill="none" stroke="${col}" stroke-width="${w}" pathLength="100" stroke-dasharray="${(100 * s).toFixed(1)} 100"/>` : "") + "</svg>"; };
  const legName = L => { const g = gOf(L), col = both(g) && /cbb|cfb/.test(g.lg), c = !col ? "" : L.own ? g[L.own].abbr : betSay.onTeam(betSay.leg(L), `${g.away.abbr} @ ${g.home.abbr}`); return betSay.leg(c ? Object.assign({}, L, { code: c }) : L); };   // (utils/betsay.js: the same words as History's)
  const legIn = (L, b) => L.hit === true && (L.locked || b.state !== "live") || b.res === "won" && L.hit == null;
  const legDead = (L, b) => L.hit === false && (L.locked || b.state !== "live");
  // A side's logo: the app's own file, else the address ESPN gave
  const sideLogo = (g, s) => { if (!s) return "";
    const own = teamLogo(g.lg, s.abbr) || (/cbb|cfb/.test(g.lg) ? collegeLogo(s.abbr, { [s.abbr]: s.name }) : /soccer/.test(g.lg) ? soccerLogo(s.name) : "");
    return own || (/^https:\/\/a\.espncdn\.com\//.test(s.logo || "") ? `<img src="${esc(s.logo)}" alt="" loading="lazy" onerror="this.remove()">` : ""); };
  const day0 = ms => new Date(ms).setHours(0, 0, 0, 0);
  const BOOKN = { kalshi: "Kalshi", novig: "Novig", polymarket: "Polymarket", prophetx: "ProphetX" }, bookN = b => b.bookName || BOOKN[b.book] || b.book || "";
  // (the page's day turns at 4 AM: after midnight, a game of the new day still says its day)
  const when = ms => { if (!(ms > 0)) return ""; const d = Math.round((day0(ms) - day0(Date.now() - TURN)) / 864e5);
    return d === 0 ? clock(ms) : d > 0 && d < 7 ? new Date(ms).toLocaleDateString([], { weekday: "short" }) + " " + clock(ms) : new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" }); };
  const placed = ms => (day0(ms) === day0(Date.now()) ? "Today " : new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" }) + ", ") + clock(ms);
  const gamesOf = b => [...new Set((b.legs || []).map(L => L.g).filter(g => g !== null && g !== undefined))];
  const startOf = g => (g.off ? g.detail || "Postponed" : g.delay ? g.detail || "Delayed" : when(g.starts));
  const score = g => (g.state === "pre" ? "–" : `${esc(g.away.score ?? "")} – ${esc(g.home.score ?? "")}`);

  const gOf = L => (L.g === null || L.g === undefined ? null : DATA.games[L.g] || null), both = g => !!(g && g.away && g.home);
  // The one game all of a bet's legs are on: the bet is named by it
  const soloOf = b => { const l = b.legs || [], g = l.length ? gOf(l[0]) : null; return both(g) && l.every(L => L.g === l[0].g) ? g : null; };
  // A game's line, under every leg as Pikkit has it (Max, 1-2: "Pikkit looks better"): "BYU 15 – 31 UGA · Final", "TEX @ WAKE · Sat 3:00 PM"
  function gameLine(g) {
    const A = sideLogo(g, g.away), H = sideLogo(g, g.home), pre = g.state === "pre", st = pre ? esc(startOf(g)) : g.state === "in" ? `<span class="lv">${esc(g.detail || "Live")}</span>` : esc(g.detail || "Final");
    const side = `${esc(g.away.abbr)} ${A} ${pre ? "@" : score(g)} ${H} ${esc(g.home.abbr)}`;
    return [side, g.delay || g.off ? `<span class="dl">${st}</span>` : st].filter(Boolean).join(" · ");
  }
  // (a leg's own game or period is over: "won by 16", where one still on is "up 16")
  const overOf = (L, g) => !g || g.state === "post" || L.locked;
  // What a leg needs, said only while its game is on and it is neither in nor out
  const needOf = (L, b) => { const g = gOf(L); return b.state !== "settled" && g && g.state === "in" && !L.locked && (L.hit === null || L.hit === undefined) ? betSay.need(L, g.lg) : ""; };
  function legHtml(L, b) {
    const g = gOf(L), yes = legIn(L, b), no = legDead(L, b), bits = [], need = needOf(L, b), rows = [];
    if (need) bits.push((betSay.isCover(L) || betSay.isWin(L) ? "" : `<span class="num">${L.v}</span> · `) + `<span class="nd">${need}</span>`);
    else if (num(L.v) && !yes && !no) bits.push(`<span class="num">${esc(betSay.num(L, overOf(L, g)))}</span>`);
    const odds = L.odds && b.state !== "settled", pre = !g || g.state === "pre";
    if (odds && !pre) bits.push('<span class="od">live odds</span>');
    if (L.dnp) bits.push("did not play");
    else if (L.locked && L.hit == null && b.res !== "won") bits.push("no result");
    if (b.ask && b.kind === "single" && !both(g) && b.ask !== "Single" && b.ask !== b.title) bits.push(esc(b.ask));   // (a season's market: what was asked, "Will Carnell Tate win Offensive Rookie of the Year?")
    if (bits.length) rows.push(bits.join(" · "));
    const own = both(g) ? gameLine(g) : betSay.line(L.lg || b.lg, L.game, when(L.st || 0)); if (own) rows.unshift(own);
    // (L.guess: no price of its own, only a share of the bet's: not shown. Max, 1-1: three legs all at 83%)
    const p = num(L.p) && !L.guess && !yes && !no && b.state !== "settled" ? L.p : null;
    return `<div class="tt-l${yes ? " in" : no ? " dead" : ""}"><div class="a"><div class="t">${esc(legName(L))}</div>` +
      (p !== null ? `<span class="pr" title="${L.odds ? "Its price on Kalshi now, no vig" : "Its chance now"}">${odds && pre ? '<small class="od">Kalshi</small>' : ""}${b.state === "up" ? "" : ring(p, legCol(p), 5)}<span style="color:${b.state === "up" ? "var(--muted)" : legCol(p)}">${pc(p)}</span></span>` : yes || no ? `<span class="pr ${yes ? "pos" : "neg"}">${esc(betSay.mark(L, yes, overOf(L, g)))}</span>` : "") + `</div>${rows.map(r => `<div class="s">${r}</div>`).join("")}</div>`;
  }
  const BASIS = { live: "the score and the stats now", odds: "its legs' prices on Kalshi now", box: "the final box score", pregame: "its fair value before the game" };
  const legs0 = b => (b.legs || []).filter(L => L.odds).length;   // (the legs priced off Kalshi's live market)
  const legSum = b => { const legs = b.legs || [], yes = legs.filter(L => legIn(L, b)).length, no = legs.filter(L => legDead(L, b)).length, left = legs.length - yes - no, un = b.state === "settled" ? legs.filter(L => !legIn(L, b) && !legDead(L, b) && DATA.games[L.g] && DATA.games[L.g].state === "pre").length : 0;
    return [yes ? `${yes} in` : "", no ? `${no} out` : "", un ? `${un} not played` : "", left - un ? `${left - un} ${b.state === "settled" ? "no result" : "open"}` : ""].filter(Boolean).join(", "); };
  // (a single, or a parlay across games, is in since 1-1: "Make it bring in all plays from the 4 PMs")
  const kindOf = (b, long) => { const n = (b.legs || []).length; return b.kind === "single" || n === 1 ? "Single" : b.kind === "parlay" ? `${n > 1 ? n + "-leg " : ""}parlay` : n > 1 ? `${n}-leg ${long ? "same-game parlay" : "SGP"}` : "Bet"; };
  const chanceN = b => (b.state === "up" && b.basis === "pregame" ? "Fair chance" : "Chance now"), cap = t => (t ? t[0].toUpperCase() + t.slice(1) : "");
  // (one name on both tabs: a single titled by its own leg, "Chiefs ML", goes by its game)
  const titleOf = b => { const s = soloOf(b); return betSay.title(b.title || [...new Set((b.legs || []).map(L => L.who).filter(Boolean))].join(" + ") || b.game, b.legs, s ? `${s.away.abbr} @ ${s.home.abbr}` : b.game) || b.label || "Bet"; };
  // A bet's picture: its player's face, else its teams' logos together as Pikkit has them (the teams its legs are on first), else the league's, or the book's
  function picHtml(b, book) {
    const legs = b.legs || [], head = legs.length && legs.every(L => L.head && L.head === legs[0].head) ? headImg(legs[0].head, "hd") : ""; if (head) return head;
    const at = (L, s) => { const g = gOf(L), i = s === "away" ? 0 : 1, p = betSay.two(L.game); return both(g) ? sideLogo(g, g[s]) : p ? betSay.side(L.lg || b.lg, p[i]) : ""; };
    const mine = L => { const g = gOf(L); if (L.own) return at(L, L.own); const k = both(g) ? `${g.away.abbr} @ ${g.home.abbr}` : L.game, t = betSay.leg(L), p = betSay.onTeam(t, k), n = !p && both(g) && ["away", "home"].find(s => g[s].name && t.startsWith(g[s].name + " ")); return n ? at(L, n) : p ? at(L, betSay.two(k)[0] === p ? "away" : "home") : ""; };
    const own = legs.map(mine).filter(Boolean), n = new Set(legs.map(L => (both(gOf(L)) ? L.g : L.game))).size;
    return betSay.cluster(n > 1 ? own.concat(legs.flatMap(L => (mine(L) ? [] : [at(L, "away"), at(L, "home")]))) : legs.flatMap(L => [at(L, "away"), at(L, "home")])) ||
      (/^(nba|nfl|nhl|cbb|cfb|soccer|tennis)$/.test(b.lg || "") ? `<img src="logos/leagues/${b.lg}.png" alt="">` : book);
  }
  function betHtml(b) {
    const legs = b.legs || [], set = b.state === "settled";
    const sum = legSum(b);
    const title = titleOf(b);
    const book = window.bookLogo(b.bookName || b.book), on = b.state === "live" && num(b.p);
    const p = num(b.p) ? b.p : null;
    const col = set ? (b.res === "won" ? "var(--pos)" : b.res === "lost" ? "var(--neg)" : "var(--muted)") : p === null ? "var(--muted)" : betCol(p, b.x > 1 ? b.x : 1);
    const kind = kindOf(b) === title ? "" : kindOf(b);
    return `<div class="h"><span class="tt-rg">${on ? ring(p, col, 3) : ""}${picHtml(b, book)}</span>` +
      `<span class="w"><b>${esc(title)}</b><small>${book}<span class="kd">${[kind, sum].filter(Boolean).join(" · ")}</span>${betTag.picking(b) ? "" : betTag.chip(b)}</small>${betTag.picking(b) ? betTag.chip(b) : ""}</span>` +
      `<span class="m"><b class="${set ? cls(b.pnl || 0) : "blu"}">${set ? (b.res === "void" && !b.pnl ? "Void" : money(b.pnl || 0)) : cents(b.stake)}</b><small>${set && am0(b.x) ? dol(b.stake) + " at " : ""}${am0(b.x) || "&nbsp;"}</small></span></div>` +
      (b.acct === "wife" || b.dummy || b.no ? `<div style="margin-top:7px">${[b.acct === "wife" ? "Her account" : "", b.dummy ? "+ " + b.dummy : "", b.no ? "No side: wins if any leg loses" : ""].filter(Boolean).map(t => `<span class="tt-tag">${esc(t)}</span>`).join(" ")}</div>` : "") +
      (set ? "" : p !== null ? `<div class="tt-now"><span>${chanceN(b)} <b style="color:${b.state === "up" ? "var(--txt)" : col}">${pc(p)}</b></span>${num(b.proj) ? `<span>Projected <b class="${cls(b.proj)}">${money(b.proj)}</b></span>` : ""}</div>` : "") +   // (why one is not projected: on the opened bet)
     
      (legs.length ? legs.map(L => legHtml(L, b)).join("") : b.label ? `<div class="tt-l"><div class="t">${esc(b.label)}</div></div>` : "");
  }
  // ---- a bet opened: a sheet over the page (Max's third recording of Pikkit, 1-1). The ✕, a tap on the dimmed page, a
  // swipe down, Escape and the phone's back gesture shut it; the page behind has not moved. Each part is its own block
  // (put), so a redraw every 20 s keeps the sheet's own scroll and the leg picked.
  const SH = { id: null, bet: null, leg: 0, ser: null, key: "", ask: 0 };
  const isSpread = L => /cover$/.test(L.stat || ""), isWin = L => /(ml|win)$/.test(L.stat || "");
  // The number a leg turns on: its line; for a spread or a winner, the margin its team has to beat (−3.5 wins past +3.5)
  const turn = L => (isWin(L) ? 0 : num(L.line) ? (isSpread(L) ? -L.line || 0 : L.line) : null);
  const signed = v => (v > 0 ? "+" + v : v < 0 ? "−" + -v : "0");
  // A leg's numbers on one track: the line's mark, the number so far in a pill, and what is between the two: green where
  // it is on the winning side, red for what is missing (an Under: green for the room left, red for what is over)
  function barHtml(L, b) {
    const T = turn(L), m = isSpread(L) || isWin(L), v = num(L.v) ? L.v : null;
    const g = DATA.games[L.g];
    if (T === null || (v === null && (b.state === "settled" || !g || g.state !== "in"))) return "";   // (nothing yet on a game not begun)
    let lo = 0, hi = Math.max(T / 0.75, (v || 0) * 1.06, 1);
    if (m) { hi = Math.max(Math.abs(T), Math.abs(v || 0), /nhl|soccer/.test(b.lg) ? 2 : 8) * 1.25; lo = -hi; }
    const at = x => Math.max(0, Math.min(100, 100 * (x - lo) / (hi - lo))), good = v === null || v === T ? null : L.side === "under" ? v < T : v > T;
    const a = v === null ? 0 : Math.min(at(v), at(T)), w = v === null ? 0 : Math.abs(at(v) - at(T)), pill = v === null ? 0 : Math.max(4, Math.min(96, at(v)));
    return `<div class="tt-tr"><i class="tr"></i>${w ? `<i class="sp ${good ? "g" : "r"}" style="left:${a.toFixed(1)}%;width:${w.toFixed(1)}%"></i>` : ""}<i class="mk" style="left:${at(T).toFixed(1)}%"></i>` +
      `${v === null ? "" : `<b style="left:${pill.toFixed(1)}%">${m ? signed(v) : v}</b>`}<span style="left:${Math.max(6, Math.min(94, at(T))).toFixed(1)}%">${m ? (T ? "line " + signed(L.line) : "tied") : T}</span></div>`;   // (the margin in words is beside or over it: betSay)
  }
  const headImg = (src, c) => (/^https:\/\/a\.espncdn\.com\//.test(src || "") ? `<img class="${c}" src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">` : "");
  function gameTop(g) {
    const n = Math.max((g.away.periods || []).length, (g.home.periods || []).length), side = s => `<tr><td class="tm">${sideLogo(g, s)} ${esc(s.abbr)}</td>` +
      Array.from({ length: n }, (_, i) => `<td>${esc((s.periods || [])[i] ?? "")}</td>`).join("") + (g.state === "pre" ? "" : `<td class="tot">${esc(s.score ?? "")}</td>`) + `</tr>`;
    return `<div class="tt-gm${n > 4 ? " ot" : ""}"><table><tbody>${side(g.away)}${side(g.home)}</tbody></table><div class="st">${g.state === "in" ? '<em>LIVE</em>' : ""}<span>${esc(g.state === "pre" ? startOf(g) : g.detail || (g.state === "in" ? "" : "Final"))}</span></div></div>`;
  }
  function sheetLeg(L, b) {
    const yes = legIn(L, b), no = legDead(L, b), p = num(L.p) && !L.guess && !yes && !no && b.state !== "settled" ? L.p : null, g = DATA.games[L.g];
    const need = needOf(L, b);
    return `<div class="tt-sl${yes ? " in" : no ? " dead" : ""}"><div class="bd"><div class="tl"><span class="t">${esc(legName(L))}</span><span class="c" style="color:${yes ? "var(--pos)" : no ? "var(--neg)" : p === null || b.state === "up" ? "var(--muted)" : legCol(p)}">${yes || no ? esc(betSay.mark(L, yes, overOf(L, g))) : p !== null ? pc(p) + (L.odds ? `<small>${!g || g.state === "pre" ? "Kalshi's price" : "live odds"}</small>` : "") : ""}</span></div>${need ? `<div class="s nd">${need[0].toUpperCase() + need.slice(1)}</div>` : L.dnp ? `<div class="s">Did not play</div>` : ""}${barHtml(L, b)}</div>${headImg(L.head, "hd")}</div>`;
  }
  function legsHtml(b) {
    const legs = b.legs || [], by = new Map();
    for (const L of legs) { const k = L.g === null || L.g === undefined ? -1 : L.g; if (!by.has(k)) by.set(k, []); by.get(k).push(L); }
    return [...by].map(([k, l]) => { const g = k >= 0 && (DATA.games || [])[k]; return (g && g.home && g.away ? gameTop(g) : b.game ? `<div class="tt-gm"><b>${esc(b.game)}</b><div class="st"><span>${esc(when(b.starts))}</span></div></div>` : "") + l.map(L => sheetLeg(L, b)).join(""); }).join("") ||
      (b.label ? `<div class="tt-sl"><div class="bd"><span class="t">${esc(b.label)}</span></div></div>` : "");
  }
  // The leg's number through the game: a step line, the winning side shaded past the dashed line
  function chartHtml(s, L, b) {
    const T = turn(L) ?? (num(s.line) ? s.line : null), m = isSpread(L) || isWin(L), pts = (s.pts || []).filter(q => num(q[0]) && num(q[1]));
    if (!pts.length || !(s.t1 > s.t0)) return "";
    const W = Math.max(280, Math.min(608, (document.documentElement.clientWidth || 390) - 32)), H = 168, R = 46, B = 22, x = t => (W - R) * Math.max(0, Math.min(1, (t - s.t0) / (s.t1 - s.t0)));
    const vs = pts.map(q => q[1]), top = Math.max(...vs, T || 0), bot = Math.min(...vs, T || 0, 0);
    let hi = Math.max(top, (T || 0) + Math.max(1, Math.abs(T || 0) * 0.25)), lo = m ? Math.min(bot, (T || 0) - 4) : 0; if (m) hi = Math.max(hi, 4);
    const y = v => 8 + (H - B - 8) * (1 - (v - lo) / (hi - lo || 1)), f = v => v.toFixed(1), low = L.side === "under";
    let d = `M${f(x(pts[0][0]))} ${f(y(pts[0][1]))}`; for (let i = 1; i < pts.length; i++) d += `H${f(x(pts[i][0]))}V${f(y(pts[i][1]))}`;
    const e = pts[pts.length - 1], won = T !== null && (low ? e[1] < T : e[1] > T), yT = T === null ? 0 : y(T), per = s.periods || [], base = y(Math.max(lo, 0));
    const lab = (v, t, c) => `<text x="${W - R + 7}" y="${f(Math.max(12, v + 4))}" class="${c || ""}">${esc(t)}</text>`, name = T === null ? "" : m ? (T ? "line" : "tied") : (low ? "u" : "o") + T;
    const gT = low ? yT : 8, gH = low ? H - B - yT : yT - 8;
    return `<svg class="tt-ch" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(legName(L))}: ${e[1]} so far"><defs><clipPath id="ttg"><rect x="0" y="${f(gT - (low ? 0 : 4))}" width="${W}" height="${f(Math.max(0, gH + 4))}"/></clipPath></defs>` +
      (T === null ? "" : `<rect x="0" y="${f(gT)}" width="${W - R}" height="${f(Math.max(0, gH))}" class="win"/><path d="M0 ${f(yT)}H${W - R}" class="cut"/>`) + `<path d="M0 ${f(base)}H${W - R}" class="ax"/><path d="M${W - R} 4V${H - B}" class="ax s"/>` +
      per.map((q, i) => { const a = x(q.t), z = i + 1 < per.length ? x(per[i + 1].t) : W - R; return (i ? `<path d="M${f(a)} 8V${H - B}" class="ax s"/>` : "") + (z - a > 14 ? `<text x="${f((a + z) / 2)}" y="${H - 5}" text-anchor="middle">${esc(q.label)}</text>` : ""); }).join("") +
      `<path d="${d}" class="ln"/>${T === null ? "" : `<path d="${d}" class="ln g" clip-path="url(#ttg)"/>`}<circle cx="${f(x(e[0]))}" cy="${f(y(e[1]))}" r="4.5" class="dot${won ? " g" : ""}"/>` +
      (T === null || Math.abs(y(hi) - yT) > 14 ? lab(y(hi), m ? signed(Math.round(hi)) : Math.round(hi)) : "") + (T === null ? "" : lab(yT, name, "b")) + (T === null || Math.abs(base - yT) > 14 ? lab(base, "0") : "") + `</svg>`;
  }
  function progHtml(b) {
    const s = SH.ser, L = (b.legs || [])[SH.leg];
    if (!L || b.state === "up" || s === null) return "";
    if (s === "ask") return `<div class="tt-wait">Reading the plays…</div>`;
    const ch = s === "none" ? "" : chartHtml(s, L, b); if (!ch) return `<div class="tt-wait">${(DATA.games[L.g] || {}).state === "pre" ? "Its game has not started." : "No play by play for this leg."}</div>`;
    const g = DATA.games[L.g], n = s.now || {}, v = num(s.v) ? s.v : s.pts[s.pts.length - 1][1], m = isSpread(L) || isWin(L);
    return ch + `<div class="tt-lp"><div class="a"><span>${g && g.away ? `${esc(g.away.abbr)} ${score(g)} ${esc(g.home.abbr)}` : ""}</span><span class="r">${headImg(L.head, "hd")}<b>${m ? (v === 0 ? "Tied" : (v > 0 ? "Up " : "Down ") + Math.abs(v)) : v}</b>${!m && s.statShort ? " " + esc(s.statShort) : ""}</span></div>` +
      (b.state === "live" && (n.text || n.clock) ? `<div class="p"><b>${esc([n.period, n.clock].filter(Boolean).join(" "))}</b>${n.text ? `<br>${esc(n.text)}` : ""}</div>` : "") + `</div>`;
  }
  function detailHtml(b) {
    const kv = (k, v, c) => `<div><span>${k}</span><b class="${c || ""}">${v}</b></div>`, set = b.state === "settled", p = num(b.p) ? b.p : null, e = b.p0 > 0 && b.x > 1 ? b.p0 * b.x - 1 : null;
    return `<h3>Bet details</h3><div class="tt-kv">` + kv("Book", esc(bookN(b))) + (b.at ? kv("Placed", placed(b.at)) : "") + kv("Amount", cents(b.stake)) + (b.pays > 0 ? kv("Pays", cents(b.pays)) : "") +
      (b.p0 > 0 ? kv("Fair when bet", `${amp(b.p0)} (${pc(b.p0)})`) : "") + (e !== null && e <= 1 ? kv("Edge when bet", pct(e), cls(e)) : "") + (num(b.pPre) && !(b.p0 > 0 && Math.abs(b.p0 - b.pPre) < 0.005) ? kv("Chance before the game", pc(b.pPre)) : "") +
      (set ? kv("Result", `${{ won: "Won", lost: "Lost", sold: "Sold" }[b.res] || "Void"} ${b.pnl ? money(b.pnl) : ""}`, cls(b.pnl || 0)) : num(b.proj) ? kv("Projected", money(b.proj), cls(b.proj)) : "") +
      (b.tag ? kv("Tag", esc(betTag.NAMES[b.tag] || b.tag)) : "") + (b.dummy ? kv("Dummy leg", esc(b.dummy)) : "") + (b.acct ? kv("Account", b.acct === "wife" ? "Hers" : "Mine") : "") + `</div>` +
      (set ? (b.byScore ? `<p class="tt-why">By the final score. ${/novig|prophetx/.test(b.book) ? "The book's own result comes with Pikkit, when you press refresh." : "The book has not settled it yet."}</p>` : "") : `<p class="tt-why">${p === null ? "Not projected." : `Its chance is worked out from ${b.basis === "odds" && (b.legs || []).length < 2 ? "its price on Kalshi now" : BASIS[b.basis] || BASIS.pregame}${b.basis === "live" && legs0(b) ? `, with ${legs0(b)} of its ${many(b.legs.length, "leg")} at Kalshi's live odds` : ""}.`}${b.why ? " " + esc(cap(b.why).replace(/\.?$/, ".")) : ""}</p>`);
  }
  function sheetEl() {
    let e = document.getElementById("ttsheet"); if (e) return e;
    e = document.createElement("div"); e.id = "ttsheet"; e.className = "tt"; e.hidden = true;
    e.innerHTML = `<div class="pop" role="dialog" aria-modal="true" aria-label="Bet"><div class="top"><div data-q="win"></div><div class="ttl"><div data-q="ttl"></div><button type="button" class="x" aria-label="Close">✕</button></div><div data-q="amt"></div></div><div class="bdy"><div data-q="legs"></div><div data-q="pick"></div><div data-q="prog"></div><div data-q="det"></div></div></div>`;
    document.body.appendChild(e);
    const pop = e.querySelector(".pop"), bdy = e.querySelector(".bdy");
    e.addEventListener("click", ev => { if (ev.target === e || ev.target.closest(".x")) shut(); });
    e.addEventListener("change", ev => { if (ev.target.matches("select")) { SH.leg = Number(ev.target.value) || 0; SH.ser = "ask"; drawSheet(); series(); } });
    // a swipe down: from the top of the sheet, or from its body once that is at its own top
    let y0 = null, dy = 0;
    pop.addEventListener("touchstart", ev => { y0 = ev.touches.length === 1 && !ev.target.closest("select") && (!bdy.contains(ev.target) || bdy.scrollTop <= 0) ? ev.touches[0].clientY : null; dy = 0; }, { passive: true });
    pop.addEventListener("touchmove", ev => { if (y0 === null) return; dy = ev.touches[0].clientY - y0; if (dy < -4 && bdy.contains(ev.target)) { y0 = null; dy = 0; } if (dy > 0 && ev.cancelable) ev.preventDefault(); pop.style.transform = dy > 0 ? `translateY(${dy}px)` : ""; }, { passive: false });
    const end = () => { const far = y0 !== null && dy > 90; y0 = null; dy = 0; if (far) shut(); else pop.style.transform = ""; };
    pop.addEventListener("touchend", end); pop.addEventListener("touchcancel", () => { dy = 0; end(); });
    document.addEventListener("keydown", ev => { if (ev.key === "Escape" && SH.id !== null) shut(); });
    window.addEventListener("popstate", () => { if (SH.id !== null) gone(); });
    return e;
  }
  function openSheet(b) {
    Object.assign(SH, { id: b.id, bet: b, leg: 0, ser: null, auto: true, wait: false });
    try { history.pushState({ ttsheet: 1 }, ""); } catch (_) {}
    const e = sheetEl(); e.hidden = false; e.querySelector(".pop").style.transform = ""; e.classList.remove("new"); void e.offsetWidth; e.classList.add("new");
    document.documentElement.classList.add("ttsheeton");
    drawSheet(); e.querySelector(".bdy").scrollTop = 0; e.querySelector(".x").focus({ preventScroll: true });
    if (window.scrollSync) setTimeout(window.scrollSync, 0);
    if (started(b) && OPT.series) { SH.ser = "ask"; drawSheet(); series(); }
  }
  const started = b => b.state !== "up" && (b.legs || []).length > 0;
  function shut() { if (SH.id === null) return; if (history.state && history.state.ttsheet) history.back(); else gone(); }   // (popstate shuts it)
  function gone() {
    const k = SH.id; SH.id = SH.bet = null; SH.ser = null; SH.ask++; sheetEl().hidden = true; document.documentElement.classList.remove("ttsheeton");
    if (window.scrollSync) setTimeout(window.scrollSync, 0);
    const c = [...document.querySelectorAll(".tt-b")].find(x => x.dataset.b === String(k)); if (c) c.focus({ preventScroll: true });
  }
  // The leg's line read from the server: shown when it comes, the last one kept meanwhile. On opening, the first leg that has one.
  async function series() {
    const n = ++SH.ask, b = SH.bet; if (!OPT.series || !b || !started(b)) { SH.ser = null; return; }
    const ok = s => s && Array.isArray(s.pts) && s.pts.length && s.t1 > s.t0;
    for (let i = SH.leg; i < b.legs.length; i++) {
      let s = null; try { s = await OPT.series(b.id, i); } catch (_) { s = undefined; }
      if (n !== SH.ask || SH.id !== b.id) return;
      if (ok(s)) { SH.leg = i; SH.ser = s; SH.auto = SH.wait = false; return drawSheet(); }
      if (!SH.auto) { if (s !== undefined || SH.ser === "ask") SH.ser = "none"; return drawSheet(); }   // (a failed read keeps the last line)
    }
    SH.ser = null; drawSheet();
  }
  function drawSheet() {
    if (SH.id === null) return;
    const b = SH.bet, e = sheetEl(), q = s => e.querySelector(`[data-q="${s}"]`), set = b.state === "settled", p = num(b.p) ? b.p : null, legs = b.legs || [];
    const col = set ? (b.res === "won" ? "var(--pos)" : b.res === "lost" ? "var(--neg)" : "var(--muted)") : p === null ? "var(--muted)" : betCol(p, b.x > 1 ? b.x : 1), kind = kindOf(b, true);
    put(q("win"), `<div class="wn">${ring(set ? 1 : p || 0, col, 5)}<span>${set ? { won: "Won", lost: "Lost", sold: "Sold" }[b.res] || "Void" : b.state === "up" ? chanceN(b) : "Win probability"}</span><b${set ? ` style="color:${col}"` : ""}>${set ? (b.pnl ? money(b.pnl) : "") : p === null ? "—" : pc(p)}</b></div>`);
    put(q("ttl"), `${window.bookLogo(bookN(b))}<span><small>${kind === "Single" ? "Single · " : ""}${legSum(b)}</small><b>${kind === "Single" ? esc(b.label && b.label !== "Single" && b.title !== b.label ? b.label : b.title || kind) : kind}</b></span>`);
    put(q("amt"), `<div class="am"><span><b>${cents(b.stake)}</b>${b.pays > 0 ? ` to win <b>${cents(b.pays - b.stake)}</b>` : ""}</span><b class="blu">${am0(b.x)}</b></div>`);
    put(q("legs"), legsHtml(b));
    put(q("pick"), SH.ser === null || b.state === "up" ? "" : `<h3>Stat progression</h3>` + (legs.length > 1 ? `<label class="tt-pick"><select aria-label="Leg">${legs.map((L, i) => `<option value="${i}"${i === SH.leg ? " selected" : ""}>${esc(legName(L))}</option>`).join("")}</select></label>` : `<div class="mut">${esc(legName(legs[0]))}</div>`));
    put(q("prog"), progHtml(b)); put(q("det"), detailHtml(b));
  }
  // ---- the day's numbers
  function totals(list) {
    const t = { risk: 0, max: 0, w: 0, l: 0, v: 0, pnl: 0, proj: 0, up: 0, down: 0, out: 0, outIn: 0, open: 0, n: list.length };
    for (const b of list) {
      if (b.state === "settled") {
        const r = Number(b.pnl) || 0; t.pnl += r; t.proj += r; if (r > 0) t.up += r; else t.down -= r;
        if (b.res === "won") t.w++; else if (b.res === "lost") t.l++; else t.v++;
        continue;
      }
      t.open++; t.risk += b.stake || 0; if (b.pays > 0) t.max += b.pays - b.stake;
      if (num(b.proj) && num(b.p) && b.pays > 0) { t.proj += b.proj; t.up += b.p * (b.pays - b.stake); t.down += (1 - b.p) * b.stake; }
      else { t.out++; t.outIn += b.stake || 0; }
    }
    return t;
  }
  function headHtml(t, d) {
    const rec = `${t.w}–${t.l}${t.v ? "–" + t.v : ""}`, sum = t.up + t.down;
    const pv = d.prev, pd = pv && pv.n > 0 && pv.from > 0 ? new Date(pv.from + TURN) : null, bar = `<div class="bar" role="img" aria-label="${t.open ? "Projected wins" : "Won"} ${cents(t.up)}, ${t.open ? "losses" : "lost"} ${cents(t.down)}">${sum > 0 ? `<i class="w" style="flex:${(t.up / sum).toFixed(4)}"></i><i class="l" style="flex:${(t.down / sum).toFixed(4)}"></i>` : ""}</div>`;
    return ((d.errs || []).length ? `<div class="tt-errs">${d.errs.map(e => `<div class="${quiet(e) ? "mut" : "neg"}">${esc(quiet(e) ? e.split(" ")[0] + " is not connected." : e)}</div>`).join("")}</div>` : "") +
      `<div class="tt-hd"><h2>Today</h2><span>${new Date(Date.now() - TURN).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}${d.busy || d.more ? ' · <span class="tt-busy">pricing…</span>' : ""}</span></div>` +
      (pd && !S.tag ? `<button type="button" class="tt-prev" data-prev="1">${day0(pv.from + TURN) === day0(Date.now() - TURN - 864e5) ? "Yesterday" : pd.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} <b>${pv.w || 0}–${pv.l || 0}${pv.v ? "–" + pv.v : ""}</b> · <b class="${cls(pv.pnl || 0)}">${money(pv.pnl || 0)}</b><i>›</i></button>` : "") +
      (!t.n ? "" : !t.open ? `<div class="tt-pj"><div class="two"><div><div class="k">Result</div><div class="v ${cls(t.pnl)}">${money(t.pnl)}</div></div><div><div class="k">Record</div><div class="v">${rec}</div></div></div>${bar}<div class="ends"><span class="pos">${cents(t.up)} won</span><span class="neg">${cents(t.down)} lost</span></div></div>` :
      `<div class="tt-top"><div><div class="k">At risk</div><div class="v">${cents(t.risk)}</div></div><div><div class="k">Max win</div><div class="v">${cents(t.max)}</div></div><div><div class="k">Record</div><div class="v">${rec}</div></div></div>` +
      `<div class="tt-pj"><div class="two"><div><div class="k">Projected profit${t.out ? ` <small>${t.n - t.out} of ${many(t.n, "bet")}</small>` : ""}</div><div class="v ${cls(t.proj)}">${t.out === t.open && !t.w && !t.l && !t.v ? "—" : money(t.proj)}</div></div><div><div class="k">Actual so far</div><div class="v ${cls(t.pnl)}">${money(t.pnl)}</div></div></div>` + bar +
      `<div class="ends"><span class="pos">${cents(t.up)} expected wins</span><span class="neg">${cents(t.down)} expected losses</span></div>` +
      `<div class="out">${t.out ? `Leaves out ${many(t.out, "bet")} (${cents(t.outIn)}) with no chance to go by. ` : ""}<button type="button" data-how="1" aria-expanded="${S.how}">How it works</button></div>` +
      (S.how ? `<div class="how">Only bets decided by today's games count; a parlay with a game on a later day counts on that day. Settled bets count at what they won or lost, by the final score until the book says. Every other bet counts at its chance now × what it pays, less its stake. A live leg's chance is Kalshi's live price on it where that market is tight (marked "live odds"); any other comes from its number so far, the time left and its fair value before the game; a bet not started yet is at its fair value, or its legs' prices on Kalshi. One with neither is left out until its game begins. Green is the winnings expected and red the losses, so green less red is the projected profit.</div>` : "") + `</div>`);
  }
  function stripHtml(list) {
    const on = new Map();
    for (const b of list) for (const i of gamesOf(b)) if (b.state !== "settled" || DATA.games[i].state !== "pre") { const x = on.get(i) || { usd: 0, pnl: 0, open: 0 }; x.usd += b.stake || 0; x.pnl += Number(b.pnl) || 0; if (b.state !== "settled") x.open++; on.set(i, x); }
    if (!on.size) return "";
    const rank = { in: 0, pre: 1, post: 2 }, side = (g, s, o) => `<div class="r${g.state === "post" && Number(s.score) < Number(o.score) ? " lose" : ""}">${sideLogo(g, s) || '<span class="no"></span>'}<span>${esc(s.abbr || s.name)}</span>${g.state === "pre" ? "" : `<b>${esc(s.score ?? "")}</b>`}</div>`;
    return `<h3>Your games</h3><div class="tt-strip">` + [...on].map(([i, x]) => Object.assign({ g: DATA.games[i] }, x)).filter(x => both(x.g))
      .sort((a, b) => rank[a.g.state] - rank[b.g.state] || (a.g.starts || 0) - (b.g.starts || 0)).map(({ g, usd, pnl, open }) =>
        `<button type="button" class="tt-g${S.game === g.id ? " on" : ""}" data-g="${esc(g.id)}" aria-pressed="${S.game === g.id}">${side(g, g.away, g.home)}${side(g, g.home, g.away)}<div class="f"><span class="${g.state === "in" ? "neg" : ""}">${esc(g.state === "pre" ? startOf(g) : g.detail || (g.state === "in" ? "Live" : "Final"))}</span>${open ? `<span class="blu" title="In on its open bets">${dol(usd)}</span>` : `<span class="${cls(pnl)}" title="What its bets won or lost">${Math.abs(pnl) < 0.005 ? "$0" : (pnl > 0 ? "+" : "−") + dol(Math.abs(pnl))}</span>`}</div></button>`).join("") + `</div>`;
  }
  // (an open bet by its next game: a parlay whose first game is over stood above tonight's first)
  const nextAt = b => { const l = b.state === "settled" ? [] : gamesOf(b).map(i => DATA.games[i]).filter(g => g && g.state !== "post" && g.starts).map(g => g.starts); return l.length ? Math.min(...l) : b.starts || Infinity; };
  // (the bets nearest to being decided: the fewest legs still open, then the chance nearest even, then the dollars. One with a leg lost is last)
  const near = b => { const l = b.legs || []; return b.state !== "live" ? 0 : l.some(L => legDead(L, b)) ? 99 : l.filter(L => !legIn(L, b)).length || 98; }, even = b => (num(b.p) ? Math.abs(b.p - 0.5) : 1);
  const SORTS = { near: (a, b) => (a.state !== "live" || b.state !== "live" ? SORTS.start(a, b) : near(a) - near(b) || even(a) - even(b) || (b.stake || 0) - (a.stake || 0)), start: (a, b) => (nextAt(a) === nextAt(b) ? 0 : nextAt(a) - nextAt(b)) || String(a.title).localeCompare(String(b.title)) || b.stake - a.stake, at: (a, b) => (b.at || 0) - (a.at || 0), stake: (a, b) => (b.stake || 0) - (a.stake || 0) };
  // One block's words put in only where they changed: an untouched one keeps its images and its scroll
  const put = (e, html) => { if (e._h === html) return; const sc = e.querySelector(".tt-strip"), x = sc ? sc.scrollLeft : 0; e.innerHTML = html; e._h = html; const s2 = x && e.querySelector(".tt-strip"); if (s2) s2.scrollLeft = x; };
  function putBets(box, list) {
    const had = new Map([...box.children].map(c => [c.dataset.b, c])); let at = box.firstChild;
    for (const b of list) {
      let e = had.get(String(b.id)); had.delete(String(b.id));
      if (!e) { e = document.createElement("div"); e.className = "tt-b"; e.dataset.b = b.id; e.tabIndex = 0; e.setAttribute("role", "button"); }
      put(e, betHtml(b));
      if (e === at) at = at.nextSibling; else box.insertBefore(e, at);
    }
    had.forEach(e => e.remove());
  }
  const SECS = [["live", "Live"], ["pending", "Pending"], ["up", "Upcoming"], ["settled", "Settled"], ["later", "Later days"]];
  // The card being read stays where it is on the screen when bets over it settle and move (an iPhone keeps no place of its own): the first card in sight that
  // is still in its section is put back at its height. Nothing is moved while the top of the page is in sight.
  function hold(el, draw) {
    const s = el._tt && el.querySelector('[data-p="sort"]'), seen = !s || !el.offsetParent || s.getBoundingClientRect().bottom > 0 ? [] : [...el.querySelectorAll(".tt-b")].map(e => ({ e, at: e.parentNode, r: e.getBoundingClientRect() })).filter(x => x.r.bottom > 0 && x.r.top < innerHeight).map(x => Object.assign(x, { y: x.r.top }));
    draw();
    const k = seen.find(x => x.e.isConnected && x.e.parentNode === x.at), d = k ? k.e.getBoundingClientRect().top - k.y : 0;
    if (Math.abs(d) >= 1) window.scrollTo({ left: window.scrollX, top: window.scrollY + d, behavior: "instant" });
  }
  // (a finger on the page, or the page still gliding: the new numbers wait until it rests, at most four seconds. A glide stopped under the finger feels broken)
  let FINGER = false, GLIDE = 0, DUE = 0;
  for (const t of ["touchstart", "touchend", "touchcancel"]) window.addEventListener(t, e => { FINGER = t === "touchstart" || (e.touches || []).length > 0; if (!FINGER) GLIDE = Date.now(); }, { passive: true });
  window.addEventListener("scroll", () => { GLIDE = Date.now(); }, { passive: true });
  function rest(fn) {
    clearTimeout(DUE); const t0 = Date.now(), go = () => { if ((FINGER || Date.now() - GLIDE < 150) && Date.now() - t0 < 4000) DUE = setTimeout(go, 80); else fn(); };
    go();
  }
  function paint(el) {
    const d = DATA, tags = Object.keys(betTag.NAMES).filter(t => (d.bets || []).some(b => b.tag === t));
    if (S.tag && !tags.includes(S.tag)) S.tag = "";
    // (one tag's bets alone, the numbers at the top with them: Max, 1-1, "want a better tracking (the whale tracking)")
    const all = (d.bets || []).filter(b => !S.tag || b.tag === S.tag), today = all.filter(b => b.day !== "later"), later = all.filter(b => b.day === "later" && b.state !== "live"), now = today.concat(all.filter(b => b.day === "later" && b.state === "live"));   // (now: a game of it is on, decided on a later day: listed under Live, not in the day's numbers)
    if (!el._tt) {
      el._tt = true; el.classList.add("tt");
      el.innerHTML = `<div data-p="tags"></div><div data-p="head"></div><div data-p="strip"></div><div data-p="sort"></div>` + SECS.map(([k]) => `<section class="tt-sec" data-s="${k}" hidden><div data-p="h"></div><div data-p="l"></div><div data-p="m"></div></section>`).join("") + `<div data-p="none"></div>`;
      betTag.on(el, (id, tag) => { const b = DATA.bets.find(x => x.id === id); if (b && OPT.tag) OPT.tag(b, tag, () => paint(el)); }, () => paint(el));   // (before the bet's own tap: utils/bettag.js)
      el.addEventListener("click", tap.bind(null, el));
      el.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches(".tt-b")) tap(el, e); });
    }
    const at = p => el.querySelector(`:scope > [data-p="${p}"]`);
    if (S.game && !(d.games || []).some((g, i) => g.id === S.game && all.some(b => gamesOf(b).includes(i)))) S.game = null;
    put(at("tags"), tags.length > 1 ? `<div class="tt-sort tt-tags">${[""].concat(tags).map(t => `<button type="button" data-tagf="${t}" class="${S.tag === t ? "on" : ""}" aria-pressed="${S.tag === t}">${t ? betTag.NAMES[t] : "All"} <small>${(d.bets || []).filter(b => !t || b.tag === t).length}</small></button>`).join("")}</div>` : "");
    put(at("head"), headHtml(totals(today), d));
    put(at("strip"), stripHtml(now));
    const gi = S.game === null ? -1 : d.games.findIndex(g => g.id === S.game), on = b => gi < 0 || gamesOf(b).includes(gi), g = d.games && d.games[gi];
    put(at("sort"), now.length || later.length ? `<div class="tt-sort"><span>Sort</span>${[["start", "Start"], ["near", "Closest"], ["stake", "Amount"], ["at", "Placed"]].map(([k, t]) => `<button type="button" data-sort="${k}" class="${S.sort === k ? "on" : ""}" aria-pressed="${S.sort === k}">${t}</button>`).join("")}</div>` +
      (g ? `<div class="tt-only">Only ${esc(g.away.abbr)} @ ${esc(g.home.abbr)}. <button type="button" data-g="${esc(g.id)}">Show every game</button></div>` : "") : "");
    let shown = 0;
    for (const [k, name] of SECS) {
      const sec = el.querySelector(`[data-s="${k}"]`), list = (k === "later" ? later : now.filter(b => b.state === k)).filter(on).sort(SORTS[S.sort]);
      shown += list.length; sec.hidden = !list.length;
      const shut = k === "later" && !S.later, upto = shut ? 0 : S.more[k] || STEP, part = s => sec.querySelector(`[data-p="${s}"]`);
      const pn = list.reduce((a, b) => a + (Number(b.pnl) || 0), 0), usd = list.reduce((a, b) => a + (b.stake || 0), 0);
      const n = `<span class="n">${many(list.length, "bet")} · ${k === "settled" ? `<span class="${cls(pn)}">${money(pn)}</span>` : cents(usd) + " in"}</span>`;
      put(part("h"), !list.length ? "" : k === "later" ? `<button type="button" class="tt-sh" data-later="1" aria-expanded="${S.later}"><h3>${name}</h3><span class="ch">${S.later ? "hide" : "show"}</span>${n}</button>` : `<div class="tt-sh"><h3>${name}</h3>${n}</div>` + (k === "pending" ? `<div class="mut" style="font-size:13px">The game is over, but a leg's result could not be read from the score. It settles when the book says so.</div>` : ""));
      putBets(part("l"), list.slice(0, upto));
      put(part("m"), !shut && list.length > upto ? `<button type="button" class="tt-all" data-more="${k}">Show ${Math.min(50, list.length - upto)} more</button>` : "");
    }
    put(at("none"), !all.length ? `<div class="tt-none">${d.busy ? "Reading your bets…" : "No bets today. A bet shows here once its book or Pikkit has it: press refresh after you bet."}</div>` : !now.length ? `<div class="tt-none">No bets on today's games. ${many(later.length, "bet")} on later days above.</div>` : !shown ? `<div class="tt-none">No bets on this game.</div>` : "");
  }
  function tap(el, e) {
    const q = s => { const x = e.target.closest(s); return x && el.contains(x) ? x : null; };
    let x;
    if (q("[data-prev]")) { const t = DATA.prev && DATA.prev.from; if (t && OPT.day) OPT.day(new Date(t + TURN).toLocaleDateString("en-CA")); return; }   // (+ 4 h: a day back over a clock change starts an hour off)
    if ((x = q("[data-tagf]"))) { S.tag = x.dataset.tagf; S.game = null; }
    else if ((x = q("[data-sort]"))) { S.sort = x.dataset.sort; try { localStorage.setItem(SORTLS, S.sort); } catch (_) {} }
    else if ((x = q("[data-g]"))) S.game = S.game === x.dataset.g ? null : x.dataset.g;
    else if (q("[data-how]")) S.how = !S.how;
    else if (q("[data-later]")) S.later = !S.later;
    else if ((x = q("[data-more]"))) S.more[x.dataset.more] = (S.more[x.dataset.more] || STEP) + 50;
    else if ((x = q(".tt-b"))) { const b = DATA.bets.find(o => String(o.id) === x.dataset.b); if (b) openSheet(b); return; }
    else return;
    paint(el);
  }
  function sheetNow() {
    if (SH.id === null) return;
    const was = SH.bet.state, b = DATA.bets.find(x => x.id === SH.id); if (b) SH.bet = b; else SH.bet = Object.assign({}, SH.bet, { legs: (SH.bet.legs || []).map(L => Object.assign({}, L, { g: null })) });   // (gone from the list: as last read)
    // (its game has begun under the open sheet: its line is looked for from now on, until there is one; over under it: read once more, to its end)
    if (b && was === "up" && started(b)) SH.wait = SH.auto = true;
    const ask = b && (b.state === "live" ? SH.ser !== null || SH.wait : b.state === "settled" && was !== "settled" && started(b));
    drawSheet(); if (ask) series();
  }
  return { draw(el, data, opt) {
    if (!el || !data) return;
    OPT = opt || {};
    const go = () => { DATA = Object.assign({ bets: [], games: [] }, data); hold(el, () => paint(el)); sheetNow(); }; if (DATA && el._tt) rest(go); else go();
  } };
})();
