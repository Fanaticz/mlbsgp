#!/usr/bin/env python3
"""Kalshi NBA SGP scan: the Novig scanner's NBA slips, priced as Kalshi combos.

  python3 scan_kalshi.py --dry      # the slips it would ask, no price asked (no key needed)
  python3 scan_kalshi.py --check    # is the key accepted? (reads the balance endpoint, asks nothing)
  python3 scan_kalshi.py            # ask them and print the best
  python3 scan_kalshi.py --json     # one JSON event per line (server.js: the Kalshi NBA board)
  python3 scan_kalshi.py --league nbaline   # a player's prop with a game line (nbaline_candidates)
  python3 scan_kalshi.py --league nbagame   # a game's own lines with each other (nbagame_candidates)
  python3 scan_kalshi.py --league nba3      # Points + Threes alone (the Kalshi Pts + 3s board)
  python3 scan_kalshi.py --league nbatri    # three legs on the high scorers (the Kalshi NBA 3-Leg board)
  python3 scan_kalshi.py --league nbastk    # steals, blocks or steals + blocks with another of his stats (stock_candidates)
  python3 scan_kalshi.py --league nfl       # NFL: a player's own pairs and QB + teammate stacks, Overs and Unders (nfl_candidates)
  python3 scan_kalshi.py --league nflline   # NFL: a player's prop with a game line (nflline_candidates)
  python3 scan_kalshi.py --league nfltri    # NFL: three legs, props alone or two with a game line (the Kalshi NFL 3-Leg board)
  python3 scan_kalshi.py --league nhl       # NHL: two linemates' goal / assist / points legs (nhl_candidates)
  python3 scan_kalshi.py --league cfb       # college football: the Novig CFB board's slips (cfb_candidates)
  python3 scan_kalshi.py --league cbb       # college basketball: the Novig CBB board's slips (cfb_candidates, sport "cbb")
  python3 scan_kalshi.py --league soccer    # soccer: the Novig soccer board's corner and goals slips, legs priced off Pinnacle (soccer_candidates)

Two boards share these slips (Max, 11-18): --league nba3 asks 1 alone, --league nba asks 2 and T.
What it asks, per player with open Kalshi props on a game that has not started:
  1  Points Yes + Threes Yes (the player's shrunk correlation, as on the Novig board). Where the
     threes leg wins the points leg (k threes are 3k points), the slip is the threes leg alone in
     price (Novig's rule, every book's since 12-8: rules.py threes_forced 0).
  2  His other Yes + Yes pairs where r is at least --min-r: points + rebounds,
     points + assists, rebounds + assists, rebounds + threes, assists + threes.
  T  Teammates: each team's two highest main points lines, Yes + Yes, as unrelated
     legs; no slip for a team where either has no priced leg (scan.nba_mate_candidates has the measurement).
  N  Combined stats (Max, 11-28; Novig refuses these, Kalshi combines them), for every
     player: a stat with a combined stat it is part of (points, rebounds or assists with
     PRA, points + rebounds, points + assists or rebounds + assists), and two combined stats
     that share a part; 15 pairings, both Yes. Each leg on the milestone beside his main line.
     Novig is never asked for its price on these (it won't combine them). The r is worked out from the spreads
     of points, rebounds and assists and how they move together (nest_r), which gave the
     counted share of games within 0.004 for every pairing on four seasons
     (scripts/nba_nested_check.py); 0.005 comes off each slip's chance. Those spreads and
     correlations are the league's for his averages with his own games blended in
     (nest_own; Max, 11-29), the league's alone under 30 games of his. No count of their own
     since 12-8 (--nest-max is 0: all; it was 600). --no-nest leaves them out.
  D  Double-doubles (Max, 11-30: Novig's quote refuses them, Kalshi combines them), for every
     player whose double-double (Kalshi's KXNBA2D market) has a fair value of --dd-min (25%; 15% until 12-2) or
     better; the leg beside it is held to --leg-min, as every other leg on the board: the double-double with each of his other legs, both Yes. Points, rebounds,
     assists and threes on both milestones beside his main line; PRA, points + rebounds,
     points + assists and rebounds + assists on the one beside it. Up to 12 slips a player.
     The double-double's fair value is off Novig's own double-double book and
     Kalshi's, as any leg. Its r with the other leg is its own, fitted on his game log at
     that leg's line (dd.py), and the slip is held inside what a double-double is
     (price.dd_two): a combined leg the double-double already decides (20+ PRA; 10+ of any
     two parts added) is one leg and not asked, and 10+ rebounds with a double-double is at
     least 10+ rebounds with 10+ points. No count of their own since 12-8 (--dd-max is 0: all; it was 400);
     which pairing leads moves on each hour. --no-dd leaves them out.
     Two slips can be one bet (a double-double that is always 10+ assists, asked with and
     without 8+ assists): each slip of his points, rebounds and assists is marked with the bet it
     comes to (same_bet), and the page lists the best-paying slip of each.
The three-leg board (--league nbatri; Max, 11-21) asks none of those, and adds:
  D3 A double-double with two of his points, rebounds, assists and threes, each on the
     milestone beside his main line, where no pair of the three has a negative r. Not
     asked where the two legs are a double-double by themselves (12+ points with 10+
     rebounds). Fair value is the three-way joint inside the same logic (price.dd_three).
Then its own slips:
  3  For each player whose main points line is --tri-pts or higher: any three of his
     points, rebounds, assists and threes, Yes + Yes + Yes, where all three pair r's
     are --tri-r or better (rules.py: -1, any r). Also asked with the points leg on the
     milestone the other side of his main line. Fair value is the three-way joint from
     the three pair r's (scan.tri_safe), scaled by TRI_FIX; a threes leg that wins the
     points leg makes it the other two legs' joint. Novig's rules, every book's since
     12-8 (Max: "add that everywhere (3s)"; points was always one of the three, at 0.03).
Kalshi's props are milestones ("25+ points" is Over 24.5). Each leg sits on the
milestone nearest Novig's main line where Novig has a tight book on that same
line; where it has none, on Kalshi's own milestone nearest even money.

Fair value: each leg is off the exchanges' own books on that line, each devigged
worst case: Novig's exchange book (inside --max-spread), Kalshi's own Yes bid /
ask (inside --kalshi-spread) and Polymarket's off its live feed; each tight one
weighed by its size over its width, a thin one left out (book_util.depth_fair). A row with a leg on a book wider than
--max-spread is marked rough (~). The legs are joined with the same Gaussian copula
as the Novig board.

Price: a combo on Kalshi is an auction. For each slip: create the combo market
(POST /multivariate_event_collections/{collection}), send a request for quote
for --stake dollars (POST /communications/rfqs), wait --wait seconds, read the
makers' answers (GET /communications/quotes?rfq_id=), delete the request. A
maker answers with a bid for No; buying Yes costs 1 - the best No bid. The fee
is Kalshi's taker fee, 0.07 x price x (1 - price) a contract, on top.
A pass and a refresh never accept anything. The one call that trades is
place() (--bet), run only when the page's Bet button is pressed.

Every call that asks is signed with an account's API key:
  KALSHI_KEY_ID        the key id
  KALSHI_PRIVATE_KEY   the private key (PEM text; "\\n" for line breaks is fine)
Asking costs something: Kalshi charges more rate-limit tokens for accounts
that ask often and rarely accept, an account may have 100 requests open and
create 5,000 new combos a week. So no board has a count of slips (--max is 0: all, since 12-8): every slip is ranked one way
(book_util.rank_slips) and asked until the key's allowance of new combos is spent (queue, new_allowance).
"""
import argparse
import calendar
import json
import math
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import nba_builds  # noqa: E402  the NBA builds list
from book import KALSHI as KALSHI_BOOK  # noqa: E402  what a book supplies to the builders (book.py; BOOK, use below)
import novig  # noqa: E402
import rules  # noqa: E402  the slip rules every book shares (rules.py)
import depth  # noqa: E402  a book's sides walked to $1,000, and its top (width; 12-10)
import price  # noqa: E402  shrunk_r
import scan  # noqa: E402  leg_text, usable, main_line, NBA_MATE_R, NBA_MATE_MIN
import sgp  # noqa: E402  joint, american, devig_worst, load
import book_util  # noqa: E402  the one ranking and the budgets every book asks by (12-8)
# The book-neutral helpers (book_util.py), still read here as scan_kalshi.<name> by the other scanners and the checks
from book_util import (NEST_OWN_K, NEST_OWN_MIN, NEST_PARTS, NEST_RHO, NEST_SD, cut_long, forced_again, implied_r,  # noqa: E402,F401
                       is_line, line_fair, line_no, nest_devs, nest_own, nest_r, no_p, shard_game, under_way)
# Kalshi's API client and account reads (kalshi_api.py: call, _markets, _signer, position, settlements ...), still read
# here as scan_kalshi.<name>
import kalshi_api  # noqa: E402
from kalshi_api import *  # noqa: E402,F401,F403
# The slip builders every book runs (builds.py: the *_candidates, pick_leg, nfl_legs, dd_tens, nba_unders, their
# helpers and the constants they read), still read here as scan_kalshi.<name> by the other scanners and the checks
import builds  # noqa: E402
from builds import *  # noqa: E402,F401,F403

# The collections a same-game sports combo can be made in, the one the tape shows first.
OUTSIDE = ("cbb", "cfb", "soccer")   # boards whose legs are priced off another book (Novig, Pinnacle): kalshi_check reads them, reprice leaves them
COLLECTIONS = ("KXMVECROSSCATEGORY-R", "KXMVESPORTSMULTIGAMEEXTENDED-R")
TIP_S = 3 * 3600      # a market's occurrence_datetime is about this long after the game starts
SECOND_S, SECOND_GAP_S, SECOND_ROW = 90, 1.0, 10   # the pass's second go at combos not made: how long, how far apart, and the run of refusals that ends it
STARTED_GRACE_S = 600   # started(): how long past a row's worked-out start a bet or refresh is still taken
BET_POLL_S = 0.5        # place(): how often a Bet reads the makers' answers (it takes the first that clears)
# Dollars each request for quote is sized at, on every pass, Fetch PM and ↻ (Max, 12-11: "For Kalshi, can you see how
# deep the ask is? Could we up the ask to $500? Things die fast"; it was $100). A maker's quote on Kalshi is good for
# the request's size and no more (Get Quotes: contracts_fp, the RFQ's target cost); it shows no depth past it. A price
# asked at $100 could be gone at a Bet's $200 to $500, so the boards now ask at the size Max bets. KALSHI_ASK_USD sets it.
# A key Kalshi turns away at this size for its balance is asked at ASK_LOW once (ask, below).
STAKE = float(os.environ.get("KALSHI_ASK_USD") or 500)
ASK_LOW = 100.0
FEE = 0.07            # taker fee = FEE x price x (1 - price) a contract
PACE_S = 1.0          # between two slips
# A tab's boards priced in one pass (--league nbaall, nflall), in the order server.js lists them.
# The builders a group's scan runs. NBA: every build (until 12-4 four boards; Lines and Steals + Blocks had left the
# tab on 12-2 but were still built and asked, and the server dropped their rows). --league nbaline / nbastk ... still
# run one builder alone.
GROUPS = {"nbaall": ("nba3", "nba", "nbatri", "nbaline", "nbastk", "nbagame"), "nflall": ("nfl", "nflline", "nfltri", "nflq1")}
# A group that is one board: the NBA scan, every build (nba_builds; Max, 12-4: "They should be builds"). Its slips carry
# their build, not a board, and are asked best expected value first up to --allow (book_util.rank_slips, take): Lines (now the
# best players with the spread and the total) and Steals + Blocks are back, spent from the one allowance.
ONE_BOARD = {"nbaall"}
NBA_PLAYER_BOARDS = ("nba3", "nba", "nbatri", "nbaline", "nbastk", "nbaall")   # the boards whose legs are a player's stats
REFUSED_AFTER = 3    # this many 401 / 403 answers with no price at all: stop
BOOK_OF_EV = "kalshi"   # nba_builds.save_ev / load_ev; Polymarket's book says "polymarket" (BOOK.book_of_ev)
# The book the builders run on (book.Book): every read and value that differs by book (book.HOOKS) is asked of it.
# Kalshi's own here; scan_polymarket.py and scan_prophetx.py put theirs in with use(). A hook a book leaves out
# is this module's global of the same purpose, read when it is asked for.
# The builders (builds.py) read it as builds.BOOK: put there by the first scan_kalshi loaded, their home (__main__ when
# scan_kalshi.py is the script run; a second copy imported later, as scan.py does, leaves it be), and on each use().
BOOK = KALSHI_BOOK.at(sys.modules[__name__])
if builds.BOOK is None:
    builds.BOOK = BOOK


def use(b):
    """Run the builders on book b (book.Book) from now on, its left-out hooks read off this module. -> the book in use."""
    global BOOK
    BOOK = b.at(sys.modules[__name__])
    if builds.BOOK.home is sys.modules[__name__]:
        builds.BOOK = BOOK
    return BOOK


# (Until 12-8 a stand-in a check put on scan_kalshi.<name> for a name builds.py or kalshi_api.py owns was copied
# there too, by this module's class. The checks now put it on its owner: builds.pick_leg, builds.NFL_Q1_DATA,
# kalshi_api.call ...; a name scan_kalshi's own code calls too, as call, on both.)


def kalshi_props(before=None, series=SERIES):
    """{normalised player name: {"name", "team", "starts" (ms), "game", "stats":
    {stat: [{"line", "ticker", "event", "bid", "ask"}]}}} from Kalshi's open NBA
    player-prop markets on games that have not started. No key needed.
    One game a player, the soonest to start: with two of his games listed (tonight's
    and tomorrow's), a leg from one is never put beside a leg from the other."""
    games, now = {}, time.time() * 1000   # (normalised name, the game's part of the ticker) -> his markets in that game
    for series, stat in series.items():
        sport = "nfl" if series.startswith("KXNFL") else "nhl" if series.startswith("KXNHL") else "nba"
        # (_markets: the live feed's list where it is fresh, else REST; an unread series raises, as it did here)
        for m in _markets(series):
            try:
                starts = calendar.timegm(time.strptime(m["occurrence_datetime"][:19], "%Y-%m-%dT%H:%M:%S"))
                line, parts = float(m["floor_strike"]), m["ticker"].split("-")
                name = (m.get("yes_sub_title") or "").rsplit(":", 1)[0].strip()
                # each a Px: the feed's walked price with the top of its book (the 5c rule's), else the listed top;
                # size the contracts on the thinner side (kalshi_api.yes_book; scan.two_books)
                bid, ask, size = yes_book(m)
            except (KeyError, TypeError, ValueError):
                continue
            starts = (starts - TIP_S) * 1000
            if not name or len(parts) < 3 or starts <= now or (before and starts >= before):
                continue
            who = games.setdefault((novig.norm(name), parts[1]), {"name": name, "team": parts[2][:3], "starts": starts,
                                                                  "game": parts[1], "stats": {}})
            who["stats"].setdefault(stat, []).append({"line": line, "ticker": m["ticker"], "event": m["event_ticker"],
                                                      "bid": bid, "ask": ask, "size": size,
                                                      "who": (name, stat, line),   # the line's name for scan.two_books (the other exchanges' books on it)
                                                      "book": "kalshi", "sport": sport})   # whose book, for two_books
    out = {}
    for (key, _), who in games.items():
        if key not in out or who["starts"] < out[key]["starts"]:
            out[key] = who
    return out


NFL_TEAM = {"JAC": "JAX", "WAS": "WSH"}   # Kalshi's team code -> Novig's and the data's
# NBA game lines in the same shape (game_lines.py: the NBA Team board's legs priced off every exchange), by the one
# key every book's wording is matched on (line_key.json). Kalshi's NBA codes are Novig's. Its first-quarter and first-half
# winners have a tie outcome (KXNBA1Q, KXNBA1H: a tie loses): kinds q1win and h1win, not Novig's two-way h1ml.
NBA_GAME_SERIES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "line_key.json")))["books"]["kalshi"]


def nfl_on_team(p, info):
    """Is he still on the team the data has him on? Kalshi's ticker for his prop starts with his team's code."""
    code = {v: k for k, v in NFL_TEAM.items()}.get(p.get("team_abbr"), p.get("team_abbr") or "?")
    return info["team"].startswith(code[:3])


def msize(m):
    """Contracts on the thinner side of a Kalshi market's best bid and ask, or None where not given: the size the one
    fair-value rule weighs a book by (book_util.depth_fair), on a game line as on a prop."""
    try:
        return min(float(m["yes_bid_size_fp"]), float(m["yes_ask_size_fp"]))
    except (KeyError, TypeError, ValueError):
        return None


def nfl_game_rows(a, series_map=None, codes=None):
    """Kalshi's open NFL game-line markets on games that have not started: {Kalshi's game code:
    {"starts", kind: [{"line", "ticker", "event", "bid", "ask", "team" (not on a total)}]}}. A
    spread row is "team wins by over line"; a winner row is "team wins". scan_polymarket.py puts
    Polymarket's markets in this shape in its place. series_map, codes: another league's series and
    team codes (NBA_GAME_SERIES: game_lines.py)."""
    now, games = time.time() * 1000, {}
    codes = NFL_TEAM if codes is None else codes
    for series, kind in (series_map or NFL_LINE_SERIES).items():
        for m in _markets(series):
            tail = m["ticker"].rsplit("-", 1)[-1]
            try:
                starts = (calendar.timegm(time.strptime(m["occurrence_datetime"][:19], "%Y-%m-%dT%H:%M:%S")) - TIP_S) * 1000
                bid, ask, size = yes_book(m)   # Px: walked, with the top (kalshi_api.yes_book)
                row = {"line": float(m.get("floor_strike") or 0), "ticker": m["ticker"], "event": m["event_ticker"],
                       "bid": bid, "ask": ask, "size": size}
            except (KeyError, TypeError, ValueError):
                continue
            if starts <= now or (a.before and starts >= a.before) or tail == "TIE":
                continue
            if kind not in ("over", "h1over", "q1over"):
                code = re.sub(r"\d+$", "", tail)
                row["team"] = codes.get(code, code)
            games.setdefault(m["event_ticker"].split("-", 1)[1], {"starts": starts}).setdefault(kind, []).append(row)
    return games


PROP_TEAM = lambda t: t   # noqa: E731  a prop's team in the game lines' code (BOOK.prop_team; Polymarket's two differ)
kalshi_game_rows = nfl_game_rows   # Kalshi's own, under a name no book's hooks replace (game_lines.py)


def nba_game_rows(a):
    """This book's NBA game lines in nfl_game_rows' shape: Kalshi's. scan_polymarket.py and scan_prophetx.py put
    their own reader in their book (BOOK.nba_game_rows) for their NBA game-line boards (nbagame_candidates)."""
    return kalshi_game_rows(a, NBA_GAME_SERIES, {})


# NFL quarters and halves (--league nflq1; Max, 12-7: "can you model this build", "add this build to scans", "first find
# the correlation from historic NFL data", then "can we also model things like this? ... build these into the scanner",
# with Kalshi's combo page: "here are all the potential props. forget 1st TD (JSN for example)"). Every pair of a game's
# own first-quarter and first-half markets, and the team to score the first touchdown, that nflverse puts at r 0.30 or
# more (scripts/nfl_q1_td_correlations.py, `pairs`). No player's first-touchdown market.
# Kinds: three-way (each team, and TIE or NONE), keyed by team; spreads ("team wins by over line"), keyed (team, line);
# a team's first-half points, keyed (team, line); the game's totals, keyed by line.
NFL_Q1_SERIES = {"KXNFL1Q": "q1win", "KXNFL1H": "h1win", "KXNFLFIRSTTDTEAM": "ftd", "KXNFL1QSPREAD": "q1cov", "KXNFL1HSPREAD": "h1cov",
                 "KXNFL1QTOTAL": "q1tot", "KXNFL1HTOTAL": "h1tot", "KXNFL1HTEAMTOTAL": "h1tt",
                 "KXNFLGAME": "ml"}   # the game's winner, with the first half's (12-9, Max: "add it everywhere, all books")


def kalshi_q1_rows(a):
    """Kalshi's NFL quarter and half markets (NFL_Q1_SERIES) on games that have not started: {Kalshi's game code:
    {"starts", kind: {key: row}}}, each row {"ticker", "event", "bid", "ask"}. scan_polymarket.py puts Polymarket's
    markets in this shape in its place."""
    now, games = time.time() * 1000, {}
    for series, kind in NFL_Q1_SERIES.items():
        for m in _markets(series):
            tail = m["ticker"].rsplit("-", 1)[-1]
            try:
                starts = (calendar.timegm(time.strptime(m["occurrence_datetime"][:19], "%Y-%m-%dT%H:%M:%S")) - TIP_S) * 1000
                bid, ask, size = yes_book(m)   # Px: walked, with the top (kalshi_api.yes_book)
                row = {"ticker": m["ticker"], "event": m["event_ticker"], "bid": bid, "ask": ask, "size": size}
                line = float(m.get("floor_strike") or 0)
            except (KeyError, TypeError, ValueError):
                continue
            if starts <= now or (a.before and starts >= a.before):
                continue
            if kind in NFL_Q1_THREE:
                key = tail if tail in ("TIE", "NONE") else NFL_TEAM.get(tail, tail)
            elif kind in NFL_Q1_TOTAL:
                key = line
            else:   # a spread or a team's first-half points: "SEA4" is Seattle, its line the market's strike
                code = re.sub(r"\d+$", "", tail)
                key = (NFL_TEAM.get(code, code), line)
            g = games.setdefault(m["event_ticker"].split("-", 1)[1], {"starts": starts})
            g.setdefault(kind, {})[key] = row
    return games


nfl_q1_rows = kalshi_q1_rows   # this book's markets (BOOK.nfl_q1_rows; scan_polymarket.py: Polymarket's)
NFL_Q1_BOOKS = ("kalshi", "polymarket")   # (this book, the other exchange): each leg's src (BOOK.nfl_q1_books)


def nfl_q1_other(a):
    """The other exchange's quarter and half markets, for a second read of each leg: Polymarket's here (public, no
    key), Kalshi's on Polymarket's scan."""
    import scan_polymarket
    return scan_polymarket.poly_q1_rows(a)


NFL_Q1_SHAPE = lambda c: str(c.get("shape") or "") == "q1ftd" or str(c.get("shape") or "").startswith("nfl:")   # noqa: E731  a row of this board


