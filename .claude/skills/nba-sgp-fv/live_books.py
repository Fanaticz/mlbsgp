#!/usr/bin/env python3
"""Kalshi's, Polymarket's and ProphetX's order books as the live feeds keep them (kalshi_live.py, poly_live.py, px_live.py), for
scan.two_books and the refreshes.

  python3 live_books.py                  # each feed's status
  python3 live_books.py kalshi <ticker>  # one market's (bid, ask, size) off the feed

Why (Max, 12-5: "Should we average all 4 books for FV? Use depth and liquidity as well", then "I think we could
just do Kalshi and Novig. Those are the 2 largest PMs", then "I guess add poly websocket"): a leg's fair value is
Novig's book, Kalshi's and Polymarket's, each that is tight weighted by its depth over its width (scan.two_books).
A board that reads one exchange gets the other's book here, as of a second ago, with no
request. docs/live_books_plan.md has the files' format.

Files, in novig.live_dir() (NOVIG_LIVE_DIR, else NBA_DATA_DIR, else /data/nba, else the temp dir), <src> "kalshi",
"polymarket" or "prophetx" (since 12-24; each of its strikes is there under both sides' ids: px_live.py):
  <src>_live.json            {"book", "gen", "index", "at" (seconds), "state", "why", "n",
                              "m": {market id: [bid, ask, size, changed ms, top bid, top ask]}}   every second
                             (bid and ask each side walked to LEG_DEPTH_USD, $1,000, and averaged; size the contracts
                             walked; the top: each side's best price, what a book is judged tight by. depth.py, 12-10)
  <src>_live_index.<gen>.json {"gen", "props": {sport: {novig.norm(name): {stat: {str(float(line)): market id}}}},
                              "starts": {market id: starts ms}}                 a new gen when the market list changes
  <src>_live_status.json     <src>_live.json without "m"

A feed is taken only while its "at" is under BOOK_LIVE_MAX_AGE_S (10) old and its state is "live"; else None, and
the caller reads the book as it did before (REST). BOOK_LIVE=0 turns the reading off. Each file is read again only
when it changed (its mtime and size), as novig._live_load reads Novig's.
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import novig  # noqa: E402  live_dir, norm (novig imports neither scan nor this)
import depth  # noqa: E402  Px: a side walked to $1,000 and its top

BOOK_LIVE_MAX_AGE_S = 10.0
SOURCES = ("kalshi", "polymarket", "prophetx")
# per source: the live file as last read (stamp: mtime and size), the index it names (by file name), and the NHL
# names of that index through scan.NHL_ALIAS (made once a gen)
_C = {s: {"stamp": None, "live": None, "iname": None, "index": None, "nhl": None, "sstamp": None, "status": None}
      for s in SOURCES}


def _on():
    return os.environ.get("BOOK_LIVE") != "0"


def _max_age():
    try:
        v = float(os.environ.get("BOOK_LIVE_MAX_AGE_S") or BOOK_LIVE_MAX_AGE_S)
        return v if v > 0 else BOOK_LIVE_MAX_AGE_S
    except ValueError:
        return BOOK_LIVE_MAX_AGE_S


# One read a file (the leg refresh's run, 12-19): a feed rewrites its file about every second, and a run that read it
# again at each change parsed the Kalshi and Polymarket files 67 times, most of its 9 seconds, so the 5-second runs
# stopped. With SNAP set a file read once is kept until snap() is called again: the run prices every leg off one
# reading of each book, a few seconds old at most. The scanners' passes leave it off and read on as before.
SNAP = False


def snap(on=True):
    """Start a new snapshot (the files are read once more, then kept), or with on False go back to reading at each change."""
    global SNAP
    SNAP = bool(on)
    for c in _C.values():
        c["stamp"] = c["sstamp"] = None


HOLD_S = 0.0   # a Novig pass's keep of each file (novig.LIVE_HOLD_S says why): 0, read at each change


def hold(s):
    """Keep a copy of each feed's file this many seconds."""
    global HOLD_S
    HOLD_S = max(0.0, float(s))


def _read(path, c, key, skey):
    """The JSON at path, read again only when its mtime or size changed; None when it isn't there or can't be read.
    One thread reads; the others wait for its copy."""
    with novig.LIVE_LOCK:
        return _read_now(path, c, key, skey)


