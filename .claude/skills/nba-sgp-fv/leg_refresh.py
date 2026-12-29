#!/usr/bin/env python3
"""Every leg on the boards priced again, once a minute (Max, 12-5: "What if we just updated every FV every 1 minute?").

  python3 leg_refresh.py --once           # read leg_watch.json, price each leg, write leg_fv.json (server.js, every 60 s)
  python3 leg_refresh.py --loop [--every 60]   # the same over and over, for a run at home

Why: a board prices its legs on its own pass, and a pass can be an hour old. The legs' books move in between.
server.js writes the legs its boards hold (leg_watch.json, beside the feeds: novig.live_dir()) and this prices
each one as it is now, off the same books and by the same rule as a pass (docs/live_books_plan.md, section 3).
server.js puts the answers into legFair.js's index as the newest reads, so every served row, Compare and the Bet
button use them. The stored rows are not changed.

How a leg is priced:
  a player's prop    Novig's ladder row on the line (novig.fetch + novig.ladder, which read Novig's live feed;
                     scan.nhl_ladder for an NHL skater), with Kalshi's and Polymarket's books on it from their
                     feeds (live_books.find), by scan.two_books: each book that is tight, weighed by depth over
                     width (book_util.depth_fair). The Over and the Under each their own value. Only books on the
                     leg's own game ("starts") count (12-22). A double-double is held to the lower of its market and
                     what his 10+ points, rebounds and assists make, as on the pass (dd_low).
  a game line        the one rule for a game line, every board's (book_util.line_fair): Novig's book on the leg's
                     own outcome (scan.two_way) and, for an NBA, NFL or NHL line, the exchanges' books on it (by
                     Kalshi ticker / Polymarket slug, from the feeds: the board's own market, and any the leg was
                     priced off on the pass, its "ex"), each tight one weighed by its size over its width, as a prop.
                     A CBB or CFB line: the same, with the exchanges' books the pass priced it with (its "ex").
A leg it can't price is left out: the boards' own read of it stands. A leg whose game has started is skipped.
Novig's catalog is read once a league a run. The run stops pricing at --budget seconds (40) and writes what it has.

Files (novig.live_dir(): NOVIG_LIVE_DIR, else NBA_DATA_DIR, else /data/nba, else the temp dir):
  leg_watch.json  {"at", "legs": {key: {"sport", "player", "stat", "line", "sides", "starts",
                                        "nv", "kalshi": {"id", "yes"}, "polymarket": {"id", "yes"}, "prophetx": {"id", "yes"}}}}
                  key as legFair.js keys a leg: "nfl|isaiah likely|rec|4.5|2026-12-24" (its game's day), or "nba|o|<Novig outcome id>"
  leg_fv.json     {"at", "legs": {key: {"over": p, "under": p} | {"x": p}}, "src": {key: "novig" | ...},
                   "read": {key: seconds},
                   "books": {key: {name: [top bid, top ask, bid, ask, size, share, dollars, walked]}}}
                  written whole to a temp name, then renamed. "at" is when the run began (seconds). "read" is when
                  each leg was last read off a tight book: "at" for one priced on this run, the earlier run's for
                  one a run kept (a --live-only run's leg off the feeds; a full run's where Novig's catalog for
                  its sport could not be read) (server.js stamps it on the Bet's legs as read_at: legFair.reprice).
                  "books": each book's book on the leg as this run read it, for the Live FVs page only (Max, 12-15,
                  "Do 1": a table of every leg's live fair and the books behind it). On a prop, the Over's; on a
                  game line, the leg's own side. The top of the book (the 5c rule reads it) and each side walked to
                  $1,000 (the price it counts at), what is on its thinner side, and its share of the fair's weight
                  (null: not counted), the dollars on its thinner side, and "walked": true where its prices are each
                  side walked to $1,000, false where they are the top of the book alone (Novig's off its catalog,
                  which gives the best bid alone: the live feed does not hold the market), null where not known.
                  Nothing prices off it.
stdout: one JSON line, {"type": "done", "legs", "priced", "props", "lines", "left", "started", "seconds",
"timed_out", "errors", "top", "novig_unread"}. "top": the legs written whose fair counted a Novig book off its top
(not walked). "novig_unread": the sports whose Novig props or lines could not be read on this run (a catalog 429, a
network error); their legs keep their last read. "apart": [{"key", "book", "fair", "rest"}], the legs where one
counted book is 5c or more from the rest (at most 20; apart()): said, never priced on.
"""
import argparse
import itertools
import json
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import novig  # noqa: E402
import scan  # noqa: E402
import book_util  # noqa: E402  ftd_spread
import price  # noqa: E402  (a double-double's rule: dd_low)
import depth  # noqa: E402  (the top of a book: the Live FVs page's books)

