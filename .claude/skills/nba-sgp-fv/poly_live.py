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
POLY_LIVE_LEAGUES (nba,nfl,nhl,cbb,cfb) says which leagues.

A subscription takes at most 100 markets (the Markets WebSocket page) and a connection at most 10 subscriptions
(Polymarket's answer to an 11th, 12-6), so the markets go in several subscriptions on several connections, each
subscription with its own requestId, full market data, debounced. Each market-data message is the whole book for one market,
and replaces what was held. Its bid and ask are read as scan_polymarket.book reads the REST book: orders under
DUST (10) shares are not a quote, and each side is walked to LEG_DEPTH_USD ($1,000) and averaged (depth.py, 12-10).

Files, beside Novig's (novig.live_dir(): NOVIG_LIVE_DIR, else NBA_DATA_DIR, else /data/nba, else the temp dir),
written whole to a temp name and renamed:
  polymarket_live.json           {"book": "polymarket", "gen", "index", "at" (s), "state", "why", "n",
                                  "watched", "left_out" (watched markets on no connection: the connections are full),
                                  "m": {market slug: [bid, ask, size, changed ms, top bid, top ask]}}   every second
  polymarket_live_index.<gen>.json  {"gen", "props": {sport: {novig.norm(name): {stat: {line: slug}}}},
                                  "lines": {sport: {novig.norm(name): {stat: [line, ...]}}},
                                  "starts": {slug: starts ms}}   a new one when the market list changes
                                 "props" holds the watched markets; "lines" every open prop line read, watched or
                                 not (scan_books.off_ladder: a Fetch PM is not asked for a line Polymarket lacks)
  polymarket_live_status.json    polymarket_live.json without "m", for the server's Scanner page
"""
import base64
import glob
import json
import os
import random
import sys
import threading
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import novig  # noqa: E402  norm, live_dir
from novig_live import WS, Closed, UpgradeRefused  # noqa: E402  the websocket client, the standard library only
import scan_polymarket as P  # noqa: E402  the key, the listing, the market types, DUST
import depth  # noqa: E402  each side walked to $1,000

BOOK = "polymarket"
URL = os.environ.get("POLY_WS_URL") or "wss://api.polymarket.us/v1/ws/markets"
LEAGUES = ("nba", "nfl", "nhl", "cbb", "cfb")   # nhl since 12-9 (Max: "Add Polymarket websocket for nhl")
# The props the scanners read, by sport, and the game lines (watched, not indexed: the boards' legs carry their slugs).
PROPS = {"nba": dict(P.TYPES, **P.STOCK_TYPES, **P.DD_TYPES), "nfl": P.NFL_TYPES, "nhl": P.NHL_TYPES}   # (double-doubles since 12-17)
# The NFL's quarters, halves and first TD (Q1_TYPES' game markets, not its player ones) are read too, but watched only
# where a board holds the leg (12-12, Max: "It should cover ALL FVs"): LINES_ALWAYS keeps the NFL's to NFL_LINES.
NFL_Q1_LINES = {t: k for t, k in P.Q1_TYPES.items() if not t.startswith("football_player_") and t not in P.NFL_LINES}
LINES = {"nba": P.NBA_LINES, "nfl": dict(P.NFL_LINES, **NFL_Q1_LINES), "nhl": P.NHL_LINES, "cbb": P.CBB_LINES, "cfb": P.CFB_LINES}
SPORTS = ("nba", "nfl", "nhl")   # the index's sports
# Game lines watched whether or not a board holds them (Max, 12-9: "All FVs should be the same way. Use the
# websockets live feed and a blend based on liquidity"; "For CBB main lines, use the other 3"): every board prices a
# game line off this feed's book beside Novig's and Kalshi's (game_lines.feed_lines, scan.college_feed), so the
# book has to be here before a leg is. Only a line near even money, which is where the boards put a leg (the far
# alternates are most of a game's markets: 12-5, 12,500 markets watched and the connection closed every minute),
# College basketball's and football's too ("Fix cfb too"), every kind the college boards read ("Let's add those").
LINES_ALWAYS = {"nba": None, "nfl": set(P.NFL_LINES.values()), "nhl": None, "cbb": None, "cfb": None}   # league -> its kinds (None: all)
NEAR = (0.15, 0.85)   # a line's listed bid and ask must both be there, with their middle inside this


def line_near(lg, kind, m):
    """This game line is watched with no board holding it (LINES_ALWAYS, NEAR)."""
    if lg not in LINES_ALWAYS or (LINES_ALWAYS[lg] is not None and kind not in LINES_ALWAYS[lg]):
        return False
    bid, ask = P._px(m.get("bestBidQuote")), P._px(m.get("bestAskQuote"))
    return bool(bid and ask and 0 < bid < ask < 1 and NEAR[0] <= (bid + ask) / 2 <= NEAR[1])
MAX_SUB = 100   # markets a subscription may take
LEFT_SAY = 100  # the left-out count is logged again when it has moved by this many (assign)
BAD_S = 600     # a market whose subscribe was refused: not asked for again for this long
OPEN = "MARKET_STATE_OPEN"
# A connection whose heartbeats go on and whose markets don't (12-28, Max: "Fix all", on "I'd reconnect a silent feed and
# drop its books until it's back"). POLY_LIVE_SILENT_S counts any frame, a Pong of ours too, so its books were served
# as live, frozen. Kalshi's feed has had this guard since 12-13 (KALSHI_LIVE_QUIET_S).
QUIET_S = 300.0   # no market's book on a connection this long: opened again (POLY_LIVE_QUIET_S; 0: never; Conn.quiet)
QUIET_MIN = 50    # with fewer markets than this on it, five minutes with no change can be a quiet night: left alone
FRESH_S = 15.0    # the whole books a new subscription brings come in this long: they say nothing of the older ones


def _num(name, dflt):
    try:
        v = float(os.environ.get(name) or dflt)
        return v if v > 0 else dflt
    except ValueError:
        return dflt


def quiet_s():
    try:
        return float(os.environ.get("POLY_LIVE_QUIET_S") or QUIET_S)
    except ValueError:
        return QUIET_S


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
    Each side walked to LEG_DEPTH_USD ($1,000) and priced at the average of what it took, the shares those taken
    (depth.poly; Max, 12-10). (book() reads the REST book by the same depth.poly.)"""
    return depth.poly(md, P.DUST)


def _load(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def wanted(d):
    """What Polymarket's books are needed for (Max, 12-6: "Could we use Novig and Kalshi to help select markets we
    need??"). A Polymarket book counts in a leg's fair value only beside Novig's or Kalshi's on the same player, stat
    and line (scan.two_books), and a game line for a leg on a board (leg_refresh, by its slug) or, since 12-9, one
    near even money that a board would price a leg off (line_near). On 12-5 the feed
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


def board_slugs(d):
    """The Polymarket markets the boards' legs are on (leg_watch.json), read first when the connections are full."""
    lw = _load(os.path.join(d, "leg_watch.json"))
    out = set()
    for L in ((lw or {}).get("legs") or {}).values() if isinstance(lw, dict) else ():
        pm = (L or {}).get("polymarket") or {}
        if pm.get("id"):
            out.add(pm["id"])
    return out


def board_props(d, props):
    """The Polymarket markets of the boards' prop legs (leg_watch.json: a player, stat and line, with no Polymarket id
    on it), found in the feed's own index (props: {sport: {name: {stat: {line: slug}}}}). With board_slugs, what is
    kept when the connections are full. Until 12-20 only game lines counted as a board's (legFair.watch puts an id on
    those alone), so with 12,484 watched and room for 10,000 a prop on a board was cut by slug order and its leg had
    no Polymarket book."""
    lw = _load(os.path.join(d, "leg_watch.json"))
    out = set()
    for L in ((lw or {}).get("legs") or {}).values() if isinstance(lw, dict) else ():
        try:
            if not (L or {}).get("player"):
                continue
            s = (((props.get(str(L.get("sport") or "").lower()) or {}).get(novig.norm(L["player"])) or {})
                 .get(str(L.get("stat") or "")) or {}).get(str(float(L["line"])))
        except (TypeError, ValueError, AttributeError):
            continue
        if s:
            out.add(s)
    return out


def listing(leagues, gap=None, want=None, every=None, save=False, unread=None):
    """{league: (watch {slug: league}, props {name: {stat: {line: slug}}}, starts {slug: ms})}, or None for a league
    that could not be read. The scanners' own read of Polymarket's games (scan_polymarket.events), read fresh.
    `want` (wanted()): only the markets a fair value can use; None: every market of the types the scanners read.
    `every` (a dict): filled with {league: {name: {stat: [line, ...]}}}, every open prop line read, watched or not, for
    scan_books.off_ladder (Max, 12-8: a Fetch PM is turned down at once for a line Polymarket doesn't list).
    save: each league's games as read, saved for the scanners and Fetch PM to read in place of REST (book_lists).
    `unread` (a dict): filled with {league: {game slug}}, the games of a league read that could not be read themselves."""
    out = {}
    wp, ws = (want or {}).get("props"), (want or {}).get("slugs")
    for lg in leagues:
        if want and ws is not None and lg not in PROPS and lg not in LINES_ALWAYS and lg not in want["sports"]:
            out[lg] = ({}, {}, {})   # (a league with game lines only, none priced off this feed, and no board leg on one)
            continue
        P._EVENTS.pop(lg, None)   # (events() keeps one read a run: a relist must read again)
        try:
            # One game at a time, a quarter second apart (POLY_LIVE_LIST_GAP_S): the four at once the scanners use was
            # a burst near Polymarket's whole 25 a second, every two minutes, on the address Fetch PM asks from.
            evs = P.events(lg, workers=1, gap=_num("POLY_LIVE_LIST_GAP_S", 0.25) if gap is None else gap, fresh=True)
        except (SystemExit, Exception) as e:  # noqa: BLE001  a league not read: its markets stay as they were
            out[lg] = None
            print(f"poly_live: Polymarket's {lg} games could not be read: {_said(e)}", file=sys.stderr, flush=True)
            continue
        if save:
            import book_lists
            book_lists.save(BOOK, {lg: [list(x) for x in evs]})
        props, kinds = PROPS.get(lg, {}), LINES.get(lg, {})
        watch, idx, starts, seen = {}, {}, {}, {}
        for st, slug, e in evs:   # (soonest first: a line on two games keeps the sooner, as poly_props does)
            for m in e.get("markets") or []:
                t, s = m.get("sportsMarketType"), m.get("slug")
                if not s or s in watch or not P._open(m) or (t not in props and t not in kinds):
                    continue
                stat = props.get(t)
                board = ws is not None and s in ws
                if stat:   # a prop: the Over line in the scanners' terms ("25+" is 24.5), the name as Novig's key
                    try:
                        # (a double-double has no line: Yes is one, the scanners' 0.5)
                        line = "0.5" if stat == "dd" and m.get("line") is None else str(float(m["line"]) - 0.5)
                        name = novig.norm((m.get("metadata") or {})["playerName"])
                    except (KeyError, TypeError, ValueError):
                        continue
                    if not name:
                        continue
                    seen.setdefault(name, {}).setdefault(stat, set()).add(line)
                    if wp is not None and (lg, name, stat, line) not in wp and not board:
                        continue   # (neither Novig nor Kalshi has this line: it never joins a fair value)
                    idx.setdefault(name, {}).setdefault(stat, {}).setdefault(line, s)
                elif ws is not None and not board and not line_near(lg, kinds.get(t), m):
                    continue   # (a game line no board holds, and not one a board would price a leg off)
                watch[s], starts[s] = lg, st
        out[lg] = (watch, idx, starts)
        if unread is not None:
            unread[lg] = set(P.GAMES_UNREAD.get(lg) or ())
        if every is not None and lg in PROPS:
            every[lg] = {n: {k: sorted(v, key=float) for k, v in by.items()} for n, by in seen.items()}
    return out


class LiveWS(WS):
    """novig_live's websocket, noting when anything last came in (a Pong too), to tell a quiet book from a dead link."""

    def _frame(self):
        r = super()._frame()
        self.last = time.time()
        return r


class Feed:
    """The market list, the books and the files, for every connection. Polymarket takes at most 10 subscriptions on a
    connection (12-6, its answer to the 11th: "max subscriptions per connection reached"; not in its docs) of at most
    100 markets each, so the markets are spread over as many connections (Conn) as they need, up to
    POLY_LIVE_MAX_CONNS (10)."""

    def __init__(self, leagues, out_dir, url=None):
        self.leagues, self.dir, self.url = leagues, out_dir, url or URL
        self.lock, self.stop = threading.Lock(), threading.Event()
        self.watch = {}       # slug -> league, the markets watched
        self.props = {s: {} for s in SPORTS}
        self.lines = {s: {} for s in SPORTS}   # every open prop line read (listing's `every`), watched or not
        self.starts = {}      # slug -> starts ms
        self.books = {}       # slug -> [bid, ask, size, changed ms], the markets with a book now
        self.bad = {}         # slug -> when its subscribe was refused alone
        self.conns, self.nconn, self.reassign = [], 0, False
        self.subs_cap = int(_num("POLY_LIVE_CONN_SUBS", 10))   # subscriptions a connection may hold
        self.max_conns = int(_num("POLY_LIVE_MAX_CONNS", 10))
        self.nreq, self.listed, self.left_out = 0, 0.0, 0
        self.left_said = 0    # the left-out count last written to the log (assign)
        self.got, self.listing_t = None, None   # a listing read in its thread, not yet taken; that thread
        self.state, self.why, self.dirty, self.up, self.written = "connecting", None, True, None, 0.0
        self.list_why, self.why_bad = None, None
        # Each heartbeat answered with one (the WebSocket overview: "Clients should respond to heartbeats"). Turned off
        # if Polymarket calls the answer an error. (On 12-6 it sent no JSON heartbeat at all.)
        self.echo = os.environ.get("POLY_LIVE_ECHO", "1") != "0"
        self.gen = self._last_gen()
        self.moved = None     # when Polymarket last sent a market's book (ms), on any connection: the status file's

    def next_rid(self):
        with self.lock:
            self.nreq += 1
            return f"md-{self.nreq}"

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
            obj = {"gen": gen, "at": round(time.time(), 3), "props": self.props, "lines": self.lines,
                   "starts": dict(self.starts)}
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
                   "watched": len(self.watch), "left_out": self.left_out, "subs": sum(len(c.subs) for c in self.conns),
                   "conns": [c.state for c in self.conns], "beat": max([c.beat or 0 for c in self.conns] or [0]) or None,
                   "up": self.up, "moved": self.moved,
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
                every, unread = {}, {}
                got = listing(self.leagues, want=wanted(self.dir), every=every, save=True, unread=unread)
                got = dict(got, **{"~every": every, "~unread": unread})
            except Exception as e:  # noqa: BLE001  (a listing that broke: the markets stay as they were)
                print(f"poly_live: the games could not be read: {e}", file=sys.stderr, flush=True)
                got = {}
            with self.lock:
                self.got = got
        self.listing_t = threading.Thread(target=go, daemon=True)
        self.listing_t.start()

    def relist(self, got=None):
        """Read the games again. A league not read keeps what was watched for it. A new index when the list changed."""
        if got is None:
            every, unread = {}, {}
            got = dict(listing(self.leagues, want=wanted(self.dir), every=every, save=True, unread=unread), **{"~every": every, "~unread": unread})
        every, unread = got.get("~every") or {}, got.get("~unread") or {}
        watch, props, starts, missed = {}, {s: {} for s in SPORTS}, {}, []
        lines = {s: {} for s in SPORTS}
        with self.lock:
            for lg in self.leagues:
                if got.get(lg) is None:
                    missed.append(lg)
                    for s, l2 in self.watch.items():
                        if l2 == lg:
                            watch[s], starts[s] = lg, self.starts.get(s)
                    if lg in PROPS:
                        props[lg] = self.props.get(lg, {})
                        lines[lg] = self.lines.get(lg, {})
                    continue
                w, idx, st = got[lg]
                watch.update(w)
                starts.update(st)
                # A game of the league that could not be read itself (a 429 on its one read) keeps what was watched
                # for it, as a league not read does: its markets were dropped for the two minutes to the next read,
                # and a pass in those minutes priced its legs without Polymarket's book (12-17, Max: "pull all 3
                # websockets and see if they dont have a match"; the log had "2518 gone" and back three minutes on).
                miss = unread.get(lg) or ()
                kept = {s for s, l2 in self.watch.items() if l2 == lg and s not in w and any(g in s for g in miss)}
                for s in kept:
                    watch[s], starts[s] = lg, self.starts.get(s)
                if lg in PROPS:
                    if kept:
                        idx = {n: {k: dict(v) for k, v in by.items()} for n, by in idx.items()}
                        for n, by in (self.props.get(lg) or {}).items():
                            for k, v in by.items():
                                for ln, s in v.items():
                                    if s in kept:
                                        idx.setdefault(n, {}).setdefault(k, {}).setdefault(ln, s)
                    props[lg] = idx
                    lines[lg] = every.get(lg, {})
            changed = watch != self.watch or props != self.props or starts != self.starts or lines != self.lines
            added, dropped = len(set(watch) - set(self.watch)), len(set(self.watch) - set(watch))
            self.watch, self.props, self.starts, self.lines = watch, props, starts, lines
            for s in [s for s in self.books if s not in watch]:
                self.books.pop(s)
            self.list_why = f"Polymarket's {', '.join(missed)} games could not be read; kept as they were" if missed else None
        self.listed = time.time()
        if changed:
            self.write_index()
            self.reassign = True
            print(f"poly_live: watching {len(watch)} markets ({sum(len(v) for v in props.values())} players with props), "
                  f"{added} new, {dropped} gone", file=sys.stderr, flush=True)

    # -- messages
    def apply(self, md, conn=None):
        """One market's book as a connection sent it. Only the connection the market is on now is listened to: one it
        was cut or moved from may still be subscribed to it, and a book taken from there would freeze when it stops.
        (conn None: any connection that wants it.)"""
        slug = md.get("marketSlug") or md.get("market_slug")
        if not slug:
            return
        with self.lock:
            if slug not in self.watch or not any(slug in c.want for c in ([conn] if conn else self.conns)):
                return
            state = md.get("state")
            if state and state != OPEN:   # closed, suspended, halted, expired: not a price to take
                if self.books.pop(slug, None) is not None:
                    self.dirty = True
                return
            b = depth.row(top(md))   # [bid, ask, size, top bid, top ask] (depth.py)
            cur = self.books.get(slug)
            if not cur or cur[:3] + cur[4:] != b:
                self.books[slug] = b[:3] + [now_ms()] + b[3:]
                self.dirty = True

    # -- the connections
    def assign(self):
        """Every watched market to one connection: a connection keeps what it has that is still watched, the new ones
        go where there is room (its subscriptions x 100), and a new connection is opened for the rest. A connection
        left with nothing is closed. A market on no connection has no book here after it (12-22, "Fix and then do
        study"): a market cut kept its last book, and write_live served it as live, never changing, for as long as
        the market was listed."""
        board = board_slugs(self.dir)
        with self.lock:
            board |= board_props(self.dir, self.props)
            self.reassign = False
            want = {s for s in self.watch if s not in self.bad}
            # More markets than the connections hold (12-12: 14,029 watched, 4,029 left out, cut by slug order, so a
            # leg on a board could go unread: TEN wins 1Q priced off Kalshi alone). The boards' own legs go first, then
            # the games that start soonest (Max, 12-22: "Make sure we focus on the sooner games first"; by slug, the
            # alphabet, until then). A game that has started goes last: its books are not served (write_live).
            t = now_ms()

            def turn(s):
                st = self.starts.get(s)
                return (st is not None and st <= t, s not in board, float("inf") if st is None else st, s)
            room_all = self.max_conns * self.subs_cap * MAX_SUB
            cut = max(0, len(want) - room_all)   # watched, and on no connection: these have no Polymarket book on the feed
            if cut:
                want = set(sorted(want, key=turn)[:room_all])
            for c in self.conns:
                gone = c.want - want
                if gone:
                    c.want -= gone
                    c.again |= gone   # (asked for afresh if they come back to it: Conn.sync)
                    c.resync = True
            placed = set().union(*[c.want for c in self.conns]) if self.conns else set()
            rest = sorted(want - placed, key=turn)
            for c in self.conns:
                room = 0 if c.full else c.cap * MAX_SUB - len(c.want)
                if rest and room > 0:
                    c.want |= set(rest[:room])
                    rest = rest[room:]
                    c.resync = True
            new = []
            while rest and len(self.conns) < self.max_conns:
                c = Conn(self, self.nconn)
                self.nconn += 1
                c.want = set(rest[:c.cap * MAX_SUB])
                rest = rest[len(c.want):]
                self.conns.append(c)
                new.append(c)
            idle = [c for c in self.conns if not c.want]
            self.conns = [c for c in self.conns if c.want]
            # A market moved to a connection that is up keeps its book until that one's own comes, moments later. One
            # moved to a connection not up yet, or on none, has none: nothing would change it.
            held = {s for c in self.conns for s in c.want if c.holds(s)}
            for s in [s for s in self.books if s not in held]:
                self.books.pop(s)
            # What was cut above is left out too. Until 12-19 only `rest` was counted, which is what was left of the
            # markets already cut to the room: always 0, so the log line and the status's reason never came (10,000 of
            # 13,200 to 14,700 watched on the feed, and no word of the rest).
            left = self.left_out = cut + len(rest)
            # said when it starts, when it ends, and when it has moved by 100 or more: not on every relist
            say = (left > 0) != (self.left_said > 0) or abs(left - self.left_said) >= LEFT_SAY
            if say:
                self.left_said = left
            self.dirty = True
        for c in idle:
            c.stop.set()
        for c in new:
            c.thread.start()
        if say and left:
            print(f"poly_live: {left} of {cut + len(want)} markets left out: {self.max_conns} connections are full "
                  f"(room for {room_all}; the boards' own legs go first, then the soonest games). A leg on one has no Polymarket book on the feed.",
                  file=sys.stderr, flush=True)
        elif say:
            print("poly_live: no market left out now: every watched market is on a connection", file=sys.stderr, flush=True)

    def overall(self):
        """The feed's state from its connections': live while any is live (a connection that is down has its markets'
        books taken out), down when all are down."""
        with self.lock:
            cs = [(c.state, c.why) for c in self.conns]
        why = self.list_why or self.why_bad
        if not self.listed:
            state = "connecting"
        elif not cs or all(st == "live" for st, _ in cs):
            state = "live"
        elif any(st == "live" for st, _ in cs):
            bad = [w for st, w in cs if st != "live"]
            state, why = "live", f"{len(bad)} of {len(cs)} connections not up: {bad[0] or 'connecting'}"
        elif all(st == "down" for st, _ in cs):
            state, why = "down", cs[0][1]
        else:
            state = "connecting"
        if self.left_out and state == "live" and not why:
            why = f"{self.left_out} markets left out: the connections are full"
        if (state, why) != (self.state, self.why):
            self.set_state(state, why)

    def run(self):
        ppid = os.getppid()

        def parent():   # the server gone (this process orphaned): stop, so no one is left holding the sockets
            while not self.stop.wait(5):
                if os.getppid() != ppid:
                    self.stop.set()
        threading.Thread(target=parent, daemon=True).start()
        done = threading.Event()

        def writer():   # the file every second, whatever the main loop is waiting on (the listing)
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
        refresh = _num("POLY_LIVE_REFRESH_S", 120)
        try:
            while not self.stop.is_set():
                if not self.listed:
                    self.relist()   # (the first listing: nothing to subscribe without it)
                    self.reassign = True
                elif time.time() - self.listed >= refresh and not (self.listing_t and self.listing_t.is_alive()):
                    self.listed = time.time()   # (the next one counted from this start)
                    self.lister()
                with self.lock:
                    got, self.got = self.got, None
                if got is not None:
                    self.relist(got)
                if self.bad and time.time() - min(self.bad.values()) >= BAD_S:   # (asked for again: Polymarket may take it now)
                    with self.lock:
                        self.bad = {s: t for s, t in self.bad.items() if time.time() - t < BAD_S}
                    self.reassign = True
                if self.reassign:
                    self.assign()
                self.overall()
                self.stop.wait(0.25)
        finally:
            self.stop.set()
            for c in self.conns:
                c.stop.set()
            for c in self.conns:
                c.thread.join(timeout=10)
            done.set()
            wt.join(timeout=5)


class Conn:
    """One websocket to Polymarket's markets: the markets the feed gives it (want), in at most `cap` subscriptions of
    at most 100. Its own reader, keep-alive and reconnects; its books go into the feed's."""

    def __init__(self, feed, n):
        self.feed, self.n = feed, n
        self.stop = threading.Event()
        self.want = set()
        self.again = set()   # taken off this connection while it was subscribed to them (sync)
        self.cap = feed.subs_cap
        self.full = False   # it gave markets back (no room): no new ones until it reconnects
        self.ws, self.why_closed = None, None
        self.subs, self.sub_of, self.errors = {}, {}, []   # requestId -> [slugs]; slug -> requestId; refusals
        self.state, self.why, self.beat, self.up = "connecting", None, None, None
        self.last, self.sub_at = time.time(), {}   # when a book last came unasked; requestId -> when it was subscribed (quiet)
        self.resync, self.nmsg, self.nsub, self.nerr, self.odd, self.said_live, self.echoed = True, 0, 0, 0, 0, False, 0.0
        self.thread = threading.Thread(target=self.run, daemon=True)

    def halted(self):
        return self.stop.is_set() or self.feed.stop.is_set()

    def say(self, text):
        print(f"poly_live[{self.n}]: {text}", file=sys.stderr, flush=True)

    def set_state(self, state, why=None):
        with self.feed.lock:
            self.state, self.why = state, why
            self.feed.dirty = True

    def holds(self, s):
        """This connection keeps market s's book current, or is about to: s is its own, and it is up or has asked for
        s since it opened. Read under the feed's lock."""
        return s in self.want and (self.state == "live" or s in self.sub_of)

    def drop(self, slugs):
        """These markets' books are not current here any more: taken out, but for one another connection holds."""
        F = self.feed
        with F.lock:
            for s in slugs:
                if s in F.books and not any(c is not self and c.holds(s) for c in F.conns):
                    F.books.pop(s)
                    F.dirty = True

    # -- subscriptions
    def subscribe(self, slugs):
        rid = self.feed.next_rid()
        self.nsub += 1
        self.subs[rid], self.sub_at[rid] = list(slugs), time.time()
        for s in slugs:
            self.sub_of[s] = rid
        # camelCase, as the Markets WebSocket page shows; replies are read in either case
        self.ws.send_json({"subscribe": {"requestId": rid, "subscriptionType": "SUBSCRIPTION_TYPE_MARKET_DATA",
                                         "marketSlugs": list(slugs), "responsesDebounced": True}})
        self.stop.wait(_num("POLY_LIVE_SUB_GAP_S", 0.1))   # (no limit is published for these: a few a second)

    def quiet(self):
        """No market's book on this connection for POLY_LIVE_QUIET_S (300; 0: never), with QUIET_MIN markets or more on
        it: ended, so its books are out of the file until it is open again and each has come afresh. The books a
        new subscription brings (FRESH_S) don't count: one is made every two minutes or so for new markets, and they
        would hide an older one that stopped. A quiet night costs a few seconds off the feed every five minutes."""
        q, gone = quiet_s(), time.time() - self.last
        if q > 0 and gone > q and len(self.sub_of) >= QUIET_MIN:
            raise Closed(f"no market's book from Polymarket in {gone:.0f} s ({len(self.sub_of)} markets on it): opening it again")

    def unsubscribe(self, rid):
        self.sub_at.pop(rid, None)
        for s in self.subs.pop(rid, []):
            if self.sub_of.get(s) == rid:
                self.sub_of.pop(s)
        self.ws.send_json({"unsubscribe": {"requestId": rid}})

    def sync(self):
        """Subscribe what this connection covers and isn't subscribed. A subscription some of whose markets are no
        longer watched is left as it is (the feed ignores them); one with none left is unsubscribed (12-6: asking for
        the rest again each relist was ~90 messages at once). With no room for the new ones, this connection's
        subscriptions are made again, packed. A market taken off this connection and now back on it, still in one of
        its subscriptions, has no book (assign, relist) and would have none until it next changed: Polymarket sends a
        whole book only on a subscribe. That subscription is made again."""
        F = self.feed
        self.resync = False
        with F.lock:
            want = {s for s in self.want if s in F.watch and s not in F.bad}
            back = {self.sub_of[s] for s in self.again & want if s in self.sub_of}
            self.again = {s for s in self.again if s in self.sub_of and s not in want}
        for rid in back & set(self.subs):
            self.unsubscribe(rid)
        for rid in [r for r, ss in self.subs.items() if not any(s in want for s in ss)]:
            self.unsubscribe(rid)
        todo = sorted(s for s in want if self.sub_of.get(s) not in self.subs)
        if not todo:
            return
        if len(self.subs) + -(-len(todo) // MAX_SUB) > self.cap:
            for rid in list(self.subs):
                self.unsubscribe(rid)
            todo = sorted(want)
        for i in range(0, len(todo), MAX_SUB):
            if self.halted() or len(self.subs) >= self.cap:
                self.drop(todo[i:])   # (not subscribed: no book of theirs is current)
                return
            self.subscribe(todo[i:i + MAX_SUB])

    def give_back(self, slugs):
        """Markets this connection has no room for: the feed gives them to another (a connection that has room, or a new
        one), and this one takes no new markets until it reconnects, so they aren't handed straight back."""
        with self.feed.lock:
            self.want -= set(slugs)
            self.full = True
            self.feed.reassign = True

    def refused(self):
        """A full connection ("max subscriptions per connection reached") takes fewer and gives the rest back. Any
        other refusal is split in two and each half asked again, down to the one market Polymarket won't take, which
        is left out for BAD_S."""
        F = self.feed
        with F.lock:
            errs, self.errors = self.errors, []
        for rid, err in errs:
            self.nerr += 1
            if self.nerr <= 3:   # (what Polymarket says when it turns a subscription away: the first few a connection)
                self.say(f"Polymarket turned away {rid}: {err}")
            slugs = self.subs.pop(rid, None)
            if not slugs:
                self.say(f"Polymarket said: {err}")
                continue
            for s in slugs:
                if self.sub_of.get(s) == rid:
                    self.sub_of.pop(s)
            if "max subscriptions" in err.lower():
                self.cap = max(1, len(self.subs))
                self.give_back(slugs)
            elif len(slugs) > 1:
                if len(self.subs) + 2 > self.cap:
                    self.give_back(slugs)   # (no room to split it here)
                    continue
                h = len(slugs) // 2
                self.subscribe(slugs[:h])
                self.subscribe(slugs[h:])
            else:
                with F.lock:
                    F.bad[slugs[0]] = time.time()
                    F.why_bad = f"Polymarket refused {slugs[0]}: {err}"
                    F.books.pop(slugs[0], None)   # (a book from another connection, or an earlier subscription)
                self.say(f"Polymarket refused {slugs[0]}: {err}; not asked again for {BAD_S // 60} min")

    # -- messages
    def reader(self, ws, silent):
        """Read every message until the connection ends or goes quiet (no message, heartbeat or Pong in `silent` s)."""
        F = self.feed
        try:
            while not self.halted():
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
                    if F.echo:
                        self.echoed = time.time()
                        ws.send_json({"heartbeat": {}})
                    continue
                if msg.get("error"):
                    rid = msg.get("requestId") or msg.get("request_id")
                    if not rid and F.echo and time.time() - self.echoed < 2:
                        F.echo = False   # (it doesn't take an answer: Pings alone from here)
                        self.say(f"Polymarket said {str(msg['error'])[:120]} to a heartbeat's answer: "
                                 "not answering heartbeats from here")
                        continue
                    with F.lock:
                        self.errors.append((rid, str(msg["error"])[:200]))
                    continue
                if msg.get("unsubscribed") is not None or msg.get("subscribed") is not None:
                    continue   # (Polymarket's answer to an unsubscribe: {"requestId", "unsubscribed": true})
                md = msg.get("marketData") or msg.get("market_data")
                if isinstance(md, dict):
                    F.moved = now_ms()
                    slug = md.get("marketSlug") or md.get("market_slug")
                    if time.time() - self.sub_at.get(self.sub_of.get(slug), 0) > min(FRESH_S, quiet_s() / 4):
                        self.last = time.time()
                    F.apply(md, self)
                elif self.odd < 5:   # something not in the docs: shown, a few a connection
                    self.odd += 1
                    self.say(f"unexpected message: {raw[:300]}")
        except (Closed, OSError, ValueError) as e:
            self.why_closed = _said(e) if isinstance(e, Closed) else f"{type(e).__name__}: {e}"

    def drop_books(self):
        """The connection gone: the books of everything it was subscribed to or had been given are not current any more.
        Not live from here (run says why), and subscribed to nothing, so assign does not count a market moved to it
        now as held."""
        with self.feed.lock:
            self.state = "connecting"
            mine = set(self.sub_of) | self.want
            self.subs, self.sub_of, self.again = {}, {}, set()
        self.drop(mine)

    # -- one connection
    def session(self):
        self.set_state("connecting", self.why)
        path = urllib.parse.urlsplit(self.feed.url).path or "/"
        ws = LiveWS(self.feed.url, signed_headers(path))
        ws.last = time.time()
        self.ws, self.why_closed, self.odd, self.nmsg, self.said_live = ws, None, 0, 0, False
        self.nsub, self.nerr, self.cap, self.full = 0, 0, self.feed.subs_cap, False
        self.subs, self.sub_of, self.errors, self.resync = {}, {}, [], True
        self.last, self.sub_at = time.time(), {}
        silent = _num("POLY_LIVE_SILENT_S", 60)
        rt = threading.Thread(target=self.reader, args=(ws, silent), daemon=True)
        rt.start()
        self.up = round(time.time(), 3)
        ping_s, pinged = _num("POLY_LIVE_PING_S", 15), time.time()
        try:
            while not self.halted() and rt.is_alive():
                if self.errors:
                    self.refused()
                if self.resync and rt.is_alive():
                    self.sync()
                    if self.state != "live":
                        self.set_state("live")
                    if not self.said_live and rt.is_alive():   # (once a connection: the logs show it came up)
                        self.said_live = True
                        self.say(f"live, {len(self.sub_of)} markets in {len(self.subs)} subscriptions")
                if time.time() - pinged >= ping_s:   # our own keep-alive: a Ping, which the server answers
                    pinged = time.time()
                    ws.send(b"", 0x9)
                self.quiet()
                self.stop.wait(0.25)
        except OSError as e:
            self.why_closed = self.why_closed or f"{type(e).__name__}: {e}"
        finally:
            self.ws = None
            ws.close()
            rt.join(timeout=10)
            self.drop_books()
        raise Closed(self.why_closed or "the connection ended")

    def run(self):
        base = _num("POLY_LIVE_RETRY_S", 5)
        wait = base
        # The connections open one after another, not all ten in the same second: after a redeploy (several on
        # 12-12) all ten at once drew Cloudflare's 429 "error code: 1015" on every one, and their equal backoffs
        # brought them back together each time.
        if self.stop.wait(self.n * _num("POLY_LIVE_OPEN_GAP_S", 1.0)) or self.feed.stop.is_set():
            return
        while not self.halted():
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
                self.say(why)
                # a key Polymarket doesn't take (401/403) or a location check (451): no point asking every few seconds
                wait = 300.0 if e.code in (401, 403, 451) else max(wait, 30.0)
                if e.code == 429:   # (rate limited: each connection back at its own moment, so they don't meet again)
                    wait += random.uniform(0, 30.0)
            except (Closed, OSError) as e:
                if self.halted():   # stopped: the socket was closed under the reader, nothing to say
                    break
                why = _said(e)
                self.set_state("down", why[:200])
                # how long it lasted and what came: the reason a connection ends is not always said
                beat = f", last heartbeat {time.time() - self.beat:.0f} s before" if self.beat else ", no heartbeat"
                self.say(f"{why} (up {time.time() - t0:.0f} s, {self.nmsg} messages{beat}, "
                         f"{self.nsub} subscribe requests, {self.nerr} turned away)")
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
