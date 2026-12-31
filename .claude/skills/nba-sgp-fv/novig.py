#!/usr/bin/env python3
"""Novig exchange prices for NBA player props, as fair values.

  python3 novig.py "Domantas Sabonis"          # the player's ladder
  python3 novig.py "Domantas Sabonis" ast 6.5  # one stat, nearest lines first
  python3 novig.py "Rudy Gobert" blk           # steals (stl), blocks (blk), steals + blocks (stk)

Reads Novig's public catalog (GET /v3/public/catalog/markets, no key, throttled
per IP at the edge): every open pregame market with each outcome's best bid.
The Over ask is 1 - the Under bid, so the two sides' asks are a two-way price
whose vig is the spread. Each side's fair is the worst case of four devigs
(sgp.devig_worst), as Vulture does; on a tight book that's a hair under the mid.
From 12-1-2026 a pregame straight fill costs the taker 0.03 x P x (1 - P) a
contract (the market's fee.preGame.coefficient; 0.06 live). The fee is the
same at P and 1 - P, so the mid and the fair values here are not moved by it:
it is a cost of taking a single (straight_multiplier), not a change to the
legs. The parlay fee did not change that day (slip_multiplier).

The mid is only as good as the market is tight. Main lines run 0.5-2c wide;
alt lines run wider and some are junk (one-sided, or out of order with the
ladder). A line wider than MAX_SPREAD is shown but never priced from:
price.py shifts from the nearest tight line instead.
"""
import json
import math
import os
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

import keepalive  # noqa: E402  one connection a host, kept open (keepalive.py)
import depth  # noqa: E402  novig_qty: Novig's qty in contracts
import rules  # noqa: E402  the slip rules every book shares (rules.py)

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "nba-ast-pts-sgp"))
import sgp  # noqa: E402  devig_worst
import quotelog  # noqa: E402  every quote read, for the server to keep

HOST = os.environ.get("NOVIG_HOST", "https://api.novig.com")
TYPES = {"pts": "POINTS", "reb": "REBOUNDS", "ast": "ASSISTS", "tpm": "THREE_POINTERS_MADE"}
# NFL props the slate scan prices (scan.py --league nfl). TOUCHDOWNS 0.5 is the
# anytime touchdown: any TD the player scores.
NFL_TYPES = {"rec": "RECEPTIONS", "yds": "RECEIVING_YARDS", "td": "TOUCHDOWNS",
             "att": "PASSING_ATTEMPTS", "cmp": "PASSING_COMPLETIONS", "pyds": "PASSING_YARDS",
             "ptd": "PASSING_TOUCHDOWNS", "car": "RUSHING_ATTEMPTS", "ryds": "RUSHING_YARDS",
             "rry": "RUSHING_AND_RECEIVING_YARDS",
             "int": "INTERCEPTIONS_THROWN",   # a QB's interceptions (Max, 12-7)
             "long": "LONGEST_RECEPTION"}   # his longest catch, in yards (Max, 12-29; builds.nfl_longs' slips alone read it)
# NHL skater props (scan.py --league nhl). Points and assists share the NBA's
# market types, so they share its keys. Novig lists no blocked-shots market
# for the NHL yet (11-12: PLAYER_GOALS, ASSISTS, POINTS, SHOTS_ON_GOAL,
# POWER_PLAY_POINTS, SAVES, FIRST_GOAL_SCORER); BLOCKS is in its vocabulary and
# empty for the league, so it is asked for and priced the day it appears.
NHL_TYPES = {"g": "PLAYER_GOALS", "ast": "ASSISTS", "pts": "POINTS", "sog": "SHOTS_ON_GOAL", "blk": "BLOCKS"}
# pra: the NBA Team board and the Kalshi boards. pr, pa, ra: the Kalshi NBA board's combined-stat slips.
EXTRA_TYPES = {"pra": "POINTS_REBOUNDS_ASSISTS", "pr": "POINTS_REBOUNDS", "pa": "POINTS_ASSISTS", "ra": "REBOUNDS_ASSISTS"}
# dd: Novig's own double-double market, a Yes / No at "0.5" (price.py's dd leg, the NBA scan's DD slips).
DD_TYPES = {"dd": "DOUBLE_DOUBLE"}
# Steals, blocks and steals + blocks ("stk"): the Steals + Blocks boards (scan.py --kind stocks, scan_kalshi.py
# --league nbastk). BLOCKS is the NHL's blocked shots too, under the same key. Novig's own books on these run
# 20c to 50c wide (12-1: none of 174 inside 4c), so a leg is priced off Kalshi's book on the same line where
# that is tight (scan.two_books); its quote prices them with any other stat, but not steals + blocks with
# steals or with blocks ("400 Invalid parlay combination").
STOCK_TYPES = {"stl": "STEALS", "blk": "BLOCKS", "stk": "STEALS_BLOCKS"}
ALL_TYPES = {**TYPES, **NFL_TYPES, **NHL_TYPES, **EXTRA_TYPES, **DD_TYPES, **STOCK_TYPES}
STAT = {v: k for k, v in ALL_TYPES.items()}
MAX_SPREAD = rules.get(None, None, "max_spread")  # 0.05 (0.04 until 12-9): ask - bid on the Over, in probability (rules.py; every book's --max-spread)
SUFFIXES = {"jr", "sr", "ii", "iii", "iv", "v"}
# Novig's full name -> ESPN's short one, where they differ (same table in nba.html and server.js's nvNorm).
# NFL (Max, 12-6, "Name not matching": Novig's catalog has "Kevin Concepcion", its app "K.C.", Kalshi and the
# game logs "KC Concepcion", so the Kalshi row's legs had no Novig ids and Compare's Novig column was a dash).
ALIAS = {"alexandresarr": "alexsarr", "kevinconcepcion": "kcconcepcion", "kennethgainwell": "kennygainwell",
         "irvincharles": "irvcharles"}


def norm(name):
    """Match key: 'Darius Acuff Jr.' / 'Nikola Jokić' / 'P.J. Washington' ->
    'dariusacuff' / 'nikolajokic' / 'pjwashington'. Periods and apostrophes
    drop out and spaces don't count, so 'P.J.' (ESPN) meets 'PJ' (Novig)."""
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    words = "".join(c if c.isalnum() or c == " " else " " for c in s.replace("'", "").replace(".", "")).split()
    key = "".join(w for w in words if w not in SUFFIXES)
    return ALIAS.get(key, key)


def catalog(query):
    """Every market matching `query` in Novig's public catalog, all pages: from
    the live feed (novig_live.py) when it is up and watches all of what is
    asked, so the bids are Novig's as of a second ago and no request is made;
    otherwise from the catalog itself (http_catalog), each market the feed
    holds live given the feed's bids and levels (live_over: a market, not a
    market type, at a time). An NBA alt total's market carries its game's main
    line (curve_mark). The markets served walked and off the top are counted
    (READS), and a call that served any off the top says so once (_served)."""
    got = live_catalog(query)
    if got is not None:
        _mark(query, None)   # (off the feed: these types are read)
    else:
        try:
            got = live_split(query)
            if got is None:
                got = live_over(http_catalog(query))
        except (SystemExit, Exception) as e:
            _mark(query, f"{type(e).__name__}: {e}")
            raise
    keep_lines(query, got)
    if str(query.get("league") or "").upper() in CURVE_LEAGUES:
        curve_mark(got)
    _served(query, got)
    return got