try:   # the exchanges' feeds (kalshi_live.py, poly_live.py); without them a leg is priced off Novig's book alone
    import live_books  # noqa: E402
except ImportError:
    live_books = None

WATCH, FV = "leg_watch.json", "leg_fv.json"
LEAGUE = {"nba": "NBA", "nfl": "NFL", "nhl": "NHL"}   # a sport's props on Novig
EXCHANGE_LINES = ("nba", "nfl", "nhl")   # the sports whose game lines the exchanges' books also price
COLLEGE = ("cbb", "cfb")
EXCHANGES = book_util.EXCHANGES   # Kalshi, Polymarket and, since 12-24, ProphetX (their live feeds)
LIVE_ONLY_WHY = "not on the live feed"


def _live_only(query):
    """--live-only: novig.http_catalog's place. The catalog is not read over the network."""
    raise RuntimeError(f"{query.get('league')} {LIVE_ONLY_WHY}")


def row_starts(rows):
    """When the game a player's Novig rows are on starts (ms), or None."""
    return next((r["starts"] for v in rows.values() for r in v if r.get("starts")), None)


class Run:
    """One run's reads: Novig's markets once a league, ladders once a player, outcomes once a sport."""

    def __init__(self, max_spread, deadline):
        self.max_spread, self.deadline = max_spread, deadline
        self.markets, self.ladders, self.outcomes, self.errors = {}, {}, {}, []
        # Sports whose Novig props this run could not read: off the feed on a fast run, or the catalog itself on a full
        # one (a 429, a network error). Their props keep their last read. Novig listing nothing is not this: [] is an answer.
        self.off = set()
        self.lines_off = set()   # the same for a sport's game lines (CBB, CFB: a group past the feed's watch cap)
        self.unread = set()   # the sports of either whose read failed, not a fast run's feed alone (the done line's "novig_unread")
        self.held = set()   # the legs not priced for it: each keeps its last read (once)
        self.read_s = 0.0   # seconds spent reading Novig's props and lines (the feed's files, or its catalog over the network): the done line's
        self.study = {}   # key: study()'s answer, the leg's fair at each depth (leg_fv.json "study": the depth study only)
        self.dd = self.dd_data = None   # dd_player's: the players kept, and the data file where it was read
        self.books = {}   # key: book_list's answer, each leg's books as read (leg_fv.json "books": the Live FVs page)

    def err(self, what):
        if LIVE_ONLY_WHY in str(what):   # a fast run's leg off the feed: kept at its last read, not an error
            return
        if len(self.errors) < 20:
            self.errors.append(str(what)[:200])

    def market_list(self, sport, stats):
        """Novig's open pregame markets of these stats in the sport's league ([] where they could not be read)."""
        if sport not in self.markets:
            t = time.time()
            try:
                self.markets[sport] = novig.fetch(LEAGUE[sport], tuple(sorted(stats)))
            except (SystemExit, Exception) as e:  # noqa: BLE001  Novig unread: its props keep their last read (price_prop)
                self.err(f"Novig's {sport} props were not read: {e}")
                self.markets[sport] = []
                self.off.add(sport)
                if LIVE_ONLY_WHY not in str(e):
                    self.unread.add(sport)
            self.read_s += time.time() - t
        return self.markets[sport]

    def ladder(self, sport, player, stats, starts=None):
        """Novig's rows for the player ({stat: rows}), {} where Novig lists none for him. starts: the leg's own game
        (ms). novig.ladder reads his soonest game; where that is another one, his rows on the leg's game are read
        instead, {} where Novig has none on it (12-22: this week's leg was priced off next week's line once Novig had
        pulled this week's)."""
        k = (sport, novig.norm(player))
        if k not in self.ladders:
            self.ladders[k] = self._ladder(sport, player, self.market_list(sport, stats))
        rows = self.ladders[k]
        if live_books is None or not starts or live_books.same_start(row_starts(rows), starts):
            return rows
        k += (round(float(starts)),)
        if k not in self.ladders:
            self.ladders[k] = self._ladder(sport, player, [m for m in self.market_list(sport, stats)
                                                          if live_books.same_start(m.get("startsTs"), starts)])
        return self.ladders[k]

    def _ladder(self, sport, player, ms):
        try:
            got = (scan.nhl_ladder if sport == "nhl" else novig.ladder)(ms, player) if ms else (None, {})
        except Exception as e:  # noqa: BLE001
            self.err(f"{player}: {type(e).__name__}: {e}")
            got = (None, {})
        return got[1] or {}

    def outcome(self, sport, oid):
        """(Novig's market as now, the outcome's place in it), or None: the live feed first, else one catalog pull
        a sport a run (scan.open_outcomes)."""
        try:
            got = novig.live_where([oid])
        except Exception:  # noqa: BLE001
            got = None
        if got and oid in got:
            return got[oid]
        if sport not in self.outcomes:
            t = time.time()
            try:
                self.outcomes[sport] = scan.open_outcomes(sport)
            except (SystemExit, Exception) as e:  # noqa: BLE001
                self.err(f"Novig's {sport} lines were not read: {e}")
                self.outcomes[sport] = {}
                self.lines_off.add(sport)
                if LIVE_ONLY_WHY not in str(e):
                    self.unread.add(sport)
            self.read_s += time.time() - t
        return self.outcomes[sport].get(oid)


