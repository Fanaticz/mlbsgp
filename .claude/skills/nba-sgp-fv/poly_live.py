#!/usr/bin/env python3
"""Polymarket US's live order books, kept current over its markets websocket (/v1/ws/markets), for every script
on the server.

  python3 poly_live.py --stream        # run the feed (server.js starts it when the Polymarket key is set)
  python3 poly_live.py --status        # what the feed last wrote: state, why, markets, its age

Why (Max, 12-5: "I guess add poly websocket", "What if we just updated every FV every 1 minute?"): a leg's fair
value is Novig's book, Kalshi's and Polymarket's together (docs/live_books_plan.md). Polymarket's book is read off
its REST order book one market a call (scan_polymarket.book), so a whole board's books take a while and are old by
the end of a pass. This holds every watched market's top of book as Polymarket changes it.

The key: the account's API key, as scan_polymarket signs with (POLYMARKET_KEY_ID, POLYMARKET_SECRET_KEY). The
handshake carries X-PM-Access-Key, X-PM-Timestamp (ms) and X-PM-Signature, the Ed25519 signature of
timestamp + "GET" + "/v1/ws/markets" (docs.polymarket.us: WebSocket overview). POLY_WS_URL points it elsewhere
(the offline check).

What it watches: the open markets, on games not started, of every market type the scanners read: NBA props
(scan_polymarket.TYPES, STOCK_TYPES) and game lines (NBA_LINES), NFL props (NFL_TYPES) and game lines (NFL_LINES),
college basketball (CBB_LINES) and college football (CFB_LINES) game lines. The list is scan_polymarket.events,
one call a game, read again every POLY_LIVE_REFRESH_S (120): new markets are subscribed, closed ones dropped.
POLY_LIVE_LEAGUES (nba,nfl,cbb,cfb) says which leagues.

A subscription takes at most 100 markets (the Markets WebSocket page), so the markets go in several, each with its
own requestId, full market data, debounced. Each market-data message is the whole top of the book for one market,
and replaces what was held. Its bid and ask are read as scan_polymarket.book reads the REST book: orders under
DUST (10) shares are not a quote.

Files, beside Novig's (novig.live_dir(): NOVIG_LIVE_DIR, else NBA_DATA_DIR, else /data/nba, else the temp dir),
written whole to a temp name and renamed:
  polymarket_live.json           {"book": "polymarket", "gen", "index", "at" (s), "state", "why", "n",
                                  "m": {market slug: [bid, ask, size, changed ms]}}   every second
  polymarket_live_index.<gen>.json  {"gen", "props": {sport: {novig.norm(name): {stat: {line: slug}}}},
                                  "starts": {slug: starts ms}}   a new one when the market list changes
  polymarket_live_status.json    polymarket_live.json without "m", for the server's Scanner page
"""
import base64
import glob
import json
import os
import sys
import threading
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import novig  # noqa: E402  norm, live_dir
from novig_live import WS, Closed, UpgradeRefused  # noqa: E402  the websocket client, the standard library only
import scan_polymarket as P  # noqa: E402  the key, the listing, the market types, DUST

BOOK = "polymarket"
URL = os.environ.get("POLY_WS_URL") or "wss://api.polymarket.us/v1/ws/markets"
LEAGUES = ("nba", "nfl", "cbb", "cfb")
# The props the scanners read, by sport, and the game lines (watched, not indexed: the boards' legs carry their slugs).
PROPS = {"nba": dict(P.TYPES, **P.STOCK_TYPES), "nfl": P.NFL_TYPES}
LINES = {"nba": P.NBA_LINES, "nfl": P.NFL_LINES, "cbb": P.CBB_LINES, "cfb": P.CFB_LINES}
SPORTS = ("nba", "nfl", "nhl")   # the index's sports (Polymarket lists no NHL props: an empty one, so a reader finds the key)
MAX_SUB = 100   # markets a subscription may take
BAD_S = 600     # a market whose subscribe was refused: not asked for again for this long
OPEN = "MARKET_STATE_OPEN"


