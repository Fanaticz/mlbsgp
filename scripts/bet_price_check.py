#!/usr/bin/env python3
"""A bet no board has, priced when the app first sees it (scan.price_slips -> price_mixed; Max, 12-22: "These should
priced when app first sees [it]"): two teammates' props, and a prop with a game line, off made-up books. No network."""
import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
for d in ("nba-sgp-fv", "nba-ast-pts-sgp"):
    sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", d))
import json  # noqa: E402
import novig  # noqa: E402
import scan  # noqa: E402
import sgp  # noqa: E402

fails = 0


def ok(v, what):
    global fails
    fails += not v
    print(("ok   " if v else "FAIL ") + what)


d, by = sgp.load()
T = json.load(open(scan.NBA_LINES))
code = lambda p: scan.NBA_TEAM.get(p.get("team_abbr"), p.get("team_abbr"))  # noqa: E731
teams = {}
for p in by.values():
    if scan.nba_season_avg(p, "pts") and scan.nba_season_avg(p, "pts") >= 12:
        teams.setdefault(code(p), []).append(p)
(ta, A), (tb, B) = [x for x in teams.items() if len(x[1]) >= 2][:2]
a1, a2, b1 = A[0], A[1], B[0]
LG = lambda i, line, p, stat, side="over": {"id": i, "line": line, "side": side, "p": p, "fair": sgp.american(p), "width": 0.02, "stat": stat, "text": i}  # noqa: E731
GAMES = {"e": {"name": f"{ta} @ {tb}", "fav": tb, "dog": ta, "spread": 8.5, "starts": 1, "legs": {
    ("cover", "dog", "over"): [LG("dog+8.5", 8.5, .52, "cover")], ("cover", "fav", "over"): [LG("fav-8.5", -8.5, .48, "cover")],
    ("tot", None, "over"): [LG("o230.5", 230.5, .5, "tot")], ("tot", None, "under"): [LG("u230.5", 230.5, .5, "tot", "under")]}}}
CALLS = {"fetch": 0}


def fetch(**k):
    CALLS["fetch"] += 1
    return ["market"]


novig.fetch = lambda *x, **k: fetch()
novig.ladder = lambda m, n: (n, {"pts": [{"line": 19.5, "fo": .3, "fu": .7, "spread": .02, "ids": {"over": n + ":o", "under": n + ":u"}, "starts": 5, "bid": .29, "ask": .31, "qty": 5000}]})
scan.kalshi_blend = lambda *x, **k: None
scan.nba_line_games = lambda a: GAMES
arg = argparse.Namespace(max_spread=0.05)
P = lambda who, side="over", **k: dict({"player": who["name"], "stat": "pts", "line": 19.5, "side": side}, **k)  # noqa: E731
L = lambda k, c, ln, side="over": {"k": k, "code": c, "line": ln, "side": side}  # noqa: E731
S = lambda *legs: {"legs": list(legs), "codes": [ta, tb]}  # noqa: E731
up, dn, fav, tot, two, mates, both, off = scan.price_slips([
    S(P(a1), L("cov", ta, 8.5)), S(P(a1, "under"), L("cov", ta, 8.5)), S(L("cov", tb, -8.5), P(a1)), S(P(a1), L("tot", None, 230.5)),
    S(P(a1), P(b1)), S(P(a1), P(a2)), S(L("cov", ta, 8.5), L("tot", None, 230.5)), S(P(a1), L("cov", ta, 9.5))], arg)
r = scan.nba_prop_r(T, "pts", scan.nba_role("pts", {"line": 19.5, "fo": .3}, a1), "cover", 8.5)[1]
ok(abs(up["j"] - sgp.joint(r, .3, .52)) < 1e-9 and r > 0, f"his points Over with his team +8.5: the NBA Team board's r ({r:+.2f}), fair {up['j']:.4f}")
ok(abs(dn["r"] + r) < 1e-9 and dn["legs"][0]["p"] == .7, "... his Under: the r turned round")
ok(abs(fav["r"] + r) < 1e-9 and fav["legs"][0]["id"] == "fav-8.5", "... the other team covering: turned round, the legs in the bet's order")
ok(tot["r"] > 0 and tot["kind"] == "over", "... the game Over")
ok("two teams" in two.get("why", ""), "two players of two teams: said, not priced")
ok(abs(mates["r"]) < .5 and abs(mates["j"] - sgp.joint(mates["r"], .3, .3)) < 1e-9 and mates["player"] == f"{a1['name']} + {a2['name']}", f"two teammates: r {mates['r']:+.3f}, fair {mates['j']:.4f}")
ok("why" in both, "two game lines are the boards' own")
ok("not listed" in off.get("why", ""), "a line Novig does not list: said, not priced")
n = CALLS["fetch"]
late = scan.price_slips([S(P(a1, p=.47), P(a2, p=.32))], arg)[0]
ok(CALLS["fetch"] == n and abs(late["j"] - sgp.joint(late["r"], .47, .32)) < 1e-9, "a bet seen after the start: at the fair values handed in, nothing read")
print("FAILED" if fails else "ALL BET PRICE CHECKS PASS")
sys.exit(1 if fails else 0)
