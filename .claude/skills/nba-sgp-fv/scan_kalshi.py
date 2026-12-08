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
  python3 scan_kalshi.py --league nhl       # NHL: every book's NHL slips (nhl_board: linemates, one skater's pairs, game lines)
  python3 scan_kalshi.py --league cfb       # college football: the Novig CFB board's slips (cfb_candidates)
  python3 scan_kalshi.py --league soccer    # soccer: the Novig soccer board's corner slips, legs priced off Pinnacle (soccer_candidates)

Two boards share these slips (Max, 11-18): --league nba3 asks 1 alone, --league nba asks 2 and T.
What it asks, per player with open Kalshi props on a game that has not started:
  1  Points Yes + Threes Yes (the player's shrunk correlation, as on the Novig board).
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
     (nest_own; Max, 11-29), the league's alone under 30 games of his. Their own allowance,
     --nest-max (600), on top of --max, going round the players. --no-nest leaves them out.
  D  Double-doubles (Max, 11-30: Novig's quote refuses them, Kalshi combines them), for every
     player whose double-double (Kalshi's KXNBA2D market) has a fair value of --dd-min (25%; 15% until 12-2) or
     better; the leg beside it is held to --leg-min, as every other leg on the board: the double-double with each of his other legs, both Yes. Points, rebounds,
     assists and threes on both milestones beside his main line; PRA, points + rebounds,
     points + assists and rebounds + assists on the one beside it. Up to 12 slips a player.
     The double-double's fair value is the tighter of Novig's own double-double book and
     Kalshi's, as any leg. Its r with the other leg is its own, fitted on his game log at
     that leg's line (dd.py), and the slip is held inside what a double-double is
     (price.dd_two): a combined leg the double-double already decides (20+ PRA; 10+ of any
     two parts added) is one leg and not asked, and 10+ rebounds with a double-double is at
     least 10+ rebounds with 10+ points. Their own allowance, --dd-max (400; 200 until 12-7), going round
     the players; which pairing leads moves on each hour. --no-dd leaves them out.
     Two slips can be one bet (a double-double that is always 10+ assists, asked with and
     without 8+ assists): each slip of his points, rebounds and assists is marked with the bet it
     comes to (same_bet), and the page lists the best-paying slip of each.
The three-leg board (--league nbatri; Max, 11-21) asks none of those, and adds:
  D3 A double-double with two of his points, rebounds, assists and threes, each on the
     milestone beside his main line, where no pair of the three has a negative r. Not
     asked where the two legs are a double-double by themselves (12+ points with 10+
     rebounds). Fair value is the three-way joint inside the same logic (price.dd_three).
Then its own slips:
  3  For each player whose main points line is --tri-pts or higher: his points with
     two of rebounds, assists and threes, Yes + Yes + Yes, where all three pair r's
     are --tri-r or better (each leg goes with both others). Also asked with the
     points leg on the milestone the other side of his main line. Fair value is the
     three-way joint from the three pair r's (scan.tri_safe), scaled by TRI_FIX.
Kalshi's props are milestones ("25+ points" is Over 24.5). Each leg sits on the
milestone nearest Novig's main line where Novig has a tight book on that same
line; where it has none, on Kalshi's own milestone nearest even money.

Fair value: each leg is the tighter of two books on that line, devigged worst
case: Novig's exchange book (inside --max-spread) or Kalshi's own Yes bid /
ask (inside --kalshi-spread); the average of the two where they are within a
cent of each other in width. A row with a leg on a book wider than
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
create 5,000 new combos a week. So a pass asks at most --max slips (400 on the Points + Threes board, 300 on the NBA board, 200 on the others; 60 until 11-18).
"""
import argparse
import base64
import calendar
import datetime
import difflib
import itertools
import json
import math
import os
import re
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import keepalive  # noqa: E402  one connection a host, kept open (keepalive.py)

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import nba_builds  # noqa: E402  the NBA builds list
import hold  # noqa: E402  a pass makes way for a Fetch PM
import novig  # noqa: E402
import nhl_tonight  # noqa: E402  tonight's NHL lines (Daily Faceoff)
import quotelog  # noqa: E402  every quote read, for the server to keep
import price  # noqa: E402  shrunk_r
import scan  # noqa: E402  leg_text, usable, main_line, NBA_MATE_R, NBA_MATE_MIN
import sgp  # noqa: E402  joint, american, devig_worst, load

HOST = os.environ.get("KALSHI_HOST", "https://api.elections.kalshi.com")
API = "/trade-api/v2"
SERIES = {"KXNBAPTS": "pts", "KXNBAREB": "reb", "KXNBAAST": "ast", "KXNBA3PT": "tpm"}
NFL_SERIES = {"KXNFLREC": "rec", "KXNFLRECYDS": "yds", "KXNFLTD": "td", "KXNFLPASSATT": "att", "KXNFLPASSCOMP": "cmp",
              "KXNFLPASSYDS": "pyds", "KXNFLPASSTDS": "ptd", "KXNFLRSHATT": "car", "KXNFLRSHYDS": "ryds", "KXNFLRRYDS": "rry",
              "KXNFLPASSINT": "int"}   # a QB's interceptions (Max, 12-7)
INT_MIN_R = 0.15   # a QB's interceptions with his other props: the smallest |r| asked (nfl_candidates)
# Steals, blocks and steals + blocks ("stk"): the Steals + Blocks board (--league nbastk; Max, 12-1).
STOCK_SERIES = {"KXNBASTL": "stl", "KXNBABLK": "blk", "KXNBASTOCK": "stk"}
PAIRS = (("pts", "reb"), ("pts", "ast"), ("reb", "ast"), ("reb", "tpm"), ("ast", "tpm"))
TRI_STATS = ("pts", "reb", "ast", "tpm")   # the three-leg board: points with two of the others
# Three legs hit together a little less often than the three pair r's say. 56 players averaging
# 19+ points, three seasons, each season cut at his own median lines (11-21): points + rebounds
# + assists 672 hits against 708 modelled (0.95), points + rebounds + threes 811 against 821
# (0.99), points + assists + threes 755 against 787 (0.96); 0.97 together. The joint is scaled by this.
TRI_FIX = 0.96
# The collections a same-game sports combo can be made in, the one the tape shows first.
OUTSIDE = ("cbb", "cfb", "soccer")   # boards whose legs are priced off another book (Novig, Pinnacle): kalshi_check reads them, reprice leaves them
COLLECTIONS = ("KXMVECROSSCATEGORY-R", "KXMVESPORTSMULTIGAMEEXTENDED-R")
TIP_S = 3 * 3600      # a market's occurrence_datetime is about this long after the game starts
SECOND_S, SECOND_GAP_S, SECOND_ROW = 90, 1.0, 10   # the pass's second go at combos not made: how long, how far apart, and the run of refusals that ends it
STARTED_GRACE_S = 600   # started(): how long past a row's worked-out start a bet or refresh is still taken
BET_POLL_S = 0.5        # place(): how often a Bet reads the makers' answers (it takes the first that clears)
FEE = 0.07            # taker fee = FEE x price x (1 - price) a contract
PACE_S = 1.0          # between two slips
# A tab's boards priced in one pass (--league nbaall, nflall), in the order server.js lists them.
# The builders a group's scan runs. NBA: every build (until 12-4 four boards; Lines and Steals + Blocks had left the
# tab on 12-2 but were still built and asked, and the server dropped their rows). --league nbaline / nbastk ... still
# run one builder alone.
GROUPS = {"nbaall": ("nba3", "nba", "nbatri", "nbaline", "nbastk", "nbagame"), "nflall": ("nfl", "nflline", "nfltri", "nflq1")}
# A group that is one board: the NBA scan, every build (nba_builds; Max, 12-4: "They should be builds"). Its slips carry
# their build, not a board, and are asked best expected value first up to --allow (nba_builds.rank): Lines (now the
# best players with the spread and the total) and Steals + Blocks are back, spent from the one allowance.
ONE_BOARD = {"nbaall"}
BOOK_OF_EV = "kalshi"   # nba_builds.save_ev / rank: scan_polymarket.py sets "polymarket"
NBA_PLAYER_BOARDS = ("nba3", "nba", "nbatri", "nbaline", "nbastk", "nbaall")   # the boards whose legs are a player's stats
REFUSED_AFTER = 3    # this many 401 / 403 answers with no price at all: stop


WAITED = [0.0]        # seconds a pass has spent backing off Kalshi's 429s, for its "done" line
# Kalshi's rate limit (docs.kalshi.com/getting_started/rate_limits, read 12-1): every call costs tokens
# from a bucket that refills at the account's tier (Basic: 100 a second for writes, and it holds one
# second's worth; Advanced: 300, holding three). The RFQ calls are writes, and creating one costs more
# than the usual 10 for an account that asks a lot and seldom accepts, which a scanner is. A 429
# carries no Retry-After, only X-RateLimit-Limit / -Remaining / -Reset / -Cost. RATE is what those
# headers have said; GATE is when the next write may go, so the workers queue for the bucket and do not
# each run into a 429 and sleep seconds over a wait of a fraction of one (Max, 12-1: still slow).
RATE = {"limit": None, "refill": None, "rfq_cost": None, "hits": 0}
# Where a pass's time goes (Max, 12-1: still seems slow, on Advanced with an RFQ at 10 tokens): seconds summed over
# its slips in each step of ask(), the slips counted, and the 429s by the call that got them.
TIMES = {"n": 0, "combo": 0.0, "rfq": 0.0, "makers": 0.0, "withdraw": 0.0}
HITS = {}
import threading  # noqa: E402
GATE_LOCK = threading.Lock()


# Two kinds of call are paced, each by the bucket its own answers describe (a pass on Advanced with an RFQ at 10
# tokens still ran at half a slip a second, 12-1: the RFQ calls were paced and creating the combo was not, and its
# 429s slept 2 to 10 seconds each): "rfq", the request-for-quote calls, and "combo", creating the combo market.
PACED = {"rfq": {"limit": None, "refill": None, "gate": 0.0, "cost": {}}, "combo": {"limit": None, "refill": None, "gate": 0.0, "cost": {}}}


def _kind(method, path):
    if method != "GET" and path.startswith("/communications/"):
        return "rfq"
    if method == "POST" and path.startswith("/multivariate_event_collections/"):
        return "combo"
    return None


def _is_write(method, path):
    return _kind(method, path) is not None


def _is_rfq(method, path):
    return method == "POST" and path == "/communications/rfqs"


def _turn(method, path):
    """Wait for this call's turn at its bucket: its own cost's worth of refill after the call before it."""
    B = PACED.get(_kind(method, path))
    if not B or not B["refill"]:
        return
    with GATE_LOCK:
        at = max(B["gate"], time.time())
        B["gate"] = at + B["cost"].get(method, 10) / B["refill"]
    wait = at - time.time()
    if wait > 0:
        WAITED[0] += wait
        time.sleep(wait)


def _budget(method, path, h):
    """Read the rate-limit headers of a paced call's answer. Returns (cost, remaining, refill), None where not said."""
    B = PACED.get(_kind(method, path))
    if not B:
        return None, None, None
    def num(k):
        try:
            return float(h.get(k))
        except (TypeError, ValueError):
            return None
    limit, left, reset, cost = num("X-RateLimit-Limit"), num("X-RateLimit-Remaining"), num("X-RateLimit-Reset"), num("X-RateLimit-Cost")
    if limit and left is not None and reset and limit - left > 0:
        refill = (limit - left) / reset
        # the tiers refill at 100, 300, 600, ... a second: a reading well off its bucket's size is a late count
        if 0.3 * limit / 3 <= refill <= 1.5 * limit:
            B["limit"], B["refill"] = limit, refill
    if cost:
        B["cost"][method] = cost
    if B is PACED["rfq"]:
        RATE["limit"], RATE["refill"] = B["limit"], B["refill"]
        if cost and _is_rfq(method, path):
            RATE["rfq_cost"] = cost
    return cost, left, B["refill"]


SEEN = {}             # what the NBA props boards read, for the reason an empty pass gives
class Refused(Exception):
    """Kalshi answered a signed call with 401 or 403."""


def refused_fix(why):
    """What to change for a refusal whose reason Kalshi names, or ""."""
    if "NOT_FOUND" in why:
        return (". Kalshi has no key with this id: the key was deleted, or KALSHI_KEY_ID is not the id of the key in "
                "KALSHI_PRIVATE_KEY. Make a key on Kalshi (Account, API Keys) and set both in Railway, Variables.")
    if "SIGNATURE" in why:
        return ". KALSHI_PRIVATE_KEY is not the private key of the key id in KALSHI_KEY_ID (Railway, Variables)."
    return ""


_KEY = None


def _signer():
    """(key id, sign(bytes) -> bytes) from the environment, or SystemExit saying what is missing."""
    global _KEY
    if _KEY:
        return _KEY
    kid, pem = os.environ.get("KALSHI_KEY_ID", "").strip(), os.environ.get("KALSHI_PRIVATE_KEY", "").strip()
    if not kid or not pem:
        raise SystemExit("Kalshi key not set on the server: KALSHI_KEY_ID and KALSHI_PRIVATE_KEY (Railway, Variables).")
    pem = pem.strip('"').replace("\\n", "\n")
    if "BEGIN" not in pem:   # the key's body alone, without its first and last lines
        pem = "-----BEGIN PRIVATE KEY-----\n" + "\n".join(pem.split()) + "\n-----END PRIVATE KEY-----"
    else:                    # a key pasted on one line: the breaks became spaces
        m = re.match(r"\s*(-----BEGIN [A-Z ]+-----)(.*?)(-----END [A-Z ]+-----)\s*$", pem, re.S)
        if m:
            pem = m.group(1) + "\n" + "\n".join(m.group(2).split()) + "\n" + m.group(3)
    try:
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import ed25519, padding
    except ImportError:
        raise SystemExit("The server is missing the Python package 'cryptography' (requirements.txt): redeploy.")
    try:
        key = serialization.load_pem_private_key(pem.encode(), password=None)
    except Exception as e:  # noqa: BLE001  whatever the parser says, the cause is the pasted text
        raise SystemExit(f"KALSHI_PRIVATE_KEY could not be read as a private key ({type(e).__name__}). "
                         "Paste the whole downloaded key, from -----BEGIN to -----END.")
    if isinstance(key, ed25519.Ed25519PrivateKey):
        sign = key.sign
    else:   # RSA: RSA-PSS, SHA-256, salt as long as the digest
        sign = lambda b: key.sign(b, padding.PSS(mgf=padding.MGF1(hashes.SHA256()), salt_length=padding.PSS.DIGEST_LENGTH),  # noqa: E731
                                  hashes.SHA256())
    _KEY = (kid, sign)
    return _KEY


def _kq(m):
    """A Kalshi market read, into the quote log (quotelog): its Yes bid and ask, the contracts at each, volume
    and open interest. The player is the market's Yes title before its colon; the stat its series."""
    try:
        bid, ask = float(m["yes_bid_dollars"]), float(m["yes_ask_dollars"])
    except (KeyError, TypeError, ValueError):
        return
    f = lambda k: m.get(k + "_fp", m.get(k))   # noqa: E731
    quotelog.note("kalshi", (m.get("yes_sub_title") or "").rsplit(":", 1)[0].strip(), str(m.get("ticker", "")).split("-")[0],
                  m.get("floor_strike"), bid, ask, f("yes_bid_size"), f("yes_ask_size"), f("volume"), f("open_interest"), m.get("ticker"))


def call(method, path, body=None, query=None, signed=True, retry=True):
    """_call, every market a GET of Kalshi's markets reads kept in the quote log (quotelog)."""
    st, d = _call(method, path, body, query, signed, retry)
    if quotelog.ON and method == "GET" and st == 200 and path.startswith("/markets") and isinstance(d, dict):
        for m in d.get("markets") or ([d["market"]] if isinstance(d.get("market"), dict) else []):
            _kq(m)
    return st, d


def _call(method, path, body=None, query=None, signed=True, retry=True):
    """(status, parsed JSON or {}) for one Kalshi call. 429 and dropped
    connections are retried; 401 / 403 on a signed call raise Refused.
    retry=False (the acceptance of a quote, place): a dropped or timed-out
    connection is not sent again, since Kalshi may have taken the first one;
    it comes back at once as (0, {"message": "unreachable"}). A 429 is Kalshi
    saying it did not take the call, and is still asked again."""
    full = API + path
    url = HOST + full + ("?" + urllib.parse.urlencode(query) if query else "")
    data = json.dumps(body).encode() if body is not None else None
    attempt = full_ = 0
    while attempt < 6:
        hold.wait()   # a pass makes way for a Fetch PM (hold.py)
        _turn(method, path)
        headers = {"Accept": "application/json", "User-Agent": "nba-sgp-fv"}
        if data is not None:
            headers["Content-Type"] = "application/json"
        if signed:
            kid, sign = _signer()
            ts = str(int(time.time() * 1000))
            # the signed text: timestamp + method + path, without the query string
            headers.update({"KALSHI-ACCESS-KEY": kid, "KALSHI-ACCESS-TIMESTAMP": ts,
                            "KALSHI-ACCESS-SIGNATURE": base64.b64encode(sign((ts + method + full).encode())).decode()})
        try:
            with keepalive.urlopen(urllib.request.Request(url, data=data, headers=headers, method=method), timeout=30) as r:
                raw = r.read()
                _budget(method, path, r.headers)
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
            err = err.get("error", err) if isinstance(err, dict) else {"message": str(err)[:200]}
            if not isinstance(err, dict):   # {"error": "some text"}: the text is the message
                err = {"message": str(err)[:200]}
            if e.code == 429 and err.get("code") != "open_rfq_limit_exceeded":
                cost, left, refill = _budget(method, path, e.headers)
                if cost and left is not None and left >= cost:
                    # The bucket had the tokens: this 429 is another limit of Kalshi's, and asking again does not lift
                    # it. The 4:43 pass, 12-1: 1,220 of them on making combos, ten a slip on 122 slips, 1,848 seconds.
                    RATE["hits"] += 1
                    HITS[method + " " + path.split("/")[1]] = HITS.get(method + " " + path.split("/")[1], 0) + 1
                    err.setdefault("code", "too_many_requests")
                    err["message"] = (err.get("message") or "") + " (not the token bucket: " + ", ".join(f"{k[12:]} {v}" for k, v in e.headers.items() if k.lower().startswith("x-ratelimit-")) + ")"
                    return 429, err
                B_ = PACED.get(_kind(method, path)) or {}
                if cost and B_.get("limit") and cost > B_["limit"]:
                    return 429, {"code": "too_many_requests", "message": f"this call costs {cost:g} tokens and the key's bucket holds {B_['limit']:g}"}
                if cost and left is not None and refill and cost > left and full_ < 15:
                    # the bucket is short by this much: wait for exactly that, and hold the other writes back too.
                    # Not counted against the six tries: with a scan and a bet on the one bucket it can take a few.
                    RATE["hits"] += 1
                    HITS[method + " " + path.split("/")[1]] = HITS.get(method + " " + path.split("/")[1], 0) + 1
                    full_ += 1
                    wait = min(3.0, max(0.05, (cost - left) / refill))
                    with GATE_LOCK:
                        B_["gate"] = max(B_["gate"], time.time() + wait)
                    WAITED[0] += wait
                    time.sleep(wait)
                    continue
                if attempt < 5:
                    RATE["hits"] += 1
                    HITS[method + " " + path.split("/")[1]] = HITS.get(method + " " + path.split("/")[1], 0) + 1
                    try:   # Retry-After in seconds, 20 at most; a date, or none: the usual wait
                        wait = min(20.0, max(0.0, float(e.headers.get("Retry-After") or "")))
                    except (TypeError, ValueError):
                        wait = 0.5 + 0.5 * attempt if _is_write(method, path) else 2 + 2 * attempt
                    WAITED[0] += wait
                    time.sleep(wait)
                    attempt += 1
                    continue
            if signed and e.code in (401, 403):
                # "details" is Kalshi's own reason (NOT_FOUND: it has no key with this id)
                why = f"{e.code} {err.get('code') or ''} {err.get('message') or ''}".strip()
                raise Refused(why + (f" ({err['details']})" if err.get("details") else ""))
            return e.code, err
        except OSError:
            if attempt == 5 or not retry:
                return 0, {"message": "unreachable"}
            time.sleep(2 + 2 * attempt)
            attempt += 1
    return 429, {"code": "too_many_requests"}


def kalshi_props(before=None, series=SERIES):
    """{normalised player name: {"name", "team", "starts" (ms), "game", "stats":
    {stat: [{"line", "ticker", "event", "bid", "ask"}]}}} from Kalshi's open NBA
    player-prop markets on games that have not started. No key needed.
    One game a player, the soonest to start: with two of his games listed (tonight's
    and tomorrow's), a leg from one is never put beside a leg from the other."""
    games, now = {}, time.time() * 1000   # (normalised name, the game's part of the ticker) -> his markets in that game
    for series, stat in series.items():
        sport = "nfl" if series.startswith("KXNFL") else "nhl" if series.startswith("KXNHL") else "nba"
        cursor = None
        for _ in range(20):
            q = {"series_ticker": series, "status": "open", "limit": 1000}
            if cursor:
                q["cursor"] = cursor
            st, d = call("GET", "/markets", query=q, signed=False)
            if st != 200:   # an unread series used to pass as "no props": the board came back empty with no reason
                raise SystemExit(f"Kalshi's {series} markets could not be read: {st} {d.get('code') or d.get('message') or ''}".strip())
            for m in d.get("markets") or []:
                try:
                    starts = calendar.timegm(time.strptime(m["occurrence_datetime"][:19], "%Y-%m-%dT%H:%M:%S"))
                    line, parts = float(m["floor_strike"]), m["ticker"].split("-")
                    name = (m.get("yes_sub_title") or "").rsplit(":", 1)[0].strip()
                    bid, ask = float(m["yes_bid_dollars"]), float(m["yes_ask_dollars"])
                except (KeyError, TypeError, ValueError):
                    continue
                try:   # contracts on the thinner side of the best bid and ask (scan.two_books)
                    size = min(float(m["yes_bid_size_fp"]), float(m["yes_ask_size_fp"]))
                except (KeyError, TypeError, ValueError):
                    size = None
                starts = (starts - TIP_S) * 1000
                if not name or len(parts) < 3 or starts <= now or (before and starts >= before):
                    continue
                who = games.setdefault((novig.norm(name), parts[1]), {"name": name, "team": parts[2][:3], "starts": starts,
                                                                      "game": parts[1], "stats": {}})
                who["stats"].setdefault(stat, []).append({"line": line, "ticker": m["ticker"], "event": m["event_ticker"],
                                                          "bid": bid, "ask": ask, "size": size,
                                                          "who": (name, stat, line),   # for the sportsbooks' price on it (scan.two_books)
                                                          "book": "kalshi", "sport": sport})   # whose book, for two_books
            cursor = d.get("cursor")
            if not cursor or not d.get("markets"):
                break
    out = {}
    for (key, _), who in games.items():
        if key not in out or who["starts"] < out[key]["starts"]:
            out[key] = who
    return out


def pick_leg(stat, kal, nv_rows, a, p=None, skip=()):
    """The leg for this stat. Each Kalshi milestone is priced off the tighter
    of two books on that same line: Novig's (inside --max-spread) or Kalshi's
    own Yes bid / ask (inside --kalshi-spread); where the two are within a
    cent of each other in width, off the average of their two fair values. The milestone taken is the one
    just under or just over Novig's main line (the nearer, if both have a
    book), or nearest even money where Novig lists nothing. None when no milestone has a book to price it from.
    skip: lines not to take, for the player's second leg on the stat (the
    milestone on the other side of his main line)."""
    nv = {r["line"]: r for r in nv_rows}   # wide ones too: two_books holds a thin Kalshi book inside them
    priced, notes = [], {}
    for k in kal:
        # The exchange whose book k is: the milestone's own "book" (kalshi_props, poly_props, ProphetX's NFL and NHL
        # props), else this pass's (BOOK_OF_EV: "polymarket" on scan_polymarket.py's pass). two_books takes the other
        # exchanges' books on the line off their live feeds, by its sport, and never prices off ProphetX's.
        b = scan.two_books(nv.get(k["line"]), k["bid"], k["ask"], a.max_spread, a.kalshi_spread, k.get("size"), who=k.get("who"),
                           kname=k.get("book") or BOOK_OF_EV, sport=k.get("sport"))   # the Novig boards' rule too
        if b:
            fo, fu, width, src = b
            if a.lo <= fo <= a.hi:
                priced.append((k, fo, width, src))
                notes[k["line"]] = (scan.LAST["note"], fu)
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
        priced = [x for x in priced if x[0]["line"] in near]
        if not priced:
            return shift_leg(stat, kal, nv_rows, a, p, scan.main_line(quoted), near) if p else None
    if not priced or (skip and main is None):
        return None
    k, fo, width, src = min(priced, key=lambda x: (abs(x[0]["line"] - main) if main is not None else 0, abs(x[1] - 0.5)))
    note, fu = notes.get(k["line"]) or (None, None)
    return leg_of(stat, k, fo, fu, width, src, note, nv_rows)


def leg_of(stat, k, fo, fu, width, src, note, nv_rows):
    """The leg on milestone k at fair value fo (its Under's, fu), priced off `src`'s book: pick_leg's and
    line_leg's."""
    L = {"stat": stat, "side": "over", "line": k["line"], "p": fo, "fair": sgp.american(fo), "width": width,
         "id": k["ticker"], "event": k["event"], "src": src}
    if note:
        L["sharp"] = note   # the sportsbooks' two-way price on the line, blended in (sharp.blend)
    if fu is not None and 0 < fu < 1:
        # The Under (a No leg) is its own worst-case fair value off the same books, as the Novig boards' Under is
        # (Max, 12-5: "We should be pretty tight on how we are calcing FV of individual legs"). It was 1 - the
        # Over, which gave every Under the Over's vig: 0.7 points on a -160 / +127 line. no_p reads this.
        L["no"] = min(fu, 1 - fo)
    same = next((r for r in nv_rows if r["line"] == k["line"] and r["ids"].get("over")), None)
    if same:   # Novig's Over on this same line, for its price on the same slip (novig_price)
        L["nv"] = same["ids"]["over"]
        if same["ids"].get("under"):
            L["nv_u"] = same["ids"]["under"]   # and its Under, for an Under + Under slip's (nba_unders)
    return L


def line_leg(stat, kal, nv_rows, a, p, line):
    """His leg on exactly this line (10+ for the build-your-own double-double and the triple-double): off the books
    on the line, as pick_leg prices a milestone, else off the next tight Novig line up (shift_leg). None where the
    book lists no such line or nothing prices it."""
    k = next((k for k in kal if k["line"] == line), None)
    if not k:
        return None
    nv = {r["line"]: r for r in nv_rows}
    b = scan.two_books(nv.get(line), k["bid"], k["ask"], a.max_spread, a.kalshi_spread, k.get("size"), who=k.get("who"),
                       kname=k.get("book") or BOOK_OF_EV, sport=k.get("sport"))
    if b and a.lo <= b[0] <= a.hi:
        return leg_of(stat, k, b[0], b[1], b[2], b[3], scan.LAST["note"], nv_rows)
    return shift_leg(stat, kal, nv_rows, a, p, {"line": line}, {line}) if p else None


def no_p(L):
    """The chance of a leg's other side (a No on its market): 1 - the Over, or the lower chance pick_leg
    kept for it where the sportsbooks and the exchanges were far apart on the line (L["no"])."""
    return L["no"] if L.get("no") is not None else 1 - L["p"]


def shift_leg(stat, kal, nv_rows, a, p, main, near):
    """NBA: neither milestone beside the main line has a tight book of its own
    (Max, 11-18: use Novig for help on the main line). The nearer milestone
    takes the fair value of Novig's nearest tight line above it, as it is
    (Max, 11-29: always go up and don't adjust or scale, a shift is hard to get
    right): 6+ points is no likelier than 5+, so the leg is never priced
    longer than that book says. Until 11-29 the main line was shifted to the
    milestone with the Ladder's model (price.leg_prob), up or down. A
    milestone with no tight Novig line above it has no leg. The value is then
    held inside both exchanges' own bid and ask on the milestone itself,
    however wide those are (Kalshi's only with size on them, or where Novig
    has none). The leg carries `from`, the line it was read off, and its slip
    is marked (*)."""
    nv = {r["line"]: r for r in nv_rows}
    for k in sorted((k for k in kal if k["line"] in near), key=lambda k: abs(k["line"] - main["line"])):
        above = [r for r in nv_rows if r["line"] > k["line"] and scan.usable(r, a.max_spread)]
        if not above:
            continue
        src = min(above, key=lambda r: r["line"])
        po = src["fo"]
        # Kalshi's own bid and ask bound the leg with real size on them, or
        # where Novig has neither on the line (11-22: one contract bid at 30
        # raised Stirtz's 4+ assists from the model's 0.254).
        ok = lambda x: x is not None and 0 < x < 1   # noqa: E731
        books = [(nv[k["line"]].get("bid"), nv[k["line"]].get("ask"))] if k["line"] in nv else []
        if (k.get("size") or 0) >= scan.KALSHI["size"] or not any(ok(x) for b in books for x in b):
            books.append((k["bid"], k["ask"]))
        asks = [x for _, x in books if x is not None and 0 < x < 1]
        bids = [x for x, _ in books if x is not None and 0 < x < 1]
        # The lowest ask is a ceiling and the highest bid a floor; outside both, the book's own fair value (scan.inside).
        po = scan.inside(po, max(bids) if bids else None, min(asks) if asks else None)
        # the sportsbooks on the milestone, as two_books blends them (Max, 12-3, Tyson's 10+ points and 3+ assists with
        # no books beside them: a leg read off another line never asked them). Their price on this line is blended in;
        # their nearest lines are only shown.
        note = None
        if k.get("who"):
            import sharp
            pb, _, note = sharp.blend(po, None, *k["who"])
            if note and not note.get("near"):
                po = pb
        if not a.lo <= po <= a.hi:
            continue
        L = {"stat": stat, "side": "over", "line": k["line"], "p": po, "fair": sgp.american(po), "width": src["spread"],
             "id": k["ticker"], "event": k["event"], "src": f"Novig {src['line']:g}", "from": src["line"]}
        if note:
            L["sharp"] = note
        if k["line"] in nv and nv[k["line"]]["ids"].get("over"):
            L["nv"] = nv[k["line"]]["ids"]["over"]
        return L
    return None


WORD = {"dd": "double-double", "pts": "points", "reb": "rebounds", "ast": "assists", "tpm": "threes", "rec": "receptions", "yds": "receiving yards",
        "td": "touchdowns", "att": "pass attempts", "cmp": "completions", "pyds": "passing yards", "ptd": "passing TDs", "int": "interceptions",
        "car": "carries", "ryds": "rushing yards", "rry": "rush + rec yards", "pra": "pts + reb + ast",
        "stl": "steals", "blk": "blocks", "stk": "steals + blocks"}


NFL_TEAM = {"JAC": "JAX", "WAS": "WSH"}   # Kalshi's team code -> Novig's and the data's
NFL_LINE_SERIES = {"KXNFLSPREAD": "cover", "KXNFLTOTAL": "over", "KXNFLTEAMTOTAL": "tt", "KXNFLGAME": "win",
                   "KXNFL1HSPREAD": "h1cover", "KXNFL1HTOTAL": "h1over", "KXNFL1H": "h1win"}
# NBA game lines in the same shape (game_lines.py: the NBA Team board's legs priced off every exchange), by the one
# key every book's wording is matched on (line_key.json). Kalshi's NBA codes are Novig's. Its first-half winner has a
# tie outcome, so it is not read: not the same bet as Novig's.
NBA_GAME_SERIES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "line_key.json")))["books"]["kalshi"]
# Novig's market for each kind of line. Its first-half moneyline is left out: Kalshi's "wins the
# 1st half" loses on a tie at the half, so that leg is priced off Kalshi's own book alone.
NFL_LINE_NOVIG = {"SPREAD": "cover", "TOTAL": "over", "TEAM_TOTAL": "tt", "MONEY": "win", "SPREAD_1H": "h1cover", "TOTAL_1H": "h1over"}


