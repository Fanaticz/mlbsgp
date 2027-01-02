// The History tab of My bets (Max, 1-1, with two recordings of Pikkit's app: "Let's make a Pikkit inside the tool instead of
// our bet history now", "Just need a today tab and a history tab"): the profit, ROI and record of a week, a month, a year
// or all of it, the line of the profit, a calendar of the days, then every bet or the breakdowns. What bet_review.html
// counted and how it counted it is here unchanged (stats, dayAt, off, CUTS): only the look is new.
//   TrackHistory.draw(el, D, opt)   D: GET /api/nba/bet-ledger's answer, the bets outside the tool put in its bets;
//                                   opt.grade(id, res): a result set by hand. Drawn again in place: the range, the
//                                   filters, the day picked and the opened bets stay.
//   TrackHistory.pick("2027-01-01")   that day's bets, its month above them (Today's "Yesterday" line)
// Two numbers a bet, each as a share of the dollars in:
//   edge when bet  = fair chance when bought x price - 1          what the scanner said it was worth
//   result         = dollars won or lost / dollars in             what happened
// (No CLV: Max, 12-29, "Remove anything about CLV. I don't care".)
const TrackHistory = (() => {
// The numbers as every page writes them (utils/fmt.js: esc, cents, scents, pctOr, amp, amx).
const usd0 = v => (v < 0 ? "−$" : "$") + Math.round(Math.abs(v)).toLocaleString();
const sgn0 = v => (v < 0 ? "−$" : "+$") + Math.round(Math.abs(v)).toLocaleString();
// a day's dollars in a small square: $877, $1.5K, $12K
const usdK = v => { const a = Math.abs(v); return "$" + (a < 999.5 ? Math.round(a) : a < 9950 ? (a / 1000).toFixed(1).replace(/\.0$/, "") + "K" : Math.round(a / 1000).toLocaleString() + "K"); };
const sgn = scents;
const cls = v => (v === null || !Number.isFinite(v) ? "dim" : v >= 0 ? "pos" : "neg");
const LG = { nba:"NBA", nfl:"NFL", nhl:"NHL", cbb:"CBB", cfb:"CFB", soccer:"Soccer", mlb:"MLB", wnba:"WNBA", other:"Other" };
const BOARD = { mlb:"MLB", wnba:"WNBA", ufc:"UFC", tennis:"Tennis", other:"Other", nba:"NBA", kalshinbaall:"NBA", kalshipolynbaall:"NBA", ladder:"NBA Ladder", nbateam:"NBA Team", nbastk:"NBA Stl + Blk", nfl:"NFL", nflladder:"NFL Ladder", nhl:"NHL", nhllines:"NHL Lines", soccer:"Soccer", cfb:"CFB", cbb:"CBB", dknba:"DK NBA", pxnba:"ProphetX NBA", pxnfl:"ProphetX NFL", pxnhl:"ProphetX NHL", pxcfb:"ProphetX CFB", pxcbb:"ProphetX CBB", pxsoccer:"ProphetX Soccer",
  kalshinba3:"NBA Pts + 3s", kalshinba:"NBA Pairs", kalshinbatri:"NBA 3-Leg", kalshinbagame:"NBA Game lines", kalshipolynbagame:"NBA Game lines", kalshinbaline:"NBA Lines", kalshinbastk:"NBA Stl + Blk", kalshinfl:"NFL Props", kalshinflline:"NFL Lines", kalshinfltri:"NFL 3-Leg", kalshinflq1:"NFL 1Q / 1H", kalshipolynflq1:"NFL 1Q / 1H", kalshicbb:"CBB", kalshicfb:"CFB", kalshisoccer:"Soccer", kalshinhl:"NHL",
  kalshipolynba3:"NBA Pts + 3s", kalshipolynba:"NBA Pairs", kalshipolynbatri:"NBA 3-Leg", kalshipolynbastk:"NBA Stl + Blk", kalshipolynfl:"NFL Props", kalshipolynflline:"NFL Lines", kalshipolynfltri:"NFL 3-Leg", kalshipolycbb:"CBB", kalshipolycfb:"CFB" };
const BOOK = { kalshi:"Kalshi", novig:"Novig", polymarket:"Polymarket", dk:"DraftKings", prophetx:"ProphetX", fanduel:"FanDuel", betmgm:"BetMGM", caesars:"Caesars", espnbet:"ESPN BET", fanatics:"Fanatics", bet365:"bet365", hardrock:"Hard Rock", hardrockbet:"Hard Rock", betrivers:"BetRivers", thescorebet:"theScore Bet", thescore:"theScore", underdog:"Underdog", prizepicks:"PrizePicks", sporttrade:"Sporttrade", other:"Other" };

// The day a bet counts on (Max, 12-17: "Should be day settled"): a settled bet on the day its game was played, as
// Pikkit's app counts it (Pikkit sends no time a bet settled); with no game time kept, the time Kalshi or Polymarket
// settled it; else the time it was bought. An open bet on its game's day too (Max, 1-1, of a Saturday game's bet under
// Friday: "Friday should just be Friday bets. This is a later bet"), a parlay over several days on its last game's (last:
// server.js nvGameDay), or the day it lost if sooner (one Kalshi settled after midnight, before 4 AM: the night before); the day it was bought only where no game is known. (The game's day, not the settle
// time, so a late game that ends after midnight stays on its night.)
const dayAt = b => (b.last || b.starts) > 0 && !b.res ? b.last || b.starts : !b.res ? b.at : (b.last || b.starts) > 0 && (b.last || b.starts) <= Date.now() && !(b.last > 0 && b.settled > 0 && b.settled < b.last) ? b.last || b.starts :
  b.settled > 0 && (b.graded === "kalshi" || b.graded === "polymarket" || b.src === "kalshi" || b.via === "history") ? (b.last > b.settled ? b.settled - 4 * 3600000 : b.settled) : b.at;
// A bet's edge when bought. A bet saved without its price or its fair value has none and is listed but not counted.
const ev0 = b => (b.x > 1 && b.p0 > 0 && b.p0 < 1 ? b.p0 * b.x - 1 : null);
// The scanner's own rule (scan_kalshi.too_good): a price over twice the fair payout says the fair value was
// wrong (a mismatched market, a stale line), not that the bet was that good. Such a bet is listed, not counted.
const off = b => ev0(b) !== null && ev0(b) > 1;
function stats(list) {
  // n, in: every bet. en, ein, exp: the ones with a fair value kept (the edges are over these). sn..: the
  // settled ones; ssn, spnl, sexp, svar: the settled ones with a fair value (results against expected).
  const s = { n: 0, in: 0, en: 0, ein: 0, exp: 0, sn: 0, sin: 0, pnl: 0, ssn: 0, spnl: 0, sexp: 0, svar: 0, w: 0, l: 0 };
  for (const b of list) {
    const e = off(b) ? null : ev0(b);   // (over twice the fair payout: the fair value was wrong; the bet counts, its edge does not)
    if (!(b.stake > 0)) continue;
    s.n++; s.in += b.stake;
    if (e !== null) { s.en++; s.ein += b.stake; s.exp += b.stake * e; }
    // (a bet cashed out before its game: its dollars in the total, no win or loss in the record)
    if (b.res === "sold") { s.sn++; s.sin += b.stake; s.pnl += b.pnl || 0; }
    // (a void that paid part of the bet, or more than it: Kalshi's, where a player sat out; 12-23. A plain refund counts nowhere)
    if (b.res === "void" && b.pnl) { s.sn++; s.sin += b.stake; s.pnl += b.pnl; }
    if (b.res === "won" || b.res === "lost") {
      s.sn++; s.sin += b.stake; s.pnl += b.pnl || 0;
      if (b.res === "won") s.w++; else s.l++;
      if (e !== null) {
        s.ssn++; s.spnl += b.pnl || 0; s.sexp += b.stake * e;
        s.svar += b.stake * b.stake * b.x * b.x * b.p0 * (1 - b.p0);   // of one bet's profit, at the fair chance it was bet at
      }
    }
  }
  return s;
}
// What a bet is grouped by.
// One name a stat, whichever board the bet came from (the scanners' rows say pts, tpm, yds; Kalshi's history says points, threes, rec yards).
const STAT = { steals:"stl", stl:"stl", blocks:"blk", blk:"blk", "steals + blocks":"stl+blk", stk:"stl+blk", points:"pts", pts:"pts", rebounds:"reb", reb:"reb", assists:"ast", ast:"ast", threes:"3s", tpm:"3s", PRA:"PRA", pra:"PRA", "pts + reb":"P+R", pr:"P+R", "pts + ast":"P+A", pa:"P+A", "reb + ast":"R+A", ra:"R+A",
  "double-double":"DD", dd:"DD", receptions:"rec", rec:"rec", "rec yards":"rec yds", yds:"rec yds", TD:"TD", td:"TD", "pass att":"pass att", att:"pass att", completions:"cmp", cmp:"cmp", "pass yards":"pass yds", pyds:"pass yds",
  "pass TD":"pass TD", ptd:"pass TD", carries:"car", car:"car", "rush yards":"rush yds", ryds:"rush yds", "rush + rec yards":"rush+rec", rry:"rush+rec", long:"longest rec", "longest reception":"longest rec", g:"goals", sog:"SOG", cover:"spread", spread:"spread", over:"total", total:"total" };
// (a leg of an account's history has no stat: what it is, from its market's id or its words)
const lineOf = L => { const s = String(L.id || L.text || ""), w = String(L.text || ""); return /^KX[A-Z0-9]*SPREAD-/.test(s) || / [+−-]\d+(\.\d+)?$/.test(w) ? "spread" : /^KX[A-Z0-9]*TOTAL-/.test(s) || /^(over|under) [\d.]+$/i.test(w) ? "total" : /^KX[A-Z0-9]*(GAME|MATCH)-/.test(s) || /( ML|moneyline)$/i.test(w) ? "winner" : "game line"; };
const shape = b => { const t = (b.legs || []).map(L => { const s = String(L.stat || "").trim(); return (L.side === "under" ? "u " : "") + (STAT[s] || s || lineOf(L)); }), n = new Map();
  for (const s of t.sort()) n.set(s, (n.get(s) || 0) + 1);   // (five moneylines: "5 × winner")
  return t.length ? [...n].map(([s, k]) => (k > 2 ? k + " × " + s : Array(k).fill(s).join(" · "))).join(" · ") : "(saved without its legs)"; };
const band = (v, cuts, names) => { for (let i = 0; i < cuts.length; i++) if (v < cuts[i]) return names[i]; return names[cuts.length]; };
const CUTS = [
  // (Max, 1-1: "I started taking tool plays and want a better tracking (the whale tracking). Can we tag plays?")
  ["Tag", b => betTag.NAMES[b.tag] || "Other"],
  ["League", b => LG[b.lg] || cap(b.lg) || "Other"],
  ["Book", b => BOOK[b.book] || b.book],
  ["Kind", b => ({ single: "Single", "not one game": "Parlay across games", "bought on Kalshi": "Same-game parlay" }[b.outside] || (b.outside ? "Outside the tool: " + b.outside : "Same-game parlay"))],
  // (a combo of Kalshi's history sits with its board's bets, worked out from its legs on the server; one that fits no board is named as history)
  ["Board", b => b.outside ? (BOOK[b.book] || b.book) + ", outside the tool" : b.via === "history" && !b.board ? (BOOK[b.book] || b.book) + ", no board" : b.via === "export" && !b.board ? (BOOK[b.book] || b.book) + (b.src === "pikkit" ? ", from Pikkit" : b.pic ? ", from the tracker's picture" : ", from the export file") : (BOOK[b.book] || b.book) + " " + (BOARD[b.board] || b.board)],
  ["Legs", b => shape(b)],
  ["Edge when bet", b => ev0(b) === null ? "9 no fair value kept" : band(ev0(b), [0.03, 0.06, 0.10, 0.20], ["1 under 3%", "2 3 to 6%", "3 6 to 10%", "4 10 to 20%", "5 20% and up"]), true],
  ["Price", b => !(b.x > 1) ? "9 no price kept" : band(b.x, [2, 3, 5, 8], ["1 shorter than +100", "2 +100 to +200", "3 +200 to +400", "4 +400 to +700", "5 +700 and up"]), true],
  ["Correlation", b => (typeof b.r === "number" ? band(b.r, [0, 0.15, 0.3, 0.45], ["1 negative", "2 0 to .15", "3 .15 to .30", "4 .30 to .45", "5 .45 and up"]) : "9 none kept"), true],
  ["Time before the game", b => (b.starts ? band((b.starts - b.at) / 3600000, [0, 1, 3, 8], ["0 after the start", "1 the last hour", "2 1 to 3 h", "3 3 to 8 h", "4 8 h or more"]) : "9 no start kept"), true],
  ["Sides", b => { const u = (b.legs || []).filter(L => L.side === "under").length, n = (b.legs || []).length; return !n ? "(no legs kept)" : u === 0 ? "all overs" : u === n ? "all unders" : "over with under"; }],
];

const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dayStart = v => { const [y, m, d] = String(v).split("-").map(Number); return y && m && d ? new Date(y, m - 1, d).getTime() : null; };
const shiftDay = (v, n) => { const t = dayStart(v); if (t === null) return v; const d = new Date(t); d.setDate(d.getDate() + n); return ymd(d); };
const TURN = 4 * 3600000, today = () => ymd(Date.now() - TURN);   // (the day turns at 4 AM, as Today's does)
// The last day there is anything on: an open bet's game may be next week's, or next month's
const lastDay = () => ALL.reduce((m, o) => (o.d > m ? o.d : m), today());
// How an open bet stands: "Not started", "Open" (begun in part, a day known but no time, or a season's), or over and waiting
const stateOf = b => { const now = Date.now(), n = (b.legs || []).length, one = n < 2 || !b.last, got = (b.got || []).some(Boolean);
  return !got && (b.starts > now || (!b.starts && ymd(b.last || 0) > today())) ? "Not started" : (b.last || b.starts || Infinity) > now - (b.starts && one ? 5 : 14) * 3600000 ? "Open" : "No result yet"; };
const dayText = v => !v ? "No date" : new Date(dayStart(v)).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: v.slice(0, 4) === today().slice(0, 4) ? undefined : "numeric" });

