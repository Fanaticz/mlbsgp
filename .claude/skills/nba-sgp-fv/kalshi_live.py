#!/usr/bin/env python3
"""Kalshi's live order books, kept current over its websocket (the orderbook_delta channel), for every script on
the server.

  python3 kalshi_live.py --stream        # run the feed (server.js starts it when KALSHI_KEY_ID and KALSHI_PRIVATE_KEY are set)
  python3 kalshi_live.py --status        # what the feed last wrote: state, why, markets

Why (Max, 12-5: "What if we just updated every FV every 1 minute?", "I think we could just do Kalshi and Novig"):
a leg's fair value takes Kalshi's book beside Novig's (docs/live_books_plan.md). The scanners read Kalshi's books
from the REST listing once a pass, so a leg's Kalshi price can be minutes old. This holds each watched market's
book as Kalshi changes it, and writes the top of it to a file every second for live_books.py to read.

The key: the same one as REST (KALSHI_KEY_ID, KALSHI_PRIVATE_KEY, read by scan_kalshi._signer). The websocket's
upgrade is signed as a REST call is: timestamp + "GET" + "/trade-api/ws/v2". KALSHI_WS_URL points it elsewhere
(the offline check's fake Kalshi).

What it watches: the open markets, on games not started, of every series the scanners read. Player props (NBA,
NFL, NHL) are indexed by player, stat and line; game lines (NBA, NFL, NHL, college football and basketball: every series a college board reads, since 12-9) are
watched but not indexed, since the boards' legs carry their tickers. The NFL's first quarter, first-touchdown team and
first-half team total (NFL_Q1_SERIES) too since 12-12, so the one-minute refresh prices those legs live.
The list is read again from Kalshi's REST listing (no
key) every KALSHI_LIVE_REFRESH_S (60): new markets are added to the subscription, closed or started ones dropped.

The book is bids only. A market's Yes bid is the Yes bids walked to LEG_DEPTH_USD ($1,000) and averaged; its Yes ask
is 1 less the No bids' so walked; its size is the contracts taken on the thinner of the two walks (depth.py; Max,
12-10. LEG_DEPTH_USD=0: the best bids and the contracts at them, as scan_kalshi.kalshi_props reads the listing). A side with no bid: the
bid is 0.0 or the ask 1.0, and the size null. Kalshi numbers each message of a subscription; a missed one means
some book is wrong, so the subscription is made again (fresh snapshots) and the books held back till they come.

The markets are split across KALSHI_LIVE_CONNS (4) connections, one subscription each (Kalshi keeps one a channel a
connection), by a crc of the ticker (12-13: one subscription of 12,750 overflowed at the 1 PM ET kickoffs and Kalshi
ended it). Each connection is mended on its own: a gap, an end Kalshi sends (code 25), "Unknown subscription ID" or
nothing at all for KALSHI_LIVE_QUIET_S (300) makes its subscription again. The reader only files each change; the
books' walked tops are worked out once a second by the writer (Conn.tops).

Files, beside Novig's feed (novig.live_dir()), written whole to a temp name and renamed:
  kalshi_live.json         {"book", "gen", "index", "at" (seconds), "state", "why", "n", "m": {ticker: [bid, ask,
                           size, changed ms, top bid, top ask]}} every second. A reader takes it only while "at" is under 10 s old.
  kalshi_live_index.<gen>.json  {"gen", "props": {sport: {novig.norm(name): {stat: {line: ticker}}}},
                           "starts": {ticker: starts ms}}, a new gen when the market list changes
  kalshi_live_status.json  kalshi_live.json without "m", for the server's Scanner page
"""
import base64
import calendar
import glob
import json
import os
import sys
import threading
import time
import urllib.parse
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import novig  # noqa: E402  norm, live_dir
import scan_kalshi as sk  # noqa: E402  _signer, _markets, the series
import book_lists  # noqa: E402  the list as read, for the other scripts
import depth  # noqa: E402  each side walked to $1,000