def more_books(sport, player, stat, line, starts=None):
    """The exchanges' books on a prop from their feeds: [(name, bid, ask, size)], or None with no feed reader.
    starts: the leg's own game (ms); a book on another game of his is left out (live_books.same_game)."""
    if live_books is None:
        return None
    out = []
    for src in EXCHANGES:
        try:
            got = live_books.find(src, sport, player, stat, line)
            if got and not live_books.same_game(src, got[0], starts):
                got = None
        except Exception:  # noqa: BLE001  a feed that can't be read adds nothing
            got = None
        if got:
            out.append((src, got[1], got[2], got[3]))
    return out


def nv_walked(levels):
    """Whether Novig's book on a leg was walked: True with each side's levels (the live feed's book channel), False off
    its top alone (the catalog gives the best bid and no more), None where the top is the rule (LEG_DEPTH_USD=0)."""
    try:
        if not depth.fill() > 0:
            return None
    except Exception:  # noqa: BLE001
        pass
    return bool(levels)


def study(books, counted):
    """[the leg's fair with every counted book at the top of its book, walked to $250, to $500, to $1,000
    (each within 15c of the top: depth.STUDY), and as a leg is priced now (the levels within 3c, depth.near_reach; 12-22)], or None. For the depth study only (Max, 12-19: "Do you think the walk is to much? Just looking at the
    top", then "Sure" to keeping a record): leg_fv.json "study", which the server keeps every quarter hour
    (scanDb's depth_study) to set each depth against the close and the result. Nothing is priced off it.
    books [(name, bid, ask, size)], counted the names the fair averaged. The same books count at every depth (the 5c
    rule reads the top); each is devigged worst case at that depth's bid and ask and weighed by that depth's size
    (to DEPTH) over its top width, as book_util.depth_fair weighs the books of a leg. It is the plain average:
    depth_fair's special cases (a thin book alone held inside Novig's) are not in it, so the last number can sit a
    little off the leg's own fair. None where a counted book does not carry its walks (depth.Px.alt: Novig's off the
    catalog), or where the fair leaned on a curve or the sportsbooks' price."""
    counted = list(counted or ())
    if not counted or "curve" in counted or "books" in counted:
        return None
    cs = [b for b in books or () if b and b[0] in counted]
    if not cs:
        return None
    out = []
    try:
        for i in range(len(depth.STUDY) + 1):
            num = tot = 0.0
            for b in cs:
                bid, ask, size = b[1], b[2], (b[3] if len(b) > 3 else None)
                if i < len(depth.STUDY):
                    ba, aa = depth.alt_of(bid), depth.alt_of(ask)
                    if not ba or not aa:
                        return None
                    pb, pa, z = ba[i][0], aa[i][0], min(ba[i][1], aa[i][1])
                else:
                    pb, pa, z = float(bid), float(ask), size
                if not 0 < pb < pa < 1:
                    return None
                w = (1.0 if z is None else min(float(z), book_util.DEPTH) / book_util.DEPTH) / max(depth.width(bid, ask), 0.005)
                num += w * scan.sgp.devig_worst(pa, 1 - pb)[0]
                tot += w
            if tot <= 0:
                return None
            out.append(round(num / tot, 4))
    except (TypeError, ValueError, IndexError, AttributeError):
        return None
    return out


def keep_study(run, leg, books, counted):
    """study() of a leg kept on the run. It never stops a leg being priced: a run with no place for it keeps none."""
    try:
        run.study[leg.get("_key")] = study(books, counted)
    except Exception:  # noqa: BLE001  the study only
        pass


