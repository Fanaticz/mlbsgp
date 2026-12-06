"""NHL: a score model for slips across one game's own lines (the NHL Game lines boards).

A hockey score is two small counts, so one r a pair of legs won't do: how a team's total goes with its moneyline
depends on how big a favourite it is and on the lines. The model gives the chance of every final score from the
game's own moneyline and total, and a pair of legs takes its r from that (pair_r), at tonight's prices.

The score:
- regulation goals are two Poisson counts (the favourite's and the underdog's rates), leaning against each other
  (neg: a score of i-j is exp(-neg x i x j) as likely as two unrelated counts make it; both teams over 3.5
  comes up less often than that, 10.0% of games against 12.4%);
- late, a team a goal down pulls its goalie: the leader scores into the empty net (e1) or the trailer ties it (t1);
  two down, the same at e2 and t2. Poisson alone has too few two-goal wins and too few ties;
- a tie after regulation is won in overtime or the shootout: one goal to the winner, the better team a little more
  often than not (ot: its share of the edge it has in regulation).
The six numbers are fitted to finals with a closing moneyline and total (scripts/nhl_game_correlations.py), and
kept in public/data/nhl_game_correlations.json ("model"). DEFAULT is that fit, for a run without the file.

Legs are (kind, side, line): ("ml", "fav"), ("pl", "dog", 1.5) (the underdog +1.5; ("pl", "fav", -1.5) the
favourite -1.5), ("tot", "over", 6.5), ("tt", "fav", "over", 3.5). "fav" is only a name for the first team.
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "nba-ast-pts-sgp"))
import sgp  # noqa: E402  joint

MAXG = 11   # goals a side, regulation (the chance of more is under 1 in 100,000)
DEFAULT = {"e1": 0.1905, "t1": 0.1914, "e2": 0.3847, "t2": 0.0017, "ot": 0.4369, "neg": 0.0072}   # the fit of 12-6, 4,398 games
_SOLVED = {}


def _pois(lam):
    p, out = math.exp(-lam), []
    for k in range(MAXG + 1):
        out.append(p)
        p *= lam / (k + 1)
    out[-1] += max(0.0, 1 - sum(out))
    return out


def regulation(lf, ld, P=DEFAULT):
    """{(favourite's goals, underdog's goals): chance} after 60 minutes."""
    pf, pd = _pois(lf), _pois(ld)
    e1, t1, e2, t2, neg = P["e1"], P["t1"], P["e2"], P["t2"], P.get("neg", 0.0)
    out = {}
    base = [[pf[i] * pd[j] * math.exp(-neg * i * j) for j in range(MAXG + 1)] for i in range(MAXG + 1)]
    whole = sum(map(sum, base))

    def add(i, j, p):
        k = (min(i, MAXG + 1), min(j, MAXG + 1))
        out[k] = out.get(k, 0.0) + p
    for i in range(MAXG + 1):
        for j in range(MAXG + 1):
            p, m = base[i][j] / whole, i - j
            if abs(m) in (1, 2):
                e, t = (e1, t1) if abs(m) == 1 else (e2, t2)
                up = (1, 0) if m > 0 else (0, 1)   # the leader's goal
                add(i + up[0], j + up[1], p * e)
                add(i + up[1], j + up[0], p * t)
                add(i, j, p * (1 - e - t))
            else:
                add(i, j, p)
    return out


def final(lf, ld, P=DEFAULT):
    """{(favourite's goals, underdog's goals): chance} as the game is settled: a tie goes to overtime, one goal to
    the winner. Also returns the favourite's chance in overtime."""
    reg = regulation(lf, ld, P)
    wf = sum(p for (i, j), p in reg.items() if i > j)
    wd = sum(p for (i, j), p in reg.items() if i < j)
    q = 0.5 + P["ot"] * (wf - wd) / (wf + wd) / 2
    out = {}
    for (i, j), p in reg.items():
        if i == j:
            out[(i + 1, j)] = out.get((i + 1, j), 0.0) + p * q
            out[(i, j + 1)] = out.get((i, j + 1), 0.0) + p * (1 - q)
        else:
            out[(i, j)] = out.get((i, j), 0.0) + p
    return out, q


def _targets(lf, ld, line, P):
    d, _ = final(lf, ld, P)
    win = sum(p for (i, j), p in d.items() if i > j)
    over = sum(p for (i, j), p in d.items() if i + j > line)
    push = sum(p for (i, j), p in d.items() if i + j == line)
    return win, over / (1 - push)


def solve(p_win, line, p_over, P=DEFAULT):
    """The two regulation rates at which the favourite wins p_win of the time (overtime included) and the game
    goes over `line` p_over of the time (of the games that don't land on it). Bisection on the share of the goals
    inside bisection on the goals."""
    key = (round(p_win, 4), line, round(p_over, 4), tuple(sorted(P.items())))
    if key in _SOLVED:
        return _SOLVED[key]

    def share(T):
        lo, hi = 0.02, 0.98
        for _ in range(22):
            s = (lo + hi) / 2
            if _targets(T * s, T * (1 - s), line, P)[0] < p_win:
                lo = s
            else:
                hi = s
        return (lo + hi) / 2
    lo, hi = 1.5, 13.0
    for _ in range(22):
        T = (lo + hi) / 2
        s = share(T)
        if _targets(T * s, T * (1 - s), line, P)[1] < p_over:
            lo = T
        else:
            hi = T
    T = (lo + hi) / 2
    s = share(T)
    if len(_SOLVED) > 5000:
        _SOLVED.clear()
    _SOLVED[key] = (T * s, T * (1 - s))
    return _SOLVED[key]


def hits(leg, f, d):
    """Does the leg win at this final score (favourite f, underdog d)?"""
    kind, side = leg[0], leg[1]
    mine, other = (f, d) if side == "fav" else (d, f)
    if kind == "ml":
        return mine > other
    if kind == "pl":
        return mine - other + leg[2] > 0
    if kind == "tot":
        return (f + d > leg[2]) == (side == "over")
    return (mine > leg[3]) == (leg[2] == "over")   # tt


def chance(dist, *legs):
    """The chance every leg hits."""
    return sum(p for (f, d), p in dist.items() if all(hits(L, f, d) for L in legs))


def copula_r(j, a, b):
    """The Gaussian-copula r at which legs hitting a and b of the time both hit j of the time (sgp.joint, by bisection)."""
    lo, hi = -0.999, 0.999
    for _ in range(40):
        mid = (lo + hi) / 2
        if sgp.joint(mid, a, b) < j:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def pair_r(dist, x, y):
    """The r two legs go together at in the model, or None where one of them is all but sure (or the pair can't
    both hit, or one forces the other)."""
    a, b, j = chance(dist, x), chance(dist, y), chance(dist, x, y)
    if not (0.02 < a < 0.98 and 0.02 < b < 0.98) or j < 1e-6 or j > min(a, b) - 1e-6:
        return None
    return copula_r(j, a, b)


def family(x, y):
    """The kind of pair, for the measured-less-model check (nhl_game_correlations.json "families"): "ml_tt",
    "pl_tt", "tt_tot", "tt_tt", "ml_tot", "pl_tot", ..."""
    return "_".join(sorted((x[0], y[0])))


def board_r(dist, x, y, families=None):
    """The r a board prices two legs at: the model's (pair_r), pulled toward 0 by the family's measured shortfall
    where the games went together less than the model says (a team's total with the game total: 0.03). Where they
    went together more, the model's r stands."""
    r = pair_r(dist, x, y)
    if r is None:
        return None
    d = min(0.0, (families or {}).get(family(x, y), 0.0))
    return r + d if r >= 0 else r - d
