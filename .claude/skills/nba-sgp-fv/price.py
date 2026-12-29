#!/usr/bin/env python3
"""Fair value of an NBA same-player SGP (two or more legs).

  python3 price.py "Victor Wembanyama" \\
      "pts over 25.5 odds +114 -113" \\
      "tpm over 2.5 odds +150 -197" \\
      "reb over 9.5 from 11.5 odds +115 -114" --payout 6.58

--payout is the slip's price (3.80, 3.80x or +280), or "novig" to ask Novig
for its parlay price at the legs' lines (player-stat legs only): its quote
after the parlay fee, which is what the slip shows. --before-fee takes
that fee off a payout given by hand (Pikkit's Novig price is the raw quote:
+359 there is 4.23x on the slip). The payout adds EV% and a
quarter-Kelly stake at the FV as shown: units = f/4 x 100 (1u = 1% of
bankroll), dollars = units x --unit (default $250, Max's unit).

Each leg: <stat> <over|under> <line> [from <posted line>] odds <over> [<under>]
      or: <stat> <over|under> <line> [from <posted line>] odds novig
  stat   pts, reb, ast, tpm (3pm / threes accepted); stl, blk, stk (steals,
         blocks, steals + blocks; never stk beside stl or blk); or a score leg: op = the
         opponent's team total, tm = his team's total, tot = the game total
         (DK's "Team Total - IND" on a BKN player is op)
         dd = a double-double, with no line: "dd yes novig", "dd no novig",
         or "dd yes odds +205 -250" (Yes then No). novig reads Novig's own
         double-double market; where that has no tight book the leg is built
         from his 10+ points, rebounds and assists lines, and the built
         number is always printed beside the market's. Its r with each other
         leg is the double-double's own, fitted on his game log (dd.py).
  odds   Over and Under prices of the posted line: Vulture's Fair column, or a
         book's two-way price. With both, the leg's side is its worst-case
         devig (lowest of multiplicative, additive, power, Shin), as Vulture
         does: +132/-173 prices an Over at +153 and an Under at -147. A pair
         at or under 100% (Vulture's Fair pair) is used as is. With one side
         only, that price is taken as fair.
  novig  pull the fair value from Novig's exchange (novig.py): the worst-case
         devig of the two sides' asks at the leg's line, or, when that line
         is missing or wider than --novig-spread, the nearest tight line,
         shifted.
  from   the odds belong to another line (a Novig milestone like 25+ against
         a posted 23.5): the leg is shifted with the player's game-log spread.

Correlations are margin r's between the stat lines, shrunk toward rotation
players in a similar role. Points pairs and the score-REB pairs come from the
data file (scripts/nba_fetch_correlations.py); the others are computed here
the same way, from his game logs. The joint is a Gaussian copula: exact for two legs, an integral for
three, Monte Carlo beyond.
"""
import argparse
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "nba-ast-pts-sgp"))
import sgp  # noqa: E402  prob, american, nppf, ncdf, joint, binary, stat_sd, load
import novig  # noqa: E402
import dd as ddr  # noqa: E402

STATS = {"pts": "pts", "points": "pts", "reb": "reb", "rebounds": "reb", "ast": "ast",
         "assists": "ast", "tpm": "tpm", "3pm": "tpm", "threes": "tpm",
         "op": "op", "opp": "op", "tm": "tm", "team": "tm", "tot": "tot", "total": "tot",
         "dd": "dd", "double-double": "dd", "doubledouble": "dd",
         "pra": "pra", "pr": "pr", "pa": "pa", "ra": "ra",
         "stl": "stl", "steals": "stl", "blk": "blk", "blocks": "blk",
         "stk": "stk", "stocks": "stk", "sb": "stk", "stl+blk": "stk"}
SCORE = ("tot", "tm", "op")  # game total, his team's score, the opponent's score
SIDES = {"over": 1, "o": 1, "yes": 1, "under": -1, "u": -1, "no": -1}
ORDER = ["stl", "blk", "stk", "pts", "reb", "ast", "tpm", "pra", "pr", "pa", "ra", "tot", "tm", "op", "dd"]
COMBINED = ("pra", "pr", "pa", "ra")   # priced beside a double-double only (dd.py fits that r); Kalshi lists them
DATA_PAIR = {("pts", "reb"): "pts_reb", ("pts", "ast"): "pts_ast", ("pts", "tpm"): "pts_3pm",
             ("reb", "tot"): "tot_reb", ("reb", "tm"): "tm_reb", ("reb", "op"): "op_reb"}
# Steals, blocks and steals + blocks ("stk") with points, rebounds, assists and threes, and steals with
# blocks (Max, 12-1): the data file carries each as <stat>_<other> ("stl_pts", "blk_3pm"), shrunk toward
# rotation players of his minutes (scripts/nba_fetch_correlations.py: STOCK_PAIRS, with the held-out check).
# Steals + blocks is never priced beside steals or blocks: one is part of the other (stock_clash).
STOCKS = ("stl", "blk", "stk")
SUMS = {"pra": ("pts", "reb", "ast"), "pr": ("pts", "reb"), "pa": ("pts", "ast"), "ra": ("reb", "ast")}
DATA_PAIR.update({(a, b): f"{a}_{'3pm' if b == 'tpm' else b}" for a in STOCKS for b in ("pts", "reb", "ast", "tpm", "pra")})
DATA_PAIR[("stl", "blk")] = "stl_blk"


def stock_clash(stats):
    """Steals + blocks in a slip with steals or with blocks: the same count twice, which no r here prices."""
    return "stk" in stats and ("stl" in stats or "blk" in stats)


def val(g, stat):
    """A game's value of a stat; steals + blocks is the two added. None where the game has none."""
    if stat == "stk":
        return None if g.get("stl") is None or g.get("blk") is None else g["stl"] + g["blk"]
    if stat in SUMS:
        return sum(g[k] for k in SUMS[stat])
    return g.get(stat)
# Pairs the data file doesn't carry: shrink toward rotation players binned by
# this box stat, like the data script does for its pairs. REB·AST moves with
# minutes, as PTS·REB and PTS·AST do, so its role is minutes.
COVARIATE = {("reb", "ast"): "min_mean", ("reb", "tpm"): "reb_mean", ("ast", "tpm"): "tpm_mean"}
# Any other pair (points, assists or threes against a score) bins on minutes.
POOL = {"min_mpg": 20.0, "min_games": 40}
BINS = 5
# Line shifts (`from`): the count model's share of the shifted leg, the normal
# taking the rest. Walk-forward on about 30k player-games a stat (11-11): above
# the posted line the normal alone gave 44-72% of the real hit rate on points at
# +8 to +15 and 36-57% on threes at +2 to +3, the count model 96-112% (points
# +15: 128%, so points keep a fifth of the normal). Both-legs rates on the
# ladder went from 52-80% of actual to 81-101%. DK's and FanDuel's one-way
# ladders agree: their price over the count-model fair is their margin.
UP_WEIGHT = {"pts": 0.8, "reb": 1.0, "ast": 1.0, "tpm": 1.0}
DOWN_WEIGHT = {"pts": 0.0, "reb": 0.5, "ast": 0.5, "tpm": 0.5}
# Steals, blocks and steals + blocks are counts of 0 to 3: the count model alone, both ways (not in the
# 11-11 study; the scanners never shift one, a leg is read off a book on its own line).
UP_WEIGHT.update({s: 1.0 for s in STOCKS})
DOWN_WEIGHT.update({s: 1.0 for s in STOCKS})


def _is_number(x):
    try:
        float(x)
        return True
    except ValueError:
        return False