def book_list(books, counted, walked=None):
    """{name: [top bid, top ask, bid, ask, size, share, dollars, walked]} of the books a leg was read off: books [(name,
    bid, ask, size)], counted the names its fair averaged. A book's share is its weight as book_util.depth_fair weighs
    it (what is on its thinner side, to DEPTH, over its width) over the counted books' sum; None for one not counted.
    walked {name: True / False / None}: whether the book's bid and ask are each side walked to $1,000 (True), or the
    top of its book alone (False: Novig's off its catalog); a Kalshi or Polymarket book here is its feed's, which
    always walks. Last in the list, so a reader of the first seven is not moved. For the Live FVs page (leg_fv.json
    "books"); nothing prices off it."""
    out, ws = {}, {}
    r = lambda x: None if x is None else round(float(x), 4)   # noqa: E731
    for b in books or ():
        if not b or b[0] not in book_util.LINE_BOOKS or b[0] in out or b[1] is None or b[2] is None:
            continue
        name, bid, ask = b[:3]
        size = b[3] if len(b) > 3 else None
        tb, ta = depth.top(bid), depth.top(ask)
        us = depth.usd(bid)   # the dollars on its thinner side, the whole book (depth.side_usd): the play rating's
        wk = (walked or {}).get(name, True if name in EXCHANGES else None)
        out[name] = [r(tb), r(ta), r(bid), r(ask), None if size is None else round(float(size)), None, None if us is None else round(float(us)), wk]
        if name in (counted or ()):
            q = 1.0 if size is None else min(float(size), book_util.DEPTH) / book_util.DEPTH
            ws[name] = q / max(float(ta) - float(tb), 0.005)
    tot = sum(ws.values())
    for name, w in ws.items():
        out[name][5] = round(w / tot, 3) if tot > 0 else None
    return out


APART = 0.05       # a counted book's fair this far from the others' (weighed as the leg weighs them) is worth a look
APART_MAX = 20     # legs named in one done line, the furthest first


def apart(books):
    """The legs where one counted book is APART or more from the rest: [{"key", "book", "fair", "rest"}], a leg once, by
    its furthest book (the lighter of the two where there are two), at most APART_MAX (12-28, Max: "Fix all"). Two
    exchanges five cents apart on one bet is a stale book, another game, or a market matched wrong, and nothing said
    so. Report only: no price is changed by it. books: this run's reads, {key: book_list's}; fairs are the Over's on a prop,
    the leg's own side on a line."""
    out = []
    for key, bs in books.items():
        try:
            f = [(name, scan.sgp.devig_worst(b[3], 1 - b[2])[0], b[5]) for name, b in bs.items()
                 if b[5] is not None and 0 < b[2] < b[3] < 1]
        except (TypeError, IndexError, AttributeError):
            continue
        far = None
        for name, p, w in f:
            tot = sum(x[2] for x in f if x[0] != name)
            if tot <= 0:
                continue
            rest = sum(x[1] * x[2] for x in f if x[0] != name) / tot
            d = round(abs(p - rest), 4)
            if d >= APART and (far is None or (d, -w) > far[0]):
                far = ((d, -w), {"key": key, "book": name, "fair": round(p, 4), "rest": round(rest, 4)})
        if far:
            out.append(far)
    return [x[1] for x in sorted(out, key=lambda x: (-x[0][0], x[1]["key"]))[:APART_MAX]]


def two_books(row, max_spread, who, sport, more):
    """scan.two_books on Novig's row and the exchanges' books. A scan.py from before the live books (no sport= or
    more=) is called the old way, with Kalshi's feed book as its Kalshi book."""
    try:
        return scan.two_books(row, None, None, max_spread, who=who, sport=sport, more=more)
    except TypeError:
        k = next((m for m in more or () if m[0] == "kalshi"), None)
        return scan.two_books(row, k[1] if k else None, k[2] if k else None, max_spread,
                              ksize=k[3] if k else None, who=who)


DD_CACHE = "leg_dd_players.json"   # what dd_low reads of the players with a double-double leg, out of the 26 MB data file


