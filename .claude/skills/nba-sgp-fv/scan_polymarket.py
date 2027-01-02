#!/usr/bin/env python3
"""Polymarket US boards: the Kalshi NBA, NFL, college basketball and college football boards' slips, priced as Polymarket US combos.

  python3 scan_polymarket.py --dry      # the slips it would ask, no price asked (no key needed)
  python3 scan_polymarket.py --list     # what Polymarket lists tonight and how tight its books are (no key needed)
  python3 scan_polymarket.py --check    # is the key accepted? (reads the RFQ user id, asks nothing)
  python3 scan_polymarket.py            # ask them and print the best
  python3 scan_polymarket.py --league nba3 | nba | nbatri | nbaline | nbastk | nbagame | nbaall   # one builder, or nbaall: the NBA scan, every build
  python3 scan_polymarket.py --league nbastk                          # steals or blocks with another of his stats (the Steals + Blocks board)
  python3 scan_polymarket.py --league nfl | nflline | nfltri | nflall  # NFL: props and stacks, a prop + a game line, three legs, all three
  python3 scan_polymarket.py --league cbb                             # college basketball: the Novig CBB board's slips (Kalshi's cfb_candidates)
  python3 scan_polymarket.py --league cfb                             # college football: the Novig CFB board's slips (Kalshi's cfb_candidates)
  python3 scan_polymarket.py --json     # one JSON event per line (server.js: the Polymarket NBA tab)
  python3 scan_polymarket.py --requote  # the one slip given as JSON on stdin, priced again (the page's refresh)

It began as a probe (Max, 11-29: should we look at Polymarket) and is the Polymarket NBA
tab's scanner since 12-1 (make it a board like the Kalshi tabs). Each slip is asked of
Polymarket alone (no other book's parlay price since 12-17: scan_kalshi.no_others).

The slips are scan_kalshi.candidates' own, read off Polymarket's markets in place of
Kalshi's: its props are milestones too ("25+ points" is Over 24.5), listed for points,
rebounds, assists, threes and PRA (no points + rebounds, points + assists or rebounds +
assists, so 5 of the 15 combined-stat pairings). Each leg sits on the milestone beside
Novig's main line and is priced off Novig's book, Polymarket's own and Kalshi's,
by the same rule as the Kalshi boards (scan.two_books), so a row's fair value is the
one the Kalshi board would show wherever the two list the same line. Points milestones
are 5 apart here, as on Kalshi.

Steals + Blocks (--league nbastk; Max, 12-1) is the Kalshi board of that name
(scan_kalshi.stock_candidates) on Polymarket's steals and blocks milestones; it lists
no steals + blocks market, so that leg is Kalshi's and Novig's only. Polymarket's own
books on these are mostly wide once its dust orders are left out (book), so a milestone
with no tight book here takes Kalshi's on the same line (public data, no key), held
inside Polymarket's own bid and ask.

NFL and college basketball (Max, 12-1: add NFL and CBB to Polymarket) are the Kalshi
boards' own slips too (scan_kalshi.nfl_candidates, nflline_candidates,
nfltri_candidates; college basketball since 12-8 cfb_candidates with sport "cbb", the
Novig CBB board's slips, Max: "ONE builder"), built from Polymarket's markets put in the
shape those read Kalshi's in (poly_props, nfl_line_rows, cbb_rows). Polymarket lists the ten
NFL props Kalshi does (scrimmage yards is rush + receiving yards) and the same game
lines; college games have game lines and no props. A market has a long side
and a short one, and a combo leg buys or sells it: an Under, "no touchdown" and the
other team covering are sell legs (SIDE_SELL), where Kalshi takes No. Polymarket lists
one market a spread ("KC +3.5" or "KC -3.5"), so "LAR -3.5" is a sell of "KC +3.5".
An NFL leg is priced like an NBA one (Novig's book, Polymarket's own and
Kalshi's); a college leg off Novig's book on the same line (a team total or first half
too, as on the Novig CBB board), its game found on Novig by its day and both
teams (scan_kalshi.cfb_candidates) and each leg checked against Polymarket's own book
before a price is asked (poly_check). College football (Max, 12-4: "Add cfb everywhere")
is Kalshi's cfb_candidates on Polymarket's games (cfb_rows); college basketball the same
(cbb_rows) since 12-8.

Price: a combo here is an instrument with its own order book, and a request for quote
is how a price is asked. For each slip: create the combo (POST /v1/combos, every leg
SIDE_BUY), send a request for --stake dollars (POST /v1/rfqs), wait --wait seconds,
read the makers' answers (GET /v1/rfqs/quotes?rfqId=), close the request (DELETE
/v1/rfqs/{id}). A maker answers with buyPrice, what a buyer pays a contract; the
lowest is taken. The fee is the combo taker curve on top, a contract at price p:
  p x (1 - p) x [THETA + 0.06 x (1 - p)^3 + 0.60 x p^8],  THETA 0.0695 for every trade sent by API
(docs.polymarket.us/fees; 0.11 to 0.0695 by volume in the app). The p^8 term is new from 1:00 PM ET
Friday 12-11-2026 (CASHOUT_FROM); it is near nothing below 50c and mostly hits cash-outs. Polymarket pays
back 70% of every API taker fee daily through 12-31-2026, but the EV, the stake and the Bet's floor count
the whole fee (Max, 12-10: "No." to counting the rebate): POLY_API_REBATE can put a share of it in. A pass
accepts nothing.

--bet (the Polymarket tab's Bet button; Max, 12-2: go for Polymarket) is the one call that
trades: place() re-prices the slip, asks again and accepts the lowest answer
(PUT /v1/rfqs/{id}/quotes/{quote}/accept, SIDE_BUY) only if it still pays what the row
showed, less 1%, and is above today's fair value. What was bought is read off the
account's position in the combo (GET /v1/portfolio/positions).

Limits (docs.polymarket.us/api-reference/rate-limits, combos/overview): creating
combos and requests share 1 a second, reading quotes is 1 a second, and an account may
create 3,000 new combos a week, reset Monday 00:00 UTC (an existing combo does not count; CAP, kept_back, pause). So a slip is two
seconds of calls: --workers slips are in flight at once so their waits overlap, the
calls themselves stay a second apart. No board has a count of slips (12-8): every slip is
ranked one way (book_util.rank_slips) and asked until the pass's time box (POLY_PASS_MIN) or
its share of the week's new combos is spent.

Every call that asks is signed with the account's API key (polymarket.us/developer):
  POLYMARKET_KEY_ID       the key id
  POLYMARKET_SECRET_KEY   the secret key (base64, shown once when the key is made)
The market data (--dry, --list) is public.
"""
import argparse
import base64
import calendar
import itertools
import json
import math
import os
import re
import statistics
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import keepalive  # noqa: E402  one connection a host, kept open (keepalive.py)

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import hold  # noqa: E402  a pass makes way for a Fetch PM
import quotelog  # noqa: E402  every quote read, for the server to keep
import rules  # noqa: E402  the slip rules every book shares (rules.py)
import depth  # noqa: E402  a book's sides walked to $1,000, and its top (width; 12-10)
from book import Book  # noqa: E402  Polymarket's hooks for the shared builders (book.py, K.use)
import book_util  # noqa: E402  the book-neutral helpers (cut_long, is_line)
import scan_kalshi as K  # noqa: E402  candidates, pick_leg, the queue, a row's math
from scan_kalshi import novig, scan, sgp  # noqa: E402
import nba_builds  # noqa: E402  the NBA builds list

GATEWAY = os.environ.get("POLYMARKET_GATEWAY", "https://gateway.polymarket.us")   # public market data
HOST = os.environ.get("POLYMARKET_HOST", "https://api.polymarket.us")             # signed: combos, requests for quote
TYPES = {"basketball_player_points": "pts", "basketball_player_rebounds": "reb", "basketball_player_assists": "ast",
         "basketball_player_threes": "tpm", "basketball_player_points_rebounds_assists": "pra"}
# Steals and blocks (Max, 12-1: the Steals + Blocks board, scan_kalshi.stock_candidates). Polymarket lists no
# steals + blocks market. Read only for that board (poly_props stocks=True): the other boards' slips are as they were.
STOCK_TYPES = {"basketball_player_steals": "stl", "basketball_player_blocks": "blk"}
# A player's double-double (12-17, Max: "pull all 3 websockets and see if they dont have a match"): listed by
# Polymarket with no line (Yes: he has one), the scanners' "dd" at 0.5 as Kalshi's KXNBA2D. Read by the live feed only
# (poly_live.PROPS), so a board's double-double leg has Polymarket's book in its fair beside Novig's and Kalshi's; the
# Polymarket boards' own builds are as they were.
DD_TYPES = {"basketball_player_double_double": "dd"}
# NFL (Max, 12-1: add NFL and CBB): the props the Kalshi NFL boards read, and the game lines. Scrimmage yards is
# rushing + receiving yards. A team's first-half total is not asked: the Kalshi boards have none.
NFL_TYPES = {"football_player_receptions": "rec", "football_player_receiving_yards": "yds", "football_player_touchdowns": "td",
             "football_player_passing_attempts": "att", "football_player_passing_completions": "cmp",
             "football_player_passing_yards": "pyds", "football_player_passing_touchdowns": "ptd",
             "football_player_rushing_attempts": "car", "football_player_rushing_yards": "ryds",
             "football_player_scrimmage_yards": "rry", "football_player_interceptions_thrown": "int",
             "football_player_longest_reception": "long"}   # his longest reception (Max, 12-29): builds.nfl_longs' slips alone read it
NFL_LINES = {"football_team_full_game_spread": "cover", "football_team_full_game_total": "over",
             "football_team_points_full_game_total": "tt", "football_team_full_game_winner": "win",
             "football_team_first_half_spread": "h1cover", "football_game_first_half_total": "h1over",
             "football_team_first_half_winner": "h1win"}
NFL_CODE = {"WAS": "WSH"}   # Polymarket's team code -> Novig's and the data's
# NHL (Max, 12-9: "Add Polymarket websocket for nhl"): a skater's goals, assists and points ("1+" is the scanners'
# 0.5), and the game lines in the NFL's kinds, read off Polymarket's own listing on 12-9 (nhl-det-nj-2026-12-09: 6
# spreads, 8 totals, 12 team totals and one winner a game; the winner counts overtime and the shootout, its
# regulation winner is another market and is not read). Its team codes are Novig's (LAK, NJD, SJS, TBL), so they go
# through scan.NHL_TEAM to the data's, which are Kalshi's. No Polymarket NHL board: these are for the live feed
# (poly_live.py), so an NHL leg's fair value has Polymarket's book in it (game_lines.feed_lines, live_books.find).
NHL_TYPES = {"hockey_player_goals": "g", "hockey_player_assists": "ast", "hockey_player_points": "pts"}
NHL_LINES = {"hockey_team_full_game_spread": "cover", "hockey_team_full_game_total": "over",
             "hockey_team_total_goals": "tt", "hockey_team_full_game_winner": "win"}
# NBA game lines (game_lines.py), in the NFL's kinds, and Polymarket's NBA codes -> Novig's: from the one key every
# book's wording is matched on (line_key.json). The first-half winner is left out: it has a draw market, so its Yes is
# not Novig's first-half moneyline.
_KEY = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "line_key.json")))
NBA_LINES = _KEY["books"]["polymarket"]
NBA_CODE = {a: c for c, t in _KEY["teams"].items() for a in t["also"] if a.isupper() and a != c}
# College basketball (12-8: the Novig CBB board's slips, Kalshi's cfb_candidates with sport "cbb"; before, a spread with
# the total): the game's spread and total, as read since 12-1, and the other basketball game lines Polymarket names the
# same way on its NBA games (line_key.json): a team's total and the first half's spread and total, which the CBB board's
# team-total and first-half slips need, and the winner. A college game Polymarket lists none of those on gives none of
# those slips. The first-half winner is left out, as on the NBA (it has a draw).
CBB_LINES = {"basketball_team_full_game_winner": "ml", "basketball_team_full_game_spread": "cover",
             "basketball_team_full_game_total": "tot", "basketball_team_total_points": "tt",
             "basketball_team_first_half_spread": "h1cover", "basketball_team_first_half_total": "h1tot",
             "basketball_team_first_half_winner": "h1win",   # a team's Yes; a tied half (a draw) loses it: three-way (12-9)
             # the race to X points (Max, 12-9: "lets model this on Poly."): priced by the race model (scan.race_legs,
             # race.py), on power-conference games only (builds.RACE_CONFERENCES)
             "basketball_game_race_to_points": "race"}
AHEAD_S = {"nfl": 8 * 86400, "cbb": 36 * 3600, "cfb": 60 * 86400, "nhl": 48 * 3600}   # games starting within this are read (a college basketball slate is 100+ games a day)
# CFB: the whole bowl season, through the title game (Max, 12-7: "It's bowl season. So open it all the way up"). It was 8 days.
COLLEGE = ("cbb", "cfb")   # boards whose legs keep Novig's fair value, checked against Polymarket's own book (poly_check)
INV = "~"             # ends the id of a row whose Yes is the market's short side (see lines_of): a sell leg in the combo
THETA = 0.0695        # the taker coefficient for a trade sent by API
TAIL = 0.06           # the combo curve's second term, x (1 - p)^4
# The combo curve's third term, 0.60 x p^8 x p x (1 - p), from 1:00 PM ET Friday 12-11-2026 (18:00 UTC; the
# "Combos Cash-Out Taker Fee Update" email and docs.polymarket.us/fees, "Upcoming combo taker fee change"). Every
# combo taker fill, buy or sell, every tier. Per 100 contracts: +$0.06 at 50c, +$0.73 at 70c, +$2.32 at 90c.
CASHOUT = 0.60
CASHOUT_FROM = calendar.timegm((2026, 12, 11, 18, 0, 0))
# The API taker rebate: 70% of every taker fee sent by API, combos and this new term included, paid back daily,
# from 12:01 AM ET 11-21-2026 "through December 31, 2026" (docs.polymarket.us/fees, "70% taker rebates for API
# traders"). Every Bet here goes by API, but the rebate is not counted (Max, 12-10, asked whether to: "No."): the
# price is on the whole fee. POLY_API_REBATE (a share, e.g. 0.7) puts it in, whatever the date. REBATE is what is
# counted with no variable set, and only until REBATE_UNTIL (midnight ET going into 1-1-2027, when the program ends).
REBATE = 0.0
REBATE_UNTIL = calendar.timegm((2027, 1, 1, 5, 0, 0))
POST_S = 1.05         # between two creating calls (combos and requests share 1 a second)
READ_S = 1.05         # between two reads of quotes
REFUSED_AFTER = 3     # this many 401 / 403 answers with no price at all: stop
SEEN = {}
# The boards (server.js: the Polymarket NBA tab): Points + Threes alone, the other pairs with teammates and
# combined stats, three legs on the high scorers, the best players with a game line, steals + blocks, game lines.
# --league nbaall is the NBA scan: every build in one pass (12-4; until then Points + Threes, the pairs, game lines).
# NFL: one team's props and stacks, a prop with a game line, three legs (the Kalshi NFL boards); --league nflall
# prices all three. CBB: a game's spread with its total.
BOARDS = ("nba3", "nba", "nbatri", "nbaline", "nbastk", "nbagame", "nfl", "nflline", "nfltri", "nflq1", "cbb", "cfb")
# nbaall is the NBA scan: every build (scan_kalshi.ONE_BOARD, nba_builds), ranked best expected value first (Max, 12-4:
# "Well prob have to skip some for poly. I only have 3k right now").
# The NFL 1Q / 1H board (nflq1) asks nothing on Polymarket since 12-15 (Max, "Can we study plays that are never EV?",
# then "Go." on the list): 837 slips in the 30 days, 3 at +3%, -14% EV on average. Kalshi's (144 plays, 94 at +8%) stays.
NFLQ1_ON = os.environ.get("POLY_NFLQ1") == "1"
GROUPS = {"nbaall": ("nba3", "nba", "nbatri", "nbaline", "nbastk", "nbagame"), "nflall": ("nfl", "nflline", "nfltri", "nflq1")}
# No board's own count since 12-8 (Max: "I want as many slips as possible on every board"; it was 120 a board, 80 on
# the three-leg boards and Steals + Blocks, 300 game lines, 400 1Q / 1H, and 100 new NBA slips a pass): every slip goes
# to the one queue (scan_kalshi.queue), new combos paced over the week (new_allowed) and the pass time-boxed
# (rules.BUDGETS POLY_PASS_MIN). The week's allowance still holds: near 3,000 an Auto-scan pass asks only combos it has
# made before (kept_back).
OFF_BOOK = K.OFF_BOOK   # a leg's fair value this far outside Polymarket's own bid and ask is not that market's (poly_check)

