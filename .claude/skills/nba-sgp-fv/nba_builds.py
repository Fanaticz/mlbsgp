"""The NBA builds: one list, every book (Max, 12-4: "They should be builds. We don't really need to treat them that
different", then "I want you to redo/rethink then rewrite how we look and think about builds for NBA").

A build is a kind of SGP. Every book (Novig, Kalshi, Polymarket, ProphetX) builds the same list on its own markets,
at the same fair value, in one NBA scan; a build a book can't offer is left out, with the reason in CANT. The plan
is docs/nba_builds_plan.md.

  python3 nba_builds.py            # the list
  python3 nba_builds.py --check    # each rule on made-up rows (prints PASS)

Every slip a scan builds carries its build's id in "build" (tag), whichever builder made it, so the pages filter by
build alike on every book and Compare can say which build a slip is.
"""
import sys

# id, the name the pages show, what it joins, who it's for. In the order the pages list them.
BUILDS = (
    ("pts3", "Points + 3s", "his points and threes, Over + Over", "every rotation player"),
    ("pairs", "Player pairs", "two of his points, rebounds, assists and threes", "every rotation player, r 0.15 or better"),
    ("combined", "Combined stats", "a stat with a combined stat it is part of (points with PRA)", "every rotation player"),
    ("dd", "Double-doubles", "his double-double with another of his legs", "a double-double at 25% or better"),
    ("three", "Three of his own", "any three of his points, rebounds, assists and threes", "main points line 19.5 or higher"),
    ("mates", "Top teammates", "each team's two top scorers, Over + Over", "two a team"),
    ("feed", "Passer + scorer", "a passer's assists with the points of the teammate he feeds, Over + Over", "1.5+ assists a game to him"),
    ("swap", "Usage swap", "his assists Under and points Over with a teammate's assists Over and points Under",
     "Murray and Jokic only, both ways (Max, 12-15)"),
    ("split", "Teammates split", "one teammate's Over with the other's Under on the same stat (rebounds, assists, threes, points), both ways",
     "each team's top two in the stat by tonight's lines"),
    ("astpts", "Assists vs points", "his assists Under with his points Over, and his assists Over with his points Under",
     "every player, PTS-AST r 0.10 or lower as the correlations page shows it"),
    ("stk", "Steals + blocks", "steals, blocks or both with another of his stats", "players with a steals or blocks line"),
    ("game", "Game lines", "team totals, the game total, the spread and the moneyline with each other", "every game"),
    ("star_spread", "Best player + spread", "a player's points or PRA with his team's spread", "each team's top scorer by tonight's points line"),
    ("star_total", "Best players + total", "a player's points or PRA with the game total or his team's total", "each team's top two scorers"),
)
IDS = tuple(b[0] for b in BUILDS)
NAME = {b[0]: b[1] for b in BUILDS}

# What a book can't build, and why (the page says so).
CANT = {
    "novig": {"combined": "Novig won't combine a stat with a combined stat it is part of",
              # 11-16, probed on Novig's keyless quote: it prices one player's points Over + assists Under, at -6% to
              # -30% on six stars (CHANGES.md, "Probed the same day and not added")
              "astpts": "Novig prices his points against his assists at -6% to -30% (11-16, six stars)",
              # 12-10, the Builds page's 7 days (Max: "Remove some others that you think"): 66 slips, 1 at +3%
              "feed": "off on Novig since 12-10: 1 of 66 slips at +3% in 7 days"},
    # (12-4: its NBA scan built Points + 3s, pairs, combined stats, teammates and game lines; 12-8, Max: "add those to px. see
    # what you can do": the rest on the shared builders, scan_prophetx.px_build_candidates. Its public data lists every market
    # they need and its parlay took each shape on a keyless quote.)
    # 12-15, the 30 days to 12-15 (Max: "Can we study plays that are never EV?", then "You have my permission"): Passer +
    # scorer, 135 slips and none at +3% (best -2.1%); its Unders 41, none
    "prophetx": {"feed": "off on ProphetX since 12-15: none of 135 slips at +3% in 30 days"},
    # 12-10, the Builds page's 7 days (Max: "Remove some others that you think"): 84 slips, none at +3%
    "kalshi": {"astpts": "off on Kalshi since 12-10: none of 84 slips at +3% in 7 days"},
    "polymarket": {"feed": "not built on Polymarket yet",   # (Max, 12-7: Novig and Kalshi)
                   "astpts": "kept off Polymarket for the number of scans", "swap": "needs Unders, not on Polymarket yet",
                   "split": "needs Unders, not on Polymarket yet"},
}

# Builds no book builds any more, and why (the Builds page's 7 days, 12-10: Max, "Any other builds we should remove?",
# then "Best players + total, PX combined"). Best players + total: 5,218 slips across the four books, 35 at +3% and 3 at
# +8%, about -10.5% EV on average. (ProphetX's combined stats are off by scan_prophetx's --nest, its own switch.)
DROPPED = {"star_total": "removed 12-10: 5,218 slips in 7 days, 35 at +3% (Max)"}