// What is picked. Kept while the page is open, whatever is drawn again.
// only: a breakdown's row opened, { cut: "League", key: "NBA", y: where the page was }; q: the words searched.
const S = { mode: "month", at: today(), from: "", to: "", cal: "", day: "", book: "", lg: "", acct: "", tag: "", q: "", only: null, tab: "bets", open: false, n: 50, cuts: { Book: 1, Tag: 1, League: 1, Board: 1 }, all: {} };
const OPENED = new Set();
const STEP = 50;
let EL = null, D = null, OPT = {}, ALL = [], LIST = [], POINTS = [], W = 0;
const q = s => EL.querySelector(s);

// The range picked: { from, to (the day after the last), name }. A week runs Sunday to Saturday, as the calendar's rows.
function unit(mode, v) {
  const [y, m, d] = v.split("-").map(Number);
  if (mode === "week") { const a = ymd(new Date(y, m - 1, d - new Date(y, m - 1, d).getDay())), z = shiftDay(a, 6), o = { month: "short", day: "numeric" };
    return { from: a, to: shiftDay(a, 7), name: new Date(dayStart(a)).toLocaleDateString([], o) + " – " + new Date(dayStart(z)).toLocaleDateString([], a.slice(0, 7) === z.slice(0, 7) ? { day: "numeric" } : o) }; }
  if (mode === "year") return { from: `${y}-01-01`, to: `${y + 1}-01-01`, name: String(y) };
  return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 1)), name: new Date(y, m - 1, 1).toLocaleDateString([], { month: "long", year: "numeric" }) };
}
function range() {
  if (S.mode === "all") return { from: "", to: "", name: "All time" };
  if (S.mode === "custom") { const a = S.from || today(), b = S.to || a, x = a < b ? a : b, z = a < b ? b : a; return { from: x, to: shiftDay(z, 1), name: x === z ? dayText(x) : dayText(x) + " – " + dayText(z) }; }
  return unit(S.mode, S.at);
}
// The Wife account's Kalshi bets (Max, 12-17: "Can you add wife's P&L to app? All in one view"): with the rest, or
// either account alone. Each bet beside the day it counts on, worked out once a draw.
const tagOf = b => (betTag.NAMES[b.tag] ? b.tag : "other");
const fits = (b, anyTag) => (!S.book || b.book === S.book) && (!S.lg || b.lg === S.lg) && (!(D.wife && S.acct) || (S.acct === "wife") === (b.acct === "wife")) && (anyTag || !S.tag || tagOf(b) === S.tag);
// The search: every word typed is in the bet's name, its game, its teams (a code's city and name too: "Celtics" finds BOS @ UTA) or its legs
const bare = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function wordsIn(o) {
  if (o.w !== undefined) return o.w;
  const b = o.b, t = [titleOf(b), b.player, b.game, gameOf(b), b.team, ...legsOf(b).map(L => L.t)].join(" "), codes = new Set(t.match(/\b[A-Z0-9][A-Za-z0-9]+\b/g) || []), F = window.TEAM_FULL || {}, C = window.TEAM_CITY || {};
  const full = (F[b.lg] ? [b.lg] : b.lg === "other" ? ["nba", "nfl", "nhl"] : []).flatMap(l => Object.keys(F[l]).filter(k => k.split(" ").some(c => codes.has(c)) || codes.has(F[l][k].split(" ").pop())).map(k => F[l][k] + " " + k + " " + k.split(" ").map(c => C[c] || "").join(" ")));
  return (o.w = bare(t + " " + full.join(" ")));
}
const searched = o => { const t = bare(S.q).split(/\s+/).filter(Boolean); return !t.length || t.every(w => wordsIn(o).includes(w)); };
let BYTAG = [];   // (every tag's bets, whichever is picked: the block under the chart)
function filter() { BYTAG = ALL.filter(o => fits(o.b, true) && searched(o)); LIST = S.tag ? BYTAG.filter(o => tagOf(o.b) === S.tag) : BYTAG; }
// (an open bet with no game day, a season's, is in any range today is in)
const inRange = (o, r) => { const d = o.d || today(); return (!r.from || d >= r.from) && (!r.to || d < r.to); };
const inCut = b => { const c = CUTS.find(x => x[0] === S.only.cut); return b.stake > 0 && [].concat(c[1](b)).includes(S.only.key); };
const shownList = () => { const r = range(), l = S.day ? LIST.filter(o => o.d === S.day) : LIST.filter(o => inRange(o, r)); return S.only ? l.filter(o => inCut(o.b)) : l; };
// A bet's dollars as stats() counts them: null for one with no result, a refund, or no dollars in.
const pnlOf = b => (!(b.stake > 0) ? null : b.res === "won" || b.res === "lost" || b.res === "sold" ? b.pnl || 0 : b.res === "void" && b.pnl ? b.pnl : null);
const voids = list => list.filter(b => b.stake > 0 && b.res === "void").length;
const record = (s, list) => `${s.w}–${s.l}` + (v => (v ? "–" + v : ""))(voids(list));

