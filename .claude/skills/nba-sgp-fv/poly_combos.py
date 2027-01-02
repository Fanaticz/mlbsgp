#!/usr/bin/env python3
"""The Polymarket US parlays people are buying, for the Parlays tab beside Kalshi's (Max, 12-31: "Can we add poly to this as
well??", then "just want poly combos added"). parlay-tracker/tracker.ts is Kalshi's; this is the same count off Polymarket's own list.

  python3 poly_combos.py --stream   # as server.js runs it: a pass every POLY_COMBOS_S (20) seconds
  python3 poly_combos.py --once     # one pass, the answer on stdout

Polymarket lists every fill that began as a request for a price (GET /v1/rfqs/trades: symbol, price, contracts, the taker's side,
time), with no name on it, as Kalshi's are. A parlay is a symbol of its own; its legs are read once (GET /v1/combos, then each leg's
market off the public gateway). Reads only: nothing here asks a price, makes a combo or can bet.
Limits: the trades have a limit to themselves, one read a second as Polymarket says it; at that pace it refused them (429) for minutes from the first 50 seconds
(12-31), so a read every PAGE_S (2.5), and after a 429 none for REST_S, twice as long each time it says it again; a leg or a combo is read LOOK_S apart, for LOOK_BUDGET_S a pass at
most, so the scans keep the 25 a second they share. It runs in the app, not in the tracker, because the key is here.

A buy is a fill whose taker bought. One whose taker sold is somebody selling out, and is not counted (the hourly line in the log says how many).
Kept in poly_combos.db (NBA_DATA_DIR), so a redeploy loses nothing: it reads on from where it was. The answer is poly_combos.json in
novig.live_dir(), the tracker's shape: {"at", "through", "started", "error", "gaps", "lists", "total", "settled", "won", "alerts",
"combos": {symbol: {"book": "poly", "L": [{"text", "lg"}] (its legs as a bettor says them), "who" (its players), "tk" (its markets, "-"
before a sell leg), ...}}, "legs": {market: what combo_fv.py prices it by}}.
"""
import json
import os
import re
import sqlite3
import statistics
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import novig  # noqa: E402  live_dir
import scan_polymarket as P  # noqa: E402  the signed call, the market types


def _env(k, d):
    try:
        return float(os.environ.get(k) or d)
    except ValueError:
        return float(d)


POLL_S, PAGE_S, LOOK_S, LOOK_BUDGET_S = _env("POLY_COMBOS_S", 20), _env("POLY_COMBOS_PAGE_S", 2.5), _env("POLY_COMBOS_LOOK_S", 0.2), 15.0
BACKFILL_S, CATCHUP_S, LATE_S, AGAIN_S, WINDOW_S = 3600 * _env("POLY_COMBOS_BACKFILL_H", 1), 6 * 3600, 20, 60, 120
REST_S, REST_MAX_S = 60, 900   # after a 429
# The tracker's own bars (tracker.ts): what an alert is, and what is kept for Results.
ALERT_BUYS_1H, ALERT_USD_1H, ALERT_ONE_BUY, ALERT_MAX_PRICE, STEP = 1500, 25000, 15000, 0.95, 3
LOG_BUYS, LOG_USD, BUCKET = 100, 2500, 600

TAG = {"cbb": "CBB", "cfb": "CFB", "wcbb": "WCBB", "lal": "La Liga", "bun": "Bundesliga", "sea": "Serie A", "fl1": "Ligue 1"}
STATS = dict(P.TYPES, **P.STOCK_TYPES, **P.DD_TYPES, **P.NFL_TYPES, **P.NHL_TYPES)
WORD = {"pts": "PTS", "reb": "REB", "ast": "AST", "tpm": "3PM", "pra": "PRA", "stl": "STL", "blk": "BLK", "rec": "REC", "yds": "REC YDS", "td": "TD", "att": "PASS ATT",
        "cmp": "CMP", "pyds": "PASS YDS", "ptd": "PASS TD", "int": "INT", "car": "CAR", "ryds": "RUSH YDS", "rry": "RUSH+REC YDS", "long": "LONG REC", "g": "G"}