# What catalog() has served in this process: "feed", markets with a side's levels (the feed's book channel: walked to
# $1,000 by quote / scan.two_way), and "top", markets with a bid and no levels (the catalog's best bid alone, or the
# feed's on the bbo channel). A market with no bid on either side is in neither. Why (12-19 audit): with the feed live
# NBA legs were all walked, NFL 30%, college none, and nothing said so. An unwalked Novig book was off by 0.5 to 0.7
# points of chance on average (7.5 at most) and nearly weightless (33 contracts at the top where 1,379 were walked).
READS = {"feed": 0, "top": 0}


def _served(query, items):
    """Count a catalog() call's markets in READS, and say on stderr, once a call, how many were served off the top and
    why (not with NOVIG_LIVE=0: the top is then what was asked for)."""
    feed, top, types = 0, 0, set()
    for m in items or ():
        outs = m.get("outcomes") or []
        if any(o.get("levels") for o in outs):
            feed += 1
        elif any(o.get("bid") for o in outs):
            top += 1
            types.add(str(m.get("marketType")))
    READS["feed"] += feed
    READS["top"] += top
    if not top or os.environ.get("NOVIG_LIVE") == "0":
        return
    lg = str(query.get("league") or "")
    names = sorted(types)
    said = ",".join(names[:8]) + (f" +{len(names) - 8} more" if len(names) > 8 else "")
    print(f"novig: {lg} {said}: {top:,} of {feed + top:,} markets off the catalog's top ({_top_why(lg, types)})",
          file=sys.stderr, flush=True)


def _top_why(lg, types):
    """Why markets of these types were served off the top: the feed off, not live or stale, or the types' place on it."""
    lv, why = _live_state()
    if lv is None:
        return why
    b = lv[0]
    cover, past = set((b.get("cover") or {}).get(lg) or ()), set((b.get("past") or {}).get(lg) or ())
    out = []
    if types & past:
        out.append("type past the feed's cap")
    if types - past - cover:
        out.append("type not whole on the feed")
    if types & cover:
        out.append("no levels from the feed")   # (the bbo channel, NOVIG_BOOK=0)
    return "; ".join(out) or "not on the feed"


# An alt rung's books are thin (Max, 12-15, "Same FV values?": SAS @ CLE Over 227.5 and Over 229.5 at +116 and +117,
# two points apart; Novig's main line U 226.5 was deep, its 228.5 had $17 on one side and its 229.5 $34 to $64 at the
# top, so one small order set a rung's fair). A rung is weighed against the game's main line moved there along a
# normal curve (book_util.curve_book, line_fair's "curve" book), as Max picked: "Curve from the main line". The main
# line is Novig's tight rung of the same market with the most on its thinner side, at least CURVE_DEEP; the curve
# counts only where no book on the rung is that deep. sd: 4,308 NBA games (public/data/nba_game_lines.json) against
# their closing lines, 12-15: the game total's miss 17.8, a team's points against its implied total 11.3.
CURVE_LEAGUES = {"NBA"}
CURVE_SD = {("NBA", "TOTAL"): 17.8, ("NBA", "TEAM_TOTAL"): 11.3}
CURVE_DEEP = 500.0   # book_util.THIN: what a main line needs on its thinner side
CURVE_ON = os.environ.get("LINE_CURVE", "1") != "0"


def _curve_top(m):
    """(Over's fair, width, size on the thinner side, whether outcome 0 is the Over) of a two-outcome market, or None.
    Where both outcomes carry the feed's levels, the fair is off each side walked to $1,000 and the size is the
    contracts walked (depth.walk), as a leg is priced everywhere else (12-19 audit: the main line was picked and
    priced off the top bid and its qty with the levels there). The width is the top's (depth.width: the 5c rule is
    read where the market is quoted). With no levels: the top of the book, as before."""
    o = m.get("outcomes") or []
    if len(o) != 2 or not all(x.get("bid") for x in o):
        return None
    try:
        b0, b1 = float(o[0]["bid"]["price"]), float(o[1]["bid"]["price"])
        q = min(float(o[0]["bid"].get("qty") or 0), float(o[1]["bid"].get("qty") or 0))
        float(m["strike"])
    except (KeyError, TypeError, ValueError):
        return None
    if not 0 < b0 < 1 - b1 < 1:
        return None
    w0, w1 = b0, b1
    if o[0].get("levels") and o[1].get("levels"):
        y, n = depth.walk(o[0]["levels"]), depth.walk(o[1]["levels"])
        if y and n and 0 < y[0] < 1 - n[0] < 1:
            w0, w1, q = y[0], n[0], round(min(y[1], n[1]), 2)
    f0, f1 = sgp.devig_worst(1 - w1, 1 - w0)
    over0 = not str(o[0].get("name") or "").lower().startswith("under")
    p0 = (f0 + 1 - f1) / 2
    return (p0 if over0 else 1 - p0), 1 - b0 - b1, q, over0


def curve_mark(items, league="NBA"):
    """Give each alt rung of an NBA game total or team total its game's main line, m["_curve"]: {"line", "p" (the
    main line's Over), "w" (its width), "qty", "sd", "over0" (this market's outcome 0 is the Over)}. The main line
    itself, and a market whose group has no deep tight rung, get none. items: catalog items (changed in place)."""
    if not CURVE_ON:
        return items
    groups = {}
    for m in items or ():
        sd = CURVE_SD.get((league, m.get("marketType")))
        if not sd:
            continue
        o = m.get("outcomes") or []
        subj = o[0].get("subjectId") if m.get("marketType") == "TEAM_TOTAL" and o else None
        groups.setdefault((m.get("eventId"), m.get("marketType"), subj), []).append(m)
    for (_, typ, _), ms in groups.items():
        tops = [(m, _curve_top(m)) for m in ms]
        deep = [(m, t) for m, t in tops if t and t[1] <= MAX_SPREAD + 1e-9 and t[2] >= CURVE_DEEP]
        if not deep:
            for m in ms:
                m.pop("_curve", None)
            continue
        main, mt = max(deep, key=lambda x: (x[1][2], -abs(x[1][0] - 0.5)))
        for m, t in tops:
            if m is main:
                m.pop("_curve", None)
                continue
            over0 = t[3] if t else not str(((m.get("outcomes") or [{}])[0]).get("name") or "").lower().startswith("under")
            m["_curve"] = {"line": float(main["strike"]), "p": round(mt[0], 5), "w": round(mt[1], 4), "qty": mt[2],
                           "sd": CURVE_SD[(league, typ)], "over0": over0}
    return items


class Unread(Exception):
    """Novig answered, and the answer is not its list of markets."""