def nfl_legs(a):
    """([(player, his Kalshi props, {stat: (Yes leg, No leg)})], the data) for every player with open
    Kalshi NFL props: per stat the milestone pick_leg takes (beside Novig's main line), as "N+"
    (Yes) and as his Under (No on that same market). A touchdown leg is the anytime one only."""
    d = json.load(open(scan.NFL_DATA))
    key = {novig.norm(p["name"]): p for p in d["players"]}
    board = kalshi_props(a.before, NFL_SERIES)
    markets = novig.fetch("NFL", scan.NFL_STATS)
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


def nfl_on_team(p, info):
    """Is he still on the team the data has him on? Kalshi's ticker for his prop starts with his team's code."""
    code = {v: k for k, v in NFL_TEAM.items()}.get(p.get("team_abbr"), p.get("team_abbr") or "?")
    return info["team"].startswith(code[:3])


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


def nfl_vol(d):
    """vol(player, "tgt_mean" | "car_mean"): this season's once he has three games in it, as the Novig NFL board had it."""
    cur = str(max(d["seasons"]))

    def vol(p, k):
        if k == "car_mean" and p.get("car_game") is not None:
            return p["car_game"]   # his attempts or yards line on Novig for this game (scan.with_carries)
        s = (p.get("by_season") or {}).get(cur) or {}
        return (s if s.get("games", 0) >= 3 else p).get(k)
    return vol


def nfl_candidates(a):
    """NFL (--league nfl), the Novig NFL board's two-leg slips on one team's players, as Kalshi combos:
      own     one player's pairs (scan.NFL_PAIRS) with r at least --min-r, Yes + Yes, and his
              Under + Under (No + No on the same two markets) at the same r
      stack   a QB's passing leg with one of his own receivers' (scan.STACK_PAIRS: passing yards +
              receiving yards, passing TDs + his TD, completions + receptions, passing yards + his
              TD), by the receiver's targets a game; Yes + Yes and No + No. And the QB's attempts
              or passing yards against his back's carries or rushing yards (scan.STACK_AGAINST):
              Yes + No both ways. Each receiver's --per highest of each.
    Props with a game line are their own board (--league nflline)."""
    people, d = nfl_legs(a)
    S, vol = json.load(open(scan.STACK_DATA)), nfl_vol(d)
    out, teams = [], {}
    for p, info, legs in people:
        if nfl_on_team(p, info):   # a stack needs his quarterback: not asked for a player who has moved
            teams.setdefault((info["game"], p.get("team_abbr")), []).append((p, info, legs))
        for x, y in scan.NFL_PAIRS:
            if x not in legs or y not in legs:
                continue
            r = scan.nfl_r(p, x, y)
            # A QB's interceptions go with his other props at 0.12 to 0.27 (attempts +0.25, passing TDs -0.19): asked
            # at the Novig board's 0.15, not this board's 0.25, which would leave almost none (Max, 12-7: "lets build
            # some builds w/ those").
            if r is None or abs(r) < (min(a.min_r, INT_MIN_R) if "int" in (x, y) else a.min_r):
                continue
            if r < 0:   # goes against itself (passing TDs and interceptions): Yes + No both ways, at |r|
                if a.unders:
                    out += [nfl_row(a, p, info, legs[x][i], legs[y][1 - i], -r) for i in (0, 1)]
                continue
            out.append(nfl_row(a, p, info, legs[x][0], legs[y][0], r))
            # Under 1 reception is under any yards: one leg, not two
            if a.unders and not any(legs[s][0]["line"] < 1 for s in (x, y) if s not in ("td", "ptd", "int")):
                out.append(nfl_row(a, p, info, legs[x][1], legs[y][1], r))
    for ps in teams.values():
        qbs = [x for x in ps if x[0]["group"] == "QB"]
        if not qbs:
            continue
        qb, _, ql = max(qbs, key=lambda x: x[0].get("att_mean") or 0)
        who = qb["name"].split()[-1] + " "
        named = lambda L: dict(L, text=who + L["text"])   # noqa: E731
        for p, info, legs in ps:
            if p["group"] == "QB":
                continue
            overs, unders = [], []
            for qs, ts in scan.STACK_PAIRS:
                if qs not in ql or ts not in legs:
                    continue
                r = scan.stack_r(S["stack"], p, vol, qs, ts, scan.ptd_at(qs, ql[qs][0]["line"]))
                if r is not None and r >= a.min_r:
                    overs.append(nfl_row(a, p, info, named(ql[qs][0]), legs[ts][0], r, "stack"))
                    unders.append(nfl_row(a, p, info, named(ql[qs][1]), legs[ts][1], r, "stack"))
            for qs, ts in scan.STACK_AGAINST:   # one goes with the other's Under
                if qs not in ql or ts not in legs:
                    continue
                r = scan.role_r(S["stack"], vol(p, "car_mean"), qb=qs, stat=ts, pos=p["group"], by="car")
                if r is not None and -r >= a.min_r:
                    unders += [nfl_row(a, p, info, named(ql[qs][i]), legs[ts][1 - i], -r, "stack") for i in (0, 1)]
            for mine in (overs, unders) if a.unders else (overs,):
                out += sorted(mine, key=lambda c: -c["r"])[:a.per]
    # a QB's passing with the other team's QB's (scan.STACK_VERSUS; Max, 12-7: "qb TDs vs other team pass tempts"):
    # Yes + Yes and No + No, from scan.VERSUS_MIN_R (0.16 for 2+ passing TDs with the other QB's attempts)
    starters = {k: max((x for x in ps if x[0]["group"] == "QB"), key=lambda x: x[0].get("att_mean") or 0)
                for k, ps in teams.items() if any(x[0]["group"] == "QB" for x in ps)}
    for (gm, team), (qb, info, ql) in starters.items():
        other = next((v for (g2, t2), v in starters.items() if g2 == gm and t2 != team), None)
        if not other:
            continue
        oq, _, ol = other
        who, owho = qb["name"].split()[-1] + " ", oq["name"].split()[-1] + " "
        for qs, os_ in scan.STACK_VERSUS:
            if qs not in ql or os_ not in ol:
                continue
            r = scan.versus_r(S, qs, os_, scan.ptd_at(qs, ql[qs][0]["line"]))
            if r is None or r < min(a.min_r, scan.VERSUS_MIN_R):
                continue
            out.append(nfl_row(a, qb, info, dict(ql[qs][0], text=who + ql[qs][0]["text"]), dict(ol[os_][0], text=owho + ol[os_][0]["text"]), r, "stack", order_r=0.5))
            if a.unders:
                out.append(nfl_row(a, qb, info, dict(ql[qs][1], text=who + ql[qs][1]["text"]), dict(ol[os_][1], text=owho + ol[os_][1]["text"]), r, "stack", order_r=0.5))
    if getattr(a, "mates", True) and "mates" not in nba_builds.CANT.get(BOOK_OF_EV, {}):
        out += nfl_mates(a, teams, vol)
    out.sort(key=nfl_order)
    return (out[:a.max] if a.max else out), d


def nfl_mates(a, teams, vol):
    """NFL teammates who are not a QB and his receiver (the Novig NFL board's scan.nfl_mate_candidates until 12-8,
    every book's since: Max, 12-8, "Make everything consistent"): a team's top three receivers by yards line, each
    pair's receiving yards, receptions and touchdowns; its lead back's rushing yards and touchdown with each of the
    top two receivers'; its top two backs' rushing yards and touchdowns. Yes + Yes, at the role pair's r less one
    standard error (scan.nfl_mate_r: ten seasons say these legs are close to unrelated; Novig priced some at -0.2 to
    -0.3, 11-28). One Over with the other's Under was never above fair (0 of 112) and is not asked. Each leg is the
    milestone beside his main line (nfl_legs). teams: nfl_candidates' {(game, team): [(player, info, legs)]}."""
    M = json.load(open(scan.NFL_MATES))
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    out = []
    for (_, team), ps in teams.items():
        role = {id(x): scan.nfl_mate_role(x[0], vol, M["roles"]["edges"]) for x in ps}
        ps = [x for x in ps if role[id(x)]]
        recv = sorted((x for x in ps if role[id(x)][0] == "R" and "yds" in x[2]), key=lambda x: -x[2]["yds"][0]["line"])[:3]
        backs = sorted((x for x in ps if role[id(x)][0] == "B" and "ryds" in x[2]), key=lambda x: -x[2]["ryds"][0]["line"])[:2]
        pairs = list(itertools.combinations(recv, 2)) + [(backs[0], x) for x in recv[:2] if backs] + ([tuple(backs)] if len(backs) == 2 else [])
        for xa, xb in pairs:
            (pa, info, ma), (pb, _, mb) = xa, xb
            ra, rb = role[id(xa)], role[id(xb)]
            for sa, sb in scan.NFL_MATE_STATS[ra[0] + rb[0]]:
                r, fit = scan.nfl_mate_r(M, ra, rb, sa, sb)
                if r is None or sa not in ma or sb not in mb:
                    continue
                la, lb = dict(ma[sa][0]), dict(mb[sb][0])
                la["text"], lb["text"] = f"{last(pa)} {la['text']}", f"{last(pb)} {lb['text']}"
                out.append(nfl_row(a, {"name": f"{pa['name']} + {pb['name']}", "id": f"{pa.get('athlete_id')}+{pb.get('athlete_id')}",
                                       "team_abbr": team}, info, la, lb, r, "mate", tier=7, fit_r=fit))
    return out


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
                row = {"line": float(m.get("floor_strike") or 0), "ticker": m["ticker"], "event": m["event_ticker"],
                       "bid": float(m["yes_bid_dollars"]), "ask": float(m["yes_ask_dollars"])}
            except (KeyError, TypeError, ValueError):
                continue
            if starts <= now or (a.before and starts >= a.before) or tail == "TIE":
                continue
            if kind not in ("over", "h1over"):
                code = re.sub(r"\d+$", "", tail)
                row["team"] = codes.get(code, code)
            games.setdefault(m["event_ticker"].split("-", 1)[1], {"starts": starts}).setdefault(kind, []).append(row)
    return games


PROP_TEAM = lambda t: t   # noqa: E731  a prop's team in the game lines' code (scan_polymarket.py: Polymarket's two differ)
kalshi_game_rows = nfl_game_rows   # Kalshi's own, under a name the other books' scans don't swap (game_lines.py)


def nba_game_rows(a):
    """This book's NBA game lines in nfl_game_rows' shape: Kalshi's. scan_polymarket.py and scan_prophetx.py put
    their own reader here for their NBA game-line boards (nbagame_candidates)."""
    return kalshi_game_rows(a, NBA_GAME_SERIES, {})


def nfl_games(a):
    """Kalshi's NFL game lines on games that have not started (nfl_game_rows), each row priced like
    a prop leg (the tighter of Novig's book on the same line and Kalshi's own): {Kalshi's game code:
    {"starts", "teams", "fav" and "spread" where a spread is priced, kind: [row]}}."""
    games = nfl_game_rows(a)
    # Novig's books on the same lines: {the two team codes: {(kind, team or None, line): (p Yes, width, Yes id, No id)}}
    nv, by_event = {}, {}
    # Novig's own first-half winner on Novig's pass: there it is the book's own market, not a different bet (12-8)
    kinds = dict(NFL_LINE_NOVIG, **({"MONEY_1H": "h1win"} if BOOK_OF_EV == "novig" else {}))
    for m in novig.catalog({"league": "NFL", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(kinds)}):
        by_event.setdefault(m["eventId"], []).append(m)
    for ms in by_event.values():
        sub = {o.get("subjectId"): o["name"] for m in ms if m["marketType"] == "MONEY" for o in m["outcomes"]}
        if len(sub) != 2:
            continue
        book = nv.setdefault(frozenset(sub.values()), {"starts": ms[0]["startsTs"]})
        ids = book.setdefault("ids", {})
        for m in ms:
            kind, t = kinds[m["marketType"]], scan.two_way(m)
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
                elif kind.endswith("win"):
                    for x in o:
                        ids[(kind, x.get("name"), 0.0)] = (x["outcomeId"], None)
                elif strike is not None:
                    tm = sub.get(o[0].get("subjectId")) if kind == "tt" else None
                    if kind != "tt" or tm:
                        ids[(kind, tm, strike)] = (o[0]["outcomeId"], o[1]["outcomeId"])
            if not t or t["spread"] > a.max_spread + 1e-9:
                continue
            if kind.endswith("cover"):
                for i, n in enumerate(t["names"]):   # "DAL -3.5" is Kalshi's "Dallas wins by over 3.5"
                    x = re.match(r"(\S+) -(\d+(?:\.\d+)?)$", n)
                    if x:
                        book[(kind, x.group(1), float(x.group(2)))] = (t["p"][i], t["spread"], t["ids"][i], t["ids"][1 - i], t["p"][1 - i])
            elif kind.endswith("win"):
                for i, n in enumerate(t["names"]):
                    book[(kind, n, 0.0)] = (t["p"][i], t["spread"], t["ids"][i], None, t["p"][1 - i])
            elif kind == "tt":
                tm = sub.get(m["outcomes"][0].get("subjectId"))
                if tm:
                    book[(kind, tm, t["strike"])] = (t["p"][0], t["spread"], t["ids"][0], t["ids"][1], t["p"][1])
            else:
                book[(kind, None, t["strike"])] = (t["p"][0], t["spread"], t["ids"][0], t["ids"][1], t["p"][1])
    for g in games.values():
        g["teams"] = {r["team"] for k in ("win", "cover", "tt") for r in g.get(k, [])}
        book = nv.get(frozenset(g["teams"]), {})
        g["starts"] = book.get("starts", g["starts"])
        for kind in NFL_LINE_SERIES.values():
            for r in g.get(kind, []):
                # each book's Yes and No, each its own worst-case devig: the No leg (an underdog covering, an Under)
                # is the No's own fair value, as on the Novig board, not 1 - the Yes (12-5: "I want everything to
                # be the same"; the No read a cent or two richer here than there)
                books, n = [], book.get((kind, r.get("team"), r["line"]))
                if n:
                    books.append((n[1], n[0], n[4], "novig"))
                if 0 < r["bid"] < r["ask"] < 1 and r["ask"] - r["bid"] <= a.kalshi_spread + 1e-9:
                    books.append((r["ask"] - r["bid"],) + tuple(sgp.devig_worst(r["ask"], 1 - r["bid"])) + ("kalshi",))
                if not books:
                    r["nv"] = book.get("ids", {}).get((kind, r.get("team"), r["line"]))
                    continue
                width, pr, q, src = min(books)
                if len(books) == 2 and abs(books[0][0] - books[1][0]) <= 0.01 + 1e-9:
                    width, pr, q, src = max(books)[0], (books[0][1] + books[1][1]) / 2, (books[0][2] + books[1][2]) / 2, "both"
                r.update(p=pr, q=min(q, 1 - pr), width=width, src=src,
                         nv=(n and (n[2], n[3])) or book.get("ids", {}).get((kind, r.get("team"), r["line"])))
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
                 "width": r["width"], "id": r["ticker"], "event": r["event"], "src": r["src"], "text": text}
            if r.get("nv") and r["nv"][0 if y else 1]:
                L["nv"] = r["nv"][0 if y else 1]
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
    markets; the other team winning is Yes on its own market. A line leg is priced like a prop
    leg (the tighter of Novig's book on the same line and Kalshi's own) and is the one nearest
    even money, inside --lo to --hi."""
    people, d = nfl_legs(a)
    S, vol = json.load(open(scan.STACK_DATA)), nfl_vol(d)
    games = nfl_games(a)
    line_leg = lambda g, kind, team, yes: nfl_line_leg(a, g, kind, team, yes)   # noqa: E731

    out = []
    for p, info, legs in people:
        g, me = games.get(info["game"]), p.get("team_abbr")
        if not g or len(g["teams"]) != 2 or me not in g["teams"] or not nfl_on_team(p, info):
            continue   # no lines on his game, or he has changed teams since the data was built
        them = next(t for t in g["teams"] if t != me)
        info["starts"] = g["starts"]
        side = None if "fav" not in g else "even" if g["spread"] < 3.5 else "fav" if g["fav"] == me else "dog"
        overs, unders = [], []
        for s, (la, lu) in legs.items():
            for line in scan.LINE_TYPES:
                r = scan.line_r(S, vol, p, s, line, side, scan.ptd_at(s, la["line"]))
                if r is None or abs(r) < a.line_r:
                    continue
                sided = line.endswith("cover") or line.endswith("win")
                for lp, way, mine in ((la, r, overs), (lu, -r, unders)):   # his Over with the side that goes with it, his Under with the other
                    lb = line_leg(g, line, (me if way > 0 else them) if sided else me, way > 0)
                    if lb:
                        mine.append(nfl_row(a, p, info, lp, lb, abs(r), line, line=line, role=True))
        for mine in (overs, unders) if a.unders else (overs,):
            mine.sort(key=lambda c: -c["r"])
            keep = {c["key"] for c in [c for c in mine if c["kind"] in ("over", "cover", "tt")][:a.per]}
            for line in scan.LINE_TYPES:
                keep |= {c["key"] for c in [c for c in mine if c["kind"] == line][:1]}
            out += [c for c in mine if c["key"] in keep]
    out.sort(key=nfl_order)
    return (out[:a.max] if a.max else out), d


# NFL quarters and halves (--league nflq1; Max, 12-7: "can you model this build", "add this build to scans", "first find
# the correlation from historic NFL data", then "can we also model things like this? ... build these into the scanner",
# with Kalshi's combo page: "here are all the potential props. forget 1st TD (JSN for example)"). Every pair of a game's
# own first-quarter and first-half markets, and the team to score the first touchdown, that nflverse puts at r 0.30 or
# more (scripts/nfl_q1_td_correlations.py, `pairs`). No player's first-touchdown market.
# Kinds: three-way (each team, and TIE or NONE), keyed by team; spreads ("team wins by over line"), keyed (team, line);
# a team's first-half points, keyed (team, line); the game's totals, keyed by line.
NFL_Q1_SERIES = {"KXNFL1Q": "q1win", "KXNFL1H": "h1win", "KXNFLFIRSTTDTEAM": "ftd", "KXNFL1QSPREAD": "q1cov", "KXNFL1HSPREAD": "h1cov",
                 "KXNFL1QTOTAL": "q1tot", "KXNFL1HTOTAL": "h1tot", "KXNFL1HTEAMTOTAL": "h1tt"}
# Every kind the board reads (Polymarket lists them all; Kalshi the first quarter's and half's and the first TD team):
# each period's winner, spread and total (q1-q4, h1, h2), the team to score first, and a team's own lines (POINTS:
# its first-half, second-half and game points, its touchdowns, offensive yards and field goals). The second half and
# a team's game lines count overtime, as Polymarket settles them.
NFL_Q1_PERIODS = {"q1": "1Q", "q2": "2Q", "q3": "3Q", "q4": "4Q", "h1": "1H", "h2": "2H"}
NFL_Q1_THREE = tuple(f"{p}win" for p in NFL_Q1_PERIODS) + ("ftd",)   # a team, or TIE / NONE
NFL_Q1_COVER = tuple(f"{p}cov" for p in NFL_Q1_PERIODS)
NFL_Q1_TOTAL = tuple(f"{p}tot" for p in NFL_Q1_PERIODS)
NFL_Q1_POINTS = {"h1tt": "1H {} {:g}", "h2tt": "2H {} {:g}", "tt": "{} {:g} pts", "tds": "{} {:g} TDs", "oyds": "{} {:g} yds", "fgs": "{} {:g} FGs"}
NFL_Q1_DATA = os.path.join(os.path.dirname(scan.STACK_DATA), "nfl_q1_td.json")   # scripts/nfl_q1_td_correlations.py
NFL_Q1_CODE = {"JAC": "JAX", "WAS": "WSH", "LA": "LAR"}   # either book's team code -> one code, for matching the two books' games
# The pairs asked are the data file's (scripts/nfl_q1_td_correlations.py, `pairs`) at r NFL_Q1_MIN_R up to
# NFL_Q1_MAX_R: the same team's two legs (each for that team: it wins, covers, goes Over, scores first; two of its own
# lines also Under + Under), and the game's totals with each other or with a team's line, Over + Over and Under +
# Under. A period's winner with its own spread (one bet) is not fitted; a total with a team winning (r about 0) falls
# under the floor; team touchdowns with team points (0.94) is over the ceiling, the same bet twice.
NFL_Q1_MIN_R, NFL_Q1_MAX_R = 0.30, 0.90
NFL_Q1_PER_GAME = 40   # slips a game, the most lift first: a pass reaches more games before the board's cap
NFL_Q1_BAND = (0.30, 0.70)   # a spread or total leg is the line nearest even money inside this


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
                row = {"ticker": m["ticker"], "event": m["event_ticker"], "bid": float(m["yes_bid_dollars"]), "ask": float(m["yes_ask_dollars"])}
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


nfl_q1_rows = kalshi_q1_rows   # this book's markets (scan_polymarket.py: Polymarket's)
NFL_Q1_BOOKS = ("kalshi", "polymarket")   # (this book, the other exchange): each leg's src


def nfl_q1_other(a):
    """The other exchange's quarter and half markets, for a second read of each leg: Polymarket's here (public, no
    key), Kalshi's on Polymarket's scan."""
    import scan_polymarket
    return scan_polymarket.poly_q1_rows(a)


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


def q1_price(a, books, mine, other, yes):
    """(chance, width, src) of a Yes (or, yes False, a No) on a market: each exchange's book where it is inside
    --kalshi-spread, its own worst-case devig, and the two averaged where both are (Max, 12-7: "can you use the FV of
    the 2 books combined at least?"). One book's alone where only it is tight. None where neither is."""
    got = []
    for book, x in zip(books or NFL_Q1_BOOKS, (mine, other)):
        if x and 0 < x["bid"] < x["ask"] < 1 and x["ask"] - x["bid"] <= a.kalshi_spread + 1e-9:
            got.append((x["ask"] - x["bid"], sgp.devig_worst(x["ask"], 1 - x["bid"])[0 if yes else 1], book))
    if not got:
        return None
    if len(got) == 2:
        return (got[0][1] + got[1][1]) / 2, max(got)[0], "both"
    return got[0][1], got[0][0], got[0][2]


def q1_options(a, kind, team, them, g, o, books=None, over=True):
    """The legs of one kind on this book's markets, each priced (q1_price), for `team` (a total: the game's, Over or
    Under by `over`; a team's first-half points: Over or Under by `over`). A winner or first touchdown is one leg; a
    spread or a points line is the one line nearest even money inside NFL_Q1_BAND (a whole number is left out: it
    can push)."""
    rows, orows = g.get(kind, {}), {q1_norm(kind, k): v for k, v in o.get(kind, {}).items()}
    half = NFL_Q1_PERIODS.get(kind[:2], "")
    opts = []

    def add(key, yes, text, line, side="over"):
        r = rows.get(key)
        if not r:
            return
        f = q1_price(a, books, r, orows.get(q1_norm(kind, key)), yes)
        if not f or not 0 < f[0] < 1:
            return
        opts.append({"stat": kind, "side": side, "yes": yes, "line": line, "p": f[0], "fair": sgp.american(f[0]), "width": f[1],
                     "id": r["ticker"], "event": r["event"], "src": f[2], "text": text})
    if kind == "ftd":
        add(team, True, f"{team} scores first TD", 0.0)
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
    which puts its own markets in nfl_q1_rows). The first one asked (Max, 12-7) was a team winning the first quarter
    with the same team scoring the game's first touchdown.

    Each pair's r is nflverse's, over every game since 2016 (scripts/nfl_q1_td_correlations.py, `pairs`): the rows
    grouped by the closing spread and total, and a spread or points leg cut at the line nearest even money in its
    group, the line a leg here is read at. A pair under NFL_Q1_MIN_R, or one the data file has no r for, is not
    asked. A tied quarter or half loses a winner leg; a defensive or return touchdown is its team's.

    Each leg's fair value is the exchanges' own (q1_price): no sharp book posts these markets two-way. Kalshi's and
    Polymarket's books on it, each devigged worst case, averaged where both are tight. rows, other_rows, books: this
    book's reader, the other's, and their names, where not the module's (q1_again)."""
    T = json.load(open(NFL_Q1_DATA))
    R = dict(T.get("pairs") or {})
    R.setdefault("q1win+ftd", T.get("r"))
    R = {k: r for k, r in R.items() if r is not None and NFL_Q1_MIN_R <= r <= NFL_Q1_MAX_R and k.count("+") == 1}
    tot_pairs = [tuple(k.split("+")) for k in R if any(x in NFL_Q1_TOTAL for x in k.split("+"))]
    team_pairs = [tuple(k.split("+")) for k in R if not any(x in NFL_Q1_TOTAL for x in k.split("+"))]
    games = (rows or nfl_q1_rows)(a)
    other = {}
    try:
        for g in (other_rows or nfl_q1_other)(a).values():
            k = q1_teams(g)
            if k:
                other[k] = g
    except (SystemExit, Exception) as e:  # noqa: BLE001  this book's own markets alone
        print(f"The other exchange's quarter and half markets were not read ({type(e).__name__}: {e})", file=sys.stderr)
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
        o = other.get(k, {})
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
                            legs[kd] = q1_options(a, kd, t, them, g, o, books, over)
                    if legs[x] and legs[y]:
                        mine.append(slip(code, g, [legs[x][0], legs[y][0]], R[f"{x}+{y}"], f"{x}+{y}", f"{t} vs {them}", t))
        for over in (True, False):
            for x, y in tot_pairs:
                for t in (teams if x in NFL_Q1_POINTS or y in NFL_Q1_POINTS else (None,)):
                    them = (home if t == away else away) if t else None
                    lx = q1_options(a, x, t, them, g, o, books, over)
                    ly = q1_options(a, y, t, them, g, o, books, over)
                    if lx and ly:
                        mine.append(slip(code, g, [lx[0], ly[0]], R[f"{x}+{y}"], f"{x}+{y}", f"{t} vs {them}" if t else game, t or "game"))
        mine.sort(key=lambda c: -c["j"] * c["legs_x"])
        out += mine if getattr(a, "q1_all", False) else mine[:NFL_Q1_PER_GAME]   # q1_again: every slip, to find its own
    # soonest game first; within a game, the most lift over unrelated legs first
    out.sort(key=lambda c: (c["starts"], -c["j"] * c["legs_x"]))
    return (out[:a.max] if a.max else out), {"generated_at": T.get("generated_at") or ""}