def parse_leg(text):
    t = text.lower().replace(",", " ").split()
    if STATS.get(t[0]) == "dd" and not _is_number(t[2] if len(t) > 2 else ""):
        t.insert(2, "0.5")   # "dd yes novig": the market's one line
    leg = {"stat": STATS[t[0]], "side": SIDES[t[1]], "line": float(t[2]), "from": None}
    if leg["stat"] == "dd" and (leg["line"] != 0.5 or "from" in t):
        raise SystemExit(f"leg {text!r}: a double-double is 'dd yes' or 'dd no', with no line")
    i = 3
    if t[i] == "from":
        leg["from"] = float(t[i + 1])
        i += 2
    if t[i] == "novig":  # "... novig" short for "... odds novig"
        t.insert(i, "odds")
    if t[i] != "odds":
        raise SystemExit(f"leg {text!r}: expected 'odds' after the line")
    if t[i + 1:i + 2] == ["novig"]:
        leg["novig"], leg["over"], leg["under"] = True, None, None
        return leg
    nums = [int(x) for x in t[i + 1:i + 3]]
    leg["over"], leg["under"] = nums[0], (nums[1] if len(nums) > 1 else None)
    return leg


def decimal_odds(text):
    """3.80 / 3.80x -> 3.80; +280 / -120 / 280 -> decimal. A payout of 100x
    or more is read as one only where it is written with an x (150x); a bare
    150 or 150.0 is +150, the side that understates a slip if it is wrong."""
    s = text.strip().lower()
    t = s.rstrip("x")
    v = float(t)
    signed = t.startswith(("+", "-"))
    written = not signed and s.endswith("x")
    if signed or (abs(v) >= 100 and not written):
        return 1 + v / 100 if v > 0 else 1 + 100 / abs(v)
    return v


def over_prob(over, under, side):
    """P(over) at the posted line, as seen from the side the leg takes. With
    both prices each side is its worst-case devig (sgp.devig_worst), so an
    Under leg reads 1 - (the Under's own fair), not the Over's complement."""
    po = sgp.prob(over)
    if under is None:
        return po
    fo, fu = sgp.devig_worst(po, sgp.prob(under))
    return fo if side > 0 else 1 - fu


def season_games(p, keep_short=False):
    """Game log by season. Short-minute games are left out of the spread used
    to shift lines (keep_short=False) but count in correlations: the props are
    action in them, and they are where the stats drop together."""
    by = {}
    for g in p["recent_games"]:
        if keep_short or not g.get("short"):
            by.setdefault(g["s"], []).append(g)
    return by


def nb_over(p, stat, posted, target, p_posted):
    """Negative binomial through the posted line, with the player's own
    within-season dispersion; returns P(stat > target)."""
    seasons = [[x for x in (val(g, stat) for g in v) if x is not None] for v in season_games(p).values()]
    seasons = [v for v in seasons if len(v) > 1]
    var = sum(sum((x - sum(v) / len(v)) ** 2 for x in v) for v in seasons) / sum(len(v) - 1 for v in seasons)
    mean = sum(sum(v) for v in seasons) / sum(len(v) for v in seasons)
    q = 1 / max(var / mean, 1.0001)

    def sf(k, mu):  # P(X >= k)
        r = mu * q / (1 - q)
        return 1 - sum(math.exp(math.lgamma(x + r) - math.lgamma(r) - math.lgamma(x + 1)
                                + r * math.log(q) + x * math.log(1 - q)) for x in range(k))
    lo, hi = 0.05, 80.0
    for _ in range(80):
        mid = (lo + hi) / 2
        if sf(math.ceil(posted), mid) < p_posted:
            lo = mid
        else:
            hi = mid
    return sf(math.ceil(target), mid)


def stock_sd(p):
    """sgp.stat_sd for steals + blocks: the within-season SD of the two added (short games left out)."""
    return sgp.stat_sd({"recent_games": [dict(g, stk=val(g, "stk")) for g in p["recent_games"]]}, "stk")


def leg_prob(p, leg):
    """(probability the leg hits, note)"""
    po = leg["p_over"] if "p_over" in leg else over_prob(leg["over"], leg["under"], leg["side"])
    note = leg.get("note", "")
    if leg["from"] is not None and leg["from"] != leg["line"]:
        sd = stock_sd(p) if leg["stat"] == "stk" else sgp.stat_sd(p, leg["stat"])
        mu = leg["from"] - sd * sgp.nppf(1 - po)
        normal = 1 - sgp.ncdf((leg["line"] - mu) / sd)
        up = leg["line"] > leg["from"]
        if leg["stat"] in SCORE:
            po, note = normal, note + f"shifted from {leg['from']:g} (SD {sd:.1f})"
        else:
            # Box stats are skewed: a normal fits the lines under the posted one
            # but runs far short above it (points at +10: 54% of the real hit
            # rate, threes at +3: 36%), where the count model holds. UP_WEIGHT
            # is the count model's share above the line (11-11 study).
            nb = nb_over(p, leg["stat"], leg["from"], leg["line"], po)
            w = UP_WEIGHT[leg["stat"]] if up else DOWN_WEIGHT[leg["stat"]]
            po = w * nb + (1 - w) * normal
            note += (f"shifted from {leg['from']:g} (SD {sd:.1f})" if w == 0 else
                     f"shifted from {leg['from']:g}: normal {normal:.1%}, count model {nb:.1%}")
        # Novig's own ladder bounds the shifted leg: a seller of the Over at
        # this line or a lower one is a ceiling, a buyer at this line or a
        # higher one a floor (a one-way line still gives one of the two).
        lo, hi = leg.get("bounds", (None, None))
        if hi is not None and po > hi:
            po, note = hi, note + f", capped at Novig's {hi:.1%} ask"
        if lo is not None and po < lo:
            po, note = lo, note + f", raised to Novig's {lo:.1%} bid"
    elif leg["under"] is None and "p_over" not in leg:
        note = "one side only"
    return (po if leg["side"] > 0 else 1 - po), note


def wcorr(p, a, b, weights):
    """Recency-weighted, within-season r of two box stats and its Kish n, over
    every game played."""
    xs, ys, ws = [], [], []
    for s, v in season_games(p, keep_short=True).items():
        v = [(val(g, a), val(g, b)) for g in v]
        v = [x for x in v if x[0] is not None and x[1] is not None]  # scores can be missing
        if len(v) < 3:
            continue
        ma, mb = sum(x for x, _ in v) / len(v), sum(y for _, y in v) / len(v)
        for x, y in v:
            xs.append(x - ma); ys.append(y - mb); ws.append(weights.get(int(s), 0.0))
    sw = sum(ws)
    sxx = sum(w * x * x for w, x in zip(ws, xs)); syy = sum(w * y * y for w, y in zip(ws, ys))
    if len(xs) < 10 or not sw or not sxx or not syy:
        return None, None
    return sum(w * x * y for w, x, y in zip(ws, xs, ys)) / math.sqrt(sxx * syy), sw * sw / sum(w * w for w in ws)


def interp(knots, x):
    if x <= knots[0][0]:
        return knots[0][1]
    for (x0, y0), (x1, y1) in zip(knots, knots[1:]):
        if x <= x1:
            return y0 if x1 == x0 else y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return knots[-1][1]