kalshi_props = K.kalshi_props   # Kalshi's own, kept for its double-doubles, steals and blocks before candidates() is pointed at Polymarket's


class Refused(Exception):
    """Polymarket answered a signed call with 401 or 403."""


_KEY = None


def _signer():
    """(key id, sign(bytes) -> bytes) from the environment, or SystemExit saying what is missing."""
    global _KEY
    if _KEY:
        return _KEY
    kid, sec = os.environ.get("POLYMARKET_KEY_ID", "").strip(), os.environ.get("POLYMARKET_SECRET_KEY", "").strip().strip('"')
    if not kid or not sec:
        raise SystemExit("Polymarket key not set: POLYMARKET_KEY_ID and POLYMARKET_SECRET_KEY (made at polymarket.us/developer).")
    try:
        from cryptography.hazmat.primitives.asymmetric import ed25519
    except ImportError:
        raise SystemExit("The Python package 'cryptography' is missing (requirements.txt).")
    try:
        raw = base64.b64decode(sec + "=" * (-len(sec) % 4))
        key = ed25519.Ed25519PrivateKey.from_private_bytes(raw[:32])   # a 64-byte key is the 32-byte seed and the public key
    except Exception as e:  # noqa: BLE001  whatever the parser says, the cause is the pasted text
        raise SystemExit(f"POLYMARKET_SECRET_KEY could not be read as a key ({type(e).__name__}). Paste the secret key as shown when the key was made.")
    _KEY = (kid, key.sign)
    return _KEY


def call(method, path, body=None, query=None, signed=True, retry=True, patient=True):
    """(status, parsed JSON or {}) for one call: signed ones to the trading API,
    the rest to the public gateway. 429 and dropped connections are retried;
    401 / 403 on a signed call raise Refused. retry=False (an acceptance): a
    dropped connection is not sent again, since the first may have been taken;
    it comes back as status 0. A 429 is still retried: it was not taken."""
    url = (HOST if signed else GATEWAY) + path + ("?" + urllib.parse.urlencode(query) if query else "")
    data = json.dumps(body).encode() if body is not None else None
    for attempt in range(6):
        hold.wait()   # a pass makes way for a Fetch PM (hold.py)
        headers = {"Accept": "application/json", "User-Agent": "nba-sgp-fv"}
        if data is not None:
            headers["Content-Type"] = "application/json"
        if signed:
            kid, sign = _signer()
            ts = str(int(time.time() * 1000))
            # the signed text: timestamp + method + path, without the query string (as the exchange's own SDK signs)
            headers.update({"X-PM-Access-Key": kid, "X-PM-Timestamp": ts,
                            "X-PM-Signature": base64.b64encode(sign((ts + method + path).encode())).decode()})
        try:
            with keepalive.urlopen(urllib.request.Request(url, data=data, headers=headers, method=method), timeout=30) as r:
                raw = r.read()
                try:
                    return r.status, (json.loads(raw) if raw else {})
                except ValueError:   # a 2xx whose body is not JSON: the status stands, with nothing read from the body
                    return r.status, {}
        except urllib.error.HTTPError as e:
            raw = e.read().decode(errors="replace")
            try:
                err = json.loads(raw)
            except ValueError:
                err = {"message": raw[:200]}
            if not isinstance(err, dict):
                err = {"message": str(err)[:200]}
            if isinstance(err.get("error"), dict):   # {"error": {"message": ...}}: the inner answer is the error
                err = err["error"]
            elif err.get("error") is not None and not err.get("message"):   # {"error": "some text"}: the text is the message
                err["message"] = str(err["error"])[:200]
            if e.code == 429 and attempt < 5 and patient:   # (patient=False: a 429 is the answer, at once)
                try:   # Retry-After in seconds, 20 at most; a date, or none: the usual wait
                    wait = min(20.0, max(0.0, float(e.headers.get("Retry-After") or "")))
                except (TypeError, ValueError):
                    wait = 1 + 2 ** attempt
                time.sleep(wait)
                continue
            if signed and e.code in (401, 403):
                raise Refused(f"{e.code} {err.get('message') or err.get('error') or ''}".strip())
            return e.code, err
        except OSError:
            if attempt == 5 or not retry:
                return 0, {"message": "unreachable"}
            time.sleep(2 + 2 * attempt)
    return 429, {"message": "too many requests"}


def _px(q):
    try:
        return float((q or {}).get("value"))
    except (TypeError, ValueError):
        return None


def _ms(s):
    return calendar.timegm(time.strptime(s[:19], "%Y-%m-%dT%H:%M:%S")) * 1000


def _open(m):
    return not m.get("closed") and m.get("active") and m.get("status") == "MARKET_STATUS_OPEN" and m.get("comboEnabled")


_EVENTS = {}
GAMES_UNREAD = {}   # league -> the slugs of its games events() could not read on its last read (a 429 on one game)


def events(league, before=None, workers=4, gap=0.0, fresh=False):
    """[(start ms, slug, the event with its markets)] for the league's games that have not started,
    soonest first. One read of each a run. No key needed. poly_live reads the games one at a time, `gap` s apart
    (workers=1): its read every two minutes must leave room in the 25 a second Polymarket allows an address.
    The live feed's read of them where that is fresh (book_lists; Max, 12-8: "not best practice to keep asking for
    full market list every time"), else REST. fresh: REST whatever (the feed's own read)."""
    if league in _EVENTS and not fresh:
        return _EVENTS[league]
    if not fresh:
        import book_lists
        saved = book_lists.load("polymarket", league)
        if saved is not None:
            now = time.time() * 1000
            got = [(x[0], x[1], x[2]) for x in saved if isinstance(x, list) and len(x) == 3 and x[0] > now
                   and not (before and x[0] >= before) and not (league in AHEAD_S and x[0] > now + AHEAD_S[league] * 1000)]
            _EVENTS[league] = sorted(got, key=lambda x: (x[0], x[1]))
            return _EVENTS[league]
    st, d = call("GET", f"/v2/leagues/{league}/events", query={"limit": 250}, signed=False)
    if st != 200:
        raise SystemExit(f"Polymarket's {league.upper()} games could not be read: {st} {d.get('message') or ''}".strip())
    now, want = time.time() * 1000, []
    for ev in d.get("events") or []:
        try:
            starts = _ms(ev.get("startTime") or ev["startDate"])
        except (KeyError, TypeError, ValueError):
            continue
        if starts <= now or (before and starts >= before) or ev.get("closed") or ev.get("live"):
            continue
        if league in AHEAD_S and starts > now + AHEAD_S[league] * 1000:
            continue
        want.append((starts, ev["slug"]))

    failed = []

    def one(x):
        # One game that can't be read is left out of the pass, not the end of it (it used to raise from
        # inside pool.map and take every other game with it).
        if gap:
            time.sleep(gap)
        st, e = call("GET", f"/v1/events/slug/{x[1]}", signed=False)
        if st != 200 or not isinstance(e, dict):
            failed.append(f"{x[1]}: {st} {e.get('message') or '' if isinstance(e, dict) else ''}".strip())
            return None
        return x[0], x[1], e.get("event", e)
    import concurrent.futures
    with concurrent.futures.ThreadPoolExecutor(workers) as pool:
        got = [x for x in pool.map(one, sorted(want)) if x]
    SEEN[league + "_unread"] = len(failed)
    GAMES_UNREAD[league] = {x[1] for x in want} - {x[1] for x in got}   # the games not read this time (poly_live keeps their markets)
    if want and not got:
        raise SystemExit(f"Polymarket's {league.upper()} games could not be read, not one of {len(want)} ({failed[0] if failed else 'no answer'})")
    _EVENTS[league] = got
    return _EVENTS[league]


def _code(league, t):
    c = (t.get("displayAbbreviation") or t.get("abbreviation") or "").upper()
    return NFL_CODE.get(c, c) if league == "nfl" else scan.NHL_TEAM.get(c, c) if league == "nhl" else c


def poly_props(before=None, series=None, sizes=True, league="nba", stocks=False):
    """Polymarket's open NBA (or, league "nfl", NFL) player props on games that have not started, in the
    shape of scan_kalshi.kalshi_props: {normalised player name: {"name", "team",
    "starts" (ms), "game", "stats": {stat: [{"line", "ticker", "event", "bid",
    "ask", "size"}]}}}. "ticker" is the market's slug, the symbol a combo leg
    names. No key needed. series: accepted for candidates(), not used.
    sizes: read the book of each market whose bid and ask are inside the
    widest spread a leg is read from, for its bid and ask without the dust
    (book) and the shares on the thinner of them.
    An NFL player's "team" is Kalshi's code for it, as scan_kalshi.nfl_on_team reads it.
    stocks: his steals and blocks markets too (the Steals + Blocks board)."""
    types, out = NFL_TYPES if league == "nfl" else dict(TYPES, **STOCK_TYPES) if stocks else TYPES, {}
    back = {v: k for k, v in K.NFL_TEAM.items()}
    for starts, slug, e in events(league, before):
        teams = {t.get("id"): _code(league, t) for t in e.get("teams") or []}
        for m in e.get("markets") or []:
            stat, md = types.get(m.get("sportsMarketType")), m.get("metadata") or {}
            if not stat or not _open(m):
                continue
            try:
                line, name = float(m["line"]) - 0.5, md["playerName"]
            except (KeyError, TypeError, ValueError):
                continue
            bid, ask = _px(m.get("bestBidQuote")), _px(m.get("bestAskQuote"))
            team = teams.get(md.get("teamId"), "")
            # One game a player, the soonest to start (events() lists them soonest first; the starts are compared
            # all the same): a leg from tomorrow's game is never put beside one from tonight's.
            who = out.get(novig.norm(name))
            if who and who["game"] != slug and who["starts"] <= starts:
                continue
            if not who or who["game"] != slug:
                who = out[novig.norm(name)] = {"name": name, "team": back.get(team, team) if league == "nfl" else team,
                                               "starts": starts, "game": slug, "stats": {}}
            # bid 0 / ask 1 where a side is empty: no book to scan.two_books, as an unquoted Kalshi market reads
            who["stats"].setdefault(stat, []).append({"line": line, "ticker": m["slug"], "event": slug,
                                                      "bid": bid or 0.0, "ask": ask or 1.0, "size": None,
                                                      "who": (name, stat, line),   # the line's name, as Kalshi's (scan.two_books: the other exchanges' books on it)
                                                      "book": "polymarket", "sport": league})   # whose book, for two_books
    if sizes:
        # the listing's quote may be dust: each tight market's book, read BOOK_WORKERS at a time and kept for the
        # run (12-3: one at a time, a full slate's ~2,700 books took minutes, read twice with the Steals + Blocks
        # board, and the page sat on "reading lines")
        want = [k for who in out.values() for ks in who["stats"].values() for k in ks
                if 0 < k["bid"] < k["ask"] < 1 and k["ask"] - k["bid"] <= SEEN.get("spread", scan.KALSHI["spread"]) + 1e-9]
        todo = list({k["ticker"] for k in want} - set(_BOOKS))
        if todo:
            from concurrent.futures import ThreadPoolExecutor
            with ThreadPoolExecutor(BOOK_WORKERS) as ex:
                _BOOKS.update(zip(todo, ex.map(book, todo)))
        for k in want:
            k["bid"], k["ask"], k["size"] = _BOOKS[k["ticker"]]
    SEEN[league] = len(out)
    return out


def _row(m, slug, line=0.0, inv=False, **more):
    """A market as a row of scan_kalshi's game-line boards. inv: the row's Yes is the market's short side
    (the other team covering or winning), so its bid and ask are the market's turned round and its id ends INV."""
    bid, ask, size = quote(m, SEEN.get("spread", scan.KALSHI["spread"]))
    if inv:
        bid, ask = depth.flip(bid, ask)
    return dict({"line": line, "ticker": m["slug"] + (INV if inv else ""), "event": slug, "bid": bid, "ask": ask, "size": size}, **more)


def _long(m, teams):
    """(the team a spread or winner market's long side is on, the other team), or None."""
    side = next((x for x in m.get("marketSides") or [] if x.get("long")), None)
    t = (side or {}).get("team") or {}
    if t.get("id") not in teams or len(teams) != 2:
        return None
    return t["id"], next(i for i in teams if i != t["id"])


def nfl_line_rows(a, ids_only=False, league="nfl", leave=()):
    """Polymarket's NFL game lines (league "nba", "nhl": that league's) in the shape of scan_kalshi.nfl_game_rows: {the game's slug: {"starts",
    kind: [row]}}. Polymarket lists one market a spread, "KC +3.5" or "KC -3.5", and one for the winner:
    Kalshi's row is "team wins by over line" and "team wins", so "KC +3.5" is the row "LAR wins by over 3.5"
    with Yes on the market's short side, and the winner market is a row for each team (_row, inv).
    ids_only: the listing's bid and ask, no order book read (a caller that only wants the markets' ids:
    the book reads are one a market, over a minute for a week's games).
    leave: kinds not read (Polymarket's own NBA board leaves the first quarter's: it builds no slip on them, and each
    is a book read; the other books' boards read them for the fair value, game_lines._read)."""
    global _NOBOOK
    _NOBOOK, games = ids_only, {}
    try:
        return _nfl_line_rows(a, games, league, leave)
    finally:
        _NOBOOK = False


_NOBOOK = False


UNKEYED = {}   # an NBA market's sportsMarketType the key has no kind for -> times seen (game_lines.py --cover)


def _nfl_line_rows(a, games, league="nfl", leave=()):
    kinds = NBA_LINES if league == "nba" else NHL_LINES if league == "nhl" else NFL_LINES
    for starts, slug, e in events(league, a.before):
        teams = {t.get("id"): (NBA_CODE.get(_code(league, t), _code(league, t)) if league == "nba" else _code(league, t))
                 for t in e.get("teams") or []}
        g = games.setdefault(slug, {"starts": starts})
        for m in e.get("markets") or []:
            kind, md = kinds.get(m.get("sportsMarketType")), m.get("metadata") or {}
            if not kind and league == "nba" and _open(m):
                UNKEYED[m.get("sportsMarketType")] = UNKEYED.get(m.get("sportsMarketType"), 0) + 1
            if not kind or kind in leave or not _open(m):
                continue
            try:
                line = float(m["line"]) if m.get("line") is not None else 0.0
            except (TypeError, ValueError):
                continue
            if kind.endswith("cover"):
                lt = _long(m, teams)
                if lt and line:
                    g.setdefault(kind, []).append(_row(m, slug, abs(line), line > 0, team=teams[lt[0] if line < 0 else lt[1]]))
            elif kind == "win":
                lt = _long(m, teams)
                if lt:
                    g.setdefault(kind, []).extend([_row(m, slug, team=teams[lt[0]]), _row(m, slug, inv=True, team=teams[lt[1]])])
            # h1tt: a team's first-half points (12-17). q1win: a team's Yes, a tie loses, as Kalshi's (12-20; the tie's
            # own market has no team and is left)
            elif kind in ("tt", "h1win", "h1tt", "q1win"):
                if md.get("teamId") in teams:
                    g.setdefault(kind, []).append(_row(m, slug, line, team=teams[md["teamId"]]))
            else:
                g.setdefault(kind, []).append(_row(m, slug, line))
    return games


