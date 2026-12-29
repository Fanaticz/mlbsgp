#!/usr/bin/env python3
"""Checks for a player's longest reception with his catches and his yards on the NFL boards
(builds.nfl_longs, scan.nfl_long_candidates, nfl_long_r; public/data/nfl_longest_correlations.json), with made-up markets: no network.

  python3 scripts/nfl_longest_check.py      # last line: ALL NFL LONGEST CHECKS PASS
"""
import json
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
import scan  # noqa: E402
import novig  # noqa: E402

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


rows = json.load(open(scan.NFL_LONG))["rows"]
ok(len(rows) == 165, f"the data file: 11 buckets x 5 cuts x 3 pairs ({len(rows)} rows)")
R = lambda pos, n, pair, over: scan.nfl_long_r(rows, pos, n, pair, over)   # noqa: E731
ok(0.33 < R("WR", 4.5, "rec_long", 0.45) < 0.46 and 0.74 < R("WR", 4.5, "yds_long", 0.45) < 0.84, "a receiver at 4.5 catches near even money: catches about 0.39, yards about 0.79")
ok(R("WR", 2.5, "rec_long", 0.45) > R("WR", 4.5, "rec_long", 0.45) > R("WR", 6.5, "rec_long", 0.45), "the r falls with his catches")
ok(R("WR", 4.5, "rec_long", 0.60) > R("WR", 4.5, "rec_long", 0.45) > R("WR", 4.5, "rec_long", 0.25), "and as the lines get harder")
ok(R("WR", 1.9, "rec_long", 0.45) is None and R("QB", 9, "rec_long", 0.45) is None, "none under 2 catches, or for a QB")
ok(0 < R("RB", 12, "rec_long", 0.95) < 1 and 0 < R("TE", 12, "yds_long", 0.02) < 1, "past the measured lines and catches: the last r, no further")

# the catches he is expected to have: off his line, not his season (Max, 12-29: "Targets can move around based on injuries")
season = lambda p, k: p.get(k)   # noqa: E731
T = lambda *x, **k: scan.catches_today({"rec_mean": 3.0, "yds_mean": 40.0}, season, *x, **k)   # noqa: E731
ok(5.4 < T((5.5, 0.5)) < 6.0 and T((5.5, 0.6)) > T((5.5, 0.5)) > T((5.5, 0.4)) and abs(T((5.5, 0.35)) - T((4.5, 0.53))) < 0.3, "a line of 5.5 at even money is about 5.7 catches, more with the Over juiced, whatever his season")
ok(abs(T(None, 36.0) - 3.0) < 0.01 and T(None, 54.0) == 4.5, "no catches line: his season's catches moved by his yards line")
ok(T(None, None) is None and scan.catches_today({}, season, None, 50.0) is None, "neither: none")


def mk(who, stat, line, p):
    i = f"{who}-{stat}-{line}"
    return {"marketId": i, "eventId": "e1", "startsTs": 9e12, "marketType": novig.ALL_TYPES[stat], "description": f"{who} {line} {novig.ALL_TYPES[stat]}",
            "strike": line, "volume": 1000, "status": "OPEN",
            "outcomes": [{"outcomeId": f"{i}-{s}", "name": f"{n} {line}", "bid": {"price": f"{q - 0.01:.3f}", "qty": "500"}}
                         for s, n, q in (("o", "Over", p), ("u", "Under", 1 - p))]}


players = [{"name": n, "athlete_id": n, "group": g, "team_abbr": "DAL", "rec_mean": t * 0.65, "yds_mean": t * 8.0} for n, g, t in
           (("Main Man", "WR", 8.0), ("One Catch", "WR", 4.0), ("Low Line", "RB", 3.5), ("Few Targets", "TE", 2.0), ("No Market", "WR", 8.0))]
M = [mk("Main Man", "rec", 5.5, 0.50), mk("Main Man", "yds", 66.5, 0.50), mk("Main Man", "long", 23.5, 0.48),
     mk("One Catch", "rec", 2.5, 0.50), mk("One Catch", "yds", 17.5, 0.50), mk("One Catch", "long", 17.5, 0.40),
     mk("Low Line", "rec", 0.5, 0.88), mk("Low Line", "yds", 14.5, 0.50), mk("Low Line", "long", 9.5, 0.50),
     mk("Few Targets", "rec", 1.5, 0.50), mk("Few Targets", "yds", 16.5, 0.50), mk("Few Targets", "long", 11.5, 0.50),
     mk("No Market", "rec", 5.5, 0.50), mk("No Market", "yds", 66.5, 0.50)]
