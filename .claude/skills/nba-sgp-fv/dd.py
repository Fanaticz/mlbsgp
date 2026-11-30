#!/usr/bin/env python3
"""The double-double's own correlation with a player's other lines.

  python3 dd.py "Luka Doncic"        # his r's with each stat: own, role prior, shrunk

A double-double is a yes or no, so its r with a stat line cannot be the
Pearson r of two box-score columns, which is what the other pairs use: the r
of a yes/no with a count depends on how often the yes happens and runs well
under the r the copula needs (league average with points: 0.26 as a plain r,
0.41 on the copula's scale). What the copula wants is the r between the stat
and the hidden normal behind the yes/no. That is the polychoric r, fitted
here by maximum likelihood on each player's game log:

- The stat is cut where the leg's line sits in his own games (a leg he
  clears a quarter of the time is cut at his 75th percentile value) and the
  double-double at yes/no: a 2 x 2 table a season, the tetrachoric case.
  One r for every line does not hold: past 10 points more points add
  nothing to a double-double, so the r falls as the points line rises, and
  it rises to 1 as a rebounds line nears 10. Held-out games, one r fitted on
  five bands of the stat: a double-double with points over his median was
  priced at 0.98 of the real rate, over his 90th percentile at 1.15. So r is
  fitted at four places (legs he clears 75%, 50%, 25% and 10% of the time)
  and read off between them at the leg's own fair value.
- Each season has its own cut points on the normal scale (its own share of
  games under each cut, its own double-double rate): the yes/no version of
  centring each stat on its season mean, so a change of role between seasons
  is not read as correlation.
- One r for all seasons maximises the likelihood of the tables, each season
  weighted as the data file weights it (recency), every game played counted.

One player's r is noisy (more so when double-doubles
are rare), so it is shrunk, empirical Bayes as the other pairs are, toward
the r of rotation players in the same role. The role is how he gets his
double-doubles: a least-squares line in his 10+ points, 10+ rebounds and 10+
assists rates on the normal scale and in his double-double rate. (Jokic's
with points is 0.2, since 10 points is given; Sabonis's is 0.7.) His own r's
weight is tau^2 / (tau^2 + its sampling variance), the variance being the
inverse of the expected information at the prior, not at his own r, as the
data script does. A player with too few double-doubles (or too few games
without one) to fit takes the role prior.

A combined stat (PRA, points + rebounds, points + assists, rebounds +
assists) is fitted the same way on the sum of its parts.

The pool's fit takes a few seconds a stat, so it is kept on disk beside the
system's temp files, keyed by the data file's date.
"""
import json
import math
import os
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "nba-ast-pts-sgp"))
import sgp  # noqa: E402

PARTS = ("pts", "reb", "ast")
STATS = ("pts", "reb", "ast", "tpm", "pra", "pr", "pa", "ra", "tot", "tm", "op")
SUMS = {"pra": ("pts", "reb", "ast"), "pr": ("pts", "reb"), "pa": ("pts", "ast"), "ra": ("reb", "ast")}   # the combined stats
POOL = {"min_mpg": 20.0, "min_games": 40}   # the rotation players the role prior is fitted on
MIN_SEASON = 8        # a season with fewer games than this is left out of his fit
MIN_EACH = 4          # double-doubles, and games without one, he needs for an r of his own
GRID = (0.75, 0.50, 0.25, 0.10)   # the chances of the stat leg an r is fitted at
TAU2_FLOOR = 0.02 ** 2
R_MAX = 0.97
VERSION = 5           # of the method: part of the cache's name


def val(g, stat):
    """A game's value of the stat (a combined stat is the sum of its parts); None where it was not recorded."""
    if stat in SUMS:
        return sum(g[s] for s in SUMS[stat])
    return g.get(stat)


def is_dd(g):
    return (g["pts"] >= 10) + (g["reb"] >= 10) + (g["ast"] >= 10) >= 2


def _gauss_legendre(n):
    xs, ws = [], []
    for i in range(1, n + 1):
        x = math.cos(math.pi * (i - 0.25) / (n + 0.5))
        for _ in range(60):
            p0, p1 = 1.0, x
            for k in range(2, n + 1):
                p0, p1 = p1, ((2 * k - 1) * x * p1 - (k - 1) * p0) / k
            dp = n * (x * p1 - p0) / (x * x - 1)
            x -= p1 / dp
        xs.append(x)
        ws.append(2 / ((1 - x * x) * dp * dp))
    return xs, ws