def dd_player(name, run):
    """{"p": the player as nba_correlations.json has him, "pair": {"pts,reb": r, ...}} for dd_low, or None for one not
    in it. The file takes about half a second to read and a run can start every 5 seconds, so what was read is kept
    beside the feeds (DD_CACHE), good while the data file is the same one."""
    key = novig.norm(name)
    path = scan.sgp.CORR
    st = os.stat(path)
    stamp = [st.st_mtime_ns, st.st_size, 2]   # (2: with "up", the r's at more minutes)
    cache = os.path.join(novig.live_dir(), DD_CACHE)
    if run.dd is None:
        try:
            with open(cache) as f:
                got = json.load(f)
            run.dd = got["players"] if got.get("stamp") == stamp else {}
        except (OSError, ValueError, KeyError, AttributeError):
            run.dd = {}
    if key not in run.dd:
        if run.dd_data is None:
            run.dd_data = scan.sgp.load()
            run.dd_names = {novig.norm(n): p for n, p in run.dd_data[1].items()}
        d, by = run.dd_data
        p = run.dd_names.get(key)
        pairs = list(itertools.combinations(price.DD_PARTS, 2))
        at = lambda q: {f"{x},{y}": price.shrunk_r(d, by, q, x, y)[0] for x, y in pairs}   # noqa: E731
        # up: the same r's at more minutes, for a night his lines say he plays more (price.tonight)
        base = (p and (p.get("role") or {}).get("min_mean")) or price.TONIGHT_MAX_MIN
        run.dd[key] = p and {"p": p, "pair": at(p), "up": [[m, at(dict(p, min_tonight=m))] for m in
                                                          range(math.ceil(base), int(price.TONIGHT_MAX_MIN) + 1)]}
        write_whole(cache, {"stamp": stamp, "players": run.dd})
    return run.dd[key]


def dd_low(leg, run, stats, mkt):
    """A double-double's chance by the pass's rule (price.dd_reconcile, builds.dd_setup; Max, 11-30 and 12-5: his
    double-double and his 10+ lines are one event, priced at the lower): never above what his 10+ points, rebounds and
    assists make at this run's reads of them, nor above its own market (mkt). Until 12-22 the refresh wrote the market
    alone, so a minute after a pass had held the leg every slip with it went back up (about 1.7 points of EV for each
    point between the two). The 10+ chances as builds.dd_tens reads them: the line off the exchanges' books by the one
    rule where an exchange lists it, else Novig's 10+ line or his nearest tight one shifted, else his game log. None
    where it can't be worked out."""
    try:
        got = dd_player(leg["player"], run)
        if not got:
            return None
        p, pair, starts = got["p"], got["pair"], leg.get("starts")
        rows = run.ladder("nba", leg["player"], stats, starts)
        m = scan.tonight(p, rows, run.max_spread).get("min_tonight")
        if m and got.get("up"):   # his minutes are up tonight: the r's at the nearest whole minute
            pair = min(got["up"], key=lambda u: abs(u[0] - m))[1]
        parts, how = price.dd_parts(p, leg["player"], rows, run.max_spread)
        for s in price.DD_PARTS:
            more = more_books("nba", leg["player"], s, 9.5, starts)
            row = next((r for r in rows.get(s, []) if r["line"] == 9.5), None)
            b = two_books(row, run.max_spread, (leg["player"], s, 9.5), "nba", more) if more else None
            if b:
                parts[s], how[s] = b[0], "book"
        tens = {s: round(x, 4) for s, x in price.dd_tens(p, parts, how).items()}
        low = price.dd_reconcile(mkt, tens, lambda x, y: pair[",".join(sorted((x, y), key=price.ORDER.index))])[0]
        return round(low, 6) if 0 < low < 1 else None
    except Exception as e:  # noqa: BLE001  one leg's trouble is not the run's
        run.err(f"{leg.get('player')}'s double-double: {type(e).__name__}: {e}")
        return None