def _num(name, dflt):
    try:
        v = float(os.environ.get(name) or dflt)
        return v if v > 0 else dflt
    except ValueError:
        return dflt


def now_ms():
    return int(time.time() * 1000)


def _said(e):
    """novig_live's websocket names Novig in what it says; this is Polymarket's socket."""
    return str(e).replace("Novig", "Polymarket")


def signed_headers(path):
    """The handshake's headers: the same scheme as scan_polymarket.call's signed REST."""
    kid, sign = P._signer()
    ts = str(now_ms())
    return {"X-PM-Access-Key": kid, "X-PM-Timestamp": ts,
            "X-PM-Signature": base64.b64encode(sign((ts + "GET" + path).encode())).decode()}


def top(md):
    """(bid, ask, shares on the thinner of the two) off one market-data message, by scan_polymarket.book's rule:
    every order under DUST shares left out, bid 0.0 / ask 1.0 where a side has no other order, the shares None then.
    (book() reads the REST book and keeps its rule inside it, so it is written again here, the same.)"""
    def side(rows, best):
        try:
            real = [(float(x["px"]["value"]), float(x["qty"])) for x in rows or []]
        except (ValueError, KeyError, TypeError):
            return None
        real = [x for x in real if x[1] >= P.DUST and 0 < x[0] < 1]
        return best(real) if real else None
    b, o = side(md.get("bids"), max), side(md.get("offers"), min)
    return (b[0] if b else 0.0, o[0] if o else 1.0, min(b[1], o[1]) if b and o else None)