from novig_live import WS, Closed, UpgradeRefused, now_ms, _num  # noqa: E402  (Novig's feed: the same websocket client)

URL = os.environ.get("KALSHI_WS_URL") or "wss://external-api-ws.kalshi.com/trade-api/ws/v2"
BOOK = "kalshi"
BAD_S = 600   # a ticker the websocket said it doesn't know: not asked for again for this long
CONNS = 4     # connections the markets are split across (KALSHI_LIVE_CONNS): ~2,000 to 3,200 markets each (12-13)
QUIET_S = 300.0   # a subscription with nothing on it this long is made again (KALSHI_LIVE_QUIET_S; Conn.quiet)

# The player props the scanners read, by sport, each series with its stat (the scanners' own names).
PROPS = {"nba": dict(sk.SERIES, **sk.STOCK_SERIES, **sk.NEST_SERIES, **sk.DD_SERIES),
         "nfl": dict(sk.NFL_SERIES),
         "nhl": dict(sk.NHL_SERIES, KXNHLSAVE="sv")}   # a goalie's saves (12-17, Max: "might as well add them"): the saves legs' fair, not the Kalshi NHL board's
# The game lines they read: watched, not indexed.
LINES = list(dict.fromkeys(list(sk.NBA_GAME_SERIES) + list(sk.LINE_SERIES) + list(sk.NFL_LINE_SERIES)
                           + list(sk.CBB_SERIES) + list(sk.CFB_SERIES)
                           + list(sk.NHL_FEED_SERIES)   # NHL's since 12-9 (its team totals since 12-17): every book's NHL line is priced off this feed (game_lines.feed_lines)
                           + list(sk.NFL_Q1_SERIES)))   # the NFL's quarters, first TD team, 1H team total (12-12: "It should cover ALL FVs")
PROP_OF = {s: (sport, stat) for sport, ss in PROPS.items() for s, stat in ss.items()}
ALL_SERIES = list(PROP_OF) + [s for s in LINES if s not in PROP_OF]


def starts_ms(m):
    """When the game starts, in ms: the market's occurrence_datetime less TIP_S, as kalshi_props works it out."""
    t = calendar.timegm(time.strptime(m["occurrence_datetime"][:19], "%Y-%m-%dT%H:%M:%S"))
    return (t - sk.TIP_S) * 1000


def _p(x):
    return round(float(x), 4)


def levels(msg, side):
    """{price in dollars: contracts} of one side of a snapshot. Kalshi's fixed-point fields first; the older
    dollars-as-text and cents fields if that is all there is. A missing side is an empty one."""
    out = {}
    if msg.get(f"{side}_dollars_fp") is not None:
        rows = [(_p(p), float(q)) for p, q in msg[f"{side}_dollars_fp"]]
    elif msg.get(f"{side}_dollars") is not None:
        rows = [(_p(p), float(q)) for p, q in msg[f"{side}_dollars"]]
    else:
        rows = [(_p(float(p) / 100), float(q)) for p, q in (msg.get(side) or [])]
    for p, q in rows:
        if q > 0:
            out[p] = out.get(p, 0.0) + q
    return out


def top(yes, no):
    """(Yes bid, Yes ask, size) from the two sides' bids: 0.0 / 1.0 where a side is empty, size then None. Each side
    walked to LEG_DEPTH_USD ($1,000) and priced at the average of what it took, size the contracts taken on the
    thinner walk (depth.two_sided; Max, 12-10). LEG_DEPTH_USD=0: the best bids and the contracts at them, as before."""
    return depth.two_sided(yes.items(), no.items())


def refused_why(e):
    """Kalshi's reason for refusing the upgrade, in plain words."""
    why = e.body.strip()
    try:
        j = json.loads(e.body)
        err = j.get("error", j) if isinstance(j, dict) else {}
        if isinstance(err, dict):
            why = " ".join(str(x) for x in (err.get("code"), err.get("message") or err.get("msg")) if x) or why
        elif isinstance(err, str):
            why = err
    except ValueError:
        pass
    return f"Kalshi refused the websocket: {e.code} {why[:160] or 'no reason given'}".strip()


