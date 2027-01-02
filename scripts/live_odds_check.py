#!/usr/bin/env python3
"""A live leg's price on Kalshi for My bets' projections (live_odds.py; Max, 1-2: "Are you using live odds to calc projection?", "Sure").
The market found by its game, player or side and number; one that fits two, or none, is not guessed; the price by the one rule for a line, a wide or
thin book left out. Kalshi is a stand-in: no network, no key. Expected final line: "ALL LIVE ODDS CHECKS PASS"."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import live_odds as O  # noqa: E402

fails = 0


def ok(c, what, got=None):
    global fails
    fails += not c
    print(("ok   " if c else "FAIL ") + what + ("" if c or got is None else f": {got}"))


def mk(t, bid, ask, sub="", size="500.00", **o):
    return dict({"ticker": t, "yes_sub_title": sub, "status": "active", "yes_bid_dollars": f"{bid:.4f}", "yes_ask_dollars": f"{ask:.4f}", "no_bid_dollars": f"{1 - ask:.4f}", "no_ask_dollars": f"{1 - bid:.4f}",
                 "yes_bid_size_fp": size, "yes_ask_size_fp": size, "no_bid_size_fp": size, "no_ask_size_fp": size}, **o)


E = "27JAN01BOSUTA"
M = [mk(f"KXNBAPTS-{E}-BOSDWHITE9-25", .60, .62, "Derrick White: 25+"), mk("KXNBAPTS-27JAN02BOSLAL-BOSDWHITE9-25", .1, .12, "Derrick White: 25+"), mk(f"KXNBAPTS-{E}-BOSDWHITE9-30", .20, .32, "Derrick White: 30+"),
     mk(f"KXNBAPTS-{E}-BOSPGEORGE8-35", .5, .52, "Paul George: 35+", size="3.00"), mk(f"KXNBASPREAD-{E}-BOS12", .70, .72), mk(f"KXNBASPREAD-{E}-UTA12", .01, .02), mk(f"KXNBATOTAL-{E}-225", .30, .32),
     mk(f"KXNBAGAME-{E}-BOS", .90, .92), mk(f"KXNBAGAME-{E}-UTA", .08, .10), mk(f"KXNBATOTAL-{E}-200", .99, 1, status="finalized")]
calls = []


def call(method, path, query=None, signed=True):
    calls.append((method, path, query, signed))
    if query.get("series_ticker") == "KXDOWN":
        raise RuntimeError("down")
    want = (query.get("tickers") or "").split(",")
    return 200, {"markets": [m for m in M if m["ticker"] in want or m["ticker"].split("-")[0] == query.get("series_ticker")]}


O.K.call = call
T = [["BOS"], ["UTAH", "UTA"]]
f = lambda s, n=None, **k: dict({"series": s, "day": "27JAN01", "teams": T, "n": n}, **k)   # noqa: E731
r = O.run([{"yes": True, "find": f("KXNBAPTS", 25, who="Derrick White")}, {"yes": False, "find": f("KXNBAPTS", 25, who="Derrick White")}, {"yes": True, "find": f("KXNBAPTS", 30, who="Derrick White")}, {"yes": True, "find": f("KXNBAPTS", 35, who="Paul George")},
           {"yes": True, "find": f("KXNBASPREAD", 12, code=["BOS"])}, {"yes": False, "find": f("KXNBASPREAD", 12, code=["BOS"])}, {"yes": True, "find": f("KXNBATOTAL", 225)}, {"yes": True, "find": f("KXNBAGAME", code=["UTAH", "UTA"])},
           {"id": f"KXNBATOTAL-{E}-200", "yes": True}, {"yes": True, "find": f("KXNBAPTS", 27, who="Derrick White")}, {"yes": True, "find": f("KXDOWN", 5, who="A B")}, {"id": f"KXNBASPREAD-{E}-BOS12", "yes": True}])
ok(r[0]["id"] == f"KXNBAPTS-{E}-BOSDWHITE9-25" and .58 < r[0]["p"] < .62, "a player's leg bet on another book: his market in that day's game, its price with no vig", r[0])
ok(.37 < r[1]["p"] < .41, "its Under: the No side", r[1])
ok("p" not in r[2] and "tight" in r[2]["why"] and "p" not in r[3] and "thin" in r[3]["why"], "a book 12c wide, or with 3 contracts: none, the stats stand", r[2:4])
ok(.69 < r[4]["p"] < .72 and .28 < r[5]["p"] < .31 and .29 < r[6]["p"] < .32, "a spread, the other side of it, a total", r[4:7])
ok(r[7]["id"] == f"KXNBAGAME-{E}-UTA" and .07 < r[7]["p"] < .10, "a winner, by either code of the team", r[7])
ok("p" not in r[8] and "finalized" in r[8]["why"], "a market already over: none", r[8])
ok(r[9] == {"id": None, "why": "not on Kalshi"}, "a number Kalshi does not list: none, not the nearest", r[9])
ok(r[10]["id"] is None and "not read" in r[10]["why"] and r[11]["p"] == r[4]["p"], "one listing down: said, the rest still priced", r[10])
ok(O.find(f("KXNBAPTS", 25, who="Derrick White"), M + [dict(M[0], ticker=f"KXNBAPTS-{E}-BOSOTHER1-25")]) is None, "two markets that fit: neither")
ok(all(c[0] == "GET" and c[1] == "/markets" and c[3] is False for c in calls) and sum(1 for c in calls if "tickers" in c[2]) == 1, "only public reads, the known tickers in one", calls)
print(f"{fails} FAILED" if fails else "ALL LIVE ODDS CHECKS PASS")
sys.exit(1 if fails else 0)