Q1_TYPES = {"football_team_first_quarter_winner": "q1win", "football_team_first_half_winner": "h1win",
            "football_team_full_game_winner": "ml",   # the game's winner, with the first half's (12-9)
            "football_game_first_touchdown": "ftd", "football_team_first_quarter_spread": "q1cov",
            "football_team_first_half_spread": "h1cov", "football_game_first_quarter_total": "q1tot",
            "football_game_first_half_total": "h1tot", "football_team_first_half_total": "h1tt",
            # the other quarters, the second half and a team's game lines (Max, 12-7, Polymarket's NFL page: "here are all
            # the props on poly"); the second half and the team's lines count overtime
            **{f"football_team_{w}_quarter_winner": f"q{k}win" for k, w in ((2, "second"), (3, "third"), (4, "fourth"))},
            **{f"football_team_{w}_quarter_spread": f"q{k}cov" for k, w in ((2, "second"), (3, "third"), (4, "fourth"))},
            **{f"football_game_{w}_quarter_total": f"q{k}tot" for k, w in ((2, "second"), (3, "third"), (4, "fourth"))},
            "football_team_second_half_winner": "h2win", "football_team_second_half_spread": "h2cov",
            "football_game_second_half_total": "h2tot", "football_team_second_half_total": "h2tt",
            "football_team_points_full_game_total": "tt", "football_team_total_touchdowns": "tds",
            "football_team_total_offensive_yards": "oyds", "football_team_total_field_goals_made": "fgs"}


def poly_q1_rows(a):
    """Polymarket's NFL quarter and half markets (Q1_TYPES) on games that have not started, in the shape of
    scan_kalshi.kalshi_q1_rows: {the game's slug: {"starts", kind: {key: row}}}. A winner's tie and the first
    touchdown's "neither team" name no team (TIE, NONE). A spread market ("DAL +3.5") is the row "SEA wins by over
    3.5" with Yes on its short side, as nfl_line_rows reads it. The order books of the markets whose listing is
    tight are read BOOK_WORKERS at a time. Public, no key (also read by Kalshi's scan for a second price)."""
    games, want = {}, []
    for starts, slug, e in events("nfl", a.before):
        teams = {t.get("id"): _code("nfl", t) for t in e.get("teams") or []}
        g = games.setdefault(slug, {"starts": starts})
        for m in e.get("markets") or []:
            kind = Q1_TYPES.get(m.get("sportsMarketType"))
            if not kind or not _open(m):
                continue
            tid = (m.get("metadata") or {}).get("teamId")
            try:
                line = float(m["line"]) if m.get("line") is not None else 0.0
            except (TypeError, ValueError):
                continue
            inv = False
            if kind == "ml":   # one market, long one team: a row for each (the other on its short side)
                lt = _long(m, teams)
                if lt:
                    want.append((g, kind, teams[lt[0]], m, slug, False))
                    want.append((g, kind, teams[lt[1]], m, slug, True))
                continue
            if kind in K.NFL_Q1_THREE:
                key = teams.get(tid) if tid is not None else ("TIE" if kind != "ftd" else "NONE")
            elif kind in K.NFL_Q1_TOTAL:
                key = line
            elif kind in K.NFL_Q1_POINTS:
                key = (teams[tid], line) if tid in teams else None
            else:   # a spread: the row is "team wins by over |line|"
                lt = _long(m, teams)
                key = (teams[lt[0] if line < 0 else lt[1]], abs(line)) if lt and line else None
                inv = line > 0
            if key:
                want.append((g, kind, key, m, slug, inv))
    # each market's bid and ask off its book without the dust where its listing is tight (quote), read at once
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(BOOK_WORKERS) as ex:
        rows = list(ex.map(lambda w: _row(w[3], w[4], inv=w[5]), want))
    for (g, kind, key, _, _, _), r in zip(want, rows):
        g.setdefault(kind, {})[key] = r
    return games


def cbb_rows(a):
    """Polymarket's college basketball games in the shape of scan_kalshi.cfb_games (cfb_rows' own, on CBB_LINES):
    the CBB board (scan_kalshi.cfb_candidates with sport "cbb") reads them as BOOK.cbb_games."""
    return cfb_rows(a, "cbb")


# College football (Max, 12-4: "Add cfb everywhere"): the kinds scan_kalshi.cfb_candidates asks, off the NFL's market types.
# A team's first-half total and the first-half winner are left out: Kalshi's college board asks neither (the winner has a draw).
CFB_LINES = {"football_team_full_game_winner": "ml", "football_team_full_game_spread": "cover",
             "football_team_full_game_total": "tot", "football_team_points_full_game_total": "tt",
             "football_team_first_half_spread": "h1cover", "football_game_first_half_total": "h1tot",
             "football_team_first_half_winner": "h1win",   # three-way, as the NFL's (poly_q1_rows)
             "football_team_first_half_total": "h1tt"}   # a team's first-half points (12-17; the NFL's Q1_TYPES reads it alike)


def cfb_rows(a, sport="cfb"):
    """Polymarket's college football games in the shape of scan_kalshi.cfb_games: {slug: {"day" (US Eastern),
    "teams" {code: name}, "mk" {(kind, team code, line): {"ticker", "event"}}}}. Kalshi's rows are "X wins",
    "X wins by over 7.5", "Over 50.5", "X over 24.5": Polymarket's winner market is a row for each team, and a
    spread "X +7.5" is the row "the other team wins by over 7.5" on the market's short side (_row, inv), as
    nfl_line_rows makes them. The college board's fair values are Novig's, so no book is read here.
    sport "cbb": college basketball's games, on CBB_LINES (cbb_rows)."""
    games, kinds = {}, CBB_LINES if sport == "cbb" else CFB_LINES
    for starts, slug, e in events(sport, a.before):
        teams = {t.get("id"): (_code(sport, t), t.get("name") or "") for t in e.get("teams") or []}
        if len(teams) != 2 or not all(c and n for c, n in teams.values()):
            continue
        day = time.strftime("%y%b%d", time.gmtime(starts / 1000 - 5 * 3600)).upper()
        g = {"day": day, "starts": starts, "teams": dict(teams.values()), "mk": {},
             "conf": {c: t.get("conference") for t in e.get("teams") or [] for c in [_code(sport, t)] if c}}   # builds.RACE_CONFERENCES
        for m in e.get("markets") or []:
            kind, md = kinds.get(m.get("sportsMarketType")), m.get("metadata") or {}
            if not kind or not _open(m):
                continue
            try:
                line = float(m["line"]) if m.get("line") is not None else 0.0
            except (TypeError, ValueError):
                continue
            row = lambda inv=False: {"ticker": m["slug"] + (INV if inv else ""), "event": slug}   # noqa: E731
            if kind == "race":
                x = race_x(m)
                if not x:
                    continue
                if md.get("teamId") in teams:   # a market for one team: Yes, it gets there first
                    g["mk"][("race", teams[md["teamId"]][0], x)] = row()
                else:   # one market for the two teams, as the winner's: the long side's team, the short side's
                    lt = _long(m, teams)
                    if lt:
                        g["mk"][("race", teams[lt[0]][0], x)] = row()
                        g["mk"][("race", teams[lt[1]][0], x)] = row(True)
            elif kind == "ml":
                lt = _long(m, teams)
                if lt:
                    g["mk"][("ml", teams[lt[0]][0], 0.0)] = row()
                    g["mk"][("ml", teams[lt[1]][0], 0.0)] = row(True)
            elif kind.endswith("cover"):
                lt = _long(m, teams)
                if lt and line:
                    g["mk"][(kind, teams[lt[0] if line < 0 else lt[1]][0], abs(line))] = row(line > 0)
            elif kind in ("tt", "h1tt"):
                if md.get("teamId") in teams:
                    g["mk"][(kind, teams[md["teamId"]][0], line)] = row()
            elif kind == "h1win":   # one market a team, its Yes the team winning the half (a draw loses it)
                if md.get("teamId") in teams:
                    g["mk"][("h1win", teams[md["teamId"]][0], 0.0)] = row()
            else:
                g["mk"][(kind, None, line)] = row()
        games[slug] = g
    SEEN[sport] = len(games)
    return games


def race_x(m):
    """The X of a race-to-X-points market: its line, else the number in "Race to 20" in its question or title. None
    where neither says."""
    try:
        if m.get("line") is not None and float(m["line"]) > 0:
            return float(m["line"])
    except (TypeError, ValueError):
        pass
    import re
    for k in ("question", "title", "groupItemTitle", "slug"):
        got = re.search(r"race[ -]to[ -](\d+)", str(m.get(k) or ""), re.I)
        if got:
            return float(got.group(1))
    return None


DUST = 10.0   # an order under this many shares is not a quote (book)
BOOK_WORKERS = 16   # poly_props: books read at once (public gateway; 16 drew no 429 on 600 reads, 12-3)
_BOOKS = {}   # poly_props: slug -> book(slug), one read a run


# The books book() could not read and gave back as empty (not strict): a 429 or a network error then reads as a
# market with no orders, and Polymarket's book is off the leg with no word. "n": how many this run; "st": by the
# answer's status. unread_say() says it once, at the end of the run (12-19).
BOOKS_UNREAD = {"n": 0, "st": {}}


def unread_say():
    """One stderr line where any book could not be read this run. Nothing is priced off it."""
    if BOOKS_UNREAD["n"]:
        by = ", ".join(f"{n} with {st if st else 'no answer'}" for st, n in sorted(BOOKS_UNREAD["st"].items(), key=lambda kv: -kv[1]))
        print(f"polymarket: {BOOKS_UNREAD['n']} book{'' if BOOKS_UNREAD['n'] == 1 else 's'} could not be read ({by}): "
              "each was taken as an empty book, so its leg was priced without Polymarket's", file=sys.stderr, flush=True)


def book(slug, strict=False):
    """A market's (bid, ask, shares on the thinner of the two), read off its order book with every order
    under DUST shares left out: bid 0.0 or ask 1.0 where a side has no other order, the shares None then.
    (0.0, 1.0, None) when the book can't be read, or with strict None (a caller that holds a fair value
    inside the bid and ask must not take an unread book for an empty one). The listing's bestBidQuote and bestAskQuote count
    orders of a hundredth of a share, which sit a cent apart on markets no one quotes (Max, 12-1: Simons
    4+ assists read +102 off 0.02 shares at 49 / 50, the real orders 1 bid and 50 offered, the books
    +480; the slip showed +74%)."""
    try:   # the live feed's book, a second old, with the same dust left out (live_books; Max, 12-8)
        import live_books
        q = live_books.book("polymarket", slug)
    except Exception:  # noqa: BLE001  REST, as before
        q = None
    if q:
        return q
    st, d = call("GET", f"/v1/markets/{slug}/book", signed=False)
    md = d.get("marketData") if st == 200 and isinstance(d, dict) else None
    if not md:
        # An unread book (a 429, a network error: not a 200 with no book in it) goes back as an empty one: counted, and
        # said at the end of the run (unread_say).
        if not strict and st != 200:
            BOOKS_UNREAD["n"] += 1
            BOOKS_UNREAD["st"][st] = BOOKS_UNREAD["st"].get(st, 0) + 1
        return None if strict else (0.0, 1.0, None)
    def side(rows, best):
        try:
            real = [(float(x["px"]["value"]), float(x["qty"])) for x in rows or []]
        except (ValueError, KeyError, TypeError):
            return None
        real = [x for x in real if x[1] >= DUST and 0 < x[0] < 1]
        return best(real) if real else None
    b, o = side(md.get("bids"), max), side(md.get("offers"), min)
    if quotelog.ON:   # (the top of the book, as read: what the blend's weights are fitted from)
        _pq(slug, b, o, md)
    # each side walked to LEG_DEPTH_USD ($1,000) and averaged, as the live feed reads it (depth.poly; Max, 12-10)
    import depth
    return depth.poly(md, DUST)


_META = {}   # slug -> the market as listed (quote), for the quote log's player, stat and line


def _pq(slug, b, o, md):
    """A Polymarket book read, into the quote log (quotelog): best bid and ask without the dust, and the shares
    at each of those prices (all the orders there, not the one)."""
    def at(rows, px):
        try:
            return round(sum(float(x["qty"]) for x in rows or [] if abs(float(x["px"]["value"]) - px) < 1e-9), 2)
        except (ValueError, KeyError, TypeError):
            return None
    m = _META.get(slug) or _MKT.get(slug) or {}
    md_ = m.get("metadata") or {}
    stat = dict(TYPES, **STOCK_TYPES, **NFL_TYPES).get(m.get("sportsMarketType")) or m.get("sportsMarketType") or ""
    try:
        line = float(m["line"]) - 0.5 if stat in dict(TYPES, **STOCK_TYPES, **NFL_TYPES).values() else float(m["line"])
    except (KeyError, TypeError, ValueError):
        line = None
    quotelog.note("polymarket", md_.get("playerName") or m.get("question") or "", stat, line,
                  b[0] if b else None, o[0] if o else None, at(md.get("bids"), b[0]) if b else None,
                  at(md.get("offers"), o[0]) if o else None, m.get("volume"), m.get("openInterest"), slug)


def quote(m, spread):
    """(bid, ask, shares) of a listed market: its listing's best bid and ask where they are wider than
    spread or a side is empty (no leg is priced off those, and the real orders are no tighter), else
    its order book's without the dust (book). The listing's count the dust, so they are not the bounds
    to hold a fair value inside or to check one against: firm() for that."""
    if m.get("slug"):
        _META[m["slug"]] = m
    bid, ask = _px(m.get("bestBidQuote")) or 0.0, _px(m.get("bestAskQuote")) or 1.0
    if 0 < bid < ask < 1 and ask - bid <= spread + 1e-9 and not _NOBOOK:
        return book(m["slug"])
    return bid, ask, None


def firm(m, slug=None):
    """(bid, ask, shares) of a listed market off its order book without the dust, whatever its listing
    says, or None when the book can't be read: the bid and ask a leg's fair value is held inside
    (reprice, reprice_nfl) or checked against (poly_check). One read of the book, which quote() makes
    already for a market whose listing is tight; so the one more is for a leg being held or checked."""
    return book(m.get("slug") or slug, strict=True)


def fee(p, at=None):
    """The combo taker fee charged on one contract bought at p, at time `at` (now when None): the whole curve,
    before the rebate. The p^8 term counts from CASHOUT_FROM."""
    f = p * (THETA * (1 - p) + TAIL * (1 - p) ** 4)
    if (time.time() if at is None else at) >= CASHOUT_FROM:
        f += CASHOUT * p ** 8 * p * (1 - p)
    return f


def rebate(at=None):
    """The share of a taker fee counted as paid back (the API rebate): POLY_API_REBATE when set, else REBATE (0) until
    REBATE_UNTIL."""
    v = os.environ.get("POLY_API_REBATE", "").strip()
    if v:
        try:
            return min(1.0, max(0.0, float(v)))
        except ValueError:
            pass
    return REBATE if (time.time() if at is None else at) < REBATE_UNTIL else 0.0


def net_fee(p, at=None):
    """The fee less the rebate counted (none unless POLY_API_REBATE): the EV, the stake and the Bet's floor are on this."""
    return fee(p, at) * (1 - rebate(at))


def slip_x(p, at=None):
    """What $1 pays on a combo bought at p a contract: 1 / (price + fee), less any rebate counted."""
    return 1 / (p + net_fee(p, at))


_last = {"post": 0.0, "read": 0.0}
_pace_lock = threading.Lock()


def _pace(kind, gap):
    """Wait for this call's turn: calls of one kind go out `gap` apart, whichever worker makes them."""
    with _pace_lock:
        at = max(time.time(), _last[kind] + gap)
        _last[kind] = at
    time.sleep(max(0.0, at - time.time()))


