#!/usr/bin/env python3
"""ProphetX's market lists read once by px_list.py and taken by the scans and Fetch PM off its saved copy (book_lists;
Max, 12-8: "Do the same for ProphetX"). ProphetX's API is a stand-in that counts calls; no network, no key.

  python3 scripts/px_list_check.py      # last line: ALL PX LIST CHECKS PASS
"""
import os
import sys
import tempfile
import time

D = tempfile.mkdtemp(prefix="pxlist_")
os.environ.update(NOVIG_LIVE_DIR=D, PROPHETX_ACCESS_KEY="px-a", PROPHETX_SECRET_KEY="px-s", BOOK_LIVE="0")
os.environ.pop("BOOK_LIST", None)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import book_lists as BL  # noqa: E402
import scan_prophetx as X  # noqa: E402
import px_list  # noqa: E402
import scan_books as S  # noqa: E402

bad = 0


def ok(c, what):
    global bad
    bad += not c
    print(("ok   " if c else "FAIL ") + what)


SOON = time.time() + 3 * 3600
SCHED = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(SOON))
N = {"login": 0, "events": 0, "markets": 0, "pub": 0}
LINES = [14.5, 19.5]


def strike(ln, sid):
    return {"status": "active", "strike": ln, "selections": [[{"outcome_id": X.OVER, "strike_id": f"o{sid}", "price": -110, "quantity": 50}],
                                                            [{"outcome_id": X.UNDER, "strike_id": f"u{sid}", "price": -110, "quantity": 50}]]}


def http(url, body=None, headers=None, timeout=30):
    if url.endswith("/auth/login"):
        N["login"] += 1
        return 200, {"data": {"access_token": "tok"}}
    if "/mm/get_sport_events" in url:
        N["events"] += 1
        if N.get("morning"):   # ProphetX's "data_not_found": no NBA game open yet (12-16, its morning gap)
            return 404, {"code": "data_not_found"}
        return 200, {"data": {"sport_events": [{"event_id": 901, "name": "SAS @ BOS", "status": "not_started", "scheduled": SCHED}]}}
    if "/v4/mm/get_multiple_markets" in url:
        N["markets"] += 1
        return 200, {"data": {"901": {"markets": [{"id": 77, "sub_type": "player_total_points", "name": "Stephon Castle Total Points",
                                                    "status": "active", "market_strikes": [strike(ln, i) for i, ln in enumerate(LINES)]}]}}}
    if url.startswith(X.PUB):
        N["pub"] += 1
        if url.endswith("/events") or "/events?" in url:
            return 200, {"data": [{"id": 5001, "scheduled": SCHED, "status": "not_started",
                                   "competitors": [{"id": 11, "abbreviation": "KC", "name": "Kansas City Chiefs"},
                                                   {"id": 12, "abbreviation": "LAR", "name": "Los Angeles Rams"}]}]}
        return 200, {"data": {"markets": [{"id": 3, "subType": "player_total_receptions", "status": "active", "name": "Travis Kelce Total Receptions",
                                           "marketLines": [{"outcomes": [{"id": X.OVER, "line": 4.5, "lineID": "L45o"}, {"id": X.UNDER, "line": 4.5, "lineID": "L45u"}],
                                                            "selections": []}]}]}}
    return 404, None


X._http = http

# -- the reader
said = px_list.read_once()
ok(said.get("nba_props") == 1 and all(said.get(p) == 1 for p, _, _ in px_list.PUB) and N["login"] == 1,
   f"px_list reads NBA props (one login) and every public tournament: {said}")
nfl = BL.load("prophetx", "pub%d" % X.NFL)
ok(BL.fresh("prophetx") and nfl and nfl[0][1] == 5001 and nfl[0][2] == [[11, "KC"], [12, "LAR"]] and BL.load("prophetx", "nba_props"),
   "saved for the scans: each game with its team ids as read, and the NBA props")
before = dict(N)
px_list.read_once()
ok(N["login"] == 1 and N["events"] == before["events"] + 1, "a second read within TOKEN_S keeps the login")
px_list._TOK["at"] = time.time() - px_list.TOKEN_S - 1
px_list.read_once()
ok(N["login"] == 2, "after TOKEN_S: a new login")

# -- the scans off the saved copy
BL.BYPASS["prophetx"] = False
X._SESSION.clear()
c0 = dict(N)
got = X.px_lines()
ok(N == c0 and [r["line"] for r in got["stephoncastle"]["lines"]["pts"]] == LINES, "px_lines off the saved list: no call, no login")
p = X.px_nfl_props()
ok(N == c0 and p.get("traviskelce", {}).get("stats", {}).get("rec", [{}])[0].get("line") == 4.5 and p["traviskelce"]["teams"] == ["KC", "LAR"],
   "px_nfl_props off the saved list: no call; the teams by their ids as read")
X._NFL.clear()
ok(X.px_nfl(before=SOON * 1000 - 1000) == [] and N == c0, "px_nfl(before): the saved games before it")
X._NFL.clear()
h = BL._load("prophetx_list.json")
h["parts"]["pub%d" % X.NFL] = time.time() - 400
import json  # noqa: E402
json.dump(h, open(os.path.join(D, "prophetx_list.json"), "w"))
X.px_nfl()
ok(N["pub"] > c0["pub"], "a stale part: read over REST")
X._NFL.clear()

# -- Fetch PM
px_list.read_once()
BL.BYPASS["prophetx"] = False
X._SESSION.clear()
c1 = dict(N)
row = {"player": "Stephon Castle", "starts": int(SOON * 1000), "legs": [{"stat": "pts", "line": 14.5, "side": "over"}]}
r = S.price(row, "kalshi", "nba", ["prophetx"], find=True)["prophetx"]
ok(r.get("ids") == ["o0"] and N == c1, f"Fetch PM off the saved list: no call ({r})")
LINES.append(24.5)
row["legs"][0]["line"] = 24.5
r = S.price(row, "kalshi", "nba", ["prophetx"], find=True)["prophetx"]
ok(r.get("ids") == ["o2"] and N["markets"] == c1["markets"] + 1 and not BL.BYPASS["prophetx"],
   f"a line not on the saved list: read REST once, found, the bypass off again ({r})")
row["legs"][0]["line"] = 29.5
r = S.price(row, "kalshi", "nba", ["prophetx"], find=True)["prophetx"]
ok("does not list" in str(r.get("why")), f"a line not there at all: no ({r.get('why')})")
# -- the morning gap (12-16): get_sport_events answers 404 with no NBA game open; an empty slate, not a failed read
N["morning"] = 1
X._SESSION.clear()
said = px_list.read_once()
ok(said.get("nba_props") == 0, f"a 404 on the NBA events: nba_props 0, not an error ({said.get('nba_props')})")
ok(X.nba_props_raw() == {"evs": {}, "markets": {}}, "nba_props_raw on the 404: no games, no markets asked")
X._NBAD.clear()
BL.BYPASS["prophetx"] = True
ok(X.px_lines() == {} and X._NBAD.get("games") == 0, "px_lines: no players, no games counted (the pass says 'Nothing listed yet')")
BL.BYPASS["prophetx"] = False
N["morning"] = 0
print("ALL PX LIST CHECKS PASS" if not bad else f"{bad} PX LIST CHECK(S) FAILED")
sys.exit(1 if bad else 0)
