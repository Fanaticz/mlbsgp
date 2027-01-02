"""Kalshi's API client and account reads (12-8): the signed call() and its pacing by Kalshi's rate limit, the key,
_markets (every page of a series' markets), and the account's positions, settlements and open requests. Moved here
from scan_kalshi.py as they were, body and all, so scan_kalshi.py holds Kalshi's market readers and pass loop.

scan_kalshi imports every name back (__all__), so scan_kalshi.<name> (K.call, sk._signer, K.Refused ...) still works
everywhere, the same objects. A check's stand-in for one of these goes here (kalshi_api.call) for _markets and the
rest to call it, and on scan_kalshi too for scan_kalshi's own code (K.call = kalshi_api.call = ...); since 12-8 one
set on scan_kalshi alone is not copied here.
_KEY is the one global set here at run time (_signer): scan_kalshi._KEY keeps the value it had at import."""
import base64
import calendar
import datetime
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import keepalive  # noqa: E402  one connection a host, kept open (keepalive.py)
import hold  # noqa: E402  a pass makes way for a Fetch PM
import quotelog  # noqa: E402  every quote read, for the server to keep
import depth  # noqa: E402  Px: a price walked to $1,000 with the top of its book; two_sided

__all__ = [
    "HOST", "API", "WAITED", "RATE", "TIMES", "HITS", "GATE_LOCK", "PACED", "_kind", "_is_write", "_is_rfq", "_turn",
    "_budget", "Refused", "refused_fix", "_KEY", "_signer", "_kq", "call", "_call", "_markets", "_live_quote",
    "yes_book", "rest_book", "TOPS", "tops_line", "tops_say",
    "UNREAD", "position", "OBSCURE", "open_rfq", "positions", "settlements", "settled_legs",
]

HOST = os.environ.get("KALSHI_HOST", "https://api.elections.kalshi.com")
API = "/trade-api/v2"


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


def _markets(series, fresh=False):
    """Every open market of a Kalshi series (no key needed). The live feed's list of it where that is fresh
    (book_lists: kalshi_live reads every series it watches each minute; Max, 12-8: "not best practice to keep asking
    for full market list every time"), each market with the feed's own book on it, a second old; else REST.
    fresh: REST whatever (the feed's own read)."""
    if not fresh:
        import book_lists
        got = book_lists.load("kalshi", series)
        if got is not None:
            return [_live_quote(m) for m in got]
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


def _live_quote(m):
    """A listed market with the Kalshi feed's book in place of the listing's bid, ask and sizes (live_books.book), where
    the feed has it; else as listed. A copy: the saved list is not changed.
    The feed's bid and ask are each side walked to $1,000 (depth.py), and the listing's fields hold them as text, so
    the top of the book is kept beside them as "_top" (top bid, top ask, the book's dollars) with "_walked" True:
    yes_book makes the Px again. Until 12-19 the top was lost here, and every reader of _markets judged the 5c rule on
    the walked width: Kalshi 44 / 45 at the top, 40.5 / 46.0 walked, was left out of the leg on the Kalshi board's own
    pass and counted by the one-minute refresh (37.6% against 42.3%). A market the feed does not hold is marked
    "_walked" False with why ("_why"): its listed top stands, and yes_book counts it (TOPS)."""
    try:
        import live_books
        q = live_books.book("kalshi", m.get("ticker"))
        why = None if q else "not on the feed" if live_books._live("kalshi") is not None else "the feed stale or down"
    except Exception:  # noqa: BLE001  the listing's own quote stands
        q, why = None, "the feed not read"
    if not q:
        return dict(m, _walked=False, _why=why)
    bid, ask, size = q
    m = dict(m, yes_bid_dollars=f"{bid:.4f}", yes_ask_dollars=f"{ask:.4f}", _walked=True,
             _top=(depth.top(bid), depth.top(ask), depth.usd(bid)))
    if size is not None:
        m["yes_bid_size_fp"] = m["yes_ask_size_fp"] = f"{size:.2f}"
    return m