def price_prop(leg, run, stats):
    """{"over": p, "under": p} and the source, or None."""
    sport, player, stat = leg.get("sport"), leg.get("player"), leg.get("stat")
    try:
        line = float(leg.get("line"))
    except (TypeError, ValueError):
        return None
    if sport not in LEAGUE or not player or stat not in novig.ALL_TYPES:
        return None
    starts = leg.get("starts")
    rows = run.ladder(sport, player, stats, starts)
    if sport in run.off:
        # A fast run, and Novig's feed does not hold this sport's props now: the leg keeps its last read. Priced on, it
        # was the exchanges' books alone, with no Novig in it: a leg at 0.29 off Novig came back 0.39 off seven
        # contracts on Kalshi (found 12-9). The next full run, within the minute, reads Novig's catalog.
        # The same on a full run whose catalog read failed (a 429, a network error; 12-19): until then that run priced
        # the sport's props off the exchanges alone, Kalshi 38 / 41 with 7 contracts read 39.4% where Novig said 29%.
        run.held.add(leg.get("_key"))
        return None
    if novig.unread(LEAGUE[sport], stat):   # (this one stat came back empty, and had markets minutes ago: novig._believe, 12-28)
        run.unread.add(sport)
        run.held.add(leg.get("_key"))
        return None
    row = next((r for r in rows.get(stat, []) if abs(r["line"] - line) < 1e-9), None)
    more = more_books(sport, player, stat, line, starts)
    b = two_books(row, run.max_spread, (player, stat, line), sport, more)
    if not b or not (0 < b[0] < 1) or not (b[1] is None or 0 < b[1] < 1):
        return None
    out = {"over": round(b[0], 6)}
    if b[1] is not None:
        out["under"] = round(b[1], 6)
    # the books counted by name are read now: dd_low prices his 10+ lines by the same rule after this
    names = getattr(scan, "LAST", {}).get("names")
    if stat == "dd" and sport == "nba":
        low = dd_low(leg, run, stats, out["over"])
        if low is None:
            return None   # his 10+ lines could not be read into it: the boards' own read stands, not the bare market
        out["over"] = low
    # names: the books counted, by name ("kalshi+novig+polymarket"), as a game line's: the pages show them beside the leg
    nv = [("novig", depth.with_alt(depth.Px(row["bid"], row.get("top_bid", row["bid"]), row.get("usd")), getattr(row["bid"], "alt", None)),
           depth.with_alt(depth.Px(row["ask"], row.get("top_ask", row["ask"])), getattr(row["ask"], "alt", None)), row.get("qty"))] \
        if row and row.get("bid") is not None and row.get("ask") is not None else []
    # (novig.quote's "walked" where the row says it; else by the top it kept beside the walk: novig.deep)
    wk = {"novig": row["walked"] if row and row.get("walked") is not None else nv_walked(row is not None and row.get("top_bid") is not None)}
    run.books[leg.get("_key")] = book_list(nv + list(more or ()), names or ([b[3]] if b[3] in book_util.LINE_BOOKS else []), wk)
    keep_study(run, leg, nv + list(more or ()), names or ([b[3]] if b[3] in book_util.LINE_BOOKS else []))
    return out, "+".join(sorted(names)) if names else b[3]


def price_line(leg, run, kalshi_spread):
    """{"x": p} and the source, or None: the leg's own outcome (one side of one line), by the one rule for a game line
    (scan.line_fair, book_util.py): Novig's book on the outcome and the exchanges' on it from their feeds, each
    tight one weighed by its size over its width. NBA, NFL, NHL and college lines: None for any other sport's."""
    sport, nv = leg.get("sport"), leg.get("nv")
    if sport not in EXCHANGE_LINES and sport not in COLLEGE:
        return None
    hit = run.outcome(sport, nv) if nv else None
    if nv and not hit and sport in run.lines_off:
        # A fast run, and Novig's book on the line is not on its feed (a college line past the feed's watch cap): the leg keeps its last
        # read, as a prop does. Priced on, it was the exchanges' books alone with no Novig in it, written over the
        # minute's full read every few seconds: o164.5 in Utah State at BYU read Polymarket's alone, then Novig and
        # Polymarket, then Polymarket's again, Novig's book 51 / 50 (Max, 12-9: "why are we just using poly for the
        # over/under?"). The next full run, within the minute, reads Novig's catalog.
        # The same on a full run whose catalog read failed (12-19).
        run.held.add(leg.get("_key"))
        return None
    t = scan.two_way(hit[0]) if hit else None
    books = [scan.nv_side(t, hit[1]) if t else None, (t.get("curve") or (None, None))[hit[1]] if t else None]   # (an NBA alt rung's main line: 12-15)
    if t and sport in COLLEGE:
        books.append((t.get("sb") or (None, None))[hit[1]])   # the sportsbooks' price on a college line, as the pass counts it (book_fv.py, 12-17)
    if (sport in EXCHANGE_LINES or sport in COLLEGE) and live_books is not None:
        for src in EXCHANGES:
            # the board's own market, or one the leg was priced off on the pass (its "ex"). A college leg: only the
            # pass's (scan.college_feed), so the refresh counts the books the pass did
            e = (leg.get("ex") or {}).get(src) or {} if sport in COLLEGE else leg.get(src) or {}
            if not e.get("id"):
                continue
            try:
                got = live_books.book(src, e["id"])
            except Exception:  # noqa: BLE001
                got = None
            if got:
                books.append((src,) + ((got[0], got[1]) if e.get("yes", True) else scan.line_no(got[0], got[1])) + (got[2],))   # size: weighed, as a prop's
    if sport in COLLEGE and not nv and not any(x and len(x) > 3 and x[3] is not None and x[3] >= book_util.THIN for x in books):
        return None   # a college line with no Novig book (scan.college_own_legs): only off a book with size, as the pass
    names = []
    f = scan.line_fair(books, run.max_spread, book_util.ftd_spread(leg.get("stat"), kalshi_spread), names)   # (the first TD: 10c, as the pass)
    if not f or not 0 < f[0] < 1:
        return None
    wk = {}
    if hit:   # Novig's side walked where the feed gave both outcomes' levels (scan.two_way walks only with both)
        try:
            wk["novig"] = nv_walked(all(o.get("levels") for o in hit[0]["outcomes"][:2]))
        except Exception:  # noqa: BLE001
            wk["novig"] = None
    run.books[leg.get("_key")] = book_list([x for x in books if x and x[0] != "curve"], names, wk)
    keep_study(run, leg, books, names)
    return {"x": round(f[0], 6)}, "+".join(sorted(names))   # the books averaged, by name ("kalshi+novig")


