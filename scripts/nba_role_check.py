#!/usr/bin/env python3
"""A player's role for a prop + game line slip's r is his season average, not tonight's line (scan.nba_role, 12-22).

  python3 scripts/nba_role_check.py
"""
import json
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path[:0] = [os.path.join(ROOT, ".claude", "skills", s) for s in ("nba-sgp-fv", "nba-ast-pts-sgp")]
import scan  # noqa: E402

bad = []


def ok(what, holds):
    print(("ok   " if holds else "FAIL ") + what)
    if not holds:
        bad.append(what)


p = {"latest_season": "2027", "pts_mean": 10.9, "reb_mean": 4.1, "ast_mean": 1.7,
     "by_season": {"2027": {"games": 25, "pts_mean": 11.3, "reb_mean": 4.0, "ast_mean": 1.5}}}
hi, lo = {"line": 14.5, "fo": 0.4}, {"line": 9.5, "fo": 0.6}
ok("points: his average this season, whatever the line", scan.nba_role("pts", hi, p) == scan.nba_role("pts", lo, p) == 11.3)
ok("PRA: the three averages added", abs(scan.nba_role("pra", {"line": 24.5, "fo": 0.4}, p) - 16.8) < 1e-9)
new = dict(p, by_season={"2027": {"games": 3, "pts_mean": 30.0, "reb_mean": 4.0, "ast_mean": 1.5}})
ok("under 5 games this season: every season in the data", scan.nba_role("pts", hi, new) == 10.9)
ok("no average in the data: off the line, as before", scan.nba_role("pts", hi, {}) == scan.nba_role("pts", hi) == 15.0)

T = json.load(open(os.path.join(ROOT, "public", "data", "nba_line_correlations.json")))
mine = scan.nba_prop_r(T, "pts", scan.nba_role("pts", hi, p), "cover", 10.5)
want = next(e for e in T["props"] if e["stat"] == "pts" and e["ev"] == "cover" and e["min"] == 10)
ok(f"an 11.3 scorer at 14.5 with his team +10.5 takes the 10 to 15 scorers' r ({mine[1]:+.2f})", mine[2] == want["all"]["n"])

sys.exit(f"FAIL: {len(bad)}") if bad else print("ALL NBA ROLE CHECKS PASS")