# Polymarket's weekly allowance of new combos (Max, 12-6, his own app's "Quote failed" on a new two-leg combo: "That's
# for sure it"; "Let's stick to 3,000"). docs.polymarket.us: 3,000 new combo instruments a week a participant (the
# Combos overview; its Create Combo page says 1,000), reset Monday 00:00 UTC; asking for a combo that already exists
# costs none. Past it, the create answers 429 ("The server was unable to process your request") however long one
# waits. So:
#   - Auto-scan's passes keep the week's last NV_POLY_ROOM for Fetch PM and Max's own bets in the app: past CAP - room
#     they price only slips whose combo they have had before (known()), and make no new one (kept_back).
#   - Once Polymarket turns a new combo away like that (WEEK_FULL), the scans pause new combos until Monday 00:00 UTC
#     (Max, 12-6: "add a pause on all new combos", "Auto: until Monday reset"; pause(), paused()). A scan (NV_POLY_PASS)
#     still asks each slip's combo, with short waits (PAUSED_TRIES): one that exists comes back and is priced, a new one
#     is turned away (Polymarket makes none past the week's limit). A Fetch PM and a Bet are not paused.
# A Fetch, Fetch PM and a Bet are never held back.
CAP = 3000
WEEK_FULL = ("Polymarket made no new combo (429): the week's new combos look used up. "
             "They come back Monday 00:00 UTC (Sunday evening in the US)")
PAUSED = "a new combo: the scans make none until Monday 00:00 UTC (Polymarket said the week's new combos are used)"
# Paused, a 429 is not proof a combo is new (Max, 12-6: "Poly can still run combos if has built. It seems to have
# completely stop"). Polymarket allows one combo-or-quote create a second for the whole server (per IP, docs'
# rate limits), and the pass before the pause needed ~1,500 s for 268 slips because of those 429s. Asked once
# with no waits, a combo that exists but met that limit was taken for a new one: the first paused NBA pass priced 56
# of 145 where the pass before priced 166 of 268, with 85 "a new combo". So a paused scan asks a combo it has no
# record of up to PAUSED_TRIES times, PAUSED_GAP_S apart, each in its turn (_pace), and calls it new only when all
# are 429. One called new is not asked again for TURNED_S, so the later passes don't spend the second on it (the
# record, known(), began 12-6 and doesn't hold the combos made before it, so most slips start unknown).
PAUSED_TRIES = 3
PAUSED_GAP_S = 1.5
TURNED_S = 3600
_turned_lock = threading.Lock()


def _turned_file():
    d = os.path.dirname(K._combo_file())
    return os.path.join(d, f"polymarket_turned.{K.ACCOUNT}.json" if K.ACCOUNT else "polymarket_turned.json")


def turned(key=None, now=None):
    """{leg_key: when} of the combos a paused scan was turned away on within TURNED_S; with key, whether it is one."""
    now = now or time.time()
    try:
        with open(_turned_file()) as f:
            t = json.load(f)
        t = {k: v for k, v in t.items() if isinstance(v, (int, float)) and now - v < TURNED_S} if isinstance(t, dict) else {}
    except (OSError, ValueError):
        t = {}
    return (key in t) if key is not None else t


def turn_away(key, now=None):
    with _turned_lock:
        t = turned(now=now)
        t[key] = now or time.time()
        try:
            tmp = _turned_file() + f".{os.getpid()}.{threading.get_ident()}"
            with open(tmp, "w") as f:
                json.dump(t, f)
            os.replace(tmp, _turned_file())
        except OSError:
            pass


def week_start(now=None):
    """Monday 00:00 UTC of this week (seconds): when Polymarket's allowance of new combos starts again."""
    import datetime as dt
    d = dt.datetime.fromtimestamp(now or time.time(), dt.timezone.utc)
    return (d - dt.timedelta(days=d.weekday())).replace(hour=0, minute=0, second=0, microsecond=0).timestamp()


def _known_file():
    d = os.path.dirname(K._combo_file())
    return os.path.join(d, f"polymarket_combos.{K.ACCOUNT}.json" if K.ACCOUNT else "polymarket_combos.json")


def leg_key(legs):
    return "|".join(sorted(f"{L['id']}:{'s' if L.get('sell') else 'b'}" for L in legs))


def known():
    """{"since": when this record began, "legs": {leg_key: [combo, when]}}: every combo Polymarket gave this account,
    made or found, kept 8 days. "since" says whether it has seen the whole week (a record begun mid-week doesn't know
    the combos made before it, so it holds nothing back until the next week)."""
    try:
        with open(_known_file()) as f:
            k = json.load(f)
        if isinstance(k, dict) and isinstance(k.get("legs"), dict) and isinstance(k.get("since"), (int, float)):
            return k
    except (OSError, ValueError):
        pass
    return {"since": time.time(), "legs": {}}


def remember(key, sym):
    k, now = known(), time.time()
    if (k["legs"].get(key) or [None])[0] == sym:
        return
    k["legs"] = {x: v for x, v in k["legs"].items() if isinstance(v, list) and len(v) >= 2 and now - v[1] < 8 * 86400}
    k["legs"][key] = [sym, now]
    try:
        tmp = _known_file() + f".{os.getpid()}.{threading.get_ident()}"
        with open(tmp, "w") as f:
            json.dump(k, f)
        os.replace(tmp, _known_file())
    except OSError:
        pass


def week_made(now=None):
    """New combos this account made since Monday 00:00 UTC (note_created's record; a combo found, not made, the first
    time it was seen counts too, so this is never under the truth)."""
    d = os.path.dirname(K._combo_file())
    f = os.path.join(d, f"polymarket_created.{K.ACCOUNT}.json" if K.ACCOUNT else "polymarket_created.json")
    try:
        with open(f) as h:
            seen = json.load(h)
    except (OSError, ValueError):
        return 0
    cut = week_start(now)
    return sum(1 for v in (seen.values() if isinstance(seen, dict) else ()) if isinstance(v, (int, float)) and v >= cut)


def _pause_file():
    d = os.path.dirname(K._combo_file())
    return os.path.join(d, f"polymarket_paused.{K.ACCOUNT}.json" if K.ACCOUNT else "polymarket_paused.json")


def pause(now=None):
    """The week's new combos are used (a WEEK_FULL answer): the scans make none until next Monday 00:00 UTC."""
    now = now or time.time()
    try:
        tmp = _pause_file() + f".{os.getpid()}"
        with open(tmp, "w") as f:
            json.dump({"at": now, "until": week_start(now) + 7 * 86400}, f)
        os.replace(tmp, _pause_file())
    except OSError:
        pass


def paused(now=None):
    """Until when the scans make no new combo (seconds), or 0."""
    try:
        with open(_pause_file()) as f:
            u = float(json.load(f).get("until") or 0)
    except (OSError, ValueError, TypeError, AttributeError):
        return 0
    return u if u > (now or time.time()) else 0


def kept_back(key):
    """Why an Auto-scan pass (NV_POLY_ROOM set) does not ask this slip, or None. Only a slip whose combo would be new,
    only once this week's new combos reach CAP - room, and only with a record that has seen the whole week."""
    room = os.environ.get("NV_POLY_ROOM")
    if not room:
        return None
    k = known()
    if key in k["legs"] or k["since"] > week_start():
        return None
    try:
        cap, room = int(os.environ.get("NV_POLY_CAP") or CAP), int(room)
    except ValueError:
        return None
    made = week_made()
    if made < cap - room:
        return None
    return f"a new combo: {made} of the week's {cap} are made, and the last {room} are kept for Fetch PM"


def new_allowed(a, now=None):
    """How many new combos this pass may make (12-8; Max: "as many slips as possible", paced over the week): --new-max
    when given, else book_util.poly_new_allowance: what is left of the week's allowance (NV_POLY_CAP, POLY_COMBO_CAP, else
    CAP; less NV_POLY_ROOM on an Auto-scan pass) over the days left to Monday 00:00 UTC, less what was made today:
    about 400 a day. One count for the account, so NBA and NFL passes spend one day's allowance. While new combos are
    paused (the week used), no count: each unknown slip is asked as the pause asks it (a combo that exists comes back)."""
    if getattr(a, "new_max", None) is not None:
        return a.new_max
    if paused(now):
        return None
    try:
        cap = int(os.environ.get("NV_POLY_CAP") or os.environ.get("POLY_COMBO_CAP") or CAP)
        room = int(os.environ.get("NV_POLY_ROOM") or 0)
    except ValueError:
        cap, room = CAP, 0
    return book_util.poly_new_allowance(K.made_times("polymarket"), now or time.time(), cap, room)


def ask(c, a):
    """(price a contract before the fee, None) for the slip, or (None, why).
    Creates the combo and one request for quote, reads the answers, closes
    the request. Accepts nothing. A leg marked "sell" is the market's short
    side in the combo (an Under, a No, the other team): SIDE_SELL. Also puts on c
    how many makers answered with a price (c["makers"]), and each maker's best price as
    what $1 pays after the fee, best first (c["quotes"])."""
    c.pop("makers", None)   # a row priced again carries the last pass's count: none until this ask has one
    c.pop("quotes", None)
    key = leg_key(c["legs"])
    held = kept_back(key)
    if held:
        return None, held
    unknown = key not in known()["legs"]
    hold_new = unknown and bool(os.environ.get("NV_POLY_PASS")) and bool(paused())   # a scan, new combos paused
    if hold_new and turned(key):   # turned away within the hour: not asked again yet
        return None, PAUSED
    for t in range(PAUSED_TRIES if hold_new else 1):
        if t:
            time.sleep(PAUSED_GAP_S)
        _pace("post", POST_S)
        st, d = call("POST", "/v1/combos", {"legs": [{"symbol": L["id"], "side": "SIDE_SELL" if L.get("sell") else "SIDE_BUY"} for L in c["legs"]]},
                     patient=not hold_new)
        if st != 429:
            break
    combo = d.get("combo") or {}
    sym = combo.get("id") or combo.get("symbol")
    if st == 429 and unknown:   # (call() has waited it out already, unless paused: past the allowance it stays)
        if hold_new:   # every try a 429: a new combo
            turn_away(key)
            return None, PAUSED
        pause()
        return None, WEEK_FULL
    if st not in (200, 201) or not sym:
        return None, f"the combo was not created: {st} {d.get('message') or d.get('error') or ''}".strip()
    remember(key, sym)
    if combo.get("state") not in (None, "INSTRUMENT_STATE_OPEN"):
        return None, f"the combo is not open ({combo.get('state')})"
    K.note_created("polymarket", sym)
    c["combo"] = sym
    _pace("post", POST_S)
    st, d = call("POST", "/v1/rfqs", {"symbol": sym, "cashOrderQty": f"{a.stake:.4f}", "restRemainder": False})
    rfq = d.get("rfqId")
    if st not in (200, 201) or not rfq:
        return None, f"request for quote refused: {st} {d.get('message') or d.get('error') or ''}".strip()
    best, who = None, {}
    try:
        for _ in range(a.polls):
            time.sleep(a.wait / a.polls)
            _pace("read", READ_S)
            st, d = call("GET", "/v1/rfqs/quotes", query={"rfqId": rfq, "limit": 100})
            for q in d.get("quotes") or []:
                try:
                    bp = float(q.get("buyPrice") or 0)
                except ValueError:
                    continue
                if q.get("status", "QUOTE_STATUS_ACTIVE") == "QUOTE_STATUS_ACTIVE" and 0 < bp < 1:
                    best = min(best or 1, bp)   # the lowest price offered to a buyer
                    # Makers per combo (Max, 12-4): the active quotes with a price, one a maker (creatorRfqUserId, its
                    # pseudonymous id). It was every quote in the answer, withdrawn ones and ones with no buy price included.
                    m = q.get("creatorRfqUserId") or q.get("id") or len(who)
                    who[m] = min(who.get(m, 1), bp)
    finally:
        call("DELETE", f"/v1/rfqs/{rfq}")
    if not best:
        return None, "no maker answered"
    c["makers"] = len(who)
    # Each maker's price, best first (Max, 12-4: "I don't see order listed out"): what $1 pays at it after the fee.
    c["quotes"] = sorted((round(slip_x(bp), 4) for bp in who.values()), reverse=True)
    return best, None


def finish(c, p, unit, kelly):
    j, dec = c["j"], slip_x(p)
    b = dec - 1
    qk = max(0.0, (j * b - (1 - j)) / b) * kelly * 100
    c.update(fair=sgp.american(j), fair_x=1 / j, quote=p, raw_x=1 / p, slip_x=dec, slip=sgp.american(1 / dec),
             ev=j * dec - 1, qk=qk, wager=qk * unit, at=time.time(), book="polymarket")
    return c


def lines(c):
    """A priced slip on two lines a phone shows whole: its EV and what it is, then what $1 pays at fair
    value and here, before and after the fee."""
    am = lambda x: f"{sgp.american(1 / x):+d}"   # noqa: E731
    return (f"{c['ev']:+6.1%} {c['player'][:20]} {c['label']}" + (" ~" if c["rough"] else "") + "\n"
            f"       fair {c['fair']:+d} PM {c['slip']:+d} (no fee {am(c['raw_x'])})")


def show_list(board, a):
    """What is listed, and how much of it has a book a leg could be read from."""
    games, n, tight, sized = set(), {}, {}, {}
    for who in board.values():
        games.add(who["game"])
        for stat, ks in who["stats"].items():
            for k in ks:
                n[stat] = n.get(stat, 0) + 1
                if 0 < k["bid"] < k["ask"] < 1 and k["ask"] - k["bid"] <= a.kalshi_spread + 1e-9:
                    tight[stat] = tight.get(stat, 0) + 1
                    if (k["size"] or 0) >= scan.KALSHI["size"]:
                        sized[stat] = sized.get(stat, 0) + 1
    print(f"{len(games)} games not started, {len(board)} players with props")
    for stat in ("pts", "reb", "ast", "tpm", "pra", "stl", "blk"):
        per = [len(w["stats"][stat]) for w in board.values() if stat in w["stats"]]
        print(f"  {stat:4s} {n.get(stat, 0):4d} milestones on {len(per):3d} players; bid and ask within {a.kalshi_spread * 100:g}c on "
              f"{tight.get(stat, 0):4d}, {sized.get(stat, 0):4d} of those with {scan.KALSHI['size']}+ shares on each side")


def _names(c):
    """The player each leg is on: one name, or the two of a teammates slip in leg order."""
    who = c["player"].split(" + ") if c.get("kind") in ("mates", "feed", "split") else [c["player"]]
    return who if len(who) == len(c["legs"]) else [who[0]] * len(c["legs"])


def hold_why(c, L, name):
    """No book is tight on the leg now: None where its old fair value may still be held, else why not. It is held only
    within HELD_S of when it was last read off a book (read_at), as on Kalshi since 11-16; before, it was held with no
    end, and a row priced hours ago could be bet on it (Max, 12-8: Polymarket button - "whatever you think").
    read_at, not the row's "at": finish() renews "at" on every refresh. A pass's leg carries when the pass read it
    (K.stamp_read, 12-22); one with no read_at (a row from before then) is given the row's "at" as it is now, and
    keeps it."""
    L.setdefault("read_at", c.get("at") or 0)
    age = time.time() - (L.get("read_at") or 0)
    if age > K.HELD_S:
        return (f"{L.get('text') or name + ' ' + str(L['stat']) + ' ' + str(L['line'])} has no tight book now, "
                f"and its fair value was read {age / 60:.0f} minutes ago: press Fetch for today's, then bet")
    return None


