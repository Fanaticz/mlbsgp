#!/usr/bin/env python3
"""A settled combo's legs, off Kalshi's list and then its archive (kalshi_api.settled_legs; 12-23).
Kalshi keeps a market settled some seven weeks ago at /historical/markets alone, which refuses mve_filter beside
tickers. A made-up Kalshi; no network, no key. Expected final line: "PASS"."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import kalshi_api as K  # noqa: E402

fails = []


def ok(c, what):
    print(("ok   " if c else "FAIL ") + what)
    if not c:
        fails.append(what)


def mk(t):
    return {"ticker": t, "yes_sub_title": "words of " + t, "mve_selected_legs": [{"market_ticker": "A-1", "side": "yes"}, {"market_ticker": "A-2", "side": "no"}]}


asked = []


def call(method, path, body=None, query=None, signed=True, retry=True):
    q = query or {}
    if path == "/portfolio/settlements":
        return 200, {"settlements": [{"ticker": "KXMVE-S", "market_result": "scalar", "yes_count_fp": "10.00", "yes_total_cost_dollars": "5.00",
                                      "revenue_dollars": "4.00", "value_dollars": "0.4000", "settled_time": "2026-11-26T04:47:39Z"}]}
    want = q["tickers"].split(",")
    asked.append((path, want))
    if path == "/markets":
        return (200, {"markets": [mk(t) for t in want if "NEW" in t]}) if not DOWN else (500, {})
    if "mve_filter" in q:
        return 400, {"code": "bad_request"}
    return 200, {"markets": [mk(t) for t in want if "OLD" in t]}


DOWN = False
K.call = call
rows = K.settled_legs([{"ticker": t} for t in ("KXMVE-NEW1", "KXMVE-OLD1", "KXMVE-NONE", "KXNBAPTS-X")])
by = {r["ticker"]: r for r in rows}
ok(len(by["KXMVE-NEW1"]["legs"]) == 2, "a combo on Kalshi's list has its legs")
ok(by["KXMVE-OLD1"].get("legs") == [{"id": "A-1", "side": "yes"}, {"id": "A-2", "side": "no"}] and by["KXMVE-OLD1"]["title"] == "words of KXMVE-OLD1", "one moved to the archive has its legs and words off it")
ok("legs" not in by["KXMVE-NONE"] and by["KXNBAPTS-X"]["single"] and by["KXNBAPTS-X"]["legs"] == [{"id": "KXNBAPTS-X", "side": "yes"}], "one on neither keeps none; a single is its own one leg")
ok(asked[2] == ("/historical/markets", ["KXMVE-OLD1", "KXMVE-NONE", "KXNBAPTS-X"]), "the archive is asked only for the ones not on the list")
asked.clear()
K.settled_legs([{"ticker": "KXMVE-NEW1"}])
ok(len(asked) == 1, "nothing missing: the archive is not asked")
s = K.settlements()[0]
ok(s["value"] == 0.4 and s["revenue"] == 4.0 and s["result"] == "scalar", "a settlement carries what a contract paid")


def pos(method, path, body=None, query=None, signed=True, retry=True):
    legs = [{"market_ticker": "KXNBAPTSPROT-26DEC23PORBOS-PORSHENDERSON00-15", "side": "yes"}, {"market_ticker": "KXNBAREB-26DEC23PORBOS-PORSHENDERSON00-4", "side": "yes"}]
    if path == "/portfolio/positions":
        return 200, {"market_positions": [{"ticker": t, "position_fp": "10", "market_exposure_dollars": "2.00"} for t in ("KXMVE-A", "KXMVE-B")] + [{"ticker": "KXNBASPREAD-26DEC23PORBOS-POR4", "position_fp": "-10", "market_exposure_dollars": "6.00", "last_updated_ts": "2026-12-23T18:00:00.5Z"},
            {"ticker": "KXNFLOROTY-27-CTAT", "position_fp": "10", "market_exposure_dollars": "5.00"}]}
    if path == "/markets" and "mve_filter" not in query:
        return 200, {"markets": [{"ticker": "KXNBASPREAD-26DEC23PORBOS-POR4", "yes_sub_title": "Portland wins by over 3.5 Points", "title": "POR at BOS: Spread"}, {"ticker": "KXNFLOROTY-27-CTAT", "yes_sub_title": "Carnell Tate", "title": "Will Carnell Tate win the Offensive Rookie of the Year?"}]}
    if path == "/markets":   # (B comes with no legs: asked by itself)
        return 200, {"markets": [{"ticker": "KXMVE-A", "yes_sub_title": "a", "mve_selected_legs": legs}, {"ticker": "KXMVE-B", "yes_sub_title": "b"}]}
    return 200, {"market": {"ticker": path.split("/")[-1], "yes_sub_title": "b", "mve_selected_legs": legs}}


K.call = pos
A, B, one, season = K.positions()
ok(one.get("single") and one["title"] == "no Portland wins by over 3.5 Points" and one["legs"] == [{"id": "KXNBASPREAD-26DEC23PORBOS-POR4", "side": "no"}] and not A.get("single"), "an open market that is no combo is given as a single, its No said")
ok(one["at"] == 1798048800000 and not one.get("ask") and season["ask"].startswith("Will Carnell Tate win") and season["at"] is None, "when it last changed; a market of no game says what it is about")
want = [{"id": "KXNBAPTS-26DEC23PORBOS-PORSHENDERSON00-15", "side": "yes", "prot": True}, {"id": "KXNBAREB-26DEC23PORBOS-PORSHENDERSON00-4", "side": "yes"}]
ok(A["legs"] == want and not A.get("alone"), "a leg with protection on is given as the plain market, marked")
ok(B["legs"] == want and B.get("alone"), "an open combo the list has no legs for is asked by itself")
print("PASS" if not fails else f"{len(fails)} FAILED")
sys.exit(1 if fails else 0)
