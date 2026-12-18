// The play rating (public/utils/grade.js; Max, 12-18: "Can we come up with a play rating? A+, B-, etc"). The two slips of
// his screenshots, each notch by itself, and that the grade never reads the price's age. No network. Last line PASS.
const { playGrade, gradeBadge, gradeBox, growthBp } = require("../public/utils/grade.js");
let bad = 0;
const t = (ok, what, got) => { if (!ok) bad++; console.log((ok ? "ok   " : "FAIL ") + what + (got !== undefined ? ": " + got : "")); };
const NOW = 1e12, H = 3.6e6;
const leg = (p, fvb, x) => Object.assign({ p, fvb, side: "over" }, x);
const of = (c, p, x) => playGrade(c, { p, x, now: NOW });
const part = (g, k) => g.parts.filter(q => q.k === k).reduce((a, q) => a + q.d, 0);

// 1. growth is the base: more EV at the same price is never a lower grade; under fair is an F
const plain = { legs: [leg(0.5, ["novig", "kalshi"]), leg(0.5, ["novig", "kalshi"])], starts: NOW + 2 * H, forced: true };
let last = 0, mono = true;
for (const ev of [0.01, 0.03, 0.05, 0.08, 0.12, 0.2, 0.3]) { const g = of(plain, 0.25, 4 * (1 + ev)); if (g.i < last) mono = false; last = g.i; }
t(mono && last === 10, "more EV never grades lower, and +30% at 5.2x is an A+", last);
t(of(plain, 0.25, 3.9).g === "F", "under fair: F");
t(of(plain, 0, 3) === null && of(plain, 0.3, 0) === null, "no fair or no price: no grade");
t(Math.abs(growthBp(1 / 3.29, 3.58) - 6.6) < 0.4, "growth of +8.8% at 3.58x is about 6.6", growthBp(1 / 3.29, 3.58).toFixed(2));

// 2. Max's two slips. Timberwolves ML + o223.5: +8.8% at 3.58x, r +0.07, two books a leg, a day out.
const min = { legs: [leg(0.5455, ["novig", "kalshi"]), leg(0.537, ["novig", "kalshi"])], r: 0.07, starts: NOW + 24.7 * H };
const gm = of(min, 1 / 3.29, 3.58);
t(part(gm, "start") === -1, "a game a day out: one notch down", gm.g);
t(part(gm, "r") === 0, "r +0.07: the EV does not lean on it");
// Murray 20+ PTS + 4+ 3PM: +5.9% at 3.66x, r +0.74, three books a leg, tonight.
const mur = { legs: [leg(0.669, ["novig", "kalshi", "polymarket"]), leg(0.302, ["novig", "kalshi", "polymarket"])], r: 0.74, starts: NOW + 1.7 * H };
const gu = of(mur, 1 / 3.45, 3.66);
t(part(gu, "r") === 0, "r +0.74: a strong r, no notch (Max: \"take the ding off for strong r\")", part(gu, "r"));
t(part(of(Object.assign({}, mur, { r: 0.5 }), 1 / 3.45, 3.66), "r") < 0, "the same slip at r +0.5: still a notch");
// McCain 15+ PTS + 3+ 3PM, +4.3% at 3.12x, r +0.81 (Max, 12-18: "that's about as strong of correlation you can get. Idk
// if it should be dinged", then "take the ding off for strong r"): two notches before, none now. The same slip at a weak r's
// cut (no r on the row) is still two.
const mcc = { legs: [leg(1 / 2.15, ["novig", "kalshi", "polymarket"]), leg(1 / 2.47, ["novig", "kalshi", "polymarket"])], starts: NOW + H };
t(part(of(Object.assign({ r: 0.81 }, mcc), 1 / 2.99, 3.12), "r") === 0, "r +0.81 on a thin edge: no notch", part(of(Object.assign({ r: 0.81 }, mcc), 1 / 2.99, 3.12), "r"));
t(part(of(mcc, 1 / 2.99, 3.12), "r") === -2, "the same slip with no r on the row: the whole cut");
t(part(of(Object.assign({ r: 0.2 }, mcc), 1 / 2.99, 3.12), "r") === -2, "a weak r: the whole cut");
t(part(gu, "fair") === 0.5 && part(gu, "start") === 0, "three books a leg: up; tonight: no notch");
t(gm.i >= gu.i, "the Timberwolves slip grades no lower than the Murray slip (level since the strong r lost its notch)", gm.g + " over " + gu.g);

