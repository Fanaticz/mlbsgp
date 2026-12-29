#!/usr/bin/env python3
"""ProphetX NBA and NFL SGP scan: the scanner's slips, priced as ProphetX parlays.

  python3 scan_prophetx.py --dry      # the slips it would ask, no price asked
  python3 scan_prophetx.py            # ask them and print the best
  python3 scan_prophetx.py --json     # one JSON event per line (server.js: the ProphetX NBA board)
  python3 scan_prophetx.py --league nfl [--dry]   # NFL (the ProphetX NFL board): see "NFL" at the end
  python3 scan_prophetx.py --league nhl [--dry]   # NHL (the ProphetX NHL board): see "NHL" below
  python3 scan_prophetx.py --league cfb [--dry]   # college football (the ProphetX CFB board)
  python3 scan_prophetx.py --league cbb [--dry]   # college basketball (the ProphetX CBB board)
  python3 scan_prophetx.py --league soccer [--dry]   # soccer (the ProphetX Soccer board): see "Soccer" near the end

NFL (Max, 12-3: add nfl to prophetX): the Kalshi NFL boards' slips (scan_kalshi.nfl_candidates,
nflline_candidates, nfltri_candidates) built on ProphetX's markets in place of Kalshi's, as
scan_polymarket.py does for Polymarket: px_nfl_props and px_nfl_games put prophetx.co's public
market data (no key) in the shape those read. A prop leg's fair value is Novig's book on its line
and Kalshi's, Polymarket's and, since 12-24, ProphetX's own off their live feeds (scan.two_books; px_live.py). The
offers on the public list are up to a minute old and never price a leg. A game line is priced off the same books by
the one rule (book_util.line_fair; scan_kalshi.nfl_games). --league nflline or
nfltri asks one kind.

NHL (Max, 12-4: "Add nhl to prophetx too"): the Kalshi NHL board's slips (scan_kalshi.nhl_candidates: two
linemates' goal, assist and point legs, Yes + Yes) built on ProphetX's NHL markets the same way: px_nhl_props
puts its goal scorer (Yes / No), assists and points markets in the shape kalshi_props gives. ProphetX's props
don't name a skater's team: it is the teammates file's (the pairs are 15+ games together, this season and last).

College football (Max, 12-4: "Add cfb everywhere and to compare tab"): the Novig CFB board's slips, as the Kalshi
and Polymarket CFB boards ask them (scan_kalshi.cfb_candidates), on ProphetX's college lines (px_cfb_games). Every
leg's fair value is Novig's; a game is matched by day and both teams.

College basketball (Max, 12-5: "Add px for cbb. Same scans"): the Novig CBB board's slips the same way, on ProphetX's
college basketball lines (px_cbb_games). ProphetX lists no college team totals, so those slips are left out: a spread
with the total, and the first-half spread with the game's (that leg's fair value Novig's own book, as on the CBB tab).

It began with a slip (Max, 12-2: Pritchard Over 3.5 assists + Over 19.5 PRA at +187 on
ProphetX; can we do ProphetX). What it asks, per player with ProphetX props on a game that
has not started, every leg an Over:
  1  Points + Threes (the player's shrunk correlation, as on the Novig board).
  2  His other pairs where r is at least --min-r: points + rebounds, points + assists,
     rebounds + assists, rebounds + threes, assists + threes.
  N  Combined stats: a stat with a combined stat it is part of, and two combined stats
     that share a part (scan_kalshi.NEST_PAIRS, 15 pairings; Novig won't combine these).
     The r is scan_kalshi.nest_r, his own games blended in, and 0.005 comes off the
     slip's chance, as on the Kalshi board. --no-nest leaves them out.
  T  Teammates: each team's two highest points lines, as unrelated legs
     (scan.nba_mate_candidates has the measurement).

Lines and fair value: ProphetX lists a ladder of Over / Under lines a stat (assists 0.5 to
12.5). Each of those lines is priced off Novig's and Kalshi's books on the same line, by
the rule every NBA board uses (scan.two_books: each book devigged worst case, weighed by its size over its width; Max,
12-2: use Novig / Kalshi for 20+ PRA), Polymarket's off its live feed too, and the leg sits on
the one nearest even money. Where none has a book on any of his lines there is no leg: ProphetX's
own offers are only what a slip pays, not a fair value (Max, 12-5: "I think we could just do
Kalshi and Novig. Those are the 2 largest PMs", then "I guess add poly websocket"). The legs are
joined with the same Gaussian copula as the Novig board.

Lines are read with the Trading API (PROPHETX_ACCESS_KEY / PROPHETX_SECRET_KEY:
POST /auth/login, GET /mm/get_sport_events, GET /v4/mm/get_multiple_markets). Read only:
the script has no call that places, confirms or cancels anything.

Price: a parlay on ProphetX is a request for quote to its market makers. The price asked
here is the one its website shows a visitor who is not logged in (POST
www.prophetx.co/parlay/public/api/v1/user/request, no key). It answers with the makers'
offers, each a price and the stake it is good for; a slip's price is --stake dollars
filled from the best offer down. Each slip is asked twice, a second and a half apart,
and the better answer kept (ask): the first ask often returns before every maker has. That price is before ProphetX's fee.
The fee is ProphetX's Fee Schedule for Parlay Contracts (v1.4, 12-2, linked from
prophetx.co/t-c/trading-fees): the taker pays F(p) = 0.025 x (1 - p) / (0.27 + p) + 0.006 of
the trade's cost on top, p the order price's implied chance. So $1 pays 1 / (p x (1 + F(p)))
(slip_x): 4.4% at p 0.24, 1.6% at 0.65. --fee sets a flat share instead. This call is
not in ProphetX's published API: it can change or be refused without notice.
"""
import argparse
import calendar
import json
import math
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import keepalive  # noqa: E402  one connection a host, kept open (keepalive.py)

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import hold  # noqa: E402  a pass makes way for a Fetch PM
import novig  # noqa: E402
import price  # noqa: E402  shrunk_r
import scan  # noqa: E402  usable, main_line, NBA_MATE_R, NBA_MATE_MIN
import nba_builds  # noqa: E402  which builds take Unders (UNDER_BUILDS, under_ok)
from book import Book  # noqa: E402  ProphetX's hooks for the shared builders (book.py, px_book)
import book_util  # noqa: E402  the book-neutral helpers (cut_long, is_line, the combined-stat r)
import builds  # noqa: E402  the slip builders every book runs (nba_pairs, nba_pts_threes, nba_mates)
import scan_kalshi as kal  # noqa: E402  pick_leg, kalshi_props, the builders; nothing of Kalshi's is asked
import rules  # noqa: E402  the slip rules every book shares (rules.py)
import sgp  # noqa: E402  joint, american, devig_worst, prob, load

API = os.environ.get("PROPHETX_API") or "https://cash.api.prophetx.co/partner"   # PROPHETX_API: its sandbox, https://api.sandbox.prophetx.dev/partner
QUOTE = "https://www.prophetx.co/parlay/public/api/v1/user/request"
NBA = 132            # ProphetX's tournament id for NBA games
OVER, UNDER = 12, 13  # its outcome ids on an Over / Under market
SUB = {"player_total_points": "pts", "player_total_rebounds": "reb", "player_total_assists": "ast",
       "player_total_three_pointers_made": "tpm", "player_total_points_rebounds_assists": "pra",
       "player_total_points_rebounds": "pr", "player_total_points_assists": "pa", "player_total_rebounds_assists": "ra"}
ENDS = (" Total Points, Rebounds & Assists", " Total Points & Rebounds", " Total Points & Assists", " Total Rebounds & Assists",
        " Total Three Pointers Made", " Total Points", " Total Rebounds", " Total Assists")
WORD = {"pts": "PTS", "reb": "REB", "ast": "AST", "tpm": "3PM", "pra": "PRA", "pr": "PTS+REB", "pa": "PTS+AST", "ra": "REB+AST"}
PACE_S = 0.3          # between two slips
AGAIN_S = 1.5         # between a slip's two asks (ask)
DUST = -2000          # an offer at a longer price-on than this is a placeholder, not a book
_SESSION = {}
KEY_GAP_S = float(os.environ.get("PX_KEY_GAP_S") or 1.5)   # the least time between two Trading API reads (get)
WAIT_429 = (5, 15, 30)  # seconds waited on a 429 before the same slip is asked again
_LAST = {}              # the last refused quote's status and the start of its answer, for the board's error
_SAID = {}              # the last quote answered with no price (a 400, ...): its status and the start of its answer
# Slips asked at once (Max, 12-3: "PX scans really slow"). One at a time a slip took ~4-5 s (two asks 1.5 s apart, the
# Novig quote, the pace), so 415 slips were half an hour. PX_WORKERS sets it; a 429 to any of them pauses them all (_HOLD).
WORKERS = max(1, min(12, int(os.environ.get("PX_WORKERS") or 8)))
_HOLD = [0.0]           # no quote is sent before this time (a 429 sets it for every worker)
_LOCK = threading.Lock()
# The quote's pace (12-13: an NBA Fetch right after an NFL pass was refused 429 from its first ask and gave up in 60 s,
# "0 slips priced"). ProphetX's public quote is limited by address (its 429 is an HTML page, not JSON). Two things made
# it worse: when a hold ran out, all 8 workers asked again in the same instant, and the next pass started at full speed
# into a limit the last one had just hit. Now every send waits its turn GAP apart; a 429 doubles the gap (to GAP_MAX)
# and an answer eases it back. A pass keeps its gap and hold in a file (PACE_FILE), so the next pass starts where this
# one left off. Only passes use the file (main sets _PACE["shared"]); a Fetch PM, a Bet, a ↻ never wait on it.
GAP_MIN = max(0.0, float(os.environ.get("PX_QUOTE_GAP_S") or 0.25))   # the least time between two quote sends, all workers
GAP_MAX = 6.0
GIVE_UP_S = float(os.environ.get("PX_GIVE_UP_S") or 240)   # a pass stops when nothing but 429s has come back this long
_PACE = {"gap": GAP_MIN, "next": 0.0, "ok": 0.0, "shared": False}
# How fast an answer eases the gap back (12-17). At 0.9 an answer, ten answers took a 2 s gap back under 1 s, into the
# limit again: the first passes after the Novig price came off (CBB, 136 sends in 234 s) drew a 429 on one send in five
# (27), each holding every worker 5 s, and the workers spent 952 s waiting their turn against 38 s on ProphetX's
# answers. At 0.97 the gap settles just under ProphetX's limit instead of bouncing off it.
EASE = min(0.999, max(0.5, float(os.environ.get("PX_GAP_EASE") or 0.97)))
# A slip's second ask only where it can matter (12-17, Max: "ProphetX is finding almost no plays"): two asks a slip
# halve the slips a pass gets through ProphetX's limit. The second answer pays more on most slips (12-2: +116 to +136
# among them), so it is kept for a slip whose first answer is within PX_AGAIN_EV (-0.10) of a 0% EV; one further off
# than that is not turned into a play by the second answer.
AGAIN_EV = float(os.environ.get("PX_AGAIN_EV") or -0.10)


def _pace_path():
    d = os.environ.get("NBA_DATA_DIR") or "/data/nba"
    if not os.path.isdir(d):
        import tempfile
        d = tempfile.gettempdir()
    return os.path.join(d, "px_quote_pace.json")


def pace_load():
    """A pass starts at the last pass's gap (eased by half a minute's answers it didn't see) and waits out its hold."""
    _PACE["shared"] = True
    try:
        with open(_pace_path()) as f:
            j = json.load(f)
        age = time.time() - float(j.get("at") or 0)
        if 0 <= age < 900:
            _HOLD[0] = max(_HOLD[0], float(j.get("hold") or 0))
            _PACE["gap"] = min(GAP_MAX, max(GAP_MIN, float(j.get("gap") or GAP_MIN) * 0.5 ** (age / 120)))
    except (OSError, ValueError, TypeError):
        pass


def _pace_save():
    if not _PACE["shared"]:
        return
    try:
        tmp = _pace_path() + ".tmp"
        with open(tmp, "w") as f:
            json.dump({"hold": _HOLD[0], "gap": _PACE["gap"], "at": time.time()}, f)
        os.replace(tmp, _pace_path())
    except OSError:
        pass


# Where a pass's time goes (12-17, Max: "ProphetX is finding almost no plays": every pass priced about one slip in 6 s,
# whatever its time box, and nothing in the log said why). Worker-seconds waiting for a turn at the quote, waiting on
# ProphetX's answer, and sends / 429s; the pass's "done" line carries them to the server's log.
TIMES = {"turn_s": 0.0, "quote_s": 0.0, "sends": 0, "r429": 0}


def _turn():
    """Wait for this worker's turn at the quote: after any 429 hold, and GAP after the last send."""
    with _LOCK:
        start = max(time.time(), _HOLD[0], _PACE["next"])
        _PACE["next"] = start + _PACE["gap"]
    left = start - time.time()
    if left > 0:
        with _LOCK:
            TIMES["turn_s"] += left
        time.sleep(left)


def _answered(st, wait=0):
    """After a send: a 429 holds every worker `wait` s and doubles the gap; any other answer eases it."""
    with _LOCK:
        if st == 429:
            _HOLD[0] = max(_HOLD[0], time.time() + wait)
            if time.time() - _PACE.get("bumped", 0.0) > 2.0:   # the 8 workers' 429s of one burst double it once
                _PACE["gap"] = min(GAP_MAX, max(0.5, _PACE["gap"] * 2))
                _PACE["bumped"] = time.time()
            _PACE["next"] = max(_PACE["next"], _HOLD[0])
        else:
            _PACE["ok"] = time.time()
            _PACE["gap"] = max(GAP_MIN, _PACE["gap"] * EASE)
    if st == 429:
        _pace_save()



def fee_rate(p):
    """ProphetX's parlay taker fee, a share of the trade's cost charged on top (Fee Schedule for
    Parlay Contracts v1.4, 12-2): 0.025 x (1 - p) / (0.27 + p) + 0.006, p the price's implied chance.
    The cent rounding and $0.01 minimum are left out: under a cent on any stake the boards use."""
    return 0.025 * (1 - p) / (0.27 + p) + 0.006


def slip_x(raw, fee=None):
    """What $1 pays on ProphetX for a public price of `raw` (decimal) once the fee is paid: the
    stake buys stake / (1 + F) of contracts at 1 / raw. `fee` is a flat share in place of the schedule."""
    p = 1 / raw
    return 1 / min(0.999, p * (1 + (fee_rate(p) if fee is None else fee)))


# NFL (Max, 12-3: add NFL to ProphetX). Read off prophetx.co's public market data (no key): the props the
# Kalshi and Polymarket NFL boards read, and the game lines. A row is put in the shape scan_kalshi reads
# Kalshi's in (px_nfl_props, px_nfl_games), so the slips are the Kalshi NFL boards' own (nfl, nflline, nfltri).
PUB = os.environ.get("PROPHETX_PUBLIC") or "https://www.prophetx.co/trade/public/api"
NFL = 31             # ProphetX's tournament id for NFL games
NFL_AHEAD_S = 8 * 86400   # games starting within this are read
NFL_SUB = {"player_total_receptions": ("rec", " Total Receptions"), "player_total_receiving_yards": ("yds", " Receiving Yards"),
           "to_score_a_touchdown": ("td", " To Score a Touchdown"), "player_total_passing_attempts": ("att", " Total Passing Attempts"),
           "player_total_pass_completions": ("cmp", " Total Pass Completions"), "player_total_passing_yards": ("pyds", " Passing Yards"),
           "player_total_passing_touchdowns": ("ptd", " Total Passing Touchdowns"), "player_total_rushing_attempts": ("car", " Total Rushing Attempts"),
           "player_total_rushing_yards": ("ryds", " Rushing Yards"), "player_total_rushing_receiving_yards": ("rry", " Total Rushing & Receiving Yards"),
           "player_interceptions_thrown": ("int", " Interceptions Thrown")}   # a QB's interceptions (Max, 12-7)
# A first-half moneyline is left out, as on the Kalshi boards' Novig side: a tie at the half settles it differently from book to book.
NFL_GAME_SUB = {"spread": "cover", "total": "over", "team_total_points": "tt", "moneyline": "win",
                "first_half_spread": "h1cover", "first_half_total": "h1over"}
YES, NO = 1, 2       # its outcome ids on a yes / no market (a touchdown scorer)
NFL_KINDS = ("nfl", "nflline", "nfltri", "nflq1")   # nflq1: quarters and halves (px_q1_rows; 12-8)
NFL_MAX = {"nfl": 0, "nflline": 0, "nfltri": 0, "nflq1": 0}   # slips a pass asks on each: 0, every one, since 12-8 (150 / 150 / 100; the pass is time-boxed)
TICK = {}            # a row's "ticker" (its Yes side's line id) -> both sides' line ids, outcomes and quote lines
_NFL = {}            # one read of ProphetX's NFL markets a run
_NBAD = {}           # px_lines' count of NBA games not started


def _http(url, body=None, headers=None, timeout=30):
    hold.wait()   # a pass makes way for a Fetch PM (hold.py)
    req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(),
                                 headers=dict({"Content-Type": "application/json", "Accept": "application/json"}, **(headers or {})))
    try:
        with keepalive.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode() or "null")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode() or "null")
        except ValueError:
            return e.code, None


class Refused(SystemExit):
    """The Trading API answered with an error: its status and what it said (px_live reads both)."""

    def __init__(self, text, status=0, body=None):
        super().__init__(text)
        self.status, self.body = status, body


_KEYLOCK = threading.RLock()   # one keyed call at a time in a process (px_list's reads and px_live's registrations share the login)


def get(path, _empty=(), _body=None, _headers=None, _whole=False, **query):
    """A read of the Trading API, logged in once a run with the access and secret key. A status in _empty is an
    answer with nothing in it (None), not a failure. _body: sent as a POST (px_live.py's websocket registration, the
    one call here that isn't a plain read; it places nothing). The answer's "data", or with _whole the answer as it came."""
    with _KEYLOCK:
        j = _get(path, _empty, _body, _headers, query)
    return j if _whole or j is None else j.get("data")


def _get(path, _empty, _body, _headers, query):
    tok = _SESSION.get("token")
    if not tok:
        ak, sk = os.environ.get("PROPHETX_ACCESS_KEY"), os.environ.get("PROPHETX_SECRET_KEY")
        if not ak or not sk:
            raise SystemExit("ProphetX keys are not set (PROPHETX_ACCESS_KEY / PROPHETX_SECRET_KEY).")
        st, j = _http(API + "/auth/login", {"access_key": ak, "secret_key": sk})
        tok = ((j or {}).get("data") or {}).get("access_token")
        if not tok:
            raise SystemExit(f"ProphetX refused the key ({st}).")
        _SESSION["token"] = tok
        _SESSION["at"] = time.time()
    # Spaced KEY_GAP_S apart, and a 429 asked again after 3 s, then 8 s (12-8: px_list's six keyed calls a minute, back to
    # back, had all but the first refused 429)
    for wait in (3, 8, None):
        gap = KEY_GAP_S - (time.time() - _SESSION.get("last", 0.0))
        if gap > 0:
            time.sleep(gap)
        _SESSION["last"] = time.time()
        st, j = _http(API + path + ("?" + urllib.parse.urlencode(query) if query else ""), body=_body,
                      headers=dict({"Authorization": "Bearer " + tok}, **(_headers or {})), timeout=60)
        if st != 429 or wait is None:
            break
        time.sleep(wait)
    if st in _empty:
        return None
    if st != 200 or not isinstance(j, dict):
        raise Refused(f"ProphetX's {path} answered {st}.", st, j)
    return j


