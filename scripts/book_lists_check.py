#!/usr/bin/env python3
"""The scanners read Kalshi's and Polymarket's market lists off the live feeds' own read of them (book_lists.py;
Max, 12-8: "It seems not best practice to keep asking for full market list every time ... I'm talking the normal
scanner"). The REST calls are stand-ins that count; no network, no key.

  python3 scripts/book_lists_check.py      # last line: ALL BOOK LISTS CHECKS PASS
"""
import json
import os
import sys
import tempfile
import time

D = tempfile.mkdtemp(prefix="booklists_")
os.environ["NOVIG_LIVE_DIR"] = D
for k in ("BOOK_LIST", "BOOK_LIVE", "BOOK_LIST_MAX_AGE_S"):
    os.environ.pop(k, None)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import book_lists as BL  # noqa: E402
import live_books as LB  # noqa: E402
import scan_kalshi as K  # noqa: E402
import kalshi_api  # noqa: E402  Kalshi's client: call is its own
import scan_polymarket as P  # noqa: E402
import scan_books as S  # noqa: E402

bad = 0


def ok(c, what):
    global bad
    bad += not c
    print(("ok   " if c else "FAIL ") + what)


def age(name, s):
    p = os.path.join(D, name)
    t = time.time() - s
    os.utime(p, (t, t))


SOON = time.time() + 3 * 3600
OCC = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(SOON + K.TIP_S))


def km(t, line, bid="0.4000", ask="0.4500"):
    return {"ticker": f"KXNBAPTS-26DEC08SASBOS-SASSCASTLE5-{t}", "event_ticker": "KXNBAPTS-26DEC08SASBOS", "floor_strike": line,
            "yes_sub_title": "Stephon Castle: 15+", "occurrence_datetime": OCC, "yes_bid_dollars": bid, "yes_ask_dollars": ask,
            "yes_bid_size_fp": "100.00", "yes_ask_size_fp": "80.00"}


CALLS = {"k": 0, "p": 0}
REST_K = [km(15, 14.5), km(20, 19.5)]


def kcall(method, path, query=None, signed=True, **kw):
    CALLS["k"] += 1
    return 200, {"markets": REST_K, "cursor": None}


K.call = kalshi_api.call = kcall   # scan_kalshi's own name for it, and its owner's (kalshi_api.py), which the list reads call

# -- save and load
BL.save("kalshi", {"KXNBAPTS": [km(15, 14.5)]})
ok(BL.load("kalshi", "KXNBAPTS") == [km(15, 14.5)] and BL.fresh("kalshi"), "a saved series reads back")
m0 = os.stat(os.path.join(D, "kalshi_list.KXNBAPTS.json")).st_mtime_ns
age("kalshi_list.KXNBAPTS.json", 50)
m1 = os.stat(os.path.join(D, "kalshi_list.KXNBAPTS.json")).st_mtime_ns
BL.save("kalshi", {"KXNBAPTS": [km(15, 14.5)]})
ok(os.stat(os.path.join(D, "kalshi_list.KXNBAPTS.json")).st_mtime_ns == m1 != m0 and BL.fresh("kalshi", "KXNBAPTS"),
   "the same list again: its file not written, the head says it was read now")
ok(BL.load("kalshi", "KXNBA3PT") is None, "a series the feed doesn't read: None (REST)")
h = json.load(open(os.path.join(D, "kalshi_list.json")))
h["parts"]["KXNBAPTS"] = time.time() - 400
json.dump(h, open(os.path.join(D, "kalshi_list.json"), "w"))
ok(BL.load("kalshi", "KXNBAPTS") is None, "a series last read over 300 s ago: None (REST)")
BL.save("kalshi", {"KXNBAPTS": [km(15, 14.5)]})
os.environ["BOOK_LIST"] = "0"
ok(BL.load("kalshi", "KXNBAPTS") is None, "BOOK_LIST=0: None (REST)")
os.environ.pop("BOOK_LIST")
BL.BYPASS["kalshi"] = True
ok(BL.load("kalshi", "KXNBAPTS") is None, "BYPASS: None (REST)")
BL.BYPASS["kalshi"] = False

# -- scan_kalshi
CALLS["k"] = 0
got = K._markets("KXNBAPTS")
ok(CALLS["k"] == 0 and [m["ticker"] for m in got] == [km(15, 14.5)["ticker"]], "_markets: off the saved list, no call")
ok(K._markets("KXNBAPTS", fresh=True) == REST_K and CALLS["k"] == 1, "_markets(fresh=True): REST (the feed's own read)")
CALLS["k"] = 0
ok(K._markets("KXNBA3PT") == REST_K and CALLS["k"] == 1, "a series not saved: REST")
json.dump({"gen": 1, "props": {}, "starts": {}}, open(os.path.join(D, "kalshi_live_index.1.json"), "w"))
json.dump({"state": "live", "at": time.time(), "index": "kalshi_live_index.1.json",
           "m": {km(15, 14.5)["ticker"]: [0.51, 0.53, 40.0, 0]}}, open(os.path.join(D, "kalshi_live.json"), "w"))
