#!/usr/bin/env python3
"""Can Kalshi's and Polymarket's parlay bettors be told apart? A test that only listens (Max, 12-31: "Are you able to see who bet
these?", then "Yes. Let's see how close we can get it" and "And poly. Both").

  python3 combo_ids.py --stream   # as server.js runs it, for COMBO_IDS_HOURS from its first start, then never again
  python3 combo_ids.py --report   # what it has so far, off its files
  python3 combo_ids.py --list     # every big bettor: bets, dollars, profit, pending (the Bettors page, server.js /api/bettors)
  python3 combo_ids.py --who kalshi 43fc3733603f4830   # one ID's bets, each with its legs and how they ended
  python3 combo_ids.py --combo kalshi KXMVE...   # who bet one parlay (the Parlays tab, a parlay tapped open)
  python3 combo_ids.py --read communications '{"shard_factor":4,"shard_key":0}'   # one of Kalshi's connections, read and passed on: --stream starts its own

Whoever wants a combo's price sends a request, and the book passes it on to others signed in, with an anonymous ID of the sender: Kalshi's
"communications" channel (rfq_created, rfq_deleted: creator_id), Polymarket US's SUBSCRIPTION_TYPE_RFQ (rfqCreated, rfqClosed:
rfqCreatorUserId; its docs do not say whether an account that makes no quotes is sent other people's: the count tells). The trades (Kalshi's "trade"
channel, Polymarket's rfqTrade) carry no ID. So a bet is given to an ID by its market, its time and its size.

The time does most of it (12-31, off the misses the first hour logged; Max: "Why can't we match more??"). Kalshi closes a request 0.00 to 0.03 seconds AFTER its bet prints, in
nearly all the bets looked at whose sender it reveals. Polymarket closes one when a quote is picked, and the bet prints once the maker has had its last look: 1, 2 or 3 seconds and
a bit later. So only the requests closed in that moment are asked about (WINDOW), and the size tells those apart: a request can be filled for less than it asked for, never for
more. One request is often filled by several makers in the same moment: that is one bet.

Kalshi's hidden senders are the test of the matching. One shows as HIDDEN, the same ID for them all, and is never counted as a bettor. But
when a hidden request ends in a bet, Kalshi's docs say everybody else is sent the sender's normal ID on its rfq_deleted, and the placeholder when it
ends without one. So for those Kalshi itself says which became bets: how many are given to the right ID ("right"), to another ("wrong"), to nobody
as several could be it ("many") or none fits ("size"), and how many of those that did not become a bet have one in their moment all the same ("by chance"). Polymarket has no such
thing. For both, each bet is tried again a moment that cannot be its own (SHIFT): how often that finds somebody is how often a match is luck ("luck").

The Bettors page (Max, 12-31: "Then let me click into a id and see what they have bet/pending"): each bet's legs are kept off its request, and
Legs asks how each leg ended, not each combo (a day has far fewer legs than combos). A bet's result is its legs': lost once more of them are than it allows.
Somebody selling out asks for a price too, so a sale is matched the same way, and kept with its contracts below zero.

What is kept (12-31, the first two minutes: 280,000 requests and 4,400 bets a minute on Kalshi, 54,000 IDs): every bet is counted and added to its ID's
total ("tally"), but only a big bettor's bets are kept with their legs ("kept"): anyone from a single bet of COMBO_IDS_BIG_BET ($1,000)
on, the smaller bets after it too, so a record is whole; and us. How long an ID lasts is measured on one ID in 16, picked by the ID itself ("seen").

What a big bettor asks a price for is kept too, bet or not (Max, 1-1: "I want to make track everything possible about them"): one row a parlay and half
hour in combo_asks_<book>.db ("ask"): its legs, how often it was asked, the dollars or contracts of each time, and how long the longest stood open. The hour
before somebody's first $1,000 bet as well, for requests of $250 or 500 contracts on. The odds they were offered go only to them and the maker, so those are
not here. Past COMBO_ASKS_MB the oldest go. One who sent a request hidden is nobody's until it is a bet. And a bet has the makers' parts of it ("fills"), the
seconds its request stood open ("held") and whether its sender was hidden until it was one ("hid").

Each of Kalshi's connections is read by a process of its own (--read), which does nothing else (Max, 12-31: "Could we put in 2 readers?"). In one process with
the matching a reader got under 2,000 messages a second whenever anything else ran, where Kalshi sent 4,000, and Kalshi cut it off ("Subscription buffer
overflow"): that night about 20 bets of $1,000+ came while nobody listened. A bet of $1,000+ with no request heard is looked up after (Lookup).

It reads our own ID (the same all day or not), the legs' markets, and the closed requests and trades of a big bet's parlay, and sends nothing but "subscribe" and the answer to a heartbeat: no request, quote or order is in
this file. IDs stay as the book sends them: nothing here looks for a name.

Kept in combo_ids_<book>.db (NBA_DATA_DIR), so a redeploy carries on; the minutes it was not listening are counted ("missed"). Near COMBO_IDS_MB (100)
the oldest settled bets become one line of totals an ID ("old"), and after COMBO_IDS_DAYS (3) any settled bet does; past it no more bets are kept, and it goes on counting. The report is combo_ids.json in novig.live_dir() and, every ten minutes, in the log.
"""
import base64
import collections
import hashlib
import json
import os
import re
import select
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import novig  # noqa: E402  live_dir
from novig_live import WS, Closed, UpgradeRefused, now_ms  # noqa: E402  (the feeds' websocket client)

KALSHI_URL = os.environ.get("KALSHI_WS_URL") or "wss://external-api-ws.kalshi.com/trade-api/ws/v2"
POLY_URL = os.environ.get("POLY_PRIVATE_WS_URL") or "wss://api.polymarket.us/v1/ws/private"
HIDDEN = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"   # (the SHA-256 of nothing)


def _env(k, d):
    try:
        return float(os.environ.get(k) or d)
    except ValueError:
        return float(d)


HOURS, MAX_MB, SHARDS = _env("COMBO_IDS_HOURS", 0), _env("COMBO_IDS_MB", 100), max(1, int(_env("COMBO_IDS_SHARDS", 4)))
# a request's close less its bet's time, in seconds, and the least part of a request a bet can be there: where a bet's own is (the next
# only when the one before has nobody). Kalshi closes it 0.006 to 0.016 s after the bet, however little of it was filled (12-31: $0.95 of
# $5, by its own word), so there the moment says it, not the size.
WINDOW = {"kalshi": [(0.003, 0.02, 0.005), (-0.003, 0.06, 0.05), (0.06, 0.3, 0.5)], "poly": [(-3.8, -0.95, 0.9)]}
NEAR = {"kalshi": (-0.003, 0.06), "poly": (-3.8, -0.95)}   # (for the test against Kalshi's word)
SHIFT = {"kalshi": 2.0, "poly": 4.6}       # and that moved, for the test of luck
FITS = {"kalshi": (0.97, 1.02), "poly": (0.955, 1.015)}   # the part of a request that is all of it (Polymarket's fills run to 3.5% under)
SAME_S = 0.004                             # trades of one market this close are one bet, filled by several makers
QUIET_S = 120.0                            # a connection up this long with no request or trade on it is made again (12-31: Polymarket's went on with heartbeats alone)
WAIT_S, KEEP_S = 15.0, 40.0                # a bet is matched this long after it; bets and requests are forgotten after
LEGS_MAX = 150000                          # markets whose legs are remembered until a bet on them
# A bettor's ended bets are kept 3 days, then they are one line of totals (Max, 1-2: "Actually keep 3 days. I like that."). One not decided yet is kept however old. 0: only when short of room.
KEEP_DAYS = _env("COMBO_IDS_DAYS", 3)
BIG_BET = _env("COMBO_IDS_BIG_BET", 1000)     # (Max, 12-31: "Keep over $1k single bet. I don't care about $100 guys")
# The next person's buy of the same parlay after one of theirs, for "If you'd copied them" (bettor_fv.py): from the seconds it takes to tap a bet in, to half an hour on, and not a tiny one
NEXT_S, NEXT_USD = (30, 1800), 50
NEAR_SURE = 0.95                           # a bet at this price or more (1.05x or shorter) counts in no total and makes nobody big (12-31: $2,500 at 1.00x, 15 times, on games already over)
SAMPLE, TALLY_MAX = 16, 400000             # one ID in so many is timed; the IDs whose dollars are added up at most (the longest quiet go first)
OPEN_MAX = 100000                          # hidden requests held open at most (one never closed is forgotten, the oldest first)
FEE = 0.07
READ_MAX = 100000                          # messages a reader holds for us at most; past it we are too far behind, and it starts again
READ_S = 30.0                              # a reader silent this long (it sends a mark every second) is ended and started again
PROVED, LOOK_S = 20, 300                   # a looked-up ID is used once so many known bets came back right and none wrong; a request is that many seconds before its bet at most
LOOK_NEAR = 2.0                            # and, where Kalshi's list says when a request was last changed (its close), that is within so many seconds of the bet
# The price requests of the bettors kept (Max, 1-1: "I want to make track everything possible about them"), in a file of their own, combo_asks_<book>.db: one row a parlay they asked
# about, asked again within ASK_GAP seconds the same row. Past ASKS_MB the oldest go; a bot has ASKS_A_DAY rows a day. Somebody's larger requests are remembered for an hour, so that
# the ones before their first $1,000 bet are there too.
ASKS_MB = {"kalshi": _env("COMBO_ASKS_MB", 300), "poly": _env("COMBO_ASKS_MB", 300) / 3}
ASK_GAP, ASKS_A_DAY, EARLY_S, EARLY_MAX, EARLY_USD, EARLY_K = 1800, 400, 3600, 40000, 250, 500
MADE_MAX = 60000                           # requests whose moment is remembered until they close
GAMES_S, LIVE_LEG_S = 600, 420
SOON_S, POLY_AGAIN_S = 1500, 3600   # (a set, a quarter or a table tennis match can be over 25 minutes in; a Polymarket start can move, so it is read again each hour)
LEGS_A_MIN = {"kalshi": 800, "poly": 25}   # (Kalshi's are read 40 a request)


def _poly():
    import scan_polymarket
    return scan_polymarket


def secs(s):
    """An ISO time as seconds, with its fraction."""
    m = re.search(r"\.(\d+)", s)
    return _poly()._ms(s) / 1000 + (float("0." + m.group(1)) if m else 0.0)


