#!/usr/bin/env python3
"""Checks for the r's of an NFL slip with a touchdown leg (12-22): no network, no key, a few seconds.

- a player's own prop with his own anytime TD (receptions + TD, yards + TD, a back's rushing + TD): the average his r
  is moved toward is fitted on hits, over the median line and 1+ TD (nfl_stack_correlations.own_td), not on his TD
  count, and his own part does not bring the count's average back (nfl_fetch_correlations.add_shrinkage);
- a pair with no anytime TD: as before;
- a leg on 1+ passing TDs is priced off the row fitted at 1+ (scan.role_r), and 2+ and 3+ off theirs.

  python3 scripts/nfl_td_r_check.py      # last line: ALL NFL TD R CHECKS PASS
"""
import json
import math
import os
import random
import statistics
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
import nfl_fetch_correlations as N  # noqa: E402
import nfl_stack_correlations as S  # noqa: E402
import scan  # noqa: E402

DATA = os.path.join(HERE, "..", "public", "data")
fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def done():
    print()
    print(f"NFL TD R CHECK FAILED: {len(fails)}" if fails else "ALL NFL TD R CHECKS PASS")
    sys.exit(1 if fails else 0)


for mod, name in ((S, "own_td"), (N, "hit_priors")):
    ok(hasattr(mod, name), f"{mod.__name__}.{name} is there")
if fails:
    done()

print("1. the fit, on made-up seasons with a known r")
R = 0.35
rng = random.Random(4)
ps, vol, logs = {}, {}, []
for i in range(500):
    games, cut = [], rng.choice((0.5, 0.7, 0.9))   # a TD in 31%, 24% or 18% of his games
    for w in range(16):
        z = rng.gauss(0, 1)
        t = R * z + math.sqrt(1 - R * R) * rng.gauss(0, 1)
        # A second TD in the TD games with the most yards: it changes no hit on 1+, and the count sees it.
        td = 0.0 if t <= cut else 2.0 if z > 1 else 1.0
        games.append({"yds": 50 + 20 * z, "rec": 5 + 2 * z, "td": td, "ryds": 0.0, "rry": 0.0, "car": 0.0, "tgt": 6.0, "pos": "WR"})
    ps[(i, 2026)] = [{"p": g} for g in games]
    vol[(i, 2026)] = {"tgt": 6.0, "car": 0.0}
    logs.append(games)
own = {(b["pos"], b["stat"]): b for b in S.own_td(ps, vol)}
hit = own[("WR", "yds")]["r"]
count = statistics.mean(e["rho"] for g in logs for e in [N.copula_r({2026: g}, "yds", "td", None)] if e)
ok(abs(hit - R) < 0.04, f"yards + TD made at r {R}: the fit on hits gives {hit:.3f}")
ok(count > hit + 0.04, f"the same games by the TD count: {count:.3f}, too high")

print("2. a player's own r: his distance from the count's average, added to the hits' average")
want = {f"{g}.{k}" for g in ("WR", "TE", "RB", "QB") for k, _, y in N.pairs_of(g) if y == "td"}
ok(want == {f"{pos}.{stat}_td" for stat, pos, _, _ in S.OWN_TD}, f"every pair with an anytime TD has its fit: {len(want)}")
players = []
for i, g in enumerate(logs[:60]):
    est = {k: N.copula_r({2025: g[:8], 2026: g[8:]}, x, y, None) for k, x, y in N.pairs_of("WR")}
    players.append({"group": "WR", "n_games": 20, "tgt_mean": 6.0, "_est": est, **{k: {} for k in est}})
old = N.add_shrinkage(players, {})["fits"]
was = [{k: dict(p[k]["shrunk"]) for k in p["_est"]} for p in players]
new = N.add_shrinkage(players, {"WR.yds_td": {"r": 0.30, "se": 0.02, "games": 9000}})["fits"]
ok(all(p[k]["shrunk"] == o[k] for p, o in zip(players, was) for k in ("rec_yds", "rec_td")) and new["WR.rec_yds"] == old["WR.rec_yds"],
   "a pair with no fit handed in: the same r, prior and weight to the digit")
m = old["WR.yds_td"]["prior"]
ok(new["WR.yds_td"]["prior"] == 0.30 and new["WR.yds_td"]["count_prior"] == m, f"the pair with his TD: the average is the hits' 0.30, the count's {m} kept beside it")
gap = [p["yds_td"]["shrunk"]["r"] - o["yds_td"]["r"] for p, o in zip(players, was)]
ok(max(gap) - min(gap) < 0.0003 and abs(gap[0] - (0.30 - m)) < 0.0003, f"every player moves by the same {gap[0]:+.3f}, his own weight and distance kept")

print("3. the stack file must have the fits")
with tempfile.TemporaryDirectory() as d:
    f = os.path.join(d, "s.json")
    json.dump({"stack": []}, open(f, "w"))
    try:
        N.hit_priors(f)
        ok(False, "a file without them stops the run")
    except SystemExit as e:
        ok("first" in str(e.code), "a file without them stops the run, the data file left as it was")