def odds_of(price):
    """A price of the Trading API as American odds. It is American odds until ProphetX's Core 2.0 (6 January 2027), and
    from then a chance, 0.525 for $0.525 a contract (docs.prophetx.co, "Core 2.0 Migration Guide"). No American price is
    between 0 and 1, so the number says which it is: both are read, and nothing changes here that morning."""
    if price is None or isinstance(price, bool):
        return None
    try:
        p = float(price)
    except (TypeError, ValueError):
        return None
    if 0 < p < 1:
        return -100 * p / (1 - p) if p >= 0.5 else 100 * (1 - p) / p
    return price if abs(p) >= 100 else None


def _best(side):
    """The best price a buyer can take on one side of a line (American), or None."""
    ps = [odds_of(s.get("price")) for s in side if (s.get("quantity") or 0) > 0]
    ps = [am for am in ps if am is not None and am > DUST]
    return max(ps, key=lambda am: 1 / sgp.prob(am)) if ps else None


def px_lines(before=None):
    """{normalised player name: {"event", "game", "starts" (ms), "lines": {stat: [row sorted by line]}}}
    from ProphetX's Over / Under prop markets on NBA games that have not started. A row:
    {"line", "market", "over": strike id, "under": strike id, "po", "pu": the best offer's
    implied chance on each side or None}."""
    raw = _saved("nba_props") or nba_props_raw()
    now = time.time() * 1000
    evs = {eid: (v[0], v[1]) for eid, v in (raw.get("evs") or {}).items() if v[1] > now and (not before or v[1] < before)}
    got = raw.get("markets") or {}
    out = {}
    _NBAD["games"] = len(evs)   # for the pass's "Nothing listed yet" (main)
    if not evs:
        return out
    # soonest game first: a name on two nights' games keeps tonight's, as Novig's and Kalshi's reads of him do
    # (it kept whichever came first in ProphetX's answer, and tonight's fair values could price tomorrow's markets)
    for eid, ms in sorted(got.items(), key=lambda kv: evs[kv[0]][1] if kv[0] in evs else 0):
        if eid not in evs:
            continue
        for m in (ms.get("markets") if isinstance(ms, dict) else ms) or []:
            stat = SUB.get(m.get("sub_type"))
            end = next((x for x in ENDS if (m.get("name") or "").endswith(x)), None)
            if not stat or not end or m.get("status") != "active":
                continue
            who = out.setdefault(novig.norm(m["name"][:-len(end)]), {"event": int(eid), "game": evs[eid][0], "starts": evs[eid][1], "lines": {}})
            if who["event"] != int(eid):
                continue   # a name on two games tonight: keep the first, as novig.one_event does
            rows = who["lines"].setdefault(stat, [])
            for s in m.get("market_strikes") or []:
                by = {side[0].get("outcome_id"): side for side in s.get("selections") or [] if side}
                if s.get("status") != "active" or OVER not in by or UNDER not in by:
                    continue
                bo, bu = _best(by[OVER]), _best(by[UNDER])
                rows.append({"line": float(s["strike"]), "market": m["id"], "over": by[OVER][0]["strike_id"], "under": by[UNDER][0]["strike_id"],
                             "po": sgp.prob(bo) if bo is not None else None, "pu": sgp.prob(bu) if bu is not None else None})
            rows.sort(key=lambda r: r["line"])
    return out


# The lists as px_list.py last read them (book_lists; Max, 12-8: "not best practice to keep asking for full market list
# every time", then "Do the same for ProphetX"): px_list.py reads ProphetX's NBA props and its public games once a
# minute and saves the reads; px_lines and px_nfl take them from there while fresh, else read them here as before.
# Prices on a saved list are up to a minute old and price no leg: ProphetX's book in a fair value is its live feed's
# (px_live.py, 12-24), and a slip's price is ProphetX's quote, asked fresh.
def _saved(part):
    try:
        import book_lists
        got = book_lists.load("prophetx", part)
    except Exception:  # noqa: BLE001  read as before
        return None
    return got[0] if isinstance(got, list) and len(got) == 1 and isinstance(got[0], dict) else got


def nba_props_raw():
    """ProphetX's NBA games not started ({"evs": {event id: [name, starts ms]}}) and their markets ({"markets": the
    get_multiple_markets answer}), read off the Trading API (the key). Up to 50 games a call."""
    evs = {}
    # A 404 here is ProphetX's "data_not_found": no NBA game open for trading in the tournament. It answers that each
    # morning between last night's games coming off and today's going up (12-16: 404 from about 07:00 to 14:00 UTC,
    # then 13 games), so it is an empty slate, not a failed read: the board said "NBA failed" all morning.
    for e in (get("/mm/get_sport_events", _empty=(404,), tournament_id=NBA) or {}).get("sport_events") or []:
        if e.get("status") != "not_started":
            continue
        try:
            starts = calendar.timegm(time.strptime(e["scheduled"][:19], "%Y-%m-%dT%H:%M:%S")) * 1000
        except (KeyError, ValueError):
            continue
        evs[str(e["event_id"])] = [e.get("name") or "", starts]
    got, ids = {}, list(evs)
    for i in range(0, len(ids), 50):
        got.update(get("/v4/mm/get_multiple_markets", event_ids=",".join(ids[i:i + 50])) or {})
    return {"evs": evs, "markets": got}


def _pget(path, **query):
    """A read of prophetx.co's public market data (what its website shows a visitor; no key)."""
    st, j = _http(PUB + path + ("?" + urllib.parse.urlencode(query) if query else ""), timeout=60)
    if st != 200 or not isinstance(j, dict):
        raise SystemExit(f"ProphetX's {path} answered {st}.")
    return j


def _pbest(side):
    """The best price a taker gets on one outcome of the public data (American), or None."""
    ps = [o["odds"] for o in side or [] if o.get("odds") is not None and o["odds"] > DUST and (o.get("stake") or 0) > 0]
    return max(ps, key=lambda am: 1 / sgp.prob(am)) if ps else None


def _two(sel, oy, on):
    """(bid, ask) of the Yes outcome oy against the No outcome on, as scan_kalshi reads a Kalshi book:
    ask the best Yes offer's implied chance, bid 1 less the best No offer's; 0 / 1 where a side is empty."""
    by = {s[0].get("id"): s for s in sel or [] if s}
    y, n = _pbest(by.get(oy)), _pbest(by.get(on))
    return (round(1 - sgp.prob(n), 4) if n is not None else 0.0), (round(sgp.prob(y), 4) if y is not None else 1.0)


def _tick(eid, mid, yes, no, ly=0.0, ln=0.0):
    TICK[yes["lineID"]] = {"yes": yes["lineID"], "no": no["lineID"], "market": mid, "event": eid,
                           "oy": yes["id"], "on": no["id"], "ly": ly, "ln": ln}
    return yes["lineID"]


def px_nfl(before=None, tid=NFL, ahead_s=NFL_AHEAD_S, cache=None):
    """ProphetX's NFL games that have not started, each with its markets: [(starts ms, event id, {code: team id}, markets)].
    tid, ahead_s, cache: another league's (px_nhl)."""
    cache = _NFL if cache is None else cache
    if "games" in cache:
        return cache["games"]
    saved = _saved(f"pub{tid}")
    if isinstance(saved, list):
        now = time.time() * 1000
        cache["games"] = [[g[0], g[1], {k: v for k, v in g[2]}, {k: v for k, v in g[3]}, g[4]] for g in saved
                          if isinstance(g, list) and len(g) == 5 and now < g[0] <= now + ahead_s * 1000 and not (before and g[0] >= before)]
        return cache["games"]
    out = pub_games(tid, ahead_s, before)
    cache["games"] = out
    return out


# The lines on each game (Max, 12-8: "do both", on reading them with the key, and on this server stopping when
# ProphetX refuses it). From 11:10 UTC on 12-8 prophetx.co answered 403 to every read of a game's markets from the
# server (the same read from elsewhere answered 200): px_list read all of them, about 110, every minute. Now a game's
# lines come off the Trading API with the key (get_multiple_markets, 50 games a call, as the NBA props have always
# been read) and are put in the public data's shape for the readers below (_from_partner). The public read is kept for
# a game the keyed answer has nothing usable on, and stops at its first refusal: no public market read for
# PUB_BACKOFF_S after a 403 (px_list runs for hours, so the pause holds there).
PUB_BACKOFF_S = 600
_PUB = {"refused_at": 0.0, "refused": 0, "partner": 0, "public": 0, "shape": None}


def _keys():
    return bool(os.environ.get("PROPHETX_ACCESS_KEY") and os.environ.get("PROPHETX_SECRET_KEY"))


def _signed(name):
    """The signed number that ends a spread side's name ("UMBC -17.5" -> -17.5), or None."""
    tail = str(name or "").strip().rpartition(" ")[2]
    try:
        return float(tail) if tail[:1] in "+-" else None
    except ValueError:
        return None


def _from_partner(m, comps):
    """One Trading API market (get_multiple_markets, v4) in the public data's shape: {"id", "name", "status",
    "subType", "outcomes", "selections"} for a market of one line (a moneyline, a yes / no) and "marketLines":
    [{"outcomes", "selections"}] a line (spreads, totals, props). An outcome is {"id" (its outcome_id), "competitorId",
    "line", "lineID" (its strike_id: what a parlay quote names)}, an offer {"id", "odds" (price), "stake" (quantity: the
    makers' own dollars), "value" (the dollars a taker can put on it now: what px_live.py sizes the book by)}.
    v4 groups a market's selections a side ([[offer, ...], [offer, ...]]); the lines of a ladder are under
    market_strikes (as the NBA props'), market_lines or strikes, each with its "strike". comps: {name or code: team id},
    for a side that names its team but carries no competitor_id. None where the market can't be read."""
    sub = m.get("sub_type") or m.get("subType")
    if not sub:
        return None
    groups = next((m[k] for k in ("market_strikes", "market_lines", "strikes", "marketLines") if isinstance(m.get(k), list) and m[k]), None)
    groups = groups if groups is not None else [m]
    spread = "spread" in sub
    lines = []
    for G in groups:
        sides = G.get("selections") or []
        if sides and isinstance(sides[0], dict):
            sides = [[x] for x in sides]   # (v1 / v2: flat)
        oc, sel = [], []
        for side in sides:
            side = [x for x in side or [] if isinstance(x, dict)]
            if not side or side[0].get("outcome_id") is None or not side[0].get("strike_id"):
                continue
            x = side[0]
            ln = x.get("line")
            if ln is None:
                ln = _signed(x.get("name")) if spread else (x.get("strike") if x.get("strike") is not None else G.get("strike"))
            if spread and ln is None:
                oc = None   # which side gives the points is not known: not the line
                break
            cid = x.get("competitor_id") or x.get("competitorId")
            if cid is None:
                nm = str(x.get("name") or "")
                cid = next((t for k, t in comps.items() if k and (nm == k or nm.startswith(k + " "))), None)
            oc.append({"id": x["outcome_id"], "competitorId": cid, "line": float(ln) if ln is not None else 0,
                       "lineID": x["strike_id"], "name": x.get("name")})
            sel.append([dict({"id": y.get("outcome_id"), "odds": odds_of(y.get("price")), "stake": y.get("quantity")},
                             **({"value": y["value"]} if y.get("value") is not None else {})) for y in side])
        if oc and len(oc) == 2:
            lines.append({"outcomes": oc, "selections": sel, "strike": G.get("strike")})
    if not lines:
        return None
    out = {"id": m.get("id"), "name": m.get("name") or "", "status": m.get("status") or "active", "subType": sub,
           "type": m.get("type"), "marketLines": [{"outcomes": L["outcomes"], "selections": L["selections"]} for L in lines]}
    ids = {o["id"] for o in lines[0]["outcomes"]}
    if len(lines) == 1 and not spread and (ids == {YES, NO} or (ids != {OVER, UNDER} and all(not o["line"] for o in lines[0]["outcomes"]))):
        # a moneyline, a yes / no (a goal, a touchdown: the key's answer can carry a strike on one, 12-8)
        out.update(outcomes=lines[0]["outcomes"], selections=lines[0]["selections"])
    return out


def partner_markets(games):
    """{event id: [market in the public shape]} off the Trading API for these games (pub_games' rows), 50 a call.
    A game it has nothing usable on is left out (its public read is tried). {} without the key, or when it fails."""
    if not _keys() or not games:
        return {}
    out, ids = {}, [str(g[1]) for g in games]
    comps = {}
    for g in games:
        comps[str(g[1])] = dict({c: t for t, c in g[2].items() if c}, **{n: next((t for t, c2 in g[2].items() if c2 == c), None)
                                                                        for n, c in g[3].items() if n})
    try:
        for i in range(0, len(ids), 50):
            # (get_all_market: every market, the props too, as the docs ask on the affiliate call; the NBA props'
            # read, without it, already gets them)
            got = get("/v4/mm/get_multiple_markets", event_ids=",".join(ids[i:i + 50]), get_all_market="true") or {}
            for eid, ms in got.items():
                ms = ms.get("markets") if isinstance(ms, dict) else ms
                if _PUB["shape"] is None and ms:   # what the first answer looked like (the keys, no values): px_list logs it
                    m0 = ms[0] if isinstance(ms[0], dict) else {}
                    G = next((m0[k][0] for k in ("market_strikes", "market_lines", "strikes") if isinstance(m0.get(k), list) and m0[k]), m0)
                    s0 = (G.get("selections") or [[{}]])[0]
                    s0 = s0[0] if isinstance(s0, list) and s0 else s0
                    _PUB["shape"] = {"market": sorted(m0), "selection": sorted(s0) if isinstance(s0, dict) else []}
                conv = [c for c in (_from_partner(m, comps.get(str(eid), {})) for m in ms or [] if isinstance(m, dict)) if c]
                if conv:
                    out[str(eid)] = conv
    except (SystemExit, Exception) as e:  # noqa: BLE001  the public read is tried for every game
        print(f"ProphetX's markets were not read with the key ({e})", file=sys.stderr)
        if "answered 429" not in str(e):
            _SESSION.clear()   # (a new login next time; not for a 429: the login is one more call)
        return out
    return out


def pub_games(tid, ahead_s, before=None):
    """px_nfl's read, no saved list: the games off prophetx.co's public data, each game's lines with the key
    (partner_markets), else off the public data (a call a game; none for PUB_BACKOFF_S after it refuses one)."""
    now, out, nxt = time.time() * 1000, [], None
    for _ in range(20):
        j = _pget(f"/v1/tournaments/{tid}/events", **({"next": nxt} if nxt else {}))
        for e in j.get("data") or []:
            try:
                starts = calendar.timegm(time.strptime(e["scheduled"][:19], "%Y-%m-%dT%H:%M:%S")) * 1000
            except (KeyError, ValueError):
                continue
            if e.get("status") != "not_started" or starts <= now or starts > now + ahead_s * 1000 or (before and starts >= before):
                continue
            teams = {c["id"]: c.get("abbreviation") or "" for c in e.get("competitors") or []}
            names = {c.get("name") or "": c.get("abbreviation") or "" for c in e.get("competitors") or []}
            out.append([starts, e["id"], teams, names, None])
        nxt = j.get("next")
        if not nxt or not j.get("data"):
            break
    keyed = partner_markets(out)
    skipped = 0
    for g in out:
        if str(g[1]) in keyed:
            g[4] = keyed[str(g[1])]
            _PUB["partner"] += 1
            continue
        g[4] = []
        if time.time() - _PUB["refused_at"] < PUB_BACKOFF_S:
            skipped += 1
            continue
        try:
            g[4] = (_pget(f"/v2/events/{g[1]}/markets").get("data") or {}).get("markets") or []
            _PUB["public"] += 1
        except SystemExit as e:
            if "answered 403" in str(e):
                _PUB["refused_at"], _PUB["refused"] = time.time(), _PUB["refused"] + 1
            print(f"ProphetX's markets on {g[1]} were not read ({e})", file=sys.stderr)
    if skipped:
        _PUB["refused"] += skipped
        print(f"ProphetX's markets on {skipped} games not asked: prophetx.co refused this server within the last "
              f"{PUB_BACKOFF_S // 60} minutes, and the key's read had none for them", file=sys.stderr)
    out.sort(key=lambda g: g[0])
    return out


def unread(games):
    """How many of these games have no lines read (their markets empty), for a pass's message: all of them is a read
    that failed (prophetx.co refusing this server, the key's read failing), not a slate with nothing on it."""
    return sum(1 for g in games or [] if not g[4])

# NHL (Max, 12-4). Read off prophetx.co's public market data (no key), as the NFL is.
NHL = 234            # ProphetX's tournament id for NHL games
NHL_AHEAD_S = 36 * 3600   # games starting within this are read
NHL_SUB = {"player_to_score_a_goal": ("g", " To Score A Goal"), "player_total_assists": ("ast", " Total Assists"),
           "player_total_points": ("pts", " Total Points")}
_NHLD = {}           # one read of ProphetX's NHL markets a run


def px_nhl(before=None):
    return px_nfl(before, NHL, NHL_AHEAD_S, _NHLD)


def _whose(sport, name, stat, line):
    """What a ProphetX prop row carries for scan.two_books (through scan_kalshi.pick_leg): whose book it is, so it
    doesn't price the leg, the sport, and the line, (player, stat, line), so Novig's, Kalshi's and Polymarket's books
    on it (the exchanges' off their live feeds) price it, as on every other board."""
    return {"book": "prophetx", "sport": sport, "who": (name.strip(), stat, line)}