PERIOD = (("first_half", "1H "), ("second_half", "2H "), ("first_quarter", "1Q "), ("second_quarter", "2Q "), ("third_quarter", "3Q "), ("fourth_quarter", "4Q "),
          ("first_period", "1P "), ("second_period", "2P "), ("third_period", "3P "), ("_set_one", "set 1 "), ("first_set", "set 1 "))
SLUG = re.compile(r"^[a-z]+-(([a-z0-9]+)-(?:[a-z0-9]+-)+?\d{4}-\d{2}-\d{2})(?:-|$)")


def nick(s):
    """A market side's team as a bettor says it: "Hawks" (the shortest of its names, without the "CIN" some start with), or the side's own words."""
    t = (s or {}).get("team") or {}
    code = str(t.get("displayAbbreviation") or "")
    got = [str(t.get(k) or "") for k in ("safeName", "name")]
    if t.get("league") in ("nba", "nfl", "nhl"):   # (a soccer club's alias is "The Whites")
        got.append(str(t.get("alias") or ""))
    got = [g[len(code) + 1:] if code and g.startswith(code + " ") else g for g in got if g]
    return min(got, key=len) if got else str((s or {}).get("description") or "")


def num(x):
    return f"{abs(x):g}"


def words(m, sell):
    """A leg as the Parlays tab has Kalshi's: "Hawks -3.5", "Bucks/Hawks o199.5", "Hawks 1H TT u48.5", "Dyson Daniels 2+ AST", its
    sell side turned round (the other team's plus, the under, U1.5). A market this doesn't know stays in Polymarket's own title."""
    t, md, kind = str(m.get("sportsMarketType") or ""), m.get("metadata") or {}, str(m.get("sportsMarketTypeV2") or "")
    title = str(m.get("title") or m.get("question") or m.get("slug") or "").replace(" (Reg. Time)", "")
    plain = ("No: " if sell else "") + title
    sides = m.get("marketSides") or []
    long_, short = next((s for s in sides if s.get("long")), None), next((s for s in sides if not s.get("long")), None)
    per = next((w for k, w in PERIOD if k in t), "")
    try:
        line = float(m["line"]) if m.get("line") is not None else None
    except (TypeError, ValueError):
        line = None
    if md.get("playerName"):
        who = md["playerName"]
        if "double_double" in t or "triple_double" in t:
            return f"{who} {'no ' if sell else ''}{'double' if 'double_double' in t else 'triple'}-double"
        stat = WORD.get(STATS.get(t)) or {"P+R+A": "PRA"}.get(md.get("statLabel"), str(md.get("statLabel") or "").upper())
        if line is None or not stat:
            return plain
        n = int(-(-line // 1))   # ("25+": its line is 25; one written 24.5 is 25+ too)
        return f"{who} {per}" + (f"U{n - 0.5:g}" if sell else f"{n}+") + f" {stat}"
    if t.endswith("_spread") and line and long_ and short:
        s, x = (short, -line) if sell else (long_, line)
        return f"{nick(s)} {per}{'+' if x > 0 else '-'}{num(x)}"
    if "total" in t and line is not None:
        side = ("u" if sell else "o") + num(line)
        if md.get("teamId") is not None and long_ and long_.get("team"):
            return f"{nick(long_)} {per}TT {side}"
        q = re.search(r"\bin (?:the )?(.+?) vs\.? (.+?)(?: be |\?|$)", str(m.get("question") or ""))
        both = "/".join(re.sub(r"^[A-Z]{2,4} (?=\S)", "", x) for x in q.groups()) if q else "/".join(str(m.get("slug") or "").upper().split("-")[2:4])
        return f"{both} {per}{side}"
    if kind.endswith("MONEYLINE") and long_ and short:
        return f"{nick(short if sell else long_)} {per}ML"
    if t.endswith("_winner") and long_ and long_.get("team"):   # a market for one team, where a draw loses: its No is not the other team
        return f"{nick(long_)} not to win{' ' + per.strip() if per else ''}" if sell else f"{nick(long_)} {per}ML"
    if per and t.endswith("_winner") and title and " win" not in title:   # ("Georgia", its quarter only in the question; no team on its sides)
        return f"{title} not to win {per.strip()}" if sell else f"{title} {per}ML"
    return plain


def leg_info(m):
    """What is kept of a leg's market: its two ways of saying it, its league, game and start, and a player's prop as the boards name it."""
    slug, g = str(m.get("slug") or ""), SLUG.match(str(m.get("slug") or ""))
    lg = g.group(2) if g else ""
    out = {"yes": words(m, False), "no": words(m, True), "lg": TAG.get(lg, lg.upper()), "sport": lg, "game": g.group(1) if g else slug}
    try:
        out["starts"] = P._ms(m["gameStartTime"])
    except (KeyError, TypeError, ValueError):
        out["starts"] = None
    stat, who = STATS.get(m.get("sportsMarketType")), (m.get("metadata") or {}).get("playerName")
    try:
        if stat and who:
            out.update(player=who, stat=stat, line=0.5 if stat == "dd" else float(m["line"]) - 0.5)
    except (KeyError, TypeError, ValueError):
        pass
    return out


def iso(t):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def db_path():
    for d in (os.environ.get("NBA_DATA_DIR"), "/data/nba", tempfile.gettempdir()):   # (as scan_polymarket._settled_file)
        if d and os.path.isdir(d) and os.access(d, os.W_OK):
            return os.path.join(d, "poly_combos.db")
    return ":memory:"


class Track:
    def __init__(self, path=None):
        self.db = sqlite3.connect(path or db_path(), isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS state(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS combos(id INTEGER PRIMARY KEY, sym TEXT UNIQUE, first_ts REAL, last_ts REAL, n INTEGER, k REAL, usd REAL, big REAL, price REAL,
  logged INTEGER DEFAULT 0, tk TEXT, looked REAL DEFAULT 0, checked REAL DEFAULT 0, settle REAL, settled_ts REAL);
CREATE INDEX IF NOT EXISTS combos_last ON combos(last_ts);
CREATE TABLE IF NOT EXISTS buckets(id INTEGER, b INTEGER, n INTEGER, k REAL, usd REAL, big REAL, an INTEGER, ausd REAL, abig REAL, PRIMARY KEY(id, b)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS seen(t TEXT PRIMARY KEY, ts REAL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS legs(slug TEXT PRIMARY KEY, j TEXT, settle REAL, checked REAL DEFAULT 0, ts REAL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS alerts(id INTEGER, kind TEXT, level INTEGER, ts REAL, value REAL, PRIMARY KEY(id, kind, level));""")
        self.tally, self.asked, self.hour = {"SIDE_BUY": [], "SIDE_SELL": []}, 0.0, time.time() + 600
        self.pages, self.rest, self.until, self.part = 0, REST_S, 0.0, None   # part: the window not finished, and its next page

    def all(self, q, *a):
        return self.db.execute(q, a).fetchall()

    def get(self, k, d=0.0):
        r = self.db.execute("SELECT v FROM state WHERE k=?", (k,)).fetchone()
        return float(r[0]) if r else d

    def put(self, k, v):
        self.db.execute("INSERT INTO state VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, str(v)))

    # -- the trades --
    def page(self, q):
        wait = self.asked + PAGE_S - time.time()
        if wait > 0:
            time.sleep(wait)
        self.asked = time.time()
        st, d = P.call("GET", "/v1/rfqs/trades", query=q, patient=False)
        if st == 429:   # (asked again at once it stays a 429: left alone a while)
            self.until = time.time() + self.rest
            print(f"429 after {self.pages} pages, {json.dumps(d)[:160]}: no read for {self.rest} s", file=sys.stderr, flush=True)
            self.rest, self.pages = min(REST_MAX_S, self.rest * 2), 0
        elif st == 200:
            self.pages += 1
            if self.pages >= 20:
                self.rest = REST_S
        return st, d

    def window(self, a, b):
        """The fills of [a, b), each page saved as it is read (a fill is counted once, "seen"). A stop half way goes on from its page at the next
        pass; "through" moves only at the end."""
        if not self.part or self.part[:2] != (a, b):
            self.part = (a, b, None)
        while True:
            cursor = self.part[2]
            st, d = self.page(dict({"limit": 100, "startTime": iso(a), "endTime": iso(b)}, **({"cursor": cursor} if cursor else {})))
            if st != 200 or not isinstance(d, dict):
                raise RuntimeError(f"Polymarket's trades answered {st} {str((d or {}).get('message') or '')[:120]}".strip())
            if d.get("cursor") and d["cursor"] == cursor:
                self.part = None
                raise RuntimeError("Polymarket gave the same page twice")
            self.save(d.get("trades") or [], a, None if d.get("cursor") else b)
            self.part = (a, b, d["cursor"]) if d.get("cursor") else None
            if not self.part:
                return

    def save(self, got, a, through):
        self.db.execute("BEGIN")
        try:
            for t in got:
                sym = str(t.get("symbol") or "")
                if not sym.startswith(P.COMBO_PREFIX):   # (single markets are in the list too)
                    continue
                ts, p, k = P._ms(t["executedTime"]) / 1000, float(t["price"]), float(t["qtyDecimal"])
                if not self.db.execute("INSERT OR IGNORE INTO seen VALUES(?,?)", (str(t["tradeId"]), ts)).rowcount:
                    continue
                side = t.get("aggressorSide")
                self.tally.setdefault(side, []).append(p)
                if side != "SIDE_BUY":
                    continue
                usd, early = p * k, p < ALERT_MAX_PRICE
                i = self.db.execute("""INSERT INTO combos(sym,first_ts,last_ts,n,k,usd,big,price) VALUES(?1,?2,?2,1,?3,?4,?4,?5) ON CONFLICT(sym) DO UPDATE SET
                    price=CASE WHEN ?2>=last_ts THEN ?5 ELSE price END, first_ts=min(first_ts,?2), last_ts=max(last_ts,?2), n=n+1, k=k+?3, usd=usd+?4, big=max(big,?4) RETURNING id""",
                                    (sym, ts, k, usd, p)).fetchone()[0]
                self.db.execute("""INSERT INTO buckets VALUES(?1,?2,1,?3,?4,?4,?5,?6,?6) ON CONFLICT(id,b) DO UPDATE SET n=n+1, k=k+?3, usd=usd+?4, big=max(big,?4),
                    an=an+?5, ausd=ausd+?6, abig=max(abig,?6)""", (i, int(ts // BUCKET * BUCKET), k, usd, int(early), usd if early else 0.0))
            self.db.execute("UPDATE combos SET logged=1 WHERE logged=0 AND last_ts>=? AND (n>=? OR usd>=?)", (a, LOG_BUYS, LOG_USD))
            if through:
                self.put("through", through)
            self.db.execute("COMMIT")
        except Exception as e:
            self.db.execute("ROLLBACK")
            if isinstance(e, (KeyError, TypeError, ValueError)):
                raise RuntimeError(f"Polymarket's format changed: {type(e).__name__} {e}"[:160])
            raise

    def trades(self):
        if time.time() < self.until:
            raise RuntimeError("Polymarket is refusing the reads of its trades for now (429)")
        if self.part:   # (the window a 429 stopped)
            self.window(*self.part[:2])
        end, at = int(time.time()) - LATE_S, self.get("through")
        if not at:
            at = end - BACKFILL_S
            self.put("started", at)
        elif at < end - CATCHUP_S:
            at = end - CATCHUP_S
            self.put("gap_at", time.time())
        n = 0
        while at < end:   # (each window reads AGAIN_S of the one before again: a fill can be listed late)
            to = min(end, at + WINDOW_S)
            self.window(at - (AGAIN_S if end - at < 600 else 0), to)
            at, n = to, n + 1
            if n % 5 == 0:
                self.publish()

    # -- names and results --
    def look(self, f, *a, **k):
        time.sleep(LOOK_S)
        return f(*a, **k)

    def leg(self, slug):
        """A leg's kept facts, read once off its market; None when it can't be read now."""
        r = self.db.execute("SELECT j FROM legs WHERE slug=?", (slug,)).fetchone()
        if r:
            return json.loads(r[0])
        m = self.look(P.market, slug)
        if not m:
            return None
        got = leg_info(m)
        self.db.execute("INSERT OR REPLACE INTO legs(slug,j,ts) VALUES(?,?,?)", (slug, json.dumps(got), time.time()))
        return got

    def top(self):
        """{list name: [(id, buys, dollars, pays, biggest)]}: the open parlays with the most buys and the most dollars, by hours."""
        out, now = {}, time.time()
        for h in (1, 4, 12, 24):
            for by, col in (("n", "wn"), ("usd", "wusd")):
                out[f"{by}{h}"] = self.all(f"""SELECT b.id, sum(b.n) wn, sum(b.usd) wusd, sum(b.k) wk, max(b.big) wbig FROM buckets b JOIN combos c ON c.id=b.id
                    WHERE c.settle IS NULL AND c.last_ts>=?1 AND b.b>=?1 GROUP BY b.id ORDER BY {col} DESC LIMIT 100""", now - h * 3600)
        return out

    def names(self):
        t0, want = time.time(), {}
        for rows in self.top().values():
            for i, r in enumerate(rows):
                want[r["id"]] = min(i, want.get(r["id"], 999))
        ids = sorted(want, key=want.get) + [r[0] for r in self.all("SELECT id FROM combos WHERE logged=1 AND tk IS NULL")]
        for i in ids:
            if time.time() - t0 > LOOK_BUDGET_S:
                return
            c = self.db.execute("SELECT * FROM combos WHERE id=?", (i,)).fetchone()
            if c["tk"] is not None or c["looked"] > time.time() - 300:
                continue
            self.db.execute("UPDATE combos SET looked=? WHERE id=?", (time.time(), i))
            st, d = self.look(P.call, "GET", "/v1/combos", query={"symbol": c["sym"]})
            got = next((x for x in (d.get("combos") or [] if st == 200 and isinstance(d, dict) else []) if x.get("id") == c["sym"]), None)
            legs = [(L["symbol"], L.get("side") == "SIDE_SELL") for L in (got or {}).get("legs") or [] if L.get("symbol")]
            if legs and all([self.leg(s) for s, _ in legs]):   # (all of them, so a leg read is kept even where another failed)
                self.db.execute("UPDATE combos SET tk=? WHERE id=?", (",".join(("-" if sell else "") + s for s, sell in legs), i))

    def settled(self, slug):
        """A leg's settlement, 0 to 1, kept once known and asked for every ten minutes until then."""
        r = self.db.execute("SELECT * FROM legs WHERE slug=?", (slug,)).fetchone()
        if not r or r["settle"] is not None:
            return r and r["settle"]
        if time.time() - (r["ts"] or 0) > 3600:   # (its start can move: Texas-Wake Forest did, by a day, 1-2)
            m = self.look(P.market, slug)
            self.db.execute("UPDATE legs SET j=?, ts=? WHERE slug=?", (json.dumps(leg_info(m)) if m else r["j"], time.time(), slug))
            r = self.db.execute("SELECT * FROM legs WHERE slug=?", (slug,)).fetchone()
        if (json.loads(r["j"]).get("starts") or 0) / 1000 > time.time() - 1800 or r["checked"] > time.time() - 600:
            return None
        v = self.look(P._settled_at, slug)
        self.db.execute("UPDATE legs SET settle=?, checked=? WHERE slug=?", (v, time.time(), slug))
        return v

    def results(self):
        """How each open parlay ended, off its legs (scan_polymarket.combo_value_read's rule: lost once a leg is, else their product once all are in)."""
        t0 = time.time()
        for c in self.all("SELECT id, tk FROM combos WHERE settle IS NULL AND tk IS NOT NULL AND checked<? ORDER BY checked LIMIT 300", t0 - 600):
            if time.time() - t0 > LOOK_BUDGET_S:
                return
            v = 1.0
            for x in c["tk"].split(","):
                s = self.settled(x.lstrip("-"))
                w = None if s is None else 1 - s if x[0] == "-" else s
                if w is not None and w <= 0.01:
                    v = 0.0
                    break
                v = None if v is None or w is None else v * w
            self.db.execute("UPDATE combos SET checked=?, settle=?, settled_ts=? WHERE id=?", (time.time(), v, None if v is None else time.time(), c["id"]))

    def alerts(self):
        now = time.time()
        if self.get("through") < now - 600:
            return   # still reading old trades
        for r in self.all("""SELECT c.id, sum(b.an) wn, sum(b.ausd) wusd, max(b.abig) wbig FROM buckets b JOIN combos c ON c.id=b.id WHERE c.tk IS NOT NULL AND c.settle IS NULL
                AND c.last_ts>=?1 AND b.b>=?1 GROUP BY c.id""", now - 3600):
            for kind, v, bar in (("buys", r["wn"], ALERT_BUYS_1H), ("usd", r["wusd"], ALERT_USD_1H), ("one", r["wbig"], ALERT_ONE_BUY)):
                level = -1
                while v >= bar * STEP ** (level + 1):
                    level += 1
                top = self.db.execute("SELECT max(level) FROM alerts WHERE id=? AND kind=?", (r["id"], kind)).fetchone()[0]
                if level > (-1 if top is None else top):   # (again only at three times its last)
                    self.db.execute("INSERT INTO alerts VALUES(?,?,?,?,?)", (r["id"], kind, level, now, v))

    def prune(self):
        now = time.time()
        self.db.execute("DELETE FROM seen WHERE ts<?", (now - 8 * 3600,))
        self.db.execute("DELETE FROM buckets WHERE b<?", (now - 25 * 3600,))
        self.db.execute("DELETE FROM combos WHERE logged=0 AND last_ts<?", (now - 25 * 3600,))
        self.db.execute("DELETE FROM legs WHERE ts<?", (now - 45 * 86400,))
        self.db.execute("DELETE FROM alerts WHERE ts<?", (now - 30 * 86400,))

    def said(self):
        q = lambda s: self.db.execute(s).fetchone()[0]   # noqa: E731
        side = ", ".join(f"{len(v)} {str(k).replace('SIDE_', '').lower()} at a middle {statistics.median(v):.2f}" for k, v in self.tally.items() if v)
        print(f"fills: {side or 'none'}; {q('SELECT count(*) FROM combos')} parlays, {q('SELECT count(*) FROM combos WHERE tk IS NOT NULL')} with their legs, "
              f"{q('SELECT count(*) FROM combos WHERE logged=1')} logged, {q('SELECT count(*) FROM combos WHERE logged=1 AND settle IS NOT NULL')} ended; "
              f"read to {time.time() - self.get('through'):.0f} s ago", file=sys.stderr, flush=True)

    # -- the answer --
    def publish(self, error=""):
        combos, legs = {}, {}

        def put(c):
            if c["sym"] not in combos:
                tk = c["tk"].split(",")
                info = [self.leg(x.lstrip("-")) for x in tk]
                legs.update({x: {k: i.get(k) for k in ("sport", "game", "starts", "player", "stat", "line") if i.get(k) is not None} for x, i in zip(tk, info) if i})
                for x in tk if c["settle"] is None else ():   # (a leg already over: 1 its side won, 0 it lost)
                    r = self.db.execute("SELECT settle FROM legs WHERE slug=?", (x.lstrip("-"),)).fetchone()
                    if r and r["settle"] is not None and x in legs:
                        legs[x]["won"] = 1 - r["settle"] if x[0] == "-" else r["settle"]
                L = [{"text": i["no" if x[0] == "-" else "yes"], "lg": i["lg"]} if i else {"text": x, "lg": ""} for x, i in zip(tk, info)]
                combos[c["sym"]] = dict({"book": "poly", "title": " · ".join(x["text"] for x in L), "L": L, "who": [(i or {}).get("player") or "" for i in info], "tk": c["tk"],
                                         "legs": len(tk), "misses": 0, "price": c["price"], "n": c["n"], "usd": round(c["usd"]), "pays": round(c["k"]), "big": round(c["big"]), "first": int(c["first_ts"]), "last": int(c["last_ts"])},
                                        **({"st": sorted({i["starts"] // 1000 for i in info if i and i.get("starts")})} if c["settle"] is None else {"settle": c["settle"], "settled": int(c["settled_ts"])}))
            return c["sym"]
        lists = {}
        for name, rows in self.top().items():
            lists[name], a, b = [], 0, 0   # the top 40, and the top 40 with no game started (as tracker.ts topOf)
            for r in rows:
                c = self.db.execute("SELECT * FROM combos WHERE id=?", (r["id"],)).fetchone()
                if c["tk"] is None:
                    continue
                pre = not any(((self.leg(x.lstrip("-")) or {}).get("starts") or 9e15) <= time.time() * 1000 for x in c["tk"].split(","))
                if a < 40 or (pre and b < 40):
                    a, b = a + 1, b + pre
                    lists[name].append([put(c), r["wn"], round(r["wusd"]), round(r["wk"]), round(r["wbig"])])
        S = "FROM combos WHERE logged=1 AND tk IS NOT NULL AND settle IS NOT NULL"
        total = dict(self.db.execute(f"SELECT count(*) n, coalesce(sum(settle>0),0) won, coalesce(sum(usd),0) usd, coalesce(sum(k*settle),0) paid {S}").fetchone())
        total["open"] = self.db.execute("SELECT count(*) FROM combos WHERE logged=1 AND settle IS NULL").fetchone()[0]
        out = {"at": int(time.time()), "through": int(self.get("through")), "started": int(self.get("started")), "gaps": int(self.get("gap_at") > time.time() - 86400), "error": error, "lists": lists, "total": total,
               "settled": [put(c) for c in self.all(f"SELECT * {S} ORDER BY settled_ts DESC LIMIT 100")],
               "won": [put(c) for c in self.all(f"SELECT * {S} AND settle>0 ORDER BY k*settle DESC LIMIT 30")],
               "alerts": [{"t": put(a), "kind": a["kind"], "level": a["level"], "ts": int(a["at"]), "value": round(a["value"])}
                          for a in self.all("SELECT c.*, a.kind, a.level, a.ts at, a.value FROM alerts a JOIN combos c ON c.id=a.id ORDER BY a.ts DESC LIMIT 60")], "combos": combos, "legs": legs}
        path = os.path.join(novig.live_dir(), "poly_combos.json")
        with open(path + ".tmp", "w") as f:
            json.dump(out, f, separators=(",", ":"))
        os.replace(path + ".tmp", path)
        return out

    def one(self):
        errs = []
        for name in ("trades", "names", "results", "alerts"):
            try:
                getattr(self, name)()
            except P.Refused as e:
                errs.append(f"the key was refused ({e})")
                break
            except Exception as e:  # noqa: BLE001  one step's trouble is said, and the next pass goes on from the same place
                errs.append(f"{name}: {type(e).__name__ if not isinstance(e, RuntimeError) else ''} {e}".replace("  ", " ")[:200])
        if errs != getattr(self, "errs", []):
            print("; ".join(errs) or "reading again", file=sys.stderr, flush=True)
        self.errs = errs
        out = self.publish("; ".join(errs))
        if time.time() > self.hour:
            self.hour = time.time() + 3600
            self.said()
            self.prune()
            self.tally = {}
        return out


if __name__ == "__main__":
    T = Track()
    if "--once" in sys.argv:
        print(json.dumps(T.one()))
        T.said()
        sys.exit(0)
    parent = os.getppid()
    while os.getppid() == parent:   # (the server gone: this goes too)
        T.one()
        time.sleep(POLL_S)