print("4. the data files")
own = {f"{b['pos']}.{b['stat']}_td": b for b in json.load(open(os.path.join(DATA, "nfl_stack_correlations.json"))).get("own") or []}
D = json.load(open(os.path.join(DATA, "nfl_correlations.json")))
fits = D["shrinkage"]["fits"]
ok(want <= set(own), f"nfl_stack_correlations.json has the {len(want)} fits")
# (The daily job writes this file before the stack file, so it can be a day behind it.)
bad = [k for k in want if k not in own or "count_prior" not in fits.get(k, {}) or abs(fits[k]["prior"] - own[k]["r"]) > 0.03]
ok(not bad, f"nfl_correlations.json's averages for them are those fits {sorted(bad)}")
off, n = [], 0
for p in D["players"]:
    for k, _, y in N.pairs_of(p["group"]):
        s, mine, fit = p[k].get("shrunk"), p[k]["weighted"]["r"], fits.get(f"{p['group']}.{k}")
        if not s or not fit:
            continue
        n += 1
        base = fit.get("count_prior", fit["prior"]) if y == "td" else fit["prior"]
        r = fit["prior"] + (s["w"] * (mine - base) if mine is not None else 0.0)
        if s["prior"] != fit["prior"] or abs(s["r"] - r) > 0.0012 or (y != "td" and "count_prior" in fit):
            off.append((p["name"], k, s, round(r, 4)))
ok(n > 1000 and not off, f"{n} players' pairs: each r is the average plus his weight on his own distance {off[:3]}")

print("5. passing TDs at 1+")
T = json.load(open(scan.STACK_DATA))
keys = ("qb", "stat", "opp", "line", "pos", "by", "side")
combos = {}
for t in ("stack", "game", "versus"):
    for e in T[t]:
        if "at" in e:
            combos.setdefault((t,) + tuple(e.get(k) for k in keys), set()).add(e["at"])
short = [k for k, v in combos.items() if v != {0.5, 1.5, 2.5}]
ok(combos and not short, f"{len(combos)} pairings with passing TDs, each fitted at 1+, 2+ and 3+ {short[:3]}")
made = [{"qb": "ptd", "stat": "td", "pos": "WR", "by": "tgt", "at": a, "min": lo, "max": hi, "r": r}
        for a, r in ((0.5, 0.6), (1.5, 0.5), (2.5, 0.4)) for lo, hi in ((3.0, 5.0), (5.0, None))]
ok([scan.role_r(made, 5.0, a, qb="ptd", stat="td", pos="WR", by="tgt") for a in (0.5, 1.5, 2.5, None)] == [0.6, 0.5, 0.4, 0.5],
   "scan.role_r: a leg on 1+, 2+ and 3+ each its own row, 2+ with no line given")
for line in ("tt", "over"):
    one, two = (scan.role_r(T["game"], None, a, line=line, stat="ptd", pos="QB", side=None) for a in (0.5, 1.5))
    at = {e["at"]: e["r"] for e in T["game"] if (e["line"], e["stat"], e["side"]) == (line, "ptd", None)}
    ok(one == at.get(0.5) and two == at.get(1.5) and one != two, f"the data's r with {line}: 1+ {one}, 2+ {two}")

print("6. a back's catches with his own TD go by his role today (12-27)")
rows = T.get("own_role") or []
ok({(b["stat"], b["min"]) for b in rows} == {(s, e) for s in S.OWN_ROLE for e in S.ROLE_EDGES} and all(b["games"] >= S.MIN_GAMES for b in rows),
   f"the file has a fit for each stat and share: {len(rows)}")


def back(tgt, car, r=0.26, group="RB", **more):
    pair = {"shrunk": {"r": r, "prior": 0.257, "w": 0.01}}
    return dict({"group": group, "tgt_mean": tgt, "car_mean": car, "rec_td": pair, "yds_td": pair, "rec_yds": pair}, **more)


def book(*pts):
    return [{"line": x, "fo": q, "spread": 0.02, "volume": 5} for x, q in pts]


first = {b["stat"]: b["r"] for b in rows if b["min"] == 0}
last = {b["stat"]: b["r"] for b in rows if b["max"] is None}
for s in S.OWN_ROLE:
    run, catch = scan.nfl_r(back(0.6, 15), s, "td"), scan.nfl_r(back(5, 5), s, "td")
    ok(abs(run - first[s] - 0.003) < 1e-9 and abs(catch - last[s] - 0.003) < 1e-9 and run < catch,
       f"{s} + TD: a runner {run:.3f}, a pass-catching back {catch:.3f}, each with his own part (+0.003) kept")
ok(scan.nfl_r(back(5, 5), "td", "yds") == scan.nfl_r(back(5, 5), "yds", "td"), "the same whichever leg is named first")
ok(scan.nfl_r(back(5, 5), "rec", "yds") == 0.26 and scan.nfl_r(back(5, 5, group="WR"), "yds", "td") == 0.26, "his catches with his yards, and a receiver's pairs: as before")
old = back(5, 5, by_season={"2025": {"games": 17, "tgt_mean": 5, "car_mean": 5}, "2026": {"games": 9, "tgt_mean": 0.6, "car_mean": 15}})
ok(abs(scan.nfl_r(old, "yds", "td") - first["yds"] - 0.003) < 1e-9, "this season's role, not his career's")
now = scan.with_carries(back(5, 5), {"rec": book((0.5, 0.68), (1.5, 0.33)), "car": book((15.5, 0.5))})
ok(now["tgt_game"] < 2 and now["car_game"] == 15.5 and abs(scan.nfl_r(now, "yds", "td") - first["yds"] - 0.003) < 0.01, f"today's lines go before both: {now['tgt_game']} targets")
yards = scan.with_carries(back(5, 5), {"yds": book((9.5, 0.5))})
ok(abs(yards["tgt_game"] - 9.5 / scan.YPT) < 0.01, f"no book on his receptions: off his yards line, {yards['tgt_game']} targets")
ok("tgt_game" not in scan.with_carries(back(5, 5, group="WR"), {"rec": book((4.5, 0.5))}), "a receiver's targets are left alone")
keep = dict(scan._ROLE)
scan._ROLE.update(rows=[], at=os.path.getmtime(scan.STACK_DATA))
ok(scan.nfl_r(back(5, 5), "yds", "td") == 0.26, "a file without the fits: the r it was")
scan._ROLE.update(keep)
done()