# A read that says nothing is there is not always so (12-28, Max: "Fix all"). A 200 with {"error": ...} in it, or an
# empty list with the slate on, was taken for "Novig lists none of these", and a leg went from 47% to 61% on seven
# Kalshi contracts with no error said. So the markets of each league and type, by the time their games start, are kept
# beside the feeds (SEEN_FILE) at every read that has some, and a type with none now is "unread" where it had
# EMPTY_MIN or more on games still to start, seen inside EMPTY_S.
#   A real empty slate still reads as one: a market leaves the catalog when its game starts, and one starting within
#   EMPTY_SOON_S (or started) is not counted, so on an ordinary night nothing is left to miss.
#   50 (NOVIG_EMPTY_MIN; 0: off): one game's points alone are more than that, a few leftover markets are fewer.
#   20 minutes (EMPTY_S): how long a leg's last fair may be held (scan_kalshi.HELD_S). Past it nothing is held on it,
#   so a type Novig really did take down is believed then.
EMPTY_S = 20 * 60
EMPTY_SOON_S = 15 * 60
SEEN_FILE = "novig_seen.json"
UNREAD = {}   # (league, market type) -> why: the last read of it in this process failed, or came back empty as above


def _empty_min():
    try:
        return max(0, int(float(os.environ.get("NOVIG_EMPTY_MIN") or 50)))
    except ValueError:
        return 50


def _asked(query):
    return str(query.get("league") or ""), [t for t in str(query.get("marketType") or "").split(",") if t]


def _mark(query, why):
    lg, types = _asked(query)
    for t in types:
        if why:
            UNREAD[(lg, t)] = why
        else:
            UNREAD.pop((lg, t), None)


def unread(league, stat):
    """Why Novig's markets of this stat could not be read when last asked in this process, or None."""
    return UNREAD.get((league, ALL_TYPES.get(stat, stat)))


def _believe(query, items):
    """items as http_catalog read them, held to what was there minutes ago: Unread where every type asked for is empty
    and should not be; a type that is empty beside others that are not is put in UNREAD, and the others stand."""
    lg, types = _asked(query)
    if not lg or query.get("eventStatus") != "OPEN_PREGAME" or not _empty_min():
        return items
    path, now = os.path.join(live_dir(), SEEN_FILE), time.time()
    try:
        with open(path) as f:
            seen = json.load(f)
        if seen.get("host") != HOST or not isinstance(seen.get("leagues"), dict):
            raise ValueError
    except (OSError, ValueError, AttributeError):
        seen = {"host": HOST, "leagues": {}}
    mine, by = seen["leagues"].setdefault(lg, {}), {}
    for m in items:
        k = str(int(m.get("startsTs") or 0))
        d = by.setdefault(m.get("marketType"), {})
        d[k] = d.get(k, 0) + 1
    left = {}
    for t in types or list(mine):
        was = mine.get(t)
        if t in by or not was:
            continue
        n = sum(c for s, c in was["starts"].items() if float(s) / 1000 > now + EMPTY_SOON_S)
        left[t] = n if now - was["at"] <= EMPTY_S else 0
    if not items and sum(left.values()) >= _empty_min():
        raise Unread(f"Novig answered with no {lg} markets, and had {sum(left.values()):,} on games still to start minutes ago")
    for t in types:
        UNREAD.pop((lg, t), None)
    for t, n in left.items():
        if n >= _empty_min():
            UNREAD[(lg, t)] = f"Novig answered with no {t} markets, and had {n:,} on games still to start minutes ago"
            print(f"Novig's {lg}: {UNREAD[(lg, t)]}: taken as not read", file=sys.stderr)
        else:
            mine.pop(t, None)
    mine.update({t: {"at": round(now), "starts": d} for t, d in by.items() if t})
    try:
        tmp = f"{path}.{os.getpid()}.{threading.get_ident()}.tmp"
        with open(tmp, "w") as f:
            json.dump(seen, f, separators=(",", ":"))
        os.replace(tmp, path)
    except OSError:
        pass
    return items


# Novig's game lines as last read, for a pass that can't read them (12-28, Max: "Fix the other 3 things", on "game lines are
# still priced without it"). A prop then has the minute refresh's last fair (scan.last_fair); a game line's
# leg is found by Novig's own outcome, which only Novig's list gives. So the list itself is kept, a file a league
# (novig_lines.NFL.json: {type: {"at", "items"}}), and a pass takes it while it is under EMPTY_S (20 minutes) old.
LINE_KEEP = ("MONEY", "MONEY_1H", "SPREAD", "SPREAD_1H", "TOTAL", "TOTAL_1H", "TEAM_TOTAL", "TEAM_TOTAL_1H")
LINE_LEAGUES = ("NBA", "NFL", "NHL")   # (a college pass with Novig not read stops, and its board stays as it was)
LINE_KEEP_S = 60     # a type kept this recently is not written again
HELD = {}            # outcome id -> when it was read (s): the lines held_lines gave this process (scan_kalshi.stamp_read)
NO_LINES = set()     # the line types this process could neither read nor hold: a leg on one has no Novig in its fair


def _lines_file(lg):
    return os.path.join(live_dir(), f"novig_lines.{lg}.json")


def _lines_kept(lg):
    try:
        with open(_lines_file(lg)) as f:
            j = json.load(f)
        return j["types"] if j.get("host") == HOST and isinstance(j.get("types"), dict) else {}
    except (OSError, ValueError, KeyError, AttributeError):
        return {}


def keep_lines(query, items):
    """The game lines among what catalog() read, kept for held_lines. Never stops a read."""
    lg, types = _asked(query)
    types = [t for t in types if t in LINE_KEEP and not UNREAD.get((lg, t))]
    if lg not in LINE_LEAGUES or not types or query.get("eventStatus") != "OPEN_PREGAME" or set(query) - {"league", "eventStatus", "marketType", "limit"}:
        return
    try:
        now, kept = time.time(), _lines_kept(lg)
        old = [t for t in types if now - ((kept.get(t) or {}).get("at") or 0) > LINE_KEEP_S]
        if not old:
            return
        kept.update({t: {"at": round(now), "items": [m for m in items if m.get("marketType") == t]} for t in old})
        path = _lines_file(lg)
        tmp = f"{path}.{os.getpid()}.{threading.get_ident()}.tmp"
        with open(tmp, "w") as f:
            json.dump({"host": HOST, "types": kept}, f, separators=(",", ":"))
        os.replace(tmp, path)
    except Exception as e:  # noqa: BLE001
        print(f"Novig's {lg} lines were not kept ({type(e).__name__}: {e})", file=sys.stderr)


def keep_live_lines(leagues):
    """The minute refresh's part of it: the lines Novig's feed holds, kept with no request made (with the feed up the boards
    can be over 20 minutes between two passes that read them)."""
    for lg in leagues:
        for t in LINE_KEEP if lg in LINE_LEAGUES else ():
            q = {"league": lg, "eventStatus": "OPEN_PREGAME", "marketType": t}
            got = live_catalog(q)
            if got:
                keep_lines(q, got)


def held_lines(query, types=None):
    """Novig's game lines of `types` (query's own where not given) as last read, each under EMPTY_S old and its game not
    started; [] where none is kept. HELD says when each was read; a type with none is in NO_LINES."""
    lg, asked = _asked(query)
    now, kept, out = time.time(), _lines_kept(lg), []
    for t in types or asked:
        k = kept.get(t) or {}
        if t not in LINE_KEEP or lg not in LINE_LEAGUES:
            continue
        if not k or now - (k.get("at") or 0) > EMPTY_S:
            NO_LINES.add(t)
            continue
        NO_LINES.discard(t)
        for m in k["items"]:
            if m.get("startsTs") and m["startsTs"] <= now * 1000:
                continue
            for o in m.get("outcomes") or []:
                if o.get("outcomeId"):
                    HELD[o["outcomeId"]] = k["at"]
            out.append(m)
    if lg in CURVE_LEAGUES:
        curve_mark(out)
    return out


