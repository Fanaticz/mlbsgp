#!/usr/bin/env python3
"""Can Kalshi's and Polymarket's parlay bettors be told apart? A test that only listens (Max, 12-31: "Are you able to see who bet
these?", then "Yes. Let's see how close we can get it" and "And poly. Both").

  python3 combo_ids.py --stream   # as server.js runs it, for COMBO_IDS_HOURS from its first start, then never again
  python3 combo_ids.py --report   # what it has so far, off its files

Whoever wants a combo's price sends a request, and the book passes it on to others signed in, with an anonymous ID of the sender: Kalshi's
"communications" channel (rfq_created, rfq_deleted: creator_id), Polymarket US's SUBSCRIPTION_TYPE_RFQ (rfqCreated, rfqClosed:
rfqCreatorUserId; its docs do not say whether an account that makes no quotes is sent other people's: the count tells). The trades (Kalshi's "trade"
channel, Polymarket's rfqTrade) carry no ID. So a bet is given to an ID by its market, its size and its time: a request that closed near it.

Kalshi's hidden senders are the test of the matching. One shows as HIDDEN, the same ID for them all, and is never counted as a bettor. But
when a hidden request ends in a bet, Kalshi's docs say everybody else is sent the sender's normal ID on its rfq_deleted, and the placeholder when it
ends without one. So for those Kalshi itself says which became bets: how many of them it finds ("found"), and how many of those that did
not have a bet of their size beside them all the same ("by chance"). Polymarket has no such thing, so its matches are not proven.

It reads one REST page a book (our own ID: the same all day or not) and sends nothing but "subscribe": no request, quote or order is in
this file. IDs stay as the book sends them: nothing here looks for a name.

Kept in combo_ids_<book>.db (NBA_DATA_DIR), so a redeploy carries on; the minutes it was not listening are counted ("missed"). It stops keeping a
book's bets at COMBO_IDS_MB (100), and goes on counting. The report is combo_ids.json in novig.live_dir() and, every ten minutes, in the log.
"""
import base64
import collections
import hashlib
import json
import os
import re
import sqlite3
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


HOURS, MAX_MB, SHARDS = _env("COMBO_IDS_HOURS", 0), _env("COMBO_IDS_MB", 100), max(1, int(_env("COMBO_IDS_SHARDS", 2)))
NEAR_S = {"kalshi": 5.0, "poly": 10.0}      # a request closed this near a bet (Polymarket closes one when a quote is picked, before the maker's last look)
WAIT_S, KEEP_S = 15.0, 60.0                # a bet is matched this long after it; bets and requests are forgotten after
OPEN_MAX = 400000                          # requests held open at most (one never closed is forgotten, the oldest first)
FEE = 0.07


def _poly():
    import scan_polymarket
    return scan_polymarket


