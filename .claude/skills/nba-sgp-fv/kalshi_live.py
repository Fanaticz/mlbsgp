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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import novig  # noqa: E402  norm, live_dir
import scan_kalshi as sk  # noqa: E402  _signer, _markets, the series
import book_lists  # noqa: E402  the list as read, for the other scripts
import depth  # noqa: E402  each side walked to $1,000

from novig_live import WS, Closed, UpgradeRefused, now_ms, _num  # noqa: E402  (Novig's feed: the same websocket client)

URL = os.environ.get("KALSHI_WS_URL") or "wss://external-api-ws.kalshi.com/trade-api/ws/v2"
BOOK = "kalshi"
BAD_S = 600   # a ticker the websocket said it doesn't know: not asked for again for this long
# The most markets on one subscription (KALSHI_LIVE_SUB_MAX). Kalshi keeps a buffer a subscription and ends one that
# overflows in a burst (code 25, "Subscribe to a smaller subset of data, or ensure that your connection read
# throughput is optimized": docs.kalshi.com). 12-13 at noon CT, the 1 PM ET kickoffs: the one subscription of 12,750
# markets overflowed. 2,000 a subscription is 7 of them.
SUB_MAX = 2000
QUIET_S = 300.0   # a subscription with nothing on it this long is made again (KALSHI_LIVE_QUIET_S; quiet())

# The player props the scanners read, by sport, each series with its stat (the scanners' own names).
PROPS = {"nba": dict(sk.SERIES, **sk.STOCK_SERIES, **sk.NEST_SERIES, **sk.DD_SERIES),
         "nfl": dict(sk.NFL_SERIES),
         "nhl": dict(sk.NHL_SERIES)}