NFL_Q1_SHAPE = lambda c: str(c.get("shape") or "") == "q1ftd" or str(c.get("shape") or "").startswith("nfl:")   # noqa: E731  a row of this board


def q1_again(c, a, rows=None, other_rows=None, books=None):
    """A quarter and half row's legs read again as a pass reads them (refresh and Bet): both exchanges' books,
    combined (q1_price), and the slip's chance at the r it was priced with. Its own book's reader where it is not
    Kalshi's (scan_polymarket.reprice). None, or why it can't be done."""
    import copy
    b = copy.copy(a)
    b.max, b.before, b.q1_all = None, None, True
    cs, _ = nflq1_candidates(b, rows, other_rows, books)
    hit = next((x for x in cs if x["key"] == c["key"]), None)
    if not hit:
        return "a leg is no longer open, or neither book is tight on it, or its line is no longer the one nearest even"
    for L, N in zip(c["legs"], hit["legs"]):
        L.update(p=N["p"], fair=N["fair"], width=N["width"], src=N["src"], read_at=time.time())
    ps = [L["p"] for L in c["legs"]]
    c["j"] = sgp.joint(c["r"], *ps)
    c.update(devig_r=sgp.devig_r(c["j"], *ps), legs_x=1 / math.prod(ps), rough=hit["rough"])
    return None


def game_legs(a):
    """This book's NBA game lines (nba_game_rows), each side priced by game_lines.price, the one rule for a game-line
    leg on every book and board (Max, 12-4: "We don't have to just use pinny now for FVs. We have Pikkit linked. And
    all the PMs"): Novig's book on the same line, else the prediction markets', blended with the sportsbooks'.
    {game code: {"away", "home", "starts", "name", "fav", "spread", "priced": [(stat, team the leg is about or None,
    "over" | "under", leg)]}}. A leg: "stat" tt, tot, cover, ml, h1cover, h1tot; "yes" (a No leg on this book's
    market when False); a cover's "line" is the points from its own side (-3.5 laying them); its "text"; "nv", Novig's
    outcome id on the same line, where Novig lists it. nbagame_candidates and nbaline_candidates read it."""
    import game_lines
    import pinnacle
    games = nba_game_rows(a)
    out = {}
    items = novig.catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(game_lines.KEY["books"]["novig"])})
    nvg = game_lines.novig_games(items)
    ex = game_lines.exchanges(a.before) if os.environ.get("NBA_GAME_PM", "1") != "0" else []
    for b, why in game_lines.ERRORS.items():
        print(f"{b} not read for the game lines ({why})", file=sys.stderr)
    try:
        pin = pinnacle.lines("NBA")
    except Exception as e:  # noqa: BLE001
        pin = []
        print(f"Pinnacle didn't answer ({type(e).__name__})", file=sys.stderr)
    TM = game_lines.KEY["teams"]
    for code, g in games.items():
        teams = {r["team"] for k in ("win", "cover", "tt", "h1cover") for r in g.get(k, []) if r.get("team")}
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
        full = lambda t: [t, f"{TM[t]['city']} {TM[t]['nick']}"] if t in TM else [t]   # noqa: E731
        pg = pinnacle.college_match(pin, full(away), full(home), starts / 1000) if pin else None
        mk = (pg or {}).get("mk")
        ex_rows = game_lines.for_game(ex, (away, home), starts)
        pk = game_lines.pikkit(away, home, starts)
        other = lambda t: home if t == away else away   # noqa: E731
        priced = []   # (kind, team the leg is about, side, leg)
        for kind in ("tt", "over", "cover", "win", "h1cover", "h1over"):
            half = " 1H" if kind.startswith("h1") else ""
            for r in g.get(kind, []):
                ln, t = float(r["line"]), r.get("team")
                if kind != "win" and ln.is_integer():
                    continue   # a whole number can push: the leg is void and the slip a different bet, which isn't priced here
                sides = (True,) if kind == "win" else (True, False)
                for yes in sides:
                    key = (kind, t if kind not in ("over", "h1over") else None, ln if kind != "win" else 0.0)
                    if kind == "tt":
                        stat, about, text = "tt", t, f"{t} team total {'Over' if yes else 'Under'} {ln:g}"
                        line = ln
                    elif kind in ("over", "h1over"):   # (not "cover", which ends in "over" too)
                        stat, about, text = ("h1tot" if half else "tot"), None, f"{'Over' if yes else 'Under'} {ln:g}{half}"
                        line = ln
                    elif kind.endswith("cover"):
                        about = t if yes else other(t)
                        stat, text, line = kind, f"{about} {'-' if yes else '+'}{ln:g}{half}", -ln if yes else ln
                    else:
                        stat, about, text, line = "ml", t, f"{t} moneyline", 0.0
                    cs = [(key, yes)]
                    nvb, nid = game_lines.novig_on(nv, cs, scan.two_way)
                    f = game_lines.price(cs, not yes, nvb, ex_rows, pk, game_lines.pin_pair(mk, cs, home), a.max_spread)
                    if not f:
                        continue
                    L = {"stat": stat, "side": "over" if yes else "under", "yes": yes, "line": line, "id": r["ticker"],
                         "event": r["event"], "text": text}
                    L.update(f)
                    L.setdefault("src", "novig" if nvb else "books")
                    if nid:
                        L["nv"] = nid
                    priced.append((stat, about, "over" if (yes or stat in ("cover", "h1cover")) else "under", L))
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
        out[code] = {"away": away, "home": home, "starts": starts, "name": name, "fav": fav, "spread": spread, "priced": priced}
    return out


def nbagame_candidates(a):
    """NBA game lines (--league nbagame; Max, 12-4: "Do these plays find their way to the main page? I think we might
    need to add new scans to all the books"): the Novig NBA Team board's slips across one game's own lines (a team's
    total with the game total, the other team's, its cover or moneyline; the first half's with the game's:
    scan.nba_shapes, every shape the data measures at r 0.30 or more), as this book's combos. Read off this book's
    markets (nba_game_rows: Kalshi's here, Polymarket's and ProphetX's in their own scans), each leg on one of its
    two lines nearest even money (Max, 12-4: "We have 20,000 scans a week now so we can look for more. Wider net").

    A leg is priced by game_lines.price, as on the Novig board: Novig's book on the same line, else the prediction
    markets' (Kalshi, Polymarket, ProphetX, the lines either side where one has no market on it), blended with the
    sportsbooks' (Pikkit's books, Pinnacle). The other team covering and an Under are No legs on this book's
    markets. Each leg carries its line key (lk: "tt|DAL|108.5", "cover|SAS|8.5~n"), so the same slip on another
    book's board is one line on Compare, and Novig's outcome id on the same line where Novig has it (nv)."""
    T = json.load(open(scan.NBA_LINES))
    out = []
    for code, x in game_legs(a).items():
        priced, fav, spread, name, starts = x["priced"], x["fav"], x["spread"], x["name"], x["starts"]
        legs = {}
        for stat, about, side, L in priced:
            whose = None if about is None else "fav" if about == fav else "dog"
            legs.setdefault((stat, whose, side), []).append(L)
        G = {"spread": spread, "legs": legs}
        for shape, ls, r, n in scan.nba_game_shapes(G, T, per_leg=2):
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
    """One leg of the slip decides another of the same player's: a catch under his first with
    his yards (any yards is a catch), or as many completions as attempts."""
    at = {L["stat"]: L["line"] for L in ls}
    if "rec" in at and at["rec"] < 1 and ("yds" in at or "rry" in at):
        return True
    return "att" in at and "cmp" in at and at["att"] <= at["cmp"]