// 3. each notch by itself, against the plain slip
const base = of(plain, 0.25, 4.4);
const w = (x, k, d, what) => { const g = of(Object.assign({}, plain, x), 0.25, 4.4); t(part(g, k) === d, what, g.g + " (plain " + base.g + ")"); };
w({ legs: [leg(0.5, ["novig"]), leg(0.5, ["novig", "kalshi"])] }, "fair", -1, "a leg off one book alone: -1");
w({ model: true }, "fair", -1, "a leg moved off another line: -1");
w({ rough: true }, "fair", -0.5, "a wide book: -0.5");
w({ starts: NOW + 40 * H }, "start", -1.5, "40 hours out: -1.5");
w({ starts: NOW + 8 * H }, "start", -0.5, "8 hours out: -0.5");
w({ tr: { j: 0.27, m: 60 } }, "trend", -1, "fair moving against the bet: -1");
w({ tr: { j: 0.23, m: 60 } }, "trend", 0.5, "fair moving with the bet: +0.5");
t(of(Object.assign({ makers: 1 }, plain), 0.25, 4.4).g === base.g, "one maker moves nothing (Max: \"I don't care about makers thing\")");
const lq = (a, b) => [leg(0.5, ["novig", "kalshi"], { liq: a }), leg(0.5, ["novig", "kalshi"], b == null ? {} : { liq: b })];
w({ legs: lq(6400, 3100) }, "liq", 0.5, "$3,100 behind the thinnest leg: +0.5");
w({ legs: lq(2400, 1700) }, "liq", 0, "$1,700: no notch");
w({ legs: lq(2400, 300) }, "liq", -0.5, "$300: -0.5");
w({ legs: lq(90, 2400) }, "liq", -1, "$90: -1");
w({ legs: lq(90) }, "liq", -1, "one leg's dollars known: that leg's");
t(!of(plain, 0.25, 4.4).parts.some(q => q.k === "liq"), "no dollars on the row: no liquidity line");
const bk = (a, b) => [leg(0.5, ["novig", "kalshi"], { sharp: { fv: { fd: [a, 1 - a], pin: [a, 1 - a] } } }), leg(0.5, ["novig", "kalshi"], b == null ? {} : { sharp: { fv: { fd: [b, 1 - b] } } })];
w({ legs: bk(0.505, 0.49) }, "books", 0.5, "the other books match on every leg: +0.5");
w({ legs: bk(0.505) }, "books", 0, "they match on the one leg they post: no notch");
w({ legs: bk(0.46, 0.5) }, "books", -1, "the books have a leg 4 points less likely: -1");
w({ legs: bk(0.42, 0.5) }, "books", -1.5, "8 points less likely: -1.5");
const und = [leg(0.5, ["novig", "kalshi"], { side: "under", sharp: { fv: { fd: [0.54, 0.46] } } }), leg(0.5, ["novig", "kalshi"])];
w({ legs: und }, "books", -1, "an Under leg is read off the books' Under");
w({ legs: [leg(0.5, ["novig", "kalshi"], { sharp: true }), leg(0.5, ["novig", "kalshi"], { obk: { fv: { fd: [0.5, 0.5] } } })] }, "books", 0, "soccer: the note is L.obk, L.sharp true is no note");
// many games behind the r: less of the lift is cut
const lean = { legs: [leg(0.6, ["novig", "kalshi"]), leg(0.3, ["novig", "kalshi"])], starts: NOW + H };
t(part(of(Object.assign({ games: 2000 }, lean), 0.25, 4.4), "r") > part(of(lean, 0.25, 4.4), "r"), "an r off 2,000 games is trusted more than one with no count");

// the Sort control's Grade (Max, 12-18: "can we add a way to sort by grade??"): the score the letter is cut from
{ const a = of(plain, 0.25, 4.4), b = of(plain, 0.25, 4.6), f = of(plain, 0.25, 3.9);
  t(Math.floor(a.s) === a.i && b.s > a.s && f.s < 1, "s: the letter is its whole part, more EV scores more, an F under every play", [a.s.toFixed(2), b.s.toFixed(2), f.s].join(" ")); }
// 4. the price's age is not in it (Max: "I don't want price age")
t(of(Object.assign({ at: 1 }, plain), 0.25, 4.4).g === of(Object.assign({ at: NOW / 1000 }, plain), 0.25, 4.4).g, "the price's age moves nothing");
// 5. the row is not changed, and the html is escaped
const fro = JSON.stringify(mur); of(mur, 1 / 3.45, 3.66); t(JSON.stringify(mur) === fro, "the row is left as it was");
t(/class="grd g[abcd]"/.test(gradeBadge(gm)) && gradeBadge(null) === "" && /<details class="grdbox"/.test(gradeBox(gm)) && gradeBox(null) === "", "the pill and the open slip's line", gradeBadge(gm).replace(/ title="[^"]*"/, ""));
console.log("Timberwolves: " + gm.g + " | " + gm.parts.map(q => q.why + (q.d ? " (" + q.d + ")" : "")).join(" | "));
console.log("Murray: " + gu.g + " | " + gu.parts.map(q => q.why + (q.d ? " (" + q.d + ")" : "")).join(" | "));
console.log(bad ? "FAIL (" + bad + ")" : "ALL PLAY GRADE CHECKS PASS");