def px_nhl_props(before=None, series=None):
    """ProphetX's NHL skater goal, assist and point markets on games that have not started, in the shape of
    scan_kalshi.kalshi_props for scan_kalshi.nhl_candidates: {normalised name: {"name", "team", "starts", "game",
    "stats": {"g" | "ast" | "pts": [{"line", "ticker", "event", "bid", "ask", "size"}]}}}. A goal is its Yes at 0.5.
    A row's "ticker" is "<its Yes line id>-<event id>-<team>|<name>": nhl_candidates reads the skater's code off its
    third part, and px_nhl_teams the team off that code. Only skaters in the teammates file (their team is its).
    series: accepted for scan_kalshi.nhl_candidates, not used."""
    if "props" not in _NHLD:
        M = json.load(open(scan.NHL_MATES))
        team = {}
        for sk in M["skaters"].values():
            k = novig.norm(sk["name"])
            team[k] = sk["team"] if team.get(k, sk["team"]) == sk["team"] else None   # two skaters of one name on two teams: neither
        inv = {v: k for k, v in scan.NHL_ALIAS.items()}
        out = {}
        for starts, eid, _, _, ms in px_nhl(before):
            for m in ms:
                sub = NHL_SUB.get(m.get("subType"))
                if not sub or m.get("status") != "active" or not (m.get("name") or "").endswith(sub[1]):
                    continue
                stat, name = sub[0], m["name"][:-len(sub[1])].strip()
                nm = novig.norm(name)
                t = team.get(scan.NHL_ALIAS.get(nm, nm)) or team.get(inv.get(nm, nm))
                if not t:
                    continue
                who = out.get(nm)
                if who and who["game"] != str(eid) and who["starts"] <= starts:
                    continue   # one game a skater, the soonest
                if not who or who["game"] != str(eid):
                    who = out[nm] = {"name": name, "team": t, "starts": starts, "game": str(eid), "stats": {}}
                rows, code = who["stats"].setdefault(stat, []), f"{t}|{nm}"
                if stat == "g":
                    oc = {o["id"]: o for o in m.get("outcomes") or []}
                    if YES in oc and NO in oc:
                        bid, ask = _two(m.get("selections"), YES, NO)
                        rows.append({"line": 0.5, "ticker": _ntick(eid, m["id"], oc[YES], oc[NO], code), "event": str(eid), "bid": bid, "ask": ask, "size": None,
                                     **_whose("nhl", name, stat, 0.5)})
                    continue
                for ml in m.get("marketLines") or []:
                    oc = {o["id"]: o for o in ml.get("outcomes") or []}
                    if OVER not in oc or UNDER not in oc:
                        continue
                    ln = float(oc[OVER]["line"])
                    bid, ask = _two(ml.get("selections"), OVER, UNDER)
                    rows.append({"line": ln, "ticker": _ntick(eid, m["id"], oc[OVER], oc[UNDER], code, ln, ln), "event": str(eid),
                                 "bid": bid, "ask": ask, "size": None, **_whose("nhl", name, stat, ln)})
        for nm in list(out):
            who = out[nm]
            who["stats"] = {k: sorted(v, key=lambda r: r["line"]) for k, v in who["stats"].items() if v}
            if not who["stats"]:
                del out[nm]   # (a market with no row read: no empty list, builds.nhl_candidates reads a row's code, 12-8)
        _NHLD["props"] = out
    return json.loads(json.dumps(_NHLD["props"]))


def _ntick(eid, mid, yes, no, code, ly=0.0, ln=0.0):
    """An NHL row's ticker (px_nhl_props), with TICK keyed by it as _tick keys an NFL row's."""
    t = f"{yes['lineID']}-{eid}-{code}"
    TICK[t] = {"yes": yes["lineID"], "no": no["lineID"], "market": mid, "event": eid, "oy": yes["id"], "on": no["id"], "ly": ly, "ln": ln}
    return t


def px_nhl_teams(game, codes):
    """The two sides of a game, as scan_kalshi.nhl_kalshi_teams gives them, off the skaters' codes ("TEAM|name"):
    every code starts with one of the two. None when the skaters listed are on more than two teams."""
    teams = sorted({c.split("|", 1)[0] + "|" for c in codes})
    return None if len(teams) > 2 else (teams[0], teams[1] if len(teams) > 1 else "\x00")


NHL_MATE_RULES = ("nhl_two", "line_share", "mate_games", "mate_r", "nhl_own", "per_pair", "nhl_max_fair")


def px_book(board):
    """ProphetX's book for scan_kalshi's builders (book.Book; what each hook is: book.HOOKS): ProphetX's markets for
    the hooks the board's builders read, Kalshi's own for every other one, book_of_ev included (a milestone with no
    "book" of its own is weighed as Kalshi's on ProphetX's pass, as it always was). Each board's entry puts it in use
    (kal.use) before it calls the builders: nhl (nhl_candidates), nfl (nfl_candidates, every NFL kind), nba (the game
    lines, game_candidates; the NBA prop slips are built here, in candidates), cfb or cbb (cfb_candidates)."""
    if board == "nhl":
        return Book("prophetx", kalshi_props=px_nhl_props, nhl_kalshi_teams=px_nhl_teams)
    if board == "nfl":
        # (the 1Q / 1H slips: ProphetX's quarter and half markets, each leg priced off Polymarket's and Kalshi's books
        # on it, px_q1_rows)
        return Book("prophetx", kalshi_props=px_nfl_props, nfl_game_rows=px_nfl_games, nfl_on_team=px_on_team,
                    nfl_q1_rows=px_q1_rows, nfl_q1_other=kal.kalshi_q1_rows, nfl_q1_books=("polymarket", "kalshi"))
    if board == "nba":
        return Book("prophetx", nba_game_rows=px_nba_games)
    if board == "nbaprops":
        # The builds ProphetX's own candidates() doesn't make (px_build_candidates): its public NBA player markets in
        # kalshi_props' shape, each line carrying Kalshi's book on it; no other exchange's double-double or steals and
        # blocks read beside them (Kalshi's is already on each row).
        return Book("prophetx", kalshi_props=px_nba_props, nba_game_rows=px_nba_games, stock_other=None, dd_other=None)
    if board in ("cfb", "cbb"):
        return Book("prophetx", cbb_games=px_cbb_games) if board == "cbb" else Book("prophetx", cfb_games=px_cfb_games)
    raise ValueError(f"px_book: no ProphetX book for {board!r}")


# The rest of the NBA builds (Max, 12-8: "add those to px. see what you can do"): double-doubles, three of his own,
# steals + blocks, the best players with the spread or total, and passer + scorer, built as Kalshi builds them
# (builds.candidates, stock_candidates, nbaline_candidates) on ProphetX's markets. ProphetX lists every market they
# need on its public NBA data: "To Record a Double Double" (Yes / No), steals, blocks and steals + blocks ladders, and the
# spreads and totals (12-8, the Celtics at the Hawks: 17 double-double markets, 11 steals, 6 blocks, 13 steals + blocks).
# Its parlay took each shape on a keyless quote the same day: double-double + points, points + rebounds + assists (three
# legs), double-double + points + rebounds, steals + blocks with points, steals with rebounds, points with the spread and
# with the total, each answered with offers.
PX_BUILDS = ("dd", "three", "stk", "star_spread", "star_total", "feed", "swap")   # swap: Usage swap (Max, 12-15)   # less nba_builds.DROPPED (star_total since 12-10)
# ProphetX's public subType -> (stat, what its market's name ends with)
NBA_PUB_SUB = {"player_total_points": ("pts", " Total Points"), "player_total_rebounds": ("reb", " Total Rebounds"),
               "player_total_assists": ("ast", " Total Assists"), "player_total_three_pointers_made": ("tpm", " Total Three Pointers Made"),
               "player_total_points_rebounds_assists": ("pra", " Total Points, Rebounds & Assists"),
               "player_total_points_rebounds": ("pr", " Total Points & Rebounds"), "player_total_points_assists": ("pa", " Total Points & Assists"),
               "player_total_rebounds_assists": ("ra", " Total Rebounds & Assists"),
               "player_to_record_a_double_double": ("dd", " To Record a Double Double"),
               "player_total_steals": ("stl", " Total Steals"), "player_total_blocks": ("blk", " Total Blocks"),
               "player_total_steals_blocks": ("stk", " Total Steals & Blocks")}
DD_LINE = 0.5        # a double-double is a Yes / No at "0.5" on Novig and Kalshi; ProphetX's has line 0 (its quote line)
_NBAP = {}           # one read of ProphetX's NBA props a run, by the stats asked


def px_nba_props(before=None, series=None):
    """ProphetX's NBA player markets on games that have not started (its public data, no key: the same read as its game
    lines, px_nba_games), in the shape of scan_kalshi.kalshi_props for the shared builders: {normalised name: {"name",
    "team", "starts", "game", "stats": {stat: [{"line", "ticker", "event", "bid", "ask", "size", "book", "who", "sport"}]}}}.
    series: {Kalshi series: stat}, the stats a builder asks for. "ticker" is the Over's (a double-double's Yes) line id;
    TICK has the Under's. A player's team is the data's, kept only where it is one of the game's two.
    A row's bid and ask are Kalshi's book on the same line (book "kalshi"), as ProphetX's own pick_leg reads them, so
    scan.two_books prices the line off Novig's, Kalshi's and Polymarket's (its feed) books; where Kalshi has no book on
    it, bid 0 / ask 1 and book "prophetx" with no size, which prices nothing (its own book is its live feed's: 12-24)."""
    stats = set((series or {}).values()) or {v[0] for v in NBA_PUB_SUB.values()}
    memo = (before, tuple(sorted(stats)))
    if memo in _NBAP:
        return json.loads(json.dumps(_NBAP[memo]))
    by = {novig.norm(n): p for n, p in sgp.load()[1].items()}
    try:   # Kalshi's books on the same lines (public, no key)
        kseries = {s: v for s, v in dict(kal.SERIES, **kal.NEST_SERIES, **kal.DD_SERIES, **kal.STOCK_SERIES).items() if v in stats}
        kp = kal.kalshi_props(before, kseries)
    except (SystemExit, Exception) as e:  # noqa: BLE001
        print(f"Kalshi's books were not read ({e}): fair values are off Novig's and Polymarket's", file=sys.stderr)
        kp = {}
    out = {}
    for starts, eid, teams, _, ms in px_nfl(before, NBA, NBA_GAME_AHEAD_S, _NBAG):
        codes = {NBA_CODE.get(t, t) for t in teams.values()}
        for m in ms:
            sub = NBA_PUB_SUB.get(m.get("subType"))
            if not sub or sub[0] not in stats or m.get("status") != "active" or not (m.get("name") or "").endswith(sub[1]):
                continue
            stat, name = sub[0], m["name"][:-len(sub[1])].strip()
            nm = novig.norm(name)
            team = (by.get(nm) or {}).get("team_abbr")
            if team not in codes:
                continue   # not in the data, or the data has him on another team
            who = out.get(nm)
            if who and who["game"] != str(eid) and who["starts"] <= starts:
                continue   # one game a player, the soonest
            if not who or who["game"] != str(eid):
                who = out[nm] = {"name": name, "team": team, "starts": starts, "game": str(eid), "stats": {}}
            k = kp.get(nm)
            # (Kalshi's double-double is one market a player: on DD_LINE here whatever its strike)
            ks = {} if not k or abs(k["starts"] - starts) > kal.SAME_GAME_S * 1000 else \
                {(stat, DD_LINE if stat == "dd" else r["line"]): r for r in k["stats"].get(stat, [])}

            def row(ln, tick):
                r = {"line": ln, "ticker": tick, "event": str(eid), "who": (name, stat, ln), "sport": "nba"}
                kr = ks.get((stat, ln))
                r.update(bid=kr["bid"], ask=kr["ask"], size=kr.get("size"), book="kalshi") if kr else \
                    r.update(bid=0.0, ask=1.0, size=None, book="prophetx")
                return r
            rows = who["stats"].setdefault(stat, [])
            if stat == "dd":
                oc = {o["id"]: o for o in m.get("outcomes") or []}
                if YES in oc and NO in oc:
                    rows.append(row(DD_LINE, _tick(eid, m["id"], oc[YES], oc[NO])))
                continue
            for ml in m.get("marketLines") or []:
                oc = {o["id"]: o for o in ml.get("outcomes") or []}
                if OVER in oc and UNDER in oc:
                    ln = float(oc[OVER]["line"])
                    rows.append(row(ln, _tick(eid, m["id"], oc[OVER], oc[UNDER], ln, ln)))
    for who in out.values():
        for rows in who["stats"].values():
            rows.sort(key=lambda r: r["line"])
    _NBAP[memo] = out
    return json.loads(json.dumps(out))


def px_build_candidates(a):
    """The builds of PX_BUILDS not in nba_builds.CANT["prophetx"], from the shared builders on ProphetX's markets
    (px_book("nbaprops")): double-doubles and passer + scorer (builds.candidates, Kalshi's NBA board), three of his own
    (the 3-Leg board, --league nbatri), steals + blocks (stock_candidates) and the best players with a line
    (nbaline_candidates). Each slip is kept only for those builds: Points + 3s, pairs, combined stats and teammates are
    ProphetX's own (candidates) as before. Each board's rules are ProphetX's (rules.py). A leg sits on ProphetX's line
    beside Novig's main line, else steps to the nearest lower line priced (builds.pick_leg's down, as candidates here),
    never shifted from another line. Unders of the Under builds come with them (nba_unders), as on Kalshi."""
    import argparse as ap_
    want = [b for b in PX_BUILDS if b not in nba_builds.CANT["prophetx"] and b not in nba_builds.DROPPED]
    if not want:
        return []
    kal.use(px_book("nbaprops"))
    r = lambda k: rules.get("prophetx", "nba", k)   # noqa: E731
    out = []
    for lg, build in (("nba", kal.candidates), ("nbatri", kal.candidates), ("nbastk", kal.stock_candidates), ("nbaline", kal.nbaline_candidates)):
        b = ap_.Namespace(league=lg, before=a.before, max_spread=a.max_spread, kalshi_spread=r("book_spread"), lo=r("lo"), hi=a.hi,
                          leg_min=a.leg_min, min_r=a.min_r, alts=True, dd=True, dd_min=r("dd_min"), dd_max=0, nest=not a.no_nest, nest_max=0,
                          max=0, max_fair=a.max_fair, pts_floor=a.pts_floor, pts_floor_line=a.pts_floor_line, unders=a.unders,
                          tri_pts=r("tri_pts"), tri_r=r("tri_r"), stock_r=r("stock_r"), per=r("per"), line_r=r("line_r"))
        try:
            cs, _ = build(b)
        # SystemExit too: a refused read (_pget) ends the run otherwise, and the props already built with it
        except (SystemExit, Exception) as e:  # noqa: BLE001  one build missing is its slips missing, not the board
            print(f"ProphetX's {lg} builds were not made ({type(e).__name__}: {e})", file=sys.stderr)
            continue
        for c in cs:
            if nba_builds.tag(c) not in want:
                continue
            try:
                c["legs"] = [px_leg(L) for L in c["legs"]]
            except KeyError:
                continue
            c.update(key=",".join(L["id"] for L in c["legs"]), book="prophetx", event=int(c["event"]))
            out.append(c)
    return out


# NFL quarters and halves (Max, 12-8: "add those to px"; the Kalshi and Polymarket boards' nflq1, builds.nflq1_candidates):
# ProphetX's public NFL data lists each quarter's three-way winner (a Yes / No market a team and one for the tie), spread
# and total, the first and second half's spread and total, and each team's first-half, second-half and game points
# (12-8, the Vikings at the Patriots). Left out: its first- and second-half moneylines (two-way: what a tied half does to
# the leg is not stated, where the r's are for a tie losing), its "First Team to Score" (any score, not the first
# touchdown team), and team touchdowns, yards and field goals (not listed).
PX_Q1_SUB = {**{f"{w}_quarter_moneyline_3_way": f"q{k}win" for k, w in ((1, "1st"), (2, "2nd"), (3, "3rd"), (4, "4th"))},
             **{f"{w}_quarter_spread": f"q{k}cov" for k, w in ((1, "1st"), (2, "2nd"), (3, "3rd"), (4, "4th"))},
             **{f"{w}_quarter_total": f"q{k}tot" for k, w in ((1, "1st"), (2, "2nd"), (3, "3rd"), (4, "4th"))},
             "first_half_spread": "h1cov", "first_half_total": "h1tot", "second_half_spread": "h2cov", "second_half_total": "h2tot",
             "first_half_team_total_points": "h1tt", "second_half_team_total_points": "h2tt", "team_total_points": "tt",
             # the game's moneyline and the first half's two-way one (a tied half no bet), each team a row (12-9)
             "moneyline": "ml", "first_half_moneyline": "h1ml"}


def px_q1_rows(a, books=True):
    """ProphetX's NFL quarter and half markets (PX_Q1_SUB) in the shape of scan_kalshi.kalshi_q1_rows: {game code:
    {"starts", kind: {key: row}}}, row {"ticker", "event", "bid", "ask"}. The code is "<event id>-<away>-<home>" (the
    builder reads the away and home teams off it; ProphetX lists the home team first). ProphetX's offers on the
    list price nothing: a row's bid and ask are Polymarket's on the same market, where it lists it (its public
    data, as Kalshi's NFL 1Q / 1H board reads it), and the builder's second book is Kalshi's (px_book's nfl_q1_other), so
    each leg is priced as on those two boards (q1_price: the two by the one rule, book_util.line_fair), with ProphetX's
    own off its live feed beside them since 12-24 (builds.q1_px). None where Polymarket has no book. books False: the
    markets alone, no bid or ask (q1_px)."""
    pm = {}
    try:
        import scan_polymarket
        for g in scan_polymarket.poly_q1_rows(a).values() if books else ():
            k = kal.q1_teams(g)
            if k:
                pm[k] = g
    except (SystemExit, Exception) as e:  # noqa: BLE001  Kalshi's books alone
        print(f"Polymarket's quarter and half markets were not read ({type(e).__name__}: {e})", file=sys.stderr)
        pm = {}
    games = {}
    for starts, eid, teams, names, ms in px_nfl(a.before):
        if len(teams) != 2:
            continue
        home, away = (kal.q1_code(t) for t in teams.values())
        code = f"{eid}-{away}-{home}"
        g = {"starts": starts}
        cid = {i: kal.q1_code(t) for i, t in teams.items()}
        nm = {n: kal.q1_code(t) for n, t in names.items()}
        for m in ms:
            kind = PX_Q1_SUB.get(m.get("subType"))
            if not kind or m.get("status") != "active":
                continue
            if kind in ("ml", "h1ml"):   # two outcomes, one a team; a market with a third (a tie) is not the two-way one
                oc = [o for o in m.get("outcomes") or [] if o.get("competitorId") in cid]
                if len(oc) == 2 and len(m.get("outcomes") or []) == 2:
                    for y, n in (oc, oc[::-1]):
                        g.setdefault(kind, {})[cid[y["competitorId"]]] = {"ticker": _tick(eid, m["id"], y, n), "event": str(eid)}
                continue
            if kind.endswith("win"):
                who = (m.get("name") or "").split(" To Win", 1)[0].strip()
                oc = {o["id"]: o for o in m.get("outcomes") or []}
                key = nm.get(who) or ("TIE" if who.startswith("Draw") else None)
                if key and YES in oc and NO in oc:
                    g.setdefault(kind, {})[key] = {"ticker": _tick(eid, m["id"], oc[YES], oc[NO]), "event": str(eid)}
                continue
            team = nm.get((m.get("name") or "").split(":", 1)[0].strip()) if kind.endswith("tt") else None
            if kind.endswith("tt") and not team:
                continue
            for ml in m.get("marketLines") or []:
                oc = ml.get("outcomes") or []
                if len(oc) != 2:
                    continue
                if kind.endswith("cov"):   # "team wins by over the line": Yes on the side giving points
                    y = next((o for o in oc if (o.get("line") or 0) < 0 and o.get("competitorId") in cid), None)
                    n = next((o for o in oc if o is not y), None)
                    if y and n:
                        g.setdefault(kind, {})[(cid[y["competitorId"]], -float(y["line"]))] = {
                            "ticker": _tick(eid, m["id"], y, n, float(y["line"]), float(n["line"])), "event": str(eid)}
                    continue
                by = {o["id"]: o for o in oc}
                if OVER in by and UNDER in by:
                    ln = float(by[OVER]["line"])
                    g.setdefault(kind, {})[(team, ln) if team else ln] = {"ticker": _tick(eid, m["id"], by[OVER], by[UNDER], ln, ln), "event": str(eid)}
        p = builds.q1_two_way(pm.get(frozenset((home, away))) or {})   # its two-way 1H ML off Polymarket's three-way
        for kind, rows in g.items():
            if kind == "starts":
                continue
            prow = {kal.q1_norm(kind, k): v for k, v in (p.get(kind) or {}).items()}
            for key, r in rows.items():
                o = prow.get(kal.q1_norm(kind, key))
                r.update(bid=o["bid"], ask=o["ask"], size=o.get("size"), pm=o.get("ticker")) if o else r.update(bid=None, ask=None)   # pm: Polymarket's market, for the leg's "ex"
        games[code] = g
    return games