def lines_or_held(query):
    """catalog(query) for a pass's game lines, with those Novig could not be read for as last read (held_lines)."""
    try:
        got = catalog(query)
    except (SystemExit, Exception) as e:  # noqa: BLE001
        got = held_lines(query)
        print(f"Novig's {query.get('league')} lines were not read ({type(e).__name__}: {e}): "
              + (f"{len(got):,} markets as last read" if got else "legs off the other exchanges' books alone"), file=sys.stderr)
        return got
    lg, types = _asked(query)
    gone = [t for t in types if UNREAD.get((lg, t))]   # (empty beside others that are not: _believe)
    for t in set(types) - set(gone):
        NO_LINES.discard(t)
    return got + held_lines(query, gone) if gone else got


# Novig's moneylines came with a line of 0 until 12-31. From about 12:30 AM CT that day the catalog gives them no "strike" at all
# (every league, MONEY and MONEY_1H), and all the code that reads a market's line took it for one it can't read: the
# CBB and CFB boards stopped with KeyError 'strike', and every other board lost its moneylines (scan.two_way) with no
# error said. So they are given the 0 back here, where every read of the catalog passes, the live feed's list too.
NO_LINE = ("MONEY", "MONEY_1H")


def http_catalog(query):
    """Every market matching `query` in Novig's public catalog, all pages. The
    catalog is throttled per IP: a 429, a 5xx or a dropped connection is
    retried (waiting what Retry-After says) before it is given up on. An answer
    with no list of markets in it, or an empty one that can't be so (_believe),
    raises Unread: it was read as "nothing listed" (12-28)."""
    q, out, after = dict(query, limit=5000), [], None
    for _ in range(20):
        if after:
            q["after"] = after
        url = f"{HOST}/v3/public/catalog/markets?{urllib.parse.urlencode(q)}"
        req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "nba-sgp-fv"})
        for attempt in range(6):
            try:
                with keepalive.urlopen(req, timeout=30) as r:
                    page = json.load(r)
                break
            except urllib.error.HTTPError as e:
                if e.code != 429 and e.code < 500 or attempt == 5:
                    raise
                # At least 2, 4, 8, 16, 20 s whatever Retry-After says: on 12-12 a redeploy's feeds and the first
                # NFL pass read the catalog in the same seconds, the five tries all came inside 9 s and the pass died.
                try:
                    ra = float(e.headers.get("Retry-After") or 0)
                except ValueError:
                    ra = 0.0
                time.sleep(min(20.0, max(ra, 2.0 * 2 ** attempt)))
            except OSError:
                if attempt == 5:
                    raise
                time.sleep(2 + 2 * attempt)
        if not isinstance(page, dict) or "items" not in page or not isinstance(page["items"] or [], list):
            raise Unread(f"Novig answered with no list of markets: {json.dumps(page)[:160]}")
        items = page["items"] or []
        for m in items:   # (qty in cents of payout -> contracts: depth.novig_qty)
            if m.get("marketType") in NO_LINE and m.get("strike") is None:
                m["strike"] = "0"
            for o in m.get("outcomes") or []:
                if isinstance(o.get("bid"), dict) and o["bid"].get("qty") is not None:
                    o["bid"]["qty"] = depth.novig_qty(o["bid"]["qty"])
        out += items
        after = page.get("next")
        if not after:
            break
    return _believe(query, out)


def fetch(league="NBA", stats=tuple(TYPES)):
    """Every open pregame market of these stat types, all pages."""
    return catalog({"league": league, "marketType": ",".join(ALL_TYPES[s] for s in stats),
                    "eventStatus": "OPEN_PREGAME"})


# The live feed (novig_live.py, Max 12-4: "Let's use websocket"): Novig's order books over its websocket, kept in
# two files beside the boards by one process for the whole server. catalog() answers from them when they are fresh
# and watch every market type asked for in the league asked for; a type not watched whole is read from the catalog,
# each market of it the feed does hold given the feed's book (live_split, live_over; 12-19). live_where(), live_some()
# and moved_since() are for a pass that wants a slip's legs as they are now. NOVIG_LIVE=0 turns the reading off (the catalog, as before).
LIVE_MAX_AGE_S = 10.0
_LIVE = {"stamp": None, "bids": None, "mstamp": None, "markets": None, "where": None}


def live_dir():
    d = os.environ.get("NOVIG_LIVE_DIR") or os.environ.get("NBA_DATA_DIR") or "/data/nba"
    if not os.path.isdir(d):
        import tempfile
        d = tempfile.gettempdir()
    return d


def _live_load():
    """(bids file, markets file) when the feed is live and fresh; else None. Each is read again only when it changed."""
    return _live_state()[0]


LIVE_SNAP = False

# A Novig pass (scan.scan, 12-22) reads each feed's file again at most every so many seconds, for all its workers. The
# feeds write theirs about every second, so each re-check of a +EV slip's legs used to parse all three anew, and workers
# at it together each parsed their own copy. 0: at each change, as every other reader does. The lock: one worker reads,
# the others wait for that copy. LIVE_READS: [files parsed, seconds spent on it], for the pass's log line.
LIVE_HOLD_S = 0.0
LIVE_LOCK = threading.RLock()
LIVE_READS = [0, 0.0]


def live_hold(s):
    """Keep a copy of the feed's file this many seconds (live_books.hold is the exchanges' feeds')."""
    global LIVE_HOLD_S
    LIVE_HOLD_S = max(0.0, float(s))


def live_read_at():
    """When the copy of the feed's file in hand was read (unix seconds), or now."""
    return _LIVE.get("read_t") or time.time()


def live_snap(on=True):
    """The feed's file read once and kept until this is called again (leg_refresh.once), or with on False read at
    each change again."""
    global LIVE_SNAP
    LIVE_SNAP = bool(on)
    _LIVE["stamp"] = None


def _live_state():
    """((bids file, markets file), None) when the feed is live and fresh; else (None, why not)."""
    with LIVE_LOCK:
        return _live_state_now()


def _where(m):
    """{outcome id: (its market, its place)} of the markets file m, made once a file."""
    with LIVE_LOCK:
        if _LIVE["where"] is None or _LIVE.get("where_of") is not m:
            _LIVE["where"] = {o["outcomeId"]: (it, i) for its in (m.get("leagues") or {}).values() for it in its
                              for i, o in enumerate(it.get("outcomes") or [])}
            _LIVE["where_of"] = m
        return _LIVE["where"]


