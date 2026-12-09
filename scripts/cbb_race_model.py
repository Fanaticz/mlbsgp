#!/usr/bin/env python3
"""College basketball's race to X points (Polymarket's "Race to 10 / 20 / 30 / 40 / 50": which team gets there
first), priced by a model of the game played out a possession at a time (Max, 12-9, with Polymarket's Utah State vs
BYU: "lets model this on Poly."; the leg's fair value is the model's, fed by the game's moneyline and total: Max
chose "The model, off the game's lines").

  python3 scripts/cbb_race_model.py          # writes public/data/cbb_race_model.json (about 15 minutes)
  python3 scripts/cbb_race_model.py --fit    # the model against 18,948 games' final and halftime scores

The model. The teams take turns with the ball, the first possession a coin flip (the tip). A possession scores 0, 1,
2, 3 or 4 points in the shape of a college possession (CBB_SHAPE), scaled so the team scores its share of the total
at 1.04 points a possession; the game has total / 2.08 possessions a team, give or take 6% (the pace). A team ahead
scores a little less and a team behind a little more: each point of lead takes 0.3% off the side with the ball's
rate (PULL). Without that pull the final margin swung 13.7 points around the line, where real games swing 11.3, and
the two halves' margins were unrelated, where real halves lean against each other (-0.21). With it: 11.2, and -0.20.
The pull also shrinks the margin a favourite wins by, so the model's input spread is wider than the line it gives.

The file: for each input spread (0 to 34, the favourite's) and total (120 to 180), the favourite's chance to win, the
mean margin, and for each X the chance each team gets there first (neither does in a very slow game) and the copula
r of the race with the moneyline (or a spread near the fair line), with the total going Over, and with each team's
total going Over. builds.race_legs reads it by the game's moneyline and total.
"""
import argparse
import json
import math
import os
import sys

import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
import sgp  # noqa: E402  joint
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _write import write_json  # noqa: E402

GAMES = os.path.join(ROOT, "public", "data", "cbb_game_lines.json")
OUT = os.path.join(ROOT, "public", "data", "cbb_race_model.json")
CBB_SHAPE = np.array([0.045, 0.335, 0.11, 0.01])   # a possession's 1, 2, 3, 4 points (the rest score 0): mean 1.04
PTS = np.array([1, 2, 3, 4])
PPP = 1.04          # points a possession
PULL = 0.003        # each point of lead takes this share off the leading side's rate (fitted: --fit)
PACE_SD = 0.06      # the game's possessions, give or take
RACES = tuple(range(5, 65, 5))   # Polymarket lists 10 to 50 by tens on the games seen (12-9); 5 to 60 by fives, to be safe
SPREADS = tuple(range(0, 35))
TOTALS = (120, 130, 140, 150, 160, 170, 180)
N = 60000           # games a cell