def reprice(c, a):
    """Read each leg's fair value again, as a pass reads it (Novig's book, Polymarket's own and Kalshi's
    on that line: scan.two_books), and rebuild the slip's chance at the r it was priced with. A leg
    neither has a tight book on now keeps its fair value, held inside Polymarket's bid and ask, for HELD_S
    after it was last read (read_at), and the row is marked rough. None, or why it can't be done."""
    if len(c["legs"]) == 3 and not c.get("rs") and not c.get("forced"):
        return "this slip can't be priced again one at a time: press Fetch"
    old = [L["p"] for L in c["legs"]]   # (a forced slip is moved from these: rejoin)
    why = K.never_read(c)
    if why:
        return why
    if K.NFL_Q1_SHAPE(c):   # NFL 1Q + first TD: both exchanges' books again, combined (scan_kalshi.q1_again)
        return K.q1_again(c, a, poly_q1_rows, K.kalshi_q1_rows, ("polymarket", "kalshi"))
    if a.league != "nba" or c.get("kind") == "game":   # an NBA game-line slip's legs are game lines, read as the NFL's are (Yes or sold)
        # a college leg: Novig's book on it read again, as on Kalshi and the Novig board (K.college_again), then checked
        why = (K.college_again(c, a) or poly_check(c)) if a.league in COLLEGE else reprice_nfl(c, a)
        return why or rejoin(c, old)   # old: a forced NFL three-leg slip is moved from its legs before the read
    d, by = sgp.load()
    key = {novig.norm(n): p for n, p in by.items()}
    more = tuple(s for s in ("pra",) + K.price.STOCKS if any(L["stat"] == s for L in c["legs"]))
    held = holdable(c)
    more += ("dd",) if held and not c.get("dd_ref") else ()   # Novig's double-double book, for dd_hold_ref
    try:
        markets, unread = novig.fetch("NBA", scan.STATS + more) if more else novig.fetch(), False
    except (SystemExit, Exception) as e:  # noqa: BLE001  Novig not read: its legs keep their last fair 20 minutes (K.novig_hold, 12-28)
        print(f"Novig was not read for the refresh ({type(e).__name__}: {e})", file=sys.stderr)
        markets, unread = [], True
    for L, name in zip(c["legs"], _names(c)):
        # Polymarket's book off its live feed (poly_live.py) while it is fresh: the feed drops a market that closed
        # or started, and counts no order under DUST shares, as book() reads it. Else the market and its book by REST.
        got = scan.live_books.book("polymarket", L["id"])
        if not got:
            m = market(L["id"])
            if not m or m.get("closed") or m.get("status") != "MARKET_STATUS_OPEN":
                return "a leg is no longer open on Polymarket"
            got = firm(m, L["id"])   # not the listing's bid and ask: those count orders under DUST shares
        if not got:
            return "Polymarket's book on a leg could not be read"
        bid, ask_, size = got
        if book_util.is_line(L):
            # A best-players slip's game-line leg (a spread, total or team total beside his prop): Novig's book on the
            # leg's own outcome and Polymarket's, by the one rule for a game line, as the pass and reprice_nfl read it
            # (K.line_books). It went down the prop path, found no Novig prop of that name, and was priced off
            # Polymarket's book alone: a leg the pass had at 0.50 off Novig came back 0.445 off 12 shares (found 12-9).
            memo = c.setdefault("_line_memo", {})
            fvb = []
            try:
                got = K.line_books(L, bid, ask_, a, memo, not L.get("sell"), "polymarket", size=size, names=fvb)
            except K.NovigUnread:
                why = K.novig_hold(c, L)
                if why:
                    return why
                continue
            if got:
                L.update(p=got[0], fair=sgp.american(got[0]), width=got[1], src=got[2], read_at=time.time(), fvb=fvb)
                continue
            nv = b = None
        elif L.get("from") is None and (unread or novig.unread("NBA", L["stat"])):
            why = K.novig_hold(c, L)
            if why:
                return why
            continue   # its last fair stands, not Polymarket's book alone
        else:
            p = key.get(novig.norm(name))
            rows = novig.ladder(markets, p["name"])[1].get(L["stat"], []) if p else []
            nv = next((r for r in rows if r["line"] == L["line"]), None)
            b = None
        # Novig's book, Polymarket's, Kalshi's off its live feed where it is up (scan.two_books)
        if not book_util.is_line(L):
            b = scan.two_books(nv, bid, ask_, a.max_spread, a.kalshi_spread, size, who=(name, L["stat"], L["line"]),
                               kname="polymarket", sport="nba", starts=c.get("starts"))
        if L.get("from") is not None and L.get("sell"):
            # a sold leg on a fair moved off a higher Novig line: no price for its Under (builds.nba_under_leg, 12-16)
            return f"{L.get('text') or name} has no book of its own, and its Under can't be read off another line"
        if b and L.get("from") is None:
            # A sold leg (an Under on a star build) is the Under's own worst-case fair value, as the pass and the NFL
            # refresh price it; it used to come back at the Over's (12-5: "Make it all tight under the hood").
            # src is two_books' own: it names each exchange ("kalshi" is Kalshi's book, no longer this one's).
            q = min(b[1], 1 - b[0]) if L.get("sell") else b[0]
            L.update(p=q, fair=sgp.american(q), width=b[2], src=b[3], read_at=time.time())
            scan.put_books(L, b[3])   # the books counted, for the page's logos
            L.pop("sharp", None)   # (a row saved before 12-9: the sportsbooks' note on the leg)
        else:
            lo, hi = (1 - ask_, 1 - bid) if L.get("sell") else (bid, ask_)   # the sold side's own bid and ask
            if L.get("from") is None:
                why = hold_why(c, L, name)
                if why:
                    return why
            # The fair value stands, held inside Polymarket's bid and ask as they are now. A leg read off a higher
            # Novig line (from) has no tight book of its own and is held as before, with no time limit (as on Kalshi).
            q = min(max(L["p"], lo), hi)
            if L.get("from") is not None and q != L["p"]:
                L["own"] = ["polymarket"]   # Polymarket's own bid or ask set it (builds.shift_leg's "own": the page's words)
            L.update(p=q, fair=sgp.american(q))
            if L.get("from") is None:   # marked as Kalshi marks a held leg: the row is rough (~)
                L.update(width=hi - lo, src="held")
                c["rough"] = True
        if nv and "nv" in L and nv["ids"].get("under" if L.get("sell") else "over"):
            L["nv"] = nv["ids"]["under" if L.get("sell") else "over"]   # the leg's own side on Novig (a sold leg had the Over's)
    c.pop("_line_memo", None)
    why = rejoin(c, old)
    if why or not held:
        return why
    # A 10+ leg held to Kalshi's double-double on the pass (scan_kalshi.dd_elsewhere) is held again: Kalshi's
    # double-double read again, the 10+ chances the legs' own as read above (scan_kalshi.held_again). A row that came
    # with no hold (one put on this board off another board's slip) is held here for the first time.
    try:
        if not c.get("dd_ref"):
            if unread:
                return None   # (his 10+ lines were not read: held here once Novig is)
            p = key.get(novig.norm(c["player"]))
            ref = dd_hold_ref(c, d, by, p, novig.ladder(markets, p["name"])[1], a) if p else None
            if not ref:
                return None
            c["dd_ref"] = ref
        K.held_again(c, a)
    except (KeyError, TypeError, ValueError, ZeroDivisionError, OverflowError) as e:
        return f"his 10+ lines could not be held to Kalshi's double-double again ({e}): press Fetch"
    return None


def holdable(c):
    """A row whose 10+ points, rebounds or assists leg is held to his double-double: one player's plain props (no
    combined-stat or game-line kind), two legs with their r or three with their three r's, every leg an Over, one
    of them at 10+ of points, rebounds or assists."""
    return (not c.get("kind") and c.get("r") is not None and " + " not in str(c.get("player") or "")
            and (len(c["legs"]) == 2 or (len(c["legs"]) == 3 and c.get("rs")))
            and all(L.get("side", "over") == "over" and not L.get("sell") for L in c["legs"])
            and any(L["stat"] in K.price.DD_PARTS and L["line"] == 9.5 for L in c["legs"]))


def dd_hold_ref(c, d, by, p, rows, a):
    """What a row needs to be held to Kalshi's double-double (scan_kalshi.dd_ref), worked out for a row that came
    with none: a row put on this board off another board's slip (server.js nvPolyAdopt). Edey's 10+ PTS · 10+ REB on
    12-5 came off the Novig board, which holds nothing, at fair +567 with Kalshi's double-double at 13 / 14. His 10+
    chances are Novig's (price.dd_parts), the r's of his three stats the boards' own (price.shrunk_r). None where
    Kalshi's double-double for this game is under DD_OTHER_MIN or not tight, or an r is missing."""
    there = kalshi_props(None, K.DD_SERIES).get(novig.norm(p["name"]))
    L = K.dd_elsewhere(there, {"starts": c.get("starts") or 0}, rows, a)
    if not L:
        return None
    p = scan.tonight(p, rows, a.max_spread)
    pair = {",".join(k): K.price.shrunk_r(d, by, p, *k)[0] for k in itertools.combinations(K.price.DD_PARTS, 2)}
    if any(r is None for r in pair.values()):
        return None
    return {"id": L["id"], "mkt": L["p"], "tens_raw": K.dd_tens(p, {"stats": {}}, rows, a), "ten_ids": {}, "pair": pair}


def rejoin(c, old=None):
    """The slip's chance from its legs as they are now, at the r (or three pair r's) it was priced with. A forced
    slip (a threes leg that wins the points leg) as every book moves one (book_util.forced_again), from its legs'
    chances before they were read again (old)."""
    ps = [L["p"] for L in c["legs"]]
    try:
        if c.get("forced"):
            j = K.forced_again(c, old or ps, ps)
        else:
            j = scan.tri_safe(ps, c["rs"]) * c.get("tri_fix", K.TRI_FIX) if len(ps) == 3 else sgp.joint(c["r"], ps[0], ps[1])
    except (ValueError, ZeroDivisionError, OverflowError):
        return "the slip's chance could not be worked out from today's legs"
    if not 0 < j < 1:
        return "the slip's chance could not be worked out from today's legs"
    c.update(j=j, legs_x=1 / math.prod(ps))
    return None


def reprice_nfl(c, a):
    """An NFL row's legs read again, as the pass reads them. A player prop Novig lists: scan.two_books
    (nfl_two_books). A game line: Novig's book on its outcome and Polymarket's, by the one rule (K.line_books).
    A leg neither prices: one the pass priced off Polymarket's own book is read off it again while it is inside
    --kalshi-spread; any other keeps its fair value, held inside Polymarket's bid and ask as they are now, for
    HELD_S after it was last read (hold_why), and the row is marked rough. None, or why it can't be done."""
    memo = {}
    for L, name in zip(c["legs"], _names(c)):
        m = market(L["id"])
        if not m or not _open(m):
            return "a leg is no longer open on Polymarket"
        # the book off the live feed while it is fresh (no order under DUST shares there either), else by REST
        got = scan.live_books.book("polymarket", L["id"]) or firm(m, L["id"])   # not the listing's bid and ask: those count orders under DUST shares
        if not got:
            return "Polymarket's book on a leg could not be read"
        bid, offer, size = got
        # the leg's own player as Polymarket's market names him: a QB's leg on a receiver's stack slip is the
        # QB's line, read off Novig under his name, as Kalshi's refresh reads it (yes_sub_title). It was left at
        # Polymarket's book alone (12-5: "Make it all tight under the hood").
        name = ((m.get("metadata") or {}).get("playerName") or name) if isinstance(m, dict) else name
        try:
            b = nfl_two_books(c, L, name, bid, offer, size, a, memo)
        except K.NovigUnread:   # Novig not read: the last fair stands 20 minutes, then no (12-28)
            why = K.novig_hold(c, L)
            if why:
                return why
            continue
        if b:
            # Novig's book on the line, Polymarket's and Kalshi's: the pass's rule (scan.two_books), so the
            # refresh reads a leg as every other board does (Max, 12-5: "We should be pretty tight on how we are
            # calcing FV of individual legs"). It read Polymarket's book alone and kept Novig's from the pass.
            # A sold leg (an Under) is the Under's own worst-case fair value, not 1 - the Over.
            p = min(b[1], 1 - b[0]) if L.get("sell") else b[0]
            L.update(p=p, fair=sgp.american(p), width=b[2], src=b[3], read_at=time.time())   # two_books names each exchange itself
            scan.put_books(L, b[3])   # the books counted, for the page's logos
            continue
        fvb = []
        try:
            got = K.line_books(L, bid, offer, a, memo, not L.get("sell"), "polymarket", size=size, names=fvb) if book_util.is_line(L) else None
        except K.NovigUnread:
            why = K.novig_hold(c, L)
            if why:
                return why
            continue
        if got:
            # A game line: Novig's book on the leg's own outcome and Polymarket's, by the one rule for a game line, as
            # the pass reads it (scan_kalshi.line_books; 12-5, "Make it all tight under the hood"). It read
            # Polymarket's alone, and held a leg the pass had priced off Novig.
            L.update(p=got[0], fair=sgp.american(got[0]), width=got[1], src=got[2], read_at=time.time(), fvb=fvb)
            continue
        if L.get("sell"):
            bid, offer = depth.flip(bid, offer)
        if L.get("src") != "novig" and 0 < bid < offer < 1 and depth.width(bid, offer) <= a.kalshi_spread + 1e-9:
            p = sgp.devig_worst(offer, 1 - bid)[0]
            L.update(p=p, fair=sgp.american(p), width=depth.width(bid, offer), src="polymarket", read_at=time.time())
        else:
            # No tight book now: the fair value stands for HELD_S after it was read, as on the NBA's props (reprice).
            # Until 12-22 it was held with no end here. A leg read off another line (from) has no time limit, as there.
            if L.get("from") is None:
                why = hold_why(c, L, name)
                if why:
                    return why
            p = min(max(L["p"], bid), offer)   # (a sold leg's bid and offer are its own: flipped above)
            L.update(p=p, fair=sgp.american(p))
            if L.get("from") is None:
                L.update(width=offer - bid, src="held")
                c["rough"] = True
    return None


MATE_LEG = re.compile(r"^([A-Z][A-Za-z.'-]+)\s")   # "McCarthy 2+ passing TDs": a teammate's leg on the slip


def nfl_two_books(c, L, name, bid, offer, size, a, memo):
    """An NFL prop leg's (Over, Under, width, src) off scan.two_books: Novig's book on its line (read once a stat,
    kept in memo), Polymarket's own Yes book on the market as it is now (the Over's, a sold leg's too), and
    Kalshi's off its feed. None where it isn't a player prop Novig lists, the leg names a teammate (his line is not
    this player's), or no book is tight. Novig not read: K.NovigUnread (12-28; it was Polymarket's book alone)."""
    stat = L.get("stat")
    if L.get("line") is None or book_util.prop_league(stat) != "nfl" or stat not in novig.ALL_TYPES:
        return None
    hit = MATE_LEG.match(L.get("text") or "")
    if hit and hit.group(1).lower() not in ("under", "over", "anytime", "no") and novig.norm(hit.group(1)) not in novig.norm(name):
        return None
    ms = K.nv_once(memo, stat, lambda: novig.fetch("NFL", (stat,)))
    try:
        nv = next((r for r in novig.ladder(ms, name)[1].get(stat, []) if r["line"] == L["line"]), None)
    except (SystemExit, Exception) as e:  # noqa: BLE001  a market not in its shape: not "no such line"
        raise K.NovigUnread(f"{type(e).__name__}: {e}") from e
    # the market's own Yes book: the Over's (a sold leg is that same market sold, so its book is the Over's too),
    # off the live feed while it is fresh. Kalshi's book on the line off its own feed, where it is up (two_books).
    got = scan.live_books.book("polymarket", L.get("id")) if L.get("id") else None
    if got:
        bid, offer, size = got
    return scan.two_books(nv, bid, offer, a.max_spread, a.kalshi_spread, size, who=(name, stat, L["line"]),
                          kname="polymarket", sport="nfl", starts=c.get("starts"))


def market(slug):
    st, d = call("GET", f"/v1/market/slug/{slug}", signed=False)
    return (d.get("market") or d) if st == 200 else None


def tidy(c):
    """A row of scan_kalshi's made Polymarket's: each leg's side in the combo ("sell": its Yes on a row turned
    round, or its No on one that is not), its id the market's slug, and the game's page."""
    for L in c["legs"]:
        # (Each leg's src names its own books: a game line's the books the one rule priced it off, book_util.line_fair,
        # this book's as "polymarket" since 12-8; a prop's two_books'. A game line's said "kalshi" for this book until then.)
        if "sell" not in L:
            inv = L["id"].endswith(INV)
            L.update(id=L["id"][:-len(INV)] if inv else L["id"], sell=L.get("yes", True) == inv)
    c.update(book="polymarket", url=game_url(c["event"]))
    return c


def game_url(slug):
    """The game's page on Polymarket, from its event slug ("nba-mem-det-2026-12-05"): the link on a slip's price."""
    return f"https://polymarket.us/sports/{slug.split('-')[0]}/{slug}" if slug else None