def nfltri_candidates(a):
    """NFL three legs (--league nfltri), the NFL three-leg slips (every book's, Novig's since 12-8)
    as Kalshi combos, every prop leg a Yes on the milestone beside the player's main line and
    all three pulling the same way:
      own3       three of one player's props (receptions + yards + TD; a QB's completions +
                 passing yards + passing TDs), every pair r 0 or better and one at --min-r
      pairline   two of his props (r at least --min-r) + a game line
      stackline  a QB's passing leg + his receiver's (r at least --min-r) + a game line
      stack3     a QB's passing leg + two of one receiver's props, or two of the QB's + one of his
    The game line is any of scan.LINE_TYPES, on the side that goes with both props (each at r
    0.10 or better with it, one at --line-r); the other team covering and an Under are No legs
    (nfl_line_leg). Pair r's: the player's own for two of his props, the league-wide role r's
    across a QB and his receiver or with a game line. The joint is scan.tri_safe on the three,
    times scan.STACKLINE_FIX for a stackline. Each player leads his --per (3) best by lift over
    unrelated legs, at most two of one shape and one of each kind of game line. No Unders on props."""
    people, d = nfl_legs(a)
    S, vol, games = json.load(open(scan.STACK_DATA)), nfl_vol(d), nfl_games(a)
    teams = {}
    for p, info, legs in people:
        if nfl_on_team(p, info):   # a player who has moved has no quarterback or side of the spread here
            teams.setdefault((info["game"], p.get("team_abbr")), []).append((p, info, legs))
    lifts = {}

    def pair_lift(r, la, lb):
        k = (la["id"], la["yes"], lb["id"], lb["yes"])
        if k not in lifts:
            lifts[k] = sgp.joint(r, la["p"], lb["p"]) / (la["p"] * lb["p"])
        return lifts[k]

    def own_r(p, x, y):
        r = scan.nfl_r(p, x, y)
        return r if r is not None and r >= 0 else None

    out, seen = [], set()
    for (game, me), ps in teams.items():
        g = games.get(game)
        if g and (len(g["teams"]) != 2 or me not in g["teams"]):
            g = None   # no lines on his game: the slips of props alone are still asked
        them = next(t for t in g["teams"] if t != me) if g else None
        side = None if not g or "fav" not in g else "even" if g["spread"] < 3.5 else "fav" if g["fav"] == me else "dog"

        def with_line(pa, la, pb, lb, rab, g=g, them=them, side=side, me=me):
            """(legs, pair r's, kind of line) for the two prop legs with each game line that goes the same way as both."""
            for line in scan.LINE_TYPES if g else ():
                ra = scan.line_r(S, vol, pa, la["stat"], line, side, scan.ptd_at(la["stat"], la["line"]))
                rb = scan.line_r(S, vol, pb, lb["stat"], line, side, scan.ptd_at(lb["stat"], lb["line"]))
                if ra is None or rb is None:
                    continue
                way = 1 if ra + rb > 0 else -1
                if min(ra * way, rb * way) < 0.10 or max(ra * way, rb * way) < a.line_r:
                    continue
                sided = line.endswith("cover") or line.endswith("win")
                lc = nfl_line_leg(a, g, line, (me if way > 0 else them) if sided else me, way > 0)
                if lc:
                    yield [la, lb, lc], (rab, ra * way, rb * way), line
        qbs = [x for x in ps if x[0]["group"] == "QB"]
        qb, _, ql = max(qbs, key=lambda x: x[0].get("att_mean") or 0) if qbs else (None, None, {})
        who = qb["name"].split()[-1] + " " if qb else ""
        Q = {s: dict(v[0], text=who + v[0]["text"]) for s, v in ql.items()}
        for p, info, legs in ps:
            if g:
                info["starts"] = g["starts"]
            L = {s: v[0] for s, v in legs.items()}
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
            shapes, lines_used, n = {}, set(), 0
            for shape, line, ls, rs in sorted(mine, key=lambda c: -rough(c)):
                ids = frozenset((x["id"], x["yes"]) for x in ls)
                if n >= a.per or shapes.get(shape, 0) >= 2 or line in lines_used or ids in seen or len(ids) < 3:
                    continue
                if nfl_forced([x for x in ls if x["stat"] in L and x in L.values()]) or nfl_forced([x for x in ls if x not in L.values()]):
                    continue
                ps3, fix = [x["p"] for x in ls], scan.STACKLINE_FIX if shape == "stackline" else 1.0
                try:
                    j = scan.tri_safe(ps3, rs) * fix
                except (ValueError, ZeroDivisionError, OverflowError):
                    continue
                if not 0 < j < 1:
                    continue
                seen.add(ids)
                n += 1
                shapes[shape] = shapes.get(shape, 0) + 1
                if line:
                    lines_used.add(line)
                c = {"key": ",".join(x["id"] + ("" if x["yes"] else ":n") for x in ls), "tier": 4, "player": p["name"],
                     "id": p.get("athlete_id") or p.get("id") or novig.norm(p["name"]), "team": p.get("team_abbr") or info["team"],
                     "starts": info["starts"], "legs": [dict(x) for x in ls], "kind": shape, "label": " · ".join(x["text"] for x in ls),
                     "r": min(rs), "rs": [round(r, 3) for r in rs], "tri_fix": fix, "j": j, "forced": False, "devig_r": None,
                     "book": "kalshi", "event": info["game"], "rough": any(x["width"] > a.max_spread + 1e-9 for x in ls),
                     "legs_x": 1 / math.prod(ps3)}
                if line:
                    c["line"] = line
                out.append(c)
    # The next day of games first, and within it the most lift over unrelated legs.
    out.sort(key=lambda c: (int((c["starts"] / 1000 - 5 * 3600) // 86400), -c["j"] * c["legs_x"]))
    return (out[:a.max] if a.max else out), d


# A stat with a combined stat it is part of, or two combined stats that share a part (Max, 11-28:
# points with points + rebounds + assists; then every such pairing, for every player). Kalshi
# combines them, Novig refuses. Points, rebounds and assists are three counts with the spreads and
# correlations four seasons of games show (scripts/nba_nested_check.py: each about the player's
# average of his last 15 games at 20+ minutes); any two sums of them then move together at
# the r those give, and the slip's chance is the usual copula joint at that r.
NEST_PARTS = {"pts": ("pts",), "reb": ("reb",), "ast": ("ast",), "pra": ("pts", "reb", "ast"),
              "pr": ("pts", "reb"), "pa": ("pts", "ast"), "ra": ("reb", "ast")}
NEST_SERIES = {"KXNBAPRA": "pra", "KXNBAPR": "pr", "KXNBAPA": "pa", "KXNBARA": "ra"}
# A combo's own page: the address Kalshi's app shares for one ("kalshi.com/combos?utm_source=kalshiapp_eventdetails&
# marketTicker=KXMVECROSSCATEGORY-S...", found indexed 11-30). Max opened one the same day: the combo came up
# with its three legs on it and a Buy Combo button. server.js and nba_scan.html build the same address from a row's "combo".
COMBO_URL = "https://kalshi.com/combos?marketTicker={}"
DD_SERIES = {"KXNBA2D": "dd"}   # Kalshi's double-double market: Yes / No at "0.5", one a player
DD_WITH = ("pts", "reb", "ast", "tpm")   # asked with the double-double on both milestones beside his main line; the combined stats on one
NEST_PAIRS = (("pts", "pra"), ("pts", "pr"), ("pts", "pa"), ("reb", "pra"), ("reb", "pr"), ("reb", "ra"),
              ("ast", "pra"), ("ast", "pa"), ("ast", "ra"), ("pr", "pra"), ("pa", "pra"), ("ra", "pra"),
              ("pr", "pa"), ("pr", "ra"), ("pa", "ra"))
NEST_SD = {"pts": [(4.4, 4.3), (6.9, 4.8), (9.6, 5.5), (12.4, 6.1), (15.4, 6.8), (18.4, 7.3), (21.8, 7.8), (25.7, 8.3), (30.5, 8.4)],
           "reb": [(1.7, 1.65), (2.6, 1.85), (3.5, 2.1), (4.4, 2.4), (5.4, 2.6), (6.8, 3.0), (8.9, 3.4), (11.2, 3.8), (13.8, 4.2)],
           "ast": [(0.8, 1.25), (1.5, 1.4), (2.4, 1.75), (3.4, 2.1), (4.5, 2.4), (5.4, 2.6), (6.7, 2.8), (8.8, 3.25), (11.0, 3.7)]}
NEST_RHO = {("pts", "reb"): 0.19, ("pts", "ast"): 0.09, ("reb", "ast"): 0.14}
NEST_ERR = 0.005     # the model's miss on a pairing's counted share (0.004 at most): taken off each slip's chance
NEST_WORD = {"pra": "PRA", "pr": "pts + reb", "pa": "pts + ast", "ra": "reb + ast"}


# His own games on top of the league's (Max, 11-29: add the player's own points, rebounds and
# assists instead of the league average). His spread of each stat and his three correlations,
# measured as the league's are (each game against his average of his previous 15 at 20+ minutes),
# count for n / (n + k) of the number and the league's for the rest: a spread settles in fewer
# games than a correlation, so its k is smaller. On four seasons (scripts/nba_nested_check.py) the
# league's numbers alone missed by about a point of chance on players whose own r sits away from
# it; his own unblended did worse than the league's. Under NEST_OWN_MIN games, the league's alone.
NEST_OWN_MIN = 30
NEST_OWN_K = {"sd": 75, "rho": 200}


def nest_devs(games):
    """[(pts, reb, ast) each less his average of his previous 15 games at 20+
    minutes] from his game log ([{"d", "min", "pts", "reb", "ast"}, ...])."""
    h, out = [], []
    for g in sorted(games, key=lambda g: g["d"]):
        if (g.get("min") or 0) < 20:
            continue
        v = tuple(g[k] for k in ("pts", "reb", "ast"))
        if len(h) >= 15:
            out.append(tuple(v[i] - sum(x[i] for x in h[-15:]) / 15 for i in range(3)))
        h.append(v)
    return out


def nest_own(devs):
    """(games, {stat: his spread}, {(stat, stat): his r}) from nest_devs, or
    None under NEST_OWN_MIN games."""
    n = len(devs)
    if n < NEST_OWN_MIN:
        return None
    mu = [sum(d[i] for d in devs) / n for i in range(3)]
    cov = lambda i, j: sum((d[i] - mu[i]) * (d[j] - mu[j]) for d in devs) / n   # noqa: E731
    sd = [math.sqrt(cov(i, i)) for i in range(3)]
    ks = ("pts", "reb", "ast")
    return (n, dict(zip(ks, sd)),
            {(ks[i], ks[j]): cov(i, j) / (sd[i] * sd[j]) if sd[i] and sd[j] else None for i in range(3) for j in range(i + 1, 3)})


def nest_r(a, b, mean, own=None):
    """The r between two stats built from points, rebounds and assists
    (NEST_PARTS), for a player with these averages ({"pts", "reb", "ast"}).
    own (nest_own) blends his own spreads and correlations into the league's."""
    sd = {k: price.interp(NEST_SD[k], mean[k]) for k in NEST_SD}
    rho = dict(NEST_RHO)
    if own:
        n, osd, orho = own
        sd = {k: v + n / (n + NEST_OWN_K["sd"]) * (osd[k] - v) for k, v in sd.items()}
        rho = {k: v if orho.get(k) is None else v + n / (n + NEST_OWN_K["rho"]) * (orho[k] - v) for k, v in rho.items()}

    def cov(x, y):
        return sd[x] ** 2 if x == y else (rho[(x, y)] if (x, y) in rho else rho[(y, x)]) * sd[x] * sd[y]
    var = lambda s_: sum(cov(x, y) for x in NEST_PARTS[s_] for y in NEST_PARTS[s_])   # noqa: E731
    return sum(cov(x, y) for x in NEST_PARTS[a] for y in NEST_PARTS[b]) / math.sqrt(var(a) * var(b))


def dd_tens(p, info, rows, a):
    """{part: his chance of 10+} for the floors under a double-double slip (price.dd_floor): the
    10+ milestone off the tighter of the two books where it has one, else Novig's ladder
    (price.dd_parts: its 10+ line, or his nearest tight line shifted), a shifted value no
    higher than his own game-log rate."""
    parts, how = price.dd_parts(p, p["name"], rows, a.max_spread)
    for s in price.DD_PARTS:
        k = next((k for k in info["stats"].get(s, []) if k["line"] == 9.5), None)
        nv = next((r for r in rows.get(s, []) if r["line"] == 9.5), None)
        b = scan.two_books(nv, k["bid"], k["ask"], a.max_spread, a.kalshi_spread, k.get("size"), who=k.get("who"),
                           kname=k.get("book") or BOOK_OF_EV, sport=k.get("sport")) if k else None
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
    # a double-double read off the other exchange (DD_OTHER): this board's 10+ markets are not Kalshi's, so a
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
    """His double-double off the other exchange (DD_OTHER: Kalshi's, for the Polymarket board), as the Kalshi
    board reads its own: the tighter of Novig's double-double book and Kalshi's (pick_leg). It is not a leg of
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
        c["j"] = sgp.joint(c["r"], *hp)
        c["devig_r"] = sgp.devig_r(c["j"], *ps)
    else:
        c["j"] = scan.tri_safe(hp, c["rs"]) * c.get("tri_fix", TRI_FIX)
    ref.update(mkt=mkt, tens_raw=tens)
    c.pop("dd_held", None)
    if note and hp != ps:
        c["dd_held"] = note


def implied_r(j, a, b):
    """The copula r that gives two legs at a and b the joint j."""
    lo, hi = -0.999, 0.999
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if sgp.joint(mid, a, b) < j else (lo, mid)
    return (lo + hi) / 2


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


def pts_main(info, rows):
    """His main points line: Novig's, or Kalshi's milestone nearest even money where Novig lists none."""
    if "pts" not in info["stats"]:
        return None
    nvp = [r for r in rows.get("pts", []) if r.get("fo") is not None]
    mids = [(abs((k["bid"] + k["ask"]) / 2 - 0.5), k["line"]) for k in info["stats"]["pts"] if 0 < k["bid"] < k["ask"] < 1]
    return scan.main_line(nvp)["line"] if nvp else min(mids)[1] if mids else None


def ten_plus(info, opts, rank, line=9.5):
    """His chance of `line` points or more (10+; 7+ on Novig and ProphetX: nba_builds.PTS_FLOOR_LINE), for
    --pts-floor: his own leg's fair value on that line, else the middle of the book's own on it, else by his main
    line (a low line is not listed for a high scorer). 0 with no points line at all."""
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
    q = no_p(L)
    if not 0 < q < 1:
        return None
    U = dict(L, side="under", yes=False, p=q, fair=sgp.american(q), text=f"under {int(L['line'] + 0.5)} {WORD[L['stat']]}")
    for k in ("nv", "nv_u", "sharp"):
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
        if not nba_builds.under_ok(c, BOOK_OF_EV):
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


STAR_KEYS = {novig.norm(n) for n in nba_builds.STARS}
TENS = (("pts", "reb"), ("pts", "ast"), ("reb", "ast"))
TEN_MAIN = 5.5   # both his main lines at least this for a 10+ / 10+ slip (the Novig board's rule, 11-30)


def main_of(rows, stat):
    """His main line on a stat off Novig's ladder (scan.main_line), or None."""
    q = [r for r in rows.get(stat, []) if r.get("fo") is not None]
    return scan.main_line(q)["line"] if q else None


def ten_rows(info, rows, legs, a, d, by, p, hold, hp, row_of, tri=False):
    """The build-your-own double-double: 10+ with 10+ on two of his points, rebounds and assists, both main lines
    5.5+ (two legs, the pairs build); and the triple-double: 10+ rebounds, 10+ assists and his points at the lowest
    line from 10+, then the next two up, no higher than his main line (three legs, tri=True; Novig's board built
    both until 12-8, and they are every book's since: Max, 12-8, "I don't want to lose any combos"). Each 10+ leg is
    on that line, off its books (line_leg), and held to his double-double's market where there is one (hold). A
    pair already built on the same two lines is not built again."""
    mains = {s: main_of(rows, s) for s in ("pts", "reb", "ast")}
    tens = {}
    for s in ("pts", "reb", "ast"):
        if s in info["stats"] and mains[s] is not None and mains[s] >= TEN_MAIN:
            L = line_leg(s, info["stats"][s], rows.get(s, []), a, p, 9.5)
            if L:
                L["text"] = f"10+ {WORD[s]}"
                tens[s] = L
    out = []
    if not tri:
        for x, y in TENS:
            if x in tens and y in tens and not (legs.get(x, {}).get("line") == 9.5 and legs.get(y, {}).get("line") == 9.5):
                r = price.shrunk_r(d, by, p, x, y)[0]
                if r is not None:
                    out.append(dict(row_of(2, r, hold(tens[x]), hold(tens[y])), build="pairs", ten=True))
        return out
    if "reb" not in tens or "ast" not in tens or mains["pts"] is None:
        return out
    rpr, rpa, rra = (price.shrunk_r(d, by, p, x, y)[0] for x, y in TENS)
    if None in (rpr, rpa, rra):
        return out
    kal = info["stats"].get("pts", [])
    for line in sorted(k["line"] for k in kal if 9.5 <= k["line"] <= max(mains["pts"], 9.5))[:3]:
        P = line_leg("pts", kal, rows.get("pts", []), a, p, line)
        if not P:
            continue
        P["text"] = f"{int(line + 0.5)}+ {WORD['pts']}"
        ls = [hold(P), hold(tens["reb"]), hold(tens["ast"])]
        try:
            j = price.tri_joint([hp(L) for L in ls], [[1, rpr, rpa], [rpr, 1, rra], [rpa, rra, 1]])
        except (ValueError, ZeroDivisionError, OverflowError):
            continue
        if not 0 < j < 1:
            continue
        c = {"key": ",".join(L["id"] for L in ls), "tier": 4, "player": p["name"], "id": p["athlete_id"],
             "team": p.get("team_abbr") or info["team"], "starts": info["starts"], "legs": [dict(L) for L in ls],
             "label": " · ".join(L["text"] for L in ls), "r": min(rpr, rpa, rra), "j": j, "forced": False, "devig_r": None,
             "book": "kalshi", "event": info["game"], "td": True, "build": "three", "alt": 0,
             "rough": any(L["width"] > a.max_spread + 1e-9 for L in ls), "legs_x": 1 / math.prod(L["p"] for L in ls)}
        if any(L.get("from") is not None for L in ls):
            c["model"] = True
        out.append(c)
    return out


def feed_rows(ps, feeds):
    """Passer + scorer slips among one team's players in one game. ps: (player, points rank, his points legs, his
    row maker, his assists legs) a player, as candidates() keeps them; feeds: nba_builds.feed_pairs(). Each slip on
    every pairing of the passer's assists legs with the scorer's points legs (the second milestones are alt 1)."""
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    out = []
    for pa, _, _, mk, aa in ps:
        for pb, _, pp, _, _ in ps:
            fr = feeds.get((str(pa["athlete_id"]), str(pb["athlete_id"]))) if pa is not pb else None
            if not fr or not aa or not pp:
                continue
            out += [dict(mk(2, fr[0], la, lb, who=f"{pa['name']} + {pb['name']}", pid=f"{pa['athlete_id']}+{pb['athlete_id']}",
                            label=f"{last(pa)} {la['text']} · {last(pb)} {lb['text']}", kind="feed"),
                         build="feed", feeds=fr[1], alt=0 if la is aa[0] and lb is pp[0] else 1) for la in aa for lb in pp]
    return out


def candidates(a):
    d, by = sgp.load()
    key = {novig.norm(n): p for n, p in by.items()}
    cant = nba_builds.CANT.get(BOOK_OF_EV, {})   # what this pass's book won't take: not built (Max, 12-8: "just don't scan for those there")
    nest = a.league == "nba" and getattr(a, "nest", True) and "combined" not in cant   # points with PRA: the NBA (pairs) board only
    ddm = a.league in ("nba", "nbatri") and getattr(a, "dd", True)   # double-doubles: two legs on the NBA board, three on the 3-Leg board
    # A book that won't take a double-double slip (Novig) still reads the market: his 10+ lines are held to it all the same
    dd_slips = ddm and "dd" not in cant
    board = kalshi_props(a.before, dict(SERIES, **(NEST_SERIES if nest else {}), **(DD_SERIES if ddm else {})))
    markets = novig.fetch("NBA", scan.STATS + (tuple(NEST_SERIES.values()) if nest else ()) + (("dd",) if ddm else ()))
    dd_other = {}
    if ddm and DD_OTHER:
        try:
            dd_other = DD_OTHER(a.before) or {}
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
        info["starts"] = next((r["starts"] for v in rows.values() for r in v), info["starts"])
        # legs: his leg on each stat, the milestone beside his main line. opts:
        # that one first, then the milestone on the other side of the main
        # line (Max, 11-18: the board was missing a lot), so a pair is asked on
        # up to four slips.
        legs, opts = {}, {}
        for stat, kal in info["stats"].items():
            who = p if stat in SERIES.values() else None   # a combined leg is read off a book or not taken: nothing shifts one from another line
            L = pick_leg(stat, kal, rows.get(stat, []), a, who)
            if L:
                # The second milestone: off from 12-2 (Max: cut on big milestones too, stay around main lines; each
                # slip is a new combo against Kalshi's 5,000 a week), on again from 12-7 (25,000 a week across the
                # keys). --no-alts turns it off.
                L2 = pick_leg(stat, kal, rows.get(stat, []), a, who, skip=(L["line"],)) if getattr(a, "alts", False) else None
                opts[stat] = [L] + ([L2] if L2 else [])
                for o in opts[stat]:
                    o["text"] = WORD[stat] if stat == "dd" else f"{int(o['line'] + 0.5)}+ {NEST_WORD.get(stat) or WORD[stat]}"
                    if stat == "dd":
                        o.pop("nv", None)   # Novig's quote refuses any slip with a double-double in it: its price is never asked
                legs[stat] = L
        # No slip on a player whose 10+ points is under --pts-floor (Max, 12-2: limit players without 10+ points,
        # those are heavy bench players; Stewart, 10+ at about 40% on a main line near 8.5, stays).
        rank = pts_main(info, rows)
        if getattr(a, "pts_floor", 0) and ten_plus(info, opts, rank, nba_builds.PTS_FLOOR_LINE.get(BOOK_OF_EV, 9.5)) < a.pts_floor - 1e-9:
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

        def hold(L, held=held, ddx=ddx):
            """A 10+ leg held to his double-double's market, as his other 10+ legs are (ten_rows)."""
            if ddx and L["line"] == 9.5 and L["stat"] in price.DD_PARTS and ddx["tens"][L["stat"]] < L["p"] - 1e-6:
                held[L["id"]] = ddx["tens"][L["stat"]]
            return L

        def row_of(tier, r, la, lb, who=None, pid=None, label=None, kind=None, info=info, p=p, hp=hp, ddx=ddx):
            j = sgp.joint(r, hp(la), hp(lb))
            c = {"key": f"{la['id']},{lb['id']}", "tier": tier, "player": who or p["name"], "id": pid or p["athlete_id"],
                 "team": p.get("team_abbr") or info["team"], "starts": info["starts"], "legs": [dict(la), dict(lb)],
                 "label": label or f"{la['text']} · {lb['text']}", "r": r, "j": j, "forced": False,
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
        if dd_slips:
            dds += dd_rows()
        if a.league == "nbatri":
            # Three legs on a high scorer (Max, 11-21: Wembanyama, Doncic) and on the stars, whatever their points line
            # (nba_builds.STARS; Max, 12-8: "Add the stars back in"). Every three of his four stats, points or not, at any
            # r (--tri-r: none by default), as the Novig board's stars list built them (12-8: "I don't want to lose any
            # combos"); until 12-8 the points leg was always one of the three, every r 0.03 or more.
            star = novig.norm(p["name"]) in STAR_KEYS
            for trio in itertools.combinations([s for s in TRI_STATS if s in legs], 3) if (rank is not None and rank >= a.tri_pts) or star else ():
                rs = [price.shrunk_r(d, by, p, x, y)[0] for x, y in ((trio[0], trio[1]), (trio[0], trio[2]), (trio[1], trio[2]))]
                if any(r is None or r < a.tri_r for r in rs):
                    continue
                for ls in itertools.product(*(opts[s] if s == "pts" else [legs[s]] for s in trio)):
                    at = {L["stat"]: L["line"] for L in ls}
                    # k threes are 3k points: a threes leg that forces the points leg is two legs, not three
                    if "pts" in at and "tpm" in at and 3 * (math.floor(at["tpm"]) + 1) > at["pts"]:
                        continue
                    ps = [L["p"] for L in ls]
                    try:
                        j = scan.tri_safe([hp(L) for L in ls], rs) * TRI_FIX
                    except (ValueError, ZeroDivisionError, OverflowError):
                        continue
                    if not 0 < j < 1:
                        continue
                    c = {"key": ",".join(L["id"] for L in ls), "tier": 4, "player": p["name"], "id": p["athlete_id"],
                         "team": p.get("team_abbr") or info["team"], "starts": info["starts"], "legs": [dict(L) for L in ls],
                         "label": " · ".join(L["text"] for L in ls), "r": min(rs), "rs": rs, "j": j, "forced": False,
                         "devig_r": None, "book": "kalshi", "event": info["game"], "pts_line": rank,
                         "rough": any(L["width"] > a.max_spread + 1e-9 for L in ls), "legs_x": 1 / math.prod(ps),
                         "alt": 0 if all(L is legs[L["stat"]] for L in ls) else 1}
                    if any(L.get("from") is not None for L in ls):
                        c["model"] = True
                    if ddx and any(L["stat"] in price.DD_PARTS and L["line"] == 9.5 for L in ls):
                        c["dd_ref"] = dd_ref(ddx, ddx["dd_id"])
                        if ddx["note"] and any(hp(L) != L["p"] for L in ls):
                            c["dd_held"] = ddx["note"]
                    out.append(c)
            out += ten_rows(info, rows, legs, a, d, by, p, hold, hp, row_of, tri=True)   # his triple-double
            tag_same()
            continue
        # Points + Threes has its own board (--league nba3, Max 11-18); the NBA board asks the rest.
        only3 = a.league == "nba3"
        if only3 and "pts" in legs and "tpm" in legs:
            r = price.shrunk_r(d, by, p, "pts", "tpm")[0]
            # k threes are 3k points: a threes leg that forces the points leg is one leg, not two
            for la in opts["pts"] if r > 0 else ():
                for lb in opts["tpm"]:
                    if 3 * (math.floor(lb["line"]) + 1) <= la["line"]:
                        first = la is legs["pts"] and lb is legs["tpm"]
                        out.append(dict(row_of(1, r, la, lb), main=first, alt=0 if first else 1))
        for x, y in () if only3 else PAIRS:
            if x in legs and y in legs:
                r = price.shrunk_r(d, by, p, x, y)[0]
                if r is not None and r >= a.min_r:
                    out += [dict(row_of(2, r, la, lb), alt=0 if la is legs[x] and lb is legs[y] else 1) for la in opts[x] for lb in opts[y]]
        if a.league == "nba":
            out += ten_rows(info, rows, legs, a, d, by, p, hold, hp, row_of)   # his build-your-own double-doubles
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
                L.pop("nv", None)   # Novig won't combine these: its price for the slip is never asked (novig_price needs every leg's id)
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
            teams.setdefault((info["game"], info["team"]), []).append((p, rank, opts.get("pts"), row_of, opts.get("ast")))
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    for ps in teams.values():
        ps.sort(key=lambda x: -x[1])
        # the team's top two, or no slip: a top-two scorer with no priced leg is not replaced by the next man
        if len(ps) >= 2 and ps[1][1] >= scan.NBA_MATE_MIN and ps[0][2] and ps[1][2]:
            (pa, _, oa, mk, _), (pb, _, ob, _, _) = ps[0], ps[1]
            out += [dict(mk(0, scan.NBA_MATE_R, la, lb, who=f"{pa['name']} + {pb['name']}", pid=f"{pa['athlete_id']}+{pb['athlete_id']}",
                            label=f"{last(pa)} {la['text']} · {last(pb)} {lb['text']}", kind="mates"),
                         alt=0 if la is oa[0] and lb is ob[0] else 1) for la in oa for lb in ob]
        # Passer + scorer (nba_builds "feed"; Max, 12-7: "Yes. Build"): his assists Over with the points Over of a
        # teammate he feeds 1.5+ assists a game, at the pairing's r (nba_builds.feed_pairs). Every book that builds it
        # (not Polymarket's yet: nba_builds.CANT); Novig's scan runs this same builder since 12-8.
        if a.league == "nba" and "feed" not in nba_builds.CANT.get(BOOK_OF_EV, {}):
            out += feed_rows(ps, nba_builds.feed_pairs())
    # Each pair's slip beside the main lines first (teammates, the shape Novig misprices; then Points + Threes;
    # then the rest), and after all of those the slips on the other milestones, so a cut at --max drops those.
    # Every leg at --leg-min or better (Max, 11-18). Kalshi's milestones are 5 points apart, so a
    # leg can be stranded well over a player's line, where its fair value and the r are least sure.
    # It replaced a +300 limit on the slip's fair value the same evening: that also cut slips of two
    # legs beside the player's lines (Zubac 15+ points with 10+ rebounds, +392) and needed teammates exempt.
    if a.league in ("nba", "nba3", "nbatri"):
        out += nba_unders(out, a)
    out = [c for c in out if all(L["p"] >= a.leg_min - 1e-9 for L in c["legs"])]
    keys = set()   # one slip a key (a 10+ / 10+ slip can be a pair already built on those lines)
    out = [c for c in out if c["key"] not in keys and not keys.add(c["key"])]
    if a.max_fair:
        out = [c for c in out if c["j"] >= 100 / (a.max_fair + 100) - 1e-9]
    out.sort(key=lambda c: (c.get("alt", 0), c["tier"], c["starts"], -c["r"]))
    out = out[:a.max] if a.max else out
    # The combined-stat slips have their own allowance (--nest-max), after the board's own. There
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
    # The double-double slips, the same way: their own allowance (--dd-max), every player's first
    # slip, then every player's second, the pairing that leads moving on each hour.
    first, seen = int(time.time() // 3600) % 12, {}
    for c in sorted(dds, key=lambda c: ((c["turn"] - first) % 12, c["starts"])):
        c["turn"] = seen[c["id"]] = seen.get(c["id"], -1) + 1
    dds.sort(key=lambda c: (c["turn"], c["starts"]))
    dmax = getattr(a, "dd_max", 0)
    return out + (nested[:nmax] if nmax else nested) + (dds[:dmax] if dmax else dds), d


# The other exchange's steals and blocks books, for a board whose own are wide: None here; scan_polymarket.py sets
# it to a read of Kalshi's (before -> kalshi_props' shape). 12-1, mid-morning: Polymarket's listings showed 47
# steals and blocks milestones inside 5c, and with the orders under 10 shares left out (scan_polymarket.book)
# 1 of the first 25 was; Kalshi had 72.
STOCK_OTHER = None
# The double-double's market for a board that lists none of its own: None here; scan_polymarket.py sets it to a
# read of Kalshi's KXNBA2D (before -> kalshi_props' shape). Max, 12-5, after Edey's "10+ PTS · 10+ REB" on the
# Polymarket board at fair +567 (+23.6%) with Kalshi's double-double at 13 / 14: hold the Polymarket board's 10+
# lines to it, as the Kalshi board holds its own (dd_reconcile). Only that: no double-double slip is built from it.
DD_OTHER = None
# Under 10% a double-double's market is a long shot whose book is a cent or two wide: a cent is a tenth of it or
# more, and the worst case of it held Stewart's 10+ points (his double-double 1.4% on 12-5) from +237 to +284.
# The floor for every board's hold: the Kalshi board's own market under --lo, the Polymarket board's (Kalshi's),
# the Novig board's (scan.dd_hold).
DD_OTHER_MIN = 0.10
SAME_GAME_S = 12 * 3600   # the two exchanges' start times for one game are within this (Kalshi's is worked out)


def stock_candidates(a):
    """The Steals + Blocks board (--league nbastk; Max, 12-1: add steals / blocks and steals + blocks):
    for every player with an open Kalshi steals (KXNBASTL), blocks (KXNBABLK) or steals + blocks
    (KXNBASTOCK) market on a game that has not started, that leg with one of his points, rebounds,
    assists, threes or points + rebounds + assists legs, and steals with blocks, both Yes
    (scan.stock_pairs: the Novig board's own rule); and for a big man his points + rebounds + blocks,
    three legs (scan.stock_trios).
    A stock leg is any of his milestones ("2+ steals" is Over 1.5) with a fair value of --leg-min to
    --hi, priced off the tighter of the two books on that line (scan.two_books), which today is
    Kalshi's own: Novig lists the three markets 20c to 50c wide, so its book only holds a thin Kalshi
    one inside its bid and ask. Nothing is shifted from another line. The other leg is the board's
    usual one (pick_leg): the milestone beside his main line, and the one the other side of it.
    The r's are his own, shrunk toward rotation players of his minutes (nba_correlations.json:
    stl_pts, blk_reb, stk_ast ...; +0.03 to +0.22), so the legs are close to unrelated: a slip is
    asked at --stock-r (0.15) or better, each player's --per (2) best by lift over unrelated legs,
    one slip a pair of stats. Steals + blocks is never asked with steals or with blocks.
    On Polymarket (STOCK_OTHER) a stock milestone with no tight book of its own takes Kalshi's
    on the same line, held inside Polymarket's own bid and ask (scan.inside); its src says so."""
    d, by = sgp.load()
    key = {novig.norm(n): p for n, p in by.items()}
    board = kalshi_props(a.before, dict(SERIES, KXNBAPRA="pra", **STOCK_SERIES))
    markets = novig.fetch("NBA", scan.STATS + ("pra",) + price.STOCKS)
    SEEN.update(kalshi=len(board), known=sum(1 for nm in board if nm in key), novig=len(markets))
    try:
        other = STOCK_OTHER(a.before) if STOCK_OTHER else {}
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
        for stat in scan.STOCK_WITH:
            kal, nv = info["stats"].get(stat) or [], rows.get(stat, [])
            who = p if stat in SERIES.values() else None   # a combined leg is read off a book or not taken (candidates)
            L = pick_leg(stat, kal, nv, a, who) if kal else None
            L2 = pick_leg(stat, kal, nv, a, who, skip=(L["line"],)) if L else None
            others[stat] = [x for x in (L, L2) if x and x["p"] >= a.leg_min - 1e-9]
        for stat in price.STOCKS:
            nv = {r["line"]: r for r in rows.get(stat, [])}
            for k in info["stats"].get(stat, []):
                b = scan.two_books(nv.get(k["line"]), k["bid"], k["ask"], a.max_spread, a.kalshi_spread, k.get("size"),
                                   kname=k.get("book") or BOOK_OF_EV, sport="nba")
                o = None if b else next((x for x in there.get("stats", {}).get(stat, []) if x["line"] == k["line"]), None)
                if o:   # Kalshi's (STOCK_OTHER)
                    b = scan.two_books(nv.get(k["line"]), o["bid"], o["ask"], a.max_spread, a.kalshi_spread, o.get("size"),
                                       kname=o.get("book") or "kalshi", sport="nba")
                    if b:
                        ok = lambda x: x if 0 < x < 1 else None   # noqa: E731
                        b = (scan.inside(b[0], ok(k["bid"]), ok(k["ask"])), None, b[2], "Kalshi's book")
                if not b or not a.leg_min - 1e-9 <= b[0] <= a.hi:
                    continue
                L = {"stat": stat, "side": "over", "line": k["line"], "p": b[0], "fair": sgp.american(b[0]), "width": b[2],
                     "id": k["ticker"], "event": k["event"], "src": b[3]}
                if k["line"] in nv and nv[k["line"]]["ids"].get("over"):   # Novig's Over on the same line, for its price on the slip
                    L["nv"] = nv[k["line"]]["ids"]["over"]
                stocks.setdefault(stat, []).append(L)
        for ls in list(others.values()) + list(stocks.values()):
            for L in ls:
                L["text"] = f"{int(L['line'] + 0.5)}+ {NEST_WORD.get(L['stat']) or WORD[L['stat']]}"
        for r, la, lb in scan.stock_pairs(d, by, p, stocks, others, a.stock_r, a.per):
            j = sgp.joint(r, la["p"], lb["p"])
            c = {"key": f"{la['id']},{lb['id']}", "tier": 2, "player": p["name"], "id": p["athlete_id"],
                 "team": p.get("team_abbr") or info["team"], "starts": info["starts"], "legs": [dict(la), dict(lb)],
                 "label": f"{la['text']} · {lb['text']}", "r": r, "j": j, "forced": False, "kind": "stocks",
                 "devig_r": sgp.devig_r(j, la["p"], lb["p"]), "book": "kalshi", "event": info["game"],
                 "rough": any(L["width"] > a.max_spread + 1e-9 for L in (la, lb)), "legs_x": 1 / (la["p"] * lb["p"])}
            if la.get("from") is not None or lb.get("from") is not None:
                c["model"] = True   # the other leg read off a higher Novig line (shift_leg): the page marks the slip *
            out.append(c)
        for rs, ls in scan.stock_trios(d, by, p, stocks, others):   # a big man's points + rebounds + blocks (Max, 12-1)
            try:
                c = scan.stock_trio_row(rs, ls, [L["text"] for L in ls])
            except (ValueError, ZeroDivisionError, OverflowError):
                continue
            c.update(player=p["name"], id=p["athlete_id"], team=p.get("team_abbr") or info["team"], starts=info["starts"],
                     book="kalshi", event=info["game"], rough=any(L["width"] > a.max_spread + 1e-9 for L in ls))
            if any(L.get("from") is not None for L in ls):
                c["model"] = True
            out.append(c)
    # The most lift over unrelated legs first, so a cut at --max drops the slips nearest to unrelated.
    out.sort(key=lambda c: -c["j"] * c["legs_x"])
    return (out[:a.max] if a.max else out), d


def _markets(series):
    """Every open market of a Kalshi series (no key needed)."""
    out, cursor = [], None
    for _ in range(20):
        q = {"series_ticker": series, "status": "open", "limit": 1000}
        if cursor:
            q["cursor"] = cursor
        st, d = call("GET", "/markets", query=q, signed=False)
        if st != 200:
            raise SystemExit(f"Kalshi's {series} markets could not be read: {st} {d.get('code') or d.get('message') or ''}".strip())
        out += d.get("markets") or []
        cursor = d.get("cursor")
        if not cursor or not d.get("markets"):
            break
    return out


def _team(s):
    """A college's name boiled down for matching: 'Michigan St.' and 'Michigan State' agree."""
    s = re.sub(r"[^a-z ]", "", s.lower().replace("&", " and ").replace("-", " "))
    return " ".join({"st": "state", "u": "university"}.get(w, w) for w in s.split())


CFB_SERIES = {"KXNCAAFGAME": "ml", "KXNCAAFSPREAD": "cover", "KXNCAAFTOTAL": "tot", "KXNCAAFTEAMTOTAL": "tt",
              "KXNCAAF1HSPREAD": "h1cover", "KXNCAAF1HTOTAL": "h1tot"}
# College basketball's (Max, 12-8: one set of builds for every book; Novig's full CBB board wins): the game, the
# spread, the total and the first half's spread and total, read as college football's are (cbb_games).
CBB_SERIES = {"KXNCAAMBGAME": "ml", "KXNCAAMBSPREAD": "cover", "KXNCAAMBTOTAL": "tot",
              "KXNCAAMB1HSPREAD": "h1cover", "KXNCAAMB1HTOTAL": "h1tot"}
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


def cfb_games(a, series_of=None):
    """Kalshi's college football games: {game code: {"day" (26DEC05, US Eastern), "teams" {code: name},
    "mk" {(kind, team code, line): {"ticker", "event"}}}}. scan_polymarket puts Polymarket's in its place.
    series_of: CBB_SERIES for college basketball (cbb_games). A team with no winner market open is named off its
    spread ("Wisconsin wins by over 8.5 points"); a game with one team known that way, the other is the rest of
    the game's code (26DEC08PURWIS, WIS: PUR)."""
    games = {}
    for series, kind in (series_of or CFB_SERIES).items():
        for m in _markets(series):
            code = m["event_ticker"].split("-", 1)[1]
            g = games.setdefault(code, {"day": code[:7], "teams": {}, "mk": {}})
            tail = m["ticker"].rsplit("-", 1)[-1]
            row = {"ticker": m["ticker"], "event": m["event_ticker"]}
            if kind == "ml":
                g["teams"][tail] = m.get("yes_sub_title") or tail
                g["mk"][(kind, tail, 0.0)] = row
                continue
            try:
                line = float(m["floor_strike"])
            except (KeyError, TypeError, ValueError):
                continue
            team = None if kind.endswith("tot") else re.sub(r"\d+$", "", tail)
            if team and team not in g["teams"]:
                t = re.match(r"(.+?) wins (?:the 1st half )?by over", m.get("title") or "")
                g["teams"][team] = t.group(1).strip() if t else team
            g["mk"][(kind, team, line)] = row
    for code, g in games.items():
        if len(g["teams"]) == 1:
            (t,) = g["teams"]
            letters = code[7:]
            rest = letters[len(t):] if letters.startswith(t) else letters[:-len(t)] if letters.endswith(t) else ""
            if rest:
                g["teams"][rest] = rest
    return games


def cbb_games(a):
    """Kalshi's college basketball games, in cfb_games's shape (CBB_SERIES). scan_polymarket puts Polymarket's
    in its place (cbb_rows), scan_prophetx ProphetX's (px_cbb_games)."""
    return cfb_games(a, CBB_SERIES)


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
    sport "cbb": the Novig CBB board's slips instead, the same way, on cbb_games (ProphetX's since 12-5, Max: "Add px
    for cbb. Same scans"; Kalshi's and Polymarket's since 12-8: one set of builds for every book, Novig's full CBB
    board winning. Their own CBB board was a game's spread with its total, two pairings a game)."""
    games = cbb_games(a) if sport == "cbb" else cfb_games(a)
    kmap = {}    # a Novig outcome id -> the Kalshi leg that wins with it

    def listed(name, ms):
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
        _, code, abbr = found[0]
        mk = games[code]["mk"]

        def on(L):
            if L["team"] is not None and L["team"] not in abbr:
                return False
            pre, team = "h1" if L["half"] else "", abbr.get(L["team"])
            if L["stat"] == "ml":
                k, yes = mk.get(("ml", team, 0.0)), True
            elif L["stat"] == "cover":   # "X -7.5" is X wins by over 7.5; "X +7.5" is the other team not doing so
                other = next(v for t, v in abbr.items() if t != L["team"])
                k, yes = (mk.get((pre + "cover", team, -L["line"])), True) if L["line"] < 0 else (mk.get((pre + "cover", other, L["line"])), False)
            elif L["stat"] == "tot":
                k, yes = mk.get((pre + "tot", None, L["line"])), L["side"] == "over"
            else:
                k, yes = (None if L["half"] else mk.get(("tt", team, L["line"]))), L["side"] == "over"
            if k:
                kmap[L["id"]] = dict(k, yes=yes, code=code)
            return bool(k)
        return on
    fv_at = time.time()   # when the fair values were read, here (Novig's, by the Novig CFB board); kept on each row for place
    rows, _ = scan.cfb_candidates(argparse.Namespace(league=sport, max_spread=a.max_spread, alts=False, max=0), listed)
    out = []
    for c in rows:
        if a.before and c["starts"] >= a.before:
            continue
        legs = []
        for L in c["legs"]:
            k = kmap[L["id"]]
            legs.append(dict(L, nv=L["id"], id=k["ticker"], event=k["event"], yes=k["yes"], src="pinnacle" if L.get("sharp") else "novig"))   # CBB: a first-half leg is Pinnacle's
        code = kmap[c["legs"][0]["id"]]["code"]
        p = 1.0
        for L in legs:
            p *= L["p"]
        out.append(dict(c, key=",".join(f"{L['id']}:{'yes' if L['yes'] else 'no'}" for L in legs), tier=1, id=code, team=sport.upper(),
                        legs=legs, book="kalshi", event=code, legs_x=1 / p, fv_at=fv_at))
    return (out[:a.max] if a.max else out), {"generated_at": time.strftime("%Y-%m-%d", time.gmtime())}


NHL_SERIES = {"KXNHLGOAL": "g", "KXNHLAST": "ast", "KXNHLPTS": "pts"}   # Kalshi's NHL skater props: 1+, 2+, 3+
NHL_WORD = {"g": "goal", "ast": "assist", "pts": "point", "sog": "shot on goal"}
NHL_WORDS = {"g": "goals", "ast": "assists", "pts": "points", "sog": "shots on goal"}
# A skater's own two stats (nhl_own_candidates): Novig's NHL board's own pairs (its goals with shots on goal), on every
# book since 12-8 (Max: "Make everything consistent"). Kalshi and ProphetX list no shots-on-goal market, so there it
# is goals with assists, whose r is mostly under --nhl-pair-r.
NHL_PROP_SERIES = dict(NHL_SERIES, KXNHLSOG="sog")   # every NHL builder's props: shots on goal where the book lists them


def nhl_text(stat, line):
    """An NHL milestone in words: "1+ goal", "2+ points", "3+ shots on goal"."""
    n = int(line + 0.5)
    return f"{n}+ {NHL_WORD[stat] if n == 1 else NHL_WORDS[stat]}"
# (skater A's leg, teammate B's leg) as (stat, line): the slips of nhl_teammate_correlations.json Kalshi can make.
# A goal with his linemate's assist or point, both 1+ points, and for the high scorers 2+ points (Max, 12-3:
# also assist and goals & points and points for high points players, like McDavid & Leon, maybe Bouchard):
# a 2+ points leg is asked only where Kalshi lists it and its fair value is --lo or better, which only the
# high scorers' is. Assists + assists runs 0.05 to 0.10, mostly under the cut. Shots on goal with a teammate's points,
# assists or shots (the Novig NHL board's since 11-13; every book's since 12-8, Max: "There are also other nhl builds.
# Don't skip those"), the skater's shots on his milestone beside his main line (None): Kalshi and ProphetX list no
# shots on goal, so only Novig has them. The file has those kinds as position averages only (nhl_candidates).
NHL_KINDS = ((("g", 0.5), ("ast", 0.5)), (("g", 0.5), ("pts", 0.5)), (("pts", 0.5), ("pts", 0.5)),
             (("g", 0.5), ("pts", 1.5)), (("pts", 1.5), ("pts", 0.5)), (("pts", 1.5), ("pts", 1.5)),
             (("ast", 0.5), ("ast", 0.5)), (("sog", None), ("pts", 0.5)), (("sog", None), ("pts", 1.5)),
             (("sog", None), ("ast", 0.5)), (("sog", None), ("sog", None)))


def nhl_kalshi_teams(game, codes):
    """The two team codes in Kalshi's game code (26DEC03NJOTT -> NJ, OTT), the split every skater's
    code (NJNHISCHIER13, OTTBTKACHUK7) starts with one side of. None when no split fits them all.
    Codes "TEAM|name" (Novig's and ProphetX's skaters, whose rows name the team): the two teams in them,
    None when they are on more than two."""
    if codes and all("|" in c for c in codes):
        sides = sorted({c.split("|", 1)[0] + "|" for c in codes})
        return None if len(sides) > 2 else (sides[0], sides[1] if len(sides) > 1 else "\x00")
    teams = re.sub(r"^\d{2}[A-Z]{3}\d{2}", "", game)
    fits = [(teams[:k], teams[k:]) for k in range(2, len(teams) - 1)
            if all(c.startswith(teams[:k]) or c.startswith(teams[k:]) for c in codes)]
    return fits[0] if len(fits) == 1 else None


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


def nhl_candidates(a):
    """NHL (--league nhl; Max, 12-3: keep NHL pairs low, only guys that play together and have a
    correlation): two teammates' legs as Kalshi combos, Yes + Yes (NHL_KINDS). Asked only for a pair
    that plays together (nhl_together: the same line or defence pair for --line-share of their 5-on-5
    minutes; we can get most things from MoneyPuck) with --mate-games or more games together this season
    and last (nhl_teammate_correlations.json, 15 at the least), and only a slip whose own r on their
    games is --nhl-own or better and whose shrunk r is --mate-r or better. A pair's --per-pair slips
    with the most lift over unrelated legs, each skater in at most --per, at most --max a pass.
    12-3's look: Evangelista 1+ assist with Hischier 1+ goal at 9.22x on Robinhood (Kalshi's combo), fair
    7.7x at their r of 0.23: Kalshi's makers price teammates near unrelated. Each leg is the tighter of
    Novig's book on that line and Kalshi's own (pick_leg)."""
    import sharp
    sharp.ON = False   # the sportsbooks' blend reads NBA and NFL lines only: an NHL "points" is not the NBA's
    M = json.load(open(scan.NHL_MATES))
    names = {}
    for k, sk in M["skaters"].items():
        names.setdefault(novig.norm(sk["name"]), []).append(k)
    board = kalshi_props(a.before, NHL_PROP_SERIES)
    d = json.load(open(scan.NHL_DATA))
    find = scan.nhl_find(d)   # each skater's ice time, for a position average's r (scan.nhl_mate_r)
    try:
        markets = novig.fetch("NHL", tuple(sorted(set(NHL_PROP_SERIES.values()))))
    except (SystemExit, Exception) as e:  # noqa: BLE001  Kalshi's own books still price the legs
        print(f"Novig's NHL book was not read ({e}): legs off Kalshi's books alone", file=sys.stderr)
        markets = []
    NHL_READ.update(board=board, markets=markets)   # the game-line slips (nhlline_candidates) read them again
    games = {}   # Kalshi's game code -> [(data key, his Kalshi code, {(stat, line): leg}, starts)]
    for nm, info in board.items():
        keys = names.get(scan.NHL_ALIAS.get(nm, nm)) or []
        if len(keys) != 1:   # not in the data (no teammate with 15 games beside him), or two skaters of that name
            continue
        # his code: Kalshi's off the ticker (NJNHISCHIER13); Novig's and ProphetX's "TEAM|name" off the row
        code = info.get("code") or next(k["ticker"].split("-")[2] for v in info["stats"].values() for k in v)
        rows = novig_game(scan.nhl_ladder(markets, info["name"])[1], info) if markets else {}   # through NHL_ALIAS
        legs = {}
        for stat, kal in info["stats"].items():
            if stat == "sog":   # his shots on the milestone beside his main line
                L = pick_leg(stat, kal, rows.get(stat, []), a)
                if L:
                    L.update(yes=True, text=nhl_text(stat, L["line"]))
                    legs[stat, L["line"]] = L
                continue
            for line in (0.5, 1.5):
                k = [k for k in kal if k["line"] == line]
                L = pick_leg(stat, k, rows.get(stat, []), a) if k and (stat == "pts" or line == 0.5) else None
                if L and line > 1 and L["p"] < a.nhl_two:
                    continue   # 2+ points: the high scorers only
                if L:
                    L.update(yes=True, text=nhl_text(stat, line))
                    legs[stat, line] = L
        if legs:
            games.setdefault(info["game"], []).append((keys[0], code, legs, info["starts"]))
    out, SEEN_NHL = [], {"pairs": 0, "apart": 0, "split": 0, "weak": 0}
    for game, sk in games.items():
        sides = nhl_kalshi_teams(game, [x[1] for x in sk])
        for i, (ka, ca, la_, starts) in enumerate(sk):
            for kb, cb, lb_, _ in sk[i + 1:]:
                if not sides or ca.startswith(sides[0]) != cb.startswith(sides[0]):
                    continue   # not teammates tonight (or the game's teams could not be read)
                pair = M["pairs"].get(f"{ka}>{kb}")
                if not pair or pair["n"] < a.mate_games:
                    continue
                SEEN_NHL["pairs"] += 1
                ok, why = nhl_together(pair, a)
                if not ok:
                    SEEN_NHL["apart"] += 1
                    continue
                # tonight's lines (Max, 12-5, Compare's NHL card: "Are these actually correlated bets? They play
                # together?", then "Yes please" to reading the day's lines): a pair on neither one line nor one
                # power-play unit on Daily Faceoff's page today is dropped; the rest carry what the page said
                tn, tonight = (nhl_tonight.together(M["skaters"][ka]["team"], M["skaters"][ka]["name"], M["skaters"][kb]["name"])
                               if getattr(a, "tonight", True) else (None, None))
                if tn is False:
                    SEEN_NHL["split"] += 1
                    print(f"NHL: {M['skaters'][ka]['name']} + {M['skaters'][kb]['name']} dropped: {tonight}", file=sys.stderr)
                    continue
                # the line they share tonight ("TB F2"): Compare caps the stake of a line's slips together (Max, 12-5)
                tline = (nhl_tonight.line_of(M["skaters"][ka]["team"], M["skaters"][ka]["name"], M["skaters"][kb]["name"])
                         if getattr(a, "tonight", True) and tn is not None else None)
                tnames = (nhl_tonight.line_names(M["skaters"][ka]["team"], M["skaters"][ka]["name"], M["skaters"][kb]["name"])
                          if tline else [])
                mine = []
                for (pa, Ma), (pb, Mb) in (((ka, la_), (kb, lb_)), ((kb, lb_), (ka, la_))):
                    pr = M["pairs"].get(f"{pa}>{pb}") or {}
                    for (x, lx), (y, ly) in NHL_KINDS:
                        # a shots leg (None) on whatever milestone his was put on
                        lx = lx if lx is not None else next((ln for s_, ln in Ma if s_ == x), None)
                        ly = ly if ly is not None else next((ln for s_, ln in Mb if s_ == y), None)
                        if (x, lx) not in Ma or (y, ly) not in Mb or (x == y and lx == ly and pa == kb):
                            continue   # points + points (or shots + shots) at the same lines: once a pair
                        sa, sb = M["skaters"][pa], M["skaters"][pb]
                        got = (pr.get(f"{x}_{y}") or {}).get(f"{lx}|{ly}")
                        if got:
                            if got[1] < a.nhl_own:
                                continue
                            # the r at tonight's share of ice time together (scan.nhl_share_r; Max, 12-5: "yes" to the r
                            # weighted toward recent games and a lower r for pairs who share only the power play)
                            rt, rnote = scan.nhl_share_r(M, pa, pb, sa["grp"] + sb["grp"], f"{x}_{y}", f"{lx}|{ly}", got[0],
                                                         sa["team"], sa["name"], sb["name"], getattr(a, "tonight", True))
                        elif "sog" in (x, y):
                            # a kind the file keeps for positions only (a skater's shots): the average for theirs at
                            # tonight's share of ice time together, as the Novig board priced it (scan.nhl_mate_r);
                            # still only for a pair on one line (above)
                            pa_, pb_ = find(sa["name"]), find(sb["name"])
                            if not pa_ or not pb_:
                                continue
                            rt, _, rnote = scan.nhl_mate_r(M, dict(sa, key=pa, toi_mean=pa_.get("toi_mean") or 0),
                                                           dict(sb, key=pb, toi_mean=pb_.get("toi_mean") or 0), x, lx, y, ly,
                                                           sa["team"], getattr(a, "tonight", True))
                            got = (rt, None)
                        else:
                            continue
                        if rt is None or rt < a.mate_r:
                            continue
                        L1, L2 = Ma[x, lx], Mb[y, ly]
                        j = sgp.joint(rt, L1["p"], L2["p"])
                        mine.append((j / (L1["p"] * L2["p"]), pa, pb, L1, L2, rt, got[1], j, rnote))
                if not mine:
                    SEEN_NHL["weak"] += 1
                for lift, pa, pb, L1, L2, r, own, j, rnote in sorted(mine, key=lambda m: -m[0])[:a.per_pair]:
                    A, B = M["skaters"][pa]["name"], M["skaters"][pb]["name"]
                    last = lambda nm_: nm_.split()[-1]   # noqa: E731
                    # each leg names its skater, as the label does (Max, 12-4, Compare: this row's chips "1+ G", "1+ AST"
                    # under the Novig row's "Snuggerud 1+ G", "Holloway 1+ AST")
                    N1, N2 = dict(L1, text=f"{last(A)} {L1['text']}"), dict(L2, text=f"{last(B)} {L2['text']}")
                    out.append({"key": f"{L1['id']},{L2['id']}", "tier": 1, "player": f"{A} + {B}", "id": f"{pa}+{pb}",
                                "team": M["skaters"][pa]["team"], "starts": starts, "legs": [N1, N2],
                                "label": f"{N1['text']} · {N2['text']}", "r": r, "own_r": own,
                                "games": pair["n"], "together": why, "tonight": " · ".join(x for x in (tonight, rnote) if x) or None,
                                "tonight_ok": tn, "nhl_line": tline, "nhl_line_names": tnames, "j": j, "forced": False,
                                "devig_r": sgp.devig_r(j, L1["p"], L2["p"]), "book": "kalshi", "event": game, "kind": "mates",
                                "rough": any(L["width"] > a.max_spread + 1e-9 for L in (L1, L2)), "legs_x": 1 / (L1["p"] * L2["p"])})
    out = nhl_fair_cap(out, a)
    # each skater in at most --per slips, the most lift first
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    seen, kept = {}, []
    for c in out:
        who = c["id"].split("+")
        if all(seen.get(w, 0) < a.per for w in who):
            kept.append(c)
            for w in who:
                seen[w] = seen.get(w, 0) + 1
    print(f"NHL: {SEEN_NHL['pairs']} teammate pairs with legs on this book tonight, {SEEN_NHL['apart']} not on one line, "
          f"{SEEN_NHL['split']} apart on tonight's lines, {SEEN_NHL['weak']} with no slip at the r cuts; {len(kept)} slips", file=sys.stderr)
    return (kept[:a.max] if a.max else kept), M


def nhl_fair_cap(out, a):
    """The NHL slips at --nhl-max-fair or shorter (Max, 12-8: "cut off FV at +700. That should shrink it. All books";
    +1000 from 12-4): long shots, where the r's are least sure and a scan is spent on them."""
    if not getattr(a, "nhl_max_fair", 0):
        return out
    return [c for c in out if c["j"] >= 100 / (a.nhl_max_fair + 100) - 1e-9]


NHL_READ = {}   # this pass's Kalshi NHL props and Novig's NHL book, as nhl_candidates read them
NHL_LINE_SERIES = {"KXNHLGAME": "win", "KXNHLSPREAD": "cover", "KXNHLTOTAL": "over"}   # what Kalshi's NHL combos take
NHL_LINE_NOVIG = {"MONEY": "win", "SPREAD": "cover", "TOTAL": "over", "TEAM_TOTAL": "tt"}
NHL_LINE_KINDS = ("win", "cover", "over", "tt")   # a team's total: Novig's and ProphetX's (Kalshi's combos take none)


def nhl_game_rows(a):
    """This book's NHL game lines in nfl_game_rows' shape: Kalshi's moneyline, puck line and total. scan.py and
    scan_prophetx.py put Novig's and ProphetX's here (with team totals, which Kalshi's combos don't take); a game
    may carry "away", the away team's code, for the slip's name."""
    return kalshi_game_rows(a, NHL_LINE_SERIES, {})


def nhl_games(a):
    """This book's NHL moneyline, puck line (1.5 only: the line the data measures), total and team-total markets
    (nhl_game_rows) on games that have not started, each priced as nfl_games prices the NFL's: Novig's book on
    the same line inside --max-spread, Kalshi's own inside --kalshi-spread, the tighter (their average within a
    cent); a No leg is the No's own fair value. {game code: {"starts", "teams", kind: [row with p, q, width,
    src, nv]}}. The rows' team codes are the data's; Novig's go through scan.NHL_TEAM (NJD, LAK...), and a
    team total's team is its full name in the data's file."""
    games = nhl_game_rows(a)
    full = {novig.norm(v): k for k, v in (json.load(open(scan.NHL_LINES)).get("teams") or {}).items()}
    nv = {}
    for m in novig.catalog({"league": "NHL", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(NHL_LINE_NOVIG)}):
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
        elif kind == "tt":
            tm = full.get(novig.norm(str(m.get("description") or "").rsplit(" ", 2)[0]))
            try:
                keys = [((kind, tm, float(m["strike"])), 0)] if tm else []
            except (TypeError, ValueError):
                keys = []
        else:
            try:
                keys = [((kind, None, float(m["strike"])), 0)]
            except (TypeError, ValueError):
                keys = []
        for k, i in keys:
            book["ids"][k] = (o[i]["outcomeId"], None if kind == "win" else o[1 - i]["outcomeId"])
            if t and t["spread"] <= a.max_spread + 1e-9:
                book[k] = (t["p"][i], t["spread"], t["p"][1 - i])
    by_teams = {frozenset(b["teams"]): b for b in nv.values() if len(b["teams"]) == 2}
    for g in games.values():
        g["cover"] = [r for r in g.get("cover", []) if r["line"] == 1.5]
        g["teams"] = {r["team"] for k in ("win", "cover") for r in g.get(k, [])}
        book = by_teams.get(frozenset(g["teams"]), {})
        g["starts"] = book.get("starts") or g["starts"]
        for kind in NHL_LINE_KINDS:
            for r in g.get(kind, []):
                k = (kind, r.get("team"), r["line"])
                books = []
                if k in book:
                    books.append((book[k][1], book[k][0], book[k][2], "novig"))
                if 0 < r["bid"] < r["ask"] < 1 and r["ask"] - r["bid"] <= a.kalshi_spread + 1e-9:
                    books.append((r["ask"] - r["bid"],) + tuple(sgp.devig_worst(r["ask"], 1 - r["bid"])) + ("kalshi",))
                r["nv"] = book.get("ids", {}).get(k)
                if not books:
                    continue
                width, pr, q, src = min(books)
                if len(books) == 2 and abs(books[0][0] - books[1][0]) <= 0.01 + 1e-9:
                    width, pr, q, src = max(books)[0], (books[0][1] + books[1][1]) / 2, (books[0][2] + books[1][2]) / 2, "both"
                r.update(p=pr, q=min(q, 1 - pr), width=width, src=src)
    return games


def nhl_line_legs(g, me):
    """A game's priced line legs, each read from team `me`'s side as (event in the data, strike, +1 / -1,
    leg): Yes on "X wins" (the other team winning is Yes on its own market); Yes on "X wins by over 1.5" (X -1.5)
    and its No (the other team +1.5); Yes and No on the total (Over, Under) and on a team's total (tt for `me`'s,
    ott for the other team's: Novig's and ProphetX's)."""
    out = []
    for kind in NHL_LINE_KINDS:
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
                elif kind == "tt":
                    ev, sign, text = "tt" if t == me else "ott", 1 if yes else -1, f"{t} team total {'Over' if yes else 'Under'} {r['line']:g}"
                else:
                    ev, sign, text = "over", 1 if yes else -1, f"{'Over' if yes else 'Under'} {r['line']:g}"
                pr = r["p"] if yes else r["q"]
                L = {"stat": kind, "side": "over" if yes else "under", "yes": yes, "line": r["line"], "p": pr,
                     "fair": sgp.american(pr), "width": r["width"], "id": r["ticker"], "event": r["event"],
                     "src": r["src"], "text": text}
                if kind == "tt":
                    L["team"] = t
                if r.get("nv") and r["nv"][0 if yes else 1]:
                    L["nv"] = r["nv"][0 if yes else 1]
                out.append((ev, r["line"] if kind in ("over", "tt") else None, sign, L))
    return out


def nhlline_candidates(a):
    """NHL game lines on Kalshi (Max, 12-7: "Make correlations and let's add to scans with players"), on the
    Kalshi NHL board's pass with the teammates' slips: what Kalshi's combos take of the NHL (moneyline, puck line,
    total, goals, assists, points; one market of each game line a combo; no team totals, no periods).

    A skater's leg (1+ point, 1+ goal, 1+ assist, 2+ points where he is a high scorer) with his team's
    moneyline, its puck line (-1.5, or the other team's +1.5 where they go the other way) or the game total, on
    the side that goes with it, at the role r of nhl_line_correlations.json (forwards and defencemen by ice
    time) where it is --line-r or more: his --per best. And the game's lines with each other at the measured r
    ("lines": a team -1.5 with the Over runs +0.17, so --nhl-game-r 0.15; the moneyline with the total is about
    0 and is not asked). Legs on the line nearest even money of each kind, inside --lo to --hi; skater legs as
    nhl_candidates prices them (pick_leg)."""
    import sharp
    sharp.ON = False
    T = json.load(open(scan.NHL_LINES))
    rof, fam = scan.nhl_line_pair_r(T)
    d = json.load(open(scan.NHL_DATA))
    find = scan.nhl_find(d)
    games = nhl_games(a)
    board = NHL_READ.get("board") or kalshi_props(a.before, NHL_PROP_SERIES)
    markets = NHL_READ.get("markets")
    if markets is None:
        try:
            markets = novig.fetch("NHL", tuple(sorted(set(NHL_PROP_SERIES.values()))))
        except (SystemExit, Exception):  # noqa: BLE001
            markets = []

    def role(p, stat, line, ev, strike):
        for e in T["game"]:
            if (e["grp"] == p["grp"] and e["stat"] == stat and e["line"] == line and e["ev"] == ev and e["strike"] == strike
                    and e["min"] <= p["toi_mean"] and (e["max"] is None or p["toi_mean"] < e["max"])):
                return e["r"]
        return None

    def near(legs, totals=1):
        """Of each (event family, strike-less kind) the leg nearest even money; with totals 2, the two nearest of a
        game total's and a team total's (the Novig NHL board's game-line slips took two lines of each since 12-7)."""
        best = {}
        for x in legs:
            k = (x[0] if x[0] != "over" else "over", x[2] if x[0] != "over" else x[3]["yes"], x[3]["text"].split()[0] if x[0] == "win" else "")
            if a.lo <= x[3]["p"] <= a.hi:
                best.setdefault(k, []).append(x)
        out = []
        for k, v in best.items():
            v.sort(key=lambda x: abs(x[3]["p"] - 0.5) + x[3]["width"])
            out += v[:totals if k[0] in ("over", "tt", "ott") else 1]
        return out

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
        away = (g.get("away") if g.get("away") in g["teams"] else None) or next((t for t in g["teams"] if code[7:].startswith(t)), None) \
            or sorted(g["teams"])[0]   # Kalshi's 26DEC13CBJNYR: away first; Novig's and ProphetX's rows name it
        home = next(t for t in g["teams"] if t != away)
        legs = near(nhl_line_legs(g, away), 2)
        mine = []
        for i, (e1, s1, g1, L1) in enumerate(legs):
            for e2, s2, g2, L2 in legs[i + 1:]:
                if fam.get(e1) == fam.get(e2) or L1["id"] == L2["id"]:
                    continue
                r = rof(e1, s1, e2, s2)
                if r is None or g1 * g2 * r < a.nhl_game_r:
                    continue
                mine.append(slip(f"{away} @ {home}", code, "NHL", g["starts"], code, (L1, L2), g1 * g2 * r, "game", f"{e1}+{e2}"))
        mine.sort(key=lambda c: -c["j"] * c["legs_x"])
        out += mine[:scan.NHL_GAME_PER]
        n_game += len(mine[:scan.NHL_GAME_PER])
    for nm, info in board.items():   # a skater's leg with a line
        p = find(info["name"])
        g = games.get(info["game"])
        if not p or not g or p.get("team_abbr") not in g["teams"]:
            continue
        rows = novig_game(scan.nhl_ladder(markets, info["name"])[1], info) if markets else {}
        legs = near(nhl_line_legs(g, p["team_abbr"]))
        mine = []
        for stat, kal in info["stats"].items():
            # his shots on goal on the milestone beside his main line (the Novig NHL board's --line-stats sog; Novig's alone
            # lists them); goals, assists and points on 1+, and 2+ points for the high scorers
            picks = ([pick_leg(stat, kal, rows.get(stat, []), a)] if stat == "sog" else
                     [pick_leg(stat, [k for k in kal if k["line"] == line], rows.get(stat, []), a)
                      if any(k["line"] == line for k in kal) and (stat == "pts" or line == 0.5) else None for line in (0.5, 1.5)])
            for L in picks:
                if not L or (stat != "sog" and L["line"] > 1 and L["p"] < a.nhl_two):
                    continue
                line = L["line"]
                L.update(yes=True, text=f"{info['name'].split()[-1]} {nhl_text(stat, line)}")
                for ev, strike, sign, LL in legs:
                    r = role(p, stat, line, ev, strike)
                    if r is None or sign * r < a.line_r:
                        continue
                    mine.append(slip(p["name"], p["athlete_id"], p["team_abbr"], g["starts"], info["game"], (L, LL), sign * r, LL["stat"]))
        mine.sort(key=lambda c: -c["r"])
        kinds, keep = set(), []
        for c in mine:   # his best with each kind of line (moneyline, puck line, total), --per in all
            if c["kind"] not in kinds and len(keep) < a.per:
                kinds.add(c["kind"])
                keep.append(c)
        out += keep
        n_mine += len(keep)
    out = nhl_fair_cap(out, a)
    out.sort(key=lambda c: -c["j"] * c["legs_x"])
    print(f"NHL game lines: {len(games)} games, {n_game} slips of a game's lines, {n_mine} of a skater with a line; "
          f"{len(out)} at +{a.nhl_max_fair:g} or shorter", file=sys.stderr)
    return out[:a.nhl_line_max] if a.nhl_line_max else out


def nhl_own_candidates(a):
    """One skater's two stats (the Novig NHL board's own pairs since 11-12, on every book since 12-8; Max: "Make
    everything consistent"): Yes + Yes on two of his goals, assists and shots on goal, each on the milestone beside
    his main line (pick_leg: the books on that line, by two_books), at his shrunk r at those exact lines
    (scan.nhl_r: his own, or his position's) where it is --nhl-pair-r or more. Points with another of his stats
    on the books that take them (Max, 12-8: "There are also other nhl builds. Don't skip those"): Novig refuses them
    ("Invalid parlay combination", 11-12; nba_builds.CANT "nhl_own_pts"). Where one leg forces the other (1+ goal
    is 1+ shot and 1+ point) the contained stat goes up to its next milestone over the other's. Kalshi and ProphetX
    list no shots on goal, so there it is goals, assists and points."""
    import sharp
    sharp.ON = False
    d = json.load(open(scan.NHL_DATA))
    find = scan.nhl_find(d)
    board = kalshi_props(a.before, NHL_PROP_SERIES)
    try:
        markets = novig.fetch("NHL", tuple(sorted(set(NHL_PROP_SERIES.values()))))
    except (SystemExit, Exception) as e:  # noqa: BLE001  the book's own still prices a leg
        print(f"Novig's NHL book was not read ({e}): legs off the other books alone", file=sys.stderr)
        markets = []
    stats = [x for x in scan.NHL_STATS if x != "pts" or "nhl_own_pts" not in nba_builds.CANT.get(BOOK_OF_EV, {})]
    out = []
    for nm, info in board.items():
        p = find(info["name"])
        if not p:   # not in the data (under 40 games), or two skaters of that name
            continue
        rows = novig_game(scan.nhl_ladder(markets, info["name"])[1], info) if markets else {}
        legs = {}
        for st in stats:
            kal = info["stats"].get(st) or []
            L = pick_leg(st, kal, rows.get(st, []), a) if kal else None
            if L:
                legs[st] = L
        for i, x in enumerate(stats):
            for y in stats[i + 1:]:
                if x not in legs or y not in legs:
                    continue
                la, lb = legs[x], legs[y]
                if scan.nhl_nested(x, la["line"], y, lb["line"]):
                    up, keep = (y, la) if y in scan.NHL_PART_OF.get(x, ()) else (x, lb)
                    nxt = min((k["line"] for k in info["stats"][up] if k["line"] > keep["line"]), default=None)
                    moved = line_leg(up, info["stats"][up], rows.get(up, []), a, None, nxt) if nxt is not None else None
                    if not moved:
                        continue
                    la, lb = (la, moved) if up == y else (moved, lb)
                r, n = scan.nhl_r(d, p, x, la["line"], y, lb["line"])
                if r is None or r < a.nhl_pair_r:
                    continue
                last = info["name"].split()[-1]
                ls = [dict(L, yes=True, text=f"{last} {nhl_text(s_, L['line'])}") for s_, L in ((x, la), (y, lb))]
                j = sgp.joint(r, ls[0]["p"], ls[1]["p"])
                out.append({"key": ",".join(f"{L['id']}:yes" for L in ls), "tier": 1, "player": info["name"], "id": p["athlete_id"],
                            "team": p.get("team_abbr") or info.get("team") or "", "starts": info["starts"], "legs": ls, "kind": "own",
                            "label": " · ".join(L["text"] for L in ls), "r": r, "j": j, "forced": False, "games": n,
                            "devig_r": sgp.devig_r(j, ls[0]["p"], ls[1]["p"]), "book": "kalshi", "event": info["game"],
                            "rough": any(L["width"] > a.max_spread + 1e-9 for L in ls), "legs_x": 1 / (ls[0]["p"] * ls[1]["p"])})
    out = nhl_fair_cap(out, a)
    out.sort(key=lambda c: -c["j"] * c["legs_x"])
    print(f"NHL one skater's two stats: {len(out)} slips", file=sys.stderr)
    return out


def nhl_board(a, kinds=("own", "mates", "lines", "games")):
    """Every NHL slip, the same on every book (Max, 12-8: "Just do lines for nhl", "cut off FV at +700 ... All
    books"): a skater's own two stats (nhl_own_candidates), two linemates (nhl_candidates: on one line or pair, and
    tonight's lines), a skater with a game line and the game's lines with each other (nhlline_candidates). kinds:
    which of the four ("lines" the skater with a game line, "games" the game's lines). ([slip], the teammates file)."""
    NHL_READ.clear()   # this pass's books only (the teammates' read, which the game lines' takes again)
    out, M = [], None
    if "mates" in kinds:
        out, M = nhl_candidates(a)
    if "own" in kinds:
        try:
            out = nhl_own_candidates(a) + out
        except (SystemExit, Exception) as e:  # noqa: BLE001  the other slips still go
            print(f"NHL one skater's pairs were not built ({type(e).__name__}: {e})", file=sys.stderr)
    if {"lines", "games"} & set(kinds) and getattr(a, "nhl_lines", True):
        try:
            got = nhlline_candidates(a)
            out += [c for c in got if ("games" if c["kind"] == "game" else "lines") in kinds]
        except (SystemExit, Exception) as e:  # noqa: BLE001  the teammates' slips still go
            print(f"NHL game lines were not read ({type(e).__name__}: {e})", file=sys.stderr)
    if M is None:
        M = json.load(open(scan.NHL_MATES))
    return out, M


LINE_SERIES = {"KXNBASPREAD": "cover", "KXNBATOTAL": "tot", "KXNBATEAMTOTAL": "tt", "KXNBA1HSPREAD": "h1cover",
               "KXNBA1HTOTAL": "h1tot"}
LINE_NOVIG = {"SPREAD": "cover", "TOTAL": "tot", "TEAM_TOTAL": "tt", "SPREAD_1H": "h1cover", "TOTAL_1H": "h1tot"}
LINE_STATS = dict(SERIES, KXNBAPRA="pra")
NEAR_EVEN = 0.13      # a leg of a prop + line slip is within this of 50%: the r's are measured at about the median


def nbaline_candidates(a):
    """NBA prop + game line (--league nbaline): a player's milestone with a
    game line on the side that goes with it, and his Under (No on the same
    milestone) with the other side. The lines: his team covering, his team's
    total, the other team's total, the game total, the first half's spread
    and total (--team-lines). The r is scan.nba_prop_r's: league-wide for a
    player with that line on a team with tonight's spread, less one standard
    error; asked where the fitted |r| is at least --line-r, and each player's
    --per highest pairings, as on the Novig NBA Team board.

    Kalshi lists "X wins by over 7.5", "Over 231.5" and "X over 110.5": the
    other team covering and an Under are No legs on those markets. Every leg
    is priced like a prop leg: the tighter of Novig's book on the same line
    and Kalshi's own, and it sits within 13 points of 50%."""
    T = json.load(open(scan.NBA_LINES))
    d, by = sgp.load()
    key = {novig.norm(n): p for n, p in by.items()}
    # This book's game lines, each side priced by game_lines.price (game_legs: the NBA game-line board's rule, Novig's
    # Team board's before 12-8; Max, 12-8: "Make everything consistent"). Until 12-8 a leg here was the tighter of
    # Novig's book and this one's.
    games = {}
    for code, x in game_legs(a).items():
        teams = {x["away"], x["home"]}
        games[code] = dict(x, teams=teams, fav=x["fav"])

    def line_leg(g, kind, team, yes):
        """The game-line leg nearest even money (inside NEAR_EVEN): team covering (or its total going Over) when yes,
        the Under when not. kind: cover, tt, tot, h1cover, h1tot."""
        opts = []
        for stat, about, _, L in g["priced"]:
            if stat != kind or abs(L["p"] - 0.5) > NEAR_EVEN:
                continue
            if kind.endswith("cover"):
                if about != team:
                    continue
            elif (kind == "tt" and about != team) or L["yes"] != yes:
                continue
            opts.append(L)
        return dict(min(opts, key=lambda L: abs(L["p"] - 0.5) + L["width"])) if opts else None

    board = kalshi_props(a.before, LINE_STATS)
    markets = novig.fetch("NBA", scan.NBA_TEAM_STATS)
    # The best players' builds (nba_builds: star_spread, star_total; Max, 12-4: "Spread with best player", "Total with
    # best players", each team's best by tonight's points line): his points or PRA with his team's spread (the top
    # scorer), or with the game total or his team's total (the top two), where the line data's |r| is at least
    # nba_builds.STAR_R. Until 12-4 this board took any player at --line-r, his --per best pairings.
    seen = []
    for nm, info in board.items():
        p, g = key.get(nm), games.get(info["game"])
        info = dict(info, team=PROP_TEAM(info["team"]))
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
    builds = (("star_spread", nba_builds.STAR_SPREAD_N, ("cover",)), ("star_total", nba_builds.STAR_TOTAL_N, ("over", "tt")))
    out = []
    for p, info, g, rows, _ in seen:
        me = info["team"]
        them = next(t for t in g["teams"] if t != me)
        my_spread = -g["spread"] if me == g["fav"] else g["spread"]
        for build, n_best, evs in builds:
            if p["athlete_id"] not in best[n_best].get((info["game"], me), []):
                continue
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
                avg = scan.nba_role(stat, {"line": la["line"], "fo": la["p"]})
                for ev in evs:
                    _, kind, whose = scan.NBA_PROP_LINES[ev]
                    fit, r, games_n = scan.nba_prop_r(T, stat, avg, ev, my_spread)
                    if fit is None or not r or abs(fit) < nba_builds.STAR_R:
                        continue
                    team = them if whose == "theirs" else me
                    for over in (1, -1):   # his Over with the side that goes with it, his Under with the other
                        way = over if r > 0 else -over
                        lb = line_leg(g, kind, team if way > 0 or not kind.endswith("cover") else next(t for t in g["teams"] if t != team), way > 0)
                        if not lb:
                            continue
                        lp, rr = la if over > 0 else lu, abs(r)
                        j = sgp.joint(rr, lp["p"], lb["p"])
                        out.append({"key": f"{lp['id']}:{'y' if lp['yes'] else 'n'},{lb['id']}:{'y' if lb['yes'] else 'n'}", "tier": 1,
                                    "player": p["name"], "id": p["athlete_id"], "team": me, "starts": g["starts"],
                                    "legs": [dict(lp), dict(lb)], "label": f"{lp['text']} · {lb['text']}", "r": rr, "j": j, "forced": False,
                                    "devig_r": sgp.devig_r(j, lp["p"], lb["p"]), "book": "kalshi", "event": info["game"], "kind": ev,
                                    "line": ev, "role": True, "spread": my_spread, "fit_r": abs(fit), "games": games_n, "build": build,
                                    "rough": any(L["width"] > a.max_spread + 1e-9 for L in (lp, lb)), "legs_x": 1 / (lp["p"] * lb["p"])})
    out.sort(key=lambda c: (c["starts"], -c["r"]))
    return (out[:a.max] if a.max else out), d


# Soccer (--league soccer; Max, 11-29: build the soccer probe). Novig's league -> the start of Kalshi's
# series for it: KXEPLGAME, KXEPLTCORNERS, KXEPLTOTAL. Kalshi lists team corners for the EPL and
# La Liga only (11-29); a league with none costs one read and gives no slip.
SOCCER_KX = {"EPL": "KXEPL", "La Liga": "KXLALIGA", "Serie A": "KXSERIEA", "Bundesliga": "KXBUNDESLIGA", "Ligue 1": "KXLIGUE1",
             "Champions League": "KXUCL", "MLS": "KXMLS", "Liga MX": "KXLIGAMX"}
SOCCER_KICK_S = 90 * 60   # Kalshi's kickoff (a game market's occurrence_datetime less TIP_S) is within this of Pinnacle's
SOCCER_SEEN = {}          # what the last soccer pass read, for --dry and for the reason an empty pass gives


def soccer_rows(a, pin):
    """This book's soccer matches for the shared builder (soccer_candidates), each matched to Pinnacle's game.
    Kalshi's here; scan.py puts Novig's in its place (scan.novig_soccer_rows). A match:
      {"lg", "code", "teams": {t: name}, "start" (seconds), "pg": Pinnacle's game, "side": {t: "home" | "away"},
       "win": {t: leg}, "crn": {t: {line: {"over": leg, "under": leg}}}, "tot": {line: leg (the Over)},
       "fields": what the book adds to each slip}
    A leg here is the book's part of it: "id", "_key" (the slip's key is these joined), "width", "book" (its words
    for the book's price), and whatever else the book keeps on a leg (Kalshi: "event", "yes", "nv")."""
    return kalshi_soccer_rows(a, pin)


def kalshi_soccer_rows(a, pin):
    """Kalshi's soccer matches with team-corners markets (soccer_rows). Kalshi lists "X wins" (3-way: a draw loses),
    "X: 6+ corners" and "Over 2.5 goals scored": a win, a corners Over (6+ is Over 5.5) and a goals Over are Yes
    legs, a corners Under is No on the "N+" market. A match is Pinnacle's by kickoff and both names, and by its 3-way
    price being within OFF_BOOK of Kalshi's own book on each team to win. Novig is read only for its outcome ids,
    for its price on the same slip (novig_price): no fair value comes from it."""
    import pinnacle
    seen = SOCCER_SEEN
    rows, now = [], time.time()

    def book(m):
        try:
            return float(m["yes_bid_dollars"]), float(m["yes_ask_dollars"])
        except (KeyError, TypeError, ValueError):
            return 0.0, 1.0
    for lg, kx in SOCCER_KX.items():
        crn = _markets(kx + "TCORNERS")
        if not crn:
            continue
        seen["leagues"].append(lg)
        nv = {}      # Novig's event id -> its win, corners and goals markets (Max, 11-29: add Novig compare)
        try:
            for m in novig.catalog({"league": lg, "eventStatus": "OPEN_PREGAME", "marketType": "MONEYLINE_3_WAY_WIN,TOTAL,TEAM_TOTAL_CORNERS"}):
                if len(m.get("outcomes") or []) == 2:
                    nv.setdefault(m["eventId"], []).append(m)
        except Exception:
            nv = {}
        games = {}   # Kalshi's match code -> its teams, kickoff and markets
        for m in _markets(kx + "GAME"):
            code, tail = m["event_ticker"].split("-", 1)[1], m["ticker"].rsplit("-", 1)[-1]
            if tail == "TIE":
                continue
            g = games.setdefault(code, {"teams": {}, "win": {}, "crn": {}, "tot": {}, "start": None})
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
        for code, g in games.items():
            if len(g["teams"]) != 2 or not g["start"] or g["start"] <= now or (a.before and g["start"] * 1000 >= a.before):
                continue
            if not all(g["crn"].get(t) for t in g["teams"]):
                continue
            seen["corners"] += 1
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
            # The same match on Novig: kickoff and both names against Pinnacle's, one match only.
            nteam, nms, hits = {}, [], []   # Kalshi's team code -> Novig's win market for the team
            for ms in nv.values():
                ws = [m for m in ms if m["marketType"] == "MONEYLINE_3_WAY_WIN"]
                if len(ws) != 2 or abs(ws[0]["startsTs"] / 1000 - pg["start"]) > SOCCER_KICK_S:
                    continue
                nm = [m["description"].replace(" MONEYLINE_3_WAY_WIN", "") for m in ws]
                for i in (0, 1):
                    if pinnacle.alike(nm[i], pg[side[k0]]) + pinnacle.alike(nm[1 - i], pg[side[k1]]) >= 1.3:
                        hits.append((ms, {k0: ws[i], k1: ws[1 - i]}))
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

            def leg(m, yes, stat, x, t=None):
                bid, offer = book(m)
                return {"id": m["ticker"], "_key": f"{m['ticker']}:{'yes' if yes else 'no'}", "event": m["event_ticker"], "yes": yes,
                        "nv": nvid(stat, t, x, 0 if yes else 1), "width": offer - bid,
                        "book": f"Kalshi's book {bid if yes else 1 - offer:.2f} to {offer if yes else 1 - bid:.2f}"}
            rows.append({"lg": lg, "code": code, "teams": g["teams"], "start": g["start"], "pg": pg, "side": side,
                         "win": {t: leg(g["win"][t], True, "ml", 0.0, t) for t in g["teams"]},
                         "crn": {t: {x: {"over": leg(m, True, "crn", x, t), "under": leg(m, False, "crn", x, t)}
                                     for x, m in g["crn"][t].items()} for t in g["teams"]},
                         "tot": {x: leg(m, True, "tot", x) for x, m in g["tot"].items()},
                         "fields": {"book": "kalshi", "event": code,
                                    "url": f"https://kalshi.com/markets/{kx.lower()}game/game/{kx.lower()}game-{code.lower()}"}})
    return rows


def soccer_candidates(a):
    """Soccer (--league soccer; Max, 11-29: build the soccer probe), one builder for every book that lists the
    legs (Novig and Kalshi, 12-8: "Novig and Kalshi both have soccer"). The book's matches come from soccer_rows.
    Per match: favourite to win + his corners Under + the underdog's corners Over, alone and with goals Over 1.5
    and Over 2.5; in a close game (scan.SOCCER_DOG_MIN) the mirror, underdog to win + the favourite's corners Over
    + the underdog's Under. Each three-leg slip is asked again with a corner leg moved one line either way, where
    the book lists that line and Pinnacle prices it (--no-alts: not). A team's corners line is the one nearest 50/50
    among the lines the book lists and Pinnacle prices. Every leg's fair value is Pinnacle's no-vig price on that
    line (pinnacle.board), never a book's own: a match Pinnacle doesn't list, or a corners line it doesn't price, is
    not asked. The joint is the copula at the pair r's measured by strength of favourite, times the shape's scale
    (soccer_corner_correlations.json)."""
    try:
        import pinnacle
        fv_at = time.time()   # when the fair values were read, here (Pinnacle's); kept on each row for place
        pin = pinnacle.board()
    except Exception as e:
        raise SystemExit(f"Pinnacle didn't answer ({type(e).__name__}): soccer fair values are Pinnacle's only, so nothing was priced")
    bands = scan.SOCCER_R.get("by_fav") or []
    if not bands:
        raise SystemExit("soccer_corner_correlations.json could not be read: no soccer slip is priced without it")
    SOCCER_SEEN.update(leagues=[], corners=0, matched=0, lined=0)
    out, alts, seen_alt = [], [], set()
    for g in soccer_rows(a, pin):
        pg, side, names = g["pg"], g["side"], g["teams"]
        fav, dog = sorted(names, key=lambda t: -pg["ml"][side[t]][0])

        def sharp(t, x, way):
            return pg["corners"].get((side[t], x), {}).get(way)

        def line(t):
            """The team's corners line nearest 50/50 among those the book lists and Pinnacle prices."""
            both = [x for x in g["crn"][t] if sharp(t, x, "over")]
            return min(both, key=lambda x: abs(sharp(t, x, "over")[0] - 0.5)) if both else None
        fl, dl = line(fav), line(dog)
        if fl is None or dl is None:
            continue
        SOCCER_SEEN["lined"] += 1

        def L(sk, stat, way, x, text, sh):
            return dict({k: v for k, v in sk.items() if k != "book"}, stat=stat, side=way, line=x, p=sh[0],
                        fair=sgp.american(sh[0]), text=text, sharp=True, src="pinnacle",
                        books=f"Pinnacle {sh[1]:+d}, {sk['book']}")

        def win(t):
            return L(g["win"][t], "ml", "over", 0.0, f"{names[t]} win", pg["ml"][side[t]])

        def corners(t, x, way):
            return L(g["crn"][t][x][way], "crn", way, x, f"{names[t]} {'O' if way == 'over' else 'U'}{x} corners", sharp(t, x, way))
        base = [win(fav), corners(fav, fl, "under"), corners(dog, dl, "over")]
        band = next((b for b in bands if b["fav"][0] <= base[0]["p"] < b["fav"][1] + 1e-9), None)
        if not band:
            continue
        r = band["r"]

        def slip(shape, legs, goals=None, alt=None):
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
            c = dict(g["fields"], key=",".join(x["_key"] for x in legs), tier=5, player=f"{names[fav]} v {names[dog]}",
                     id=g["code"], team=g["lg"], starts=g["start"] * 1000,
                     legs=[{k: v for k, v in x.items() if k != "_key"} for x in legs], label=" · ".join(x["text"] for x in legs),
                     r=None, j=j, forced=False, devig_r=None, pair_rs=[round(v, 2) for v in prs.values()],
                     lift=j / unrelated, unrelated_x=1 / unrelated, legs_x=1 / unrelated, sharp=len(legs),
                     rough=False, kind=name, fv_at=fv_at)
            if alt:
                c.update(alt=alt["key"], alt_of=alt["label"])
            return c

        def moved(shape, legs, c, spots):
            """c again with one corner leg moved a line each way (one easier, one harder), where the book lists the
            line and Pinnacle prices it, and the leg's chance stays inside scan.ALT_P: [(index in legs, team, way)]."""
            for k, t, way in spots:
                x0, p0, v = legs[k]["line"], legs[k]["p"], []
                for x in g["crn"][t]:
                    if x != x0 and sharp(t, x, way):
                        y = corners(t, x, way)
                        if scan.ALT_P[0] <= y["p"] <= scan.ALT_P[1]:
                            v.append(y)
                near = lambda xs: [min(xs, key=lambda y: abs(y["line"] - x0))] if xs else []   # noqa: E731
                for y in near([y for y in v if y["p"] > p0]) + near([y for y in v if y["p"] < p0]):
                    s = slip(shape, [y if n == k else z for n, z in enumerate(legs)], alt=c)
                    if s["key"] not in seen_alt:
                        seen_alt.add(s["key"])
                        alts.append(s)
        c = slip("fav", base)
        out.append(c)
        if getattr(a, "alts", True):
            moved("fav", base, c, [(1, fav, "under"), (2, dog, "over")])
        for x in ("1.5", "2.5"):
            m, sh = g["tot"].get(float(x)), pg["goals"].get(float(x), {}).get("over")
            if m and sh:
                out.append(slip("fav", [base[0], L(m, "tot", "over", float(x), f"Over {x}", sh)] + base[1:], goals=x))
        # The mirror (Max, 11-16): a favourite who is behind piles up corners. Close games only (Max, 11-20).
        dw = win(dog)
        if dw["p"] >= scan.SOCCER_DOG_MIN:
            mirror = [dw, corners(fav, fl, "over"), corners(dog, dl, "under")]
            c = slip("dog", mirror)
            out.append(c)
            if getattr(a, "alts", True):
                moved("dog", mirror, c, [(1, fav, "over"), (2, dog, "under")])
    out = out[:a.max] if a.max else out
    keys = {c["key"] for c in out}
    return (out + [v for v in alts if v["alt"] in keys and v["key"] not in keys],
            {"generated_at": scan.SOCCER_R.get("generated_at") or time.strftime("%Y-%m-%d", time.gmtime())})


TOO_GOOD = 1.0        # a slip Kalshi's makers price at over twice our fair payout: their fair value says ours is wrong (too_good)


def too_good(ev, x):
    """Why a slip is not shown or bought when Kalshi's answer is more than TOO_GOOD above fair, else
    None. A maker's quote is Kalshi's own fair value for the combo: 11-29, 15.14x on a slip we had
    at 3.28x was the makers pricing another game, not a +361% play. On every Kalshi board."""
    if ev > TOO_GOOD:
        return f"not a play: Kalshi pays {x:.2f}x, {ev:+.0%} against our fair value. Its makers price this slip so far from ours that our fair value is wrong"
    return None


def flag_too_good(c, book="Kalshi"):
    """A slip over TOO_GOOD stays on the board (Max, 12-4: "Don't drop any over 100%. Fix that in scanner"), marked
    with why it may be a wrong fair value (row["too_good"]; the page shows a warning). The Bet button still refuses it."""
    why = too_good(c["ev"], c["slip_x"])
    if why:
        c["too_good"] = why.replace("Kalshi", book).replace("not a play: ", "Check before betting: ").replace("our fair value is wrong", "our fair value may be wrong")
    else:
        c.pop("too_good", None)
    return c


OFF_BOOK = 0.10       # a leg's fair value this far outside Kalshi's own bid and ask is not that market's (kalshi_check)


def kalshi_check(c):
    """Is each leg the market its fair value was read for? A college slip's fair values are Novig's,
    put on a Kalshi market by matching the two sites' games (cfb_candidates), and a wrong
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


UNREAD = object()   # position(): the account could not be read. Not the same as holding nothing.


def position(ticker):
    """(contracts held on the market, negative on the No side; dollars in), (None, None) when the account
    holds none, or (UNREAD, None) when Kalshi did not answer the read (an error, a refusal, no answer):
    a bet is told from what was already held by this number, so "could not read" must not pass for "none"."""
    try:
        st, d = call("GET", "/portfolio/positions", query={"ticker": ticker, "limit": 10})
    except Refused:
        return UNREAD, None
    if st != 200 or not isinstance(d, dict):
        return UNREAD, None
    for m in d.get("market_positions") or []:
        if m.get("ticker") == ticker:
            try:
                return (float(m.get("position_fp") if m.get("position_fp") is not None else m.get("position") or 0),
                        float(m.get("market_exposure_dollars") or 0) or None)
            except (TypeError, ValueError):
                pass
    return None, None


# Every request for quote hides who sent it (Max, 12-4: "Add that for all our scans. The hide quote thing"). A maker
# sees each request's rfq_creator_id, the sender's public communications ID, the same on every slip, so a maker can
# tell our requests apart and stop answering them. With obscure_creator_id (Kalshi docs, Create RFQ) other users see
# one shared placeholder for every hidden sender instead, until a quote executes: a bet we make shows our ID to
# that maker, as before. Accepting a quote does not show it. One flag a run: turned off if Kalshi refuses the field.
# Off unless KALSHI_HIDE_ID=1 (Max, 12-4, an hour later: "It seems like every bet is bad now?? Did that change
# something"): after it went on, no Kalshi slip was above fair. Makers may price a sender they can't see worse than
# one they know. Not proven: turned off to see whether prices come back.
OBSCURE = [os.environ.get("KALSHI_HIDE_ID") == "1"]


def open_rfq(ticker, stake, older=0):
    """(status, body) of a new request for quote on the combo. Kalshi allows the
    account one open request a market and answers 409 already_exists while an
    earlier one stands, which is forever when its delete never ran (Max, 11-30:
    Doncic, "Bet $29" refused five minutes after the last rescan). The account's
    own open requests on the market are then withdrawn and the request made once
    more. `older` spares requests younger than that many seconds: a scan must
    not withdraw the one a bet is waiting on."""
    body = {"market_ticker": ticker, "rest_remainder": False, "target_cost_dollars": f"{stake:.2f}"}
    if OBSCURE[0]:
        body["obscure_creator_id"] = True
    st, d = call("POST", "/communications/rfqs", body)
    if st == 400 and OBSCURE[0] and "obscure" in json.dumps(d).lower():
        # Kalshi refused the field itself: asked without it from here on, so no slip goes unpriced over it.
        OBSCURE[0] = False
        body.pop("obscure_creator_id", None)
        st, d = call("POST", "/communications/rfqs", body)
    if st != 409:
        return st, d
    _, lst = call("GET", "/communications/rfqs", query={"market_ticker": ticker, "status": "open", "user_filter": "self", "limit": 100})
    gone = 0
    for r in lst.get("rfqs") or []:
        if r.get("market_ticker") != ticker or r.get("status", "open") != "open" or not r.get("id"):
            continue
        if older:
            try:
                made = datetime.datetime.fromisoformat(str(r.get("created_ts")).replace("Z", "+00:00"))
                if (datetime.datetime.now(datetime.timezone.utc) - made).total_seconds() < older:
                    continue
            except (ValueError, TypeError):
                continue
        call("DELETE", f"/communications/rfqs/{r['id']}")
        gone += 1
    return call("POST", "/communications/rfqs", body) if gone else (st, d)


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
    return os.path.join(d, f"{BOOK_OF_EV}_speed.{ACCOUNT}.json" if ACCOUNT else f"{BOOK_OF_EV}_speed.json")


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


def shard_game(c):
    """A slip's game, the same on every board and book: its start (ms) and its game's id (a Kalshi event ticker
    without its series, KXNBAPTS-25DEC03LALBOS -> 25DEC03LALBOS; a Polymarket game's slug)."""
    ev = str(c.get("event") or next((L.get("event") for L in c.get("legs") or [] if L.get("event")), "") or "")
    if ev.upper().startswith("KX") and "-" in ev:
        ev = ev.split("-", 1)[1]
    return f"{int(c.get('starts') or 0)}|{ev or c.get('id') or c.get('player') or ''}"


def nba_queue(a, cands, book, emit):
    """The NBA scan's one queue (ONE_BOARD): every build's slips ranked best expected value first and cut at the
    scan's allowance (nba_builds.rank: --allow, of which --new-max never asked on this book), then asked a player
    at once, the soonest game first, as before. Says what each build got on stderr and in a "builds" event."""
    seen_ev = {} if a.dry and getattr(a, "no_record", False) else None
    kept, counts = nba_builds.rank(book, cands, a.allow, a.new_max, seen_ev)
    print("builds (asked / built): " + ", ".join(f"{b} {k}/{n}" for b, (k, n) in counts.items()), file=sys.stderr)
    emit({"type": "builds", "counts": counts})
    first, tip = {}, {}
    for i, c in enumerate(kept):
        first.setdefault(c["id"], i)
        tip[c["id"]] = min(tip.get(c["id"], float("inf")), c.get("starts") or float("inf"))
    return sorted(kept, key=lambda c: (tip[c["id"]], first[c["id"]]))


# Every part of a split pass built the whole slate before cutting it to its own games: the same 2 to 3 minutes of work
# once a key, all at the same time (Max, 12-6: "Don't rebuild the slate"). On 12-6 the server's CPU went past its 8
# cores during a Fetch, the page stalled for seconds at a time, and three of the five parts built the slate only to get
# no game. Now part 1 builds it and writes it beside the shard lists (shard_<id>_slate.pkl, pickled so every slip comes
# back as it was built); the other parts wait for it and read it. A part 1 that ends with "nothing to ask" ends the
# others the same way. One that fails, or a slate that doesn't come within SLATE_WAIT_S, and a part builds its own, as
# before. seen: the dicts the build fills that the pass reads after it (SEEN, for the reason an empty pass gives).
SLATE_WAIT_S = 480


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
        put({"ok": got, "seen": [dict(x) for x in seen]})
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
            return obj["ok"]
        if obj.get("exit"):
            raise SystemExit(obj["exit"])
        break   # part 1 failed (or ended with no message): this part builds its own
    print("slate not read from part 1: built here", file=sys.stderr, flush=True)
    return build_fn()


def shard_args(ap):
    ap.add_argument("--shard", default=None, metavar="I/N", help="ask only this pass's share of the games: the I-th of N (server.js: the Kalshi group)")
    ap.add_argument("--shard-id", default=None, help="the token the N passes of one Fetch share")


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
    try:
        tmp = path_of(i) + f".{os.getpid()}"
        with open(tmp, "w") as h:
            json.dump({"games": mine, "speed": shard_speed()}, h)   # its games, and how fast its key asks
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
        # Each game, the biggest first, to the part that would be done with it soonest at its speed, among the parts
        # that listed it (a game one part's slate read late is not given to a part that has no slips for it, which
        # would leave it unasked). All at one speed: the part with the fewest slips so far, as before.
        load, owner = [0] * n, {}
        for g, cnt in sorted(games.items(), key=lambda x: (-x[1], x[0])):
            have = [k - 1 for k in range(1, n + 1) if g in of[k]] or list(range(n))
            j = min(have, key=lambda x: ((load[x] + cnt) / speed[x], load[x], x))
            owner[g] = j + 1
            load[j] += cnt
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
    ck = "|".join(f"{m['market_ticker']}:{m['side']}" for m in body["selected_markets"])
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
    # (COMBO_URL; Max, 11-30: why does the link not build a Kalshi play). Kept on the row for the page's
    # link and the Discord message's; a row priced before this has none and links to the game's page.
    c["combo"] = ticker
    TIMES["combo"] += time.time() - t_
    t_ = time.time()
    st, d = open_rfq(ticker, a.stake, older=60)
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
    # Each maker's price, best first (Max, 12-4: "I don't see order listed out"): what $1 pays at it after the fee.
    c["quotes"] = sorted((round(slip_x(1 - nb), 4) for nb in who.values()), reverse=True)
    return 1 - best, None


def novig_price(c):
    """Novig's price for the same slip, as a second opinion beside Kalshi's:
    c["novig_x"] (what its slip pays after its parlay fee) and c["novig_ev"]
    at this row's fair value. Asked only where Novig lists every leg on the
    same line; one keyless Novig quote. Returns "priced", "refused" (Novig
    lists a leg on another line, or will not price the slip) or "lost" (rate
    limited or unreachable: worth asking again)."""
    c.pop("novig_x", None)
    c.pop("novig_ev", None)
    ids = [L.get("nv") for L in c["legs"]]
    if not all(ids):
        return "refused"
    try:
        q, why = novig.parlay(ids)
        x = novig.slip_multiplier(q) if q else None
    except Exception:  # noqa: BLE001  an answer from Novig that is not a quote (no "price", not JSON): the row has no Novig price
        return "lost"  # and neither the pass nor its Novig thread ends on it
    if x:
        c["novig_x"] = x
        c["novig_ev"] = c["j"] * x - 1
        return "priced"
    return "lost" if str(why).startswith(("rate limited", "429", "5")) else "refused"


def slip_x(p):
    """What $1 pays on a Yes bought at p a contract: 1 / (price + fee)."""
    return 1 / (p + FEE * p * (1 - p))


def finish(c, yes, unit, kelly):
    p, dec = sgp.prob(sgp.american(c["j"])), slip_x(yes)
    b = dec - 1
    qk = max(0.0, (p * b - (1 - p)) / b) * kelly * 100
    c.update(fair=sgp.american(c["j"]), fair_x=1 / p, quote=yes, raw_x=1 / yes, slip_x=dec, slip=sgp.american(1 / dec),
             ev=p * dec - 1, qk=qk, wager=qk * unit, at=time.time())
    return c


HELD_S = 20 * 60     # how long after it was priced a row's leg may keep its fair value when no book on it is tight any more


def kalshi_now(ticker, m):
    """(bid, ask, size) of a Kalshi market as it is now: off the live feed (kalshi_live.py) while it is fresh, else
    off `m`, the market as REST read it (size None where it isn't there). The refresh and the Bet read the book
    the feed has, a second old, where the REST read can be seconds older (Max, 12-5: "What if we just updated
    every FV every 1 minute?")."""
    got = scan.live_books.book("kalshi", ticker)
    if got:
        return got
    bid, ask = float(m["yes_bid_dollars"]), float(m["yes_ask_dollars"])
    try:
        size = min(float(m["yes_bid_size_fp"]), float(m["yes_ask_size_fp"]))
    except (KeyError, TypeError, ValueError):
        size = None
    return bid, ask, size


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
        # An NFL or NHL prop: Novig's book on the same line (and the sportsbooks), by the pass's own rule
        # (both_books: scan.two_books, which leaves a wide Kalshi book out). It used to be held 20 minutes and
        # then fail, though Novig's book had priced it on the pass (12-5: "Make it all tight under the hood").
        bid, offer, _ = kalshi_now(L.get("id"), m)
        p, width, src, note, no = both_books(c, i, L, m, bid, offer, a, memo)
        if src == "kalshi" and not (0 < bid < offer < 1 and offer - bid <= a.kalshi_spread + 1e-9):
            # both_books' Kalshi-alone answer: no tight book on any exchange (a tight Kalshi book off the feed is one)
            return f"{text} has no tight book on Kalshi right now, and Novig has none to price it from"
        p = p if L.get("yes", True) else no
        L.update(p=p, fair=sgp.american(p), width=width, src=src, read_at=time.time())
        L.pop("sharp", None)
        if note:
            L["sharp"] = note
        return None
    if a.league not in NBA_PLAYER_BOARDS or stat not in LINE_STATS.values() and stat not in NEST_SERIES.values() and stat not in price.STOCKS and stat != "dd":
        return f"{text} has no tight book on Kalshi right now: press Fetch"
    names = c["player"].split(" + ")
    name = names[i] if c.get("kind") in ("mates", "feed") and i < len(names) else names[0]
    if "by" not in memo:
        memo["by"] = {novig.norm(n): p for n, p in sgp.load()[1].items()}
    if stat not in memo:
        memo[stat] = novig.fetch("NBA", (stat,))
    rows = novig_game(novig.ladder(memo[stat], name)[1], c)   # his game on Novig must be this row's
    bid, ask, size = kalshi_now(L["id"], m)
    k = {"line": L["line"], "ticker": L["id"], "event": L["event"], "size": size, "who": (name, stat, L["line"]),
         "bid": bid, "ask": ask, "book": "kalshi", "sport": "nba"}
    who = memo["by"].get(novig.norm(name)) if stat in SERIES.values() and a.league != "nbaline" else None
    n = pick_leg(stat, [k], rows.get(stat, []), a, who)
    if not n:
        return f"{text} has no tight book on Kalshi right now, and Novig has none to price it from"
    p = n["p"] if L.get("yes", True) else no_p(n)
    L.update(p=p, fair=sgp.american(p), width=n["width"], src=n["src"], read_at=time.time())
    L.pop("from", None)
    L.pop("sharp", None)
    if n.get("sharp"):
        L["sharp"] = n["sharp"]
    if n.get("from") is not None:
        L["from"] = n["from"]
        c["model"] = True
    return None


NOVIG_LEAGUE = {"nba": "NBA", "nfl": "NFL"}   # sharp.league_of(stat) -> Novig's league


def line_books(L, bid, offer, a, memo, yes=True):
    """A game-line leg (a spread, total, team total or moneyline) read again as a pass reads it (nfl_games,
    nba_game_rows' pricing): Novig's book on the leg's own outcome (L["nv"], two_way: each side its own worst
    case) where it is inside --max-spread, the exchange's (bid, offer: the Yes market's) where it is inside
    --kalshi-spread, the tighter of the two, or their average where the widths are within a cent. A No leg is
    the No's own fair value. (chance, width, src) or None where neither book is tight. Kalshi's and
    Polymarket's refresh and Bet used to read the exchange's book alone, and hold or fail where it was wide,
    though the pass had priced the leg off Novig (12-5, Max: "Make it all tight under the hood")."""
    lg = "NFL" if str(a.league).startswith("nfl") else "NBA" if str(a.league).startswith("nba") else "NHL" if str(a.league).startswith("nhl") else None
    books = []
    if lg and L.get("nv"):
        if ("outcomes", lg) not in memo:
            try:
                memo[("outcomes", lg)] = scan.open_outcomes(lg)
            except (SystemExit, Exception) as e:  # noqa: BLE001  Novig unread: the exchange's book alone
                print(f"Novig's game lines were not read for the refresh ({e})", file=sys.stderr)
                memo[("outcomes", lg)] = {}
        hit = memo[("outcomes", lg)].get(L["nv"])
        t = scan.two_way(hit[0]) if hit else None
        if t and t["spread"] <= a.max_spread + 1e-9:
            books.append((t["spread"], t["p"][hit[1]], "novig"))
    if 0 < bid < offer < 1 and offer - bid <= a.kalshi_spread + 1e-9:
        books.append((offer - bid, sgp.devig_worst(offer, 1 - bid)[0 if yes else 1], "kalshi"))
    if not books:
        return None
    width, p, src = min(books)
    if len(books) == 2 and abs(books[0][0] - books[1][0]) <= 0.01 + 1e-9:
        width, p, src = max(books)[0], (books[0][1] + books[1][1]) / 2, "both"
    return p, width, src


def is_line(L):
    """A game-line leg (not a player's prop): what line_books reads."""
    return L.get("stat") not in novig.ALL_TYPES and L.get("stat") != "dd" and L.get("stat") not in price.STOCKS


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
    if ("where", a.league) not in memo:
        memo[("where", a.league)] = scan.open_outcomes(a.league)
    where = memo[("where", a.league)]
    old, n = [L["p"] for L in c["legs"]], 0
    for i, L in enumerate(c["legs"]):
        if L.get("src") == "pinnacle" or L.get("sharp") is True or not L.get("nv"):
            continue
        if L["nv"] not in where:
            return "a leg is no longer open on Novig (the game has started or the line closed)"
        m, k = where[L["nv"]]
        t = scan.two_way(m)
        if not t or t["spread"] > max(a.max_spread, L.get("width") or 0) + 1e-9:
            continue   # no tight book now: its fair value stands (Novig's own refresh keeps it too)
        L.update(p=t["p"][k], fair=sgp.american(t["p"][k]), width=t["spread"], src="novig", read_at=time.time())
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
        else:
            c["j"] = min(c["j"] * math.prod(new) / math.prod(old), min(new))
        c["legs_x"] = 1 / math.prod(new)
    return None


def both_books(c, i, L, m, bid, offer, a, memo):
    """A refreshed leg with a tight Kalshi book, priced as a pass prices it: (chance of the Over, width,
    src, the sportsbooks' note). Max, 12-3: Rattler 2+ passing TDs + Olave's touchdown read +9.7% on the
    pass and -0.5% on its refresh with Kalshi's price unchanged. The pass had priced each leg off the
    tighter of Novig's book and Kalshi's (pick_leg), the refresh and the Bet button off Kalshi's alone,
    (returned fifth: the chance of the leg's other side, for a No leg)
    so one slip had two fair values. Now both go through scan.two_books: Novig's book on the same line
    (read once a stat, kept in memo), Kalshi's as it is now, and the sportsbooks' two-way price
    (sharp.blend). A leg Novig has no market type for (a game line) is Kalshi's book, as it was."""
    live = scan.live_books.book("kalshi", L["id"]) if L.get("id") else None
    if live:   # Kalshi's book off its live feed while it is fresh, else as REST read it (bid, offer and m)
        bid, offer, size = live
    else:
        try:
            size = min(float(m["yes_bid_size_fp"]), float(m["yes_ask_size_fp"]))
        except (KeyError, TypeError, ValueError):
            size = None
    alone = sgp.devig_worst(offer, 1 - bid)
    alone = (alone[0], offer - bid, "kalshi", None, alone[1])   # each side its own worst case (pick_leg)
    stat = L.get("stat")
    import sharp
    lg = "NHL" if a.league == "nhl" else NOVIG_LEAGUE.get(sharp.league_of(stat) or ("nba" if stat in price.STOCKS or stat == "dd" else ""))
    if not lg or stat not in novig.ALL_TYPES or L.get("line") is None or a.league in OUTSIDE:
        return alone
    name = (m.get("yes_sub_title") or "").rsplit(":", 1)[0].strip()   # the leg's own player, as kalshi_props reads him
    if not name:
        return alone
    try:
        if (lg, stat) not in memo:
            memo[(lg, stat)] = novig.fetch(lg, (stat,))
        lad = scan.nhl_ladder if lg == "NHL" else novig.ladder   # an NHL name through NHL_ALIAS, as on the pass
        rows = novig_game(lad(memo[(lg, stat)], name)[1], c)   # his game on Novig must be this row's
    except (SystemExit, Exception) as e:  # noqa: BLE001  Novig unread: Kalshi's book and the sportsbooks
        print(f"Novig's book was not read for the refresh ({e})", file=sys.stderr)
        rows = {}
    nv = next((r for r in rows.get(stat, []) if r["line"] == L["line"]), None)
    # Novig's book, Kalshi's, Polymarket's off its live feed where it is up, then the sportsbooks (scan.two_books)
    b = scan.two_books(nv, bid, offer, a.max_spread, a.kalshi_spread, size, who=(name, stat, L["line"]),
                       kname="kalshi", sport=lg.lower())
    if not b:
        return alone
    note = scan.LAST["note"]
    # (chance, width, src, note, the other side's chance: its own worst-case fair value, as pick_leg's L["no"])
    return b[0], b[2], b[3], note, min(b[1], 1 - b[0])


def reprice(c, a, read=None, memo=None):
    """Re-read a row's NBA or NFL legs off Kalshi's own book and rebuild its
    fair value at the same r (see requote). An NBA prop with no tight Kalshi
    book is priced off Novig (novig_leg). None, or why it can't be done.
    `read`, a list, is given the place of each leg read off a book again
    (the others kept their fair value, held inside Kalshi's bid and ask);
    `memo`, a dict, keeps what novig_leg reads of Novig from one row to the next."""
    if a.league in COLLEGE:
        return college_again(c, a, read, memo)
    if NFL_Q1_SHAPE(c):   # NFL quarters and halves: both exchanges' books again, combined
        return q1_again(c, a)
    if a.league in OUTSIDE:
        return None
    _, d = call("GET", "/markets", query={"tickers": ",".join(L["id"] for L in c["legs"]), "limit": 10}, signed=False)
    book = {m["ticker"]: m for m in d.get("markets") or []}
    if any(L["id"] not in book or book[L["id"]].get("status") != "active" for L in c["legs"]):
        return "a leg is no longer open on Kalshi"
    old, memo = [L["p"] for L in c["legs"]], {} if memo is None else memo
    for i, L in enumerate(c["legs"]):
        try:   # off the live feed while it is fresh (kalshi_now), else as REST read it
            bid, offer, _ = kalshi_now(L["id"], book[L["id"]])
        except (KeyError, TypeError, ValueError):
            return "Kalshi's book on a leg could not be read"
        if c.get("hold"):
            # A Ladder row bet on Kalshi (server.js: the Ladder tab's Bet button): its legs' fair values are the
            # Novig scanner's (Novig's book, or modelled from the main line), and Kalshi's own book on a far
            # milestone is often one-sided. The fair value stands, under Kalshi's ask and over its bid where it has them.
            p = L["p"]
            p = min(p, offer) if 0 < offer < 1 else p
            p = max(p, bid) if 0 < bid < 1 else p
            L.update(p=p, fair=sgp.american(p))
            continue
        if L.get("from") is not None and 0 < bid < offer < 1:
            # A leg read off a higher Novig line (shift_leg) has no tight book of its own: its
            # fair value stands, held inside Kalshi's bid and ask as they are now.
            p = min(max(L["p"], bid), offer)
            L.update(p=p, fair=sgp.american(p))
            continue
        if is_line(L):
            got = line_books(L, bid, offer, a, memo, L.get("yes", True))
            if got:   # the pass's rule for a game line: Novig's book or Kalshi's, the tighter (line_books)
                if read is not None:
                    read.append(i)
                L.update(p=got[0], fair=sgp.american(got[0]), width=got[1], src=got[2], read_at=time.time())
                L.pop("sharp", None)
                continue
        if not (0 < bid < offer < 1 and offer - bid <= a.kalshi_spread + 1e-9):
            # No Kalshi book to price the leg from now. An NBA prop is priced as a pass would price it (novig_leg:
            # Novig's book on the line, or its main line shifted); with neither, an old fair value under a new
            # price is worse than no row.
            why = novig_leg(c, i, L, book[L["id"]], a, memo)
            # HELD_S runs from when this leg was last read off a book (read_at), not from the row's "at": finish()
            # renews that on every refresh, and a leg refreshed every few minutes was held with no end. A leg with
            # no read_at (a row from the pass, or from before legs carried one) is given the row's "at" as it is
            # now, the pass's or the last refresh that read it, and keeps it.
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
        if read is not None:
            read.append(i)
        p, width, src, note, no = both_books(c, i, L, book[L["id"]], bid, offer, a, memo)
        p = p if L.get("yes", True) else no   # a No leg: the other side of the same book
        L.update(p=p, fair=sgp.american(p), width=width, src=src, read_at=time.time())
        L.pop("sharp", None)
        if note:
            L["sharp"] = note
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
        elif len(new) == 3 and c.get("rs"):   # a three-leg board: the same three pair r's and the same cut (NBA's where the row carries none)
            c["j"] = scan.tri_safe(new, c["rs"]) * c.get("tri_fix", TRI_FIX)
        elif len(new) == 3 and c.get("hold") and math.prod(old) > 0:
            # A three-leg Ladder row carries no pair r's (server.js sends none: this was a KeyError): its chance
            # moves with its legs', as outside_fair scales a slip it has no r for, and is never above its least likely leg's.
            c["j"] = min(c["j"] * math.prod(new) / math.prod(old), min(new))
        elif len(new) == 3:
            return "this slip can't be priced again one at a time: press Fetch"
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


def novig_game(rows, info):
    """Novig's ladder for a player (novig.ladder's rows), or {} when the game it is read from is not the one
    Kalshi's markets are for. Each site gives a player's soonest game, and near tip-off those differ for a
    team on a back-to-back (Novig has closed tonight's and shows tomorrow's; Kalshi still lists tonight's):
    tomorrow's Novig prices would then be the fair values of tonight's Kalshi legs. Kalshi's start is worked
    out and Novig's is the clock's, so they are held to SAME_GAME_S of each other, not to the minute."""
    nv = next((r["starts"] for v in rows.values() for r in v if r.get("starts")), None)
    try:
        if nv and info.get("starts") and abs(float(nv) - float(info["starts"])) > SAME_GAME_S * 1000:
            return {}
    except (TypeError, ValueError):
        pass
    return rows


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


def under_way(c):
    """Is the row's game past its start ("starts", epoch ms)? A row with none is not held back."""
    try:
        return bool(c.get("starts")) and float(c["starts"]) <= time.time() * 1000
    except (TypeError, ValueError):
        return False


def refused_row(c, why, a):
    """A Bet press that bought nothing: {"error": why}, and with it the row as the press found it when its legs
    were read again (Max, 12-3: the row kept showing +9.7% and BET $115 under "not bet: ... -0.5%"). The price
    is the maker's answer the press turned down, else the row's own; the server puts the row on the board."""
    seen, fresh = c.pop("_seen", None), c.pop("_repriced", False)
    q = seen if seen is not None else c.get("quote")
    if not fresh or c.get("hold") or not (0 < (q or 0) < 1) or not (0 < (c.get("j") or 0) < 1):
        return {"error": why}
    return {"error": why, "row": finish(c, q, a.unit, a.kelly)}


def place(c, a, stake, min_x, min_ev):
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
                    x_ = slip_x(1 - best[0])
                    if x_ >= min_x - 1e-9 and sgp.prob(sgp.american(c["j"])) * x_ - 1 >= min_ev - 1e-9:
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
                why = too_good(p * x - 1, x)
                continue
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
    new Kalshi answer and EV, None), or (None, why). Every NBA or NFL leg is
    re-read off Kalshi's own book (inside --kalshi-spread) and the fair value
    rebuilt with the r that gave the row's joint; an NBA prop with no such book
    is priced off Novig as a pass would (novig_leg), and any other leg with none
    fails the refresh instead of keeping an old fair value. College legs keep
    theirs (priced off Novig; Kalshi's college books are too wide), and soccer legs theirs (Pinnacle's, as read on the pass)."""
    if started(c, a.league):
        return None, "not priced again: the game has started"
    why = reprice(c, a) or (kalshi_check(c) if a.league in OUTSIDE else None)
    if why:
        return None, why
    try:
        yes, why = ask(c, a)
    except Refused as e:
        return None, f"Kalshi refused the request: {e}"
    if not yes:
        return None, why
    finish(c, yes, a.unit, a.kelly)
    flag_too_good(c)
    novig_price(c)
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
        else:
            c["j"] = min(c["j"] * math.prod(new) / math.prod(old), min(new))
        for L, p in zip(c["legs"], new):
            L["p"] = p
    return None, ("the board put this slip on the wrong market: " + "; ".join(off) + ". Every leg is priced off Kalshi's own book on the markets held, and named as Kalshi names it") if off else None


def positions():
    """The account's open combo positions (--positions; the page's "On
    Kalshi" strip and row lines): [{"ticker", "contracts" (negative on the No
    side), "cost" (dollars in, before fees), "fees" (the fees paid on it),
    "title", "legs": [{"id", "side"}]}]. Read only."""
    held, cursor = [], None
    for _ in range(10):
        q = {"count_filter": "position", "limit": 200}
        if cursor:
            q["cursor"] = cursor
        _, d = call("GET", "/portfolio/positions", query=q)
        for m in d.get("market_positions") or []:
            try:
                n = float(m.get("position_fp") if m.get("position_fp") is not None else m.get("position") or 0)
            except (TypeError, ValueError):
                continue
            if n and str(m.get("ticker", "")).startswith("KXMVE"):
                try:
                    cost = float(m.get("market_exposure_dollars") or 0)
                except (TypeError, ValueError):
                    cost = 0.0
                try:
                    fees = float(m.get("fees_paid_dollars") or 0)
                except (TypeError, ValueError):
                    fees = 0.0
                held.append({"ticker": m["ticker"], "contracts": n, "cost": cost, "fees": fees})
        cursor = d.get("cursor")
        if not cursor or not d.get("market_positions"):
            break
    info = {}
    for i in range(0, len(held), 40):
        _, d = call("GET", "/markets", query={"tickers": ",".join(h["ticker"] for h in held[i:i + 40]), "limit": 1000, "mve_filter": "only"},
                    signed=False)
        info.update({m["ticker"]: m for m in d.get("markets") or []})
    for h in held:
        m = info.get(h["ticker"]) or {}
        h["title"] = m.get("yes_sub_title") or h["ticker"]
        h["legs"] = [{"id": L.get("market_ticker"), "side": L.get("side")} for L in m.get("mve_selected_legs") or []]
        h["status"] = m.get("status")
    return held


def settlements(since=None):
    """The account's settled markets (--settlements; GET /portfolio/settlements, every page): [{"ticker",
    "result" (Kalshi's market_result: "yes", "no", or what else it says), "yes" and "no" (contracts held
    on each side), "cost" (dollars paid, the two sides together), "fees" (dollars), "revenue" (dollars
    paid out), "at" (epoch seconds it settled)}]. since: epoch seconds, only what settled after it
    (Kalshi's min_ts). Read only. Kalshi is moving these fields from whole cents and whole contracts to
    strings ("..._dollars", "..._fp"): the new one is read where it is there, else the old (cents / 100;
    fee_cost has always been dollars). A field Kalshi does not send, or one that is no number, is None."""
    def num(m, *names):
        for k in names:
            try:
                if m.get(k) is not None:
                    return float(m[k])
            except (TypeError, ValueError):
                pass
        return None

    def dollars(m, name):   # name_dollars, else name in cents
        v = num(m, name + "_dollars", name + "_fp")
        if v is not None:
            return v
        v = num(m, name)
        return None if v is None else v / 100

    out, cursor = [], None
    for _ in range(100):
        q = {"limit": 200}
        if since is not None:
            q["min_ts"] = int(since)
        if cursor:
            q["cursor"] = cursor
        st, d = call("GET", "/portfolio/settlements", query=q)
        if st != 200 or not isinstance(d, dict):   # half a list would read as "nothing else settled"
            raise SystemExit(f"Kalshi's settlements could not be read: {st} {(d.get('code') or d.get('message') or '') if isinstance(d, dict) else ''}".strip())
        for m in d.get("settlements") or []:
            if not isinstance(m, dict):
                continue
            costs = [v for v in (dollars(m, "yes_total_cost"), dollars(m, "no_total_cost")) if v is not None]
            try:
                at = calendar.timegm(time.strptime(str(m.get("settled_time"))[:19], "%Y-%m-%dT%H:%M:%S"))
            except (TypeError, ValueError):
                at = None
            out.append({"ticker": m.get("ticker"), "result": m.get("market_result"),
                        "yes": num(m, "yes_count_fp", "yes_count"), "no": num(m, "no_count_fp", "no_count"),
                        "cost": round(sum(costs), 4) if costs else None, "fees": num(m, "fee_cost_dollars", "fee_cost"),
                        "revenue": dollars(m, "revenue"), "at": at})
        cursor = d.get("cursor")
        if not cursor or not d.get("settlements"):
            break
    return out


def settled_legs(rows):
    """Adds to each settled combo of `rows` (settlements()) what the combo was: "title" (Kalshi's own words
    for it) and "legs": [{"id", "side"}], as positions() gives for an open one. Read off the public markets,
    40 at a time; a combo Kalshi no longer lists keeps neither. For the server's Bet history: the bets made
    before it kept them, which have no row of the board to name their legs."""
    held = [r for r in rows if str(r.get("ticker") or "").startswith("KXMVE")]
    info = {}
    for i in range(0, len(held), 40):
        st, d = call("GET", "/markets", query={"tickers": ",".join(h["ticker"] for h in held[i:i + 40]), "limit": 1000, "mve_filter": "only"},
                     signed=False)
        if st == 200:
            info.update({m["ticker"]: m for m in d.get("markets") or [] if m.get("ticker")})
    for h in held:
        m = info.get(h["ticker"])
        if m:
            h["title"] = m.get("yes_sub_title") or h["ticker"]
            h["legs"] = [{"id": L.get("market_ticker"), "side": L.get("side")} for L in m.get("mve_selected_legs") or []]
    return rows


def parser():
    """Every board's options, with their defaults: this pass's, and the Novig scan's when it builds its slips here
    (scan.py shared_nba: one set of slip rules for every book, Max, 12-8)."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--league", default="nba", choices=("nba", "nba3", "nbatri", "nbaline", "nbastk", "nbagame", "nfl", "nflline", "nfltri", "nflq1", "nhl", "cbb", "cfb", "soccer") + tuple(GROUPS))
    ap.add_argument("--json", action="store_true", help="stream events as JSON lines (server.js)")
    ap.add_argument("--dry", action="store_true", help="list the slips, ask Kalshi for no price (no key needed)")
    ap.add_argument("--requote", action="store_true", help="re-ask the one slip given as JSON on stdin; print it as JSON")
    ap.add_argument("--review", action="store_true",
                    help="re-price the rows given as a JSON list on stdin off Kalshi's public books, nothing asked or bought; print the answers as JSON (the page's Open bets)")
    ap.add_argument("--bet", action="store_true",
                    help='BUYS the slip given on stdin as {"row", "stake", "min_x", "min_ev"}; prints the bet as JSON (the page\'s Bet button)')
    ap.add_argument("--positions", action="store_true", help="print the account's open combo positions as JSON (read only)")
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
    # 3,000 and 1,000 (Max, 12-7: "We could expand them for Novig and Kalshi", then "yes"; were 1,500 and 600). A key's
    # week is still held to its 5,000 new combos: Auto-scan starts no Kalshi pass within 300 of it (server.js NV_CYCLE_ROOM).
    ap.add_argument("--allow", type=int, default=3000, help="nbaall: the most slips a scan asks, all builds together, best expected value first (0: all)")
    ap.add_argument("--new-max", type=int, default=1000, help="nbaall: of those, the most never asked on this book before (each makes a new combo)")
    ap.add_argument("--no-record", action="store_true", help="--dry: rank as if no scan had been recorded")
    ap.add_argument("--max", type=int, default=None, help="ask at most this many slips a pass (0: all; default 800 on the Points + Threes board, 600 on the NBA board and NBA game lines, 400 on the other NBA builds, 200 on the others)")
    ap.add_argument("--leg-min", type=float, default=0.30, help="nba, nba3, nbatri, nbastk: every leg of a slip has a fair value of at least this (teammates slips too)")
    ap.add_argument("--max-fair", type=float, default=700.0,
                    help="the NBA and NFL boards: the longest fair value a slip is asked at, American (0: no limit). +700 since 12-2 (Max: cut down on +700 FVs), "
                         "+1000 from 12-1 (remove long shots), no limit from --leg-min until then")
    ap.add_argument("--pts-floor", type=float, default=0.30,
                    help="nba, nba3, nbatri: no slip on a player whose chance of 10+ points (7+ on Novig and ProphetX: nba_builds.PTS_FLOOR_LINE) is under this (0: no floor)")
    # On again since 12-7 (Max, with 25,000 combos a week across the keys: "do it"); off from 12-2 to 12-7.
    ap.add_argument("--no-alts", dest="alts", action="store_false",
                    help="nba, nba3, nbatri: don't ask each leg on the milestone the other side of his main line (every pair on up to four slips)")
    ap.add_argument("--min-r", type=float, default=None, help="smallest r for a pair other than Points + Threes (NBA 0.15 since 12-7, was 0.25), and for an NFL stack (0.25)")
    # 0.15 and two a player since 12-1 (Max: cut down on combos; the board was the fifth of a pass and 35 of its 37 new combos
    # were refused, 429). At 0.10 and three it was 125 slips on the 12-1 slate, a fifth of the tab's 660; now about 45. A slip
    # under 0.15 has about 6% of lift over unrelated legs, less than a maker's margin and the fee.
    ap.add_argument("--stock-r", type=float, default=0.15, help="nbastk: smallest r for a steals / blocks slip")
    ap.add_argument("--mate-r", type=float, default=0.20, help="nhl: smallest shrunk r for two teammates' slip")
    ap.add_argument("--nhl-own", type=float, default=0.25,
                    help="nhl: smallest r the pair's own games give for the slip, before it is shrunk (they play together)")
    ap.add_argument("--mate-games", type=int, default=15, help="nhl: games together, this season and last, a pair needs (15 at the least: the data's floor)")
    ap.add_argument("--no-tonight", dest="tonight", action="store_false",
                    help="nhl: don't read tonight's lines off Daily Faceoff (nhl_tonight.py); the season's line shares alone")
    ap.add_argument("--line-share", type=float, default=0.50,
                    help="nhl: two forwards' (or two defencemen's) share of the lighter one's 5-on-5 minutes on one line or pair, this season (MoneyPuck)")
    ap.add_argument("--per-pair", type=int, default=2, help="nhl: slips asked a pair of teammates, the most lift first")
    ap.add_argument("--no-nhl-lines", dest="nhl_lines", action="store_false",
                    help="nhl: the teammates' slips only, no game lines (nhlline_candidates)")
    ap.add_argument("--nhl-game-r", type=float, default=0.15, help="nhl: smallest r of two game lines (a team -1.5 with the Over: +0.17)")
    ap.add_argument("--nhl-line-max", type=int, default=80, help="nhl: game-line slips a pass at most (0: all)")
    ap.add_argument("--nhl-two", type=float, default=0.25, help="nhl: a 2+ points leg's fair value is at least this (the high scorers)")
    ap.add_argument("--nhl-max-fair", type=float, default=700.0,
                    help="nhl: the longest fair value a slip is asked at, American (0: no limit). +700 on every book (Max, 12-8); +1000 before")
    ap.add_argument("--nhl-pair-r", type=float, default=0.10, help="nhl: smallest r for one skater's two stats (nhl_own_candidates; the Novig board's 0.10)")
    ap.add_argument("--tri-pts", type=float, default=19.5, help="nbatri: a player's main points line is at least this")
    ap.add_argument("--tri-r", type=float, default=-1.0, help="nbatri: each of the three pair r's is at least this (-1: any; 0.03 until 12-8)")
    ap.add_argument("--max-spread", type=float, default=novig.MAX_SPREAD, help="widest Novig book a leg's fair value is read from")
    ap.add_argument("--kalshi-spread", type=float, default=0.05, help="widest Kalshi book a leg's fair value is read from when Novig has none")
    ap.add_argument("--line-r", type=float, default=0.30, help="nbaline, nflline: smallest |r| between a prop and a game line")
    ap.add_argument("--per", type=int, default=None, help="nbaline, nflline: pairings asked per player, highest r first (each as its Over and its Under slip); nfl: stacks per receiver (2). nfltri: slips a player leads (3)")
    ap.add_argument("--team-lines", nargs="+", default=list(scan.NBA_PROP_LINES), choices=tuple(scan.NBA_PROP_LINES),
                    help="nbaline: the game lines a prop is asked with (default: all six)")
    ap.add_argument("--no-nest", dest="nest", action="store_false", help="nba: no combined-stat slips (points + PRA and the like)")
    ap.add_argument("--no-dd", dest="dd", action="store_false", help="nba, nbatri: no double-double slips")
    ap.add_argument("--dd-min", type=float, default=0.25,
                    help="nba, nbatri: a double-double leg has a fair value of at least this (the leg beside it keeps --leg-min)")
    ap.add_argument("--dd-max", type=int, default=400, help="nba, nbatri: at most this many double-double slips a pass, on top of --max (0: all)")
    ap.add_argument("--nest-max", type=int, default=600, help="nba: at most this many combined-stat slips a pass, on top of --max (0: all)")
    ap.add_argument("--no-unders", dest="unders", action="store_false",
                    help="nfl, nflline: ask no player-prop Unders (Under + Under, the Over + Under stacks, a prop's Under + a game line); "
                         "nba: ask no Under + Under player-prop slips (nba_unders)")
    ap.add_argument("--lo", type=float, default=0.15, help="a leg's fair value is at least this")
    ap.add_argument("--hi", type=float, default=0.85, help="and at most this")
    ap.add_argument("--stake", type=float, default=100.0, help="dollars each request for quote is sized at")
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
    return ap


