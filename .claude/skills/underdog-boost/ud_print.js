// The best Underdog slip for a boost, printed (udslip.js does the maths; underdog.py writes the picks).
//   node ud_print.js picks.json --boost profit --pct 50 [--min 2 --max 6] [--type standard|flex|both] [--sport nba]
//   --boost: none, profit (--pct 50), fixed ("pays 50x": --x 50 --picks 5), nosweat, free (a bonus entry)
//   --bet 25       the entry, for the EV in dollars        --credit 70   cents a dollar of bonus credit is worth
//   --long         picks our fair has under 25% too        --leave "Full Name, Full Name"   players left out
"use strict";
const fs = require("fs"), U = require("./udslip.js");
const die = m => { console.error(m); process.exit(1); };
const file = process.argv[2], o = {};
if (!file || file.startsWith("--")) die("Which file of picks? (underdog.py --out)");
const NAMES = ["boost", "pct", "x", "picks", "bet", "credit", "min", "max", "type", "sport", "leave", "long"];
for (let i = 3; i < process.argv.length; i++) {
  const k = process.argv[i].replace(/^--/, "");
  if (!process.argv[i].startsWith("--") || !NAMES.includes(k)) die(`Not known: ${process.argv[i]}`);
  o[k] = k === "long" ? true : process.argv[++i];
}
const num = (k, d) => { if (o[k] === undefined) return d; const v = Number(o[k]); return Number.isFinite(v) ? v : die(`--${k} is not a number`); };
const kind = o.boost || "none", b = { kind, pct: num("pct", 0), x: num("x", 0) }, fixed = kind === "fixed", n = num("picks", 0);
if (!["none", "profit", "fixed", "nosweat", "free"].includes(kind)) die("--boost is none, profit, fixed, nosweat or free");
if (kind === "profit" && !(b.pct > 0)) die("Give the boost's percent: --pct 50");
if (fixed && !U.STANDARD[n]) die("Give the boost's number of picks, 2 to 8: --picks 5");
if (fixed && !(b.x > U.STANDARD[n])) die(`Give what it pays, more than the usual ${U.STANDARD[n]}x for ${n} picks: --x`);
if (o.type && !["standard", "flex", "both"].includes(o.type)) die("--type is standard, flex or both");

const WORD = { pts: "PTS", reb: "REB", ast: "AST", tpm: "3PM", pra: "PRA", pr: "PTS+REB", pa: "PTS+AST", ra: "REB+AST", stl: "STL", blk: "BLK", stk: "STL+BLK", dd: "Double-double",
  yds: "REC YDS", rec: "REC", long: "LONG REC", td: "Anytime TD", ryds: "RUSH YDS", car: "RUSH ATT", rry: "RUSH+REC YDS", pyds: "PASS YDS", ptd: "PASS TD", cmp: "CMP", att: "PASS ATT", int: "INT",
  g: "Goals", sog: "SOG" };
const odds = p => { const a = p >= 0.5 ? -Math.round(100 * p / (1 - p)) : Math.round(100 * (1 - p) / p); return (a > 0 ? "+" : "") + a; };
const fromOdds = a => { const v = Number(String(a).replace("−", "-")); return v > 0 ? 100 / (v + 100) : v < 0 ? -v / (100 - v) : null; };
const when = ms => new Date(ms).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) + " CT";
const signed = (v, d) => (v < 0 ? "-" : "+") + Math.abs(v).toFixed(d);

const S = JSON.parse(fs.readFileSync(file, "utf8")), now = Date.now();
const out = new Set(String(o.leave || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean));
const legs = S.legs.filter(L => L.starts > now && !out.has(L.player.toLowerCase()) && (!o.sport || L.sport === o.sport));
const credit = Math.min(1, Math.max(0, num("credit", 100 * U.CREDIT) / 100)), bet = num("bet", 0);
const got = U.best(legs, { boost: b, credit, min: fixed ? n : num("min", 2), max: fixed ? n : num("max", 6), type: fixed ? "standard" : o.type || "standard", long: o.long });
console.log(`${legs.length} picks with a fair on ${new Set(legs.map(L => L.gid)).size} games, read ${Math.round((now / 1000 - S.at) / 60)} min ago`);
for (const e of S.errors || []) console.log("Not all read: " + e);
if (!got.length) console.log("Not enough games with a priced pick for that.");
for (const s of got) {
  const base = s.cash + (kind === "free" ? 1 : 0);
  console.log(`\n${s.n} picks${s.flex ? ", flex" : ""}: EV ${signed(100 * s.ev, 1)}%${bet > 0 ? ` (${s.ev < 0 ? "-" : ""}$${Math.abs(s.ev * bet).toFixed(2)} on $${bet})` : ""}, hits ${(100 * s.hit).toFixed(1)}%` +
    `${s.flex ? `, pays something ${(100 * s.any).toFixed(1)}%` : ""}, pays ${s.pays.toFixed(2)}x, Underdog should show ${base.toFixed(2)}x before the boost`);
  console.log("| Player | Pick | Game | Starts | Our fair | Underdog's price | Pick multiplier |\n| --- | --- | --- | --- | --- | --- | --- |");
  for (const L of s.legs) {
    const ud = fromOdds(L.ud), far = ud && Math.abs(L.p - ud) >= 0.08;
    console.log(`| ${L.player} | ${L.side === "over" ? "Higher" : "Lower"} ${L.line} ${WORD[L.stat] || L.stat} | ${L.game} | ${when(L.starts)} | ${(100 * L.p).toFixed(1)}% (${odds(L.p)})${L.src === "app" ? "" : ", not the app's"} | ${L.ud || "none"}${far ? " (far off ours: check it)" : ""} | ${L.m}x |`);
  }
}