def f(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def key_of(cid):
    """An ID as kept here: Kalshi's own first 16 characters (it is a hash), a hash of any other (Polymarket's may begin alike)."""
    return cid[:16] if len(cid) == 64 else hashlib.sha256(cid.encode()).hexdigest()[:16]


def num(key):
    """An ID's 16 characters as the whole number SQLite keeps in 8 bytes, and hexed() back."""
    return int(key, 16) - (1 << 63)


def hexed(n):
    return f"{n + (1 << 63):016x}"


def size_of(req, k, usd, fee):
    """What part of a request a bet of k contracts fills: 1.0 is all of it. A request is for contracts, or for dollars with
    Kalshi's fee in them or (target_cost_excludes_fees) not: the nearer of the two to 1. Whole contracts that one more would take past
    the dollars are all of it too (Max, 12-31: "Let's fix the rounding. Mine does that. I ask for $100 and get $99.84")."""
    if req["k"]:
        return k / req["k"]
    if req["usd"]:
        if k >= 1 and abs(k - round(k)) < 1e-6 and any(k * c <= req["usd"] + 0.01 < (k + 1) * c for c in ((usd + fee) / k, usd / k)):
            return 1.0
        return min((usd + fee) / req["usd"], usd / req["usd"], key=lambda r: abs(r - 1))
    return 0.0


class Recorder:
    def __init__(self, path, book="kalshi"):
        self.book = book
        self.prefix = "KXMVE" if book == "kalshi" else _poly().COMBO_PREFIX
        self.lock = threading.RLock()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.path = path
        self.db.executescript("""PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
          CREATE TABLE IF NOT EXISTS state(k TEXT PRIMARY KEY, v TEXT);
          CREATE TABLE IF NOT EXISTS seen(id INTEGER PRIMARY KEY, req INTEGER, first INTEGER, last INTEGER, hours TEXT);
          CREATE TABLE IF NOT EXISTS tally(id INTEGER PRIMARY KEY, bets INTEGER, usd REAL, first INTEGER, last INTEGER, big INTEGER);
          CREATE TABLE IF NOT EXISTS kept(id INTEGER, ts INTEGER, k REAL, price REAL, ticker TEXT, legs TEXT, misses INTEGER);
          CREATE INDEX IF NOT EXISTS kept_id ON kept(id);
          CREATE INDEX IF NOT EXISTS kept_ticker ON kept(ticker);
          CREATE TABLE IF NOT EXISTS next(id INTEGER, ticker TEXT, ts INTEGER, at INTEGER, k REAL, price REAL, PRIMARY KEY(id, ticker)) WITHOUT ROWID;
          CREATE TABLE IF NOT EXISTS lost(ts INTEGER, ticker TEXT, usd REAL, how TEXT);
          CREATE INDEX IF NOT EXISTS lost_ticker ON lost(ticker);
          CREATE TABLE IF NOT EXISTS old(id INTEGER PRIMARY KEY, bets INTEGER, won INTEGER, risked REAL, profit REAL, sold INTEGER NOT NULL DEFAULT 0);
          CREATE TABLE IF NOT EXISTS legs(n INTEGER PRIMARY KEY, tk TEXT UNIQUE, title TEXT, no TEXT, lg TEXT, start INTEGER, settle REAL, due INTEGER DEFAULT 0);
          CREATE INDEX IF NOT EXISTS legs_due ON legs(due) WHERE settle IS NULL;""")
        self.from_first()
        # how sure a kept bet's ID is: the other IDs with a request closed in its moment, the part of the request it filled, the seconds between the two
        if not any(c[1] == "others" for c in self.db.execute("PRAGMA table_info(kept)")):
            self.db.executescript("ALTER TABLE kept ADD COLUMN others INTEGER; ALTER TABLE kept ADD COLUMN part REAL; ALTER TABLE kept ADD COLUMN dt REAL;")
        if not any(c[1] == "sold" for c in self.db.execute("PRAGMA table_info(old)")):   # (the bets cashed out before the end: neither won nor lost)
            self.db.executescript("ALTER TABLE old ADD COLUMN sold INTEGER NOT NULL DEFAULT 0;")
        # the first hour's rule was wrong too often to build on: its bets and counts go (the IDs' own times, "seen", stay)
        if not self.db.execute("SELECT 1 FROM state WHERE k='rule'").fetchone():
            self.db.executescript("DELETE FROM tally; DELETE FROM kept; DELETE FROM old; DELETE FROM legs; INSERT INTO state VALUES('rule','2');")
            n = json.loads((self.db.execute("SELECT v FROM state WHERE k='n'").fetchone() or ["{}"])[0])
            n = {k: v for k, v in n.items() if k in ("requests", "hidden", "in_batch", "no_id", "our_ids", "missed_s", "gaps")}
            self.db.execute("INSERT OR REPLACE INTO state VALUES('n',?)", (json.dumps(n),))
            self.db.execute("INSERT OR REPLACE INTO state VALUES('since',?)", (str(time.time()),))
            self.db.commit()
        self.legs = {t: n for n, t in self.db.execute("SELECT n, tk FROM legs")}
        self.last_leg = max(self.legs.values(), default=0)
        # (kept.legs: a combo's legs by their number in "legs", "-" before a No, as "12,-45"; misses: how many may lose while it still pays)
        self.legs_of, self.new_legs, self.new_lost = collections.OrderedDict(), [], []   # an open request's market -> (its legs, misses)
        st = dict(self.db.execute("SELECT k, v FROM state"))
        self.n = collections.Counter(json.loads(st.get("n", "{}")))
        self.started = float(st.get("started") or 0) or time.time()
        self.last = float(st.get("last") or 0)
        # an ID's number: [requests, first, last, the hours seen (a bit each)] for one in SAMPLE and the big; [bets, $, first, last, big] for all with a bet
        self.ids = {r[0]: [r[1], r[2], r[3], int(r[4])] for r in self.db.execute("SELECT * FROM seen")}
        self.who = {r[0]: list(r[1:]) for r in self.db.execute("SELECT * FROM tally")}
        self.open, self.dirty, self.fresh, self.new_bets = collections.OrderedDict(), set(), set(), []   # (dirty: of ids; fresh: of who)
        self.closed, self.trades, self.told = {}, {}, []      # market -> the last minute's; the closes Kalshi says are, or are not, a bet
        self.pruned = 0
        self.db.execute("INSERT OR IGNORE INTO state VALUES('next_from',?)", (str(time.time()),))   # (no buy after theirs was looked for before this)
        self.db.commit()
        if not any(c[1] == "tries" for c in self.db.execute("PRAGMA table_info(lost)")):   # (how often Lookup has asked about it)
            self.db.executescript("ALTER TABLE lost ADD COLUMN tries INTEGER NOT NULL DEFAULT 0;")
        self.wait, self.new_next, self.swept = {}, [], 0.0   # a parlay -> {who bought it in the last half hour: when first}; what the next one paid
        for i, tk, ts in self.db.execute("SELECT id, ticker, min(ts) FROM kept WHERE k>0 AND price<? GROUP BY id, ticker HAVING min(ts)>? AND NOT EXISTS (SELECT 1 FROM next WHERE next.id=kept.id AND next.ticker=kept.ticker)",
                                         (NEAR_SURE, time.time() - NEXT_S[1])).fetchall():
            self.wait.setdefault(tk, {})[i] = ts
        self.up, self.full, self.said, self.me = {}, False, "", st.get("me") or ""
        if not any(c[1] == "fills" for c in self.db.execute("PRAGMA table_info(kept)")):   # (the makers' parts it was filled in, the seconds its request was open, and whether the sender hid until it was a bet)
            self.db.executescript("ALTER TABLE kept ADD COLUMN fills INTEGER; ALTER TABLE kept ADD COLUMN held REAL; ALTER TABLE kept ADD COLUMN hid INTEGER;")
        if not any(c[1] == "asked" for c in self.db.execute("PRAGMA table_info(legs)")):   # (1: a leg only asked about, no bet on it)
            self.db.executescript("ALTER TABLE legs ADD COLUMN asked INTEGER NOT NULL DEFAULT 0;")
        if not any(c[1] == "game" for c in self.db.execute("PRAGMA table_info(legs)")):   # (who plays, in Kalshi's words: "Arizona at Iowa St.")
            self.db.executescript("ALTER TABLE legs ADD COLUMN game TEXT;")
        if not any(c[1] == "done" for c in self.db.execute("PRAGMA table_info(old)")):   # (1-2: a record in parlays; what was folded before has only its bets counted)
            self.db.executescript("".join(f"ALTER TABLE old ADD COLUMN {c} INTEGER NOT NULL DEFAULT 0; " for c in ("done", "hit", "out", "up")) + "UPDATE old SET done=bets, hit=won, out=sold;")
        if not any(c[1] == "best" for c in self.db.execute("PRAGMA table_info(old)")):   # (the best one over, for the grade: 1-2)
            self.db.executescript("ALTER TABLE old ADD COLUMN best REAL NOT NULL DEFAULT 0;")
        self.only_asked, self.bet_on = {n for n, in self.db.execute("SELECT n FROM legs WHERE asked=1")}, []
        self.asks_path = asks_path(path)
        self.adb = sqlite3.connect(self.asks_path, check_same_thread=False)
        self.adb.executescript("""PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
          CREATE TABLE IF NOT EXISTS ask(id INTEGER, ticker TEXT, legs TEXT, misses INTEGER, first INTEGER, last INTEGER, n INTEGER, sizes TEXT, secs REAL, PRIMARY KEY(id, ticker, first)) WITHOUT ROWID;
          CREATE INDEX IF NOT EXISTS ask_last ON ask(last);""")
        now = time.time()
        self.asks, self.asked_, self.ask_done, self.early, self.made = {}, set(), [], collections.OrderedDict(), collections.OrderedDict()   # (id, market) -> its row now; those to save; an ID not kept yet -> {market: row}; request -> when
        for i, tk, legs, misses, first, last, n, sizes, secs_ in self.adb.execute("SELECT * FROM ask WHERE last>?", (now - ASK_GAP,)):
            self.asks[i, tk] = {"first": first, "last": last, "n": n, "sizes": json.loads(sizes), "secs": secs_, "legs": legs, "misses": misses}
        self.ask_day = [int(now // 86400), collections.Counter({i: n for i, n in self.adb.execute("SELECT id, count(*) FROM ask WHERE first>=? GROUP BY id", (now // 86400 * 86400,))})]

    # -- what Kalshi sends
    def from_first(self):
        """The first day's first file, which kept every ID and every bet: what is still used of it is moved, the rest goes."""
        if not self.db.execute("SELECT 1 FROM sqlite_master WHERE name='ids'").fetchone():
            return
        for i, req, _won, bets, usd, first, last, b1, b2, hours in self.db.execute("SELECT * FROM ids").fetchall():
            if num(i) % SAMPLE == 0:
                self.db.execute("INSERT OR REPLACE INTO seen VALUES(?,?,?,?,?)", (num(i), req, first, last, hours))
            if bets:
                self.db.execute("INSERT OR REPLACE INTO tally VALUES(?,?,?,?,?,0)", (num(i), bets, usd, b1, b2))
        self.db.commit()
        self.db.executescript("DROP TABLE ids; DROP TABLE bets; DROP TABLE combos; DELETE FROM legs; VACUUM;")

    def seen(self, key, t):
        i = num(key)
        if i % SAMPLE and not (i in self.who and self.who[i][4]):
            return
        r = self.ids.get(i)
        if r is None:
            r = self.ids[i] = [0, int(t), int(t), 0]
        r[0] += 1
        r[2] = int(t)
        r[3] |= 1 << max(0, int((t - self.started) // 3600))
        self.dirty.add(i)

    def created(self, m, t):
        tk = str(m.get("market_ticker") or "")
        if not tk.startswith(self.prefix) or not m.get("id"):
            return
        cid = str(m.get("creator_id") or "")
        with self.lock:
            self.n["requests"] += 1
            if m.get("rfq_batch_id"):
                self.n["in_batch"] += 1
            hid = cid == HIDDEN
            if hid:
                self.n["hidden"] += 1
            elif not cid:
                self.n["no_id"] += 1
            else:
                self.seen(key_of(cid), t)
            if hid:
                self.open[m["id"]] = True
                self.made[m["id"]] = (t, None, tk)   # (whose it is shows if it ends in a bet)
            self.heard(tk, m)
            if cid and not hid:
                self.ask(num(key_of(cid)), tk, m, t)
            if len(self.open) > OPEN_MAX:
                self.open.popitem(last=False)

    def ask(self, i, tk, m, t):
        """A request by somebody whose bets are kept, or a larger one of anybody's: when, how big, how often."""
        k, usd, w = f(m.get("contracts_fp")), f(m.get("target_cost_dollars")), self.who.get(i)
        big = bool(w and w[4])
        if not big and usd < EARLY_USD and k < EARLY_K:
            return
        self.made[m["id"]] = (t, i, tk)
        if len(self.made) > MADE_MAX:
            self.made.popitem(last=False)
        if big:
            r = self.asks.get((i, tk))
            if r is None or t - r["last"] > ASK_GAP:
                if r is not None and (i, tk) in self.asked_:   # (the time before, not saved yet)
                    self.ask_done.append((i, tk, r))
                day = int(t // 86400)
                if day != self.ask_day[0]:
                    self.ask_day = [day, collections.Counter()]
                if self.ask_day[1][i] >= ASKS_A_DAY:
                    self.n["asks_over"] += 1
                    return
                self.ask_day[1][i] += 1
                r = self.asks[i, tk] = {"first": int(t), "last": t, "n": 0, "sizes": [], "secs": 0.0, "legs": None, "misses": 0}
            self.asked_.add((i, tk))
        else:
            E = self.early.get(i)
            if E is None:
                E = self.early[i] = {}
                if len(self.early) > EARLY_MAX:
                    self.early.popitem(last=False)
            self.early.move_to_end(i)
            r = E.get(tk)
            if r is None or t - r["last"] > ASK_GAP:
                if r is None and len(E) >= 40:
                    del E[min(E, key=lambda x: E[x]["last"])]
                r = E[tk] = {"first": int(t), "last": t, "n": 0, "sizes": [], "secs": 0.0, "legs": None, "misses": 0}
        r["last"] = max(t, r["last"])
        r["n"] += 1
        size = ["k", k] if k else ["usd", round(usd, 2)]
        had = next((x for x in r["sizes"] if x[:2] == size), None)
        if had:
            had[2] += 1
        elif len(r["sizes"]) < 8:
            r["sizes"].append(size + [1])
        elif size[1] > min(x[1] for x in r["sizes"]):   # (the eight largest)
            r["sizes"][min(range(8), key=lambda j: r["sizes"][j][1])] = size + [1]
        if r["legs"] is None and tk in self.legs_of:
            r["of"] = self.legs_of[tk]   # (numbered once it is saved: a leg gets a number only if somebody kept asked for it)

    def now_big(self, i):
        """Their first $1,000 bet: what they asked for in the hour before it is kept too."""
        day = self.ask_day[1]
        for tk, r in (self.early.pop(i, None) or {}).items():
            if time.time() - r["last"] <= EARLY_S and (i, tk) not in self.asks and day[i] < ASKS_A_DAY:
                day[i] += 1
                self.asks[i, tk] = r
                self.asked_.add((i, tk))

    def ask_rows(self):
        """The requests to save, their legs numbered: before the bets' file is saved, which has the numbers."""
        rows = []
        for i, tk, r in self.ask_done + [(i, tk, self.asks[i, tk]) for i, tk in self.asked_]:
            if r["legs"] is None and r.get("of"):
                r["legs"], r["misses"] = self.by_number(*r.pop("of"), asked=True)
            rows.append((i, tk, r["legs"], r["misses"], r["first"], int(r["last"]), r["n"], json.dumps(r["sizes"], separators=(",", ":")), round(r["secs"], 1)))
        self.ask_done, self.asked_ = [], set()
        return rows

    def save_asks(self, rows):
        with self.adb:
            self.adb.executemany("INSERT OR REPLACE INTO ask VALUES(?,?,?,?,?,?,?,?,?)", rows)
            if self.asks_mb() > ASKS_MB[self.book]:
                self.adb.execute("DELETE FROM ask WHERE last<=(SELECT last FROM ask ORDER BY last LIMIT 1 OFFSET (SELECT count(*)/8 FROM ask))")
        old = time.time() - ASK_GAP
        for key in [key for key, r in self.asks.items() if r["last"] < old and key not in self.asked_]:
            del self.asks[key]
        while self.early:
            i, E = next(iter(self.early.items()))
            if max(r["last"] for r in E.values()) > time.time() - EARLY_S:
                break
            del self.early[i]

    def asks_mb(self):
        q = lambda k: self.adb.execute("PRAGMA " + k).fetchone()[0]   # noqa: E731
        return (q("page_count") - q("freelist_count")) * q("page_size") / 1e6

    def heard(self, tk, m):
        """A market's legs, kept until a bet on it."""
        if m.get("mve_selected_legs"):
            if tk not in self.legs_of:
                self.legs_of[tk] = (tuple(sys.intern(("-" if x.get("side") == "no" else "") + str(x.get("market_ticker"))) for x in m["mve_selected_legs"]), int(m.get("allowed_leg_misses") or 0))
            self.legs_of.move_to_end(tk)
            if len(self.legs_of) > LEGS_MAX:
                self.legs_of.popitem(last=False)

    def deleted(self, m, t):
        tk = str(m.get("market_ticker") or "")
        if not tk.startswith(self.prefix):
            return
        cid = str(m.get("creator_id") or "")
        with self.lock:
            hid = self.open.pop(m.get("id"), None)   # None: not hidden, or made before we listened
            made = self.made.pop(m.get("id"), None)
            if made:
                r = self.asks.get(made[1:]) or self.early.get(made[1], {}).get(tk)
                if r:   # (the longest one of theirs was open)
                    r["secs"] = max(r["secs"], t - made[0])
            if not cid:
                return
            # Kalshi's own word on a hidden one: its placeholder, no bet; its real ID, a bet.
            sure = 0 if cid == HIDDEN else 1 if hid else None
            if sure is not None:
                self.n["hidden_bet" if sure else "hidden_no_bet"] += 1
            c = {"t": t, "id": key_of(cid), "sure": sure, "k": f(m.get("contracts_fp")), "usd": f(m.get("target_cost_dollars")), "got": False, "held": round(t - made[0], 1) if made else None}
            self.closed.setdefault(tk, []).append(c)
            if sure is not None:
                self.told.append((tk, c))

    def trade(self, m, t):
        tk = str(m.get("market_ticker") or "")
        if not tk.startswith(self.prefix):
            return
        k, p = f(m.get("count_fp")), f(m.get("yes_price_dollars"))
        with self.lock:
            sell = m.get("taker_outcome_side", m.get("taker_side")) == "no"   # (somebody selling out, as in tracker.ts)
            ts, fee = self.trades.setdefault(tk, []), k * (FEE * p * (1 - p) if self.book == "kalshi" else _poly().fee(p))
            self.n["fills"] += 1
            for x in ts:
                if x["sell"] == sell and abs(x["t"] - t) <= SAME_S and not x["done"]:   # (another maker's part of the same bet)
                    x["k"], x["usd"], x["fee"], x["fills"] = x["k"] + k, x["usd"] + k * p, x["fee"] + fee, x["fills"] + 1
                    return
            ts.append({"t": t, "k": k, "usd": k * p, "fee": fee, "fills": 1, "sell": sell, "done": False, "how": "", "id": None})

    # -- which request a bet was
    def settle(self, now):
        with self.lock:
            for tk in list(self.trades):
                cs = self.closed.get(tk, ())
                for x in self.trades[tk]:
                    if not x["done"] and now - x["t"] >= WAIT_S:
                        x["done"] = True
                        self.match(tk, x, cs)
            wait, (lo, hi) = [], NEAR[self.book]
            for tk, c in self.told:
                if now - c["t"] < WAIT_S + 5:   # (after every bet near it is matched)
                    wait.append((tk, c))
                    continue
                xs = [x for x in self.trades.get(tk, ()) if lo <= c["t"] - x["t"] <= hi]
                if not c["sure"]:
                    self.n["chance"] += any(self.could(c, x) for x in xs)
                    continue
                hows = {"one" if x["how"] != "one" else "right" if x["id"] == c["id"] else "wrong" for x in xs if x["how"] == "one"} | {x["how"] for x in xs if x["how"] != "one"}
                what = next((h for h in ("right", "wrong", "many", "size", "none") if h in hows), "no_bet")
                self.n["told_" + what] += 1
                if what != "right" and self.n["eg_" + what] < 25:   # (why, for a look: sizes and seconds, no ID and no market)
                    self.n["eg_" + what] += 1
                    log(f"eg {self.book} revealed, {what}: asked {c['k']:g} contracts ${c['usd']:g}; bets (s, contracts, $, fee, fills, sale) "
                        + " ".join(f"({x['t'] - c['t']:.3f},{x['k']:g},{x['usd']:.2f},{x['fee']:.2f},{x['fills']},{int(x['sell'])})" for x in sorted(self.trades.get(tk, ()), key=lambda x: abs(x["t"] - c["t"]))[:5]))
            self.told = wait
            if now - self.pruned < 5 and now >= self.pruned:
                return
            self.pruned = now
            if now - self.swept > 300:
                self.swept = now
                self.wait = {tk: W for tk, W in self.wait.items() if any(ts and now - ts < NEXT_S[1] + 60 for ts in W.values())}
            for d in (self.trades, self.closed):
                for tk in list(d):
                    d[tk] = [x for x in d[tk] if now - x["t"] < KEEP_S]
                    if not d[tk]:
                        del d[tk]

    def could(self, c, x, least=0.005):
        """What part of request c bet x fills, or 0 where it cannot be it: too much, or too little."""
        r = size_of(c, x["k"], x["usd"], x["fee"])
        return r if least <= r <= FITS[self.book][1] else 0

    def pick(self, x, cs, shift=0.0):
        """(how, the request, the other IDs in its moment) bet x came from: "one" ID it can be, "many", "size" (some closed then, none it can be) or "none"."""
        how = "none"
        for lo, hi, least in WINDOW[self.book]:
            near = [(c, self.could(c, x, least)) for c in cs if c["sure"] != 0 and not c["got"] and lo <= c["t"] - x["t"] - shift <= hi]
            all_of_it = [(c, r) for c, r in near if r >= FITS[self.book][0]]
            for some in (all_of_it, [(c, r) for c, r in near if r]):
                if some:
                    return ("one" if len({c["id"] for c, _ in some}) == 1 else "many"), some[0][0], len({c["id"] for c, _ in near} - {some[0][0]["id"]})
            if near:
                how = "size"
        return how, None, 0

    def match(self, tk, x, cs):
        how, c, others = self.pick(x, cs)
        x["how"] = how
        if x["sell"]:
            self.n["sales"] += 1
            self.n["sales_" + how] += 1
        else:
            for a, v in (("bets", 1), ("usd", x["usd"])):
                self.n[a] += v
                self.n[a + "_" + how] += v
            self.n["luck"] += self.pick(x, cs, SHIFT[self.book])[0] == "one"
            big = x["usd"] >= BIG_BET and x["usd"] < NEAR_SURE * x["k"]
            self.n["thousand"] += big
            self.n["thousand_one"] += big and how == "one"
            if how != "one" and self.n["egs_" + how] < 40:
                self.n["egs_" + how] += 1
                asks = sorted(cs, key=lambda c: abs(c["t"] - x["t"]))
                log(f"eg {self.book} {how}: bet {x['k']:g} for ${x['usd']:.2f} fee {x['fee']:.2f} in {x['fills']}, asks here {len(asks)} (s, contracts, $, sure): "
                    + " ".join(f"({c['t'] - x['t']:.3f},{c['k']:g},{c['usd']:g},{'' if c['sure'] is None else c['sure']})" for c in asks[:6]))
        if how != "one":
            if not x["sell"] and big and not self.full:   # (a big bet nobody could be given: said on its parlay)
                self.new_lost.append((int(x["t"]), tk, x["usd"], how))
            return
        c["got"], x["id"] = True, c["id"]
        self.n["dt %.3f" % (c["t"] - x["t"]) if self.book == "kalshi" else "dt %.1f" % (c["t"] - x["t"])] += 1
        i = num(c["id"])
        for j, ts in list(self.wait.get(tk, {}).items()) if not x["sell"] and x["usd"] >= NEXT_USD else ():
            if ts and j != i and NEXT_S[0] <= x["t"] - ts <= NEXT_S[1]:
                self.new_next.append((j, tk, ts, int(x["t"]), x["k"], x["usd"] / x["k"]))
                self.wait[tk][j] = None   # (theirs has its one)
        w = self.who.get(i)
        if x["sell"] and not (w and w[4]):   # (a sale is of use only beside the bets kept)
            return
        if w is None:
            w = self.who[i] = [0, 0.0, int(x["t"]), 0, 0]
        if not x["sell"]:
            w[0] += 1
            w[1] += x["usd"]
            w[3] = int(x["t"])
            if big or c["id"] == (key_of(self.me) if self.me else ""):
                if not w[4]:
                    self.now_big(i)
                w[4] = 1
        self.fresh.add(i)
        if w[4]:
            self.n["big_bets"] += not x["sell"]
            if not self.full:
                if not x["sell"] and x["usd"] < NEAR_SURE * x["k"]:
                    self.wait.setdefault(tk, {}).setdefault(i, int(x["t"]))
                legs = self.legs_of.get(tk)
                self.n["no_legs"] += not legs
                self.new_bets.append((i, int(x["t"]), -x["k"] if x["sell"] else x["k"], x["usd"] / x["k"] if x["k"] else 0, tk, *self.by_number(*(legs or ((), 0))),
                                      others, round(self.could(c, x), 4), round(c["t"] - x["t"], 3), x["fills"], c["held"], 1 if c["sure"] else 0))

    def by_number(self, legs, misses, asked=False):
        """Legs as "kept" has them, each new one given its number."""
        out = []
        for x in legs:
            t = x.lstrip("-")
            if t not in self.legs:
                self.last_leg += 1
                self.legs[t] = self.last_leg
                self.new_legs.append((self.legs[t], t, int(asked)))
                if asked:
                    self.only_asked.add(self.legs[t])
            elif not asked and self.legs[t] in self.only_asked:   # (nobody had bet it: read after the bets' legs until now)
                self.only_asked.discard(self.legs[t])
                self.bet_on.append(self.legs[t])
            out.append(("-" if x[0] == "-" else "") + str(self.legs[t]))
        return ",".join(out) or None, misses

    def found(self, row, tk, x, key):
        """A big bet no request was heard for, now looked up (Lookup): theirs, and off the list of those given to nobody."""
        i = num(key)
        with self.lock:
            if not (self.who.get(i) or [0] * 5)[4]:
                self.now_big(i)
            w = self.who.setdefault(i, [0, 0.0, int(x["t"]), 0, 0])
            w[:] = [w[0] + 1, w[1] + x["usd"], min(w[2], int(x["t"])), max(w[3], int(x["t"])), 1]
            self.fresh.add(i)
            self.n["looked_up"] += 1
            self.n["big_bets"] += 1
            self.new_bets.append((i, int(x["t"]), x["k"], x["usd"] / x["k"], tk, None, 0, None, 1.0, None, None, None, None))   # (its legs are read off its market: Legs)
            self.db.execute("DELETE FROM lost WHERE rowid=?", (row,))
            self.db.commit()

    # -- kept, and said
    def save(self):
        with self.lock:
            asks = self.ask_rows()
            ids = [(i, *self.ids[i][:3], str(self.ids[i][3])) for i in self.dirty]
            who = [(i, *self.who[i]) for i in self.fresh]
            bets, legs, lost, self.new_lost, nexts, self.new_next = self.new_bets, self.new_legs, self.new_lost, [], self.new_next, []
            self.new_bets, self.new_legs, self.dirty, self.fresh = [], [], set(), set()
            bet_on, self.bet_on = self.bet_on, []
            state = {"n": json.dumps(self.n), "started": self.started, "last": self.last, "me": self.me}
            gone = []
            if len(self.who) > TALLY_MAX:
                gone = sorted((i for i, r in self.who.items() if not r[4]), key=lambda i: self.who[i][3])[:len(self.who) - TALLY_MAX * 7 // 8]
                self.n["quiet"] += len(gone)
                for i in gone:
                    del self.who[i]
            with self.db:
                self.db.executemany("INSERT OR REPLACE INTO seen VALUES(?,?,?,?,?)", ids)
                self.db.executemany("INSERT OR REPLACE INTO tally VALUES(?,?,?,?,?,?)", who)
                self.db.executemany("DELETE FROM tally WHERE id=?", ((i,) for i in gone))
                self.db.executemany("INSERT INTO legs(n,tk,asked) VALUES(?,?,?)", legs)
                self.db.executemany("UPDATE legs SET asked=0 WHERE n=?", ((n,) for n in bet_on))
                self.db.executemany("INSERT INTO kept(id,ts,k,price,ticker,legs,misses,others,part,dt,fills,held,hid) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", bets)
                self.db.executemany("INSERT OR IGNORE INTO next VALUES(?,?,?,?,?,?)", nexts)
                self.db.executemany("INSERT INTO lost(ts,ticker,usd,how) VALUES(?,?,?,?)", lost)
                self.db.executemany("INSERT OR REPLACE INTO state VALUES(?,?)", [(k, str(v)) for k, v in state.items()])
            self.save_asks(asks)   # (after the legs' numbers are on the disk: a number is never another leg's)
            if self.mb() > 0.85 * MAX_MB:
                self.fold()
            elif KEEP_DAYS and time.time() - getattr(self, "aged", 0) > 3600:   # (once an hour, and at start)
                self.aged = time.time()
                self.fold(before=self.aged - KEEP_DAYS * 86400)
            self.full = self.mb() > MAX_MB

    def mb(self):
        q = lambda k: self.db.execute("PRAGMA " + k).fetchone()[0]   # noqa: E731
        return (q("page_count") - q("freelist_count")) * q("page_size") / 1e6

    def fold(self, most=20000, before=None):
        """The oldest settled bets, made one line of totals an ID (with "before", only the parlays first bet before then); and the legs no bet has any more. A leg read as settled in the last ten minutes
        is not yet (its "due" is 20 minutes after it was read): bettor_fv.py counts the ended ones first, once a minute."""
        settle, by, gone = dict(self.db.execute("SELECT n, settle FROM legs WHERE settle IS NOT NULL AND due<=?", (time.time() + 600,))), {}, []
        held, seen = {}, {}   # (a parlay goes whole, its sales with its buys, so that what was cashed out counts as "totals" has it)
        for row, i, tk, k, p, legs, misses, ts in self.db.execute("SELECT rowid, id, ticker, k, price, legs, misses, ts FROM kept ORDER BY rowid"):
            h = held.get((i, tk))
            if not h:
                if len(gone) >= most or (before is not None and ts >= before):
                    continue
                if (legs, misses) not in seen:
                    seen[legs, misses] = ended(legs, misses, settle)
                if seen[legs, misses] is None:
                    continue
                h = held[i, tk] = [0.0, 0.0, 0.0, 0.0, 0, seen[legs, misses]]
            gone.append((row,))
            if k > 0 and p >= NEAR_SURE:
                continue
            j = 0 if k > 0 else 1
            h[j] += abs(k)
            h[2 + j] += abs(k) * p + (1, -1)[j] * fee_of(self.book, abs(k), p)
            h[4] += k > 0
        for (i, _), (bought, sold, paid, back, bets, v) in held.items():
            if bets:
                out, got = ended_as(bought, sold, paid, back, v)
                r = by.setdefault(i, [0, 0, 0.0, 0.0, 0, 0, 0, 0, 0, 0.0])
                for j, a in enumerate((0 if out else bets, 0 if out else bets * (v > 0), paid, got, bets if out else 0, not out, not out and v > 0, out, out and got > 0)):
                    r[j] += a
                r[9] = max(r[9], got)
        with self.db:
            self.db.executemany("INSERT INTO old(id,bets,won,risked,profit,sold,done,hit,out,up,best) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET bets=bets+excluded.bets, won=won+excluded.won, risked=risked+excluded.risked, profit=profit+excluded.profit, sold=sold+excluded.sold, done=done+excluded.done, hit=hit+excluded.hit, out=out+excluded.out, up=up+excluded.up, best=max(best, excluded.best)", [(i, *r) for i, r in by.items() if any(r)])
            self.db.executemany("DELETE FROM kept WHERE rowid=?", gone)
            self.db.execute("DELETE FROM next WHERE NOT EXISTS (SELECT 1 FROM kept WHERE kept.ticker=next.ticker AND kept.id=next.id)")
            used = {int(x.lstrip("-")) for legs, in self.db.execute("SELECT DISTINCT legs FROM kept WHERE legs<>''") for x in legs.split(",")}
            used |= {int(x.lstrip("-")) for legs, in self.adb.execute("SELECT DISTINCT legs FROM ask WHERE legs<>''") for x in legs.split(",")}
            idle = [(n, t) for t, n in self.legs.items() if n in settle and n not in used]
            self.db.executemany("DELETE FROM legs WHERE n=?", ((n,) for n, _ in idle))
            for n, t in idle:
                del self.legs[t]
                self.only_asked.discard(n)

    def report(self):
        with self.lock:
            n, me = self.n, num(key_of(self.me)) if self.me else None
            ids = [r for i, r in self.ids.items() if i % SAMPLE == 0 and i != me]
            old, mine = [r for r in ids if r[1] < time.time() - 6 * 3600], self.ids.get(me)
            b = [r for i, r in self.who.items() if i != me]
            pc = lambda a, d: round(100 * a / d, 1) if d else None   # noqa: E731
            return {
                "hours": round((time.time() - self.started) / 3600, 2), "missed_min": round(n["missed_s"] / 60, 1), "gaps": n["gaps"], "up": sum(self.up.values()), "why": self.said,
                "requests": n["requests"], "hidden_pct": pc(n["hidden"], n["requests"]), "in_batch": n["in_batch"], "no_id": n["no_id"],
                "ids": len(ids) * SAMPLE, "ids_timed": len(ids), "ids_2_hours_pct": pc(sum(bin(r[3]).count("1") > 1 for r in ids), len(ids)), "ids_old_6h": len(old), "back_6h_later_pct": pc(sum(r[2] - r[1] >= 6 * 3600 for r in old), len(old)),
                "bets": n["bets"], "usd": round(n["usd"]), "fills": n["fills"], **{"bets_" + h + "_pct": pc(n["bets_" + h], n["bets"]) for h in ("one", "many", "size", "none")},
                **{"usd_" + h + "_pct": pc(n["usd_" + h], n["usd"]) for h in ("one", "many", "size", "none")}, "luck_pct": pc(n["luck"], n["bets"]),
                "thousand": n["thousand"], "thousand_one_pct": pc(n["thousand_one"], n["thousand"]), "sales": n["sales"], "sales_one_pct": pc(n["sales_one"], n["sales"]),
                "told": {h: n["told_" + h] for h in ("right", "wrong", "many", "size", "none", "no_bet")}, "hidden_no_bet": n["hidden_no_bet"], "chance_pct": pc(n["chance"], n["hidden_no_bet"]),
                "dt": " ".join(f"{k[3:]}:{v}" for k, v in sorted(((k, v) for k, v in n.items() if k.startswith("dt ")), key=lambda q: -q[1])[:12]),
                "bettors": len(b) + n["quiet"], "bettors_5": sum(r[0] >= 5 for r in b), "bettors_20": sum(r[0] >= 20 for r in b), "bettors_6h_apart": sum(r[3] - r[2] >= 6 * 3600 for r in b),
                "usd_in_bettors_5_pct": pc(sum(r[1] for r in b if r[0] >= 5), n["usd"]), "big": sum(r[4] for r in b), "big_bets": n["big_bets"], "big_usd_pct": pc(sum(r[1] for r in b if r[4]), n["usd"]), "no_legs": n["no_legs"],
                "ours": None if not self.me else {"requests": mine[0] if mine else 0, "hours_seen": bin(mine[3]).count("1") if mine else 0, "ids_we_had": n["our_ids"]},
                "legs": len(self.legs), "no_name": self.db.execute("SELECT count(*) FROM legs WHERE title IS NULL").fetchone()[0],   # (legs the page can't yet call by their title)
                "full": self.full, "mb": round(self.mb(), 1), "asks_mb": round(self.asks_mb(), 1), "asked": self.adb.execute("SELECT count(*) FROM ask").fetchone()[0], "asks_over": n["asks_over"], "memory_mb": memory_mb(),
            }


def memory_mb():
    try:
        with open("/proc/self/statm") as fh:
            return round(int(fh.read().split()[1]) * os.sysconf("SC_PAGE_SIZE") / 1e6)
    except (OSError, ValueError, AttributeError):
        return None


class Conn(threading.Thread):
    """One of Kalshi's websockets with one channel on it. Made again when it ends, Kalshi ends the subscription, or a message is missed."""

    def __init__(self, rec, key, channel, params, stop):
        super().__init__(daemon=True)
        self.rec, self.kid, self.sign, self.channel, self.params, self.stop = rec, key[0], key[1], channel, params, stop
        self.name_ = channel + (f" {params['shard_key']}" if params else "")

    url, ws, heard, taken = KALSHI_URL, None, 0.0, None   # taken: all that was sent up to then has been taken (None: read here, nothing waits)

    def session(self):
        """A reader process's lines (read_on), each what Kalshi sent, until it ends."""
        p = subprocess.Popen([sys.executable, os.path.abspath(__file__), "--read", self.channel, json.dumps(self.params)], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, bufsize=0)
        self.seq, self.taken, rest = None, time.time(), b""
        try:
            try:
                import fcntl
                fcntl.fcntl(p.stdout, getattr(fcntl, "F_SETPIPE_SZ", 1031), 1 << 20)   # (many messages a read)
            except (ImportError, OSError):
                pass
            while not self.stop.is_set():
                if not select.select([p.stdout], [], [], READ_S)[0]:   # (it sends a mark every second)
                    raise Closed(f"the reader said nothing in {READ_S:.0f} s")
                got = p.stdout.read(1 << 20)
                if not got:
                    raise Closed("the reader ended")
                *lines, rest = (rest + got).split(b"\n")
                for x in lines:
                    j = json.loads(x)
                    if j.get("type") == "read_to":     # (all it had up to then is passed on)
                        self.taken = j["t"]
                    elif j.get("type") == "read_end":
                        with self.rec.lock:
                            self.rec.n["missed_s"] += j.get("quiet") or 0
                        raise UpgradeRefused(j["code"], j["why"]) if j.get("code") else Closed(j["why"])
                    else:
                        self.take(j)
        finally:
            self.rec.up[self.name_] = 0
            p.kill()
            p.stdout.close()
            p.wait()

    def listen(self):
        ws = WS(self.url, self.headers())
        self.seq, self.ws, self.heard, quiet = None, ws, time.time(), 0
        try:
            self.subscribe(ws)
            while not self.stop.is_set():
                raw, gone = ws.recv(timeout=20), time.time() - self.heard
                if gone > QUIET_S:
                    with self.rec.lock:
                        self.rec.n["missed_s"] += gone
                    raise Closed(f"no request or trade in {gone:.0f} s")
                if raw is None:
                    quiet += 1
                    if quiet >= 15:
                        raise Closed("nothing in five minutes")
                    ws.send(b"", 0x9)
                    continue
                quiet = 0
                self.take(json.loads(raw))
        finally:
            self.rec.up[self.name_] = 0
            ws.close()

    def subscribe(self, ws):
        raise NotImplementedError

    def take(self, j):
        typ, m = j.get("type"), j.get("msg") if isinstance(j.get("msg"), dict) else {}
        if typ == "subscribed":
            self.rec.up[self.name_] = 1
            log(f"{self.name_}: listening")
            return
        if typ == "error":
            raise Closed(f"Kalshi said {str(m or j)[:160]}")
        s = j.get("seq")
        if isinstance(s, int):
            if self.seq is not None and s != self.seq + 1:   # some were missed: counted, and on we go (nothing here is built on the ones before)
                with self.rec.lock:
                    self.rec.n["gaps"] += 1
            self.seq = s
        if m:
            self.heard = time.time()
        t = f(m.get("ts_ms") or j.get("sending_ts_ms")) / 1000 or time.time()
        if typ == "rfq_created":
            self.rec.created(m, t)
        elif typ == "rfq_deleted":
            self.rec.deleted(m, t)
        elif typ == "trade":
            self.rec.trade(m, t)

    def run(self):
        wait = 1.0   # (bets go by while it waits: 12-31, 5 s and doubling lost a minute and a half)
        while not self.stop.is_set():
            t0 = time.time()
            try:
                self.session()
            except UpgradeRefused as e:
                self.rec.said = f"{self.rec.book} refused the websocket: {e.code}"
                wait = 300.0 if e.code in (401, 403) else max(wait, 60.0)
            except (Closed, OSError, ValueError, KeyError, TypeError) as e:
                self.rec.said = f"{type(e).__name__}: {e}".replace("Novig", self.rec.book)[:200]
            if self.stop.is_set():
                return
            if time.time() - t0 > 30 + wait:   # (it lasted: the next wait is short again. A refused one never lasts)
                wait = 1.0
            log(f"{self.name_}: {self.rec.said}; again in {wait:.0f} s")
            self.stop.wait(wait)
            wait = min(300.0, wait * 2)


class PolyConn(Conn):
    """Polymarket US's private websocket with the RFQ subscription on it, its events put in Kalshi's words."""
    url, beats = POLY_URL, 0.0

    def session(self):   # (a tenth of Kalshi's: read here)
        self.listen()

    def headers(self):
        import poly_live
        return poly_live.signed_headers(urllib.parse.urlsplit(self.url).path or "/")

    def subscribe(self, ws):
        ws.send_json({"subscribe": {"requestId": "rfqs", "subscriptionType": "SUBSCRIPTION_TYPE_RFQ"}})
        self.rec.up[self.name_] = 1   # (no answer is sent to a subscribe)
        log(f"{self.name_}: asked to listen")

    def take(self, j):
        if j.get("error"):
            if self.beats and time.time() - self.beats < 5:   # (as poly_live.py: it does not want the answer)
                self.beats = None
                return
            raise Closed(f"Polymarket said {str(j['error'])[:160]}")
        if "heartbeat" in j:   # ("Clients should respond to heartbeats")
            if self.beats is not None and self.ws:
                self.beats = time.time()
                self.ws.send_json({"heartbeat": {}})
            return
        ev = j.get("rfqEvent") or {}
        if ev:
            self.heard = time.time()
        for kind, end in (("rfqCreated", "createdTime"), ("rfqClosed", "updatedTime")):
            q = (ev.get(kind) or {}).get("rfq")
            if q:
                m = {"id": q.get("id"), "market_ticker": q.get("symbol"), "creator_id": q.get("rfqCreatorUserId"), "contracts_fp": q.get("qtyDecimal"), "target_cost_dollars": q.get("cashOrderQty"),
                     "mve_selected_legs": [{"market_ticker": x.get("symbol"), "side": "no" if x.get("side") == "SIDE_SELL" else "yes"} for x in q.get("comboLegs") or []]}
                (self.rec.created if kind == "rfqCreated" else self.rec.deleted)(m, self.at(q.get(end)))
        t = (ev.get("rfqTrade") or {}).get("trade")
        if t:
            side = {"SIDE_BUY": "yes", "SIDE_SELL": "no"}.get(t.get("aggressorSide"), "no")
            self.rec.trade({"market_ticker": t.get("symbol"), "count_fp": t.get("qtyDecimal"), "yes_price_dollars": t.get("price"), "taker_outcome_side": side}, self.at(t.get("executedTime")))

    @staticmethod
    def at(when):
        try:
            m = re.search(r"\.(\d+)", when)
            return _poly()._ms(when) / 1000 + (float("0." + m.group(1)) if m else 0)
        except (TypeError, ValueError, AttributeError):
            return time.time()


def read_on(channel, params):
    """--read: one of Kalshi's connections, each message a line on stdout as it came. Reading never waits for the matching: what it has not taken yet is held here."""
    import kalshi_api
    try:
        os.nice(-10)   # (ahead of the matching, where the container lets it)
    except OSError:
        pass
    held, more, over, end = collections.deque(), threading.Event(), threading.Event(), {"type": "read_end", "why": ""}

    def pass_on():
        out, told = sys.stdout.buffer, 0.0
        while True:
            more.wait(0.2)
            more.clear()
            now, last = time.time(), over.is_set()
            n = len(held)
            lines = [held.popleft() for _ in range(n)]
            if now - told >= 1:
                told = now
                lines.append(b'{"type":"read_to","t":%.3f}' % now)
            if last:
                lines.append(json.dumps(end).encode())
            try:
                if lines:
                    out.write(b"\n".join(lines) + b"\n")
                    out.flush()
            except OSError:   # (nobody reads it any more)
                os._exit(0)
            if last:
                return
    t = threading.Thread(target=pass_on, daemon=True)
    t.start()
    ws, heard = None, time.time()
    try:
        kid, sign = kalshi_api._signer()
        ts = str(now_ms())
        sig = base64.b64encode(sign((ts + "GET" + (urllib.parse.urlsplit(KALSHI_URL).path or "/")).encode())).decode()
        ws = WS(KALSHI_URL, {"KALSHI-ACCESS-KEY": kid, "KALSHI-ACCESS-TIMESTAMP": ts, "KALSHI-ACCESS-SIGNATURE": sig})
        ws.send_json({"id": 1, "cmd": "subscribe", "params": {"channels": [channel], **params}})
        while True:
            raw = ws.recv(timeout=20)
            if raw is None:
                if time.time() - heard > QUIET_S:
                    end["quiet"] = time.time() - heard
                    raise Closed(f"no message in {end['quiet']:.0f} s")
                ws.send(b"", 0x9)
                continue
            heard = time.time()
            held.append((raw.encode() if isinstance(raw, str) else raw).replace(b"\n", b" "))
            if len(held) > READ_MAX:
                raise Closed(f"{READ_MAX} messages behind")
            if not more.is_set():
                more.set()
    except UpgradeRefused as e:
        end.update(code=e.code, why=str(e)[:160])
    except (Exception, SystemExit) as e:  # noqa: BLE001  (said, and the recorder starts another)
        end["why"] = (str(e) if isinstance(e, Closed) else f"{type(e).__name__}: {e}")[:160]   # (the recorder says "Closed:" before it)
    over.set()
    more.set()
    t.join(20)
    return 0


class Lookup(threading.Thread):
    """Who made the request behind a $1,000+ bet that came while none was heard (Max, 12-31, of a $27,220 one: "No wallet"). Kalshi lists a market's closed requests, each
    with its sender's ID. Only an ID that is alone is used: one sender, shown, with a request for the whole bet made in the LOOK_S seconds before it and (where the list
    says when it was closed) closed at the bet. And only once the same look-up has given PROVED bets whose sender is known, and not one wrong: a wrong one stops it for good,
    restarts too (the counts are kept). Whatever is not sure stays with no bettor. It only reads."""

    def __init__(self, rec, stop, since=0):   # (since: what was saved before this start goes up to here)
        super().__init__(daemon=True)
        self.rec, self.stop, self.since = rec, stop, since

    def run(self):
        if self.stop.wait(60):
            return
        for _ in range(3):
            try:
                self.catch_up(self.since, getattr(self.rec, "whole", 0) or time.time())
                break
            except (Exception, SystemExit) as e:  # noqa: BLE001
                log(f"catch up: {type(e).__name__}: {str(e)[:120]}")
                if self.stop.wait(60):
                    return
        try:
            self.list_lost()
        except (Exception, SystemExit) as e:  # noqa: BLE001
            log(f"lost: {type(e).__name__}: {str(e)[:120]}")
        while not self.stop.wait(20):
            try:
                self.once()
            except (Exception, SystemExit) as e:  # noqa: BLE001  (a refused read: again later)
                log(f"look up: {type(e).__name__}: {str(e)[:120]}")
                self.stop.wait(120)

    def catch_up(self, a, b, pages=120):
        """The $1,000+ bets made while the recorder was not running (an app restart), off Kalshi's public list of trades: each put with the bets no request
        was heard for, so its bettor is looked up as theirs are (1-1: a push should cost no bets). Half an hour back at most."""
        if not a or b - a < 1:
            return 0
        a, by, cur, n = max(a, b - 1800), {}, None, 0
        for _ in range(pages):
            d = self.get("/markets/trades", {"min_ts": int(a) - 1, "max_ts": int(b) + 1, "limit": 1000, **({"cursor": cur} if cur else {})})
            for t in d.get("trades") or []:
                tk = str(t.get("ticker") or "")
                if tk.startswith(self.rec.prefix) and t.get("taker_outcome_side", t.get("taker_side")) != "no":
                    by.setdefault(tk, []).append((secs(t["created_time"]), f(t.get("count_fp")), f(t.get("yes_price_dollars"))))
            cur = d.get("cursor")
            if not cur:
                break
        for tk, fills in by.items():
            one = []
            for t, k, p in sorted(fills):
                if not one or t - one[-1][0] > SAME_S:
                    one.append([t, 0.0, 0.0])
                one[-1][1], one[-1][2] = one[-1][1] + k, one[-1][2] + k * p
            for t, k, usd in one:
                if usd < BIG_BET or usd >= NEAR_SURE * k:
                    continue
                with self.rec.lock:   # (not one that was heard, at either end; what waits to be saved is looked at too)
                    db = self.rec.db
                    if (db.execute("SELECT 1 FROM kept WHERE ticker=? AND abs(ts-?)<=2 AND abs(k*price-?)<0.05", (tk, t, usd)).fetchone()
                            or db.execute("SELECT 1 FROM lost WHERE ticker=? AND abs(ts-?)<=2 AND abs(usd-?)<0.05", (tk, t, usd)).fetchone()
                            or any(x[4] == tk and abs(x[1] - t) <= 2 for x in self.rec.new_bets) or any(x[1] == tk and abs(x[0] - t) <= 2 for x in self.rec.new_lost)):
                        continue
                    self.rec.new_lost.append((int(t), tk, usd, "none"))
                    n += 1
        log(f"catch up: {b - a:.0f} s not heard, {n} bets of ${BIG_BET:g} or more in it, to be looked up" + ("; not all of it was read" if cur else ""))
        return n

    def list_lost(self, most=40):
        """The big bets given to nobody in the last 12 hours, the biggest first, in the log: what, when (UTC) and why."""
        with self.rec.lock:
            rows = self.rec.db.execute("SELECT ts, ticker, usd, how FROM lost WHERE ts>? ORDER BY usd DESC LIMIT ?", (time.time() - 12 * 3600, most)).fetchall()
        ms = Legs(self.rec, self.stop).markets(list({r[1] for r in rows})) if rows else {}
        for ts, tk, usd, how in rows:
            log(f"lost ${usd:.0f} {time.strftime('%H:%M:%S', time.gmtime(ts))} {how}: {str((ms.get(tk) or {}).get('yes_sub_title') or (ms.get(tk) or {}).get('title') or tk)[:190]}")

    def once(self):
        n = self.rec.n
        with self.rec.lock:
            known = [] if n["look_right"] + n["look_wrong"] >= PROVED and time.time() < getattr(self, "again", 0) else self.rec.db.execute(
                "SELECT id, ts, k, price, ticker FROM kept WHERE k*price>=? AND price<? AND others=0 AND part>=0.97 AND dt IS NOT NULL AND ts<? ORDER BY random() LIMIT 1", (BIG_BET, NEAR_SURE, time.time() - 60)).fetchall()
            lost = self.rec.db.execute("SELECT rowid, ts, usd, ticker FROM lost WHERE how='none' AND tries<3 AND ts<? ORDER BY tries, usd DESC LIMIT 1", (time.time() - 60,)).fetchall()
        for i, ts, k, p, tk in known:
            self.again = time.time() + 600   # (once proved, one more every ten minutes)
            how, key, seen = self.ask(tk, {"t": ts + 0.5, "k": k, "usd": k * p, "fee": fee_of("kalshi", k, p)})   # (its second is kept: the middle of it)
            what = how if how != "one" else "right" if key == hexed(i) else "wrong"
            with self.rec.lock:
                n["look_" + what] += 1
            log(f"look up of a known bet, {(time.time() - ts) / 60:.0f} min old: {what}, {seen} requests; so far {n['look_right']} right, {n['look_wrong']} wrong, {n['look_many']} many, {n['look_none']} none")
        if n["look_right"] < PROVED or n["look_wrong"]:
            return
        for row, ts, usd, tk in lost:
            x = self.trade(tk, ts, usd)
            how, key, seen = self.ask(tk, x) if x else ("no trade", None, 0)
            log(f"look up of ${usd:.0f} at {time.strftime('%H:%M:%S', time.gmtime(ts))}: {how}, {seen} requests")
            if how == "one":
                self.rec.found(row, tk, x, key)
            else:
                with self.rec.lock:
                    self.rec.db.execute("UPDATE lost SET tries=tries+1 WHERE rowid=?", (row,))
                    self.rec.db.commit()

    def get(self, path, query):
        import kalshi_api
        if self.stop.wait(1):
            raise OSError("stopping")
        st, d = kalshi_api._call("GET", path, query=query)
        if st != 200:
            raise OSError(f"{path} answered {st}")
        return d

    def trade(self, tk, ts, usd):
        """The bet itself, off the market's trades: its moment, contracts and fee (the list has its second and dollars)."""
        fills = sorted((secs(t["created_time"]), f(t.get("count_fp")), f(t.get("yes_price_dollars"))) for t in self.get("/markets/trades", {"ticker": tk, "min_ts": ts - 1, "max_ts": ts + 2, "limit": 1000}).get("trades") or []
                       if t.get("taker_outcome_side", t.get("taker_side")) != "no")
        by = []
        for t, k, p in fills:
            if not by or t - by[-1]["t"] > SAME_S:
                by.append({"t": t, "k": 0.0, "usd": 0.0, "fee": 0.0})
            by[-1]["k"] += k
            by[-1]["usd"] += k * p
            by[-1]["fee"] += k * FEE * p * (1 - p)
        return next((x for x in by if abs(x["usd"] - usd) < 0.02), None)

    def ask(self, tk, x):
        """(how, the ID, the requests seen): "one" sender it can be, "many", or "none". Anything it cannot read counts against an answer, never for one."""
        rs, cur = [], None
        for _ in range(5):
            d = self.get("/communications/rfqs", {"market_ticker": tk, "status": "closed", "limit": 100, **({"cursor": cur} if cur else {})})
            rs += d.get("rfqs") or []
            cur = d.get("cursor")
            if not cur:
                break
        else:
            return "many", None, len(rs)   # (not all of them read: somebody else could be there)
        who = set()
        for r in rs:
            if r.get("market_ticker") != tk:
                continue
            part = size_of({"k": f(r.get("contracts_fp")), "usd": f(r.get("target_cost_dollars"))}, x["k"], x["usd"], x["fee"])
            if not FITS["kalshi"][0] <= part <= FITS["kalshi"][1]:
                continue
            try:
                t = secs(r["created_ts"])
                end = secs(r["updated_ts"]) if r.get("updated_ts") else None
            except (KeyError, TypeError, ValueError, AttributeError):   # (its size fits and its time can't be read: it could be the one)
                who.add("?")
                continue
            if -LOOK_S <= t - x["t"] <= 1 and (end is None or abs(end - x["t"]) <= LOOK_NEAR):
                who.add(str(r.get("creator_id") or HIDDEN))
        if len(who) != 1 or "?" in who:
            return "many" if who else "none", None, len(rs)
        w = who.pop()
        return ("none", None, len(rs)) if w == HIDDEN else ("one", key_of(w), len(rs))


class Legs(threading.Thread):
    """What each leg of a kept bet is, when its game starts and how it ended: LEGS_A_MIN a minute at most, a leg again only when it can have ended."""

    def __init__(self, rec, stop):
        super().__init__(daemon=True)
        self.rec, self.stop = rec, stop
        self.games, self.games_at = {}, 0.0   # an event, or its day and teams alone -> (the start, who plays)

    def run(self):
        with self.rec.lock, self.rec.db:   # (those kept before this rule. Polymarket's all now, over the first minutes: their starts were read once)
            self.rec.db.execute("UPDATE legs SET due=min(due, start+?) WHERE settle IS NULL AND start IS NOT NULL", (SOON_S if self.rec.book == "kalshi" else -10 ** 9,))
        while not self.stop.wait(15):
            try:
                if self.rec.book == "kalshi" and time.time() - self.games_at > GAMES_S:
                    self.games_at = time.time()
                    self.read_games()
                self.once()
            except (Exception, SystemExit) as e:  # noqa: BLE001  (a refused read: again in a minute)
                log(f"{self.rec.book} legs: {type(e).__name__}: {str(e)[:120]}")

    def once(self):
        rec, now = self.rec, time.time()
        with rec.lock:
            due = [t for t, in rec.db.execute("SELECT tk FROM legs WHERE settle IS NULL AND due<=? ORDER BY asked, title IS NOT NULL, due LIMIT ?", (now, LEGS_A_MIN[rec.book] // 4))]
            bare = [t for t, in rec.db.execute("SELECT DISTINCT ticker FROM kept WHERE legs IS NULL LIMIT 200")] if rec.book == "kalshi" else []
        got = []
        if rec.book == "kalshi":
            for i in range(0, len(due), 40):
                got += self.kalshi(due[i:i + 40])
            if bare:   # (bet before its request was heard, as at a restart)
                ms = {}
                for i in range(0, len(bare), 40):
                    ms.update(self.markets(bare[i:i + 40]))
                with rec.lock:
                    for t in bare:
                        x = [("-" if L.get("side") == "no" else "") + L["market_ticker"] for L in (ms.get(t) or {}).get("mve_selected_legs") or []]
                        a, m = rec.by_number(x, int((ms.get(t) or {}).get("allowed_leg_misses") or 0))
                        rec.db.execute("UPDATE kept SET legs=?, misses=? WHERE ticker=? AND legs IS NULL", (a or "", m, t))
                    rec.db.commit()
        else:
            for t in due:
                if self.stop.is_set():
                    return
                got.append(self.poly(t))
        with rec.lock, rec.db:
            rec.db.executemany("UPDATE legs SET title=coalesce(?,title), no=coalesce(?,no), lg=coalesce(?,lg), start=coalesce(?,start), settle=?, due=? WHERE tk=?", got)

    @staticmethod
    def due(start, wait=1200):
        now = time.time()
        return int(start + SOON_S if start and start + SOON_S > now + wait else now + wait)

    def read_games(self):
        """Every game's own start and teams, off Kalshi's list of them (/milestones: four reads for the next days, every GAMES_S), put on the legs still open. A market's own
        occurrence_datetime is no start: it is four hours after it on a soccer total, hours before it on a tennis match, and stays where it was when the NFL moves a game (1-2: 49ers-Eagles
        listed at 7:20 PM for 3:25). A No on a college spread names one team alone, so the other comes from here too."""
        import kalshi_api
        now, cur, got, same, first = time.time(), "", {}, {}, not self.games   # (the first read goes three days back, for the names on bets already over)
        for _ in range(20 if first else 10):
            q = {"limit": 500, "category": "Sports", "minimum_start_date": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now - (72 if first else 12) * 3600))}
            st, d = kalshi_api._call("GET", "/milestones", query=dict(q, cursor=cur) if cur else q)
            if st != 200:
                raise OSError(f"/milestones answered {st}")
            M, cur = d.get("milestones") or [], d.get("cursor") or ""
            for m in M:
                if m.get("start_date") and re.search(r" (?:at|vs\.?) ", str(m.get("title") or "")):
                    v = (int(_poly()._ms(m["start_date"]) / 1000), m["title"])
                    for e in m.get("related_event_tickers") or []:
                        got[e] = v
                        same.setdefault(e.partition("-")[2], set()).add(v)
            if not M or not cur or _poly()._ms(M[-1]["start_date"]) / 1000 > now + 8 * 86400 or self.stop.wait(1):
                break
        got.update((g, next(iter(v))) for g, v in same.items() if len(v) == 1)   # (a market the list leaves out, as a set's winner: by its day and teams, where one game alone has them)
        self.games = got
        with self.rec.lock, self.rec.db:
            new = []
            for n, tk, start, game, due in self.rec.db.execute("SELECT n, tk, start, game, due FROM legs WHERE settle IS NULL"):
                g = self.game_of(tk)
                if g and g != (start, game):
                    new.append((*g, min(due or 0, self.due(g[0])), n))
            self.rec.db.executemany("UPDATE legs SET start=?, game=?, due=? WHERE n=?", new)
            if first:
                self.rec.db.executemany("UPDATE legs SET game=? WHERE n=?", [(g[1], n) for n, g in ((n, self.game_of(tk)) for n, tk in self.rec.db.execute("SELECT n, tk FROM legs WHERE settle IS NOT NULL AND game IS NULL").fetchall()) if g])
        try:   # for the Parlays tab (server.js nvKalshiGames): each leg's own start
            tmp = os.path.join(os.path.dirname(db_path("kalshi")), "kalshi_games.json")
            with open(tmp + ".tmp", "w") as f:
                json.dump({"at": int(now), "games": {e: v[0] for e, v in got.items()}}, f)
            os.replace(tmp + ".tmp", tmp)
        except OSError as e:
            log(f"the games' list was not saved: {e}")

    def game_of(self, tk):
        e = "-".join(tk.split("-")[:2])
        return self.games.get(e) or self.games.get(e.partition("-")[2])

    def markets(self, tickers):
        import kalshi_api
        out = {}
        for path in ("/markets", "/historical/markets"):   # (an old settled one is only in the second)
            left = [t for t in tickers if t not in out]
            if left and not self.stop.wait(1):
                st, d = kalshi_api._call("GET", path, query={"tickers": ",".join(left), "limit": 100})
                if st != 200:
                    raise OSError(f"{path} answered {st}")
                out.update((m["ticker"], m) for m in d.get("markets") or [])
        return out

    def kalshi(self, tickers):
        ms, out = self.markets(tickers), []
        for t in tickers:
            m, start = ms.get(t) or {}, None
            if m.get("occurrence_datetime"):   # (about three hours after the start, as every Kalshi board has it)
                start = int(_poly()._ms(m["occurrence_datetime"]) / 1000) - 3 * 3600
            v = None
            if m.get("status") == "finalized":   # (before it a result can still change)
                v = f(m["settlement_value_dollars"]) if m.get("settlement_value_dollars") else {"yes": 1.0, "no": 0.0}.get(m.get("result"))
            g = self.game_of(t)
            start = g[0] if g else start
            if g:
                with self.rec.lock:
                    self.rec.db.execute("UPDATE legs SET game=? WHERE tk=? AND game IS NULL", (g[1], t))
            # (one of a game that is on: again in LIVE_LEG_S, as a parlay that had lost stayed on Big bets for 20 minutes, 1-2. A settled one keeps its 20 minutes, which "fold" goes by)
            out.append((m.get("yes_sub_title") or m.get("title"), None, None, start, v, self.due(start) if v is not None else self.due(start, LIVE_LEG_S), t))
        return out

    def poly(self, slug):
        import poly_combos
        # Its market is read each time, for its start: Texas-Wake Forest moved a day, and a parlay on it said LIVE the evening before (1-2).
        P, (start,) = _poly(), self.rec.db.execute("SELECT start FROM legs WHERE tk=?", (slug,)).fetchone()
        self.stop.wait(1)
        m = P.market(slug)
        j = poly_combos.leg_info(m) if m else {}
        start, now = int(j["starts"] / 1000) if j.get("starts") else start, time.time()
        v = P._settled_at(slug) if not (start and start > now) and (j or start) else None
        return (j.get("yes"), j.get("no"), j.get("lg"), start, v, self.due(start) if v is not None else min(self.due(start, LIVE_LEG_S), int(now + POLY_AGAIN_S)), slug)


# -- the Bettors page: read off the files, beside the running recorder
def reading(book):
    db = sqlite3.connect(f"file:{urllib.parse.quote(db_path(book))}?mode=ro", uri=True, timeout=10)
    return db


def game_of_legs(db):
    return "game" if any(c[1] == "game" for c in db.execute("PRAGMA table_info(legs)")) else "NULL"   # (not in a file from before it was kept)


def ended(legs, misses, settle):
    """What a contract of the combo pays, off its legs: None while it is open, 0 once more legs lost than it allows, else 1 (or the legs' part, one voided)."""
    if not legs:
        return None
    v, lost, wait = 1.0, 0, False
    for x in legs.split(","):
        s = settle.get(int(x.lstrip("-")))
        if s is None:
            wait = True
            continue
        s = 1 - s if x[0] == "-" else s
        if s <= 0.01:
            lost += 1
        else:
            v *= s
    return 0.0 if lost > (misses or 0) else None if wait else v


def fee_of(book, k, p):
    return k * (FEE * p * (1 - p) if book == "kalshi" else _poly().fee(p))


KEYS = ("bets", "staked", "settled", "won", "risked", "profit", "open", "open_usd", "pays", "last", "sold", "done", "hit", "out", "up", "live", "best")


def ended_as(bought, sold, paid, back, v):
    """(Was it all cashed out before the end, what it made): a parlay's contracts bought and sold, the $ for each after the fee, and what one paid at the end. Sold more than bought: the rest was from before we looked.
    A lost one let go for next to nothing was not cashed out, it lost (1-2: "7 of 7 bets won" beside two that lost $4,900 each and were sold for $1)."""
    if sold > bought:
        back, sold = back * bought / sold, bought
    left = bought - sold
    return left <= 0.01 * bought and not (v == 0 and back <= 0.01 * paid), back + left * (v or 0) - paid


def totals(db, book, one=None):
    """{an ID's number: its KEYS}, for all with a kept bet or for one ("settled" and "won" are the bets that ran to the end, "sold" those sold out before it; "risked" is what both cost, "pays" what its open ones would).
    The last five count parlays, as the page says them (1-2: "1 of 18 won" was two parlays, one of them bought in 17 pieces; "0 of 11 won" was up $30,500 on cash-outs): "done" ran to the end and "hit" won, "out" were
    cashed out and "up" of those made money, "live" are open. "best" is what the best one over made."""
    settle, seen, by = dict(db.execute("SELECT n, settle FROM legs WHERE settle IS NOT NULL")), {}, {}
    q, a = (" WHERE id=?", (one,)) if one is not None else ("", ())
    held = {}   # (an ID, a market): [bought, sold, contracts and $ after the fee; bets; the last; legs, misses]
    for i, tk, k, p, ts, legs, misses in db.execute("SELECT id, ticker, k, price, ts, legs, misses FROM kept" + q, a):
        if k > 0 and p >= NEAR_SURE:
            continue
        h = held.setdefault((i, tk), [0.0, 0.0, 0.0, 0.0, 0, 0, legs, misses])
        j = 0 if k > 0 else 1
        h[j] += abs(k)
        h[2 + j] += abs(k) * p + (1, -1)[j] * fee_of(book, abs(k), p)
        h[4] += k > 0
        h[5] = max(h[5], ts)
        h[6] = h[6] or legs
    for (i, _), (bought, sold, paid, back, bets, ts, legs, misses) in held.items():
        if not bets:   # (bought before it was kept, or a bet against the parlay: what it made is not known)
            continue
        r = by.setdefault(i, [0, 0.0, 0, 0, 0.0, 0.0, 0, 0.0, 0.0, 0, 0, 0, 0, 0, 0, 0, 0.0])
        if (legs, misses) not in seen:
            seen[legs, misses] = ended(legs, misses, settle)
        v, (out, got) = seen[legs, misses], ended_as(bought, sold, paid, back, seen[legs, misses])
        r[0] += bets
        r[1] += paid
        r[9] = max(r[9], ts)
        if v is None and not out:
            r[6] += bets
            r[7] += max(0, -got)   # (what it cost, less what was cashed out)
            r[8] += bought - sold
            r[15] += 1
        else:
            if out:
                r[10] += bets
                r[13] += 1
                r[14] += got > 0
            else:
                r[2] += bets
                r[11] += 1
                r[12] += v > 0
                r[3] += bets * (v > 0)   # (the parlay hit, whatever was sold of it; what it made is "profit")
            r[4] += paid
            r[5] += got
            r[16] = max(r[16], got)
    for i, bets, won, risked, profit, *more in db.execute("SELECT * FROM old" + q, a):   # ("more" is short in a file from before those were counted)
        sold = more[0] if more else 0
        done, hit, out, up = more[1:5] if len(more) > 1 else (bets, won, sold, 0)
        r = by.setdefault(i, [0, 0.0, 0, 0, 0.0, 0.0, 0, 0.0, 0.0, 0, 0, 0, 0, 0, 0, 0, 0.0])
        for j, x in ((0, bets + sold), (1, risked), (2, bets), (3, won), (4, risked), (5, profit), (10, sold), (11, done), (12, hit), (13, out), (14, up)):
            r[j] += x
        r[16] = max(r[16], more[5] if len(more) > 5 else 0)
    return {i: dict(zip(KEYS, (round(x, 2) for x in r))) for i, r in by.items()}


def bettors():
    """Every big bettor, both books: [{book, id, me, *KEYS}], the 300 with the most of any one of them; and "rest", the others, for their grades."""
    rows, info = [], {}
    for book in ("kalshi", "poly"):
        if not os.path.exists(db_path(book)):
            continue
        db = reading(book)
        st = dict(db.execute("SELECT k, v FROM state"))
        me = key_of(st["me"]) if st.get("me") else ""
        n = collections.Counter(json.loads(st.get("n") or "{}"))
        info[book] = {"started": int(float(st.get("since") or st.get("started") or 0)), "last": int(float(st.get("last") or 0)), "bets": n["bets"], "matched": n["bets_one"], "requests": n["requests"]}
        rows += [dict(r, book=book, id=hexed(i), me=hexed(i) == me) for i, r in totals(db, book).items()]
    keep = {}
    for g in (lambda r: r["bets"], lambda r: r["staked"], lambda r: r["profit"], lambda r: -r["profit"], lambda r: r["open_usd"], lambda r: r["last"], lambda r: r["me"]):
        for r in sorted(rows, key=g, reverse=True)[:300]:
            keep[r["book"], r["id"]] = r
    for least in (5, 20):   # (the page's "5+ done" and "20+ done" lists are full too)
        for g in (lambda r: r["profit"], lambda r: r["profit"] / r["risked"] if r["risked"] else -9):
            for r in sorted((r for r in rows if r["done"] + r["out"] >= least), key=g, reverse=True)[:300]:
                keep[r["book"], r["id"]] = r
    return {"at": int(time.time()), "ids": len(rows), "big_bet": BIG_BET, "books": info, "rows": list(keep.values()), "rest": [r for r in rows if (r["book"], r["id"]) not in keep]}


def asks_out(book, sizes, held):
    """Was it a cash-out being priced? One they held already, asked for in contracts (a buy on Polymarket is asked for in dollars). Or one asked for in parts of a contract that we saw no bet on: nobody
    types 1,990.65, it is what they hold from before we looked."""
    K = [x[1] for x in sizes if x[0] == "k"]
    return (held > 0.01 and (bool(K) or book == "kalshi")) or any(abs(k - round(k)) > 0.005 for k in K)


def asks_of(db, book, i, legs_as, most=100):
    """What one ID asked a price for, the newest first: asks: [{t, first, last, n (times asked), sizes: [["usd" or "k", how much, times]], secs (the longest one was open),
    bet (they bet it, from ten seconds before the first request on), out (they held it when they first asked: a cash-out priced, most likely), had (we saw them buy it before), v, L}], asked: how many rows are kept in all, asks_since: when this began;
    before: {bets, usd, first}, their bets before the first of $1,000, which are only counted (None once their old bets are folded up)."""
    path, r = asks_path(db_path(book)), {"asks": [], "asked": 0, "asks_since": 0, "before": None}
    w, k = db.execute("SELECT bets, usd, first FROM tally WHERE id=?", (i,)).fetchone(), db.execute("SELECT count(*), coalesce(sum(k*price),0) FROM kept WHERE id=? AND k>0", (i,)).fetchone()
    if w and not db.execute("SELECT 1 FROM old WHERE id=?", (i,)).fetchone():
        r["before"] = {"bets": max(0, w[0] - k[0]), "usd": round(max(0.0, w[1] - k[1]), 2) if w[0] > k[0] else 0, "first": w[2]}
    if not os.path.exists(path):
        return r
    a = sqlite3.connect(f"file:{urllib.parse.quote(path)}?mode=ro", uri=True, timeout=10)
    try:
        r["asked"], r["asks_since"] = a.execute("SELECT count(*) FROM ask WHERE id=?", (i,)).fetchone()[0], a.execute("SELECT min(first) FROM ask").fetchone()[0] or 0
        rows = a.execute("SELECT ticker, legs, misses, first, last, n, sizes, secs FROM ask WHERE id=? ORDER BY last DESC LIMIT ?", (i, most)).fetchall()
    finally:
        a.close()
    for t, legs, misses, first, last, n, sizes, held in rows:
        bets = db.execute("SELECT ts, k FROM kept WHERE id=? AND ticker=?", (i, t)).fetchall()
        L, settle = legs_as(legs)
        r["asks"].append({"t": t, "first": first, "last": last, "n": n, "sizes": json.loads(sizes), "secs": held, "bet": any(x > 0 and first - 10 <= ts <= last + 60 for ts, x in bets),
                          "out": asks_out(book, json.loads(sizes), sum(x for ts, x in bets if ts < first - 1)), "had": sum(x for ts, x in bets if ts < first - 1) > 0.01, "v": ended(legs, misses, settle), "misses": misses or 0, "L": [dict(x) for x in L]})
    return r


def who(book, i):
    """One ID: its totals, and its bets, the newest 400 and the rest of those parlays (one is shown whole, what was sold of it beside what was bought): [{ts, t, k, price, cost, v, misses, L: [{tk, no, title, no_title, lg, start, settle}]}]."""
    if not os.path.exists(db_path(book)):
        return {"bets": [], "tot": None}
    db, out, i, starts = reading(book), [], num(i), {}
    game_col = game_of_legs(db)

    def start_of(tk):
        """A leg not read yet: its game's start, off another leg of that game."""
        g = re.search(r"-(\d\d[A-Z]{3}\d\d\w+)" if book == "kalshi" else r"^[a-z]+-(.+?-\d{4}-\d\d-\d\d)", tk)
        if g and g.group(1) not in starts:
            starts[g.group(1)] = (db.execute("SELECT start FROM legs WHERE start IS NOT NULL AND instr(tk, ?) LIMIT 1", ("-" + g.group(1),)).fetchone() or (None,))[0]
        return starts[g.group(1)] if g else None
    L_of = {}

    def legs_as(legs):
        """A parlay's legs as the page has them, and how each ended."""
        if legs not in L_of:
            L, settle = [], {}
            for x in (legs or "").split(",") if legs else []:
                n = int(x.lstrip("-"))
                tk, title, no, lg, start, s, game = db.execute(f"SELECT tk, title, no, lg, start, settle, {game_col} FROM legs WHERE n=?", (n,)).fetchone() or ("",) + (None,) * 6
                settle[n] = s
                L.append({"tk": tk, "no": x[0] == "-", "title": title, "no_title": no, "lg": lg, "start": start or start_of(tk), "game": game, "won": None if s is None else 1 - s if x[0] == "-" else s})
            L_of[legs] = L, settle
        return L_of[legs]
    extra = "fills, held, hid" if any(c[1] == "fills" for c in db.execute("PRAGMA table_info(kept)")) else "NULL, NULL, NULL"
    for ts, t, k, p, legs, misses, others, part, dt, fills, held, hid in db.execute(f"""SELECT ts, ticker, k, price, legs, misses, others, part, dt, {extra} FROM kept WHERE id=? AND (rowid IN (SELECT rowid FROM kept WHERE id=? ORDER BY ts DESC LIMIT 400)
                                                               OR ticker IN (SELECT ticker FROM kept WHERE id=? ORDER BY ts DESC LIMIT 400)) ORDER BY ts DESC LIMIT 2000""", (i, i, i)):
        L, settle = legs_as(legs)
        out.append({"ts": ts, "t": t, "k": k, "price": p, "cost": round(k * p + fee_of(book, abs(k), p), 2), "v": ended(legs, misses, settle), "misses": misses or 0, "others": others, "part": part, "dt": dt, "fills": fills, "held": held, "hid": hid, "L": [dict(x) for x in L]})
    net = collections.defaultdict(float)
    for b in out:
        net[b["t"]] += b["k"]
    for b in out:
        b["sold"] = b["k"] > 0 and net[b["t"]] <= 0.01 * b["k"]
    r = db.execute("SELECT req, first, last FROM seen WHERE id=?", (i,)).fetchone() or (0, 0, 0)
    return {"requests": r[0], "first": r[1], "last": r[2], "tot": totals(db, book, i).get(i), "bets": out, **asks_of(db, book, i, legs_as)}


def combo(book, tk):
    """Who bet one parlay, the most dollars first: {since, big_bet, bettors: [{id, me, bets, usd (before the fee), ts, sold}], last: when this was written, lost: [{ts, usd, how}] (big bets given to nobody)}."""
    if not os.path.exists(db_path(book)):
        return {"since": 0, "big_bet": BIG_BET, "bettors": [], "lost": []}
    db, by = reading(book), {}
    st = dict(db.execute("SELECT k, v FROM state"))
    for i, ts, k, p in db.execute("SELECT id, ts, k, price FROM kept WHERE ticker=?", (tk,)):
        r = by.setdefault(i, {"id": hexed(i), "me": bool(st.get("me")) and hexed(i) == key_of(st["me"]), "bets": 0, "usd": 0.0, "ts": 0, "sold": 0.0})
        if k > 0:
            r["bets"], r["usd"], r["ts"] = r["bets"] + 1, round(r["usd"] + k * p, 2), max(r["ts"], ts)
        else:
            r["sold"] = round(r["sold"] - k * p, 2)
    return {"since": int(float(st.get("since") or 0)), "last": int(float(st.get("last") or 0)), "big_bet": BIG_BET, "bettors": sorted((r for r in by.values() if r["bets"]), key=lambda r: -r["usd"]),
            "lost": [{"ts": ts, "usd": usd, "how": how} for ts, usd, how in db.execute("SELECT ts, usd, how FROM lost WHERE ticker=? ORDER BY usd DESC LIMIT 20", (tk,))]}


def had(asked):
    """Which of our parlays a big bettor here had bet first, for the Whale tag (betTags.js; Max, 1-1: "Can we tag plays?"). asked:
    {book: [[ticker, when we bet it (epoch s)], ...]} -> {book: [ticker, ...]}. Never by our own ID, and nothing for a book
    whose own ID is not known yet: our own bet would read as a whale's."""
    out = {}
    for book in ("kalshi", "poly"):
        want = asked.get(book) or []
        if not want or not os.path.exists(db_path(book)):
            continue
        db = reading(book)
        me = (db.execute("SELECT v FROM state WHERE k='me'").fetchone() or ("",))[0]
        if not me:
            continue   # (left out of the answer: the server's log says so)
        me = key_of(me)
        out[book] = [tk for tk, at in want if any(hexed(i) != me for (i,) in db.execute("SELECT DISTINCT id FROM kept WHERE ticker=? AND k>0 AND ts<?", (tk, at - 5)))]
    return out


def log(s):
    print("combo_ids: " + s, file=sys.stderr, flush=True)


def say(book, r):
    """The report in the log, a few keys a line (server.js cuts a line at 300 characters)."""
    items = list(r.items())
    for i in range(0, len(items), 9):
        log(f"report {book} " + json.dumps(dict(items[i:i + 9]), separators=(",", ":")))


def top(rec, most=8):
    """The biggest bettors so far in the log, by the first six of their ID as the page has them, each with its biggest bet."""
    with rec.lock:
        T = totals(rec.db, rec.book)
        for i, t in sorted(T.items(), key=lambda x: -x[1]["staked"])[:most]:
            k, p, legs = rec.db.execute("SELECT k, price, legs FROM kept WHERE id=? ORDER BY k*price DESC LIMIT 1", (i,)).fetchone() or (0, 0, None)
            L = []
            for x in (legs or "").split(",") if legs else []:
                r = rec.db.execute("SELECT title, no, tk FROM legs WHERE n=?", (int(x.lstrip("-")),)).fetchone() or ("?", None, "?")
                L.append(((r[1] or "No " + str(r[0] or r[2])) if x[0] == "-" else str(r[0] or r[2]))[:34])
            log((f"top {rec.book} #{hexed(i)[:6]}: {t['bets']} bets ${t['staked']:.0f}, {t['settled']} settled {t['profit']:+.0f}; biggest ${k * p:.0f} at {p:.3f}, {len(L)} legs: " + " | ".join(L))[:255])


def put(recs, done):
    p = os.path.join(novig.live_dir(), "combo_ids.json")
    with open(p + ".tmp", "w") as fh:
        json.dump(dict({r.book: r.report() for r in recs}, at=int(time.time()), until=HOURS, done=done), fh)
    os.replace(p + ".tmp", p)


def our_id(rec):
    """Our own ID, asked once a start: whether the book gives an account the same one every time."""
    try:
        if rec.book == "kalshi":
            import kalshi_api
            st, d = kalshi_api.call("GET", "/communications/id")
        else:
            st, d = _poly().call("GET", "/v1/rfqs/user-id", patient=False)
        got = str(next((v for k, v in (d or {}).items() if k in ("communications_id", "userId", "rfqUserId", "user_id") and v), "")) if st == 200 else ""
    except (Exception, SystemExit) as e:  # noqa: BLE001  (the test goes on without it)
        got = ""
        log(f"our own {rec.book} ID was not read: {type(e).__name__}")
    if got:
        with rec.lock:
            if got != rec.me:
                rec.n["our_ids"] += 1
            rec.me = got


def behind(conns, up, now):
    """Seconds the matching is behind what the books have sent: the slowest reader's, of those listening. A bet is matched WAIT_S after it by that clock,
    so a request still waiting in a reader is there when its bet is looked at."""
    return max([now - c.taken for c in conns if c.taken and up.get(c.name_)] + [0.0])


def asks_path(path):
    """The file of the price requests, beside the bets' own."""
    d, name = os.path.split(path)
    return os.path.join(d, name.replace("combo_ids", "combo_asks") if "combo_ids" in name else "asks_" + name)


def db_path(book):
    return os.path.join(os.environ.get("NBA_DATA_DIR") or novig.live_dir(), f"combo_ids_{book}.db")


def stream():
    import signal
    if HOURS <= 0:
        log("COMBO_IDS_HOURS is not set: nothing to do")
        return 0
    try:
        os.nice(10)   # (behind the feeds and the scans)
    except OSError:
        pass
    stop, now = threading.Event(), time.time()
    recs, conns = [], []
    import kalshi_api
    for book, signer in (("kalshi", kalshi_api._signer), ("poly", _poly()._signer)):
        try:
            key = signer()
        except SystemExit as e:   # (no key for it: the other goes on)
            log(str(e))
            continue
        rec = Recorder(db_path(book), book)
        if rec.last:
            rec.n["missed_s"] += max(0, now - rec.last)
        our_id(rec)
        recs.append(rec)
        if book == "kalshi":
            mine = [Conn(rec, key, "trade", {}, stop)] + [Conn(rec, key, "communications", {"shard_factor": SHARDS, "shard_key": i} if SHARDS > 1 else {}, stop) for i in range(SHARDS)]
        else:
            mine = [PolyConn(rec, key, "poly", {}, stop)]
        rec.want = len(mine)
        rec.conns = list(mine)
        mine.append(Legs(rec, stop))
        if book == "kalshi":
            mine.append(Lookup(rec, stop, rec.last))
        conns += mine
    if not recs:
        return 2
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    parent, first = os.getppid(), min(r.started for r in recs)
    log(f"listening for {HOURS:g} hours from the first start, {(now - first) / 3600:.1f} gone; sends no request, quote or order")
    for c in conns:
        c.start()
    tick, saved, said, told = now, now, now, now - 480   # (the first report two minutes in)
    while not stop.wait(1):
        now = time.time()
        for rec in recs:
            rec.settle(now - behind(rec.conns, rec.up, now))
            with rec.lock:
                if sum(rec.up.values()) < rec.want:
                    rec.n["missed_s"] += now - tick
                elif not getattr(rec, "whole", 0):
                    rec.whole = now   # (every connection heard from here: Lookup.catch_up)
                rec.last = now
        tick = now
        done = now - first >= HOURS * 3600
        if now - saved >= 20 or done:   # (a bettor shows on the Parlays tab once this is done: 12-31, "No $1,000+ bettor" on a bet a minute old)
            for rec in recs:
                rec.save()
            saved = now
            if now - said >= 60 or done:
                said = now
                put(recs, done)
        if now - told >= 600 or done:
            told = now
            for rec in recs:
                say(rec.book, rec.report())
                top(rec)
        if done:
            log("done: the test is over")
            stop.set()
        if os.getppid() != parent:   # the server is gone
            stop.set()
    for rec in recs:
        rec.save()
    return 0


def main():
    if "--stream" in sys.argv:
        return stream()
    if "--read" in sys.argv:
        channel, params = sys.argv[sys.argv.index("--read") + 1:][:2]
        return read_on(channel, json.loads(params))
    if "--report" in sys.argv:
        print(json.dumps({b: Recorder(db_path(b), b).report() for b in ("kalshi", "poly") if os.path.exists(db_path(b))}, indent=1))
        return 0
    if "--list" in sys.argv:
        print(json.dumps(bettors(), separators=(",", ":")))
        return 0
    if "--who" in sys.argv:
        book, i = sys.argv[sys.argv.index("--who") + 1:][:2]
        print(json.dumps(who(book, i), separators=(",", ":")))
        return 0
    if "--had" in sys.argv:
        print(json.dumps(had(json.load(sys.stdin)), separators=(",", ":")))
        return 0
    if "--combo" in sys.argv:
        book, tk = sys.argv[sys.argv.index("--combo") + 1:][:2]
        print(json.dumps(combo(book, tk), separators=(",", ":")))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
