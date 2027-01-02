// The parlay tracker (Max, 12-31: "How can we find popular parlays or big $ parlays?"): which Kalshi combos people are
// buying, by number of buys and by dollars, and how every one that got big ended, the losers too.
//
// It runs by itself on Railway (project "Kalshi parlay tracker", one Bun function, a volume at /data), not in
// server.js: it reads every trade on Kalshi, about 200 pages each 15 minutes on a quiet morning, and Kalshi counts reads by
// address, so from the app's own address it would take from the live feeds and the scans. server.js reads its answer
// (GET /data) for the Parlays tab. It has no key, reads public pages only and can place nothing.
//
// To change it: edit this file, run `node scripts/parlay_check.js`, then send the whole file to the function.
import { Database } from "bun:sqlite";

const num = (k: string, d: number) => { const v = Number(process.env[k] || d); if (!Number.isFinite(v)) throw new Error(k + " must be a number"); return v; };
const API = process.env.KALSHI_API || "https://api.elections.kalshi.com/trade-api/v2";
const POLL_S = num("POLL_SECONDS", 45), PAUSE_MS = num("PAUSE_MS", 220);
const BACKFILL_MIN = num("BACKFILL_MINUTES", 180);     // read on the first start
const CATCHUP_MIN = num("MAX_CATCHUP_MINUTES", 360);   // after a stop, how far back it goes; the rest is said as a gap
// An alert: any one of these, buys at under ALERT_MAX_PRICE only (over it the parlay is nearly won already).
// Set 12-31 off one quiet morning: in 15 minutes 2 combos had 500 buys, 1 had $10,000 bought, 1 a single $10,000 buy.
const ALERT_BUYS_1H = num("ALERT_BUYS_1H", 1500), ALERT_USD_1H = num("ALERT_USD_1H", 25000), ALERT_ONE_BUY = num("ALERT_ONE_BUY", 15000);
const ALERT_MAX_PRICE = num("ALERT_MAX_PRICE", 0.95), STEP = 3;   // the same combo again only at 3x its last alert
// Kept in the win/loss log from here up, before its result is known.
const LOG_BUYS = num("LOG_BUYS", 100), LOG_USD = num("LOG_USD", 2500);
const BUCKET = 600;

