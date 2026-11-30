#!/usr/bin/env python3
"""Does the double-double's own r (dd.py) price a slip right? A held-out check.

  python3 scripts/nba_dd_research.py [pts reb ...] [--structural]

Each player's games are split in two by date (every other game). The r's are
fitted on one half only, at the line being priced: his own r, the role prior
(the line fitted on that half of every rotation player), and the two shrunk
together.
The other half is then priced: a double-double with the stat Over a line, at
that half's own rates for each leg, so only the correlation is being tested.
Lines: his 25th percentile, median, 75th and 90th percentile of the stat. Summed over players
(both halves take a turn as the held-out one):

  ratio  the model's both-legs games / the real ones (1.00 = right on average)
  miss   the typical miss on one player's both-legs rate (root mean square,
         weighted by games), in percentage points. Part of it is the held-out
         half's own sampling noise, the same for every row.

11-30, 16,370 held-out games, shrunk r, ratio at his 25th / median / 75th /
90th: points 1.02 / 1.02 / 0.98 / 0.91, rebounds 1.01 / 1.00 / 0.98 / 0.95,
assists 1.02 / 1.01 / 1.00 / 0.94, threes 1.03 / 1.02 / 1.00 / 0.90, game
total 1.01 / 1.00 / 0.97 / 0.88 (unrelated legs on points: 0.85 to 0.59).
One r for every line, the first version, gave 0.98 / 1.07 / 1.15 on points at
his median / 75th / 90th. Structural on the same games: 0.99 to 1.01 at every
line, and a miss of 1.1 to 1.9 against 1.9 to 2.6.

"structural" (--structural) is the other way to price it, with no r of its own: the
double-double as two of 10+ points, rebounds and assists on the stat pairs'
copula. "stars": players at 10+ points in 97% of games or more.
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
import dd  # noqa: E402
import price  # noqa: E402
import sgp  # noqa: E402

LINES = (("25th", 0.75), ("median", 0.5), ("75th", 0.25), ("90th", 0.10))   # the line, and how often he clears it
STATS = [a for a in sys.argv[1:] if not a.startswith("-")] or ["pts", "reb", "ast", "tpm", "tot"]
STRUCTURAL = "--structural" in sys.argv   # slow: about 15 minutes more


def dd_shift(parts, step):
    return {s: min(1 - 1e-9, max(1e-9, sgp.ncdf(sgp.nppf(min(1 - 1e-9, max(1e-9, x))) + step))) for s, x in parts.items()}


def dd_fit(parts, target, rfun):
    """The parts moved by one step each so that they make `target` of a double-double."""
    lo, hi = -5.0, 5.0
    for _ in range(18):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if price.dd_joint(dd_shift(parts, mid), rfun) < target else (lo, mid)
    return dd_shift(parts, (lo + hi) / 2)


def main():
    d, by = sgp.load()
    W = {int(k): v for k, v in d["weighting"]["per_game_season_weights"].items()}
    halves = {}
    for p in by.values():
        g = sorted(p["recent_games"], key=lambda x: x["d"])
        halves[p["name"]] = (g[0::2], g[1::2])
    acc, fits = {}, {}

    def add(key, pred, act, n):
        t = acc.setdefault(key, [0.0, 0.0, 0.0, 0.0])
        t[0] += pred * n
        t[1] += act
        t[2] += n * (pred - act / n) ** 2
        t[3] += n

    for stat in STATS:
        for a, b in ((0, 1), (1, 0)):
            print(f"fitting {stat}, half {a + 1}", file=sys.stderr, flush=True)
            fit = {at: dd.fit_prior(list(by.values()), stat, W, at, games_of=lambda p: halves[p["name"]][a]) for _, at in LINES}
            for p in by.values():
                A, B = halves[p["name"]][a], [g for g in halves[p["name"]][b] if g.get(stat) is not None]
                if len(B) < 40 or p["min_mean"] < 20:
                    continue
                n = len(B)
                rate = sum(map(dd.is_dd, B)) / n
                if not 0.05 <= rate <= 0.95:
                    continue
                parts = {s: min(0.998, max(0.002, sum(g[s] >= 10 for g in B) / n)) for s in dd.PARTS}
                rs = {}

                def rfun(x, y):
                    if (x, y) not in rs:
                        rs[x, y] = rs[y, x] = price.shrunk_r(d, by, p, x, y)[0]
                    return rs[x, y]
                if STRUCTURAL and (p["name"], b) not in fits:   # the same for every stat
                    fits[p["name"], b] = dd_fit(parts, rate, rfun)
                fitted = fits.get((p["name"], b))
                star = sum(g["pts"] >= 10 for g in B) / n >= 0.97
                v = sorted(g[stat] for g in B)
                for lab, at in LINES:
                    if not fit[at]:
                        continue
                    shrunk, own, prior = dd.shrink(A, stat, W, fit[at], at)
                    line = v[int((1 - at) * n)] - 0.5
                    po = sum(g[stat] > line for g in B) / n
                    if line < 0.5 or not 0.03 < po < 0.97:
                        continue
                    act = sum(1 for g in B if dd.is_dd(g) and g[stat] > line)
                    for who in ("all",) + (("stars",) if star else ()):
                        k = (stat, lab, who)
                        add(k + ("independent",), rate * po, act, n)
                        add(k + ("own r",), sgp.joint(own, rate, po) if own is not None else rate * po, act, n)
                        add(k + ("role prior",), sgp.joint(prior, rate, po), act, n)
                        add(k + ("shrunk",), sgp.joint(shrunk, rate, po), act, n)
                        if stat in dd.PARTS:   # with threes or a score it is a four-way integral: too slow here
                            if STRUCTURAL:
                                if who == "all":
                                    st = price.dd_joint(fitted, rfun, [(stat, po)])
                                add(k + ("structural",), st, act, n)
        last = None
        for (st_, lab, who, how), (pred, act, se, n) in sorted(acc.items(), key=lambda kv: kv[0][2]):
            if st_ != stat:
                continue
            if (lab, who) != last:
                print(f"\ndd + {stat} over his {lab} · {who} · {n:,.0f} held-out games, {act:,.0f} hit both")
                last = (lab, who)
            print(f"  {how:12} ratio {pred / act:5.3f}   miss {100 * math.sqrt(se / n):4.2f}", flush=True)


if __name__ == "__main__":
    main()
