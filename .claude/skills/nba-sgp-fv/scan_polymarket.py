#!/usr/bin/env python3
"""Polymarket US probe: the Kalshi NBA boards' slips, priced as Polymarket US combos.

  python3 scan_polymarket.py --dry      # the slips it would ask, no price asked (no key needed)
  python3 scan_polymarket.py --list     # what Polymarket lists tonight and how tight its books are (no key needed)
  python3 scan_polymarket.py --check    # is the key accepted? (reads the RFQ user id, asks nothing)
  python3 scan_polymarket.py            # ask them and print the best, with Novig's price beside each
  python3 scan_polymarket.py --kalshi   # and Kalshi's price for the same slip (needs the Kalshi key too)
  python3 scan_polymarket.py --league nba3 | nbatri   # Points + Threes alone, three legs on the high scorers

A probe, not a board (Max, 11-29: should we look at Polymarket): does a slip pay more
here, after the fee, than on Kalshi or Novig, often enough to build a board for it.

The slips are scan_kalshi.candidates' own, read off Polymarket's markets in place of
Kalshi's: its props are milestones too ("25+ points" is Over 24.5), listed for points,
rebounds, assists, threes and PRA (no points + rebounds, points + assists or rebounds +
assists, so 5 of the 15 combined-stat pairings). Each leg sits on the milestone beside
Novig's main line and is priced off the tighter of Novig's book and Polymarket's own,
by the same rule as the Kalshi boards (scan.two_books), so a row's fair value is the
one the Kalshi board would show wherever the two list the same line. Points milestones
are 5 apart here, as on Kalshi.

Price: a combo here is an instrument with its own order book, and a request for quote
is how a price is asked. For each slip: create the combo (POST /v1/combos, every leg
SIDE_BUY), send a request for --stake dollars (POST /v1/rfqs), wait --wait seconds,
read the makers' answers (GET /v1/rfqs/quotes?rfqId=), close the request (DELETE
/v1/rfqs/{id}). A maker answers with buyPrice, what a buyer pays a contract; the
lowest is taken. The fee is the combo taker curve on top, a contract at price p:
  p x [THETA x (1 - p) + 0.06 x (1 - p)^4],  THETA 0.0695 for every trade sent by API
(docs.polymarket.us/fees; 0.11 to 0.0695 by volume in the app). Nothing here accepts
a quote or places an order: the probe has no call that trades.

Limits (docs.polymarket.us/api-reference/rate-limits, combos/overview): creating
combos and requests share 1 a second, reading quotes is 1 a second, and an account may
create 3,000 new combos a week (an existing combo does not count). So slips are asked
one at a time, about --wait + 3 seconds each, and a pass asks at most --max (60).

Every call that asks is signed with the account's API key (polymarket.us/developer):
  POLYMARKET_KEY_ID       the key id
  POLYMARKET_SECRET_KEY   the secret key (base64, shown once when the key is made)
The market data (--dry, --list) is public.
"""
import argparse
import base64
import calendar
import json
import os
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import scan_kalshi as K  # noqa: E402  candidates, pick_leg, novig_price, ask (Kalshi's price for the same slip)
from scan_kalshi import novig, scan, sgp  # noqa: E402

GATEWAY = os.environ.get("POLYMARKET_GATEWAY", "https://gateway.polymarket.us")   # public market data
HOST = os.environ.get("POLYMARKET_HOST", "https://api.polymarket.us")             # signed: combos, requests for quote
TYPES = {"basketball_player_points": "pts", "basketball_player_rebounds": "reb", "basketball_player_assists": "ast",
         "basketball_player_threes": "tpm", "basketball_player_points_rebounds_assists": "pra"}
THETA = 0.0695        # the taker coefficient for a trade sent by API
TAIL = 0.06           # the combo curve's second term, x (1 - p)^4
POST_S = 1.05         # between two creating calls (combos and requests share 1 a second)
READ_S = 1.05         # between two reads of quotes
REFUSED_AFTER = 3     # this many 401 / 403 answers with no price at all: stop
SEEN = {}

kalshi_props = K.kalshi_props   # Kalshi's own, kept for --kalshi before candidates() is pointed at Polymarket's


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


def call(method, path, body=None, query=None, signed=True):
    """(status, parsed JSON or {}) for one call: signed ones to the trading API,
    the rest to the public gateway. 429 and dropped connections are retried;
    401 / 403 on a signed call raise Refused."""
    url = (HOST if signed else GATEWAY) + path + ("?" + urllib.parse.urlencode(query) if query else "")
    data = json.dumps(body).encode() if body is not None else None
    for attempt in range(6):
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
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers, method=method), timeout=30) as r:
                raw = r.read()
                return r.status, (json.loads(raw) if raw else {})
        except urllib.error.HTTPError as e:
            raw = e.read().decode(errors="replace")
            try:
                err = json.loads(raw)
            except ValueError:
                err = {"message": raw[:200]}
            if not isinstance(err, dict):
                err = {"message": str(err)[:200]}
            if e.code == 429 and attempt < 5:
                time.sleep(float(e.headers.get("Retry-After") or 1 + 2 ** attempt))
                continue
            if signed and e.code in (401, 403):
                raise Refused(f"{e.code} {err.get('message') or err.get('error') or ''}".strip())
            return e.code, err
        except OSError:
            if attempt == 5:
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