# Unders (Max, 12-7: "lets add NBA player props unders, turn on for novig and kalshi and px. not for poly (yet). should
# be same builds just other way around"). Each Over + Over slip of these builds is asked again as Under + Under, on
# the same legs' other sides, at the same r: the Gaussian copula's chance of both Unders at r is the joint of the
# Unders' own chances at that r (scripts/nba_combo_r.py, 12-7: one player's Under + Under pairs carry the Overs' r).
# Left as Overs: double-doubles (a model of their own), combined stats (Kalshi's 0.005 off), steals + blocks, the game
# lines and the best players with a line (those builds already take the Under where it goes with the line).
UNDER_BUILDS = ("pts3", "pairs", "three", "mates", "feed")
ONE_PLAYER = ("pts3", "pairs", "three")
# What a book can't build as Unders, and why.
CANT_UNDER = {
    # 12-7, Novig's keyless quote: one player's Under + Under is "400 Invalid parlay combination" on every pair tried
    # (points + threes, points + rebounds, rebounds + assists, points + assists); two players' points Unders priced.
    # 12-10, the Builds page's 7 days (Max: "Remove some others that you think"): Top teammates' Unders on Novig, none of
    # 64 at +3%; Three of his own's Unders on Kalshi, 4 of 67 at +3%, -13% on average
    "novig": dict({b: "Novig refuses one player's Under + Under" for b in ONE_PLAYER},
                  mates="off on Novig since 12-10: none of 64 slips at +3% in 7 days"),
    "kalshi": {"three": "off since 12-10: 4 of 67 slips at +3% in 7 days, -13% EV on average"},
    "prophetx": {"three": "off since 12-10, as on Kalshi"},
    "polymarket": {b: "Unders not on Polymarket yet" for b in UNDER_BUILDS},
}


def under_ok(c, book):
    """May this Over + Over slip be asked again as Under + Under on this book? Its build takes Unders there, every leg
    is an Over, and no leg's chance is a model's (a leg moved from another line, a 10+ leg held to a double-double)."""
    b = tag(c)
    return (b in UNDER_BUILDS and b not in CANT_UNDER.get(book, {}) and not c.get("under") and not c.get("model")
            and not c.get("dd_held") and not c.get("forced")
            and all(L.get("side", "over") == "over" and L.get("yes", True) and L.get("from") is None for L in c.get("legs") or []))


def track(c):
    """The build a slip's EV is kept under for the queue (rank): its build, with ":u" for an Under + Under slip, so the
    Unders earn their own place and an Over build's record doesn't decide when its Unders are asked."""
    return tag(c) + (":u" if c.get("under") else "")


# A team's best players, by tonight's points line (Max, 12-4: "By tonight's points line"): the top scorer for the
# spread, the top two for the total, until 12-8. None since (Max, 12-8: "as many slips as possible on every board"):
# every player with a points line, at 20+ minutes a game (scan.NBA_MIN_MINUTES) and within near_even of 50%, as the
# r's were measured: the r is the line data's for his role (scan.nba_prop_r), not one fitted on a team's best alone.
# Back to the top one and two on 12-10 (Max: "We probably need to cut some. That's to many").
STAR_SPREAD_N, STAR_TOTAL_N = 1, 2
# The r below which a star + line slip is not asked: under it the slip is two unrelated legs, which the other books'
# own markets price as well as a parlay does.
STAR_R = 0.10
# The stats a best player's slip takes: points and points + rebounds + assists.
STAR_STATS = ("pts", "pra")

# A game line's leg, as any builder names its stat.
SPREAD_STATS = {"cover", "h1cover", "ml", "h1ml", "win", "h1win"}
TOTAL_STATS = {"tt", "tot", "h1tot", "over", "h1over"}
GAME_STATS = SPREAD_STATS | TOTAL_STATS
STOCK_STATS = {"stl", "blk", "stk"}


def tag(c):
    """The build a slip belongs to, from its legs and its builder's marks; also set on it as c["build"]."""
    if c.get("build") in NAME:
        return c["build"]
    legs = c.get("legs") or []
    stats = [L.get("stat") for L in legs]
    kind = c.get("kind")
    if kind == "game" or (stats and all(s in GAME_STATS for s in stats)):
        b = "game"
    elif any(s in GAME_STATS for s in stats):
        b = "star_spread" if any(s in SPREAD_STATS for s in stats) else "star_total"
    elif kind == "feed":
        b = "feed"
    elif kind == "split":
        b = "split"
    elif sorted(stats) == ["ast", "pts"] and len({L.get("side", "over") == "over" and L.get("yes", True) for L in legs}) == 2:
        b = "astpts"   # one Over and one Under (a No): assists vs points
    elif kind in ("mates", "mate") or " + " in str(c.get("player") or ""):
        b = "mates"
    elif any(s in STOCK_STATS for s in stats) or kind == "stocks":
        b = "stk"
    elif kind == "dd" or "dd" in stats or c.get("ddm") or c.get("tier") == 8:
        b = "dd"
    elif kind == "nest":
        b = "combined"
    elif len(legs) == 3:
        b = "three"
    elif sorted(stats) == ["pts", "tpm"]:
        b = "pts3"
    else:
        b = "pairs"
    c["build"] = b
    return b


# Passer + scorer (Max, 12-7: "Yes. Build"): A's assists Over with teammate B's points Over, where A has fed B 1.5+
# assists a game in their games together this season and last (10+ of them). The r is the pairing's, by how much A
# feeds B, measured on what was knowable before each game (scripts/nba_mate_research.py, 11-24: +0.12 +/- 0.035 at 2+
# a game, +0.08 +/- 0.015 at 1 to 2). A pair's own r is not used: it does not carry from one half of its games to the
# other. Novig priced these at about the same r on 11-24 (implied +0.10 to +0.115; -11% to -12% after its fee), so
# the build is for a book whose makers price them as unrelated legs; nba_builds.rank sinks it on a book where it loses.
FEED_TIERS = ((2.0, 0.12), (1.5, 0.08))   # (assists a game to him, at least; r)
FEED_GAMES = 10
_FEED = {}