novig.fetch = lambda lg, stats: [m for m in M if novig.STAT[m["marketType"]] in stats]
scan.kalshi_blend = lambda *a, **k: None
real = json.load(open(scan.NFL_DATA))["seasons"]
load = json.load
scan.json = types.SimpleNamespace(load=lambda f: {"seasons": real, "players": players} if "nfl_correlations" in f.name else load(f))
a = types.SimpleNamespace(min_r=0.25, unders=True, max=None, max_spread=0.05)
cs = scan.nfl_long_candidates(a)
for c in cs:
    print(f"  {c['player']:12} {c['label']:48} r {c['r']:.3f}  chance {c['j']:.4f}")
by = {(c["player"], c["label"]): c for c in cs}
mine = [c for c in cs if c["player"] == "Main Man"]
ok(len(mine) == 6, "a receiver with all three lines: two pairs and the three, Over and Under")
two, three = by.get(("Main Man", "6+ REC · 24+ LONG REC")), by.get(("Main Man", "6+ REC · 67+ YDS · 24+ LONG REC"))
yl = by.get(("Main Man", "67+ YDS · 24+ LONG REC"))
ok(two and three and yl and three["j"] < two["j"] < yl["j"] < 0.48, "the three hit less than catches + longest, those less than yards + longest, that less than the longest alone")
ok(three and three["tri_fix"] == 0.98 and len(three["rs"]) == 3 and three["key"].count(",") == 2, "the three carry their pair r's and the 2% cut for the minute refresh")
und = by.get(("Main Man", "U5.5 REC · U66.5 YDS · U23.5 LONG REC"))
ok(und and und["tri_fix"] == 1.0, "all Under: no cut")
ok(not [c for c in cs if c["player"] == "One Catch"], "a longest-catch line at his yards line: that Over wins the yards, not asked")
low = [c for c in cs if c["player"] == "Low Line"]
ok(low and not [c for c in low if any(x["stat"] == "rec" and x["side"] == "under" for x in c["legs"])], "no Under under 1 catch")
ok(not [c for c in cs if c["player"] in ("Few Targets", "No Market")], "a line that says under 2 catches, or no longest-catch market: none")
M.append(mk("Main Man", "rec", 3.5, 0.50))
M.pop(0)   # the same player, his catches line down two
low2 = {c["label"]: c["r"] for c in scan.nfl_long_candidates(a)}
ok(low2["4+ REC · 24+ LONG REC"] > two["r"] + 0.05, f"his line falls from 5.5 to 3.5: catches + longest goes from r {two['r']:.2f} to {low2['4+ REC · 24+ LONG REC']:.2f}, his season the same")
ok("long" not in scan.NFL_STATS and "long" not in scan.STACK_PROPS, "the other NFL builds do not read the market")

# Kalshi's and Polymarket's own markets, worded as they were listed on 12-28, through each book's reader (the slips the
# four books' boards make of such markets: builders_snapshot_check.py)
import scan_kalshi as K  # noqa: E402
import scan_polymarket as PM  # noqa: E402
K._markets = lambda s: [{"ticker": "KXNFLLONGREC-27JAN03DALNYG-DALCLAMB88-28", "event_ticker": "KXNFLLONGREC-27JAN03DALNYG", "strike_type": "greater",
                         "title": "CeeDee Lamb: longest reception over 27.5 yards", "yes_sub_title": "CeeDee Lamb: over 27.5 yards", "floor_strike": 27.5,
                         "occurrence_datetime": "2099-01-03T21:00:00Z", "yes_bid_dollars": "0.4900", "yes_ask_dollars": "0.5100"}] if s == "KXNFLLONGREC" else []
k = K.kalshi_props(series=K.NFL_SERIES).get(novig.norm("CeeDee Lamb"), {})
ok(k.get("team") == "DAL" and [r["line"] for r in k["stats"].get("long", [])] == [27.5], "Kalshi's market reads as his longest catch at 27.5")
PM.events = lambda *x, **y: [(9e12, "nyg-det", {"teams": [], "markets": [{"sportsMarketType": "football_player_longest_reception", "line": 8, "slug": "lrec-camska-gte8",
                                                 "metadata": {"playerName": "Cam Skattebo"}, "bestBidQuote": {"value": "0.5000"}, "bestAskQuote": {"value": "0.5100"}}]})]
PM._open = lambda m: True
q = PM.poly_props(league="nfl", sizes=False).get(novig.norm("Cam Skattebo"), {})
ok([r["line"] for r in q.get("stats", {}).get("long", [])] == [7.5], "Polymarket's 8+ reads as his longest catch at 7.5")
scan.NFL_LONG = "/nowhere.json"
ok(scan.nfl_long_candidates(a) == [], "no data file: no slips, and the pass goes on")
print(f"{len(fails)} FAILED" if fails else "ALL NFL LONGEST CHECKS PASS")
sys.exit(1 if fails else 0)