def _load(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def wanted(d):
    """What Polymarket's books are needed for (Max, 12-6: "Could we use Novig and Kalshi to help select markets we
    need??"). A Polymarket book counts in a leg's fair value only beside Novig's or Kalshi's on the same player, stat
    and line (scan.two_books), and a game line only for a leg on a board (leg_refresh, by its slug). On 12-5 the feed
    watched all 12,500 Polymarket markets and the connection was closed every 45-95 s; this is ~4,000.

    {"props": {(sport, name, stat, line)} or None, "slugs": {slug} or None, "sports": {sport}}:
      props   Novig's (its feed's market file) and Kalshi's (its feed's index) props; None when neither file is there.
      slugs   the Polymarket legs on the boards (leg_watch.json); None when there is no such file.
      sports  the sports of those legs (a college league is not listed at all without one).
    POLY_LIVE_ALL=1: everything, as before."""
    if os.environ.get("POLY_LIVE_ALL") == "1":
        return {"props": None, "slugs": None, "sports": set()}
    props, seen = set(), False
    nl = _load(os.path.join(d, "novig_live.json")) or {}
    nm = _load(os.path.join(d, os.path.basename(nl["markets"]))) if nl.get("markets") else None
    if isinstance(nm, dict):
        seen = True
        for lg, items in (nm.get("leagues") or {}).items():
            sport = str(lg).lower()
            for m in items or []:
                stat = novig.STAT.get(m.get("marketType"))
                try:
                    line = str(float(m["strike"]))
                    desc = m.get("description") or ""
                    name = desc[:desc.index(" " + str(m["strike"]) + " ")]
                except (KeyError, TypeError, ValueError):
                    continue
                if stat and name:
                    props.add((sport, novig.norm(name), stat, line))
    kl = _load(os.path.join(d, "kalshi_live.json")) or {}
    ki = _load(os.path.join(d, os.path.basename(kl["index"]))) if kl.get("index") else None
    if isinstance(ki, dict):
        seen = True
        for sport, names in (ki.get("props") or {}).items():
            for name, stats in (names or {}).items():
                for stat, lines in (stats or {}).items():
                    for line in lines or {}:
                        props.add((sport, name, stat, line))
    lw = _load(os.path.join(d, "leg_watch.json"))
    slugs, sports = None, set()
    if isinstance(lw, dict):
        slugs = set()
        for L in (lw.get("legs") or {}).values():
            pm = (L or {}).get("polymarket") or {}
            if pm.get("id"):
                slugs.add(pm["id"])
                sports.add(str(L.get("sport") or "").lower())
    return {"props": props if seen else None, "slugs": slugs, "sports": sports}


def listing(leagues, gap=None, want=None):
    """{league: (watch {slug: league}, props {name: {stat: {line: slug}}}, starts {slug: ms})}, or None for a league
    that could not be read. The scanners' own read of Polymarket's games (scan_polymarket.events), read fresh.
    `want` (wanted()): only the markets a fair value can use; None: every market of the types the scanners read."""
    out = {}
    wp, ws = (want or {}).get("props"), (want or {}).get("slugs")
    for lg in leagues:
        if want and ws is not None and lg not in PROPS and lg not in want["sports"]:
            out[lg] = ({}, {}, {})   # (a college league: game lines only, and no board holds one of its legs)
            continue
        P._EVENTS.pop(lg, None)   # (events() keeps one read a run: a relist must read again)
        try:
            # One game at a time, a quarter second apart (POLY_LIVE_LIST_GAP_S): the four at once the scanners use was
            # a burst near Polymarket's whole 25 a second, every two minutes, on the address Fetch PM asks from.
            evs = P.events(lg, workers=1, gap=_num("POLY_LIVE_LIST_GAP_S", 0.25) if gap is None else gap)
        except (SystemExit, Exception) as e:  # noqa: BLE001  a league not read: its markets stay as they were
            out[lg] = None
            print(f"poly_live: Polymarket's {lg} games could not be read: {_said(e)}", file=sys.stderr, flush=True)
            continue
        props, kinds = PROPS.get(lg, {}), LINES.get(lg, {})
        watch, idx, starts = {}, {}, {}
        for st, slug, e in evs:   # (soonest first: a line on two games keeps the sooner, as poly_props does)
            for m in e.get("markets") or []:
                t, s = m.get("sportsMarketType"), m.get("slug")
                if not s or s in watch or not P._open(m) or (t not in props and t not in kinds):
                    continue
                stat = props.get(t)
                board = ws is not None and s in ws
                if stat:   # a prop: the Over line in the scanners' terms ("25+" is 24.5), the name as Novig's key
                    try:
                        line, name = str(float(m["line"]) - 0.5), novig.norm((m.get("metadata") or {})["playerName"])
                    except (KeyError, TypeError, ValueError):
                        continue
                    if not name:
                        continue
                    if wp is not None and (lg, name, stat, line) not in wp and not board:
                        continue   # (neither Novig nor Kalshi has this line: it never joins a fair value)
                    idx.setdefault(name, {}).setdefault(stat, {}).setdefault(line, s)
                elif ws is not None and not board:
                    continue   # (a game line no board holds)
                watch[s], starts[s] = lg, st
        out[lg] = (watch, idx, starts)
    return out


class LiveWS(WS):
    """novig_live's websocket, noting when anything last came in (a Pong too), to tell a quiet book from a dead link."""

    def _frame(self):
        r = super()._frame()
        self.last = time.time()
        return r


class Feed:
    def __init__(self, leagues, out_dir, url=None):
        self.leagues, self.dir, self.url = leagues, out_dir, url or URL
        self.lock, self.stop = threading.Lock(), threading.Event()
        self.ws, self.why_closed = None, None
        self.watch = {}       # slug -> league, the markets watched
        self.props = {s: {} for s in SPORTS}
        self.starts = {}      # slug -> starts ms
        self.books = {}       # slug -> [bid, ask, size, changed ms], the markets with a book now
        self.subs = {}        # requestId -> [slugs] (this connection)
        self.sub_of = {}      # slug -> requestId
        self.errors = []      # (requestId, error) refusals, for the main loop
        self.bad = {}         # slug -> when its subscribe was refused alone
        self.nreq, self.resync, self.listed = 0, True, 0.0
        self.got, self.listing_t = None, None   # a listing read in its thread, not yet taken; that thread
        self.state, self.why, self.dirty, self.up, self.beat, self.written = "connecting", None, True, None, None, 0.0
        self.odd, self.list_why = 0, None
        # Each heartbeat answered with one (the WebSocket overview: "Clients should respond to heartbeats"; on 12-5 a
        # connection that only sent Pings was closed every ~95 s). Turned off if Polymarket calls the answer an error.
        self.echo, self.echoed, self.nmsg, self.said_live = os.environ.get("POLY_LIVE_ECHO", "1") != "0", 0.0, 0, False
        self.nsub, self.nerr = 0, 0
        self.gen = self._last_gen()

    # -- files
    def path(self, name):
        return os.path.join(self.dir, name)

    def _write(self, name, obj):
        tmp = self.path(f".{name}.{os.getpid()}.{threading.get_ident()}.tmp")
        with open(tmp, "w") as f:
            json.dump(obj, f, separators=(",", ":"))
        os.replace(tmp, self.path(name))

    def _last_gen(self):
        """The generation the last run wrote, so a new run's index never takes the number of an old one a reader
        may hold."""
        try:
            return int(json.load(open(self.path(f"{BOOK}_live.json"))).get("gen") or 0)
        except (OSError, ValueError, TypeError, AttributeError):
            return 0

    def write_index(self):
        """A new index generation; the two before it kept a while for a reader still on one, older ones removed."""
        with self.lock:
            gen = self.gen + 1
            obj = {"gen": gen, "at": round(time.time(), 3), "props": self.props, "starts": dict(self.starts)}
            self._write(f"{BOOK}_live_index.{gen}.json", obj)
            self.gen, self.dirty = gen, True
        for f in glob.glob(self.path(f"{BOOK}_live_index.*.json")):
            try:
                g = int(os.path.basename(f).split(".")[1])
            except (IndexError, ValueError):
                continue
            if g < gen - 2 or g > gen:
                try:
                    os.remove(f)
                except OSError:
                    pass

    def write_live(self):
        with self.lock:
            live, t = self.state == "live", now_ms()
            # a market whose game has started is not served, whatever its book says
            m = {s: list(v) for s, v in self.books.items() if s in self.watch and self.starts.get(s, t + 1) > t} if live else {}
            obj = {"book": BOOK, "gen": self.gen, "index": f"{BOOK}_live_index.{self.gen}.json" if self.gen else None,
                   "at": round(time.time(), 3), "state": self.state, "why": self.why, "n": len(m),
                   "watched": len(self.watch), "subs": len(self.subs), "beat": self.beat, "up": self.up,
                   "pid": os.getpid(), "m": m}
            self.dirty = False
        self._write(f"{BOOK}_live.json", obj)
        self._write(f"{BOOK}_live_status.json", {k: v for k, v in obj.items() if k != "m"})   # (for the server's page)
        self.written = time.time()

    def set_state(self, state, why=None):
        with self.lock:
            self.state, self.why, self.dirty = state, why, True
        try:
            self.write_live()
        except OSError:
            pass

    # -- the market list
    def lister(self):
        """The games read in a thread of their own (paced, and held while a Fetch PM runs: hold.py), so the websocket's
        loop never waits on them; the main loop takes the answer (relist) when it comes."""
        def go():
            try:
                got = listing(self.leagues, want=wanted(self.dir))
            except Exception as e:  # noqa: BLE001  (a listing that broke: the markets stay as they were)
                print(f"poly_live: the games could not be read: {e}", file=sys.stderr, flush=True)
                got = {}
            with self.lock:
                self.got = got
        self.listing_t = threading.Thread(target=go, daemon=True)
        self.listing_t.start()

    def relist(self, got=None):
        """Read the games again. A league not read keeps what was watched for it. A new index when the list changed."""
        got = listing(self.leagues, want=wanted(self.dir)) if got is None else got
        watch, props, starts, missed = {}, {s: {} for s in SPORTS}, {}, []
        with self.lock:
            for lg in self.leagues:
                if got.get(lg) is None:
                    missed.append(lg)
                    for s, l2 in self.watch.items():
                        if l2 == lg:
                            watch[s], starts[s] = lg, self.starts.get(s)
                    if lg in PROPS:
                        props[lg] = self.props.get(lg, {})
                    continue
                w, idx, st = got[lg]
                watch.update(w)
                starts.update(st)
                if lg in PROPS:
                    props[lg] = idx
            changed = watch != self.watch or props != self.props or starts != self.starts
            added, dropped = len(set(watch) - set(self.watch)), len(set(self.watch) - set(watch))
            self.watch, self.props, self.starts = watch, props, starts
            for s in [s for s in self.books if s not in watch]:
                self.books.pop(s)
            self.list_why = f"Polymarket's {', '.join(missed)} games could not be read; kept as they were" if missed else None
            if self.state == "live":
                self.why = self.list_why
        self.listed = time.time()
        if changed:
            self.write_index()
            self.resync = True
            print(f"poly_live: watching {len(watch)} markets ({sum(len(v) for v in props.values())} players with props), "
                  f"{added} new, {dropped} gone", file=sys.stderr, flush=True)

    # -- subscriptions
    def subscribe(self, slugs):
        self.nreq += 1
        self.nsub += 1
        rid = f"md-{self.nreq}"
        self.subs[rid] = list(slugs)
        for s in slugs:
            self.sub_of[s] = rid
        # camelCase, as the Markets WebSocket page shows; replies are read in either case
        self.ws.send_json({"subscribe": {"requestId": rid, "subscriptionType": "SUBSCRIPTION_TYPE_MARKET_DATA",
                                         "marketSlugs": list(slugs), "responsesDebounced": True}})
        self.stop.wait(_num("POLY_LIVE_SUB_GAP_S", 0.1))   # (no limit is published for these: a few a second)

    def unsubscribe(self, rid):
        for s in self.subs.pop(rid, []):
            if self.sub_of.get(s) == rid:
                self.sub_of.pop(s)
        self.ws.send_json({"unsubscribe": {"requestId": rid}})

    def sync(self):
        """Subscribe what is watched and not subscribed. A subscription some of whose markets are no longer watched is
        left as it is (apply() ignores them); one with none left is unsubscribed. On 12-6 a relist that dropped 723
        markets unsubscribed nearly every subscription and asked for the rest again, ~90 messages at once, and
        Polymarket closed the connection. A new connection subscribes only what is watched."""
        self.resync = False
        now = time.time()
        self.bad = {s: t for s, t in self.bad.items() if now - t < BAD_S}
        with self.lock:
            want = {s for s in self.watch if s not in self.bad}
        for rid in [r for r, ss in self.subs.items() if not any(s in want for s in ss)]:
            self.unsubscribe(rid)
        with self.lock:
            for s in [s for s in self.books if s not in want]:
                self.books.pop(s)
            self.dirty = True
        todo = sorted(s for s in want if s not in self.sub_of or self.sub_of[s] not in self.subs)
        for i in range(0, len(todo), MAX_SUB):
            if self.stop.is_set():
                return
            self.subscribe(todo[i:i + MAX_SUB])

    def refused(self):
        """A refused subscription is split in two and each half asked again, down to the one market Polymarket won't
        take, which is left out for BAD_S."""
        with self.lock:
            errs, self.errors = self.errors, []
        for rid, err in errs:
            self.nerr += 1
            if self.nerr <= 3:   # (what Polymarket says when it turns a subscription away: the first few a connection)
                print(f"poly_live: Polymarket turned away {rid}: {err}", file=sys.stderr, flush=True)
            slugs = self.subs.pop(rid, None)
            if not slugs:
                print(f"poly_live: Polymarket said: {err}", file=sys.stderr, flush=True)
                continue
            for s in slugs:
                if self.sub_of.get(s) == rid:
                    self.sub_of.pop(s)
            if len(slugs) > 1:
                h = len(slugs) // 2
                self.subscribe(slugs[:h])
                self.subscribe(slugs[h:])
            else:
                self.bad[slugs[0]] = time.time()
                with self.lock:
                    self.why = f"Polymarket refused {slugs[0]}: {err}"
                print(f"poly_live: Polymarket refused {slugs[0]}: {err}; not asked again for {BAD_S // 60} min", file=sys.stderr, flush=True)

    # -- messages
    def apply(self, md):
        slug = md.get("marketSlug") or md.get("market_slug")
        if not slug:
            return
        with self.lock:
            if slug not in self.watch:
                return
            state = md.get("state")
            if state and state != OPEN:   # closed, suspended, halted, expired: not a price to take
                if self.books.pop(slug, None) is not None:
                    self.dirty = True
                return
            b = list(top(md))
            cur = self.books.get(slug)
            if not cur or cur[:3] != b:
                self.books[slug] = b + [now_ms()]
                self.dirty = True

    def reader(self, ws, silent):
        """Read every message until the connection ends or goes quiet (no message, heartbeat or Pong in `silent` s)."""
        try:
            while not self.stop.is_set():
                raw = ws.recv(timeout=min(5.0, silent / 2))
                if raw is None:
                    if time.time() - ws.last > silent:
                        raise Closed(f"nothing from Polymarket in {silent:g} s")
                    continue
                if isinstance(raw, bytes):
                    raw = raw.decode(errors="replace")
                msg = json.loads(raw)
                if not isinstance(msg, dict):
                    continue
                self.nmsg += 1
                if "heartbeat" in msg:
                    self.beat = round(time.time(), 3)
                    if self.echo:
                        self.echoed = time.time()
                        ws.send_json({"heartbeat": {}})
                    continue
                if msg.get("error"):
                    rid = msg.get("requestId") or msg.get("request_id")
                    if not rid and self.echo and time.time() - self.echoed < 2:
                        self.echo = False   # (it doesn't take an answer: Pings alone from here)
                        print(f"poly_live: Polymarket said {str(msg['error'])[:120]} to a heartbeat's answer: "
                              "not answering heartbeats from here", file=sys.stderr, flush=True)
                        continue
                    with self.lock:
                        self.errors.append((rid, str(msg["error"])[:200]))
                    continue
                if msg.get("unsubscribed") is not None or msg.get("subscribed") is not None:
                    continue   # (Polymarket's answer to an unsubscribe: {"requestId", "unsubscribed": true})
                md = msg.get("marketData") or msg.get("market_data")
                if isinstance(md, dict):
                    self.apply(md)
                elif self.odd < 5:   # something not in the docs (an acknowledgement?): shown, a few a connection
                    self.odd += 1
                    print(f"poly_live: unexpected message: {raw[:300]}", file=sys.stderr, flush=True)
        except (Closed, OSError, ValueError) as e:
            self.why_closed = _said(e) if isinstance(e, Closed) else f"{type(e).__name__}: {e}"

    # -- one connection
    def session(self):
        self.set_state("connecting", self.why)
        path = urllib.parse.urlsplit(self.url).path or "/"
        ws = LiveWS(self.url, signed_headers(path))
        ws.last = time.time()
        self.ws, self.why_closed, self.odd, self.nmsg, self.said_live = ws, None, 0, 0, False
        self.nsub, self.nerr = 0, 0   # subscribe requests sent, and turned away, this connection
        self.subs, self.sub_of, self.errors, self.resync = {}, {}, [], True
        with self.lock:
            self.books = {}
        silent = _num("POLY_LIVE_SILENT_S", 60)
        rt = threading.Thread(target=self.reader, args=(ws, silent), daemon=True)
        rt.start()
        done = threading.Event()

        def writer():   # the file every second, whatever the main loop is waiting on (the listing, a subscribe)
            while not done.is_set():
                gap = time.time() - self.written
                if gap >= 1.0 or (self.dirty and gap >= 0.5):
                    try:
                        self.write_live()
                    except OSError as e:
                        print(f"poly_live: could not write the feed file: {e}", file=sys.stderr, flush=True)
                done.wait(0.25)
        wt = threading.Thread(target=writer, daemon=True)
        wt.start()
        self.up = round(time.time(), 3)
        refresh, ping_s, pinged = _num("POLY_LIVE_REFRESH_S", 120), _num("POLY_LIVE_PING_S", 15), time.time()
        try:
            while not self.stop.is_set() and rt.is_alive():
                if not self.listed:
                    self.relist()   # (the first listing: nothing to subscribe without it)
                elif time.time() - self.listed >= refresh and not (self.listing_t and self.listing_t.is_alive()):
                    self.listed = time.time()   # (the next one counted from this start)
                    self.lister()
                with self.lock:
                    got, self.got = self.got, None
                if got is not None:
                    self.relist(got)
                if self.errors:
                    self.refused()
                if self.resync and rt.is_alive():
                    self.sync()
                    if self.state != "live":   # (why: only a league the listing could not read, once live again)
                        self.set_state("live", self.list_why)
                    if not self.said_live and rt.is_alive():   # (once a connection: the logs show it came up)
                        self.said_live = True
                        print(f"poly_live: live, {len(self.sub_of)} markets in {len(self.subs)} subscriptions",
                              file=sys.stderr, flush=True)
                if time.time() - pinged >= ping_s:   # our own keep-alive: a Ping, which the server answers
                    pinged = time.time()
                    ws.send(b"", 0x9)
                self.stop.wait(0.25)
        except OSError as e:
            self.why_closed = self.why_closed or f"{type(e).__name__}: {e}"
        finally:
            self.ws = None
            done.set()
            ws.close()
            rt.join(timeout=10)
            wt.join(timeout=5)
        raise Closed(self.why_closed or "the connection ended")

    def run(self):
        base = _num("POLY_LIVE_RETRY_S", 5)
        wait = base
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
                try:
                    j = json.loads(e.body)
                    why = j.get("message") or j.get("code") or e.body if isinstance(j, dict) else e.body
                except ValueError:
                    why = e.body.strip()[:120] or "no reason given"
                why = f"Polymarket refused the websocket: {e.code} {why}"
                self.set_state("down", why)
                print(f"poly_live: {why}", file=sys.stderr, flush=True)
                # a key Polymarket doesn't take (401/403) or a location check (451): no point asking every few seconds
                wait = 300.0 if e.code in (401, 403, 451) else max(wait, 30.0)
            except (Closed, OSError) as e:
                if self.stop.is_set():   # stopped: the socket was closed under the reader, nothing to say
                    break
                why = _said(e)
                self.set_state("down", why[:200])
                # how long it lasted and what came: the reason a connection ends is not always said
                beat = f", last heartbeat {time.time() - self.beat:.0f} s before" if self.beat else ", no heartbeat"
                print(f"poly_live: {why} (up {time.time() - t0:.0f} s, {self.nmsg} messages{beat}, "
                      f"{self.nsub} subscribe requests, {self.nerr} turned away)",
                      file=sys.stderr, flush=True)
            if time.time() - t0 > 120:
                wait = base   # it was up a while: try again soon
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
            j = json.load(open(os.path.join(d, f"{BOOK}_live.json")))
        except (OSError, ValueError) as e:
            print(f"no feed file in {d}: {e}")
            return 1
        j.pop("m", None)
        j["age_s"] = round(time.time() - (j.get("at") or 0), 1)
        print(json.dumps(j, indent=1))
        return 0
    if not a.stream:
        ap.print_help()
        return 2
    try:
        P._signer()
    except SystemExit as e:   # (says what is missing, never the key)
        print(f"poly_live: {e}", file=sys.stderr)
        return 2
    leagues = [x.strip().lower() for x in (os.environ.get("POLY_LIVE_LEAGUES") or ",".join(LEAGUES)).split(",") if x.strip()]
    feed = Feed(leagues, d)
    import signal

    def bye(*_):
        feed.stop.set()
    signal.signal(signal.SIGTERM, bye)
    signal.signal(signal.SIGINT, bye)
    print(f"poly_live: watching {','.join(leagues)} on {feed.url}", file=sys.stderr, flush=True)
    feed.run()
    feed.set_state("down", "stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