def poly_props(before=None, series=None, sizes=True):
    """Polymarket's open NBA player props on games that have not started, in the
    shape of scan_kalshi.kalshi_props: {normalised player name: {"name", "team",
    "starts" (ms), "game", "stats": {stat: [{"line", "ticker", "event", "bid",
    "ask", "size"}]}}}. "ticker" is the market's slug, the symbol a combo leg
    names. No key needed. series: accepted for candidates(), not used.
    sizes: read the book of each market whose bid and ask are inside the
    widest spread a leg is read from, for the shares on its thinner side."""
    st, d = call("GET", "/v2/leagues/nba/events", query={"limit": 100}, signed=False)
    if st != 200:
        raise SystemExit(f"Polymarket's NBA games could not be read: {st} {d.get('message') or ''}".strip())
    out, now = {}, time.time() * 1000
    for ev in d.get("events") or []:
        try:
            starts = _ms(ev.get("startTime") or ev["startDate"])
        except (KeyError, TypeError, ValueError):
            continue
        if starts <= now or (before and starts >= before) or ev.get("closed") or ev.get("live"):
            continue
        st, e = call("GET", f"/v1/events/slug/{ev['slug']}", signed=False)
        if st != 200:
            raise SystemExit(f"Polymarket's game {ev['slug']} could not be read: {st} {e.get('message') or ''}".strip())
        e = e.get("event", e)
        teams = {t.get("id"): (t.get("displayAbbreviation") or t.get("abbreviation") or "").upper() for t in e.get("teams") or []}
        for m in e.get("markets") or []:
            stat, md = TYPES.get(m.get("sportsMarketType")), m.get("metadata") or {}
            if not stat or m.get("closed") or not m.get("active") or m.get("status") != "MARKET_STATUS_OPEN" or not m.get("comboEnabled"):
                continue
            try:
                line, name = float(m["line"]) - 0.5, md["playerName"]
            except (KeyError, TypeError, ValueError):
                continue
            bid, ask = _px(m.get("bestBidQuote")), _px(m.get("bestAskQuote"))
            who = out.setdefault(novig.norm(name), {"name": name, "team": teams.get(md.get("teamId"), ""), "starts": starts,
                                                    "game": ev["slug"], "stats": {}})
            # bid 0 / ask 1 where a side is empty: no book to scan.two_books, as an unquoted Kalshi market reads
            who["stats"].setdefault(stat, []).append({"line": line, "ticker": m["slug"], "event": ev["slug"],
                                                      "bid": bid or 0.0, "ask": ask or 1.0, "size": None})
    if sizes:
        for who in out.values():
            for ks in who["stats"].values():
                for k in ks:
                    if 0 < k["bid"] < k["ask"] < 1 and k["ask"] - k["bid"] <= SEEN.get("spread", scan.KALSHI["spread"]) + 1e-9:
                        k["size"] = top_size(k["ticker"])
    return out


def top_size(slug):
    """Shares on the thinner side of a market's best bid and ask, or None."""
    st, d = call("GET", f"/v1/markets/{slug}/book", signed=False)
    md = d.get("marketData") or {}
    try:
        bid = max(md.get("bids") or [], key=lambda x: float(x["px"]["value"]))
        ask = min(md.get("offers") or [], key=lambda x: float(x["px"]["value"]))
        return min(float(bid["qty"]), float(ask["qty"]))
    except (ValueError, KeyError, TypeError):
        return None


def fee(p):
    """The combo taker fee on one contract bought at p."""
    return p * (THETA * (1 - p) + TAIL * (1 - p) ** 4)


def slip_x(p):
    """What $1 pays on a combo bought at p a contract: 1 / (price + fee)."""
    return 1 / (p + fee(p))


_last = {"post": 0.0, "read": 0.0}


def _pace(kind, gap):
    time.sleep(max(0.0, _last[kind] + gap - time.time()))
    _last[kind] = time.time()