const db = new Database(process.env.DB_PATH || "/data/parlays.db");
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS state(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS combos(id INTEGER PRIMARY KEY, ticker TEXT UNIQUE, first_ts INTEGER, last_ts INTEGER, n INTEGER, k REAL, usd REAL, big REAL, price REAL,
  logged_ts INTEGER, title TEXT, legs INTEGER, misses INTEGER, status TEXT, checked_ts INTEGER DEFAULT 0, settle REAL, settled_ts INTEGER);
CREATE INDEX IF NOT EXISTS combos_log ON combos(logged_ts, settle, last_ts);
CREATE INDEX IF NOT EXISTS combos_last ON combos(last_ts);
CREATE TABLE IF NOT EXISTS buckets(id INTEGER, b INTEGER, n INTEGER, k REAL, usd REAL, big REAL, an INTEGER, ausd REAL, abig REAL, PRIMARY KEY(id, b)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS alerts(id INTEGER, kind TEXT, level INTEGER, ts INTEGER, value REAL, PRIMARY KEY(id, kind, level));
CREATE TABLE IF NOT EXISTS gaps(a INTEGER, b INTEGER);
CREATE TABLE IF NOT EXISTS games(g TEXT PRIMARY KEY, teams TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS starts(g TEXT PRIMARY KEY, start INTEGER, ts INTEGER);`);
// tk: the legs' own markets, "-" before a No: "KXNBA3PT-...-1,-KXNBAGAME-...-LAL". Kalshi's title of a leg leaves out its stat and its league.
if (!db.query("SELECT 1 FROM pragma_table_info('combos') WHERE name='tk'").get()) db.exec("ALTER TABLE combos ADD COLUMN tk TEXT");
const now = () => Math.floor(Date.now() / 1000);
const all = (q: string, ...a: any[]) => db.query(q).all(...a) as any[];
const one = (q: string, ...a: any[]) => db.query(q).get(...a) as any;
const run = (q: string, ...a: any[]) => db.query(q).run(...a);
const getState = (k: string) => one("SELECT v FROM state WHERE k=?", k)?.v as string | undefined;
const setState = (k: string, v: string | number) => run("INSERT INTO state VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", k, String(v));

async function api(path: string, params: Record<string, string | number>): Promise<any> {
  const url = `${API}${path}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`;
  let why = "";
  for (let i = 0; i < 7; i++) {
    let wait = Math.min(30, 2 ** i), r: Response | null = null;
    try { r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (r.ok) { const j = await r.json(); await Bun.sleep(PAUSE_MS); return j; } }
    catch (e: any) { why = String(e.message ?? e); r = null; }
    if (r) {
      why = "HTTP " + r.status;
      if (r.status !== 429 && r.status < 500) throw new Error(`${path}: ${why} ${(await r.text()).slice(0, 120)}`);
      wait = Number(r.headers.get("retry-after")) || wait;
    }
    await Bun.sleep(wait * 1000);
  }
  throw new Error(`${path}: ${why}, 7 tries`);
}
const need = (v: unknown, what: string) => { const n = Number(v); if (v == null || v === "" || !Number.isFinite(n)) throw new Error("Kalshi's format changed: " + what); return n; };

// One window of trades, [from, to), read whole and then saved in one step with how far we are: a stop half way
// saves nothing, so nothing is counted twice.
async function readWindow(from: number, to: number) {
  const seen = new Set<string>(), sum = new Map<string, any>();
  let cursor = "";
  do {
    const d = await api("/markets/trades", { limit: 1000, min_ts: from, max_ts: to, ...(cursor ? { cursor } : {}) });
    if (!Array.isArray(d.trades)) throw new Error("Kalshi's format changed: no trades");
    for (const t of d.trades) {
      // A parlay bettor buys Yes. A taker on No is somebody selling out or betting against it: not a buy.
      if (!String(t.ticker).startsWith("KXMVE") || t.taker_outcome_side === "no") continue;
      const ts = Math.floor(need(Date.parse(t.created_time) / 1000, "created_time")), k = need(t.count_fp, "count_fp"), p = need(t.yes_price_dollars, "yes_price_dollars");
      if (ts < from || ts >= to || seen.has(t.trade_id)) continue;
      seen.add(t.trade_id);
      const usd = k * p, b = ts - ts % BUCKET, key = t.ticker + "|" + b;
      const s = sum.get(key) ?? { t: t.ticker, b, n: 0, k: 0, usd: 0, big: 0, an: 0, ausd: 0, abig: 0, first: ts, last: 0, price: p };
      s.n++; s.k += k; s.usd += usd; s.big = Math.max(s.big, usd); s.first = Math.min(s.first, ts);
      if (p < ALERT_MAX_PRICE) { s.an++; s.ausd += usd; s.abig = Math.max(s.abig, usd); }
      if (ts > s.last) { s.last = ts; s.price = p; }
      sum.set(key, s);
    }
    if (d.cursor && d.cursor === cursor) throw new Error("Kalshi gave the same page twice");
    cursor = d.cursor;
  } while (cursor);
  db.transaction(() => {
    for (const s of sum.values()) {
      const c = one(`INSERT INTO combos(ticker,first_ts,last_ts,n,k,usd,big,price) VALUES(?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT(ticker) DO UPDATE SET
        price=CASE WHEN ?3>=last_ts THEN ?8 ELSE price END, last_ts=max(last_ts,?3), n=n+?4, k=k+?5, usd=usd+?6, big=max(big,?7) RETURNING id`, s.t, s.first, s.last, s.n, s.k, s.usd, s.big, s.price);
      run(`INSERT INTO buckets VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9) ON CONFLICT(id,b) DO UPDATE SET n=n+?3, k=k+?4, usd=usd+?5, big=max(big,?6), an=an+?7, ausd=ausd+?8, abig=max(abig,?9)`,
        c.id, s.b, s.n, s.k, s.usd, s.big, s.an, s.ausd, s.abig);
    }
    run("UPDATE combos SET logged_ts=? WHERE logged_ts IS NULL AND last_ts>=? AND (n>=? OR usd>=?)", now(), from, LOG_BUYS, LOG_USD);
    setState("through", to);
  })();
}
async function readTrades() {
  const end = now() - 20, saved = Number(getState("through") ?? 0), floor = end - CATCHUP_MIN * 60;
  let n = 0, from = saved || end - BACKFILL_MIN * 60;
  if (!saved) setState("started", from);
  if (saved && from < floor) { run("INSERT INTO gaps VALUES(?,?)", from, floor); from = floor; }
  while (from < end) { const to = Math.min(end, from + 120); await readWindow(from, to); from = to; if (++n % 5 === 0) publish(); }   // (a long catch-up shows as it goes)
}

// Names and results, 40 combos a read.
async function lookUp(tickers: string[]) {
  for (let i = 0; i < tickers.length; i += 40) {
    const batch = tickers.slice(i, i + 40), got = new Set<string>();
    for (const path of ["/markets", "/historical/markets"]) {   // (an old settled one is only in the second)
      const left = batch.filter(t => !got.has(t));
      if (!left.length) break;
      for (const m of (await api(path, { tickers: left.join(",") })).markets ?? []) {
        got.add(m.ticker);
        // "finalized" only: before it a result can still be disputed or changed.
        const v = m.status !== "finalized" ? null : m.settlement_value_dollars ? Number(m.settlement_value_dollars) : m.result === "yes" ? 1 : m.result === "no" ? 0 : null;
        run("UPDATE combos SET title=?, tk=?, legs=?, misses=?, status=?, checked_ts=?, settle=?, settled_ts=? WHERE ticker=?", m.yes_sub_title || m.title || "", (m.mve_selected_legs ?? []).map((l: any) => (l.side === "no" ? "-" : "") + l.market_ticker).join(), m.mve_selected_legs?.length ?? null,
          m.allowed_leg_misses ?? null, m.status, now(), v, v === null ? null : Math.floor(Date.parse(m.settlement_ts) / 1000) || now(), m.ticker);
      }
    }
    for (const t of batch) if (!got.has(t)) run("UPDATE combos SET checked_ts=? WHERE ticker=?", now(), t);
  }
}
const names = () => lookUp(all("SELECT ticker FROM combos WHERE logged_ts IS NOT NULL AND tk IS NULL AND checked_ts<? ORDER BY usd DESC LIMIT 400", now() - 600).map(r => r.ticker));
const results = () => lookUp(all("SELECT ticker FROM combos WHERE logged_ts IS NOT NULL AND settle IS NULL AND checked_ts<? ORDER BY checked_ts LIMIT 2000", now() - 600).map(r => r.ticker));

// Who plays in a leg's game, so a No on a spread can name the team it is on, and a total both: { FLA: "Florida", NEB: "Nebraska" }, off the
// game's own winner markets ("KXNCAAFSPREAD-26DEC31FLANEB-FLA8" -> "NCAAFGAME-26DEC31FLANEB"). Each game is read once; one with none, again in an hour.
const gameOf = (tk: string) => { const m = /^-?KX([A-Z0-9]+?)(?:[12]H|[1-4]Q)?(?:SPREAD|TEAMTOTAL|TOTAL|BTTS|GAME)?-(\d\d[A-Z]{3}\d\d[A-Z0-9]+)-/.exec(tk); return m && /SPREAD|TOTAL|BTTS|GAME|[12]H-|[1-4]Q-/.test(tk) ? `${m[1]}GAME-${m[2]}` : ""; };
const teamsOf = (g: string) => one("SELECT teams, ts FROM games WHERE g=?", g);
let shown: string[] = [];   // the games of the parlays in the last answer
async function games() {
  for (const g of shown.filter(g => { const r = teamsOf(g); return !r || (r.teams === "{}" && r.ts < now() - 3600); }).slice(0, 60)) {
    const teams: Record<string, string> = {};
    for (const m of (await api("/markets", { event_ticker: "KX" + g, limit: 20 })).markets ?? []) { const c = String(m.ticker).split("-")[2]; if (c && c !== "TIE" && m.yes_sub_title) teams[c] = m.yes_sub_title; }
    run("INSERT OR REPLACE INTO games VALUES(?,?,?)", g, JSON.stringify(teams), now());
  }
}

// When a leg's game starts, for the page's LIVE tag (Max, 12-31, of a parlay bought mid-game: "This game is live. Is this old"). Kalshi's
// occurrence_datetime is about three hours after the start (scan_kalshi.py TIP_S). One read a game, by its full-game or player market where a
// parlay has one, again every two hours until it starts; one with no time, again in an hour.
const LEAGUE = /^(NBA|NFL|NHL|MLB|NCAAF|NCAAMB|NCAAWB|WNBA)/, TIP_S = 3 * 3600;
const startKey = (tk: string) => { const [s, g] = tk.replace(/^-?KX/, "").split("-"); return g ? (LEAGUE.exec(s)?.[1] ?? s) + "-" + g : ""; };
// Every game's own start, off Kalshi's list of its games (/milestones, four reads every ten minutes): a market's occurrence_datetime is four hours after the start on a soccer total, hours before it
// on a tennis match, and stays where it was when the NFL moves a game (1-2: 49ers-Eagles at 7:20 PM for 3:25). That time less TIP_S is for a game the list has not.
let fixed = new Map<string, number>(), fixedAt = 0;
async function fixtures() {
  if (now() - fixedAt < 600) return;
  fixedAt = now(); let cursor = ""; const got = new Map<string, number>(), same = new Map<string, Set<number>>();
  for (let i = 0; i < 10; i++) {
    const j = await api("/milestones", Object.assign({ limit: 500, category: "Sports", minimum_start_date: new Date((now() - 12 * 3600) * 1000).toISOString().slice(0, 19) + "Z" }, cursor ? { cursor } : {})), M = j.milestones ?? [];
    for (const m of M) { const t = Math.floor(Date.parse(m.start_date ?? "") / 1000); if (t && / (at|vs\.?) /.test(m.title ?? "")) for (const e of m.related_event_tickers ?? []) { got.set(e, t); const g = e.slice(e.indexOf("-") + 1); same.set(g, (same.get(g) ?? new Set()).add(t)); } }
    cursor = j.cursor ?? ""; if (!M.length || !cursor || Date.parse(M[M.length - 1].start_date) / 1000 > now() + 8 * 86400) break;
  }
  for (const [g, s] of same) if (s.size === 1) got.set(g, [...s][0]);
  fixed = got;
}
const fixedOf = (tk: string) => { const [s, g] = tk.replace(/^-/, "").split("-"); return fixed.get(s + "-" + g) ?? fixed.get(g); };
const startOf = (g: string) => one("SELECT start, ts FROM starts WHERE g=?", g);
let legsUp: string[] = [];   // the markets of the open parlays in the last answer
async function starts() {
  const want = new Map<string, string>();
  for (const t of legsUp) { const g = startKey(t), tk = t.replace(/^-/, ""); if (g && (!want.has(g) || (/^KX[A-Z]+[1-4][HQ]/.test(want.get(g)!) && !/^KX[A-Z]+[1-4][HQ]/.test(tk)))) want.set(g, tk); }
  try { await fixtures(); } catch (e: any) { console.log("[tracker] the games' list: " + e.message); }
  for (const [g, tk] of want) { const t = fixedOf(tk); if (t) { run("INSERT OR REPLACE INTO starts VALUES(?,?,?)", g, t, now()); want.delete(g); } }
  const ask = [...want].filter(([g]) => { const r = startOf(g); return !r || (r.start === null ? r.ts < now() - 3600 : r.start > now() && r.ts < now() - 7200); }).slice(0, 400);
  for (let i = 0; i < ask.length; i += 40) {
    const part = ask.slice(i, i + 40), got = new Map<string, any>();
    for (const m of (await api("/markets", { tickers: part.map(x => x[1]).join(","), limit: 100 })).markets ?? []) got.set(m.ticker, m);
    for (const [g, tk] of part) { const t = Date.parse(got.get(tk)?.occurrence_datetime ?? ""); run("INSERT OR REPLACE INTO starts VALUES(?,?,?)", g, Number.isFinite(t) ? Math.floor(t / 1000) - TIP_S : null, now()); }
  }
}
let known = new Map<string, number>();   // every start read, taken anew at each answer
const stOf = (tk: string) => [...new Set(tk.split(",").map(t => known.get(startKey(t))).filter(Boolean))].sort() as number[];
// The top 40 of a list, and the top 40 with no game started, so that the page can hide the live ones and still be full.
const topOf = (rows: any[]) => { let a = 0, b = 0; return rows.filter(c => { const pre = !stOf(c.tk || "").some(s => s <= now()); return (a++ < 40 ? (b += +pre, true) : pre && b++ < 40); }); };

async function alerts() {
  if (Number(getState("through")) < now() - 600) return;   // still reading old trades
  const rows = all(`SELECT c.id, c.ticker, sum(b.an) wn, sum(b.ausd) wusd, max(b.abig) wbig FROM buckets b JOIN combos c ON c.id=b.id WHERE c.logged_ts IS NOT NULL AND c.settle IS NULL AND c.last_ts>=?1 AND b.b>=?1
    GROUP BY c.id HAVING wn>=?2 OR wusd>=?3 OR wbig>=?4`, now() - 3600, ALERT_BUYS_1H, ALERT_USD_1H, ALERT_ONE_BUY);
  const fresh: any[] = [];
  for (const r of rows) for (const [kind, v, bar] of [["buys", r.wn, ALERT_BUYS_1H], ["usd", r.wusd, ALERT_USD_1H], ["one", r.wbig, ALERT_ONE_BUY]] as const) {
    if (v < bar) continue;
    const level = Math.floor(Math.log(v / bar) / Math.log(STEP) + 1e-9), top = one("SELECT max(level) m FROM alerts WHERE id=? AND kind=?", r.id, kind).m;
    if (top === null || level > top) fresh.push({ ...r, kind, level, v });
  }
  if (!fresh.length) return;
  await lookUp([...new Set(fresh.map(f => f.ticker as string))]);
  for (const f of fresh) if (one("SELECT status s FROM combos WHERE id=?", f.id).s === "active") run("INSERT OR IGNORE INTO alerts VALUES(?,?,?,?,?)", f.id, f.kind, f.level, now(), f.v);
}

function prune() {
  run("DELETE FROM combos WHERE logged_ts IS NULL AND last_ts<?", now() - 6 * 3600);
  run("DELETE FROM buckets WHERE b<? OR id NOT IN (SELECT id FROM combos)", now() - 25 * 3600);
  run("DELETE FROM games WHERE ts<?", now() - 30 * 86400); run("DELETE FROM starts WHERE ts<?", now() - 30 * 86400);
  const c = (h: string) => one(`SELECT count(*) c FROM (SELECT id FROM buckets WHERE b>=? GROUP BY id HAVING ${h})`, now() - 3600).c;
  console.log(`[hour] buys>=500:${c("sum(an)>=500")} >=1500:${c("sum(an)>=1500")} >=5000:${c("sum(an)>=5000")} | $>=10k:${c("sum(ausd)>=10000")} >=25k:${c("sum(ausd)>=25000")} >=75k:${c("sum(ausd)>=75000")} | one>=5k:${c("max(abig)>=5000")} >=15k:${c("max(abig)>=15000")}`
    + ` | combos ${one("SELECT count(*) c FROM combos").c}, logged ${one("SELECT count(*) c FROM combos WHERE logged_ts IS NOT NULL").c}, alerts in 24h ${one("SELECT count(*) c FROM alerts WHERE ts>=?", now() - 86400).c}, through ${now() - Number(getState("through") ?? 0)}s ago`);
}

// The whole answer, made once a pass. Each combo is written once and the lists name it.
let out = JSON.stringify({ starting: true });
function publish() {
  known = new Map(all("SELECT g, start FROM starts WHERE start IS NOT NULL").map(r => [r.g, r.start]));
  const combos: Record<string, any> = {};
  const put = (c: any) => { combos[c.ticker] ??= { title: c.title || "", tk: c.tk || "", legs: c.legs, misses: c.misses || 0, price: c.price, n: c.n, usd: Math.round(c.usd), pays: Math.round(c.k), big: Math.round(c.big), first: c.first_ts, last: c.last_ts, ...(c.settle === null ? { st: stOf(c.tk || "") } : { settle: c.settle, settled: c.settled_ts }) }; return c.ticker; };
  const lists: any = {};
  for (const h of [1, 4, 12, 24]) for (const by of ["n", "usd"]) lists[by + h] = topOf(all(`SELECT c.*, w.wn, w.wusd, w.wk, w.wbig FROM (SELECT b.id, sum(b.n) wn, sum(b.usd) wusd, sum(b.k) wk, max(b.big) wbig FROM buckets b JOIN combos x ON x.id=b.id
    WHERE x.logged_ts IS NOT NULL AND x.settle IS NULL AND x.last_ts>=?1 AND b.b>=?1 GROUP BY b.id ORDER BY w${by} DESC LIMIT 250) w JOIN combos c ON c.id=w.id ORDER BY w.w${by} DESC`, now() - h * 3600))
    .map(c => [put(c), c.wn, Math.round(c.wusd), Math.round(c.wk), Math.round(c.wbig)]);
  const S = "FROM combos WHERE logged_ts IS NOT NULL AND settle IS NOT NULL";
  const total = one(`SELECT count(*) n, coalesce(sum(settle>0),0) won, coalesce(sum(usd),0) usd, coalesce(sum(k*settle),0) paid ${S}`);
  total.open = one("SELECT count(*) c FROM combos WHERE logged_ts IS NOT NULL AND settle IS NULL").c;
  const answer: any = { at: now(), through: Number(getState("through") ?? 0), started: Number(getState("started") ?? 0), gaps: one("SELECT count(*) c FROM gaps WHERE b>?", now() - 86400).c, error: getState("error") || "",
    bars: { buys: ALERT_BUYS_1H, usd: ALERT_USD_1H, one: ALERT_ONE_BUY, logBuys: LOG_BUYS, logUsd: LOG_USD }, lists, total,
    settled: all(`SELECT * ${S} ORDER BY settled_ts DESC LIMIT 100`).map(put), won: all(`SELECT * ${S} AND settle>0 ORDER BY k*settle DESC LIMIT 30`).map(put),
    alerts: all("SELECT a.kind, a.level, a.ts, a.value, c.* FROM alerts a JOIN combos c ON c.id=a.id ORDER BY a.ts DESC LIMIT 60").map(a => ({ t: put(a), kind: a.kind, level: a.level, ts: a.ts, value: Math.round(a.value) })), combos };
  shown = [...new Set(Object.values(combos).flatMap(c => c.tk.split(",").map(gameOf)).filter(Boolean))] as string[];
  answer.games = Object.fromEntries(shown.map(g => [g, JSON.parse(teamsOf(g)?.teams ?? "{}")]).filter(([, t]) => Object.keys(t).length));
  legsUp = [...new Set(Object.values(combos).filter(c => c.settle === undefined).flatMap(c => c.tk.split(",")))].filter(Boolean) as string[];
  out = JSON.stringify(answer);
}

const srv = Bun.serve({ port: num("PORT", 8080), fetch: r => new URL(r.url).pathname === "/data" ? new Response(out, { headers: { "content-type": "application/json" } }) : new Response("The Kalshi parlay tracker. Its page is the app's Parlays tab.") });
console.log("[tracker] on port " + srv.port);
let nextResults = 0, nextHour = now() + 900;
for (;;) {
  const errs: string[] = [];
  const step = async (name: string, f: () => unknown) => { try { await f(); } catch (e: any) { errs.push(`${name}: ${e.message}`); console.error(`[${name}] ${e.message}`); } };
  await step("trades", readTrades);
  await step("names", names);
  await step("alerts", alerts);
  if (now() >= nextResults) { await step("results", results); nextResults = now() + 600; }
  if (now() >= nextHour) { await step("prune", prune); nextHour = now() + 3600; }
  await step("publish", publish);
  await step("games", games);
  await step("starts", starts);
  setState("error", errs.join("; "));
  await step("publish", publish);
  if (process.env.RUN_ONCE) { console.log(out); process.exit(0); }
  await Bun.sleep(POLL_S * 1000);
}