def feed_pairs(path=None):
    """{(passer id, scorer id): (r, assists a game)} from the teammate logs (public/data/nba_teammate_logs.json;
    ESPN ids, the players' athlete_id). Read once a process; {} where the file can't be read."""
    import json
    import os
    if path is None:
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "public", "data", "nba_teammate_logs.json")
    if path in _FEED:
        return _FEED[path]
    out = {}
    try:
        with open(path) as f:
            d = json.load(f)
        games = {pid: {row[0] for row in rows} for pid, rows in (d.get("logs") or {}).items()}
        for k, v in (d.get("assists") or {}).items():
            a, _, b = k.partition(">")
            n = len(games.get(a, set()) & games.get(b, set()))
            if n < FEED_GAMES:
                continue
            rate = (v[0] + v[1]) / n
            r = next((r for lo, r in FEED_TIERS if rate >= lo - 1e-9), None)
            if r is not None:
                out[(a, b)] = (r, round(rate, 2))
    except (OSError, ValueError, TypeError, IndexError, AttributeError) as e:
        print(f"passer + scorer: the teammate logs were not read ({e!r})", file=sys.stderr)
    _FEED[path] = out
    return out


# Usage swap (Max, 12-15, of a Novig four-pick he made by hand, Murray U5.5 AST, Jokic 10+ AST, Murray 25+ PTS, Jokic
# U24.5 PTS at 17.36x: "Can you build this slip [just] for these 2. Add to bot"). When the scorer A scores he passes
# less, and his teammate B passes more and shoots less. Four legs, each at the player's main line: A's assists Under,
# A's points Over, B's assists Over, B's points Under. Only the pairs in SWAP_PAIRS (ESPN ids, A first).
# The six pair r's are the pair's own, off their games together this season and last with both on 20+ minutes
# (public/data/nba_teammate_logs.json), each leg's sign as bet, shrunk toward SWAP_PRIOR with SWAP_K games of weight.
# SWAP_PRIOR: the same six r's averaged over 227 teammate pairs (30+ games together, one of them averaging 4+ assists),
# 12-15. On 12-15, 82 games: Murray AST U / PTS O +0.19, Murray AST U / Jokic PTS U +0.23, Murray PTS O / Jokic AST O
# +0.19, the other three near 0; all four hit in 11 of 82 against 4.9% as unrelated legs. Passer + scorer found a
# pair's own r did not carry from one half of its games to the other (FEED_TIERS), hence the shrink: at 82 games the
# r is halfway to the league's. On 12-15 both halves (last season, this one) had the three big r's positive.
# Both ways (Max, 12-15: "Also do the other way. Murray over assist, etc."): Jokic as A is the mirror, Murray's
# assists Over and points Under with Jokic's assists Under and points Over. Flipping every leg keeps the six r's.
SWAP_PAIRS = (("3936299", "3112335"), ("3112335", "3936299"))   # Jamal Murray as A, then Nikola Jokic as A
# leg order everywhere: A ast Under, A pts Over, B ast Over, B pts Under
SWAP_LEGS = (("a", "ast", -1), ("a", "pts", 1), ("b", "ast", 1), ("b", "pts", -1))
SWAP_PRIOR = {(0, 1): -0.064, (0, 2): 0.022, (0, 3): 0.084, (1, 2): 0.086, (1, 3): 0.027, (2, 3): -0.079}
SWAP_K = 80
SWAP_GAMES = 20
_SWAP = {}


def swap_r(a_rows, b_rows, prior=None, k=None):
    """The six r's of a usage swap, {(i, j): r} in SWAP_LEGS' order, from two players' game logs (rows: [game, season,
    min, pts, reb, ast, tpm, fgm]), shrunk toward prior with k games of weight; None under SWAP_GAMES games together."""
    import math
    prior = SWAP_PRIOR if prior is None else prior
    k = SWAP_K if k is None else k
    a = {r[0]: r for r in a_rows if r[2] >= 20}
    b = {r[0]: r for r in b_rows if r[2] >= 20}
    games = sorted(set(a) & set(b))
    n = len(games)
    if n < SWAP_GAMES:
        return None
    col = {"pts": 3, "ast": 5}
    xs = [[(a if who == "a" else b)[g][col[st]] * sd for g in games] for who, st, sd in SWAP_LEGS]
    out = {}
    for i in range(4):
        for j in range(i + 1, 4):
            x, y = xs[i], xs[j]
            mx, my = sum(x) / n, sum(y) / n
            sxy = sum((u - mx) * (v - my) for u, v in zip(x, y))
            sxx, syy = sum((u - mx) ** 2 for u in x), sum((v - my) ** 2 for v in y)
            r = sxy / math.sqrt(sxx * syy) if sxx > 0 and syy > 0 else 0.0
            out[(i, j)] = round((n * r + k * prior[(i, j)]) / (n + k), 3)
    return out


def swap_pairs(path=None):
    """{(A id, B id): (six r's, games together)} for SWAP_PAIRS, off the teammate logs; read once a process, {} where
    the file can't be read."""
    import json
    import os
    if path is None:
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "public", "data", "nba_teammate_logs.json")
    if path in _SWAP:
        return _SWAP[path]
    out = {}
    try:
        with open(path) as f:
            logs = json.load(f).get("logs") or {}
        for a, b in SWAP_PAIRS:
            if a in logs and b in logs:
                rs = swap_r(logs[a], logs[b])
                if rs:
                    n = len({r[0] for r in logs[a] if r[2] >= 20} & {r[0] for r in logs[b] if r[2] >= 20})
                    out[(a, b)] = (rs, n)
    except (OSError, ValueError, TypeError, IndexError, AttributeError, KeyError) as e:
        print(f"usage swap: the teammate logs were not read ({e!r})", file=sys.stderr)
    _SWAP[path] = out
    return out