_GX, _GW = _gauss_legendre(24)
_INF = 8.0   # a cut no game is past


def phi2(h, k, r):
    """P(X < h, Y < k) for a standard bivariate normal with correlation r:
    Phi(h) Phi(k) + the integral of the density over the correlation, in the
    angle whose sine it is (Drezner and Wesolowsky), 24-point Gauss-Legendre."""
    base = sgp.ncdf(h) * sgp.ncdf(k)
    if r == 0 or abs(h) >= _INF or abs(k) >= _INF:
        return base
    a = math.asin(r) / 2
    s, hk, hh = 0.0, h * k, (h * h + k * k) / 2
    for x, w in zip(_GX, _GW):
        sn = math.sin(a * (x + 1))
        s += w * math.exp((sn * hk - hh) / (1 - sn * sn))
    return base + a * s / (2 * math.pi)


def dens2(h, k, r):
    """The bivariate normal density at (h, k): d phi2 / d r."""
    if abs(h) >= _INF or abs(k) >= _INF:
        return 0.0
    q = 1 - r * r
    return math.exp(-(h * h - 2 * r * h * k + k * k) / (2 * q)) / (2 * math.pi * math.sqrt(q))


def tables(games, stat, weights, at):
    """`at`: the stat leg's chance; the stat is cut at the value he reaches
    that often. His game log as one table a season: [(weight a game, cut points of the
    stat on the normal scale, the double-double's cut, {(stat band, dd): games})],
    and his Kish effective number of games. None when there is nothing to fit."""
    by = {}
    for g in games:
        if val(g, stat) is not None:
            by.setdefault(int(g["s"]), []).append(g)
    by = {s: v for s, v in by.items() if len(v) >= MIN_SEASON and weights.get(s, 0) > 0}
    every = sorted(val(g, stat) for v in by.values() for g in v)
    if not every:
        return None
    # A game is in band i when it is at or past i of these values.
    cuts = sorted({every[min(len(every) - 1, int((1 - at) * len(every)))]} - {every[0]})
    if not cuts:
        return None
    out, sw, sw2 = [], 0.0, 0.0
    for s, v in by.items():
        n, w = len(v), weights[s]
        # Shares smoothed by half a game, so a cut nobody is past in one season still has a place.
        taus = [sgp.nppf(min(1 - 1e-6, max(1e-6, (sum(val(g, stat) < c for g in v) + 0.5) / (n + 1)))) for c in cuts]
        t = sgp.nppf((sum(not is_dd(g) for g in v) + 0.5) / (n + 1))   # no double-double: below t
        cells = {}
        for g in v:
            key = (sum(val(g, stat) >= c for c in cuts), int(is_dd(g)))
            cells[key] = cells.get(key, 0) + 1
        out.append((w, taus, t, cells))
        sw += w * n
        sw2 += w * w * n
    return out, sw * sw / sw2


def _cell(taus, t, band, dd, r, f):
    """f = phi2: the chance of the cell. f = dens2: its slope in r."""
    lo = taus[band - 1] if band else -_INF
    hi = taus[band] if band < len(taus) else _INF
    under = f(hi, t, r) - f(lo, t, r)             # in the band, no double-double
    if not dd:
        return under
    return (sgp.ncdf(hi) - sgp.ncdf(lo) if f is phi2 else 0.0) - under


def loglik(tabs, r):
    return sum(w * n * math.log(max(1e-12, _cell(taus, t, band, dd, r, phi2)))
               for w, taus, t, cells in tabs for (band, dd), n in cells.items())


def information(tabs, neff, r):
    """Expected information about r in `neff` of his games, at r."""
    tot, sw = 0.0, 0.0
    for w, taus, t, cells in tabs:
        n = sum(cells.values())
        one = sum(_cell(taus, t, band, dd, r, dens2) ** 2 / max(1e-9, _cell(taus, t, band, dd, r, phi2))
                  for band in range(len(taus) + 1) for dd in (0, 1))
        tot += w * n * one
        sw += w * n
    return neff * tot / sw


