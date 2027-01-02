// One wording for a bet on both tabs of My bets, whatever wrote it (the boards' "o50.5", "UGA TT o33.5", "20+ PTS"; Kalshi's "Derrick White: 6+"; Pikkit's
// "Over 50.5 · Total"). Used by utils/track_today.js and utils/track_history.js. Words in, words out: nothing here is matched, priced or graded by.
//   betSay.leg({ text, who, stat, line, side, id })   "Over 19.5 · Derrick White Points", "UGA team total Over 33.5", "Over 50.5", "1H Over 115.5", "Chiefs ML"
//       id: a Kalshi market's own, where the text leaves out the stat or the number
//   betSay.num({ v, stat, text }, over)   the number a leg ended on: "28"; a spread's or a winner's: "won by 16" (over), "up 16". "" with none
//   betSay.mark(L, hit, over)   "✓ 28 · In", "✗ won by 3 · Out"
//   betSay.need(L, lg)      what a leg being played needs: "needs 6 more", "5 to spare", "covering by 3.5", "needs 4 more points", "up 4". "" where there is nothing to say
//   betSay.title(title, legs, game)   the game, where the title only says "Same-game parlay" or the bet's one leg again
//   betSay.pair(id, lg)     the game in a Kalshi market's id: "KC @ LAC", or ""
window.betSay = (function () {
  const NAME = { pts: "Points", reb: "Rebounds", ast: "Assists", tpm: "Threes", pra: "PRA", pr: "Pts + Reb", pa: "Pts + Ast", ra: "Reb + Ast", stl: "Steals", blk: "Blocks", stk: "Steals + Blocks", att: "Pass Attempts",
    cmp: "Completions", pyds: "Pass Yards", ptd: "Pass TDs", car: "Carries", ryds: "Rush Yards", rec: "Receptions", yds: "Rec Yards", long: "Longest Reception", rry: "Rush + Rec Yards", td: "TDs", g: "Goals", sog: "Shots on Goal", sv: "Saves", int: "Interceptions" };
  const SAID = { pts: "points|point", reb: "rebounds|rebound", ast: "assists|assist", tpm: "threes|3pm|3s", pra: "pts+reb+ast", pr: "pts+reb", pa: "pts+ast", ra: "reb+ast", stl: "steals|steal", blk: "blocks|block", stk: "steals+blocks|stl+blk", att: "pass attempts|pass att|attempts", cmp: "completions",
    pyds: "passing yards|pass yards|pass yds", ptd: "passing tds|passing td|pass tds|pass td", car: "carries", ryds: "rushing yards|rush yards|rush yds", rec: "receptions", yds: "receiving yards|rec yards|rec yds", long: "longest reception|longest rec|long rec", rry: "rush+rec yards|rush+rec yds|rush+rec",
    td: "touchdowns|touchdown|tds", g: "goals|goal", sog: "shots on goal", sv: "saves", int: "interceptions" };
  const KEY = {}; for (const k in NAME) for (const w of [k].concat((SAID[k] || "").split("|"))) if (w) KEY[w] = k;
  const keyOf = s => KEY[String(s || "").toLowerCase().replace(/\s*\+\s*/g, "+")] || "";
  const ALT = Object.keys(KEY).sort((a, b) => b.length - a.length).map(w => w.replace(/\+/g, "\\s*\\+\\s*")).join("|"), N = "(\\d+(?:\\.\\d+)?)";
  const OU = new RegExp(`^(?:(.+?) )?(over|under|o|u) ?${N} (${ALT})$`, "i"), MILE = new RegExp(`^(?:(.+?) )?(\\d+)\\+ (${ALT})$`, "i");
  const TT = new RegExp(`^(.+?) (?:TT|team total) (over|under|o|u) ?${N}$`, "i"), TOT = new RegExp(`^(?:total )?(over|under|o|u) ?${N}$`, "i");
  const KX = { KXNBAPTS: "pts", KXNBAREB: "reb", KXNBAAST: "ast", KXNBA3PT: "tpm", KXNBAPRA: "pra", KXNBAPR: "pr", KXNBAPA: "pa", KXNBARA: "ra", KXNBASTL: "stl", KXNBABLK: "blk", KXNBASTOCK: "stk", KXNFLREC: "rec", KXNFLRECYDS: "yds", KXNFLTD: "td", KXNFLPASSATT: "att", KXNFLPASSCOMP: "cmp",
    KXNFLPASSYDS: "pyds", KXNFLPASSTDS: "ptd", KXNFLRSHATT: "car", KXNFLRSHYDS: "ryds", KXNFLRRYDS: "rry", KXNFLPASSINT: "int", KXNFLLONGREC: "long", KXNHLGOAL: "g", KXNHLAST: "ast", KXNHLPTS: "pts" };
  const PER = [["1H", /\b1st half\b|\bfirst half\b|\b1H\b/i], ["2H", /\b2nd half\b|\bsecond half\b|\b2H\b/i], ["1Q", /\b1st quarter\b|\b1Q\b/i], ["2Q", /\b2nd quarter\b|\b2Q\b/i], ["3Q", /\b3rd quarter\b|\b3Q\b/i], ["4Q", /\b4th quarter\b|\b4Q\b/i], ["1P", /\b1st period\b|\b1P\b/i]];
  const isNum = v => typeof v === "number" && Number.isFinite(v), cap = t => t.charAt(0).toUpperCase() + t.slice(1), low = s => /^u/i.test(s || "");
  const prop = (under, n, who, k) => `${under ? "Under" : "Over"} ${n}` + (who ? ` · ${who} ${NAME[k]}` : ` ${NAME[k]}`);
  // (code: the team's code as its game's line has it, "OU" for Kalshi's OKLA)
  const leg = L => market(legOf(L), L.code).replace(/ -(?=\d)/g, " −");   // (the minus sign the prices have)
  // Each leg says its market, as Pikkit's do (Max, 1-2: "Pikkit looks better"): "ISU +13.5 · Spread", "Over 20.5 · Total", "OU · Moneyline", "Over 13.5 · OU team total"
  function market(s, code) {
    const m = /^(No · )?((?:[12]H|[1-4]Q|1P) )?(.+)$/.exec(s), no = (m && m[1]) || "", per = (m && m[2]) || "", t = m ? m[3] : s; let x;
    if (/^(Over|Under) [\d.]+$/.test(t)) return `${no}${t} · ${per}Total`;
    if ((x = /^(.+) ([+-]\d+(?:\.\d+)?)$/.exec(t))) return `${no}${code || x[1]} ${x[2]} · ${per}Spread`;
    if ((x = /^(.+) ML$/.exec(t))) return `${no}${code || x[1]} · ${per}Moneyline`;
    if ((x = /^(.+) team total ((?:Over|Under) [\d.]+)$/i.exec(t))) return `${no}${x[2]} · ${per}${code || x[1]} team total`;
    return s;
  }
  function legOf(L) {
    const id = /^KX/.test(L.id || "") ? L.id : /^KX[A-Z0-9]+-/.test(L.text || "") ? L.text : "", who = String(L.who || "").trim();
    let t = String(L.text || "").replace(/\s+/g, " ").trim(), k = keyOf(L.stat), no = false, per = "", m;
    if (k && who && isNum(L.line)) return prop(L.side === "under", L.line, who, k);
    if (t === id) t = "";
    if (!k && id) k = KX[id.split("-")[0]] || "";
    if ((m = /^(yes|no) (?:· )?(.+)$/i.exec(t))) { no = /^no$/i.test(m[1]); if (!no || !/^(double|touchdown)/i.test(m[2])) t = m[2]; else no = false; }
    for (const [p, re] of PER) if (re.test(t)) { per = p + " "; t = t.replace(re, " ").replace(/\s+/g, " ").trim(); break; }
    // Pikkit's own order: "Over 16.5 · Team Total - IOWA", "TEX -6.5 · Spread", "UGA · Moneyline"
    if ((m = /^((?:over|under) [\d.]+) · team total - (.+)$/i.exec(t)) || (m = /^((?:over|under) [\d.]+) · (.+?) team total$/i.exec(t))) t = `${m[2]} team total ${m[1]}`;
    t = t.replace(/ · (?:spread|total|puck line|run line|handicap)$/i, "").replace(/(?: ·)? moneyline\b/i, " ML").replace(/\banytime touchdown\b|^TD$/i, "1+ TD");
    // (Kalshi's own words for a spread: "Boston wins by over 3.5 Points")
    if ((m = /^(.+?) wins (?:the )?(?:game )?by (?:over|more than) ([\d.]+)(?: (?:points?|goals?))?$/i.exec(t))) t = `${m[1]} -${m[2]}`;
    const say = (name, n, under, w) => per + prop(under !== no, n, who || name || "", keyOf(w));
    if ((m = OU.exec(t))) return say(m[1], low(m[2]) && m[3] % 1 === 0 ? m[3] - 0.5 : Number(m[3]), low(m[2]), m[4]);   // ("under 6 assists", Kalshi's: 5 or fewer)
    if ((m = MILE.exec(t))) return say(m[1], m[2] - 0.5, false, m[3]);
    if ((m = /^(.+?):? (\d+)\+$/.exec(t))) return k ? say(m[1], m[2] - 0.5, false, k) : (no ? "No · " : "") + `${m[1]} ${m[2]}+`;
    if (/double-double/i.test(t)) { const name = who || t.replace(/\b(no )?double-double\b/i, "").trim(), not = no !== /\bno double/i.test(t); return (not ? "No double-double" : "Double-double") + (name ? " · " + name : ""); }
    if ((m = TT.exec(t))) return `${per}${m[1]} team total ${low(m[2]) !== no ? "Under" : "Over"} ${m[3]}`;
    if ((m = /^[^·]+\/[^·]+ (over|under|o|u) ?([\d.]+)$/i.exec(t))) t = m[1] + " " + m[2];   // ("Oklahoma/Wisconsin u59.5": its game's line says who)
    if ((m = TOT.exec(t))) return `${per}${low(m[1]) !== no ? "Under" : "Over"} ${m[2]}`;
    // (a total whose number is in its market's id alone)
    if (/^(over|under)$/i.test(t) && (m = /TOTAL-.*-[A-Z]*(\d+)$/.exec(id))) return `${per}${low(t) !== no ? "Under" : "Over"} ${m[1] - 0.5}`;
    // (a college team by its code, as the live legs have it: "Oklahoma -11.5" is "OKLA -11.5")
    if ((m = /^KX(?:NCAA|CFB|CBB)[A-Z]*SPREAD-.*-([A-Z]+)\d+$/.exec(id)) && / -\d+\.5$/.test(t) && !no) t = m[1] + t.slice(t.lastIndexOf(" "));
    return (no ? "No · " : "") + per + (t ? cap(t) : "A leg");
  }
  const isCover = L => /cover|spread|^[mp]15$/i.test(L.stat || ""), isWin = L => /(^|\d)(ml|win)$|moneyline|winner/i.test(L.stat || ""), margin = L => isCover(L) || isWin(L) || (!L.stat && /( ML| [+−-]\d+(\.\d+)?| · (\w\w )?(Moneyline|Spread))$/.test(L.text || ""));
  function num(L, over) {
    if (!L || !isNum(L.v)) return "";
    if (!margin(L)) return String(L.v);
    return L.v === 0 ? "tied" : (L.v > 0 ? (over ? "won by " : "up ") : over ? "lost by " : "down ") + Math.abs(L.v);
  }
  const mark = (L, hit, over) => { const n = num(L, over); return (hit ? "✓ " : "✗ ") + (n ? n + " · " : "") + (hit ? "In" : "Out"); };
  function need(L, lg) {
    if (!L || !isNum(L.v) || /btts|draw|dd$/.test(L.stat || "")) return "";
    if (isWin(L)) return num(L, false);
    if (!isNum(L.line)) return "";
    if (/^long$|longest/i.test(L.stat || "")) return L.side === "under" || L.v > L.line ? "" : `needs one of ${Math.floor(L.line) + 1}+`;   // (one catch, not yards added up)
    if (isCover(L)) { const d = Math.round((L.v + L.line) * 10) / 10, n = Math.floor(-d) + 1, w = /nhl|soccer/.test(lg || "") ? "goal" : "point"; return d > 0 ? "covering by " + d : `needs ${n} more ${w}${n === 1 ? "" : "s"}`; }
    if (L.side === "under") { const n = Math.ceil(L.line - L.v) - 1; return n > 0 ? n + " to spare" : n === 0 ? "none to spare" : ""; }
    return L.v > L.line ? "" : `needs ${Math.floor(L.line - L.v) + 1} more`;
  }
  function title(t, legs, game) {
    t = String(t || "");
    if (!game || / @ | v /.test(t)) return t || game || "";
    return !t || /^same-game parlay$/i.test(t) || ((legs || []).length === 1 && margin(Object.assign({}, legs[0], { text: t })) && !legs[0].who) || (legs || []).length === 1 && /^(over|under|o\d|u\d)/i.test(t) ? game : t;
  }
  function pair(id, lg) {
    const p = String(id || "").split("-"), g = (/^\d\d[A-Z]{3}\d\d(?:\d{4})?([A-Z]{4,8})$/.exec(p[1] || "") || [])[1], c = (/^([A-Z]{2,5})\d*$/.exec(p[2] || "") || [])[1];
    if (!g) return "";
    if (c && p.length === 3 && g !== c && g.length - c.length > 1) { if (g.startsWith(c)) return `${c} @ ${g.slice(c.length)}`; if (g.endsWith(c)) return `${g.slice(0, -c.length)} @ ${c}`; }
    const known = s => /^(cfb|cbb)$/.test(lg) ? collegeLogo(s) : teamLogo(lg, s), got = [];   // (the two codes run together: cut where both halves are teams, and only one cut is)
    for (let i = 2; i <= g.length - 2; i++) if (known(g.slice(0, i)) && known(g.slice(i))) got.push(`${g.slice(0, i)} @ ${g.slice(i)}`);
    return got.length === 1 ? got[0] : "";
  }
  // ---- logos: a side's by its code, a game's line, and a bet's own picture, up to three of its teams' logos as Pikkit has it
  const ALIAS = { WISC: "WIS", OKLA: "OU", "TA&M": "TAMU", MIA: "MIAMI" };   // (codes of Pikkit's and Kalshi's that the logo table has another way)
  const side = (lg, c) => (/^(cbb|cfb)$/.test(lg || "") ? collegeLogo(c) || collegeLogo(ALIAS[c]) : lg === "soccer" ? soccerLogo(c) : teamLogo(lg, c)) || "";
  const two = g => { const p = String(g || "").split(/ @ | v /).map(x => x.trim()); return p.length === 2 && p[0] && p[1] ? p : null; };
  // (o: a side's name where its code finds no logo, soccer's, and the score)
  const logo = (lg, c, name) => side(lg, c) || (name ? side(lg, name) : "");
  const played = (lg, o, at) => `${esc(o.a)} ${logo(lg, o.a, o.an)} ${o.as === undefined || o.as === null || o.as === "" ? "@" : `${esc(o.as)} – ${esc(o.hs)}`} ${logo(lg, o.h, o.hn)} ${esc(o.h)}${at ? " · " + esc(at) : ""}`;
  const line = (lg, game, at) => { const p = two(game); return !p ? "" : `${esc(p[0])} ${side(lg, p[0])} @ ${side(lg, p[1])} ${esc(p[1])}${at ? " · " + esc(at) : ""}`; };
  // the team a leg is on: "ISU +13.5" of ARIZ @ ISU is ISU; a total's is neither
  const onTeam = (text, game) => { const p = two(game), w = String(text || "").split(/[ ·]+/); return p ? p.find(c => w.includes(c)) || p.find(c => w.some(x => ALIAS[x] === c)) || "" : ""; };
  // the league in a Kalshi market's id
  const lgOf = id => { const m = /^KX(NBA|WNBA|NFL|NHL|NCAAF|NCAAMB)/.exec(id || ""); return m ? { NCAAF: "cfb", NCAAMB: "cbb" }[m[1]] || m[1].toLowerCase() : ""; };
  // logos: [the legs' own teams' first, then every side's]; "" with none
  const cluster = L => { const u = [...new Set(L.filter(Boolean))].slice(0, 3); return u.length ? `<span class="lgs n${u.length}">${u.join("")}</span>` : ""; };
  return { side, logo, played, line, onTeam, lgOf, cluster, two, leg, num, mark, need, title, pair, isCover, isWin };
})();