# Teammates split (Max, 12-15: "lets build teammate correlation - example - teammates rebounds over/under, teammates
# assist over/under, etc. focus on this year"): one teammate's Over with the other's Under on the same stat, both
# ways, each at his main line. Rebounds, assists, threes and points (SPLIT_STATS), for a team's top two in the stat
# by tonight's main lines, the second's line SPLIT_MIN or more.
# The r is the pair's own this season: their games together for this team, both on 20+ minutes
# (public/data/nba_teammate_logs.json, the last season in it), shrunk toward SPLIT_PRIOR with SPLIT_K games of weight.
# Measured 12-15 on this season alone (370 games, about 20 a pair):
#   two teammates' same stat, across pairs: rebounds +0.00, assists -0.06, threes -0.03, points -0.06 (97 to 254
#   pairs, each averaging 4+ rebounds, 3+ assists, 1.2+ threes, 10+ points); a team's top two at their median lines:
#   +0.04, 0.00, -0.04, +0.02, each +/- 0.05; its top three: +0.02, -0.01, -0.06, -0.04, each +/- 0.03. SPLIT_PRIOR
#   is the middle of those.
#   A pair's own r is mostly chance at 20 games: pairs' r's spread 0.22 to 0.24, and 20 games give 0.22 by
#   themselves. What is left over is a true spread of about 0.07 to 0.10 between pairs, a half of a pair's games
#   says nothing of the other half (-0.05 to +0.10), and last season's r says little of this one's (rebounds -0.25,
#   assists +0.12, on 45 to 62 pairs). So SPLIT_K is 150: at 20 games a pair's own r has an eighth of the say.
# The slip is one leg each way, so the copula takes -r, and a higher r is a lower chance for both ways. It is priced
# at the shrunk r plus SPLIT_SE (0.03, the prior's own standard error): the ranking shows the slips whose r ran low.
# In short the box scores say these are close to unrelated legs. The slip is +EV where a book prices two teammates'
# rebounds or assists as if one's night helps the other's (Novig's quotes implied +0.04 to +0.055 on rebounds +
# rebounds Over + Over on 11-24, scripts/nba_mate_research.py); nba_builds.rank sinks it on a book where it loses.
SPLIT_STATS = ("reb", "ast", "tpm", "pts")
SPLIT_MIN = {"reb": 4.5, "ast": 3.5, "tpm": 1.5, "pts": 14.5}   # the second man's main line, at least (points: scan.NBA_MATE_MIN)
SPLIT_PRIOR = {"reb": 0.02, "ast": -0.02, "tpm": -0.04, "pts": -0.03}
SPLIT_K = 150
SPLIT_SE = 0.03
SPLIT_GAMES = 8   # under this many games together this season, the prior alone
_SPLIT = {}
_SPLIT_COL = {"pts": 3, "reb": 4, "ast": 5, "tpm": 6}


def split_r(a_rows, b_rows, stat, season=None, prior=None, k=None):
    """(r, games together, the pair's own r or None): two teammates' r on one stat from their game logs (rows: [game,
    season, min, pts, reb, ast, tpm, fgm]) over the games of season (None: every one) both played 20+ minutes, shrunk
    toward prior (SPLIT_PRIOR's) with k games of weight. Under SPLIT_GAMES games, or a stat that never moved, the
    prior alone."""
    import math
    prior = SPLIT_PRIOR[stat] if prior is None else prior
    k = SPLIT_K if k is None else k
    c = _SPLIT_COL[stat]
    a = {r[0]: r[c] for r in a_rows or () if r[2] >= 20 and (season is None or r[1] == season)}
    b = {r[0]: r[c] for r in b_rows or () if r[2] >= 20 and (season is None or r[1] == season)}
    games = sorted(set(a) & set(b))
    n = len(games)
    if n < SPLIT_GAMES:
        return round(prior, 3), n, None
    x, y = [a[g] for g in games], [b[g] for g in games]
    mx, my = sum(x) / n, sum(y) / n
    sxx, syy = sum((u - mx) ** 2 for u in x), sum((v - my) ** 2 for v in y)
    if sxx <= 0 or syy <= 0:
        return round(prior, 3), n, None
    own = sum((u - mx) * (v - my) for u, v in zip(x, y)) / math.sqrt(sxx * syy)
    return round((n * own + k * prior) / (n + k), 3), n, round(own, 3)


def split_logs(path=None):
    """(the teammate logs' {player id: rows}, this season as the file names it), read once a process; ({}, None) where
    the file can't be read: every pair is then priced at the prior."""
    import json
    import os
    if path is None:
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "public", "data", "nba_teammate_logs.json")
    if path not in _SPLIT:
        try:
            with open(path) as f:
                d = json.load(f)
            _SPLIT[path] = (d.get("logs") or {}, max(d.get("seasons") or [0]) or None)
        except (OSError, ValueError, TypeError, AttributeError) as e:
            print(f"teammates split: the teammate logs were not read ({e!r})", file=sys.stderr)
            _SPLIT[path] = ({}, None)
    return _SPLIT[path]


def split_pair(a_id, b_id, stat, path=None):
    """(the r the slip is priced at, games together this season, the pair's own r or None) for teammates a and b
    (ESPN ids) on stat: split_r off the teammate logs. The slip's copula r is -(this + SPLIT_SE), one leg each way."""
    logs, season = split_logs(path)
    return split_r(logs.get(str(a_id)), logs.get(str(b_id)), stat, season)


def split_two(ps, stat):
    """A team's two for a Teammates split on stat: its two highest main lines, the second SPLIT_MIN or more; or None.
    ps: [(player, his main line on the stat, ...)], highest first after this. As nba_top_two: a top-two man with no
    priced leg is the builder's to drop, not replaced by the third."""
    ps = sorted(ps, key=lambda x: -x[1])
    return (ps[0], ps[1]) if len(ps) >= 2 and ps[1][1] >= SPLIT_MIN[stat] - 1e-9 else None