// ---- Performance: three numbers, the range, the line ----
function pills() {
  if (S.mode === "all" || S.mode === "custom") return "";
  const out = [], first = ALL.reduce((m, o) => (o.d && o.d < m ? o.d : m), today()), lim = { week: 54, month: 36, year: 10 }[S.mode];
  let u = unit(S.mode, lastDay());
  for (let i = 0; i < lim; i++) { out.unshift(u); if (u.from <= first) break; u = unit(S.mode, shiftDay(u.from, -1)); }
  const on = range().from;
  return `<div class="th-steps" data-keep="steps">${out.map(x => `<button type="button" data-at="${x.from}" class="${x.from === on ? "on" : ""}">${esc(x.name)}</button>`).join("")}</div>`;
}
function perfHtml() {
  const r = range(), list = LIST.filter(o => inRange(o, r)).map(o => o.b), s = stats(list);
  const seg = [["week", "Week"], ["month", "Month"], ["year", "Year"], ["all", "All"], ["custom", "Custom"]].map(([k, n]) => `<button type="button" data-mode="${k}" class="${S.mode === k ? "on" : ""}" aria-pressed="${S.mode === k}">${n}</button>`).join("");
  const one = S.mode === "custom" && shiftDay(r.from, 1) === r.to;
  const custom = S.mode !== "custom" ? "" : `<div class="th-custom"><div class="th-quick">` +
    [["Today", today(), today()], ["Yesterday", shiftDay(today(), -1), shiftDay(today(), -1)], ["7 days", shiftDay(today(), -6), today()], ["30 days", shiftDay(today(), -29), today()]].map(([n, a, b]) => `<button type="button" data-from="${a}" data-to="${b}" class="${r.from === a && r.to === shiftDay(b, 1) ? "on" : ""}">${n}</button>`).join("") + `</div>` +
    `<div class="th-dates">${one ? `<button type="button" data-shift="-1" aria-label="The day before">‹</button>` : ""}<input type="date" data-date="from" aria-label="From" value="${r.from}" max="${lastDay()}"><span class="dim">to</span><input type="date" data-date="to" aria-label="To" value="${shiftDay(r.to, -1)}" max="${lastDay()}">${one ? `<button type="button" data-shift="1" aria-label="The day after"${r.from >= lastDay() ? " disabled" : ""}>›</button>` : ""}</div></div>`;
  return `<div class="th-seg">${seg}</div>${pills()}${custom}` +
    `<div class="th-top"><div><span>Profit</span><b class="${s.sn ? cls(s.pnl) : "dim"}">${s.sn ? sgn(s.pnl) : "—"}</b></div><div><span>ROI</span><b class="${s.sn ? cls(s.pnl) : "dim"}">${s.sn ? pctOr(s.pnl / s.sin) : "—"}</b></div><div><span>Record</span><b>${s.sn || voids(list) ? record(s, list) : "—"}</b></div></div>` +
    `<div class="th-chart" id="th-chart"></div>` + srcHtml(r) +
    `<div class="th-foot">${esc(r.name)} · ${s.n.toLocaleString()} bet${s.n === 1 ? "" : "s"} · ${usd0(s.in)} in</div>`;
}
// The results by where the play came from, Scanner, Whale or Other, where two of them have bets; a tap shows that one's alone.
// expected: what the settled ones were worth at their fair values when bet.
const FEW = 20;   // (an ROI over fewer settled bets than this says little: grey)
const roi = s => (s.sn < FEW ? `<span class="dim">${pctOr(s.pnl / s.sin)}<i><u> · </u>few bets</i></span>` : `<span class="${cls(s.pnl)}">${pctOr(s.pnl / s.sin)}</span>`);
function srcHtml(r) {
  const rows = Object.keys(betTag.NAMES).map(t => [t, BYTAG.filter(o => inRange(o, r) && tagOf(o.b) === t).map(o => o.b)]).map(([t, l]) => [t, l, stats(l)]).filter(x => x[2].n);
  if (rows.length < 2) return "";
  return `<div class="th-src">${rows.map(([t, l, s]) => `<button type="button" data-src="${t}" class="${S.tag === t ? "on" : S.tag ? "off" : ""}" aria-pressed="${S.tag === t}"><span class="a"><b>${betTag.NAMES[t]}</b><small>${s.n.toLocaleString()} bet${s.n === 1 ? "" : "s"}${s.sn ? " · " + record(s, l) : ""}</small></span>` +
    `<span class="z"><b class="${s.sn ? cls(s.pnl) : "dim"}">${s.sn ? sgn0(s.pnl) : "—"}</b><small>${s.sn ? roi(s) : "no result"}${s.ssn ? `<span title="At the fair values kept when bet, over ${s.ssn} settled bets"> · expected ${sgn0(s.sexp)}</span>` : ""}</small></span></button>`).join("")}</div>`;
}
// The line: one point a day, the days with no result flat; a range of one or two days' results goes bet by bet.
function points() {
  const r = range(), got = LIST.filter(o => inRange(o, r) && pnlOf(o.b) !== null).sort((a, b) => a.t - b.t || a.b.at - b.b.at);
  if (!got.length) return [];
  const by = new Map();
  for (const o of got) { const x = by.get(o.d) || { p: 0, n: 0 }; x.p += pnlOf(o.b); x.n++; by.set(o.d, x); }
  let sum = 0;
  if (by.size < 3) return [{ x: 0, y: 0, top: "Start", sub: "" }].concat(got.map((o, i) => { const p = pnlOf(o.b); sum += p; return { x: i + 1, y: sum, top: dayText(o.d) + " · bet " + (i + 1), sub: `${sgn(p)} · ${esc(titleOf(o.b))}` }; }));
  const from = S.mode === "all" ? got[0].d : r.from, end = S.mode === "all" || shiftDay(r.to, -1) > today() ? today() : shiftDay(r.to, -1), out = [{ x: 0, y: 0, top: "Start", sub: "" }];
  let i = 1;
  for (let d = from; d <= end && i < 4000; d = shiftDay(d, 1), i++) { const x = by.get(d); if (x) sum += x.p; out.push({ x: i, y: sum, d, top: dayText(d), sub: x ? `${sgn(x.p)} on ${x.n} bet${x.n === 1 ? "" : "s"}` : "no result" }); }
  return out;
}
function chart() {
  const box = q("#th-chart"); if (!box) return;
  W = Math.round(box.clientWidth) || 358;
  POINTS = points();
  if (POINTS.length < 2) { box.innerHTML = `<div class="th-none">No results in this range yet.</div>`; return; }
  const H = W > 600 ? 230 : 114, T = W > 600 ? 24 : 20, B = W > 600 ? 24 : 19, X = 6, ys = POINTS.map(p => p.y), hi = Math.max(...ys), lo = Math.min(...ys), span = hi - lo || 1, last = POINTS[POINTS.length - 1].x || 1;
  for (const p of POINTS) { p.px = X + p.x / last * (W - 2 * X); p.py = T + (hi - p.y) / span * (H - T - B); }
  const end = POINTS[POINTS.length - 1], line = POINTS.map((p, i) => (i ? "L" : "M") + p.px.toFixed(1) + " " + p.py.toFixed(1)).join(""), zero = T + hi / span * (H - T - B);
  // The high and the low, each said at its own place; a line that only rises (or falls) has one end at $0, not said.
  const mark = (p, up) => { const t = sgn0(p.y), half = t.length * 3.9, x = Math.min(Math.max(p.px, half + 2), W - half - 2); return `<text x="${x.toFixed(1)}" y="${(up ? p.py - 9 : p.py + 17).toFixed(1)}" text-anchor="middle">${t}</text>`; };
  const hp = POINTS.find(p => p.y === hi), lp = POINTS.find(p => p.y === lo);
  box.innerHTML = `<svg class="${end.y >= 0 ? "pos" : "neg"}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Profit over ${esc(range().name)}: ${sgn(end.y)}, high ${sgn0(hi)}, low ${sgn0(lo)}">` +
    `<line class="z" x1="0" x2="${W}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}"/><path class="l" d="${line}"/><circle class="e" cx="${end.px.toFixed(1)}" cy="${end.py.toFixed(1)}" r="4"/>` +
    (hi !== 0 ? mark(hp, true) : "") + (lo !== 0 && lo !== hi ? mark(lp, false) : "") + `<g class="h" visibility="hidden"><line y1="0" y2="${H}"/><circle r="5"/></g></svg><div class="th-tip" hidden></div>`;
}
function reads(e) {
  const box = q("#th-chart"), g = box && box.querySelector(".h"), t = box && box.querySelector(".th-tip"); if (!g || !POINTS.length) return;
  const r = box.getBoundingClientRect(), x = e.clientX - r.left;
  let lo = 0, hi = POINTS.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (POINTS[m].px < x) lo = m + 1; else hi = m; }
  const p = lo && x - POINTS[lo - 1].px < POINTS[lo].px - x ? POINTS[lo - 1] : POINTS[lo];
  g.setAttribute("visibility", "visible"); g.firstChild.setAttribute("x1", p.px); g.firstChild.setAttribute("x2", p.px); g.lastChild.setAttribute("cx", p.px); g.lastChild.setAttribute("cy", p.py);
  t.hidden = false; t.innerHTML = `<b>${sgn(p.y)}</b><span>${esc(p.top)}</span>${p.sub ? `<span>${p.sub}</span>` : ""}`;
  const w = t.offsetWidth; t.style.left = Math.min(Math.max(p.px - w / 2, 0), W - w) + "px"; t.style.top = (p.py > 100 ? 0 : p.py + 16) + "px";
}
function readOff() { const g = q("#th-chart .h"), t = q("#th-chart .th-tip"); if (g) g.setAttribute("visibility", "hidden"); if (t) t.hidden = true; }