def _live_state_now():
    if os.environ.get("NOVIG_LIVE") == "0":
        return None, "NOVIG_LIVE=0"
    d = live_dir()
    bp = os.path.join(d, "novig_live.json")
    try:
        # (LIVE_SNAP: the leg refresh's run reads the file once, as live_books.SNAP; live_snap() starts the next)
        st = None if LIVE_SNAP and _LIVE["stamp"] is not None and _LIVE["bids"] else os.stat(bp)
        if LIVE_HOLD_S and _LIVE["stamp"] is not None and _LIVE["bids"] and 0 <= time.time() - (_LIVE.get("read_t") or 0) < LIVE_HOLD_S:
            st = None
        if st is not None and _LIVE["stamp"] != (st.st_mtime_ns, st.st_size):
            t = time.time()
            with open(bp) as f:
                _LIVE["bids"] = json.load(f)
            LIVE_READS[0] += 1
            LIVE_READS[1] += time.time() - t
            _LIVE["stamp"], _LIVE["read_t"] = (st.st_mtime_ns, st.st_size), time.time()
        b = _LIVE["bids"]
        if not b or b.get("state") != "live" or not b.get("markets"):
            return None, f"feed {(b or {}).get('state') or 'not live'}"
        # (a file kept for a run is as old as it was when read: live_books._live, 12-20)
        age = (_LIVE.get("read_t") if LIVE_SNAP and _LIVE.get("read_t") else time.time()) - float(b.get("at") or 0) / 1000
        if age > _num("NOVIG_LIVE_MAX_AGE_S", LIVE_MAX_AGE_S):
            return None, f"feed stale, {age:,.0f} s old"
        if _LIVE["mstamp"] != b["markets"]:   # (the markets file it names: one a generation, never rewritten)
            with open(os.path.join(d, os.path.basename(b["markets"]))) as f:
                _LIVE["markets"] = json.load(f)
            _LIVE["mstamp"], _LIVE["where"] = b["markets"], None
        return (b, _LIVE["markets"]), None
    except (OSError, ValueError):
        return None, "feed off"


def _live_item(m, got):
    """A catalog item with the feed's bids on its outcomes (an outcome with no bid left has none)."""
    it = dict(m)
    outs = []
    for o in m.get("outcomes") or []:
        o = dict(o)
        v = got[1].get(o.get("outcomeId"))
        if v:
            o["bid"] = {"price": v[0], "qty": v[1]}
        else:
            o.pop("bid", None)
        lv = got[2].get(o.get("outcomeId")) if len(got) > 2 and isinstance(got[2], dict) else None
        if lv:   # (the feed's book channel: the outcome's bids walked to LEG_DEPTH_USD, best first; quote prices off them)
            o["levels"] = lv
        else:
            o.pop("levels", None)
        us = got[3].get(o.get("outcomeId")) if len(got) > 3 and isinstance(got[3], dict) else None
        if us is not None:   # (the outcome's whole-book dollars: for the play rating, novig_live.usd_of)
            o["usd"] = us
        else:
            o.pop("usd", None)
        outs.append(o)
    it["outcomes"] = outs
    return it


def live_catalog(query):
    """catalog(query) from the feed, or None when the feed can't answer all of it: only open pregame markets, by
    league, of market types it watches every market of."""
    q = {k: v for k, v in query.items() if k != "limit"}
    if set(q) - {"league", "eventStatus", "marketType"} or q.get("eventStatus") != "OPEN_PREGAME" or not q.get("marketType"):
        return None
    lv = _live_load()
    if not lv:
        return None
    b, m = lv
    lg, types = str(q.get("league") or ""), {t for t in str(q["marketType"]).split(",") if t}
    if not types or not types <= set((b.get("cover") or {}).get(lg) or ()):
        return None
    now, live, out = time.time() * 1000, b.get("m") or {}, []
    for it in (m.get("leagues") or {}).get(lg) or []:
        if it.get("marketType") not in types or (it.get("startsTs") and it["startsTs"] <= now):
            continue
        got = live.get(it["marketId"])
        if got is None:   # (listed, but gone since: closed or started; every one still open is there, as covered)
            continue
        out.append(_live_item(it, got))
    return out


def live_split(query):
    """catalog(query) with the market types the feed watches off the feed and only the rest off the catalog, or None
    where the feed answers none of them. Why (Max, 12-19, "Passing attempts FV looks weird"): a read of a league's props
    asks every stat its legs are on at once, and one type the feed doesn't watch (past its 8,192 cap) sent the whole
    read to the catalog, which gives each side's top alone. Every NFL prop on Novig was then priced off the top, not
    walked to $1,000: Shedeur Sanders 33+ attempts read Novig 43.5 / 48 with $60 behind the top, its $290 at 58 and
    $620 at 62 not counted, and Novig weighed at 13%."""
    q = {k: v for k, v in query.items() if k != "limit"}
    if set(q) - {"league", "eventStatus", "marketType"} or q.get("eventStatus") != "OPEN_PREGAME" or not q.get("marketType"):
        return None
    lv = _live_load()
    if not lv:
        return None
    types = [t for t in str(q["marketType"]).split(",") if t]
    have = set((lv[0].get("cover") or {}).get(str(q.get("league") or "")) or ())
    on, off = [t for t in types if t in have], [t for t in types if t not in have]
    if not on or not off:
        return None
    got = live_catalog(dict(q, marketType=",".join(on)))
    if got is None:
        return None
    return got + live_over(http_catalog(dict(query, marketType=",".join(off))))


def live_over(items):
    """Catalog items, each market the feed holds live now given the feed's bids and levels in place of the catalog's
    top (the item itself, its outcomes and start, stay the catalog's). The rest as they came. Why (12-19 audit): the
    feed watches the markets the boards' legs are on one by one where their type is past its cap
    (novig_live.Feed.plan), and a read of a type went to the feed or to the catalog whole, so those legs were still
    priced off the top on a pass, a Rescan and the refresh."""
    lv = _live_load()
    live = (lv[0].get("m") or {}) if lv else {}
    if not live:
        return items
    return [_live_item(m, live[m["marketId"]]) if m.get("marketId") in live else m for m in items]


def live_where(outcome_ids):
    """{outcome id: (its market as now, the outcome's place in it)} for these outcomes, from the feed, when the feed
    is up and watches every one of them, in a whole group or one by one; else None (the caller reads the catalog)."""
    lv = _live_load()
    if not lv:
        return None
    b, m = lv
    idx, live, now, out = _where(m), b.get("m") or {}, time.time() * 1000, {}
    whole = set((b.get("cover") or {}).get("NBA") or ())   # (the curve needs a game's every rung: a group watched whole)
    for oid in outcome_ids:
        if oid not in idx:
            return None
        it, i = idx[oid]
        got = live.get(it["marketId"])
        if got is None or (it.get("startsTs") and it["startsTs"] <= now):
            return None
        out[oid] = ((_live_curve(m, it, live) if it.get("marketType") in whole else None) or _live_item(it, got), i)
    return out


def live_some(outcome_ids):
    """{outcome id: (its market as now, the outcome's place in it)} for those of these outcomes the feed holds now, a
    leg at a time ({} with no feed). live_where is all or nothing: one leg of a slip off the feed sent every leg of it
    to the catalog's top (12-19 audit). A caller reads the catalog only for the ids not in the answer."""
    out = {}
    for oid in outcome_ids:
        try:
            got = live_where([oid])
        except Exception:  # noqa: BLE001  the feed not read: the catalog
            got = None
        if got and oid in got:
            out[oid] = got[oid]
    return out