def ask(c, a):
    """(price a contract before the fee, None) for the slip, or (None, why).
    Creates the combo and one request for quote, reads the answers, closes
    the request. Accepts nothing."""
    _pace("post", POST_S)
    st, d = call("POST", "/v1/combos", {"legs": [{"symbol": L["id"], "side": "SIDE_BUY"} for L in c["legs"]]})
    combo = d.get("combo") or {}
    sym = combo.get("id") or combo.get("symbol")
    if st not in (200, 201) or not sym:
        return None, f"the combo was not created: {st} {d.get('message') or d.get('error') or ''}".strip()
    if combo.get("state") not in (None, "INSTRUMENT_STATE_OPEN"):
        return None, f"the combo is not open ({combo.get('state')})"
    c["symbol"] = sym
    _pace("post", POST_S)
    st, d = call("POST", "/v1/rfqs", {"symbol": sym, "cashOrderQty": f"{a.stake:.4f}", "restRemainder": False})
    rfq = d.get("rfqId")
    if st not in (200, 201) or not rfq:
        return None, f"request for quote refused: {st} {d.get('message') or d.get('error') or ''}".strip()
    best = None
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
                    c["makers"] = len(d["quotes"])
    finally:
        call("DELETE", f"/v1/rfqs/{rfq}")
    if not best:
        return None, "no maker answered"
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
    value, here before and after the fee, on Novig and on Kalshi."""
    am = lambda x: f"{sgp.american(1 / x):+d}"   # noqa: E731
    return (f"{c['ev']:+6.1%} {c['player'][:20]} {c['label']}" + (" ~" if c["rough"] else "") + "\n"
            f"       fair {c['fair']:+d} PM {c['slip']:+d} (no fee {am(c['raw_x'])})"
            + (f" NV {am(c['novig_x'])}" if c.get("novig_x") else "") + (f" K {am(c['kalshi_x'])}" if c.get("kalshi_x") else ""))


def kalshi_same(c, board):
    """The slip's legs as Kalshi markets on the same player, stat and line:
    [{"id", "event"} a leg], or None where Kalshi lacks one of them."""
    who = board.get(novig.norm(c["player"]))
    legs = []
    for L in c["legs"]:
        k = next((k for k in (who or {}).get("stats", {}).get(L["stat"], []) if k["line"] == L["line"]), None)
        if not k:
            return None
        legs.append({"id": k["ticker"], "event": k["event"], "yes": True})
    return legs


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
    for stat in ("pts", "reb", "ast", "tpm", "pra"):
        per = [len(w["stats"][stat]) for w in board.values() if stat in w["stats"]]
        print(f"  {stat:4s} {n.get(stat, 0):4d} milestones on {len(per):3d} players; bid and ask within {a.kalshi_spread * 100:g}c on "
              f"{tight.get(stat, 0):4d}, {sized.get(stat, 0):4d} of those with {scan.KALSHI['size']}+ shares on each side")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--league", default="nba", choices=("nba", "nba3", "nbatri"))
    ap.add_argument("--dry", action="store_true", help="list the slips, ask for no price (no key needed)")
    ap.add_argument("--list", action="store_true", help="what is listed and how tight its books are (no key needed)")
    ap.add_argument("--check", action="store_true", help="make one signed read to see that the key is accepted")
    ap.add_argument("--kalshi", action="store_true", help="also ask Kalshi for the same slip where it lists every leg on the same line (needs the Kalshi key)")
    ap.add_argument("--json", action="store_true", help="print each priced slip as a JSON line as well")
    ap.add_argument("--max", type=int, default=60, help="ask at most this many slips a pass (0: all)")
    ap.add_argument("--leg-min", type=float, default=0.30)
    ap.add_argument("--max-fair", type=float, default=0.0)
    ap.add_argument("--min-r", type=float, default=0.25)
    ap.add_argument("--tri-pts", type=float, default=19.5)
    ap.add_argument("--tri-r", type=float, default=0.03)
    ap.add_argument("--max-spread", type=float, default=novig.MAX_SPREAD, help="widest Novig book a leg's fair value is read from")
    ap.add_argument("--kalshi-spread", type=float, default=0.05, help="widest Polymarket book a leg's fair value is read from when Novig has none")
    ap.add_argument("--no-nest", dest="nest", action="store_false", help="no combined-stat slips (points + PRA and the like)")
    ap.add_argument("--nest-max", type=int, default=20, help="at most this many combined-stat slips a pass, on top of --max (0: all)")
    ap.add_argument("--lo", type=float, default=0.15)
    ap.add_argument("--hi", type=float, default=0.85)
    ap.add_argument("--stake", type=float, default=100.0, help="dollars each request for quote is sized at")
    ap.add_argument("--wait", type=float, default=3.0, help="seconds to wait for makers' answers")
    ap.add_argument("--polls", type=int, default=2, help="reads of the answers within --wait")
    ap.add_argument("--before", type=float, default=None, metavar="MS", help="only games starting before this time (epoch ms)")
    ap.add_argument("--unit", type=float, default=200.0)
    ap.add_argument("--kelly", type=float, default=0.25)
    ap.add_argument("--top", type=int, default=25)
    a = ap.parse_args()
    a.per = 2
    if a.check:
        try:
            st, d = call("GET", "/v1/rfqs/user-id")
        except Refused as e:
            raise SystemExit(f"Polymarket refused the key: {e}")
        print("key accepted" if st == 200 else f"unexpected answer: {st} {d}")
        return
    SEEN["spread"] = a.kalshi_spread
    if a.list:
        show_list(poly_props(a.before), a)
        return
    if not a.dry:
        _signer()   # no key, or one that can't be read: say so before anything is fetched
        if a.kalshi:
            K._signer()
    kboard = kalshi_props(a.before) if a.kalshi else {}
    K.kalshi_props = poly_props    # candidates() reads Polymarket's markets for Kalshi's
    cands, d = K.candidates(a)
    for c in cands:
        c["book"] = "polymarket"
        c["url"] = f"https://polymarket.us/event/{c['event']}"
        for L in c["legs"]:
            L["src"] = L["src"].replace("kalshi", "polymarket")
    cands.sort(key=lambda c: c.get("starts") or float("inf"))   # stable: the soonest game first
    t0 = time.time()
    if a.dry:
        import collections
        for c in cands:
            print(f"{c['player'][:26]:26s} {c['label'][:34]:34s} r {c['r']:+.2f} fair {sgp.american(c['j']):+5d}  legs "
                  + " / ".join(f"{L['p']:.2f} ({L['src']})" for L in c["legs"]))
        n = collections.Counter(L["src"] for c in cands for L in c["legs"])
        print(f"{len(cands)} slips on {len({c['id'] for c in cands})} players (Polymarket lists {K.SEEN.get('kalshi')}, "
              f"{K.SEEN.get('known')} in the data); legs priced off {dict(n)}, "
              f"{sum(1 for c in cands if c['rough'])} slips with a leg on a book wider than {a.max_spread * 100:g}c, "
              f"{sum(1 for c in cands if all(L.get('nv') for L in c['legs']))} that Novig can price too")
        return
    rows, refused = [], 0
    for c in cands:
        try:
            p, why = ask(c, a)
        except Refused as e:
            refused += 1
            if not rows and refused >= REFUSED_AFTER:
                raise SystemExit(f"Polymarket is refusing this key's requests: {e}")
            continue
        if not p:
            print(f"   --   {c['player'][:26]:26s} {c['label'][:34]:34s} {why}", file=sys.stderr)
            continue
        finish(c, p, a.unit, a.kelly)
        K.novig_price(c)   # one keyless Novig quote, where it lists every leg on the same line
        legs = kalshi_same(c, kboard) if a.kalshi else None
        if a.kalshi and not legs:
            c["kalshi_why"] = "Kalshi does not list every leg on the same line"
        if legs:
            try:
                yes, why = K.ask({"legs": legs}, a)
            except K.Refused as e:
                yes, why = None, str(e)
            if yes:
                c["kalshi_x"] = K.slip_x(yes)
                c["kalshi_ev"] = c["j"] * c["kalshi_x"] - 1
            else:
                c["kalshi_why"] = why
        rows.append(c)
        if a.json:
            print(json.dumps(dict(c, type="row")), flush=True)
        else:   # as each is priced, so a run shows it is moving
            print(f"{len(rows)}/{len(cands)} " + lines(c).replace("\n       ", " | "), flush=True)
    rows.sort(key=lambda c: -c["ev"])
    print(f"\n{len(rows)} of {len(cands)} priced in {time.time() - t0:.0f}s, best first. PM: Polymarket after its fee. NV: Novig. K: Kalshi.")
    for c in rows[:a.top or None]:
        print(lines(c))
    if rows:
        nv = [c for c in rows if c.get("novig_x")]
        kx = [c for c in rows if c.get("kalshi_x")]
        raw = statistics.median(c["j"] * c["raw_x"] - 1 for c in rows)
        print(f"\nMedian EV {statistics.median(c['ev'] for c in rows):+.1%} after the fee ({raw:+.1%} before it); above fair on {sum(1 for c in rows if c['ev'] > 0)} of {len(rows)}.")
        print(f"Pays more than Novig on {sum(1 for c in nv if c['slip_x'] > c['novig_x'])} of the {len(nv)} Novig priced." if nv else "Novig priced none of them.")
        if not a.kalshi:
            print("Kalshi was not asked.")
        elif kx:
            print(f"Pays more than Kalshi on {sum(1 for c in kx if c['slip_x'] > c['kalshi_x'])} of the {len(kx)} Kalshi priced.")
        else:
            import collections
            why = collections.Counter(c.get("kalshi_why") or "no reason given" for c in rows).most_common(2)
            print("Kalshi priced none of them: " + "; ".join(f"{w} ({n})" for w, n in why) + ".")


if __name__ == "__main__":
    main()
