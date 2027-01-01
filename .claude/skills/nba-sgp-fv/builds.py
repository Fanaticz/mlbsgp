"""The slip builders every book runs (12-8): the *_candidates for each board, pick_leg and shift_leg, nfl_legs,
dd_tens, nba_unders, their helpers, and the constants they read. They were written for Kalshi in scan_kalshi.py;
Polymarket (scan_polymarket.py) and ProphetX (scan_prophetx.py) run them on their own markets. Moved here from
scan_kalshi.py as they were, body and all, so the shared part of the engine is in a file named after no book. The
constants keep Kalshi's series codes (SERIES, NFL_SERIES, ...): the builders key every book's props by them.

Since 12-8 Novig's board (scan.py) runs the builders below that are one a kind for every book (nfl_pairs, nfl_stacks,
nfl_versus, nfl_prop_lines, nfl_three, nhl_game_pairs, nhl_skater_lines, nba_star_lines, nba_top_two, nba_game_shapes,
stock_pairs, stock_trios): each is handed the book's legs and its slip, and reads a difference between the books off
rules.py by the book's name (tri_forced, line_each_kind, line_zero_r, game_per_leg, per).

What differs by book is read off BOOK (book.Book; book.HOOKS lists each hook and the builders that ask for it).
scan_kalshi puts its BOOK here, and puts it again on each scan_kalshi.use(b). Nothing here calls a book's API.

scan_kalshi imports every name back (__all__), so scan_kalshi.<name> (K.<name>, kal.<name>) still works everywhere.
Those are the same objects, read there. A check's stand-in for one of these names (NFL_Q1_DATA, nfl_legs, pick_leg ...)
goes here, where the builders read it (builds.<name>); one set on scan_kalshi alone is not seen here (since 12-8)."""
import argparse
import difflib
import itertools
import json
import math
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
for _p in (HERE, os.path.join(HERE, "..", "nba-ast-pts-sgp")):   # sgp's folder, as scan_kalshi puts it (once only)
    if _p not in sys.path:
        sys.path.insert(0, _p)
import nba_builds  # noqa: E402  the NBA builds list
import nhl_tonight  # noqa: E402  tonight's NHL lines (Daily Faceoff)
import novig  # noqa: E402
import price  # noqa: E402
import rules  # noqa: E402  the slip rules every book shares (rules.py)
import scan  # noqa: E402
import sgp  # noqa: E402
from book_util import NEST_PARTS, implied_r, nest_devs, nest_own, nest_r, no_p  # noqa: E402
from book_util import TRI_FIX, nfl_vol, nhl_role  # noqa: E402,F401  one copy, scan.py's too (book_util.py)
from book_util import line_fair, line_no  # noqa: E402  a game line's fair value: the one rule (book_util.py)
import book_util  # noqa: E402  ftd_spread
import depth  # noqa: E402  Px: a walked price with the top of its book; flip
from book_util import top  # noqa: E402  a count rule's first n, or all at 0 (rules.py's per and the like: 0 since 12-8)

BOOK = None   # the book the builders run on (book.Book): scan_kalshi's BOOK, put here by scan_kalshi (and its use())

__all__ = [
    "SERIES", "NFL_SERIES", "INT_MIN_R", "STOCK_SERIES", "PAIRS", "TRI_STATS", "TRI_FIX", "SEEN", "pick_leg",
    "shift_leg", "WORD", "NFL_LINE_SERIES", "NFL_LINE_NOVIG", "nfl_legs", "nfl_order", "nfl_row", "nfl_vol",
    "nfl_candidates", "nfl_games", "nfl_line_leg", "nflline_candidates", "NFL_Q1_PERIODS", "NFL_Q1_THREE",
    "NFL_Q1_COVER", "NFL_Q1_TOTAL", "NFL_Q1_POINTS", "NFL_Q1_DATA", "NFL_Q1_CODE", "NFL_Q1_MIN_R", "NFL_Q1_MAX_R",
    "NFL_Q1_PROPS", "NFL_Q1_PROP_R", "nflq1_floor", "NFL_Q1_PER_GAME", "NFL_Q1_BAND", "q1_code", "q1_teams",
    "q1_norm", "q1_price", "q1_options", "nflq1_candidates", "nbagame_candidates", "nfl_forced", "nfltri_candidates",
    "NEST_SERIES", "DD_SERIES", "DD_WITH", "NEST_PAIRS", "NEST_ERR", "NEST_WORD", "dd_tens", "dd_setup", "SAME_TOL",
    "same_bet", "dd_elsewhere", "dd_ref", "pts_main", "ten_plus", "nba_under_leg", "nba_unders", "feed_rows", "split_rows", "astpts_rows",
    "candidates", "DD_OTHER_MIN", "SAME_GAME_S", "stock_candidates", "_team",
    "CFB_MATCH", "CFB_CLEAR", "cfb_same", "cfb_candidates", "NHL_SERIES", "NHL_WORD", "NHL_KINDS",
    "nhl_together", "nhl_mate_pair", "nhl_mate_slip", "nhl_candidates", "NHL_READ", "NHL_LINE_SERIES", "NHL_FEED_SERIES", "NHL_LINE_NOVIG", "nhl_games", "nhl_line_legs",
    "nhlline_candidates", "NHL_OWN_KINDS", "NHL_OWN_GOAL", "NHL_OWN_TIGHT", "nhl_own_candidates", "LINE_SERIES", "LINE_NOVIG", "LINE_STATS", "NEAR_EVEN", "nbaline_candidates", "novig_game",
    # the builders Novig's board runs too (12-8: one builder a kind)
    "nfl_pairs", "nfl_longs", "nfl_stacks", "nfl_versus", "nfl_prop_lines", "nfl_three", "nhl_game_pairs", "nhl_skater_lines",
    "nba_star_lines", "nba_top_two", "NBA_GAME_SHAPES", "NBA_SHAPE_DROP", "NHL_LINE_DROP", "NFL_STACKLINE_OFF", "nba_shape_legs", "nba_shapes", "nba_game_shapes", "STOCK_WITH",
    "STOCK_TRI_FIX", "stock_trios", "stock_trio_row", "stock_pairs",
]


SERIES = {"KXNBAPTS": "pts", "KXNBAREB": "reb", "KXNBAAST": "ast", "KXNBA3PT": "tpm"}
NFL_SERIES = {"KXNFLREC": "rec", "KXNFLRECYDS": "yds", "KXNFLTD": "td", "KXNFLPASSATT": "att", "KXNFLPASSCOMP": "cmp",
              "KXNFLPASSYDS": "pyds", "KXNFLPASSTDS": "ptd", "KXNFLRSHATT": "car", "KXNFLRSHYDS": "ryds", "KXNFLRRYDS": "rry",
              "KXNFLPASSINT": "int",   # a QB's interceptions (Max, 12-7)
              "KXNFLLONGREC": "long"}   # his longest reception (Max, 12-29): nfl_longs' slips alone read it (nfl_legs long=True)
INT_MIN_R = rules.get(None, "nfl", "int_r")   # 0.15: a QB's interceptions with his other props: the smallest |r| asked (nfl_candidates)
# Steals, blocks and steals + blocks ("stk"): the Steals + Blocks board (--league nbastk; Max, 12-1).
STOCK_SERIES = {"KXNBASTL": "stl", "KXNBABLK": "blk", "KXNBASTOCK": "stk"}
PAIRS = (("pts", "reb"), ("pts", "ast"), ("reb", "ast"), ("reb", "tpm"), ("ast", "tpm"))
TRI_STATS = ("pts", "reb", "ast", "tpm")   # the three-leg board: any three of these (rules.py tri_need_pts 0 since 12-8)
# TRI_FIX (0.96, three legs' cut, the same on every board): book_util.py, imported above.


SEEN = {}             # what the NBA props boards read, for the reason an empty pass gives


def nv_fetch(*args):
    """novig.fetch for a pass on another book: [] where Novig can't be read, so the pass goes on with the legs off
    Kalshi's and Polymarket's books (12-14; until then only the NHL teammates build did, and a Novig outage took out
    the NBA, NFL and game-line passes on the other three books)."""
    try:
        return novig.fetch(*args)
    except (SystemExit, Exception) as e:  # noqa: BLE001
        print(f"Novig's {args[0] if args else 'NBA'} book was not read ({type(e).__name__}: {e}): legs off the other exchanges' books alone", file=sys.stderr)
        return []


def nv_catalog(q):
    """novig.catalog the same way, for game lines: Novig's as last read, under 20 minutes old, where they can't be read now
    (novig.lines_or_held, 12-28), else []."""
    return novig.lines_or_held(q)


def pick_leg(stat, kal, nv_rows, a, p=None, skip=(), down=False):
    """The leg for this stat. Each Kalshi milestone is priced off the exchanges'
    books on that same line by the one rule (scan.two_books: book_util.depth_fair):
    Novig's (inside --max-spread), Kalshi's own Yes bid / ask and Polymarket's (each
    inside --kalshi-spread), each tight one weighed by its size over its width. The milestone taken is the one
    just under or just over Novig's main line (the nearer, if both have a
    book), or nearest even money where Novig lists nothing. None when no milestone has a book to price it from.
    skip: lines not to take, for the player's second leg on the stat (the
    milestone on the other side of his main line).
    down: where neither line beside the main line is priced, the nearest lower line that is (ProphetX's NBA board,
    in place of shift_leg; Max, 12-8, said yes to ProphetX stepping to the next line down as Kalshi does). Kalshi's own
    milestones are the same step: with no milestone on the main line, the one just under it is taken."""
    nv = {r["line"]: r for r in nv_rows}   # wide ones too: two_books holds a thin Kalshi book inside them
    priced, unders = [], {}
    for k in kal:
        # The exchange whose book k is: the milestone's own "book" (kalshi_props, poly_props, ProphetX's NFL and NHL
        # props), else this pass's (BOOK.book_of_ev: "polymarket" on scan_polymarket.py's pass). two_books takes the other
        # exchanges' books on the line off their live feeds, by its sport (ProphetX's off its own alone: its rows have a list's price and no size).
        b = scan.two_books(nv.get(k["line"]), k["bid"], k["ask"], a.max_spread, a.kalshi_spread, k.get("size"), who=k.get("who"),
                           kname=k.get("book") or BOOK.book_of_ev, sport=k.get("sport"), starts=k.get("starts"))   # the Novig boards' rule too
        if b:
            fo, fu, width, src = b
            if a.lo <= fo <= a.hi:
                priced.append((k, fo, width, src, scan.books_of(src)))
                unders[k["line"]] = fu
    if not priced and not p:
        return None
    # His main line is read off every Novig line with a price, tight or not.
    # A leg sits on the Kalshi milestone just under or just over it, or there
    # is no leg: taking the nearest milestone that happened to have a tight
    # book put a leg as far out as it liked (11-18: Murray, main 22.5, 20+ and
    # 25+ both on wide books, was asked at 30+).
    quoted = [r for r in nv_rows if r.get("fo") is not None]
    main = scan.main_line(quoted)["line"] if quoted else None
    if main is not None:
        lines = [k["line"] for k in kal]
        near = {max((x for x in lines if x <= main), default=None), min((x for x in lines if x > main), default=None)}
        near -= set(skip)
        allp, priced = priced, [x for x in priced if x[0]["line"] in near]
        if not priced and down and not p:
            # Each line priced off its own books, as above, inside --lo to --hi: the leg's fair value is the line's own
            low = [x for x in allp if x[0]["line"] < main and x[0]["line"] not in skip]
            priced = [max(low, key=lambda x: x[0]["line"])] if low else []
        if not priced:
            return shift_leg(stat, kal, nv_rows, a, p, scan.main_line(quoted), near) if p else None
    if main is None:
        # Novig lists nothing on him: the second line is the next priced milestone nearest even money (12-14; it was
        # no leg, so a player Novig doesn't list had no alt slip)
        priced = [x for x in priced if x[0]["line"] not in skip]
    if not priced:
        return None
    k, fo, width, src, fvb = min(priced, key=lambda x: (abs(x[0]["line"] - main) if main is not None else 0, abs(x[1] - 0.5)))
    L = {"stat": stat, "side": "over", "line": k["line"], "p": fo, "fair": sgp.american(fo), "width": width,
         "id": k["ticker"], "event": k["event"], "src": src}
    if fvb:
        L["fvb"] = fvb   # the books counted, for the page's logos (scan.books_of)
    fu = unders.get(k["line"])
    if fu is not None and 0 < fu < 1:
        # The Under (a No leg) is its own worst-case fair value off the same books, as the Novig boards' Under is
        # (Max, 12-5: "We should be pretty tight on how we are calcing FV of individual legs"). It was 1 - the
        # Over, which gave every Under the Over's vig: 0.7 points on a -160 / +127 line. no_p reads this.
        L["no"] = min(fu, 1 - fo)
    same = next((r for r in nv_rows if r["line"] == k["line"] and r["ids"].get("over")), None)
    if same:   # Novig's Over on this same line, so the slip is matched to Novig's own (server.js)
        L["nv"] = same["ids"]["over"]
        if same["ids"].get("under"):
            L["nv_u"] = same["ids"]["under"]   # and its Under, for an Under + Under slip's (nba_unders)
    return L


def step_down(who, stat):
    """(who, down) for pick_leg on the current book: ProphetX's lines are a full ladder, so where neither line beside
    the main one is priced its leg steps to the nearest lower line that is (down), never shifted from Novig's line
    above (shift_leg), as its own NBA board's pick_leg does (Max, 12-8). Kalshi and Polymarket: as they were."""
    if BOOK is not None and BOOK.name == "prophetx":
        return None, stat in SERIES.values()
    return who, False


SHIFT_MIN_LINE = 1.0   # shift_leg moves no fair value onto a line under this (0.5: 1+); Max, 12-16


def shift_deep(r, names):
    """True where a deep book is among those that priced the line a fair would be moved off (scan.two_books' names):
    Novig's (counted only where tight) or an exchange's off its feed, either with KALSHI["size"] (500) contracts or
    more on its thinner side (Novig's row's "qty"; one with no qty: not known, deep as before). A thin exchange book alone moves no fair (Max, 12-19: "Add it."; Jokic 25+ points took 54% off
    a thin Kalshi 30+ book that sat inside 5c for a moment, while Kalshi's 30+ was about 31%). The line is passed over
    and the next one up is tried, as a line with no tight book is."""
    names = list(names or [])
    if "novig" in names:
        # Novig's too must be deep (12-19): its qty is the contracts walked off its feed, or the top's off the catalog
        # (median 33 at the top that day), and it counted as deep at any size. Not known (None): as before.
        q = r.get("qty")
        if q is None or q >= scan.KALSHI["size"]:
            return True
    for name, _bid, _ask, size in scan.feed_books("nba", r.get("who"), starts=r.get("starts")):
        if name in names and size is not None and size >= scan.KALSHI["size"]:
            return True
    return False


def shift_leg(stat, kal, nv_rows, a, p, main, near):
    """NBA: neither milestone beside the main line has a tight book of its own
    (Max, 11-18: use Novig for help on the main line). The nearer milestone
    takes the fair value of Novig's nearest tight line above it, as it is
    (Max, 11-29: always go up and don't adjust or scale, a shift is hard to get
    right): 6+ points is no likelier than 5+, so the leg is never priced
    longer than that book says. Until 11-29 the main line was shifted to the
    milestone with the shifted-leg model (price.leg_prob), up or down. A
    milestone with no tight Novig line above it has no leg. The value is then
    held inside both exchanges' own bid and ask on the milestone itself,
    however wide those are (Kalshi's only with size on them, or where Novig
    has none). The leg carries `from`, the line it was read off, and its slip
    is marked (*)."""
    nv = {r["line"]: r for r in nv_rows}
    # No guess on a line this low (Max, 12-16: "Don't guess on lines this low"): 1+ (a 0.5 line) is read off its own
    # books or has no leg. Taking 2+ threes' fair for 1+ put Kalshi's U0.5 threes at +164 (from Novig 1.5).
    for k in sorted((k for k in kal if k["line"] in near and k["line"] >= SHIFT_MIN_LINE), key=lambda k: abs(k["line"] - main["line"])):
        # Novig's nearest line above with a tight book: by the one rule (scan.two_books: Novig's book with Kalshi's and
        # Polymarket's on that line off their feeds), so a line an exchange is tight on where Novig is wide counts too
        # (12-14; it was Novig's own book alone). With no feed the answer is Novig's, as before.
        src = po = None
        for r in sorted((r for r in nv_rows if r["line"] > k["line"]), key=lambda r: r["line"]):
            got = scan.two_books(r, None, None, a.max_spread, a.kalshi_spread, kname="-", sport="nba")   # kname "-": no book of the board's own here, both feeds read
            if got and shift_deep(r, scan.LAST.get("names")):
                src, po, wide, by = r, got[0], got[2], scan.books_of(got[3])
                break
        if src is None:
            continue
        # Kalshi's own bid and ask bound the leg with real size on them, or
        # where Novig has neither on the line (11-22: one contract bid at 30
        # raised Stirtz's 4+ assists from the model's 0.254).
        ok = lambda x: x is not None and 0 < x < 1   # noqa: E731
        books = [(nv[k["line"]].get("bid"), nv[k["line"]].get("ask"))] if k["line"] in nv else []
        whose = ["novig"] * len(books)
        if (k.get("size") or 0) >= scan.KALSHI["size"] or not any(ok(x) for b in books for x in b):
            books.append((k["bid"], k["ask"]))
            whose.append(k.get("book") or getattr(BOOK, "book_of_ev", None) or "kalshi")
        asks = [x for _, x in books if x is not None and 0 < x < 1]
        bids = [x for x, _ in books if x is not None and 0 < x < 1]
        # The lowest ask is a ceiling and the highest bid a floor; outside both, the book's own fair value (scan.inside).
        moved = po
        po = scan.inside(po, max(bids) if bids else None, min(asks) if asks else None)
        if not a.lo <= po <= a.hi:
            continue
        L = {"stat": stat, "side": "over", "line": k["line"], "p": po, "fair": sgp.american(po), "width": wide,
             "id": k["ticker"], "event": k["event"], "src": f"Novig {src['line']:g}", "from": src["line"],
             "fvb": by or ["novig"]}   # the books that priced the line it was moved off, for the page's logos
        if k["line"] in nv and nv[k["line"]]["ids"].get("over"):
            L["nv"] = nv[k["line"]]["ids"]["over"]
        if po != moved:
            # The line above's fair fell outside the milestone's own books, so the price is those books', not the moved
            # one (12-24: Dosunmu 4+ rebounds, -134 off its own wide book, said "fair moved from 8+"). "own": the books
            # whose bid or ask set it, for the page's words and logos (utils/slipview.js legList). Nothing is priced by it.
            edge = {max(bids) if bids else None, min(asks) if asks else None} - {None}
            L["own"] = [n for n, b in zip(whose, books) if edge & set(b)]
        return L
    return None


WORD = {"dd": "double-double", "pts": "points", "reb": "rebounds", "ast": "assists", "tpm": "threes", "rec": "receptions", "yds": "receiving yards",
        "td": "touchdowns", "att": "pass attempts", "cmp": "completions", "pyds": "passing yards", "ptd": "passing TDs", "int": "interceptions",
        "car": "carries", "ryds": "rushing yards", "rry": "rush + rec yards", "long": "longest reception", "pra": "pts + reb + ast",
        "stl": "steals", "blk": "blocks", "stk": "steals + blocks"}


NFL_LINE_SERIES = {"KXNFLSPREAD": "cover", "KXNFLTOTAL": "over", "KXNFLTEAMTOTAL": "tt", "KXNFLGAME": "win",
                   "KXNFL1HSPREAD": "h1cover", "KXNFL1HTOTAL": "h1over", "KXNFL1H": "h1win"}


# Novig's market for each kind of line. Its first-half moneyline is left out: Kalshi's "wins the
# 1st half" loses on a tie at the half, so that leg is priced off Kalshi's own book alone.
NFL_LINE_NOVIG = {"SPREAD": "cover", "TOTAL": "over", "TEAM_TOTAL": "tt", "MONEY": "win", "SPREAD_1H": "h1cover", "TOTAL_1H": "h1over"}


def nfl_legs(a, long=False):
    """([(player, his Kalshi props, {stat: (Yes leg, No leg)})], the data) for every player with open
    Kalshi NFL props: per stat the milestone pick_leg takes (beside Novig's main line), as "N+"
    (Yes) and as his Under (No on that same market). A touchdown leg is the anytime one only.
    long: his longest reception too, for nfl_longs; left out otherwise, as no other build has an r for it."""
    d = json.load(open(scan.NFL_DATA))
    key = {novig.norm(p["name"]): p for p in d["players"]}
    board = BOOK.kalshi_props(a.before, NFL_SERIES)
    markets = nv_fetch("NFL", scan.NFL_STATS + (("long",) if long else ()))
    out = []
    for nm, info in board.items():
        p = key.get(nm)
        if not p:
            continue
        rows = novig_game(novig.ladder(markets, p["name"])[1], info)
        p = scan.with_carries(p, rows, str(max(d["seasons"])))   # the r's by carries go by today's attempts or yards line, where Novig has one
        info["starts"] = next((r["starts"] for v in rows.values() for r in v), info["starts"])
        legs = {}
        for stat, kal in info["stats"].items():
            if stat == "long" and not long:
                continue
            if stat == "td":   # 2+ touchdowns is a longshot the r's were not fitted for
                kal = [k for k in kal if k["line"] == 0.5]
            L = pick_leg(stat, kal, rows.get(stat, []), a)
            if not L:
                continue
            n = int(L["line"] + 0.5)
            L.update(yes=True, text="anytime touchdown" if stat == "td" else f"{n}+ {WORD[stat]}")
            U = dict(L, side="under", yes=False, p=no_p(L), fair=sgp.american(no_p(L)),
                     text="no touchdown" if stat == "td" else f"under {n} {WORD[stat]}")
            U.pop("nv", None)
            same = next((r for r in rows.get(stat, []) if r["line"] == L["line"]), None)
            if same and same["ids"].get("under"):
                U["nv"] = same["ids"]["under"]
            legs[stat] = (L, U)
        if legs:
            out.append((p, info, legs))
    return out, d


