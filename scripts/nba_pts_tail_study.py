#!/usr/bin/env python3
"""Where the points line sits against the r of points with rebounds or assists (price.PTS_TAIL).

Every rotation player-season (20+ minutes, 40+ games; a season of 25+ games), every half-point line pair
with each leg 10-90% likely. Each leg's chance is the season's own hit rate, so only the correlation is
tested; r is his within-season r from his OTHER seasons. For each band of the points line's Under chance it
prints the shift to r that makes the Gaussian copula's both-legs chance match how often both hit, as is and
less its value at even money (what PTS_TAIL holds). No network; a few minutes (numpy).

    python3 scripts/nba_pts_tail_study.py
"""
import json
import os
from collections import defaultdict
from statistics import NormalDist

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
D = json.load(open(os.path.join(HERE, "..", "public", "data", "nba_correlations.json")))
PAIRS = [("pts", "reb"), ("pts", "ast"), ("reb", "ast")]
N = 60   # Simpson steps in rho, as sgp.joint (Plackett), vectorised
W = np.array([1] + [4 if i % 2 else 2 for i in range(1, N)] + [1], float)
ND = NormalDist()


def joint(r, x, y, a, b):
    """P(both under) at r; x, y the normal quantiles of a, b."""
    out = np.empty(len(r))
    for k in range(0, len(r), 20000):
        s = slice(k, k + 20000)
        rho = np.outer(r[s], np.arange(N + 1) / N)
        q = 1 - rho ** 2
        f = np.exp(-((x[s] ** 2 + y[s] ** 2)[:, None] - rho * (2 * x[s] * y[s])[:, None]) / (2 * q)) / (2 * np.pi * np.sqrt(q))
        out[s] = np.clip(a[s] * b[s] + (f * W).sum(1) * (r[s] / N) / 3, np.maximum(0, a[s] + b[s] - 1), np.minimum(a[s], b[s]))
    return out


def centred(g):
    out = []
    for gs in g.values():
        X = np.array([x for x, _ in gs], float); Y = np.array([y for _, y in gs], float)
        out += list(zip(X - X.mean(), Y - Y.mean()))
    return out


rows = defaultdict(list)   # pair -> (u_a, u_b, r, both-under rate)
for p in D["players"]:
    if p["min_mean"] < 20 or p["n_games"] < 40:
        continue
    seasons = defaultdict(list)
    for g in p["recent_games"]:
        seasons[g["s"]].append(g)
    for a, b in PAIRS:
        vals = {s: [(g[a], g[b]) for g in gs if g.get(a) is not None and g.get(b) is not None] for s, gs in seasons.items()}
        for s, v in vals.items():
            if len(v) < 25:
                continue
            other = centred({t: w for t, w in vals.items() if t != s and len(w) >= 10})
            if len(other) < 25:
                continue
            ox, oy = np.array([x for x, _ in other]), np.array([y for _, y in other])
            if not ox.std() or not oy.std():
                continue
            r = float(np.corrcoef(ox, oy)[0, 1])
            X = np.array([x for x, _ in v], float); Y = np.array([y for _, y in v], float)
            la = [k + .5 for k in range(int(X.max()) + 1) if .1 <= (X <= k + .5).mean() <= .9]
            lb = [k + .5 for k in range(int(Y.max()) + 1) if .1 <= (Y <= k + .5).mean() <= .9]
            for x in la:
                for y in lb:
                    rows[(a, b)].append(((X < x).mean(), (Y < y).mean(), r, ((X < x) & (Y < y)).mean()))


def shift(t):
    ua, ub, r, act = (np.array(c) for c in zip(*t))
    xa, xb = np.array([ND.inv_cdf(u) for u in ua]), np.array([ND.inv_cdf(u) for u in ub])
    lo, hi = -.4, .4
    for _ in range(16):
        mid = (lo + hi) / 2
        if joint(np.clip(r + mid, -.95, .95), xa, xb, ua, ub).sum() < act.sum():
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


BINS = [(.1, .2), (.2, .3), (.3, .4), (.4, .5), (.5, .6), (.6, .7), (.7, .8), (.8, .9)]
for pair, t in rows.items():
    print(f"{pair[0]}-{pair[1]}: {len(t)} line pairs; shift to r by the {pair[0]} line's Under chance")
    sh = [shift([q for q in t if lo <= q[0] < hi]) for lo, hi in BINS]
    mid = (sh[3] + sh[4]) / 2
    for (lo, hi), s in zip(BINS, sh):
        print(f"   {lo:.1f}-{hi:.1f}  {s:+.3f}   less even money {s - mid:+.3f}")