# Kalshi books priced off the top of the book in this run, by why: {"n", "why": {why: count}}. One line at the end
# of the run (tops_say), not one a market.
TOPS = {"n": 0, "why": {}}


def _top_note(why):
    TOPS["n"] += 1
    TOPS["why"][why] = TOPS["why"].get(why, 0) + 1


def tops_line():
    """The run's one line on Kalshi books priced off the top (not walked to $1,000), or None where there were none."""
    if not TOPS["n"]:
        return None
    return (f"Kalshi: {TOPS['n']} book reads priced off the top of the book, not walked to $1,000 ("
            + ", ".join(f"{k}: {v}" for k, v in sorted(TOPS["why"].items(), key=lambda x: -x[1])) + ")")


def tops_say():
    """Write the run's line (tops_line) to stderr, once. Called as a run ends with its answer written (scan_kalshi's
    and scan's __main__), never at exit after an error: the server shows a failed script's last stderr line as why."""
    line = tops_line()
    if line:
        print(line, file=sys.stderr)
    TOPS["n"], TOPS["why"] = 0, {}


def yes_book(m, count=True):
    """(Yes bid, Yes ask, size) of a market as _markets or REST gave it, the one way every reader makes a row's bid and
    ask: each a depth.Px. Off the feed (_live_quote's "_top"): the walked price carrying the top of the book, so the
    5c rule (depth.width) is judged on the top and the fair is off the walk, as live_books.book gives the one-minute
    refresh. A market read over REST, or one the feed lacks: its listed best bid and ask, the top being the price
    itself, and counted in TOPS (count False: not counted). size: the contracts on the thinner side (walked off the
    feed, else at the top), None where not given. KeyError, TypeError or ValueError where the market has no bid or ask
    field, as float(m["yes_bid_dollars"]) raised."""
    bid, ask = float(m["yes_bid_dollars"]), float(m["yes_ask_dollars"])
    t = m.get("_top")
    if m.get("_walked") and t:
        bid, ask = depth.Px(bid, t[0], t[2] if len(t) > 2 else None), depth.Px(ask, t[1])
    else:
        bid, ask = depth.Px(bid), depth.Px(ask)
        if count:
            _top_note(m.get("_why") or "read over REST")
    try:
        size = min(float(m["yes_bid_size_fp"]), float(m["yes_ask_size_fp"]))
    except (KeyError, TypeError, ValueError):
        size = None
    return bid, ask, size


def _book_side(ob, side):
    """[(price in dollars, contracts)] of one side of a REST order book: Kalshi's fixed-point fields first, the older
    dollars-as-text and cents fields if that is all there is (as kalshi_live.levels reads a websocket snapshot; that
    module imports scan_kalshi, so its parser is not imported here)."""
    if ob.get(f"{side}_dollars_fp") is not None:
        rows = [(float(p), float(q)) for p, q in ob[f"{side}_dollars_fp"]]
    elif ob.get(f"{side}_dollars") is not None:
        rows = [(float(p), float(q)) for p, q in ob[f"{side}_dollars"]]
    else:
        rows = [(float(p) / 100, float(q)) for p, q in (ob.get(side) or [])]
    return [(round(p, 4), q) for p, q in rows if q > 0]


_REST_BOOKS = {}     # ticker -> (when read, rest_book's answer): one read serves a leg's two readers
REST_BOOK_KEEP_S = 5.0