def board_opts(a, league, raw_per=None, raw_max=None):
    """The options as one board reads them: its own --per and --max where none was given."""
    import copy
    b = copy.copy(a)
    b.league = league
    b.per = raw_per if raw_per is not None else 3 if league == "nfltri" else 3 if league == "nhl" else 2
    # The NBA builders' own caps doubled with the allowance above (Max, 12-7): Pairs 300 to 600, Points + 3s 400 to 800,
    # game lines 300 to 600, three legs, best players + lines and steals + blocks 200 to 400. NFL, NHL and CBB as they were.
    b.max = raw_max if raw_max is not None else {"nba": 600, "nba3": 800, "nbatri": 400, "nbaline": 400, "nbastk": 400, "nhl": 60, "nbagame": 600, "cfb": 0, "nflq1": 400}.get(league, 200)
    # CFB: every slip on every bowl (Max, 12-7: "It's bowl season. So open it all the way up"); it was 200, the
    # soonest games' first. Kalshi's own listing is read whole, with no window.
    if BOOK_OF_EV not in nba_builds.CAPPED:   # Novig, ProphetX: every slip built is asked (Max, 12-8: "I don't want to lose any combos")
        b.max, b.dd_max, b.nest_max = 0, 0, 0
        b.nhl_line_max = 0
    return b


