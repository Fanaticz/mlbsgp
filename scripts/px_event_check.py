#!/usr/bin/env python3
"""Fetch PM's ProphetX ask for an NFL slip sends the game's id as a number (Max, 12-6: "Why do none of these have
PX??"). ProphetX's NFL readers keep the id as text; sent as text, ProphetX answers 400 "invalid_params", which the
page showed as "won't combine these legs". No network: ProphetX's markets and its quote are stand-ins.

  python3 scripts/px_event_check.py      # last line: ALL PX EVENT CHECKS PASS
"""
import os
import sys

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, HERE)

import scan_books as B  # noqa: E402
import scan_prophetx as X  # noqa: E402

fails = []


def ok(c, what):
    print(("ok   " if c else "FAIL ") + what)
    if not c:
        fails.append(what)


EID = 1234567   # ProphetX's sportEventId for MIN @ CAR
START = 1765000000000


def side(lid, oid, line=None):
    return {"lineID": lid, "id": oid, "line": line}


# Cousins's pass attempts at 33.5 and CAR +6.5, as px_nfl_props / px_nfl_games give them (the event as text)
att = {"line": 33.5, "ticker": X._tick(EID, 11, side("att-o", 1, 33.5), side("att-u", 2, 33.5), 33.5, 33.5), "event": str(EID)}
spr = {"line": 6.5, "ticker": X._tick(EID, 22, side("min-6.5", 3, -6.5), side("car+6.5", 4, 6.5), -6.5, 6.5),
       "event": str(EID), "team": "MIN"}
X.px_nfl_props = lambda *a, **k: {"kirkcousins": {"name": "Kirk Cousins", "game": EID, "starts": START, "stats": {"att": [att]}}}
X.px_nfl_games = lambda *a, **k: {EID: {"starts": START, "cover": [spr]}}

sent = []


def http(url, body=None, headers=None, timeout=30):
    sent.append(body)
    if not all(isinstance(m["sportEventId"], int) for m in body["marketLines"]):
        return 400, {"success": False, "error": "invalid_params", "message": "Invalid request parameters"}
    return 200, {"data": {"offers": [{"odds": 250, "stake": 500}]}}


X._http = http
X.AGAIN_S = 0
row = {"player": "Kirk Cousins", "team": "MIN", "starts": START, "book": "kalshi",
       "legs": [{"stat": "att", "line": 33.5, "side": "over", "text": "34+ PASS ATT"},
                {"stat": "cover", "text": "CAR +6.5"}]}
gen = B.generic(row, "nfl")
ok(gen == [("prop", None, "att", 33.5, "over"), ("game", "cover", "CAR", True, 6.5, False)], f"the slip's legs read: {gen}")
got = B.on_prophetx(row, "kalshi", gen, False)
ok(sent and all(m["sportEventId"] == EID and isinstance(m["sportEventId"], int) for b in sent for m in b["marketLines"]),
   "the event id is sent as a number")
ok([m["lineId"] for m in sent[0]["marketLines"]] == ["att-o", "car+6.5"], "the Over on attempts and CAR's side of the spread")
ok([m["line"] for m in sent[0]["marketLines"]] == [33.5, 6.5], "each leg's own quote line")
ok(got.get("x", 0) > 3, f"priced: {got}")

# a slip whose event is already a number (the boards' own) is sent unchanged
sent.clear()
X.ask({"event": EID, "legs": [{"id": "att-o", "market": 11, "side": "over", "line": 33.5}]}, 100)
ok(sent[0]["marketLines"][0]["sportEventId"] == EID, "a number stays the same number")

print("ALL PX EVENT CHECKS PASS" if not fails else f"{len(fails)} FAILED")
sys.exit(1 if fails else 0)