// ---- The calendar: a month, each day its dollars ----
function calHtml() {
  const u = unit("month", (S.cal || today().slice(0, 7)) + "-01"), by = new Map();
  for (const o of LIST) if (o.d >= u.from && o.d < u.to) { const x = by.get(o.d) || { n: 0, p: 0, r: 0 }, p = pnlOf(o.b); x.n++; if (p !== null) { x.p += p; x.r++; } by.set(o.d, x); }
  const total = [...by.values()].reduce((t, x) => t + x.p, 0), any = [...by.values()].some(x => x.r);
  let cells = ["S", "M", "T", "W", "T", "F", "S"].map(d => `<i>${d}</i>`).join("") + "<span></span>".repeat(new Date(dayStart(u.from)).getDay());
  // (the weeks still to come are left off, down to the last with a bet in it)
  const week = d => shiftDay(d, 7 - new Date(dayStart(d)).getDay()), far = [...by.keys()].reduce((m, d) => (d > m ? d : m), today() < u.from ? u.from : today()), stop = week(far) < u.to ? week(far) : u.to;
  for (let d = u.from; d < stop; d = shiftDay(d, 1)) {
    const x = by.get(d), c = !x || !x.r ? "" : x.p > 0.005 ? " up" : x.p < -0.005 ? " dn" : " ev";
    cells += `<button type="button" data-day="${d}" class="th-d${c}${S.day === d ? " on" : ""}${d === today() ? " now" : ""}"${x ? "" : " disabled"} aria-label="${esc(dayText(d))}${x ? ": " + (x.r ? sgn(x.p) + ", " : "") + x.n + " bet" + (x.n === 1 ? "" : "s") : ""}">${+d.slice(8)}<b>${!x ? "" : x.r ? (x.p < -0.005 ? "−" : x.p > 0.005 ? "+" : "") + usdK(x.p) : "open"}</b></button>`;
  }
  return `<div class="th-h"><h2>Calendar</h2><span class="th-mon"><button type="button" data-cal="-1" aria-label="The month before">‹</button><span>${esc(u.name)}${any ? ` <b class="${cls(total)}">${sgn0(total)}</b>` : ""}</span><button type="button" data-cal="1" aria-label="The month after"${u.to > lastDay() ? " disabled" : ""}>›</button></span></div><div class="th-cal">${cells}</div>`;
}