def _live_curve(m, it, live):
    """An NBA game total's or team total's market off the feed with its game's main line (curve_mark: read off its
    siblings on the feed), or None for any other market."""
    if not CURVE_ON or ("NBA", it.get("marketType")) not in CURVE_SD:
        return None
    if _LIVE.get("groups_of") is not m:
        groups = {}
        for x in (m.get("leagues") or {}).get("NBA") or []:
            if ("NBA", x.get("marketType")) in CURVE_SD:
                groups.setdefault((x.get("eventId"), x.get("marketType")), []).append(x)
        _LIVE["groups"], _LIVE["groups_of"] = groups, m
    sibs = [_live_item(x, live[x["marketId"]]) for x in _LIVE["groups"].get((it.get("eventId"), it.get("marketType")), [])
            if live.get(x["marketId"]) is not None]
    curve_mark(sibs)
    return next((x for x in sibs if x.get("marketId") == it.get("marketId")), None)


def moved_since(outcome_ids, t_ms):
    """True when a leg's market has changed on the feed since t_ms (unix ms), False when none has, None when the
    feed can't say (not up, or a leg it doesn't watch)."""
    lv = _live_load()
    if not lv:
        return None
    b, m = lv
    idx, live = _where(m), b.get("m") or {}
    up = float(b.get("up") or 0)
    if up > t_ms:   # (the feed came up after: what changed before that is not known)
        return None
    for oid in outcome_ids:
        if oid not in idx or idx[oid][0]["marketId"] not in live:
            return None
        if live[idx[oid][0]["marketId"]][0] > t_ms:
            return True
    return False


def quote(m):
    """One market as a row: line, Over bid/ask/mid, spread, volume."""
    side = {o["name"].split()[0].lower(): o for o in m["outcomes"]}
    bo = side.get("over", {}).get("bid")
    bu = side.get("under", {}).get("bid")
    row = {"stat": STAT[m["marketType"]], "line": float(m["strike"]), "volume": m["volume"],
           "starts": m["startsTs"], "market": m["marketId"],
           "ids": {k: o["outcomeId"] for k, o in side.items()},
           "bid": float(bo["price"]) if bo else None,
           "ask": 1 - float(bu["price"]) if bu else None}
    try:   # what is bid on the thinner side, for scan.two_books to weigh this book by
        row["qty"] = min(float(bo["qty"]), float(bu["qty"]))
    except (KeyError, TypeError, ValueError):
        row["qty"] = None
    quotelog.note("novig", player_name(m), row["stat"], row["line"], row["bid"], row["ask"],
                  bo.get("qty") if bo else None, bu.get("qty") if bu else None, m.get("volume"), m.get("openInterest"), m["marketId"])
    deep(row, side.get("over", {}).get("levels"), side.get("under", {}).get("levels"))
    row["walked"] = "top_bid" in row   # False: the top of the book alone (the catalog's, or a side with no levels)
    row["usd"] = depth.book_usd(side.get("over", {}).get("usd"), side.get("under", {}).get("usd"))   # (the play rating's)
    if row["bid"] is not None and row["ask"] is not None:
        row["mid"] = (row["bid"] + row["ask"]) / 2
        # the width the 5c rule reads: the top of the book's (depth.width), the fair off the walked prices
        # (a crossed top is over 1: no width rule takes it, depth.no_cross, 12-28)
        row["spread"] = depth.no_cross(row.get("top_ask", row["ask"]) - row.get("top_bid", row["bid"]))
        # The two asks are a two-way price with the spread as its vig:
        # each side's fair is its worst-case devig (sgp.devig_worst).
        row["fo"], row["fu"] = sgp.devig_worst(row["ask"], 1 - row["bid"])
    else:
        row["mid"] = row["spread"] = row["fo"] = row["fu"] = None
    return row


def deep(row, over, under):
    """A row's bid, ask and qty off each side's levels walked to LEG_DEPTH_USD ($1,000), where the live feed's book
    channel gave them (Max, 12-10, on Vulture's way: "look at multiple price levels until at least $1,000 in
    liquidity has been accumulated, and do a weighted average price of those levels"; depth.py). The top of the book
    stays as "top_bid" / "top_ask", and the row's "spread" is its width: which books count (the 5c rule) is read
    where the market is quoted, the fair value (fo, fu) and the book's weight (qty) off the walk. The catalog (no feed) gives the best bid alone: that row stays the top."""
    if not over or not under:
        return row
    import depth
    y, n = depth.walk(over), depth.walk(under)
    if not y or not n:
        return row
    row["top_bid"], row["top_ask"] = row["bid"], row["ask"]
    row["bid"] = depth.with_alt(depth.Px(round(y[0], 4), row["top_bid"]), depth.alt_later(over))   # (the depth study's, worked out only for a leg it keeps)
    row["ask"] = depth.with_alt(depth.Px(round(1 - n[0], 4), row["top_ask"]), depth.alt_inv(depth.alt_later(under)))
    row["qty"] = round(min(y[1], n[1]), 2)
    return row


# Novig's taker fee on a parlay, as a share of the stake at quote `price`.
# "new": 0.038 x -log2(price), docs.novig.com/fees ("RFQ trades"), which the
# app charges (see slip_multiplier). "old": 0.10 x (1 - price), kept for
# reading slips from before the switch.
FEE_RULES = {"old": lambda p: 0.10 * (1 - p), "new": lambda p: 0.038 * -math.log2(p)}
FEE_RULE = "new"


def slip_multiplier(price):
    """What Novig's order slip pays for a parlay quoted at `price`: the quote
    after the parlay taker fee, 1 / (price x (1 + fee share)).
    The fee page dates the new fee 11-19, but the app was still on the old one
    that morning (Hutchinson 70+ receiving yards + 4+ receptions, 9:48 AM CT:
    $100 paid $691.89, the old fee at a 0.133 quote to the cent). By 11-22 the
    app had moved: Lawrence U30.5 attempts + U19.5 completions was quoted
    0.330 four minutes before Max's slip and again just after it, and the slip
    showed 2.86x, the new fee (2.857x) and not the old (2.840x); Herbert U18.5
    completions + U200.5 passing yards showed 2.91x beside a 0.324 quote 47
    seconds old (new 2.907x, old 2.891x). $100 on the Lawrence slip paid
    $285.67: the new fee at 0.330 to the cent (285.6675), where the old fee at
    0.328, the nearest it comes, is $285.68. The
    new fee pays more than the old on slips shorter than about +270 and less
    on longer ones (at 0.10: 8.88x against 9.17x)."""
    return 1 / (price * (1 + FEE_RULES[FEE_RULE](price)))


STRAIGHT_FEE = 0.03   # pregame taker coefficient from 12-1-2026 (0.06 live); makers pay nothing


def straight_multiplier(price, coef=STRAIGHT_FEE):
    """What Novig's order slip pays on a single taken at `price` (the ask):
    1 / (price x (1 + coef x (1 - price))). The fee, coef x P x (1 - P) a
    contract, comes out of the order amount, so the stake buys fewer
    contracts. Max's slip of 12-1, the first day of the pregame fee: Maxey 3+
    threes at 43.5%, $25 paid $56.51 with a $0.42 fee (56.513 and 0.4167
    here; $57.47 with no fee). About 1.5% of the stake at even money, 2.3% at
    20%, 0.6% at 80%. The taker rebate (5% to 15% of straight fees, 10% to
    20% of parlay fees, from $100,000 of price x (1 - price) x contracts in
    30 days) is paid a month later and is not counted here."""
    return 1 / (price * (1 + coef * (1 - price)))