def _read_now(path, c, key, skey):
    if SNAP and c[skey] is not None and c[key] is not None:
        return c[key]
    if HOLD_S and c[skey] is not None and c[key] is not None and 0 <= time.time() - (c.get(skey + "_t") or 0) < HOLD_S:
        return c[key]
    try:
        st = os.stat(path)
    except OSError:
        c[key], c[skey] = None, None
        return None
    stamp = (st.st_mtime_ns, st.st_size)
    if c[skey] != stamp:
        try:
            t = time.time()
            with open(path) as f:
                c[key] = json.load(f)
            novig.LIVE_READS[0] += 1
            novig.LIVE_READS[1] += time.time() - t
        except (OSError, ValueError):
            c[key] = None   # half a file (a writer that didn't rename): no book this time, read again next time
            return None
        c[skey] = stamp
        c[skey + "_t"] = time.time()   # when it was read: a kept file's age is judged then (_live)
    return c[key]


def _live(src):
    """The feed's live file when it is on, live and fresh; else None."""
    if not _on() or src not in _C:
        return None
    c = _C[src]
    b = _read(os.path.join(novig.live_dir(), f"{src}_live.json"), c, "live", "stamp")
    if not isinstance(b, dict) or b.get("state") != "live":
        return None
    try:
        at = float(b.get("at") or 0)
    except (TypeError, ValueError):
        return None
    if at > 1e11:   # written in milliseconds, as novig_live.json is: the same age either way
        at /= 1000.0
    # A file kept for a run (SNAP) is as old as it was when read. Judged against the clock, a run past 10 seconds
    # dropped Kalshi's and Polymarket's books from every leg it priced after that (props are priced last), and wrote
    # Novig's alone as the newest fair (12-20 audit; the keep is 12-19's).
    now = c.get("stamp_t") if SNAP and c.get("stamp_t") else time.time()
    if now - at > _max_age():
        return None
    return b


def _index(src, b):
    """The index file the live file names, read once a gen (it is never rewritten), or None."""
    c, name = _C[src], b.get("index")
    if not name:
        return None
    if c["iname"] != name:
        try:
            with open(os.path.join(novig.live_dir(), os.path.basename(str(name)))) as f:
                c["index"] = json.load(f)
        except (OSError, ValueError):
            return None
        c["iname"], c["nhl"] = name, None
    return c["index"]


def _nhl_alias():
    """scan.NHL_ALIAS, without importing scan a second time where it is the script being run (scan imports novig,
    and scan_kalshi imports scan: this module is imported by scan, so it doesn't import scan at its top)."""
    for mod in (sys.modules.get("scan"), sys.modules.get("__main__")):
        alias = getattr(mod, "NHL_ALIAS", None)
        if isinstance(alias, dict):
            return alias
    import scan
    return scan.NHL_ALIAS


def book(src, mid):
    """(bid, ask, size) of one market off the feed: Yes bid and ask in dollars (0.0 / 1.0 where a side is empty),
    size on the thinner side (None where a side is empty). None where the feed is off, stale or down, or doesn't
    have the market (closed, started, or not watched)."""
    b = _live(src)
    if b is None or mid is None:
        return None
    q = (b.get("m") or {}).get(str(mid))
    if not q or len(q) < 2:
        return None
    try:
        bid, ask = float(q[0]), float(q[1])
        size = None if len(q) < 3 or q[2] is None else float(q[2])
        if len(q) >= 6 and q[4] is not None and q[5] is not None:   # each side walked to $1,000, with its top (depth.py)
            # (q[6]: the dollars on its thinner side, the whole book: for the play rating, depth.side_usd)
            bid, ask = depth.Px(bid, float(q[4]), float(q[6]) if len(q) >= 7 and q[6] is not None else None), depth.Px(ask, float(q[5]))
            if len(q) >= 8 and q[7]:   # (the depth study's: each side at depth.STUDY's dollars; nothing priced off it)
                bid.alt, ask.alt = tuple(map(tuple, q[7][0])), tuple(map(tuple, q[7][1]))
    except (TypeError, ValueError):
        return None
    return bid, ask, size


SAME_GAME_MS = 12 * 3600 * 1000   # two books' starts for one game are within this (builds.SAME_GAME_S: Kalshi's is worked out; a back-to-back is a day apart)