def nhl_candidates(a):
    """The Kalshi NHL board's slips (scan_kalshi.nhl_candidates) read off ProphetX's NHL markets in place of
    Kalshi's: each leg priced off Novig's book on the same line and Kalshi's and Polymarket's off their live feeds
    (scan.two_books; ProphetX's own too since 12-24). ([slip], the data)."""
    import argparse as ap_
    kal.use(px_book("nhl"))
    # The teammates' rules are rules.py's for ProphetX NHL (they were Kalshi's defaults, written out here)
    b = ap_.Namespace(league="nhl", before=a.before, max_spread=a.max_spread, kalshi_spread=a.px_spread, lo=a.lo, hi=a.hi,
                      **{k: rules.get("prophetx", "nhl", k) for k in NHL_MATE_RULES}, per=rules.get("prophetx", "nhl", "per"),   # 3
                      max=a.max if a.max is not None else 0)   # every slip (60 until 12-8; the pass is time-boxed)
    cs, d = kal.nhl_candidates(b)
    for c in cs:
        c["legs"] = [px_leg(L) for L in c["legs"]]
        c.update(key=",".join(L["id"] for L in c["legs"]), book="prophetx", event=int(c["event"]), game=str(c["event"]))
    return cs, d


# ProphetX's NHL game lines, from ProphetX's own lines (Max, 12-14: "matching vs Novig is wrong and isn't what we
# want. Rather just always go back to the live feed we already make that combines all 3 books FVs", then "fix prophetx
# nhl"). Until then the game-line and saves boards were the Novig NHL board's slips, each leg looked up on ProphetX:
# a game or a line Novig didn't list, or was wide on, made nothing here. Now every moneyline, puck line (1.5), total
# and team total ProphetX lists is a row, priced by the one rule off Novig's, Kalshi's and Polymarket's books on that
# line, and ProphetX's own off its live feed (12-24; builds.line_price: any one tight book is enough), and the slips are built from
# those rows by the builder the other boards run (builds.nhl_game_pairs).
NHL_GAME_SUB = {"moneyline": "win", "spread": "cover", "total": "over", "team_total_goals": "tt"}
NHL_GAME_NOVIG = {"MONEY": "win", "SPREAD": "cover", "TOTAL": "over", "TEAM_TOTAL": "tt"}
_NHL_LINES = {}   # one read a run


def px_nhl_games(a):
    """ProphetX's NHL game lines as px_nfl_games reads the NFL's, its team codes the data's (scan.NHL_TEAM)."""
    code = lambda v: scan.NHL_TEAM.get(v, v)   # noqa: E731
    read = lambda before: [(s_, e, {k: code(v) for k, v in t.items()}, {n: code(v) for n, v in nm.items()}, ms)   # noqa: E731
                           for s_, e, t, nm, ms in px_nhl(before)]
    unkeyed = dict(UNKEYED)
    games = px_nfl_games(a, read, NHL_GAME_SUB)
    UNKEYED.clear()
    UNKEYED.update(unkeyed)   # (its period markets are not asked: not the NFL key's to count)
    return games


def px_nhl_lines(a):
    """{event id: {"starts", "teams" {code, code}, "away", "name", kind: [row]}}: ProphetX's NHL game lines, each row
    (px_nfl_games' shape) given p, q, width, src, fvb, nv and ex where a book of the fair value list is tight on it.
    Team codes are the data's (scan.NHL_TEAM). away: Novig's away team where it lists the game (a leg's text and the
    side the r is read from, as on Novig's board), else the first code."""
    ks = getattr(a, "px_spread", None)
    ks = scan.KALSHI["spread"] if ks is None else ks   # how wide Kalshi's and Polymarket's books may be (rules.py's book_spread)
    key = (a.before, a.max_spread, ks)
    if key in _NHL_LINES:
        return _NHL_LINES[key]
    kal.use(px_book("nhl"))
    T = json.load(open(scan.NHL_LINES))
    full = {novig.norm(v): k for k, v in T["teams"].items()}
    code = lambda v: scan.NHL_TEAM.get(v, v)   # noqa: E731
    games = px_nhl_games(a)
    b = argparse.Namespace(before=a.before, max_spread=a.max_spread, kalshi_spread=ks)
    more = builds.feed_more("nhl", b)
    nv = {}
    for m in builds.nv_catalog({"league": "NHL", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(NHL_GAME_NOVIG)}):
        o, kind = m.get("outcomes") or [], NHL_GAME_NOVIG.get(m.get("marketType"))
        if not kind or len(o) != 2 or not all(x.get("outcomeId") for x in o):
            continue
        cd = lambda n: code(str(n).split()[0])   # noqa: E731
        book = nv.setdefault(m["eventId"], {"teams": set(), "starts": m.get("startsTs"), "away": None, "ids": {}})
        if kind == "over" and " @ " in str(m.get("description") or ""):
            book["away"] = code(m["description"].rsplit(" t", 1)[0].split(" @ ")[0])
        t = scan.two_way(m)
        try:
            if kind == "win":
                book["teams"] |= {cd(x["name"]) for x in o}
                keys = [((kind, cd(o[i]["name"]), 0.0), i) for i in (0, 1)]
            elif kind == "cover":
                keys = [((kind, cd(o[i]["name"]), 1.5), i) for i in (0, 1) if str(o[i]["name"]).endswith(" -1.5")]
            elif kind == "over":
                keys = [((kind, None, float(m["strike"])), 0)]
            else:
                tm = full.get(novig.norm(str(m.get("description") or "").rsplit(" ", 2)[0]))
                keys = [((kind, tm, float(m["strike"])), 0)] if tm else []
        except (KeyError, TypeError, ValueError):
            continue
        for k, i in keys:
            book["ids"][k] = (o[i]["outcomeId"], None if kind == "win" else o[1 - i]["outcomeId"])
            if t:
                book[k] = (scan.nv_side(t, i),) + book["ids"][k]
    out = {}
    for eid, g in games.items():
        tms = {r["team"] for k in ("win", "cover", "tt") for r in g.get(k, []) if r.get("team")}
        if len(tms) != 2:
            continue
        # Novig's game, where it lists one: the same two teams and the same start (a home-and-home is two games)
        book = next((x for x in nv.values() if x["teams"] == tms and x["starts"] and abs(x["starts"] - g["starts"]) <= kal.SAME_GAME_S * 1000), {})
        g["cover"] = [r for r in g.get("cover", []) if r["line"] == 1.5]   # the line the data measures
        away = book.get("away") if book.get("away") in tms else sorted(tms)[0]
        g.update(teams=tms, away=away, name=f"{away} @ {next(t for t in tms if t != away)}")
        for kind in NHL_GAME_SUB.values():
            for r in g.get(kind, []):
                k = (kind, r.get("team"), r["line"])
                builds.line_price(r, book.get(k), book.get("ids", {}).get(k), b, more(tms, g["starts"], kind, r.get("team"), r["line"]))
        out[eid] = g
    _NHL_LINES[key] = out
    return out


def px_nhl_line_legs(g, me, per=None):
    """A game's priced lines as legs, each read from team `me`'s side as (event in the data, strike, +1 the event /
    -1 its complement, leg), in scan.nhl_game_legs' words: the moneyline (win), the puck line at 1.5 (m15 / p15), the
    game total (over), a team's total (tt for me, ott for the other team). per: {kind: how many lines nearest even
    money}; None, every line. Each leg carries ProphetX's ids (px_leg), Novig's outcome where it has the line (nv),
    the exchanges' markets it was read off (ex) and the books that priced it (fvb)."""
    other = next(t for t in g["teams"] if t != me)
    out = []

    def add(r, yes, ev, strike, sign, text, team, side):
        p = r["p"] if yes else r["q"]
        if not 0 < p < 1:
            return
        L = {"stat": "tt" if ev == "ott" else ev, "side": side, "line": r["line"], "p": p, "fair": sgp.american(p), "width": r["width"],
             "id": r["ticker"], "yes": yes, "text": text, "team": team, "src": r.get("src")}
        if r.get("fvb"):
            L["fvb"] = list(r["fvb"])
        nvid = (r.get("nv") or (None, None))[0 if yes else 1]
        if nvid:
            L["nv"] = nvid
        builds.ex_side(L, r, yes)
        out.append((ev, strike, sign, px_leg(L)))

    def near(rows, n):
        rows = sorted((r for r in rows if "p" in r), key=lambda r: abs(r["p"] - 0.5) + r["width"])
        return rows[:n] if n else rows
    per = per or {}
    for r in near(g.get("win", []), 0):
        add(r, True, "win", None, 1 if r["team"] == me else -1, f"{r['team']} ML", r["team"], "over")
    for r in near(g.get("cover", []), per.get("cover")):
        t, o = r["team"], next(x for x in g["teams"] if x != r["team"])
        add(r, True, "m15" if t == me else "p15", None, 1 if t == me else -1, f"{t} -1.5", t, "over")
        add(r, False, "p15" if o == me else "m15", None, 1 if o == me else -1, f"{o} +1.5", o, "under")
    for r in near(g.get("over", []), per.get("over")):
        add(r, True, "over", r["line"], 1, f"Over {r['line']:g}", None, "over")
        add(r, False, "over", r["line"], -1, f"Under {r['line']:g}", None, "under")
    for tm in (me, other):
        for r in near([x for x in g.get("tt", []) if x.get("team") == tm], per.get("tt")):
            add(r, True, "tt" if tm == me else "ott", r["line"], 1, f"{tm} team total Over {r['line']:g}", tm, "over")
            add(r, False, "tt" if tm == me else "ott", r["line"], -1, f"{tm} team total Under {r['line']:g}", tm, "under")
    return out


def px_nhl_game_candidates(a):
    """NHL game lines with each other on ProphetX (Max, 12-7: "Make correlations and let's add to scans with
    players"): a team's total with its moneyline or the game total, the puck line with a team total, both teams'
    totals..., on the sides that go together (nhl_line_correlations.json "lines"; builds.nhl_game_pairs, the builder
    Novig's and Kalshi's NHL boards run). The lines are ProphetX's own (px_nhl_lines), each off the fair value list's
    books, the two of each kind nearest even money (one puck line), inside scan.NHL_GAME_BAND. ProphetX lists team
    totals, which Kalshi's combos don't take. Its period markets (1P, 2P, 3P, the 60-minute line, overtime) are not
    asked: on 12-7 its parlay makers answered none of them ("no_offers_found")."""
    min_r = getattr(a, "nhl_game_r", None)
    min_r = a.line_r if min_r is None else min_r
    T = json.load(open(scan.NHL_LINES))
    rof, fam = scan.nhl_line_pair_r(T)
    if not fam:
        print("NHL game lines: the correlations file has no line pairs yet (scripts/nhl_fetch_correlations.py)", file=sys.stderr)
        return []
    lo, hi = scan.NHL_GAME_BAND
    out, games = [], px_nhl_lines(a)
    for eid, g in games.items():
        away = g["away"]
        home = next(t for t in g["teams"] if t != away)
        legs = [x for x in px_nhl_line_legs(g, away, {"cover": 1, "over": 2, "tt": 2}) if lo <= x[3]["p"] <= hi]

        def row(L1, L2, rr, shape, eid=eid, g=g, away=away, home=home):
            ls = [dict(L1), dict(L2)]
            j = sgp.joint(rr, ls[0]["p"], ls[1]["p"])
            return {"key": ",".join(L["id"] for L in ls), "tier": 2, "player": g["name"], "id": str(eid), "team": "NHL",
                    "teams": [away, home], "starts": g["starts"], "legs": ls, "kind": "game", "shape": shape,
                    "label": " · ".join(L["text"] for L in ls), "r": rr, "j": j, "forced": False,
                    "devig_r": sgp.devig_r(j, ls[0]["p"], ls[1]["p"]), "games": T["lines"][0]["n"], "role": True,
                    "rough": any(L["width"] > novig.MAX_SPREAD + 1e-9 for L in ls),
                    "book": "prophetx", "event": int(eid), "game": g["name"]}
        out += builds.nhl_game_pairs(legs, rof, fam, min_r, row, lambda c: c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    priced = sum(1 for g in games.values() for k in NHL_GAME_SUB.values() for r in g.get(k, []) if "p" in r)
    print(f"NHL game lines: {len(games)} ProphetX games, {priced} of their lines priced, {len(out)} slips", file=sys.stderr)
    return out


# A goalie's saves on ProphetX (Max, 12-8: "add goalie saves where it is"). Asked of its public quote on 12-8: its
# makers priced saves with the game total and with a moneyline (3 games of 3 and 2 of 3), and none answered saves with
# a team's total or with a skater's shots on goal (no_offers_found, 3 games), so those two are not asked here.
# 12-14: from ProphetX's own markets. The saves leg is Novig's book on the same line (the one book of the fair value
# list with saves: Kalshi and Polymarket list none); the game line is ProphetX's own, off all three (px_nhl_lines).
# Until then both legs were the Novig NHL board's slip, so the game line had to be one Novig listed with a tight book.
PX_SAVES_WITH = ("win", "m15", "p15", "over")


def px_nhl_saves_candidates(a):
    T = json.load(open(scan.NHL_LINES))
    who = T.get("goalies") or {}
    if not T.get("goalie") or not who:
        print("NHL saves: the correlations file has no goalies yet (scripts/nhl_fetch_correlations.py --goalies)", file=sys.stderr)
        return []
    lo, hi = scan.NHL_GAME_BAND
    games = px_nhl_lines(a)
    nvs = {}   # goalie -> [(Novig's two-way saves book on a line, start)]
    sv_items = builds.nv_catalog({"league": "NHL", "eventStatus": "OPEN_PREGAME", "marketType": "SAVES"})
    scan.saves_feed(sv_items)   # Kalshi's book on the line where it lists it (12-17), as on Novig's board
    for m in sv_items:
        t = scan.two_way(m)
        if t and t["spread"] <= a.max_spread + 1e-9 and scan.over_first(m):
            nvs.setdefault(novig.norm(novig.player_name(m)), []).append((t, m.get("startsTs")))
    out, goalies = [], 0
    for starts, eid, _, _, ms in px_nhl(a.before):
        g = games.get(str(eid))
        if not g:
            continue
        for m in ms:
            if m.get("subType") != "player_total_saves" or m.get("status") != "active" or not (m.get("name") or "").endswith(" Total Saves"):
                continue
            nm = m["name"][:-len(" Total Saves")].strip()
            key = novig.norm(nm)
            gl = who.get(scan.NHL_ALIAS.get(key, key))
            if not gl or gl["team"] not in g["teams"]:
                continue
            team = gl["team"]
            # the lines ProphetX lists that Novig has a tight book on, the one nearest even money
            mine = []
            for ml in m.get("marketLines") or []:
                oc = {o["id"]: o for o in ml.get("outcomes") or []}
                if OVER not in oc or UNDER not in oc:
                    continue
                ln = float(oc[OVER].get("line") or 0)
                t = next((t for t, st in nvs.get(key, []) if t["strike"] == ln and st and abs(st - starts) <= kal.SAME_GAME_S * 1000), None)
                if t:
                    mine.append((t, oc))
            if not mine:
                continue
            goalies += 1
            sv, oc = min(mine, key=lambda x: (abs(x[0]["p"][0] - 0.5) + x[0]["spread"], -x[0]["volume"]))
            # his team's side of each kind of line, the main one (nearest even money): ML, the puck line, the game total
            main = {}
            for ev, strike, sign, L in px_nhl_line_legs(g, team):
                if ev not in PX_SAVES_WITH:
                    continue
                k = "spread" if ev in ("m15", "p15") else ev
                main.setdefault(k, {}).setdefault((ev, strike), {})[sign] = L
            for k, lines in main.items():
                (ev, strike), sides = min(lines.items(), key=lambda kv: min(abs(L["p"] - 0.5) for L in kv[1].values()))
                r = scan.nhl_saves_r(T, sv["p"][0], ev, strike)
                if not r or abs(r) < scan.NHL_SAVES_R:
                    continue
                for s_ in (0, 1):   # saves Over with the side that goes with it; saves Under with the other
                    lb = sides.get(1 if (r > 0) == (s_ == 0) else -1)
                    if not lb:
                        continue
                    o = oc[OVER if s_ == 0 else UNDER]
                    ls = {"stat": "sv", "side": ("over", "under")[s_], "line": sv["strike"], "p": sv["p"][s_], "fair": sgp.american(sv["p"][s_]),
                          "width": sv["spread"], "id": o["lineID"], "market": m["id"], "outcome": o["id"], "qline": sv["strike"],
                          "nv": sv["ids"][s_], "src": "novig", "fvb": list((sv.get("fvb") or (["novig"], ["novig"]))[s_])}
                    scan.ex_leg(ls, sv, s_)   # (Kalshi's market and the books counted, where Kalshi's counted: saves_feed)
                    ls["text"] = scan.leg_text(ls)   # "25+ SV", "U24.5 SV": the slip's player is the goalie
                    lb = dict(lb)
                    if lb["stat"] == "over":   # the game named on a total beside a goalie's saves, as on Novig's board
                        lb["text"] = f"{g['name']} {lb['text']}"
                    if not all(lo <= L["p"] <= hi for L in (ls, lb)):
                        continue
                    j = sgp.joint(abs(r), ls["p"], lb["p"])
                    away = g["away"]
                    out.append({"key": f"{ls['id']},{lb['id']}", "tier": 2, "player": nm, "id": f"sv:{key}", "team": team,
                                "teams": [away, next(t for t in g["teams"] if t != away)], "starts": g["starts"], "legs": [ls, lb],
                                "kind": "saves", "shape": f"sv+{ev}", "label": f"{ls['text']} · {lb['text']}", "r": abs(r), "j": j,
                                "forced": False, "devig_r": sgp.devig_r(j, ls["p"], lb["p"]), "games": 0, "role": True,
                                "rough": max(ls["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9,
                                "book": "prophetx", "event": int(eid), "game": g["name"]})
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    print(f"NHL saves: {goalies} goalies ProphetX and Novig both have a saves line on, {len(out)} slips", file=sys.stderr)
    return out


def px_nfl_props(before=None, series=None):
    """ProphetX's open NFL player props on games that have not started, in the shape of
    scan_kalshi.kalshi_props: {normalised name: {"name", "team", "teams", "starts", "game",
    "stats": {stat: [{"line", "ticker", "event", "bid", "ask", "size"}]}}}. "ticker" is the Over's
    (a scorer's Yes's) line id; TICK has the Under's. "teams": the game's two team codes (px_on_team).
    series: accepted for scan_kalshi.nfl_legs, not used."""
    if "props" not in _NFL:
        out, longest = {}, set()
        for starts, eid, teams, _, ms in px_nfl(before):
            for m in ms:
                sub = NFL_SUB.get(m.get("subType"))
                if not sub and "longest" in str(m.get("name")).lower():
                    longest.add((str(m.get("subType")), str(m["name"])))
                if not sub or m.get("status") != "active" or not (m.get("name") or "").endswith(sub[1]):
                    continue
                stat, name = sub[0], m["name"][:-len(sub[1])]
                who = out.get(novig.norm(name))
                if who and who["game"] != str(eid) and who["starts"] <= starts:
                    continue   # one game a player, the soonest
                if not who or who["game"] != str(eid):
                    who = out[novig.norm(name)] = {"name": name, "team": "", "teams": sorted(teams.values()), "starts": starts,
                                                   "game": str(eid), "stats": {}}
                rows = who["stats"].setdefault(stat, [])
                if stat == "td":
                    oc = {o["id"]: o for o in m.get("outcomes") or []}
                    if YES in oc and NO in oc:
                        bid, ask = _two(m.get("selections"), YES, NO)
                        rows.append({"line": 0.5, "ticker": _tick(eid, m["id"], oc[YES], oc[NO]), "event": str(eid), "bid": bid, "ask": ask, "size": None,
                                     **_whose("nfl", name, stat, 0.5)})
                    continue
                for ml in m.get("marketLines") or []:
                    oc = {o["id"]: o for o in ml.get("outcomes") or []}
                    if OVER not in oc or UNDER not in oc:
                        continue
                    ln = float(oc[OVER]["line"])
                    bid, ask = _two(ml.get("selections"), OVER, UNDER)
                    rows.append({"line": ln, "ticker": _tick(eid, m["id"], oc[OVER], oc[UNDER], ln, ln), "event": str(eid),
                                 "bid": bid, "ask": ask, "size": None, **_whose("nfl", name, stat, ln)})
        for nm in list(out):
            who = out[nm]
            who["stats"] = {k: sorted(v, key=lambda r: r["line"]) for k, v in who["stats"].items() if v}
            if not who["stats"]:
                del out[nm]   # (no empty list: as px_nhl_props)
        if longest:   # not known to be listed on 12-29: its name goes in NFL_SUB as "long" and builds.nfl_longs makes the slips
            print(f"ProphetX lists a longest market the board doesn't read yet: {sorted(longest)[:3]}", file=sys.stderr)
        _NFL["props"] = out
    return json.loads(json.dumps(_NFL["props"]))


NBA_GAME_AHEAD_S = 36 * 3600   # NBA games read for their game lines (game_lines.py)
_KEY = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "line_key.json")))   # the one key (game_lines.py)
NBA_CODE = {a: c for c, t in _KEY["teams"].items() for a in t["also"] if a.isupper() and a != c}   # ProphetX's code -> Novig's
NBA_GAME_SUB = _KEY["books"]["prophetx"]
_NBAG = {}           # one read of ProphetX's NBA games a run