def own_r(games, stat, weights, at):
    """(his polychoric r, his tables, effective games), r None where he has
    too few double-doubles, or too few games without one, to fit."""
    got = tables(games, stat, weights, at)
    if not got:
        return None, None, None
    tabs, neff = got
    yes = sum(n for _, _, _, cells in tabs for (_, dd), n in cells.items() if dd)
    no = sum(n for _, _, _, cells in tabs for (_, dd), n in cells.items() if not dd)
    if min(yes, no) < MIN_EACH:
        return None, tabs, neff
    a, b, g = -R_MAX, R_MAX, (math.sqrt(5) - 1) / 2   # golden section: the likelihood has one peak in r
    c, d = b - g * (b - a), a + g * (b - a)
    fc, fd = loglik(tabs, c), loglik(tabs, d)
    for _ in range(22):
        if fc > fd:
            b, d, fd = d, c, fc
            c = b - g * (b - a)
            fc = loglik(tabs, c)
        else:
            a, c, fc = c, d, fd
            d = a + g * (b - a)
            fd = loglik(tabs, d)
    return (a + b) / 2, tabs, neff


def features(games, weights):
    """His role, for the prior: 1, then 10+ points, 10+ rebounds, 10+ assists
    and his double-double rate (recency-weighted, each on the normal scale)."""
    w = [weights.get(int(g["s"]), 0.0) for g in games]
    sw = sum(w)
    if not sw:
        w, sw = [1.0] * len(games), float(len(games))
    z = lambda hit: sgp.nppf(min(0.995, max(0.005, sum(a for a, g in zip(w, games) if hit(g)) / sw)))   # noqa: E731
    return [1.0] + [z(lambda g, s=s: g[s] >= 10) for s in PARTS] + [z(is_dd)]


def _solve(A, b):
    n = len(b)
    M = [row[:] + [b[i]] for i, row in enumerate(A)]
    for i in range(n):
        p = max(range(i, n), key=lambda k: abs(M[k][i]))
        M[i], M[p] = M[p], M[i]
        for k in range(i + 1, n):
            f = M[k][i] / M[i][i]
            for j in range(i, n + 1):
                M[k][j] -= f * M[i][j]
    x = [0.0] * n
    for i in range(n - 1, -1, -1):
        x[i] = (M[i][n] - sum(M[i][j] * x[j] for j in range(i + 1, n))) / M[i][i]
    return x


def _clip(r):
    return max(-R_MAX, min(R_MAX, r))


def fit_prior(players, stat, weights, at, games_of=lambda p: p["recent_games"]):
    """{"beta": the role line, "tau2": the real spread between players around
    it, "pool": players fitted on}. Two passes: the line weighted by each
    player's information, with a small ridge so thin roles don't swing it."""
    pool = []
    for p in players:
        g = games_of(p)
        if p["min_mean"] < POOL["min_mpg"] or len(g) < POOL["min_games"]:
            continue
        r, tabs, neff = own_r(g, stat, weights, at)
        if r is not None:
            pool.append((features(g, weights), r, tabs, neff))
    if len(pool) < 30:
        return None
    k = len(pool[0][0])
    beta, tau2, wts = None, 0.15 ** 2, [1.0] * len(pool)
    for _ in range(3):
        A = [[sum(w * x[i] * x[j] for w, (x, _, _, _) in zip(wts, pool)) + (1e-3 * sum(wts) if i == j and i else 0.0)
              for j in range(k)] for i in range(k)]
        beta = _solve(A, [sum(w * x[i] * r for w, (x, r, _, _) in zip(wts, pool)) for i in range(k)])
        prior = [_clip(sum(b * v for b, v in zip(beta, x))) for x, _, _, _ in pool]
        noise = [1 / max(1e-6, information(tabs, neff, pr)) for pr, (_, _, tabs, neff) in zip(prior, pool)]
        tau2 = max(sum((r - pr) ** 2 - nz for pr, nz, (_, r, _, _) in zip(prior, noise, pool)) / len(pool), TAU2_FLOOR)
        wts = [1 / (tau2 + nz) for nz in noise]
    return {"beta": beta, "tau2": tau2, "pool": len(pool)}