EXPIRES = {}  # "id,id,..." -> when the last quote for those legs expires (ms, this clock)

# Novig's documented limit on the keyless quote, per IP (docs.novig.com/affiliates/parlay-pricing): a burst of 10,
# then 1 a second. Every script on this server asks from the one IP (the Novig boards, the Kalshi and Polymarket
# passes' Novig price, ProphetX, Fetch all 4 books, each part of a split pass), so they share one bucket (Max, 12-4:
# "raise our Novig burst to what they say"): a file beside the boards, under a lock, holding the tokens left and
# when. 10 to start, 1 back a second; a quote takes one, or waits its turn. A 429 empties it for everyone (for
# Retry-After). It was one pace a script (5 to start, then 1 every 1.1 s), so two at once went over and drew 429s.
# NOVIG_QUOTE_BURST / NOVIG_QUOTE_RATE (quotes a second) change it without a deploy of the code, should Novig grant more.
def _num(name, dflt):
    try:
        v = float(os.environ.get(name) or dflt)
        return v if v > 0 else dflt
    except ValueError:
        return dflt


NV_BURST, NV_RATE = _num("NOVIG_QUOTE_BURST", 10), _num("NOVIG_QUOTE_RATE", 1.0)
_GATE = {"lock": None, "mem": {"t": NV_BURST, "at": 0.0}}


def _gate_path():
    d = os.environ.get("NBA_DATA_DIR") or "/data/nba"
    if not os.path.isdir(d):
        import tempfile
        d = tempfile.gettempdir()
    return os.path.join(d, "novig_quote_bucket.json")


def gate(hit=0.0):
    """Wait for a turn at Novig's keyless quote (one bucket for every script on the server). hit: a 429 came back,
    with this Retry-After (seconds): no one asks again before it.
    A pass (it alone is given NV_HOLD_FILE: server.js, hold.py) lets everyone else go first: it takes a quote only when
    one is there, and holds no place in line while it waits. A rescan, a Bet or a Fetch PM takes the next one, so it
    waits about a second at most. Until 12-29 a pass's 8 workers each held a place, and a rescan stood behind them all:
    9 s a slip while a pass ran, 3.3 s with none (Max: "Rescan really slow"). The limit itself is as it was."""
    import threading
    import hold   # a pass makes way for a Fetch PM (hold.py): before the lock, never inside it
    if _GATE["lock"] is None:
        _GATE["lock"] = threading.Lock()
    last = bool(os.environ.get("NV_HOLD_FILE")) and not hit
    while True:
        hold.wait()
        wait, mine = _turn(hit, last)
        if wait:
            time.sleep(wait)
        if mine:
            return


def _turn(hit, last):
    """One look at the bucket: (seconds to wait, True where the quote is ours after that wait). last: a pass's ask,
    which takes a quote only if one is there now; else it looks again after the wait."""
    with _GATE["lock"]:   # (the threads of this process; the file's lock is for the other processes)
        f = None
        try:
            import fcntl
            f = open(_gate_path(), "a+")
            fcntl.flock(f.fileno(), fcntl.LOCK_EX)
            f.seek(0)
            try:
                st = json.loads(f.read() or "{}")
            except ValueError:
                st = {}
        except (OSError, ImportError):   # no file to share (Windows, a read-only disk): this process alone
            if f:
                f.close()
            f, st = None, _GATE["mem"]
        now = time.time()
        t, at = float(st.get("t", NV_BURST)), min(float(st.get("at", 0.0)), now)
        t = min(float(NV_BURST), t + (now - at) * NV_RATE)
        need, mine = min(1.0, float(NV_BURST)), True
        if hit:
            t = min(t, 0.0) - hit * NV_RATE + 1.0   # (the next ask goes when Retry-After is up)
            wait = 0.0   # (the retry asks for its own turn)
        elif last and t < need:
            wait, mine = max(0.01, (need - t) / NV_RATE), False   # (nothing taken: whoever asks meanwhile goes first)
        else:
            t -= 1.0
            wait = max(0.0, -t / NV_RATE)
        st = {"t": t, "at": now}
        if f:
            f.seek(0)
            f.truncate()
            f.write(json.dumps(st))
            f.flush()
            f.close()   # (unlocks)
        else:
            _GATE["mem"] = st
    return wait, mine


# Novig's prices reused until they expire (Novig's Dev Relations, 12-10, turning down a higher limit: "A repeat request
# for the same legs counts against the limit, even when we answer it from our cache. Each reply carries expiresAt, so
# reuse a price until it expires instead of asking again"). One file for every script on the server, beside the bucket:
# a Novig pass, a Kalshi, Polymarket or ProphetX pass's Novig price, Fetch, the Bet and the Discord price all read it.
# The legs in any order are one parlay. A price is used until CACHE_MARGIN_S before its expiry (about 30 s after it was
# given), never after. NOVIG_QUOTE_CACHE=0 turns it off. CACHE_STATS: this process's asks answered here and asked.
CACHE_ON = os.environ.get("NOVIG_QUOTE_CACHE", "1") != "0"
CACHE_MARGIN_S = 1.0
CACHE_STATS = {"reused": 0, "asked": 0}


def _cache_path():
    return os.path.join(os.path.dirname(_gate_path()), "novig_quote_cache.json")


def _cache(key, put=None):
    """The price kept for these legs, or None; with put=(price, expires_ms), keep it (and drop the expired)."""
    if not CACHE_ON:
        return None
    try:
        import fcntl
        with open(_cache_path(), "a+") as f:
            fcntl.flock(f.fileno(), fcntl.LOCK_EX)
            f.seek(0)
            try:
                st = json.loads(f.read() or "{}")
            except ValueError:
                st = {}
            now = time.time() * 1000
            if put is None:
                hit = st.get(key)
                return hit if hit and hit[1] - CACHE_MARGIN_S * 1000 > now else None
            st = {k: v for k, v in st.items() if v[1] > now}
            st[key] = [put[0], put[1]]
            f.seek(0)
            f.truncate()
            f.write(json.dumps(st))
    except (OSError, ImportError, TypeError, ValueError, IndexError):   # no file to share: every quote asked, as before
        return None
    return None


