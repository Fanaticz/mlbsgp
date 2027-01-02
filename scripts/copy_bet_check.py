#!/usr/bin/env python3
"""copy_bet.py: a bettor's parlay priced and bought for ourselves (Max, 12-31: "Way to copy bets on bettor page"). Both books are stood in for by stubs of call(): no network, no
key, no bet.

  1. A price asks the book and accepts nothing; the EV and QK are off the fair given, and there are none with no fair.
  2. A buy takes a maker's answer at the price confirmed or a little under, with the right legs and sides, and asks for the whole stake once.
  3. It buys nothing at a worse price, at -EV where the EV shown was above nothing, with a game started since the price, a leg closed, or no price confirmed.
  5. A leg won and the next game hours away is begun and not on: no fair, no ten seconds; the next game begun since the price stops the buy.
  4. With a game on: no fair, the market already there, a leg won is fine and one lost is not, and a price that jumped is not taken.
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
r = run(C.price, K)
ok(r.get("live") and "ev" not in r and "fv" not in r and not bought(), "3. a game on by Kalshi's own time, whatever start was given: priced as a live one, with no fair")
ok("started" in run(C.buy, dict(K, x=2.4, min_x=2.3, min_ev=0))["error"] and not any(s[0] == "RFQ" for s in SENT), "3. and not bought at a price from before the games")
kalshi_api.call = was
# 4. a game on (Max, 1-1: "I can take live bets"; "Make live links work")
SEL = [{"market_ticker": x["tk"], "side": "no" if x["no"] else "yes"} for x in legs]
M_ = {"sel": SEL, "res": {}, "combo": "active"}
kalshi_api.call = lambda m, p, body=None, query=None, **kw: (200, {"markets": [{"ticker": t, "event_ticker": t.rsplit("-", 1)[0], "status": "finalized" if M_["res"].get(t) else "active", "result": M_["res"].get(t, "")} if t != "KXMVE-9"
                                                                                else {"ticker": t, "status": M_["combo"], "mve_selected_legs": M_["sel"]} for t in query["tickers"].split(",")]}) if p == "/markets" else was(m, p, body, query, **kw)
calls = SK.call, SK.combos, SK.note_created, SK.too_good
L_ = dict(K, t="KXMVE-9", live=True, starts=time.time() * 1000 - 3600000)


def live(f, said, res=None, sel=None, combo="active", **w):
    SK.call, SK.combos, SK.note_created, SK.too_good = calls
    M_.update(res=res or {}, sel=sel or SEL, combo=combo)
    return run(f, said, **w)


r, x = live(C.price, L_), SK.slip_x(0.4)
ok(r["live"] and abs(r["x"] - x) < 1e-6 and "fv" not in r and ("RFQ", "KXMVE-9", 250.0) in SENT and not bought(), f"4. a live one is priced on the market already there, with no FV, nothing accepted ({r})")
go = dict(L_, x=x, min_x=x * 0.97, min_ev=-1, on=True)
ok(live(C.buy, go).get("bet", {}).get("side") == "yes" and not any("multivariate" in str(p) for _, p, _ in SENT), "4. and bought there; no new parlay is made of its legs")
ok(live(C.buy, go, res={"KXNBAGAME-1-LAL": "yes"}).get("bet"), "4. with a leg won and closed already, too")
ok("has lost" in live(C.price, L_, res={"KXNFLGAME-2-DAL": "yes"})["error"] and not any(s[0] == "RFQ" for s in SENT), "4. not with a leg lost")
ok("now pays" in live(C.buy, go, bid=0.55)["error"] and not bought(), "4. not at a worse price")
r = live(C.buy, go, bid=0.64)
ok("good deal more" in r.get("error", "") and not bought(), f"4. nor at one that jumped ({r})")
ok(live(C.buy, go, bid=0.605).get("bet"), "4. a little better is taken")
ok("not the ones" in live(C.price, L_, sel=SEL[:1])["error"] and "closed this parlay" in live(C.price, L_, combo="closed")["error"] and not any(s[0] == "RFQ" for s in SENT), "4. not if Kalshi's legs are others, or the parlay is closed")
SK.call, SK.combos, SK.note_created, SK.too_good = calls
p_ = dict(P, t="caec-1", live=True, starts=time.time() * 1000 - 3600000)
r, x = run(C.price, p_), SP.slip_x(0.4)
ok(r["live"] and "fv" not in r and run(C.buy, dict(p_, x=x, min_x=x * 0.97, min_ev=-1, on=True)).get("bet") and "good deal more" in run(C.buy, dict(p_, x=x, min_x=x * 0.97, min_ev=-1, on=True), bid=0.64).get("error", ""), "4. the same on Polymarket")
# 5. a game begun is not always one being played (Max, 1-2, on a card: "Fix it"): the Lakers won, the Cowboys hours away
H = 3600000
now = lambda: time.time() * 1000   # noqa: E731
two = lambda lal, dal, **k: [dict(legs[0], start=now() + lal, **k), dict(legs[1], start=now() + dal)]   # noqa: E731
won = {"KXNBAGAME-1-LAL": "yes"}
b_ = dict(L_, legs=two(-3 * H, 5 * H))
r = live(C.price, b_, res=won)
ok(r["live"] and r["on"] is False and "fv" not in r and ("RFQ", "KXMVE-9", 250.0) in SENT, f"5. one leg won, the next game hours away: begun, not on, still no FV ({r})")
ok(live(C.price, b_)["on"] is True, "5. that game begun and its leg not decided: on")
ok(live(C.price, dict(L_, legs=two(-3 * H, -H)), res=won)["on"] is True, "5. the second game begun: on")
ok(live(C.price, L_, res=won)["on"] is True, "5. a leg whose start nobody knows: taken as on")
g5 = dict(b_, x=x, min_x=x * 0.97, min_ev=-1, on=False)
ok(live(C.buy, g5, res=won).get("bet") and live(C.buy, g5, res=won, bid=0.64).get("bet"), "5. bought with nothing on, a better price too")
ok("has started since" in live(C.buy, dict(g5, legs=two(-3 * H, -1000)), res=won)["error"] and not any(s[0] == "RFQ" for s in SENT), "5. not at a price from before the second game began")
ok("good deal more" in live(C.buy, dict(g5, legs=two(-3 * H, -H), on=True), res=won, bid=0.64)["error"] and not bought(), "5. with one on, a price that jumped is still turned away")
ok("fv" in live(C.price, dict(K, legs=two(H, 5 * H))), "5. every game to come: our FV, whatever the market's own time says")
SK.call, SK.combos, SK.note_created, SK.too_good = calls
pl = [dict(P["legs"][0], start=now() - 3 * H, over=True), dict(P["legs"][1], start=now() + 5 * H)]
r = run(C.price, dict(p_, legs=pl))
ok(r["live"] and r["on"] is False and run(C.price, dict(p_, legs=[dict(pl[0], over=False), pl[1]]))["on"] is True, "5. the same on Polymarket")
print("ALL COPY BET CHECKS PASS")