# Assists vs points (Max, 12-8: "add that back"; the nba-ast-pts-sgp skill did it by hand; then "do all players for
# within .1"): one player's assists Under with his points Over, and his assists Over with his points Under, each leg
# beside his main line. Every player with a points and an assists leg, under the rules every NBA build has (the
# points floor, legs 30%+), whose PTS-AST r as the correlations page shows it is ASTPTS_MAX_R or lower. That number
# (public/nba.html, the PTS·AST column: lineR) is the binary r the copula gives at his two lines off his shrunk
# margin r, with no move for the points line: (2/pi) asin(m) at even money. The gate reads it at his main legs (the
# page reads Pinnacle's lines, even money without them), so it is the number Max sees. The price is the shrunk
# margin r plus one standard error of it (12-9, rules.py astpts_se: the build takes the r's that ran low), turned
# (one leg each way) and moved for where the points line sits (price.line_r), as every pair is priced. At even money 0.10 on the page is a margin r of about 0.156. On 12-8 no player's shrunk r was below 0;
# 138 players of 20+ minutes were at 0.10 or under at even money (21 on that night's slate), against a median
# margin r of +0.17. A book that prices the pair at a usual player's r charges for a correlation he doesn't have; the
# ranking (rank) sinks the build on a book that prices it as we do.
ASTPTS_MAX_R = 0.10


def astpts_shown(m, p_pts=0.5, p_ast=0.5):
    """The PTS-AST r the correlations page shows for margin r m at legs whose Overs are p_pts and p_ast (its lineR:
    the devig r of the copula's joint; (2/pi) asin(m) at even money)."""
    import math
    if not (0 < p_pts < 1 and 0 < p_ast < 1) or (p_pts == 0.5 and p_ast == 0.5):
        return 2 / math.pi * math.asin(max(-1.0, min(1.0, m)))
    import sgp
    return sgp.devig_r(sgp.joint(m, p_pts, p_ast), p_pts, p_ast)


def astpts_r(m, p_pts=0.5, p_ast=0.5):
    """m (his shrunk PTS-AST margin r) where his assists vs points slips are built, else None: the page's number at
    his main legs (p_pts, p_ast: their Overs' chances) is ASTPTS_MAX_R or lower."""
    if m is None:
        return None
    return m if astpts_shown(m, p_pts, p_ast) <= ASTPTS_MAX_R + 1e-9 else None


def astpts_pairs(pts_legs, ast_legs, under):
    """Both directions on every pairing of his points legs with his assists legs: [(points leg, assists leg)], points
    Over with assists Under, then points Under with assists Over. under(L): the book's Under of a leg, None where it
    has none."""
    out = []
    for lp in pts_legs:
        for la in ast_legs:
            ua, up = under(la), under(lp)
            if ua:
                out.append((lp, ua))
            if up:
                out.append((up, la))
    return out


def best_players(lines, n):
    """{team: [player id, ...]}: each team's n highest points lines tonight (n None: every one). lines: [(team, player
    id, points line)]; a player with no points line is left out."""
    by = {}
    for team, pid, ln in lines:
        if team and ln is not None:
            by.setdefault(team, []).append((ln, pid))
    return {t: [pid for _, pid in sorted(v, key=lambda x: -x[0])[:n or None]] for t, v in by.items()}


# One queue a book, best expected value first (Max, 12-4: "One queue, best EV first"; Polymarket: "Well prob have to
# skip some for poly. I only have 3k right now"). Each scan writes what each slip it priced paid against its fair
# value (EV); the next scan ranks every slip of every build by that, so a slip that was +EV is asked again first, and
# a build that keeps coming up short sinks on that book by itself. A slip never asked takes its build's average on
# the book (0 when the build has no record yet, so new slips come ahead of known losers). The scan asks the best
# `cap`, of which at most `new_max` never asked before: on Kalshi and Polymarket a new slip makes a new combo, and
# combos are what each account is allowed a week (Kalshi 5,000 a key, Polymarket 3,000).
# Since 12-8 every board on every book keeps its record here (book_util.rank_slips orders every pass: Max, "as many
# slips as possible on every board"): the NBA's slips under their build, the others under their sport and kind
# (book_util.slip_kind: "nfl:stackline"). One file a book (a Kalshi group member's key its own), as before.
EV_KEEP_S = 3 * 86400


def ev_path(book):
    import os
    import tempfile
    d = os.environ.get("NBA_DATA_DIR") or "/data/nba"
    if not os.path.isdir(d):
        d = tempfile.gettempdir()
    acct = os.environ.get("KALSHI_ACCOUNT", "").strip()   # a Kalshi group member's key keeps its own (its combos are its own)
    return os.path.join(d, f"nba_ev_{book}{'.' + acct if acct else ''}.json")


def load_ev(book):
    """{slip key: [when (unix s), EV, build]} from the last EV_KEEP_S, or {}."""
    import json
    import time
    try:
        with open(ev_path(book)) as f:
            d = json.load(f)
    except (OSError, ValueError):
        return {}
    cut = time.time() - EV_KEEP_S
    return {k: v for k, v in d.items() if isinstance(v, list) and len(v) == 3 and v[0] > cut} if isinstance(d, dict) else {}