def q1_again(c, a, rows=None, other_rows=None, books=None):
    """A quarter and half row's legs read again as a pass reads them (refresh and Bet): both exchanges' books,
    combined (q1_price), and the slip's chance at the r it was priced with. Its own book's reader where it is not
    Kalshi's (scan_polymarket.reprice). None, or why it can't be done."""
    import copy
    b = copy.copy(a)
    b.max, b.before, b.q1_all = None, None, True
    cs, _ = nflq1_candidates(b, rows, other_rows, books)
    if any(lg == "NFL" for lg, _ in novig.UNREAD) and any(L.get("nv") for L in c["legs"]):
        # Novig's first-half lines were not read (builds.q1_novig then answers none, for a pass): a leg Novig's book was
        # on is not the exchanges' alone for that, nor on another line. The slip stands at its last fair (novig_hold, 12-28).
        return next((why for why in (novig_hold(c, L) for L in c["legs"]) if why), None)
    hit = next((x for x in cs if x["key"] == c["key"]), None)
    if not hit:
        return "a leg is no longer open, or neither book is tight on it, or its line is no longer the one nearest even"
    for L, N in zip(c["legs"], hit["legs"]):
        L.update(p=N["p"], fair=N["fair"], width=N["width"], src=N["src"], read_at=time.time())
        # the books it was read off, and the other exchange's market and Novig's outcome where the builder found them,
        # so the minute refresh reads the same books after a ↻ (12-12: a row built before L.ex stayed Kalshi's alone)
        for k in ("fvb", "ex", "nv"):
            if N.get(k):
                L[k] = N[k]
    ps = [L["p"] for L in c["legs"]]
    c["j"] = sgp.joint(c["r"], *ps)
    c.update(devig_r=sgp.devig_r(c["j"], *ps), legs_x=1 / math.prod(ps), rough=hit["rough"])
    return None


# A combo's own page: the address Kalshi's app shares for one ("kalshi.com/combos?utm_source=kalshiapp_eventdetails&
# marketTicker=KXMVECROSSCATEGORY-S...", found indexed 11-30). Max opened one the same day: the combo came up
# with its three legs on it and a Buy Combo button. server.js and nba_scan.html build the same address from a row's "combo".


def held_again(c, a):
    """A plain slip with a 10+ points, rebounds or assists leg, at its legs' prices as they are now:
    the leg is held to his double-double's market again, as the pass held it (dd_setup), so the slip
    and his double-double stay one price after a refresh. The double-double's market and the 10+
    lines are read off Kalshi's own books where those are tight; the pass's numbers otherwise."""
    ref = c["dd_ref"]
    tens, mkt = dict(ref.get("tens_raw") or {}), ref.get("mkt")
    ids = dict(ref.get("ten_ids") or {})
    _, d = call("GET", "/markets", query={"tickers": ",".join([ref["id"]] + list(ids.values())), "limit": 10}, signed=False)
    book = {m["ticker"]: m for m in d.get("markets") or []}

    def fair(t):
        try:
            bid, offer = float(book[t]["yes_bid_dollars"]), float(book[t]["yes_ask_dollars"])
        except (KeyError, TypeError, ValueError):
            return None
        return sgp.devig_worst(offer, 1 - bid)[0] if 0 < bid < offer < 1 and offer - bid <= a.kalshi_spread + 1e-9 else None
    mkt = fair(ref["id"]) or mkt
    for s, t in ids.items():
        tens[s] = round(fair(t) or tens[s], 4)
    for L in c["legs"]:
        if L["stat"] in price.DD_PARTS and L["line"] == 9.5:
            tens[L["stat"]] = round(L["p"], 4)
    pair = ref.get("pair") or {}
    _, fitted, note = price.dd_reconcile(mkt, tens, lambda x, y: pair[",".join(sorted((x, y), key=price.ORDER.index))])
    hp = [min(L["p"], fitted[L["stat"]]) if L["stat"] in price.DD_PARTS and L["line"] == 9.5 else L["p"] for L in c["legs"]]
    ps = [L["p"] for L in c["legs"]]
    if len(ps) == 2:
        c["j"] = min(hp) if c.get("forced") else sgp.joint(c["r"], *hp)   # forced: the less likely leg (book_util.forced_again)
        c["devig_r"] = sgp.devig_r(c["j"], *ps)
    else:
        c["j"] = scan.tri_safe(hp, c["rs"]) * c.get("tri_fix", TRI_FIX)
    ref.update(mkt=mkt, tens_raw=tens)
    c.pop("dd_held", None)
    if note and hp != ps:
        c["dd_held"] = note


def dd_again(c, a=None):
    """A double-double row's fair value at its legs' prices as they are now, by the pass's own
    rules (a refresh, a bet, the Open bets page): the r's the pass gave it, and the 10+ chances
    read again off Kalshi's 10+ markets where they have a tight book (the pass's otherwise)."""
    tens = dict(c.get("dd_tens_raw") or c.get("dd_tens") or {})   # off the books, before the double-double's market is laid over them
    ids = c.get("dd_ten_ids") or {}
    if ids and a is not None:
        _, d = call("GET", "/markets", query={"tickers": ",".join(ids.values()), "limit": 10}, signed=False)
        book = {m["ticker"]: m for m in d.get("markets") or []}
        for s, t in ids.items():
            try:
                bid, offer = float(book[t]["yes_bid_dollars"]), float(book[t]["yes_ask_dollars"])
            except (KeyError, TypeError, ValueError):
                continue
            if 0 < bid < offer < 1 and offer - bid <= a.kalshi_spread + 1e-9:
                tens[s] = round(sgp.devig_worst(offer, 1 - bid)[0], 4)
    i = next(n for n, L in enumerate(c["legs"]) if L["stat"] == "dd")
    D, rest = c["legs"][i], [L for n, L in enumerate(c["legs"]) if n != i]
    pair = c.get("dd_pair") or {}

    def rfun(x, y):
        return pair[",".join(sorted((x, y), key=price.ORDER.index))]
    for L in rest:   # his 10+ leg in this slip is that line's chance
        if L["stat"] in price.DD_PARTS and L["line"] == 9.5:
            tens[L["stat"]] = round(L["p"], 4)
    # The double-double's leg was just read off its market (reprice): one chance again from that and the
    # 10+ lines. With no `a` nothing was read, and the row's own numbers stand.
    if a is not None:
        c.update(dd_tens_raw=dict(tens), dd_mkt=D["p"])
        p_dd, tens, held = price.dd_reconcile(D["p"], tens, rfun)
        D.update(p=p_dd, fair=sgp.american(p_dd))
        c.pop("dd_held", None)
        if held:
            c["dd_held"] = held
    c["dd_tens"] = {s: round(x, 4) for s, x in tens.items()}
    if len(rest) == 1:
        c["j"], note = price.dd_two(rest[0]["stat"], rest[0]["line"], D["p"], rest[0]["p"], c["dd_r"][0], rfun, tens)
        c["devig_r"] = sgp.devig_r(c["j"], rest[0]["p"], D["p"])
        if c.get("dd_exact"):
            c["r"] = implied_r(c["j"], rest[0]["p"], D["p"])
    else:
        rxy = c["rs"][0] if c.get("rs") else c["r"]
        c["j"], note = price.dd_three([(L["stat"], L["line"], L["p"]) for L in rest], D["p"], c["dd_r"], rxy, rfun, tens)
    c.pop("dd_note", None)
    if note:
        c["dd_note"] = note


# The other exchange's steals and blocks books, for a board whose own are wide (BOOK.stock_other): None here; Polymarket's
# book has a read of Kalshi's (before -> kalshi_props' shape). 12-1, mid-morning: Polymarket's listings showed 47
# steals and blocks milestones inside 5c, and with the orders under 10 shares left out (scan_polymarket.book)
# 1 of the first 25 was; Kalshi had 72.
STOCK_OTHER = None
# The double-double's market for a board that lists none of its own (BOOK.dd_other): None here; Polymarket's book has
# a read of Kalshi's KXNBA2D (before -> kalshi_props' shape). Max, 12-5, after Edey's "10+ PTS · 10+ REB" on the
# Polymarket board at fair +567 (+23.6%) with Kalshi's double-double at 13 / 14: hold the Polymarket board's 10+
# lines to it, as the Kalshi board holds its own (dd_reconcile). Only that: no double-double slip is built from it.
DD_OTHER = None


CFB_SERIES = {"KXNCAAFGAME": "ml", "KXNCAAFSPREAD": "cover", "KXNCAAFTOTAL": "tot", "KXNCAAFTEAMTOTAL": "tt",
              "KXNCAAF1HSPREAD": "h1cover", "KXNCAAF1HTOTAL": "h1tot", "KXNCAAF1H": "h1win",
              "KXNCAAF1HTEAMTOTAL": "h1tt"}   # a team's first-half points (Max, 12-17: "use nba and cfb 1h team totals")


# Kalshi's men's college basketball lines for the Novig CBB board's slips (cbb_games; 12-8). Every one is in the
# KXMVECROSSCATEGORY-R combo collection (read 12-8; KXNCAAMB1HSPREAD had no open market that day). KXNCAAMB1H, the
# first half's winner, is three-way (a tie loses the leg): since 12-9 (Max: "add it everywhere, all books. some MLs
# push, some are 3 way") it is "h1win", one row a team, the first-half moneyline + moneyline slip's leg here. KXNCAAF1H
# alike for college football (not seen listed: a series with no market costs one read).
CBB_SERIES = {"KXNCAAMBGAME": "ml", "KXNCAAMBSPREAD": "cover", "KXNCAAMBTOTAL": "tot", "KXNCAAMBTEAMTOTAL": "tt",
              "KXNCAAMB1HSPREAD": "h1cover", "KXNCAAMB1HTOTAL": "h1tot", "KXNCAAMB1H": "h1win",
              "KXNCAAMB1HTEAMTOTAL": "h1tt"}   # (12-17, as CFB's: no open market that day; no CBB board builds on it)


def cfb_games(a, series_map=None):
    """Kalshi's college football games: {game code: {"day" (26DEC05, US Eastern), "teams" {code: name},
    "mk" {(kind, team code, line): {"ticker", "event"}}}}. scan_polymarket puts Polymarket's in its place.
    series_map: CBB_SERIES for college basketball's (cbb_games)."""
    games = {}
    for series, kind in (series_map or CFB_SERIES).items():
        for m in _markets(series):
            code = m["event_ticker"].split("-", 1)[1]
            g = games.setdefault(code, {"day": code[:7], "teams": {}, "mk": {}})
            tail = m["ticker"].rsplit("-", 1)[-1]
            row = {"ticker": m["ticker"], "event": m["event_ticker"]}
            if kind == "ml":
                g["teams"][tail] = m.get("yes_sub_title") or tail
                g["mk"][(kind, tail, 0.0)] = row
                continue
            if kind == "h1win":   # a team's row ("...-DUKE"); the tie's ("...-TIE") is not a leg
                if tail != "TIE":
                    g["mk"][(kind, tail, 0.0)] = row
                continue
            try:
                line = float(m["floor_strike"])
            except (KeyError, TypeError, ValueError):
                continue
            g["mk"][(kind, None if kind.endswith("tot") else re.sub(r"\d+$", "", tail), line)] = row
    return games


def cbb_games(a):
    """Kalshi's college basketball games in cfb_games' shape (BOOK.cbb_games): the moneylines, spreads, totals, team
    totals and first halves the Novig CBB board's slips are put on (builds.cfb_candidates with sport "cbb", the one
    CBB builder on every book; Max, 12-8: "ONE builder")."""
    return cfb_games(a, CBB_SERIES)


def nhl_kalshi_teams(game, codes):
    """The two team codes in Kalshi's game code (26DEC03NJOTT -> NJ, OTT), the split every skater's
    code (NJNHISCHIER13, OTTBTKACHUK7) starts with one side of. None when no split fits them all."""
    teams = re.sub(r"^\d{2}[A-Z]{3}\d{2}", "", game)
    fits = [(teams[:k], teams[k:]) for k in range(2, len(teams) - 1)
            if all(c.startswith(teams[:k]) or c.startswith(teams[k:]) for c in codes)]
    return fits[0] if len(fits) == 1 else None


# Soccer (--league soccer; Max, 11-29: build the soccer probe). Novig's league -> the start of Kalshi's
# series for it: KXEPLGAME, KXEPLTCORNERS, KXEPLTOTAL, and for the goals slips (12-8) KXEPLBTTS,
# KXEPLSPREAD, KXEPLTEAMTOTAL, KXEPL1HTOTAL, KXEPLCORNERS. Kalshi lists team corners for the EPL, La Liga
# and the Champions League (12-8); every league its game, spread, total and BTTS. A league with no game
# listed costs one read. The EFL Championship (12-8) is Kalshi's only: Novig doesn't list it, so its rows
# carry no Novig price; its r's are the top five's, as MLS's and Liga MX's are.
SOCCER_KX = {"EPL": "KXEPL", "La Liga": "KXLALIGA", "Serie A": "KXSERIEA", "Bundesliga": "KXBUNDESLIGA", "Ligue 1": "KXLIGUE1",
             "Champions League": "KXUCL", "MLS": "KXMLS", "Liga MX": "KXLIGAMX", "EFL Championship": "KXEFLCHAMPIONSHIP"}
SOCCER_KICK_S = 90 * 60   # Kalshi's kickoff (a game market's occurrence_datetime less TIP_S) is within this of Pinnacle's
SOCCER_SEEN = {}          # what the last soccer pass read, for --dry and for the reason an empty pass gives


def soccer_goal_markets(kx, games):
    """The goals slips' markets for a league's matches (games, by Kalshi's match code): both teams to
    score (KX...BTTS, one market), "X wins by more than 1.5 goals" (SPREAD), "X over 1.5 goals"
    (TEAMTOTAL), "Over 1.5 1H goals scored" (1HTOTAL) and "10+ total corners" (CORNERS, Over 9.5). Not
    every league has every one (12-8: the Champions League has them all, the EPL and La Liga the corners);
    a series that can't be read leaves those legs out."""
    for kind in ("BTTS", "SPREAD", "TEAMTOTAL", "1HTOTAL", "CORNERS"):
        try:
            ms = _markets(kx + kind)
        except (Exception, SystemExit):   # noqa: BLE001  one series not read is no reason to lose the pass
            continue
        for m in ms:
            g = games.get(m["event_ticker"].split("-", 1)[1])
            if not g:
                continue
            if kind == "BTTS":
                g["btts"] = m
                continue
            try:
                x = float(m["floor_strike"])
            except (KeyError, TypeError, ValueError):
                continue
            team = re.sub(r"\d+$", "", m["ticker"].rsplit("-", 1)[-1])
            if kind == "CORNERS" and m.get("strike_type") == "greater_or_equal":
                g["ctot"][x - 0.5] = m   # "10+" is Over 9.5
            elif kind == "1HTOTAL" and m.get("strike_type") == "greater":
                g["h1"][x] = m
            elif kind in ("SPREAD", "TEAMTOTAL") and m.get("strike_type") == "greater" and team in g["teams"]:
                g["spr" if kind == "SPREAD" else "tt"].setdefault(team, {})[x] = m


def soccer_nv_id(spec, line, nms, nteam, t):
    """Novig's outcome id for a goals slip's leg on the same match (for its price beside Kalshi's), or None."""
    kind, _, way, _ = spec
    if kind == "ml":
        m = nteam.get(t)
        return m["outcomes"][0 if way == "yes" else 1]["outcomeId"] if m else None
    sj = (nteam.get(t) or {}).get("outcomes", [{}])[0].get("subjectId")
    for m in nms:
        if m["marketType"] != scan.SOCCER_NV_TYPE[kind]:
            continue
        os_ = m["outcomes"]
        if kind == "spr":
            o = next((o for o in os_ if sj and o.get("subjectId") == sj and (o.get("name") or "").endswith(f" -{line:g}")), None)
            if o:
                return o["outcomeId"]
            continue
        if kind in ("tt", "crn") and not (sj and os_[0].get("subjectId") == sj):
            continue
        if kind != "btts" and float(m.get("strike") or 0) != line:
            continue
        o = next((o for o in os_ if (o.get("name") or "").lower().startswith(way)), None)
        if o:
            return o["outcomeId"]
    return None


def soccer_goal_rows(lg, kx, code, g, pg, side, fav, dog, nms, nteam, fv_at, book):
    """The goals slips (scan.soccer_goal_slips; Max, 12-8: "add more soccer on novig and kalshi") on one
    Kalshi match, as rows: a win, an Over, BTTS or a spread is Yes on its market; a favourite not to win,
    an Under or BTTS No is No; a draw is Yes on the "Tie" market (12-8: "Tie is the result ... after 90
    minutes plus stoppage time"). Among them the slips of three and four legs with a team's corners
    (scan.SOCCER_GOAL_MULTI), where Kalshi lists team corners. Every leg's fair value is Pinnacle's (none off
    Novig here: a leg Pinnacle doesn't price is not asked); kalshi_check reads each leg against Kalshi's own
    book before a price is asked."""
    import pinnacle
    try:
        pinnacle.btts(pg)
    except Exception:   # noqa: BLE001  no BTTS price: those slips are not asked
        pg.setdefault("btts", None)
    names, team = {"fav": g["teams"][fav], "dog": g["teams"][dog]}, {"fav": fav, "dog": dog}

    def find(spec):
        kind, who, way, _ = spec
        t, yes = team.get(who), way in ("over", "yes")
        if kind == "ml":
            return [(0.0, (g["win"][t], yes, t))]
        if kind == "btts":
            return [(0.0, (g["btts"], yes, t))] if g.get("btts") else []
        if kind == "dr":
            return [(0.0, (g["tie"], yes, t))] if g.get("tie") else []
        src = {"tot": g["tot"], "h1": g["h1"], "ctot": g["ctot"], "spr": g["spr"].get(t, {}), "tt": g["tt"].get(t, {}),
               "crn": g["crn"].get(t, {})}[kind]
        return [(x, (m, yes, t)) for x, m in src.items()]
    rows = []
    for shape, legs, r, j in scan.soccer_goal_slips(pg, side[fav], find, book="kalshi"):
        Ls = []
        for spec, line, (m, yes, t), (p, price), _ in legs:
            bid, offer = book(m)
            Ls.append({"nv": soccer_nv_id(spec, line, nms, nteam, t), "stat": spec[0], "side": "over" if yes else "under", "line": line,
                       "p": p, "fair": sgp.american(p), "width": offer - bid, "id": m["ticker"], "event": m["event_ticker"], "yes": yes,
                       "text": scan.soccer_leg_text(spec, line, names), "sharp": True, "src": "pinnacle"})
        ps = [x["p"] for x in Ls]
        j, unrelated = min(j, 0.99, min(ps)), math.prod(ps)
        rows.append({"key": ",".join(f"{x['id']}:{'yes' if x['yes'] else 'no'}" for x in Ls), "tier": 5,
                     "player": f"{g['teams'][fav]} v {g['teams'][dog]}", "id": code, "event": code, "team": lg,
                     "starts": g["start"] * 1000, "legs": Ls, "label": " · ".join(x["text"] for x in Ls),
                     "r": None, "j": j, "forced": False, "devig_r": None,
                     "pair_rs": [round(v, 2) for v in (r if isinstance(r, list) else [r])],
                     "lift": j / unrelated, "unrelated_x": 1 / unrelated, "legs_x": 1 / unrelated, "sharp": len(Ls),
                     "rough": False, "book": "kalshi", "kind": shape, "fv_at": fv_at,
                     "url": f"https://kalshi.com/markets/{kx.lower()}game/game/{kx.lower()}game-{code.lower()}"})
        scan.soccer_combo_check(rows[-1], pg, side[fav])   # Pinnacle's own price on the pair, shown (pinnacle.combos)
    return rows