def px_nba_games(a):
    """ProphetX's NBA game lines, as px_nfl_games reads the NFL's (no key: its public market data). It lists no
    NBA team totals on 12-4: spreads, totals, moneylines and the first half's; its first-half moneyline is read since
    12-8 (h1ml: its parlay prices it with the game's moneyline). No quarters."""
    g = px_nfl_games(a, lambda before: px_nfl(before, NBA, NBA_GAME_AHEAD_S, _NBAG), NBA_GAME_SUB)
    for v in g.values():
        for k, rows in v.items():
            if isinstance(rows, list):
                for r in rows:
                    if r.get("team"):
                        r["team"] = NBA_CODE.get(r["team"], r["team"])
    return g


UNKEYED = {}   # a market's subType the key (sub) has no kind for -> times seen: game_lines.py --cover lists them


def px_nfl_games(a, read=None, sub=None):
    """ProphetX's NFL game lines in the shape of scan_kalshi.nfl_game_rows: {event id: {"starts", kind:
    [{"line", "ticker", "event", "bid", "ask", "team" (not on a total)}]}}. A spread row is "team wins by
    over line": ProphetX's "LAR -7.5", its No "KC +7.5". A winner row is "team wins", its No the other team."""
    games = {}
    for starts, eid, teams, names, ms in (read or px_nfl)(a.before):
        g = games.setdefault(str(eid), {"starts": starts})
        for m in ms:
            kind = (sub or NFL_GAME_SUB).get(m.get("subType"))
            if not kind and m.get("status") == "active":
                UNKEYED[m.get("subType")] = UNKEYED.get(m.get("subType"), 0) + 1
            if not kind or m.get("status") != "active":
                continue
            if kind in ("win", "h1ml"):   # a two-way winner: the game's, or the NBA's first half (a tie no bet; line_key.json)
                oc = [o for o in m.get("outcomes") or [] if o.get("competitorId") in teams]
                # The first half can be tied: a market with a third outcome (a tie, a draw) is three-way, and its two
                # team sides are not each other's No. Only a market of two outcomes in all is the two-way one.
                if len(oc) == 2 and (kind != "h1ml" or len(m.get("outcomes") or []) == 2):
                    for y, n in (oc, oc[::-1]):
                        bid, ask = _two(m.get("selections"), y["id"], n["id"])
                        g.setdefault(kind, []).append({"line": 0.0, "ticker": _tick(eid, m["id"], y, n), "event": str(eid),
                                                       "bid": bid, "ask": ask, "team": teams[y["competitorId"]]})
                continue
            team = None
            if kind in ("tt", "h1tt"):   # h1tt: a team's first-half points (the NBA's, 12-17)
                team = names.get((m.get("name") or "").split(":", 1)[0].strip())
                if not team:
                    continue
            for ml in m.get("marketLines") or []:
                oc = ml.get("outcomes") or []
                if len(oc) != 2:
                    continue
                if kind.endswith("cover"):
                    y = next((o for o in oc if (o.get("line") or 0) < 0 and o.get("competitorId") in teams), None)
                    n = next((o for o in oc if o is not y), None)
                    if not y or not n:
                        continue   # a pick'em line: no "wins by over"
                    bid, ask = _two(ml.get("selections"), y["id"], n["id"])
                    g.setdefault(kind, []).append({"line": -float(y["line"]), "ticker": _tick(eid, m["id"], y, n, float(y["line"]), float(n["line"])),
                                                   "event": str(eid), "bid": bid, "ask": ask, "team": teams[y["competitorId"]]})
                else:
                    by = {o["id"]: o for o in oc}
                    if OVER not in by or UNDER not in by:
                        continue
                    ln = float(by[OVER]["line"])
                    bid, ask = _two(ml.get("selections"), OVER, UNDER)
                    row = {"line": ln, "ticker": _tick(eid, m["id"], by[OVER], by[UNDER], ln, ln), "event": str(eid), "bid": bid, "ask": ask}
                    if team:
                        row["team"] = team
                    g.setdefault(kind, []).append(row)
    return games


def px_on_team(p, info):
    """Is he on one of the two teams in the game ProphetX lists him in? (Its props don't name his team.)"""
    return (p.get("team_abbr") or "?") in (info.get("teams") or ())


def px_leg(L, own=True):
    """A leg of a scan_kalshi NFL slip, made a ProphetX one: its side's line id, market, outcome and quote line.
    own does nothing now (it marked a 1Q / 1H leg, px_q1_rows, whose src names Polymarket's and Kalshi's books)."""
    t = TICK[L["id"]]
    y = L.get("yes", True)
    L.update(id=t["yes"] if y else t["no"], market=t["market"], outcome=t["oy"] if y else t["on"], qline=t["ly"] if y else t["ln"])
    return L


def nfl_candidates(a):
    """The Kalshi NFL boards' slips (scan_kalshi.nfl_candidates, nflline_candidates, nfltri_candidates) read off
    ProphetX's markets in place of Kalshi's: each prop leg priced off Novig's book on the same line and Kalshi's and
    Polymarket's off their live feeds (scan.two_books; ProphetX's own too since 12-24), on the line
    beside Novig's main line. And the quarters and halves (nflq1: scan_kalshi.nflq1_candidates on ProphetX's markets,
    px_q1_rows; Max, 12-8). ([slip], the NFL data)."""
    import argparse as ap_
    kal.use(px_book("nfl"))
    build = {"nfl": kal.nfl_candidates, "nflline": kal.nflline_candidates, "nfltri": kal.nfltri_candidates, "nflq1": kal.nflq1_candidates}
    # nflq1 off in the NFL pass since 12-15 (Max, "Can we study plays that are never EV?", then "Go."): 178 slips in
    # 30 days, none at +3% (best -2%, -27% on average). --league nflq1 still asks them.
    kinds = tuple(k for k in NFL_KINDS if k != "nflq1") if a.league in ("nfl", "nflall") else (a.league,)
    out, d = [], None
    for k in kinds:
        b = ap_.Namespace(league=k, before=a.before, max_spread=a.max_spread, kalshi_spread=a.px_spread, lo=a.lo, hi=a.hi,
                          min_r=a.min_r, line_r=a.line_r, unders=a.unders, q1_all=getattr(a, "q1_all", False),
                          per=rules.get("prophetx", "nfl", "tri_per" if k == "nfltri" else "per", k),   # 3 on the three legs, else 2
                          max=a.max if a.max is not None and a.league not in ("nfl", "nflall") else NFL_MAX[k])
        if k == "nflq1":
            try:   # the quarters and halves missing is those slips missing, not the board
                cs, d_ = build[k](b)
            except Exception as e:  # noqa: BLE001
                print(f"ProphetX's NFL quarter and half slips were not made ({type(e).__name__}: {e})", file=sys.stderr)
                continue
            d = d or d_   # (the NFL data's date, where the props were read)
        else:
            cs, d = build[k](b)
        for c in cs:
            c["legs"] = [px_leg(L, own=k != "nflq1") for L in c["legs"]]
            c.update(key=",".join(L["id"] for L in c["legs"]), book="prophetx", event=int(str(c["event"]).split("-")[0]))   # (a 1Q / 1H slip: "<event id>-<away>-<home>")
            c.setdefault("kind", "own")
        out += cs
    # A player's slips together, players in the order their games start
    first, tip = {}, {}
    for i, c in enumerate(out):
        first.setdefault(c["id"], i)
        tip[c["id"]] = min(tip.get(c["id"], float("inf")), c.get("starts") or float("inf"))
    out.sort(key=lambda c: (tip[c["id"]], first[c["id"]]))
    return out, d or {"generated_at": ""}


def pick_leg(stat, rows, nv_rows, kal_rows, max_spread, name=None, lo=0.0, hi=1.0):
    """The leg for this stat, by Kalshi's rule (scan_kalshi.pick_leg; Max, 12-8, on ProphetX taking the line nearest
    even money where Kalshi anchors to Novig's main line: "fix"). Each line ProphetX lists is priced off Novig's,
    Kalshi's and Polymarket's books on that same line (scan.two_books, the rule every board uses; Max, 12-2: use
    Novig / Kalshi for 20+ PRA). The leg sits on ProphetX's line just under or just over Novig's main line (the
    nearer, if both are priced), or nearest even money where Novig lists nothing; with neither of the two priced
    there is no leg. It used to be the priced line nearest even money wherever it was, so a leg could be stranded
    far out when the lines beside his main line had no tight book (11-18 on Kalshi: Murray, main 22.5, asked at 30+).
    Kalshi then shifts Novig's line above to the milestone (shift_leg); ProphetX steps to its nearest lower line that
    is priced, at that line's own fair value (Max, 12-8, said yes to ProphetX stepping to the next line down as Kalshi does;
    Pritchard's 4+ AST was dropped with his main line, 4.5, unpriced and 3.5 priced). As Kalshi shifts, only points,
    rebounds, assists and threes step (scan_kalshi.SERIES); a combined leg is on a line beside the main one or none.
    With no lower line priced, no leg. The board's --leg-min and --hi still hold the stepped leg. A line with a
    chance outside lo to hi is not taken (Kalshi's --lo, --hi). None when no book prices a line.
    The Under on the same line (L["u"], for an Under + Under slip) is its own worst-case fair value off the same
    books, held at no more than 1 - the Over, as Kalshi's No is (L["no"] there); it was the books' Under alone.
    name: the player, for the other exchanges' books where Novig has no row on the line."""
    import argparse as ap_
    ks = {k["line"]: k for k in kal_rows}
    # Each ProphetX line in the shape scan_kalshi.pick_leg reads a milestone: Kalshi's book on the same line (or
    # none) is the exchange's, so two_books prices it exactly as this function did before (kname "kalshi").
    mile = []
    for row in rows:
        k = ks.get(row["line"])
        mile.append({"line": row["line"], "bid": k["bid"] if k else None, "ask": k["ask"] if k else None,
                     "size": k.get("size") if k else None, "ticker": row["over"], "event": None, "book": "kalshi",
                     "who": (name, stat, row["line"]) if name else None, "sport": "nba"})
    # (kalshi_spread None: two_books' own, as here before; no p: no shift_leg; down: the step to a lower line)
    L = kal.pick_leg(stat, mile, nv_rows, ap_.Namespace(max_spread=max_spread, kalshi_spread=None, lo=lo, hi=hi),
                     down=stat in kal.SERIES.values())
    if not L:
        # No live book prices the line. Until 12-5 it fell back to ProphetX's best Over and Under offers off the list
        # here; since 12-24 ProphetX's own live book is one of the books above (Max: "Let's add prophetX to FVs").
        return None
    row = next(r for r in rows if r["line"] == L["line"])
    no, nv_u = L.pop("no", None), L.pop("nv_u", None)
    L.pop("event", None)
    L.update(market=row["market"], **({"pl": name} if name else {}))
    if row.get("under") and no is not None and 0 < no < 1:
        # The Under on the same line, for an Under + Under slip (under_leg): its own line id and its own worst-case
        # fair value off the same books, as every board's Under is.
        L["u"] = {"id": row["under"], "p": no, **({"nv": nv_u} if nv_u else {})}
    return L


def under_leg(L):
    """A leg's Under on the same ProphetX line (pick_leg's "u"), or None where there is none."""
    u = L.get("u")
    if not u or L.get("side") != "over":
        return None
    U = {k: v for k, v in L.items() if k not in ("u", "nv")}
    U.update(side="under", p=u["p"], fair=sgp.american(u["p"]), id=u["id"], **({"nv": u["nv"]} if u.get("nv") else {}))
    return U


def leg_text(L):
    if L.get("side") == "under":
        return f"U{L['line']:g} {WORD[L['stat']]}"
    return f"{math.floor(L['line']) + 1}+ {WORD[L['stat']]}"


def unders(rows, a):
    """Each Over + Over slip of an Under build (nba_builds.UNDER_BUILDS) again as Under + Under on the same ProphetX
    lines, at the same r (Max, 12-7: "lets add NBA player props unders, turn on for novig and kalshi and px").
    --no-unders leaves them out."""
    if not a.unders:
        return []
    out = []
    for c in rows:
        if not nba_builds.under_ok(c, "prophetx"):
            continue
        legs = [under_leg(L) for L in c["legs"]]
        if not all(legs) or not all(a.leg_min - 1e-9 <= L["p"] <= a.hi for L in legs):
            continue
        j = sgp.joint(c["r"], legs[0]["p"], legs[1]["p"])
        if not scan.priceable(j):
            continue
        label = c["label"]
        for L, U in zip(c["legs"], legs):
            label = label.replace(leg_text(L), leg_text(U))
        u = dict(c, key=f"{legs[0]['id']},{legs[1]['id']}", legs=legs, label=label, j=j, under=True,
                 devig_r=sgp.devig_r(j, legs[0]["p"], legs[1]["p"]), build=nba_builds.tag(c))
        u.pop("main", None)
        out.append(u)
    return out


def pts_rank(nv_rows, kal_rows):
    """His main points line, to rank a team's scorers for a teammates slip (scan_kalshi.pts_main): Novig's main line,
    else Kalshi's milestone nearest even money by the middle of its book, else None (not ranked)."""
    nvp = [r for r in nv_rows if r.get("fo") is not None]
    mids = [(abs((k["bid"] + k["ask"]) / 2 - 0.5), k["line"]) for k in kal_rows if 0 < k["bid"] < k["ask"] < 1]
    return scan.main_line(nvp)["line"] if nvp else min(mids)[1] if mids else None


def pts_short(a, p, nv_rows, kal_rows, L):
    """Whether his chance of 7+ points is under --pts-floor (rules.py; Max, 12-8: "Novig and px, use 7"): then no slip
    on him, teammates' included. The 7+ line (6.5) priced as pick_leg prices a line, off Novig's, Kalshi's and
    Polymarket's books on it (scan.two_books); where none does, shifted from his points leg (pick_leg's, the line
    beside Novig's main line) and held inside Novig's 6.5 book (scan.floor_chance). With neither, no floor for him."""
    line = a.pts_floor_line - 0.5
    n = next((r for r in nv_rows if r["line"] == line), None)
    k = next((r for r in kal_rows if r["line"] == line), None)
    b = scan.two_books(n, k["bid"] if k else None, k["ask"] if k else None, a.max_spread, ksize=k.get("size") if k else None,
                       who=(p["name"], "pts", line), kname="kalshi", sport="nba")
    got = scan.floor_chance(p, a.pts_floor_line, b[0] if b else None, (L["line"], L["p"]) if L else None,
                            (n or {}).get("bid"), (n or {}).get("ask"))
    return got is not None and got < a.pts_floor - 1e-9


def dd_hold(cands, markets, d, by, a):
    """scan.dd_hold, off Kalshi's and Novig's double-double books by Kalshi's own reader, whichever book the shared
    builders were last pointed at."""
    was = kal.BOOK
    kal.use(kal.KALSHI_BOOK)
    try:
        return scan.dd_hold(cands, markets, d, by, a)
    finally:
        kal.use(was)