def play(spread, total, n=N, seed=1, races=RACES):
    """n games with the favourite (side 0) `spread` points better on the input and `total` points between them.
    -> (who got to each X first: {X: array of 0 fav, 1 dog, -1 neither}, favourite's points, underdog's, the margin
    at half time)."""
    rng = np.random.default_rng(seed)
    rate = np.array([(total + spread) / 2, (total - spread) / 2])
    n0 = total / (2 * PPP)
    poss = np.maximum(20, np.round(n0 * (1 + PACE_SD * rng.standard_normal(n)))).astype(int)
    pts = np.zeros((2, n))
    first = (rng.random(n) < 0.5).astype(int)   # who has the tip
    got = {x: np.full(n, -1) for x in races}
    half = None
    shape = CBB_SHAPE / (CBB_SHAPE * PTS).sum()
    for i in range(2 * poss.max()):
        side = (first + i) % 2
        live = (i // 2) < poss
        lead = pts[side, np.arange(n)] - pts[1 - side, np.arange(n)]
        p = np.clip(rate[side] / n0 * (1 - PULL * lead), 0.2, 2.0)
        c = np.cumsum(shape[None, :] * p[:, None], 1)
        u = rng.random(n)
        s = np.select([u < c[:, 0], u < c[:, 1], u < c[:, 2], u < c[:, 3]], PTS, 0) * live
        pts[side, np.arange(n)] += s
        for x in races:
            g = got[x]
            new = (g < 0) & (pts[side, np.arange(n)] >= x)
            g[new] = side[new]
        if half is None and i + 1 >= n0:
            half = pts[0] - pts[1]
    return got, pts[0], pts[1], half


def copula_r(a, b, j):
    """The Gaussian copula r that gives P(A and B) = j with P(A) = a, P(B) = b."""
    if min(a, b, 1 - a, 1 - b) < 1e-3:
        return 0.0
    lo, hi = -0.99, 0.99
    for _ in range(30):
        r = (lo + hi) / 2
        lo, hi = (r, hi) if sgp.joint(r, a, b) < j else (lo, r)
    return round((lo + hi) / 2, 3)


def cell(spread, total):
    got, f, d, h = play(spread, total, seed=1000 * spread + total)
    m, t = f - d, f + d
    tie = np.random.default_rng(7).random(len(m)) < 0.5   # overtime: a coin flip
    win = (m > 0) | ((m == 0) & tie)
    over = t > np.median(t)
    fov, dov = f > np.median(f), d > np.median(d)
    cuts = [win] + [m > c for c in np.percentile(m, (35, 50, 65))]   # the moneyline and spreads about the fair line
    hcuts = [h > c + 0.5 for c in np.floor(np.percentile(h, (35, 50, 65)))]   # first-half spreads about the fair line (half points: no push)
    out = {"spread": spread, "total": total, "win": round(float(win.mean()), 4), "margin": round(float(m.mean()), 2),
           "h1": {"fav": round(float((h > 0).mean()), 4), "tie": round(float((h == 0).mean()), 4), "dog": round(float((h < 0).mean()), 4),
                  "margin": round(float(h.mean()), 2)},
           "race": {}}
    for x, g in got.items():
        pf, pd = float((g == 0).mean()), float((g == 1).mean())
        rm = float(np.mean([copula_r(pf, c.mean(), (c & (g == 0)).mean()) for c in cuts]))
        rh = float(np.mean([copula_r(pf, c.mean(), (c & (g == 0)).mean()) for c in hcuts]))
        # the first half's winner: each team's race with each half-time state, as chances (a tie at the half is a
        # state of its own, so a book that voids, splits or loses on it is priced from these as it is)
        both = {f"{w}_{s}": round(float(((g == (0 if w == "fav" else 1)) & st).mean()), 4)
                for w in ("fav", "dog") for s, st in (("fav", h > 0), ("tie", h == 0), ("dog", h < 0))}
        out["race"][str(x)] = {"fav": round(pf, 4), "dog": round(pd, 4), "r_margin": round(rm, 3), "r_h1_margin": round(rh, 3),
                               "h1": both,
                               "r_over": copula_r(pf, over.mean(), ((g == 0) & over).mean()),
                               "r_fav_tt": copula_r(pf, fov.mean(), ((g == 0) & fov).mean()),
                               "r_dog_tt": copula_r(pf, dov.mean(), ((g == 0) & dov).mean())}
    return out


def fit():
    """The model's swing of the margin and the halves' lean against each other, against real games (the PULL's fit)."""
    g = json.load(open(GAMES))["games"]
    a = np.array([[r[2], r[3], r[4], r[5], r[6], r[7]] for r in g if None not in r[2:8]], float)
    h, aw, h1, a1, sp, tot = a.T
    m, m1 = h - aw, h1 - a1
    e = -sp
    res = lambda y: y - np.polyval(np.polyfit(e, y, 1), e)   # noqa: E731
    r1, r2 = res(m1), res(m - m1)
    print(f"real ({len(m)} games): margin sd {res(m).std():.2f}, half {r1.std():.2f}, halves' r {np.corrcoef(r1, r2)[0, 1]:+.3f}")
    ms, h1s, h2s = [], [], []
    for s in (0, 5, 10, 15):
        _, f, d, hf = play(s, 145, n=20000, seed=s)
        ms.append(f - d - (f - d).mean())
        h1s.append(hf - hf.mean())
        h2s.append(f - d - hf - (f - d - hf).mean())
    a1_, a2_ = np.concatenate(h1s), np.concatenate(h2s)
    print(f"model: margin sd {np.concatenate(ms).std():.2f}, half {a1_.std():.2f}, halves' r {np.corrcoef(a1_, a2_)[0, 1]:+.3f}")
    print("by the closing spread: favourite leads at the half, wins, real / model")
    _, f, d, _ = play(10, 145, n=40000)
    gain = (f - d).mean() / 10
    for lo, hi in ((1, 4), (4, 8), (8, 12), (12, 18), (18, 30)):
        sel = (abs(sp) >= lo) & (abs(sp) < hi)
        sgn = np.where(sp[sel] < 0, 1, -1)
        rh, rf = sgn * (h1[sel] - a1[sel]), sgn * (h[sel] - aw[sel])
        _, f, d, hf = play(np.mean(abs(sp[sel])) / gain, float(np.median(tot[sel])), n=40000)
        mm = f - d
        print(f"  {lo:>2}-{hi:<2} {sel.sum():>5}  half {(rh > 0).mean() + (rh == 0).mean() / 2:.3f} / {(hf > 0).mean() + (hf == 0).mean() / 2:.3f}"
              f"   win {(rf > 0).mean():.3f} / {(mm > 0).mean() + (mm == 0).mean() / 2:.3f}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--fit", action="store_true", help="the model against real games; writes nothing")
    a = ap.parse_args()
    if a.fit:
        return fit()
    cells = []
    for t in TOTALS:
        for s in SPREADS:
            cells.append(cell(s, t))
            print(f"total {t} spread {s}: fav wins {cells[-1]['win']:.3f}, race 20 {cells[-1]['race']['20']['fav']:.3f}", flush=True)
    write_json(OUT, {"generated_at": __import__("time").strftime("%Y-%m-%d"), "races": list(RACES), "totals": list(TOTALS),
                     "spreads": list(SPREADS), "model": {"ppp": PPP, "pull": PULL, "pace_sd": PACE_SD, "games_a_cell": N},
                     "cells": cells}, separators=(",", ":"))
    print(f"wrote {OUT}: {len(cells)} cells")


if __name__ == "__main__":
    main()