# The r of points with rebounds, or with assists, moves with where the points line sits (12-8 study, 3 seasons,
# every rotation player-season, r from his other seasons; scripts/nba_pts_tail_study.py): his low-scoring nights
# take his rebounds and assists down with them more than one r spread evenly says. Where his points Under is 15%
# likely the right r is about 0.04 above the line-free one, where it is 75-85% likely about 0.03 below; none at
# even money (the line-free r is left where it was there). Keyed on the points line's Under chance alone, so an
# Over and an Under on the same lines get the same r (one copula). Rebounds with assists showed no such slope;
# points with threes is left alone (its own boards, and no clean slope).
PTS_TAIL = [(0.15, 0.037), (0.25, 0.030), (0.35, 0.015), (0.50, 0.0), (0.65, -0.018), (0.75, -0.028), (0.85, -0.028)]
PTS_TAIL_PAIRS = ({"pts", "reb"}, {"pts", "ast"})
# Points with threes moves with both lines (12-28 review; Max, 12-28, on the card: "Make both"). Every three is already
# three points, so a long shot on threes carries his points with it more than one r says, and a likely one less.
# 31,970 player-games, 2024-25 on, the r rebuilt from earlier games: with the points line at 35 to 65% and the threes
# Over at 13 to 30%, both hit 4 to 5% more often than priced. Each half was tested on the other half's fit. A share of
# each leg's Over chance less even money, whichever side is bet, held at 15 to 85%, where it was measured.
# Two-leg slips alone: three legs were not tested with it.
THREES_TILT = {"pts": 0.11, "tpm": -0.16}
THREES_TILT_BAND = (0.15, 0.85)


def _is_over(L):
    s = L.get("yes", L.get("side"))
    return s is True or s == "over" or (not isinstance(s, (bool, str)) and s is not None and s > 0)


def line_shift(la, lb):
    """What to add to the r of the two legs' stats for where their lines sit: one player's points with his rebounds or
    assists by the points line (PTS_TAIL), his points with his threes by both (THREES_TILT); 0 for any other pair.
    la, lb: legs with stat, side ('over'/'under', or 1/-1) and p, the chance of the side taken."""
    if {la.get("stat"), lb.get("stat")} == set(THREES_TILT):
        if la.get("p") is None or lb.get("p") is None:
            return 0.0
        lo, hi = THREES_TILT_BAND
        return sum(THREES_TILT[L["stat"]] * (min(hi, max(lo, L["p"] if _is_over(L) else 1 - L["p"])) - 0.5) for L in (la, lb))
    if {la.get("stat"), lb.get("stat")} not in PTS_TAIL_PAIRS:
        return 0.0
    L = la if la["stat"] == "pts" else lb
    if L.get("p") is None:
        return 0.0
    under = 1 - L["p"] if _is_over(L) else L["p"]
    return interp(PTS_TAIL, under)


def line_r(r, la, lb):
    """r as the copula takes it for these two legs: r given signed for their sides (negated for an Over with an
    Under, as the row builders pass it), moved by line_shift the same way."""
    if r is None:
        return r
    d = line_shift(la, lb)
    if not d:
        return r
    sign = 1 if _is_over(la) == _is_over(lb) else -1
    return max(-0.95, min(0.95, r + sign * d))


# His minutes tonight (Max, 12-28: "How do you adjust for minutes? A player might be starting but normally doesn't").
# The r of these three pairs falls as minutes rise, and it was read at his last 15 games' minutes, so a bench player
# starting tonight took a bench player's r. His points and rebounds main lines say what he is expected to do tonight; over
# what he does a minute, that is his minutes. A minute's worth is half his last 15 games' and half his season's (Max,
# 12-28: "Couldn't we calc his PPM for the full year and calc minutes that way"), with TONIGHT_PRIOR minutes of last
# season's mixed into the season's, which is what carries it early in the year.
# Used where they are TONIGHT_UP or more over his last 15 games' (under that his minutes are steady and the figures differ
# by noise; lines that say fewer change nothing), and the r moves half the way there (Max, 12-28: "Use the mix, half the
# move"): the whole way took it too low. 34,148 player-games, 2024-25 on, on two sets of stand-in lines: both Overs of the
# players it flags hit 0.975 and 0.983 of the price without it, 0.989 and 0.996 with it (docs/RESEARCH.md).
TONIGHT_PAIRS = (("pts", "reb"), ("pts", "ast"), ("reb", "ast"))
TONIGHT_GAMES = 8       # fewer games than this in his last 15: no average to set the lines against
TONIGHT_UP = 4.0        # minutes over his last 15 games' average before tonight's are used
TONIGHT_MOVE = 0.5      # how much of the way from those minutes to tonight's the r is read at
TONIGHT_MIN, TONIGHT_MAX_MIN = 5.0, 40.0
TONIGHT_SEASON = 100    # season minutes before the season's rate counts; under it, his last 15 games' alone
TONIGHT_PRIOR = 300     # minutes of last season's rate mixed into this one's (where he played 200 or more)
TONIGHT_BAND = (0.25, 0.75)   # a line further from even money than this is not his main line
# (add, spread): his expected count off a line = line + add + spread * z(Over's chance) * sqrt(line)
TONIGHT_MEAN = {"pts": (0.4, 1.7), "reb": (0.3, 1.1)}


def season_rate(p, stat):
    """His stat a minute this season, with TONIGHT_PRIOR minutes of last season's; None under TONIGHT_SEASON minutes."""
    by, year = p.get("by_season") or {}, str(p.get("latest_season") or "")
    now, last = by.get(year) or {}, (by.get(str(int(year) - 1)) or {}) if year.isdigit() else {}
    mins = lambda s: (s.get("games") or 0) * (s.get("min_mean") or 0)   # noqa: E731
    if mins(now) < TONIGHT_SEASON or now.get(f"{stat}_mean") is None:
        return None
    k = TONIGHT_PRIOR if mins(last) > 200 and last.get(f"{stat}_mean") is not None else 0
    return (now["games"] * now[f"{stat}_mean"] + (k * last[f"{stat}_mean"] / last["min_mean"] if k else 0)) / (mins(now) + k)


def tonight_minutes(p, lines):
    """His minutes tonight as his points and rebounds main lines have them, {stat: (line, the Over's chance)}, where that
    is TONIGHT_UP or more over his last 15 games' average; None where it is not, or either line is missing."""
    role = p.get("role") or {}
    base = role.get("min_mean")
    if not base or (role.get("games") or 0) < TONIGHT_GAMES:
        return None
    recent, season = [], []
    for s, (add, spread) in TONIGHT_MEAN.items():
        line, over = lines.get(s) or (None, None)
        avg = role.get(f"{s}_mean")
        if line is None or over is None or avg is None or not TONIGHT_BAND[0] <= over <= TONIGHT_BAND[1]:
            return None
        count = line + add + spread * sgp.nppf(over) * math.sqrt(line)
        recent.append(base * count / max(avg, 2.0 if s == "pts" else 1.0))
        rate = season_rate(p, s)
        if rate is not None:
            season.append(count / max(rate, 0.08 if s == "pts" else 0.04))
    held = lambda v: min(TONIGHT_MAX_MIN, max(TONIGHT_MIN, sum(v) / len(v)))   # noqa: E731
    m = (held(recent) + held(season)) / 2 if len(season) == len(recent) else held(recent)
    return round(m, 2) if m >= base + TONIGHT_UP else None


def tonight(p, lines):
    """p, or a copy of him carrying the minutes shrunk_r reads him at (min_tonight, TONIGHT_MOVE of the way from his last 15
    games' to tonight's), where his lines say they are up."""
    m = p and tonight_minutes(p, lines)
    if not m:
        return p
    base = p["role"]["min_mean"]
    return dict(p, min_tonight=round(base + TONIGHT_MOVE * (m - base), 2))


_PRIORS = {}  # pair -> (knots, tau2): the pool is every rotation player, so build it once