def poly_check(c):
    """scan_kalshi.kalshi_check on Polymarket: is each leg the market its fair value was read for? A
    college slip's fair values are Novig's, put on Polymarket's markets by matching the two sites' games.
    None when each is within OFF_BOOK of that market's own bid and ask (a side with no order says
    nothing), else why not."""
    for L in c["legs"]:
        m = market(L["id"])
        if not m or not _open(m):
            return "a leg is no longer open on Polymarket"
        got = firm(m, L["id"])   # not the listing's bid and ask: those count orders under DUST shares
        if not got:
            return "Polymarket's book on a leg could not be read"
        bid, offer, _ = got
        lo, hi = (1 - offer, 1 - bid) if L.get("sell") else (bid, offer)
        if not lo - OFF_BOOK <= L["p"] <= hi + OFF_BOOK:
            return (f"not the same market: {L.get('text') or L['id']} is {L['p']:.0%} on {'Pinnacle' if L.get('src') == 'pinnacle' else 'the race model' if L.get('src') == 'model' else 'Novig'}, but Polymarket's own book on "
                    f"\"{m.get('question') or L['id']}\" ({'the other side' if L.get('sell') else 'Yes'}) is {lo:.0%} to {hi:.0%}")
    return None


def requote(c, a):
    """One slip again (the page's refresh button): (the row with today's leg prices and new answers, None), or (None, why).
    --price-only (server.js nvPriceOnly): the row came at the live refresh's reads; no leg is read again and only
    Polymarket is asked; the prices of other books the row carries keep their x, their EV at its fair value
    (scan.price_only, scan.carried). The hold rule in reprice is for the other path and the Bet."""
    only = getattr(a, "price_only", False)
    if any(isinstance(L.get("from"), (int, float)) and L.get("sell") for L in c.get("legs") or []):
        only = False   # a sold leg on a fair moved off another line: read again, where reprice refuses it (12-16)
    why = None if only else reprice(c, a)
    if why:
        return None, why
    if only:
        scan.price_only(c)
    try:
        p, why = ask(c, a)
    except Refused as e:
        return None, f"Polymarket refused the request: {e}"
    if not p:
        return None, why
    finish(c, p, a.unit, a.kelly)
    K.flag_too_good(c, "Polymarket")
    K.no_others(c)   # (no Novig or Kalshi price beside it since 12-17: an old one taken off the row)
    return tidy(c), None


UNREAD = object()   # position(): the account could not be read. Not the same as holding nothing.


def position(sym):
    """(contracts held in the combo, cost basis in dollars), (0.0, 0.0) when the account holds none,
    or (UNREAD, None) when Polymarket did not answer the read. A combo is held under its own symbol
    (docs: combos-takers, "Settlement and Positions"); a bought combo is a positive netPosition."""
    def one(p):
        try:
            n = p.get("netPositionDecimal")
            n = float(n if n is not None else p.get("netPosition") or 0)
            cost = float(((p.get("cost") or {}).get("value")) or 0)
            return n, cost
        except (TypeError, ValueError, AttributeError):
            return UNREAD, None
    cursor = None
    for page in range(20):   # the market filter first; failing that, every page of the account's positions
        q = {"market": sym} if page == 0 else {"limit": 100, **({"cursor": cursor} if cursor else {})}
        try:
            st, d = call("GET", "/v1/portfolio/positions", query=q)
        except Refused:
            return UNREAD, None
        if st != 200 or not isinstance(d, dict):
            return UNREAD, None
        pos = d.get("positions") or {}
        if isinstance(pos, dict) and sym in pos:
            return one(pos[sym])
        if isinstance(pos, list):   # in case the map is ever sent as a list
            hit = next((p for p in pos if isinstance(p, dict) and sym in (p.get("symbol"), p.get("marketSlug"), (p.get("marketMetadata") or {}).get("slug"))), None)
            if hit:
                return one(hit)
        if page == 0:
            continue
        cursor = d.get("nextCursor")
        if d.get("eof", True) or not cursor:
            return 0.0, 0.0
    return UNREAD, None


def _quote(rfq, qid):
    """The one quote as Polymarket has it now, or None when it can't be read."""
    try:
        st, d = call("GET", "/v1/rfqs/quotes", query={"rfqId": rfq, "quoteId": qid, "limit": 10})
    except Refused:
        return None
    if st != 200:
        return None
    return next((q for q in d.get("quotes") or [] if q.get("id") == qid), None)


def place(c, a, stake, min_x, min_ev, want_x=None):
    """Buy the slip on Polymarket: the page's Bet button (--bet). The only code here that trades.
    The legs are re-priced as a refresh does (reprice), the combo is made (it exists already: the
    pass made it, and making it again returns the same symbol), a request for quote is sent for
    `stake` dollars, and the lowest buyPrice is accepted (PUT /v1/rfqs/{rfq}/quotes/{id}/accept,
    acceptedSide SIDE_BUY) only if the slip still pays at least `min_x` after the fee and is at
    least `min_ev` above today's fair value. The maker then has a last look (3 seconds), and the
    paired orders go in a second later. Whether anything was bought is read off the account's
    position in the combo, against what it held before: a positive change is the slip bought (side
    "yes"); a negative one would be the other side ("no"), and the server turns the button off.
    Returns ({"bet": {...}, "row": c}, None) or (None, why)."""
    if K.started(c, a.league):
        return None, "not bet: the game has started"
    why = reprice(c, a)   # a college row's legs read again off Novig (K.college_again renews fv_at when every one was)
    if why:
        return None, why
    if a.league in COLLEGE:
        # A college leg that could not be read again (a Pinnacle leg, a wide book) keeps the pass's fair value:
        # one read more than HELD_S ago is not bet on (as on the Kalshi college board).
        try:
            age = time.time() - float(c["fv_at"]) if c.get("fv_at") else None
        except (TypeError, ValueError):
            age = None
        if age is not None and age > K.HELD_S:
            return None, (f"not bet: this slip's fair values were read {age / 60:.0f} minutes ago: press ↻ for today's, then bet")
    c["_repriced"] = True   # a refusal from here sends the row back (--bet): K.refused_row
    _pace("post", POST_S)
    st, d = call("POST", "/v1/combos", {"legs": [{"symbol": L["id"], "side": "SIDE_SELL" if L.get("sell") else "SIDE_BUY"} for L in c["legs"]]})
    combo = d.get("combo") or {}
    sym = combo.get("id") or combo.get("symbol")
    if st not in (200, 201) or not sym:
        return None, f"not bet: the combo could not be made ({st} {d.get('message') or d.get('error') or ''})".strip()
    if combo.get("state") not in (None, "INSTRUMENT_STATE_OPEN"):
        return None, f"not bet: the combo is not open ({combo.get('state')})"
    if c.get("combo") and c["combo"] != sym:
        return None, "not bet: Polymarket's combo for these legs is not the one the row was priced on. Press ↻, then bet"
    K.note_created("polymarket", sym)
    c["combo"] = sym
    pos0, cost0 = position(sym)
    if pos0 is UNREAD:
        return None, ("not bet: your Polymarket position in this combo could not be read just now, and a bet is told "
                      "from what is already held. Nothing was sent: press Bet again.")
    pos = cost = None
    unread = False

    def grew():
        nonlocal pos, cost, unread
        got, spent = position(sym)
        unread = got is UNREAD
        if unread:
            return False
        pos, cost = got, spent
        return abs(pos - pos0) > 1e-6

    unsure = "The bet may or may not have gone in: no position shows yet. Look at your Polymarket positions before pressing Bet again."
    # A cash request's amount has the fee in it already: Polymarket sizes the contracts so that their cost plus
    # the combo taker fee fits within cashOrderQty (docs: combos-takers, "Cash RFQs and Fees"). So the stake is
    # asked as it is. (Until 12-4 it was cut by the fee first, as if the fee came on top: a $200 press spent $188.)
    cash = stake
    _pace("post", POST_S)
    st, d = call("POST", "/v1/rfqs", {"symbol": sym, "cashOrderQty": f"{cash:.4f}", "restRemainder": False})
    rfq = d.get("rfqId")
    if st not in (200, 201) or not rfq:
        return None, f"not bet: the request for quote was refused ({st} {d.get('message') or d.get('error') or ''})".strip()
    accepted, best, why = False, None, None
    try:
        # A read every READ_S (the account's 1 a second), not two in --wait: the first answer that clears is
        # taken a second in, not at 1.5 s (Max, 12-8: "speed everything up"). About --wait in all: the last read
        # keeps Polymarket's pace, so it can come a tenth of a second after. Always one read, however short the wait.
        until, first = time.time() + a.wait, True
        while first or time.time() < until - 0.05:
            first = False
            time.sleep(max(0.0, min(READ_S, until - time.time())))   # each read a second after the last, the first a second in
            _pace("read", READ_S)
            st, d = call("GET", "/v1/rfqs/quotes", query={"rfqId": rfq, "limit": 100})
            if st != 200:
                continue
            best = None   # the answers as they stand on this read: one withdrawn since the last is not accepted
            for q in d.get("quotes") or []:
                try:
                    bp = float(q.get("buyPrice") or 0)
                except (TypeError, ValueError):
                    continue
                if q.get("status", "QUOTE_STATUS_ACTIVE") == "QUOTE_STATUS_ACTIVE" and 0 < bp < 1 and q.get("id") and (not best or bp < best[0]):
                    best = (bp, q["id"], q.get("buyQtyDecimal"))
            if not best:
                why = "not bet: no maker answered"
                continue
            p, x = sgp.prob(sgp.american(c["j"])), slip_x(best[0])
            if x < min_x - 1e-9 or (want_x and x < want_x - 1e-9 and time.time() < until - 0.05 - READ_S):
                # Under `want_x` (the page's price less 1%) but at `min_x` or better (BET_SLIP_PCT, 12-18): taken only
                # on a read within a second of --wait's end, so a better maker answering late is not lost.
                why = f"not bet: Polymarket now pays {x:.2f}x for ${stake:g}, under the {min_x:.2f}x asked for"
                c["_seen"] = best[0]
                continue
            if p * x - 1 < min_ev - 1e-9:
                why = f"not bet: at {x:.2f}x the slip is {p * x - 1:+.1%} against today's fair value"
                c["_seen"] = best[0]
                continue
            bad = K.too_good(p * x - 1, x)
            if bad:
                return None, bad.replace("Kalshi", "Polymarket")
            # Sent once: an acceptance that timed out may have been taken, and a second would be a second bet.
            try:
                st, d = call("PUT", f"/v1/rfqs/{rfq}/quotes/{best[1]}/accept", {"acceptedSide": "SIDE_BUY"}, retry=False)
            except Refused as e:
                st, d = 0, {"message": f"refused: {e}"}
            accepted = True   # from here the request is closed by Polymarket, or must be left for the read below
            said = f"{st} {d.get('message') or d.get('error') or ''}".strip()
            if st not in (200, 201, 204):
                if 400 <= st < 500 and st not in (401, 403, 408, 429):
                    # Polymarket's own no (the quote was replaced or withdrawn): nothing was bought. One look all the same.
                    time.sleep(2)
                    if not grew():
                        if unread:
                            return None, f"Polymarket refused the acceptance ({said}), and your position could not be read to be sure. " + unsure
                        return None, f"not bet: Polymarket did not take the acceptance ({said}). Nothing was bought: press Bet again."
                    break
                for _ in range(4):   # no clear answer is not a no: the position says which
                    time.sleep(1.5)
                    if grew():
                        break
                else:
                    return None, f"Polymarket did not confirm the acceptance ({said}). " + unsure
            break
    finally:
        if not accepted:
            try:
                call("DELETE", f"/v1/rfqs/{rfq}")
            except Refused:
                pass
    if not accepted:
        return None, why or "not bet: no maker answered"
    # Last look (3 s) and the paired orders a second after: the quote's status says what the maker did,
    # the position says what was bought.
    status, order = None, None
    for _ in range(8):
        time.sleep(1.5)
        q = _quote(rfq, best[1])
        if q:
            status, order = q.get("status"), q.get("rfqCreatorOrderId") or order
        if status == "QUOTE_STATUS_DELETED":
            break
        if grew() and status in ("QUOTE_STATUS_EXECUTED", None):
            break
    if pos is None or abs(pos - pos0) <= 1e-6:
        if status == "QUOTE_STATUS_DELETED" and not grew() and not unread:
            return None, (f"not bet: the maker turned down {slip_x(best[0]):.2f}x in its last look. Nothing was bought: press Bet again.")
        if not grew():
            return None, (f"The acceptance of {slip_x(best[0]):.2f}x was sent (Polymarket has the quote as {status or 'unread'}). " + unsure)
    x = slip_x(best[0])
    finish(c, best[0], a.unit, a.kelly)
    tidy(c)
    bet = {"combo": sym, "stake": stake, "x": x, "quote": best[0], "order": order, "status": status,
           "contracts": abs(pos - pos0), "cost": round(cost - cost0, 4) if cost is not None and cost > cost0 else cost,
           "side": "yes" if pos > pos0 else "no", "at": time.time()}
    return {"bet": bet, "row": c}, None


COMBO_PREFIX = ("caoc-", "crossd-")   # a combo's symbol (docs: combos overview: "treat the combo symbol as opaque")
STAT_WORD = {"pts": "points", "reb": "rebounds", "ast": "assists", "tpm": "threes", "pra": "pts + reb + ast", "stl": "steals", "blk": "blocks",
             "rec": "receptions", "yds": "receiving yards", "td": "touchdowns", "att": "pass attempts", "cmp": "completions", "pyds": "passing yards",
             "ptd": "passing TDs", "int": "interceptions", "car": "carries", "ryds": "rushing yards", "rry": "rush + rec yards",
             "long": "longest reception"}
_MKT, _COMBO = {}, {}


def leg_of(slug, sell):
    """One leg of a held combo in the board's words: {"id", "side" ("yes", or "no" for a sell leg), "text",
    "player", "stat", "line"}. A player prop reads "25+ points" / "under 25 points" (Kalshi's milestone words,
    which the page shortens); anything else is the market's own question."""
    if slug not in _MKT:
        _MKT[slug] = market(slug) or {}
    m, side = _MKT[slug], "no" if sell else "yes"
    md = m.get("metadata") or {}
    stat = dict(TYPES, **STOCK_TYPES, **NFL_TYPES).get(m.get("sportsMarketType"))
    try:
        line = float(m["line"]) - 0.5 if stat else None
    except (KeyError, TypeError, ValueError):
        line = None
    if stat and line is not None and md.get("playerName"):
        n = int(round(line + 0.5))
        text = f"{md['playerName']} " + (f"under {n} {STAT_WORD[stat]}" if sell else f"{n}+ {STAT_WORD[stat]}")
        return {"id": slug, "side": side, "text": text, "player": md["playerName"], "stat": stat, "line": line}
    q = m.get("question") or m.get("title") or slug
    return {"id": slug, "side": side, "text": ("not: " if sell else "") + str(q), "player": "", "stat": "", "line": None}


def season_of(slug):
    """What a market of no game is about ("Regular Season Rushing Yards Leader"): its title is only a name."""
    m = _MKT.get(slug) or {}
    return m.get("question") if m.get("sportsMarketType") in (None, "", "futures") else None


def combo_legs(sym):
    """The held combo's legs (GET /v1/combos?symbol=), each as leg_of words it; [] when it can't be read."""
    if sym not in _COMBO:
        try:
            st, d = call("GET", "/v1/combos", query={"symbol": sym})
        except Refused:
            st, d = 0, {}
        cs = d.get("combos") if st == 200 else None
        c = next((c for c in cs or [] if c.get("id") == sym), (cs or [None])[0])
        _COMBO[sym] = [leg_of(L["symbol"], L.get("side") == "SIDE_SELL") for L in (c or {}).get("legs") or [] if L.get("symbol")]
    return _COMBO[sym]


def _title(legs, sym):
    return " · ".join(L["text"] for L in legs) or sym