def same_start(x, y):
    """Whether two start times (ms) can be one game's: within 12 hours. True where either isn't known (nothing is
    turned away on a guess)."""
    try:
        return not x or not y or abs(float(x) - float(y)) <= SAME_GAME_MS
    except (TypeError, ValueError):
        return True


def same_game(src, mid, starts):
    """Whether the feed's market is on the game that starts at `starts` (ms), by the index's own start for it. True
    where either isn't known. A feed lists a player's soonest game, which is not the leg's where a book has pulled this
    week's line, or on a pass told to price a later game (12-22)."""
    if not starts:
        return True
    b = _live(src)
    ix = _index(src, b) if b is not None else None
    return same_start((ix.get("starts") or {}).get(str(mid)) if isinstance(ix, dict) else None, starts)


def find(src, sport, name, stat, line, starts=None):
    """(market id, bid, ask, size) of a player's prop on the feed's index: sport "nba", "nfl" or "nhl", the stat by
    the scanners' names, the Over line (4.5 for 5+). None where the feed has no such market or isn't fresh.
    starts: the leg's own game (ms): None too where the market is on another game of his (same_game).
    An NHL name goes through scan.NHL_ALIAS on both sides, as the Kalshi NHL board reads Kalshi's (Kalshi's
    "Nicholas Paul" is Novig's "Nick Paul")."""
    b = _live(src)
    if b is None or not name or stat is None or line is None or not sport:
        return None
    ix = _index(src, b)
    if not isinstance(ix, dict):
        return None
    sport = str(sport).lower()
    props = (ix.get("props") or {}).get(sport) or {}
    key = novig.norm(str(name))
    if sport == "nhl":
        alias = _nhl_alias()
        c = _C[src]
        if c["nhl"] is None:
            c["nhl"] = {alias.get(k, k): v for k, v in props.items()}
        props, key = c["nhl"], alias.get(key, key)
    try:
        ln = str(float(line))
    except (TypeError, ValueError):
        return None
    mid = ((props.get(key) or {}).get(stat) or {}).get(ln)
    if mid and not same_start((ix.get("starts") or {}).get(str(mid)), starts):
        return None
    got = book(src, mid) if mid else None
    return (mid,) + got if got else None


def status(src):
    """The feed's status file as written (state, why, gen, at, n), or None where there is none. Not held to the
    age rule: it says how the feed is, stale or not."""
    if src not in _C:
        return None
    s = _read(os.path.join(novig.live_dir(), f"{src}_live_status.json"), _C[src], "status", "sstamp")
    return s if isinstance(s, dict) else None


WAIT_RECENT_S = 300.0   # a feed whose status was written this recently is one that is running, or starting again


def wait_live(src, max_s=None, step=2.0):
    """The feed's live file, waiting up to max_s (COLLEGE_FEED_WAIT_S, 90) for it while the feed is starting: its
    status written in the last WAIT_RECENT_S and not "live" yet, or "live" but stale (the server just restarted and
    the new feed has not written). None at once for a feed that is off (no status, or none written for 5 minutes)
    or down. Why (Max, 12-9, Duquesne -9.5 and the 1H -5.5 Novig's alone with Polymarket deep on both): after a
    redeploy Polymarket's feed is live about 65 seconds after the server starts, and Auto-scan starts its passes at
    once. A pass that read the feeds then priced every game line off Novig alone, and kept no Polymarket market on
    the legs, so the one-minute refresh never read Polymarket for them until the next pass."""
    b = _live(src)
    if b is not None or not _on():
        return b
    if max_s is None:
        try:
            max_s = float(os.environ.get("COLLEGE_FEED_WAIT_S") or 90)
        except ValueError:
            max_s = 90.0
    end = time.time() + max(0.0, max_s)
    while True:
        st = status(src)
        try:
            at = float((st or {}).get("at") or 0)
        except (TypeError, ValueError):
            at = 0.0
        if at > 1e11:
            at /= 1000.0
        if not st or time.time() - at > WAIT_RECENT_S or st.get("state") == "down" or time.time() >= end:
            return _live(src)
        time.sleep(step)
        b = _live(src)
        if b is not None:
            return b


def main():
    if len(sys.argv) >= 3:
        print(json.dumps(book(sys.argv[1], sys.argv[2])))
        return
    for s in SOURCES:
        print(s, json.dumps(status(s)), "fresh" if _live(s) else "not read")


if __name__ == "__main__":
    main()