def main():
    a = parser().parse_args()
    raw_per, raw_max = a.per, a.max
    if a.min_r is None:   # NBA pairs at r 0.15 or better (Max, 12-7: "do it"; 0.25 until then); NFL stacks keep 0.25
        a.min_r = 0.15 if a.league.startswith("nba") else 0.25
    if a.unit is None:
        a.unit = 250.0   # every board, NHL too (Max, 12-4: "Make everything a $250 unit"; NHL was $500)
    if a.league == "nhl":
        import sharp
        sharp.ON = False   # the sportsbooks' blend is NBA and NFL lines only (refresh and Bet too)

    def board_args(league):
        """The options as one board reads them (board_opts)."""
        return board_opts(a, league, raw_per, raw_max)

    def nhl_all(b):
        """The Kalshi NHL board: every NHL slip (nhl_board; --no-nhl-lines: no game lines)."""
        return nhl_board(b)

    def build(b):
        lg = b.league
        return (nhl_all(b) if lg == "nhl" else nfl_candidates(b) if lg == "nfl" else nfltri_candidates(b) if lg == "nfltri" else nflline_candidates(b) if lg == "nflline" else nflq1_candidates(b) if lg == "nflq1"
                else cfb_candidates(b, "cbb") if lg == "cbb" else cfb_candidates(b) if lg == "cfb" else soccer_candidates(b) if lg == "soccer" else nbaline_candidates(b) if lg == "nbaline" else nbagame_candidates(b) if lg == "nbagame" else stock_candidates(b) if lg == "nbastk" else candidates(b))
    group = GROUPS.get(a.league)
    if not group:
        a.per, a.max = board_args(a.league).per, board_args(a.league).max
    t0 = time.time()

    out = threading.Lock()   # a pass prints from two threads: its own and the Novig one

    def emit(e):
        if a.json:
            with out:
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
    if a.requote:
        row, why = requote(json.load(sys.stdin), a)
        print(json.dumps(row if row else {"error": why}))
        return
    if a.bet:
        ask_ = json.load(sys.stdin)
        try:
            got, why = place(ask_["row"], a, float(ask_["stake"]), float(ask_["min_x"]), float(ask_.get("min_ev", 0)))
        except Refused as e:
            got, why = None, f"Kalshi refused the request: {e}"
        print(json.dumps(got if got else refused_row(ask_["row"], why, a)))
        return
    if not a.dry:
        _signer()   # no key, or one that can't be read: say so before anything is fetched
    # A group (--league nbaall, nflall; Max, 11-27: do everything at the same time): every board of the tab
    # in one pass, each board's slips cut at its own --max as on a pass of its own, then all of them asked
    # player by player. Each event carries its board ("kalshinba3", ...) for server.js to file it under.
    def build_all():
        cands, d, boards = [], None, []
        for lg in group or (a.league,):
            cs, d = build(board_args(lg) if group else a)
            if lg.startswith(("nba", "nfl")) and a.max_fair:   # every NBA and NFL board (Max, 12-1: the same cutoff for the NFL); candidates() cuts its own
                cs = [c for c in cs if c["j"] >= 100 / (a.max_fair + 100) - 1e-9]
            if group and a.league in ONE_BOARD:
                for c in cs:
                    nba_builds.tag(c)
            elif group:
                for c in cs:
                    c["board"] = "kalshi" + lg
                boards.append(("kalshi" + lg, cs))
            cands += cs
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
        raise SystemExit("Nothing listed yet: Kalshi has no open team-corners markets on a match that has not started." if not n.get("corners") else
                         f"No slip to ask: Kalshi lists team corners on {n['corners']} matches ({', '.join(n['leagues'])}); "
                         f"{n['matched']} were found on Pinnacle, and it prices Kalshi's corner lines on {n['lined']}.")
    if not cands and SEEN and not a.dry:
        # Its own line on stderr: server.js shows it as the board's error, in place of an empty board with no reason.
        if not SEEN["kalshi"]:   # nothing is broken: the page shows this line plainly, not as a failed scan
            raise SystemExit("Nothing listed yet: Kalshi has no open NBA player props on a game that has not started. "
                             "Fetch again once it lists the next games' props.")
        raise SystemExit(f"No slip to ask: Kalshi lists open props on {SEEN['kalshi']} players in games that have not started "
                         f"({SEEN['known']} of them in the data), and Novig lists {SEEN['novig']} NBA prop markets.")
    cands, boards = shard_take(a, cands, boards or [(None, cands)])
    if a.league in ONE_BOARD:   # after the split: each key spends its own allowance on its own games
        cands = nba_queue(a, cands, BOOK_OF_EV, emit)
        boards = [(None, cands)]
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
            print(f"Kalshi lists team corners on {n['corners']} matches ({', '.join(n['leagues']) or 'no league'}); {n['matched']} found on Pinnacle; "
                  f"Pinnacle prices Kalshi's corner lines on {n['lined']}")
        n = collections.Counter(L["src"] for c in cands for L in c["legs"])
        print(f"{len(cands)} slips; legs priced off {dict(n)}, "
              f"{sum(1 for c in cands if c['rough'])} slips with a leg on a book wider than {a.max_spread * 100:g}c")
        return
    rows, refused, why_refused = [], 0, ""
    # --workers slips in flight at once (Max, 11-27: Kalshi is taking a long time). A slip is about
    # 5 seconds, 3 of them waiting on the makers, so one at a time the four NBA boards were well
    # over an hour. The same number of asks, sooner: nothing here raises what a pass asks for.
    # Novig's second opinion is one quote a second (its keyless limit, shared with every other pass
    # on the server), so it is asked on a thread of its own after the row is out (Max, 12-1: 12 minutes
    # and not done). It was asked inside the worker, under a lock: with auto-scan or a Polymarket pass
    # taking Novig's one a second, each quote sat through its 429 waits holding the lock, and the eight
    # workers queued behind it with their Kalshi answers in hand. The price now reaches the row a moment
    # later as a "novig" event; a pass ends at most NV_TAIL_S after Kalshi's last answer, and a row
    # Novig had not got to by then shows none (its refresh asks).
    # The best slip waiting is asked first (Max, 12-1: Jerome's three legs at +41% showed "Novig —" beside a
    # +12% pair that had its price). They were asked in the order Kalshi answered, a pass of 550 rows has more
    # above fair than one quote a second gets through, and a quote lost to a 429 was never asked again: which
    # rows got a price was chance. A lost quote now goes back in the queue (NV_TRIES in all), and the pass's
    # log line counts what Novig was asked and what it answered (NV).
    import concurrent.futures
    import queue
    NV_TAIL_S, NV_TRIES = 90, 3
    nv_q, nv_stop = queue.PriorityQueue(), [None]   # nv_stop[0]: when the Novig thread gives up (set once Kalshi is done)
    nv_n = itertools.count()
    NV = {"wanted": 0, "asked": 0, "priced": 0, "refused": 0, "lost": 0, "no_id": 0, "seconds": 0.0}

    def nv_put(c, tries=0):
        if not all(L.get("nv") for L in c["legs"]):
            NV["no_id"] += 1   # Novig lists a leg on another line, or not at all: nothing to ask
            return
        NV["wanted"] += 0 if tries else 1
        nv_q.put((-c["ev"], next(nv_n), tries, c))

    def novig_loop():
        last = 0.0
        while True:
            _, _, tries, c = nv_q.get()
            if c is None or (nv_stop[0] and time.time() > nv_stop[0]):
                return
            # (paced by novig.parlay: one bucket for every script on the server, the parts of a split pass included)
            got, t_ = {"legs": c["legs"], "j": c["j"]}, time.time()
            how = novig_price(got)
            last = time.time()
            NV["asked"] += 1
            NV["seconds"] += last - t_
            if how == "lost" and tries + 1 < NV_TRIES:
                nv_put(c, tries + 1)
            else:
                NV[how] += 1
            if got.get("novig_x"):
                c["novig_x"], c["novig_ev"] = got["novig_x"], got["novig_ev"]
                emit(dict({"type": "novig", "key": c["key"], "set": {"novig_x": got["novig_x"], "novig_ev": got["novig_ev"]}},
                          **({"board": c["board"]} if c.get("board") else {})))
    nv_thread = threading.Thread(target=novig_loop, daemon=True)
    nv_thread.start()

    def one(c):
        try:
            why = kalshi_check(c) if a.league in OUTSIDE else None   # before a price is asked: a wrong game is never shown
            yes, why = (None, why) if why else ask(c, a)
        except Refused as e:
            return c, None, "Kalshi refused the key", str(e)
        if yes:
            finish(c, yes, a.unit, a.kelly)
            c.pop("novig_x", None)
            c.pop("novig_ev", None)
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
                # Novig's price for the same slip only where the slip is above fair (Max, 11-27: I only care
                # if the play is actually EV). A row's refresh still asks it.
                if c["ev"] > 0:
                    nv_put(c)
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
            if c["ev"] > 0:
                nv_put(c)
    SECOND["seconds"] = round(time.time() - t2)
    combos_save()
    emit(limits())
    nv_stop[0] = time.time() + NV_TAIL_S
    nv_q.put((float("inf"), next(nv_n), 0, None))   # after every row still waiting
    nv_thread.join(NV_TAIL_S + 70)   # one quote in flight may outlast the stop (60s timeout)
    NV.update(seconds=round(NV["seconds"]), left=max(0, NV["wanted"] - NV["priced"] - NV["refused"] - NV["lost"]))
    for board, cs in boards:
        if not board:   # (a single board's pass: its one "done" below)
            continue
        emit({"type": "done", "board": board, "quoted": len(cs), "seconds": time.time() - t0, "at": time.time()})
    if a.league in ONE_BOARD:
        nba_builds.save_ev(BOOK_OF_EV, rows)   # what each priced slip paid, for the next scan's queue
    emit({"type": "done", "quoted": len(cands), "priced": len(rows), "seconds": time.time() - t0, "ask_seconds": round(ask_s), "waited_429": round(WAITED[0], 1), "novig": NV, "at": time.time()})
    if not a.json:
        rows.sort(key=lambda c: -c["ev"])
        for c in rows[:a.top or None]:
            print(f"{c['ev']:+6.1%}  {c['player'][:28]:28s} {c['label'][:34]:34s} fair {c['fair']:+5d}  Kalshi {c['slip']:+5d} "
                  f"({c['slip_x']:.2f}x, Yes at {c['quote']:.3f})" + (f"  Novig {c['novig_x']:.2f}x" if c.get("novig_x") else "")
                  + ("  ~" if c["rough"] else ""))
        print(f"{len(rows)} of {len(cands)} priced in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