def nfl_order(c):
    """The order slips are asked in, so a capped pass spends itself on the next day of games:
    that day (US Eastern) first, and within it the highest r. A QB with the other team's QB (r 0.16) is asked as if at
    `order_r` 0.5, or a capped Sunday pass would never reach it."""
    return (int((c["starts"] / 1000 - 5 * 3600) // 86400), -c.get("order_r", c["r"]))


def nfl_row(a, p, info, la, lb, r, kind=None, **more):
    """One two-leg NFL slip. A No leg is marked in the key; a Yes + Yes key is the two tickers, as it always was."""
    j = sgp.joint(r, la["p"], lb["p"])
    c = {"key": ",".join(L["id"] + ("" if L["yes"] else ":n") for L in (la, lb)), "tier": 1, "player": p["name"],
         "id": p.get("athlete_id") or p.get("id") or novig.norm(p["name"]), "team": p.get("team_abbr") or p.get("team") or info["team"],
         "starts": info["starts"], "legs": [dict(la), dict(lb)], "label": f"{la['text']} · {lb['text']}", "r": r, "j": j,
         "forced": False, "devig_r": sgp.devig_r(j, la["p"], lb["p"]), "book": "kalshi", "event": info["game"],
         "rough": any(L["width"] > a.max_spread + 1e-9 for L in (la, lb)), "legs_x": 1 / (la["p"] * lb["p"])}
    if kind:
        c["kind"] = kind
    c.update(more)
    return c


# ---------------------------------------------------------------- the NFL slips, one builder a kind for every book
# Max, 12-8: "One app. One rule". Each NFL kind below is built once, here, for Novig's board (scan.nfl_candidates,
# scan.nflx_candidates, scan.nfl_tri_candidates) and for the exchanges' (nfl_candidates, nflline_candidates,
# nfltri_candidates). Until 12-8 each had its own copy of the same rules. What is a book's own is handed in:
#   have        {stat: his leg's line}: the stats he has a leg on
#   leg_of      (stat, side) -> the leg: side 1 his Over (a Yes), -1 his Under (a No on the same market)
#   row         the book's slip from the legs and the r (the key, tier and fields the book's rows carry)
#   line_leg    (player, kind of line, way) -> the game-line leg on the side `way` (> 0: his team or the Over), or None
# The slips each returns are in the order the copies made them; each book sorts its own.

def nfl_pairs(p, have, leg_of, a, row):
    """One player's own pairs (scan.NFL_PAIRS) at his shrunk r, at --min-r or more (a QB's interceptions from
    INT_MIN_R): Over + Over, and with --unders Under + Under at the same r. A pair that goes against itself
    (passing TDs and interceptions) is one Over and the other Under, both ways, at |r|, and only with Unders on.
    An Under under 1 of anything but touchdowns and interceptions is not a leg (U0.5 receptions is U any yards).
    (On the exchanges that last test was made on the Under + Under slip only, not on a pair that goes against
    itself; such a pair is passing TDs or attempts or completions with interceptions, none of them under 1.)"""
    out = []
    for x, y in scan.NFL_PAIRS:
        if x not in have or y not in have:
            continue
        r = scan.nfl_r(p, x, y)
        if r is None or abs(r) < (min(a.min_r, INT_MIN_R) if "int" in (x, y) else a.min_r):
            continue
        flip = -1 if r < 0 else 1
        if flip < 0 and not a.unders:
            continue
        for side in (1, -1) if a.unders else (1,):   # Under + Under at the same r
            sides = {x: side, y: side * flip}
            if any(have[s] < 1 for s in (x, y) if sides[s] < 0 and s not in ("td", "ptd", "int")):
                continue
            out.append(row(leg_of(x, sides[x]), leg_of(y, sides[y]), abs(r)))
    return out


def nfl_longs(p, have, leg_of, rows, vol, a):
    """A player's longest reception with his receptions, with his receiving yards, and all three (Max, 12-29: "Novig has
    longest reception. Can we build correlation for that? That and catches", "And yards. And all 3"), Over + Over and
    with --unders all Under: [(kind, legs, pair r's, the cut)], kind "long" for a pair and "long3" for the three. rows:
    scan.nfl_long_rows. The r's are scan.nfl_long_r's: league-wide, by the catches he is expected
    to have in this game (scan.catches_today: off his catches line) and by how likely the legs are.
    Left out: a longest-catch line at or over his yards line (that Over wins the yards by itself), an Under under 1
    catch, a pair under --min-r, and a player expected to catch under 2."""
    if "long" not in have or ("yds" in have and have["long"] >= have["yds"]):
        return []
    out, n = [], scan.catches_today(p, vol, (have["rec"], leg_of("rec", 1)["p"]) if "rec" in have else None, have.get("yds"))
    for side in (1, -1) if a.unders else (1,):
        L = {s: leg_of(s, side) for s in ("rec", "yds", "long") if s in have and not (s == "rec" and side < 0 and have[s] < 1)}
        up = {s: x["p"] if side > 0 else 1 - x["p"] for s, x in L.items()}
        r = {(x, y): scan.nfl_long_r(rows, p["group"], n, f"{x}_{y}", (up[x] + up[y]) / 2)
             for x, y in (("rec", "yds"), ("rec", "long"), ("yds", "long")) if x in L and y in L}
        if None in r.values():
            continue
        out += [("long", [L[x], L[y]], (v,), 1.0) for (x, y), v in r.items() if y == "long" and v >= a.min_r]
        if len(L) == 3:
            out.append(("long3", [L["rec"], L["yds"], L["long"]], tuple(r.values()), scan.LONG_TRI_FIX if side > 0 else 1.0))
    return out


def nfl_stacks(qhave, qleg, p, have, leg_of, S, vol, a, row, more=False, low=None):
    """A receiver's slips with his QB: the QB's passing leg with his (scan.STACK_PAIRS, and scan.STACK_MORE with
    `more`: Novig's --scope all) at the role r by his targets, Over + Over and Under + Under; the QB's attempts or
    passing yards against a back's carries or rushing yards (scan.STACK_AGAINST), one Over and the other Under both
    ways. His --per best of the Overs, and with --unders his --per best with an Under in them (--per 0, every book's
    since 12-8: all of them). low: the least r scan.STACK_LOW's pairs are asked at with a wide receiver (Novig's
    stack_low_r, 12-22)."""
    overs, unders = [], []
    lows = scan.STACK_LOW if low is not None and low < a.min_r and p["group"] == "WR" else ()
    for qs, ts in dict.fromkeys(scan.STACK_PAIRS + (scan.STACK_MORE if more else ()) + lows):
        if qs not in qhave or ts not in have:
            continue
        r = scan.stack_r(S["stack"], p, vol, qs, ts, scan.ptd_at(qs, qhave[qs]))
        if r is not None and r >= (low if (qs, ts) in lows else a.min_r):
            overs.append(row(qleg(qs, 1), leg_of(ts, 1), r))
            unders.append(row(qleg(qs, -1), leg_of(ts, -1), r))
    for qs, ts in scan.STACK_AGAINST:   # one goes with the other's Under
        if qs not in qhave or ts not in have:
            continue
        r = scan.role_r(S["stack"], vol(p, "car_mean"), qb=qs, stat=ts, pos=p["group"], by="car")
        if r is not None and -r >= a.min_r:
            unders += [row(qleg(qs, q), leg_of(ts, -q), -r) for q in (1, -1)]
    out = []
    for mine in (overs, unders) if a.unders else (overs,):
        out += top(sorted(mine, key=lambda c: -c["r"]), a.per)
    return out


def nfl_versus(qhave, qleg, ohave, oleg, S, a, row):
    """A QB's passing with the other team's QB's (scan.STACK_VERSUS; Max, 12-7: "qb TDs vs other team pass
    tempts"): Over + Over, and with --unders Under + Under, from scan.VERSUS_MIN_R (0.16 for 2+ passing TDs with
    the other QB's attempts) where --min-r is higher."""
    out = []
    for qs, os_ in scan.STACK_VERSUS:
        if qs not in qhave or os_ not in ohave:
            continue
        r = scan.versus_r(S, qs, os_, scan.ptd_at(qs, qhave[qs]))
        if r is None or r < min(a.min_r, scan.VERSUS_MIN_R):
            continue
        out.append(row(qleg(qs, 1), oleg(os_, 1), r))
        if a.unders:
            out.append(row(qleg(qs, -1), oleg(os_, -1), r))
    return out


def nfl_prop_lines(p, have, leg_of, line_leg, side, S, vol, a, row):
    """A player's prop with a game line (scan.LINE_TYPES): his Over with the line's side that goes with it, and with
    --unders his Under with the other side, at the role r (scan.line_r, by his team's side of the spread `side`)
    where |r| is --line-r or more. Of each: his --per highest over the total, the spread and his team total, and his
    best with each kind of line; --per 0 (every book's since 12-8): every one. row(prop leg, line leg, r, kind of line)."""
    overs, unders = [], []
    for s in have:
        for line in scan.LINE_TYPES:
            r = scan.line_r(S, vol, p, s, line, side, scan.ptd_at(s, have[s]))
            if r is None or abs(r) < a.line_r:
                continue
            for q, mine in ((1, overs),) + (((-1, unders),) if a.unders else ()):   # his Over with the side that goes with it, his Under with the other
                lb = line_leg(p, line, q * r)
                if lb:
                    mine.append(row(leg_of(s, q), lb, abs(r), line))
    out = []
    for mine in (overs, unders):   # the same allowance for each
        mine.sort(key=lambda c: -c["r"])
        if not a.per:   # no cap: every pairing at --line-r or more
            out += mine
            continue
        keep = {c["key"] for c in [c for c in mine if c["kind"] in ("over", "cover", "tt")][:a.per]}
        for line in scan.LINE_TYPES:   # and his best prop with each kind of line
            keep |= {c["key"] for c in [c for c in mine if c["kind"] == line][:1]}
        out += [c for c in mine if c["key"] in keep]
    return out


# NFL stack + line (a QB's leg, his receiver's, a game line) off on these books (Max, 12-15: "Can we study plays that are never EV?", then "Go." on the list):
# Kalshi 953 slips and 15 at +3%, Polymarket 146 and 4; the ones settled went 3-20 on every book. Novig's and
# ProphetX's stay.
NFL_STACKLINE_OFF = ("kalshi", "polymarket")


def nfl_three(book, p, L, qb, Q, line_leg, side, S, vol, a, seen, row):
    """One player's three-leg slips, every leg pulling the same way:
      own3       three of his props (receptions + yards + TD; a QB's completions + passing yards + passing TDs), every
                 pair r 0 or better and one at --min-r
      pairline   two of his props (r at least --min-r) + a game line
      stackline  his QB's passing leg + his (r at least --min-r) + a game line
      stack3     the QB's passing leg + two of his props, or two of the QB's + one of his
    The game line is any of scan.LINE_TYPES, on the side that goes with both props (each at r 0.10 or better with it,
    one at --line-r); line_leg None: no lines on his game. L, Q: his and his QB's legs, {stat: leg}. Pair r's: the
    player's own for two of his props, the league-wide role r's across a QB and his receiver or with a game line.
    The joint is scan.tri_safe on the three, times scan.STACKLINE_FIX for a stackline. He leads every one, the most
    lift over unrelated legs first (--per n: his n best; until 12-8 three, at most two of one shape and one of each
    kind of game line); a set of three legs already asked (seen, across the pass) is not asked again: the same slip
    twice. A slip where one leg is true whenever another is (nfl_forced: 1+ reception with his yards, attempts with as
    many completions) is two legs, not three: rules.py's tri_forced 1, not asked; 0 (every book since 12-8, as the
    NBA's threes_forced), asked and priced as the other two legs at their pair r, never above the least likely leg.
    row(shape, kind of line, legs, pair r's, the fix, the joint, forced)."""
    lift = {}

    def pair_lift(r, la, lb):
        k = (la["id"], la.get("yes", la["side"]), lb["id"], lb.get("yes", lb["side"]))
        if k not in lift:
            lift[k] = sgp.joint(r, la["p"], lb["p"]) / (la["p"] * lb["p"])
        return lift[k]

    def own_r(pl, x, y):
        r = scan.nfl_r(pl, x, y)
        return r if r is not None and r >= 0 else None

    def with_line(pa, la, pb, lb, rab):
        """(legs, pair r's, kind of line) for the two prop legs with each game line that goes the same way as both."""
        for line in scan.LINE_TYPES if line_leg else ():
            ra = scan.line_r(S, vol, pa, la["stat"], line, side, scan.ptd_at(la["stat"], la["line"]))
            rb = scan.line_r(S, vol, pb, lb["stat"], line, side, scan.ptd_at(lb["stat"], lb["line"]))
            if ra is None or rb is None:
                continue
            way = 1 if ra + rb > 0 else -1
            if min(ra * way, rb * way) < 0.10 or max(ra * way, rb * way) < rules.get(book, "nfl", "tri_line_r"):
                continue
            lc = line_leg(pa, line, way)
            if lc:
                yield [la, lb, lc], (rab, ra * way, rb * way), line

    own = [(x, y, r) for x, y in itertools.combinations(L, 2) for r in [own_r(p, x, y)] if r is not None]
    rown = {frozenset(k[:2]): k[2] for k in own}
    mine = []   # (shape, kind of line, legs, pair r's)
    for x, y, z in itertools.combinations(L, 3):
        rs = [rown.get(frozenset(k)) for k in ((x, y), (x, z), (y, z))]
        if None not in rs and max(rs) >= a.min_r:
            mine.append(("own3", None, [L[x], L[y], L[z]], tuple(rs)))
    for x, y, r in own:
        if r >= a.min_r:
            mine += [("pairline", line, ls, rs) for ls, rs, line in with_line(p, L[x], p, L[y], r)]
    if qb and p is not qb:
        st = {(qs, ts): r for qs, ts in scan.STACK_PAIRS + scan.STACK_MORE if qs in Q and ts in L
              for r in [scan.stack_r(S["stack"], p, vol, qs, ts, scan.ptd_at(qs, Q[qs]["line"]))]
              if r is not None and r >= a.min_r}
        for (qs, ts), r in st.items():
            if book in NFL_STACKLINE_OFF:
                break
            mine += [("stackline", line, ls, rs) for ls, rs, line in with_line(qb, Q[qs], p, L[ts], r)]
        for (qs, t1), r1 in st.items():
            for (q2, t2), r2 in st.items():
                if q2 == qs and t1 < t2 and frozenset((t1, t2)) in rown:   # one QB leg, two of the receiver's
                    mine.append(("stack3", None, [Q[qs], L[t1], L[t2]], (r1, r2, rown[frozenset((t1, t2))])))
                rq = own_r(qb, qs, q2) if t2 == t1 and qs < q2 else None   # two QB legs, one of his
                if rq is not None:
                    mine.append(("stack3", None, [Q[qs], Q[q2], L[t1]], (rq, r1, r2)))

    # Ranked on the product of the three pair lifts (quick, and close); the exact three-leg joint is worked out for the kept.
    def rough(c):
        (la, lb, lc), (rab, rac, rbc) = c[2], c[3]
        return pair_lift(rab, la, lb) * pair_lift(rac, la, lc) * pair_lift(rbc, lb, lc)
    drop = rules.get(book, "nfl", "tri_forced")
    out, n = [], 0
    for shape, line, ls, rs in sorted(mine, key=lambda c: -rough(c)):
        ids = frozenset((x["id"], x.get("yes", x["side"])) for x in ls)
        if (a.per and n >= a.per) or ids in seen or len(ids) < 3:
            continue
        # the leg another of the same player's decides (his own legs, then his quarterback's): the slip is the other two
        gone = nfl_forced([x for x in ls if x["stat"] in L and x in L.values()]) or nfl_forced([x for x in ls if x not in L.values()])
        if gone and drop:
            continue
        fix = scan.STACKLINE_FIX if shape == "stackline" else 1.0
        try:
            if gone:   # legs (a, b, c), pair r's (ab, ac, bc): without a the pair is bc, without b ac, without c ab
                i = next(n_ for n_, x in enumerate(ls) if x is gone)
                la, lb = [x for x in ls if x is not gone]
                j = min(sgp.joint(rs[2 - i], la["p"], lb["p"]), min(x["p"] for x in ls))
            else:
                j = scan.tri_safe([x["p"] for x in ls], rs) * fix
        except (ValueError, ZeroDivisionError, OverflowError):
            continue
        if not 0 < j < 1:
            continue
        seen.add(ids)
        n += 1
        out.append(row(shape, line, ls, rs, fix, j, bool(gone)))
    return out


# nfl_vol (vol(player, "tgt_mean" | "car_mean"), as scan.nfl_slate reads it): book_util.py, imported above.


def nfl_candidates(a):
    """NFL (--league nfl), the Novig NFL board's two-leg slips on one team's players, as Kalshi combos:
      own     one player's pairs (scan.NFL_PAIRS) with r at least --min-r, Yes + Yes, and his
              Under + Under (No + No on the same two markets) at the same r
      stack   a QB's passing leg with one of his own receivers' (scan.STACK_PAIRS: passing yards +
              receiving yards, passing TDs + his TD, completions + receptions, passing yards + his
              TD), by the receiver's targets a game; Yes + Yes and No + No. And the QB's attempts
              or passing yards against his back's carries or rushing yards (scan.STACK_AGAINST):
              Yes + No both ways. Each receiver's --per highest of each.
      long    his longest reception with his receptions and with his receiving yards (nfl_longs; the three
              together are the nfltri board's).
    Props with a game line are their own board (--league nflline)."""
    people, d = nfl_legs(a, long=scan.NFL_LONG_ON)
    lrows = scan.nfl_long_rows()
    S, vol = json.load(open(scan.STACK_DATA)), nfl_vol(d)
    out, teams = [], {}
    side_of = lambda legs: (lambda s, side: legs[s][0 if side > 0 else 1])   # noqa: E731  (Yes leg, No leg) by side
    have_of = lambda legs: {s: v[0]["line"] for s, v in legs.items()}   # noqa: E731
    for p, info, legs in people:
        if BOOK.nfl_on_team(p, info):   # a stack needs his quarterback: not asked for a player who has moved
            teams.setdefault((info["game"], p.get("team_abbr")), []).append((p, info, legs))
        out += nfl_pairs(p, have_of(legs), side_of(legs), a, lambda la, lb, r, p=p, info=info: nfl_row(a, p, info, la, lb, r))
        out += [nfl_row(a, p, info, ls[0], ls[1], rs[0], "long") for kind, ls, rs, _ in nfl_longs(p, have_of(legs), side_of(legs), lrows, vol, a)
                if kind == "long"]
    for ps in teams.values():
        qbs = [x for x in ps if x[0]["group"] == "QB"]
        if not qbs:
            continue
        qb, _, ql = max(qbs, key=lambda x: x[0].get("att_mean") or 0)
        who = qb["name"].split()[-1] + " "
        # pl: the QB's full name, so the minute refresh knows whose leg it is on his receiver's slip (legFair.legPlayer; 12-12)
        qleg = lambda s, side, ql=ql, who=who, qb=qb: dict(ql[s][0 if side > 0 else 1], text=who + ql[s][0 if side > 0 else 1]["text"], pl=qb["name"])   # noqa: E731
        for p, info, legs in ps:
            if p["group"] == "QB":
                continue
            out += nfl_stacks(have_of(ql), qleg, p, have_of(legs), side_of(legs), S, vol, a,
                              lambda la, lb, r, p=p, info=info: nfl_row(a, p, info, la, lb, r, "stack"))
    # a QB's passing with the other team's QB's (nfl_versus)
    starters = {k: max((x for x in ps if x[0]["group"] == "QB"), key=lambda x: x[0].get("att_mean") or 0)
                for k, ps in teams.items() if any(x[0]["group"] == "QB" for x in ps)}
    for (gm, team), (qb, info, ql) in starters.items():
        other = next((v for (g2, t2), v in starters.items() if g2 == gm and t2 != team), None)
        if not other:
            continue
        oq, _, ol = other
        who, owho = qb["name"].split()[-1] + " ", oq["name"].split()[-1] + " "
        named = lambda ls, w, nm: (lambda s, side: dict(ls[s][0 if side > 0 else 1], text=w + ls[s][0 if side > 0 else 1]["text"], pl=nm))   # noqa: E731
        out += nfl_versus(have_of(ql), named(ql, who, qb["name"]), have_of(ol), named(ol, owho, oq["name"]), S, a,
                          lambda la, lb, r, qb=qb, info=info: nfl_row(a, qb, info, la, lb, r, "stack", order_r=0.5))
    out.sort(key=nfl_order)
    return (out[:a.max] if a.max else out), d


def line_price(r, n, ids, a, more=None):
    """One of this book's game-line rows priced by the one rule (book_util.line_fair): Novig's book on the same line
    (n: (Novig's book on the Yes, Yes id, No id), or None) and this book's own, the row's bid and ask (a ProphetX
    board's row has a list's price and no size, so it never counts: ProphetX's book is in `more`, off its feed). The row is given p (the Yes), q (the No: its own worst-case fair value, not 1 - the
    Yes; 12-5: "I want everything to be the same"), width and src, where a book is tight; and nv, Novig's (Yes id, No
    id) on the line, kept even where its book is too wide to price the leg off (the slip's Novig quote needs every
    leg's id: 12-3, Goff 3+ pass TDs + DET team total Over 31.5 shown as Novig "—" for want of the team total's id).
    more: the other exchanges' Yes books on the same line off their live feeds, and the market each was read off
    (feed_more's: ([(name, bid, ask, size)], {name: {"id", "yes"}})), so the leg is all three books' wherever they
    list it, as a prop's is (12-9). The markets are kept on the row as ex, and go on its legs (ex_side), so the
    refresh reads the same books."""
    names = []
    f = line_fair([n and n[0], (BOOK.name, r.get("bid"), r.get("ask"), r.get("size"))] + list((more or ((),))[0]), a.max_spread, a.kalshi_spread, names)
    r["nv"] = (n and (n[1], n[2])) or ids
    if more and more[1]:
        r["ex"] = more[1]
    if f:
        r.update(p=f[0], q=min(f[1], 1 - f[0]), width=f[2], src=f[3], fvb=list(names))   # fvb: the books counted, for the page


def feed_more(league, a):
    """game_lines.feed_lines for this board: the other exchanges' books on a game line off their live feeds, for
    line_price. A feed or a list that can't be read adds no book (the leg is Novig's and the board's own, as before)."""
    try:
        import game_lines
        return game_lines.feed_lines(league, getattr(a, "before", None), skip=BOOK.name)
    except (Exception, SystemExit) as e:  # noqa: BLE001
        print(f"the other exchanges' {league} game lines were not read off their feeds ({type(e).__name__}: {e})", file=sys.stderr)
        return lambda *x: ([], {})


def ex_side(L, r, yes):
    """The other exchanges' markets a row was priced off (line_price's ex) put on its leg L, turned to the leg's
    side: {"ex": {book: {"id", "yes"}}}. The one-minute refresh and a ↻ read those books again (legFair.watch,
    scan.ex_books), so the leg is the same three books' after the pass as on it."""
    if r.get("ex"):
        L["ex"] = {b: {"id": e["id"], "yes": e["yes"] == bool(yes)} for b, e in r["ex"].items()}
    return L


def nfl_games(a):
    """Kalshi's NFL game lines on games that have not started (nfl_game_rows), each row priced
    by the one rule for a game line (line_price: book_util.line_fair on Novig's book on the same line and this
    book's own; ProphetX's own never counts): {this book's game code:
    {"starts", "teams", "fav" and "spread" where a spread is priced, kind: [row]}}."""
    games, more = BOOK.nfl_game_rows(a), feed_more("nfl", a)
    # Novig's books on the same lines: {the two team codes: {(kind, team or None, line): (Novig's book on the Yes (scan.nv_side), Yes id, No id)}}
    nv, by_event = {}, {}
    for m in nv_catalog({"league": "NFL", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(NFL_LINE_NOVIG)}):
        by_event.setdefault(m["eventId"], []).append(m)
    for ms in by_event.values():
        sub = {o.get("subjectId"): o["name"] for m in ms if m["marketType"] == "MONEY" for o in m["outcomes"]}
        if len(sub) != 2:
            continue
        book = nv.setdefault(frozenset(sub.values()), {"starts": ms[0]["startsTs"]})
        ids = book.setdefault("ids", {})
        for m in ms:
            kind, t = NFL_LINE_NOVIG[m["marketType"]], scan.two_way(m)
            # Novig's ids for the line, kept even where its book is too wide (or one-sided) to price the leg off:
            # the slip's Novig quote needs every leg's id (12-3: Goff 3+ pass TDs + DET team total Over 31.5,
            # 3.12x on Novig, shown as Novig "—" for want of the team total's id)
            o = m.get("outcomes") or []
            try:
                strike = float(m.get("strike"))
            except (TypeError, ValueError):
                strike = None
            if len(o) == 2 and all(x.get("outcomeId") for x in o):
                if kind.endswith("cover"):
                    for i, x in enumerate(o):
                        mm = re.match(r"(\S+) -(\d+(?:\.\d+)?)$", str(x.get("name") or ""))
                        if mm:
                            ids[(kind, mm.group(1), float(mm.group(2)))] = (o[i]["outcomeId"], o[1 - i]["outcomeId"])
                elif kind == "win":
                    for x in o:
                        ids[(kind, x.get("name"), 0.0)] = (x["outcomeId"], None)
                elif strike is not None:
                    tm = sub.get(o[0].get("subjectId")) if kind == "tt" else None
                    if kind != "tt" or tm:
                        ids[(kind, tm, strike)] = (o[0]["outcomeId"], o[1]["outcomeId"])
            if not t:
                continue
            # Novig's book on each line as line_fair takes it (scan.nv_side), at any width: line_fair holds it to
            # --max-spread. {key: (Novig's book on the Yes, Yes id, No id)}
            if kind.endswith("cover"):
                for i, n in enumerate(t["names"]):   # "DAL -3.5" is Kalshi's "Dallas wins by over 3.5"
                    x = re.match(r"(\S+) -(\d+(?:\.\d+)?)$", n)
                    if x:
                        book[(kind, x.group(1), float(x.group(2)))] = (scan.nv_side(t, i), t["ids"][i], t["ids"][1 - i])
            elif kind == "win":
                for i, n in enumerate(t["names"]):
                    book[(kind, n, 0.0)] = (scan.nv_side(t, i), t["ids"][i], None)
            elif kind == "tt":
                tm = sub.get(m["outcomes"][0].get("subjectId"))
                if tm:
                    book[(kind, tm, t["strike"])] = (scan.nv_side(t, 0), t["ids"][0], t["ids"][1])
            else:
                book[(kind, None, t["strike"])] = (scan.nv_side(t, 0), t["ids"][0], t["ids"][1])
    for g in games.values():
        g["teams"] = {r["team"] for k in ("win", "cover", "tt") for r in g.get(k, [])}
        book = nv.get(frozenset(g["teams"]), {})
        g["starts"] = book.get("starts", g["starts"])
        for kind in NFL_LINE_SERIES.values():
            for r in g.get(kind, []):
                line_price(r, book.get((kind, r.get("team"), r["line"])), book.get("ids", {}).get((kind, r.get("team"), r["line"])), a,
                           more(g["teams"], g["starts"], kind, r.get("team"), r["line"]))
        # who is favoured and by how much: the full-game "wins by over" nearest even money
        sp = [r for r in g.get("cover", []) if "p" in r and 0.25 <= r["p"] <= 0.75]
        if sp:
            m = min(sp, key=lambda r: abs(r["p"] - 0.5) + r["width"])
            g["fav"], g["spread"] = m["team"], m["line"]
    return games


def nfl_line_leg(a, g, kind, team, yes):
    """The game-line leg nearest even money. A spread or a winner: `team` covering or
    winning (Yes on its own market; covering is also No on the other team's "wins by
    over"). A total or `team`'s total: the Over when yes, else the Under."""
    half, opts = " 1H" if kind.startswith("h1") else "", []
    for r in g.get(kind, []):
        if "p" not in r:
            continue
        if kind.endswith("cover"):
            y = r["team"] == team
            text = f"{team} {'-' if y else '+'}{r['line']:g}{half}"
        elif kind.endswith("win"):
            if r["team"] != team:
                continue
            y, text = True, f"{team}{half} moneyline"
        elif kind == "tt":
            if r["team"] != team:
                continue
            y, text = yes, f"{team} team total {'Over' if yes else 'Under'} {r['line']:g}"
        else:
            y, text = yes, f"{'Over' if yes else 'Under'} {r['line']:g}{half}"
        pr = r["p"] if y else r.get("q", 1 - r["p"])   # a No leg: the No's own fair value (nfl_games)
        if a.lo <= pr <= a.hi:
            L = {"stat": kind, "side": "over" if y else "under", "yes": y, "line": r["line"], "p": pr, "fair": sgp.american(pr),
                 "width": r["width"], "id": r["ticker"], "event": r["event"], "src": r["src"], "fvb": r.get("fvb") or [], "text": text}
            if r.get("nv") and r["nv"][0 if y else 1]:
                L["nv"] = r["nv"][0 if y else 1]
            ex_side(L, r, y)
            opts.append(L)
    return min(opts, key=lambda L: abs(L["p"] - 0.5) + L["width"]) if opts else None


def nflline_candidates(a):
    """NFL prop + game line (--league nflline), the Novig NFL board's slips across a prop and a line:
    a player's milestone with a game line on the side that goes with it, and his Under (No on the
    same milestone) with the line's other side. The lines (scan.LINE_TYPES): the game total, his
    team's spread, moneyline and team total, and the first half's total, spread and winner. The r
    is scan.line_r's: league-wide for his position and targets or carries a game, and, with a
    spread or moneyline, for his team's side of today's spread (favoured by 3.5 or more, an
    underdog by 3.5 or more, or between). Asked where |r| is at least --line-r: his --per
    highest over the total, the spread and his team total, and his best with each kind of line.

    Kalshi lists "X wins", "X wins by over 7.5", "over 44.5 points" and "X over 24.5 points", and
    the same for the first half: the other team covering and an Under are No legs on those
    markets; the other team winning is Yes on its own market. A line leg is priced by the one rule
    for a game line (nfl_games: Novig's book on the same line and this book's own) and is the one nearest
    even money, inside --lo to --hi."""
    people, d = nfl_legs(a)
    S, vol = json.load(open(scan.STACK_DATA)), nfl_vol(d)
    games = nfl_games(a)
    line_leg = lambda g, kind, team, yes: nfl_line_leg(a, g, kind, team, yes)   # noqa: E731

    out = []
    for p, info, legs in people:
        g, me = games.get(info["game"]), p.get("team_abbr")
        if not g or len(g["teams"]) != 2 or me not in g["teams"] or not BOOK.nfl_on_team(p, info):
            continue   # no lines on his game, or he has changed teams since the data was built
        them = next(t for t in g["teams"] if t != me)
        info["starts"] = g["starts"]
        side = None if "fav" not in g else scan.nfl_side(g["spread"], g["fav"] == me)

        def lleg(_p, line, way, g=g, me=me, them=them):   # his team's side when way > 0, the other's when < 0 (nfl_line_leg)
            sided = line.endswith("cover") or line.endswith("win")
            return line_leg(g, line, (me if way > 0 else them) if sided else me, way > 0)
        out += nfl_prop_lines(p, {s: v[0]["line"] for s, v in legs.items()}, lambda s, q, legs=legs: legs[s][0 if q > 0 else 1],
                              lleg, side, S, vol, a,
                              lambda lp, lb, r, line, p=p, info=info: nfl_row(a, p, info, lp, lb, r, line, line=line, role=True))
    out.sort(key=nfl_order)
    return (out[:a.max] if a.max else out), d


# Every kind the board reads (Polymarket lists them all; Kalshi the first quarter's and half's and the first TD team):
# each period's winner, spread and total (q1-q4, h1, h2), the team to score first, and a team's own lines (POINTS:
# its first-half, second-half and game points, its touchdowns, offensive yards and field goals). The second half and
# a team's game lines count overtime, as Polymarket settles them.
NFL_Q1_PERIODS = {"q1": "1Q", "q2": "2Q", "q3": "3Q", "q4": "4Q", "h1": "1H", "h2": "2H"}
NFL_Q1_THREE = tuple(f"{p}win" for p in NFL_Q1_PERIODS) + ("ftd", "ml", "h1ml")   # a team, or TIE / NONE
# ml: the game's moneyline; h1ml: the first half's two-way moneyline (a tied half no bet: ProphetX's, Novig's). Each
# book's first-half leg is the one it lists: Kalshi's and Polymarket's h1win (a tied half loses), ProphetX's h1ml
# (Max, 12-9: "add it everywhere, all books. some MLs push, some are 3 way"). Their r's with ml are nflverse's,
# a push left out on the two-way one (scripts/nfl_q1_td_correlations.py).
NFL_Q1_COVER = tuple(f"{p}cov" for p in NFL_Q1_PERIODS)
NFL_Q1_TOTAL = tuple(f"{p}tot" for p in NFL_Q1_PERIODS)
NFL_Q1_POINTS = {"h1tt": "1H {} {:g}", "h2tt": "2H {} {:g}", "tt": "{} {:g} pts", "tds": "{} {:g} TDs", "oyds": "{} {:g} yds", "fgs": "{} {:g} FGs"}
NFL_Q1_DATA = os.path.join(os.path.dirname(scan.STACK_DATA), "nfl_q1_td.json")   # scripts/nfl_q1_td_correlations.py
NFL_Q1_CODE = {"JAC": "JAX", "WAS": "WSH", "LA": "LAR"}   # either book's team code -> one code, for matching the two books' games
# The pairs asked are the data file's (scripts/nfl_q1_td_correlations.py, `pairs`) at r NFL_Q1_MIN_R up to
# NFL_Q1_MAX_R: the same team's two legs (each for that team: it wins, covers, goes Over, scores first; two of its own
# lines also Under + Under), and the game's totals with each other or with a team's line, Over + Over and Under +
# Under. A period's winner with its own spread (one bet) is not fitted; team touchdowns with team points (0.94) is over
# the ceiling, the same bet twice. The floor is rules.py's game_r, 0 since 12-8 (Max: "Just don't want to miss plays
# like this where correlation is .04 or something but priced way off"): it was 0.30, under which a total with a team
# winning (r about 0) fell. A pair measured under 0 is still not asked. A pair with one of a team's props (NFL_Q1_PROPS:
# touchdowns, yards, field goals) is a prop with a game line, asked from q1_prop_r (0.30).
NFL_Q1_MIN_R, NFL_Q1_MAX_R = rules.get(None, "nfl", "game_r"), rules.get(None, "nfl", "q1_max_r")   # 0, 0.90 (rules.py)
NFL_Q1_PROPS, NFL_Q1_PROP_R = ("tds", "oyds", "fgs"), rules.get(None, "nfl", "q1_prop_r")


def nflq1_floor(k):
    """The least r the pair kind k ("q1win+ftd") is asked at: game_r for two game lines, q1_prop_r with a team prop."""
    return NFL_Q1_PROP_R if any(x in NFL_Q1_PROPS for x in k.split("+")) else NFL_Q1_MIN_R
NFL_Q1_PER_GAME = rules.get(None, "nfl", "q1_per")   # 0: every slip a game (40 until 12-8, the most lift first; rules.py)
NFL_Q1_BAND = (rules.get(None, "nfl", "q1_lo"), rules.get(None, "nfl", "q1_hi"))   # (0.30, 0.70): a spread or total leg is the line nearest even money inside this (rules.py)


def q1_code(t):
    return NFL_Q1_CODE.get(t, t)


def q1_teams(g):
    """The game's two teams by NFL_Q1_CODE, or None."""
    ts = set()
    for k, rows in g.items():
        if k == "starts":
            continue
        for key in rows:
            t = key if k in NFL_Q1_THREE else key[0] if isinstance(key, tuple) else None
            if t and t not in ("TIE", "NONE"):
                ts.add(q1_code(t))
    return frozenset(ts) if len(ts) == 2 else None


def q1_norm(kind, key):
    """A row's key with the team code made one (the two books' rows are matched on it)."""
    return q1_code(key) if kind in NFL_Q1_THREE else (q1_code(key[0]), key[1]) if isinstance(key, tuple) else key


def q1_price(a, books, mine, other, yes, nv=None, names=None, kind=None, px=None):
    """(chance, width, src) of a Yes (or, yes False, a No) on a market, by the one rule for a game line
    (book_util.line_fair): this exchange's book and the other's, each inside --kalshi-spread and devigged worst case,
    each weighed by its size over its width (Max, 12-7: "can you use the FV of the 2 books
    combined at least?"; 12-8, "One app. One rule"; 12-9, the rule a prop is priced by). nv: Novig's book on the
    market's Yes (q1_novig: a first half's spread, total or team total; it lists no quarter), inside --max-spread.
    px: ProphetX's book on it off its live feed (q1_px; 12-24), ("prophetx", bid, ask, size) or None.
    None where no book is tight. names, a list, is given the books counted (the leg's fvb)."""
    f = line_fair([nv] + [(b, x["bid"], x["ask"], x.get("size")) if x else None for b, x in zip(books or BOOK.nfl_q1_books, (mine, other))] + [px],
                  getattr(a, "max_spread", 0.0) if nv else 0.0, book_util.ftd_spread(kind, a.kalshi_spread), names)
    if not f:
        return None
    return f[0 if yes else 1], f[2], f[3]


Q1_NOVIG = {"SPREAD_1H": "h1cov", "TOTAL_1H": "h1tot", "TEAM_TOTAL_1H": "h1tt", "MONEY": "ml", "MONEY_1H": "h1ml"}


def q1_novig(a):
    """Novig's books on the NFL's first-half lines, for q1_price (Max, 12-9: "All FVs should be the same way"; the 1Q /
    1H board was Kalshi's and Polymarket's books alone): {the game's two team codes (NFL_Q1_CODE's): {(kind, the
    row's key as q1_norm has it): (Novig's book on the Yes (scan.nv_side), its Yes outcome id, its No's)}}. Novig
    lists the first half's spread, total and each team's total two-way (its catalog, 12-9); no quarter, no first
    touchdown, and its first-half moneyline has two outcomes where the exchanges' winner has a tie, so that is not
    read. Where Novig can't be read: its lines as last read, under 20 minutes old (nv_catalog), else {}: the legs are the
    exchanges' alone."""
    out, by = {}, {}
    try:
        for m in nv_catalog({"league": "NFL", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(Q1_NOVIG)}):
            by.setdefault(m["eventId"], []).append(m)
    except (SystemExit, Exception) as e:  # noqa: BLE001
        print(f"Novig's first-half lines were not read ({type(e).__name__}: {e})", file=sys.stderr)
        return out
    for ms in by.values():
        sub = {o.get("subjectId"): q1_code(str(o.get("name") or "?").split()[0]) for m in ms if m["marketType"] == "MONEY" for o in m.get("outcomes") or []}
        if len(set(sub.values())) != 2:
            continue
        book = out.setdefault(frozenset(sub.values()), {})
        for m in ms:
            kind, t = Q1_NOVIG.get(m["marketType"]), scan.two_way(m)
            if not kind or not t:
                continue
            if kind == "h1cov":   # "CHI -14.5" is "Chicago wins the half by over 14.5"
                for i, n in enumerate(t["names"]):
                    x = re.match(r"(\S+) -(\d+(?:\.\d+)?)$", n)
                    if x:
                        book[(kind, (q1_code(x.group(1)), float(x.group(2))))] = (scan.nv_side(t, i), t["ids"][i], t["ids"][1 - i])
            elif kind in ("ml", "h1ml"):   # a team's winner, two-way (Novig's: a tie no bet), keyed by team
                for i, o in enumerate(m["outcomes"]):
                    tm = sub.get(o.get("subjectId")) or q1_code(str(o.get("name") or "?").split()[0])
                    book[(kind, tm)] = (scan.nv_side(t, i), t["ids"][i], t["ids"][1 - i])
            elif kind == "h1tt":
                tm = sub.get(m["outcomes"][0].get("subjectId"))
                if tm:
                    book[(kind, (tm, t["strike"]))] = (scan.nv_side(t, 0), t["ids"][0], t["ids"][1])
            else:
                book[(kind, t["strike"])] = (scan.nv_side(t, 0), t["ids"][0], t["ids"][1])
    return out


def q1_px(a):
    """ProphetX's NFL quarter and half markets for q1_options' third book (Max, 12-24: "Let's add prophetX to FVs"):
    {the game's two team codes: its rows (scan_prophetx.px_q1_rows' shape)}. {} while its live feed is down: a row's
    book is the feed's or nothing."""
    try:
        import live_books
        import scan_prophetx as X
        if live_books._live("prophetx") is None:
            return {}
        got = X.px_q1_rows(a, books=False)
        return {k: g for k, g in ((q1_teams(g), g) for g in got.values()) if k}
    except (SystemExit, Exception) as e:  # noqa: BLE001  the other two books alone, as before
        print(f"ProphetX's quarter and half markets were not read ({type(e).__name__}: {e})", file=sys.stderr)
        return {}


def q1_two_way(g):
    """g with a first-half two-way moneyline ("h1ml": a tied half no bet) worked out of its three-way winner (h1win:
    Kalshi's and Polymarket's) where it has none: a team's chance over one less the tie's, its bid and ask each
    (12-9). This is the book ProphetX's two-way leg is priced off; a row made here has no ticker and is never asked."""
    w = g.get("h1win") or {}
    if g.get("h1ml") or len([k for k in w if k not in ("TIE", "NONE")]) != 2:
        return g
    mid = lambda r: (r["bid"] + r["ask"]) / 2 if r and r.get("bid") is not None and r.get("ask") is not None else None   # noqa: E731
    teams = [k for k in w if k not in ("TIE", "NONE")]
    tie = mid(w.get("TIE"))
    if tie is None:
        ms = [mid(w[t]) for t in teams]
        tie = None if None in ms else max(0.0, 1 - sum(ms))
    if tie is None or not 0 <= tie < 0.5:
        return g
    out = {}
    for t in teams:
        r = w[t]
        if r.get("bid") is None or r.get("ask") is None:
            continue
        # (each keeps the top of its book, scaled the same way: the 5c rule is judged on it, depth.width)
        out[t] = {"ticker": None, "event": r.get("event"), "bid": depth.Px(r["bid"] / (1 - tie), depth.top(r["bid"]) / (1 - tie)),
                  "ask": depth.Px(min(0.99, r["ask"] / (1 - tie)), min(0.99, depth.top(r["ask"]) / (1 - tie))),
                  "size": r.get("size")}
    return {**g, "h1ml": out} if out else g


def q1_options(a, kind, team, them, g, o, books=None, over=True, nv=None, px=None):
    """The legs of one kind on this book's markets, each priced (q1_price), for `team` (a total: the game's, Over or
    Under by `over`; a team's first-half points: Over or Under by `over`). A winner or first touchdown is one leg; a
    spread or a points line is the one line nearest even money inside NFL_Q1_BAND (a whole number is left out: it
    can push). nv: Novig's books on this game's first-half lines (q1_novig's, for the game). A leg priced with
    Novig's book carries its outcome id (nv), and on Kalshi's and Polymarket's boards the other exchange's market
    (ex), so the one-minute refresh reads the same books. px: ProphetX's rows of this game (q1_px)."""
    import game_lines
    rows, orows = g.get(kind, {}), {q1_norm(kind, k): v for k, v in o.get(kind, {}).items()}
    prows = {q1_norm(kind, k): v for k, v in (px or {}).get(kind, {}).items()}
    half = NFL_Q1_PERIODS.get(kind[:2], "")
    opts = []

    def add(key, yes, text, line, side="over"):
        r = rows.get(key)
        if not r or not r.get("ticker"):
            return
        n, orow = (nv or {}).get((kind, q1_norm(kind, key))), orows.get(q1_norm(kind, key))
        names = []
        prow = prows.get(q1_norm(kind, key))
        pb = game_lines.feed_book("prophetx", prow) if prow else None
        f = q1_price(a, books, r, orow, yes, n and n[0], names, kind, pb and ("prophetx",) + pb)   # (the first TD: a book up to 10c, book_util.FTD_SPREAD)
        if not f or not 0 < f[0] < 1:
            return
        L = {"stat": kind, "side": side, "yes": yes, "line": line, "p": f[0], "fair": sgp.american(f[0]), "width": f[1],
             "id": r["ticker"], "event": r["event"], "src": f[2], "fvb": names, "text": text}
        if n and n[1 if yes else 2]:
            L["nv"] = n[1 if yes else 2]
        # the other exchange's market, with or without Novig's (a quarter, the first TD: Novig lists neither), so the
        # one-minute refresh reads both books off their feeds (legFair keys such a leg by its Kalshi ticker; 12-12)
        ob = (books or BOOK.nfl_q1_books)[1]
        if orow and orow.get("ticker") and BOOK.name in ("kalshi", "polymarket") and ob in ("kalshi", "polymarket"):
            L["ex"] = {ob: game_lines.feed_id(ob, orow, yes)}
        if BOOK.name == "prophetx":   # ProphetX's board: both the books its row was priced off (12-24), or the refresh read one alone
            for b, t in (("kalshi", (orow or {}).get("ticker")), ("polymarket", r.get("pm"))):
                if t:
                    L.setdefault("ex", {})[b] = game_lines.feed_id(b, {"ticker": t}, yes)
        if pb:
            L.setdefault("ex", {})["prophetx"] = game_lines.feed_id("prophetx", prow, yes)
        opts.append(L)
    if kind == "ftd":
        add(team, True, f"{team} scores first TD", 0.0)
    elif kind == "ml":
        add(team, True, f"{team} ML", 0.0)
    elif kind == "h1ml":
        add(team, True, f"{team} 1H ML", 0.0)
    elif kind in NFL_Q1_THREE:
        add(team, True, f"{team} wins {half}", 0.0)
    elif kind in NFL_Q1_COVER:
        for (t, ln) in rows:
            if float(ln).is_integer():
                continue
            if t == team:   # it wins by over the line: Yes
                add((t, ln), True, f"{team} -{ln:g} {half}", -ln)
            elif t == them:   # the other team doesn't: No on its market, this team +line
                add((t, ln), False, f"{team} +{ln:g} {half}", ln)
    else:   # points: a team's own line, or a quarter's or half's total
        for k in rows:
            t, ln = k if isinstance(k, tuple) else (None, k)
            if (kind in NFL_Q1_POINTS and t != team) or float(ln).is_integer():
                continue
            word = "Over" if over else "Under"
            text = (f"{team} {NFL_Q1_POINTS[kind].format(word, ln)}" if kind in ("h1tt", "h2tt")   # "SEA 1H Over 14.5"
                    else NFL_Q1_POINTS[kind].format(f"{team} {word}", ln) if kind in NFL_Q1_POINTS   # "SEA Over 2.5 TDs"
                    else f"{half} {word} {ln:g}")   # "1Q Over 7.5"
            add(k, over, text, ln, "over" if over else "under")
    if kind in NFL_Q1_THREE:
        return opts[:1]
    lo, hi = NFL_Q1_BAND
    opts = [L for L in opts if lo <= L["p"] <= hi]
    return [min(opts, key=lambda L: abs(L["p"] - 0.5) + L["width"])] if opts else []


def nflq1_candidates(a, rows=None, other_rows=None, books=None):
    """NFL quarters, halves and team lines (--league nflq1): on each game, every pair of the data file's at r
    NFL_Q1_MIN_R to NFL_Q1_MAX_R (see NFL_Q1_POINTS), each team's and the game's totals, Over + Over and Under + Under,
    the NFL_Q1_PER_GAME with the most lift, as this book's combos (Kalshi's here; Polymarket's in its scan,
    which puts its own markets in BOOK.nfl_q1_rows). The first one asked (Max, 12-7) was a team winning the first quarter
    with the same team scoring the game's first touchdown.

    Each pair's r is nflverse's, over every game since 2016 (scripts/nfl_q1_td_correlations.py, `pairs`): the rows
    grouped by the closing spread and total, and a spread or points leg cut at the line nearest even money in its
    group, the line a leg here is read at. A pair under its floor (nflq1_floor: NFL_Q1_MIN_R for two game lines,
    NFL_Q1_PROP_R with a team's props), or one the data file has no r for, is not asked. A tied quarter or half loses a winner leg; a defensive or return touchdown is its team's.

    Each leg's fair value is the exchanges' own (q1_price): Kalshi's and Polymarket's books on it by the one rule for
    a game line (book_util.line_fair), and Novig's on a first half's spread, total or team total (q1_novig). rows, other_rows, books: this
    book's reader, the other's, and their names, where not the module's (q1_again)."""
    T = json.load(open(NFL_Q1_DATA))
    R = dict(T.get("pairs") or {})
    R.setdefault("q1win+ftd", T.get("r"))
    R = {k: r for k, r in R.items() if r is not None and nflq1_floor(k) <= r <= NFL_Q1_MAX_R and k.count("+") == 1}
    tot_pairs = [tuple(k.split("+")) for k in R if any(x in NFL_Q1_TOTAL for x in k.split("+"))]
    team_pairs = [tuple(k.split("+")) for k in R if not any(x in NFL_Q1_TOTAL for x in k.split("+"))]
    games = (rows or BOOK.nfl_q1_rows)(a)
    other = {}
    try:
        for g in (other_rows or BOOK.nfl_q1_other)(a).values():
            k = q1_teams(g)
            if k:
                other[k] = g
    except (SystemExit, Exception) as e:  # noqa: BLE001  this book's own markets alone
        print(f"The other exchange's quarter and half markets were not read ({type(e).__name__}: {e})", file=sys.stderr)
    nvall, pxall = q1_novig(a), q1_px(a)
    out = []

    def slip(code, g, ls, r, shape, player, who):
        j = sgp.joint(r, ls[0]["p"], ls[1]["p"])
        return {"key": ",".join(L["id"] + ("" if L["yes"] else ":n") for L in ls), "tier": 1, "player": player, "id": f"{code}:{who}",
                "team": who, "starts": g["starts"], "legs": [dict(L) for L in ls], "label": " · ".join(L["text"] for L in ls), "r": r, "j": j,
                "forced": False, "devig_r": sgp.devig_r(j, ls[0]["p"], ls[1]["p"]), "book": "kalshi", "event": code, "kind": "game",
                "shape": "nfl:" + shape, "game": game, "games": T.get("games"), "legs_x": 1 / (ls[0]["p"] * ls[1]["p"]),
                "rough": any(L["width"] > a.max_spread + 1e-9 for L in ls)}
    for code, g in games.items():
        k = q1_teams(g)
        if not k:
            continue
        o, nv, px = q1_two_way(other.get(k, {})), nvall.get(k), pxall.get(k)
        teams = sorted({key if kd in NFL_Q1_THREE else key[0] for kd in g if kd != "starts" for key in g[kd]
                        if (kd in NFL_Q1_THREE and key not in ("TIE", "NONE")) or isinstance(key, tuple)})
        if len(teams) != 2:
            continue
        up = code.upper()
        away, home = sorted(teams, key=lambda t: up.find(t) if t in up else 99)   # Kalshi's code and Polymarket's slug: away then home
        game = f"{away} @ {home}"
        mine = []
        for t in teams:
            them = home if t == away else away
            for over in (True, False):   # Under + Under: two of the team's own lines only
                legs = {}
                for x, y in team_pairs:
                    if not over and not (x in NFL_Q1_POINTS and y in NFL_Q1_POINTS):
                        continue
                    for kd in (x, y):
                        if kd not in legs:
                            legs[kd] = q1_options(a, kd, t, them, g, o, books, over, nv, px)
                    if legs[x] and legs[y]:
                        mine.append(slip(code, g, [legs[x][0], legs[y][0]], R[f"{x}+{y}"], f"{x}+{y}", f"{t} vs {them}", t))
        for over in (True, False):
            for x, y in tot_pairs:
                for t in (teams if x in NFL_Q1_POINTS or y in NFL_Q1_POINTS else (None,)):
                    them = (home if t == away else away) if t else None
                    lx = q1_options(a, x, t, them, g, o, books, over, nv, px)
                    ly = q1_options(a, y, t, them, g, o, books, over, nv, px)
                    if lx and ly:
                        mine.append(slip(code, g, [lx[0], ly[0]], R[f"{x}+{y}"], f"{x}+{y}", f"{t} vs {them}" if t else game, t or "game"))
        mine.sort(key=lambda c: -c["j"] * c["legs_x"])
        out += mine if getattr(a, "q1_all", False) else top(mine, NFL_Q1_PER_GAME)   # q1_again: every slip, to find its own
    # soonest game first; within a game, the most lift over unrelated legs first
    out.sort(key=lambda c: (c["starts"], -c["j"] * c["legs_x"]))
    return (out[:a.max] if a.max else out), {"generated_at": T.get("generated_at") or ""}


# ---------------------------------------------------------------- moved from scan.py (12-8)
# Builders every book's NBA boards ran from scan.py: the game-line shapes (scan.nba_team_candidates, nbagame_candidates)
# and Steals + Blocks' pairs and three legs (scan.stock_candidates, stock_candidates). Moved as they were.

# Slips across one game's own lines: the six that came nearest fair of the 33
# asked on three games (11-13), and the underdog's team total with the game
# total (Max, 12-4: Over 224.5 + DAL team total Over 107.5 at 3.37x on Novig,
# "never popped up on scanner"; fair +145 at r 0.79, +37%). (shape in the data, its legs.)
NBA_GAME_SHAPES = (("fav_tt_over+dog_tt_over", (("tt", "fav", "over"), ("tt", "dog", "over"))),
                   ("fav_tt_under+dog_tt_under", (("tt", "fav", "under"), ("tt", "dog", "under"))),
                   ("fav_tt_over+over", (("tt", "fav", "over"), ("tot", None, "over"))),
                   ("fav_tt_under+under", (("tt", "fav", "under"), ("tot", None, "under"))),
                   ("dog_tt_over+over", (("tt", "dog", "over"), ("tot", None, "over"))),
                   ("dog_tt_under+under", (("tt", "dog", "under"), ("tot", None, "under"))),
                   ("dog_ml+under", (("ml", "dog", "over"), ("tot", None, "under"))),
                   ("fav_1h_ml+fav_ml", (("h1ml", "fav", "over"), ("ml", "fav", "over"))))
def nba_shape_legs(shape):
    """The legs of a shape as nba_line_correlations.json names it ("fav_tt_over+over", "dog_1h_cover+dog_cover",
    "1h_under+under", "fav_ml+fav_tt_over", "fav_1q_win+fav_ml", "1q_over+over"): ((stat, "fav" | "dog" | None, side),
    ...), or None for a part it can't read. 1h / 1q in front: the first half's / quarter's (stat h1... / q1...; a team's
    first-half points, "fav_1h_tt_over", is h1tt since 12-17: Max, "use nba and cfb 1h team totals"). "ml"
    is a two-way winner (the first half's: a tie no bet), "win" a period's three-way one (a tie loses: Kalshi's)."""
    out = []
    for part in shape.split("+"):
        bits = part.split("_")
        whose = bits.pop(0) if bits[0] in ("fav", "dog") else None
        h1 = {"1h": "h1", "1q": "q1"}.get(bits[0], "")
        bits = bits[1:] if h1 else bits
        if bits == ["tt", "over"] or bits == ["tt", "under"]:
            if h1 == "q1" or not whose:
                return None
            out.append((h1 + "tt", whose, bits[1]))   # h1tt: a team's first-half points (12-17)
        elif bits in (["over"], ["under"]) and not whose:
            out.append((h1 + "tot", None, bits[0]))
        elif (bits == ["cover"] or (bits == ["ml"] and h1 != "q1") or (bits == ["win"] and h1)) and whose:
            out.append((h1 + bits[0], whose, "over"))
        else:
            return None
    return tuple(out)


def nba_shapes(T):
    """[(shape, legs)]: NBA_GAME_SHAPES, and every other shape the data measures at r scan.NBA_SHAPE_R (0) or more (Max, 12-4:
    "We have 20,000 scans a week now so we can look for more. Wider net"): a team's total with its cover, moneyline or
    the other team's, the first half's with the game's."""
    out, seen = list(NBA_GAME_SHAPES), {s for s, _ in NBA_GAME_SHAPES}
    for shape, v in T["shapes"].items():
        legs = nba_shape_legs(shape)
        if shape not in seen and legs and v["all"]["r"] >= scan.NBA_SHAPE_R:
            out.append((shape, legs))
    return out


def nba_period_shape(ks):
    """Whether a shape's legs (nba_shape_legs) hold a first quarter's line or a first half's winner (NBA_PERIOD_KINDS:
    stats q1win, q1cover, q1over, h1win, h1ml). Not the first half's spread or total, which came before those."""
    return any(k[0].startswith("q1") or k[0] in ("h1win", "h1ml") for k in ks)


GAME_NEAR = rules.get(None, "nba", "game_near")   # 0.13: a game-line leg within this of 50% (rules.py; scan.nba_pick too)


# Shapes a book no longer asks (Max, 12-15: "Some of the game line ones are really good. How can we cut down on those but
# still keep good ones", then "Can't you look into the data and do this. You have my permission"). Each made 50 or more
# slips on that book in the 30 days to 12-15 and none showed +3% at any reading (the [shapes] lines in the server's log,
# scanDb.shapeStats). A shape that made even one +3% play stays, but for Kalshi's marked below (12-16). Slips in the 30 days.
NBA_SHAPE_DROP = {
    "novig": {"1h_over+dog_tt_over": 447, "dog_1h_cover+dog_tt_over": 484, "dog_1h_cover+fav_tt_under": 458,
              "dog_1h_cover+under": 660, "dog_1h_ml+dog_cover": 117, "dog_1h_ml+dog_tt_over": 136, "dog_1h_ml+under": 160,
              "fav_1h_ml+1h_over": 119, "fav_1h_ml+dog_tt_under": 138, "fav_1h_ml+fav_cover": 116, "fav_1h_ml+over": 157},
    "kalshi": {"1q_under+under": 153, "dog_1h_win+dog_cover": 117, "dog_1h_win+dog_tt_over": 70, "dog_1h_win+fav_tt_under": 72,
               "dog_1q_cover+dog_1h_cover": 124, "dog_1q_cover+dog_1h_win": 58, "dog_1q_cover+dog_ml": 54,
               "dog_1q_cover+fav_tt_under": 86, "dog_1q_cover+under": 61, "dog_1q_win+dog_1h_cover": 68,
               "dog_ml+dog_tt_over": 158, "fav_1h_cover+fav_cover": 345, "fav_1h_cover+fav_tt_over": 207,
               "fav_1h_win+fav_cover": 119, "fav_1q_cover+fav_1h_cover": 144, "fav_1q_cover+fav_1h_win": 61,
               "fav_1q_cover+fav_ml": 59, "fav_1q_cover+fav_tt_over": 91, "fav_1q_win+fav_1h_cover": 70,
               "fav_1q_win+fav_cover": 80,
               # 12-16 (Max: "This seems like a lot of scans", "See which ones we can remove", "Remove the nevers"), the
               # 30 days to 12-16. None at +3% at any reading:
               "dog_1q_win+dog_1h_win": 51, "dog_1q_win+fav_tt_under": 85, "dog_1q_win+over": 55, "dog_1q_win+under": 39,
               "fav_1q_win+fav_1h_win": 55, "fav_1q_win+fav_ml": 54, "fav_1q_win+fav_tt_over": 86, "fav_1q_win+under": 86,
               # The same day, the shapes of the list Max was shown (none at +3% at its last reading before the start in
               # six days) that the 30 days have next to nothing on: none at +8% at any reading, under 2.5% of the
               # slips at +3% (5 of 566, 4 of 195, 2 of 114, 3 of 203, 2 of 130, 1 of 48, 2 of 213, 1 of 130, 1 of 55;
               # the best +5.5%). The one place a shape with a +3% play is off.
               "fav_cover+fav_tt_over": 566, "fav_ml+fav_tt_over": 195, "fav_1h_win+fav_tt_over": 114,
               "dog_1q_cover+dog_cover": 203, "dog_1q_win+dog_cover": 130, "dog_1q_win+dog_ml": 48,
               "dog_1h_cover+under": 213, "fav_1q_cover+over": 130, "fav_1h_win+fav_ml": 55,
               # (The 1Q total Over with a team total Over, 1q_over+fav_tt_over and 1q_over+dog_tt_over, was off for an
               # hour on 12-16, Max: "And the q1 total + team total Over", and put back the same evening, "Whatever you
               # think is best": 23 of 223 and 19 of 225 at +3% at some reading in the 30 days, 12 and 6 at +8%.)
               # 12-19 (Max: "We [ran] out of scans. See what we can cut for next week", then "Whatever you think is
               # best"), the 30 days to 12-18 ([shapes] in the log): Kalshi's Under side of the game lines. None at +8%
               # at any reading in the 30 days (4,059 slips):
               "fav_1q_win+1h_under": 121, "fav_1h_win+dog_tt_under": 151, "dog_ml+fav_tt_under": 229,
               "fav_1h_cover+over": 326, "dog_1q_cover+dog_tt_over": 249, "dog_1q_win+1q_under": 118,
               "dog_1q_win+dog_tt_over": 133, "dog_1h_cover+dog_tt_over": 420, "dog_1h_cover+fav_tt_under": 410,
               "dog_1h_win+1h_under": 112, "dog_1h_win+under": 154, "1q_under+dog_1h_win": 105,
               "1q_under+dog_tt_under": 314, "1q_under+fav_tt_under": 328, "dog_1h_cover+1h_under": 307,
               "1h_under+under": 582,
               # and under 1% of their slips at +8% (5,518 slips, 28 at +8%; the 64 shapes left had 554):
               "dog_cover+fav_tt_under": 705, "1h_under+fav_tt_under": 497, "fav_1h_cover+dog_tt_under": 409,
               "1h_under+dog_cover": 331, "1q_under+dog_cover": 308, "dog_1h_cover+dog_cover": 535,
               "1h_under+dog_tt_under": 484, "dog_cover+dog_tt_over": 722, "fav_1q_cover+dog_tt_under": 254,
               "1q_under+1h_under": 361, "dog_tt_under+under": 696, "fav_ml+dog_tt_under": 216, "1q_under+dog_ml": 101,
               # 12-24 (Max: "Can you look at the ones that don't ever end up EV", then "Yes. Do both"): none at +3% at
               # the last price before the start in the 14 days to 12-23 (0 of 237, best -1.2%; 0 of 100, best +0.3%).
               # At any reading in the 30 days to 12-24 they had 4 of 272 and 3 of 115.
               "fav_1q_win+dog_tt_under": 272, "dog_1h_win+dog_ml": 115},
    "polymarket": {"1h_over+over": 60, "dog_tt_over+over": 87, "dog_tt_under+under": 94},
    "prophetx": {"1h_under+under": 335, "dog_1h_ml+dog_cover": 54, "dog_cover+under": 102, "fav_cover+over": 105},
}


def nba_game_shapes(g, T, per_leg, book=None):
    """[(shape, [leg, leg], r, games behind r)]: the nba_shapes slips across one game's own lines, every book's board
    alike (the Novig NBA Team board; nbagame_candidates for Kalshi, Polymarket and ProphetX).
    g: {"spread", "legs": {(stat, "fav" | "dog" | None, side): [leg]}}, each leg with "p" and "width". Each leg is
    one of its kind's per_leg lines nearest 50/50 (within GAME_NEAR, 13 points; a moneyline the only one; per_leg 0, every
    book's since 12-8: every line within the 13 points), every pairing of them; r the shape's measured r for the game's size of spread (nba_line_correlations.json), the band's own only
    where it is a real difference; a first-quarter or first-half-winner shape (nba_period_shape) the lower of the two."""
    def near(k):
        v = [L for L in g["legs"].get(k, []) if "ml" in k[0] or "win" in k[0] or abs(L["p"] - 0.5) <= near_even]
        return top(sorted(v, key=lambda L: abs(L["p"] - 0.5) + L["width"]), per_leg)
    # book: whose board (rules.py game_near: 9 points on Novig, Polymarket and ProphetX since 12-15, 13 on Kalshi; and
    # NBA_SHAPE_DROP). None: the shared 13 points and every shape.
    near_even = rules.get(book, "nba", "game_near") if book else GAME_NEAR
    drop = NBA_SHAPE_DROP.get(book, {})
    band = next((i for i, (lo, hi) in enumerate(T["buckets"]) if lo <= g["spread"] < hi), None)
    out = []
    for shape, ks in nba_shapes(T):
        if shape in drop:
            continue
        v = T["shapes"].get(shape)
        opts = [near(k) for k in ks]
        if not v or not all(opts):
            continue
        m = v["by_spread"][band] if band is not None else None
        if m and m["n"] >= scan.NBA_MIN_GAMES and nba_period_shape(ks):
            # A first quarter's or half's winner, spread or total (12-9, a review finding; Max: "Whatever you think"):
            # the lower of every game's r and the band's own. Both legs go the same way, so the lower r is the lower
            # chance. Every game's r runs over the band's on these (a first-quarter lead and the game go to the better
            # team, more so the bigger the spread, and pooling every spread counts that as the two going together:
            # fav_1q_win+fav_ml 0.401 on every game, 0.329 on the 1,469 at a spread of 4 to 8, 2.5% too generous at a
            # 55% and a 70% leg), and the rule below never takes the band's: its error on a band's games is wider
            # than the difference.
            m = m if m["r"] < v["all"]["r"] else v["all"]
        # Every other shape, as before: a spread band's own r only where it is a real difference (see cfb_candidates).
        elif not (m and m["n"] >= scan.NBA_MIN_GAMES and not m["r_lo"] <= v["all"]["r"] <= m["r_hi"]):
            m = v["all"]
        for ls in itertools.product(*opts):
            # the underdog's moneyline under dog_min, whichever leg it is: the floor was read on a shape that began
            # with it alone, and the first-quarter and first-half shapes with it second (dog_1q_win+dog_ml...) went by
            if any(k[0] == "ml" and k[1] == "dog" and L["p"] < scan.CFB_MIN_DOG for k, L in zip(ks, ls)):
                continue
            out.append((shape, list(ls), m["r"], m["n"]))
    return out


STOCK_WITH = ("pts", "reb", "ast", "tpm", "pra")
# A big man's points + rebounds + blocks (Max, 12-1: "bigs rebounds / points / blocks would be a good pair").
# Fitted on every other game and checked on the rest (34 bigs at 0.7+ blocks a game, each at his median points
# and rebounds lines): all three hit 1.29 times as often as unrelated legs at 1+ blocks and 1.32 at 2+, and
# 1.02 and 0.98 times the three-way joint of the three pair r's (points + rebounds 0.34, blocks with each
# 0.13 and 0.17). The joint is cut 3%, so the 2+ slips are not priced over what they hit.
STOCK_TRI_FIX = 0.97


def stock_trios(d, by, p, stocks, others):
    """A big man's points + rebounds + blocks slips, as (the three pair r's, [points, rebounds, blocks
    legs]): one for each of his blocks lines with a fair value, the points and rebounds legs his first
    (main line; on Kalshi the milestone beside it). Only for scan.big(p), and only where no pair of the
    three has a negative r."""
    if not scan.big(p) or not others.get("pts") or not others.get("reb"):
        return []
    rs = [price.shrunk_r(d, by, p, x, y)[0] for x, y in (("pts", "reb"), ("blk", "pts"), ("blk", "reb"))]
    if any(r is None or r < 0 for r in rs):
        return []
    return [(rs, [others["pts"][0], others["reb"][0], lb]) for lb in stocks.get("blk", [])]


def stock_trio_row(rs, legs, texts):
    """The fields of a points + rebounds + blocks row every board shares: its chance, the r's, the label."""
    ps = [L["p"] for L in legs]
    return {"key": ",".join(L["id"] for L in legs), "tier": 4, "legs": [dict(L) for L in legs], "label": " · ".join(texts),
            "r": min(rs), "rs": rs, "tri_fix": STOCK_TRI_FIX, "j": scan.tri_safe(ps, rs) * STOCK_TRI_FIX, "forced": False,
            "devig_r": None, "kind": "stocks", "legs_x": 1 / math.prod(ps)}


def stock_pairs(d, by, p, stocks, others, min_r, per):
    """One player's Steals + Blocks slips as (r, stock leg, other leg), his `per` best by lift over
    unrelated legs (the same rule on the Novig, Kalshi and Polymarket boards). stocks: {stat: [legs]}
    for steals, blocks and steals + blocks, every line with a fair value; others: {stat: [legs]} for
    points, rebounds, assists and threes. A stock leg with each of those, and steals with blocks,
    both Overs, where his shrunk r is min_r or better. Never steals + blocks with steals or with
    blocks (one is part of the other; Novig refuses the slip), and one slip a pair of stats: the
    pair of lines with the most lift."""
    best = {}
    pairs = [(x, y) for x in price.STOCKS for y in STOCK_WITH] + [("stl", "blk")]
    for x, y in pairs:
        r = price.shrunk_r(d, by, p, x, y)[0] if stocks.get(x) else None
        if r is None or r < min_r:
            continue
        for la in stocks.get(x, []):
            for lb in (stocks if y == "blk" else others).get(y, []):
                lift = sgp.joint(r, la["p"], lb["p"]) / (la["p"] * lb["p"])
                if (x, y) not in best or lift > best[(x, y)][0]:
                    best[(x, y)] = (lift, r, la, lb)
    return [(r, la, lb) for _, r, la, lb in top(sorted(best.values(), key=lambda v: -v[0]), per)]


# The first quarter and half's legs on the NBA game-line boards (nbagame_candidates): Kalshi's first-quarter winner,
# spread and total and first-half winner (three-way), ProphetX's two-way first-half moneyline (line_key.json kinds).
# On Polymarket's board only its first-half winner (three-way), and only with the game's moneyline (Max, 12-9: "add it
# everywhere, all books"; its board took none of these on 12-8, for its count of scans).
NBA_PERIOD_KINDS = ("q1win", "q1cover", "q1over", "h1win", "h1ml")


def nbagame_candidates(a):
    """NBA game lines (--league nbagame; Max, 12-4: "Do these plays find their way to the main page? I think we might
    need to add new scans to all the books"): the Novig NBA Team board's slips across one game's own lines (a team's
    total with the game total, the other team's, its cover or moneyline; the first half's with the game's:
    nba_shapes, every shape the data measures at r scan.NBA_SHAPE_R, 0 since 12-8, or more; 0.30 before), as this book's combos. Read off this book's
    markets (BOOK.nba_game_rows: Kalshi's here, Polymarket's and ProphetX's in their own scans), each leg on every
    line of its kind within 13 points of even money (rules.py game_per_leg 0 since 12-8; the two nearest before. Max, 12-4: "We have 20,000 scans a week now so we can look for more. Wider net").

    A leg is priced by game_lines.price, as on the Novig board: the one rule for a game line (book_util.line_fair) on
    Novig's, Kalshi's and Polymarket's books on the same line, and nothing else (the sportsbooks' side, Pikkit's books
    and Pinnacle, is out since 12-9; Max: "Only FV we use pinny for is soccer"). The other team covering and an Under are No legs on this book's
    markets. Each leg carries its line key (lk: "tt|DAL|108.5", "cover|SAS|8.5~n"), so the same slip on another
    book's board is one line on Compare, and Novig's outcome id on the same line where Novig has it (nv).

    The first quarter and half's winners (Max, 12-8: "add it"; NBA_PERIOD_KINDS): Kalshi's 1Q winner, spread and
    total and its 1H winner (three-way: a tie loses, so only a team's Yes is a leg), and ProphetX's two-way 1H
    moneyline, each with the game's lines at the data's r (scripts/nba_line_correlations.py, PERIOD_PIECES). Each is
    priced by the same rule: a 1Q spread, total or winner off Kalshi's book and Polymarket's on the same line (12-20,
    Max: "Why would we not use poly FVs as well???"; Kalshi's alone before), the two-way 1H moneyline off Novig's. A leg no book is tight on is not asked. Not Polymarket's board: no new kinds of slip there (Max: kept
    off "due to number of scans")."""
    import game_lines
    T = json.load(open(scan.NBA_LINES))
    games = BOOK.nba_game_rows(a)
    items = nv_catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(game_lines.KEY["books"]["novig"])})
    nvg = game_lines.novig_games(items)
    ex = game_lines.exchanges(a.before, game_lines.PRICED) if os.environ.get("NBA_GAME_PM", "1") != "0" else []
    for b, why in game_lines.ERRORS.items():
        print(f"{b} not read for the game lines ({why})", file=sys.stderr)
    out = []
    for code, g in games.items():
        teams = {r["team"] for k in ("win", "cover", "tt", "h1cover", "h1tt") for r in g.get(k, []) if r.get("team")}
        if len(teams) != 2:
            continue
        nv = nvg.get(frozenset(teams))
        if nv:
            away, home, starts, name = nv["away"], nv["home"], nv["starts"], nv["name"]
        else:   # Novig has no game: its two teams in the book's order (Kalshi's code is away then home)
            away, home = sorted(teams, key=lambda t: code.find(t) if t in code else 99)
            starts, name = g.get("starts"), f"{away} @ {home}"
        if not starts or starts <= time.time() * 1000 or (a.before and starts >= a.before):
            continue
        ex_rows = game_lines.for_game(ex, (away, home), starts)
        other = lambda t: home if t == away else away   # noqa: E731
        priced = []   # (kind, team the leg is about, side, leg)
        poly = BOOK is not None and BOOK.name == "polymarket"
        # h1tt: a team's first-half points, on every book (Max, 12-17: "use nba and cfb 1h team totals. lets add those into builds")
        kinds = ("tt", "over", "cover", "win", "h1cover", "h1over", "h1tt") + (("h1win",) if poly else NBA_PERIOD_KINDS)
        for kind in kinds:
            half = {"h1": " 1H", "q1": " 1Q"}.get(kind[:2], "")
            wins = kind in ("win", "h1ml", "h1win", "q1win")
            for r in g.get(kind, []):
                ln, t = float(r["line"]), r.get("team")
                if not wins and ln.is_integer():
                    continue   # a whole number can push: the leg is void and the slip a different bet, which isn't priced here
                sides = (True,) if wins else (True, False)
                for yes in sides:
                    key = (kind, t if kind not in game_lines.TOTALS else None, ln if not wins else 0.0)
                    if kind in ("tt", "h1tt"):
                        stat, about, text = kind, t, f"{t}{half} team total {'Over' if yes else 'Under'} {ln:g}"
                        line = ln
                    elif kind in game_lines.TOTALS:   # (not "cover", which ends in "over" too)
                        stat, about, text = kind[:2] + "tot" if half else "tot", None, f"{'Over' if yes else 'Under'} {ln:g}{half}"
                        line = ln
                    elif kind.endswith("cover"):
                        about = t if yes else other(t)
                        stat, text, line = kind, f"{about} {'-' if yes else '+'}{ln:g}{half}", -ln if yes else ln
                    elif kind == "win":
                        stat, about, text, line = "ml", t, f"{t} moneyline", 0.0
                    elif kind == "h1ml":   # two-way: a tie is no bet (Novig's, ProphetX's)
                        stat, about, text, line = "h1ml", t, f"{t} 1H moneyline", 0.0
                    else:   # three-way: a tie loses (Kalshi's)
                        stat, about, text, line = kind, t, f"{t} wins{half}", 0.0
                    cs = game_lines.cands(stat, about, other(about) if about else None, line, "over" if yes else "under") if kind == "h1ml" else [(key, yes)]
                    nvb, nid = game_lines.novig_on(nv, cs, scan.two_way)
                    f = game_lines.price(cs, nvb, ex_rows, a.max_spread, skip=BOOK.name if BOOK else None)   # (its "ex": the other exchanges' markets, for the refresh)
                    if not f:
                        continue
                    L = {"stat": stat, "side": "over" if yes else "under", "yes": yes, "line": line, "id": r["ticker"],
                         "event": r["event"], "text": text}
                    L.update(f)
                    L.setdefault("src", "novig")   # (priced at all, and no src: Novig's book alone)
                    if nid:
                        L["nv"] = nid
                    priced.append((stat, about, "over" if (yes or stat.endswith("cover")) else "under", L))
        ml = {about: L["p"] for stat, about, _, L in priced if stat == "ml"}
        if len(ml) == 2:
            fav = max(ml, key=ml.get)
        else:   # no moneyline on this book: the team laying the points on the cover nearest even
            cv = [(L, about) for stat, about, _, L in priced if stat == "cover" and L["yes"]]
            if not cv:
                continue
            fav = min(cv, key=lambda x: abs(x[0]["p"] - 0.5))[1]
        cv = [L for stat, about, _, L in priced if stat == "cover" and about == fav and L["line"] < 0 and 0.25 <= L["p"] <= 0.75]
        spread = abs(min(cv, key=lambda L: abs(L["p"] - 0.5))["line"]) if cv else 0.0
        legs = {}
        for stat, about, side, L in priced:
            whose = None if about is None else "fav" if about == fav else "dog"
            legs.setdefault((stat, whose, side), []).append(L)
        G = {"spread": spread, "legs": legs}
        # each leg on every line of its kind within 13 points of even (rules.py game_per_leg 0, every book's since 12-8)
        for shape, ls, r, n in nba_game_shapes(G, T, per_leg=rules.get(BOOK.name if BOOK else None, "nba", "game_per_leg"),
                                             book=BOOK.name if BOOK else None):
            if poly and "_1h_win" in shape and not shape.endswith("_ml"):
                continue   # Polymarket's first-half winner: with the game's moneyline only (12-9), no other new kind of slip
            j = sgp.joint(r, ls[0]["p"], ls[1]["p"])
            out.append({"key": ",".join(L["id"] + ("" if L["yes"] else ":n") for L in ls), "tier": 1, "player": name,
                        "id": code, "team": "NBA", "starts": starts, "legs": [dict(L) for L in ls],
                        "label": " · ".join(L["text"] for L in ls), "r": r, "j": j, "forced": False,
                        "devig_r": sgp.devig_r(j, ls[0]["p"], ls[1]["p"]), "book": "kalshi", "event": code, "kind": "game",
                        "shape": shape, "games": n, "spread": spread, "legs_x": 1 / (ls[0]["p"] * ls[1]["p"]),
                        "rough": any(L["width"] > a.max_spread + 1e-9 for L in ls)})
    # the most lift over unrelated legs first: the ones a book is likeliest to have priced as unrelated
    out.sort(key=lambda c: -c["j"] * c["legs_x"])
    return (out[:a.max] if a.max else out), {"generated_at": T.get("generated") or T.get("generated_at") or time.strftime("%Y-%m-%d")}