def save_ev(book, rows, sport="nba"):
    """This scan's priced slips (each with key, ev and its build or kind) over the ones before; written whole and
    renamed. sport: a slip with no NBA build is kept under book_util.slip_kind(c, sport)."""
    import json
    import os
    import time
    import book_util
    got = {c["key"]: [time.time(), round(float(c["ev"]), 4), track(c) if (c.get("build") or sport == "nba") else book_util.slip_kind(c, sport)]
           for c in rows if c.get("key") and isinstance(c.get("ev"), (int, float))}
    if not got:
        return
    d = load_ev(book)
    d.update(got)
    path = ev_path(book)
    try:
        tmp = f"{path}.{os.getpid()}.tmp"
        with open(tmp, "w") as f:
            json.dump(d, f, separators=(",", ":"))
        os.replace(tmp, path)
    except OSError:
        pass


def rank(book, cands, cap=0, new_max=None, seen=None, is_new=None):
    """The slips to ask, in the one order every book asks in (book_util.rank_slips: last EV, else the build's average,
    then lift; never-asked slips take turns across builds): at most cap (0: all), of which at most new_max (None: no
    limit) new to this book (is_new(c), by default never asked on it). Every slip is tagged with its build. seen:
    load_ev's answer (read here when None). Returns (the slips kept, {build: [kept, built]})."""
    import book_util
    seen = load_ev(book) if seen is None else seen
    for c in cands:
        tag(c)
    order = book_util.rank_slips(cands, seen, track)
    out, _ = book_util.take(order, new_max, is_new or (lambda c: c.get("key") not in seen), cap)
    counts = {}
    for c in cands:
        counts.setdefault(c["build"], [0, 0])[1] += 1
    for c in out:
        counts[c["build"]][0] += 1
    return out, counts