def soccer_candidates(a):
    """Soccer (--league soccer): the Novig soccer board's corner slips (scan.soccer_candidates),
    asked as Kalshi combos. Per match with team-corners markets on Kalshi: favourite to win +
    his corners Under + the underdog's corners Over, alone and with goals Over 1.5 and Over
    2.5; in a close game (scan.SOCCER_DOG_MIN) the mirror, underdog to win + the favourite's
    corners Over + the underdog's Under. Kalshi lists "X wins" (3-way: a draw loses), "X: 6+
    corners" and "Over 2.5 goals scored": a win, a corners Over (6+ is Over 5.5) and a goals
    Over are Yes legs, a corners Under is No on the "N+" market. Kalshi posts one corners
    line a team; no slip is moved a line.
    Every leg's fair value is Pinnacle's no-vig price on the same line (pinnacle.board), as on
    the Novig board: a match Pinnacle doesn't list, or a corners line it doesn't price, is not
    asked. Novig is read only for its outcome ids, where it lists a leg on the same line (the leg's "nv"):
    no fair value comes from it. The joint is that board's: the copula at the pair r's measured by
    strength of favourite, times the shape's scale (soccer_corner_correlations.json). A match
    is Pinnacle's by kickoff and both names, and by its 3-way price being within OFF_BOOK of
    Kalshi's own book on each team to win; kalshi_check reads every leg again before a price is asked.
    And on every match found on Pinnacle, corners or not, the goals slips (soccer_goal_rows; 12-8)."""
    try:
        import pinnacle
        fv_at = time.time()   # when the fair values were read, here (Pinnacle's); kept on each row for place
        pin = pinnacle.board()
    except Exception as e:
        raise SystemExit(f"Pinnacle didn't answer ({type(e).__name__}): soccer fair values are Pinnacle's only, so nothing was priced")
    bands = scan.SOCCER_R.get("by_fav") or []
    if not bands:
        raise SystemExit("soccer_corner_correlations.json could not be read: no soccer slip is priced without it")
    seen = SOCCER_SEEN
    seen.update(leagues=[], matches=0, corners=0, matched=0, lined=0)
    out, goal_rows, now = [], [], time.time()

    def book(m):
        try:
            return yes_book(m, count=False)[:2]   # (no fair is read off it: soccer's are Pinnacle's)
        except (KeyError, TypeError, ValueError):
            return 0.0, 1.0
    for lg, kx in SOCCER_KX.items():
        gms = _markets(kx + "GAME")
        if not gms:   # nothing listed in the league: its other series are not read
            continue
        crn = _markets(kx + "TCORNERS")
        seen["leagues"].append(lg)
        # Novig's markets for the league (Max, 11-29: add Novig compare). Only the outcome ids are taken (a leg's
        # "nv", which matches the slip to Novig's own): no fair value and no price is read from Novig. If it
        # doesn't answer, the legs carry no Novig id.
        nv = {}      # Novig's event id -> its win, corners and goals markets
        try:
            for m in novig.catalog({"league": lg, "eventStatus": "OPEN_PREGAME", "marketType": "MONEYLINE_3_WAY_WIN,TOTAL,TEAM_TOTAL_CORNERS,"
                                    + scan.SOCCER_GOAL_TYPES}):
                if len(m.get("outcomes") or []) == 2:
                    nv.setdefault(m["eventId"], []).append(m)
        except Exception:
            nv = {}
        games = {}   # Kalshi's match code -> its teams, kickoff and markets
        for m in gms:
            code, tail = m["event_ticker"].split("-", 1)[1], m["ticker"].rsplit("-", 1)[-1]
            g = games.setdefault(code, {"teams": {}, "win": {}, "crn": {}, "tot": {}, "start": None,
                                        "btts": None, "spr": {}, "tt": {}, "h1": {}, "ctot": {}, "tie": None})
            if tail == "TIE":   # the draw (12-8: the draw slips): Yes on "Tie"
                g["tie"] = m
                continue
            g["teams"][tail], g["win"][tail] = m.get("yes_sub_title") or tail, m
            try:
                g["start"] = calendar.timegm(time.strptime(m["occurrence_datetime"][:19], "%Y-%m-%dT%H:%M:%S")) - TIP_S
            except (KeyError, TypeError, ValueError):
                pass
        for m in crn:
            g, tail = games.get(m["event_ticker"].split("-", 1)[1]), m["ticker"].rsplit("-", 1)[-1]
            try:
                n = int(float(m["floor_strike"]))
            except (KeyError, TypeError, ValueError):
                continue
            if g and m.get("strike_type") == "greater_or_equal":
                g["crn"].setdefault(re.sub(r"\d+$", "", tail), {})[n - 0.5] = m   # "6+" is Over 5.5
        for m in _markets(kx + "TOTAL"):
            g = games.get(m["event_ticker"].split("-", 1)[1])
            try:
                if g and m.get("strike_type") == "greater":
                    g["tot"][float(m["floor_strike"])] = m
            except (KeyError, TypeError, ValueError):
                continue
        soccer_goal_markets(kx, games)
        for code, g in games.items():
            if len(g["teams"]) != 2 or not g["start"] or g["start"] <= now or (a.before and g["start"] * 1000 >= a.before):
                continue
            seen["matches"] += 1
            (k0, n0), (k1, n1) = g["teams"].items()
            found = []
            for pg in pin:
                if abs(pg["start"] - g["start"]) > SOCCER_KICK_S:
                    continue
                for h, w in ((k0, k1), (k1, k0)):
                    sc = pinnacle.alike(g["teams"][h], pg["home"]) + pinnacle.alike(g["teams"][w], pg["away"])
                    if sc >= 1.3:
                        found.append((sc, pg, {h: "home", w: "away"}))
            if len(found) != 1:
                continue
            _, pg, side = found[0]

            def off(t):   # Pinnacle's price for the team to win against Kalshi's own book on it
                bid, offer = book(g["win"][t])
                return not bid - OFF_BOOK <= pg["ml"][side[t]][0] <= offer + OFF_BOOK
            if off(k0) or off(k1):
                continue
            seen["matched"] += 1
            fav, dog = sorted((k0, k1), key=lambda t: -pg["ml"][side[t]][0])
            # The same match on Novig: kickoff and both names against Pinnacle's, one match only.
            nteam, nms = {}, []   # Kalshi's team code -> Novig's id for the team
            hits = []
            for ms in nv.values():
                ws = [m for m in ms if m["marketType"] == "MONEYLINE_3_WAY_WIN"]
                if len(ws) != 2 or abs(ws[0]["startsTs"] / 1000 - pg["start"]) > SOCCER_KICK_S:
                    continue
                nm = [m["description"].replace(" MONEYLINE_3_WAY_WIN", "") for m in ws]
                for i, t in ((0, k0), (1, k0)):
                    u = k1
                    if pinnacle.alike(nm[i], pg[side[t]]) + pinnacle.alike(nm[1 - i], pg[side[u]]) >= 1.3:
                        hits.append((ms, {t: ws[i], u: ws[1 - i]}))
            if len(hits) == 1:
                nms, nteam = hits[0]

            def nvid(stat, t, x, i):
                """Novig's outcome id for the leg (i: 0 its Over or Yes side, 1 its Under), or None."""
                if stat == "ml":
                    m = nteam.get(t)
                elif stat == "tot":
                    m = next((m for m in nms if m["marketType"] == "TOTAL" and float(m.get("strike") or 0) == x), None)
                else:
                    sj = (nteam.get(t) or {}).get("outcomes", [{}])[0].get("subjectId")
                    m = next((m for m in nms if m["marketType"] == "TEAM_TOTAL_CORNERS" and sj and m["outcomes"][0].get("subjectId") == sj
                              and float(m.get("strike") or 0) == x), None)
                return m["outcomes"][i]["outcomeId"] if m else None

            goal_rows += soccer_goal_rows(lg, kx, code, g, pg, side, fav, dog, nms, nteam, fv_at, book)
            if not all(g["crn"].get(t) for t in g["teams"]):
                continue
            seen["corners"] += 1

            def line(t):
                """The team's Kalshi corners line that Pinnacle prices, nearest 50/50 (Kalshi posts one)."""
                both = [x for x in g["crn"][t] if (side[t], x) in pg["corners"]]
                return min(both, key=lambda x: abs(pg["corners"][(side[t], x)]["over"][0] - 0.5)) if both else None
            fl, dl = line(fav), line(dog)
            if fl is None or dl is None:
                continue
            seen["lined"] += 1

            def L(m, yes, stat, way, x, text, sharp, t=None):
                bid, offer = book(m)
                return {"nv": nvid(stat, t, x, 0 if way == "over" else 1), "stat": stat, "side": way, "line": x, "p": sharp[0], "fair": sgp.american(sharp[0]), "width": offer - bid,
                        "id": m["ticker"], "event": m["event_ticker"], "yes": yes, "text": text, "sharp": True, "src": "pinnacle"}

            def win(t):
                return L(g["win"][t], True, "ml", "over", 0.0, f"{g['teams'][t]} win", pg["ml"][side[t]], t)

            def corners(t, x, way):
                return L(g["crn"][t][x], way == "over", "crn", way, x, f"{g['teams'][t]} {'O' if way == 'over' else 'U'}{x} corners",
                         pg["corners"][(side[t], x)][way], t)
            base = [win(fav), corners(fav, fl, "under"), corners(dog, dl, "over")]
            band = next((b for b in bands if b["fav"][0] <= base[0]["p"] < b["fav"][1] + 1e-9), None)
            if not band:
                continue
            r = band["r"]

            def slip(shape, legs, goals=None):
                ps = [x["p"] for x in legs]
                gk = f"o{goals.replace('.', '')}" if goals else None
                if shape == "dog":
                    prs, name = {(0, 1): r["dw_fo"], (0, 2): r["dw_du"], (1, 2): r["fu_do"]}, "dog"
                elif gk:
                    prs, name = {(0, 1): r[f"fw_{gk}"], (0, 2): r["fw_fu"], (0, 3): r["fw_do"], (1, 2): r[f"fu_{gk}"],
                                 (1, 3): r[f"do_{gk}"], (2, 3): r["fu_do"]}, f"fav_{gk}"
                else:
                    prs, name = {(0, 1): r["fw_fu"], (0, 2): r["fw_do"], (1, 2): r["fu_do"]}, "fav"
                R = [[1.0 if i == k else prs[(min(i, k), max(i, k))] for k in range(len(ps))] for i in range(len(ps))]
                j = (scan.price.tri_joint(ps, R) if len(ps) == 3 else scan.price.quad_joint(ps, R)) * band["check"][name]["scale"]
                j, unrelated = min(j, 0.99, min(ps)), math.prod(ps)
                return {"key": ",".join(f"{x['id']}:{'yes' if x['yes'] else 'no'}" for x in legs), "tier": 5,
                        "player": f"{g['teams'][fav]} v {g['teams'][dog]}", "id": code, "event": code, "team": lg,
                        "starts": g["start"] * 1000, "legs": [dict(x) for x in legs], "label": " · ".join(x["text"] for x in legs),
                        "r": None, "j": j, "forced": False, "devig_r": None, "pair_rs": [round(v, 2) for v in prs.values()],
                        "lift": j / unrelated, "unrelated_x": 1 / unrelated, "legs_x": 1 / unrelated, "sharp": len(legs),
                        "rough": False, "book": "kalshi", "kind": name, "fv_at": fv_at,
                        "url": f"https://kalshi.com/markets/{kx.lower()}game/game/{kx.lower()}game-{code.lower()}"}
            out.append(slip("fav", base))
            for x in ("1.5", "2.5"):
                m, sharp = g["tot"].get(float(x)), pg["goals"].get(float(x), {}).get("over")
                if m and sharp:
                    out.append(slip("fav", [base[0], L(m, True, "tot", "over", float(x), f"Over {x}", sharp)] + base[1:], goals=x))
            dw = win(dog)
            if dw["p"] >= scan.SOCCER_DOG_MIN:
                out.append(slip("dog", [dw, corners(fav, fl, "over"), corners(dog, dl, "under")]))
    out += goal_rows   # after the corners slips, as on the Novig board
    return (out[:a.max] if a.max else out), {"generated_at": scan.SOCCER_R.get("generated_at") or time.strftime("%Y-%m-%d", time.gmtime())}


# A price over twice our fair payout (scan.TOO_GOOD, 1.0): scan.py has the rule now, as Novig's and ProphetX's rows are
# marked too (Max, 12-8: "sure"). The Bet button here still refuses such a slip (place); Novig and ProphetX have none.
TOO_GOOD = scan.TOO_GOOD


def too_good(ev, x):
    return scan.too_good(ev, x)


def flag_too_good(c, book="Kalshi"):
    return scan.flag_too_good(c, book)


OFF_BOOK = 0.10       # a leg's fair value this far outside Kalshi's own bid and ask is not that market's (kalshi_check)


def kalshi_check(c):
    """Is each leg the market its fair value was read for? A college slip's fair values are Novig's,
    put on a Kalshi market by matching the two sites' games (cfb_candidates, CBB too), and a wrong
    match looks like a slip far above fair: 11-29, "USF +6.5" at 56% was No on "Florida St. wins by
    over 6.5", 1 to 15 cents on Kalshi's own book, shown at +361% and bought. So every leg is read off
    Kalshi again: None when each fair value is within OFF_BOOK of that market's own bid and ask (a
    side with no order says nothing), else why not. Each leg is also given "kalshi", Kalshi's own
    words for it, for the page to show beside ours."""
    _, d = call("GET", "/markets", query={"tickers": ",".join(L["id"] for L in c["legs"]), "limit": 10}, signed=False)
    book = {m["ticker"]: m for m in d.get("markets") or []}
    for L in c["legs"]:
        m, yes = book.get(L["id"]), L.get("yes", True)
        if not m or m.get("status") != "active":
            return "a leg is no longer open on Kalshi"
        L["kalshi"] = f"{'Yes' if yes else 'No'}: {m.get('title') or L['id']}"
        try:
            bid, offer = float(m["yes_bid_dollars"]), float(m["yes_ask_dollars"])
        except (KeyError, TypeError, ValueError):
            return "Kalshi's book on a leg could not be read"
        lo, hi = (bid, offer) if yes else (1 - offer, 1 - bid)
        if not lo - OFF_BOOK <= L["p"] <= hi + OFF_BOOK:
            return (f"not the same market: {L.get('text') or L['id']} is {L['p']:.0%} on {'Pinnacle' if L.get('src') == 'pinnacle' else 'Novig'}, but Kalshi's own book on "
                    f"\"{L['kalshi']}\" is {lo:.0%} to {hi:.0%}")
    return None


# The combo markets already made, legs -> [ticker, when]: a slip's combo is made once and asked by its ticker from
# then on, pass after pass (Max, 12-1: still slow). Making it is a call of its own a slip, against its own limit
# (and the 5,000 new combos a week). Kept beside the boards (NBA_DATA_DIR), so a redeploy does not lose it.
_COMBOS = None
# New combos this pass: made, refused with a 429 that is not the token bucket, refused in a row, and not asked
# (the 4:59 pass, 12-1: 137 slips, 274 calls, every one
# refused, most of them on the games listed latest: Kalshi was making no new combo for this key at all).
CREATED = {"made": 0, "refused": 0, "row": 0, "skipped": 0, "reused": 0}
# No stop after a run of refusals (there was one for an hour, at 25 in a row): the refusals come game by game
# (Max, 12-1, 5am: no makers on SGPs at this hour; the late games' slips refused, the early ones made), so a run
# on one game says nothing of the next, and a refusal is two quick calls.


def _combo_file():
    d = os.environ.get("NBA_DATA_DIR") or "/data/nba"
    if not os.path.isdir(d):
        import tempfile
        d = tempfile.gettempdir()
    return os.path.join(d, "kalshi_combos.json")


# Every combo made on the account, by its ticker, kept 8 days (Max, 12-3: show "Combo creations (7d) N / 5,000"
# on the Kalshi and Polymarket tabs). kalshi_created.json / polymarket_created.json beside the boards; the server
# counts the last 7 days. A ticker already in it is not counted again (making an existing combo returns its ticker).
# The Kalshi group (docs/kalshi_group_plan.md): a pass or a bet run on a member's key has KALSHI_ACCOUNT set to the
# member's id, and its new combos go to kalshi_created.<id>.json, so each key's week is counted on its own. The
# owner's key (no KALSHI_ACCOUNT) keeps kalshi_created.json. A Polymarket pass on a member's Polymarket key (the same
# id) writes polymarket_created.<id>.json.
ACCOUNT = os.environ.get("KALSHI_ACCOUNT", "").strip()


# A tab's games split between the group's accounts (Max, 12-4: "let's say we have 5 accounts. Make it so it divides up
# games so it knows proper split ... Don't want to scan same thing from multiple accounts"): server.js starts one pass
# a pooled key, each with --shard i/n and the same --shard-id, and each asks only its own games' slips. Every pass
# writes the games it would ask (with how many slips each) beside the boards, waits for the others' lists, and all of
# them then split the same union of games: the game with the most slips first, each to the share that would be done
# with it soonest at its key's speed (below). So no game is asked on two keys, and the keys finish at about the same time. A pass whose
# partners' lists don't come within SHARD_WAIT_S splits by a hash of each game alone (still the same split on every
# pass that has to do it). SHARD["n"] also spaces each pass's keyless Novig quotes n times further apart, since all
# n share the server's one Novig quote a second.
SHARD = {"i": 1, "n": 1}
KNOWN = "_known"      # on a slip of a shared slate: its combo was already made when part 1 built it (known_stamp)
SHARD_WAIT_S = 120
# The keys do not ask at the same speed (Max, 12-6: "Can we check scans? Seems slow"). Kalshi charges an RFQ 10 tokens
# on some accounts and 100 on others, against a bucket of 100 or 300 a second: the evening of 12-5, Max's and Kshock's
# keys asked about a slip a second, Ninja's, Jimmy's and Gordon's one every 2.5 seconds with a 429 on nearly every
# slip. The split by slips gave the 212-slip game to part 1 (Ninja), and every NBA pass waited about 9 minutes on it
# while Max's key was done in 2 or 3. So each pass now notes how many slips a second its key asked (shard_speed_note,
# a file per key and book beside the boards, the last passes averaged), and the split gives each game to the part
# that would be done with it soonest at its own speed: the biggest game to the fastest key. A key with no note yet
# counts as the middle of the others; with none at all, every part is the same speed and the split is as before.
SPEED_MIN = 30        # a pass of fewer slips says little about its key's speed: not noted
SPEED_DAYS = 3        # a note older than this is not used


def _speed_file():
    d = os.path.dirname(_combo_file())
    return os.path.join(d, f"{BOOK.book_of_ev}_speed.{ACCOUNT}.json" if ACCOUNT else f"{BOOK.book_of_ev}_speed.json")


def shard_speed():
    """This key's slips a second on its recent passes on this book, or None."""
    try:
        with open(_speed_file()) as h:
            s = json.load(h)
        rate, at = float(s["rate"]), float(s["at"])
        if rate > 0 and time.time() - at < SPEED_DAYS * 86400:
            return rate
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None


def shard_speed_note(n, seconds):
    """After a pass's asks: n slips asked in seconds, averaged with the key's last note."""
    if n < SPEED_MIN or not seconds or seconds <= 0:
        return
    rate, old = n / seconds, shard_speed()
    if old:
        rate = (rate + old) / 2
    f = _speed_file()
    try:
        tmp = f + f".{os.getpid()}"
        with open(tmp, "w") as h:
            json.dump({"rate": round(rate, 4), "at": time.time()}, h)
        os.replace(tmp, f)
    except OSError:
        pass


def sport_of(league):
    """The sport a board's --league is: nba, nfl, else the league itself (nhl, cbb, cfb, soccer)."""
    return "nba" if league.startswith("nba") else "nfl" if league.startswith("nfl") else league


def combo_key(c):
    """The key a slip's combo is kept under in combos() (ask() makes it from the same legs)."""
    return "|".join(f"{L['id']}:{'yes' if L.get('yes', True) else 'no'}" for L in c["legs"])


def made_times(book="kalshi"):
    """When this key made each of its new combos (note_created's record, 8 days), unix seconds."""
    f = os.path.join(os.path.dirname(_combo_file()), f"{book}_created.{ACCOUNT}.json" if ACCOUNT else f"{book}_created.json")
    try:
        with open(f) as h:
            seen = json.load(h)
    except (OSError, ValueError):
        return []
    return [float(v) for v in (seen.values() if isinstance(seen, dict) else ()) if isinstance(v, (int, float))]


def new_allowed(a, now=None):
    """How many new combos this pass may make (12-8; rules.BUDGETS): --new-max when given, else the key's pace,
    book_util.new_allowance: KALSHI_NEW_A_PASS (1,000) a pass, KALSHI_NEW_A_DAY (700) in any 24 hours, and never
    past KALSHI_WEEK_CAP (5,000) in any 7 days, less NV_KALSHI_ROOM (300) on an Auto-scan pass (server.js), which
    leaves those for Fetch."""
    if getattr(a, "new_max", None) is not None:
        return a.new_max
    try:
        room = int(os.environ.get("NV_KALSHI_ROOM") or 0)
    except ValueError:
        room = 0
    return book_util.new_allowance(made_times(), now or time.time(), rules.budget("KALSHI_NEW_A_DAY"), rules.budget("KALSHI_NEW_A_PASS"),
                                   rules.budget("KALSHI_WEEK_CAP"), room)


def queue(a, cands, book, emit, is_new, allowed, in_order=False):
    """Every board's one queue (Max, 12-8: "as many slips as possible on every board"; the NBA scan's since 12-4):
    every slip the builders made, in book_util.rank_slips' order (last EV on this book, else its kind's average, then
    lift; never-asked slips take turns across kinds), cut only where a slip would make a new combo past `allowed`
    (is_new(c)) and at --allow (0: none). Then asked a player at once, the soonest game first, as before; in_order: in
    the ranked order itself (a pass with a time box, Polymarket's, asks its best first). Says what each build or kind
    got on stderr, and on the NBA scan in a "builds" event."""
    sport = sport_of(a.league)
    seen_ev = {} if a.dry and getattr(a, "no_record", False) else nba_builds.load_ev(book)
    kind = book_util.kind_of(sport)
    if sport == "nba":
        for c in cands:
            nba_builds.tag(c)
    order = book_util.rank_slips(cands, seen_ev, kind)
    # The NFL quarter, half and first TD slips first: in the ranking (the pass's new combos go to them first) and in
    # the asking, ahead of every other slip of the key's games (Max, 12-12: "Can you move these builds to the top of
    # the key"). Among themselves and after them, the order is as before.
    q1_first = (lambda c: 0 if NFL_Q1_SHAPE(c) else 1) if sport == "nfl" else (lambda c: 0)
    order = sorted(order, key=q1_first)
    # Kalshi's NBA boards on an Auto-scan pass (server.js sends the pass's number, NV_REST_N): a slip last priced at
    # -5% EV or worse is asked one pass in three (book_util.rested; Max, 12-16: "This seems like a lot of scans"). A
    # Fetch, a card's Rescan and every other book and sport ask as before.
    n_rest = 0
    if sport == "nba" and book == "kalshi" and re.fullmatch(r"\d+", os.environ.get("NV_REST_N", "")):
        order, n_rest = book_util.rested(order, seen_ev, int(os.environ["NV_REST_N"]), int(rules.budget("KALSHI_REST_EVERY")),
                                         -rules.budget("KALSHI_REST_EV") / 100)
    kept, n_new = book_util.take(order, allowed, is_new, a.allow)
    counts = {}
    for c in cands:
        counts.setdefault(c.get("build") or kind(c), [0, 0])[1] += 1
    for c in kept:
        counts[c.get("build") or kind(c)][0] += 1
    print(f"queue: {len(kept)} of {len(cands)} asked, {n_new} of them new (this pass may make {allowed}){f', {n_rest} resting' if n_rest else ''}; "
          + ", ".join(f"{b} {k}/{n}" for b, (k, n) in counts.items()), file=sys.stderr)
    if a.league in ONE_BOARD:
        emit({"type": "builds", "counts": counts})
    if in_order:
        return kept
    first, tip = {}, {}
    for i, c in enumerate(kept):
        first.setdefault(c["id"], i)
        tip[c["id"]] = min(tip.get(c["id"], float("inf")), c.get("starts") or float("inf"))
    return sorted(kept, key=lambda c: (q1_first(c), tip[c["id"]], first[c["id"]]))


# Every part of a split pass built the whole slate before cutting it to its own games: the same 2 to 3 minutes of work
# once a key, all at the same time (Max, 12-6: "Don't rebuild the slate"). On 12-6 the server's CPU went past its 8
# cores during a Fetch, the page stalled for seconds at a time, and three of the five parts built the slate only to get
# no game. Now part 1 builds it and writes it beside the shard lists (shard_<id>_slate.pkl, pickled so every slip comes
# back as it was built); the other parts wait for it and read it. A part 1 that ends with "nothing to ask" ends the
# others the same way. One that fails, or a slate that doesn't come within SLATE_WAIT_S, and a part builds its own, as
# before. seen: the dicts the build fills that the pass reads after it (SEEN, for the reason an empty pass gives).
SLATE_WAIT_S = 480
# shared: this part's slate is part 1's, every slip marked as part 1 saw it (known_stamp), so every part agrees on
# which slips a key out of new combos may ask (shard_take).
SLATE = {"shared": False}