# The game lines they read: watched, not indexed.
LINES = list(dict.fromkeys(list(sk.NBA_GAME_SERIES) + list(sk.LINE_SERIES) + list(sk.NFL_LINE_SERIES)
                           + list(sk.CBB_SERIES) + list(sk.CFB_SERIES)
                           + list(sk.NHL_LINE_SERIES)   # NHL's since 12-9: every book's NHL line is priced off this feed (game_lines.feed_lines)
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


class Feed:
    def __init__(self, kid, sign, out_dir, url=None):
        self.kid, self.sign, self.dir, self.url = kid, sign, out_dir, url or URL
        self.lock, self.stop = threading.Lock(), threading.Event()
        self.ws, self.id, self.replies, self.rcv = None, 0, {}, threading.Condition()
        self.rt = None        # the reader thread of this connection
        # The orderbook_delta subscriptions, several of up to KALSHI_LIVE_SUB_MAX markets each (12-13: one of 12,750
        # overflowed in a burst and Kalshi ended it): sid -> {"seq": its last seq, "tickers": set, "gapped": when a
        # message was missed or Kalshi ended it, else None}. where: ticker -> the sid it is on.
        self.subs, self.where = {}, {}
        self.sub_max = max(1, int(_num("KALSHI_LIVE_SUB_MAX", SUB_MAX)))
        # ticker -> {"yes": {price: qty}, "no": {...}, "top": (bid, ask, size) or None, "t": ms, "ok": bool,
        # "chg": levels changed since top was worked out (by the writer, off the reader's thread: tops())}
        self.books = {}
        self.mk = {}          # ticker -> starts ms: the markets listed (the ones to watch)
        self.rows = {}        # series -> its markets as last listed (a series not read keeps its last list)
        self.bad = {}         # ticker -> when the websocket said it doesn't know it
        self.idx, self.listed, self.need_sync = None, 0.0, False
        self.state, self.why, self.up, self.dirty, self.written, self.why_closed, self.odd = "connecting", None, None, True, 0.0, None, 0
        self.chunk = int(_num("KALSHI_LIVE_CHUNK", 200))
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

    def tops(self):
        """Each changed book's (Yes bid, Yes ask, size) worked out (top: each side walked to $1,000), and its changed
        time moved where that changed. Here, on the writer's thread, and not on each delta as the reader read it
        (until 12-13): the reader only files the change, so it keeps up with Kalshi in a burst."""
        with self.lock:
            todo = [(t, dict(b["yes"]), dict(b["no"])) for t, b in self.books.items() if b.get("chg")]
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
            self.dirty = True

    def write_live(self):
        self.tops()
        with self.lock:
            live, now = self.state == "live", now_ms()
            books = [(t, b["top"], b["t"]) for t, b in self.books.items()
                     if b["ok"] and b["top"] is not None and self.mk.get(t, 0) > now] if live else []
            mine = self.gen > self.gen0
            head = {"book": BOOK, "gen": self.gen if mine else 0, "index": f"kalshi_live_index.{self.gen}.json" if mine else None,
                    "at": round(time.time(), 2), "state": self.state, "why": self.why,
                    "watched": len(self.where), "up": self.up, "pid": os.getpid()}
            self.dirty = False
        # [bid, ask, size, changed, top bid, top ask]: each side walked to LEG_DEPTH_USD, and its best price (depth.py)
        m = {}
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
        self.listed, self.need_sync = time.time(), True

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
                if left <= 0 or self.stop.is_set() or self.ws is None or gone:
                    return None, {"code": "NO_REPLY", "msg": f"no reply to {cmd}"}
                self.rcv.wait(min(left, 1.0))
            msg = self.replies.pop(n)
        if msg.get("type") == "error":
            return msg, msg.get("msg") if isinstance(msg.get("msg"), dict) else {"code": None, "msg": str(msg.get("msg"))}
        return msg, None

    def gap(self, sid):
        """The subscription `sid` to be made again (resub, from the main loop)."""
        with self.lock:
            S = self.subs.get(sid)
            if S is not None and not S["gapped"]:
                S["gapped"] = time.time()

    def sync(self):
        """The subscriptions made to match the market list: gone tickers deleted from theirs (a subscription left
        empty unsubscribed), new ones added a chunk at a time to a subscription with room, else to a new one."""
        self.need_sync = False
        now = now_ms()
        with self.lock:
            self.bad = {k: t for k, t in self.bad.items() if time.time() - t < BAD_S}
            want = {t for t, s in self.mk.items() if s > now and t not in self.bad}
            add, drop = sorted(want - set(self.where)), sorted(set(self.where) - want)
            by = {}
            for t in drop:
                by.setdefault(self.where[t], []).append(t)
        for sid, ts in by.items():
            with self.lock:
                S = self.subs.get(sid)
                whole = S is not None and set(ts) >= S["tickers"]
            if S is None or S["gapped"]:
                continue
            if whole:
                with self.lock:
                    self.subs.pop(sid, None)
                _, err = self.request("unsubscribe", {"sids": [sid]}, timeout=10)
                if err and err.get("code") == "NO_REPLY":
                    raise Closed(self.why_closed or "no reply from Kalshi to an unsubscribe")
            else:
                for i in range(0, len(ts), self.chunk):
                    _, err = self.request("update_subscription", {"sids": [sid], "market_tickers": ts[i:i + self.chunk],
                                                                  "action": "delete_markets"})
                    if err and err.get("code") == "NO_REPLY":
                        raise Closed(self.why_closed or "no reply from Kalshi to a delete_markets")
                    if err:
                        print(f"kalshi_live: delete_markets refused: {err}", file=sys.stderr, flush=True)
                        if err.get("code") == 7 or "unknown subscription" in str(err.get("msg") or "").lower():
                            self.gap(sid)   # (ended on Kalshi's side unseen: made again)
                            break
            with self.lock:
                for t in ts:
                    self.where.pop(t, None)
                    if S is not None:
                        S["tickers"].discard(t)
        with self.lock:
            for t in [t for t in self.books if t not in want]:   # (gone, or held back since a resubscribe)
                self.books.pop(t, None)
            self.dirty = True
        todo = [add[i:i + self.chunk] for i in range(0, len(add), self.chunk)]
        while todo and not self.stop.is_set():
            part = todo.pop(0)
            with self.lock:
                sid = next((k for k, S in sorted(self.subs.items(), key=lambda x: str(x[0]))
                            if not S["gapped"] and len(S["tickers"]) + len(part) <= self.sub_max), None)
            if sid is None:
                reply, err = self.request("subscribe", {"channels": ["orderbook_delta"], "market_tickers": part})
                if err is None:
                    sid = ((reply or {}).get("msg") or {}).get("sid")
                    if sid is None:   # (a reply with no sid: the subscription the reader saw made, with nothing on it yet)
                        with self.lock:
                            new = [k for k, S in self.subs.items() if not S["tickers"] and not S["gapped"]]
                        sid = new[-1] if new else None
                    if sid is None:
                        print(f"kalshi_live: subscribed, but no sid in the reply: {str(reply)[:200]}", file=sys.stderr, flush=True)
                        todo.insert(0, part)
                        time.sleep(1)
                        continue
            else:
                _, err = self.request("update_subscription", {"sids": [sid], "market_tickers": part, "action": "add_markets"})
            if err is None:
                with self.lock:
                    S = self.subs.setdefault(sid, {"seq": None, "tickers": set(), "gapped": None, "last": time.time()})
                    S["tickers"] |= set(part)
                    for t in part:
                        self.where[t] = sid
                continue
            if err.get("code") == "NO_REPLY":
                raise Closed(self.why_closed or "no reply from Kalshi to a subscribe")
            text = str(err.get("msg") or "").lower()
            if err.get("code") == 7 or "unknown subscription" in text:
                # The subscription is gone on Kalshi's side (an error that ended it went unseen): its books are
                # frozen. Made again from nothing, its books held back till their fresh snapshots (resub); this part
                # goes on another subscription.
                print(f"kalshi_live: subscribe refused: {err}: subscribing again", file=sys.stderr, flush=True)
                if sid is not None:
                    self.gap(sid)
                todo.insert(0, part)
                continue
            if err.get("code") == 16 or "not found" in text:   # a ticker it doesn't know: find it, leave it out a while
                if len(part) > 1:
                    h = len(part) // 2
                    todo[:0] = [part[:h], part[h:]]
                else:
                    with self.lock:
                        self.bad[part[0]] = time.time()
                continue
            print(f"kalshi_live: subscribe refused: {err}", file=sys.stderr, flush=True)

    def quiet(self):
        """A subscription with markets on it and no message for KALSHI_LIVE_QUIET_S (300; 0: never) is made again,
        whatever stopped it: a second guard after 12-13, when an end Kalshi sent went unread and the books stayed
        frozen, written as live, for an hour and a half. Thousands of markets with nothing for five minutes is not a
        quiet market."""
        q = _num("KALSHI_LIVE_QUIET_S", QUIET_S)
        if q <= 0:
            return
        now = time.time()
        with self.lock:
            dead = [(k, len(S["tickers"]), now - S["last"]) for k, S in self.subs.items()
                    if S["tickers"] and not S["gapped"] and now - S["last"] > q]
            for k, _, _ in dead:
                self.subs[k]["gapped"] = now
        for k, n, gap in dead:
            print(f"kalshi_live: nothing on subscription {k} ({n} markets) for {gap:.0f} s: subscribing again",
                  file=sys.stderr, flush=True)

    def resub(self, sid):
        """A subscription with a missed message, or one Kalshi ended: unsubscribed, its books held back till their
        fresh snapshots come, its tickers subscribed again by the next sync (the other subscriptions untouched)."""
        with self.lock:
            S = self.subs.pop(sid, None)
            for t in (S or {}).get("tickers", ()):
                self.where.pop(t, None)
                b = self.books.get(t)
                if b is not None:
                    b["ok"] = False
            self.dirty = True
        if S is not None:
            _, err = self.request("unsubscribe", {"sids": [sid]}, timeout=10)
            if err and err.get("code") == "NO_REPLY":
                raise Closed("no reply from Kalshi to an unsubscribe")
        self.need_sync = True

    # -- messages
    def snapshot(self, msg):
        t = msg.get("market_ticker")
        if not t:
            return
        yes, no = levels(msg, "yes"), levels(msg, "no")
        with self.lock:
            cur = self.books.get(t)
            # (its top and changed time worked out by tops(): kept from the book before until then, the file leaving
            # out a book with none yet)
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
            while not self.stop.is_set():
                raw = ws.recv(timeout=40)
                if raw is None:
                    raise Closed("nothing from Kalshi in 40 s")
                msg = json.loads(raw)
                typ, sid, seq = msg.get("type"), msg.get("sid"), msg.get("seq")
                body = msg.get("msg") if isinstance(msg.get("msg"), dict) else {}
                take = False
                with self.lock:
                    S = self.subs.get(sid) if sid is not None else None
                    if typ == "subscribed" and body.get("channel") == "orderbook_delta":
                        self.subs.setdefault(body.get("sid"), {"seq": None, "tickers": set(), "gapped": None, "last": time.time()})
                    elif S is not None and S["gapped"]:
                        pass   # (being made again: nothing on it is read)
                    elif S is not None and typ == "error":
                        # Kalshi ended the subscription ("Subscription buffer overflow", code 25): no more deltas
                        # come on it, and every update to it is "Unknown subscription ID". 12-13: the feed kept
                        # writing its books as live, frozen from 18:00 UTC, and they priced legs for an hour and a
                        # half (Aday Mara U7.5 rebounds at +122, the books near +195). Made again, as after a gap.
                        S["gapped"] = time.time()
                        print(f"kalshi_live: Kalshi ended subscription {sid} ({body.get('code')} {body.get('msg')}, "
                              f"{len(S['tickers'])} markets): subscribing again", file=sys.stderr, flush=True)
                    elif S is not None:
                        if isinstance(seq, int) and S["seq"] is not None and seq != S["seq"] + 1:
                            # a message missed: some book on it is wrong; the main loop makes it again
                            S["gapped"] = time.time()
                            print(f"kalshi_live: seq {S['seq']} then {seq} on subscription {sid}: subscribing again",
                                  file=sys.stderr, flush=True)
                        else:
                            if isinstance(seq, int):
                                S["seq"] = seq
                            S["last"] = time.time()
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
                    print(f"kalshi_live: Kalshi said {raw[:300]}", file=sys.stderr, flush=True)
        except (Closed, OSError, ValueError, KeyError, TypeError) as e:
            self.why_closed = str(e).replace("Novig", "Kalshi") if isinstance(e, Closed) else f"{type(e).__name__}: {e}"
        finally:
            with self.rcv:
                self.rcv.notify_all()

    # -- one connection
    def headers(self):
        """The upgrade's headers, signed as a REST call is: timestamp + GET + the websocket's path."""
        ts = str(now_ms())
        path = urllib.parse.urlsplit(self.url).path or "/"
        return {"KALSHI-ACCESS-KEY": self.kid, "KALSHI-ACCESS-TIMESTAMP": ts,
                "KALSHI-ACCESS-SIGNATURE": base64.b64encode(self.sign((ts + "GET" + path).encode())).decode()}

    def session(self):
        self.set_state("connecting")
        if not self.listed:
            # The first listing (46 series, ~15 s) before the socket opens: on 12-5 a socket left idle that long while
            # listing got no reply to its first subscribe.
            self.relist()
        ws = WS(self.url, self.headers())
        with self.lock:
            self.ws, self.id, self.replies, self.why_closed, self.odd = ws, 0, {}, None, 0
            self.subs, self.where, self.books = {}, {}, {}
        self.need_sync = True
        rt = threading.Thread(target=self.reader, args=(ws,), daemon=True)
        self.rt = rt
        rt.start()
        done = threading.Event()

        def writer():   # the file every second (sooner after a change), whatever the main loop is waiting on
            while not done.is_set():
                gap = time.time() - self.written
                if gap >= 1.0 or (self.dirty and gap >= 0.5):
                    try:
                        self.write_live()
                    except OSError as e:
                        print(f"kalshi_live: could not write the feed file: {e}", file=sys.stderr, flush=True)
                done.wait(0.1)
        wt = threading.Thread(target=writer, daemon=True)
        wt.start()
        self.up = now_ms()
        refresh = _num("KALSHI_LIVE_REFRESH_S", 60)
        try:
            while not self.stop.is_set() and rt.is_alive():
                if not self.listed or time.time() - self.listed >= refresh:
                    self.relist()
                self.quiet()
                for sid in [k for k, S in list(self.subs.items()) if S["gapped"]]:
                    self.resub(sid)
                if self.need_sync and rt.is_alive():
                    self.sync()
                if self.state != "live" and rt.is_alive():
                    self.set_state("live")
                    # (once a connection: the logs show it came up)
                    with self.lock:
                        sizes = {k: len(S["tickers"]) for k, S in self.subs.items()}
                    print(f"kalshi_live: live, {len(self.where)} markets subscribed on {len(sizes)} subscriptions {sizes}",
                          file=sys.stderr, flush=True)
                time.sleep(0.25)
        finally:
            self.ws = None
            done.set()
            ws.close()
            rt.join(timeout=5)
            wt.join(timeout=5)
        raise Closed(self.why_closed or "the connection ended")

    def run(self):
        wait = 5.0
        ppid = os.getppid()

        def parent():   # the server gone (this process orphaned): stop, so no one is left holding the socket
            while not self.stop.wait(5):
                if os.getppid() != ppid:
                    self.stop.set()
        threading.Thread(target=parent, daemon=True).start()
        while not self.stop.is_set():
            t0 = time.time()
            try:
                self.session()
            except UpgradeRefused as e:
                why = refused_why(e)
                self.set_state("down", why)
                print(f"kalshi_live: {why}", file=sys.stderr, flush=True)
                # a key Kalshi doesn't take: no point asking every few seconds. A 429: Kalshi asks us to back off.
                wait = 300.0 if e.code in (401, 403) else max(wait, 60.0 if e.code == 429 else 30.0)
            except (Closed, OSError) as e:
                if self.stop.is_set():   # (told to stop: the socket was closed here, nothing to say)
                    break
                why = str(e).replace("Novig", "Kalshi")[:200]
                self.set_state("down", why)
                print(f"kalshi_live: {why}", file=sys.stderr, flush=True)
            if time.time() - t0 > 120:
                wait = 5.0   # it was up a while: try again soon
            self.stop.wait(wait)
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