def part_of(ticker, n):
    """Which of the n connections a market is on: the same one every relist (a crc of its ticker)."""
    return zlib.crc32(ticker.encode()) % n if n > 1 else 0


class Feed:
    """The listing, the files and the connections. The markets are split across KALSHI_LIVE_CONNS (4) websocket
    connections, each with its one orderbook_delta subscription (Kalshi keeps one a channel a connection: a second
    subscribe is answered "ok" on sid 1, 12-13). Why split (Max, 12-13, "This is a huge error"): Kalshi ends a
    subscription whose buffer overflows in a burst (code 25, "Subscribe to a smaller subset of data, or ensure that
    your connection read throughput is optimized"); 12,750 markets on one did at the 1 PM ET kickoffs. Kalshi allows
    200 connections a key (docs.kalshi.com, rate limits)."""

    def __init__(self, kid, sign, out_dir, url=None):
        self.kid, self.sign, self.dir, self.url = kid, sign, out_dir, url or URL
        self.lock, self.stop = threading.Lock(), threading.Event()
        self.mk = {}          # ticker -> starts ms: the markets listed (the ones to watch)
        self.rows = {}        # series -> its markets as last listed (a series not read keeps its last list)
        self.idx, self.listed = None, 0.0
        self.state, self.why, self.up, self.dirty, self.written = "connecting", None, None, True, 0.0
        self.moved = None   # when Kalshi last sent a book or a change of one (ms), on any connection: the status file's
        n = max(1, int(_num("KALSHI_LIVE_CONNS", CONNS)))
        self.conns = [Conn(self, i, n) for i in range(n)]
        # Index files go on from the last one written here, so a restarted feed never reuses a name.
        gens = [int(g) for g in (os.path.basename(f).split(".")[1] for f in glob.glob(self.path("kalshi_live_index.*.json"))) if g.isdigit()]
        self.gen = max(gens or [0])
        self.gen0 = self.gen   # (no index of this process's yet)

    # -- files
    def path(self, name):
        return os.path.join(self.dir, name)

    def _write(self, name, obj):
        tmp = self.path(f".{name}.{os.getpid()}.{threading.get_ident()}.tmp")
        with open(tmp, "w") as f:
            json.dump(obj, f, separators=(",", ":"))
        os.replace(tmp, self.path(name))

    def write_index(self, props, starts):
        self.gen += 1
        self._write(f"kalshi_live_index.{self.gen}.json", {"gen": self.gen, "props": props, "starts": starts})
        # The one before is kept a while for a reader that took the live file just before this; older ones go.
        for f in glob.glob(self.path("kalshi_live_index.*.json")):
            g = os.path.basename(f).split(".")[1]
            if g.isdigit() and int(g) < self.gen - 1:
                try:
                    os.remove(f)
                except OSError:
                    pass
        self.dirty = True

    def write_live(self):
        """Every connection's live books in one file. The feed is live while any connection is (a market on one that
        is down is left out, as a closed market is); down, with the first one's reason, when none is."""
        books, watched, states = [], 0, []
        now = now_ms()
        for c in self.conns:
            c.tops()
            with c.lock:
                states.append((c.state, c.why))
                watched += len(c.subbed)
                if c.state == "live":
                    books += [(t, b["top"], b["t"]) for t, b in c.books.items()
                              if b["ok"] and b["top"] is not None and self.mk.get(t, 0) > now]
        with self.lock:
            if not self.stop.is_set():   # (stopped: as set_state left it)
                if any(st == "live" for st, _ in states):
                    self.state, self.why = "live", None
                elif any(st == "down" for st, _ in states):
                    self.state, self.why = "down", next((w for st, w in states if st == "down" and w), None)
            mine = self.gen > self.gen0
            head = {"book": BOOK, "gen": self.gen if mine else 0, "index": f"kalshi_live_index.{self.gen}.json" if mine else None,
                    "at": round(time.time(), 2), "state": self.state, "why": self.why,
                    "watched": watched, "up": self.up, "moved": self.moved, "pid": os.getpid()}
            live = self.state == "live"
            self.dirty = False
        # [bid, ask, size, changed, top bid, top ask]: each side walked to LEG_DEPTH_USD, and its best price (depth.py)
        m = {}
        if live:
            for t, tp, at in books:
                r = depth.row(tp)
                m[t] = r[:3] + [at] + r[3:]
        obj = dict(head, n=len(m), m=m)
        self._write("kalshi_live.json", obj)
        self._write("kalshi_live_status.json", {k: v for k, v in obj.items() if k != "m"})
        self.written = time.time()

    def set_state(self, state, why=None):
        with self.lock:
            self.state, self.why, self.dirty = state, why, True
        try:
            self.write_live()
        except OSError:
            pass

    # -- the market list
    def relist(self):
        """Read every series again; work out the markets to watch and the props index (a new gen when it changed)."""
        read = {}
        for s in ALL_SERIES:
            if self.stop.is_set():
                return
            try:
                self.rows[s] = read[s] = sk._markets(s, fresh=True)   # (REST: never its own saved list)
            except SystemExit as e:   # (scan_kalshi's way of saying a series couldn't be read): its last list stands
                print(f"kalshi_live: {e}", file=sys.stderr, flush=True)
        # Saved for the scanners and Fetch PM, who read it in place of REST (book_lists; Max, 12-8). A series not read
        # now keeps its last time and goes stale there.
        if read:
            book_lists.save("kalshi", read)
        now, mk, games = now_ms(), {}, {}
        for s, ms in self.rows.items():
            prop = PROP_OF.get(s)
            for m in ms:
                try:
                    t, starts = m["ticker"], starts_ms(m)
                except (KeyError, TypeError, ValueError):
                    continue
                if starts <= now:
                    continue
                mk[t] = starts
                if not prop:
                    continue
                parts = t.split("-")
                try:
                    name = novig.norm((m.get("yes_sub_title") or "").rsplit(":", 1)[0].strip())
                    line = str(float(m["floor_strike"]))
                except (KeyError, TypeError, ValueError):
                    continue
                if not name or len(parts) < 3:
                    continue
                games.setdefault((prop[0], name), {}).setdefault(parts[1], []).append((prop[1], line, t, starts))
        props = {sport: {} for sport in PROPS}
        for (sport, name), by in games.items():
            # One game a player, the soonest (as kalshi_props): tomorrow's line never answers for tonight's leg.
            g = min(by, key=lambda k: (min(x[3] for x in by[k]), k))
            for stat, line, t, _ in sorted(by[g]):
                props[sport].setdefault(name, {}).setdefault(stat, {})[line] = t
        idx = {"props": props, "starts": {t: mk[t] for t in sorted(mk)}}
        if idx != self.idx:
            self.write_index(idx["props"], idx["starts"])
            self.idx = idx
        with self.lock:
            self.mk = mk
        self.listed = time.time()
        for c in self.conns:
            c.need_sync = True

    def run(self):
        ppid = os.getppid()

        def parent():   # the server gone (this process orphaned): stop, so no one is left holding the socket
            while not self.stop.wait(5):
                if os.getppid() != ppid:
                    self.stop.set()
        threading.Thread(target=parent, daemon=True).start()
        self.set_state("connecting")
        # The first listing (65 series, ~15 s) before any socket opens: on 12-5 a socket left idle that long while
        # listing got no reply to its first subscribe.
        while not self.listed and not self.stop.is_set():
            self.relist()
            if not self.listed:
                self.stop.wait(5)
        self.up = now_ms()
        ts = [threading.Thread(target=c.run, daemon=True) for c in self.conns]
        for t in ts:
            t.start()
        refresh = _num("KALSHI_LIVE_REFRESH_S", 60)
        while not self.stop.is_set():
            # the file every second (sooner after a change); the list again every KALSHI_LIVE_REFRESH_S
            gap = time.time() - self.written
            if gap >= 1.0 or ((self.dirty or any(c.dirty for c in self.conns)) and gap >= 0.5):
                try:
                    self.write_live()
                except OSError as e:
                    print(f"kalshi_live: could not write the feed file: {e}", file=sys.stderr, flush=True)
            if time.time() - self.listed >= refresh:
                try:
                    self.relist()
                except Exception as e:  # noqa: BLE001  a list not read: the last one stands
                    print(f"kalshi_live: the list was not read: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
            self.stop.wait(0.1)
        for c in self.conns:
            c.close()
        for t in ts:
            t.join(timeout=5)


class Conn:
    """One websocket connection to Kalshi, its one orderbook_delta subscription, and its share of the markets
    (part_of). Mended on its own: a missed seq, an error on its sid (code 25) or "Unknown subscription ID" makes its
    subscription again; a dropped connection comes back. The other connections go on as they are."""

    def __init__(self, feed, i, n):
        self.feed, self.i, self.n = feed, i, n
        self.lock = threading.Lock()
        self.ws, self.id, self.replies, self.rcv = None, 0, {}, threading.Condition()
        self.rt = None        # the reader thread of this connection
        self.sid, self.seq, self.gapped = None, None, None   # the orderbook_delta subscription and its last seq
        self.last = time.time()   # when the subscription last sent anything (quiet())
        # ticker -> {"yes": {price: qty}, "no": {...}, "top": (bid, ask, size) or None, "t": ms, "ok": bool,
        # "chg": its levels changed since top was worked out (by the feed's writer: tops())}
        self.books = {}
        self.subbed = set()   # tickers on the subscription
        self.bad = {}         # ticker -> when the websocket said it doesn't know it
        self.need_sync, self.state, self.why, self.dirty, self.why_closed, self.odd = False, "connecting", None, True, None, 0
        self.chunk = int(_num("KALSHI_LIVE_CHUNK", 200))
        self.tag = f"kalshi_live[{i}]" if n > 1 else "kalshi_live"

    def log(self, text):
        print(f"{self.tag}: {text}", file=sys.stderr, flush=True)

    def close(self):
        ws = self.ws
        if ws is not None:
            try:
                ws.close()
            except OSError:
                pass

    def tops(self):
        """Each changed book's (Yes bid, Yes ask, size) worked out (top: each side walked to $1,000), its changed time
        moved where that changed. On the feed's writer thread, once a second: the reader only files a change, so it
        keeps up with Kalshi in a burst (until 12-13 it walked both sides on every delta)."""
        with self.lock:
            todo = [(t, dict(b["yes"]), dict(b["no"])) for t, b in self.books.items() if b["chg"]]
            for t, _, _ in todo:
                self.books[t]["chg"] = False
        if not todo:
            return
        got = [(t, top(y, n)) for t, y, n in todo]
        now = now_ms()
        with self.lock:
            for t, tp in got:
                b = self.books.get(t)
                if b is not None and tp != b["top"]:
                    b["top"], b["t"] = tp, now

    # -- requests
    def request(self, cmd, params, timeout=30):
        """Send a command with the next id and wait for its reply: (reply or None, error dict or None)."""
        with self.rcv:
            self.id += 1
            n = self.id
        self.ws.send_json({"id": n, "cmd": cmd, "params": params})
        end = time.time() + timeout
        with self.rcv:
            while n not in self.replies:
                left = end - time.time()
                gone = self.rt is not None and not self.rt.is_alive()   # (the reader ended: no reply will come)
                if left <= 0 or self.feed.stop.is_set() or self.ws is None or gone:
                    return None, {"code": "NO_REPLY", "msg": f"no reply to {cmd}"}
                self.rcv.wait(min(left, 1.0))
            msg = self.replies.pop(n)
        if msg.get("type") == "error":
            return msg, msg.get("msg") if isinstance(msg.get("msg"), dict) else {"code": None, "msg": str(msg.get("msg"))}
        return msg, None

    def sync(self):
        """The subscription made to match this connection's share of the market list: new tickers added, gone ones
        deleted, a chunk at a time."""
        self.need_sync = False
        now = now_ms()
        with self.feed.lock:
            mk = dict(self.feed.mk)
        with self.lock:
            self.bad = {k: t for k, t in self.bad.items() if time.time() - t < BAD_S}
            want = {t for t, s in mk.items() if s > now and t not in self.bad and part_of(t, self.n) == self.i}
            add, drop = sorted(want - self.subbed), sorted(self.subbed - want)
        if drop and not want and self.sid is not None:
            self.request("unsubscribe", {"sids": [self.sid]}, timeout=10)
            with self.lock:
                self.sid, self.seq = None, None
        elif drop and self.sid is not None:
            for i in range(0, len(drop), self.chunk):
                _, err = self.request("update_subscription", {"sids": [self.sid], "market_tickers": drop[i:i + self.chunk],
                                                              "action": "delete_markets"})
                if err and err.get("code") == "NO_REPLY":
                    raise Closed(self.why_closed or "no reply from Kalshi to a delete_markets")
                if err:
                    self.log(f"delete_markets refused: {err}")
                    if err.get("code") == 7 or "unknown subscription" in str(err.get("msg") or "").lower():
                        with self.lock:
                            self.gapped = self.gapped or time.time()
                        return
        with self.lock:
            self.subbed -= set(drop)
            for t in [t for t in self.books if t not in want]:   # (gone, or held back since a resubscribe)
                self.books.pop(t, None)
            self.dirty = True
        todo = [add[i:i + self.chunk] for i in range(0, len(add), self.chunk)]
        while todo and not self.feed.stop.is_set():
            part = todo.pop(0)
            if self.sid is None:
                _, err = self.request("subscribe", {"channels": ["orderbook_delta"], "market_tickers": part})
            else:
                _, err = self.request("update_subscription", {"sids": [self.sid], "market_tickers": part, "action": "add_markets"})
            if err is None:
                with self.lock:
                    self.subbed |= set(part)
                continue
            if err.get("code") == "NO_REPLY":
                raise Closed(self.why_closed or "no reply from Kalshi to a subscribe")
            text = str(err.get("msg") or "").lower()
            if err.get("code") == 7 or "unknown subscription" in text:
                # The subscription is gone on Kalshi's side (an error that ended it went unseen): its books are
                # frozen. Made again from nothing, every book held back till its fresh snapshot (resub).
                self.log(f"subscribe refused: {err}: subscribing again")
                with self.lock:
                    self.gapped = self.gapped or time.time()
                return
            if err.get("code") == 16 or "not found" in text:   # a ticker it doesn't know: find it, leave it out a while
                if len(part) > 1:
                    h = len(part) // 2
                    todo[:0] = [part[:h], part[h:]]
                else:
                    with self.lock:
                        self.bad[part[0]] = time.time()
                continue
            self.log(f"subscribe refused: {err}")

    def resub(self):
        """A missed message, or a subscription Kalshi ended: made again, every book held back till its fresh snapshot."""
        with self.lock:
            old = self.sid
            self.sid, self.seq, self.gapped, self.subbed = None, None, None, set()
            for b in self.books.values():
                b["ok"] = False
            self.dirty = True
        self.last = time.time()
        if old is not None:
            _, err = self.request("unsubscribe", {"sids": [old]}, timeout=10)
            if err and err.get("code") == "NO_REPLY":
                raise Closed("no reply from Kalshi to an unsubscribe")
        self.need_sync = True

    def quiet(self):
        """Nothing on the subscription for KALSHI_LIVE_QUIET_S (300; 0: never), with markets on it: made again,
        whatever ended it. A second guard after 12-13, when an end Kalshi sent went unread and the books were written
        as live, frozen, for an hour and a half: a few thousand markets with no change in five minutes is not a quiet
        market."""
        q = _num("KALSHI_LIVE_QUIET_S", QUIET_S)
        with self.lock:
            dead = q > 0 and self.subbed and not self.gapped and time.time() - self.last > q
            if dead:
                self.gapped = time.time()
        if dead:
            self.log(f"nothing on the subscription ({len(self.subbed)} markets) for {time.time() - self.last:.0f} s: subscribing again")

    # -- messages
    def snapshot(self, msg):
        t = msg.get("market_ticker")
        if not t:
            return
        yes, no = levels(msg, "yes"), levels(msg, "no")
        with self.lock:
            cur = self.books.get(t)
            # (its top worked out by tops(), within the second: the book before's kept till then, the file leaving out
            # a book with none yet)
            self.books[t] = {"yes": yes, "no": no, "top": cur["top"] if cur else None, "ok": True,
                             "t": cur["t"] if cur else now_ms(), "chg": True}
            self.dirty = True

    def delta(self, msg):
        t = msg.get("market_ticker")
        with self.lock:
            b = self.books.get(t)
            if not b or not b["ok"]:
                return
            side = b.get(msg.get("side"))
            if side is None:
                return
            if msg.get("price_dollars") is not None:
                p = _p(msg["price_dollars"])
            else:
                p = _p(float(msg["price"]) / 100)
            d = float(msg["delta_fp"] if msg.get("delta_fp") is not None else msg.get("delta") or 0)
            q = side.get(p, 0.0) + d
            if q > 1e-9:
                side[p] = q
            else:
                side.pop(p, None)
            b["chg"] = self.dirty = True

    def reader(self, ws):
        """Read every message until the connection ends (Pings answered inside recv)."""
        try:
            while not self.feed.stop.is_set():
                raw = ws.recv(timeout=40)
                if raw is None:
                    raise Closed("nothing from Kalshi in 40 s")
                msg = json.loads(raw)
                typ, sid, seq = msg.get("type"), msg.get("sid"), msg.get("seq")
                body = msg.get("msg") if isinstance(msg.get("msg"), dict) else {}
                take = False
                with self.lock:
                    if typ == "subscribed" and body.get("channel") == "orderbook_delta":
                        self.sid, self.seq, self.gapped = body.get("sid"), None, None
                        self.last = time.time()
                    elif typ == "error" and sid is not None and sid == self.sid and not self.gapped:
                        # Kalshi ended the subscription ("Subscription buffer overflow", code 25): no more deltas
                        # come on it, and every update to it is "Unknown subscription ID". 12-13: the feed kept
                        # writing its books as live, frozen from 18:00 UTC, and they priced legs for an hour and a
                        # half (Aday Mara U7.5 rebounds at +122, the books near +195). Made again, as after a gap.
                        self.gapped = time.time()
                        self.log(f"Kalshi ended the subscription ({body.get('code')} {body.get('msg')}, "
                                 f"{len(self.subbed)} markets): subscribing again")
                    elif sid is not None and sid == self.sid and not self.gapped:
                        if isinstance(seq, int) and self.seq is not None and seq != self.seq + 1:
                            # a message missed: some book is wrong; the main loop makes the subscription again
                            self.gapped = time.time()
                            self.log(f"seq {self.seq} then {seq}: subscribing again")
                        else:
                            if isinstance(seq, int):
                                self.seq = seq
                            self.last = time.time()
                            self.feed.moved = now_ms()
                            take = True
                if take and typ == "orderbook_snapshot":
                    self.snapshot(body)
                elif take and typ == "orderbook_delta":
                    self.delta(body)
                if isinstance(msg.get("id"), int):
                    with self.rcv:
                        self.replies[msg["id"]] = msg
                        self.rcv.notify_all()
                elif typ == "error" or (typ not in ("orderbook_snapshot", "orderbook_delta", "subscribed", "ok",
                                                    "unsubscribed") and self.odd < 5):
                    self.odd += 1   # (something not asked for: shown, a few a connection)
                    self.log(f"Kalshi said {raw[:300]}")
        except (Closed, OSError, ValueError, KeyError, TypeError) as e:
            self.why_closed = str(e).replace("Novig", "Kalshi") if isinstance(e, Closed) else f"{type(e).__name__}: {e}"
        finally:
            with self.rcv:
                self.rcv.notify_all()

    # -- one connection
    def headers(self):
        """The upgrade's headers, signed as a REST call is: timestamp + GET + the websocket's path."""
        ts = str(now_ms())
        path = urllib.parse.urlsplit(self.feed.url).path or "/"
        return {"KALSHI-ACCESS-KEY": self.feed.kid, "KALSHI-ACCESS-TIMESTAMP": ts,
                "KALSHI-ACCESS-SIGNATURE": base64.b64encode(self.feed.sign((ts + "GET" + path).encode())).decode()}

    def set_state(self, state, why=None):
        with self.lock:
            self.state, self.why, self.dirty = state, why, True

    def session(self):
        self.set_state("connecting")
        ws = WS(self.feed.url, self.headers())
        with self.lock:
            self.ws, self.id, self.replies, self.why_closed, self.odd = ws, 0, {}, None, 0
            self.sid, self.seq, self.gapped, self.books, self.subbed = None, None, None, {}, set()
        self.need_sync, self.last = True, time.time()
        rt = threading.Thread(target=self.reader, args=(ws,), daemon=True)
        self.rt = rt
        rt.start()
        try:
            while not self.feed.stop.is_set() and rt.is_alive():
                self.quiet()
                if self.gapped:
                    self.resub()
                if self.need_sync and rt.is_alive():
                    self.sync()
                if self.state != "live" and rt.is_alive():
                    self.set_state("live")
                    # (once a connection: the logs show it came up)
                    self.log(f"live, {len(self.subbed)} markets subscribed")
                time.sleep(0.25)
        finally:
            self.ws = None
            ws.close()
            rt.join(timeout=5)
        raise Closed(self.why_closed or "the connection ended")

    def run(self):
        wait = 5.0
        if self.i:
            self.feed.stop.wait(min(self.i, 5))   # (the connections opened a second apart)
        while not self.feed.stop.is_set():
            t0 = time.time()
            try:
                self.session()
            except UpgradeRefused as e:
                why = refused_why(e)
                self.set_state("down", why)
                self.log(why)
                # a key Kalshi doesn't take: no point asking every few seconds. A 429: Kalshi asks us to back off.
                wait = 300.0 if e.code in (401, 403) else max(wait, 60.0 if e.code == 429 else 30.0)
            except (Closed, OSError) as e:
                if self.feed.stop.is_set():   # (told to stop: the socket was closed here, nothing to say)
                    break
                why = str(e).replace("Novig", "Kalshi")[:200]
                self.set_state("down", why)
                self.log(why)
            if time.time() - t0 > 120:
                wait = 5.0   # it was up a while: try again soon
            self.feed.stop.wait(wait)
            wait = min(300.0, wait * 2)


def main():
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--stream", action="store_true", help="run the feed until stopped")
    ap.add_argument("--status", action="store_true", help="print what the feed last wrote")
    a = ap.parse_args()
    d = novig.live_dir()
    if a.status:
        try:
            j = json.load(open(os.path.join(d, "kalshi_live_status.json")))
        except (OSError, ValueError) as e:
            print(f"no feed file in {d}: {e}")
            return 1
        j["age_s"] = round(time.time() - (j.get("at") or 0), 1)
        print(json.dumps(j, indent=1))
        return 0
    if not a.stream:
        ap.print_help()
        return 2
    try:
        kid, sign = sk._signer()
    except SystemExit as e:
        print(f"kalshi_live: {e}", file=sys.stderr)
        return 2
    feed = Feed(kid, sign, d)
    import signal

    def bye(*_):
        feed.stop.set()
    signal.signal(signal.SIGTERM, bye)
    signal.signal(signal.SIGINT, bye)
    print(f"kalshi_live: watching {len(ALL_SERIES)} series on {feed.url}, listing from {sk.HOST}", file=sys.stderr, flush=True)
    feed.run()
    feed.set_state("down", "stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