def known_stamp(got):
    """Part 1 of a split Kalshi pass marks each slip whose combo is already made (KNOWN), before the slate is shared:
    every part then reads the same answer, where each one's own read of the combo cache could differ by a few."""
    if BOOK.book_of_ev != "kalshi" or not isinstance(got, tuple) or not got or not isinstance(got[0], list):
        return
    have = combos()
    for c in got[0]:
        if isinstance(c, dict) and c.get("legs"):
            try:
                c[KNOWN] = combo_key(c) in have
            except (KeyError, TypeError):
                pass


def shard_slate(a, build_fn, seen=()):
    m = re.fullmatch(r"(\d+)/(\d+)", str(getattr(a, "shard", None) or ""))
    sid = str(getattr(a, "shard_id", None) or "")
    if not m or not re.fullmatch(r"[A-Za-z0-9_-]{4,40}", sid) or int(m.group(2)) < 2 or getattr(a, "dry", False):
        return build_fn()
    import pickle
    i = int(m.group(1))
    f = os.path.join(os.path.dirname(_combo_file()), f"shard_{sid}_slate.pkl")

    def put(obj, again=True):
        try:
            tmp = f + f".{os.getpid()}"
            with open(tmp, "wb") as h:
                pickle.dump(obj, h, protocol=pickle.HIGHEST_PROTOCOL)
            os.replace(tmp, f)
        except (OSError, pickle.PicklingError, TypeError, AttributeError, RecursionError) as e:
            print(f"slate not shared: {e!r}", file=sys.stderr, flush=True)
            try:
                os.remove(f + f".{os.getpid()}")
            except OSError:
                pass
            if again:   # a slate that can't be written: the others are told at once to build their own, not left waiting
                put({"fail": True}, False)
    if i == 1:
        try:
            got = build_fn()
        except SystemExit as e:
            put({"exit": e.code if isinstance(e.code, str) else None})
            raise
        except BaseException:
            put({"fail": True})
            raise
        known_stamp(got)
        put({"ok": got, "seen": [dict(x) for x in seen]})
        SLATE["shared"] = os.path.exists(f)
        return got
    until = time.time() + SLATE_WAIT_S
    while time.time() < until:
        try:
            with open(f, "rb") as h:
                obj = pickle.load(h)
        except (OSError, EOFError, pickle.UnpicklingError, ValueError):
            time.sleep(0.5)
            continue
        if "ok" in obj:
            for x, y in zip(seen, obj.get("seen") or []):
                x.clear()
                x.update(y)
            print("slate read from part 1", file=sys.stderr, flush=True)
            SLATE["shared"] = True
            return obj["ok"]
        if obj.get("exit"):
            raise SystemExit(obj["exit"])
        break   # part 1 failed (or ended with no message): this part builds its own
    print("slate not read from part 1: built here", file=sys.stderr, flush=True)
    return build_fn()


def shard_args(ap):
    ap.add_argument("--shard", default=None, metavar="I/N", help="ask only this pass's share of the games: the I-th of N (server.js: the Kalshi group)")
    ap.add_argument("--shard-id", default=None, help="the token the N passes of one Fetch share")


# Each game on one key, pass after pass (Max, 12-12: "A rescan should use whatever key was used last time so we don't
# go through them", "see who ask what. And then lock that scan to that key so we can make a full pass later tonight").
# Before, every pass shared the games out afresh by the keys' speeds, so a game moved from key to key. Now the key a
# game went to is kept beside the boards ({book}_game_key.json: {game code: [account, when]}, 8 days), and a game
# with no note yet goes to the key that made the most of its combos (the combo cache says whose key made each).
# The owner's key is "". KALSHI_GAME_LOCK=0 shares every pass out by speed again.
GAME_LOCK = os.environ.get("KALSHI_GAME_LOCK", "1") != "0"
# KALSHI_UNLOCK_UNTIL (a time, ISO) with KALSHI_UNLOCK_SPORTS (nfl): a pass of those sports that starts before then
# shares its games out by the keys' speeds, as if no key held them; the split it makes is noted (game_keys_note), so
# the passes after keep each game on its new key (Max, 12-19: "For this run, split up the nfl slate to the other
# keys": the whole NFL weekend sat on Jimmy's and Johnny's keys, the only two with combos left on 12-17).
def unlocked(league):
    import datetime
    try:
        t = datetime.datetime.fromisoformat(os.environ.get("KALSHI_UNLOCK_UNTIL", "").replace("Z", "+00:00")).timestamp()
    except ValueError:
        return False
    sports = {x.strip() for x in os.environ.get("KALSHI_UNLOCK_SPORTS", "nfl").split(",") if x.strip()}
    return time.time() < t and sport_of(league) in sports


# KALSHI_RESHARE (sport:time, ISO): the games of that sport given to a key before that time are shared out in turn once
# more, on their next pass; each is then noted again and stays on its new key. Unlike the unlock above there is no window
# to miss or to run twice in. The one set here is Max's, 12-25 (he picked "Re-share them once" for the NBA games already
# listed: all five of Christmas's sat on two keys). It lasts the 8 days a note does.
KALSHI_RESHARE = os.environ.get("KALSHI_RESHARE", "nba:2026-12-25T18:22:36Z")