def rest_book(ticker, call_=None):
    """(Yes bid, Yes ask, size) of one market off Kalshi's REST order book (GET /markets/<ticker>/orderbook), each side
    walked to $1,000 as the feed's is (depth.two_sided): bid and ask are Px with the top. For a single market read
    again while the feed does not hold it (a refresh, a Bet: scan_kalshi.kalshi_now, scan.refair). Until 12-19 such a
    read was the top price and the top size. None where the order book can't be read or has no order: the caller falls
    back to the market's listed top. Never asked a whole list's markets (thousands a pass).
    call_: the caller's own call (a check's stand-in on scan_kalshi.call), else this module's. Kept REST_BOOK_KEEP_S."""
    if not ticker:
        return None
    now = time.time()
    kept = _REST_BOOKS.get(ticker)
    if kept and now - kept[0] <= REST_BOOK_KEEP_S:
        return kept[1]
    got = None
    try:
        fn = call_ or call
        try:   # retry False: an unreachable Kalshi answers at once, and the listed top stands (no half minute of tries)
            st, d = fn("GET", f"/markets/{ticker}/orderbook", signed=False, retry=False)
        except TypeError:   # a stand-in call with no `retry`
            st, d = fn("GET", f"/markets/{ticker}/orderbook", signed=False)
        if st in (401, 403) and os.environ.get("KALSHI_KEY_ID") and os.environ.get("KALSHI_PRIVATE_KEY"):
            st, d = fn("GET", f"/markets/{ticker}/orderbook")   # (should Kalshi want the key for it)
        ob = (d.get("orderbook_fp") or d.get("orderbook")) if st == 200 and isinstance(d, dict) else None
        if isinstance(ob, dict):
            yes, no = _book_side(ob, "yes"), _book_side(ob, "no")
            if yes or no:
                got = depth.two_sided(yes, no)
    except (Exception, SystemExit):  # noqa: BLE001  not read: the listed top
        got = None
    _REST_BOOKS[ticker] = (now, got)
    return got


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


def plain_leg(L):
    """A combo's leg as {"id", "side"}. One bought with Kalshi's player protection on (12-23, Max's Henderson bet) is on a market of its
    own, KXNBAPTSPROT-26DEC23PORBOS-... beside KXNBAPTS-26DEC23PORBOS-...: the same player, stat and
    milestone, but it settles at its pregame price where he plays the first half, not after it, and is short of the mark
    (help.kalshi.com, Protected Player Markets). It is given as the plain market, which is the leg a board's slip is on,
    with "prot": True."""
    t = str(L.get("market_ticker") or "")
    series, _, rest = t.partition("-")
    if series.endswith("PROT") and rest:
        return {"id": series[:-4] + "-" + rest, "side": L.get("side"), "prot": True}
    return {"id": L.get("market_ticker"), "side": L.get("side")}


def _ms(t):
    """An ISO time in UTC, in ms; None where there is none."""
    try:
        return calendar.timegm(time.strptime(str(t)[:19], "%Y-%m-%dT%H:%M:%S")) * 1000
    except (TypeError, ValueError):
        return None


def single_words(h, m, no):
    """A market that is no combo, as a combo's leg is said ("yes Jalen Brunson: 25+"): its title, its one leg, and "single"."""
    said = m.get("yes_sub_title") or m.get("title") or h["ticker"]
    if m.get("title") and not re.match(r"[A-Z0-9]+-\d\d[A-Z]{3}\d\d", h["ticker"]):   # (no game's: "Carnell Tate" alone does not say of what)
        h["ask"] = m["title"]
    h.update(single=True, title=("no " if no else "yes ") + said, legs=[dict(plain_leg({"market_ticker": h["ticker"], "side": "no" if no else "yes"}))])


