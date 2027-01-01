"""Check for the Kalshi NHL board's own-skater build (builds.nhl_own_candidates, kind "own": a skater's 1+ goal or
1+ assist with his own 2+ points; Max, 1-1). No network: Kalshi's board and the legs' prices are stand-ins.

  python3 scripts/nhl_own_check.py     # last line: PASS
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SK = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SK)
sys.path.insert(0, os.path.join(SK, "..", "nba-ast-pts-sgp"))

import novig  # noqa: E402
import scan  # noqa: E402
import scan_kalshi  # noqa: E402
import builds  # noqa: E402
import sgp  # noqa: E402

FAILS = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)


D = json.load(open(scan.NHL_DATA))
# a forward with his own r on both pairs, whatever today's file holds
P = next(p for p in D["players"] if p["grp"] == "F" and all((p["pairs"].get(k) or {}).get("0.5|1.5") for k in ("g_pts", "ast_pts"))
         and sum(q["name"] == p["name"] for q in D["players"]) == 1)
starts, game = time.time() + 6 * 3600, "27JAN01BOSCHI"
PRICE = {("g", 0.5): 0.31, ("ast", 0.5): 0.35, ("pts", 0.5): 0.55, ("pts", 1.5): 0.19}


def props(before, series):
    rows = lambda s: [{"ticker": f"KXNHL{s.upper()}-{game}-CHIX1-{int(l + 0.5)}", "line": l} for l in ((0.5, 1.5) if s == "pts" else (0.5,))]  # noqa: E731
    return {novig.norm(nm): {"name": nm, "team": "CHI", "starts": starts, "game": game, "stats": {s: rows(s) for s in st}}
            for nm, st in ((P["name"], ("g", "ast", "pts")), ("Nobody Inthedata", ("g", "ast", "pts")))}


WIDTH = {}


def pick(stat, k, rows, a):
    return {"p": PRICE[stat, k[0]["line"]], "width": WIDTH.get((stat, k[0]["line"]), 0.02), "id": k[0]["ticker"], "stat": stat, "line": k[0]["line"]}


def no_novig(*_a, **_k):
    raise OSError("offline")


scan_kalshi.kalshi_props, builds.pick_leg, novig.fetch = props, pick, no_novig
builds.NHL_READ.clear()
A = argparse.Namespace(league="nhl", before=None, max_spread=0.04, kalshi_spread=0.04, lo=0.15, hi=0.85, nhl_two=0.25,
                       min_r=0.25, nhl_max_fair=1000.0)
cs = builds.nhl_own_candidates(A)
ok(len(cs) == 2 and all(c["kind"] == "own" and c["player"] == P["name"] for c in cs), f"his two slips, no other skater's: {[c['label'] for c in cs]}")
by = {c["legs"][0]["stat"]: c for c in cs}
for s, pair in (("g", "g_pts"), ("ast", "ast_pts")):
    c, r = by[s], P["pairs"][pair]["0.5|1.5"][0]
    j = sgp.joint(r, PRICE[s, 0.5], 0.19)
    ok(c["r"] == r and abs(c["j"] - j) < 1e-12 and j > PRICE[s, 0.5] * 0.19 * 2, f"{c['label']}: his own r {r:+.2f}, fair {1 / j:.2f}x (unrelated legs {c['legs_x']:.1f}x)")
    ok([L["line"] for L in c["legs"]] == [0.5, 1.5] and c["legs"][1]["stat"] == "pts" and all(L["yes"] and L["pl"] == P["name"] for L in c["legs"])
       and c["key"] == ",".join(L["id"] + ":yes" for L in c["legs"]) and c["event"] == game and c["games"] == P["n_games"], "  the row: Yes + Yes, 1+ and 2+ points, keyed as the board keys a combo")
ok(PRICE["pts", 1.5] < A.nhl_two, "a 2+ points leg under --nhl-two is asked here (the teammates' rule, not this build's)")
A.min_r = 0.99
ok(builds.nhl_own_candidates(A) == [], "--min-r over his r: nothing")
A.min_r, A.nhl_max_fair = 0.25, 300.0
ok(all(c["j"] >= 0.25 for c in builds.nhl_own_candidates(A)), "--nhl-max-fair kept: no slip longer than +300")
A.nhl_max_fair = 1000.0
PRICE["g", 0.5] = 0.24
ok(builds.nhl_own_candidates(A) == [], "his goal longer than +300 (24%): no slip, the assist one neither (Max, 1-1)")
PRICE["g", 0.5] = 0.25
ok(len(builds.nhl_own_candidates(A)) == 2, "his goal at +300: both slips")
WIDTH["pts", 1.5] = 0.06
ok(builds.nhl_own_candidates(A) == [], "his 2+ points off a book 6c wide: no slip, no combo asked (Max, 1-1)")
WIDTH["pts", 1.5] = 0.05
ok(len(builds.nhl_own_candidates(A)) == 2, "5c wide: both slips")
WIDTH.update({("pts", 1.5): 0.02, ("g", 0.5): 0.07})
ok(len(builds.nhl_own_candidates(A)) == 2, "the rule is the 2+ points leg's: a goal leg 7c wide does not stop the slip here")
PRICE["pts", 1.5] = None
_pick = pick
builds.pick_leg = lambda stat, k, rows, a: None if PRICE[stat, k[0]["line"]] is None else _pick(stat, k, rows, a)
A.nhl_max_fair = 1000.0
ok(builds.nhl_own_candidates(A) == [], "no price on his 2+ points: no slip")

print("FAIL: " + "; ".join(FAILS) if FAILS else "PASS")
sys.exit(1 if FAILS else 0)