def positions():
    """The account's open positions (--positions; the Polymarket tab's row lines and player cards, as
    scan_kalshi.positions is the Kalshi tab's): [{"ticker" (the combo's symbol), "contracts" (negative on the
    sold side), "cost" (dollars in), "fees", "title", "legs": [{"id", "side", "text", "player", ...}]}].
    Read only. "cost" is Polymarket's cost basis, which has the fee in it (docs: FAQ, "Your cost for a position
    includes the trading fee"), so "fees" is 0: adding the curve on top counted the fee twice and showed a bet
    at 3.23x as 3.04x (Max, 12-4: "Why did we buy at 3.04?? At FV").
    A market that is no combo has "single": true and its one leg, a short position being the No (Max, 1-1: "Make it bring
    in all plays from the 4 PMs"); the server lists it on My bets and Bet history alone."""
    import poly_combos   # (it reads this module)
    held, cursor = [], None
    for _ in range(50):
        q = {"limit": 100}
        if cursor:
            q["cursor"] = cursor
        st, d = call("GET", "/v1/portfolio/positions", query=q)
        if st != 200 or not isinstance(d, dict):
            raise SystemExit(f"Polymarket's positions could not be read: {st} {(d.get('message') or '') if isinstance(d, dict) else ''}".strip())
        for sym, p in (d.get("positions") or {}).items():
            if not sym or p.get("expired"):
                continue
            try:
                n = float(p.get("netPositionDecimal") if p.get("netPositionDecimal") is not None else p.get("netPosition") or 0)
                cost = abs(float(((p.get("cost") or {}).get("value")) or 0))
            except (TypeError, ValueError):
                continue
            if abs(n) < 1e-9:
                continue
            held.append({"ticker": str(sym), "contracts": n, "cost": round(cost, 4), "fees": 0.0, "at": _ms(p["updateTime"]) if p.get("updateTime") else None})
            if not str(sym).startswith(COMBO_PREFIX):
                held[-1]["single"] = True
        cursor = d.get("nextCursor")
        if d.get("eof", True) or not cursor:
            break
    for h in held:
        h["legs"] = [leg_of(h["ticker"], h["contracts"] < 0)] if h.get("single") else combo_legs(h["ticker"])
        h["title"] = _title(h["legs"], h["ticker"])
        for L in h["legs"]:   # ("said", "lg": as the Parlays tab words it, so a parlay held here is known on Kalshi's row of the same legs: utils/mybets.js)
            i = poly_combos.leg_info(_MKT[L["id"]]) if _MKT.get(L["id"]) else {}
            L.update(said=i.get("no" if L["side"] == "no" else "yes"), lg=i.get("lg"), game=i.get("game"))
        if h.get("single"):
            h["ask"] = season_of(h["ticker"])
    return held


def _settled_at(slug):
    """A market's settlement price (GET /v1/markets/{slug}/settlement), 0 to 1; None while it has not settled
    (404) or when it can't be read. The public gateway first, then the signed API."""
    for signed in (False, True):
        try:
            st, d = call("GET", f"/v1/markets/{slug}/settlement", signed=signed)
        except Refused:
            continue
        if st == 404:
            return None
        try:
            v = float((d or {}).get("settlement"))
        except (TypeError, ValueError):
            continue
        if 0 <= v <= 1:
            return v
    return None


def _settled_file():
    """Where combo settlement prices are kept between reads (poly_settled.json beside the boards: NBA_DATA_DIR,
    else /data/nba, else the temp dir). A settled price never changes, so a combo is asked about once, not at
    every 10-minute read of the account's history. Public prices only: nothing of an account's."""
    import tempfile
    for d in (os.environ.get("NBA_DATA_DIR"), "/data/nba", tempfile.gettempdir()):
        if d and os.path.isdir(d) and os.access(d, os.W_OK):
            return os.path.join(d, "poly_settled.json")
    return None


def combo_value(sym, cache=None):
    """combo_value_read, kept in `cache` ({symbol: price}) once it is known."""
    if cache is not None and sym in cache:
        return cache[sym]
    v = combo_value_read(sym)
    if cache is not None and v is not None:
        cache[sym] = v
    return v


def combo_value_read(sym):
    """What one contract of a combo settled at, 0 to 1, or None when it can't be told yet (Max, 12-4: "These did not
    void"; the resolution activity's realized figures read every settled combo as void). The combo's own
    settlement first (docs: combos-takers, "A combo settles on its own symbol"). Else its legs': a buy leg is worth
    its settlement, a sell leg 1 minus it; the combo is lost once any leg settles against it, and is the product of
    the legs once every leg has settled."""
    v = _settled_at(sym)
    if v is not None:
        return v
    legs = combo_legs(sym)
    if not legs:
        return None
    vals = []
    for L in legs:
        s = _settled_at(L["id"])
        if s is None:
            vals.append(None)
            continue
        w = 1 - s if L.get("side") == "no" else s
        if w <= 0.01:
            return 0.0
        vals.append(w)
    if any(w is None for w in vals):
        return None
    out = 1.0
    for w in vals:
        out *= w
    return out


def history(since=None):
    """Every combo the account has bought, from its activity (--history; GET /v1/portfolio/activities, every
    page): [{"ticker", "contracts" (bought), "cost" (dollars, before the fee), "fees" (the taker curve on each
    fill), "sold" (contracts sold back), "proceeds", "at" (epoch s of the first fill), "result" ("won", "lost",
    "void", or None while it has not settled), "revenue" (dollars it paid on settling), "settled" (epoch s),
    "legs", "title"}]. A fill that realises a profit or loss is a sale (a buy realises nothing). since: epoch
    seconds; activity before it is not read (newest first, so the read stops there). A market that is no combo has
    "single": true (Max, 1-1: "bring in all plays"), and is given only once it is over: settled ("contracts", "cost" and the
    side are the position's just before, a short one the No) or sold whole ("result" "sold", "pnl" what the sales made).
    Read only."""
    import poly_combos   # (it reads this module)
    alone = {}   # a single's trades: {symbol: {"at", "in", "got" (contracts bought, sold), "pnl", "last"}}

    def ts(s):
        try:
            return calendar.timegm(time.strptime(str(s)[:19], "%Y-%m-%dT%H:%M:%S"))
        except (TypeError, ValueError):
            return None

    def money(o):
        try:
            return float((o or {}).get("value"))
        except (TypeError, ValueError):
            return None

    def dec(p, k):
        try:
            v = p.get(k + "Decimal")
            return float(v if v is not None else p.get(k) or 0)
        except (TypeError, ValueError, AttributeError):
            return 0.0
    out, cursor = {}, None
    cfile = _settled_file()
    try:
        with open(cfile) as f:
            cache = {k: float(v) for k, v in json.load(f).items()}
    except (OSError, ValueError, TypeError, AttributeError):
        cache = {}
    n0 = len(cache)
    for _ in range(200):
        q = {"limit": 100}
        if cursor:
            q["cursor"] = cursor
        st, d = call("GET", "/v1/portfolio/activities", query=q)
        if st != 200 or not isinstance(d, dict):   # half a list would read as "nothing else was bought"
            raise SystemExit(f"Polymarket's activity could not be read: {st} {(d.get('message') or '') if isinstance(d, dict) else ''}".strip())
        acts, old = d.get("activities") or [], False
        for a in acts:
            kind = a.get("type")
            if kind == "ACTIVITY_TYPE_TRADE":
                t = a.get("trade") or {}
                sym = t.get("marketSlug") or ""
                at = ts(t.get("createTime"))
                if since and at and at < since:
                    old = True
                    continue
                if not sym or t.get("state") in ("TRADE_STATE_BUSTED", "TRADE_STATE_REJECTED"):
                    continue
                px, qty, pnl = money(t.get("price")), dec(t, "qty"), money(t.get("realizedPnl"))
                if not px or not qty:
                    continue
                if not sym.startswith(COMBO_PREFIX):
                    s = alone.setdefault(sym, {"at": at, "in": 0.0, "out": 0.0, "pnl": 0.0, "cost": 0.0, "last": at})
                    if pnl:
                        s["out"] += qty
                        s["pnl"] += pnl
                        s["cost"] += abs(money(t.get("costBasis")) or 0)   # (what the contracts sold had cost)
                    else:
                        s["in"] += qty
                    if at:
                        s["at"], s["last"] = min(s["at"] or at, at), max(s["last"] or at, at)
                    continue
                h = out.setdefault(sym, {"ticker": sym, "contracts": 0.0, "cost": 0.0, "fees": 0.0, "sold": 0.0, "proceeds": 0.0,
                                         "at": at, "result": None, "revenue": None, "settled": None})
                if pnl:
                    h["sold"] += qty
                    h["proceeds"] += px * qty
                else:
                    h["contracts"] += qty
                    h["cost"] += px * qty
                    h["fees"] += qty * fee(px, at) if 0 < px < 1 else 0
                if at and (not h["at"] or at < h["at"]):
                    h["at"] = at
            elif kind == "ACTIVITY_TYPE_POSITION_RESOLUTION":
                r = a.get("positionResolution") or {}
                sym = r.get("marketSlug") or ""
                b4 = r.get("beforePosition") or {}
                n = dec(b4, "netPosition")
                if sym and not sym.startswith(COMBO_PREFIX):
                    v = (cache[sym] if sym in cache else _settled_at(sym)) if abs(n) > 1e-9 else None
                    if v is not None:
                        cache[sym] = v
                        v = 1 - v if n < 0 else v
                        out[sym] = {"ticker": sym, "single": True, "no": n < 0, "contracts": abs(n), "cost": abs(money(b4.get("cost")) or 0), "fees": 0.0, "sold": 0.0, "proceeds": 0.0, "at": None,
                                    "result": "won" if v >= 0.99 else "lost" if v <= 0.01 else "void", "revenue": round(v * abs(n), 4), "settled": ts(r.get("updateTime"))}
                    continue
                if not sym:
                    continue
                h = out.setdefault(sym, {"ticker": sym, "contracts": 0.0, "cost": 0.0, "fees": 0.0, "sold": 0.0, "proceeds": 0.0,
                                         "at": ts(r.get("updateTime")), "result": None, "revenue": None, "settled": None})
                if n <= 0:   # nothing held on the buy side when it settled (sold first): no result to give
                    continue
                # The result is the combo's settlement price (combo_value), not this activity's realized figures,
                # which read every settled combo as void. Not told yet: no result, rather than a wrong one.
                v = combo_value(sym, cache)
                if v is None:
                    print(f"{sym}: settled on the account, settlement price not read", file=sys.stderr)
                    continue
                h.update(revenue=round(v * n, 4), settled=ts(r.get("updateTime")),
                         result="won" if v >= 0.99 else "lost" if v <= 0.01 else "void")
        cursor = d.get("nextCursor")
        if old or d.get("eof") is True or not cursor or not acts:   # (an eof left out is not the end while a cursor comes)
            break
    if cfile and len(cache) > n0:
        try:
            with open(cfile + ".tmp", "w") as f:
                json.dump(cache, f)
            os.replace(cfile + ".tmp", cfile)
        except OSError:
            pass   # asked again at the next read
    for sym, s in alone.items():
        if sym in out:
            out[sym]["at"] = s["at"]
            if s["cost"] > 0:   # part of it sold first: its dollars in and out are in the bet's ("part": no one price)
                out[sym].update(part=True, cost=out[sym]["cost"] + s["cost"], revenue=round(out[sym]["revenue"] + s["cost"] + s["pnl"], 4))
        elif s["in"] > 0 and s["cost"] > 0 and abs(s["in"] - s["out"]) < 1e-6:   # sold whole before it settled
            out[sym] = {"ticker": sym, "single": True, "no": None, "contracts": s["in"], "cost": s["cost"], "fees": 0.0, "sold": s["out"], "proceeds": s["cost"] + s["pnl"], "at": s["at"],
                        "result": "sold", "pnl": round(s["pnl"], 4), "revenue": None, "settled": s["last"]}
    for h in out.values():
        h["legs"] = [leg_of(h["ticker"], bool(h["no"]))] if h.get("single") else combo_legs(h["ticker"])
        h["title"] = _title(h["legs"], h["ticker"])
        for L in h["legs"]:   # (the words and the league the Parlays tab has: a game line's own here is a whole question)
            i = poly_combos.leg_info(_MKT[L["id"]]) if _MKT.get(L["id"]) else {}
            L.update(said=i.get("no" if L.get("side") == "no" else "yes"), lg=i.get("lg"), game=i.get("game"))
        for k in ("cost", "fees", "proceeds"):
            h[k] = round(h[k], 4)
    return [h for h in out.values() if h["contracts"] > 0 or h["result"]]   # a settlement alone: a bet bought before `since`