def positions():
    """The account's open positions (--positions; the page's "On
    Kalshi" strip and row lines): [{"ticker", "contracts" (negative on the No
    side), "cost" (dollars in, before fees), "fees" (the fees paid on it),
    "title", "legs": [{"id", "side"}]}]. A market that is no combo has "single": true (Max, 1-1: "Make it bring in
    all plays from the 4 PMs"; the server lists it on My bets and Bet history alone). Read only."""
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
            if n and m.get("ticker"):
                try:
                    cost = float(m.get("market_exposure_dollars") or 0)
                except (TypeError, ValueError):
                    cost = 0.0
                try:
                    fees = float(m.get("fees_paid_dollars") or 0)
                except (TypeError, ValueError):
                    fees = 0.0
                # ("at": when the position last changed, ms: the nearest to when it was bought that the list gives)
                held.append({"ticker": m["ticker"], "contracts": n, "cost": cost, "fees": fees, "at": _ms(m.get("last_updated_ts"))})
        cursor = d.get("cursor")
        if not cursor or not d.get("market_positions"):
            break
    info, singles = {}, [h for h in held if not h["ticker"].startswith("KXMVE")]
    held = [h for h in held if h["ticker"].startswith("KXMVE")]
    for i in range(0, len(singles), 40):
        _, d = call("GET", "/markets", query={"tickers": ",".join(h["ticker"] for h in singles[i:i + 40]), "limit": 1000}, signed=False)
        info.update({m["ticker"]: m for m in d.get("markets") or [] if m.get("ticker")})
    for i in range(0, len(held), 40):
        _, d = call("GET", "/markets", query={"tickers": ",".join(h["ticker"] for h in held[i:i + 40]), "limit": 1000, "mve_filter": "only"},
                    signed=False)
        info.update({m["ticker"]: m for m in d.get("markets") or []})
    # A combo the list gave with no legs, or not at all, is asked by itself (Max, 12-23: his Henderson bet, "These show weird")
    for h in [h for h in held if not (info.get(h["ticker"]) or {}).get("mve_selected_legs")][:20]:
        st, d = call("GET", "/markets/" + h["ticker"], signed=False)
        if st == 200 and d.get("market"):
            info[h["ticker"]] = d["market"]
            h["alone"] = True   # (said in the server's log)
    for h in held:
        m = info.get(h["ticker"]) or {}
        h["title"] = m.get("yes_sub_title") or h["ticker"]
        h["legs"] = [plain_leg(L) for L in m.get("mve_selected_legs") or []]
        h["status"] = m.get("status")
    for h in singles:
        m = info.get(h["ticker"]) or {}
        single_words(h, m, h["contracts"] < 0)
        h["status"] = m.get("status")
    return held + singles


def sold():
    """The account's markets (combos, and singles since 1-1) traded and no longer held, their markets not yet settled (--sold; GET
    /portfolio/positions, count_filter total_traded, settlement_status unsettled): a position cashed out before its
    game. [{"ticker", "pnl" (dollars made or lost on it, Kalshi's realized_pnl, before fees), "fees" (dollars, the
    buy's and the sale's)}]. A number Kalshi does not send is None. Read only."""
    def num(m, name):   # name_dollars, else name in cents
        for k, div in ((name + "_dollars", 1), (name, 100)):
            try:
                if m.get(k) is not None:
                    return float(m[k]) / div
            except (TypeError, ValueError):
                pass
        return None

    out, cursor = [], None
    for _ in range(10):
        q = {"count_filter": "total_traded", "settlement_status": "unsettled", "limit": 200}
        if cursor:
            q["cursor"] = cursor
        st, d = call("GET", "/portfolio/positions", query=q)
        if st != 200 or not isinstance(d, dict):
            raise RuntimeError("Kalshi's positions not read (%s)" % st)
        for m in d.get("market_positions") or []:
            try:
                n = float(m.get("position_fp") if m.get("position_fp") is not None else m.get("position") or 0)
            except (TypeError, ValueError):
                continue
            if not n and m.get("ticker"):
                out.append({"ticker": m["ticker"], "pnl": num(m, "realized_pnl"), "fees": num(m, "fees_paid")})
        cursor = d.get("cursor")
        if not cursor or not d.get("market_positions"):
            break
    return out