def hold_again(c, was, markets, a):
    """A requoted pair (its j the plain joint at its legs now) held to his double-double again, as the pass held it. With
    his double-double's market not read this time, a slip that was held keeps the share the hold took off it."""
    c.pop("dd_held", None)
    c.pop("dd_mkt", None)
    pid = c.get("id")   # (a row may carry no id: nobody to look up)
    if pid is not None and pid in dd_hold([c], markets, *sgp.load(), a) or not was.get("dd_held"):
        return
    ps = [L["p"] for L in was["legs"]]
    full = min(ps) if was.get("forced") else sgp.joint(was["r"], *ps)
    c.update(j=c["j"] * min(1.0, was["j"] / full), dd_held=was["dd_held"], dd_mkt=was.get("dd_mkt"))
    c["devig_r"] = sgp.devig_r(c["j"], *[L["p"] for L in c["legs"]])


def candidates(a):
    d, by = sgp.load()
    key = {novig.norm(n): p for n, p in by.items()}
    board = px_lines(a.before)
    markets = builds.nv_fetch("NBA", scan.STATS + (() if a.no_nest else tuple(kal.NEST_SERIES.values())))
    try:   # Kalshi's books on the same lines (public data, no key): a second book beside Novig's
        kprops = kal.kalshi_props(a.before, dict(kal.SERIES, **({} if a.no_nest else kal.NEST_SERIES)))
    except (SystemExit, Exception) as e:  # noqa: BLE001
        print(f"Kalshi's books were not read ({e}): fair values are off Novig's and ProphetX's", file=sys.stderr)
        kprops = {}
    out, nested, teams = [], [], {}
    for nm, info in board.items():
        p = key.get(nm)
        if not p:
            continue
        _, nv = novig.ladder(markets, p["name"])
        p = scan.tonight(p, nv, a.max_spread)   # his minutes tonight, for his r's
        legs, picked = {}, {}
        for stat, rows in info["lines"].items():
            L = pick_leg(stat, rows, nv.get(stat, []), ((kprops.get(nm) or {}).get("stats") or {}).get(stat, []), a.max_spread, p["name"], a.lo, a.hi)
            picked[stat] = L
            if L and a.leg_min - 1e-9 <= L["p"] <= a.hi:
                legs[stat] = L
        if getattr(a, "pts_floor", 0) and pts_short(a, p, nv.get("pts", []), ((kprops.get(nm) or {}).get("stats") or {}).get("pts", []), picked.get("pts")):
            continue

        def row_of(tier, r, la, lb, who=None, pid=None, label=None, kind=None, forced=False, event=info["event"], p=p, info=info):
            if who is None:   # one player's points with his rebounds, assists or threes: r for where the lines sit
                r = price.line_r(r, la, lb)
            # forced: the threes leg wins the points leg, the slip is the less likely leg (rules.py threes_forced 0, 12-8)
            j = min(la["p"], lb["p"]) if forced else sgp.joint(r, la["p"], lb["p"])
            c = {"key": f"{la['id']},{lb['id']}", "tier": tier, "player": who or p["name"], "id": pid or p["athlete_id"],
                 "team": p.get("team_abbr") or "", "starts": info["starts"], "game": info["game"], "legs": [dict(la), dict(lb)],
                 "label": label or f"{leg_text(la)} · {leg_text(lb)}", "r": r, "j": j, "forced": forced,
                 "devig_r": sgp.devig_r(j, la["p"], lb["p"]), "book": "prophetx", "event": event,
                 "rough": any(L["width"] > a.max_spread + 1e-9 for L in (la, lb))}   # (~) a leg off a book wider than --max-spread, as on Kalshi
            if kind:
                c["kind"] = kind
            return c
        # Points + Threes and his other pairs: the builders every book runs (builds.nba_pts_threes, nba_pairs), on his
        # one leg a stat
        opts = {s: [L] for s, L in legs.items()}
        if "pts" in legs and "tpm" in legs:
            out += builds.nba_pts_threes("prophetx", opts, price.shrunk_r(d, by, p, "pts", "tpm")[0],
                                         lambda r, la, lb, first, forced, row_of=row_of: dict(row_of(1, r, la, lb, forced=forced), main=True))
        out += builds.nba_pairs("prophetx", p, opts, lambda x, y, p=p: price.shrunk_r(d, by, p, x, y)[0], a,
                                lambda r, la, lb, first, kind, row_of=row_of: row_of(2, r, la, lb))
        if "pts" in legs and "ast" in legs:   # Assists vs points (nba_builds "astpts"; Max, 12-8: "add that back")
            out += [c for c in kal.astpts_rows(d, by, p, {s: [legs[s]] for s in ("pts", "ast")}, legs, row_of, under_leg)
                    if all(a.leg_min - 1e-9 <= L["p"] <= a.hi for L in c["legs"])]
        mean = {k: p.get(k + "_mean") for k in ("pts", "reb", "ast")}
        own = None if a.no_nest else book_util.nest_own(book_util.nest_devs(p.get("recent_games") or []))
        for x, y in () if a.no_nest or not all(mean.values()) else kal.NEST_PAIRS:
            if x not in legs or y not in legs:
                continue
            la, lb = legs[x], legs[y]
            # the lines must leave both ways open (25+ points with 25+ PRA is one leg)
            if set(book_util.NEST_PARTS[x]) < set(book_util.NEST_PARTS[y]) and lb["line"] <= la["line"]:
                continue
            r = book_util.nest_r(x, y, mean, own)
            j = sgp.joint(r, la["p"], lb["p"]) - kal.NEST_ERR
            if j <= 0:
                continue
            c = row_of(2, r, la, lb, kind="nest")
            c.update(j=j, nest_r=r, nest_games=own[0] if own else 0, devig_r=sgp.devig_r(j, la["p"], lb["p"]), nest=f"{x}+{y}")
            nested.append(c)
        # Teammates are ranked by each player's own main points line, priced leg or not, as on Kalshi (Max, 12-8:
        # "Yes"; scan_kalshi.pts_main, the 11-18 Adebayo fix): ranked by priced legs alone, a second scorer with no
        # tight book on a ProphetX line handed his place to the third, paired with the first at NBA_MATE_R, an r
        # measured for a team's top two only. His main line is Novig's, else the middle of Kalshi's book on the
        # milestone nearest even money.
        rank = pts_rank(nv.get("pts", []), ((kprops.get(nm) or {}).get("stats") or {}).get("pts", []))
        if rank is not None and p.get("team_abbr"):
            teams.setdefault((info["event"], p["team_abbr"]), []).append((p, rank, opts.get("pts"), row_of))
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731

    def mate(A, B, la, lb, first):
        (pa, _, _, mk), (pb, *_) = A, B
        return [mk(2, scan.NBA_MATE_R, la, lb, who=f"{pa['name']} + {pb['name']}", pid=f"{pa['athlete_id']}+{pb['athlete_id']}",
                   label=f"{last(pa)} {leg_text(la)} · {last(pb)} {leg_text(lb)}", kind="mates")]
    for ps in teams.values():
        out += builds.nba_mates(ps, mate)   # the team's top two, or no slip (every book's builder)
    # his 10+ points, rebounds or assists leg held to his double-double's market, as on the other three books (Max,
    # 12-28: "Make both"). Before the Unders: a held slip has none (nba_builds.under_ok), as there.
    dd_hold(out, markets, d, by, a)
    out.sort(key=lambda c: (c["tier"], c["starts"], -c["r"]))
    nested.sort(key=lambda c: (c["starts"], c["player"]))
    # The Unders have an allowance of their own, --max again, so the Overs asked are the ones asked before (12-7)
    under = unders(out, a)
    # The longest fair value, +700, before the cut at --max, as scan_kalshi.candidates cuts it (Max, 12-8: "+700 works")
    max_fair = getattr(a, "max_fair", 0)
    out, under, nested = book_util.cut_long(out, max_fair), book_util.cut_long(under, max_fair), book_util.cut_long(nested, max_fair)
    out = (out[:a.max] if a.max else out) + (under[:a.max] if a.max else under) + (nested[:a.nest_max] if a.nest_max else nested)
    return out, d


def requote(a):
    """One slip priced again, as every other board's --requote does (Max, 12-3: "dont treat any board different than
    the other"): the row on stdin, the row on stdout (its key kept), or {"error"}. NBA: each leg on its own line, priced
    as a pass prices it (pick_leg: Novig's, Kalshi's and Polymarket's books on the line), the
    slip's chance at the r it was priced with, then ProphetX's price for it. NFL: the slip as a pass would list it now
    (nfl_candidates), found by its key, then ProphetX's price."""
    c, t_read = json.load(sys.stdin), time.time()   # t_read: before the legs' books are read again
    out = lambda e: print(json.dumps(e))   # noqa: E731
    before = (c.get("starts") or 0) + 60000 or None
    only = getattr(a, "price_only", False)
    was = dict(c, legs=[dict(L) for L in c["legs"]])

    def unread():
        """Whether Novig could not be read for this row's league (novig.UNREAD; soccer's fair is Pinnacle's). What is built
        then is off the other exchanges alone, on other lines too (a leg sits by Novig's main line), so the row is taken
        as it came instead: its legs at their last fair, on the ProphetX lines its pass found, as --price-only has it,
        and refused where one is over 20 minutes old (kal.novig_hold; 12-28, Max: "Fix all")."""
        return a.league != "soccer" and any(lg in scan.catalog_leagues("nfl" if a.league.startswith("nfl") else a.league) for lg, _ in novig.UNREAD)

    def built(make):
        """The row's slips as a pass would list them now; [] where Novig's not being read stopped it."""
        try:
            return make()
        except (SystemExit, Exception):
            if unread():
                return []
            raise
    if only:
        # --price-only (server.js nvPriceOnly): the row came at the live refresh's reads, on the ProphetX lines its
        # pass found; nothing is read or built again, only ProphetX's price asked (scan.price_only)
        scan.price_only(c)
    elif a.league == "nba" and c.get("kind") == "game":
        # A game-line slip (game_candidates): the slip as a pass would list it now, found by its legs' line ids,
        # then ProphetX's price, as an NFL row is priced again. Its legs carry no player to look up one at a time.
        a.before = before
        n = next((x for x in built(lambda: game_candidates(a, cap=100000)) if x["key"] == c["key"]), None)
        if not n and not unread():
            return out({"error": "ProphetX's lines for this slip have moved: it is not listed as it was"})
        c = dict(n or was, key=c["key"])
    elif a.league == "nba" and nba_builds.tag(dict(c)) in PX_BUILDS:
        # A slip of the shared builders (px_build_candidates: double-doubles, three legs, steals + blocks, the best
        # players with a line, passer + scorer): the slip as a pass would list it now, found by its key, as a game-line one
        a.before = before
        n = next((x for x in built(lambda: px_build_candidates(a)) if x["key"] == c["key"]), None)
        if not n and not unread():
            return out({"error": "ProphetX's lines for this slip have moved: it is not listed as it was"})
        c = dict(n or was, key=c["key"])
    elif a.league != "nba":
        a.before = before
        a.q1_all = True   # a 1Q / 1H slip: every one of its game's, not the pass's 40 (nflq1_candidates)
        if a.league == "nhl" and c.get("kind") == "game":   # a game-line slip (px_nhl_game_candidates)
            cands = built(lambda: px_nhl_game_candidates(a))
        elif a.league == "nhl" and c.get("kind") == "saves":   # a goalie's saves slip (px_nhl_saves_candidates)
            cands = built(lambda: px_nhl_saves_candidates(a))
        else:
            cands = built(lambda: (nhl_candidates(a) if a.league == "nhl" else cfb_candidates(a, a.league) if a.league in ("cfb", "cbb")
                                   else soccer_candidates(a) if a.league == "soccer" else nfl_candidates(a))[0])
        n = next((x for x in cands if x["key"] == c["key"]), None) or next((x for x in cands if x["player"] == c["player"] and x["label"] == c["label"]), None)
        if not n and not unread():
            return out({"error": "ProphetX's lines for this slip have moved: it is not listed as it was"})
        c = dict(n or was, key=c["key"])
    else:
        names = [L.get("pl") or (c["player"] if " + " not in str(c.get("player", "")) else None) for L in c["legs"]]
        if not all(names):
            return out({"error": "this slip was priced before its legs named their players: Fetch the board once"})
        board = px_lines(before)
        try:
            markets = novig.fetch("NBA", scan.STATS + tuple(kal.NEST_SERIES.values()))
        except (SystemExit, Exception) as e:  # noqa: BLE001  not read: the legs are held below
            print(f"Novig was not read ({type(e).__name__}: {e})", file=sys.stderr)
            markets = []
            novig.UNREAD.setdefault(("NBA", "*"), str(e))
        try:
            kprops = kal.kalshi_props(before, dict(kal.SERIES, **kal.NEST_SERIES))
        except (SystemExit, Exception):  # noqa: BLE001  Kalshi's books are a second book, not needed
            kprops = {}
        legs = []
        for L, name in zip(c["legs"], names):
            nm = novig.norm(name)
            rows = [r for r in ((board.get(nm) or {}).get("lines") or {}).get(L["stat"], []) if r["line"] == L["line"]]
            if not rows:
                return out({"error": f"ProphetX no longer lists {name} {leg_text(L)}"})
            if unread():
                legs.append(dict(L))   # (held below, at its last fair)
                continue
            _, nv = novig.ladder(markets, name)
            n = pick_leg(L["stat"], rows, nv.get(L["stat"], []), ((kprops.get(nm) or {}).get("stats") or {}).get(L["stat"], []), a.max_spread, name)
            if n and L.get("side") == "under":
                n = under_leg(n)   # an Under + Under slip's leg: the same line's Under
            if not n:
                return out({"error": f"nothing prices {name} {leg_text(L)} now"})
            legs.append(n)
        la, lb = legs
        j = (kal.forced_again(c, [L["p"] for L in c["legs"]], [la["p"], lb["p"]]) if c.get("forced")
             else sgp.joint(c["r"], la["p"], lb["p"]) - (kal.NEST_ERR if c.get("kind") == "nest" else 0))
        if j <= 0:
            return out({"error": "the slip's chance is no longer above zero at its r"})
        c.update(legs=legs, j=j, devig_r=sgp.devig_r(j, la["p"], lb["p"]),
                 rough=any(L["width"] > a.max_spread + 1e-9 for L in legs))
        hold_again(c, was, markets, a)
    held = not only and unread()
    if held:
        c = was
        why = next((w for w in (kal.novig_hold(c, L) for L in c["legs"]) if w), None)
        if why:
            return out({"error": why})
    if not only and not held:   # (every leg is a fresh one, read just now)
        kal.stamp_read([c], t_read)
    got, why = ask(c, a.stake)
    if not got:
        return out({"error": f"ProphetX: {why}"})
    finish(c, got, a)
    out(c)   # (no Novig price beside it since 12-17: Max, "I dont care about NV or kalshi SGP price")


STAKE = 500.0   # dollars a slip's price is filled for, from the best offer down (Max, 12-8: "For Px, switch liquidity to $500"; it was $100)


def ask(c, stake):
    """ProphetX's public price for the slip: (decimal for `stake` dollars filled from the best
    offer down, dollars the offers cover, the best offer's American price), or (None, why).
    Asked twice, AGAIN_S apart, and the better answer kept (since 12-17 the second only where the first
    is within AGAIN_EV of 0% EV): the first ask of a slip is sent
    to the makers and returns after about a second with whoever has answered, and the next
    returns what they all sent (12-2, 12 slips asked four times each: 7 paid more on the
    second ask, +116 to +136 and -143 to +103 among them; 2 more on the third). An offer
    listed twice in one answer is counted once. Also puts on c how many offers the kept answer
    had (c["offers"]): ProphetX's answer doesn't name the makers, so it is offers, not makers."""
    c.pop("offers", None)   # a row priced again carries the last pass's count: none until this ask has one
    c.pop("offer_list", None)
    c.pop("quotes", None)
    # The event id as a number: ProphetX answers a 400 "invalid_params" to one sent as text. Its NFL lookups keep it
    # as text ("event": str(eid)); the boards turned it back with int(), Fetch PM's NFL slips did not (Max, 12-6:
    # "Why do none of these have PX??": every NFL slip Fetch PM built for ProphetX was that 400, "won't combine").
    ev = c["event"]
    ev = int(ev) if isinstance(ev, str) and ev.isdigit() else ev
    body = {"marketLines": [{"sportEventId": ev, "marketId": L["market"],
                             "outcomeId": L.get("outcome") or (OVER if L["side"] == "over" else UNDER),
                             "lineId": L["id"], "line": L.get("qline", L["line"])} for L in c["legs"]], "stake": stake}
    best, why = None, "no maker answered"
    for n in range(2):
        if n:
            time.sleep(AGAIN_S)
        for wait in WAIT_429 + (None,):
            _turn()   # after any hold, one send every GAP across the workers (they used to all go at once)
            t_ = time.time()
            st, j = _http(QUOTE, body, timeout=20)
            with _LOCK:
                TIMES["quote_s"] += time.time() - t_
                TIMES["sends"] += 1
                TIMES["r429"] += st == 429
            _answered(st, wait or WAIT_429[-1])
            if st != 429 or wait is None:
                break
        if st in (403, 429):
            _LAST.update(st=st, body=str(j)[:120] if j is not None else "not JSON")
            why = "refused"
            break
        if st != 200 or not isinstance(j, dict):
            _SAID.update(st=st, body=str(j)[:160] if j is not None else "not JSON")   # (scan_books names it for a 400)
            why = ("ProphetX won't combine these legs" if st == 400 else
                   "no maker answered" if st == 412 and (j or {}).get("error") == "no_offers_found" else f"no price ({st})")
            break
        offers = sorted({(o["odds"], o["stake"]) for o in ((j.get("data") or {}).get("offers") or []) if o.get("odds") is not None and (o.get("stake") or 0) > 0},
                        key=lambda o: -(1 / sgp.prob(o[0])))
        if not offers:
            continue
        left, pays = stake, 0.0
        for odds, size in offers:
            take = min(left, size)
            pays += take / sgp.prob(odds)
            left -= take
            if left <= 1e-9:
                break
        # dollars the offers don't cover are counted as paying nothing more than the stake back, so a $10 offer alone is no price for $500
        got = ((pays + left) / stake, sum(size for _, size in offers), offers[0][0])
        if best is None or got[0] > best[0]:
            best = got
            c["offers"] = len(offers)   # (Max, 12-4: how many makers per combo) the offers in the answer kept
            c["offer_list"] = [[odds, size] for odds, size in offers]   # best first; finish turns them into payouts
        j = c.get("j")
        if not n and isinstance(j, (int, float)) and 0 < j < 1 and j * slip_x(best[0]) - 1 < AGAIN_EV:
            break   # (the second ask can't make this one a play: AGAIN_EV, above)
    return (best, None) if best else (None, why)