def write_whole(path, obj):
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f, separators=(",", ":"))
    os.replace(tmp, path)


def once(a):
    t0 = time.time()
    c0 = time.process_time()
    # --profile (server.js, one slow full run in ten minutes): where the run's time goes, in the done line's "hot"
    prof = None
    if getattr(a, "profile", False):
        import cProfile
        prof = cProfile.Profile()
        prof.enable()
    d = novig.live_dir()
    try:
        with open(os.path.join(d, WATCH)) as f:
            legs = (json.load(f) or {}).get("legs") or {}
    except (OSError, ValueError) as e:
        legs = {}
        why = f"no watch file: {e}"
    else:
        why = None
    run = Run(a.max_spread, t0 + a.budget)
    # every feed's file read once this run (live_books.SNAP: a run that read them at each change was 9 s, 12-19)
    try:
        novig.live_snap()
        if live_books is not None:
            live_books.snap()
    except Exception:  # noqa: BLE001  read at each change, as before
        pass
    http_catalog = novig.http_catalog   # put back after the legs (a --loop's next run is a full one)
    if a.live_only:
        # A fast run (server.js nvLegFastTick, every few seconds): only what Novig's live feed and the exchanges'
        # feeds hold. A league or market type the feed doesn't watch (one past the watch cap, often a college one) would read
        # Novig's catalog, which is rate limited per IP and shared with the scans: not on a fast run. Those legs
        # keep their last read below, and the next full run (once a minute) reads them.
        novig.http_catalog = _live_only
    if why:
        run.err(why)
    now_ms = t0 * 1000
    # every stat the sport's props are asked in, so its catalog is one read
    stats = {}
    for leg in legs.values():
        if leg.get("player") and leg.get("stat") in novig.ALL_TYPES:
            stats.setdefault(leg.get("sport"), set()).add(leg["stat"])
            if leg["stat"] == "dd":
                stats["nba"].update(price.DD_PARTS)   # (his 10+ lines, which the double-double is held to: dd_low)
    out, src, n = {}, {}, {"props": 0, "lines": 0, "started": 0}
    timed_out = False
    # lines first (a read or two a sport), then props grouped by player (one ladder each)
    order = sorted(legs.items(), key=lambda kv: ("|o|" not in kv[0], kv[0]))
    for key, leg in order:
        if time.time() > run.deadline:
            timed_out = True
            break
        if not isinstance(leg, dict):
            continue
        if leg.get("starts") and float(leg["starts"]) <= now_ms:
            n["started"] += 1
            continue
        leg = dict(leg, _key=key)
        try:
            got = price_line(leg, run, a.kalshi_spread) if "|o|" in key else price_prop(leg, run, stats.get(leg.get("sport")) or ())
        except Exception as e:  # noqa: BLE001  one leg's trouble is not the run's
            run.err(f"{key}: {type(e).__name__}: {e}")
            got = None
        if got:
            out[key], src[key] = got
            n["lines" if "|o|" in key else "props"] += 1
    novig.http_catalog = http_catalog
    read = {key: round(t0, 3) for key in out}   # when each leg was read off a book: this run's start for those it priced
    kept = 0
    # A fast run keeps every leg it did not price at its last read. A full run keeps only the legs it did not price
    # because Novig could not be read for their sport (run.held): any other leg it could not price (no tight book)
    # drops out, as before.
    if a.live_only or run.held:
        try:
            with open(os.path.join(d, FV)) as f:
                prev = json.load(f) or {}
        except (OSError, ValueError):
            prev = {}
        pl, ps, pr, pb = prev.get("legs") or {}, prev.get("src") or {}, prev.get("read") or {}, prev.get("books") or {}
        for key, leg in legs.items():
            if key in out or key not in pl or not isinstance(leg, dict):
                continue
            if not a.live_only and key not in run.held:
                continue
            if leg.get("starts") and float(leg["starts"]) <= now_ms:
                continue
            out[key] = pl[key]
            if key in ps:
                src[key] = ps[key]
            if key in pb:
                run.books[key] = pb[key]
            # kept, not read: it keeps the time it was read (a file from before "read": that file's run)
            try:
                read[key] = round(float(pr.get(key) or prev.get("at") or 0), 3)
            except (TypeError, ValueError):
                read[key] = 0
            kept += 1
    books = {k: v for k, v in run.books.items() if k in out and v}
    write_whole(os.path.join(d, FV), {"at": round(t0, 3), "legs": out, "src": src, "read": read, "books": books,
                                        # (the depth study's: [fair at the top, $250, $500, $1,000] of the leg's Over or own side)
                                        "study": {k: v for k, v in run.study.items() if k in out and v}})
    # the legs whose fair counted a Novig book off its top (a share, and walked False): said in the server's log
    if not a.live_only:   # Novig's game lines as the feed has them, for a pass that can't read them (novig.held_lines, 12-28)
        try:
            novig.keep_live_lines({LEAGUE.get(leg.get("sport")) for leg in legs.values() if isinstance(leg, dict)} - {None})
        except Exception as e:  # noqa: BLE001  the refresh's own answers are written already
            run.err(f"Novig's lines were not kept: {type(e).__name__}: {e}")
    top = sum(1 for v in books.values() if isinstance(v, dict) and isinstance(v.get("novig"), list) and len(v["novig"]) > 7
              and v["novig"][5] is not None and v["novig"][7] is False)
    done = {"type": "done", "legs": len(legs), "priced": len(out) - kept, "kept": kept, "props": n["props"], "lines": n["lines"],
            "left": len(legs) - len(out) - n["started"], "started": n["started"],
            "seconds": round(time.time() - t0, 2), "timed_out": timed_out, "errors": run.errors,
            "top": top, "novig_unread": sorted(run.unread),
            "apart": apart({k: v for k, v in books.items() if read.get(k) == round(t0, 3)}),   # (the legs read on this run)
            "read_s": round(run.read_s, 2),   # (of "seconds": reading Novig's props and lines; the rest is pricing)
            # the processor time of "seconds": far under it, the run waited (a file, the network, a busy machine)
            "cpu_s": round(time.process_time() - c0, 2)}
    try:   # (the snapshot is the run's: anything else this process reads after it reads at each change again)
        novig.live_snap(False)
        if live_books is not None:
            live_books.snap(False)
    except Exception:  # noqa: BLE001
        pass
    if prof is not None:
        prof.disable()
        done["hot"] = hot(prof)
    print(json.dumps(done), flush=True)
    return done