got = K._markets("KXNBAPTS")[0]
ok(got["yes_bid_dollars"] == "0.5100" and got["yes_ask_dollars"] == "0.5300" and got["yes_bid_size_fp"] == "40.00",
   "the Kalshi feed's book on the saved market")
ok(BL.load("kalshi", "KXNBAPTS")[0]["yes_bid_dollars"] == "0.4000", "the saved list itself unchanged")
CALLS["k"] = 0
pr = K.kalshi_props(None, {"KXNBAPTS": "pts"})
k15 = (pr.get("stephoncastle") or {}).get("stats", {}).get("pts", [{}])[0]
ok(CALLS["k"] == 0 and k15.get("line") == 14.5 and k15.get("bid") == 0.51 and k15.get("size") == 40.0,
   "kalshi_props off the saved list with the feed's book, no call")

# -- scan_polymarket
def pcall(method, path, query=None, signed=True, **kw):
    CALLS["p"] += 1
    if path.endswith("/events"):
        return 200, {"events": []}
    return 200, {"marketData": {"bids": [{"px": {"value": "0.30"}, "qty": "50"}], "offers": [{"px": {"value": "0.35"}, "qty": "50"}]}}


P.call = pcall
now = time.time() * 1000
EV = [[now + 3600e3, "nba-sas-bos", {"slug": "nba-sas-bos", "markets": []}], [now - 60e3, "nba-old", {"slug": "nba-old"}],
      [now + 30 * 3600e3, "nba-later", {"slug": "nba-later", "markets": []}]]
BL.save("polymarket", {"nba": EV})
P._EVENTS.clear()
got = P.events("nba")
ok(CALLS["p"] == 0 and [x[1] for x in got] == ["nba-sas-bos", "nba-later"], "events: off the saved games, started ones left out, no call")
P._EVENTS.clear()
ok([x[1] for x in P.events("nba", before=now + 5 * 3600e3)] == ["nba-sas-bos"], "events(before): the saved games before it")
P._EVENTS.clear()
P.events("nba", fresh=True)
ok(CALLS["p"] == 1, "events(fresh=True): REST")
P._EVENTS.clear()
CALLS["p"] = 0
P.events("nfl")
ok(CALLS["p"] == 1, "a league not saved: REST")
CALLS["p"] = 0
ok(P.book("nba-x-pts-15") == (0.3, 0.35, 50.0) and CALLS["p"] == 1, "book: REST where the feed hasn't the market")
json.dump({"gen": 1, "props": {}, "starts": {}}, open(os.path.join(D, "polymarket_live_index.1.json"), "w"))
json.dump({"state": "live", "at": time.time(), "index": "polymarket_live_index.1.json",
           "m": {"nba-x-pts-15": [0.41, 0.44, 25.0, 0]}}, open(os.path.join(D, "polymarket_live.json"), "w"))
for c in LB._C.values():
    c.update(stamp=None, live=None)
CALLS["p"] = 0
ok(P.book("nba-x-pts-15") == (0.41, 0.44, 25.0) and CALLS["p"] == 0, "book: the Polymarket feed's, no call")

# -- Fetch PM (scan_books): the feed's list, no file of its own
CALLS["k"] = 0
REST_K.append(km(25, 24.5))
row = {"player": "Stephon Castle", "starts": int(SOON * 1000), "legs": [{"stat": "pts", "line": 14.5, "side": "over"}]}
r = S.price(row, "prophetx", "nba", ["kalshi"], find=True)["kalshi"]
ok(r.get("ids") == [km(15, 14.5)["ticker"]] and CALLS["k"] == 0 and not any(f.startswith("books_cache.kalshi") for f in os.listdir(D)),
   "Fetch PM off the feed's list: no call, no cache file")
row["legs"][0]["line"] = 24.5
r = S.price(row, "prophetx", "nba", ["kalshi"], find=True)["kalshi"]
ok(r.get("ids") == [km(25, 24.5)["ticker"]] and CALLS["k"] == 1, f"a line not on the feed's list yet: read REST once, found ({CALLS['k']})")
ok(BL.BYPASS["kalshi"] is False, "the bypass is off again after")
print("ALL BOOK LISTS CHECKS PASS" if not bad else f"{bad} BOOK LISTS CHECK(S) FAILED")
sys.exit(1 if bad else 0)
