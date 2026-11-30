#!/usr/bin/env python3
"""Does the double-double's own r (dd.py), with the rules for what a
double-double is (price.dd_two, dd_three), price a slip right? A held-out check.

  python3 scripts/nba_dd_research.py [pairs] [tens] [three] [--structural]

Each player's games are split in two by date (every other game). The r's are
fitted on one half only, as dd.py fits them: the role prior on that half of
every rotation player, his own r shrunk toward it, at four lines and read off
between them. The other half is then priced at its own rates for each leg, so
only the dependence is being tested. Both halves take a turn as the held-out one.

  ratio  the model's all-legs games / the real ones (1.00 = right on average)
  miss   the typical miss on one player's all-legs rate (root mean square,
         weighted by games), in percentage points. Part of it is the held-out
         half's own sampling noise, the same for every row.

pairs   a double-double with one Over, at his 25th percentile, median, 75th
        and 90th percentile line of the stat. A line the double-double
        already decides (20+ PRA) is not a slip and is left out.
tens    a double-double with 10+ of one of its parts, where logic gives a
        floor (10+ rebounds with 10+ points is a double-double).
three   a double-double with two Overs at his median lines.

exact   threes and combined-stat legs two ways: the fitted r, and the slip
        priced as what it is (price.dd_exact), and the lower of the two.

Rows: unrelated legs; the fitted r by itself; "as it prices" (price.dd_two,
dd_three: a slip with a points, rebounds, assists or threes leg as what it
is, a combined stat at the lower of that and the fitted r); and with
--structural the first version of pricing a slip as what it is, the parts
moved to fit his double-double rate.

11-30, 16,370 held-out games, "as it prices", ratio at his 25th / median /
75th / 90th: points 0.97 / 0.97 / 1.00 / 1.00, rebounds 0.97 / 0.97 / 0.98 /
0.98, assists 0.98 / 0.97 / 0.98 / 0.97, threes 1.00 / 0.99 / 0.98 / 0.97,
PRA 0.98 / 0.96 / 0.93 / 0.90, points + rebounds 0.97 / 0.96 / 0.92 / 0.88,
points + assists 0.97 / 0.95 / 0.90 / 0.83, rebounds + assists 0.97 / 0.97 /
0.95 / 0.91. Tens: 10+ points 0.95, 10+ rebounds 0.96, 10+ assists 0.97.
Three legs at his medians 0.97 to 1.00 (0.94 to 0.96 for two parts while
those carried a x0.96).
The fitted r alone on the same games: points 1.02 / 1.03 / 1.00 / 0.92,
rebounds 1.01 / 1.00 / 0.98 / 0.94, assists 1.02 / 1.02 / 1.00 / 0.93, threes
1.03 / 1.05 / 1.03 / 0.97, the combined stats 0.94 to 1.03, game total 1.01 /
1.00 / 0.96 / 0.88; 10+ rebounds 0.86, 10+ assists 0.81; three legs 1.03 to
1.10. One r for every line, the first version, gave 0.98 / 1.07 / 1.15 on
points at his median / 75th / 90th.
"""
import itertools
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
import dd  # noqa: E402
import price  # noqa: E402
import sgp  # noqa: E402

