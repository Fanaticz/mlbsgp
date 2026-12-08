#!/usr/bin/env python3
"""Checks for a QB's passing TDs with the other team's QB's attempts (scan.STACK_VERSUS) on the Kalshi NFL board
(scan_kalshi.nfl_candidates; Polymarket's and ProphetX's NFL boards take its slips), with made-up players: no
network, no key.

  python3 scripts/nfl_versus_check.py      # last line: ALL NFL VERSUS CHECKS PASS
"""
import json
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import builds  # noqa: E402  the builders (nfl_legs is theirs)

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


S = json.load(open(scan.STACK_DATA))
r2, r3 = scan.versus_r(S, "ptd", "att", 1.5), scan.versus_r(S, "ptd", "att", 2.5)
ok(r2 is not None and 0.10 <= r2 <= 0.25 and r3 is not None, f"the data file's r: 2+ passing TDs with the other QB's attempts {r2}, 3+ {r3}")
ry = scan.versus_r(S, "pyds", "att")
ok(ry is not None and ry < scan.VERSUS_MIN_R, f"his passing yards with the other QB's attempts {ry}: under the floor, not asked")


def leg(i, stat, line, p, text):
    yes = {"id": f"T-{i}", "stat": stat, "line": line, "p": p, "yes": True, "side": "over", "width": 0.01, "text": text}
    no = dict(yes, yes=False, side="under", p=1 - p, text="under " + text.split("+", 1)[0] + text.split("+", 1)[1])
    return [yes, no]


G = "26DEC07DALSEA"
info = lambda team: {"game": G, "starts": 9e12, "team": team}  # noqa: E731
people = [({"name": "Sam Darnold", "group": "QB", "team_abbr": "SEA", "att_mean": 31}, info("SEA"),
           {"ptd": leg(1, "ptd", 1.5, 0.65, "2+ passing TDs"), "att": leg(2, "att", 30.5, 0.45, "31+ pass attempts")}),
          ({"name": "Dak Prescott", "group": "QB", "team_abbr": "DAL", "att_mean": 36}, info("DAL"),
           {"ptd": leg(3, "ptd", 1.5, 0.50, "2+ passing TDs"), "att": leg(4, "att", 36.5, 0.49, "37+ pass attempts")}),
          # a backup with a book: not his team's QB
          ({"name": "Cooper Rush", "group": "QB", "team_abbr": "DAL", "att_mean": 3}, info("DAL"),
           {"att": leg(5, "att", 2.5, 0.2, "3+ pass attempts")})]
builds.nfl_legs = lambda a: (people, {"seasons": [2026]})   # where nfl_candidates reads it (builds.py)
K.nfl_on_team = lambda p, info: True
a = types.SimpleNamespace(min_r=0.25, per=2, unders=True, max=None, max_spread=0.04)
cs, _ = K.nfl_candidates(a)
vs = [c for c in cs if c.get("order_r") == 0.5]
by = {c["label"]: c for c in vs}
print("  " + "\n  ".join(f"{c['player']:14} {c['label']}  r {c['r']}" for c in vs))
d = by.get("Darnold 2+ passing TDs · Prescott 37+ pass attempts") or {}
ok(bool(d) and d["player"] == "Sam Darnold" and abs(d["r"] - r2) < 1e-12, "Darnold 2+ passing TDs · Prescott 37+ pass attempts, at the data's r")
ok(d and [L["id"] for L in d["legs"]] == ["T-1", "T-4"] and d["key"] == "T-1,T-4", "the legs are his TDs and the other starter's attempts")
ok(abs(d["j"] - K.sgp.joint(r2, 0.65, 0.49)) < 1e-12 if d else False, f"joint {d.get('j', 0):.4f} at r {r2}")
u = by.get("Darnold under 2 passing TDs · Prescott under 37 pass attempts") or {}
ok(bool(u) and u["key"] == "T-1:n,T-4:n", "and Under + Under, No + No")
ok("Prescott 2+ passing TDs · Darnold 31+ pass attempts" in by, "the other way round too")
ok(not any("Rush" in c["label"] for c in cs), "the other team's starter only (most attempts a game), not a backup")
ok(not any(L["stat"] == "pyds" for c in vs for L in c["legs"]), "no passing yards with the other QB's attempts")
ok(len(vs) == 4, f"four slips: {len(vs)}")
a2 = types.SimpleNamespace(**dict(vars(a), min_r=0.10))
ok(len([c for c in K.nfl_candidates(a2)[0] if c.get("order_r") == 0.5]) == 4, "a lower --min-r asks the same")
a3 = types.SimpleNamespace(**dict(vars(a), unders=False))
ok(len([c for c in K.nfl_candidates(a3)[0] if c.get("order_r") == 0.5]) == 2, "--no-unders: the Overs alone")
ok(K.nfl_order(d) < K.nfl_order({k: v for k, v in dict(d, r=0.3).items() if k != "order_r"}), "asked as if at r 0.5: ahead of an r 0.30 slip the same day")

print("\n" + ("ALL NFL VERSUS CHECKS PASS" if not fails else f"{len(fails)} NFL VERSUS CHECK(S) FAILED"))
sys.exit(1 if fails else 0)