def nfl_forced(ls):
    """The leg of one player's Overs that another of them decides (true whenever the other is), or None: his 1+
    receptions with his receiving yards (any yards is a catch), his pass attempts with as many completions or more
    (completions are attempts). The pairs are book_util.IMPLIED's, where every book's refresh finds the leg again.
    Not 1+ receptions with rush + rec yards (until 12-8 it was): a back wins those on the ground with no catch, so
    the three legs are priced as three."""
    at = {L["stat"]: L for L in ls}
    if "rec" in at and "yds" in at and at["rec"]["line"] < 1:
        return at["rec"]
    if "att" in at and "cmp" in at and at["att"]["line"] <= at["cmp"]["line"]:
        return at["att"]
    return None


def nfltri_candidates(a):
    """NFL three legs (--league nfltri), the Novig NFL board's three-leg slips (scan.nfl_tri_candidates)
    as Kalshi combos, every prop leg a Yes on the milestone beside the player's main line and
    all three pulling the same way:
      own3       three of one player's props (receptions + yards + TD; a QB's completions +
                 passing yards + passing TDs), every pair r 0 or better and one at --min-r
      pairline   two of his props (r at least --min-r) + a game line
      stackline  a QB's passing leg + his receiver's (r at least --min-r) + a game line
      stack3     a QB's passing leg + two of one receiver's props, or two of the QB's + one of his
      long3      his receptions + receiving yards + longest reception (nfl_longs), Unders too
    The game line is any of scan.LINE_TYPES, on the side that goes with both props (each at r
    0.10 or better with it, one at --line-r); the other team covering and an Under are No legs
    (nfl_line_leg). Pair r's: the player's own for two of his props, the league-wide role r's
    across a QB and his receiver or with a game line. The joint is scan.tri_safe on the three,
    times scan.STACKLINE_FIX for a stackline. Each player leads every one, the most lift over
    unrelated legs first (nfl_three; until 12-8 his 3 best, at most two of one shape and one of each kind of game line). No Unders on props.
    A slip where one leg decides another (nfl_forced) is marked forced and priced as the other two (nfl_three)."""
    people, d = nfl_legs(a, long=scan.NFL_LONG_ON)
    S, vol, games, lrows = json.load(open(scan.STACK_DATA)), nfl_vol(d), nfl_games(a), scan.nfl_long_rows()
    teams, longs = {}, {}
    for p, info, legs in people:
        longs[id(info)] = nfl_longs(p, {s: v[0]["line"] for s, v in legs.items()}, lambda s, side, legs=legs: legs[s][0 if side > 0 else 1],
                                    lrows, vol, a) if "long" in legs else []
        legs.pop("long", None)   # the other three-leg shapes have no r for it
        if BOOK.nfl_on_team(p, info):   # a player who has moved has no quarterback or side of the spread here
            teams.setdefault((info["game"], p.get("team_abbr")), []).append((p, info, legs))
    out, seen = [], set()
    for (game, me), ps in teams.items():
        g = games.get(game)
        if g and (len(g["teams"]) != 2 or me not in g["teams"]):
            g = None   # no lines on his game: the slips of props alone are still asked
        them = next(t for t in g["teams"] if t != me) if g else None
        side = None if not g or "fav" not in g else scan.nfl_side(g["spread"], g["fav"] == me)

        def lleg(_p, line, way, g=g, them=them, me=me):   # the other team covering and an Under are No legs
            sided = line.endswith("cover") or line.endswith("win")
            return nfl_line_leg(a, g, line, (me if way > 0 else them) if sided else me, way > 0)
        qbs = [x for x in ps if x[0]["group"] == "QB"]
        qb, _, ql = max(qbs, key=lambda x: x[0].get("att_mean") or 0) if qbs else (None, None, {})
        who = qb["name"].split()[-1] + " " if qb else ""
        Q = {s: dict(v[0], text=who + v[0]["text"], pl=qb["name"]) for s, v in ql.items()}   # pl: legFair.legPlayer (12-12)
        for p, info, legs in ps:
            if g:
                info["starts"] = g["starts"]

            def row(shape, line, ls, rs, fix, j, forced, p=p, info=info):
                c = {"key": ",".join(x["id"] + ("" if x["yes"] else ":n") for x in ls), "tier": 4, "player": p["name"],
                     "id": p.get("athlete_id") or p.get("id") or novig.norm(p["name"]), "team": p.get("team_abbr") or info["team"],
                     "starts": info["starts"], "legs": [dict(x) for x in ls], "kind": shape, "label": " · ".join(x["text"] for x in ls),
                     "r": min(rs), "rs": [round(r, 3) for r in rs], "tri_fix": fix, "j": j, "forced": forced, "devig_r": None,
                     "book": "kalshi", "event": info["game"], "rough": any(x["width"] > a.max_spread + 1e-9 for x in ls),
                     "legs_x": 1 / math.prod(x["p"] for x in ls)}
                if forced:   # a forced slip is the other two legs: it carries no pair r's and no cut for a refresh (as the NBA's)
                    del c["rs"], c["tri_fix"]
                if line:
                    c["line"] = line
                return c
            out += [row(kind, None, ls, rs, fix, scan.tri_safe([x["p"] for x in ls], rs) * fix, False)
                    for kind, ls, rs, fix in longs[id(info)] if kind == "long3"]
            out += nfl_three(BOOK.name if BOOK else None, p, {s: v[0] for s, v in legs.items()}, qb, Q, lleg if g else None,
                             side, S, vol, a, seen, row)
    # The next day of games first, and within it the most lift over unrelated legs.
    out.sort(key=lambda c: (int((c["starts"] / 1000 - 5 * 3600) // 86400), -c["j"] * c["legs_x"]))
    return (out[:a.max] if a.max else out), d


# The combined stats' model (NEST_PARTS, NEST_SD, NEST_RHO; his own games: NEST_OWN_MIN, NEST_OWN_K, nest_devs,
# nest_own; nest_r): book_util.py, with the other book-neutral helpers.
NEST_SERIES = {"KXNBAPRA": "pra", "KXNBAPR": "pr", "KXNBAPA": "pa", "KXNBARA": "ra"}


DD_SERIES = {"KXNBA2D": "dd"}   # Kalshi's double-double market: Yes / No at "0.5", one a player
DD_WITH = ("pts", "reb", "ast", "tpm")   # asked with the double-double on both milestones beside his main line; the combined stats on one
NEST_PAIRS = (("pts", "pra"), ("pts", "pr"), ("pts", "pa"), ("reb", "pra"), ("reb", "pr"), ("reb", "ra"),
              ("ast", "pra"), ("ast", "pa"), ("ast", "ra"), ("pr", "pra"), ("pa", "pra"), ("ra", "pra"),
              ("pr", "pa"), ("pr", "ra"), ("pa", "ra"))
NEST_ERR = 0.005     # the model's miss on a pairing's counted share (0.004 at most): taken off each slip's chance
NEST_WORD = {"pra": "PRA", "pr": "pts + reb", "pa": "pts + ast", "ra": "reb + ast"}


def dd_tens(p, info, rows, a):
    """{part: his chance of 10+} for the floors under a double-double slip (price.dd_floor): the
    10+ milestone off the exchanges' books by the one rule (pick_leg) where it has one, else Novig's ladder
    (price.dd_parts: its 10+ line, or his nearest tight line shifted), a shifted value no
    higher than his own game-log rate."""
    parts, how = price.dd_parts(p, p["name"], rows, a.max_spread)
    for s in price.DD_PARTS:
        k = next((k for k in info["stats"].get(s, []) if k["line"] == 9.5), None)
        nv = next((r for r in rows.get(s, []) if r["line"] == 9.5), None)
        b = scan.two_books(nv, k["bid"], k["ask"], a.max_spread, a.kalshi_spread, k.get("size"), who=k.get("who"),
                           kname=k.get("book") or BOOK.book_of_ev, sport=k.get("sport"), starts=k.get("starts")) if k else None
        if b:
            parts[s], how[s] = b[0], "book"
    return {s: round(x, 4) for s, x in price.dd_tens(p, parts, how).items()}


def dd_setup(d, by, p, info, rows, legs, opts, a):
    """What every slip of his with a double-double or a 10+ line in it is priced from: the r's of his
    stats with each other (kept on a row for a refresh), his 10+ chances off the books, Kalshi's 10+
    markets (for a refresh to read them again), and the one chance of his double-double that the 10+
    lines and its own market are reconciled to (price.dd_reconcile)."""
    pair = {}
    nmean = {k: p.get(k + "_mean") for k in price.DD_PARTS}
    nown = nest_own(nest_devs(p.get("recent_games") or []))

    def rfun(x, y):
        k = ",".join(sorted((x, y), key=price.ORDER.index))
        if k not in pair:   # a combined stat with one of its parts: the board's own r for those (nest_r)
            pair[k] = nest_r(x, y, nmean, nown) if x in NEST_PARTS and y in NEST_PARTS and (x in price.COMBINED or y in price.COMBINED) \
                else price.shrunk_r(d, by, p, x, y)[0]
        return pair[k]
    for x, y in itertools.combinations(DD_WITH, 2):
        rfun(x, y)
    raw = dd_tens(p, info, rows, a)
    for s in price.DD_PARTS:   # his 10+ leg on the board is that line's chance here too
        o = next((o for o in opts.get(s, []) if o["line"] == 9.5), None)
        if o:
            raw[s] = round(o["p"], 4)
    mkt = legs["dd"]["p"]
    p_dd, tens, note = price.dd_reconcile(mkt, raw, rfun)
    # a double-double read off the other exchange (BOOK.dd_other): this board's 10+ markets are not Kalshi's, so a
    # refresh (held_again) has none of them to read on Kalshi and keeps the pass's 10+ chances
    other = bool(legs["dd"].get("other"))
    return {"pair": pair, "rfun": rfun, "nmean": nmean, "tens_raw": raw, "tens": {s: round(x, 4) for s, x in tens.items()},
            "p_dd": p_dd, "mkt": mkt, "note": note, "dd_id": legs["dd"]["id"],
            "ten_ids": {} if other else {s: k["ticker"] for s in price.DD_PARTS for k in info["stats"].get(s, []) if k["line"] == 9.5}}


SAME_TOL = 0.015   # a leg whose removal moves the slip's chance by less than this share adds nothing


def same_bet(c, p_dd, ddx):
    """What a slip comes to as a bet, for telling two slips that are one: its legs with every leg
    that adds nothing taken off, as text ("pts14.5|dd"), or None for a slip this can't be said of.
    Only slips whose legs are his points, rebounds and assists Overs, with or without his
    double-double: those are statements about the three stats, so their chances can be compared
    exactly (price.dd_exact). Two of the three at 10+ are a double-double by themselves, so such a
    slip is read as carrying one. A leg is taken off when the slip is as likely without it (within
    SAME_TOL): 8+ assists beside a double-double that is always 10+ assists; 10+ points beside a
    double-double that is always points and rebounds. Stat legs first, the double-double last."""
    if c.get("kind") not in (None, "dd") or any(L.get("side") != "over" for L in c["legs"]):
        return None
    has_dd = any(L["stat"] == "dd" for L in c["legs"])
    rest = [L for L in c["legs"] if L["stat"] != "dd"]
    if any(L["stat"] not in price.DD_PARTS for L in rest) or len({L["stat"] for L in rest}) != len(rest):
        return None
    cur = {L["stat"]: (L["line"], L["p"]) for L in rest}
    tens, rfun = ddx["tens"], ddx["rfun"]
    if sum(1 for line, _ in cur.values() if line >= 9.5) >= 2:
        has_dd = True

    def chance(ls, dd_):
        others = [(s_, line, q) for s_, (line, q) in ls.items()]
        if not dd_:
            return price.orthant([(s_, q) for s_, _, q in others], rfun)
        return min(price.dd_exact(others, tens, rfun), p_dd) if others else p_dd
    try:
        base = chance(cur, has_dd)
        for s_ in [x for x in price.DD_PARTS if x in cur]:
            less = {k: v for k, v in cur.items() if k != s_}
            if not less and not has_dd:
                continue
            j = chance(less, has_dd)
            if j <= base * (1 + SAME_TOL):
                cur, base = less, j
        if has_dd and cur and chance(cur, False) <= base * (1 + SAME_TOL):
            has_dd = False
    except (ValueError, ZeroDivisionError, OverflowError):
        return None
    return ",".join(f"{s_}{cur[s_][0]:g}" for s_ in price.DD_PARTS if s_ in cur) + ("|dd" if has_dd else "")


def dd_elsewhere(there, info, rows, a, other=True):
    """His double-double off the other exchange (BOOK.dd_other: Kalshi's, for the Polymarket board), as the Kalshi
    board reads its own: off Novig's double-double book and Kalshi's by the one rule (pick_leg). It is not a leg of
    any slip here, only what his 10+ lines are held to, so it is read from DD_OTHER_MIN, not --lo (15%): Edey's
    on 12-5 was 13%. other=False: the Kalshi board's own market, under --lo (there is info). None where his
    game there is not this one, or neither book is tight."""
    if not there or not there["stats"].get("dd") or abs(there["starts"] - info["starts"]) > SAME_GAME_S * 1000:
        return None
    b = argparse.Namespace(**dict(vars(a), lo=DD_OTHER_MIN, hi=1 - 1e-6))
    L = pick_leg("dd", there["stats"]["dd"], rows.get("dd", []), b)
    if L and other:
        L.update(other=True, src=L["src"] + " (Kalshi's double-double)")
    return L


def dd_ref(ddx, dd_id):
    """What a plain slip with a 10+ leg keeps of his double-double, for a refresh (held_again): its
    market's ticker and last fair value, his 10+ chances off the books and their tickers, and the
    three stats' r's with each other."""
    parts = [",".join(k) for k in itertools.combinations(price.DD_PARTS, 2)]
    return {"id": dd_id, "mkt": ddx["mkt"], "tens_raw": dict(ddx["tens_raw"]), "ten_ids": dict(ddx["ten_ids"]),
            "pair": {k: ddx["pair"][k] for k in parts if k in ddx["pair"]}}


def pts_main(info, rows):
    """His main points line: Novig's, or Kalshi's milestone nearest even money where Novig lists none."""
    if "pts" not in info["stats"]:
        return None
    nvp = [r for r in rows.get("pts", []) if r.get("fo") is not None]
    mids = [(abs((k["bid"] + k["ask"]) / 2 - 0.5), k["line"]) for k in info["stats"]["pts"] if 0 < k["bid"] < k["ask"] < 1]
    return scan.main_line(nvp)["line"] if nvp else min(mids)[1] if mids else None


def ten_plus(info, opts, rank, n=10):
    """His chance of n+ points (10+: --pts-floor-line), for --pts-floor: his own n+ leg's fair value, else the middle
    of the book's n+ book, else by his main line (10+ is not listed for a high scorer). 0 with no points line at all."""
    line = n - 0.5
    for o in opts.get("pts", []):
        if o["line"] == line:
            return o["p"]
    for k in info["stats"].get("pts", []):
        if k["line"] == line and 0 < k["bid"] < k["ask"] < 1:
            return (k["bid"] + k["ask"]) / 2
    return 1.0 if rank is not None and rank >= line else 0.0


def nba_under_leg(L):
    """An NBA prop leg's Under: a No on the same market, at its own worst-case fair value (no_p), with Novig's Under
    on the same line for Novig's price on the slip. None for a leg with no market of its own to say No on."""
    if L.get("stat") not in SERIES.values() or not L.get("id"):
        return None
    if L.get("from") is not None:
        # A leg moved off a higher Novig line (shift_leg) has no fair of its own. The higher line's chance is a
        # ceiling on the Over, so 1 - it is a floor on the Under, never its price: the Under read longer than it is
        # (Kalshi's U0.5 threes at +164 off Novig's 1.5, 12-16; Max: "Don't guess on lines this low"). No Under.
        return None
    q = no_p(L)
    if not 0 < q < 1:
        return None
    U = dict(L, side="under", yes=False, p=q, fair=sgp.american(q), text=f"under {int(L['line'] + 0.5)} {WORD[L['stat']]}")
    for k in ("nv", "nv_u"):
        U.pop(k, None)
    if L.get("nv_u"):
        U["nv"] = L["nv_u"]
    return U


def nba_unders(rows, a):
    """Each Over + Over NBA prop slip of an Under build (nba_builds.UNDER_BUILDS: Points + 3s, pairs, three of his
    own, teammates, passer + scorer) again as Under + Under: No on the same markets, at the same r (Max, 12-7: "should
    be same builds just other way around"). Not on a book that can't (nba_builds.CANT_UNDER: Polymarket, whose pass
    runs this same builder, not yet). --no-unders leaves them out."""
    if not getattr(a, "unders", True):
        return []
    out = []
    for c in rows:
        if not nba_builds.under_ok(c, BOOK.book_of_ev):
            continue
        legs = [nba_under_leg(L) for L in c["legs"]]
        if not all(legs):
            continue
        ps = [L["p"] for L in legs]
        try:
            j = sgp.joint(c["r"], *ps) if len(legs) == 2 else scan.tri_safe(ps, c["rs"]) * TRI_FIX
        except (ValueError, ZeroDivisionError, OverflowError, KeyError, TypeError):
            continue
        if not scan.priceable(j):
            continue
        label = c["label"]
        for L, U in zip(c["legs"], legs):
            label = label.replace(L["text"], U["text"])
        u = dict(c, key=",".join(L["id"] + ":n" for L in legs), legs=legs, label=label, j=j, under=True,
                 devig_r=sgp.devig_r(j, *ps) if len(legs) == 2 else None, legs_x=1 / math.prod(ps), build=nba_builds.tag(c))
        for k in ("same", "dd_ref", "main"):
            u.pop(k, None)
        out.append(u)
    return out


ASTPTS_SE = rules.get(None, "nba", "astpts_se")   # 1.0: Assists vs points is priced at his r plus this many standard errors (rules.py)


def astpts_rows(d, by, p, opts, legs, row_of, under=None):
    """Assists vs points (nba_builds "astpts"; Max, 12-8: "add that back"): his points Over with his assists Under (a
    No on the same milestone), and his points Under with his assists Over, on each of his points and assists legs
    beside his main lines, where nba_builds.astpts_r keeps him (Max, 12-8: "do all players for within .1": the PTS-AST
    r the correlations page shows, at his main legs, 0.10 or lower). The copula takes -(r + one standard error) (one leg
    each way; the error since 12-9, see below), moved for where the points line sits by row_of (price.line_r). Kalshi's board, and ProphetX's with its own under; not Novig
    (it prices these -6% to -30%) or Polymarket (nba_builds.CANT), whose pass runs this same builder. Each leg at its
    own book's fair value: a 10+ leg is not held to the double-double's market here (a No leg has no hold to carry)."""
    r = nba_builds.astpts_r(price.shrunk_r(d, by, p, "pts", "ast")[0], legs["pts"]["p"], legs["ast"]["p"])
    if r is None:
        return []
    # The build takes him because his r is low, so the r's it takes are the ones that ran low (12-9, a review finding;
    # Max: "Whatever you think"). The slip is one leg each way, both directions: the copula takes -r, and a higher r is a
    # lower chance for both. So it is priced at his r plus one standard error (rules.py astpts_se; price.shrunk_se,
    # about 0.05). The gate above reads the r itself: no player is lost.
    se = ASTPTS_SE * price.shrunk_se(d, by, p, "pts", "ast")
    under = under or nba_under_leg
    out = []
    for lp, la in nba_builds.astpts_pairs(opts["pts"], opts["ast"], under):
        c = row_of(2, -(r + se), lp, la)
        j = sgp.joint(c["r"], lp["p"], la["p"])
        if not scan.priceable(j):
            continue
        for k in ("dd_held", "dd_ref"):
            c.pop(k, None)
        main = lp["line"] == legs["pts"]["line"] and la["line"] == legs["ast"]["line"]
        c.update(key=",".join(L["id"] + ("" if L.get("yes", True) else ":n") for L in (lp, la)), j=j,
                 devig_r=sgp.devig_r(j, lp["p"], la["p"]), build="astpts", astpts_r=r, astpts_se=se, alt=0 if main else 1)
        out.append(c)
    return out


def feed_rows(ps, feeds):
    """Passer + scorer slips among one team's players in one game. ps: (player, points rank, his points legs, his
    row maker, his assists legs) a player, as candidates() keeps them; feeds: nba_builds.feed_pairs(). Each slip on
    every pairing of the passer's assists legs with the scorer's points legs (the second milestones are alt 1)."""
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    out = []
    for pa, _, _, mk, aa, *_ in ps:
        for pb, _, pp, *_ in ps:
            fr = feeds.get((str(pa["athlete_id"]), str(pb["athlete_id"]))) if pa is not pb else None
            if not fr or not aa or not pp:
                continue
            out += [dict(mk(2, fr[0], la, lb, who=f"{pa['name']} + {pb['name']}", pid=f"{pa['athlete_id']}+{pb['athlete_id']}",
                            label=f"{last(pa)} {la['text']} · {last(pb)} {lb['text']}", kind="feed"),
                         build="feed", feeds=fr[1], alt=0 if la is aa[0] and lb is pp[0] else 1) for la in aa for lb in pp]
    return out


def split_rows(ps, under, big=None):
    """Teammates split (nba_builds "split"; Max, 12-15: "we need to build the correlation first, and then check the
    bigs ones. have to limit it to not add 10,000 new combos"): two teammates' same stat for the pairs with the
    biggest r this season alone (nba_builds.split_big, 15 a stat), as Novig's scan.nba_split_candidates: each at his
    main leg alone (no second milestone: the count is the point), two ways (nba_builds.split_sides), at the shrunk r
    less SPLIT_SE against the slip (split_copula). Kalshi's board and ProphetX's; not Polymarket, which takes no
    Unders yet (nba_builds.CANT). ps: (player, points rank, his points legs, his row maker, his assists legs, his
    legs by stat) a player of one team in one game; under(L): the book's Under of a leg, None where it has none.
    Each leg at its own book's fair value (a No leg has no double-double hold to carry, as astpts_rows)."""
    big = nba_builds.split_big() if big is None else big
    by = {str(e[0]["athlete_id"]): e for e in ps if len(e) > 5 and e[5]}
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    out = []
    for q in big:
        A, B, st = by.get(q["a"]), by.get(q["b"]), q["stat"]
        if not A or not B or not A[5].get(st) or not B[5].get(st):
            continue
        pa, pb, la, lb = A[0], B[0], A[5][st][0], B[5][st][0]
        for sa, sb in nba_builds.split_sides(st, q["rs"]):
            x, y = la if sa > 0 else under(la), lb if sb > 0 else under(lb)
            if not x or not y:
                continue
            c = A[3](2, nba_builds.split_copula(q["rs"], sa, sb), x, y, who=f"{pa['name']} + {pb['name']}", pid=f"{pa['athlete_id']}+{pb['athlete_id']}",
                     label=f"{last(pa)} {x['text']} · {last(pb)} {y['text']}", kind="split")
            j = sgp.joint(c["r"], x["p"], y["p"])
            if not scan.priceable(j):
                continue
            for k in ("dd_held", "dd_ref"):
                c.pop(k, None)
            c.update(key=",".join(L["id"] + ("" if L.get("yes", True) else ":n") for L in (x, y)), j=j,
                     devig_r=sgp.devig_r(j, x["p"], y["p"]), build="split", split_r=q["rs"], split_games=q.get("n"), split_own=q.get("r"), alt=0)
            out.append(c)
    return out


def swap_rows(ps, under, text=None):
    """Usage swap (nba_builds "swap"; Max, 12-15: "Can you build this slip [just] for these 2", the two players, then
    "Also do the other way"): A's assists Under and points Over with teammate B's assists Over and points Under, on
    every pairing of each leg's milestones (his main one and the second), for the pairs in nba_builds.SWAP_PAIRS, at the pair's six r's under the four-leg copula
    (price.quad_joint), as Novig's scan.nba_swap_candidates. Kalshi's board and ProphetX's (px_build_candidates); not
    Polymarket, which takes no Unders yet (nba_builds.CANT). ps: (player, points rank, his points legs, his row maker,
    his assists legs) a player of one team in one game; under(L): the book's Under of a leg, None where it has none;
    text(L): a leg's words (its "text" by default)."""
    text = text or (lambda L: L["text"])
    pairs = nba_builds.swap_pairs()
    by = {str(e[0]["athlete_id"]): e for e in ps}
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    out = []
    for (a_id, b_id), (rs, games) in pairs.items():
        A, B = by.get(a_id), by.get(b_id)
        if not A or not B or not A[2] or not A[4] or not B[2] or not B[4]:
            continue
        R = [[1.0 if i == k else rs[(min(i, k), max(i, k))] for k in range(4)] for i in range(4)]
        who, pid = f"{A[0]['name']} + {B[0]['name']}", f"{a_id}+{b_id}"
        # every pairing of his milestones (the main one and the second, on the other side of his line: Max, 12-15, "Why
        # didn't we also use [10+]?"); the main ones' slip first (alt 0)
        # (nba_builds.SWAP_RUNGS: his main milestone alone since the evening of 12-15, Max: "Stick to main lines")
        k = nba_builds.SWAP_RUNGS
        for n, legs in enumerate(itertools.product([under(L) for L in A[4][:k]], A[2][:k], B[4][:k], [under(L) for L in B[2][:k]])):
            legs = list(legs)
            if not all(legs):
                continue
            row = swap_row(A, B, legs, rs, R, games, who, pid, text, last)
            if row:
                row["alt"] = 0 if n == 0 else 1
                out.append(row)
    return out


def swap_row(A, B, legs, rs, R, games, who, pid, text, last):
    """One Usage swap slip (swap_rows) on four legs, or None where its chance is not a number under its legs'."""
    ps4 = [L["p"] for L in legs]
    try:
        j = price.quad_joint(ps4, R)
    except (TypeError, ValueError, ZeroDivisionError, OverflowError):
        return None
    if not 0 < j < min(ps4):
        return None
    # the book's own fields (book, event, game, team, starts) off its row maker; the rest is the four legs'
    c1 = A[3](4, 0.0, legs[0], legs[1], who=who, pid=pid, kind="swap")
    c2 = A[3](4, 0.0, legs[2], legs[3], who=who, pid=pid, kind="swap")
    c = dict(c1)
    for k in ("dd_held", "dd_ref", "model", "devig_r"):
        c.pop(k, None)
    names = [A[0], A[0], B[0], B[0]]
    c.update(key=",".join(L["id"] + ("" if L.get("yes", True) else ":n") for L in legs), legs=[dict(L) for L in legs],
             label=" · ".join(f"{last(q)} {text(L)}" for q, L in zip(names, legs)), r=min(rs.values()),
             rs4=[rs[k] for k in sorted(rs)], j=j, forced=False, devig_r=None, build="swap", swap_games=games,
             rough=bool(c1.get("rough") or c2.get("rough")), legs_x=1 / math.prod(ps4), alt=0)
    return c


def nba_top_two(ps):
    """A team's two teammates for the points slip (every book's: scan.nba_mate_candidates on Novig, candidates here,
    scan_prophetx.candidates): its two highest main points lines, the second scan.NBA_MATE_MIN (14.5) or more, each
    with a leg; or None. ps: [(player, his main points line, his leg(s) or None, ...)], sorted here, highest first. A
    top-two scorer with no priced leg is not replaced by the next man: the r (scan.NBA_MATE_R) was measured on a
    team's top two."""
    ps.sort(key=lambda x: -x[1])
    return (ps[0], ps[1]) if len(ps) >= 2 and ps[1][1] >= scan.NBA_MATE_MIN and ps[0][2] and ps[1][2] else None


# ---------------------------------------------------------------- NBA pairs and three legs, one builder a kind
# Max, 12-8: "One app. One rule". A player's two- and three-leg slips of his own stats, and a team's two scorers, are
# built here for every book: Novig's NBA board (scan.candidates, scan.nba_mate_candidates, scan.star_triples), Kalshi's
# and Polymarket's (candidates above), ProphetX's (scan_prophetx.candidates). Each book hands in its legs, {stat: [leg,
# ...]} with the leg beside his main line first (Kalshi's second milestone after it), its r's and its slip; where the
# books still differ, rules.py says so by the book's name (pair_cut; threes_forced, tri_need_pts and tri_r were Novig's
# alone until 12-8, one value on every book since).

def nba_pairs(book, p, opts, rfun, a, row, big=False, pr=None, plain=True):
    """A player's two stats at --min-r or more (PAIRS), every pairing of the two stats' legs. rules.py's pair_cut: 1, no
    points + assists or rebounds + assists, and points + rebounds for big men only (big: he is one); 0, every pair.
    pr: None, or (r floor, leg floor): points + rebounds asked at that r with each leg at that floor (its first legs
    only), for every player and in place of the pair above (Novig's --pr). plain False: only that one (Novig's --tier).
    rfun(x, y) -> r. row(r, leg, leg, first: both legs the first of their stat, kind: None or "pr") -> the slip."""
    cut = rules.get(book, "nba", "pair_cut")
    out = []
    for x, y in PAIRS:
        if not opts.get(x) or not opts.get(y):
            continue
        r = rfun(x, y)
        if pr and (x, y) == ("pts", "reb"):
            la, lb = opts[x][0], opts[y][0]
            if r is not None and r >= pr[0] and min(la["p"], lb["p"]) >= pr[1] - 1e-9:
                out.append(row(r, la, lb, True, "pr"))
            continue
        if not plain:
            continue
        if cut and ((x, y) in (("pts", "ast"), ("reb", "ast")) or ((x, y) == ("pts", "reb") and not big)):
            continue
        if r is not None and r >= a.min_r:
            out += [row(r, la, lb, la is opts[x][0] and lb is opts[y][0], None) for la in opts[x] for lb in opts[y]]
    return out


def threes_force(pts_line, tpm_line):
    """k threes are 3k points: a threes Over whose least is over the points line wins the points Over with it."""
    return 3 * (math.floor(tpm_line) + 1) > pts_line


def nba_pts_threes(book, opts, r, row):
    """Points + Threes: every pairing of his points legs with his threes legs, where r (the pair's) is over 0. A pairing
    where the threes leg forces the points leg (threes_force) is one leg, not two: rules.py's threes_forced 1, not
    asked; 0, asked (the book's row prices it as the threes leg alone). row(r, leg, leg, first, forced) -> the slip."""
    if not opts.get("pts") or not opts.get("tpm") or r is None or not r > 0:
        return []
    drop = rules.get(book, "nba", "threes_forced")
    out = []
    for la in opts["pts"]:
        for lb in opts["tpm"]:
            forced = threes_force(la["line"], lb["line"])
            if forced and drop:
                continue
            out.append(row(r, la, lb, la is opts["pts"][0] and lb is opts["tpm"][0], forced))
    return out


def nba_mates(ps, row):
    """A team's two scorers (nba_top_two: ps [(player, his main points line, his points legs, ...)]): every pairing of
    the first's points legs with the second's. row(his entry, the other's, leg, leg, first) -> [slip, ...] (Novig's
    adds the Under + Under beside the Over + Over)."""
    two = nba_top_two(ps)
    if not two:
        return []
    A, B = two
    return [c for la in A[2] for lb in B[2] for c in row(A, B, la, lb, la is A[2][0] and lb is B[2][0])]


def nba_trios(book, opts, rfun, min_r, chance, row):
    """Three of his stats (TRI_STATS: points, rebounds, assists, threes), every pair r min_r or more (the board's
    --tri-r; rules.py's tri_r), at his first leg of each but points, every one of his points legs. rules.py's
    tri_need_pts: 1, points is one of the three (without it the legs are close to unrelated); 0, any three. A threes
    leg that forces the points leg (threes_force): rules.py's threes_forced 1, not asked; 0, priced as the other two
    legs at their r. Else the three-way joint, never above a pair's own (scan.tri_safe), times TRI_FIX.
    rfun(x, y) -> r or None; chance(leg) -> the chance the slip is priced at (Kalshi's 10+ legs held to the
    double-double: candidates' hp). row(legs, rs, j, forced, first) -> the slip."""
    need = rules.get(book, "nba", "tri_need_pts")
    drop = rules.get(book, "nba", "threes_forced")
    out = []
    for trio in itertools.combinations([s for s in TRI_STATS if opts.get(s)], 3):
        if need and "pts" not in trio:
            continue
        rs = [rfun(x, y) for x, y in ((trio[0], trio[1]), (trio[0], trio[2]), (trio[1], trio[2]))]
        if any(r is None or r < min_r for r in rs):
            continue
        for ls in itertools.product(*(opts[s] if s == "pts" else opts[s][:1] for s in trio)):
            at = {L["stat"]: L["line"] for L in ls}
            forced = "pts" in at and "tpm" in at and threes_force(at["pts"], at["tpm"])
            if forced and drop:
                continue
            try:   # points first (TRI_STATS): a forced slip is the other two legs, the third pair's r
                j = sgp.joint(rs[2], chance(ls[1]), chance(ls[2])) if forced else scan.tri_safe([chance(L) for L in ls], rs) * TRI_FIX
            except (TypeError, ValueError, ZeroDivisionError, OverflowError):
                continue
            if not 0 < j < 1:
                continue
            out.append(row(list(ls), rs, j, forced, all(L is opts[L["stat"]][0] for L in ls)))
    return out


def candidates(a):
    d, by = sgp.load()
    key = {novig.norm(n): p for n, p in by.items()}
    nest = a.league == "nba" and getattr(a, "nest", True)   # points with PRA: the Kalshi NBA (pairs) board only
    ddm = a.league in ("nba", "nbatri") and getattr(a, "dd", True)   # double-doubles: two legs on the NBA board, three on the 3-Leg board
    board = BOOK.kalshi_props(a.before, dict(SERIES, **(NEST_SERIES if nest else {}), **(DD_SERIES if ddm else {})))
    markets = nv_fetch("NBA", scan.STATS + (tuple(NEST_SERIES.values()) if nest else ()) + (("dd",) if ddm else ()))
    dd_other = {}
    if ddm and BOOK.dd_other:
        try:
            dd_other = BOOK.dd_other(a.before) or {}
        except (SystemExit, Exception) as e:  # noqa: BLE001  Kalshi unread: the 10+ lines are priced off their own books, as before 12-5
            print(f"Kalshi's double-double markets were not read ({e})", file=sys.stderr)
    nested, dds = [], []
    SEEN.update(kalshi=len(board), known=sum(1 for nm in board if nm in key), novig=len(markets))
    out, teams = [], {}
    for nm, info in board.items():
        p = key.get(nm)
        if not p:
            continue
        rows = novig_game(novig.ladder(markets, p["name"])[1], info)
        p = scan.tonight(p, rows, a.max_spread)   # his minutes tonight, for his r's
        info["starts"] = next((r["starts"] for v in rows.values() for r in v), info["starts"])
        # legs: his leg on each stat, the milestone beside his main line. opts:
        # that one first, then the milestone on the other side of the main
        # line (Max, 11-18: the board was missing a lot), so a pair is asked on
        # up to four slips.
        legs, opts = {}, {}
        for stat, kal in info["stats"].items():
            who = p if stat in SERIES.values() else None   # a combined leg is read off a book or not taken: nothing shifts one from another line
            who, down = step_down(who, stat)
            L = pick_leg(stat, kal, rows.get(stat, []), a, who, down=down)
            if L:
                # The second milestone: off from 12-2 (Max: cut on big milestones too, stay around main lines; each
                # slip is a new combo against Kalshi's 5,000 a week), on again from 12-7 (25,000 a week across the
                # keys). --no-alts turns it off.
                L2 = pick_leg(stat, kal, rows.get(stat, []), a, who, skip=(L["line"],), down=down) if getattr(a, "alts", False) else None
                opts[stat] = [L] + ([L2] if L2 else [])
                for o in opts[stat]:
                    o["text"] = WORD[stat] if stat == "dd" else f"{int(o['line'] + 0.5)}+ {NEST_WORD.get(stat) or WORD[stat]}"
                    if stat == "dd":
                        o.pop("nv", None)   # Novig's quote refuses any slip with a double-double in it: its price is never asked
                legs[stat] = L
        # No slip on a player whose 10+ points is under --pts-floor (Max, 12-2: limit players without 10+ points,
        # those are heavy bench players; Stewart, 10+ at about 40% on a main line near 8.5, stays).
        rank = pts_main(info, rows)
        if rank is None and opts.get("pts"):
            # no Novig points ladder and no two-sided book on the board's own points lines (ProphetX's rows carry
            # none): his points leg as the other exchanges priced it, so he is not left out whole (12-14)
            rank = min(opts["pts"], key=lambda o: abs(o["p"] - 0.5))["line"]
        if getattr(a, "pts_floor", 0) and ten_plus(info, opts, rank, getattr(a, "pts_floor_line", 10)) < a.pts_floor - 1e-9:
            continue

        # His 10+ chances and his stats' r's with each other, once: what his double-double slips are priced
        # from (dd_rows), and what says two of his slips are one bet (same_bet).
        dd_mkt = legs.get("dd")
        if ddm and not dd_mkt and info["stats"].get("dd"):
            # his own double-double under --lo (15%): no leg of any slip, but still what his 10+ lines are held to
            # (Max, 12-5: Edey's at 13% left his "10+ PTS · 10+ REB" unheld on every board)
            dd_mkt = dd_elsewhere(info, info, rows, a, other=False)
        if ddm and not dd_mkt and dd_other:
            dd_mkt = dd_elsewhere(dd_other.get(nm), info, rows, a)   # a board with no double-double of its own (Polymarket)
        ddx = dd_setup(d, by, p, info, rows, {"dd": dd_mkt}, opts, a) if ddm and dd_mkt else None
        n0 = len(out)
        # One price for his double-double (price.dd_reconcile). held: a 10+ leg's chance inside a slip where
        # the double-double's market holds his 10+ lines under their own books; the leg is still shown at its
        # book's fair value. Where the 10+ lines make less than the market says, the double-double is priced at that.
        held = {}
        if ddx:
            for s_ in price.DD_PARTS:
                for o in opts.get(s_, []):
                    if o["line"] == 9.5 and ddx["tens"][s_] < o["p"] - 1e-6:
                        held[o["id"]] = ddx["tens"][s_]
            if "dd" in legs and ddx["p_dd"] < legs["dd"]["p"] - 1e-6:
                legs["dd"] = dict(legs["dd"], p=ddx["p_dd"], fair=sgp.american(ddx["p_dd"]))
                opts["dd"] = [legs["dd"]]

        def hp(L, held=held):
            return held.get(L["id"], L["p"])

        def row_of(tier, r, la, lb, who=None, pid=None, label=None, kind=None, forced=False, info=info, p=p, hp=hp, ddx=ddx):
            if who is None:   # one player's points with his rebounds, assists or threes: r for where the lines sit
                r = price.line_r(r, la, lb)
            # forced: his threes leg wins his points leg (threes_force), so the slip is the less likely leg alone, as
            # Novig's board prices it (scan.candidates' combo); asked on every book since 12-8 (rules.py threes_forced)
            j = min(hp(la), hp(lb)) if forced else sgp.joint(r, hp(la), hp(lb))
            c = {"key": f"{la['id']},{lb['id']}", "tier": tier, "player": who or p["name"], "id": pid or p["athlete_id"],
                 "team": p.get("team_abbr") or info["team"], "starts": info["starts"], "legs": [dict(la), dict(lb)],
                 "label": label or f"{la['text']} · {lb['text']}", "r": r, "j": j, "forced": forced,
                 "devig_r": sgp.devig_r(j, la["p"], lb["p"]), "book": "kalshi", "event": info["game"],
                 "rough": any(L["width"] > a.max_spread + 1e-9 for L in (la, lb)), "legs_x": 1 / (la["p"] * lb["p"])}
            if kind:
                c["kind"] = kind
            if la.get("from") is not None or lb.get("from") is not None:
                c["model"] = True   # a leg read off a higher Novig line (shift_leg): the page marks the slip *
            if ddx and ddx["note"] and (hp(la) != la["p"] or hp(lb) != lb["p"]):
                c["dd_held"] = ddx["note"]   # a 10+ leg held to the double-double's market: the page says so
            if ddx and not kind and any(L["stat"] in price.DD_PARTS and L["line"] == 9.5 for L in (la, lb)):
                c["dd_ref"] = dd_ref(ddx, ddx["dd_id"])   # for a refresh to hold the 10+ leg the same way (held_again)
            return c
        def dd_rows(info=info, p=p, rows=rows, legs=legs, opts=opts, row_of=row_of, ddx=ddx):
            """His double-double with his other legs (D and D3 in the docstring)."""
            D = legs.get("dd")
            # The double-double leg has its own floor, --dd-min (0.25 since 12-2: raise the floor; 0.15 before), not the board's 30% (Max, 11-30). That
            # rule is for a leg stranded on a milestone well over his line; a double-double is one market
            # with no line to be stranded on, and the r's were checked on players down to one in 20 games.
            # The leg beside it keeps the 30%. server.js (nvLong) shows a row by the same two floors.
            if not D or not ddx or D["p"] < getattr(a, "dd_min", 0.25) - 1e-9:
                return []
            tens, ten_ids, pair, rfun, nmean = ddx["tens"], ddx["ten_ids"], ddx["pair"], ddx["rfun"], ddx["nmean"]
            more = {"dd_tens_raw": ddx["tens_raw"], "dd_mkt": ddx["mkt"], **({"dd_held": ddx["note"]} if ddx["note"] else {})}
            got = []
            if a.league == "nba":
                with_ = [(s, lb) for s in DD_WITH for lb in opts.get(s, [])] + [(s, legs[s]) for s in NEST_SERIES.values() if s in legs]
                for n, (s, lb) in enumerate(with_):
                    if lb["p"] < a.leg_min - 1e-9 or price.dd_forced([(s, lb["line"])]):
                        continue
                    if s in price.COMBINED and not all(nmean.values()):
                        continue
                    exact = s in price.DD_EXACT   # priced as what it is, with no r of the double-double's (price.dd_exact)
                    r = None if exact else price.shrunk_r(d, by, p, s, "dd", lb["p"])[0]
                    j, note = price.dd_two(s, lb["line"], D["p"], lb["p"], r, rfun, tens)
                    if not 0 < j < 1:
                        continue
                    lb = {k: v for k, v in lb.items() if k != "nv"}
                    c = row_of(2, r or 0.0, lb, D, kind="dd")
                    if exact:   # the r the page shows: the one that gives this chance at the two legs' prices
                        c.update(r=implied_r(j, lb["p"], D["p"]), dd_exact=True)
                    c.update(j=j, devig_r=sgp.devig_r(j, lb["p"], D["p"]), dd_r=[r], dd_pair=pair, dd_tens=tens, dd_ten_ids=ten_ids, turn=n,
                             alt=0 if lb is legs.get(s) or lb["id"] == legs[s]["id"] else 1)
                    if note:
                        c["dd_note"] = note
                    c.update(more)
                    got.append(c)
            else:
                for n, (x, y) in enumerate(itertools.combinations([s for s in TRI_STATS if s in legs], 2)):
                    la, lb = legs[x], legs[y]
                    if min(la["p"], lb["p"]) < a.leg_min - 1e-9 or price.dd_forced([(x, la["line"]), (y, lb["line"])]):
                        continue
                    if {x, y} == {"pts", "tpm"} and 3 * (math.floor(legs["tpm"]["line"]) + 1) > legs["pts"]["line"]:
                        continue   # the threes leg forces the points leg: two legs, not three
                    exact = x in price.DD_PARTS and y in price.DD_PARTS
                    rd = [0.0, 0.0] if exact else [price.shrunk_r(d, by, p, s, "dd", L["p"])[0] for s, L in ((x, la), (y, lb))]
                    rxy = rfun(x, y)
                    if rxy is None or min(rxy, *rd) < 0:
                        continue
                    try:
                        j, note = price.dd_three([(x, la["line"], la["p"]), (y, lb["line"], lb["p"])], D["p"], rd, rxy, rfun, tens)
                    except (ValueError, ZeroDivisionError, OverflowError):
                        continue
                    if not 0 < j < 1:
                        continue
                    ls = [{k: v for k, v in L.items() if k != "nv"} for L in (la, lb, D)]
                    c = {"key": ",".join(L["id"] for L in ls), "tier": 4, "player": p["name"], "id": p["athlete_id"],
                         "team": p.get("team_abbr") or info["team"], "starts": info["starts"], "legs": ls,
                         "label": " · ".join(L["text"] for L in ls), "r": min(rxy, *rd), "rs": [rxy, rd[0], rd[1]], "j": j, "forced": False,
                         "devig_r": None, "book": "kalshi", "event": info["game"], "kind": "dd",
                         "dd_r": rd, "dd_pair": pair, "dd_tens": tens, "dd_ten_ids": ten_ids, "turn": n, "alt": 0,
                         "rough": any(L["width"] > a.max_spread + 1e-9 for L in ls), "legs_x": 1 / math.prod(L["p"] for L in ls)}
                    if exact:
                        c.update(dd_exact=True, r=rxy)
                        c.pop("rs")   # the page reads "pair r's" off rs: there are none of the double-double's here
                    if note:
                        c["dd_note"] = note
                    c.update(more)
                    if any(L.get("from") is not None for L in ls):
                        c["model"] = True
                    got.append(c)
            return got
        def tag_same(p=p, legs=legs, ddx=ddx, n0=n0):
            for c in ([c for c in out[n0:] if c.get("kind") != "mates"] + [c for c in dds if c["id"] == p["athlete_id"]]) if ddx and "dd" in legs else ():
                sig = same_bet(c, legs["dd"]["p"], ddx)
                if sig:
                    c["same"] = f"{p['athlete_id']}|{sig}"
        if ddm:
            dds += dd_rows()
        if a.league == "nbatri":
            # Three legs on a high scorer (Max, 11-21: Wembanyama, Doncic). Since 12-8 Novig's rules on every book (Max: "add
            # that everywhere (3s)"): any three of points, rebounds, assists and threes, at any pair r, and a threes leg that
            # wins the points leg priced as the other two (rules.py tri_need_pts 0, tri_r -1, threes_forced 0).
            def tri_row(ls, rs, j, forced, first, p=p, info=info, rank=rank, hp=hp, ddx=ddx):
                c = {"key": ",".join(L["id"] for L in ls), "tier": 4, "player": p["name"], "id": p["athlete_id"],
                     "team": p.get("team_abbr") or info["team"], "starts": info["starts"], "legs": [dict(L) for L in ls],
                     "label": " · ".join(L["text"] for L in ls), "r": min(rs), "j": j, "forced": forced,
                     "devig_r": None, "book": "kalshi", "event": info["game"], "pts_line": rank,
                     "rough": any(L["width"] > a.max_spread + 1e-9 for L in ls), "legs_x": 1 / math.prod(L["p"] for L in ls),
                     "alt": 0 if first else 1}
                if not forced:   # the pair r's, for a refresh; a forced slip is the other two legs and carries none (as on Novig)
                    c["rs"] = rs
                if any(L.get("from") is not None for L in ls):
                    c["model"] = True
                if ddx and any(L["stat"] in price.DD_PARTS and L["line"] == 9.5 for L in ls):
                    c["dd_ref"] = dd_ref(ddx, ddx["dd_id"])
                    if ddx["note"] and any(hp(L) != L["p"] for L in ls):
                        c["dd_held"] = ddx["note"]
                return c
            if rank is not None and rank >= a.tri_pts:   # the one builder every book's three legs run (nba_trios)
                out += nba_trios(BOOK.name, opts, lambda x, y, p=p: price.shrunk_r(d, by, p, x, y)[0], a.tri_r, hp, tri_row)
            tag_same()
            continue
        # Points + Threes has its own board (--league nba3, Max 11-18); the NBA board asks the rest.
        # Points + Threes and his other pairs: the builders every book runs (nba_pts_threes, nba_pairs)
        only3 = a.league == "nba3"
        if only3 and "pts" in legs and "tpm" in legs:
            out += nba_pts_threes(BOOK.name, opts, price.shrunk_r(d, by, p, "pts", "tpm")[0],
                                  lambda r, la, lb, first, forced, row_of=row_of: dict(row_of(1, r, la, lb, forced=forced), main=first, alt=0 if first else 1))
        if not only3:
            out += nba_pairs(BOOK.name, p, opts, lambda x, y, p=p: price.shrunk_r(d, by, p, x, y)[0], a,
                             lambda r, la, lb, first, kind, row_of=row_of: dict(row_of(2, r, la, lb), alt=0 if first else 1))
        if a.league == "nba" and BOOK.book_of_ev == "kalshi" and "astpts" not in nba_builds.CANT["kalshi"] and "pts" in legs and "ast" in legs:
            # both legs inside the board's leg band, the Under too, as on ProphetX (an alt Over at 0.75 is a 0.25 Under)
            out += [c for c in astpts_rows(d, by, p, opts, legs, row_of) if all(a.leg_min - 1e-9 <= L["p"] <= a.hi for L in c["legs"])]
        # A stat with a combined stat it is part of, or two combined stats sharing a part (Max, 11-28:
        # every player, every such pairing), both Yes (Max, the same day: no No legs, just the
        # Overs). Each leg on the milestone beside his main line only. The lines must leave both ways
        # open (25+ points with 25+ PRA is one leg).
        mean = {k: p.get(k + "_mean") for k in ("pts", "reb", "ast")}
        own = nest_own(nest_devs(p.get("recent_games") or [])) if nest else None
        for n, (x, y) in enumerate(NEST_PAIRS if nest and all(mean.values()) else ()):
            if x not in legs or y not in legs:
                continue
            la, lb = legs[x], legs[y]
            inside = set(NEST_PARTS[x]) < set(NEST_PARTS[y])
            if inside and lb["line"] <= la["line"]:
                continue
            r = nest_r(x, y, mean, own)
            j = sgp.joint(r, hp(la), hp(lb)) - NEST_ERR
            if j <= 0:
                continue
            ls = [dict(la, yes=True), dict(lb, yes=True)]
            for L in ls:
                L.pop("nv", None)   # Novig won't combine these: the slip is matched to none of its own
            lo, hi = -0.999, 0.999   # the copula r that gives this chance after the 0.005, for a refresh
            for _ in range(30):
                mid = (lo + hi) / 2
                lo, hi = (mid, hi) if sgp.joint(mid, la["p"], lb["p"]) < j else (lo, mid)
            c = row_of(2, (lo + hi) / 2, ls[0], ls[1], kind="nest")
            c.update(j=j, nest_r=r, nest_league_r=nest_r(x, y, mean), nest_games=own[0] if own else 0, devig_r=sgp.devig_r(j, la["p"], lb["p"]), nest=f"{x}+{y}", turn=n)
            nested.append(c)
        # Two of his slips can be one bet (Max, 11-30: Young's "15+ points · double-double" and "15+ points ·
        # 8+ assists · double-double", his double-double being 10+ assists already: "clearly the top play is
        # better. Why show both"). Each slip carries what it comes to once a leg that adds nothing is taken
        # off (same_bet); the page shows one slip a bet, the one that pays most. Both are still asked: either
        # can be the one a maker pays more for.
        tag_same()
        # Teammates are ranked by each player's own main points line, priced
        # leg or not: ranked by priced legs alone, a second scorer with no
        # tight book on a Kalshi milestone handed his place to the third
        # (11-18: Adebayo, main 17.5, had none, so Thompson was asked with
        # Antetokounmpo).
        if not only3 and rank is not None:
            teams.setdefault((info["game"], info["team"]), []).append((p, rank, opts.get("pts"), row_of, opts.get("ast"), opts))
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731

    def mate(A, B, la, lb, first):
        (pa, _, _, mk, *_), (pb, *_) = A, B
        return [dict(mk(0, scan.NBA_MATE_R, la, lb, who=f"{pa['name']} + {pb['name']}", pid=f"{pa['athlete_id']}+{pb['athlete_id']}",
                        label=f"{last(pa)} {la['text']} · {last(pb)} {lb['text']}", kind="mates"), alt=0 if first else 1)]
    for ps in teams.values():
        out += nba_mates(ps, mate)   # the team's top two, or no slip (every book's builder)
        # Passer + scorer (nba_builds "feed"; Max, 12-7: "Yes. Build"): his assists Over with the points Over of a
        # teammate he feeds 1.5+ assists a game, at the pairing's r (nba_builds.feed_pairs). Kalshi's board and
        # ProphetX's (scan_prophetx.px_build_candidates, whose book leaves book_of_ev Kalshi's): not built on Polymarket
        # yet (nba_builds.CANT), whose pass runs this same builder.
        # On Kalshi the Overs are built for their Unders alone since 12-16 (nba_builds.OVER_OFF, dropped below).
        if a.league == "nba" and BOOK.book_of_ev == "kalshi" and "feed" not in nba_builds.CANT.get(BOOK.name, {}):
            out += feed_rows(ps, nba_builds.feed_pairs())
        # Usage swap (nba_builds "swap"; Max, 12-15): Murray and Jokic, both ways, on Kalshi and ProphetX (Polymarket:
        # no Unders yet)
        if a.league == "nba" and "swap" not in nba_builds.CANT.get(BOOK.name, {}):
            out += swap_rows(ps, nba_under_leg)
        # Teammates split (nba_builds "split"; Max, 12-15): two teammates' same stat, the pairs with the biggest r this
        # season alone, on Kalshi and ProphetX (Polymarket: no Unders yet)
        if a.league == "nba" and "split" not in nba_builds.CANT.get(BOOK.name, {}):
            out += split_rows(ps, nba_under_leg)
    # Each pair's slip beside the main lines first (teammates, the shape Novig misprices; then Points + Threes;
    # then the rest), and after all of those the slips on the other milestones, so a cut at --max drops those (--max 0 since 12-8: no cut).
    # Every leg at --leg-min or better (Max, 11-18). Kalshi's milestones are 5 points apart, so a
    # leg can be stranded well over a player's line, where its fair value and the r are least sure.
    # It replaced a +300 limit on the slip's fair value the same evening: that also cut slips of two
    # legs beside the player's lines (Zubac 15+ points with 10+ rebounds, +392) and needed teammates exempt.
    if a.league in ("nba", "nba3", "nbatri"):
        out += nba_unders(out, a)
        # a build whose Overs are off on this book and whose Unders are not (nba_builds.OVER_OFF): the Overs were built
        # for the Unders made from them, and go here
        off = nba_builds.OVER_OFF.get(BOOK.name, {})
        if off:
            out = [c for c in out if c.get("under") or nba_builds.tag(c) not in off]
        # the parts of a build that never paid on this book (nba_builds.never; after the Unders made from them)
        out = [c for c in out if not nba_builds.never(c, BOOK.name)]
        dds = [c for c in dds if not nba_builds.never(c, BOOK.name)]
    out = [c for c in out if all(L["p"] >= a.leg_min - 1e-9 for L in c["legs"])]
    if a.max_fair:
        out = book_util.cut_long(out, a.max_fair)   # (a Usage swap kept: book_util.LONG_OK)
    out.sort(key=lambda c: (c.get("alt", 0), c["tier"], c["starts"], -c["r"]))
    out = out[:a.max] if a.max else out
    # The combined-stat slips have their own allowance (--nest-max; 0 since 12-8: every one), after the board's own. There
    # can be more of them than a pass asks (15 a player once Kalshi lists every combined stat), so they go round the players: every
    # player's first slip, then every player's second. Which pairing comes first moves on each
    # hour, so passes through an evening cover them all.
    nested = [c for c in nested if all(L["p"] >= a.leg_min - 1e-9 for L in c["legs"])]
    first = int(time.time() // 3600) % len(NEST_PAIRS)
    seen = {}
    for c in sorted(nested, key=lambda c: ((c["turn"] - first) % len(NEST_PAIRS), c["starts"])):
        c["turn"] = seen[c["id"]] = seen.get(c["id"], -1) + 1
    nested.sort(key=lambda c: (c["turn"], c["starts"]))
    nmax = getattr(a, "nest_max", 0)
    # The double-double slips, the same way: their own allowance (--dd-max; 0 since 12-8: every one), every player's first
    # slip, then every player's second, the pairing that leads moving on each hour.
    first, seen = int(time.time() // 3600) % 12, {}
    for c in sorted(dds, key=lambda c: ((c["turn"] - first) % 12, c["starts"])):
        c["turn"] = seen[c["id"]] = seen.get(c["id"], -1) + 1
    dds.sort(key=lambda c: (c["turn"], c["starts"]))
    dmax = getattr(a, "dd_max", 0)
    return out + (nested[:nmax] if nmax else nested) + (dds[:dmax] if dmax else dds), d


# Under 10% a double-double's market is a long shot whose book is a cent or two wide: a cent is a tenth of it or
# more, and the worst case of it held Stewart's 10+ points (his double-double 1.4% on 12-5) from +237 to +284.
# The floor for every board's hold: the Kalshi board's own market under --lo, the Polymarket board's (Kalshi's),
# the Novig board's (scan.dd_hold).
DD_OTHER_MIN = rules.get(None, "nba", "dd_other")   # 0.10: the lowest double-double market his 10+ lines are held to (rules.py)
SAME_GAME_S = 12 * 3600   # the two exchanges' start times for one game are within this (Kalshi's is worked out)


def stock_candidates(a):
    """The Steals + Blocks board (--league nbastk; Max, 12-1: add steals / blocks and steals + blocks):
    for every player with an open Kalshi steals (KXNBASTL), blocks (KXNBABLK) or steals + blocks
    (KXNBASTOCK) market on a game that has not started, that leg with one of his points, rebounds,
    assists, threes or points + rebounds + assists legs, and steals with blocks, both Yes
    (stock_pairs: every board's rule); and for a big man his points + rebounds + blocks,
    three legs (stock_trios).
    A stock leg is any of his milestones ("2+ steals" is Over 1.5) with a fair value of --leg-min to
    --hi, priced off the exchanges' books on that line by the one rule (scan.two_books), which today is
    Kalshi's own: Novig lists the three markets 20c to 50c wide, so its book only holds a thin Kalshi
    one inside its bid and ask. Nothing is shifted from another line. The other leg is the board's
    usual one (pick_leg): the milestone beside his main line, and the one the other side of it.
    The r's are his own, shrunk toward rotation players of his minutes (nba_correlations.json:
    stl_pts, blk_reb, stk_ast ...; +0.03 to +0.22), so the legs are close to unrelated: a slip is
    asked at --stock-r (0.15) or better, each player's --per best by lift over unrelated legs (--per 0 since 12-8: every one),
    one slip a pair of stats. Steals + blocks is never asked with steals or with blocks.
    On Polymarket (BOOK.stock_other) a stock milestone with no tight book of its own takes Kalshi's
    on the same line, held inside Polymarket's own bid and ask (scan.inside); its src says so."""
    d, by = sgp.load()
    key = {novig.norm(n): p for n, p in by.items()}
    board = BOOK.kalshi_props(a.before, dict(SERIES, KXNBAPRA="pra", **STOCK_SERIES))
    markets = nv_fetch("NBA", scan.STATS + ("pra",) + price.STOCKS)
    SEEN.update(kalshi=len(board), known=sum(1 for nm in board if nm in key), novig=len(markets))
    try:
        other = BOOK.stock_other(a.before) if BOOK.stock_other else {}
    except (SystemExit, Exception) as e:  # noqa: BLE001  the other exchange unread: this one's own books alone
        print(f"The other exchange's steals and blocks books were not read ({e})", file=sys.stderr)
        other = {}
    out = []
    for nm, info in board.items():
        p = key.get(nm)
        if not p or not any(s in info["stats"] for s in price.STOCKS):
            continue
        there = other.get(nm) or {}
        if there and abs(there["starts"] - info["starts"]) > SAME_GAME_S * 1000:
            there = {}   # his next game there is not this one
        rows = novig_game(novig.ladder(markets, p["name"])[1], info)
        info["starts"] = next((r["starts"] for v in rows.values() for r in v), info["starts"])
        others, stocks = {}, {}
        for stat in STOCK_WITH:
            kal, nv = info["stats"].get(stat) or [], rows.get(stat, [])
            who = p if stat in SERIES.values() else None   # a combined leg is read off a book or not taken (candidates)
            who, down = step_down(who, stat)
            L = pick_leg(stat, kal, nv, a, who, down=down) if kal else None
            L2 = pick_leg(stat, kal, nv, a, who, skip=(L["line"],), down=down) if L else None
            others[stat] = [x for x in (L, L2) if x and x["p"] >= a.leg_min - 1e-9]
        for stat in price.STOCKS:
            nv = {r["line"]: r for r in rows.get(stat, [])}
            for k in info["stats"].get(stat, []):
                # who: the line by name, so the other exchanges' feeds price it where Novig has no row (12-14; pick_leg's rule)
                b = scan.two_books(nv.get(k["line"]), k["bid"], k["ask"], a.max_spread, a.kalshi_spread, k.get("size"),
                                   who=k.get("who"), kname=k.get("book") or BOOK.book_of_ev, sport="nba", starts=k.get("starts"))
                fvb = scan.books_of(b[3]) if b else []
                o = None if b else next((x for x in there.get("stats", {}).get(stat, []) if x["line"] == k["line"]), None)
                if o:   # Kalshi's (BOOK.stock_other)
                    b = scan.two_books(nv.get(k["line"]), o["bid"], o["ask"], a.max_spread, a.kalshi_spread, o.get("size"),
                                       who=k.get("who"), kname=o.get("book") or "kalshi", sport="nba", starts=k.get("starts"))
                    if b:
                        ok = lambda x: x if 0 < x < 1 else None   # noqa: E731
                        fvb = scan.books_of(b[3])
                        b = (scan.inside(b[0], ok(k["bid"]), ok(k["ask"])), None, b[2], "Kalshi's book")
                if not b or not a.leg_min - 1e-9 <= b[0] <= a.hi:
                    continue
                L = {"stat": stat, "side": "over", "line": k["line"], "p": b[0], "fair": sgp.american(b[0]), "width": b[2],
                     "id": k["ticker"], "event": k["event"], "src": b[3]}
                if fvb:
                    L["fvb"] = fvb   # the books counted, for the page's logos (scan.books_of)
                if k["line"] in nv and nv[k["line"]]["ids"].get("over"):   # Novig's Over on the same line, for its price on the slip
                    L["nv"] = nv[k["line"]]["ids"]["over"]
                stocks.setdefault(stat, []).append(L)
        for ls in list(others.values()) + list(stocks.values()):
            for L in ls:
                L["text"] = f"{int(L['line'] + 0.5)}+ {NEST_WORD.get(L['stat']) or WORD[L['stat']]}"
        for r, la, lb in stock_pairs(d, by, p, stocks, others, a.stock_r, a.per):
            j = sgp.joint(r, la["p"], lb["p"])
            c = {"key": f"{la['id']},{lb['id']}", "tier": 2, "player": p["name"], "id": p["athlete_id"],
                 "team": p.get("team_abbr") or info["team"], "starts": info["starts"], "legs": [dict(la), dict(lb)],
                 "label": f"{la['text']} · {lb['text']}", "r": r, "j": j, "forced": False, "kind": "stocks",
                 "devig_r": sgp.devig_r(j, la["p"], lb["p"]), "book": "kalshi", "event": info["game"],
                 "rough": any(L["width"] > a.max_spread + 1e-9 for L in (la, lb)), "legs_x": 1 / (la["p"] * lb["p"])}
            if la.get("from") is not None or lb.get("from") is not None:
                c["model"] = True   # the other leg read off a higher Novig line (shift_leg): the page marks the slip *
            out.append(c)
        for rs, ls in stock_trios(d, by, p, stocks, others):   # a big man's points + rebounds + blocks (Max, 12-1)
            try:
                c = stock_trio_row(rs, ls, [L["text"] for L in ls])
            except (ValueError, ZeroDivisionError, OverflowError):
                continue
            c.update(player=p["name"], id=p["athlete_id"], team=p.get("team_abbr") or info["team"], starts=info["starts"],
                     book="kalshi", event=info["game"], rough=any(L["width"] > a.max_spread + 1e-9 for L in ls))
            if any(L.get("from") is not None for L in ls):
                c["model"] = True
            out.append(c)
    # The most lift over unrelated legs first, so a cut at --max (0 since 12-8: none) drops the slips nearest to unrelated.
    out.sort(key=lambda c: -c["j"] * c["legs_x"])
    return (out[:a.max] if a.max else out), d


def _team(s):
    """A college's name boiled down for matching: 'Michigan St.' and 'Michigan State' agree."""
    s = re.sub(r"[^a-z ]", "", s.lower().replace("&", " and ").replace("-", " "))
    return " ".join({"st": "state", "u": "university"}.get(w, w) for w in s.split())


CFB_MATCH = 0.6       # a Novig game is a Kalshi game when each of its teams matches at least this well (cfb_same)
CFB_CLEAR = 0.1       # and no other Kalshi game that day comes within this, on the two teams' average


def cfb_same(x, y, code):
    """How alike two spellings of a college are, 0 to 1: 1 only for the same code, or the same
    name once "St." and "NC" are written out. Anything short of that counts for less (x 0.8),
    so "South Carolina St." never passes for "North Carolina State" (0.9 letter for letter)."""
    if code:
        return 1.0 if x.upper() == y.upper() else 0.8 * difflib.SequenceMatcher(None, x.upper(), y.upper()).ratio()
    x, y = (" ".join({"nc": "north carolina", "miss": "mississippi"}.get(w, w) for w in _team(n).split()) for n in (x, y))
    return 1.0 if x == y else 0.8 * difflib.SequenceMatcher(None, x, y).ratio()


def college_match(name, ms, games):
    """(the book's game code, {Novig's team: the book's code}) for one Novig college game (its "A @ B" name and its
    markets), among a book's games in cfb_games' shape; None where none matches, or two come as close. By the game's
    day (the date in Kalshi's ticker, US Eastern) and both teams, by code or by name."""
    away, _, home = name.partition(" @ ")
    sub, full = {}, {}   # Novig's subject id -> the team's code, and its full name where a team total gives one
    for m in ms:
        if m["marketType"] in ("MONEY", "SPREAD"):
            for o in m["outcomes"]:
                sub[o.get("subjectId")] = o["name"] if m["marketType"] == "MONEY" else o["name"].rpartition(" ")[0]
        elif m["marketType"] == "TEAM_TOTAL":
            full[m["outcomes"][0].get("subjectId")] = m["description"].rsplit(" ", 2)[0]
    names = {t: [t] + [full[i] for i, c in sub.items() if c == t and i in full] for t in (away, home)}
    # Kalshi's ticker dates a game by its US Eastern day: four or five hours behind UTC
    days = {time.strftime("%y%b%d", time.gmtime(ms[0]["startsTs"] / 1000 - h * 3600)).upper() for h in (4, 5)}
    found = []
    for code, g in games.items():
        if g["day"] not in days or len(g["teams"]) != 2:
            continue
        (k0, n0), (k1, n1) = g["teams"].items()
        same = lambda t, k, n: max([cfb_same(t, k, True)] + [cfb_same(x, n, False) for x in names[t][1:]])   # noqa: E731
        for x, y in ((away, home), (home, away)):
            s0, s1 = same(x, k0, n0), same(y, k1, n1)
            if min(s0, s1) >= CFB_MATCH:
                found.append(((s0 + s1) / 2, code, {x: k0, y: k1}))
    found.sort(key=lambda f: -f[0])
    if not found or any(f[1] != found[0][1] and f[0] > found[0][0] - CFB_CLEAR for f in found[1:]):
        return None
    return found[0][1], found[0][2]


# The conferences whose games get Polymarket's race slips (Max, 12-9: "Let's run those for p5 vs p5 teams"), by the names
# Polymarket gives a team's conference: the ACC, Big Ten, Big 12, SEC and Big East. The Pac-12 (three teams on 12-9)
# is not one of them.
RACE_CONFERENCES = {"Atlantic Coast", "Big Ten", "Big 12", "Southeastern", "Big East"}


_COLLEGE_EX = {}   # (sport) -> {book: its college games}, read once a run (college_exchanges)


def college_exchanges(sport, a):
    """{book: games in cfb_games' shape}: Kalshi's and Polymarket's college games off their feeds' lists (as
    scan.college_feed reads them), for ProphetX's rungs (builds.cfb_candidates' ex_books). A book whose feed is not live,
    or whose list can't be read, is left out."""
    if sport in _COLLEGE_EX:
        return _COLLEGE_EX[sport]
    import types
    got = {}
    try:
        import game_lines
        import live_books
        aa = types.SimpleNamespace(before=getattr(a, "before", None))
        for b in game_lines.PRICED:
            if live_books.wait_live(b) is None:
                continue
            try:
                if b == "kalshi":
                    import scan_kalshi as K
                    got[b] = K.cfb_games(aa, K.CBB_SERIES if sport == "cbb" else K.CFB_SERIES)
                elif b == "prophetx":
                    import scan_prophetx as X
                    got[b] = X.px_cbb_games(aa) if sport == "cbb" else X.px_cfb_games(aa)
                else:
                    import scan_polymarket as P
                    got[b] = P.cfb_rows(aa, sport)
            except (Exception, SystemExit) as e:  # noqa: BLE001
                print(f"{b}'s {sport} lines were not read for ProphetX's rungs ({type(e).__name__}: {e})", file=sys.stderr)
    except Exception as e:  # noqa: BLE001
        print(f"the exchanges' {sport} lines were not read for ProphetX's rungs ({type(e).__name__}: {e})", file=sys.stderr)
    _COLLEGE_EX[sport] = got
    return got


def cfb_candidates(a, sport="cfb"):
    """College football (--league cfb): the Novig CFB board's slips (scan.cfb_candidates:
    the underdog's moneyline with the Under, spread + total, team totals, the first half),
    asked as Kalshi combos. The model, its r's and every leg's fair value are that board's:
    Novig's own two-sided book on the line. A leg is only put on a line Kalshi lists too, so a
    slip sits on the line nearest even money that both sites have. Kalshi lists "X wins",
    "X wins by over 7.5", "Over 50.5" and "X over 24.5 points", for the game and for the first
    half: a favourite's spread, an Over and a moneyline are Yes legs; the underdog's spread
    is No on the favourite's "wins by over", an Under is No on the Over. A game is matched
    by its day (the date in Kalshi's ticker, US Eastern) and both teams, by code or by name.
    sport "cbb": the Novig CBB board's slips instead, the same way, on the book's college basketball games
    (BOOK.cbb_games, in cfb_games' shape). The one college basketball builder on every book (Max, 12-8: "ONE
    builder"): ProphetX's since 12-5 ("Add px for cbb. Same scans"), Kalshi's and Polymarket's since 12-8, which ran
    a builder of their own until then (cbb_candidates: a game's spread with its total, and on Kalshi the board's
    other slips beside it, cbb_more). A slip with a leg the book does not list is not made there (ProphetX lists no
    college team totals; Polymarket's are not seen)."""
    games = BOOK.cbb_games(a) if sport == "cbb" else BOOK.cfb_games(a)
    kmap = {}    # a Novig outcome id -> the Kalshi leg that wins with it
    # The first half's winner as this book lists it (12-9): Kalshi's and Polymarket's have a tie that loses the leg
    # ("h1win"), ProphetX's is two-way, a tie no bet ("h1ml"), as Novig's
    H1_WIN = "h1win" if BOOK is not None and BOOK.name in ("kalshi", "polymarket") else "h1ml"

    def listed(name, ms):
        hit = college_match(name, ms, games)
        if not hit:
            return None
        code, abbr = hit
        mk = games[code]["mk"]

        def on(L):
            if L["team"] is not None and L["team"] not in abbr:
                return False
            pre, team = "h1" if L["half"] else "", abbr.get(L["team"])
            if L["stat"] == "ml" and L["half"]:   # the first half's: three-way (a tie loses) on Kalshi and Polymarket, two-way on ProphetX
                k, yes = mk.get((H1_WIN, team, 0.0)), True
            elif L["stat"] == "ml":
                k, yes = mk.get(("ml", team, 0.0)), True
            elif L["stat"] == "race":   # Polymarket's race to X points (race.py): the team's own side of the race
                k, yes = mk.get(("race", team, L["line"])), True
                o = mk.get(("race", next((v for t, v in abbr.items() if t != L["team"]), None), L["line"]))
                if k and o and not o["ticker"].endswith("~") and o["ticker"] != k["ticker"]:
                    k = dict(k, vs=o["ticker"])   # the other team's market, whose No is this one's Yes too (race_book)
            elif L["stat"] == "cover":   # "X -7.5" is X wins by over 7.5; "X +7.5" is the other team not doing so
                other = next(v for t, v in abbr.items() if t != L["team"])
                k, yes = (mk.get((pre + "cover", team, -L["line"])), True) if L["line"] < 0 else (mk.get((pre + "cover", other, L["line"])), False)
            elif L["stat"] == "tot":
                k, yes = mk.get((pre + "tot", None, L["line"])), L["side"] == "over"
            else:   # a team's total, the game's or the first half's (h1tt, 12-17)
                k, yes = mk.get(("h1tt" if L["half"] else "tt", team, L["line"])), L["side"] == "over"
            if k:
                kmap[L["id"]] = dict(k, yes=yes, code=code)
            return bool(k)

        def lines(stat, team):
            """The book's full-game lines for this team's spread (in Novig's sign: -30.5 where it lays the points)
            or the total's, for scan.curve_legs: Kalshi's rungs Novig doesn't list (Max, 12-9, "New slips on Kalshi
            rungs only")."""
            if stat == "tot":
                return [ln for (kind, _, ln) in mk if kind == "tot"]
            me = abbr.get(team)
            if stat != "cover" or me is None:
                return []
            return [-ln if t == me else ln for (kind, t, ln) in mk if kind == "cover" and t in abbr.values()]
        def books(stat, team, side, line):
            """[(book, bid, ask, size)]: the book's own book on one of its rungs, on the leg's side, off its live feed
            (none without one), for scan.curve_blend."""
            import game_lines
            if stat == "tot":
                key, yes = ("tot", None, line), side == "over"
            else:
                me = abbr.get(team)
                other = next((v for t, v in abbr.items() if t != team), None)
                key, yes = (("cover", me, -line), True) if line < 0 else (("cover", other, line), False)
            r = mk.get(key)
            try:
                got = game_lines.feed_book(BOOK.name, r) if r else None
            except Exception:  # noqa: BLE001  no feed: the curve alone
                got = None
            return [(BOOK.name,) + ((got[0], got[1]) if yes else line_no(got[0], got[1])) + (got[2],)] if got else []
        def win_books(team):
            """[(book, bid, ask, size)]: the book's own three-way first-half winner for this team, off its live feed."""
            import game_lines
            r = mk.get((H1_WIN, abbr.get(team), 0.0))
            try:
                got = game_lines.feed_book(BOOK.name, r) if r else None
            except Exception:  # noqa: BLE001
                got = None
            return [(BOOK.name,) + tuple(got[:3])] if got else []
        # The book's own rungs Novig doesn't list, priced along the curve: Kalshi's (Max asked for Kalshi's, 12-9) and
        # ProphetX's (Max, 12-14, on 3 slips priced on the ProphetX CBB tab: "Lines don't need to be tight on PX, we just
        # have to have a good FV"). ProphetX lists one line a game, seldom the one Novig is tight on, so a slip was made
        # only where the two met. Its rung is Novig's nearest tight line (with the exchanges' books on it) moved along
        # the curve, with the exchanges' own books on the rung itself (ex_books; ProphetX's too since 12-24). On every book's board a leg is as wide as the books that priced it, not Novig's book alone
        # (scan.cfb_candidates; Polymarket's too since 12-14: a line Kalshi is tight on where Novig is wide is a leg).
        kal = BOOK is not None and BOOK.name == "kalshi"
        px = BOOK is not None and BOOK.name == "prophetx"

        def ex_books(stat, team, side, line):
            """ProphetX's rung: Kalshi's, Polymarket's and ProphetX's own books on that very line, off their live feeds (the fair
            value list's books; Max, 12-14: "It shouldn't just use 'if Novig is tight'. We have a fair value list for
            this very reason"), weighed with the curve by the one rule (scan.curve_blend): a tight exchange book on the
            rung carries it."""
            import game_lines
            out = []
            for b, xg in college_exchanges(sport, a).items():
                hit = college_match(name, ms, xg)
                if not hit:
                    continue
                xc, xa = hit
                xmk = xg[xc]["mk"]
                if stat == "tot":
                    key, yes = ("tot", None, line), side == "over"
                else:
                    me, other = xa.get(team), next((v for t, v in xa.items() if t != team), None)
                    key, yes = (("cover", me, -line), True) if line < 0 else (("cover", other, line), False)
                r = xmk.get(key)
                try:
                    got = game_lines.feed_book(b, r) if r else None
                except Exception:  # noqa: BLE001  no feed: that book adds nothing
                    got = None
                if got:
                    out.append((b,) + ((got[0], got[1]) if yes else line_no(got[0], got[1])) + (got[2],))
            return out
        on.lines, on.books = (lines, books) if kal else (lines, ex_books) if px else (None, None)
        on.three_way = H1_WIN == "h1win"
        on.win_books = win_books if on.three_way else None
        # Polymarket's races to X points (scan.race_legs; Max, 12-9: "lets model this on Poly."): the X's it lists on the game
        pm = BOOK is not None and BOOK.name == "polymarket"
        # only where both teams are in a power conference (RACE_CONFERENCES; Max, 12-9: "Let's run those for p5 vs p5 teams")
        p5 = all(c in RACE_CONFERENCES for c in (games[code].get("conf") or {}).values()) and len(games[code].get("conf") or {}) == 2
        on.races = (lambda: sorted({ln for (kind, _, ln) in mk if kind == "race"})) if pm and p5 else None
        seen_books = {}

        def race_book(team, x):
            """(bid, ask, size) of the team's Yes in the race to x off Polymarket's books (its feed, else REST; dust left
            out): the team's own market, and the other team's market turned round, since one or the other gets there
            first (Polymarket lists one market a team, "Will BYU reach 10 points before Utah State?", seen 12-9). The
            best bid and best ask of the two; the size the thinner of the markets used. None where neither can be read."""
            import scan_polymarket as P

            def one(t):
                r = mk.get(("race", t, float(x)))
                if not r:
                    return None
                tk = r["ticker"]
                inv = tk.endswith(P.INV)
                slug = tk[:-len(P.INV)] if inv else tk
                if slug not in seen_books:
                    seen_books[slug] = P.book(slug, strict=True)
                got = seen_books[slug]
                if not got:
                    return None
                return depth.flip(got[0], got[1]) + (got[2],) if inv else got   # (flip keeps each side's top turned round)
            me = abbr.get(team)
            other = next((v for t, v in abbr.items() if t != team), None)
            own = one(me)
            them = one(other) if other else None
            if them and mk.get(("race", other, float(x)), {}).get("ticker") == (mk.get(("race", me, float(x))) or {}).get("ticker", "") + P.INV:
                them = None   # one market for the two teams: the other side is this market's own
            if them:
                them = depth.flip(them[0], them[1]) + (them[2],)
            if not own or not them:
                return own or them
            bid, ask = max(own[0], them[0]), min(own[1], them[1])
            sizes = [s for s in (own[2] if own[0] == bid or own[1] == ask else None, them[2] if them[0] == bid or them[1] == ask else None) if s is not None]
            return bid, ask, (min(sizes) if sizes else None)
        on.race_book = race_book if pm else None
        return on
    listed.games = games   # the board's own games, for the ones Novig doesn't list (scan.college_stubs)
    fv_at = time.time()   # when the fair values were read, here (Novig's, by the Novig CFB board); kept on each row for place
    gone = getattr(scan, "COLLEGE_DROP", {}).get((BOOK.name if BOOK else None, sport), ())   # kinds off on this book (12-15)
    rows, _ = scan.cfb_candidates(argparse.Namespace(league=sport, max_spread=a.max_spread, alts=False, max=0), listed,
                                  **({"drop": gone} if gone else {}))
    out, seen_keys = [], set()
    for c in rows:
        if a.before and c["starts"] >= a.before:
            continue
        legs = []
        for L in c["legs"]:
            k = kmap[L["id"]]
            legs.append(dict(L, nv=L["id"], id=k["ticker"], event=k["event"], yes=k["yes"], src="pinnacle" if L.get("sharp") else "novig"))   # CBB: a first-half leg is Pinnacle's
            if L["stat"] == "race":
                # the race model's (scan.race_legs), off the moneyline and total: no Novig outcome (nv None, so the one-minute
                # refresh and legFair leave it alone); scan_kalshi.college_again prices it again on ↻ and the Bet
                bk = L["race"].get("book")
                legs[-1].update(nv=None, src="model", race={k: v for k, v in L["race"].items() if k != "cell"},
                                **{"from": "the race model, off the moneyline and total" + (f" (Polymarket's book {bk[0]:.0%} / {bk[1]:.0%})" if bk else "")})
            if L.get("xonly"):
                # a line Novig doesn't list (or has one side of), off Kalshi's and Polymarket's own books on it
                # (scan.college_own_legs): no Novig outcome (nv None). It carries no "from", so the one-minute refresh
                # reads those books again by the markets in "ex" (legFair.js legKey, leg_refresh.price_line), as
                # college_again does on ↻ and the Bet
                legs[-1].update(nv=None, src=(L.get("fvb") or ["kalshi"])[0] if len(L.get("fvb") or []) == 1 else "both")
            if L.get("curve"):
                # a Kalshi rung Novig doesn't list, off Novig's nearest tight line along the curve (scan.curve_legs):
                # no Novig outcome of its own (nv None, so the one-minute refresh and legFair leave it alone); "from"
                # says where it came from, and college_again moves it again on ↻ and the Bet
                own = L.get("curve_src") not in (None, "curve")   # Kalshi's own book on the rung carried the weight
                legs[-1].update(nv=None, src="curve", **{"from": f"{' and '.join(b.capitalize() for b in (L.get('fvb') or []) if b != 'novig') or BOOK.name.capitalize()}'s book on the line, with Novig's {L['curve']['text']} on the curve" if own
                                                          else f"Novig's {L['curve']['text']} on the curve"})
                if L["curve"].get("by"):   # moved from an exchange's own line, not Novig's
                    legs[-1]["from"] = legs[-1]["from"].replace("Novig's " + L["curve"]["text"],
                                                                " and ".join(b.capitalize() for b in L["curve"]["by"]) + "'s " + L["curve"]["text"])
        code = kmap[c["legs"][0]["id"]]["code"]
        p = 1.0
        for L in legs:
            p *= L["p"]
        key = ",".join(f"{L['id']}:{'yes' if L['yes'] else 'no'}" for L in legs)
        if key in seen_keys:
            continue   # a stand-in for a game Novig's own entry already made this slip on (scan.college_stubs): the first stands
        seen_keys.add(key)
        out.append(dict(c, key=key, tier=1, id=code, team=sport.upper(),
                        legs=legs, book="kalshi", event=code, legs_x=1 / p, fv_at=fv_at))
    return (out[:a.max] if a.max else out), {"generated_at": time.strftime("%Y-%m-%d", time.gmtime())}


NHL_SERIES = {"KXNHLGOAL": "g", "KXNHLAST": "ast", "KXNHLPTS": "pts"}   # Kalshi's NHL skater props: 1+, 2+, 3+
NHL_WORD = {"g": "goal", "ast": "assist", "pts": "point"}
# (skater A's leg, teammate B's leg) as (stat, line): the slips of nhl_teammate_correlations.json Kalshi can make.
# A goal with his linemate's assist or point, both 1+ points, and for the high scorers 2+ points (Max, 12-3:
# also assist and goals & points and points for high points players, like McDavid & Leon, maybe Bouchard):
# a 2+ points leg is asked only where Kalshi lists it and its fair value is --lo or better, which only the
# high scorers' is. Assists + assists runs 0.05 to 0.10, under the cut.
NHL_KINDS = ((("g", 0.5), ("ast", 0.5)), (("g", 0.5), ("pts", 0.5)), (("pts", 0.5), ("pts", 0.5)),
             (("g", 0.5), ("pts", 1.5)), (("pts", 1.5), ("pts", 0.5)), (("pts", 1.5), ("pts", 1.5)))


def nhl_together(pair, a):
    """(they play together, why not). Two forwards or two defencemen: --line-share or more of the lighter
    one's 5-on-5 minutes this season on one line or pair (MoneyPuck's lines, in the teammates file).
    A forward with a defenceman are never on one 5-on-5 unit in that data: their own r decides (the
    power play is where McDavid and Bouchard play together). A file with no line shares (MoneyPuck
    unread): the r's alone, as for a forward with a defenceman."""
    line = pair.get("line")
    if line is None:
        return True, None
    return line[1] >= a.line_share, f"{line[1]:.0%} of 5-on-5 together"


def nhl_mate_pair(M, ka, kb, a, team, na, nb, cache=None):
    """The tests every book's NHL teammates take on a pair of skaters (12-8, one builder: Kalshi's nhl_candidates, which
    ProphetX NHL runs, and Novig's scan.nhl_mate_candidates). ka, kb: their keys in nhl_teammate_correlations.json (M);
    team, na, nb: as tonight's lines read them. In order: --mate-games games together; --line-share of the lighter
    one's 5-on-5 minutes on one line (nhl_together; not asked where the scan has no --line-share); on one line or one
    power-play unit on Daily Faceoff's page today, and not two forwards on its third or fourth line alone (12-8,
    nhl_tonight.low_line) (Max, 12-5, Compare's NHL card: "Are these actually correlated bets?
    They play together?", then "Yes please"; none of it without --tonight). cache: {(name, name): what the page said},
    for a book that asks a pair both ways round. -> (None, why) where it fails ("games", "apart", "split", "low"), else
    ({"pair", "together" (nhl_together's why), "tn", "tonight" (the page's word), "tline" (the line they share tonight,
    "TB F2": Compare caps a line's slips together, Max 12-5), "tnames", "listed", "new"}, None).
    "listed" (12-22, a scan with --nhl-new-line: Novig's): two forwards on one first or second line on that page. The line
    decides, not the past: --line-share is not asked here, nor --nhl-own in nhl_mate_slip. "new": --line-share is short,
    so the r is cut by --nhl-new-cut there. (Shift charts of 1,635 games: a pair's first game on a line has a points r of
    +0.49, linemates of 11 games or more +0.54; a new pair's own past r, below 0 or over 0.25, +0.49 and +0.51.)"""
    pair = M["pairs"].get(f"{ka}>{kb}")
    if not pair or pair["n"] < (getattr(a, "mate_games", None) or 0):
        return None, "games"
    ok, why = nhl_together(pair, a) if getattr(a, "line_share", None) is not None else (True, None)
    on = getattr(a, "tonight", True)
    listed = bool(on and getattr(a, "nhl_new_line", None) and ka.endswith("|F") and kb.endswith("|F")
                  and str(nhl_tonight.line_of(team, na, nb)).split(" ")[-1] in ("F1", "F2"))
    if not ok and not listed:
        return None, "apart"
    k = tuple(sorted((na, nb)))
    if cache is not None and k in cache:
        tn, tonight = cache[k]
    else:
        tn, tonight = nhl_tonight.together(team, na, nb) if on else (None, None)
        if cache is not None:
            cache[k] = (tn, tonight)
        if tn is False:
            print(f"NHL: {na} + {nb} dropped: {tonight}", file=sys.stderr)
    if tn is False:
        return None, "split"
    # third and fourth lines out, all books (Max, 12-8: "yes cut F3 and F4, all books"; nhl_tonight.low_line)
    low = nhl_tonight.low_line(team, na, nb) if on and tn else None
    if low:
        if cache is None or ("low",) + k not in cache:   # once a pair, where a book asks it both ways round
            print(f"NHL: {na} + {nb} dropped: {low} tonight", file=sys.stderr)
        if cache is not None:
            cache[("low",) + k] = low
        return None, "low"
    tline = nhl_tonight.line_of(team, na, nb) if on and tn is not None else None
    return {"pair": pair, "together": why, "tn": tn, "tonight": tonight, "tline": tline,
            "tnames": nhl_tonight.line_names(team, na, nb) if tline else [], "listed": listed, "new": listed and not ok}, None


def nhl_mate_slip(M, A, B, x, lx, y, ly, La, Lb, a, info=None):
    """One teammates slip's tests, every book's: A's leg (x, at line lx) with B's (y, ly). A, B: the skaters as
    scan.nhl_mate_r reads them ({"key", "grp", "name", "team_abbr"}); La, Lb: the legs ("line", "p"). The pair's own r on
    their games at these lines (the file's [shrunk, own, ...]) at --nhl-own or more; a leg over one point (2+ points)
    at --nhl-two or more, the high scorers only (Max, 12-3); the r at tonight's share of ice time together
    (scan.nhl_mate_r, nhl_share_r; Max, 12-5) at --mate-r or more. A test the scan has no option for is not asked.
    12-29 (Max, "Make all four", after 20 reviews of the r's): two forwards at --line-share are not held to --nhl-own.
    info: nhl_mate_pair's: a "listed" pair is not asked for its own r, a "new" one's r is cut by --nhl-new-cut.
    -> (r, own r, games together, note) or None."""
    pair = M["pairs"].get(f"{A['key']}>{B['key']}") or {}
    own = (pair.get(f"{x}_{y}") or {}).get(f"{lx}|{ly}")
    info = info or {}
    # two forwards who pass --line-share need an own r, of any size (12-29: pairs under 0.25 went on to hit as priced)
    line = (pair.get("line") or [0, 0])[1]
    mates = (getattr(a, "line_share", None) is not None and line >= a.line_share
             and A["key"].endswith("|F") and B["key"].endswith("|F"))
    if getattr(a, "nhl_own", None) is not None and not info.get("listed") and (not own or (own[1] < a.nhl_own and not mates)):
        return None
    if getattr(a, "nhl_two", None) and any(L["line"] > 1 and L["p"] < a.nhl_two for L in (La, Lb)):
        return None
    r, n, note = scan.nhl_mate_r(M, A, B, x, lx, y, ly, tonight=getattr(a, "tonight", True))
    if r is not None and info.get("new"):
        r = round(r - a.nhl_new_cut, 4)
        note = " · ".join(x for x in (note, f"new line: r less {a.nhl_new_cut:g}, {r:+.2f}") if x)
    if r is None or r < a.mate_r:
        return None
    return r, own, n, note


def nhl_candidates(a):
    """NHL (--league nhl; Max, 12-3: keep NHL pairs low, only guys that play together and have a
    correlation): two teammates' legs as Kalshi combos, Yes + Yes (NHL_KINDS). Asked only for a pair
    that plays together (nhl_together: the same line or defence pair for --line-share of their 5-on-5
    minutes; we can get most things from MoneyPuck) with --mate-games or more games together this season
    and last (nhl_teammate_correlations.json, 15 at the least), and only a slip whose own r on their
    games is --nhl-own or better and whose shrunk r is --mate-r or better. A pair's --per-pair slips
    with the most lift over unrelated legs, each skater in at most --per, at most --max a pass (both 0 since 12-8: no count).
    12-3's look: Evangelista 1+ assist with Hischier 1+ goal at 9.22x on Robinhood (Kalshi's combo), fair
    7.7x at their r of 0.23: Kalshi's makers price teammates near unrelated. Each leg is priced off
    Novig's book on that line and the exchanges' own by the one rule (pick_leg)."""
    M = json.load(open(scan.NHL_MATES))
    names = {}
    for k, sk in M["skaters"].items():
        names.setdefault(novig.norm(sk["name"]), []).append(k)
    board = BOOK.kalshi_props(a.before, NHL_SERIES)
    try:
        markets = novig.fetch("NHL", tuple(NHL_SERIES.values()))
    except (SystemExit, Exception) as e:  # noqa: BLE001  Kalshi's own books still price the legs
        print(f"Novig's NHL book was not read ({e}): legs off Kalshi's books alone", file=sys.stderr)
        markets = []
    NHL_READ.update(board=board, markets=markets)   # the game-line slips (nhlline_candidates) read them again
    games = {}   # Kalshi's game code -> [(data key, his Kalshi code, {(stat, line): leg}, starts)]
    for nm, info in board.items():
        keys = names.get(scan.NHL_ALIAS.get(nm, nm)) or []
        if len(keys) != 1:   # not in the data (no teammate with 15 games beside him), or two skaters of that name
            continue
        code = next((k["ticker"].split("-")[2] for v in info["stats"].values() for k in v), None)
        if code is None:
            continue   # no prop row on him (12-8: one such skater stopped every ProphetX NHL pass, StopIteration)
        rows = novig_game(scan.nhl_ladder(markets, info["name"])[1], info) if markets else {}   # through NHL_ALIAS
        legs = {}
        for stat, kal in info["stats"].items():
            for line in (0.5, 1.5):
                k = [k for k in kal if k["line"] == line]
                L = pick_leg(stat, k, rows.get(stat, []), a) if k and (stat == "pts" or line == 0.5) else None
                if L and line > 1 and L["p"] < a.nhl_two:
                    continue   # 2+ points: the high scorers only
                if L:
                    L.update(yes=True, text=f"{int(line + 0.5)}+ {NHL_WORD[stat]}{'s' if line > 1 else ''}")
                    legs[stat, line] = L
        if legs:
            games.setdefault(info["game"], []).append((keys[0], code, legs, info["starts"]))
    out, SEEN_NHL = [], {"pairs": 0, "apart": 0, "split": 0, "low": 0, "weak": 0}
    for game, sk in games.items():
        sides = BOOK.nhl_kalshi_teams(game, [x[1] for x in sk])
        for i, (ka, ca, la_, starts) in enumerate(sk):
            for kb, cb, lb_, _ in sk[i + 1:]:
                if not sides or ca.startswith(sides[0]) != cb.startswith(sides[0]):
                    continue   # not teammates tonight (or the game's teams could not be read)
                # the pair's tests, every book's (nhl_mate_pair): games together, one line, tonight's lines
                S = M["skaters"]
                info, fail = nhl_mate_pair(M, ka, kb, a, S[ka]["team"], S[ka]["name"], S[kb]["name"])
                if fail == "games":
                    continue
                SEEN_NHL["pairs"] += 1
                if fail:
                    SEEN_NHL[fail if fail in ("apart", "low") else "split"] += 1
                    continue
                pair, why, tn, tonight, tline, tnames = (info[k] for k in ("pair", "together", "tn", "tonight", "tline", "tnames"))
                mine = []
                who = {k: {"key": k, "grp": S[k]["grp"], "name": S[k]["name"], "team_abbr": S[k]["team"]} for k in (ka, kb)}
                for (pa, Ma), (pb, Mb) in (((ka, la_), (kb, lb_)), ((kb, lb_), (ka, la_))):
                    for (x, lx), (y, ly) in NHL_KINDS:
                        if (x, lx) not in Ma or (y, ly) not in Mb or (x == y and lx == ly and pa == kb):
                            continue   # points + points at the same lines: once a pair
                        L1, L2 = Ma[x, lx], Mb[y, ly]
                        # each slip's tests, every book's (nhl_mate_slip): their own r, a 2+ points leg, the r at
                        # tonight's share of ice time together
                        got = nhl_mate_slip(M, who[pa], who[pb], x, lx, y, ly, L1, L2, a)
                        if not got:
                            continue
                        rt, own, _, rnote = got
                        j = sgp.joint(rt, L1["p"], L2["p"])
                        mine.append((j / (L1["p"] * L2["p"]), pa, pb, L1, L2, rt, own[1], j, rnote))
                if not mine:
                    SEEN_NHL["weak"] += 1
                for lift, pa, pb, L1, L2, r, own, j, rnote in top(sorted(mine, key=lambda m: -m[0]), a.per_pair):
                    A, B = M["skaters"][pa]["name"], M["skaters"][pb]["name"]
                    last = lambda nm_: nm_.split()[-1]   # noqa: E731
                    # each leg names its skater, as the label does (Max, 12-4, Compare: this row's chips "1+ G", "1+ AST"
                    # under the Novig row's "Snuggerud 1+ G", "Holloway 1+ AST")
                    N1, N2 = dict(L1, text=f"{last(A)} {L1['text']}", pl=A), dict(L2, text=f"{last(B)} {L2['text']}", pl=B)   # pl: his full name (two Hughes on one team, 12-9)
                    out.append({"key": f"{L1['id']},{L2['id']}", "tier": 1, "player": f"{A} + {B}", "id": f"{pa}+{pb}",
                                "team": M["skaters"][pa]["team"], "starts": starts, "legs": [N1, N2],
                                "label": f"{N1['text']} · {N2['text']}", "r": r, "own_r": own,
                                "games": pair["n"], "together": why, "tonight": " · ".join(x for x in (tonight, rnote) if x) or None,
                                "tonight_ok": tn, "nhl_line": tline, "nhl_line_names": tnames, "j": j, "forced": False,
                                "devig_r": sgp.devig_r(j, L1["p"], L2["p"]), "book": "kalshi", "event": game, "kind": "mates",
                                "rough": any(L["width"] > a.max_spread + 1e-9 for L in (L1, L2)), "legs_x": 1 / (L1["p"] * L2["p"])})
    if a.nhl_max_fair:   # long shots: the r's least sure there, and a scan spent on them
        out = [c for c in out if c["j"] >= 100 / (a.nhl_max_fair + 100) - 1e-9]
    # each skater in at most --per slips, the most lift first (--per 0, every book's since 12-8: every slip)
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    seen, kept = {}, []
    for c in out:
        who = c["id"].split("+")
        if not a.per or all(seen.get(w, 0) < a.per for w in who):
            kept.append(c)
            for w in who:
                seen[w] = seen.get(w, 0) + 1
    print(f"NHL: {SEEN_NHL['pairs']} teammate pairs with Kalshi legs tonight, {SEEN_NHL['apart']} not on one line, "
          f"{SEEN_NHL['split']} apart on tonight's lines, {SEEN_NHL['low']} on a third or fourth line, {SEEN_NHL['weak']} with no slip at the r cuts; {len(kept)} slips", file=sys.stderr)
    return (kept[:a.max] if a.max else kept), M


# ---------------------------------------------------------------- the NHL game-line slips, one builder a kind
# Max, 12-8: "One app. One rule". A game's lines with each other, and a skater's leg with a game line, are built once,
# here, for Novig's NHL board (scan.nhl_game_candidates, scan.nhl_line_candidates; ProphetX's NHL game lines are
# Novig's on its markets) and for Kalshi's (nhlline_candidates). Each book hands in its own legs, read off its own
# markets: [(the event in nhl_line_correlations.json, its strike or None, +1 the event / -1 its complement, leg)].

def nhl_game_pairs(legs, rof, fam, min_r, row, lift):
    """One game's lines two at a time (scan.nhl_line_pair_r: the measured r of the two events, either order), on the
    sides that go together: two legs of one family (one market's two sides, two puck lines) are not paired. Asked
    where the r is min_r or more (rules.py's game_r, 0: every pairing whose sides go together). The game's
    scan.NHL_GAME_PER with the most lift over unrelated legs (lift(row); 0, every book's since 12-8: every pairing,
    the most lift first). row(leg, leg, r, shape)."""
    mine = []
    for i, (e1, s1, g1, L1) in enumerate(legs):
        for e2, s2, g2, L2 in legs[i + 1:]:
            if fam.get(e1) == fam.get(e2) or L1["id"] == L2["id"]:
                continue
            r = rof(e1, s1, e2, s2)
            if r is None or g1 * g2 * r < min_r:
                continue
            mine.append(row(L1, L2, g1 * g2 * r, f"{e1}+{e2}"))
    mine.sort(key=lambda c: -lift(c))
    return top(mine, scan.NHL_GAME_PER)


# A skater's leg with a game line: the kinds of line a book no longer asks (Max, 12-15: "Can we study plays that are never EV?", then "Go." on the list). Novig:
# Over 493 slips and none at +3% (best -4.4%), his team's total 679 and 1, his moneyline 688 and 6 (none at +8%);
# Kalshi: puck line 550 and 5, moneyline 467 and 2, Over 230 and 2. Novig's puck line (13 plays) stays.
NHL_LINE_DROP = {"novig": ("over", "tt", "win"), "kalshi": ("cover", "win", "over")}


def nhl_skater_lines(book, p, legs, lines, role, a, row):
    """A skater's legs [(stat, line, leg)] with his game's lines (each read from his team's side), on the side that
    goes with each: the role r (book_util.nhl_role, by position and ice time) at --line-r or more. rules.py's
    line_each_kind: 1, his best with each kind of line (row's "kind"), --per in all; 0, his --per highest r. row(his
    leg, the line's, r)."""
    mine, gone = [], NHL_LINE_DROP.get(book, ())
    for stat, line, L in legs:
        for ev, strike, sign, LL in lines:
            if (LL.get("kind") or LL.get("stat")) in gone:
                continue
            r = role(p, stat, line, ev, strike)
            if r is None or sign * r < a.line_r:
                continue
            mine.append(row(L, LL, sign * r))
    mine.sort(key=lambda c: -c["r"])
    if not rules.get(book, "nhl", "line_each_kind"):
        return top(mine, a.per)
    kinds, keep = set(), []
    for c in mine:   # his best with each kind of line (moneyline, puck line, total), --per in all
        if c["kind"] not in kinds and (not a.per or len(keep) < a.per):
            kinds.add(c["kind"])
            keep.append(c)
    return keep


NHL_READ = {}   # this pass's Kalshi NHL props and Novig's NHL book, as nhl_candidates read them
NHL_LINE_SERIES = {"KXNHLGAME": "win", "KXNHLSPREAD": "cover", "KXNHLTOTAL": "over"}   # what Kalshi's NHL combos take
# Kalshi's NHL lines read for the fair value of any book's NHL line: its combos' three and its team totals (Max, 12-17,
# a TOR o2.5 team total on Kalshi beside the Live FVs row of the leg at Novig's book alone: "Why isn't that FV on live
# feed?"). The team totals are watched by the Kalshi feed and counted in a leg's fair (game_lines.feed_lines); the
# Kalshi NHL board's own builds still take NHL_LINE_SERIES alone (no team totals in its combos).
NHL_FEED_SERIES = dict(NHL_LINE_SERIES, KXNHLTEAMTOTAL="tt")
NHL_LINE_NOVIG = {"MONEY": "win", "SPREAD": "cover", "TOTAL": "over"}


def nhl_games(a):
    """Kalshi's NHL moneyline, puck line (1.5 only: the line the data measures) and total markets on games
    that have not started, each priced as nfl_games prices the NFL's (line_price: the one rule, book_util.line_fair,
    on Novig's book on the same line and this book's own); a No leg is the No's own fair value. {Kalshi's game code: {"starts", "teams", kind: [row with p, q, width, src, nv]}}.
    Kalshi's team codes are the data's; Novig's go through scan.NHL_TEAM (NJD, LAK...)."""
    games, more = BOOK.nfl_game_rows(a, NHL_LINE_SERIES, {}), feed_more("nhl", a)
    nv = {}
    for m in nv_catalog({"league": "NHL", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(NHL_LINE_NOVIG)}):
        o, kind = m.get("outcomes") or [], NHL_LINE_NOVIG[m["marketType"]]
        if len(o) != 2 or not all(x.get("outcomeId") for x in o):
            continue
        code = lambda n: scan.NHL_TEAM.get(n.split()[0], n.split()[0])   # noqa: E731
        book = nv.setdefault(m["eventId"], {"teams": set(), "starts": m.get("startsTs"), "ids": {}})
        t = scan.two_way(m)
        keys = []
        if kind == "win":
            book["teams"] |= {code(x["name"]) for x in o}
            keys = [((kind, code(o[i]["name"]), 0.0), i) for i in (0, 1)]
        elif kind == "cover":
            keys = [((kind, code(o[i]["name"]), 1.5), i) for i in (0, 1) if str(o[i]["name"]).endswith(" -1.5")]
        else:
            try:
                keys = [((kind, None, float(m["strike"])), 0)]
            except (TypeError, ValueError):
                keys = []
        for k, i in keys:
            book["ids"][k] = (o[i]["outcomeId"], None if kind == "win" else o[1 - i]["outcomeId"])
            if t:
                book[k] = (scan.nv_side(t, i), None, None)   # (line_price's shape; the ids are book["ids"]')
    by_teams = {frozenset(b["teams"]): b for b in nv.values() if len(b["teams"]) == 2}
    for g in games.values():
        g["cover"] = [r for r in g.get("cover", []) if r["line"] == 1.5]
        g["teams"] = {r["team"] for k in ("win", "cover") for r in g.get(k, [])}
        book = by_teams.get(frozenset(g["teams"]), {})
        g["starts"] = book.get("starts") or g["starts"]
        for kind in NHL_LINE_SERIES.values():
            for r in g.get(kind, []):
                k = (kind, r.get("team"), r["line"])
                line_price(r, book.get(k), None, a, more(g["teams"], g["starts"], kind, r.get("team"), r["line"]))
                r["nv"] = book.get("ids", {}).get(k)
    return games


def nhl_line_legs(g, me):
    """A game's priced Kalshi line legs, each read from team `me`'s side as (event in the data, strike, +1 / -1,
    leg): Yes on "X wins" (the other team winning is Yes on its own market); Yes on "X wins by over 1.5" (X -1.5)
    and its No (the other team +1.5); Yes and No on the total (Over, Under)."""
    out = []
    for kind in ("win", "cover", "over"):
        for r in g.get(kind, []):
            if "p" not in r:
                continue
            for yes in ((True,) if kind == "win" else (True, False)):
                t = r.get("team")
                if kind == "win":
                    ev, sign, text = "win", 1 if t == me else -1, f"{t} ML"
                elif kind == "cover":
                    other = next((x for x in g["teams"] if x != t), "?")
                    text = f"{t} -1.5" if yes else f"{other} +1.5"
                    ev, sign = ("m15", 1 if yes else -1) if t == me else ("p15", -1 if yes else 1)
                else:
                    ev, sign, text = "over", 1 if yes else -1, f"{'Over' if yes else 'Under'} {r['line']:g}"
                pr = r["p"] if yes else r["q"]
                L = {"stat": kind, "side": "over" if yes else "under", "yes": yes, "line": r["line"], "p": pr,
                     "fair": sgp.american(pr), "width": r["width"], "id": r["ticker"], "event": r["event"],
                     "src": r["src"], "fvb": r.get("fvb") or [], "text": text}
                if r.get("nv") and r["nv"][0 if yes else 1]:
                    L["nv"] = r["nv"][0 if yes else 1]
                ex_side(L, r, yes)
                out.append((ev, None if kind != "over" else r["line"], sign, L))
    return out


def nhlline_candidates(a):
    """NHL game lines on Kalshi (Max, 12-7: "Make correlations and let's add to scans with players"), on the
    Kalshi NHL board's pass with the teammates' slips: what Kalshi's combos take of the NHL (moneyline, puck line,
    total, goals, assists, points; one market of each game line a combo; no team totals, no periods).

    A skater's leg (1+ point, 1+ goal, 1+ assist, 2+ points where he is a high scorer) with his team's
    moneyline, its puck line (-1.5, or the other team's +1.5 where they go the other way) or the game total, on
    the side that goes with it, at the role r of nhl_line_correlations.json (forwards and defencemen by ice
    time) where it is --line-r or more: his --per best. And the game's lines with each other at the measured r
    ("lines": a team -1.5 with the Over runs +0.17) at --nhl-game-r, 0 since 12-8: every pairing whose sides go
    together, however weakly (Max: "Just don't want to miss plays like this where correlation is .04"); the game's
    NHL_GAME_PER with the most lift. Legs on the line nearest even money of each kind, inside --lo to --hi; skater legs as
    nhl_candidates prices them (pick_leg)."""
    T = json.load(open(scan.NHL_LINES))
    rof, fam = scan.nhl_line_pair_r(T)
    d = json.load(open(scan.NHL_DATA))
    find = scan.nhl_find(d)
    games = nhl_games(a)
    board = NHL_READ.get("board") or BOOK.kalshi_props(a.before, NHL_SERIES)
    markets = NHL_READ.get("markets")
    if markets is None:
        try:
            markets = novig.fetch("NHL", tuple(NHL_SERIES.values()))
        except (SystemExit, Exception):  # noqa: BLE001
            markets = []

    def role(p, stat, line, ev, strike):   # (book_util.nhl_role: the Novig NHL lines board's too)
        return nhl_role(T, p, stat, line, ev, strike)

    def near(legs):   # of each (event family, strike-less kind) the leg nearest even money
        best = {}
        for x in legs:
            k = (x[0] if x[0] != "over" else "over", x[2] if x[0] != "over" else x[3]["yes"], x[3]["text"].split()[0] if x[0] == "win" else "")
            if a.lo <= x[3]["p"] <= a.hi and (k not in best or abs(x[3]["p"] - 0.5) + x[3]["width"] < abs(best[k][3]["p"] - 0.5) + best[k][3]["width"]):
                best[k] = x
        return list(best.values())

    def slip(c_player, c_id, team, starts, game, ls, r, kind, shape=None):
        j = sgp.joint(r, ls[0]["p"], ls[1]["p"])
        return {"key": ",".join(f"{L['id']}:{'yes' if L['yes'] else 'no'}" for L in ls), "tier": 1, "player": c_player,
                "id": c_id, "team": team, "starts": starts, "legs": [dict(L) for L in ls], "kind": kind, "shape": shape,
                "label": " · ".join(L["text"] for L in ls), "r": r, "j": j, "forced": False, "role": True,
                "devig_r": sgp.devig_r(j, ls[0]["p"], ls[1]["p"]), "book": "kalshi", "event": game, "games": 0,
                "rough": any(L["width"] > a.max_spread + 1e-9 for L in ls), "legs_x": 1 / (ls[0]["p"] * ls[1]["p"])}

    out, n_game, n_mine = [], 0, 0
    for code, g in games.items():   # the game's lines with each other
        if len(g["teams"]) != 2:
            continue
        away = next((t for t in g["teams"] if code[7:].startswith(t)), None) or sorted(g["teams"])[0]   # 26DEC13CBJNYR: away first
        home = next(t for t in g["teams"] if t != away)
        mine = nhl_game_pairs(near(nhl_line_legs(g, away)), rof, fam, a.nhl_game_r,
                              lambda L1, L2, r, shape, g=g, code=code, away=away, home=home:
                              slip(f"{away} @ {home}", code, "NHL", g["starts"], code, (L1, L2), r, "game", shape),
                              lambda c: c["j"] * c["legs_x"])
        out += mine
        n_game += len(mine)
    for nm, info in board.items():   # a skater's leg with a line
        p = find(info["name"])
        g = games.get(info["game"])
        if not p or not g or p.get("team_abbr") not in g["teams"]:
            continue
        rows = novig_game(scan.nhl_ladder(markets, info["name"])[1], info) if markets else {}
        mine = []   # his legs: 1+ point, goal or assist, 2+ points at --nhl-two or more
        for stat, kal in info["stats"].items():
            for line in (0.5, 1.5):
                k = [k for k in kal if k["line"] == line]
                L = pick_leg(stat, k, rows.get(stat, []), a) if k and (stat == "pts" or line == 0.5) else None
                if not L or (line > 1 and L["p"] < a.nhl_two):
                    continue
                L.update(yes=True, text=f"{info['name'].split()[-1]} {int(line + 0.5)}+ {NHL_WORD[stat]}{'s' if line > 1 else ''}", pl=p["name"])   # pl: his full name, the data's
                mine.append((stat, line, L))
        keep = nhl_skater_lines(BOOK.name if BOOK else None, p, mine, near(nhl_line_legs(g, p["team_abbr"])), role, a,
                                lambda L, LL, r, p=p, g=g, info=info:
                                slip(p["name"], p["athlete_id"], p["team_abbr"], g["starts"], info["game"], (L, LL), r, LL["stat"]))
        out += keep
        n_mine += len(keep)
    out.sort(key=lambda c: -c["j"] * c["legs_x"])
    print(f"NHL game lines: {len(games)} Kalshi games, {n_game} slips of a game's lines, {n_mine} of a skater with a line", file=sys.stderr)
    return out[:a.nhl_line_max] if a.nhl_line_max else out


# One skater's own legs as a Kalshi combo (Max, 1-1, sending Bertuzzi 1+ goals with 2+ points at 9.22x on Kalshi beside
# the sportsbooks' +480 for the same slip: "Add build To hockey"; the sender's note: "works with assists too"). A goal
# is a point, so the two go together at about +0.69 (an assist and 2+ points: +0.75); Kalshi's makers priced it nearer
# unrelated legs. (stat, line) + (stat, line), in nhl_correlations.json's order.
NHL_OWN_KINDS = ((("g", 0.5), ("pts", 1.5)), (("ast", 0.5), ("pts", 1.5)))
# ... and only the scorers: a skater whose 1+ goal is this fair value or shorter, American (Max, 1-1: "Do just guys who
# goals are under 300 FV or something. Don't need to search every player"). +300 is a 25% goal. 0: every skater.
NHL_OWN_GOAL = 300.0
# ... and only where his 2+ points is tight: the book its fair value is read from is this wide at most, a chance (Max,
# 1-1: "I think only asking for players whose 2+ points is tight is important. Don't waste combo ask"). The board's
# first cut was 3c, my pick; Max, 1-1: "Change 2 points to 5c", the board's own limit for a book. 0: not asked.
NHL_OWN_TIGHT = 0.05


def nhl_own_candidates(a):
    """The Kalshi NHL board's third build, kind "own": a skater's 1+ goal, or 1+ assist, with his own 2+ points, Yes +
    Yes (NHL_OWN_KINDS), at his own r at those lines (nhl_correlations.json: 40+ games, shrunk toward his position's;
    scan.nhl_r, the Novig board's) where it is --min-r or more. Legs priced as nhl_candidates prices them (pick_leg).
    The 2+ points leg is not held to --nhl-two here: that rule keeps a teammates slip to the high scorers, and it
    would leave this build a handful of skaters a night (Bertuzzi's 2+ points was about 19%). --nhl-max-fair is
    kept. Only a skater whose 1+ goal is NHL_OWN_GOAL (+300) or shorter and whose 2+ points is read off a book
    NHL_OWN_TIGHT (5c) wide at most, his assist slip too: no goal leg, no slip.
    Most lift over unrelated legs first."""
    d = json.load(open(scan.NHL_DATA))
    find = scan.nhl_find(d)
    board = NHL_READ.get("board") or BOOK.kalshi_props(a.before, NHL_SERIES)
    markets = NHL_READ.get("markets")
    if markets is None:
        try:
            markets = novig.fetch("NHL", tuple(NHL_SERIES.values()))
        except (SystemExit, Exception):  # noqa: BLE001
            markets = []
    min_r, out, n_sk = getattr(a, "min_r", None) or 0, [], 0
    for nm, info in board.items():
        p = find(info["name"])   # through NHL_ALIAS
        if not p:   # not in the data (under 40 games), or two skaters of that name
            continue
        rows = novig_game(scan.nhl_ladder(markets, info["name"])[1], info) if markets else {}
        legs = {}   # no name in a leg's text: both are his, and the row names him
        for stat, line in sorted({k for kind in NHL_OWN_KINDS for k in kind}):
            k = [k for k in info["stats"].get(stat, []) if k["line"] == line]
            L = pick_leg(stat, k, rows.get(stat, []), a) if k else None
            if L:
                L.update(yes=True, text=f"{int(line + 0.5)}+ {NHL_WORD[stat]}{'s' if line > 1 else ''}", pl=p["name"])
                legs[stat, line] = L
        goal = legs.get(("g", 0.5))
        if NHL_OWN_GOAL and not (goal and goal["p"] >= 100 / (NHL_OWN_GOAL + 100) - 1e-9):
            continue   # not a scorer tonight (or his goal has no price)
        two = legs.get(("pts", 1.5))
        if NHL_OWN_TIGHT and not (two and two["width"] <= NHL_OWN_TIGHT + 1e-9):
            continue   # his 2+ points has no tight book: the slip's fair value would be a guess, and a combo asked for it
        n_sk += 1
        for (x, lx), (y, ly) in NHL_OWN_KINDS:
            if (x, lx) not in legs or (y, ly) not in legs:
                continue
            r, n = scan.nhl_r(d, p, x, lx, y, ly)
            if r is None or r < min_r:
                continue
            L1, L2 = legs[x, lx], legs[y, ly]
            j = sgp.joint(r, L1["p"], L2["p"])
            out.append({"key": ",".join(f"{L['id']}:yes" for L in (L1, L2)), "tier": 1, "player": p["name"], "id": p["athlete_id"],
                        "team": p.get("team_abbr") or "", "starts": info["starts"], "legs": [dict(L1), dict(L2)], "kind": "own",
                        "label": f"{L1['text']} · {L2['text']}", "r": r, "j": j, "forced": False, "games": n, "role": not n,
                        "devig_r": sgp.devig_r(j, L1["p"], L2["p"]), "book": "kalshi", "event": info["game"],
                        "rough": any(L["width"] > a.max_spread + 1e-9 for L in (L1, L2)), "legs_x": 1 / (L1["p"] * L2["p"])})
    if getattr(a, "nhl_max_fair", None):
        out = [c for c in out if c["j"] >= 100 / (a.nhl_max_fair + 100) - 1e-9]
    out.sort(key=lambda c: -c["j"] * c["legs_x"])
    print(f"NHL a skater's own: {n_sk} skaters with a goal at +{NHL_OWN_GOAL:g} or shorter and 2+ points {NHL_OWN_TIGHT * 100:g}c wide or less, {len(out)} slips", file=sys.stderr)
    return out


LINE_SERIES = {"KXNBASPREAD": "cover", "KXNBATOTAL": "tot", "KXNBATEAMTOTAL": "tt", "KXNBA1HSPREAD": "h1cover",
               "KXNBA1HTOTAL": "h1tot"}
LINE_NOVIG = {"SPREAD": "cover", "TOTAL": "tot", "TEAM_TOTAL": "tt", "SPREAD_1H": "h1cover", "TOTAL_1H": "h1tot"}
LINE_STATS = dict(SERIES, KXNBAPRA="pra")
NEAR_EVEN = rules.get(None, "nba", "near_even")   # 0.13: a leg of a prop + line slip is within this of 50%: the r's are measured at about the median (rules.py)


def nba_star_lines(book, p, stats, leg_of, evs, T, my_spread, line_leg, row):
    """One of the best players' builds (nba_builds.star_spread, star_total), on every book (Novig's NBA Team board,
    scan.nba_team_candidates; the exchanges' NBA Lines, nbaline_candidates): his points or PRA leg with each game line
    of the build (evs: scan.NBA_PROP_LINES' keys), his Over with the side that goes with it and his Under with the
    other, at the line data's r for his role and his team's spread (scan.nba_prop_r: the fit less one standard error)
    where the fitted |r| is nba_builds.STAR_R or more. stats: {stat: his role (scan.nba_role)} for the stats he has a
    leg on within near_even of 50%; leg_of(stat, 1 | -1): his Over, his Under; line_leg(ev, way): the line's leg on
    the side `way` (> 0: his team's, or the Over), or None. rules.py's line_zero_r: whether a pairing whose r less its
    error is 0 is asked (at r 0). row(his leg, the line's, r, games behind the r, ev, the fitted r)."""
    zero = rules.get(book, "nba", "line_zero_r")
    out = []
    for stat in nba_builds.STAR_STATS:
        if stat not in stats:
            continue
        for ev in evs:
            fit, r, n = scan.nba_prop_r(T, stat, stats[stat], ev, my_spread)
            if fit is None or abs(fit) < nba_builds.STAR_R or (not r and not zero):
                continue
            for over in (1, -1):   # his Over with the side that goes with it, his Under with the other
                # (the side by the fit: at r 0, asked under line_zero_r, r carries no sign; before 12-8 an r of +0.0
                # paired his Over with the side against a fit going his team's way, the slip priced above what it hits)
                way = over if fit > 0 else -over
                lb = line_leg(ev, way)
                if lb:
                    out.append(row(leg_of(stat, over), lb, abs(r), n, ev, fit))
    return out


def nbaline_candidates(a):
    """NBA prop + game line (--league nbaline): a player's milestone with a
    game line on the side that goes with it, and his Under (No on the same
    milestone) with the other side. The lines: his team covering, the game
    total, his team's total (nba_star_lines; his points or points + rebounds +
    assists). The r is scan.nba_prop_r's: league-wide for a
    player of his average on a team with tonight's spread, less one standard
    error; asked where the fitted |r| is at least nba_builds.STAR_R, every
    pairing, as on the Novig NBA Team board.

    Kalshi lists "X wins by over 7.5", "Over 231.5" and "X over 110.5": the
    other team covering and an Under are No legs on those markets. Every leg
    is priced by the one rule for a game line (line_price: Novig's book on the same
    line and this book's own), and it sits within 13 points of 50%."""
    T = json.load(open(scan.NBA_LINES))
    d, by = sgp.load()
    key = {novig.norm(n): p for n, p in by.items()}
    # This book's game lines (BOOK.nba_game_rows: Kalshi's here, Polymarket's in scan_polymarket.py): {game code: {"starts",
    # kind: [row]}}, in this board's names for the kinds (a game total is "tot"; a moneyline is not a leg here).
    games, more = {}, feed_more("nba", a)
    for code, g in BOOK.nba_game_rows(a).items():
        games[code] = {k: v for k, v in g.items() if k != "win"}
        for k, kk in (("over", "tot"), ("h1over", "h1tot")):
            if k in g:
                games[code][kk] = games[code].pop(k)
    # Novig's books on the same lines: {frozenset of the two team codes: {(kind, team or None, line): (Novig's book on the Yes (scan.nv_side), Yes id, No id)}}
    nv, by_event = {}, {}
    for m in nv_catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME", "marketType": "MONEY," + ",".join(LINE_NOVIG)}):
        by_event.setdefault(m["eventId"], []).append(m)
    for ms in by_event.values():
        sub = {o.get("subjectId"): o["name"] for m in ms if m["marketType"] == "MONEY" for o in m["outcomes"]}
        if len(sub) != 2:
            continue
        book = nv.setdefault(frozenset(sub.values()), {"starts": ms[0]["startsTs"]})
        for m in ms:
            kind, t = LINE_NOVIG.get(m["marketType"]), scan.two_way(m)
            if not kind or not t:
                continue
            # (line_price's shape: Novig's book on the Yes, Yes id, No id.) At any width, as nfl_games hands it over:
            # line_fair holds it to --max-spread, and a wide Novig book still holds a thin exchange book inside it
            # and keeps the leg's Novig ids. It was dropped here when wide: Novig 0.40 / 0.46 with Kalshi 0.50 / 0.52
            # for 7 contracts read 0.51, where the NFL's builder reads 0.46 (found 12-9).
            if kind in ("cover", "h1cover"):
                for i, n in enumerate(t["names"]):   # "LAL -3.5" is Kalshi's "LAL wins by over 3.5"
                    x = re.match(r"(\S+) -(\d+(?:\.\d+)?)$", n)
                    if x:
                        book[(kind, x.group(1), float(x.group(2)))] = (scan.nv_side(t, i), t["ids"][i], t["ids"][1 - i])
            elif kind == "tt":
                tm = sub.get(m["outcomes"][0].get("subjectId"))
                if tm:
                    book[(kind, tm, t["strike"])] = (scan.nv_side(t, 0), t["ids"][0], t["ids"][1])
            else:
                book[(kind, None, t["strike"])] = (scan.nv_side(t, 0), t["ids"][0], t["ids"][1])
    for code, g in games.items():
        teams = {r["team"] for k in ("cover", "tt", "h1cover") for r in g.get(k, []) if r.get("team")}
        book = next((b for ts, b in nv.items() if ts == teams or (len(teams) < 2 and all(t in code for t in ts))), {})
        g["starts"], g["teams"] = book.get("starts", g["starts"]), teams
        for kind in LINE_SERIES.values():
            for r in g.get(kind, []):
                # each book's Yes and No, each its own worst-case devig (as nfl_games): a No leg is the No's own fair value
                line_price(r, book.get((kind, r.get("team"), r["line"])), None, a, more(teams, g["starts"], kind, r.get("team"), r["line"]))
        # who is favoured and by how much: the full-game "wins by over" nearest even money
        sp = [r for r in g.get("cover", []) if "p" in r and 0.25 <= r["p"] <= 0.75]
        if sp:
            m = min(sp, key=lambda r: abs(r["p"] - 0.5) + r["width"])
            g["fav"], g["spread"] = m["team"], m["line"]

    def line_leg(g, kind, team, yes):
        """The game-line leg nearest even money: team covering (or its total
        going Over) when yes, the Under when not. A team covering is Yes on
        its own "wins by over" or No on the other team's."""
        half, opts = " 1H" if kind.startswith("h1") else "", []
        for r in g.get(kind, []):
            if "p" not in r:
                continue
            if kind.endswith("cover"):
                y = r["team"] == team
                text = f"{team} {'-' if y else '+'}{r['line']:g}{half}"
            elif kind == "tt":
                if r["team"] != team:
                    continue
                y, text = yes, f"{team} team total {'Over' if yes else 'Under'} {r['line']:g}"
            else:
                y, text = yes, f"{'Over' if yes else 'Under'} {r['line']:g}{half}"
            p = r["p"] if y else r.get("q", 1 - r["p"])   # a No leg: the No's own fair value
            if abs(p - 0.5) <= NEAR_EVEN:
                L = {"stat": kind, "side": "over" if y else "under", "yes": y, "line": r["line"], "p": p, "fair": sgp.american(p),
                     "width": r["width"], "id": r["ticker"], "event": r["event"], "src": r["src"], "fvb": r.get("fvb") or [], "text": text}
                if r.get("nv") and r["nv"][0 if y else 1]:
                    L["nv"] = r["nv"][0 if y else 1]
                ex_side(L, r, y)
                opts.append(L)
        return min(opts, key=lambda L: abs(L["p"] - 0.5) + L["width"]) if opts else None

    board = BOOK.kalshi_props(a.before, LINE_STATS)
    markets = nv_fetch("NBA", scan.NBA_TEAM_STATS)
    # The best players' builds (nba_builds: star_spread, star_total; Max, 12-4: "Spread with best player", "Total with
    # best players", each team's best by tonight's points line): his points or PRA with his team's spread,
    # or with the game total or his team's total (every player since 12-8; the top scorer and the top two until then),
    # where the line data's |r| is at least
    # nba_builds.STAR_R. Until 12-4 this board took any player at --line-r, his --per best pairings.
    seen = []
    for nm, info in board.items():
        p, g = key.get(nm), games.get(info["game"])
        info = dict(info, team=BOOK.prop_team(info["team"]))
        if not p or not g or "fav" not in g or info["team"] not in g["teams"] or len(g["teams"]) != 2:
            continue
        season = (p.get("by_season") or {}).get(str(p.get("latest_season"))) or {}
        if ((season if season.get("games", 0) >= 5 else p).get("min_mean") or 0) < scan.NBA_MIN_MINUTES:
            continue   # a bench player's numbers go the other way in a blowout (scan.nba_team_candidates)
        rows = novig_game(novig.ladder(markets, p["name"])[1], info)
        pts = pick_leg("pts", info["stats"]["pts"], rows.get("pts", []), a) if "pts" in info["stats"] else None
        seen.append((p, info, g, rows, pts and pts["line"]))
    best = {n: nba_builds.best_players([((x[1]["game"], x[1]["team"]), x[0]["athlete_id"], x[4]) for x in seen], n)
            for n in (nba_builds.STAR_SPREAD_N, nba_builds.STAR_TOTAL_N)}
    builds = tuple(b for b in (("star_spread", nba_builds.STAR_SPREAD_N, ("cover",)), ("star_total", nba_builds.STAR_TOTAL_N, ("over", "tt"))) if b[0] not in nba_builds.DROPPED)   # Best players + total off since 12-10
    out = []
    for p, info, g, rows, _ in seen:
        me = info["team"]
        them = next(t for t in g["teams"] if t != me)
        my_spread = -g["spread"] if me == g["fav"] else g["spread"]
        for build, n_best, evs in builds:
            if p["athlete_id"] not in best[n_best].get((info["game"], me), []):
                continue
            legs = {}   # {stat: (his milestone beside the main line, its No, his role)}
            for stat in nba_builds.STAR_STATS:
                kal = info["stats"].get(stat)
                if not kal:
                    continue
                la = pick_leg(stat, kal, rows.get(stat, []), a)
                if not la or abs(la["p"] - 0.5) > NEAR_EVEN:
                    continue
                n = int(la["line"] + 0.5)
                la.update(yes=True, text=f"{n}+ {WORD[stat]}")
                same = next((r for r in rows.get(stat, []) if r["line"] == la["line"]), None)
                lu = dict(la, side="under", yes=False, p=no_p(la), fair=sgp.american(no_p(la)), text=f"under {n} {WORD[stat]}")
                lu.pop("nv", None)
                if same and same["ids"].get("under"):
                    lu["nv"] = same["ids"]["under"]
                legs[stat] = (la, lu, scan.nba_role(stat, {"line": la["line"], "fo": la["p"]}, p))

            def lleg(ev, way, g=g, me=me, them=them):
                _, kind, whose = scan.NBA_PROP_LINES[ev]
                team = them if whose == "theirs" else me
                return line_leg(g, kind, team if way > 0 or not kind.endswith("cover") else next(t for t in g["teams"] if t != team), way > 0)

            def row(lp, lb, rr, games_n, ev, fit, p=p, me=me, g=g, info=info, my_spread=my_spread, build=build):
                j = sgp.joint(rr, lp["p"], lb["p"])
                return {"key": f"{lp['id']}:{'y' if lp['yes'] else 'n'},{lb['id']}:{'y' if lb['yes'] else 'n'}", "tier": 1,
                        "player": p["name"], "id": p["athlete_id"], "team": me, "starts": g["starts"],
                        "legs": [dict(lp), dict(lb)], "label": f"{lp['text']} · {lb['text']}", "r": rr, "j": j, "forced": False,
                        "devig_r": sgp.devig_r(j, lp["p"], lb["p"]), "book": "kalshi", "event": info["game"], "kind": ev,
                        "line": ev, "role": True, "spread": my_spread, "fit_r": abs(fit), "games": games_n, "build": build,
                        "rough": any(L["width"] > a.max_spread + 1e-9 for L in (lp, lb)), "legs_x": 1 / (lp["p"] * lb["p"])}
            out += nba_star_lines(BOOK.name if BOOK else None, p, {s_: v[2] for s_, v in legs.items()},
                                  lambda s_, over, legs=legs: legs[s_][0 if over > 0 else 1], evs, T, my_spread, lleg, row)
    out = [c for c in out if not nba_builds.never(c, BOOK.name if BOOK else None)]   # a best player with his favored team, off on Kalshi (12-24)
    out.sort(key=lambda c: (c["starts"], -c["r"]))
    return (out[:a.max] if a.max else out), d


def novig_game(rows, info):
    """Novig's ladder for a player (novig.ladder's rows), or {} when the game it is read from is not the one
    Kalshi's markets are for. Each site gives a player's soonest game, and near tip-off those differ for a
    team on a back-to-back (Novig has closed tonight's and shows tomorrow's; Kalshi still lists tonight's):
    tomorrow's Novig prices would then be the fair values of tonight's Kalshi legs. Kalshi's start is worked
    out and Novig's is the clock's, so they are held to SAME_GAME_S of each other, not to the minute.
    The game's start is also put on each of the board's own rows on him ("starts"), so the other exchange's book on
    the line is taken only where it is on the same game (scan.two_books' starts, 12-22)."""
    if info.get("starts") and isinstance(info.get("stats"), dict):
        for v in info["stats"].values():
            for k in v:
                k["starts"] = info["starts"]
    nv = next((r["starts"] for v in rows.values() for r in v if r.get("starts")), None)
    try:
        if nv and info.get("starts") and abs(float(nv) - float(info["starts"])) > SAME_GAME_S * 1000:
            return {}
    except (TypeError, ValueError):
        pass
    return rows
