#!/usr/bin/env python3
"""His r at tonight's minutes where his lines say they are up (Max, 12-28: "Lower it when minutes are up"). No network, no key.

  python3 scripts/tonight_minutes_check.py      # last line: ALL TONIGHT MINUTES CHECKS PASS

(a) price.tonight_minutes: a bench player with a starter's lines reads a starter's minutes; lines at his averages, lower
    lines, a missing line, a far line or too few games read nothing; never past 40.
(b) price.shrunk_r: lower on points + rebounds, points + assists and rebounds + assists by the prior's move times what the
    prior weighs, and the same on every other pair; every player of the data file as he was without the lines.
(c) scan.tonight off Novig's rows, and the minute refresh's r's at more minutes (leg_refresh.dd_player).
"""
import itertools
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
for d_ in ("nba-sgp-fv", "nba-ast-pts-sgp"):
    sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", d_))
os.environ["NBA_DATA_DIR"] = tempfile.mkdtemp()
import price  # noqa: E402
import scan  # noqa: E402
import leg_refresh  # noqa: E402

sgp = price.sgp
sgp.CORR = os.path.join(HERE, "fixtures", "builders", "nba_data.json")
D, BY = sgp.load()
FAILS = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)


r = lambda p, x, y: price.shrunk_r(D, BY, p, x, y)[0]   # noqa: E731
P = next(p for p in D["players"] if all((p.get(k) or {}).get("shrunk") for k in ("pts_reb", "pts_ast")))
P = dict(P, role={"games": 15, "min_mean": 21.0, "pts_mean": 8.0, "reb_mean": 4.0}, latest_season="2027",
         by_season={"2027": {"games": 20, "min_mean": 21.0, "pts_mean": 8.0, "reb_mean": 4.0}})   # season and last 15 alike
UP = {"pts": (12.5, .5), "reb": (5.5, .5)}

# (a)
m = price.tonight_minutes(P, UP)
ok(m and 31 < m < 34, f"21 minutes, 8 points and 4 rebounds a game; lines of 12.5 and 5.5: {m} minutes")
ok(price.tonight_minutes(P, {"pts": (7.5, .5), "reb": (3.5, .5)}) is None, "lines at or under his averages: nothing")
ok(price.tonight_minutes(P, {"pts": (8.5, .5), "reb": (4.5, .5)}) is None and price.tonight_minutes(P, {"pts": (9.5, .5), "reb": (4.5, .5)}) > 25, "a steady player, 2 to 3 minutes up: nothing; 4 or more: tonight's")
ok(price.tonight_minutes(P, {"pts": (12.5, .5)}) is None and price.tonight_minutes(P, {}) is None, "no rebounds line, or none at all: nothing")
ok(price.tonight_minutes(P, dict(UP, pts=(19.5, .1))) is None, "a 10% points line is not his main line: nothing")
ok(price.tonight_minutes(dict(P, role=dict(P["role"], games=5)), UP) is None and price.tonight_minutes(dict(P, role=None), UP) is None, "five games, or no last 15: nothing")
ok(price.tonight_minutes(P, {"pts": (24.5, .5), "reb": (9.5, .5)}) == 40, "never past 40")
ok(price.tonight_minutes(P, dict(UP, pts=(12.5, .6))) > m, "a likelier Over on the same line: more minutes")
ok(abs(price.tonight(P, UP)["min_tonight"] - (21 + m) / 2) < .01, "the r is read half the way there")
S = lambda now, last=None: dict(P, by_season={"2027": now, **({"2026": last} if last else {})})   # noqa: E731
hot = {"games": 20, "min_mean": 21.0, "pts_mean": 12.0, "reb_mean": 6.0}
mild = {"pts": (10.5, .5), "reb": (4.5, .5)}
ok(price.tonight_minutes(P, mild) and price.tonight_minutes(S(hot), mild) is None, "a cold last 15 on a better season: his season holds the minutes down")
ok(abs(price.season_rate(S(hot), "pts") - 12 / 21) < 1e-9, "points a minute this season")
ok(abs(price.season_rate(S(hot, {"games": 70, "min_mean": 20.0, "pts_mean": 6.0, "reb_mean": 3.0}), "pts") - (240 + 300 * .3) / 720) < 1e-9, "with 300 minutes of last season's")
ok(price.season_rate(S(dict(hot, games=3)), "pts") is None and price.tonight_minutes(S(dict(hot, games=3)), UP) == m, "under 100 minutes this season: his last 15 games' alone")
ok(price.tonight(P, {}) is P and "min_tonight" not in P and price.tonight(None, UP) is None, "a player left as he was is the same one; none stays none")

# (b)
T = dict(P, min_tonight=31.0)
for pair in price.TONIGHT_PAIRS:
    ok(r(T, *pair) < r(P, *pair) - .02, f"{pair[0]} + {pair[1]}: {r(P, *pair):+.3f} to {r(T, *pair):+.3f} at 31 minutes, not 21")
fit, w = D["shrinkage"]["pairs"]["pts_reb"], P["pts_reb"]["shrunk"]["w"]
ok(abs(r(T, "pts", "reb") - r(P, "pts", "reb") - (1 - w) * fit["coef"][1] * 10) < 1e-9, "by the prior's minutes slope, times what the prior weighs")
ok(all(r(T, x, y) == r(P, x, y) for x, y in itertools.combinations(("pts", "reb", "ast", "tpm"), 2) if (x, y) not in price.TONIGHT_PAIRS), "the threes pairs: as they were")
ok(r(T, "ast", "pts") == r(T, "pts", "ast"), "either order")

# (c)
row = lambda line, fo, **k: dict({"line": line, "fo": fo, "fu": 1 - fo, "mid": fo, "bid": fo - .01, "ask": fo + .01, "spread": .02, "volume": 1, "ids": {"over": "a", "under": "b"}}, **k)   # noqa: E731
got = scan.tonight(P, {"pts": [row(12.5, .5), row(19.5, .1)], "reb": [row(5.5, .5)]}, .05)
ok(abs(got.get("min_tonight") - (21 + m) / 2) < .01 and got["athlete_id"] == P["athlete_id"], "off Novig's rows: the same minutes, on a copy of him")
ok(scan.tonight(P, {"pts": [row(12.5, .5, spread=.2)], "reb": [row(5.5, .5)]}, .05) is P and scan.tonight(P, {}, .05) is P, "a wide points book, or no lines: as he was")
name = next(n for n, p in BY.items() if (p.get("role") or {}).get("min_mean", 99) < 30)
kept = leg_refresh.dd_player(name, leg_refresh.Run(.05, 9e12))
u = kept["up"]
ok(u and u[-1][0] == 40 and u[-1][1]["pts,reb"] <= kept["pair"]["pts,reb"] and all(a[1]["pts,ast"] >= b[1]["pts,ast"] - 1e-9 for a, b in zip(u, u[1:])), f"the minute refresh keeps {name}'s r's from his minutes to 40, falling")

print("ALL TONIGHT MINUTES CHECKS PASS" if not FAILS else f"{len(FAILS)} FAILED")
sys.exit(1 if FAILS else 0)
