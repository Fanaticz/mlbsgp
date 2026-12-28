#!/usr/bin/env python3
"""Two teammates' stats against each other, this season: the r of every pair on every pairing of points, rebounds,
assists and threes. Max, 12-15: "we need to build the correlation first, and then check the big ones."

  python3 scripts/nba_teammate_logs.py            # first: the game logs this reads
  python3 scripts/nba_teammate_correlations.py    # writes public/data/nba_teammate_correlations.json
  python3 scripts/nba_teammate_correlations.py --top 25   # and prints the biggest of each same-stat pairing

One row a pair of current teammates and a pairing (A's stat with B's): the games this season both played 20+
minutes for this team (MIN_GAMES or more), each averaging at least LOW on his stat in them. "r" is the pair's own r
on those games. "rs" is that r shrunk toward the pairing's r across the league this season ("prior": the pairs' r's
averaged by games) with K games of weight: at about 20 games a pair's own r is mostly chance (the pairs' r's spread
0.22 to 0.24, and 20 games give 0.22 by themselves; scripts/nba_split_research.py), so K is 150 and a pair's own r
has about an eighth of the say. The Teammates split build (nba_builds "split") reads "rs" and asks only the biggest.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from _write import guard, write_json  # noqa: E402

STATS = ("pts", "reb", "ast", "tpm")
COL = {"pts": 3, "reb": 4, "ast": 5, "tpm": 6}
LOW = {"pts": 10, "reb": 4, "ast": 3, "tpm": 1.2}   # his average on the stat in their games together, at least
MIN_MINUTES, MIN_GAMES, K = 20, 10, 150


def pearson(x, y):
    n = len(x)
    mx, my = sum(x) / n, sum(y) / n
    sxx, syy = sum((u - mx) ** 2 for u in x), sum((v - my) ** 2 for v in y)
    if sxx <= 0 or syy <= 0:
        return None
    return sum((u - mx) * (v - my) for u, v in zip(x, y)) / math.sqrt(sxx * syy)


def build(d, season=None, k=K, min_games=MIN_GAMES):
    """The file's content from the teammate logs' (nba_teammate_logs.json). season: the last one in the logs."""
    season = season or max(d["seasons"])
    logs = {pid: {r[0]: r for r in rows if r[1] == season and r[2] >= MIN_MINUTES} for pid, rows in d["logs"].items()}
    teams = {}
    for p in d["players"]:
        if logs.get(p["id"]):
            teams.setdefault(p["team"], []).append(p)
    rows = []
    for team, ps in sorted(teams.items()):
        for A in ps:
            for B in ps:
                if A["id"] == B["id"]:
                    continue
                games = sorted(set(logs[A["id"]]) & set(logs[B["id"]]))
                n = len(games)
                if n < min_games:
                    continue
                for x in STATS:
                    for y in STATS:
                        if x == y and A["id"] > B["id"]:   # a same-stat pairing once a pair
                            continue
                        xs = [logs[A["id"]][g][COL[x]] for g in games]
                        ys = [logs[B["id"]][g][COL[y]] for g in games]
                        if sum(xs) / n < LOW[x] or sum(ys) / n < LOW[y]:
                            continue
                        r = pearson(xs, ys)
                        if r is None:
                            continue
                        rows.append({"team": team, "a": A["id"], "b": B["id"], "a_name": A["name"], "b_name": B["name"], "x": x, "y": y,
                                     "n": n, "a_avg": round(sum(xs) / n, 1), "b_avg": round(sum(ys) / n, 1), "r": round(r, 3)})
    prior = {}
    for x in STATS:
        for y in STATS:
            rs = [(q["r"], q["n"]) for q in rows if q["x"] == x and q["y"] == y]
            if rs:
                prior[f"{x}+{y}"] = round(sum(r * n for r, n in rs) / sum(n for _, n in rs), 3)
    for q in rows:
        q["rs"] = round((q["n"] * q["r"] + k * prior[f"{q['x']}+{q['y']}"]) / (q["n"] + k), 3)
    rows.sort(key=lambda q: (q["x"] != q["y"], q["x"], q["y"], -abs(q["rs"]), q["a"], q["b"]))
    return {"generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
            "source": "public/data/nba_teammate_logs.json (ESPN box scores), games both played 20+ minutes for their current team",
            "season": season, "season_label": (d.get("season_labels") or {}).get(str(season), str(season)),
            "min_games": min_games, "k": k, "low": LOW, "prior": prior, "pairs": rows}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--logs", default=os.path.join(ROOT, "public", "data", "nba_teammate_logs.json"))
    ap.add_argument("--out", default=os.path.join(ROOT, "public", "data", "nba_teammate_correlations.json"))
    ap.add_argument("--top", type=int, default=0, help="print the biggest of each same-stat pairing")
    a = ap.parse_args()
    try:
        with open(a.logs) as f:
            d = json.load(f)
    except (OSError, ValueError) as e:
        sys.exit(f"{a.logs} was not read ({e}); leaving the data file alone.")
    out = build(d)
    if not out["pairs"]:
        sys.exit("No pair with enough games together; leaving the data file alone.")
    guard(a.out, out, keep=0.8)      # (a trade takes every pair of two teams' new and old mates with it)
    write_json(a.out, out, separators=(",", ":"))
    print(f"Wrote {a.out}: {len(out['pairs'])} rows, season {out['season_label']}, priors {out['prior']}")
    for st in STATS if a.top else ():
        print(f"\n{st} + {st}: {sum(1 for q in out['pairs'] if q['x'] == q['y'] == st)} pairs, league {out['prior'][st + '+' + st]:+.3f}")
        for q in [q for q in out["pairs"] if q["x"] == q["y"] == st][:a.top]:
            print(f"  {q['team']:4s} {q['a_name']:24s} {q['a_avg']:5.1f}  {q['b_name']:24s} {q['b_avg']:5.1f}  {q['n']:2d} games  own {q['r']:+.2f}  shrunk {q['rs']:+.3f}")


if __name__ == "__main__":
    main()