def parlay(outcome_ids):
    """Novig's quote for a parlay of these outcomes, as (probability, None), or
    (None, why). POST /rfq/v2/quote/unauthenticated: the documented keyless
    quote (docs.novig.com/affiliates/parlay-pricing). It is the price before
    the parlay fee: slip_multiplier() turns it into what the slip pays.
    10-request burst per IP, then 1 a second: paced here, by gate(), for every caller."""
    req = urllib.request.Request(
        f"{HOST}/rfq/v2/quote/unauthenticated", data=json.dumps({"outcomeIds": outcome_ids}).encode(),
        headers={"Content-Type": "application/json", "Accept": "application/json", "User-Agent": "nba-sgp-fv"})
    key = ",".join(sorted(outcome_ids))
    hit = _cache(key)
    if hit:   # a price Novig gave in the last half minute for these legs, still good: not asked again
        CACHE_STATS["reused"] += 1
        EXPIRES[",".join(outcome_ids)] = hit[1]
        return float(hit[0]), None
    for _ in range(3):
        gate()
        try:
            with keepalive.urlopen(req, timeout=60) as r:
                q = json.load(r)
                CACHE_STATS["asked"] += 1
                # When this price expires, on this machine's clock (ms): the
                # time left is expiresAt - serverNow, as the docs say to
                # measure it. Kept beside the price for the alerts (scan.finish).
                if q.get("expiresAt") and q.get("serverNow"):
                    EXPIRES[",".join(outcome_ids)] = exp = time.time() * 1000 + (q["expiresAt"] - q["serverNow"])
                    _cache(key, (float(q["price"]), exp))
                return float(q["price"]), None
        except urllib.error.HTTPError as e:
            if e.code == 429:
                gate(hit=min(10.0, float(e.headers.get("Retry-After") or 2)))   # capped: a long one held every quote queued behind it
                continue
            body = e.read().decode(errors="replace")[:200]
            return None, "no price for these legs right now" if e.code == 404 else f"{e.code} {body}"
        except OSError:   # dropped connection, timeout, DNS: one quote lost, not the whole scan
            time.sleep(2)
    return None, "rate limited or unreachable"


def player_name(m):
    """'Isaiah Stewart 1.5 REBOUNDS' -> 'Isaiah Stewart'."""
    return m["description"].rsplit(" ", 2)[0]


def one_event(markets, name):
    """The markets ladder() reads for a player Novig lists as `name`: those of
    ONE game, the soonest to start, or [] when the name can't be told to be
    one man. A display name alone is not a player. A team on a back-to-back
    has his props open for both games, and tonight's points beside tomorrow's
    rebounds are not one game's slip: only the sooner game is kept (two games
    starting at the same moment: neither). Two players can share a name in a
    league (the NHL data has two Elias Petterssons, both Vancouver): inside
    the game kept, a name that sits on more than one of Novig's subject ids
    (outcomes[0].subjectId, the id the game-line code matches teams by) is
    two men and is not priced. A market with no subject id says nothing
    either way, so a catalog without them is filtered by game only."""
    mine = [m for m in markets if player_name(m) == name]
    if ONLY_EVENTS:   # the games picked on the page: his props in one of those, not in a sooner game left unpicked
        mine = [m for m in mine if m["eventId"] in ONLY_EVENTS]
    starts = {}
    for m in mine:
        starts[m["eventId"]] = min(starts.get(m["eventId"], m["startsTs"]), m["startsTs"])
    if len(starts) > 1:
        first = min(starts.values())
        soonest = [e for e, t in starts.items() if t == first]
        if len(soonest) != 1:
            return _two_men(name, "two games at the same start")
        mine = [m for m in mine if m["eventId"] == soonest[0]]
    subjects = {(m["outcomes"] or [{}])[0].get("subjectId") for m in mine} - {None}
    if len(subjects) > 1:
        return _two_men(name, "two players of that name in one game")
    return mine


SAID = set()   # names one_event has already written a line about
# The games a pass was told to price (scan.py --events sets it), or None for every game. Without it a team on a
# back-to-back picked for its second game had every player read from the first, and so no slip at all.
ONLY_EVENTS = None


def _two_men(name, why):
    """[] for one_event, and one line a run on stderr saying whose props were left out."""
    if name not in SAID:
        SAID.add(name)
        print(f"left out, {why}: {name}", file=sys.stderr)
    return []


def event_of(markets, name):
    """Novig's event id for the game ladder() reads this name's props from
    (one_event), or None. The first market under the name is not it when his
    team has two games open."""
    mine = one_event(markets, name)
    return mine[0]["eventId"] if mine else None


def ladder(markets, player):
    """(Novig's name, {stat: rows sorted by line}) for the player, or (None, {}).
    One game's props only, and none for a name two players share (one_event)."""
    want = norm(player)
    names = {player_name(m) for m in markets}
    hits = [n for n in names if norm(n) == want] or [n for n in names if want in norm(n)]
    if len(hits) != 1:
        return None, {}
    mine = one_event(markets, hits[0])
    if not mine:
        return None, {}
    rows = {}
    for m in mine:
        if m["marketType"] in STAT:
            rows.setdefault(STAT[m["marketType"]], []).append(quote(m))
    for v in rows.values():
        v.sort(key=lambda r: r["line"])
    name_rows(hits[0], rows)
    return hits[0], rows


def name_rows(name, rows):
    """Each row is given "who", the name of its line (player, stat, line): scan.two_books finds the other
    exchanges' books on the line by it."""
    for stat, v in rows.items():
        for r in v:
            r["who"] = (name, stat, r["line"])


def tight(row, max_spread=MAX_SPREAD):
    return row["spread"] is not None and row["spread"] <= max_spread + 1e-9


def pick(rows, line, max_spread=MAX_SPREAD):
    """The row to price a leg at `line` from: that line if it's tight, else the
    nearest tight line (ties to the busier one). None when nothing is tight."""
    ok = [r for r in rows if tight(r, max_spread)]
    if not ok:
        return None
    return min(ok, key=lambda r: (abs(r["line"] - line), -r["volume"]))


def american(p):
    return round(-100 * p / (1 - p)) if p >= 0.5 else round(100 * (1 - p) / p)


def show(name, rows, stat=None, line=None):
    print(f"Novig · {name} · {time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime())}")
    for s in ([stat] if stat else [k for k in (*TYPES, *STOCK_TYPES, "dd") if k in rows]):
        rs = rows.get(s, [])
        if line is not None:
            rs = sorted(rs, key=lambda r: abs(r["line"] - line))
        for r in rs:
            if r["mid"] is None:
                print(f"  {s} {r['line']:>5g}  one-sided (bid {r['bid']}, ask {r['ask']})")
                continue
            flag = "" if tight(r) else "  wide"
            print(f"  {s} {r['line']:>5g}  bid {r['bid']:.3f} ask {r['ask']:.3f}  mid {r['mid']:.1%}"
                  f"  fair O {american(r['fo']):+d} / U {american(r['fu']):+d}"
                  f"  spread {r['spread'] * 100:.1f}c  vol {r['volume']:,}{flag}")


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    stat = sys.argv[2].lower() if len(sys.argv) > 2 else None
    if stat == "3pm" or stat == "threes":
        stat = "tpm"
    stat = {"steals": "stl", "blocks": "blk", "stocks": "stk"}.get(stat, stat)
    if stat and stat not in TYPES and stat not in STOCK_TYPES and stat != "dd":
        raise SystemExit(f"stat {stat!r}: use pts, reb, ast, tpm, stl, blk, stk or dd")
    line = float(sys.argv[3]) if len(sys.argv) > 3 else None
    name, rows = ladder(fetch(stats=(*TYPES, *STOCK_TYPES, "dd")), sys.argv[1])
    if not name:
        raise SystemExit(f"{sys.argv[1]!r}: not on Novig's open pregame NBA props (or ambiguous)")
    show(name, rows, stat, line)


if __name__ == "__main__":
    main()