// ---- The filters ----
function filtHtml() {
  // (the word shown is as wide as itself; the phone's own list lies over it, clear: a select is as wide as its longest line)
  const sel = (k, all, opts) => { const on = opts.find(o => o[0] === S[k]); return `<label class="th-sel${on ? " on" : ""}"><span>${esc(on ? on[1] : all)}</span><select data-f="${k}" aria-label="${esc(all)}"><option value="">${esc("All " + all.toLowerCase() + "s")}</option>${opts.map(([v, n]) => `<option value="${esc(v)}"${S[k] === v ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>`; };
  // (a book an export file brought in is in the list of books too)
  const bks = [...new Set(["kalshi", "novig", "polymarket", "prophetx"].concat(D.bets.map(b => b.book)))].filter(Boolean), lgs = [...new Set(D.bets.map(b => b.lg))].filter(Boolean).sort(), tags = D.bets.some(b => b.tag) ? Object.keys(betTag.NAMES).filter(t => D.bets.some(b => tagOf(b) === t)) : [];
  if (S.book && !bks.includes(S.book)) S.book = ""; if (S.lg && !lgs.includes(S.lg)) S.lg = ""; if (S.tag && !tags.includes(S.tag)) S.tag = ""; if (!D.wife) S.acct = "";
  return sel("book", "Book", bks.map(k => [k, BOOK[k] || k])) + sel("lg", "League", lgs.map(k => [k, LG[k] || cap(k)])) + (tags.length ? sel("tag", "Tag", tags.map(t => [t, betTag.NAMES[t]])) : "") +
    (D.wife ? sel("acct", "Account", [["me", "Mine"], ["wife", D.wife + "'s"]]) : "") + (S.book || S.lg || S.tag || S.acct ? `<button type="button" data-clear="f" aria-label="Clear the filters">✕</button>` : "");
}

// ---- The bets ----
const cap = t => (t ? t[0].toUpperCase() + t.slice(1) : "");
const isId = t => /^KX[A-Z0-9]+-/.test(t || "");
// (singles and parlays across games are in since 1-1: "Make it bring in all plays from the 4 PMs")
const kindOf = (b, n) => (b.outside === "single" || n === 1 ? "Single" : manyOf(b) ? `${n > 1 ? n + "-leg " : ""}parlay` : n > 1 ? n + "-leg SGP" : "SGP");
// The game a bet is on, where its words, its teams' codes or its Kalshi market's id say: "KC @ LAC", else ""
const manyOf = b => b.outside === "not one game" || /^\d+-leg parlay$/.test((b.words && b.words.title) || "");
const gameOf = b => { const w = (b.words && b.words.title) || "", l = b.legs || [], c = (l.find(L => L && Array.isArray(L.codes) && L.codes.length === 2) || {}).codes, ev = [...new Set(l.map(L => (isId(L && L.text) ? L.text.split("-")[1] : "")))];
  return manyOf(b) ? "" : / @ | v /.test(w) ? w : / @ | v /.test(b.game || "") ? b.game : c ? c.join(" @ ") : ev.length === 1 && ev[0] ? betSay.pair((l.find(L => /^KX[A-Z0-9]*(?:GAME|SPREAD)-/.test(L.text)) || l[0]).text, b.lg) : ""; };
// Named as Today names it (utils/betsay.js)
const titleOf = b => betSay.title((b.words && b.words.title) || b.player || b.game, b.legs, gameOf(b)) || LG[b.lg] || "Bet";
// A bet's legs in words, each with its number: the label's own parts where it has one a leg (a leg kept from Kalshi's
// account is a market's id), else the legs' words. All said as Today says them: betSay.
function legsOf(b) {
  const legs = b.legs || [], one = (b.words && b.words.title) || "", lab0 = String((b.words && b.words.label) || b.label || ""), bare1 = legs.length < 2 && (lab0 === "Single" || lab0 === one || (b.outside === "single" && !!one));
  const lab = bare1 ? one || lab0 : lab0, own = b.player && !/ @ | v | \+ /.test(b.player) ? b.player : "", T = titleOf(b);
  if (bare1 && !isId(lab) && betSay.leg({ text: lab }) === betSay.leg({ text: T })) return [];   // (its title says it)
  const parts = lab.includes(" · ") ? lab.split(" · ") : legs.length > 1 && /^(yes|no) .+,(yes|no) /.test(lab) ? lab.split(/,(?=yes |no )/) : [lab];
  const say = (t, L) => betSay.leg({ text: t, id: isId(L && L.text) ? L.text : "", who: (L && L.who) || own || (one && one === T && !/ @ | v | \+ |parlay/i.test(one) ? one : ""), stat: L && L.stat, line: L && L.line, side: L && L.side });
  if (!legs.length || (parts.length !== legs.length && legs.some(L => isId(L && L.text)))) return parts.filter(Boolean).map(t => ({ t: say(t) }));
  return legs.map((L, i) => ({ t: say(parts.length === legs.length && parts[i] ? parts[i] : (L && L.text) || "a leg", L), g: Array.isArray(b.got) ? b.got[i] : null, L }));
}
// Each leg's game under it, and the bet's teams' logos for its picture, as on Today (Max, 1-2: "Pikkit looks better")
// (b.on: each leg's game as the scores had it when last read, server.js nvScoreMore)
const onOf = (b, L) => (L && L.L && Array.isArray(b.on) && b.on[(b.legs || []).indexOf(L.L)]) || null;
const legGame = (b, L) => { const o = onOf(b, L); if (o) return o.a + " @ " + o.h; const l = (L && L.L) || {}, c = Array.isArray(l.codes) && l.codes.length === 2 ? l.codes.join(" @ ") : ""; return l.game || c || (isId(l.text) ? betSay.pair(l.text, legLg(b, L)) : "") || gameOf(b); };
const legLg = (b, L) => (onOf(b, L) || {}).lg || (L.L && (L.L.lg || betSay.lgOf(L.L.text))) || b.lg;
const legStart = (b, L) => (onOf(b, L) || {}).st || ((L && L.L && L.L.st) || (manyOf(b) ? 0 : b.starts) || 0);
function picOf(b, legs) {
  const at = (L, c) => { const o = onOf(b, L) || {}; return betSay.logo(legLg(b, L), c, c === o.a ? o.an : o.hn); }, two = L => (betSay.two(legGame(b, L)) || []).map(c => at(L, c)), own = L => { const m = /^KX[A-Z0-9]*(?:GAME|SPREAD)-.*-([A-Z]+)\d*$/.exec((L.L && L.L.text) || ""), no = m && L.L && (L.L.side === "under" || L.L.yes === false), g = legGame(b, L), c0 = betSay.onTeam(m ? m[1] : L.t, g), c = no && c0 ? betSay.two(g).find(x => x !== c0) : c0; return c ? at(L, c) : ""; };
  return betSay.cluster(manyOf(b) ? legs.map(own).concat(legs.flatMap(L => (own(L) ? [] : two(L)))) : legs.flatMap(two));
}
function betHtml(o) {
  const day = o.d, b = o.b, legs = legsOf(b), n = Math.max(legs.length, (b.legs || []).length), open = OPENED.has(b.id), p = pnlOf(b), px = b.xAll > 1 ? b.xAll : b.x;
  const right = b.res === "void" && !b.pnl ? `<b class="dim">Void</b>` : b.res ? `<b class="${cls(p || 0)}">${sgn(p || 0)}</b>` : `<b class="th-in">${cents(b.stake || 0)}</b>`;
  const state = b.res === "won" ? "Won" : b.res === "lost" ? "Lost" : b.res === "void" ? "Void" : b.res === "sold" ? "Sold" : stateOf(b);
  const title = titleOf(b), at = manyOf(b) && legs.some(L => legStart(b, L)) ? "" : b.starts ? (ymd(b.starts) === o.d ? clock(b.starts) : b.last && ymd(b.last) === o.d ? clock(b.last) : "") : !b.res ? "" : ymd(b.at) === o.d ? "bet " + clock(b.at) : "bet " + new Date(b.at).toLocaleDateString([], { month: "short", day: "numeric" });
  const book = window.bookLogo(BOOK[b.book] || b.book) || `<span class="th-tag">${esc((BOOK[b.book] || b.book || "?").toUpperCase())}</span>`, pic = picOf(b, legs);
  return `<div class="th-bet${open ? " open" : ""}" data-k="${esc(b.id)}"><div class="th-bh">${pic || book}` +
    `<div class="th-who"><b>${pic ? esc(title) : gameHtml(title, { board: b.lg, player: title, team: b.team }, b.lg)}</b><span class="sub">${pic ? book : ""}${(w => (w ? `<i>${w}</i>` : ""))([kindOf(b, n) === title ? "" : kindOf(b, n), esc(at), b.lg && b.lg !== "other" ? esc(LG[b.lg] || cap(b.lg)) : ""].filter(Boolean).join(" · "))}${betTag.picking(b) ? "" : betTag.chip(b)}</span>${betTag.picking(b) ? betTag.chip(b) : ""}</div>` +
    `<div class="th-r">${right}<span>${/^(Won|Lost|Not started)$/.test(state) ? "" : state + " · "}${b.res ? usd0(b.stake || 0) + " at " : ""}${px > 1 ? amx(px) : "no price"}</span></div></div>` +
    legs.map(L => { const hit = L.g && !L.g.dnp ? L.g.hit : b.res === "won" && !(L.g && L.g.dnp) ? true : null, on = { v: L.g && !L.g.dnp ? L.g.v : null, stat: L.L && L.L.stat, text: L.t };
      const s = L.g && L.g.dnp ? "did not play" : typeof hit === "boolean" ? betSay.mark(on, hit, true) : betSay.num(on, true) + (L.g && L.g.push ? " · push" : ""); const o1 = onOf(b, L), t = legStart(b, L), at1 = !t ? "" : o1 && o1.f ? "Final" : (ymd(t) === day ? "" : new Date(t).toLocaleDateString([], { weekday: "short" }) + " ") + clock(t), gl = o1 ? betSay.played(o1.lg, o1, at1) : betSay.line(legLg(b, L), legGame(b, L), at1); return `<div class="th-leg${hit === true ? " hit" : hit === false ? " miss" : ""}"><span>${esc(L.t)}${gl ? `<i>${gl}</i>` : ""}</span>${s ? `<small>${esc(s)}</small>` : ""}</div>`; }).join("") +
    (b.dummy ? `<div class="th-leg dum"><span>+ ${esc(b.dummy)}</span><small>another game</small></div>` : "") + (open ? moreHtml(b) : "") + `</div>`;
}
// A tapped bet: everything the page knew of it, and the result set by hand.
function moreHtml(b) {
  const e = ev0(b);
  const res = b.res === "won" ? `<span class="pos">Won ${sgn(b.pnl || 0)}</span>` : b.res === "lost" ? `<span class="neg">Lost ${cents(b.stake)}</span>` : b.res === "void" ? (b.pnl ? `<span class="${b.pnl > 0 ? "pos" : "neg"}" title="A leg was voided: Kalshi paid part of the slip">Void ${sgn(b.pnl)}</span>` : `<span class="dim">Void</span>`) : b.res === "sold" ? `<span class="${b.pnl >= 0 ? "pos" : "neg"}" title="Cashed out on Kalshi before its game">Sold ${sgn(b.pnl || 0)}</span>` :
    `<span class="dim">${stateOf(b)}</span>`;
  const hand = b.graded !== "kalshi" && b.graded !== "polymarket" && !b.outside;   // (a bet outside the tool: its result is Pikkit's or Kalshi's)   // Kalshi's and Polymarket's own results stand; a box-score or hand result can be changed
  const kv = (k, v) => `<div class="th-kv"><span>${k}</span><b>${v}</b></div>`;
  return `<div class="th-more">` + kv("Result", res) + kv("Bet", `${cents(b.stake || 0)}${b.x > 1 ? " at " + amx(b.xAll > 1 ? b.xAll : b.x) : ", no price kept"}${b.x > 1 && b.stake > 0 && !b.res ? ` · pays ${cents(b.stake * (b.xAll > 1 ? b.xAll : b.x))}` : ""}`) +
    (b.dummy ? kv("Dummy leg", `${esc(b.dummy)}${b.xAll > 1 ? ` (the slip alone ${amx(b.x)})` : ""}`) + `<p>A leg of another game was bet beside this same-game parlay. Its EV is the parlay's own, at the price its board showed; the dummy is taken as fair at what it added. The dollars are the whole bet's.</p>` : "") +
    (b.p0 > 0 && b.p0 < 1 ? kv("Fair when bet", amp(b.p0)) : "") + (e !== null ? kv("Edge when bet", `<span class="${cls(e)}">${pctOr(e)}</span>`) : "") + (typeof b.r === "number" ? kv("r", b.r.toFixed(2)) : "") +
    (b.board || b.team ? kv(b.board ? "Board" : "Team", esc([BOARD[b.board] || b.board, b.team].filter(Boolean).join(" · "))) : "") +
    kv(b.via === "history" && b.at === b.settled ? "Settled" : "Bet made", esc(new Date(b.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))) +
    `<p>` + [e === null && !(b.p0 > 0) ? (b.via === "history" ? `From ${BOOK[b.book] || b.book}'s account: no fair value kept` : b.via === "export" ? `From ${b.src === "pikkit" ? "Pikkit" : "the export file"}: no fair value kept` : b.via === "outside" ? `From ${b.src === "kalshi" || b.src === "polymarket" ? BOOK[b.src] + "'s account" : "Pikkit"}` : "No fair value kept") : "",
      b.xid && b.noted ? `The dollars, the price and the result are ${b.src === "pikkit" ? "Pikkit's" : "the export file's"}. The note said ${b.noted.stake > 0 ? cents(b.noted.stake) : "no stake"}${b.noted.x > 1 ? " at " + amx(b.noted.x) : ""}` : "",
      b.outside && !/^(single|not one game|bought on Kalshi)$/.test(b.outside) ? `Outside the tool (${esc(b.outside)})` : "", b.byScore ? `By the final score. ${BOOK[b.book] || b.book}'s own result ${b.book === "novig" || b.book === "prophetx" ? "comes with Pikkit: press refresh" : "is read when it settles"}` : b.graded === "box" ? "Graded off the box score" : b.graded === "kalshi" ? "Kalshi's result" : b.graded === "polymarket" ? "Polymarket's result" : b.graded === "export" ? `Result from ${b.src === "pikkit" ? "Pikkit" : "the export file"}` : b.graded === "hand" ? "Result set by hand" : ""].filter(Boolean).join(". ") + `</p>` +
    (off(b) ? `<p class="neg">Edge not counted: over twice the fair payout.</p>` : "") + (b.unsure ? `<p class="neg">No position showed after the bet: check it on Kalshi.</p>` : "") + (b.gradeNote && !b.res ? `<p class="warn">${esc(b.gradeNote)}</p>` : "") +
    (hand && (!b.starts || b.starts < Date.now()) ? `<p>${b.res ? "Change the result" : "Set the result"}</p><div class="th-grade">` + ["won", "lost", "void"].map(r => `<button type="button" class="${b.res === r && !b.byScore ? "on" : ""}" data-id="${esc(b.id)}" data-res="${b.res === r && !b.byScore ? "" : r}"${b.res === r && !b.byScore && b.graded === "export" ? " disabled" : ""}>${r[0].toUpperCase() + r.slice(1)}</button>`).join("") + `</div>` +
      ((b.book === "kalshi" || (b.book === "polymarket" && b.combo)) && !b.res ? `<p>${b.book === "kalshi" ? "Kalshi" : "Polymarket"}'s own result is read when the combo settles.</p>` : "") : "") + `</div>`;
}
function betsHtml(list) {
  const all = S.open ? list.filter(o => !o.b.res) : list, by = new Map();
  for (const o of all) { const x = by.get(o.d) || []; x.push(o.b); by.set(o.d, x); }
  let day = null, html = `<div class="th-lh"><span>${all.length.toLocaleString()} bet${all.length === 1 ? "" : "s"}</span><button type="button" data-open="1" class="${S.open ? "on" : ""}" aria-pressed="${S.open}">Only bets with no result</button></div>`;
  for (const o of all.slice(0, S.n)) {
    if (o.d !== day) { day = o.d; const l = by.get(day), s = stats(l); html += `<div class="th-day"><span>${esc(dayText(day))}${day ? "" : " · still open"}</span>${s.sn ? `<span>${record(s, l)} <b class="${cls(s.pnl)}">${sgn(s.pnl)}</b></span>` : ""}</div>`; }
    html += betHtml(o);
  }
  if (!all.length) html += `<div class="th-none">${D.bets.length ? ((S.q || S.book || S.lg || S.tag || S.acct) && LIST.length && !S.day ? `No bet matches in ${esc(range().name)}. <button type="button" data-mode="all">All time has ${LIST.length.toLocaleString()}</button>` : S.open ? "Every bet has its result." : "No bet matches.") : "No bet has been kept yet. Every Bet button buy is kept from now on, every “I bet” note made on a device that holds the Kalshi passcode, the Kalshi and Polymarket accounts' bets, and Novig's from Pikkit."}</div>`;
  return html + (all.length > S.n ? `<button type="button" class="th-next" data-next="1">Show ${Math.min(STEP, all.length - S.n)} more of ${(all.length - S.n).toLocaleString()}</button>` : "");
}

// ---- The breakdowns ----
function cutHtml(name, key, ordered, list) {
  const g = new Map();
  for (const b of list) { if (!(b.stake > 0)) continue; for (const k of [].concat(key(b))) { if (!g.has(k)) g.set(k, []); g.get(k).push(b); } }   // (a group may be more than one)
  if (g.size < 2 && name !== "Book") return "";
  const rows = [...g.entries()].map(([k, l]) => [k, stats(l), l]).sort((a, b) => (ordered ? String(a[0]).localeCompare(String(b[0])) : b[1].in - a[1].in)), shut = !S.cuts[name], lim = S.all[name] ? 40 : 8, edge = rows.some(x => x[1].en);
  const row = ([k, s, l]) => `<button type="button" class="th-row${edge ? "" : " two"}" data-only="${esc(k)}" data-of="${esc(name)}"><div><b>${esc(ordered ? String(k).replace(/^\d /, "") : k)}</b><span>${s.n.toLocaleString()} bet${s.n === 1 ? "" : "s"} · <span title="${usd0(s.in)}">${usdK(s.in)} in</span>${s.sn ? ` · <span class="nb">${record(s, l)}</span>` : ""}</span></div>` +
    (!edge ? "" : `<div><span>edge</span><em class="${s.en ? cls(s.exp / s.ein) : "dim"}" title="${s.en} of ${s.n} bets have a fair value kept">${s.en ? pctOr(s.exp / s.ein) : "—"}</em></div>`) +
    `<div><b class="${s.sn ? cls(s.pnl) : "dim"}">${s.sn ? sgn0(s.pnl) : "—"}</b><span>${s.sn ? roi(s) : "no result"}</span></div></button>`;
  return `<section class="th-cut${shut ? " shut" : ""}"><button type="button" class="th-ch" data-cut="${esc(name)}" aria-expanded="${!shut}"><span>By ${esc(name.toLowerCase())}</span><small>${g.size}</small><i>▾</i></button>` +
    (shut ? "" : rows.slice(0, lim).map(row).join("") + (rows.length > lim && !S.all[name] ? `<button type="button" class="th-rest" data-all="${esc(name)}">All ${Math.min(rows.length, 40)}</button>` : "")) + `</section>`;
}
function breakHtml(list) {
  const s = stats(list), sd = Math.sqrt(s.svar), z = sd > 0 ? (s.spnl - s.sexp) / sd : null;
  const tile = (k, v, n, c) => `<div class="th-tile"><span>${k}</span><b class="${c || ""}">${v}</b><small>${n}</small></div>`;
  let html = `<div class="th-tiles">` + tile("Bets", s.n.toLocaleString(), `${usd0(s.in)} in`) +
    tile("Result", s.sn ? sgn0(s.pnl) : "—", s.sn ? `${record(s, list)} · ${pctOr(s.pnl / s.sin)} on ${usd0(s.sin)}` : "no bet has a result yet", s.sn ? cls(s.pnl) : "dim") +
    (s.en ? tile("Edge when bet", pctOr(s.exp / s.ein), `${sgn0(s.exp)} expected` + (s.en < s.n ? `, on the ${s.en.toLocaleString()} with a fair value kept` : ""), cls(s.exp)) : "") +
    (s.ssn ? tile("Against expected", sgn0(s.spnl - s.sexp), `${s.ssn.toLocaleString()} settled with a fair value: expected ${sgn0(s.sexp)} ± ${usd0(sd)}` + (z !== null ? `, ${z >= 0 ? "+" : "−"}${Math.abs(z).toFixed(1)} sd` : ""), cls(s.spnl - s.sexp)) : "") + `</div>`;
  // What the numbers say, in a sentence, once there is something to say.
  const skipped = list.filter(b => ev0(b) === null && !off(b) && !b.outside).length, wrong = list.filter(off).length, say = [];
  if (s.ssn >= 10 && z !== null) say.push(`<b>The results</b> are ${Math.abs(z) < 1 ? "about what the fair values expected" : Math.abs(z) < 2 ? (z > 0 ? "a little better than expected, within luck" : "a little worse than expected, within luck") : z > 0 ? "well above what the fair values expected" : "well below what the fair values expected: more than luck usually gives"} (${z >= 0 ? "+" : "−"}${Math.abs(z).toFixed(1)} standard deviations over ${s.ssn.toLocaleString()} settled bets).`);
  const notes = [];
  if (skipped) notes.push(`${skipped.toLocaleString()} bet${skipped === 1 ? " has" : "s have"} no fair value kept (Kalshi's history, or a note saved without one): counted in the results and the dollars in, not in the edges.`);
  if (wrong) notes.push(`${wrong} bet${wrong === 1 ? "" : "s"} priced over twice the fair payout (the fair value was wrong, as on the scanner): counted in the results and the dollars in, not in the edges.`);
  const out = list.filter(b => b.outside && b.acct !== "wife" && b.stake > 0).length, hers = list.filter(b => b.acct === "wife" && b.stake > 0);
  if (hers.length) notes.push(`${hers.length} bet${hers.length === 1 ? " is" : "s are"} on ${esc(D.wife)}'s Kalshi account (${sgn(hers.reduce((a, b) => a + (Number(b.pnl) || 0), 0))}): counted in the results and the dollars in, from her account's history.`);
  if (out) notes.push(`${out} bet${out === 1 ? " is" : "s are"} outside the tool's own (singles, parlays across games, another league, a Kalshi combo bought again or held on both sides): counted in the results and the dollars in, not in the edges.`);
  html += say.length ? `<p class="th-say">${say.join(" ")}</p>` : "";
  html += s.n ? CUTS.map(([n, k, o]) => cutHtml(n, k, o, list)).join("") : `<div class="th-none">No bet matches.</div>`;
  return html + (notes.length ? `<div class="th-notes">${notes.map(n => `<p>${n}</p>`).join("")}</div>` : "");
}
function bodyHtml() {
  const list = shownList(), all = list.map(o => o.b), s = stats(all), on = S.only;
  return (S.day ? `<div class="th-pick"><div><b>${esc(dayText(S.day))}</b><span>${s.n} bet${s.n === 1 ? "" : "s"} · ${usd0(s.in)} in${s.sn ? " · " + record(s, all) : ""}</span></div><b class="${s.sn ? cls(s.pnl) : "dim"}">${s.sn ? sgn(s.pnl) : "no result"}</b><button type="button" data-clear="day" aria-label="Back to ${esc(range().name)}">✕</button></div>` : "") +
    `<div class="th-seg two"><button type="button" data-tab="bets" class="${S.tab === "bets" ? "on" : ""}" aria-pressed="${S.tab === "bets"}">Bets</button><button type="button" data-tab="cuts" class="${S.tab === "cuts" ? "on" : ""}" aria-pressed="${S.tab === "cuts"}">Breakdowns</button></div>` +
    (on ? `<button type="button" class="th-only" data-clear="only" aria-label="Back to the breakdowns">✕ ${esc(CUTS.find(x => x[0] === on.cut)[2] ? on.key.replace(/^\d /, "") : on.key)}<small>${esc(on.cut)}</small></button>` : "") + (S.tab === "bets" ? betsHtml(list) : breakHtml(all));
}

// ---- Drawing, and the taps ----
const PARTS = { perf: perfHtml, filt: filtHtml, cal: calHtml, body: bodyHtml };
function part(...names) {
  const y = window.scrollY;
  for (const n of names) {
    const box = q(`[data-part="${n}"]`), had = {};
    box.querySelectorAll("[data-keep]").forEach(x => { had[x.dataset.keep] = x.scrollLeft; });
    box.innerHTML = PARTS[n]();
    if (n === "perf") { chart(); const st = box.querySelector(".th-steps"), on = st && st.querySelector(".on"); if (st) { if (had.steps !== undefined) st.scrollLeft = had.steps; if (on && (on.offsetLeft < st.scrollLeft || on.offsetLeft + on.offsetWidth > st.scrollLeft + st.clientWidth)) st.scrollLeft = on.offsetLeft - (st.clientWidth - on.offsetWidth) / 2; } }
  }
  if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
}
const moved = () => { S.day = ""; S.only = null; S.n = STEP; const r = range(); if (r.to) { const t = shiftDay(r.to, -1); S.cal = (t > today() && r.from <= today() ? today() : t).slice(0, 7); } part("perf", "cal", "body"); };
function tap(e) {
  const t = e.target.closest("button"), d = t && t.dataset;
  if (!t) { const c = e.target.closest(".th-bet"); if (!c || e.target.closest(".th-more")) return; const k = c.dataset.k, o = ALL.find(x => String(x.b.id) === k); if (!o) return;
    if (OPENED.has(o.b.id)) OPENED.delete(o.b.id); else OPENED.add(o.b.id); c.outerHTML = betHtml(o); return; }
  if (d.mode) { if (d.mode === "custom" && !S.from) S.from = S.to = shiftDay(today(), -1); S.mode = d.mode; S.at = today(); moved(); }
  else if (d.at) { S.at = d.at; moved(); }
  else if (d.from) { S.from = d.from; S.to = d.to; moved(); }
  else if (d.shift) { S.from = S.to = shiftDay(range().from, +d.shift); moved(); }
  else if (d.cal) { const u = unit("month", (S.cal || today().slice(0, 7)) + "-01"); S.cal = (+d.cal < 0 ? shiftDay(u.from, -1) : u.to).slice(0, 7); part("cal"); }
  else if (d.day) { S.day = S.day === d.day ? "" : d.day; S.n = STEP; part("cal", "body"); if (S.day) q('[data-part="body"]').scrollIntoView({ block: "start", behavior: "smooth" }); }
  else if (d.clear === "day") { S.day = ""; S.n = STEP; part("cal", "body"); }
  else if (d.clear === "f") { S.book = S.lg = S.tag = S.acct = ""; S.only = null; S.n = STEP; filter(); part("filt", "perf", "cal", "body"); }
  else if (d.src) { S.tag = S.tag === d.src ? "" : d.src; S.only = null; S.n = STEP; filter(); part("filt", "perf", "cal", "body"); }
  else if (d.only !== undefined) { S.only = { cut: d.of, key: d.only, y: window.scrollY }; S.tab = "bets"; S.open = false; S.n = STEP; part("body"); q('[data-part="body"]').scrollIntoView({ block: "start" }); }
  else if (d.clear === "only") { const y = S.only.y; S.only = null; S.tab = "cuts"; part("body"); window.scrollTo(0, y); }
  else if (d.tab) { S.tab = d.tab; S.only = null; part("body"); }
  else if (d.open) { S.open = !S.open; S.n = STEP; part("body"); }
  else if (d.next) { S.n += STEP; part("body"); }
  else if (d.cut) { S.cuts[d.cut] = !S.cuts[d.cut]; part("body"); }
  else if (d.all) { S.all[d.all] = true; part("body"); }
  else if (d.id && OPT.grade) OPT.grade(d.id, d.res);
}
function change(e) {
  const f = e.target.dataset.f, v = e.target.dataset.date;
  if (f) { S[f] = e.target.value; S.only = null; S.n = STEP; filter(); part("filt", "perf", "cal", "body"); }
  else if (v && e.target.value) { const r = range(), one = shiftDay(r.from, 1) === r.to; S.from = r.from; S.to = shiftDay(r.to, -1); S[v] = e.target.value > lastDay() ? lastDay() : e.target.value; if (S.from > S.to) { if (v === "from") S.to = S.from; else S.from = S.to; } else if (one && v === "from") S.to = S.from; moved(); }
}
let TYPED = 0;
function typed(e) {
  if (!e.target.matches("[data-q]")) return;
  clearTimeout(TYPED); TYPED = setTimeout(() => { S.q = e.target.value.trim(); S.day = ""; S.only = null; S.n = STEP; filter(); part("perf", "cal", "body"); }, 120);
}
// One day's bets, every filter off, its month above them. Kept for the first draw where nothing is drawn yet.
let GO = false;
function pick(d) {
  Object.assign(S, { mode: "month", at: d, day: d, cal: d.slice(0, 7), book: "", lg: "", tag: "", acct: "", q: "", only: null, open: false, tab: "bets", n: STEP });
  GO = true; if (!D || !EL || !EL.isConnected || !q('[data-part="body"]')) return;
  q("[data-q]").value = ""; filter(); part("filt", "perf", "cal", "body"); there();
}
const there = () => { if (!GO) return; GO = false; q('[data-part="body"]').scrollIntoView({ block: "start" }); };
const redraw = () => { part("filt", "body"); };
function draw(el, data, opt) {
  D = data; OPT = opt || {};
  // (an open bet with no game day, a season's: a group of its own after the open ones, not the day it was bought)
  const none = dayStart(today()) - 1;
  ALL = D.bets.map(b => { if (!b.res && !(b.last > 0) && !(b.starts > 0)) return { b, t: none, d: "" }; const t = dayAt(b); return { b, t, d: ymd(t) }; }).sort((a, b) => b.t - a.t || b.b.at - a.b.at);
  if (EL !== el || !el.querySelector('[data-part="body"]')) {
    EL = el;
    el.innerHTML = `<div class="th"><div class="th-warn" data-part="warn"></div><input type="search" class="th-q" data-q="1" placeholder="Search a player, team or game" aria-label="Search a player, team or game" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" value="${esc(S.q)}"><div class="th-filt" data-part="filt"></div><div class="th-card" data-part="perf"></div><div class="th-card" data-part="cal"></div><div data-part="body"></div></div>`;
    if (!el._th) {
      el._th = true;
      // (a tag tapped: its three, then the pick kept: utils/bettag.js. Before the bet's own tap)
      betTag.on(el, (id, tag) => { const b = D.bets.find(x => x.id === id); if (b && OPT.tag) OPT.tag(b, tag, redraw); }, redraw);
      el.addEventListener("click", tap); el.addEventListener("change", change); el.addEventListener("input", typed); el.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("[data-q]")) e.target.blur(); });
      const on = e => { if (e.target.closest && e.target.closest("#th-chart")) reads(e); else readOff(); };
      el.addEventListener("pointermove", on); el.addEventListener("pointerdown", on); el.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") readOff(); });   // (a finger lifted: what it read stays until the next tap)
      if (window.ResizeObserver) new ResizeObserver(() => { const b = el.querySelector("#th-chart"); if (b && b.clientWidth && Math.round(b.clientWidth) !== W) chart(); }).observe(el);
    }
  }
  q('[data-part="warn"]').innerHTML = D.kept === false ? "The server is not keeping its files on a volume: this list is lost at the next redeploy." : "";
  const f = filtHtml();   // (takes off a filter the new answer no longer has)
  filter(); q('[data-part="filt"]').innerHTML = f; part("perf", "cal", "body"); there();
}
return { draw, pick };
})();
if (typeof window !== "undefined") window.TrackHistory = TrackHistory;