def _check():
    import os
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "nba-ast-pts-sgp"))
    import sgp
    bad = 0

    def ok(cond, what):
        nonlocal bad
        print(("ok   " if cond else "FAIL ") + what)
        bad += 0 if cond else 1
    L = lambda s: {"stat": s}   # noqa: E731
    ok(tag({"legs": [L("pts"), L("tpm")]}) == "pts3", "points + threes: Points + 3s")
    ok(tag({"legs": [L("tpm"), L("pts")]}) == "pts3", "in either order")
    ok(tag({"legs": [L("pts"), L("reb")]}) == "pairs", "points + rebounds: Player pairs")
    ok(tag({"legs": [L("pts"), L("pra")], "kind": "nest"}) == "combined", "a combined-stat slip (Kalshi's nest)")
    ok(tag({"legs": [L("dd"), L("ast")], "kind": "dd"}) == "dd", "a double-double slip")
    ok(tag({"legs": [L("pts"), L("reb"), L("ast")], "tier": 8}) == "dd", "Novig's own double-double legs (tier 8)")
    ok(tag({"legs": [L("pts"), L("reb"), L("ast")]}) == "three", "three of his own")
    ok(tag({"legs": [L("pts"), L("pts")], "player": "A + B", "kind": "mates"}) == "mates", "teammates")
    ok(tag({"legs": [L("stl"), L("pts")]}) == "stk", "steals with points")
    ok(tag({"legs": [L("tt"), L("over")], "kind": "game"}) == "game", "a game's own lines")
    ok(tag({"legs": [L("cover"), L("tt")]}) == "game", "game legs alone, no kind: game lines")
    ok(tag({"legs": [L("pts"), L("cover")]}) == "star_spread", "points with the spread")
    ok(tag({"legs": [L("pra"), L("over")]}) == "star_total", "PRA with the game total")
    ok(tag({"legs": [L("pts"), L("tt")]}) == "star_total", "points with his team's total")
    ok(tag({"legs": [L("pts"), L("tpm")], "build": "pairs"}) == "pairs", "a build the builder set is kept")
    b = best_players([("DAL", 1, 24.5), ("DAL", 2, 18.5), ("DAL", 3, 26.5), ("SAS", 4, 22.5), ("SAS", 5, None)], 2)
    ok(b == {"DAL": [3, 1], "SAS": [4]}, "best players: the highest points lines, a player with none left out")
    ok(len(IDS) == 14 and len(set(IDS)) == 14, "fourteen builds, each once")
    ok(tag({"legs": [L("ast"), L("pts")], "player": "A + B", "kind": "feed"}) == "feed", "a passer's assists with his teammate's points: Passer + scorer")
    import json
    import os
    import tempfile
    # 20 games together: 50 assists A to B is 2.5 a game (0.12), 32 C to B is 1.6 (0.08), 20 B to A is 1.0 (none);
    # D shares 5 games with A (too few)
    logs = {"A": [[i] for i in range(20)], "B": [[i] for i in range(20)], "C": [[i] for i in range(20)], "D": [[i] for i in range(5)]}
    f = os.path.join(tempfile.mkdtemp(), "logs.json")
    with open(f, "w") as h:
        json.dump({"logs": logs, "assists": {"A>B": [40, 10], "C>B": [30, 2], "B>A": [20, 0], "D>A": [30, 0]}}, h)
    fp = feed_pairs(f)
    ok(fp == {("A", "B"): (0.12, 2.5), ("C", "B"): (0.08, 1.6)}, "feed pairs: 2+ a game at 0.12, 1.5 to 2 at 0.08, under 1.5 or 10 games out")
    ok(feed_pairs(f + ".none") == {}, "feed pairs: no file, no pairs")
    ok("feed" in CANT["prophetx"] and "feed" in CANT["polymarket"] and "feed" in CANT["novig"] and "feed" not in CANT["kalshi"],
       "Passer + scorer on Kalshi (off on Novig since 12-10, on ProphetX since 12-15)")
    cs = [{"key": "a", "legs": [L("pts"), L("tpm")], "j": 0.3, "legs_x": 4},     # asked before at +12%
          {"key": "b", "legs": [L("pts"), L("reb")], "j": 0.3, "legs_x": 4},     # asked before at -9%
          {"key": "c", "legs": [L("pts"), L("ast")], "j": 0.3, "legs_x": 4},     # new, Player pairs averaging -9%
          {"key": "d", "legs": [L("tt"), L("over")], "kind": "game", "j": 0.3, "legs_x": 4}]   # new, no record: 0
    seen = {"a": [0, 0.12, "pts3"], "b": [0, -0.09, "pairs"]}
    kept, n = rank("test", cs, seen=seen)
    ok([c["key"] for c in kept] == ["a", "d", "b", "c"], "ranked: known +EV, then a build with no record, then the -9% ones")
    cs2 = [{"key": f"g{i}", "legs": [L("tt"), L("over")], "kind": "game", "j": 0.3 - i / 100, "legs_x": 4} for i in range(3)] + \
          [{"key": "s", "legs": [L("pts"), L("cover")], "j": 0.13, "legs_x": 4}]
    kept, n = rank("test", cs2, cap=2, seen={})
    ok([c["key"] for c in kept] == ["g0", "s"], "no record: new slips take turns across builds, the low-lift build too")
    kept, n = rank("test", cs, cap=3, new_max=1, seen=seen)
    ok([c["key"] for c in kept] == ["a", "d", "b"] and n["game"] == [1, 1] and n["pairs"] == [1, 2], "cap 3, one new slip: the second new one waits")
    # Unders (12-7)
    O = lambda s, **k: dict({"stat": s, "side": "over"}, **k)   # noqa: E731
    pts3 = {"legs": [O("pts"), O("tpm")]}
    mates = {"legs": [O("pts"), O("pts")], "kind": "mates", "player": "A + B"}
    ok(under_ok(pts3, "kalshi") and under_ok(pts3, "prophetx"), "Unders: Points + 3s on Kalshi and ProphetX")
    ok(not under_ok(pts3, "novig") and not under_ok(mates, "novig") and under_ok(mates, "kalshi"),
       "Unders on Novig: not one player's, and not teammates' since 12-10; teammates' Unders on Kalshi")
    ok(not any(under_ok(c, "polymarket") for c in (pts3, mates)), "no Unders on Polymarket yet")
    ok(not under_ok({"legs": [O("dd"), O("pts")], "kind": "dd"}, "kalshi"), "no double-double Unders")
    ok(not under_ok({"legs": [O("pts"), O("pra")], "kind": "nest"}, "kalshi"), "no combined-stat Unders")
    ok(not under_ok({"legs": [O("stl"), O("pts")]}, "kalshi"), "no steals + blocks Unders")
    ok(not under_ok({"legs": [O("pts"), O("cover")]}, "kalshi"), "no best player + line Unders (that build has its own)")
    ok(not under_ok({"legs": [O("pts"), O("tpm", **{"from": 22.5})]}, "kalshi"), "no Under of a leg moved off another line")
    ok(not under_ok({"legs": [O("pts"), O("reb")], "dd_held": "held"}, "kalshi"), "no Under of a 10+ leg held to the double-double")
    ok(not under_ok({"legs": [O("pts"), dict(O("reb"), side="under")]}, "kalshi"), "an Over + Under slip is not flipped")
    ok(not under_ok({"legs": [O("pts"), O("tpm")], "forced": True}, "novig"), "a forced slip is not flipped")
    ok(not under_ok({"legs": [O("pts"), O("reb"), O("ast")]}, "kalshi") and not under_ok({"legs": [O("pts"), O("reb"), O("ast")]}, "prophetx"),
       "no Unders of three of his own on Kalshi or ProphetX since 12-10")
    ok(track(pts3) == "pts3" and track(dict(pts3, under=True)) == "pts3:u", "the queue keeps the Unders' record apart")
    kept, n = rank("test", [{"key": "u", "legs": [O("pts"), O("tpm")], "under": True, "j": 0.3, "legs_x": 4},
                            {"key": "o", "legs": [O("pts"), O("tpm")], "j": 0.3, "legs_x": 4}], seen={"x": [0, -0.2, "pts3"]})
    ok([c["key"] for c in kept] == ["u", "o"], "a losing Points + 3s record doesn't sink its Unders (no record: 0)")
    # Assists vs points (12-8)
    N = lambda s, **k: dict(O(s, **k), side="under", yes=False)   # noqa: E731
    ok(tag({"legs": [O("pts"), N("ast")]}) == "astpts", "points Over + assists Under: Assists vs points")
    ok(tag({"legs": [N("pts"), O("ast")]}) == "astpts", "points Under + assists Over: the same build")
    ok(tag({"legs": [O("pts"), O("ast")]}) == "pairs" and tag({"legs": [N("pts"), N("ast")], "under": True}) == "pairs",
       "points + assists the same way: Player pairs")
    ok(not under_ok({"legs": [O("pts"), N("ast")], "build": "astpts"}, "kalshi"), "not flipped again as Unders")
    ok(astpts_r(0.02) == 0.02 and astpts_r(0.15) == 0.15, "margin r 0.15 shows 0.096 at even money: built")
    ok(astpts_r(0.16) is None and astpts_r(None) is None, "margin r 0.16 shows 0.102 at even money: not built; no r, not built")
    ok(abs(astpts_shown(0.15) - 0.0958) < 1e-3, "the page's number at even money: (2/pi) asin(r)")
    ok(abs(astpts_shown(0.15, 0.3, 0.6) - sgp.devig_r(sgp.joint(0.15, 0.3, 0.6), 0.3, 0.6)) < 1e-9, "off even money: the devig r at his legs, as lineR")
    pr = astpts_pairs([O("pts", line=24.5)], [O("ast", line=7.5), O("ast", line=8.5)], lambda L: dict(L, side="under", yes=False))
    ok(len(pr) == 4 and [(x["side"], y["side"]) for x, y in pr[:2]] == [("over", "under"), ("under", "over")],
       "both directions on every pairing of his points and assists legs")
    ok(astpts_pairs([O("pts")], [O("ast")], lambda L: None) == [], "no Under on the book: no slip")
    ok("astpts" in CANT["novig"] and "astpts" in CANT["polymarket"] and "astpts" in CANT["kalshi"] and "astpts" not in CANT["prophetx"],
       "Assists vs points on Kalshi and ProphetX")
    # Usage swap (12-15): made-up logs where A's points rise as his assists fall, and B's assists rise as his points fall
    ga = [[g, 2027, 34, 20 + 2 * (g % 5), 4, 8 - (g % 5), 2, 8] for g in range(40)]
    gb = [[g, 2027, 34, 28 - (g % 5), 11, 8 + (g % 5), 1, 11] for g in range(40)]
    rs = swap_r(ga, gb, k=0)
    ok(rs is not None and all(abs(rs[k] - 1.0) < 1e-9 for k in rs), "usage swap: legs signed as bet, a perfect swap is r 1 on all six")
    ok(swap_r(ga, gb, k=40) == {k: round((1.0 + v) / 2, 3) for k, v in SWAP_PRIOR.items()}, "shrunk toward SWAP_PRIOR by k games")
    ok(swap_r(ga[:15], gb[:15]) is None, "under SWAP_GAMES games together: none")
    ok(swap_r([r[:2] + [10] + r[3:] for r in ga], gb) is None, "games under 20 minutes don't count")
    ok(tag({"legs": [N("ast"), O("pts"), O("ast"), N("pts")], "build": "swap", "player": "A + B"}) == "swap", "a swap slip keeps its build")
    ok(all("swap" not in CANT[b] for b in ("novig", "kalshi", "prophetx")) and "swap" in CANT["polymarket"],
       "Usage swap on Novig, Kalshi and ProphetX; not Polymarket (no Unders there yet)")
    ok(not under_ok({"legs": [O("pts"), O("ast")], "build": "swap"}, "novig"), "a swap is not flipped as Unders")
    # Teammates split (12-15): A's rebounds fall as B's rise
    ga = [[g, 2027, 30, 20, 12 - (g % 5), 5, 2, 8] for g in range(30)] + [[100 + g, 2026, 30, 20, 8 + (g % 5), 5, 2, 8] for g in range(30)]
    gb = [[g, 2027, 30, 15, 6 + (g % 5), 3, 1, 6] for g in range(30)] + [[100 + g, 2026, 30, 15, 6 + (g % 5), 3, 1, 6] for g in range(30)]
    ok(split_r(ga, gb, "reb", 2027, k=0) == (-1.0, 30, -1.0), "teammates split: this season's games alone (last season's r was +1)")
    ok(split_r(ga, gb, "reb", 2027) == (round((30 * -1.0 + SPLIT_K * SPLIT_PRIOR["reb"]) / (30 + SPLIT_K), 3), 30, -1.0), "shrunk toward SPLIT_PRIOR by SPLIT_K games")
    ok(split_r(ga[:5], gb[:5], "reb", 2027) == (SPLIT_PRIOR["reb"], 5, None), "under SPLIT_GAMES games together: the prior alone")
    ok(split_r(ga, gb, "ast", 2027) == (SPLIT_PRIOR["ast"], 30, None), "a stat that never moved: the prior alone")
    ok(split_r([r[:2] + [12] + r[3:] for r in ga], gb, "reb", 2027)[1] == 0, "games under 20 minutes don't count")
    ok(split_r(None, gb, "pts")[0] == SPLIT_PRIOR["pts"], "a player with no log: the prior")
    f2 = os.path.join(tempfile.mkdtemp(), "logs.json")
    with open(f2, "w") as h:
        json.dump({"seasons": [2026, 2027], "logs": {"1": ga, "2": gb}}, h)
    ok(split_pair(1, "2", "reb", f2) == split_r(ga, gb, "reb", 2027) and split_pair(1, 9, "reb", f2)[0] == SPLIT_PRIOR["reb"],
       "split_pair reads the last season in the file; a pair not in it gets the prior")
    ok(split_pair(1, 2, "reb", f2 + ".none") == (SPLIT_PRIOR["reb"], 0, None), "no file: the prior")
    two = split_two([("C", 3.5), ("A", 11.5), ("B", 6.5)], "reb")
    ok(two == (("A", 11.5), ("B", 6.5)) and split_two([("A", 11.5), ("B", 4.0)], "reb") is None and split_two([("A", 11.5)], "reb") is None,
       "the team's two highest lines, the second SPLIT_MIN or more")
    ok(tag({"legs": [O("reb"), N("reb")], "player": "A + B", "kind": "split"}) == "split", "a teammate's Over with the other's Under: Teammates split")
    ok(tag({"legs": [O("ast"), N("ast")], "player": "A + B", "kind": "split", "build": "split"}) == "split", "and with its build set")
    ok(not under_ok({"legs": [O("reb"), N("reb")], "build": "split"}, "kalshi"), "a split is not flipped as Unders")
    ok(all("split" not in CANT[b] for b in ("novig", "kalshi", "prophetx")) and "split" in CANT["polymarket"],
       "Teammates split on Novig, Kalshi and ProphetX; not Polymarket (no Unders there yet)")
    print(f"{bad} NBA BUILDS CHECK(S) FAILED" if bad else "ALL NBA BUILDS CHECKS PASS")
    return bad


if __name__ == "__main__":
    if "--check" in sys.argv:
        sys.exit(1 if _check() else 0)
    for i, name, legs, who in BUILDS:
        print(f"{i:12s} {name:22s} {legs}  ({who})")