def reshare(keys, league):
    """keys (game_keys()) less the games KALSHI_RESHARE shares out again."""
    import datetime
    sport, _, at = KALSHI_RESHARE.partition(":")
    try:
        t = datetime.datetime.fromisoformat(at.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return keys
    if BOOK.book_of_ev != "kalshi" or sport != sport_of(league) or not 0 <= time.time() - t < 8 * 86400:
        return keys
    try:
        with open(_game_key_file()) as h:
            since = {g for g, v in json.load(h).items() if isinstance(v, list) and len(v) >= 2 and float(v[1]) >= t}
    except (OSError, ValueError, TypeError, AttributeError):
        since = set()
    return {g: v for g, v in keys.items() if g in since}


def _game_key_file():
    return os.path.join(os.path.dirname(_combo_file()), f"{BOOK.book_of_ev}_game_key.json")


def game_keys():
    """{game code (25DEC03LALBOS): the account its slips are asked on}: the note, else who made its combos."""
    if not GAME_LOCK:
        return {}
    import collections
    made = collections.defaultdict(collections.Counter)
    if BOOK.book_of_ev == "kalshi":
        for k, v in combos().items():
            code = str(k).split(":", 1)[0].split("-")
            if len(code) > 1 and isinstance(v, list):
                made[code[1]][v[2] if len(v) > 2 and isinstance(v[2], str) else ""] += 1
    out = {g: max(sorted(c), key=lambda x: c[x]) for g, c in made.items()}
    try:
        with open(_game_key_file()) as h:
            for g, v in json.load(h).items():
                if isinstance(v, list) and len(v) >= 2 and isinstance(v[0], str) and time.time() - float(v[1]) < 8 * 86400:
                    out[g] = v[0]
    except (OSError, ValueError, TypeError, AttributeError):
        pass
    return out


def last_turns(sport):
    """{account: the number of the last game of this sport it was given} (game_keys_note), for the rolling share."""
    out = {}
    try:
        with open(_game_key_file()) as h:
            for v in json.load(h).values():
                if isinstance(v, list) and len(v) == 4 and v[2] == sport and isinstance(v[3], int) and time.time() - float(v[1]) < 8 * 86400:
                    out[v[0]] = max(out.get(v[0], 0), v[3])
    except (OSError, ValueError, TypeError, AttributeError):
        pass
    return out


def game_keys_note(owners, sport="", turns=None):
    """Keep which account each game went to: {game: [account, when, sport, turn]} (sport and turn since 12-25; turn: the
    game's number in its sport's rolling share, 0 for one given before that). Every part of a pass writes the same answer."""
    if not GAME_LOCK or not owners:
        return
    f = _game_key_file()
    try:
        try:
            with open(f) as h:
                old = json.load(h)
            old = {g: v for g, v in old.items() if isinstance(v, list) and len(v) >= 2 and time.time() - float(v[1]) < 8 * 86400}
        except (OSError, ValueError, TypeError, AttributeError):
            old = {}
        now = time.time()
        for g, acct in owners.items():
            if isinstance(acct, str):
                same = g in old and old[g][0] == acct
                if not same or len(old[g]) < 4 or g in (turns or {}):
                    old[g] = [acct, old[g][1] if same and g not in (turns or {}) else now, sport, (turns or {}).get(g, 0)]
        tmp = f + f".{os.getpid()}"
        with open(tmp, "w") as h:
            json.dump(old, h)
        os.replace(tmp, f)
    except OSError:
        pass


def shard_take(a, cands, boards):
    """(cands, boards) cut to this pass's games under --shard i/n, or as given."""
    m = re.fullmatch(r"(\d+)/(\d+)", str(getattr(a, "shard", None) or ""))
    if not m or not re.fullmatch(r"[A-Za-z0-9_-]{4,40}", str(getattr(a, "shard_id", None) or "")):
        return cands, boards
    i, n = int(m.group(1)), int(m.group(2))
    if not (1 <= i <= n) or n < 2:
        return cands, boards
    SHARD.update(i=i, n=n)
    import collections
    import hashlib
    mine = collections.Counter(shard_game(c) for c in cands)
    d = os.path.dirname(_combo_file())
    path_of = lambda k: os.path.join(d, f"shard_{a.shard_id}_{k}.json")   # noqa: E731
    # which key holds each game, and whose turn is next: read before any part has written its split, and part 1's read is
    # the one every part splits by (a part reading the notes after another wrote them would split differently)
    lg = str(getattr(a, "league", "") or "")
    if unlocked(lg):
        print("split: unlocked (KALSHI_UNLOCK_UNTIL): every game shared out in turn", file=sys.stderr, flush=True)
    keys = {} if unlocked(lg) else reshare(game_keys(), lg)
    try:
        tmp = path_of(i) + f".{os.getpid()}"
        with open(tmp, "w") as h:
            # its games, how fast its key asks, whose key; room: the new combos it may make this pass (Kalshi's)
            json.dump({"games": mine, "speed": shard_speed(), "acct": ACCOUNT, "shared": SLATE["shared"],
                       "held": keys, "last": last_turns(sport_of(lg)),
                       "room": new_allowed(a) if BOOK.book_of_ev == "kalshi" else None}, h)
        os.replace(tmp, path_of(i))
    except OSError:
        pass
    lists, until = {}, time.time() + SHARD_WAIT_S
    while True:
        for k in range(1, n + 1):
            if k not in lists:
                try:
                    with open(path_of(k)) as h:
                        lists[k] = json.load(h)
                except (OSError, ValueError):
                    pass
        if len(lists) == n or time.time() > until:
            break
        time.sleep(0.5)
    if len(lists) == n:
        of = {k: (v.get("games") or {}) for k, v in lists.items()}
        games = {}
        for g in of.values():
            for k, v in g.items():
                games[k] = max(games.get(k, 0), int(v))
        # each part's speed: its own note, else the middle of the others' (every part 1 with none), held within 5x
        said = {k: float(v["speed"]) for k, v in lists.items() if isinstance(v.get("speed"), (int, float)) and v["speed"] > 0}
        mid = sorted(said.values())[len(said) // 2] if said else 1.0
        speed = [min(5 * mid, max(mid / 5, said.get(k, mid))) for k in range(1, n + 1)]
        # Each game, the biggest first, to a part that listed it (a game one part's slate read late is not given to a
        # part that has no slips for it, which would leave it unasked): the one that has waited longest for a game of this
        # sport (Max, 12-25: "Share by games. Just a rolling share by sport"), a tie to the one done soonest at its speed.
        # Before, the speeds and the slips decided alone. A game is listed days ahead with 4 to 12 slips: on 12-22 Ninja's,
        # Gordon's and Kshock's keys each had a 550-slip game that night, so all five Christmas games went to the two keys
        # left, and the lock kept them there when each had grown to about 500 slips.
        load, owner = [0] * n, {}
        # A game stays on the key that asked it before (game_keys), while that key has a part in this pass and
        # listed the game. Only the games no key holds yet are shared out.
        acct_of = {k: v.get("acct") for k, v in lists.items()}
        part_of = {v: k for k, v in acct_of.items() if isinstance(v, str)}
        # A key out of new combos for the week (room 0) still asks the combos already made (12-17): it takes no game of
        # its own, so a game's new combos are made on a key that can make them, and takes a share of the known slips
        # below. Every part must have read part 1's slate (SLATE), so all of them agree on which slips are known.
        # Before, such a key was left out of the pass, and the pass ran on the keys Kalshi charges most for an RFQ.
        # (A part that built its own slate: the keys out of combos sit this pass out, as before. Every key out: each
        # takes games as before, and asks the ones already made.)
        full = {k for k, v in lists.items() if v.get("room") == 0}
        if len(full) == n:
            full = set()
        spread = bool(full) and all(v.get("shared") for v in lists.values())
        held = (lists[1].get("held") or {}) if len(part_of) == n else {}
        last = (lists[1].get("last") or {}) if len(part_of) == n else {}
        turn = [last.get(acct_of.get(k), -1) for k in range(1, n + 1)]   # each part's last turn, -1: never one
        turns = {}
        for g, cnt in sorted(games.items(), key=lambda x: (-x[1], x[0])):
            k = part_of.get(held.get(g.split("|", 1)[-1]))
            if k and k not in full and g in of[k]:
                owner[g] = k
                load[k - 1] += cnt
                turn[k - 1] = max(turn[k - 1], 0)
        for g, cnt in sorted(games.items(), key=lambda x: (-x[1], x[0])):
            if g in owner:
                continue
            have = [k - 1 for k in range(1, n + 1) if g in of[k] and k not in full] or [k - 1 for k in range(1, n + 1) if k not in full]
            j = min(have, key=lambda x: (turn[x], (load[x] + cnt) / speed[x], load[x], x))
            turn[j] = max(0, *turn) + 1
            turns[g.split("|", 1)[-1]] = turn[j]
            owner[g] = j + 1
            load[j] += cnt
        if len(part_of) == n:
            game_keys_note({g.split("|", 1)[-1]: acct_of[k] for g, k in owner.items()}, sport_of(lg), turns)
        if spread:
            # The known slips, a player's at once (his slips stay seconds apart, on one key), the biggest first: each
            # stays on its game's key unless a key out of new combos would be done with it sooner at its own speed.
            # Only onto those keys: with every key able to make combos, the split is as before.
            groups = {}
            for c in cands:
                if c.get(KNOWN):
                    groups.setdefault((shard_game(c), str(c.get("id"))), []).append(c)
            moved = {}
            for (g, pid), cs in sorted(groups.items(), key=lambda x: (-len(x[1]), x[0])):
                k0 = owner.get(g)
                if not k0:
                    continue
                cnt = len(cs)
                j = min((k - 1 for k in sorted(full)), key=lambda x: ((load[x] + cnt) / speed[x], x))
                if (load[j] + cnt) / speed[j] < load[k0 - 1] / speed[k0 - 1]:   # (the group is already in load[k0 - 1])
                    load[k0 - 1] -= cnt
                    load[j] += cnt
                    for c in cs:
                        moved[id(c)] = j + 1
            if moved and i in full:
                print(f"split: {sum(1 for v in moved.values() if v == i)} known slips to this key"
                      + " (out of new combos this week)", file=sys.stderr, flush=True)
            if moved:
                keep = [c for c in cands if moved.get(id(c), owner.get(shard_game(c))) == i]
                ids = {id(c) for c in keep}
                return keep, [(b, [c for c in cs if id(c) in ids]) for b, cs in boards]
    else:
        owner = {g: int(hashlib.sha1(g.encode()).hexdigest(), 16) % n + 1 for g in mine}
    keep = [c for c in cands if owner.get(shard_game(c)) == i]
    ids = {id(c) for c in keep}
    return keep, [(b, [c for c in cs if id(c) in ids]) for b, cs in boards]
if not re.fullmatch(r"[a-z0-9]{6,24}", ACCOUNT):
    ACCOUNT = ""


def note_created(book, ticker):
    if not ticker:
        return
    f = os.path.join(os.path.dirname(_combo_file()), f"{book}_created.{ACCOUNT}.json" if ACCOUNT else f"{book}_created.json")
    try:
        with open(f) as h:
            seen = json.load(h)
        if not isinstance(seen, dict):
            seen = {}
    except (OSError, ValueError):
        seen = {}
    if ticker in seen:
        return
    now = time.time()
    seen = {k: v for k, v in seen.items() if isinstance(v, (int, float)) and now - v < 8 * 86400}
    seen[ticker] = now
    try:
        tmp = f + f".{os.getpid()}"
        with open(tmp, "w") as h:
            json.dump(seen, h)
        os.replace(tmp, f)
    except OSError:
        pass


def combos():
    global _COMBOS
    if _COMBOS is None:
        try:
            with open(_combo_file()) as f:
                _COMBOS = {k: v for k, v in json.load(f).items() if time.time() - v[1] < 4 * 86400}
        except (OSError, ValueError, TypeError, IndexError):
            _COMBOS = {}
    return _COMBOS


def combos_save():
    """Write the combos made, merged with what is on disk under a lock: the Kalshi group's passes run side by side
    (--shard), and each would otherwise write back only its own, losing the others'."""
    if _COMBOS is None:
        return
    try:
        import fcntl
        with open(_combo_file() + ".lock", "w") as lk:
            fcntl.flock(lk, fcntl.LOCK_EX)
            try:
                with open(_combo_file()) as f:
                    disk = json.load(f)
            except (OSError, ValueError):
                disk = {}
            for k, v in (disk.items() if isinstance(disk, dict) else ()):
                if k not in _COMBOS and isinstance(v, list) and len(v) >= 2 and isinstance(v[1], (int, float)) and time.time() - v[1] < 4 * 86400:
                    _COMBOS[k] = v
            tmp = _combo_file() + f".{os.getpid()}"
            with open(tmp, "w") as f:
                json.dump(_COMBOS, f)
            os.replace(tmp, _combo_file())
    except (OSError, ImportError):
        pass


def ask(c, a, fresh=False):
    """(Yes price a contract before the fee, None) for the slip, or (None, why). Also puts on c how many makers
    answered with a price (c["makers"]), from the last read of the answers, the one the price is from, and each
    maker's best price as what $1 pays after the fee, best first (c["quotes"])."""
    c.pop("makers", None)   # a row priced again carries the last pass's count: none until this ask has one
    c.pop("quotes", None)
    body = {"selected_markets": [{"market_ticker": L["id"], "event_ticker": L["event"], "side": "yes" if L.get("yes", True) else "no"} for L in c["legs"]]}
    ck = combo_key(c)   # (the same as "|".join of each market's ticker:side)
    ticker = why = None
    made = None if fresh else combos().get(ck)
    if made:
        CREATED["reused"] += 1
    t_ = time.time()
    for coll in () if made else COLLECTIONS:
        st, d = call("POST", f"/multivariate_event_collections/{coll}", body)
        if st in (200, 201) and d.get("market_ticker"):
            ticker = d["market_ticker"]
            break
        why = {"conflicting_leg_outcomes": "Kalshi says these legs can't both hit",
               "duplicated_legs": "Kalshi says one leg already decides the other",
               "invalid_market_combination": "Kalshi won't combine these legs"}.get(d.get("code"), f"combo not made: {st} {d.get('code') or ''} {d.get('message') or ''}".strip())
        if d.get("code") in ("conflicting_leg_outcomes", "duplicated_legs"):
            break
    if made:
        ticker = made[0]
    elif ticker:
        combos()[ck] = [ticker, time.time(), ACCOUNT] if ACCOUNT else [ticker, time.time()]   # (whose key made it: its week)
        CREATED["made"] += 1
        note_created("kalshi", ticker)
        CREATED["row"] = 0
    elif st == 429:
        CREATED["refused"] += 1
        CREATED["row"] += 1
    if not ticker:
        return None, why or "the combo could not be created"
    # The combo is a market of its own on Kalshi, and its ticker opens it there with the legs on it
    # (Max, 11-30: why does the link not build a Kalshi play). Kept on the row for the page's
    # link and the Discord message's; a row priced before this has none and links to the game's page.
    c["combo"] = ticker
    TIMES["combo"] += time.time() - t_
    t_ = time.time()
    asked = a.stake
    st, d = open_rfq(ticker, asked, older=60)
    if st not in (200, 201) and asked > ASK_LOW and re.search(r"balance|insufficient|fund", json.dumps(d), re.I):
        # The key's balance is under the size asked (a group member's key with little in it): asked at $100, as
        # before 12-11, so the slip is still priced. The row says which size its price is good for.
        asked = ASK_LOW
        st, d = open_rfq(ticker, asked, older=60)
    TIMES["rfq"] += time.time() - t_
    t_ = time.time()
    rfq = d.get("id") or (d.get("rfq") or {}).get("id")
    if st not in (200, 201) or not rfq:
        if made and st != 429:   # a remembered combo Kalshi no longer takes requests on: made anew, once
            combos().pop(ck, None)
            return ask(c, a, fresh=True)
        return None, f"request for quote refused: {st} {d.get('code') or d.get('message') or ''}".strip()
    best, who = None, {}
    try:
        for _ in range(a.polls):
            time.sleep(a.wait / a.polls)
            st, d = call("GET", "/communications/quotes", query={"rfq_id": rfq, "rfq_user_filter": "self", "limit": 100})
            if st == 200:
                best, who = None, {}   # the answers as they stand on this read: one withdrawn since the last is not shown
            for q in d.get("quotes") or []:
                try:
                    nb = float(q.get("no_bid_dollars") or 0)
                except (TypeError, ValueError):
                    continue
                if q.get("status", "open") == "open" and 0 < nb < 1:
                    best = max(best or 0, nb)   # the highest No bid is the cheapest Yes
                    # Makers per combo (Max, 12-4: "should we add" how many makers answer a slip). Each answer is
                    # one maker's quote: counted by its maker (creator_id), each maker at its best No bid.
                    m = q.get("creator_id") or q.get("id") or len(who)
                    who[m] = max(who.get(m, 0), nb)
    finally:
        TIMES["makers"] += time.time() - t_
        t_ = time.time()
        call("DELETE", f"/communications/rfqs/{rfq}")
        TIMES["withdraw"] += time.time() - t_
        TIMES["n"] += 1
    if not best:
        return None, "no maker answered"
    c["makers"] = len(who)
    c["ask_usd"] = asked   # the dollars the price was asked for: good for that much, not known past it
    # Each maker's price, best first (Max, 12-4: "I don't see order listed out"): what $1 pays at it after the fee.
    c["quotes"] = sorted((round(slip_x(1 - nb), 4) for nb in who.values()), reverse=True)
    return 1 - best, None


# No other book's parlay price is asked beside a row's own (Max, 12-17: "dont ask novig for parlay price. why are we
# doing that? might be way novig is going so slow", and "I dont care about NV or kalshi SGP price"): a Kalshi or
# Polymarket pass asked Novig's keyless quote for every +EV row, out of the one a second the whole server has, which
# the Novig scan itself runs on; a Polymarket pass also asked Kalshi for the same slip. The fair value never came from
# either. Rows drop any such price they carried (no_others).
def no_others(c):
    """Take another book's parlay price off a row: Novig's (novig_x / novig_ev) and Kalshi's on a Polymarket row."""
    for k in ("novig_x", "novig_ev", "kalshi_x", "kalshi_ev", "kalshi_qk", "kalshi_why"):
        c.pop(k, None)
    return c


def slip_x(p):
    """What $1 pays on a Yes bought at p a contract: 1 / (price + fee)."""
    return 1 / (p + FEE * p * (1 - p))


def stamp_read(cands, t):
    """Each leg of a pass's slips given the time its books were read (read_at, seconds): t, when the build that read
    them began, never later than the read. finish() stamps the row's "at" when the slip is quoted, minutes later on a
    long pass, and the server took the leg to be as new as that: the minute refresh's newer read of it was passed over
    and an alert went out on the old one (12-22). A leg that carries its own read time keeps it; one read off another
    line (from) has no book of its own and is not stamped."""
    for c in cands:
        for L in c["legs"]:
            if L.get("from") is None:
                # (a leg the pass could not read Novig for, at its last read: that read's time. scan.last_fair, 12-28)
                at = scan.HELD_FAIR.get((L.get("stat"), L.get("line"), round(L.get("p") or 0, 6))) if scan.HELD_FAIR else None
                at = at or novig.HELD.get(L.get("nv"))   # (a game line off Novig's list as last read: novig.held_lines)
                L.setdefault("read_at", round(at or t, 3))
                if at is None and ((L.get("stat"), L.get("line")) in scan.NO_NOVIG or (not L.get("nv") and LINE_TYPE.get(L.get("stat")) in novig.NO_LINES)):
                    L["nv_unread"] = 1   # (novig_hold, never_read: no bet on it until Novig has been read)
    return cands


# A game line's stat, as the builders name it, to Novig's market type: a leg of one of these with no Novig outcome on it may
# be there only because Novig was not read (stamp_read). A three-way winner (h1win, a quarter's) is no Novig line.
LINE_TYPE = {"ml": "MONEY", "win": "MONEY", "h1ml": "MONEY_1H", "cover": "SPREAD", "m15": "SPREAD", "p15": "SPREAD", "h1cover": "SPREAD_1H",
             "h1cov": "SPREAD_1H", "tot": "TOTAL", "over": "TOTAL", "h1tot": "TOTAL_1H", "h1over": "TOTAL_1H", "tt": "TEAM_TOTAL", "h1tt": "TEAM_TOTAL_1H"}


def never_read(c):
    """Why a slip with a game line scanned while Novig could not be read is not bet, or None. The leg carries no Novig
    outcome, so reading it again would still be the other exchanges alone: a new scan is what puts Novig back on it."""
    L = next((L for L in c.get("legs") or [] if L.get("nv_unread") and not L.get("nv") and is_line(L)), None)
    return f"Novig could not be read when this slip was scanned, so {L.get('text') or 'a leg'} is priced without it: scan again, then bet" if L else None


def finish(c, yes, unit, kelly):
    p, dec = sgp.prob(sgp.american(c["j"])), slip_x(yes)
    b = dec - 1
    qk = max(0.0, (p * b - (1 - p)) / b) * kelly * 100
    c.update(fair=sgp.american(c["j"]), fair_x=1 / p, quote=yes, raw_x=1 / yes, slip_x=dec, slip=sgp.american(1 / dec),
             ev=p * dec - 1, qk=qk, wager=qk * unit, at=time.time())
    return c


HELD_S = 20 * 60     # how long after it was priced a row's leg may keep its fair value when no book on it is tight any more


class NovigUnread(Exception):
    """Novig's book on a leg could not be read. Not the same as Novig read and listing no such leg: that leg is the
    exchanges' alone, as ever. One nobody catches refuses the bet."""


def novig_hold(c, L, e=None):
    """A ↻'s or a Bet's leg whose Novig book could not be read (NovigUnread): None where its last fair stands, being
    under HELD_S (20 minutes) old, else why the slip is refused (12-28, Max: "Fix all", on "I'd keep Novig's last price if it's
    under 20 minutes old and otherwise refuse the bet"). Until then such a leg was priced off the other exchange alone:
    28.9% off both books came back 39.4% off seven Kalshi contracts, and the Bet's own EV check ran on that.
    The fair is left as it is, not held inside the exchange's bid and ask: that would bring back the thin book's price.
    read_at is not renewed, so a leg pressed again and again still runs out."""
    L.setdefault("read_at", c.get("at") or 0)
    age = time.time() - (L.get("read_at") or 0)
    if L.get("nv_unread"):   # (its last fair never had Novig in it: there is nothing to hold)
        return f"Novig could not be read, now or when {L.get('text') or 'a leg'} was scanned: try again in a minute"
    if age <= HELD_S:
        return None
    ago = f"was read {age / 60:.0f} minutes ago" if L.get("read_at") else "has no read time"
    return f"Novig could not be read just now, and the fair value of {L.get('text') or 'a leg'} {ago}: try again in a minute"


def nv_once(memo, key, read):
    """read() once a run, kept in memo; a failure is kept too (each is up to a minute of retries) and raised as
    NovigUnread for every leg that needs it."""
    if key not in memo:
        try:
            memo[key] = read()
        except (SystemExit, Exception) as e:  # noqa: BLE001  whatever stopped it, Novig was not read
            print(f"Novig was not read for the refresh ({type(e).__name__}: {e})", file=sys.stderr)
            memo[key] = NovigUnread(str(e)[:200])
    if isinstance(memo[key], NovigUnread):
        raise memo[key]
    return memo[key]


def kalshi_now(ticker, m):
    """(bid, ask, size) of a Kalshi market as it is now: off the live feed (kalshi_live.py) while it is fresh; else
    off Kalshi's REST order book, each side walked to $1,000 as the feed's is (kalshi_api.rest_book, 12-19: it was the
    top price and the top size, so a ↻ with the feed down priced a leg off another book than the pass had); else off
    `m`, the market as REST read it: its top (size None where it isn't there), counted (kalshi_api.TOPS). bid and ask
    are Px. The refresh and the Bet read the book the feed has, a second old, where the REST read can be seconds older
    (Max, 12-5: "What if we just updated every FV every 1 minute?")."""
    got = scan.live_books.book("kalshi", ticker)
    if got:
        return got
    got = kalshi_api.rest_book(ticker, call)
    if got:
        return got
    return yes_book(dict(m, _why=m.get("_why") or "the feed and the order book not read"))


def novig_leg(c, i, L, m, a, memo):
    """A refreshed row's leg whose Kalshi book is no longer tight (Max, 11-29: Williams 5+ points,
    49 / 68 on Kalshi with Novig 51 / 55 on 5.5: use Novig's line for it, and show the slip if it is
    still good). The leg is priced by the pass's own rule (pick_leg) on its one milestone: Novig's
    book on the same line, or, for points, rebounds, assists and threes on the boards that shift a leg,
    Novig's nearest tight line above the milestone, as it is, held inside both books (shift_leg: the leg
    carries `from` and the row is marked *). A combined stat is read off a book or not at all, as on a
    pass. m: Kalshi's market for the leg. None, or why the leg has no fair value."""
    text, stat = L.get("text") or "a leg", L.get("stat")
    if a.league not in NBA_PLAYER_BOARDS and stat in novig.ALL_TYPES and a.league not in OUTSIDE:
        # An NFL or NHL prop: Novig's book on the same line, by the pass's own rule
        # (both_books: scan.two_books, which leaves a wide Kalshi book out). It used to be held 20 minutes and
        # then fail, though Novig's book had priced it on the pass (12-5: "Make it all tight under the hood").
        bid, offer, _ = kalshi_now(L.get("id"), m)
        p, width, src, no = both_books(c, i, L, m, bid, offer, a, memo)
        if src == "kalshi" and not (0 < bid < offer < 1 and depth.width(bid, offer) <= a.kalshi_spread + 1e-9):
            # both_books' Kalshi-alone answer: no tight book on any exchange (a tight Kalshi book off the feed is one)
            return f"{text} has no tight book on Kalshi right now, and Novig has none to price it from"
        p = p if L.get("yes", True) else no
        L.update(p=p, fair=sgp.american(p), width=width, src=src, read_at=time.time())
        L.pop("nv_unread", None)
        scan.put_books(L, src)   # the books both_books counted, for the page's logos
        L.pop("sharp", None)   # (a row saved before 12-9: the sportsbooks' note on the leg)
        return None
    if a.league not in NBA_PLAYER_BOARDS or stat not in LINE_STATS.values() and stat not in NEST_SERIES.values() and stat not in price.STOCKS and stat != "dd":
        return f"{text} has no tight book on Kalshi right now: press Fetch"
    names = c["player"].split(" + ")
    name = names[i] if c.get("kind") in ("mates", "feed", "split") and i < len(names) else names[0]
    if "by" not in memo:
        memo["by"] = {novig.norm(n): p for n, p in sgp.load()[1].items()}
    rows = novig_game(novig.ladder(nv_once(memo, stat, lambda: novig.fetch("NBA", (stat,))), name)[1], c)   # his game on Novig must be this row's
    bid, ask, size = kalshi_now(L["id"], m)
    k = {"line": L["line"], "ticker": L["id"], "event": L["event"], "size": size, "who": (name, stat, L["line"]),
         "bid": bid, "ask": ask, "book": "kalshi", "sport": "nba", "starts": c.get("starts")}
    who = memo["by"].get(novig.norm(name)) if stat in SERIES.values() and a.league != "nbaline" else None
    n = pick_leg(stat, [k], rows.get(stat, []), a, who)
    if not n:
        return f"{text} has no tight book on Kalshi right now, and Novig has none to price it from"
    if n.get("from") is not None and not L.get("yes", True):
        # its Under off another line's fair (shift_leg) is a guess on the wrong side (builds.nba_under_leg, 12-16)
        return f"{text} has no tight book on Kalshi right now, and its Under can't be read off another Novig line"
    p = n["p"] if L.get("yes", True) else no_p(n)
    L.update(p=p, fair=sgp.american(p), width=n["width"], src=n["src"], read_at=time.time())
    L.pop("from", None)
    L.pop("own", None)
    L.pop("sharp", None)
    if n.get("from") is not None:
        L["from"] = n["from"]
        if n.get("own"):
            L["own"] = n["own"]   # its price is its own wide book's, not the moved one (builds.shift_leg)
        c["model"] = True
    return None


NOVIG_LEAGUE = {"nba": "NBA", "nfl": "NFL"}   # book_util.prop_league(stat) -> Novig's league


def line_books(L, bid, offer, a, memo, yes=True, name="kalshi", size=None, names=None):
    """A game-line leg (a spread, total, team total or moneyline) read again as a pass reads it, by the one rule for a
    game line (book_util.line_fair; nfl_games' line_price): Novig's book on the leg's own outcome (L["nv"], two_way)
    and this exchange's (`name`'s: bid, offer are its Yes market's; a No leg is the No's own fair value), each tight
    one weighed by its size over its width. (chance, width, src) or None where neither book is tight.
    Kalshi's and Polymarket's refresh and Bet used to read the exchange's book alone, and hold or fail where it was
    wide, though the pass had priced the leg off Novig (12-5, Max: "Make it all tight under the hood").
    names, a list, is given the books counted (line_fair's), for the leg's fvb: src "both" names none, and a page
    showed no logo by the fair value of a leg the live refresh doesn't price (12-10, CLE @ MIA Under 112.5 1H).
    Novig not read: NovigUnread (12-28; it was the exchange's book alone)."""
    lg = "NFL" if str(a.league).startswith("nfl") else "NBA" if str(a.league).startswith("nba") else "NHL" if str(a.league).startswith("nhl") else None
    nv = None
    if lg and L.get("nv"):
        def cat():
            # Novig's catalog (the top of its book), once a run, only for a leg its live feed does not hold
            return nv_once(memo, ("outcomes", lg), lambda: scan.open_outcomes(lg))
        # off Novig's feed where it holds the outcome, with its levels: walked to $1,000 as the pass and the one-minute
        # refresh price it (scan.outcomes_now, 12-19: this was always the catalog's top)
        hit = scan.outcomes_now(lg, [L["nv"]], cat).get(L["nv"])
        t = scan.two_way(hit[0]) if hit else None
        nv = scan.nv_side(t, hit[1]) if t else None
    cv = (t.get("curve") or (None, None))[hit[1]] if lg and L.get("nv") and t else None   # an NBA alt rung's main line (12-15)
    # and the other exchange's, where the pass priced the leg with it off its feed (L["ex"]: builds.ex_side)
    f = line_fair([nv, cv, (name,) + ((bid, offer) if yes else line_no(bid, offer)) + (size,)] + scan.ex_books(L), a.max_spread, a.kalshi_spread, names)
    return (f[0], f[2], f[3]) if f else None


COLLEGE = ("cbb", "cfb")


def college_again(c, a, read=None, memo=None):
    """A college slip's legs read again off Novig's book, as the Novig CBB / CFB board's refresh reads them (12-5,
    Max: "And cbb. And cfb. Stop saying just one sport"). Each spread, total or moneyline leg is Novig's book on
    its own outcome (L["nv"]), each side its own worst case (scan.two_way), where the book is inside --max-spread,
    the pass's rule; a leg Novig has no tight book on now, or one priced off Pinnacle, keeps its fair value. The
    joint is moved at the r that gave it. fv_at is renewed when every leg was read (place's HELD_S check). For
    Kalshi's and Polymarket's college boards; they used to keep the pass's fair values to the Bet.
    None, or why it can't be done."""
    memo = {} if memo is None else memo
    def cat():
        # Novig's catalog (the top of its book), once a run, only for a leg its live feed does not hold
        if ("where", a.league) not in memo:
            try:
                memo[("where", a.league)] = scan.open_outcomes(a.league)
            except (SystemExit, Exception) as e:  # noqa: BLE001  Novig not read: its legs keep their last fair (novig_hold), the exchanges' own are read (12-14)
                print(f"Novig's {a.league} lines were not read ({type(e).__name__}: {e})", file=sys.stderr)
                memo[("where", a.league)] = None
        return memo[("where", a.league)] or {}
    # The Novig outcomes this row's legs are read off, each off Novig's live feed where it holds it (with its levels:
    # walked to $1,000, as the pass and the one-minute refresh price it), the catalog only for the rest
    # (scan.outcomes_now; until 12-19 a college ↻ and Bet always read the catalog's top).
    ids = []
    for L in c["legs"]:
        cv, rc = L.get("curve"), L.get("race")
        for oid in ((cv or {}).get("nv"), (rc or {}).get("ml") if not str((rc or {}).get("ml") or "").startswith("x:") else None,
                    None if cv or rc else L.get("nv")):
            if oid and oid not in ids:
                ids.append(oid)
    where = scan.outcomes_now(a.league, ids, cat)
    nv_down = ("where", a.league) in memo and memo[("where", a.league)] is None   # the catalog asked and not read
    old, n = [L["p"] for L in c["legs"]], 0

    size_on = [None]   # books_on's last line: the size behind it

    def books_on(t, k, ex):
        """(chance, width) of side k off Novig's book and the exchanges' (ex, off their feeds), by the one rule, as
        two_way prices it on the pass; Novig's alone (its own width) with no exchange book."""
        xb, nm = scan.ex_books({"ex": ex}) if ex else [], []
        f = scan.line_fair([scan.nv_side(t, k)] + xb + [(t.get("sb") or (None, None))[k]], max(a.max_spread, scan.NV_LINE["max"]), scan.KALSHI["spread"], nm) if xb else None
        # what is on the thinner side of the books that priced it, as two_way's "sz" on the pass: a rung moved off the
        # line is weighed by it (scan.curve_blend's size, 12-19)
        size_on[0] = scan.books_size([scan.nv_side(t, k)] + xb, nm) if f else t.get("qty")
        return (f[0], f[2]) if f else (t["p"][k], t["spread"])   # the books' width on every board (12-14), as the pass
    def own_now(ex):
        """(chance, width) of a line off the exchanges' own books it was read off on the pass (scan.college_own_legs),
        now; None where none is tight, or none has size."""
        xb = scan.ex_books({"ex": ex}) if ex else []
        if not any(x[3] is not None and x[3] >= scan.book_util.THIN for x in xb):
            return None
        f = scan.line_fair(xb, 1.0, scan.KALSHI["spread"])
        return (f[0], f[2]) if f else None
    for i, L in enumerate(c["legs"]):
        cv = L.get("curve")
        if L.get("xonly") or (cv and not cv.get("nv") and cv.get("by")):
            # a line with no Novig book, off Kalshi's and Polymarket's own (12-14), or a rung moved from one along the
            # curve: those books again. None tight now: the fair value stands.
            got = own_now(cv.get("ex") if cv else L.get("ex"))
            if not got:
                continue
            pk, w = got
            if cv:
                pk = scan.curve_p(pk, L["stat"], L["side"], cv["line"], L["line"], cv["sd"])
            L.update(p=pk, fair=sgp.american(pk), width=w, read_at=time.time())
            n += 1
            if read is not None:
                read.append(i)
            continue
        if cv and cv.get("nv"):
            # a Kalshi rung Novig doesn't price (scan.curve_legs): Novig's line it was moved from, read again (with the
            # exchanges' books the pass read on it), moved along the same curve, and weighed with Kalshi's own book on
            # the rung now (scan.curve_blend)
            if nv_down and cv["nv"] not in where:
                why = novig_hold(c, L)
                if why:
                    return why
                continue   # Novig not read: the fair value stands
            if cv["nv"] not in where:
                return "a leg is no longer open on Novig (the game has started or the line closed)"
            m, k = where[cv["nv"]]
            t = scan.two_way(m)
            pa, wa = books_on(t, k, cv.get("ex")) if t else (None, None)
            got = scan.live_books.book("kalshi", L["id"]) if L.get("id") else None
            own = [("kalshi",) + ((got[0], got[1]) if L.get("yes", True) else scan.line_no(got[0], got[1])) + (got[2],)] if got else []
            if pa is None or wa > max(a.max_spread, L.get("width") or 0) + 1e-9:
                if not own:
                    continue   # no tight book on that line now: the fair value stands
                pk, w, _ = scan.curve_blend(L["p"], 1.0, own)   # Kalshi's book alone (the old value at no weight)
                if w > scan.KALSHI["spread"] + 1e-9:
                    continue
            else:
                pk, w, _ = scan.curve_blend(scan.curve_p(pa, L["stat"], L["side"], cv["line"], L["line"], cv["sd"]), wa, own, size_on[0])
            L.update(p=pk, fair=sgp.american(pk), width=w, read_at=time.time())
            n += 1
            if read is not None:
                read.append(i)
            continue
        rc = L.get("race")
        if rc:
            # Polymarket's race to X points (scan.race_legs): the race model again at the favourite's moneyline read
            # now (Novig's book with the exchanges' the pass read on it), at the pass's total. Where the moneyline has
            # no tight book now, or the game had none, the fair value stands.
            if not rc.get("ml") or str(rc["ml"]).startswith("x:"):
                continue   # (x: the moneyline was an exchange's own line, no Novig outcome: the fair value stands)
            if nv_down and rc["ml"] not in where:
                why = novig_hold(c, L)
                if why:
                    return why
                continue   # Novig not read: the fair value stands
            if rc["ml"] not in where:
                return "a leg is no longer open on Novig (the game has started or the line closed)"
            m, k = where[rc["ml"]]
            t = scan.two_way(m)
            if not t:
                continue
            pw, w = books_on(t, k, rc.get("ml_ex"))
            cell = scan.race.at(pw, rc.get("total")) if w <= a.max_spread + 1e-9 else None
            pk = scan.race.p(cell, rc["x"], rc["fav"]) if cell else None
            if pk is None or not 0 < pk < 1:
                continue
            L.update(p=pk, fair=sgp.american(pk), read_at=time.time())
            L["race"] = dict(rc, win=pw)
            n += 1
            if read is not None:
                read.append(i)
            continue
        if L.get("src") == "pinnacle" or L.get("sharp") is True or not L.get("nv"):
            continue
        if nv_down and L["nv"] not in where:
            # Novig not read: the last fair stands for 20 minutes (12-28; from 12-14 the leg was priced off the
            # exchanges' books alone, as if Novig had none)
            why = novig_hold(c, L)
            if why:
                return why
            continue
        elif L["nv"] not in where:
            return "a leg is no longer open on Novig (the game has started or the line closed)"
        else:
            m, k = where[L["nv"]]
            t = scan.two_way(m)
        if not t:
            # One side of Novig's book empty: the exchanges' books the pass read on the leg, alone
            # (12-14; the leg kept its old fair value, and the Bet was refused once that was 20 minutes old)
            got = own_now(L.get("ex")) if not L.get("tie_loses") else None
            if got and got[1] <= max(a.max_spread, L.get("width") or 0) + 1e-9:
                L.update(p=got[0], fair=sgp.american(got[0]), width=got[1], read_at=time.time())
                n += 1
                if read is not None:
                    read.append(i)
            continue
        pk, w = books_on(t, k, L.get("ex"))   # a CBB main line: Kalshi's and Polymarket's books again too (scan.college_feed)
        if L.get("tie_loses"):
            # a three-way first-half winner (scan.cfb_candidates): Novig's two-way less a tied half, with the book's own
            # three-way book on it now
            got = scan.live_books.book(c.get("book") or "kalshi", L["id"]) if L.get("id") else None
            own = [(c.get("book") or "kalshi",) + tuple(got[:3])] if got else []
            pk, w, _ = scan.curve_blend(pk * (1 - L.get("tie", scan.TIE_1H.get(a.league, 0.0))), w, own, size_on[0])
        if w > max(a.max_spread, L.get("width") or 0) + 1e-9:
            continue   # no tight book now: its fair value stands (Novig's own refresh keeps it too)
        L.update(p=pk, fair=sgp.american(pk), width=w, src="novig", read_at=time.time())
        n += 1
        if read is not None:
            read.append(i)
    if n == len(c["legs"]):
        c["fv_at"] = time.time()
    new = [L["p"] for L in c["legs"]]
    if new != old:
        if len(new) == 2 and all(0 < p < 1 for p in old + new) and 0 < c["j"] < 1:
            lo, hi = -0.99, 0.99   # the r that gave this row's joint
            for _ in range(30):
                mid = (lo + hi) / 2
                lo, hi = (mid, hi) if sgp.joint(mid, *old) < c["j"] else (lo, mid)
            c["j"] = sgp.joint((lo + hi) / 2, *new)
        elif len(new) == 3 and c.get("rs") and all(0 < p < 1 for p in new):
            # a college triple (scan.CFB_TRIPLE_SHAPES, 12-15): its three pair r's and its fix, as scan.refair
            c["j"] = min(scan.tri_safe(new, c["rs"]) * c.get("tri_fix", 1.0), min(new))
        else:
            c["j"] = min(c["j"] * math.prod(new) / math.prod(old), min(new))
        c["legs_x"] = 1 / math.prod(new)
    return None


def both_books(c, i, L, m, bid, offer, a, memo):
    """A refreshed leg with a tight Kalshi book, priced as a pass prices it: (chance of the Over, width,
    src, the chance of the other side). Max, 12-3: Rattler 2+ passing TDs + Olave's touchdown read +9.7% on the
    pass and -0.5% on its refresh with Kalshi's price unchanged. The pass had priced each leg off the
    tighter of Novig's book and Kalshi's (pick_leg), the refresh and the Bet button off Kalshi's alone,
    (returned fifth: the chance of the leg's other side, for a No leg)
    so one slip had two fair values. Now both go through scan.two_books: Novig's book on the same line
    (read once a stat, kept in memo) and Kalshi's as it is now. A leg Novig has no market type for (a game line) is Kalshi's book, as it was.
    Novig not read: NovigUnread, and the caller holds the leg (novig_hold). Novig read, with no such line: Kalshi's book, as it was."""
    scan.LAST["names"] = None   # (a return before two_books: no books of an earlier leg on this one)
    try:
        # Kalshi's book off its live feed while it is fresh, else its REST order book walked, else its listed top
        # (kalshi_now: the read the caller's bid and offer came from is kept a few seconds, so this is the same book).
        # Until 12-19 the size here was the top's whatever the bid and offer were.
        bid, offer, size = kalshi_now(L["id"], m) if L.get("id") else (bid, offer, msize(m))
    except (KeyError, TypeError, ValueError):   # m has no bid or ask: the caller's, with the size it has
        size = msize(m)
    alone = sgp.devig_worst(offer, 1 - bid)
    alone = (alone[0], depth.width(bid, offer), "kalshi", alone[1])   # each side its own worst case (pick_leg)
    stat = L.get("stat")
    lg = "NHL" if a.league == "nhl" else NOVIG_LEAGUE.get(book_util.prop_league(stat) or ("nba" if stat in price.STOCKS or stat == "dd" else ""))
    if not lg or stat not in novig.ALL_TYPES or L.get("line") is None or a.league in OUTSIDE:
        return alone
    name = (m.get("yes_sub_title") or "").rsplit(":", 1)[0].strip()   # the leg's own player, as kalshi_props reads him
    if not name:
        return alone
    ms = nv_once(memo, (lg, stat), lambda: novig.fetch(lg, (stat,)))
    lad = scan.nhl_ladder if lg == "NHL" else novig.ladder   # an NHL name through NHL_ALIAS, as on the pass
    try:
        rows = novig_game(lad(ms, name)[1], c)   # his game on Novig must be this row's
    except (SystemExit, Exception) as e:  # noqa: BLE001  a market not in its shape: not "no such line"
        raise NovigUnread(f"{type(e).__name__}: {e}") from e
    nv = next((r for r in rows.get(stat, []) if r["line"] == L["line"]), None)
    # Novig's book, Kalshi's, Polymarket's off its live feed where it is up (scan.two_books)
    b = scan.two_books(nv, bid, offer, a.max_spread, a.kalshi_spread, size, who=(name, stat, L["line"]),
                       kname="kalshi", sport=lg.lower(), starts=c.get("starts"))
    if not b:
        return alone
    # (chance, width, src, the other side's chance: its own worst-case fair value, as pick_leg's L["no"])
    return b[0], b[2], b[3], min(b[1], 1 - b[0])


def reprice(c, a, read=None, memo=None):
    """Read a row's NBA, NFL or NHL legs again as a pass prices them (a prop: both_books; a game
    line: line_books) and rebuild its fair value at the same r (see requote). An NBA prop with no tight Kalshi
    book is priced off Novig (novig_leg). None, or why it can't be done.
    `read`, a list, is given the place of each leg read off a book again
    (the others kept their fair value, held inside Kalshi's bid and ask);
    `memo`, a dict, keeps what novig_leg reads of Novig from one row to the next."""
    if a.league in COLLEGE:
        return college_again(c, a, read, memo)
    why = never_read(c)
    if why:
        return why
    if NFL_Q1_SHAPE(c):   # NFL quarters and halves: both exchanges' books again, combined
        return q1_again(c, a)
    if a.league == "soccer":   # the Pinnacle legs read off Pinnacle again (scan.soccer_repin, 12-12: they were kept)
        return scan.soccer_repin(c)
    if a.league in OUTSIDE:
        return None
    _, d = call("GET", "/markets", query={"tickers": ",".join(L["id"] for L in c["legs"]), "limit": 10}, signed=False)
    book = {m["ticker"]: m for m in d.get("markets") or []}
    if any(L["id"] not in book or book[L["id"]].get("status") != "active" for L in c["legs"]):
        return "a leg is no longer open on Kalshi"
    old, memo = [L["p"] for L in c["legs"]], {} if memo is None else memo
    for i, L in enumerate(c["legs"]):
        try:   # off the live feed while it is fresh (kalshi_now), else as REST read it
            bid, offer, size = kalshi_now(L["id"], book[L["id"]])
        except (KeyError, TypeError, ValueError):
            return "Kalshi's book on a leg could not be read"
        if L.get("from") is not None and not L.get("yes", True):
            # A No leg on a fair moved off a higher Novig line: that line's chance is the Over's ceiling, not the
            # Under's price (builds.nba_under_leg, 12-16). A row saved before then is not priced again on it.
            return f"{L.get('text') or 'a leg'} has no book of its own, and its Under can't be read off another line"
        if L.get("from") is not None and 0 < bid < offer < 1:
            # A leg read off a higher Novig line (shift_leg) has no tight book of its own: its
            # fair value stands, held inside Kalshi's bid and ask as they are now.
            # The book is the Yes side's: a No leg (an Under, Assists vs points) is held inside 1 − offer and
            # 1 − bid. Held inside the Yes side's, a No at 0.38 under a 0.55 / 0.70 book became 0.55 and the slip
            # read half again as likely as it was (found 12-9).
            yes = L.get("yes", True)
            was = L["p"] if yes else 1 - L["p"]
            p = min(max(was, bid), offer)
            if p != was:
                L["own"] = ["kalshi"]   # Kalshi's own bid or ask on the line set it (builds.shift_leg's "own": the page's words)
            p = p if yes else 1 - p
            L.update(p=p, fair=sgp.american(p))
            continue
        if is_line(L):
            fvb = []
            try:
                got = line_books(L, bid, offer, a, memo, L.get("yes", True), size=size, names=fvb)
            except NovigUnread:
                why = novig_hold(c, L)
                if why:
                    return why
                continue
            if got:   # the pass's rule for a game line: Novig's book and Kalshi's, by the one rule (line_books)
                if read is not None:
                    read.append(i)
                L.update(p=got[0], fair=sgp.american(got[0]), width=got[1], src=got[2], read_at=time.time(), fvb=fvb)
                L.pop("sharp", None)
                continue
        if not (0 < bid < offer < 1 and depth.width(bid, offer) <= a.kalshi_spread + 1e-9):
            # No Kalshi book to price the leg from now. An NBA prop is priced as a pass would price it (novig_leg:
            # Novig's book on the line, or its main line shifted); with neither, an old fair value under a new
            # price is worse than no row.
            try:
                why = novig_leg(c, i, L, book[L["id"]], a, memo)
            except NovigUnread:
                why = novig_hold(c, L)
                if why:
                    return why
                continue   # (its last fair as it was, not held inside a wide or thin Kalshi book)
            # HELD_S runs from when this leg was last read off a book (read_at), not from the row's "at": finish()
            # renews that on every refresh, and a leg refreshed every few minutes was held with no end. A pass's leg
            # carries when the pass read it (stamp_read, 12-22). A leg with no read_at (a row from before then) is
            # given the row's "at" as it is now, and keeps it.
            L.setdefault("read_at", c.get("at") or 0)
            if why and 0 < bid < offer < 1 and time.time() - (L.get("read_at") or 0) <= HELD_S:
                # Neither book is tight on the leg now, and the row was priced minutes ago off one that was (Max,
                # 12-1: Shannon 15+ points · 4+ rebounds at 3.21x with FanDuel at +165, "this play is good", and the
                # Bet button answered that 4+ rebounds had no tight book). The fair value the row was shown at
                # stands, held inside Kalshi's bid and ask as they are now, and the row is marked rough (~).
                p = min(max(L["p"] if L.get("yes", True) else 1 - L["p"], bid), offer)
                p = p if L.get("yes", True) else 1 - p
                L.update(p=p, fair=sgp.american(p), width=offer - bid, src="held")
                c["rough"] = True
                why = None
            if why:
                return why
            if read is not None:
                read.append(i)
            continue
        try:
            p, width, src, no = both_books(c, i, L, book[L["id"]], bid, offer, a, memo)
        except NovigUnread:
            why = novig_hold(c, L)
            if why:
                return why
            continue
        if read is not None:
            read.append(i)
        p = p if L.get("yes", True) else no   # a No leg: the other side of the same book
        L.update(p=p, fair=sgp.american(p), width=width, src=src, read_at=time.time())
        L.pop("nv_unread", None)
        scan.put_books(L, src)   # the books both_books counted, for the page's logos
        L.pop("sharp", None)
    new = [L["p"] for L in c["legs"]]
    # A double-double row, and a plain row with a 10+ leg held to his double-double, are always rebuilt:
    # the double-double's market and the 10+ lines are read again too.
    plain_held = bool(c.get("dd_ref")) and not c.get("kind") and c.get("r") is not None and (len(new) == 2 or c.get("rs"))
    if new != old or c.get("kind") == "dd" or plain_held:
        if c.get("kind") == "dd":   # a double-double slip: by the pass's own rules again
            dd_again(c, a)
            new = [L["p"] for L in c["legs"]]   # the double-double's leg may now be priced under its market
        elif plain_held:
            held_again(c, a)
        elif c.get("forced"):   # a threes leg that wins the points leg: priced without it, as on the pass (every book's rule)
            c["j"] = forced_again(c, old, new)
            if len(new) == 2:
                c["devig_r"] = sgp.devig_r(c["j"], *new)
        elif len(new) == 3 and c.get("rs"):   # a three-leg board: the same three pair r's and the same cut (NBA's where the row carries none)
            c["j"] = scan.tri_safe(new, c["rs"]) * c.get("tri_fix", TRI_FIX)
        elif len(new) == 3:
            return "this slip can't be priced again one at a time: press Fetch"
        elif len(new) == 4:   # a Usage swap (12-15): the joint moved with its legs, as scan.refair and legFair.js move four legs
            c["j"] = min(c["j"] * math.prod(new) / math.prod(old), min(new))
        else:
            lo, hi = -0.99, 0.99   # the r that gave this row's joint
            for _ in range(30):
                mid = (lo + hi) / 2
                lo, hi = (mid, hi) if sgp.joint(mid, *old) < c["j"] else (lo, mid)
            c["j"] = sgp.joint((lo + hi) / 2, *new)
            c["devig_r"] = sgp.devig_r(c["j"], *new)
        c["legs_x"] = 1 / math.prod(new)
        c["rough"] = any(L["width"] > a.max_spread + 1e-9 for L in c["legs"])
    return None


def started(c, league=None):
    """Has the row's game started? "starts" is epoch ms on every board; a row with none is not held back.
    A Kalshi row's start is worked out (a market's occurrence_datetime less TIP_S, "about"), so it can be a
    few minutes early: ten minutes are allowed past it before a bet or a refresh is refused."""
    try:
        # (a soccer row's start is Kalshi's own guess, allowed to sit up to SOCCER_KICK_S from the real kickoff: that much is allowed it here too)
        grace = SOCCER_KICK_S if league == "soccer" else STARTED_GRACE_S
        return bool(c.get("starts")) and float(c["starts"]) + grace * 1000 <= time.time() * 1000
    except (TypeError, ValueError):
        return False


def refused_row(c, why, a):
    """A Bet press that bought nothing: {"error": why}, and with it the row as the press found it when its legs
    were read again (Max, 12-3: the row kept showing +9.7% and BET $115 under "not bet: ... -0.5%"). The price
    is the maker's answer the press turned down, else the row's own; the server puts the row on the board."""
    seen, fresh = c.pop("_seen", None), c.pop("_repriced", False)
    q = seen if seen is not None else c.get("quote")
    if not fresh or not (0 < (q or 0) < 1) or not (0 < (c.get("j") or 0) < 1):
        return {"error": why}
    return {"error": why, "row": finish(c, q, a.unit, a.kelly)}


def place(c, a, stake, min_x, min_ev, want_x=None):
    """Buy the slip on Kalshi: the page's Bet button (--bet). The only code
    here that trades. The legs are re-priced, a request for quote is sent for
    `stake` dollars (fees included), and the best answer is accepted only if
    the slip still pays at least `min_x` and is at least `min_ev` above the
    re-priced fair value. Returns ({"bet": {...}}, None) or (None, why).

    Buying the combo's Yes means taking a maker's bid for No, so the side
    accepted is "no". That reading of Kalshi's docs is checked after every
    bet against the account's position in the combo: a positive position is
    Yes. Anything else comes back as bet["side"] != "yes" and the server
    stops the button."""
    if started(c, a.league):
        return None, "not bet: the game has started"
    if a.league in COLLEGE:
        # A college row's legs are read again off Novig first (college_again renews fv_at when every one was);
        # the HELD_S check below then stops only a row with a leg that could not be (a Pinnacle leg, a wide book).
        why = reprice(c, a)
        if why:
            return None, why
    if a.league in OUTSIDE:
        # A college or soccer row's fair values are another book's as read on the pass (fv_at), and reprice
        # leaves them as they are: one read more than HELD_S ago is not bet on. A row from before rows
        # carried fv_at is let through (its "at" is renewed by every refresh, so it says nothing of this).
        try:
            age = time.time() - float(c["fv_at"]) if c.get("fv_at") else None
        except (TypeError, ValueError):
            age = None
        if age is not None and age > HELD_S:
            return None, (f"not bet: this slip's fair values were read {age / 60:.0f} minutes ago and are not read again "
                          "by the Bet button: press Fetch for today's, then bet")
    why = (None if a.league in COLLEGE else reprice(c, a)) or (kalshi_check(c) if a.league in OUTSIDE else None)
    if why:
        return None, why
    c["_repriced"] = True   # the legs are today's: a refusal from here sends the row back (--bet), so the page shows why
    body = {"selected_markets": [{"market_ticker": L["id"], "event_ticker": L["event"], "side": "yes" if L.get("yes", True) else "no"} for L in c["legs"]]}
    ticker = None
    for coll in COLLECTIONS:
        st, d = call("POST", f"/multivariate_event_collections/{coll}", body)
        if st in (200, 201) and d.get("market_ticker"):
            ticker = d["market_ticker"]
            break
    if not ticker:
        return None, f"the combo could not be created: {d.get('code') or d.get('message') or st}"
    note_created("kalshi", ticker)
    # Makers answer for the size asked, and the board's price was asked at --stake ($100): a larger
    # stake is often quoted lower and nothing was bought (Max, 11-27: Burrow, $134 at 3.21x, "now pays
    # 2.81x"). When the full stake's answer misses the price, the board's own size is asked once more,
    # under the same two limits; the bet returned says what was staked, and the page's button asks for the rest.
    yes = x = why = None
    first_stake = stake
    pos0, cost0 = position(ticker)
    if pos0 is UNREAD:
        # Nothing has been asked of anyone yet. Without this number a refused bet on a slip already held would
        # read as bought (the old position taken for the new one).
        return None, "not bet: your Kalshi position in this combo could not be read just now, and a bet is told from what is already held by it. Nothing was sent: press Bet again."
    pos0, cost0 = pos0 or 0.0, cost0 or 0.0
    pos = cost = None
    unread = False   # the last read of the position failed: neither "bought" nor "nothing bought" can be said from it

    def grew():
        """Has the position in the combo changed from what was held before the request (pos0)?"""
        nonlocal pos, cost, unread
        got, spent = position(ticker)
        unread = got is UNREAD
        if unread:
            return False
        pos, cost = got, spent
        return pos is not None and abs(pos - pos0) > 1e-6

    def withdraw():
        try:
            call("DELETE", f"/communications/rfqs/{rfq}")
        except Refused:
            pass

    unsure = ("The bet may or may not have gone in: no position shows yet. Look at your Kalshi positions before pressing Bet again.")

    for stake in [stake] + ([a.stake] if stake > a.stake + 0.5 else []):
        st, d = open_rfq(ticker, stake)
        rfq = d.get("id") or (d.get("rfq") or {}).get("id")
        if st not in (200, 201) or not rfq:
            return None, why or f"request for quote refused: {st} {d.get('code') or d.get('message') or ''}".strip()
        best, accepted = None, False
        try:
            # Read the answers every BET_POLL_S, not twice in --wait, and take the first one that clears the
            # price and the EV asked for (Max, 12-8: "speed everything up"): a press used to wait the whole 3 s
            # even when a maker had answered in half a second. No answer that clears: as before, to --wait.
            until = time.time() + a.wait
            while True:
                time.sleep(max(0.0, min(BET_POLL_S, until - time.time())))
                st, d = call("GET", "/communications/quotes", query={"rfq_id": rfq, "rfq_user_filter": "self", "limit": 100})
                if st == 200:
                    best = None   # the answers as they stand on this read: one withdrawn since the last is not accepted
                for q in d.get("quotes") or []:
                    try:
                        nb = float(q.get("no_bid_dollars") or 0)
                    except (TypeError, ValueError):
                        continue
                    if q.get("status", "open") == "open" and 0 < nb < 1 and q.get("id") and (not best or nb > best[0]):
                        best = (nb, q["id"])
                if time.time() >= until - 1e-3:
                    break
                if best:
                    # Taken at once only at `want_x` (the page's price less 1%); one between it and `min_x` (the
                    # server's BET_SLIP_PCT, 12-18) waits out --wait, so a better maker answering late is not lost.
                    x_ = slip_x(1 - best[0])
                    if x_ >= max(min_x, want_x or min_x) - 1e-9 and sgp.prob(sgp.american(c["j"])) * x_ - 1 >= min_ev - 1e-9:
                        break
            if not best:
                why = why or "no maker answered"
                continue
            yes = 1 - best[0]
            x, p = slip_x(yes), sgp.prob(sgp.american(c["j"]))
            if x < min_x - 1e-9:
                why = why or f"not bet: Kalshi now pays {x:.2f}x for ${stake:g}, under the {min_x:.2f}x asked for"
                c["_seen"] = yes
                continue
            if p * x - 1 < min_ev - 1e-9:
                why = why or f"not bet: at {x:.2f}x the slip is {p * x - 1:+.1%} against today's fair value"
                c["_seen"] = yes
                continue
            if too_good(p * x - 1, x):
                # A price too good to be true is a fair value not to be trusted: nothing is bought at the next
                # stake either (as Polymarket's place; the request is withdrawn on the way out).
                return None, too_good(p * x - 1, x)
            # Sent once (retry=False): an acceptance that timed out may have been taken, and a second one would
            # be a second bet.
            try:
                st, d = call("PUT", f"/communications/rfqs/{rfq}/quotes/{best[1]}/accept", {"accepted_side": "no"}, retry=False)
            except Refused as e:   # a 401 / 403 on the acceptance itself: not known to be a no
                st, d = 0, {"message": f"refused: {e}"}
            said = f"{st} {d.get('code') or d.get('message') or ''}".strip()
            if st not in (200, 204) and 400 <= st < 500 and st not in (401, 403, 408, 429):
                # Kalshi's own no (the answer expired, was withdrawn, or is not there): the commonest miss, and
                # nothing was bought. One look at the position all the same, and it is said plainly.
                time.sleep(2)
                if not grew():
                    if unread:
                        return None, f"Kalshi refused the acceptance ({said}), and your position could not be read to be sure. " + unsure
                    return None, f"not bet: Kalshi did not take the acceptance ({said}). Nothing was bought: press Bet again."
            elif st not in (200, 204):
                # No clear yes from Kalshi (an error, no answer at all) is not a clear no: the position
                # says which. If it grew, the bet is in and is reported as any other; if not, the request is
                # withdrawn, the position read once more, and the answer says that it is not known.
                for _ in range(4):
                    time.sleep(1.5)
                    if grew():
                        break
                else:
                    withdraw()
                    accepted = True   # withdrawn here: not once more on the way out
                    time.sleep(1.5)
                    if not grew():
                        return None, f"Kalshi did not confirm the acceptance ({said}). " + unsure
            accepted = True
            break
        finally:
            if not accepted:
                withdraw()
    else:
        return None, why + (f" (nor for ${a.stake:g})" if stake != first_stake and why.startswith("not bet: Kalshi now pays") else "")
    # The maker confirms within 3 seconds and the trade prints a second later: read the position.
    # It is compared with what was held before the request (pos0), so a bet added to a slip already
    # held is not taken as made on the strength of the earlier one (grew, above).
    for _ in range(6):
        time.sleep(1.5)
        if grew():
            break
    else:
        # An acceptance is not a trade: the maker has the last look, and one who does not confirm leaves
        # nothing bought and the request open, so every later request on the combo is refused 409
        # already_exists (Max, 11-30: Doncic, two slips "$100 in", no position on Kalshi). Unless Kalshi
        # says the answer was executed, the request is withdrawn and the bet reported as not made.
        try:
            _, d = call("GET", "/communications/quotes", query={"rfq_id": rfq, "rfq_user_filter": "self", "limit": 100})
        except Refused:
            d = {}
        status = next((q.get("status") for q in d.get("quotes") or [] if q.get("id") == best[1]), None)
        if status != "executed":
            withdraw()
            time.sleep(1.5)
            if not grew():
                if not status or unread:
                    # The answer's status could not be read (the read failed, or the answer is not in it): nothing
                    # says the maker turned it down, so nothing here says the bet is not in.
                    return None, (f"The acceptance of {x:.2f}x was sent and Kalshi does not say what became of it. The bet may or may not "
                                  "have gone in: no position shows yet. Look at your Kalshi positions before pressing Bet again.")
                return None, (f"not bet: the maker did not confirm {x:.2f}x after it was accepted (Kalshi has the answer as "
                              f"{status}). Nothing was bought and the request is withdrawn: press Bet again.")
        pos = cost = None   # executed by Kalshi's word, with no position read to show for it: the side is unknown
    finish(c, yes, a.unit, a.kelly)
    bet = {"ticker": ticker, "stake": stake, "x": x, "yes": yes, "contracts": abs(pos - pos0) if pos is not None else None,
           # this bet's own dollars: the position's, less what the slip already held (a second bet on a slip read as both)
           "cost": round(cost - cost0, 4) if cost is not None and cost > cost0 else cost,
           "side": "unknown" if pos is None else "yes" if pos > pos0 else "no", "at": time.time()}
    return {"bet": bet, "row": c}, None


def requote(c, a):
    """One slip again (the page's refresh button; --requote): (the row with a
    new Kalshi answer and EV, None), or (None, why). Every NBA, NFL or NHL leg is
    priced again as a pass prices it (reprice: Novig's book and Kalshi's own, inside
    --kalshi-spread) and the fair value rebuilt with the r that gave the row's joint;
    an NBA prop with no tight Kalshi book
    is priced off Novig as a pass would (novig_leg), and any other leg with none
    fails the refresh instead of keeping an old fair value. College legs keep
    theirs (priced off Novig; Kalshi's college books are too wide). Soccer legs are Pinnacle's, read again (scan.soccer_repin)."""
    if started(c, a.league):
        return None, "not priced again: the game has started"
    # --price-only (server.js nvPriceOnly): the row came at the live refresh's reads; only Kalshi's price is asked,
    # and Novig's price the row carries is not asked again (scan.price_only). Else every leg read again, as before.
    only = getattr(a, "price_only", False)
    if any(isinstance(L.get("from"), (int, float)) and not L.get("yes", True) for L in c.get("legs") or []):
        only = False   # an Under on a fair moved off another line: read again, where reprice refuses it (12-16)
    why = None if only else reprice(c, a) or (kalshi_check(c) if a.league in OUTSIDE else None)
    if why:
        return None, why
    if only:
        scan.price_only(c)
    try:
        yes, why = ask(c, a)
    except Refused as e:
        return None, f"Kalshi refused the request: {e}"
    if not yes:
        return None, why
    finish(c, yes, a.unit, a.kelly)
    flag_too_good(c)
    no_others(c)   # (no Novig price beside it since 12-17)
    return c, None


def review(rows, a):
    """--review (the page's Open bets): each row on stdin at today's fair value.
    Nothing is asked of the makers and nothing bought: the legs are read off
    Kalshi's public books and the joint rebuilt as a refresh would (reprice).
    One answer a row, in order: {"key", "j", "legs": [{"p", "read"}], "at"}, or
    {"key", "why"} where it can't be priced now: a leg closed, or the game has
    started (under_way: Kalshi's books stay open in-game). A college or soccer row is
    checked against Kalshi's book on the markets held (outside_fair): "held"
    where its fair values stood, "note" where a leg was not that market's."""
    out, memo = [], {}
    for c in rows:
        read = []
        try:
            if under_way(c):
                # Kalshi keeps a game's markets open while it is played, many with a tight book: read then, the
                # legs are in-game prices (the score so far), not a line (Max, 12-1: the Open bets page at 7:21 PM
                # with the evening's games on: Isaiah Stewart 10+ points was 38 to 40 cents in the second quarter).
                # No grace past the start as a bet or refresh has (started): a start a few minutes early only
                # stops the reading a few minutes early.
                why, note = "the game has started: not priced again", None
            else:
                why, note = outside_fair(c, read) if a.league in OUTSIDE else (reprice(c, a, read, memo), None)
        except Exception as e:  # noqa: BLE001  a saved row missing a field, or a book not read
            why, note = f"could not be priced again: {type(e).__name__} {e}", None
        # held: a college or soccer row's fair values were checked against Kalshi's book, not read again off their own
        out.append({"key": c.get("key"), "why": why} if why else
                   {"key": c.get("key"), "j": c["j"], "at": time.time(),
                    "legs": [{"p": L["p"], "read": i in read, **({"kalshi": L["kalshi"]} if note and L.get("kalshi") else {})} for i, L in enumerate(c["legs"])],
                    **({"note": note} if note else {}), **({"held": True} if a.league in OUTSIDE and not note else {}),
                    # the fair value when bet, at today's correlation (scan.was_joint)
                    **({"j0": scan.was_joint(c, c["was"])} if c.get("was") and not note else {})})
    return out


def leg_fair(legs, a):
    """--leg-fair (My bets): the fair chance of single Kalshi markets, each on its own. legs: [{"id", "yes"}]. A Kalshi
    combo with a leg from another game beside a board's slip (Max, 12-16, the Heat +1.5 1H and Over 118.5 1H slip
    with the Rockets to win added "because Kalshi needed it": "I want the app to match it. So I don't bet it again") is
    priced as the slip's fair value times each such leg's own: the games are not the same, so nothing joins them.
    The server takes the leg off a board's row where one has it (every exchange's book, as everywhere); this is the
    rest: Kalshi's own book on the market, off the live feed, else Kalshi's listing, priced by the one rule for a line
    (book_util.line_fair: devigged worst case, the side walked to $1,000 where the feed has it, tight inside
    --kalshi-spread). One answer a leg, in order: {"id", "p", "width", "starts"} or {"id", "why"}. Nothing asked or bought."""
    out, rest = [], {}
    need = [str(L.get("id") or "") for L in legs if L and not scan.live_books.book("kalshi", L.get("id"))]
    need = [t for t in need if t]
    for i in range(0, len(need), 40):
        try:
            _, d = call("GET", "/markets", query={"tickers": ",".join(need[i:i + 40]), "limit": 1000}, signed=False)
            rest.update({m["ticker"]: m for m in d.get("markets") or []})
        except Exception as e:  # noqa: BLE001  said on the leg
            print(f"Kalshi's markets were not read ({e})", file=sys.stderr)
    starts = {}
    try:
        b = scan.live_books._live("kalshi")
        starts = ((scan.live_books._index("kalshi", b) or {}).get("starts") or {}) if b else {}
    except Exception:  # noqa: BLE001  no start known
        starts = {}
    for L in legs:
        mid, yes = str((L or {}).get("id") or ""), (L or {}).get("yes", True) is not False
        got = scan.live_books.book("kalshi", mid) if mid else None
        if not got and mid in rest:
            m = rest[mid]
            if m.get("status") not in (None, "open", "active"):
                out.append({"id": mid, "why": f"{mid} is {m.get('status')} on Kalshi"})
                continue
            try:
                got = kalshi_now(mid, m)
            except (KeyError, TypeError, ValueError):
                got = None
        if not got:
            out.append({"id": mid, "why": f"{mid} has no book on Kalshi right now"})
            continue
        bid, ask, size = got
        f = line_fair([("kalshi",) + ((bid, ask) if yes else line_no(bid, ask)) + (size,)], a.max_spread, a.kalshi_spread)
        st = starts.get(mid)
        if not f:
            out.append({"id": mid, "why": f"{mid} has no tight book on Kalshi right now", **({"starts": st} if st else {})})
            continue
        out.append({"id": mid, "p": f[0], "width": f[2], **({"starts": st} if st else {})})
    return out


def outside_fair(c, read):
    """--review of a college or soccer row. Its legs' fair values are another
    book's (Novig, Pinnacle), put on Kalshi's markets by matching games, and are
    not read again here; but the bet is on Kalshi's markets, so each leg is held
    to what Kalshi's own book says of the market that is held:
      a settled leg is 1 or 0;
      a fair value inside Kalshi's bid and ask (give or take OFF_BOOK) stands,
      held inside them;
      one outside is not that market's (11-29: "USF +6.5" at 56% was a market
      trading 1 to 15 cents, in another game: the board had matched the wrong
      game). Then no leg's fair value is this bet's: every leg is priced off
      Kalshi's own book, however wide, each leg carries "kalshi" (Kalshi's own
      words for the market held) and the row says so.
    The joint is rebuilt at the row's own r (two legs), else scaled by the legs'
    move. Returns (why not, note): why when a leg has no price at all."""
    _, d = call("GET", "/markets", query={"tickers": ",".join(L["id"] for L in c["legs"]), "limit": 20}, signed=False)
    book = {m["ticker"]: m for m in d.get("markets") or []}
    old, new, off, own = [L["p"] for L in c["legs"]], [], [], []
    for i, L in enumerate(c["legs"]):
        m, yes = book.get(L["id"]), L.get("yes", True)
        if not m:
            return "a leg's market could not be read on Kalshi", None
        L["kalshi"] = f"{'Yes' if yes else 'No'}: {m.get('title') or L['id']}"   # Kalshi's own words for the market held
        if m.get("result") in ("yes", "no"):
            new.append(1.0 if (m["result"] == "yes") == yes else 0.0)
            own.append(None)
            read.append(i)
            continue
        try:
            bid, offer = float(m["yes_bid_dollars"]), float(m["yes_ask_dollars"])
        except (KeyError, TypeError, ValueError):
            return "Kalshi's book on a leg could not be read", None
        lo, hi = (bid, offer) if yes else (1 - offer, 1 - bid)
        p = sgp.devig_worst(offer, 1 - bid)[0 if yes else 1] if 0 < bid < offer < 1 else None
        own.append(p)   # the leg off Kalshi's own book, where it has both sides: a No at its own worst-case devig (12-5)
        if lo - OFF_BOOK <= L["p"] <= hi + OFF_BOOK:
            new.append(min(max(L["p"], lo), hi) if 0 <= lo < hi <= 1 else L["p"])
            continue
        if p is None:
            return (f"{L.get('text') or L['id']} was priced at {L['p']:.0%}, but Kalshi's own book on the market held "
                    f"(\"{L['kalshi']}\") is {lo:.0%} to {hi:.0%}: not the same market, and no two-sided book to price it from"), None
        new.append(own[i])
        read.append(i)
        off.append(f"{L.get('text') or L['id']} was priced at {L['p']:.0%}, but the market held (\"{L['kalshi']}\") is {lo:.0%} to {hi:.0%} on Kalshi")
    if off:
        # One leg on another market means the slip was put on the wrong game (the board's match of the two
        # sites' games), so no leg's fair value is this bet's: every leg with a two-sided book is priced off it.
        for i, p in enumerate(own):
            if p is not None and i not in read:
                new[i] = p
                read.append(i)
    if new != old:
        if min(new) <= 0:
            c["j"] = 0.0
        elif len(new) == 2 and all(0 < p < 1 for p in old + new):
            lo, hi = -0.99, 0.99   # the r that gave this row's joint
            for _ in range(30):
                mid = (lo + hi) / 2
                lo, hi = (mid, hi) if sgp.joint(mid, *old) < c["j"] else (lo, mid)
            c["j"] = sgp.joint((lo + hi) / 2, *new)
        elif len(new) == 3 and c.get("rs") and all(0 < p < 1 for p in new):
            c["j"] = min(scan.tri_safe(new, c["rs"]) * c.get("tri_fix", 1.0), min(new))   # a college triple's, as refair
        else:
            c["j"] = min(c["j"] * math.prod(new) / math.prod(old), min(new))
        for L, p in zip(c["legs"], new):
            L["p"] = p
    return None, ("the board put this slip on the wrong market: " + "; ".join(off) + ". Every leg is priced off Kalshi's own book on the markets held, and named as Kalshi names it") if off else None


# The options whose default is rules.py's (scan_polymarket and scan_prophetx read the same rules for their own book).
RULE_OPTS = dict({k: k for k in ("leg_min", "max_fair", "pts_floor", "pts_floor_line", "min_r", "stock_r", "mate_r", "nhl_own", "mate_games",
                                   "line_share", "per_pair", "nhl_two", "nhl_max_fair", "tri_pts", "tri_r", "line_r", "dd_min", "lo", "hi")},
                 nhl_game_r="game_r",   # two of a game's lines: rules.py's game_r
                 kalshi_spread="book_spread")   # this book's own book where Novig's is not tight: rules.py's book_spread


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--league", default="nba", choices=("nba", "nba3", "nbatri", "nbaline", "nbastk", "nbagame", "nfl", "nflline", "nfltri", "nflq1", "nhl", "cbb", "cfb", "soccer") + tuple(GROUPS))
    ap.add_argument("--json", action="store_true", help="stream events as JSON lines (server.js)")
    ap.add_argument("--dry", action="store_true", help="list the slips, ask Kalshi for no price (no key needed)")
    ap.add_argument("--requote", action="store_true", help="re-ask the one slip given as JSON on stdin; print it as JSON")
    ap.add_argument("--price-only", action="store_true",
                    help="with --requote: the row's legs as they came (server.js: at the live refresh's reads), only Kalshi asked (scan.price_only)")
    ap.add_argument("--review", action="store_true",
                    help="re-price the rows given as a JSON list on stdin off Kalshi's public books, nothing asked or bought; print the answers as JSON (the page's Open bets)")
    ap.add_argument("--leg-fair", action="store_true",
                    help='the fair chance of each Kalshi market given as [{"id", "yes"}] on stdin, each on its own, off Kalshi\'s book; print the answers as JSON (My bets: a leg from another game on a slip)')
    ap.add_argument("--bet", action="store_true",
                    help='BUYS the slip given on stdin as {"row", "stake", "min_x", "min_ev"}; prints the bet as JSON (the page\'s Bet button)')
    ap.add_argument("--positions", action="store_true", help="print the account's open combo positions as JSON (read only)")
    ap.add_argument("--sold", action="store_true", help="print the account's combos cashed out before their game as JSON: ticker, pnl, fees (read only)")
    ap.add_argument("--settlements", action="store_true",
                    help="print the account's settled markets as JSON: ticker, result, contracts on each side, cost, fees, revenue, when (read only)")
    ap.add_argument("--legs", action="store_true", help="with --settlements: each settled combo with its title and legs")
    ap.add_argument("--since", type=float, default=None, metavar="S", help="with --settlements: only what settled after this time (epoch seconds)")
    ap.add_argument("--tier", action="store_true", help="print the key's API usage tier and token budgets as JSON (GET /account/limits; read only)")
    ap.add_argument("--upgrade", action="store_true",
                    help="ASKS Kalshi for the permanent Advanced tier (POST /account/api_usage_level/upgrade: 300 write tokens a second for Basic's 100), then prints the tier")
    ap.add_argument("--api-order", action="store_true",
                    help="with --upgrade: first PLACES one order through the API, a 1-contract Yes bid at 1 cent that only rests, on an NBA points market "
                         "asking 20 cents or more, and leaves it there. Kalshi grants Advanced only to an account with such an order among its last 100")
    ap.add_argument("--check", action="store_true", help="make one signed read to see that the key is accepted")
    # No count since 12-8 (Max: "I want as many slips as possible on every board"; 3,000 and 1,000 new from 12-7, 1,500
    # and 600 before): every slip is asked, best first, whose combo the key has made; new combos at the key's pace
    # (new_allowed: 700 in any 24 hours, 1,000 a pass, rules.BUDGETS). A key's week is still held to its 5,000 new
    # combos: Auto-scan starts no Kalshi pass within 300 of it (server.js NV_CYCLE_ROOM) and its pass makes none past that.
    ap.add_argument("--allow", type=int, default=0, help="the most slips a pass asks, every board and build together, best first (0: all)")
    ap.add_argument("--new-max", type=int, default=None,
                    help="of those, the most whose combo is new (each makes one). Default: the key's pace (rules.BUDGETS: 700 in any 24 hours, 1,000 a pass)")
    ap.add_argument("--no-record", action="store_true", help="--dry: rank as if no scan had been recorded")
    ap.add_argument("--max", type=int, default=None, help="each board's builder keeps at most this many slips (0: all, the default since 12-8; it was 800 / 600 / 400 / 200 a board)")
    ap.add_argument("--leg-min", type=float, default=None, help="nba, nba3, nbatri, nbastk: every leg of a slip has a fair value of at least this (teammates slips too)")
    ap.add_argument("--max-fair", type=float, default=None,
                    help="the NBA and NFL boards: the longest fair value a slip is asked at, American (0: no limit). +700 since 12-2 (Max: cut down on +700 FVs), "
                         "+1000 from 12-1 (remove long shots), no limit from --leg-min until then")
    ap.add_argument("--pts-floor-line", type=int, default=None, help="nba, nba3, nbatri: the points --pts-floor is the chance of (10: 10+)")
    ap.add_argument("--pts-floor", type=float, default=None,
                    help="nba, nba3, nbatri: no slip on a player whose chance of 10+ points is under this (0: no floor)")
    # On again since 12-7 (Max, with 25,000 combos a week across the keys: "do it"); off from 12-2 to 12-7.
    ap.add_argument("--no-alts", dest="alts", action="store_false",
                    help="nba, nba3, nbatri: don't ask each leg on the milestone the other side of his main line (every pair on up to four slips)")
    ap.add_argument("--min-r", type=float, default=None, help="smallest r for a pair other than Points + Threes (NBA 0.15 since 12-7, was 0.25), and for an NFL stack (0.25)")
    # 0.15 and two a player since 12-1 (Max: cut down on combos; the board was the fifth of a pass and 35 of its 37 new combos
    # were refused, 429). At 0.10 and three it was 125 slips on the 12-1 slate, a fifth of the tab's 660; now about 45. A slip
    # under 0.15 has about 6% of lift over unrelated legs, less than a maker's margin and the fee.
    ap.add_argument("--stock-r", type=float, default=None, help="nbastk: smallest r for a steals / blocks slip")
    ap.add_argument("--mate-r", type=float, default=None, help="nhl: smallest shrunk r for two teammates' slip")
    ap.add_argument("--nhl-own", type=float, default=None,
                    help="nhl: smallest r the pair's own games give for the slip, before it is shrunk (they play together)")
    ap.add_argument("--mate-games", type=int, default=None, help="nhl: games together, this season and last, a pair needs (15 at the least: the data's floor)")
    ap.add_argument("--no-tonight", dest="tonight", action="store_false",
                    help="nhl: don't read tonight's lines off Daily Faceoff (nhl_tonight.py); the season's line shares alone")
    ap.add_argument("--line-share", type=float, default=None,
                    help="nhl: two forwards' (or two defencemen's) share of the lighter one's 5-on-5 minutes on one line or pair, this season (MoneyPuck)")
    ap.add_argument("--per-pair", type=int, default=None, help="nhl: slips asked a pair of teammates, the most lift first")
    ap.add_argument("--no-nhl-lines", dest="nhl_lines", action="store_false",
                    help="nhl: the teammates' slips only, no game lines (nhlline_candidates)")
    ap.add_argument("--nhl-game-r", type=float, default=None, help="nhl: smallest r of two game lines (0: any pair whose sides go together; 0.15 until 12-8)")
    ap.add_argument("--nhl-line-max", type=int, default=0, help="nhl: game-line slips a pass at most (0: all, since 12-8; it was 80)")
    ap.add_argument("--nhl-two", type=float, default=None, help="nhl: a 2+ points leg's fair value is at least this (the high scorers)")
    ap.add_argument("--nhl-max-fair", type=float, default=None, help="nhl: the longest fair value a slip is asked at, American (0: no limit)")
    ap.add_argument("--tri-pts", type=float, default=None, help="nbatri: a player's main points line is at least this")
    ap.add_argument("--tri-r", type=float, default=None, help="nbatri: each of the three pair r's is at least this (rules.py: -1, any r)")
    ap.add_argument("--max-spread", type=float, default=novig.MAX_SPREAD, help="widest Novig book a leg's fair value is read from")
    ap.add_argument("--kalshi-spread", type=float, default=None, help="widest Kalshi book a leg's fair value is read from when Novig has none (rules.py book_spread: 0.05)")
    ap.add_argument("--line-r", type=float, default=None, help="nbaline, nflline: smallest |r| between a prop and a game line")
    ap.add_argument("--per", type=int, default=None, help="nbaline, nflline: pairings asked per player, highest r first (each as its Over and its Under slip); nfl: stacks per receiver (2). nfltri: slips a player leads (3)")
    ap.add_argument("--no-nest", dest="nest", action="store_false", help="nba: no combined-stat slips (points + PRA and the like)")
    ap.add_argument("--no-dd", dest="dd", action="store_false", help="nba, nbatri: no double-double slips")
    ap.add_argument("--dd-min", type=float, default=None,
                    help="nba, nbatri: a double-double leg has a fair value of at least this (the leg beside it keeps --leg-min)")
    ap.add_argument("--dd-max", type=int, default=0, help="nba, nbatri: at most this many double-double slips a pass, on top of --max (0: all, since 12-8; it was 400)")
    ap.add_argument("--nest-max", type=int, default=0, help="nba: at most this many combined-stat slips a pass, on top of --max (0: all, since 12-8; it was 600)")
    ap.add_argument("--no-unders", dest="unders", action="store_false",
                    help="nfl, nflline: ask no player-prop Unders (Under + Under, the Over + Under stacks, a prop's Under + a game line); "
                         "nba: ask no Under + Under player-prop slips (nba_unders)")
    ap.add_argument("--lo", type=float, default=None, help="a leg's fair value is at least this")
    ap.add_argument("--hi", type=float, default=None, help="and at most this")
    ap.add_argument("--stake", type=float, default=STAKE, help="dollars each request for quote is sized at ($500 since 12-11; it was $100)")
    ap.add_argument("--wait", type=float, default=3.0, help="seconds to wait for makers' answers")
    ap.add_argument("--polls", type=int, default=2, help="reads of the answers within --wait")
    ap.add_argument("--workers", type=int, default=20,
                    help="slips asked at once on a pass (1: one at a time, as before 11-27; 4, then 8 until 12-1). A slip is mostly the wait for the makers, "
                         "and on the Advanced tier (300 tokens a second, an RFQ and its withdrawal 10 each) the key's budget is far above 20 slips in flight")
    ap.add_argument("--before", type=float, default=None, metavar="MS", help="only games starting before this time (epoch ms)")
    ap.add_argument("--unit", type=float, default=None, help="dollars in one unit on the Kalshi boards (Max, 12-1: 1u = $250; $200 from 11-24, $100 from 11-16). NHL too since 12-4 (it was $500)")
    ap.add_argument("--kelly", type=float, default=0.25)
    ap.add_argument("--top", type=int, default=25)
    ap.add_argument("--first", default=None, help="accepted for server.js; not used")
    ap.add_argument("--events", nargs="+", default=None, help="accepted for server.js; not used")
    shard_args(ap)
    a = ap.parse_args()
    # The slip rules (rules.py): every option above left at None takes this book's value for the sport. NBA pairs at
    # r 0.15 (Max, 12-7: "do it"; 0.25 until then), NFL stacks 0.25: rules.py's NBA min_r and its shared one.
    rules.fill(a, "kalshi", "nba" if a.league.startswith("nba") else "nfl" if a.league.startswith("nfl") else a.league, RULE_OPTS,
               None if a.league in GROUPS else a.league)
    raw_per, raw_max = a.per, a.max
    if a.unit is None:
        a.unit = 250.0   # every board, NHL too (Max, 12-4: "Make everything a $250 unit"; NHL was $500)

    def board_args(league):
        """The options as one board reads them: its own --per and --max where none was given."""
        import copy
        b = copy.copy(a)
        b.league = league
        # slips a player: rules.py's per (2; NHL 3), the three-leg board's tri_per (3)
        b.per = raw_per if raw_per is not None else rules.get("kalshi", "nba" if league.startswith("nba") else "nfl" if league.startswith("nfl") else league,
                                                              "tri_per" if league == "nfltri" else "per", league)
        # No board's own count since 12-8 (Max: "as many slips as possible on every board"; it was 800 on Points + 3s, 600
        # on Pairs and game lines, 400 on the other NBA builds and 1Q / 1H, 60 NHL, 200 the others): every board's slips
        # go to the one queue (queue), whose budget is the key's new combos. --max still cuts a board's builder.
        b.max = raw_max if raw_max is not None else 0
        return b

    def nhl_all(b):
        """The Kalshi NHL board: the teammates' slips, then the game lines' (nhlline_candidates; --no-nhl-lines: not),
        then a skater's own (nhl_own_candidates)."""
        cs, d = nhl_candidates(b)
        if b.nhl_lines:
            try:
                cs = cs + nhlline_candidates(b)
            except (SystemExit, Exception) as e:  # noqa: BLE001  the teammates' slips still go
                print(f"NHL game lines were not read ({type(e).__name__}: {e})", file=sys.stderr)
        # a skater's 1+ goal or assist with his own 2+ points (builds.nhl_own_candidates; Max, 1-1)
        try:
            cs = cs + nhl_own_candidates(b)
        except (SystemExit, Exception) as e:  # noqa: BLE001  the other slips still go
            print(f"NHL skaters' own slips were not built ({type(e).__name__}: {e})", file=sys.stderr)
        return cs, d

    def build(b):
        lg = b.league
        return (nhl_all(b) if lg == "nhl" else nfl_candidates(b) if lg == "nfl" else nfltri_candidates(b) if lg == "nfltri" else nflline_candidates(b) if lg == "nflline" else nflq1_candidates(b) if lg == "nflq1"
                else cfb_candidates(b, "cbb") if lg == "cbb" else cfb_candidates(b) if lg == "cfb" else soccer_candidates(b) if lg == "soccer" else nbaline_candidates(b) if lg == "nbaline" else nbagame_candidates(b) if lg == "nbagame" else stock_candidates(b) if lg == "nbastk" else candidates(b))
    group = GROUPS.get(a.league)
    if not group:
        a.per, a.max = board_args(a.league).per, board_args(a.league).max
    t0 = time.time()

    def emit(e):
        if a.json:
            print(json.dumps(e), flush=True)
    if a.check:
        try:
            st, d = call("GET", "/portfolio/balance")
        except Refused as e:
            raise SystemExit(f"Kalshi refused the key: {e}")
        print("key accepted" if st == 200 else f"unexpected answer: {st} {d}")
        return
    if a.tier or a.upgrade:
        # Kalshi's tiers (docs.kalshi.com/getting_started/rate_limits): Advanced is granted on request, for good,
        # to an account with one of its last 100 orders made through the API; a 403 with no body says none was.
        out_ = {}
        try:
            if a.upgrade and a.api_order:
                # The Bet button's buys are accepted quotes, which Kalshi does not count as orders made through the
                # API (Max, 12-1: 403 with three such buys that day). One order on the book does: a bid a seller would
                # have to hit at 1 cent on a market asking 20 or more, post-only so it can only rest. It is not cancelled.
                # Kalshi keeps an account's money per exchange shard, and an order needs a cent on its market's own
                # (404 insufficient_shard_balance, 12-1, on an NBA market: basketball is shard 3). So one market a shard
                # is tried until one takes the order: NBA points (3), an NFL touchdown market (0), a combo the account holds (1).
                def book(series):
                    ms = [m for m in _markets(series) if float(m.get("yes_ask_dollars") or 0) >= 0.20 and float(m.get("yes_bid_dollars") or 0) >= 0.05]
                    return max(ms, key=lambda m: float(m["yes_bid_dollars"]))["ticker"] if ms else None
                tries, said_ = [lambda: book("KXNBAPTS"), lambda: book("KXNFLTD"), lambda: next((h["ticker"] for h in positions() if h.get("status") in ("active", "open")), None)], []
                for pick in tries:
                    t = pick()
                    if not t:
                        continue
                    st, d = call("POST", "/portfolio/events/orders", {"ticker": t, "side": "bid", "count": "1.00", "price": "0.0100",
                                                                      "time_in_force": "good_till_canceled", "self_trade_prevention_type": "taker_at_cross", "post_only": True})
                    if st in (200, 201) and d.get("order_id"):
                        # Left on the book (Max, 12-1: no need to cancel): one contract at a cent, until the game settles it.
                        filled = float(d.get("fill_count") or 0)
                        out_["order"] = f"a 1-contract Yes bid at 1c on {t} was placed" + (f" and {filled:g} of it filled" if filled else " and left on the book")
                        break
                    said_.append(f"{t.split('-')[0]}: {st} {d.get('code') or d.get('message') or ''}".strip())
                    if d.get("code") != "insufficient_shard_balance":
                        break
                if "order" not in out_:
                    out_["order"] = "no order placed (" + "; ".join(said_ or ["no open market to bid on"]) + ")" + (
                        ". Kalshi holds the account's money per exchange, and none of the three tried has a cent free: move a dollar at kalshi.com/account/exchange-indexes"
                        if said_ and all("insufficient_shard_balance" in x for x in said_) else "")
            if a.upgrade:
                # Asked a few times after an order just placed: Kalshi answered 403 a moment after one went on the book (12-1).
                for wait in ((3, 6, 10) if "was placed" in out_.get("order", "") else (0,)):
                    time.sleep(wait)
                    out_.pop("need_order", None)
                    try:
                        st, d = call("POST", "/account/api_usage_level/upgrade", {})   # an empty JSON body: with none Kalshi answers 400 invalid_content_type
                        out_["upgrade"] = "granted" if st in (200, 201) else f"Kalshi answered {st} {d.get('code') or d.get('message') or ''}".strip()
                    except Refused as e:
                        if not str(e).startswith("403"):
                            raise
                        out_["upgrade"] = "Kalshi said no (403): Kalshi counts none of this account's last 100 orders as made through the API (a Bet button buy is an accepted quote, not an order)."
                        out_["need_order"] = True
                    if out_.get("upgrade") == "granted":
                        break
            st, d = call("GET", "/account/limits")
            out_.update({"tier": d.get("usage_tier"), "read": d.get("read"), "write": d.get("write"), "grants": d.get("grants")} if st == 200
                        else {"error": f"Kalshi answered {st} {d.get('code') or d.get('message') or ''}".strip()})
        except Refused as e:
            out_["error"] = f"Kalshi refused the key: {e}"
        print(json.dumps(out_))
        return
    if a.sold:
        try:
            print(json.dumps(kalshi_api.sold()))
        except Refused as e:
            raise SystemExit(f"Kalshi refused the read of positions: {e}")
        return
    if a.positions:
        try:
            print(json.dumps(positions()))
        except Refused as e:
            raise SystemExit(f"Kalshi refused the read of positions: {e}")
        return
    if a.settlements:
        try:
            rows = settlements(a.since)
            print(json.dumps(settled_legs(rows) if a.legs else rows))
        except Refused as e:
            raise SystemExit(f"Kalshi refused the read of settlements: {e}")
        return
    if a.review:
        print(json.dumps(review(json.load(sys.stdin), a)))
        return
    if a.leg_fair:
        print(json.dumps(leg_fair(json.load(sys.stdin), a)))
        return
    if a.requote:
        row, why = requote(json.load(sys.stdin), a)
        print(json.dumps(row if row else {"error": why}))
        return
    if a.bet:
        ask_ = json.load(sys.stdin)
        try:
            got, why = place(ask_["row"], a, float(ask_["stake"]), float(ask_["min_x"]), float(ask_.get("min_ev", 0)), float(ask_.get("want_x") or 0) or None)
        except Refused as e:
            got, why = None, f"Kalshi refused the request: {e}"
        print(json.dumps(got if got else refused_row(ask_["row"], why, a)))
        return
    if not a.dry:
        _signer()   # no key, or one that can't be read: say so before anything is fetched
    # A group (--league nbaall, nflall; Max, 11-27: do everything at the same time): every board of the tab
    # in one pass, each board's slips built as on a pass of its own (no count since 12-8), then all of them
    # ranked one way and asked (queue). Each event carries its board ("kalshinba3", ...) for server.js to file it under.
    def build_all():
        cands, d, boards, t_read = [], None, [], time.time()   # t_read: before any book is read (stamp_read)
        for lg in group or (a.league,):
            cs, d = build(board_args(lg) if group else a)
            if lg.startswith(("nba", "nfl")):   # every NBA and NFL board (Max, 12-1: the same cutoff for the NFL); candidates() cuts its own
                cs = cut_long(cs, a.max_fair)
            if group and a.league in ONE_BOARD:
                for c in cs:
                    nba_builds.tag(c)
            elif group:
                for c in cs:
                    c["board"] = "kalshi" + lg
                boards.append(("kalshi" + lg, cs))
            cands += cs
        stamp_read(cands, t_read)
        return cands, {"generated_at": (d or {}).get("generated_at") or ""}, boards
    # (a split pass: built once, by part 1, and read by the others: shard_slate)
    cands, d, boards = shard_slate(a, build_all, (SEEN, SOCCER_SEEN))
    # Each row links to its game's page on Kalshi, where the combo is built (no link fills the slip in).
    game = "kxncaambgame" if a.league == "cbb" else "kxncaafgame" if a.league == "cfb" else "kxnflgame" if a.league.startswith("nfl") else "kxnhlgame" if a.league == "nhl" else "kxnbagame"
    if a.league.startswith(("nba", "nfl")):
        # One player at once (Max, 11-27: so I know which of his SGPs is best): his slips are asked together,
        # players in the order of their first slip, so his prices are seconds apart, not a pass apart.
        # Early games first (Max, 11-27): players in the order their games start, the soonest game's
        # players asked before anyone in a later one.
        first, tip = {}, {}
        for i, c in enumerate(cands):
            first.setdefault(c["id"], i)
            tip[c["id"]] = min(tip.get(c["id"], float("inf")), c.get("starts") or float("inf"))
        cands.sort(key=lambda c: (tip[c["id"]], first[c["id"]]))
    else:
        cands.sort(key=lambda c: c.get("starts") or float("inf"))   # stable: a game's slips keep their order
    for c in cands:
        c.setdefault("url", f"https://kalshi.com/markets/{game}/game/{game}-{c['event'].lower()}")   # a soccer row has its league's own
    if a.league == "soccer" and not cands and not a.dry:
        n = SOCCER_SEEN
        raise SystemExit("Nothing listed yet: Kalshi has no open soccer match that has not started." if not n.get("matches") else
                         f"No slip to ask: Kalshi lists {n['matches']} matches ({', '.join(n['leagues'])}); {n['matched']} were found on "
                         f"Pinnacle; {n['corners']} of those have team corners, and Pinnacle prices Kalshi's corner lines on {n['lined']}.")
    if not cands and SEEN and not a.dry:
        # Its own line on stderr: server.js shows it as the board's error, in place of an empty board with no reason.
        if not SEEN["kalshi"]:   # nothing is broken: the page shows this line plainly, not as a failed scan
            raise SystemExit("Nothing listed yet: Kalshi has no open NBA player props on a game that has not started. "
                             "Fetch again once it lists the next games' props.")
        raise SystemExit(f"No slip to ask: Kalshi lists open props on {SEEN['kalshi']} players in games that have not started "
                         f"({SEEN['known']} of them in the data), and Novig lists {SEEN['novig']} NBA prop markets.")
    cands, boards = shard_take(a, cands, boards or [(None, cands)])
    # after the split: each key spends its own allowance on its own games, every board in one queue (12-8)
    cands = queue(a, cands, BOOK.book_of_ev, emit, lambda c: combo_key(c) not in combos(), new_allowed(a))
    if a.league in ONE_BOARD or not group:
        boards = [(None, cands)]
    else:
        kept = {id(c) for c in cands}
        boards = [(b, [c for c in cs if id(c) in kept]) for b, cs in boards]
    for board, cs in boards:
        emit(dict({"type": "start", "total": len(cs), "players": len({c["id"] for c in cs}), "league": board or "kalshi" + a.league,
                   "data": d["generated_at"][:10], "at": t0}, **({"board": board} if board else {})))
    if a.dry:
        for c in cands:
            print(f"{c['player'][:30]:30s} {c['label'][:36 if c['r'] is not None else 78]:36s} r {format(c['r'], '+.2f') if c['r'] is not None else 'pairs'} fair {sgp.american(c['j']):+5d}  legs "
                  + " / ".join(f"{L['p']:.2f} ({L['src']})" for L in c["legs"]) + f"  {c['player']}"[:0])
        import collections
        if a.league == "soccer":
            n = SOCCER_SEEN
            print(f"Kalshi lists {n['matches']} matches ({', '.join(n['leagues']) or 'no league'}); {n['matched']} found on Pinnacle; "
                  f"{n['corners']} of those with team corners, Pinnacle prices Kalshi's corner lines on {n['lined']}")
        n = collections.Counter(L["src"] for c in cands for L in c["legs"])
        print(f"{len(cands)} slips; legs priced off {dict(n)}, "
              f"{sum(1 for c in cands if c['rough'])} slips with a leg on a book wider than {a.max_spread * 100:g}c")
        return
    rows, refused, why_refused = [], 0, ""
    # --workers slips in flight at once (Max, 11-27: Kalshi is taking a long time). A slip is about
    # 5 seconds, 3 of them waiting on the makers, so one at a time the four NBA boards were well
    # over an hour. The same number of asks, sooner: nothing here raises what a pass asks for.
    import concurrent.futures

    def one(c):
        try:
            why = kalshi_check(c) if a.league in OUTSIDE else None   # before a price is asked: a wrong game is never shown
            yes, why = (None, why) if why else ask(c, a)
        except Refused as e:
            return c, None, "Kalshi refused the key", str(e)
        if yes:
            finish(c, yes, a.unit, a.kelly)
            no_others(c)
            flag_too_good(c)
        time.sleep(PACE_S / max(1, a.workers))
        return c, yes, why, None
    said, whys, egs, legs_, notmade = [0], {}, {}, {}, []
    again, SECOND = [], {"tried": 0, "made": 0, "priced": 0, "seconds": 0}   # the slips whose combo Kalshi would not make, asked once more at the end

    def limits():
        """What Kalshi's rate limit is costing this pass, for the page's status line."""
        # hidden: whether this pass's requests still hide who sent them (OBSCURE): false if Kalshi refused the field
        return {"type": "limits", "limit": RATE["limit"], "refill": RATE["refill"] and round(RATE["refill"]), "rfq_cost": RATE["rfq_cost"],
                "hidden": OBSCURE[0], "hits": RATE["hits"], "waited": round(WAITED[0], 1), "by": dict(HITS), "workers": a.workers, "combos": dict(CREATED), "second": dict(SECOND), "why": dict(sorted(whys.items(), key=lambda x: -x[1])[:6]),
                "legs": {"never": {k: v[1] for k, v in sorted(legs_.items(), key=lambda x: -x[1][1])[:25] if v[1] and not v[0]},
                         "both": {k: v for k, v in sorted(legs_.items(), key=lambda x: -x[1][1])[:40] if v[1] and v[0]},
                         "not_made": len(notmade), "with_a_never_leg": sum(1 for ls in notmade if any(not legs_[i][0] for i in ls)),
                         "legs_seen": len(legs_), "legs_never": sum(1 for v in legs_.values() if v[1] and not v[0])},
                "eg": {k: egs[k] for k, _ in sorted(whys.items(), key=lambda x: -x[1])[:6]}, "costs": {k: B["cost"] for k, B in PACED.items() if B["cost"]},
                "per": {k: round(v / TIMES["n"], 2) for k, v in TIMES.items() if k != "n"} if TIMES["n"] else None, "seconds": round(time.time() - t0), "at": time.time()}
    t_ask = time.time()
    with concurrent.futures.ThreadPoolExecutor(max(1, a.workers)) as pool:
        for c, yes, why, ref in pool.map(one, cands):
            if ref:
                refused, why_refused = refused + 1, ref
                if not rows and refused >= REFUSED_AFTER:
                    pool.shutdown(wait=False, cancel_futures=True)
                    # Its own line on stderr: server.js shows the last one as the board's error.
                    raise SystemExit(f"Kalshi is refusing this key's requests: {why_refused}{refused_fix(why_refused)}")
            if yes:
                rows.append(c)
                emit(dict(c, type="row"))
            else:
                emit(dict({"type": "miss", "key": c["key"], "player": c["player"], "label": c["label"], "why": why},
                          **({"board": c["board"]} if c.get("board") else {})))
            # Is it the legs (Max, 12-1: I don't think that combo can be priced by a maker)? Each leg's combos made and
            # not made this pass, for the log: a leg in many slips Kalshi would not make and none it did is the answer.
            made_ = bool(yes) or not str(why).startswith("combo not made: 429")
            if made_ or str(why).startswith("combo not made: 429"):
                for L in c["legs"]:
                    legs_[L["id"]] = [legs_.get(L["id"], [0, 0])[0] + (1 if made_ else 0), legs_.get(L["id"], [0, 0])[1] + (0 if made_ else 1)]
                if not made_:
                    notmade.append([L["id"] for L in c["legs"]])
                    again.append(c)
            if not yes:
                whys[str(why)[:160]] = whys.get(str(why)[:160], 0) + 1
                egs.setdefault(str(why)[:160], [])[3:] = []   # three slips a reason, for the log: which ones Kalshi would not take
                if len(egs[str(why)[:160]]) < 3:
                    egs[str(why)[:160]].append(f"{c['player']}: {c['label']}")
            said[0] += 1
            if said[0] % 20 == 5:
                emit(limits())
    ask_s = time.time() - t_ask
    shard_speed_note(len(cands), ask_s)   # how fast this key asked, for the next split
    # A second go at the combos Kalshi would not make. The 429 it answers them with is no limit its pages
    # describe: the bucket has the tokens, the same leg is in combos it made and combos it did not, and a
    # pass with twenty workers gets about twenty new combos made whatever it asks (12-1: 19 made, 133
    # not). So the ones left are asked again here one at a time, a second apart, for up to SECOND_S. A
    # combo made is kept for good (combos), so each one got here is a slip priced on every later pass.
    # Ten refusals in a row and it stops: then spacing is not what Kalshi wants. The log's "second" line
    # says how many were tried, made and priced, which is how this is to be judged.
    t2, row2 = time.time(), 0
    for c in again:
        if time.time() - t2 > SECOND_S or row2 >= SECOND_ROW:
            break
        time.sleep(SECOND_GAP_S)
        made0 = CREATED["made"]
        c, yes, why, ref = one(c)
        SECOND["tried"] += 1
        SECOND["made"] += CREATED["made"] - made0
        if ref:
            break
        row2 = row2 + 1 if str(why).startswith("combo not made: 429") else 0
        if yes:
            SECOND["priced"] += 1
            rows.append(c)
            emit(dict(c, type="row"))
    SECOND["seconds"] = round(time.time() - t2)
    combos_save()
    emit(limits())
    for board, cs in boards:
        if not board:   # (a single board's pass: its one "done" below)
            continue
        emit({"type": "done", "board": board, "quoted": len(cs), "seconds": time.time() - t0, "at": time.time()})
    nba_builds.save_ev(BOOK.book_of_ev, rows, sport_of(a.league))   # what each priced slip paid, for the next scan's queue (every board since 12-8)
    import collections as _c
    g_all, g_ok = _c.Counter(shard_game(c).split("|", 1)[-1] for c in cands), _c.Counter(shard_game(c).split("|", 1)[-1] for c in rows)
    q_all = _c.Counter(shard_game(c).split("|", 1)[-1] for c in cands if NFL_Q1_SHAPE(c))
    q_ok = _c.Counter(shard_game(c).split("|", 1)[-1] for c in rows if NFL_Q1_SHAPE(c))
    # this key's games, for the server's log: {game: [slips priced, asked, 1Q / 1H / first TD priced, asked]}
    emit({"type": "done", "games": {g: [g_ok[g], n, q_ok[g], q_all[g]] for g, n in sorted(g_all.items())}, "quoted": len(cands), "priced": len(rows), "seconds": time.time() - t0, "ask_seconds": round(ask_s), "waited_429": round(WAITED[0], 1), "at": time.time()})
    if not a.json:
        rows.sort(key=lambda c: -c["ev"])
        for c in rows[:a.top or None]:
            print(f"{c['ev']:+6.1%}  {c['player'][:28]:28s} {c['label'][:34]:34s} fair {c['fair']:+5d}  Kalshi {c['slip']:+5d} "
                  f"({c['slip_x']:.2f}x, Yes at {c['quote']:.3f})"
                  + ("  ~" if c["rough"] else ""))
        print(f"{len(rows)} of {len(cands)} priced in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
    kalshi_api.tops_say()   # one line where Kalshi books were priced off the top (the feed stale, down, or without the market)