def finish(c, got, a):
    raw, room, top = got
    dec = slip_x(raw, a.fee)   # with ProphetX's fee in it
    q = 1 / dec
    p = c["j"]
    b = dec - 1
    qk = max(0.0, (p * b - (1 - p)) / b) * a.kelly * 100
    c.pop("novig_x", None)   # (no Novig price on a ProphetX row since 12-17; a row priced again drops an old one)
    c.pop("novig_ev", None)
    c.update(fair=sgp.american(p), fair_x=1 / p, quote=q, raw_x=raw, slip_x=dec, slip=sgp.american(q), top=top, room=room,
             ev=p * dec - 1, qk=qk, wager=qk * a.unit, at=time.time())
    # Each offer, best first, as what $1 pays at it after the fee, with the dollars it takes (Max, 12-4: "I don't see
    # order listed out"). The row's own price fills $500 from the best down, so it can be under the best offer's.
    ol = c.pop("offer_list", None)
    if ol:
        c["quotes"] = [[round(slip_x(1 / sgp.prob(o), a.fee), 4), round(sz, 2)] for o, sz in ol]
    # Over 100% EV: kept, marked as Kalshi's and Polymarket's rows are (Max, 12-8: "sure"; scan.flag_too_good)
    return scan.flag_too_good(c, "ProphetX")


def game_candidates(a, cap=None):
    """The NBA game-line slips (scan_kalshi.nbagame_candidates; Max, 12-4: "I think we might need to add new scans to
    all the books") on ProphetX's NBA game markets: a team's total, the game total, a spread, a moneyline and the
    first half's, read off its public market data (px_nba_games). ProphetX listed no NBA team totals on 12-4, so the
    slips here are the ones across its spreads, totals and moneylines. Asked after the board's prop slips."""
    import argparse as ap_
    kal.use(px_book("nba"))
    b = ap_.Namespace(before=a.before, max_spread=a.max_spread, max=cap or GAME_MAX)   # cap: a refresh looks past the pass's cut
    try:
        cs, _ = kal.nbagame_candidates(b)
    # SystemExit too: a refused events list (_pget) ends the pass otherwise, and the prop slips already built with it
    except (SystemExit, Exception) as e:  # noqa: BLE001  the game lines missing is those slips missing, not the board
        print(f"ProphetX's NBA game lines were not read ({type(e).__name__}: {e})", file=sys.stderr)
        return []
    out = []
    for c in cs:
        try:
            c["legs"] = [px_leg(L) for L in c["legs"]]
        except KeyError:
            continue
        c.update(key=",".join(L["id"] for L in c["legs"]), book="prophetx", event=int(c["event"]), game=c["player"])
        out.append(c)
    return out


# College football (Max, 12-4: "Add cfb everywhere"): the Novig CFB board's slips (scan_kalshi.cfb_candidates) on
# ProphetX's college games, read off its public market data as the NFL's are. Its first-half moneyline is left out:
# the college board asks none.
CFB = 27653          # ProphetX's tournament id for college football games
CFB_AHEAD_S = 60 * 86400   # the whole bowl season, through the title game (Max, 12-7: "It's bowl season. So open it all the
#                            way up"). It was 8 days.
CFB_SUB = {"spread": "cover", "total": "over", "team_total_points": "tt", "moneyline": "win",
           "first_half_spread": "h1cover", "first_half_total": "h1over", "first_half_moneyline": "h1ml",
           "first_half_team_total_points": "h1tt"}   # a team's first-half points (12-17), where ProphetX lists one
# h1ml: the first half's moneyline of two outcomes only (a tie no bet, as Novig's; px_nfl_games leaves a three-way out)
CFB_KIND = {"win": "ml", "cover": "cover", "over": "tot", "tt": "tt", "h1cover": "h1cover", "h1over": "h1tot", "h1ml": "h1ml", "h1tt": "h1tt"}
_CFBD = {}           # one read of ProphetX's college games a run


def px_cfb_games(a, tid=CFB, ahead_s=CFB_AHEAD_S, cache=_CFBD):
    """ProphetX's college games in the shape of scan_kalshi.cfb_games: {event id: {"day" (US Eastern), "teams"
    {code: name}, "mk" {(kind, team code, line): {"ticker", "event"}}}}. Each row is px_nfl_games's (a spread row is
    "team wins by over line", its No the other side), so a leg's No is the market's other outcome (px_leg).
    tid, ahead_s, cache: college basketball's (px_cbb_games)."""
    read = lambda before: px_nfl(before, tid, ahead_s, cache)   # noqa: E731
    lines = px_nfl_games(a, read, CFB_SUB)
    out = {}
    for starts, eid, teams, names, _ in read(a.before):
        g = lines.get(str(eid)) or {}
        mk = {}
        for kind, rows in g.items():
            if kind not in CFB_KIND or not isinstance(rows, list):
                continue
            for r in rows:
                team = None if CFB_KIND[kind].endswith("tot") else r.get("team")
                mk[(CFB_KIND[kind], team, 0.0 if kind in ("win", "h1ml") else float(r["line"]))] = {"ticker": r["ticker"], "event": str(eid)}
        out[str(eid)] = {"day": time.strftime("%y%b%d", time.gmtime(starts / 1000 - 5 * 3600)).upper(),
                         "starts": starts,   # for a game Novig doesn't list (scan.college_stubs)
                         "teams": {code: name for name, code in names.items() if code}, "mk": mk}
    return out


def cfb_candidates(a, sport="cfb"):
    """The college football slips (scan_kalshi.cfb_candidates: the model, r's and fair values are the Novig CFB board's)
    on ProphetX's lines, each leg its side's line id (px_leg). sport "cbb": the Novig CBB board's, on ProphetX's
    college basketball games (px_cbb_games)."""
    import argparse as ap_
    kal.use(px_book(sport))
    b = ap_.Namespace(before=a.before, max_spread=a.max_spread, max=a.max or 0)
    cs, d = kal.cfb_candidates(b, sport)
    out = []
    for c in cs:
        try:
            c["legs"] = [px_leg(L) for L in c["legs"]]
        except KeyError:
            continue
        c.update(key=",".join(L["id"] for L in c["legs"]), book="prophetx", event=int(c["event"]), game=c["player"])
        out.append(c)
    return out, d


# College basketball (Max, 12-5: "Add px for cbb. Same scans"): the Novig CBB board's slips (scan.cfb_candidates with
# --league cbb, the CBB tab's and Compare's), asked as ProphetX parlays the way ProphetX CFB asks the CFB tab's. ProphetX
# lists each college game's spread, total, moneyline and the first half's; no team totals (12-5, 112 games). So the CBB
# tab's team-total slips have no ProphetX price: what it asks is a spread with the total and the first-half spread with
# the game's. Its markets are read under the same names as college football's (CFB_SUB).
CBB = 648            # ProphetX's tournament id for college basketball games
CBB_AHEAD_S = 36 * 3600   # a college basketball slate is 100+ games a day, as on Polymarket CBB
_CBBD = {}


def px_cbb_games(a):
    return px_cfb_games(a, CBB, CBB_AHEAD_S, _CBBD)


GAME_MAX = 0   # game-line slips a pass asks, beside the prop slips' --max: 0, every one, since 12-8 (it was 200; the pass is time-boxed)


# The options whose default is rules.py's
RULE_OPTS = dict({k: k for k in ("min_r", "leg_min", "lo", "hi", "line_r", "max_fair", "pts_floor", "pts_floor_line")}, nhl_game_r="game_r",
                 px_spread="book_spread")   # ProphetX's own book where Novig's is not tight: rules.py's book_spread


def cut_long(a, cs):
    """The NBA and NFL slips at +--max-fair or shorter, as Kalshi's main cuts its boards (scan_kalshi.cut_long; Max,
    12-8: "+700 works"). After the builders, so a ↻ (requote, which calls them) still finds a slip it priced."""
    return book_util.cut_long(cs, a.max_fair)


# Soccer (--league soccer, the pxsoccer board; Max, 12-8): the soccer goals slips (scan.soccer_goal_slips, the shapes
# Novig's and Kalshi's soccer boards ask: scan.SOCCER_GOAL_SHAPES) on the markets ProphetX lists, so one slip on the
# three boards is one line on Compare. ProphetX's public market data on 12-8 (30 matches, Champions League and La Liga
# among them): "<team> to Win (90 Min)" for each team and "Draw (90 Min)" (subType moneyline_3_way, YES / NO), "Total
# Goals (Regular Time)" (lines 1.5 to 4.5, Over / Under), "Both Teams To Score" (YES / NO), "Spread (Regular Time)" on
# a whole line only (home -1 or +1: no -1.5, which is the shapes' spread, so not read), "Moneyline (2 Way)" (a draw voids
# it: Liverpool -450 there, -190 to win in 90 minutes; not read) and goalscorers. No team totals, first half or
# corners. So the slips here: the favourite to win with Over 2.5 or 3.5, not to win with Under 2.5, both teams to score
# with Over 2.5 or 3.5, BTTS No with Under 2.5 or with the favourite to win, and the draw with Under 2.5 (Max, 12-8: "add
# both"). The matches off prophetx.co's public list, each match's markets with the key, else its public data, as the
# NFL's games (pub_games). Every leg's fair value is Pinnacle's no-vig price (pinnacle.board, .btts), as on the Novig
# and Kalshi soccer boards; ProphetX's own book only checks the match. The leagues are Novig's (scan.SOCCER_LEAGUES).
PX_SOCCER = {"EPL": 17, "La Liga": 8, "Serie A": 23, "Bundesliga": 35, "Ligue 1": 34, "Champions League": 7, "MLS": 242, "Liga MX": 55}
SOCCER_AHEAD_S = 48 * 3600   # matches in the next 48 hours, from the soonest when that is further off (server.js NV_CYCLE_AHEAD)
SOCCER_KICK_S = 600          # ProphetX's kickoff within this of Pinnacle's (pinnacle.match's window)
SOCCER_SEEN = {}             # what the last soccer pass read, for the reason an empty pass gives
_SOCD = {}                   # one read of ProphetX's soccer markets a run


def px_soccer_games(before=None):
    """ProphetX's soccer matches in the next SOCCER_AHEAD_S, each with its markets: [(league, starts ms, event id,
    [team, team], markets)]. A league that doesn't answer is left out (one line on stderr), not the board."""
    if "games" in _SOCD:
        return _SOCD["games"]
    now, evs = time.time() * 1000, []
    for lg, tid in PX_SOCCER.items():
        try:
            nxt = None
            for _ in range(20):
                j = _pget(f"/v1/tournaments/{tid}/events", **({"next": nxt} if nxt else {}))
                for e in j.get("data") or []:
                    try:
                        starts = calendar.timegm(time.strptime(e["scheduled"][:19], "%Y-%m-%dT%H:%M:%S")) * 1000
                    except (KeyError, TypeError, ValueError):
                        continue
                    cs = e.get("competitors") or []
                    names = [c.get("name") or "" for c in cs]
                    if e.get("status") == "not_started" and starts > now and len(names) == 2 and all(names):
                        evs.append((lg, starts, e["id"], names, ({c["id"]: c.get("abbreviation") or "" for c in cs if "id" in c},
                                                                  {c.get("name") or "": c.get("abbreviation") or "" for c in cs})))
                nxt = j.get("next")
                if not nxt or not j.get("data"):
                    break
        except SystemExit as e:
            print(f"ProphetX's {lg} matches were not read ({e})", file=sys.stderr)
    end = max(now, min((x[1] for x in evs), default=now)) + SOCCER_AHEAD_S * 1000
    evs = [x for x in sorted(evs, key=lambda x: x[1]) if x[1] <= end and not (before and x[1] >= before)]
    # Each match's markets as the other boards read a game's (pub_games, 12-8): with the key first (partner_markets: the
    # Trading API, put in the public data's shape), else the public read, none for PUB_BACKOFF_S after it refuses one.
    keyed = partner_markets([[s, eid, teams, by_name, None] for _, s, eid, _, (teams, by_name) in evs])
    out = []
    for lg, starts, eid, names, _ in evs:
        ms = keyed.get(str(eid))
        if ms:
            _PUB["partner"] += 1
        elif time.time() - _PUB["refused_at"] < PUB_BACKOFF_S:
            _PUB["refused"] += 1
            ms = []
        else:
            try:
                ms = (_pget(f"/v2/events/{eid}/markets").get("data") or {}).get("markets") or []
                _PUB["public"] += 1
            except SystemExit as e:
                if "answered 403" in str(e):
                    _PUB["refused_at"], _PUB["refused"] = time.time(), _PUB["refused"] + 1
                print(f"ProphetX's markets on {eid} were not read ({e})", file=sys.stderr)
                ms = []
        out.append((lg, starts, eid, names, ms))
    _SOCD["games"] = out
    return out


def _yes_no(m):
    """(Yes outcome, No outcome) of a soccer Yes / No market, or None. By their names ("YES" / "NO" on the public data,
    12-8); where the market's outcomes carry no name at all (the Trading API's, read with the key, may not), by their
    ids, which were Yes 1 and No 2 on every "to Win (90 Min)", "Draw (90 Min)" and "Both Teams To Score" market on 12-8
    (YES / NO here)."""
    oc = [o for o in m.get("outcomes") or [] if o.get("lineID")]
    if len(oc) != 2:
        return None
    if any(o.get("name") for o in oc):
        by = {str(o.get("name") or "").strip().upper(): o for o in oc}
    else:
        by = {"YES" if o.get("id") == YES else "NO" if o.get("id") == NO else "": o for o in oc}
    return (by["YES"], by["NO"]) if "YES" in by and "NO" in by else None


def _soccer_novig(lg, cache={}):
    """Novig's markets for the league that the goals slips read (the same catalog call as Novig's soccer board), by
    event: only to put Novig's outcome ids on the legs (its price beside ProphetX's, and Compare's one line across
    books; scan_kalshi.soccer_nv_id). None of its prices is read. {} when it doesn't answer."""
    if lg not in cache:
        nv = {}
        try:
            for m in novig.catalog({"league": lg, "eventStatus": "OPEN_PREGAME", "marketType": "MONEYLINE_3_WAY_WIN,TOTAL,TEAM_TOTAL_CORNERS,"
                                    + scan.SOCCER_GOAL_TYPES}):
                if len(m.get("outcomes") or []) == 2:
                    nv.setdefault(m["eventId"], []).append(m)
        except Exception:  # noqa: BLE001  no Novig ids is no Novig price, not no slip
            nv = {}
        cache[lg] = nv
    return cache[lg]