LINES = (("25th", 0.75), ("median", 0.5), ("75th", 0.25), ("90th", 0.10))   # the line, and how often he clears it
PAIR_STATS = ("pts", "reb", "ast", "tpm", "pra", "pr", "pa", "ra", "tot")
TRI_STATS = ("pts", "reb", "ast", "tpm")
EXACT_STATS = ("tpm", "pra", "pr", "pa", "ra")   # "exact": these legs priced as what the slip is (price.dd_exact) beside the fitted r
WHAT = [a for a in sys.argv[1:] if not a.startswith("-")] or ["pairs", "tens", "three"]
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
    acc, order = {}, []

    def add(key, pred, act, n):
        if key not in acc:
            acc[key] = [0.0, 0.0, 0.0, 0.0]
            order.append(key)
        t = acc[key]
        t[0] += pred * n
        t[1] += act
        t[2] += n * (pred - act / n) ** 2
        t[3] += n

    import scan_kalshi   # nest_r: the r of a combined stat with one of its parts
    stats = sorted(set((PAIR_STATS if "pairs" in WHAT else ()) + (dd.PARTS if "tens" in WHAT else ()) + (EXACT_STATS if "exact" in WHAT else ())
                       + (TRI_STATS if "three" in WHAT else ())), key=dd.STATS.index)
    for a, b in ((0, 1), (1, 0)):
        fits = {}
        for stat in stats:
            print(f"fitting {stat}, half {a + 1}", file=sys.stderr, flush=True)
            fits[stat] = {at: dd.fit_prior(list(by.values()), stat, W, at, games_of=lambda p: halves[p["name"]][a]) for at in dd.GRID}
        for p in by.values():
            A, B = halves[p["name"]]
            A, B = (A, B) if a == 0 else (B, A)
            n = len(B)
            if n < 40 or p["min_mean"] < 20:
                continue
            rate = sum(map(dd.is_dd, B)) / n
            if not 0.05 <= rate <= 0.95:
                continue
            memo, rs = {}, {}

            def r_dd(stat, at):
                """As dd.dd_r reads it, off the fits on the other half."""
                if stat not in memo:
                    memo[stat] = sorted((g,) + dd.shrink(A, stat, W, fits[stat][g], g) for g in dd.GRID if fits[stat][g])
                return dd.between(memo[stat], at)[0]

            def rfun(x, y):
                if (x, y) not in rs:
                    rs[x, y] = rs[y, x] = price.shrunk_r(d, by, p, x, y)[0]
                return rs[x, y]
            mean = {k: p.get(k + "_mean") for k in dd.PARTS}
            own = scan_kalshi.nest_own(scan_kalshi.nest_devs(p.get("recent_games") or []))

            def rboth(x, y):
                return scan_kalshi.nest_r(x, y, mean, own) if x in dd.SUMS or y in dd.SUMS else rfun(x, y)
            tens = {s: min(0.998, max(0.002, sum(g[s] >= 10 for g in B) / n)) for s in dd.PARTS}
            fitted = dd_fit(tens, rate, rfun) if STRUCTURAL else None

            def score(key, stat, line):
                v = [dd.val(g, stat) for g in B]
                if any(x is None for x in v) or line < 0.5:
                    return
                po = sum(x > line for x in v) / n
                if not 0.03 < po < 0.97 or price.dd_forced([(stat, line)]):
                    return
                act = sum(1 for g, x in zip(B, v) if dd.is_dd(g) and x > line)
                r = r_dd(stat, po)
                add(key + ("unrelated legs",), rate * po, act, n)
                add(key + ("fitted r alone",), sgp.joint(r, rate, po), act, n)
                if stat not in price.DD_EXACT + price.COMBINED:   # a game score: the fitted r is all there is
                    return
                try:
                    add(key + ("as it prices",), price.dd_two(stat, line, rate, po, r, rboth, tens)[0], act, n)
                except (ValueError, ZeroDivisionError, OverflowError):
                    add(key + ("as it prices",), sgp.joint(r, rate, po), act, n)
                if STRUCTURAL and stat in dd.PARTS:
                    add(key + ("structural",), price.dd_joint(fitted, rfun, [(stat, po)]), act, n)

            if "exact" in WHAT:
                for stat in EXACT_STATS:
                    v = [dd.val(g, stat) for g in B]
                    for lab, at in LINES:
                        line = sorted(v)[int((1 - at) * n)] - 0.5
                        po = sum(x > line for x in v) / n
                        if line < 0.5 or not 0.03 < po < 0.97 or price.dd_forced([(stat, line)]):
                            continue
                        act = sum(1 for g, x in zip(B, v) if dd.is_dd(g) and x > line)
                        key = (f"dd + {stat} over his {lab}",)
                        add(key + ("unrelated legs",), rate * po, act, n)
                        add(key + ("fitted r",), sgp.joint(r_dd(stat, po), rate, po), act, n)
                        try:
                            ex = min(price.dd_exact([(stat, line, po)], tens, rboth), rate, po)
                        except (ValueError, ZeroDivisionError, OverflowError):
                            continue
                        add(key + ("as what it is",), ex, act, n)
                        add(key + ("the lower",), min(ex, sgp.joint(r_dd(stat, po), rate, po)), act, n)
            if "pairs" in WHAT:
                for stat in PAIR_STATS:
                    v = sorted(x for x in (dd.val(g, stat) for g in B) if x is not None)
                    for lab, at in LINES if len(v) == n else ():
                        score((f"dd + {stat} over his {lab}",), stat, v[int((1 - at) * n)] - 0.5)
            if "tens" in WHAT:
                for stat in dd.PARTS:
                    score((f"dd + 10+ {stat}",), stat, 9.5)
            if "three" in WHAT:
                med = {s: sorted(g[s] for g in B)[n // 2] - 0.5 for s in TRI_STATS}
                for x, y in itertools.combinations(TRI_STATS, 2):
                    others = []
                    for s in (x, y):
                        po = sum(g[s] > med[s] for g in B) / n
                        others.append((s, med[s], po))
                    if any(not 0.03 < q < 0.97 or line < 0.5 for _, line, q in others) or price.dd_forced([(s, line) for s, line, _ in others]):
                        continue
                    act = sum(1 for g in B if dd.is_dd(g) and g[x] > med[x] and g[y] > med[y])
                    rd = [r_dd(s, q) for s, _, q in others]
                    for key in ((f"dd + {x} + {y} over his medians",), ("dd + any two over his medians",)):
                        add(key + ("unrelated legs",), rate * others[0][2] * others[1][2], act, n)
                        add(key + ("fitted r alone",), price.tri_shrunk([rate, others[0][2], others[1][2]], rd + [rfun(x, y)])[0], act, n)
                        add(key + ("as it prices",), price.dd_three(others, rate, rd, rfun(x, y), rfun, tens)[0], act, n)
    last = None
    for key in order:
        pred, act, se, n = acc[key]
        if key[:-1] != last:
            print(f"\n{key[0]} · {n:,.0f} held-out games, {act:,.0f} hit all legs")
            last = key[:-1]
        print(f"  {key[-1]:15} ratio {pred / act:5.3f}   miss {100 * math.sqrt(se / n):4.2f}", flush=True)


if __name__ == "__main__":
    main()