def f(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def key_of(cid):
    """An ID as kept here: Kalshi's own first 16 characters (it is a hash), a hash of any other (Polymarket's may begin alike)."""
    return cid[:16] if len(cid) == 64 else hashlib.sha256(cid.encode()).hexdigest()[:16]


def size_of(req, k, usd, fee):
    """What part of a request a bet of k contracts fills: 1.0 is all of it. A request is for contracts, or for dollars with
    Kalshi's fee in them or (target_cost_excludes_fees) not: the nearer of the two to 1."""
    if req["k"]:
        return k / req["k"]
    if req["usd"]:
        return min((usd + fee) / req["usd"], usd / req["usd"], key=lambda r: abs(r - 1))
    return 0.0


def fits(r):
    return 0.97 <= r <= 1.02


class Recorder:
    def __init__(self, path, book="kalshi"):
        self.book, self.near = book, NEAR_S[book]
        self.prefix = "KXMVE" if book == "kalshi" else _poly().COMBO_PREFIX
        self.lock = threading.RLock()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.path = path
        self.db.executescript("""PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
          CREATE TABLE IF NOT EXISTS state(k TEXT PRIMARY KEY, v TEXT);
          CREATE TABLE IF NOT EXISTS ids(id TEXT PRIMARY KEY, req INTEGER, won INTEGER, bets INTEGER, usd REAL, first INTEGER, last INTEGER, bfirst INTEGER, blast INTEGER, hours TEXT);
          CREATE TABLE IF NOT EXISTS combos(n INTEGER PRIMARY KEY, ticker TEXT UNIQUE);
          CREATE TABLE IF NOT EXISTS bets(ts INTEGER, combo INTEGER, k REAL, price REAL, how TEXT, id TEXT, dt INTEGER, fill REAL, hid INTEGER);""")
        st = dict(self.db.execute("SELECT k, v FROM state"))
        self.n = collections.Counter(json.loads(st.get("n", "{}")))
        self.started = float(st.get("started") or 0) or time.time()
        self.last = float(st.get("last") or 0)
        # id: [requests, hidden ones Kalshi says became bets, bets matched, their $, first and last request, first and last bet, hours seen (a bit each)]
        self.ids = {r[0]: list(r[1:9]) + [int(r[9])] for r in self.db.execute("SELECT * FROM ids")}
        self.combos = {t: n for n, t in self.db.execute("SELECT n, ticker FROM combos")}
        self.open, self.dirty, self.new_bets, self.new_combos = collections.OrderedDict(), set(), [], []
        self.closed, self.trades = {}, {}      # market -> the last minute's
        self.up, self.full, self.said, self.me = {}, False, "", st.get("me") or ""
        self.odd = 0

    # -- what Kalshi sends
    def seen(self, i, t):
        r = self.ids.get(i)
        if r is None:
            r = self.ids[i] = [0, 0, 0, 0.0, int(t), int(t), 0, 0, 0]
        r[5] = int(t)
        r[8] |= 1 << max(0, int((t - self.started) // 3600))
        self.dirty.add(i)
        return r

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
                self.seen(key_of(cid), t)[0] += 1
            self.open[m["id"]] = hid
            if len(self.open) > OPEN_MAX:
                self.open.popitem(last=False)

    def deleted(self, m, t):
        tk = str(m.get("market_ticker") or "")
        if not tk.startswith(self.prefix):
            return
        cid = str(m.get("creator_id") or "")
        with self.lock:
            hid = self.open.pop(m.get("id"), None)   # None: made before we listened
            if not cid:
                return
            # Kalshi's own word on a hidden one: its placeholder, no bet; its real ID, a bet.
            sure = 0 if cid == HIDDEN else 1 if hid else None
            self.n["closed"] += 1
            if sure is not None:
                self.n["hidden_bet" if sure else "hidden_no_bet"] += 1
            if sure == 1:
                self.seen(key_of(cid), t)[1] += 1
            self.closed.setdefault(tk, []).append({"t": t, "id": key_of(cid), "sure": sure, "k": f(m.get("contracts_fp")), "usd": f(m.get("target_cost_dollars")), "done": False, "got": False})

    def trade(self, m, t):
        tk = str(m.get("market_ticker") or "")
        if not tk.startswith(self.prefix):
            return
        k, p = f(m.get("count_fp")), f(m.get("yes_price_dollars"))
        with self.lock:
            if m.get("taker_outcome_side", m.get("taker_side")) == "no":   # (somebody selling out, as in tracker.ts)
                self.n["sold"] += 1
                return
            self.trades.setdefault(tk, []).append({"t": t, "k": k, "p": p, "usd": k * p, "fee": k * (FEE * p * (1 - p) if self.book == "kalshi" else _poly().fee(p)), "done": False})

    # -- which request a bet was
    def settle(self, now):
        with self.lock:
            for tk in list(self.trades):
                ts, cs = self.trades[tk], self.closed.get(tk, ())
                for x in ts:
                    if not x["done"] and now - x["t"] >= WAIT_S:
                        x["done"] = True
                        self.match(tk, x, ts, cs)
            for tk in list(self.closed):
                ts = self.trades.get(tk, ())
                for c in self.closed[tk]:
                    if not c["done"] and now - c["t"] >= WAIT_S + 2 * self.near:   # (after every bet near it is matched)
                        c["done"] = True
                        if c["sure"] is not None:
                            near = any(abs(x["t"] - c["t"]) <= self.near and fits(self.part(c, x, ts)) for x in ts)
                            if c["sure"]:
                                self.n["found_one"] += c["got"]
                                self.n["found_any"] += near
                            else:
                                self.n["chance"] += near
            for d in (self.trades, self.closed):
                for tk in list(d):
                    d[tk] = [x for x in d[tk] if now - x["t"] < KEEP_S]
                    if not d[tk]:
                        del d[tk]

    @staticmethod
    def part(c, x, ts):
        """The part of request c that bet x fills, alone or with the market's other bets of the same moment (a request can fill in parts)."""
        a = size_of(c, x["k"], x["usd"], x["fee"])
        if fits(a):
            return a
        w = [y for y in ts if abs(y["t"] - x["t"]) <= 0.5]
        b = size_of(c, sum(y["k"] for y in w), sum(y["usd"] for y in w), sum(y["fee"] for y in w)) if len(w) > 1 else 0
        return b if fits(b) else a

    def match(self, tk, x, ts, cs):
        near = [(c, self.part(c, x, ts)) for c in cs if c["sure"] != 0 and abs(c["t"] - x["t"]) <= self.near]
        good = [(c, r) for c, r in near if fits(r)]
        who = {c["id"] for c, _ in good}
        how = "one" if len(who) == 1 else "many" if who else "size" if near else "none"
        self.n["bets"] += 1
        self.n["bets_" + how] += 1
        self.n["usd"] += x["usd"]
        self.n["usd_" + how] += x["usd"]
        c, r = min(good or near or [(None, 0)], key=lambda cr: abs(cr[0]["t"] - x["t"]) if cr[0] else 0)
        if how == "one":
            d = abs(c["t"] - x["t"])
            self.n["near_1s" if d < 1 else "near_3s" if d < 3 else "near_later"] += 1
            for y, _ in good:
                y["got"] = True
            i = self.seen(c["id"], x["t"])
            i[2] += 1
            i[3] += x["usd"]
            i[6] = i[6] or int(x["t"])
            i[7] = int(x["t"])
        if not self.full:
            if tk not in self.combos:
                self.combos[tk] = len(self.combos) + 1
                self.new_combos.append((self.combos[tk], tk))
            self.new_bets.append((int(x["t"]), self.combos[tk], x["k"], x["p"], how, c["id"] if c else None, int((c["t"] - x["t"]) * 1000) if c else None, round(r, 4), c["sure"] if c else None))

    # -- kept, and said
    def save(self):
        with self.lock:
            ids = [(i, *self.ids[i][:8], str(self.ids[i][8])) for i in self.dirty]
            bets, combos, self.new_bets, self.new_combos, self.dirty = self.new_bets, self.new_combos, [], [], set()
            state = {"n": json.dumps(self.n), "started": self.started, "last": self.last, "me": self.me}
            with self.db:
                self.db.executemany("INSERT OR REPLACE INTO ids VALUES(?,?,?,?,?,?,?,?,?,?)", ids)
                self.db.executemany("INSERT INTO combos VALUES(?,?)", combos)
                self.db.executemany("INSERT INTO bets VALUES(?,?,?,?,?,?,?,?,?)", bets)
                self.db.executemany("INSERT OR REPLACE INTO state VALUES(?,?)", [(k, str(v)) for k, v in state.items()])
            if not self.full and self.db.execute("PRAGMA page_count").fetchone()[0] * self.db.execute("PRAGMA page_size").fetchone()[0] > MAX_MB * 1e6:
                self.full = True

    def report(self):
        with self.lock:
            n, ids = self.n, self.ids
            mine = ids.get(key_of(self.me)) if self.me else None
            others = [r for i, r in ids.items() if i != key_of(self.me)]
            old = [r for r in others if r[4] < time.time() - 6 * 3600]
            b = [r for r in others if r[2]]
            top = sorted(others, key=lambda r: -r[0])
            pc = lambda a, d: round(100 * a / d, 1) if d else None   # noqa: E731
            return {
                "hours": round((time.time() - self.started) / 3600, 2), "missed_min": round(n["missed_s"] / 60, 1), "gaps": n["gaps"], "up": sum(self.up.values()), "why": self.said,
                "requests": n["requests"], "hidden_pct": pc(n["hidden"], n["requests"]), "in_batch": n["in_batch"], "no_id": n["no_id"],
                "ids": len(others), "ids_2_hours": sum(bin(r[8]).count("1") > 1 for r in others), "ids_old_6h": len(old), "ids_back_6h_later": sum(r[5] - r[4] >= 6 * 3600 for r in old),
                "top10_req_pct": pc(sum(r[0] for r in top[:10]), n["requests"]),
                "bets": n["bets"], "usd": round(n["usd"]), "sold": n["sold"], **{"bets_" + h + "_pct": pc(n["bets_" + h], n["bets"]) for h in ("one", "many", "size", "none")},
                **{"usd_" + h + "_pct": pc(n["usd_" + h], n["usd"]) for h in ("one", "many", "size", "none")},
                "near_1s_pct": pc(n["near_1s"], n["bets_one"]), "near_3s_pct": pc(n["near_1s"] + n["near_3s"], n["bets_one"]),
                "hidden_bet": n["hidden_bet"], "found_one_pct": pc(n["found_one"], n["hidden_bet"]), "found_any_pct": pc(n["found_any"], n["hidden_bet"]),
                "hidden_no_bet": n["hidden_no_bet"], "chance_pct": pc(n["chance"], n["hidden_no_bet"]),
                "bettors": len(b), "bettors_5": sum(r[2] >= 5 for r in b), "bettors_20": sum(r[2] >= 20 for r in b), "bettors_6h_apart": sum(r[7] - r[6] >= 6 * 3600 for r in b),
                "usd_in_bettors_5_pct": pc(sum(r[3] for r in b if r[2] >= 5), n["usd"]),
                "ours": None if not self.me else {"requests": mine[0] if mine else 0, "hours_seen": bin(mine[8]).count("1") if mine else 0, "ids_we_had": n["our_ids"]},
                "full": self.full, "mb": round(os.path.getsize(self.path) / 1e6, 1),
            }


class Conn(threading.Thread):
    """One of Kalshi's websockets with one channel on it. Made again when it ends, Kalshi ends the subscription, or a message is missed."""

    def __init__(self, rec, key, channel, params, stop):
        super().__init__(daemon=True)
        self.rec, self.kid, self.sign, self.channel, self.params, self.stop = rec, key[0], key[1], channel, params, stop
        self.name_ = channel + (f" {params['shard_key']}" if params else "")

    url = KALSHI_URL

    def headers(self):
        ts = str(now_ms())
        path = urllib.parse.urlsplit(self.url).path or "/"
        return {"KALSHI-ACCESS-KEY": self.kid, "KALSHI-ACCESS-TIMESTAMP": ts, "KALSHI-ACCESS-SIGNATURE": base64.b64encode(self.sign((ts + "GET" + path).encode())).decode()}

    def session(self):
        ws = WS(self.url, self.headers())
        self.seq, quiet = None, 0
        try:
            self.subscribe(ws)
            while not self.stop.is_set():
                raw = ws.recv(timeout=20)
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
        ws.send_json({"id": 1, "cmd": "subscribe", "params": {"channels": [self.channel], **self.params}})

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
        t = f(m.get("ts_ms") or j.get("sending_ts_ms")) / 1000 or time.time()
        if typ == "rfq_created":
            self.rec.created(m, t)
        elif typ == "rfq_deleted":
            self.rec.deleted(m, t)
        elif typ == "trade":
            self.rec.trade(m, t)

    def run(self):
        wait = 5.0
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
            log(f"{self.name_}: {self.rec.said}; again in {wait:.0f} s")
            if time.time() - t0 > 120:
                wait = 5.0
            self.stop.wait(wait)
            wait = min(300.0, wait * 2)


class PolyConn(Conn):
    """Polymarket US's private websocket with the RFQ subscription on it, its events put in Kalshi's words."""
    url = POLY_URL

    def headers(self):
        import poly_live
        return poly_live.signed_headers(urllib.parse.urlsplit(self.url).path or "/")

    def subscribe(self, ws):
        ws.send_json({"subscribe": {"requestId": "rfqs", "subscriptionType": "SUBSCRIPTION_TYPE_RFQ"}})
        self.rec.up[self.name_] = 1   # (no answer is sent to a subscribe)
        log(f"{self.name_}: asked to listen")

    def take(self, j):
        if j.get("error"):
            raise Closed(f"Polymarket said {str(j['error'])[:160]}")
        ev = j.get("rfqEvent") or {}
        for kind, end in (("rfqCreated", "createdTime"), ("rfqClosed", "updatedTime")):
            q = (ev.get(kind) or {}).get("rfq")
            if q:
                m = {"id": q.get("id"), "market_ticker": q.get("symbol"), "creator_id": q.get("rfqCreatorUserId"), "contracts_fp": q.get("qtyDecimal"), "target_cost_dollars": q.get("cashOrderQty")}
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


def log(s):
    print("combo_ids: " + s, file=sys.stderr, flush=True)


def say(book, r):
    """The report in the log, a few keys a line (server.js cuts a line at 300 characters)."""
    items = list(r.items())
    for i in range(0, len(items), 9):
        log(f"report {book} " + json.dumps(dict(items[i:i + 9]), separators=(",", ":")))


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
        conns += mine
    if not recs:
        return 2
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    parent, first = os.getppid(), min(r.started for r in recs)
    log(f"listening for {HOURS:g} hours from the first start, {(now - first) / 3600:.1f} gone; sends no request, quote or order")
    for c in conns:
        c.start()
    tick, saved, told = now, now, now - 480   # (the first report two minutes in)
    while not stop.wait(1):
        now = time.time()
        for rec in recs:
            rec.settle(now)
            with rec.lock:
                if sum(rec.up.values()) < rec.want:
                    rec.n["missed_s"] += now - tick
                rec.last = now
        tick = now
        done = now - first >= HOURS * 3600
        if now - saved >= 60 or done:
            for rec in recs:
                rec.save()
            saved = now
            put(recs, done)
        if now - told >= 600 or done:
            told = now
            for rec in recs:
                say(rec.book, rec.report())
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
    if "--report" in sys.argv:
        print(json.dumps({b: Recorder(db_path(b), b).report() for b in ("kalshi", "poly") if os.path.exists(db_path(b))}, indent=1))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