def soccer_candidates(a):
    """The soccer goals slips (scan.soccer_goal_slips) on ProphetX's matches (see PX_SOCCER). A match is Pinnacle's
    by kickoff (SOCCER_KICK_S) and both names, one match only, and by Pinnacle's three-way price for each team being
    within rules soccer_off_book (0.10) of ProphetX's own book on that team to win, as Kalshi's soccer board checks its
    match; a draw leg is held to Pinnacle's draw the same way. The favourite is Pinnacle's. A leg is ProphetX's market
    for it: a win is Yes on "<team> to Win (90 Min)", not to win its No; a draw Yes on "Draw (90 Min)"; an Over or Under
    the outcome on "Total Goals (Regular Time)"'s line; BTTS Yes or No on "Both Teams To Score". No market, no line,
    no Pinnacle price or no match is no slip."""
    try:
        import pinnacle
        fv_at = time.time()
        pin = pinnacle.board()
    except Exception as e:
        raise SystemExit(f"Pinnacle didn't answer ({type(e).__name__}): soccer fair values are Pinnacle's only, so nothing was priced")
    if not scan.SOCCER_G.get("by_fav"):
        raise SystemExit("soccer_goal_correlations.json could not be read: no soccer slip is priced without it")
    off_book = rules.get("prophetx", "soccer", "soccer_off_book")
    seen = SOCCER_SEEN
    seen.update(matches=0, marketed=0, matched=0)
    out = []
    for lg, starts, eid, names, ms in px_soccer_games(a.before):
        seen["matches"] += 1
        act = [m for m in ms if m.get("status") == "active"]

        def yn(name, sub="moneyline_3_way"):
            """(market, Yes, No) of the one active market of this name, or None."""
            w = [m for m in act if m.get("subType") == sub and (m.get("name") or "").strip() == name]
            oc = _yes_no(w[0]) if len(w) == 1 else None
            return (w[0],) + oc if oc else None
        win = {t: yn(f"{t} to Win (90 Min)") for t in names}
        win = {t: v for t, v in win.items() if v}
        tot = [m for m in act if m.get("subType") == "total" and (m.get("name") or "").startswith("Total Goals") and "Regular Time" in (m.get("name") or "")]
        goals = {}   # line -> (market, Over, Under, its marketLine)
        for ml in (tot[0].get("marketLines") or []) if len(tot) == 1 else []:
            by = {o.get("id"): o for o in ml.get("outcomes") or []}
            o, u = by.get(OVER), by.get(UNDER)
            if o and u and o.get("lineID") and u.get("lineID") and str(o.get("name") or "over").lower().startswith("over"):
                try:
                    goals[float(o["line"])] = (tot[0], o, u, ml)
                except (KeyError, TypeError, ValueError):
                    continue
        if len(win) != 2:
            continue
        seen["marketed"] += 1
        t0, t1 = names
        found = []
        for pg in pin:
            if abs(pg["start"] - starts / 1000) > SOCCER_KICK_S:
                continue
            for h, w in ((t0, t1), (t1, t0)):
                sc = pinnacle.alike(h, pg["home"]) + pinnacle.alike(w, pg["away"])
                if sc >= 1.3:
                    found.append((sc, pg, {h: "home", w: "away"}))
        if len(found) != 1:
            continue
        _, pg, side = found[0]

        def held(v, p):   # Pinnacle's chance p against ProphetX's own book on the Yes of v (an empty side is 0 / 1)
            m, y, n = v
            bid, ask = _two(m.get("selections"), y["id"], n["id"])
            return bid - off_book <= p <= ask + off_book
        if not all(held(win[t], pg["ml"][side[t]][0]) for t in (t0, t1)):
            continue
        seen["matched"] += 1
        fav, dog = sorted((t0, t1), key=lambda t: -pg["ml"][side[t]][0])
        draw = yn("Draw (90 Min)")
        if draw and not (pg.get("draw") and held(draw, pg["draw"][0])):
            draw = None
        btts = yn("Both Teams To Score", "both_teams_to_score")
        try:
            pinnacle.btts(pg)
        except Exception:  # noqa: BLE001  no BTTS price: those slips are not asked
            pg.setdefault("btts", None)
        # Novig's same match, by kickoff and both names against Pinnacle's, one only: its outcome ids for the legs
        nms, nteam, hits = [], {}, []
        for vs in _soccer_novig(lg).values():
            ws = [m for m in vs if m["marketType"] == "MONEYLINE_3_WAY_WIN"]
            if len(ws) != 2 or abs((ws[0].get("startsTs") or 0) / 1000 - pg["start"]) > SOCCER_KICK_S:
                continue
            nm = [m["description"].replace(" MONEYLINE_3_WAY_WIN", "") for m in ws]
            for i in (0, 1):
                if pinnacle.alike(nm[i], pg[side[fav]]) + pinnacle.alike(nm[1 - i], pg[side[dog]]) >= 1.3:
                    hits.append((vs, {fav: ws[i], dog: ws[1 - i]}))
        if len(hits) == 1:
            nms, nteam = hits[0]
        team = {"fav": fav, "dog": dog}

        def find(spec):
            """ProphetX's market for a leg: [(line, (market, the outcome, the other outcome, its selections, team))]."""
            kind, who, way, _ = spec
            t, yes = team.get(who), way in ("over", "yes")
            if kind == "ml" and t in win:
                m, y, n = win[t]
                return [(0.0, (m, y if yes else n, n if yes else y, m.get("selections"), t))]
            if kind == "dr" and draw and yes:
                m, y, n = draw
                return [(0.0, (m, y, n, m.get("selections"), None))]
            if kind == "btts" and btts:
                m, y, n = btts
                return [(0.0, (m, y if yes else n, n if yes else y, m.get("selections"), None))]
            if kind == "tot":
                return [(x, (m, o if yes else u, u if yes else o, ml.get("selections"), None)) for x, (m, o, u, ml) in goals.items()]
            return []   # no -1.5, team totals, first half or corners on ProphetX
        for shape, legs, r, j in scan.soccer_goal_slips(pg, side[fav], find):
            Ls = []
            for spec, line, (m, y, n, sel, t), (p, price), _ in legs:
                bid, ask = _two(sel, y["id"], n["id"])
                Ls.append({"stat": spec[0], "side": "over" if spec[2] in ("over", "yes") else "under", "line": line, "p": p,
                           "fair": sgp.american(p), "width": ask - bid, "id": y["lineID"], "market": m["id"], "outcome": y["id"],
                           "qline": float(y.get("line") or 0), "text": scan.soccer_leg_text(spec, line, {"fav": fav, "dog": dog}),
                           "sharp": True, "src": "pinnacle", "nv": kal.soccer_nv_id(spec, line, nms, nteam, t)})
            ps = [x["p"] for x in Ls]
            j, unrelated = min(j, 0.99, min(ps)), math.prod(ps)
            out.append({"key": ",".join(x["id"] for x in Ls), "tier": 5, "player": f"{fav} v {dog}", "id": str(eid), "event": int(eid),
                        "game": f"{fav} v {dog}", "team": lg, "starts": starts, "legs": Ls, "label": " · ".join(x["text"] for x in Ls),
                        "r": None, "j": j, "forced": False, "devig_r": None,
                        "pair_rs": [round(v, 2) for v in (r if isinstance(r, list) else [r])],
                        "lift": j / unrelated, "unrelated_x": 1 / unrelated, "legs_x": 1 / unrelated, "sharp": len(Ls), "rough": False,
                        "book": "prophetx", "kind": shape, "fv_at": fv_at})
            scan.soccer_combo_check(out[-1], pg, side[fav])   # Pinnacle's own price on the pair, shown (pinnacle.combos)
    out.sort(key=lambda c: c["starts"])   # stable: a match's slips keep their order
    return (out[:a.max] if a.max else out), {"generated_at": scan.SOCCER_G.get("generated_at") or time.strftime("%Y-%m-%d", time.gmtime())}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--json", action="store_true", help="stream events as JSON lines (server.js)")
    ap.add_argument("--requote", action="store_true", help="price the one row on stdin again (server.js: a row's Fetch, Fetch PM, Fetch Pikkit, Rescan)")
    ap.add_argument("--price-only", action="store_true",
                    help="with --requote: the row's legs as they came (server.js: at the live refresh's reads), only ProphetX asked (scan.price_only)")
    ap.add_argument("--dry", action="store_true", help="list the slips, ask ProphetX for no price")
    ap.add_argument("--league", default="nba", choices=("nba", "nfl", "nflall", "nhl", "cfb", "cbb", "soccer") + NFL_KINDS,
                    help="nba (the default); nfl or nflall: the NFL props and stacks, prop + game line and three-leg slips in one pass; nflline, nfltri: one of those; nhl: two linemates' legs; cfb, cbb: the Novig CFB or CBB board's slips; soccer: the soccer goals slips on the markets ProphetX lists (soccer_candidates)")
    ap.add_argument("--max", type=int, default=None, help="ask at most this many pair and teammate slips (0: all, the default since 12-8; it was NBA 300, NFL 150 / 150 / 100 a kind)")
    ap.add_argument("--no-games", action="store_true", help="NBA, NHL: no game-line slips (game_candidates, px_nhl_game_candidates)")
    ap.add_argument("--nest-max", type=int, default=0, help="and at most this many combined-stat slips (0: all, since 12-8; it was 300)")
    ap.add_argument("--no-nest", action="store_true", help="leave the combined-stat slips out (the default since 12-10)")
    ap.add_argument("--nest", action="store_true", help="build the combined-stat slips again (off since 12-10: Max took them off "
                    "ProphetX, 5,169 slips in 7 days and 79 at +3%%, about -11%% EV on average)")
    ap.add_argument("--min-r", type=float, default=None, help="smallest r for a pair other than Points + Threes")
    ap.add_argument("--pts-floor", type=float, default=None, help="NBA: no slip on a player whose chance of --pts-floor-line+ points is under this (0: no floor; 30%%)")
    ap.add_argument("--pts-floor-line", type=int, default=None, help="NBA: the points --pts-floor is the chance of (7: 7+)")
    ap.add_argument("--max-fair", type=float, default=None, help="NBA, NFL: the longest fair value a slip is asked at, American (0: no limit; +700, as Kalshi)")
    # 30%, as on Kalshi and Polymarket (Max, 12-8: "Use 30% across the board"); it was 15%. The top stays 85% (--hi):
    # it used to be 1 less the floor, and 70% would drop legs the other two books keep.
    ap.add_argument("--leg-min", type=float, default=None, help="NBA: every leg of a slip has a fair value of at least this (and at most --hi)")
    ap.add_argument("--max-spread", type=float, default=novig.MAX_SPREAD, help="widest book a leg's fair value is read from")
    ap.add_argument("--px-spread", type=float, default=None, help="NFL: widest ProphetX book a leg's fair value is read from when Novig has none (rules.py book_spread: 0.05)")
    ap.add_argument("--lo", type=float, default=None, help="NFL: a leg's fair value is at least this")
    ap.add_argument("--hi", type=float, default=None, help="and at most this (NFL, and NBA since 12-8)")
    ap.add_argument("--line-r", type=float, default=None, help="NFL: smallest |r| between a prop and a game line")
    ap.add_argument("--nhl-game-r", type=float, default=None, help="NHL: smallest r of two game lines (scan.nhl_game_candidates; default: --line-r when given)")
    ap.add_argument("--no-unders", dest="unders", action="store_false", help="NFL: ask no player-prop Unders. NBA: ask no Under + Under slips (unders)")
    ap.add_argument("--stake", type=float, default=STAKE, help="dollars the price is asked and filled for ($500 since 12-8; it was $100)")
    ap.add_argument("--fee", type=float, default=None, help="a flat fee, as a share added to the price's implied chance (default: ProphetX's parlay fee schedule)")
    ap.add_argument("--before", type=float, default=None, metavar="MS", help="only games starting before this time (epoch ms)")
    ap.add_argument("--unit", type=float, default=250.0)
    ap.add_argument("--kelly", type=float, default=0.25)
    ap.add_argument("--top", type=int, default=25)
    ap.add_argument("--first", default=None, help="accepted for server.js; not used")
    ap.add_argument("--events", nargs="+", default=None, help="accepted for server.js; not used")
    a = ap.parse_args()
    a.no_nest = a.no_nest or not a.nest   # combined stats off on ProphetX unless --nest (Max, 12-10)
    # The slip rules (rules.py): every option left at None takes ProphetX's value for the sport. Two NHL game lines
    # were asked at --line-r, so a --line-r given here still sets them.
    if a.nhl_game_r is None and a.line_r is not None:
        a.nhl_game_r = a.line_r
    rules.fill(a, "prophetx", "nfl" if a.league in NFL_KINDS + ("nflall",) else a.league, RULE_OPTS,
               a.league if a.league in ("nflline", "nfltri") else None)   # --league nfl is all three kinds
    t0 = time.time()

    def emit(e):
        if a.json:
            print(json.dumps(e), flush=True)
    nfl, nhl, cfb = a.league not in ("nba", "nhl", "cfb", "cbb", "soccer"), a.league == "nhl", a.league in ("cfb", "cbb")   # cfb: either college board
    soc = a.league == "soccer"
    if a.max is None:
        a.max = 0   # no count since 12-8 (NBA was 300): every slip, best first, until the pass's time box (rules.BUDGETS)
    if a.requote:
        return requote(a)
    cands, d = (nfl_candidates(a) if nfl else nhl_candidates(a) if nhl else cfb_candidates(a, a.league) if cfb
                else soccer_candidates(a) if soc else candidates(a))
    nba = not (nfl or nhl or cfb or soc)
    if nba:   # double-doubles, three legs, steals + blocks, the best players with a line, passer + scorer (12-8)
        cands += px_build_candidates(a)
    if nba and not a.no_games:
        cands += game_candidates(a)
    if nba or nfl:   # the longest fair value (+700), every NBA and NFL slip, as on Kalshi's boards
        cands = cut_long(a, cands)
    if nhl and not a.no_games:   # the game's lines with each other (12-7), after the linemates' slips
        try:
            cands += px_nhl_game_candidates(a)
        except Exception as e:  # noqa: BLE001  the game lines missing is those slips missing, not the board
            print(f"ProphetX's NHL game lines were not read ({type(e).__name__}: {e})", file=sys.stderr)
        try:   # a goalie's saves with the game (12-8)
            cands += px_nhl_saves_candidates(a)
        except Exception as e:  # noqa: BLE001  the saves slips missing, not the board
            print(f"ProphetX's NHL saves were not read ({type(e).__name__}: {e})", file=sys.stderr)
    kal.stamp_read(cands, t0)   # when the legs' books were read: the quotes come minutes later (12-22)
    if nba:
        # (nba_builds is the file's import: one here made the name local to all of main, and the NFL, NHL and college
        # passes, which skip this branch, failed at the ranking below, 12-8)
        for c in cands:
            nba_builds.tag(c)   # each slip's build, as on every book's NBA scan (nba_builds)
        import collections
        n = collections.Counter(c["build"] for c in cands)
        emit({"type": "builds", "counts": {b: [k, k] for b, k in n.items()}})   # ProphetX has no weekly limit: it asks all it builds
    # (every game listed but none with its lines read: say so, not "none found", 12-8)
    for on, D, what in ((nhl, _NHLD, "NHL"), (a.league == "cbb", _CBBD, "college basketball"), (cfb and a.league != "cbb", _CFBD, "college football"),
                        (nfl, _NFL, "NFL"), (soc, _SOCD, "soccer")):
        if on and not cands and a.json and not a.dry and D.get("games") and unread(D["games"]) == len(D["games"]):
            raise SystemExit(f"ProphetX's lines were not read: it lists {len(D['games'])} {what} games, and the lines on none of "
                             "them could be read (prophetx.co refusing this server, and the key's read giving none). See the px-list log.")
    if nhl and not cands and a.json and not a.dry:
        raise SystemExit("Nothing listed yet: ProphetX has no open NHL skater props on a game in the next 36 hours. Fetch again later."
                         if not _NHLD.get("props") else
                         f"No slip to ask: ProphetX lists goal, assist or point markets on {len(_NHLD['props'])} NHL skaters in the data, "
                         "and no two linemates make a slip with a tight book on each leg.")
    if a.league == "cbb" and not cands and a.json and not a.dry:
        raise SystemExit("Nothing listed yet: ProphetX lists no college basketball game in the next 36 hours with open lines."
                         if not _CBBD.get("games") else
                         f"No slip to ask: ProphetX lists {len(_CBBD['games'])} college basketball games, and none was found on "
                         "Novig's CBB board with a tight book on a spread and total both list.")
    if cfb and not cands and a.json and not a.dry:
        raise SystemExit("Nothing listed yet: ProphetX lists no college football game in the next 8 days with open lines."
                         if not _CFBD.get("games") else
                         f"No slip to ask: ProphetX lists {len(_CFBD['games'])} college football games, and none was found on "
                         "Novig's CFB board with a tight book on a line both list.")
    if soc and not cands and a.json and not a.dry:
        n = SOCCER_SEEN
        raise SystemExit("Nothing listed yet: ProphetX lists no soccer match in the next 48 hours (" + ", ".join(PX_SOCCER) + ")."
                         if not n.get("matches") else
                         f"No slip to ask: ProphetX lists {n['matches']} soccer matches in the next 48 hours; {n['marketed']} have both "
                         f"teams' to Win (90 Min), and {n['matched']} were found on Pinnacle with prices near ProphetX's; none of those "
                         "has the legs of a slip with Pinnacle's price on each.")
    # No NBA game open on ProphetX (its morning gap, 12-16; nba_props_raw): "none yet" on the board, not "failed"
    if nba and not cands and a.json and not a.dry and not _NBAD.get("games"):
        raise SystemExit("Nothing listed yet: ProphetX has no NBA game open for trading that has not started "
                         "(it puts the day's games up in the morning). Fetch again later.")
    if nfl and not cands and a.json and not a.dry:
        raise SystemExit("Nothing listed yet: ProphetX has no open NFL player props on a game that has not started. Fetch again later."
                         if not _NFL.get("props") else
                         f"No slip to ask: ProphetX lists props on {len(_NFL['props'])} NFL players in games that have not started, "
                         "and none makes a slip with a tight book on each leg.")
    # One order, best first (Max, 12-8: "as many slips as possible on every board"; book_util.rank_slips: last EV on
    # ProphetX, else its kind's average, then lift; never-asked slips take turns across kinds), asked until the pass's
    # time box (rules.BUDGETS: NBA 10 minutes, NFL 15, NHL 5, soccer 5; college boards none). A 429 still holds every worker.
    sport = "nfl" if nfl else "nhl" if nhl else a.league if cfb or soc else "nba"
    if not a.dry:
        cands = book_util.rank_slips(cands, nba_builds.load_ev("prophetx"), book_util.kind_of(sport))
    box = book_util.TimeBox(rules.budget(f"PX_{sport.upper()}_PASS_MIN") * 60 if sport in ("nba", "nfl", "nhl", "soccer") else 0)
    emit({"type": "start", "total": len(cands), "players": len({c["id"] for c in cands}), "league": "pxnfl" if nfl else "pxnhl" if nhl else ("px" + a.league) if cfb or soc else "pxnba",
          "data": d["generated_at"][:10], "at": t0})
    if a.dry:
        for c in cands:
            print(f"{c['player'][:30]:30s} {c['label'][:26 if nba else 60]:{26 if nba else 60}s} r {c['r'] if c['r'] is not None else (c.get('pair_rs') or [0])[0]:+.2f} fair {sgp.american(c['j']):+5d}  legs "
                  + " / ".join(f"{L['p']:.2f} ({L['src']})" for L in c["legs"]) + ("  ~" if c["rough"] else ""))
        print(f"{len(cands)} slips, {sum(1 for c in cands if c['rough'])} rough")
        return
    rows, refused, stop, again = [], [0], threading.Event(), []
    # No Novig price beside ProphetX's (Max, 12-17: "we have the live feed of FV pricing. I dont care about NV or kalshi
    # SGP price"). It was asked for every slip ProphetX priced, out of Novig's one quote a second for the whole server
    # (novig.gate, shared with the Novig Auto-scan), and each worker waited its turn before asking ProphetX its next slip:
    # every pass priced about one slip in 6 s (NBA 124 in its 10 minutes, NFL 127 of 2,997 in 15, NHL 72 of 755).
    pace_load()   # the last pass's gap and any 429 hold still running (12-13)
    _PACE["ok"] = max(_PACE["ok"], time.time())

    def one(c, last=False):
        if stop.is_set():
            return
        if box.over():   # past the pass's time box: not asked (the next pass starts from the top of the list)
            with _LOCK:
                box.skipped += 1
            return
        got, why = ask(c, a.stake)
        if not got and why == "refused" and not last:
            with _LOCK:
                again.append(c)   # asked once more at the end of the pass, when the limit has had time to reset
                refused[0] += 1
                # The pass gives up only when ProphetX has answered nothing but 429s for GIVE_UP_S (it gave up at 4
                # refusals with no row, which a 429 right after another pass meant 60 s in).
                if time.time() - _PACE["ok"] > GIVE_UP_S:
                    stop.set()
            time.sleep(PACE_S)
            return
        if got:
            finish(c, got, a)
            with _LOCK:
                rows.append(c)
                emit(dict(c, type="row"))
        else:
            with _LOCK:
                emit({"type": "miss", "key": c["key"], "player": c["player"], "label": c["label"], "why": why})
        time.sleep(PACE_S)

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        list(pool.map(one, cands))
    if again and not stop.is_set():
        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            list(pool.map(lambda c: one(c, True), again))
    elif again:
        for c in again:
            emit({"type": "miss", "key": c["key"], "player": c["player"], "label": c["label"], "why": "refused"})
    _pace_save()
    if stop.is_set() and not rows:
        # Its own line on stderr: server.js shows the last one as the board's error.
        raise SystemExit(f"ProphetX is refusing this server's price requests ({_LAST.get('st')}: {_LAST.get('body')}). "
                         + ("It is rate-limiting: wait a few minutes and Fetch again." if _LAST.get("st") == 429 else
                            "The lines read fine; the public quote is turning this server away."))
    if box.skipped:
        print(f"time box: {box.skipped} of {len(cands)} slips not asked ({box.seconds / 60:g} minutes a pass)", file=sys.stderr)
    nba_builds.save_ev("prophetx", rows, sport)   # what each priced slip paid, for the next pass's order
    emit({"type": "done", "quoted": len(cands) - box.skipped, "priced": len(rows), "seconds": time.time() - t0, "unasked": box.skipped, "at": time.time(),
          "times": dict(TIMES, turn_s=round(TIMES["turn_s"]), quote_s=round(TIMES["quote_s"]), gap=round(_PACE["gap"], 2))})
    if not a.json:
        rows.sort(key=lambda c: -c["ev"])
        for c in rows[:a.top or None]:
            print(f"{c['ev']:+6.1%}  {c['player'][:28]:28s} {c['label'][:26]:26s} fair {c['fair']:+5d}  PX {c['slip']:+5d} (raw {sgp.american(1 / c['raw_x']):+d}, "
                  f"best {c['top']:+.0f}, ${c['room']:.0f})" + ("  ~" if c["rough"] else ""))
        print(f"{len(rows)} of {len(cands)} priced in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