def settlements(since=None):
    """The account's settled markets (--settlements; GET /portfolio/settlements, every page): [{"ticker",
    "result" (Kalshi's market_result: "yes", "no", or what else it says), "yes" and "no" (contracts held
    on each side), "cost" (dollars paid, the two sides together), "fees" (dollars), "revenue" (dollars
    paid out), "value" (dollars a Yes contract paid), "at" (epoch seconds it settled)}]. since: epoch seconds, only what settled after it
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
                        "revenue": dollars(m, "revenue"), "value": dollars(m, "value"), "at": at})
        cursor = d.get("cursor")
        if not cursor or not d.get("settlements"):
            break
    return out


def fills(since):
    """The account's buys since `since` (epoch seconds; GET /portfolio/fills, every page, at most 50):
    {ticker: [[at (epoch seconds), side ("yes"/"no"), contracts], ...]}, oldest first. Sells are left out. Read only.
    For Bet history: when each combo was bought (a settlement says only when it settled), and a combo bought twice.
    A read Kalshi refuses part way gives what was read."""
    out, cursor = {}, None
    for _ in range(50):
        q = {"limit": 200, "min_ts": int(since)}
        if cursor:
            q["cursor"] = cursor
        st, d = call("GET", "/portfolio/fills", query=q)
        if st != 200 or not isinstance(d, dict):
            break
        for f in d.get("fills") or []:
            if not isinstance(f, dict) or str(f.get("action") or "buy") != "buy":
                continue
            t = f.get("ticker") or f.get("market_ticker")
            try:
                at = calendar.timegm(time.strptime(str(f.get("created_time"))[:19], "%Y-%m-%dT%H:%M:%S"))
            except (TypeError, ValueError):
                at = f.get("ts") if isinstance(f.get("ts"), (int, float)) else None
            n = None
            for k in ("count_fp", "count"):
                try:
                    if f.get(k) is not None:
                        n = float(f[k])
                        break
                except (TypeError, ValueError):
                    pass
            if t and at:
                out.setdefault(t, []).append([at, f.get("side"), n])
        cursor = d.get("cursor")
        if not cursor or not d.get("fills"):
            break
    for v in out.values():
        v.sort(key=lambda x: x[0])
    return out


def settled_legs(rows):
    """Adds to each settled combo of `rows` (settlements()) what the combo was: "title" (Kalshi's own words
    for it) and "legs": [{"id", "side"}], as positions() gives for an open one. Read off the public markets,
    40 at a time, then Kalshi's archive (/historical/markets, 12-23) for those not on it: a market settled some seven
    weeks ago is there alone (docs.kalshi.com, historical data). A combo on neither keeps neither. For the server's Bet history: the bets made
    before it kept them, which have no row of the board to name their legs. A market that is no combo (Max, 1-1: "bring in
    all plays") gets its words and its one leg (single_words)."""
    held = [r for r in rows if str(r.get("ticker") or "").startswith("KXMVE")]
    singles = [r for r in rows if r.get("ticker") and not str(r["ticker"]).startswith("KXMVE")]
    info = {}
    for i in range(0, len(singles), 40):
        st, d = call("GET", "/markets", query={"tickers": ",".join(h["ticker"] for h in singles[i:i + 40]), "limit": 1000}, signed=False)
        if st == 200:
            info.update({m["ticker"]: m for m in d.get("markets") or [] if m.get("ticker")})
    for i in range(0, len(held), 40):
        st, d = call("GET", "/markets", query={"tickers": ",".join(h["ticker"] for h in held[i:i + 40]), "limit": 1000, "mve_filter": "only"},
                     signed=False)
        if st == 200:
            info.update({m["ticker"]: m for m in d.get("markets") or [] if m.get("ticker")})
    gone = [h["ticker"] for h in held + singles if h["ticker"] not in info]
    for i in range(0, len(gone), 40):   # (no mve_filter here: the archive refuses it beside tickers)
        st, d = call("GET", "/historical/markets", query={"tickers": ",".join(gone[i:i + 40]), "limit": 1000}, signed=False)
        if st == 200:
            info.update({m["ticker"]: m for m in d.get("markets") or [] if m.get("ticker")})
    # When each was bought: the buys of the markets settled in the last 12 days (one read of the account's fills).
    recent = [h for h in held + singles if h.get("at") and h["at"] > time.time() - 12 * 86400]
    if recent:
        try:
            got = fills(min(h["at"] for h in recent) - 6 * 86400)
        except Exception:
            got = {}
        for h in recent:
            if got.get(h["ticker"]):
                h["buys"] = got[h["ticker"]]
    for h in held:
        m = info.get(h["ticker"])
        if m:
            h["title"] = m.get("yes_sub_title") or h["ticker"]
            h["legs"] = [plain_leg(L) for L in m.get("mve_selected_legs") or []]
    for h in singles:
        single_words(h, info.get(h["ticker"]) or {}, (h.get("no") or 0) > (h.get("yes") or 0))
    return rows