def role_prior(d, by, key, weights):
    """(knots, tau2) for a pair the data file doesn't carry: rotation players'
    r binned by the pair's covariate, and the real spread between players."""
    if key not in _PRIORS:
        a, b = key
        cov = COVARIATE.get(key, "min_mean")
        pool = []
        for q in by.values():
            if q["min_mean"] >= POOL["min_mpg"] and q["n_games"] >= POOL["min_games"]:
                r, n = wcorr(q, a, b, weights)
                if r is not None:
                    pool.append((q[cov], r, n))
        pool.sort()
        knots = []
        for i in range(BINS):
            bin_ = pool[i * len(pool) // BINS:(i + 1) * len(pool) // BINS]
            xs = sorted(x for x, _, _ in bin_)
            knots.append((xs[len(xs) // 2], sum(r for _, r, _ in bin_) / len(bin_)))
        # Sampling noise evaluated at the prior, as the data script does: at a
        # player's own r, a small sample that ran high would get the most weight.
        resid = [r - interp(knots, x) for x, r, _ in pool]
        tau2 = max(sum(e * e for e in resid) / len(resid)
                   - sum((1 - interp(knots, x) ** 2) ** 2 / n for x, _, n in pool) / len(pool), 0.02 ** 2)
        _PRIORS[key] = (knots, tau2)
    return _PRIORS[key]


def shrunk_r(d, by, p, a, b, at=0.5):
    """(r, how) for the pair, oriented as corr(a, b). `at`: for a pair with
    a double-double in it, the chance of the other leg's Over (its r depends
    on where the line is)."""
    key = tuple(sorted((a, b), key=ORDER.index))
    if key[1] == "dd":   # a yes/no: its own fit (dd.py)
        return ddr.dd_r(d, by, p, key[0], at)
    if key in DATA_PAIR and DATA_PAIR[key] in p:
        pair = p[DATA_PAIR[key]]
        if "shrunk" in pair:
            sh, m = pair["shrunk"], p.get("min_tonight")
            fit = ((d.get("shrinkage") or {}).get("pairs") or {}).get(DATA_PAIR[key])
            if m and key in TONIGHT_PAIRS and fit and sh.get("w") is not None:   # the prior moved to tonight's minutes
                was = p["role"]["min_mean"]
                if fit.get("knots"):
                    move = interp(fit["knots"], m) - interp(fit["knots"], was)
                else:   # a plane: minutes first, then rebounds
                    lo, hi = fit["range"][0]
                    move = fit["coef"][1] * (min(hi, max(lo, m)) - min(hi, max(lo, was)))
                return sh["r"] + (1 - sh["w"]) * move, f"data file, {move * (1 - sh['w']):+.3f} read at {m:.0f} minutes, not {was:.0f}: his lines are up"
            return sh["r"], "data file"
        return pair["weighted"]["r"] or 0.0, "data file (unshrunk)"
    weights = {int(k): v for k, v in d["weighting"]["per_game_season_weights"].items()}
    knots, tau2 = role_prior(d, by, key, weights)
    cov = COVARIATE.get(key, "min_mean")
    # minutes are read at the role he has now (his last 15 games), volume all-season
    # (or tonight's, where his lines say more: tonight)
    prior = interp(knots, (cov == "min_mean" and ((key in TONIGHT_PAIRS and p.get("min_tonight")) or (p.get("role") or {}).get(cov))) or p[cov])
    r, n = wcorr(p, a, b, weights)
    if r is None:
        return prior, "role prior (too few games)"
    w = tau2 / (tau2 + (1 - prior * prior) ** 2 / n)
    return w * r + (1 - w) * prior, f"game logs, own {r:+.3f} -> prior {prior:+.3f}"


def shrunk_se(d, by, p, a, b):
    """One standard error of shrunk_r's r for the pair (not a double-double): how far his true r may sit from the
    shrunk one. The shrinkage is w * his own r + (1 - w) * the prior, w = tau2 / (tau2 + s2), s2 = (1 - prior^2)^2 / n
    the noise of his own r on his n (effective) games: what is left after it is tau2 * s2 / (tau2 + s2) = w * s2, so
    the error is sqrt(w) * (1 - prior^2) / sqrt(n). About 0.05 on PTS-AST for a regular (12-9: 0.048 to 0.060 over the
    137 players of 20+ minutes whose r Assists vs points takes). With no shrinkage in the file, his own r's error
    (1 - r^2) / sqrt(n - 1); with too few games for an r, the spread between players (tau)."""
    key = tuple(sorted((a, b), key=ORDER.index))
    if key in DATA_PAIR and DATA_PAIR[key] in p:
        pair, n = p[DATA_PAIR[key]], p.get("effective_n") or p.get("n_games") or 0
        if "shrunk" in pair:
            sh = pair["shrunk"]
            if n > 0 and sh.get("w"):
                return math.sqrt(sh["w"]) * (1 - sh["prior"] ** 2) / math.sqrt(n)
            return (((d.get("shrinkage") or {}).get("pairs") or {}).get(DATA_PAIR[key]) or {}).get("tau") or 0.06
        r = pair["weighted"]["r"] or 0.0
        return (1 - r * r) / math.sqrt(max(n - 1, 1))
    weights = {int(k): v for k, v in d["weighting"]["per_game_season_weights"].items()}
    knots, tau2 = role_prior(d, by, key, weights)
    cov = COVARIATE.get(key, "min_mean")
    prior = interp(knots, (cov == "min_mean" and (p.get("role") or {}).get(cov)) or p[cov])
    r, n = wcorr(p, a, b, weights)
    if r is None:
        return math.sqrt(tau2)
    s2 = (1 - prior * prior) ** 2 / n
    return math.sqrt(tau2 * s2 / (tau2 + s2))


def tri_joint(ps, R):
    """P(all three legs hit), legs oriented so each hits below its quantile."""
    a, b, c = (sgp.nppf(1 - q) for q in ps)  # same as the upper orthant at 1-p
    rab, rac, rbc = R[0][1], R[0][2], R[1][2]
    sy, sz = math.sqrt(1 - rab ** 2), math.sqrt(1 - rac ** 2)
    rc = (rbc - rab * rac) / (sy * sz)
    n, hi = 400, max(a, 0) + 9
    step, tot = (hi - a) / n, 0.0
    for i in range(n + 1):
        x = a + i * step
        h, k = (b - rab * x) / sy, (c - rac * x) / sz
        # P(Y > h', Z > k') = Phi2(-h, -k; rc), via the bivariate copula
        up = sgp.joint(rc, sgp.ncdf(-h), sgp.ncdf(-k))
        tot += math.exp(-x * x / 2) / math.sqrt(2 * math.pi) * up * (1 if i in (0, n) else 4 if i % 2 else 2)
    return tot * step / 3


def quad_joint(ps, R):
    """P(all four legs hit) under a Gaussian copula: the first leg is
    integrated out and tri_joint takes the other three at each value."""
    a = sgp.nppf(1 - ps[0])
    r1 = [R[0][i] for i in (1, 2, 3)]
    s = [math.sqrt(1 - r * r) for r in r1]
    Rp = [[1.0 if i == j else (R[i + 1][j + 1] - r1[i] * r1[j]) / (s[i] * s[j]) for j in range(3)] for i in range(3)]
    n, hi = 60, max(a, 0) + 8
    step, tot = (hi - a) / n, 0.0
    for k in range(n + 1):
        x = a + k * step
        q = [min(1 - 1e-9, max(1e-9, 1 - sgp.ncdf((sgp.nppf(1 - ps[i + 1]) - r1[i] * x) / s[i]))) for i in range(3)]
        tot += math.exp(-x * x / 2) / math.sqrt(2 * math.pi) * tri_joint(q, Rp) * (1 if k in (0, n) else 4 if k % 2 else 2)
    return tot * step / 3


def mc_joint(ps, R, draws=4_000_000):
    import numpy as np
    vals, vecs = np.linalg.eigh(np.array(R))
    C = vecs @ np.diag(np.clip(vals, 1e-6, None)) @ vecs.T
    C /= np.sqrt(np.outer(np.diag(C), np.diag(C)))
    Z = np.random.default_rng(7).multivariate_normal(np.zeros(len(ps)), C, size=draws)
    return float(np.mean(np.all(Z < np.array([sgp.nppf(q) for q in ps]), axis=1)))


# --- Double-doubles -------------------------------------------------------
# The leg's fair value is Novig's own double-double market (one traded book,
# against two or three untraded 10+ lines and an r), and its r with his
# other legs is the double-double's own, fitted on his game log (dd.py).
# What is built here is the cross-check printed beside the market's price,
# and the stand-in when that market has no tight book: a double-double as two
# of 10+ points, 10+ rebounds, 10+ assists (steals and blocks never get
# there) on the copula of those three stats, each 10+ read off Novig.
DD_PARTS = ("pts", "reb", "ast")


def orthant(overs, rfun):
    """P(every one of these Overs hits). overs: [(stat, P(over))]; two lines
    of one stat are the higher one. rfun(a, b): the r between two stats."""
    q = {}
    for s, x in overs:
        q[s] = min(q.get(s, 1.0), x)
    if any(x <= 1e-9 for x in q.values()):
        return 0.0
    ks = sorted((s for s, x in q.items() if x < 1 - 1e-6), key=ORDER.index)   # a certain leg drops out
    ps = [q[s] for s in ks]
    if len(ks) < 2:
        return ps[0] if ks else 1.0
    if len(ks) == 2:
        return sgp.joint(rfun(*ks), *ps)
    R = [[1.0 if i == j else rfun(*sorted((a, b), key=ORDER.index)) for j, b in enumerate(ks)] for i, a in enumerate(ks)]
    return tri_joint(ps, R) if len(ks) == 3 else quad_joint(ps, R) if len(ks) == 4 else mc_joint(ps, R)


def hit_all(overs, unders, rfun):
    """P(every Over hits and every Under hits). unders: [(stat, P(over))]."""
    if not unders:
        return orthant(overs, rfun)
    return hit_all(overs, unders[1:], rfun) - hit_all(overs + [unders[0]], unders[1:], rfun)


def dd_joint(parts, rfun, overs=(), unders=()):
    """P(double-double and the other legs). parts: {stat: P(10+)}."""
    P, R, A = ((s, parts[s]) for s in DD_PARTS)
    f = lambda *ev: max(0.0, hit_all(list(ev) + list(overs), list(unders), rfun))   # noqa: E731
    return max(0.0, f(P, R) + f(P, A) + f(R, A) - 2 * f(P, R, A))


# --- A double-double beside his other legs: what logic settles --------------
# The r is the double-double's own (dd.py), but some slips are decided, or
# bounded, by what a double-double is, and no fitted r should be trusted over
# that:
#   - A double-double is 20+ points + rebounds + assists, and 10+ of any two
#     of the three added (two of the three are 10+, and one of any pair is):
#     a combined leg at or under that adds nothing, the slip is one leg.
#   - Two of his legs can be a double-double by themselves (12+ points with
#     10+ rebounds): the double-double leg adds nothing.
#   - A slip whose other legs are all points, rebounds or assists is a
#     statement about those three stats and nothing else: 12+ rebounds with a
#     double-double is 12+ rebounds with 10+ points, or with 10+ assists. It
#     is priced as that, on the stats' own r's (dd_exact), so it can't
#     disagree with the same bet written as two stat legs. The double-double's
#     fitted r has no say there; it prices the legs logic does not settle
#     (threes, the combined stats).
#   - With a threes leg and a part at 10 or more, the legs with 10+ of
#     another part are a double-double: a floor under the fitted r's answer.
#   - Never more than any leg, or any pair of the legs, by itself.
DD_IMPLIES = {"pra": 20, "pr": 10, "pa": 10, "ra": 10}
# Three legs with a double-double: the three-way joint from pair r's runs high, as it does for
# three stat legs (book_util.TRI_FIX). Held-out games, 11-30 (scripts/nba_dd_research.py): 1.04 to
# 1.05 of the real rate with two of points, rebounds and assists, 1.08 to 1.11 with a threes leg.
DD_TRI_FIX = {False: 0.95, True: 0.92}   # keyed by "a threes leg in the slip"
DD_FLOOR_FIX = 0.96   # a floor that is itself three stats' joint: book_util.TRI_FIX, measured on three stat legs


def dd_forced(others):
    """others: [(stat, line)], the Overs beside a double-double. Why the slip
    is fewer legs than it looks, or None."""
    for s, line in others:
        if s in DD_IMPLIES and math.floor(line) + 1 <= DD_IMPLIES[s]:
            return f"a double-double is {DD_IMPLIES[s]}+ {s} already: that leg adds nothing"
    made = sorted({s for s, line in others if s in DD_PARTS and line >= 9.5}, key=ORDER.index)
    if len(made) >= 2:
        return f"the {' and '.join(made)} legs are a double-double by themselves"
    return None


def dd_floor(others, rfun, tens):
    """The least a double-double with these Overs can be: for a leg that is
    10+ of a part, all the legs with 10+ of another part. others: [(stat,
    line, P(over))]; tens: {part: P(10+)}; rfun(a, b): the r of two stats."""
    best = 0.0
    for s, line, _ in others:
        if s not in DD_PARTS or line < 9.5:
            continue
        for o in DD_PARTS:
            if o != s and o in (tens or {}) and all(x in DD_PARTS or x == "tpm" for x, _, _ in others):
                evs = [(x, q) for x, _, q in others] + [(o, tens[o])]
                # A floor leans the safe way: three stats' joint from pair r's runs a little high (book_util.TRI_FIX).
                three = len({x for x, q in evs if q < 1 - 1e-6}) >= 3
                try:
                    best = max(best, orthant(evs, rfun) * (DD_FLOOR_FIX if three else 1.0))
                except (ValueError, ZeroDivisionError, OverflowError):
                    pass
    return best


def tri_shrunk(ps, rs):
    """Three legs' joint from pair r's fitted apart (legs a, b, c: r_ab, r_ac,
    r_bc), which needn't be a possible set: shrunk together until they are
    (scan.tri_safe's rule). (joint, what the r's were taken by)."""
    k = 1.0
    while 1 + 2 * k ** 3 * rs[0] * rs[1] * rs[2] - k * k * (rs[0] ** 2 + rs[1] ** 2 + rs[2] ** 2) < 0.02:
        k *= 0.97
    rab, rac, rbc = (k * r for r in rs)
    return tri_joint(ps, [[1, rab, rac], [rab, 1, rbc], [rac, rbc, 1]]), k


EXACT = "priced as what it is: these legs with 10+ of two of points, rebounds and assists, on those stats' own r's"


def dd_exact(others, tens, rfun, tri_fix=1.0):
    """P(double-double and these Overs) where every Over is points, rebounds
    or assists: the slip is then a statement about those three stats alone
    (12+ rebounds with a double-double is 12+ rebounds with 10+ points, or
    with 10+ assists), so it is priced on their own r's, as the board's plain
    slips are, and leaves the double-double's fitted r no say. Max, 11-30:
    Diabate's 12+ rebounds with a double-double showed fair +210 beside +256
    for his 10+ points with 12+ rebounds, the same bet for a man who never
    has 10 assists. tens: {part: P(10+)}. tri_fix: taken off a term that is
    three stats' joint (a three-leg slip carries the stat triples' own)."""
    def f(*route):
        evs = [(s, tens[s]) for s in route]
        for s, line, x in others:
            # 10+ points and 10+ rebounds are 20+ PRA already: on that way to a double-double the combined leg is given.
            if s in ddr.SUMS and math.floor(line) + 1 <= 10 * len(set(ddr.SUMS[s]) & set(route)):
                continue
            evs.append((s, x))
        q = {}
        for s, x in evs:
            q[s] = min(q.get(s, 1.0), x)
        live = [s for s, x in q.items() if x < 1 - 1e-6]
        if len(live) <= 3:
            val = orthant(evs, rfun)
        else:
            # Four stats (all three parts at 10+ with a threes or combined leg): the three parts' own joint, times the
            # leg's chance given the two of them it goes with most. It is the small term taken off, so the high side is the safe one.
            base, extra = orthant([(s, q[s]) for s in route], rfun), [(s, q[s]) for s in live if s not in route]
            cond = 0.0
            for i, a in enumerate(route):
                for b in route[i + 1:]:
                    pair = orthant([(a, q[a]), (b, q[b])], rfun)
                    if pair > 0:
                        cond = max(cond, orthant([(a, q[a]), (b, q[b])] + extra, rfun) / pair)
            val = base * min(1.0, cond)
        three = sum(1 for x in q.values() if x < 0.98) >= 3   # a near-certain leg (a star's 10+ points) is no third stat
        return val * (tri_fix if three else 1.0)
    return max(0.0, f("pts", "reb") + f("pts", "ast") + f("reb", "ast") - 2 * f("pts", "reb", "ast"))


def dd_shift(parts, step):
    return {s: min(1 - 1e-9, max(1e-9, sgp.ncdf(sgp.nppf(min(1 - 1e-9, max(1e-9, x))) + step))) for s, x in parts.items()}


def dd_fit(parts, target, rfun):
    """The 10+ chances moved by one step each (on the normal scale) so that they make `target` of a double-double."""
    lo, hi = -5.0, 5.0
    for _ in range(20):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if dd_joint(dd_shift(parts, mid), rfun) < target else (lo, mid)
    return dd_shift(parts, (lo + hi) / 2)


def dd_reconcile(p_dd, tens, rfun):
    """One chance of his double-double from the two readings of it: its own
    market (p_dd), and what his 10+ points, rebounds and assists lines make
    (tens, on the stats' own r's). They are one event (Max, 11-30, twice:
    Kessler's double-double at +161 beside his "10+ points · 10+ rebounds"
    at +151, "10+ and 10+ should not have different FV than DD"; then
    Diabate's at +190 beside +177), so every slip of his is priced off one
    number, the lower of the two:
      the market is the lower   his 10+ chances are moved down, one step
                                each on the normal scale, until they make the
                                market's double-double; a slip with a 10+
                                leg in it uses the moved chance
      the 10+ lines are lower   the double-double is priced at what they
                                make, under its own market
    (the double-double's chance, the 10+ chances to use, a note or None)."""
    built = dd_joint(tens, rfun)
    if built > p_dd + 5e-4:
        return p_dd, dd_fit(tens, p_dd, rfun), (f"his 10+ lines make a double-double {built:.1%} and its own market says {p_dd:.1%}: "
                                                 f"one event, so the 10+ lines are held to the market")
    if built < p_dd - 5e-4:
        return built, dict(tens), (f"the double-double's own market says {p_dd:.1%} and his 10+ lines make it {built:.1%}: "
                                   f"one event, priced at the lower")
    return p_dd, dict(tens), None


DD_EXACT = DD_PARTS + ("tpm",)   # legs beside a double-double that are priced as what the slip is, with no r of the double-double's


def dd_two(stat, line, p_dd, p_leg, r_dd, rfun=None, tens=None):
    """(P(double-double and this Over), a note on how).
    Points, rebounds, assists: as what the slip is (dd_exact); logic leaves
    nothing else. Threes: the same, the three parts' joint with the threes
    leg on the stats' own r's. Held-out games (11-30) had the fitted r at
    1.03 / 1.05 / 1.03 / 0.97 of the real rate at his 25th / median / 75th /
    90th percentile threes line and this at 1.00 / 0.99 / 0.98 / 0.97, with
    a smaller miss a player.
    A combined stat (PRA and the like): the fitted r, or the slip as what it
    is where that is lower. There the fitted r is the better of the two on
    average (1.00 to 1.03 against 0.88 to 0.98, the copula of a sum with its
    parts running short three ways), but the board shows the slips where a
    fair value is most off, and the lower one cannot say more than the same
    legs' pair slips on the board do. rfun must then answer for a combined
    stat with a part (book_util.nest_r)."""
    if stat in DD_EXACT and rfun and tens:
        return min(dd_exact([(stat, line, p_leg)], tens, rfun), p_dd, p_leg), EXACT
    j = sgp.joint(r_dd, p_dd, p_leg)
    if stat in COMBINED and rfun and tens:
        try:
            ex = min(dd_exact([(stat, line, p_leg)], tens, rfun), p_dd, p_leg)
        except (KeyError, TypeError, ValueError, ZeroDivisionError, OverflowError):
            return j, None
        if ex < j:
            return ex, (f"held to {ex:.1%}, the slip priced as what it is (this leg with 10+ of two of points, rebounds and "
                        f"assists): lower than the {j:.1%} the double-double's own r gives")
    return j, None


def dd_three(others, p_dd, r_dds, r_xy, rfun=None, tens=None, fix=None):
    """(P(double-double and both Overs), a note). others: [(stat, line,
    P(over))] x 2; r_dds: the double-double's r with each; r_xy: theirs."""
    (sx, lx, px), (sy, ly, py) = others
    if sx in DD_PARTS and sy in DD_PARTS and rfun and tens:
        # No cut for being three legs (Max, 11-30: "2+ assists · double-double" at +353 beside "10+ points ·
        # 2+ assists · double-double" at +372, the same bet for a man whose double-doubles are all points and
        # rebounds; the gap was a x0.96 the three-leg slip carried and the two-leg one did not). The slip is
        # the same statement about the three stats however many legs spell it, and priced with no cut it was
        # 0.97 to 0.98 of the real rate on held-out games, 0.94 to 0.96 with it.
        return min(dd_exact(others, tens, rfun), p_dd, sgp.joint(r_xy, px, py)), EXACT
    j, k = tri_shrunk([p_dd, px, py], [r_dds[0], r_dds[1], r_xy])
    j *= DD_TRI_FIX["tpm" in (sx, sy)] if fix is None else fix
    caps = [dd_two(sx, lx, p_dd, px, r_dds[0], rfun, tens)[0], dd_two(sy, ly, p_dd, py, r_dds[1], rfun, tens)[0],
            sgp.joint(r_xy, px, py)]
    j, note = min(j, *caps), None if k == 1 else f"the three r's can't all hold together: each taken x{k:.2f}"
    floor = min(dd_floor(others, rfun, tens), *caps) if rfun else 0.0
    if j < floor:
        j, note = floor, f"raised from {j:.1%}: the legs with 10+ of another part are a double-double"
    return j, note


def dd_tens(p, parts, how):
    """The 10+ chances a floor may lean on: a part read off a book as it is,
    one shifted from another line no higher than his own game-log rate."""
    return {s: x if how[s] in ("Novig", "book") else min(x, log_rate(p, s)) for s, x in parts.items()}


def log_rate(p, stat, at=10):
    """Share of his games (the two latest seasons) with `at` or more."""
    last = sorted(season_games(p, keep_short=True))[-2:]
    v = [g[stat] for s in last for g in season_games(p, keep_short=True)[s] if g.get(stat) is not None]
    return min(0.998, max(0.002, (sum(x >= at for x in v) + 0.5) / (len(v) + 1)))


def dd_parts(p, name, rows, max_spread):
    """({stat: P(10+)}, where each came from): Novig's 10+ line where it is
    tight, else his nearest tight line shifted to 10+, else his game logs."""
    parts, how = {}, {}
    for s in DD_PARTS:
        leg = {"stat": s, "side": 1, "line": 9.5, "from": None, "novig": True, "over": None, "under": None}
        try:
            if not rows.get(s):
                raise ValueError
            novig_legs(name, rows, [leg], max_spread)
            parts[s] = leg_prob(p, leg)[0]
            how[s] = "Novig" if leg["from"] is None else f"from {leg['from']:g}"
        except (SystemExit, ValueError, ZeroDivisionError, OverflowError):
            parts[s], how[s] = log_rate(p, s), "game logs"
    return parts, how


def novig_payout(rows, legs):
    """Novig's parlay quote for the slip as decimal odds text, before its
    parlay fee. Every leg must be a player stat posted on Novig at its own line."""
    ids = []
    for leg in legs:
        row = next((r for r in rows.get(leg["stat"], []) if r["line"] == leg["line"]), None)
        side = "over" if leg["side"] > 0 else "under"
        if row is None or side not in row["ids"]:
            raise SystemExit(f"--payout novig: {leg['stat']} {leg['line']:g} isn't posted on Novig; pass the payout by hand")
        ids.append(row["ids"][side])
    price, why = novig.parlay(ids)
    if price is None:
        raise SystemExit(f"--payout novig: {why}; pass the payout by hand")
    return f"{1 / price:.4f}"


def novig_legs(name, rows, legs, max_spread):
    """Fill each 'odds novig' leg from Novig: p_over (worst-case devig of the
    two sides' asks, from the leg's side), from, and a note."""
    for leg in legs:
        if not leg.get("novig"):
            continue
        if leg["stat"] == "dd":   # one line; a wide book is not shifted from, the leg is built (main)
            r = novig.pick(rows.get("dd", []), 0.5, max_spread)
            if r is None:
                leg["built"] = True
            else:
                leg["p_over"] = r["fo"] if leg["side"] > 0 else 1 - r["fu"]
                leg["note"] = (f"Novig fair Yes {r['fo']:.1%} / No {r['fu']:.1%} (mid {r['mid']:.1%}), "
                               f"{r['spread'] * 100:.1f}c wide")
            continue
        want = leg["from"] if leg["from"] is not None else leg["line"]
        r = novig.pick(rows.get(leg["stat"], []), want, max_spread)
        if r is None:
            raise SystemExit(f"{leg['stat']} {want:g}: no Novig line tighter than {max_spread * 100:g}c; "
                             f"see novig.py \"{name}\" {leg['stat']} and pass odds by hand")
        leg["p_over"] = r["fo"] if leg["side"] > 0 else 1 - r["fu"]
        leg["note"] = (f"Novig {r['line']:g} fair O {r['fo']:.1%} / U {r['fu']:.1%} (mid {r['mid']:.1%}), "
                       f"{r['spread'] * 100:.1f}c wide; ")
        if r["line"] != leg["line"]:
            leg["from"] = r["line"]
            book = rows.get(leg["stat"], [])
            asks = [x["ask"] for x in book if x["line"] <= leg["line"] and x["ask"] is not None]
            bids = [x["bid"] for x in book if x["line"] >= leg["line"] and x["bid"] is not None]
            leg["bounds"] = (max(bids) if bids else None, min(asks) if asks else None)
        else:
            leg["from"] = None
            leg["note"] = leg["note"][:-2]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("player")
    ap.add_argument("legs", nargs="+")
    ap.add_argument("--payout", help="slip price: decimal (3.80, 3.80x) or American (+280), or 'novig' for Novig's parlay quote")
    ap.add_argument("--before-fee", action="store_true",
                    help="--payout is Novig's raw quote (Pikkit's Novig price): take its parlay fee off")
    ap.add_argument("--unit", type=float, default=250.0, help="dollars per unit, 1u = 1%% of bankroll")
    ap.add_argument("--kelly", type=float, default=0.25, help="Kelly fraction (default quarter)")
    ap.add_argument("--novig-spread", type=float, default=novig.MAX_SPREAD,
                    help="widest Novig market (ask - bid, probability) to price a novig leg from")
    args = ap.parse_args()
    d, by = sgp.load()
    hits = [n for n in by if args.player.lower() in n.lower()]
    exact = [n for n in hits if n.lower() == args.player.lower()]
    if len(exact) == 1:
        hits = exact
    if len(hits) != 1:
        raise SystemExit(f"player {args.player!r}: {'no match' if not hits else 'ambiguous: ' + ', '.join(hits)}")
    p = by[hits[0]]
    legs = [parse_leg(t) for t in args.legs]
    if len(legs) < 2:
        raise SystemExit("need at least two legs")
    print(f"{hits[0]} ({p['team_abbr']}) · data {d['generated_at'][:10]}")
    ask_novig = (args.payout or "").lower() == "novig"
    dd = next((leg for leg in legs if leg["stat"] == "dd"), None)
    if sum(leg["stat"] == "dd" for leg in legs) > 1:
        raise SystemExit("one double-double leg a slip")
    # Said before any leg is priced: a combined stat shifted from another line
    # has no spread to shift it by (sgp.stat_sd divided by zero).
    stock_pra = len(legs) == 2 and {leg["stat"] for leg in legs} & set(STOCKS) and any(leg["stat"] == "pra" for leg in legs)
    if any(leg["stat"] in COMBINED for leg in legs) and not (dd and len(legs) == 2) and not stock_pra:
        raise SystemExit("a combined stat (pra, pr, pa, ra) is priced beside a double-double only, two legs "
                         "(or pra beside steals, blocks or steals + blocks)")
    stocks = [leg["stat"] for leg in legs if leg["stat"] in STOCKS]
    if stock_clash(stocks):
        raise SystemExit("steals + blocks beside steals or blocks is not priced: one is part of the other")
    if stocks and dd:
        raise SystemExit("steals and blocks are not priced beside a double-double (no r is fitted for the two)")
    name, rows = None, {}
    if ask_novig or dd or any(leg.get("novig") for leg in legs):
        need = ask_novig or any(leg.get("novig") for leg in legs)
        try:
            more = tuple(novig.EXTRA_TYPES) if any(leg["stat"] in COMBINED for leg in legs) else ()
            more += tuple(novig.STOCK_TYPES) if stocks else ()
            name, rows = novig.ladder(novig.fetch(stats=(*novig.TYPES, *more, "dd")), hits[0])
        except OSError:
            if need:
                raise
        if not name and need:
            raise SystemExit(f"{hits[0]}: not on Novig's open pregame NBA props")
        rows = rows if name else {}
        import scan   # (it imports this file)
        p = scan.tonight(p, rows, args.novig_spread)
        if ask_novig:
            args.payout, args.before_fee = novig_payout(rows, legs), True
        novig_legs(name, rows, legs, args.novig_spread)
    if dd:
        # The leg's fair value is Novig's own double-double market, or the
        # odds given. The same thing built from his 10+ lines is printed
        # beside it, and stands in when that market has no tight book.
        parts, part_how = dd_parts(p, name or hits[0], rows, args.novig_spread)
        built = dd_joint(parts, lambda x, y: shrunk_r(d, by, p, x, y)[0])
        text = ", ".join(f"{s} 10+ {parts[s]:.1%} ({part_how[s]})" for s in DD_PARTS)
        if dd.get("built"):
            dd["p_over"] = built
            dd["note"] = f"no tight Novig double-double book: built from {text}"
        else:
            dd["note"] = (dd.get("note") or "odds given") + f"; built {built:.1%} from {text}"
    ps = []
    for leg in legs:
        if leg["stat"] in COMBINED and leg["from"] is not None and leg["from"] != leg["line"]:
            # No game log of the sum to shift it by (sgp.stat_sd divided by zero).
            raise SystemExit(f"{leg['stat']} {leg['line']:g}: a combined stat can't be shifted from another line "
                             f"({leg['from']:g}); give its odds on its own line")
        q, note = leg_prob(p, leg)
        ps.append(q)
        side = "over" if leg["side"] > 0 else "under"
        what = f"dd {'yes' if leg['side'] > 0 else 'no'}" if leg is dd else f"{leg['stat']} {side} {leg['line']:g}"
        print(f"  {what}: {q:.1%}" + (f"  ({note})" if note else ""))
    # What a double-double is settles some slips before any r is asked (see
    # dd_forced): a leg that adds nothing is dropped and the rest priced.
    why = dd_forced([(leg["stat"], leg["line"]) for leg in legs if leg is not dd and leg["side"] > 0]) if dd else None
    if why and dd["side"] < 0:
        if "by themselves" in why:
            raise SystemExit(f"these legs can't all hit: {why}")
        why = None   # no double-double with 20+ PRA is a slip like any other
    if why:
        drop = dd if "by themselves" in why else next(leg for leg in legs if leg["stat"] in DD_IMPLIES and leg["side"] > 0
                                                      and math.floor(leg["line"]) + 1 <= DD_IMPLIES[leg["stat"]])
        print(f"  {why}: the slip is the other leg" + ("s" if len(legs) > 2 else ""))
        keep = [i for i, leg in enumerate(legs) if leg is not drop]
        legs, ps = [legs[i] for i in keep], [ps[i] for i in keep]
        dd = None if drop is dd else dd
    # A double-double Yes with one or two Overs: the fitted r, inside what logic allows (dd_two, dd_three).
    logic = bool(dd) and dd["side"] > 0 and len(legs) in (2, 3) and all(leg["side"] > 0 for leg in legs) \
        and all(leg["stat"] in ("pts", "reb", "ast", "tpm") + (COMBINED if len(legs) == 2 else ()) for leg in legs if leg is not dd)
    n = len(legs)
    R = [[1.0] * n for _ in range(n)]
    # No r of the double-double's is used (dd_exact): two legs with a part or threes, three with two parts.
    exact = logic and all(leg["stat"] in (DD_EXACT if len(legs) == 2 else DD_PARTS) for leg in legs if leg is not dd)
    for i in range(n):
        for j in range(i + 1, n):
            if exact and dd in (legs[i], legs[j]):
                continue
            other = next((k for k in (i, j) if legs[k] is not dd), i)   # the leg beside a double-double: its Over's chance
            r, how = shrunk_r(d, by, p, legs[i]["stat"], legs[j]["stat"],
                              ps[other] if legs[other]["side"] > 0 else 1 - ps[other])
            shift = line_shift(dict(legs[i], p=ps[i]), dict(legs[j], p=ps[j]))
            if n > 2 and {legs[i]["stat"], legs[j]["stat"]} == set(THREES_TILT):
                shift = 0.0   # measured on two legs, and no board's three legs take it
            if shift:
                r = max(-0.95, min(0.95, r + shift))
                how += f"; {shift:+.3f} for where the lines sit"
            R[i][j] = R[j][i] = legs[i]["side"] * legs[j]["side"] * r
            print(f"  r {legs[i]['stat']}-{legs[j]['stat']} {r:+.3f} ({how})")
    note = None
    if logic:
        i_dd = legs.index(dd)
        rest = [i for i in range(n) if i != i_dd]
        def rfun(x, y):
            if x in COMBINED or y in COMBINED:   # a sum with one of its parts: the Kalshi board's own r for them
                import scan_kalshi
                mean = {k: p.get(k + "_mean") for k in DD_PARTS}
                return scan_kalshi.nest_r(x, y, mean, scan_kalshi.nest_own(scan_kalshi.nest_devs(p.get("recent_games") or [])))
            return shrunk_r(d, by, p, x, y)[0]
        # One chance of the double-double for the whole slip: the lower of its market and what his 10+ lines make.
        ps[i_dd], tens, held = dd_reconcile(ps[i_dd], dd_tens(p, parts, part_how), rfun)
        if held:
            print(f"  {held}")
        for i in rest:   # a 10+ leg of his is the same line: the slip uses the held chance
            if legs[i]["stat"] in DD_PARTS and legs[i]["line"] == 9.5:
                ps[i] = min(ps[i], tens[legs[i]["stat"]])
        if n == 2:
            j, note = dd_two(legs[rest[0]]["stat"], legs[rest[0]]["line"], ps[i_dd], ps[rest[0]], R[i_dd][rest[0]], rfun, tens)
        else:
            j, note = dd_three([(legs[i]["stat"], legs[i]["line"], ps[i]) for i in rest], ps[i_dd],
                               [R[i_dd][i] for i in rest], R[rest[0]][rest[1]], rfun, tens)
        if note:
            print(f"  {note}")
    if logic and n == 3:
        pass
    elif n == 2:
        j = j if logic else sgp.joint(R[0][1], ps[0], ps[1])
        print(f"  plug-in r at these lines {(j - ps[0] * ps[1]) / math.sqrt(ps[0] * (1 - ps[0]) * ps[1] * (1 - ps[1])):+.3f}")
        print(f"  devig r (devig tool's Correlation box) {sgp.devig_r(j, ps[0], ps[1]):+.3f}")
    elif n == 1:
        j = ps[0]
    elif n == 3:
        # The three r's are fitted apart, so they needn't be a possible set
        # (a double-double at 0.92 with rebounds and 0.67 with points, whose
        # own r is 0.31): shrunk together until they are, and never above
        # the tightest pair's own joint.
        j, k = tri_shrunk(ps, [R[0][1], R[0][2], R[1][2]])
        if k < 1:
            print(f"  the three r's can't all hold together: each taken x{k:.2f}")
        j = min(j, *(sgp.joint(R[a][b], ps[a], ps[b]) for a, b in ((0, 1), (0, 2), (1, 2))))
    else:
        j = mc_joint(ps, R)
    print(f"  joint {j:.1%} (independent {math.prod(ps):.1%})")
    # Any number of legs: the devig tool's Correlation box takes "<joint>=<legs>"
    # and derives its own r from it, so it reproduces this joint exactly.
    legs_am = ",".join(f"{sgp.american(q):+d}" for q in ps)
    print(f"  devig tool: Leg Odds {legs_am} · Correlation {sgp.american(j):+d}={legs_am}")
    fv = sgp.american(j)
    print(f"\nFV = {fv:+d}")
    if args.payout:
        # EV and stake use the FV as shown, so the block checks by hand.
        p, dec = sgp.prob(fv), decimal_odds(args.payout)
        if args.before_fee:
            raw, dec = dec, novig.slip_multiplier(round(1 / dec, 3))  # Novig quotes to 0.001
            print(f"Novig pays {dec:.2f}x ({sgp.american(1 / dec):+d}): its {raw:.2f}x quote after the parlay fee")
        b = dec - 1
        units = max(0.0, (p * b - (1 - p)) / b) * args.kelly * 100
        print(f"EV% = {(p * dec - 1) * 100:.1f}%")
        print(f"Kelly Wager = ${units * args.unit:,.2f}")
        print(f"QK={units:.2f}u")


if __name__ == "__main__":
    main()