# The options whose default is rules.py's
RULE_OPTS = dict({k: k for k in ("leg_min", "max_fair", "pts_floor", "pts_floor_line", "dd_min", "min_r", "stock_r", "tri_pts", "tri_r", "line_r",
                                   "lo", "hi")},
                 kalshi_spread="book_spread")   # this book's own book where Novig's is not tight: rules.py's book_spread


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--league", default="nba", help="nba3, nba, nbatri, nbaline, nbastk, nbagame (nbaall: the NBA scan, every build, best expected value first up to --allow); nfl, nflline, nfltri, nflq1 (nflall); cbb, cfb (server.js sends them as polynba3 ...)")
    ap.add_argument("--dry", action="store_true", help="list the slips, ask for no price (no key needed)")
    ap.add_argument("--list", action="store_true", help="what is listed and how tight its books are (no key needed)")
    ap.add_argument("--check", action="store_true", help="make one signed read to see that the key is accepted")
    ap.add_argument("--json", action="store_true", help="stream events as JSON lines (server.js: the Polymarket boards)")
    ap.add_argument("--requote", action="store_true", help="re-ask the one slip given as JSON on stdin; print it as JSON")
    ap.add_argument("--price-only", action="store_true",
                    help="with --requote: the row's legs as they came (server.js: at the live refresh's reads), only Polymarket asked (scan.price_only)")
    ap.add_argument("--positions", action="store_true", help="the account's open combo positions, as JSON (read only)")
    ap.add_argument("--history", action="store_true", help="every combo the account bought, with its result, as JSON (read only)")
    ap.add_argument("--since", type=float, default=None, help="--history: epoch seconds; activity before it is not read")
    ap.add_argument("--bet", action="store_true",
                    help='BUYS the slip given on stdin as {"row", "stake", "min_x", "min_ev"}; prints the bet as JSON (the page\'s Bet button)')
    ap.add_argument("--max", type=int, default=None, help="each board's builder keeps at most this many slips (0: all, the default since 12-8; it was 120, 80 on the three-leg boards)")
    ap.add_argument("--leg-min", type=float, default=None)
    ap.add_argument("--max-fair", type=float, default=None)
    # Read by scan_kalshi.candidates, which took 0 and 0.25 for them while this scanner had no such options (rules.py)
    ap.add_argument("--pts-floor", type=float, default=None, help="nba, nba3, nbatri: no slip on a player whose chance of 10+ points is under this (0: no floor; 30%%, as Kalshi since 12-8)")
    ap.add_argument("--pts-floor-line", type=int, default=None, help="the points --pts-floor is the chance of (10: 10+)")
    ap.add_argument("--dd-min", type=float, default=None, help="nba, nbatri: a double-double leg has a fair value of at least this")
    ap.add_argument("--min-r", type=float, default=None)
    ap.add_argument("--stock-r", type=float, default=None, help="nbastk: smallest r for a steals / blocks slip")
    ap.add_argument("--tri-pts", type=float, default=None)
    ap.add_argument("--tri-r", type=float, default=None)
    ap.add_argument("--line-r", type=float, default=None, help="nflline, nfltri: smallest |r| between a prop and a game line")
    ap.add_argument("--per", type=int, default=None, help="pairings or slips a player (2; 3 on nfltri), as scan_kalshi.py")
    ap.add_argument("--no-unders", dest="unders", action="store_false", help="nfl, nflline: ask no player-prop Unders")
    ap.add_argument("--max-spread", type=float, default=novig.MAX_SPREAD, help="widest Novig book a leg's fair value is read from")
    ap.add_argument("--kalshi-spread", type=float, default=None, help="widest Polymarket book a leg's fair value is read from when Novig has none (rules.py book_spread: 0.05)")
    ap.add_argument("--no-nest", dest="nest", action="store_false", help="no combined-stat slips (points + PRA and the like)")
    ap.add_argument("--nest-max", type=int, default=0, help="at most this many combined-stat slips a pass, on top of --max (0: all, since 12-8; it was 60)")
    # No count since 12-8 (400 and 100 new on the NBA scan before): new combos at the week's pace (new_allowed), the pass
    # time-boxed (rules.BUDGETS POLY_PASS_MIN, 15 minutes).
    ap.add_argument("--allow", type=int, default=0, help="the most slips a pass asks, every board and build together, best first (0: all)")
    ap.add_argument("--new-max", type=int, default=None,
                    help="of those, the most whose combo is new to Polymarket (each makes one). Default: the week's pace (new_allowed)")
    ap.add_argument("--no-record", action="store_true", help="--dry: rank as if no scan had been recorded")
    ap.add_argument("--lo", type=float, default=None)
    ap.add_argument("--hi", type=float, default=None)
    ap.add_argument("--stake", type=float, default=100.0, help="dollars each request for quote is sized at")
    ap.add_argument("--wait", type=float, default=3.0, help="seconds to wait for makers' answers")
    ap.add_argument("--polls", type=int, default=1, help="reads of the answers within --wait (reading quotes is 1 a second for the account)")
    ap.add_argument("--workers", type=int, default=4, help="slips in flight at once: their waits overlap, the calls stay 1 a second")
    ap.add_argument("--before", type=float, default=None, metavar="MS", help="only games starting before this time (epoch ms)")
    ap.add_argument("--unit", type=float, default=250.0)
    ap.add_argument("--kelly", type=float, default=0.25)
    ap.add_argument("--top", type=int, default=25)
    K.shard_args(ap)
    a = ap.parse_args()
    a.league = a.league[4:] if a.league.startswith("poly") else a.league
    if a.league not in BOARDS + tuple(GROUPS):   # --requote: server.js names the row's sport (nba, nfl, cbb)
        raise SystemExit("--league is one of " + ", ".join(BOARDS + tuple(GROUPS)))
    sport = "nfl" if a.league.startswith("nfl") else a.league if a.league in COLLEGE else "nba"
    # The slip rules (rules.py): every option left at None takes Polymarket's value for the sport
    rules.fill(a, "polymarket", sport, RULE_OPTS, None if a.league in GROUPS else a.league)
    a.update, raw_max, raw_per = False, a.max, a.per
    if a.check:
        try:
            st, d = call("GET", "/v1/rfqs/user-id")
        except Refused as e:
            raise SystemExit(f"Polymarket refused the key: {e}")
        print("key accepted" if st == 200 else f"unexpected answer: {st} {d}")
        return
    SEEN["spread"] = a.kalshi_spread
    if a.list:
        if sport != "nba":
            raise SystemExit("--list is the NBA props only")
        show_list(poly_props(a.before, stocks=True), a)
        return
    if not a.dry:
        _signer()   # no key, or one that can't be read: say so before anything is fetched
    if a.positions or a.history:
        try:
            print(json.dumps(positions() if a.positions else history(a.since)))
        except Refused as e:
            raise SystemExit(f"Polymarket refused the key: {e}")
        return
    if a.bet:
        ask_ = json.load(sys.stdin)
        a.league = sport
        try:
            got, why = place(ask_["row"], a, float(ask_["stake"]), float(ask_["min_x"]), float(ask_.get("min_ev", 0)), float(ask_.get("want_x") or 0) or None)
        except Refused as e:
            got, why = None, f"Polymarket refused the request: {e}"
        if not got:
            # the row as the press found it (scan_kalshi.refused_row): the turned-down answer, else the row's own price
            c = ask_["row"]
            seen, fresh = c.pop("_seen", None), c.pop("_repriced", False)
            q = seen if seen is not None else c.get("quote")
            got = {"error": why}
            if fresh and 0 < (q or 0) < 1 and 0 < (c.get("j") or 0) < 1:
                got["row"] = finish(c, q, a.unit, a.kelly)
        print(json.dumps(got))
        return
    if a.requote:
        c = json.load(sys.stdin)
        a.league = sport
        row, why = requote(c, a)
        print(json.dumps(row if row else {"error": why}))
        return
    memo = {}

    def props(before=None, series=None):   # one read of Polymarket's markets for all of a sport's boards
        lg = "nfl" if series is K.NFL_SERIES else "nba"
        stk = lg == "nba" and bool(series) and any(v in K.price.STOCKS for v in series.values())   # the Steals + Blocks board's read
        if (lg, stk) not in memo:
            memo[(lg, stk)] = poly_props(before, league=lg, stocks=stk)
        return json.loads(json.dumps(memo[(lg, stk)]))
    # Polymarket's double-double markets are not read here, so a player's 10+ points, rebounds and assists lines are
    # held to Kalshi's double-double (public, no key), as the Kalshi board holds them to its own (Max, 12-5: Edey's
    # "10+ PTS · 10+ REB" at fair +567 with Kalshi's double-double at 13 / 14). Read once a scan.
    dd_memo = {}

    def dd_other(before):
        if before not in dd_memo:
            dd_memo[before] = kalshi_props(before, K.DD_SERIES)
        return dd_memo[before]
    # scan_kalshi's boards read Polymarket's markets for Kalshi's: Polymarket's book for the shared builders (book.Book;
    # what each hook is: book.HOOKS). Every hook not named here is Kalshi's own.
    K.use(Book(
        "polymarket",
        kalshi_props=props, nfl_game_rows=nfl_line_rows, cbb_games=cbb_rows, cfb_games=cfb_rows,
        # the NBA game-line board (K.nbagame_candidates) on Polymarket's NBA game markets
        nba_game_rows=lambda a_: nfl_line_rows(a_, league="nba", leave=("q1win", "q1cover", "q1over")),
        # NFL first quarter + first touchdown (K.nflq1_candidates) on Polymarket's markets, each leg read off Kalshi's too
        nfl_q1_rows=poly_q1_rows, nfl_q1_other=K.kalshi_q1_rows, nfl_q1_books=("polymarket", "kalshi"),
        # Steals + Blocks: a milestone with no tight book here takes Kalshi's on the same line (public, no key)
        stock_other=lambda before: kalshi_props(before, K.STOCK_SERIES),
        dd_other=dd_other,
        # The best players' builds read Polymarket's game lines (above), whose team codes are the line key's
        prop_team=lambda t: NBA_CODE.get(t, t),
        book_of_ev="polymarket"))   # its own record of what each slip paid (nba_builds.save_ev)
    one_board = a.league in K.ONE_BOARD   # (not "one": that is the worker below, and a function is never false)
    build = {"nfl": K.nfl_candidates, "nflline": K.nflline_candidates, "nfltri": K.nfltri_candidates, "nflq1": K.nflq1_candidates, "cbb": lambda b: K.cfb_candidates(b, "cbb"), "cfb": K.cfb_candidates,
             "nbastk": K.stock_candidates, "nbagame": K.nbagame_candidates, "nbaline": K.nbaline_candidates}
    import copy
    group = a.league in GROUPS
    def build_all():
        cands, d, boards, t_read = [], None, [], time.time()   # t_read: before any book is read (K.stamp_read)
        for lg in GROUPS.get(a.league, (a.league,)):
            b = copy.copy(a)
            b.league, b.max = lg, raw_max if raw_max is not None else 0   # (no board's own count since 12-8)
            # slips a player: rules.py's per (2), the three-leg board's tri_per (3)
            b.per = raw_per if raw_per is not None else rules.get("polymarket", lg if lg in COLLEGE else "nfl" if lg.startswith("nfl") else "nba",
                                                                  "tri_per" if lg == "nfltri" else "per", lg)
            cs, d = build.get(lg, K.candidates)(b)
            if lg == "nflq1" and not NFLQ1_ON:
                cs = []   # off since 12-15 (NFLQ1_ON); built, so the pass's data is read as before, and nothing asked
            if lg.startswith(("nba", "nfl")):   # the longest fair value, +700, cut as Kalshi's main cuts it (Max, 12-8: "+700 works")
                cs = book_util.cut_long(cs, a.max_fair)
            for c in cs:
                tidy(c)
                if one_board:
                    nba_builds.tag(c)
                elif group:
                    c["board"] = "kalshipoly" + lg
            if not one_board:
                boards.append(("kalshipoly" + lg, cs))
            cands += cs
        K.stamp_read(cands, t_read)
        return cands, {"generated_at": (d or {}).get("generated_at") or ""}, boards
    # (a split pass: built once, by part 1, and read by the others: scan_kalshi.shard_slate)
    cands, d, boards = K.shard_slate(a, build_all, (SEEN, K.SEEN))
    # A player's slips together, players in the order their games start (as the Kalshi tabs ask); a college
    # game's two slips are a "player's".
    first, tip = {}, {}
    for i, c in enumerate(cands):
        first.setdefault(c["id"], i)
        tip[c["id"]] = min(tip.get(c["id"], float("inf")), c.get("starts") or float("inf"))
    cands.sort(key=lambda c: (tip[c["id"]], first[c["id"]]))
    t0 = time.time()

    def emit(e):
        if a.json:
            print(json.dumps(e), flush=True)
    if not cands and not a.dry and a.json and sport == "cbb":
        raise SystemExit("Nothing listed yet: Polymarket lists no college basketball game starting in the next 36 hours with open lines."
                         if not SEEN.get("cbb") else
                         f"No slip to ask: Polymarket lists lines on {SEEN['cbb']} college games starting in the next 36 hours, "
                         "and none was found on Novig's CBB board with a tight book on a line both list.")
    if not cands and not a.dry and a.json and sport == "cfb":
        raise SystemExit("Nothing listed yet: Polymarket lists no college football game in the next 8 days with open lines."
                         if not SEEN.get("cfb") else
                         f"No slip to ask: Polymarket lists lines on {SEEN['cfb']} college football games, and none was "
                         "found on Novig's CFB board with a tight book on a line both list.")
    if not cands and not a.dry and a.json and sport == "nfl":
        raise SystemExit("Nothing listed yet: Polymarket has no open NFL player props on a game that has not started. "
                         "It lists a game's props in the days before it. Fetch again later." if not SEEN.get("nfl") else
                         f"No slip to ask: Polymarket lists open props on {SEEN['nfl']} NFL players in games that have not started, "
                         "and none makes a slip with a tight book on each leg.")
    if not cands and not a.dry and a.json:
        if not K.SEEN.get("kalshi"):   # nothing is broken: the page shows this line plainly, not as a failed scan
            raise SystemExit("Nothing listed yet: Polymarket has no open NBA player props on a game that has not started. "
                             "It lists a game's props some hours before its tip. Fetch again later.")
        raise SystemExit(f"No slip to ask: Polymarket lists open props on {K.SEEN['kalshi']} players in games that have not started "
                         f"({K.SEEN['known']} of them in the data), and Novig lists {K.SEEN['novig']} NBA prop markets.")
    cands, boards = K.shard_take(a, cands, boards or [(None, cands)])   # --shard i/n: this pass's share of the games (the Kalshi group's Polymarket keys)
    # after the split: each key spends its own allowance on its own games, every board in one queue, best first (12-8)
    had = known()["legs"]   # (read once: the combos Polymarket has given this account)
    cands = K.queue(a, cands, K.BOOK.book_of_ev, emit, lambda c: leg_key(c["legs"]) not in had, new_allowed(a), in_order=True)
    if one_board or not group:
        boards = [(None, cands)]
    else:
        kept_ = {id(c) for c in cands}
        boards = [(b, [c for c in cs if id(c) in kept_]) for b, cs in boards]
    for board, cs in boards:
        emit(dict({"type": "start", "total": len(cs), "players": len({c["id"] for c in cs}), "league": board or "kalshipoly" + a.league,
                   "data": d["generated_at"][:10], "at": t0}, **({"board": board} if group and board else {})))
    if a.dry:
        import collections
        for c in cands:
            print(f"{c['player'][:26]:26s} {c['label'][:44 if sport == 'nba' else 70]:44s} r {c['r']:+.2f} fair {sgp.american(c['j']):+5d}  legs "
                  + " / ".join(f"{L['p']:.2f} ({L['src']})" for L in c["legs"]))
        n = collections.Counter(L["src"] for c in cands for L in c["legs"])
        print(f"{len(cands)} slips on {len({c['id'] for c in cands})} {'games' if sport in COLLEGE else 'players'} (Polymarket lists {SEEN.get(sport)}"
              + (f", {K.SEEN.get('known')} in the data" if sport == "nba" else "") + f"); legs priced off {dict(n)}, "
              f"{sum(1 for c in cands if any(L.get('sell') for L in c['legs']))} with a sell leg, "
              f"{sum(1 for c in cands if c['rough'])} slips with a leg on a book wider than {a.max_spread * 100:g}c, "
              f"{sum(1 for c in cands if all(L.get('nv') for L in c['legs']))} that Novig can price too")
        return
    rows, refused, why_refused = [], 0, ""
    import concurrent.futures
    box = book_util.TimeBox(rules.budget("POLY_PASS_MIN") * 60)   # the pass's time to ask (12-8: 15 minutes), best first

    def one(c):
        if box.over():   # not asked this pass: the next one starts from the top of the list again
            box.skipped += 1
            return c, None, None, None
        try:
            why = poly_check(c) if sport in COLLEGE else None   # before a price is asked: a wrong game is never shown
            p, why = (None, why) if why else ask(c, a)
        except Refused as e:
            return c, None, "Polymarket refused the key", str(e)
        if p:
            finish(c, p, a.unit, a.kelly)
            K.flag_too_good(c, "Polymarket")
            K.no_others(c)
        return c, p, why, None
    t_ask = time.time()
    with concurrent.futures.ThreadPoolExecutor(max(1, a.workers)) as pool:
        for c, p, why, ref in pool.map(one, cands):
            if ref:
                refused, why_refused = refused + 1, ref
                if not rows and refused >= REFUSED_AFTER:
                    pool.shutdown(wait=False, cancel_futures=True)
                    raise SystemExit(f"Polymarket is refusing this key's requests: {why_refused}")
            if p:
                rows.append(c)
                emit(dict(c, type="row"))
                if not a.json:
                    print(f"{len(rows)}/{len(cands)} " + lines(c).replace("\n       ", " | "), flush=True)
            elif why is None:   # past the pass's time box: not asked
                continue
            else:
                emit(dict({"type": "miss", "key": c["key"], "player": c["player"], "label": c["label"], "why": why},
                          **({"board": c["board"]} if c.get("board") else {})))
                if not a.json:
                    print(f"   --   {c['player'][:26]} {c['label'][:34]}: {why}", file=sys.stderr)
    ask_s = time.time() - t_ask
    K.shard_speed_note(len(cands), ask_s)   # how fast this key asked, for the next split (scan_kalshi.shard_take)
    if box.skipped:
        print(f"time box: {box.skipped} of {len(cands)} slips not asked ({rules.budget('POLY_PASS_MIN')} minutes a pass)", file=sys.stderr)
    nba_builds.save_ev(K.BOOK.book_of_ev, rows, sport)   # what each priced slip paid, for the next scan's queue (every board since 12-8)
    for board, cs in boards if group and not one_board else ():
        emit({"type": "done", "board": board, "quoted": len(cs), "seconds": time.time() - t0, "at": time.time()})
    emit({"type": "done", "quoted": len(cands) - box.skipped, "priced": len(rows), "seconds": time.time() - t0, "ask_seconds": round(ask_s),
          "unasked": box.skipped, "at": time.time()})
    if a.json:
        return
    rows.sort(key=lambda c: -c["ev"])
    print(f"\n{len(rows)} of {len(cands)} priced in {time.time() - t0:.0f}s, best first. PM: Polymarket after its fee.")
    for c in rows[:a.top or None]:
        print(lines(c))
    if rows:
        raw = statistics.median(c["j"] * c["raw_x"] - 1 for c in rows)
        print(f"\nMedian EV {statistics.median(c['ev'] for c in rows):+.1%} after the fee ({raw:+.1%} before it); above fair on {sum(1 for c in rows if c['ev'] > 0)} of {len(rows)}.")


if __name__ == "__main__":
    try:
        main()
    finally:   # (before an exit's own message, so that stays the last line on stderr: server.js reads the last)
        unread_say()
