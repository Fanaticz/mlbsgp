#!/usr/bin/env python3
"""NFL: a player's longest reception with his receptions and with his receiving yards, from nflverse play-by-play
(Max, 12-29: "Novig has longest reception. Can we build correlation for that? That and catches", "And yards. And all 3").

  python3 scripts/nfl_longest_correlations.py --cache DIR     # keeps the downloads (about 210 MB of play-by-play)

What r is
---------
The Gaussian-copula r that gives how often both legs hit, fitted as the stacks' are (nfl_stack_correlations.fit_groups:
one player's season is a group, each stat is cut at that season's own line). His own r is not used: a season is 15 games.

The r is not one number. It falls with his catches a game (a player with two catches has his longest and his yards in
one play; one with seven does not), and it falls as the lines get harder (a big game in catches is short
ones). By catches, not targets (Max, 12-29: "should we use
catches FV? Targets can move around based on injuries"): of receivers with the same catches the ones thrown to more have
the same r, within 0.04 and the noise; of receivers with the same targets the ones who catch more have a lower one, 0.39
against 0.52 at 5 to 7 targets. And the catches line says what he is expected to catch tonight (scan.catches_today).
So each row is a position, a catches bucket and a cut: the season's 20%, 33%, 50%, 67% and 80% points. `over` is
how often the two legs hit there on average, and a slip reads the r between the rows by the average chance of its own
two Overs (scan.nfl_long_r). Checked 12-29 on seven mixes of easy and hard
lines: the two legs hit within about 0.01 of what that r says in nearly every one.

Three legs, on the same mixes: all three Overs hit 0.92 to 1.05 of what the three-way joint says, 0.98 on average; all
three Unders 1.00. scan.LONG_TRI_FIX is that 2%.

Players under 2 catches a game are left out: the longest catch is nearly the yards there, and a line's place moves the
answer more than the r does. Not part of the daily job: league-wide numbers off eleven seasons hardly move in a week.

Sources (nflverse-data releases, public): pbp/play_by_play_{season}.csv.gz (every catch, a lateral's yards with the man
who caught it) and stats_player/stats_player_week_{season}.csv (receptions, yards, targets, position).
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import csv
import datetime as dt
import gzip
import io
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import nfl_stack_correlations as S  # noqa: E402  the fit, the weekly stats
from _write import write_json  # noqa: E402
from nfl_q1_td_correlations import fetch  # noqa: E402  a release file, cached

OUT = os.path.join(HERE, "..", "public", "data", "nfl_longest_correlations.json")
FIRST = 2016
BUCKETS = {"WR": ((2.0, 3.0), (3.0, 4.0), (4.0, 5.0), (5.0, 6.0), (6.0, None)), "TE": ((2.0, 3.0), (3.0, 4.0), (4.0, None)),
           "RB": ((2.0, 3.0), (3.0, 4.0), (4.0, None))}   # catches a game
CUTS = (0.2, 1 / 3, 0.5, 2 / 3, 0.8)
STATS = ("rec", "yds", "long")
PAIRS = (("rec", "yds"), ("rec", "long"), ("yds", "long"))


def longest(season: int, cache: str | None) -> dict:
    """{(game id, player id): his longest reception's yards} in one regular season (two-point tries are no catch)."""
    out = {}
    raw = gzip.decompress(fetch(f"pbp/play_by_play_{season}.csv.gz", cache))
    for r in csv.DictReader(io.StringIO(raw.decode("utf-8", "replace"))):
        if r.get("season_type") != "REG" or r.get("complete_pass") not in ("1", "1.0") or r.get("two_point_attempt") in ("1", "1.0"):
            continue
        who = r.get("receiver_player_id")
        try:
            y = float(r["receiving_yards"])
        except (KeyError, TypeError, ValueError):
            continue
        if who and who != "NA":
            k = (r["game_id"], who)
            out[k] = max(out.get(k, y), y)
    return out


def tallies(groups: list, x: int, y: int, qx: float, qy: float) -> list[tuple]:
    out = []
    for g in groups:
        a, b = [t[x] for t in g], [t[y] for t in g]
        lx, ly = S.line_of(a, STATS[x], qx), S.line_of(b, STATS[y], qy)
        out.append((len(g), sum(v > lx for v in a), sum(v > ly for v in b), sum(u > lx and v > ly for u, v in zip(a, b))))
    return out


def one(job):
    """One pair's r in one bucket at one cut."""
    pos, lo, hi, q, (x, y), groups = job
    ts = tallies(groups, STATS.index(x), STATS.index(y), q, q)
    fit, _ = S.fit_groups(ts, False, False)
    if not fit:
        return None
    real = [t for t in ts if S.kept(*t[:3])]
    n = sum(t[0] for t in real)
    return {"pos": pos, "min": lo, "max": hi, "pair": f"{x}_{y}", "cut": round(q, 2),
            "over": round(sum(t[1] + t[2] for t in real) / (2 * n), 4), "r": fit["r"], "se": fit["se"], "games": n, "players": len(real)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--seasons", type=int, nargs="+", default=None)
    ap.add_argument("--cache")
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    today = dt.date.today()
    seasons = a.seasons or list(range(FIRST, today.year + (today.month >= 9)))
    with cf.ProcessPoolExecutor(4) as pool:
        far = {}
        for d in pool.map(longest, seasons, [a.cache] * len(seasons)):
            far.update(d)
        teams, _ = S.load(seasons, a.cache, False)
        by = {}
        for (gid, _), ps in teams.items():
            for p in ps:
                if p["pos"] in BUCKETS:
                    by.setdefault((p["id"], p["season"], p["pos"]), []).append((p["rec"], p["yds"], max(0.0, far.get((gid, p["id"]), 0.0))))
        jobs = []
        for pos, bs in BUCKETS.items():
            for lo, hi in bs:
                gs = [g for (_, _, ps), g in by.items() if ps == pos and len(g) >= S.MIN_GROUP
                      and lo <= sum(t[0] for t in g) / len(g) < (hi or 99)]
                jobs += [(pos, lo, hi, q, pr, gs) for q in CUTS for pr in PAIRS]
        rows = [r for r in pool.map(one, jobs) if r]
    if len(rows) != len(jobs) or not far:
        print(f"only {len(rows)} of {len(jobs)} fits: not written", file=sys.stderr)
        return 1
    # No r may rise as the lines get harder by the noise of one fit: neighbours that do are averaged.
    for k in {(r["pos"], r["min"], r["pair"]) for r in rows}:
        v = sorted((r for r in rows if (r["pos"], r["min"], r["pair"]) == k), key=lambda r: -r["over"])
        if k[2] != "rec_yds":
            pools = []
            for r in v:
                r["fit"] = r["r"]
                pools.append([r])
                while len(pools) > 1 and _mean(pools[-1]) > _mean(pools[-2]):
                    pools[-2] += pools.pop()
            for p in pools:
                for r in p:
                    r["r"] = round(_mean(p), 3)
    out = {"generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "source": "nflverse play-by-play and weekly stats",
           "seasons": seasons, "scope": "regular season; a player's season of 6+ games, 2+ catches a game; min and max are catches a game", "rows": rows}
    write_json(a.out, out, indent=1)
    for r in rows:
        print(f"{r['pos']} {r['min']:g}-{r['max'] or '':<4} {r['pair']:9} cut {r['cut']:.2f}  over {r['over']:.3f}  r {r['r']:.3f} ±{r['se']}  ({r['games']} games)")
    return 0


def _mean(rs):
    return sum(r["fit"] for r in rs) / len(rs)


if __name__ == "__main__":
    sys.exit(main())
