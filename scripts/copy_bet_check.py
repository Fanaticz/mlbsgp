#!/usr/bin/env python3
"""copy_bet.py: a bettor's parlay priced and bought for ourselves (Max, 12-31: "Way to copy bets on bettor page"). Both books are stood in for by stubs of call(): no network, no
key, no bet.

  1. A price asks the book and accepts nothing; the EV and QK are off the fair given, and there are none with no fair.
  2. A buy takes a maker's answer at the price confirmed or a little under, with the right legs and sides, and asks for the whole stake once.
  3. It buys nothing at a worse price, at -EV where the EV shown was above nothing, with a game started, a leg closed, or no price confirmed.
Expected final line: "ALL COPY BET CHECKS PASS"
"""
import json
import os
import sys
import tempfile
import time

os.environ["NBA_DATA_DIR"] = os.environ["NOVIG_LIVE_DIR"] = tempfile.mkdtemp()
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import copy_bet as C  # noqa: E402
import kalshi_api  # noqa: E402
import scan_kalshi as SK  # noqa: E402
import scan_polymarket as SP  # noqa: E402

real = time.sleep
time.sleep = lambda s: real(min(s, 0.02))
SENT, W = [], {"bid": 0.6, "status": "active", "held": 0.0}


def ok(c, m):
    if not c:
        print("FAIL " + m)
        sys.exit(1)
    print("ok   " + m)


def kcall(method, path, body=None, query=None, **kw):
    SENT.append((method, path, body))
    if path == "/markets":
        return 200, {"markets": [{"ticker": t, "event_ticker": t.rsplit("-", 1)[0], "status": W["status"]} for t in query["tickers"].split(",")]}
    if path.startswith("/multivariate_event_collections/"):
        return 200, {"market_ticker": "KXMVE-1"}
    if path == "/communications/quotes":
        return 200, {"quotes": [{"id": "q", "status": "executed" if W["held"] else "open", "no_bid_dollars": str(W["bid"]), "creator_id": "m"}]}
    if path.endswith("/accept"):
        W["held"] = 100.0
    return (201, {"id": "r"}) if path == "/communications/rfqs" else (200, {})


def pcall(method, path, body=None, query=None, **kw):
    SENT.append((method, path, body))
    if path == "/v1/combos":
        return 200, {"combo": {"id": "caec-1", "state": "INSTRUMENT_STATE_OPEN"}}
    if path == "/v1/rfqs/quotes":
        return 200, {"quotes": [{"id": "q", "buyPrice": str(1 - W["bid"]), "creatorRfqUserId": "m"}]}
    if path.endswith("/accept"):
        W["held"] = 100.0
    return 200, {"rfqId": "r"}


kalshi_api.call = SK.call = kcall
SP.call = pcall
SK.open_rfq = lambda t, stake, older=0: (SENT.append(("RFQ", t, stake)), (201, {"id": "r"}))[1]
SK.position = SP.position = lambda t: (W["held"], W["held"] * 0.42)
SP._pace = lambda *a: None
SK.note_created = lambda *a: None

legs = [{"tk": "KXNBAGAME-1-LAL", "no": False}, {"tk": "KXNFLGAME-2-DAL", "no": True}]
K = {"book": "kalshi", "legs": legs, "starts": (time.time() + 3600) * 1000, "stake": 250, "fv": 0.45}
P = dict(K, book="poly", legs=[{"tk": "aec-nba-lal-bos-2027-01-01", "no": False}, {"tk": "aec-nfl-dal-nyg-2027-01-03", "no": True}])
bought = lambda: any(str(p).endswith("/accept") for _, p, _ in SENT)   # noqa: E731


def run(f, said, **w):
    W.update({"bid": 0.6, "status": "active", "held": 0.0}, **w)
    SENT.clear()
    return f(said)


for said, S, side in ((K, SK, ["yes", "no"]), (P, SP, ["SIDE_BUY", "SIDE_SELL"])):
    n = said["book"]
    r = run(C.price, said)
    x = S.slip_x(0.4)
    ok(abs(r["x"] - x) < 1e-6 and abs(r["ev"] - (0.45 * x - 1)) < 1e-6 and r["qk"] > 0 and not bought(), f"1. {n}: the price, its EV and QK, nothing accepted ({r['x']:.3f}x {r['ev']:+.1%})")
    r = run(C.price, dict(said, fv=None))
    ok(r["x"] > 1 and "ev" not in r and "fv" not in r, f"1. {n}: no fair, no EV said")
    go = dict(said, x=x, min_x=x * 0.97, min_ev=0)
    r = run(C.buy, go)
    b = next(b for _, p, b in SENT if "combos" in p or "multivariate" in p)
    ok(r.get("bet", {}).get("side") == "yes" and r["bet"]["stake"] == 250 and [L["side"] for L in b.get("legs") or b["selected_markets"]] == side and bought(), f"2. {n}: bought, its legs on their sides ({r})")
    ok(run(C.buy, go, bid=0.595).get("bet"), f"2. {n}: a little under the price is taken")
    r = run(C.buy, go, bid=0.55)
    asks = [s for s in SENT if s[0] == "RFQ" or s[1] == "/v1/rfqs"]
    ok("now pays" in r["error"] and not bought() and len(asks) == 1, f"3. {n}: a worse price is not, and it is asked once ({r['error']})")
    r = run(C.buy, dict(go, fv=0.40))
    ok("fair value" in r["error"] and not bought(), f"3. {n}: -EV by now ({r['error']})")
    ok(run(C.buy, dict(go, fv=0.40, min_ev=-1)).get("bet") and run(C.buy, dict(go, fv=None, min_ev=-1)).get("bet"), f"2. {n}: shown at -EV or with no FV, the price alone is the bar")
    r = run(C.buy, dict(go, starts=time.time() * 1000 - 1000))
    ok("started" in r["error"] and not SENT, f"3. {n}: a game on is not bet, nothing asked")
    ok("error" in run(C.buy, dict(go, x=0)) and not SENT, f"3. {n}: no price confirmed")
r = run(C.buy, dict(K, x=2.4, min_x=2.3, min_ev=0), status="closed")
ok("closed" in r["error"] and not bought(), "3. a leg closed on Kalshi")
was = kalshi_api.call
kalshi_api.call = lambda m, p, body=None, query=None, **kw: (lambda a: (a[0], {"markets": [dict(x, occurrence_datetime=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 3600))) for x in a[1]["markets"]]}) if p == "/markets" else a)(was(m, p, body, query, **kw))
ok("started" in run(C.price, K)["error"] and not any(s[0] == "RFQ" for s in SENT), "3. a game on by Kalshi's own time, whatever start was given")
print("ALL COPY BET CHECKS PASS")