def shrink(games, stat, weights, fit, at):
    """(r, his own r or None, the role prior) for one player against a fitted prior."""
    prior = _clip(sum(b * v for b, v in zip(fit["beta"], features(games, weights))))
    r, tabs, neff = own_r(games, stat, weights, at)
    if r is None:
        return prior, None, prior
    w = fit["tau2"] / (fit["tau2"] + 1 / max(1e-6, information(tabs, neff, prior)))
    return w * r + (1 - w) * prior, r, prior


_FITS = {}


def _cache_path(d):
    stamp = "".join(c for c in d.get("generated_at", "") if c.isalnum())
    return os.path.join(tempfile.gettempdir(), f"nba_dd_prior_v{VERSION}_{stamp}.json")


def prior_for(d, by, stat, at):
    """The role prior for one stat at one of GRID's chances, fitted once a data file (kept on disk)."""
    key = (d.get("generated_at"), stat, at)
    name = f"{stat}@{at:g}"
    if key not in _FITS:
        path, saved = _cache_path(d), {}
        try:
            saved = json.load(open(path))
        except (OSError, ValueError):
            pass
        if name not in saved:
            weights = {int(k): v for k, v in d["weighting"]["per_game_season_weights"].items()}
            fit = fit_prior(list(by.values()), stat, weights, at)
            try:   # another run may have written other fits meanwhile: add to what is there now
                saved = json.load(open(path))
            except (OSError, ValueError):
                saved = {}
            saved[name] = fit
            try:
                tmp = f"{path}.{os.getpid()}"
                json.dump(saved, open(tmp, "w"))
                os.replace(tmp, path)
            except OSError:
                pass
        _FITS[key] = saved[name]
    return _FITS[key]


def at_grid(d, by, p, stat):
    """[(chance of the stat leg, shrunk r, own r or None, prior)] at each of GRID's
    chances that can be fitted (a stat too coarse for a cut there has none)."""
    weights = {int(k): v for k, v in d["weighting"]["per_game_season_weights"].items()}
    out = []
    for at in GRID:
        fit = prior_for(d, by, stat, at)
        if fit:
            out.append((at,) + shrink(p["recent_games"], stat, weights, fit, at))
    return out


def between(pts, at):
    """pts: [(chance, r, ...)] sorted by chance. (r at `at` on the straight
    line between the fits either side, the nearer fit's row, `at` held
    inside the fitted range)."""
    at = min(pts[-1][0], max(pts[0][0], at))
    lo = max((x for x in pts if x[0] <= at), key=lambda x: x[0])
    hi = min((x for x in pts if x[0] >= at), key=lambda x: x[0])
    f = 0.0 if hi[0] == lo[0] else (at - lo[0]) / (hi[0] - lo[0])
    return lo[1] + f * (hi[1] - lo[1]), (lo if f < 0.5 else hi), at


def dd_r(d, by, p, stat, at=0.5):
    """(r, how): the double-double's r with a `stat` Over whose chance is
    `at`, for this player: the shrunk r's fitted either side of it, joined
    by a straight line (the nearest one beyond the ends)."""
    pts = sorted(at_grid(d, by, p, stat))
    if not pts:
        raise SystemExit(f"double-double r with {stat}: too few players to fit a prior")
    r, near, at = between(pts, at)
    own = "too few double-doubles of his own to fit" if near[2] is None else f"own {near[2]:+.3f}"
    return r, f"game logs at a {at:.0%} leg, {own} -> prior {near[3]:+.3f}"


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    d, by = sgp.load()
    hits = [n for n in by if sys.argv[1].lower() in n.lower()]
    if len(hits) != 1:
        raise SystemExit(f"player {sys.argv[1]!r}: {'no match' if not hits else 'ambiguous: ' + ', '.join(hits)}")
    p = by[hits[0]]
    g = p["recent_games"]
    print(f"{hits[0]} · data {d['generated_at'][:10]} · {sum(map(is_dd, g))} double-doubles in {len(g)} games")
    print("  the stat leg's chance:   " + "".join(f"{at:>8.0%}" for at in GRID))
    for s in STATS:
        got = {at: r for at, r, _, _ in at_grid(d, by, p, s)}
        print(f"  dd-{s:4} shrunk r        " + "".join(f"{got[at]:+8.3f}" if at in got else "       -" for at in GRID))


if __name__ == "__main__":
    main()