def hot(prof, n=12):
    """The n functions a profiled run spent the most of its own time in: ["file:line name", calls, own seconds,
    seconds with what it called]. (A profiled run is about twice as long as a plain one.)"""
    import pstats
    rows = sorted(pstats.Stats(prof).stats.items(), key=lambda kv: -kv[1][2])[:n]
    return [[f"{os.path.basename(f)}:{ln} {name}", nc, round(tt, 2), round(ct, 2)] for (f, ln, name), (_, nc, tt, ct, _c) in rows]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--once", action="store_true", help="one run (server.js)")
    ap.add_argument("--live-only", action="store_true",
                    help="read only the live feeds, not Novig's catalog; a leg they don't hold keeps its last read")
    ap.add_argument("--profile", action="store_true", help="the run profiled: the done line's \"hot\"")
    ap.add_argument("--loop", action="store_true", help="run every --every seconds, for a run at home")
    ap.add_argument("--every", type=float, default=60.0)
    ap.add_argument("--budget", type=float, default=float(os.environ.get("LEG_REFRESH_BUDGET_S") or 40),
                    help="seconds a run prices for before it writes what it has")
    ap.add_argument("--max-spread", type=float, default=novig.MAX_SPREAD, help="widest Novig book a leg is read from")
    ap.add_argument("--kalshi-spread", type=float, default=scan.KALSHI["spread"], help="widest exchange book a line is read from")
    a = ap.parse_args()
    if a.loop:
        while True:
            t = time.time()
            try:
                once(a)
            except Exception as e:  # noqa: BLE001  a bad minute is not the end of the loop
                print(json.dumps({"type": "error", "error": f"{type(e).__name__}: {e}"}), flush=True)
            time.sleep(max(1.0, a.every - (time.time() - t)))
    once(a)


if __name__ == "__main__":
    main()
