#!/usr/bin/env python3
"""The slip rules (rules.py): each book's scanner hands its builders the values it did before the rules moved there,
with Max's decisions of 12-8 applied (DECIDED), and every difference between the books has a reason.

  python3 scripts/rules_check.py      # last line: ALL RULES CHECKS PASS

(a) Each scanner's main() is run in a child process, as server.js runs it, with --dry and its slip builders replaced by
    stand-ins that note the rule options they are handed and build nothing: Novig (scan.py, every --league, --kind
    and --scope), Kalshi, Polymarket and ProphetX (every --league). No network (sockets refused) and no key. The
    options are compared with FROZEN below: the values the scanners handed their builders before rules.py, read off
    the unchanged scanners (12-8) and written out here, then changed only as DECIDED says. A value given on the command line still wins.
(b) Every override has a reason; the count of UNEXPLAINED ones is printed (Max's to-do list).
(c) The rules that are constants, not options (scan.TOO_GOOD, which Kalshi's is; scan_kalshi.INT_MIN_R, NFL_Q1_MIN_R,
    NFL_Q1_MAX_R, NFL_Q1_PER_GAME, NFL_Q1_BAND, DD_OTHER_MIN, NEAR_EVEN; scan.VERSUS_MIN_R, NHL_GAME_BAND, STOCK_HI,
    NBA_SHAPE_R, NHL_GAME_PER, CFB_MAX_FAIR, CFB_MIN_DOG, ALT_P, SOCCER_DOG_MIN, NBA_MATE_MIN, NBA_MIN_MINUTES,
    KALSHI["spread"]; novig.MAX_SPREAD; game_lines.PM_SPREAD; scan.SOCCER_SPREAD, builds.GAME_NEAR (12-8, were literals);
    each book's game_per_leg; the switches that let Novig's
    board and the exchanges' run one builder, 12-8: tri_forced, line_each_kind, line_zero_r); rules.get on an unknown
    rule raises KeyError.
(d) Those switches are read: builds.nfl_three, nhl_skater_lines and nba_star_lines, each run on made-up legs as Novig
    and as Kalshi, differ as the switch's rules.py line says. So do the NBA pair and three-leg builders' (builds.nba_pairs,
    nba_pts_threes, nba_trios, 12-8): pair_cut, where Novig's line still differs; threes_forced, tri_need_pts and tri_r,
    Novig's alone until 12-8 and one value on every book since (DECIDED 12).

The rules moved out of the scanners on 12-8 with no value changed (per, the spreads, Novig's ladder, gate and three-leg
options, the constants above) are in FROZEN as the scanners handed them before the move, read off the unchanged code.

This covers the arguments, not what the builders do with them: scripts/builders_snapshot_check.py pins the slips
every book's boards build off one made-up slate.
"""
import fnmatch
import io
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
SGP = os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp")

# The rule options a builder reads (when its scanner's namespace has them)
KEYS = ("lo", "hi", "leg_min", "min_r", "line_r", "max_fair", "pts_floor", "pts_floor_line", "dd_min", "dd_leg", "tri_pts", "tri_r", "stock_r",
        "stock_leg", "pr_r", "pr_leg", "mate_r", "nhl_own", "mate_games", "line_share", "per_pair", "nhl_game_r", "nhl_two",
        "nhl_new_line", "nhl_new_cut", "nhl_zero",
        "nhl_max_fair", "per", "max_spread", "kalshi_spread", "px_spread", "tri", "tri_min_ev", "star_pts", "alt_spread",
        "alt_gate", "gate")

# The rule options each builder is handed, by name below: the values before rules.py (12-8), with Max's decisions of
# 12-8 applied (DECIDED says which). Each set is the one before it with what differs.
K_ = {'dd_min': 0.25, 'hi': 0.85, 'leg_min': 0.3, 'line_r': 0.3, 'line_share': 0.5, 'lo': 0.15, 'mate_games': 15, 'mate_r': 0.2,
      'max_fair': 0.0, 'min_r': 0.25, 'nhl_game_r': 0.0, 'nhl_max_fair': 1000.0, 'nhl_own': 0.25, 'nhl_two': 0.25, 'per_pair': 0,
      'pts_floor': 0.3, 'pts_floor_line': 10, 'stock_r': 0.15, 'tri_pts': 19.5, 'tri_r': -1.0,
      'per': 0, 'max_spread': 0.05, 'kalshi_spread': 0.05}
PM_ = {'dd_min': 0.25, 'hi': 0.85, 'leg_min': 0.3, 'line_r': 0.3, 'lo': 0.15, 'max_fair': 0.0, 'min_r': 0.25, 'pts_floor': 0.3,
       'pts_floor_line': 10, 'stock_r': 0.15, 'tri_pts': 19.5, 'tri_r': -1.0, 'per': 0, 'max_spread': 0.05, 'kalshi_spread': 0.05}
PX_ = {'hi': 0.85, 'leg_min': 0.3, 'line_r': 0.3, 'lo': 0.15, 'max_fair': 0.0, 'min_r': 0.25, 'nhl_game_r': 0.0, 'pts_floor': 0.3,
       'pts_floor_line': 10, 'max_spread': 0.05, 'px_spread': 0.05}
NV_ = {'dd_leg': 0.25, 'line_r': 0.3, 'mate_r': 0.2, 'max_fair': 0.0, 'min_r': 0.25, 'nhl_game_r': 0.0, 'pr_leg': 0.3, 'pr_r': 0.25,
       'pts_floor': 0.3, 'pts_floor_line': 10, 'stock_leg': 0.3, 'stock_r': 0.15, 'mate_games': 15, 'line_share': 0.5,
       'nhl_own': 0.25, 'nhl_two': 0.25, 'nhl_max_fair': 1000.0, 'nhl_new_line': 0, 'nhl_new_cut': 0.03, 'nhl_zero': 0,
       'per': 0, 'max_spread': 0.05, 'alt_spread': 0.08, 'tri': 12, 'tri_min_ev': -6.0, 'star_pts': 26.5,
       'alt_gate': -8.0, 'gate': 0.0}
PX_NFL = {'hi': 0.85, 'line_r': 0.25, 'lo': 0.15, 'min_r': 0.25, 'per': 0, 'max_spread': 0.05, 'kalshi_spread': 0.05}
ARGS = {
    'K_OTHER': K_,
    'K_NHL': K_,
    'K_NFL': dict(K_, max_fair=700.0, line_r=0.25),
    'K_NFL_TRI': dict(K_, max_fair=700.0, line_r=0.25),
    'K_NBA': dict(K_, max_fair=700.0, min_r=0.15),
    'PM': dict(PM_, max_fair=700.0),
    'PM_TRI': dict(PM_, max_fair=700.0),
    'PM_NFL': dict(PM_, max_fair=700.0, line_r=0.25),
    'PM_COLLEGE': PM_,
    'PX_GAMES': {'max_spread': 0.05},
    'PX_OWN': dict(PX_, max_fair=700.0, pts_floor_line=7, min_r=0.15),
    # (12-8, new: the NBA builds ProphetX's own candidates don't make, on the shared builders, scan_prophetx.px_build_candidates:
    # ProphetX's own values for its NBA board, and rules.py's NBA values for the options only those builders read)
    'PX_BUILDS': dict({k: v for k, v in PX_.items() if k not in ('nhl_game_r', 'px_spread')}, max_fair=700.0, pts_floor_line=7, min_r=0.15, dd_min=0.25,
                      tri_pts=19.5, tri_r=-1.0, stock_r=0.15, per=0, kalshi_spread=0.05),
    'PX_NHL_GAMES': PX_,
    'PX_NFL': PX_NFL,
    'PX_SOCCER': PX_,
    'PX_NFL_TRI': PX_NFL,
    'PX_NHL_MATES': {
        'hi': 0.85, 'line_share': 0.5, 'lo': 0.15, 'mate_games': 15, 'mate_r': 0.2, 'nhl_max_fair': 1000.0,
        'nhl_own': 0.25, 'nhl_two': 0.25, 'per_pair': 0, 'per': 0, 'max_spread': 0.05, 'kalshi_spread': 0.05,
    },
    'NV': NV_,
    'NV_NBA': dict(NV_, pts_floor_line=7, min_r=0.15),
    'NV_TEAM': dict(NV_, pts_floor_line=7, min_r=0.15),
    'NV_NFL': dict(NV_, max_fair=700.0, line_r=0.25),
    'NV_NHL': dict(NV_, nhl_new_line=1, nhl_zero=1),
}
# What differs on a Novig board by its --kind or --scope, as scan.main set it before the 12-8 move (applied in this
# order, each on top of the set above): main scope asks no three legs (the Ladder boards' gate, band and lines went 12-9); the
# NBA builds scan (nba/all/main) asks everyone, three legs too, Three of his own from tri_pts. (Steals + Blocks two a
# player and the NHL Lines board four until 12-8: no count on any board since, DECIDED 11.)
NV_BOARD = (
    ("*/*/main", {"tri": 0}),
    ("nba/all/main", {"tri": 12, "gate": -100.0, "star_pts": 19.5}),
)
# What Max decided on 12-8, and where it shows above (the values before were the ones in each set less these)
DECIDED = {
    14: "Novig NHL teammates (Max, 12-22, \"Yes. Update\"): nhl_new_line 1 and nhl_zero 1 on NV_NHL alone (tonight's line decides for two "
        "forwards; 0 points + 0 points); nhl_new_cut 0.03, read where nhl_new_line is 1",
    13: "NFL prop + game line, two legs: line_r 0.25 on every book (Max, 12-22, \"Yes\"; 0.30 until then). Three legs and the "
        "1Q / 1H board's team props keep 0.30 under names of their own (tri_line_r, q1_prop_r)",
    1: "longest fair +700 NBA and NFL on every book (Novig NBA none): PM, PX_OWN, NV_NFL max_fair 700 (NV_NFL was 600, PM 0, "
       "ProphetX had none); max_fair 0 on the other sports' sets (Kalshi's cbb, cfb, nhl and soccer held 700, never read there)",
    2: "points floor 30% of 10+ (Kalshi, Polymarket) and of 7+ (Novig, ProphetX): pts_floor_line everywhere; Polymarket's "
       "pts_floor 0.3 (was 0), Novig's and ProphetX's new",
    6: "prop + game line: Novig's line_r 0.30 (NV, NV_NFL, NV_NHL were 0.25; NV_TEAM 0.42, not read since 12-4)",
    7: "two game lines: nhl_game_r 0 on every book (Kalshi 0.15, Novig NHL 0.25, ProphetX NHL 0.30; read by the NHL "
       "builders only); scan.NBA_SHAPE_R and scan_kalshi.NFL_Q1_MIN_R 0 (were 0.30), checked in (c)",
    9: "Novig NHL teammates take Kalshi's tests: mate_games 15, line_share 0.5, nhl_own 0.25, nhl_two 0.25, "
       "nhl_max_fair 1000 on every Novig set (new; read by scan.nhl_mate_candidates only)",
    5: "two props: ProphetX NBA min_r 0.15 (PX_OWN, was 0.25), as Kalshi and Novig; Polymarket NBA keeps 0.25",
    10: "Novig on the shared values (Max, 12-8: \"Fix Novig. .25\", \"Switch to 25%\"): min_r 0.25 on every Novig set but "
        "NBA's (NV, NV_NFL, NV_NHL; were 0.15, 0.15, 0.10; NV's CBB, CFB and soccer builders read none), dd_leg 0.25 on "
        "every Novig set (was 0.10; read on the NBA only)",
    11: "no count of slips on any board (Max, 12-8: \"I want as many slips as possible on every board. I like more.\", then "
        "\"do recommendation\"): per 0 on every set (Kalshi and Polymarket 2, nfltri 3, NHL 3; Novig 3, its Steals + Blocks 2, "
        "its NHL Lines 4; ProphetX 2, nfltri 3, NHL 3), per_pair 0 (was 2); the constants NHL_GAME_PER and NFL_Q1_PER_GAME 0 "
        "(8, 40) and game_per_leg 0 on every book (Novig 1, the others 2), checked in (c); the three switches one value on "
        "every book: tri_forced 0 (Novig's NFL was 0, the exchanges' 1; 1 everywhere for part of 12-8, then 0 with the "
        "slip priced as the legs that matter: Max, asked if the NFL should match the NBA, \"yes\"), line_each_kind 0 (the exchanges' was 1), line_zero_r 1 (the "
        "exchanges' was 0), checked in (c) and (d)",
    12: "Novig's NBA three-leg and Points + Threes rules on every book (Max, 12-8: \"add that everywhere (3s), update "
        "everything else\"): tri_r -1 (any pair r) on Kalshi's, Polymarket's and ProphetX's shared-builder sets (K_, PM_, PX_BUILDS; were 0.03), and the "
        "switches threes_forced 0 and tri_need_pts 0 (the exchanges' were 1), checked in (c) and (d); and college "
        "basketball's one builder (Max, 12-8: \"ONE builder\"): Kalshi's and Polymarket's CBB boards run "
        "K.cfb_candidates, as ProphetX's does (they ran K.cbb_candidates, now gone), with the same options",
}
FROZEN = {
    'kalshi': {
        'cbb': [('K.cfb_candidates', 'K_OTHER')],
        'cfb': [('K.cfb_candidates', 'K_OTHER')],
        'nba': [('K.candidates', 'K_NBA')],
        'nba3': [('K.candidates', 'K_NBA')],
        'nbaall': [
            ('K.candidates', 'K_NBA'), ('K.candidates', 'K_NBA'), ('K.candidates', 'K_NBA'), ('K.nbaline_candidates',
            'K_NBA'), ('K.stock_candidates', 'K_NBA'), ('K.nbagame_candidates', 'K_NBA'),
        ],
        'nbagame': [('K.nbagame_candidates', 'K_NBA')],
        'nbaline': [('K.nbaline_candidates', 'K_NBA')],
        'nbastk': [('K.stock_candidates', 'K_NBA')],
        'nbatri': [('K.candidates', 'K_NBA')],
        'nfl': [('K.nfl_candidates', 'K_NFL')],
        'nflall': [
            ('K.nfl_candidates', 'K_NFL'), ('K.nflline_candidates', 'K_NFL'), ('K.nfltri_candidates', 'K_NFL_TRI'),
            ('K.nflq1_candidates', 'K_NFL'),
        ],
        'nflline': [('K.nflline_candidates', 'K_NFL')],
        'nflq1': [('K.nflq1_candidates', 'K_NFL')],
        'nfltri': [('K.nfltri_candidates', 'K_NFL_TRI')],
        'nhl': [('K.nhl_candidates', 'K_NHL'), ('K.nhlline_candidates', 'K_NHL')],
        'soccer': [('K.soccer_candidates', 'K_OTHER')],
    },
    'polymarket': {
        'cbb': [('K.cfb_candidates', 'PM_COLLEGE')],
        'cfb': [('K.cfb_candidates', 'PM_COLLEGE')],
        'nba': [('K.candidates', 'PM')],
        'nba3': [('K.candidates', 'PM')],
        'nbaall': [
            ('K.candidates', 'PM'), ('K.candidates', 'PM'), ('K.candidates', 'PM'), ('K.nbaline_candidates', 'PM'),
            ('K.stock_candidates', 'PM'), ('K.nbagame_candidates', 'PM'),
        ],
        'nbagame': [('K.nbagame_candidates', 'PM')],
        'nbaline': [('K.nbaline_candidates', 'PM')],
        'nbastk': [('K.stock_candidates', 'PM')],
        'nbatri': [('K.candidates', 'PM')],
        'nfl': [('K.nfl_candidates', 'PM_NFL')],
        'nflall': [
            ('K.nfl_candidates', 'PM_NFL'), ('K.nflline_candidates', 'PM_NFL'), ('K.nfltri_candidates', 'PM_NFL'),
            ('K.nflq1_candidates', 'PM_NFL'),
        ],
        'nflline': [('K.nflline_candidates', 'PM_NFL')],
        'nflq1': [('K.nflq1_candidates', 'PM_NFL')],
        'nfltri': [('K.nfltri_candidates', 'PM_NFL')],
    },
    'prophetx': {
        'cbb': [('K.cfb_candidates', 'PX_GAMES')],
        'cfb': [('K.cfb_candidates', 'PX_GAMES')],
        'nba': [('X.candidates', 'PX_OWN'), ('K.candidates', 'PX_BUILDS'), ('K.candidates', 'PX_BUILDS'), ('K.stock_candidates', 'PX_BUILDS'),
                ('K.nbaline_candidates', 'PX_BUILDS'), ('K.nbagame_candidates', 'PX_GAMES')],
        # (nflq1 out of the NFL pass since 12-15, Max: "Go." on the never +EV list; --league nflq1 still asks it)
        'nfl': [('K.nfl_candidates', 'PX_NFL'), ('K.nflline_candidates', 'PX_NFL'), ('K.nfltri_candidates', 'PX_NFL_TRI')],
        'nflall': [('K.nfl_candidates', 'PX_NFL'), ('K.nflline_candidates', 'PX_NFL'), ('K.nfltri_candidates', 'PX_NFL_TRI')],
        'nflline': [('K.nflline_candidates', 'PX_NFL')],
        'nfltri': [('K.nfltri_candidates', 'PX_NFL_TRI')],
        # (its game lines are its own builder since 12-14, scan_prophetx.px_nhl_game_candidates: ProphetX's own lines
        # through builds.nhl_game_pairs; the check still watched scan.nhl_game_candidates, which it no longer calls)
        'nhl': [('K.nhl_candidates', 'PX_NHL_MATES'), ('X.px_nhl_game_candidates', 'PX_NHL_GAMES')],
        # (new 12-8, no value before the move: what its main hands the builder, its rule options at rules.py's values)
        'soccer': [('X.soccer_candidates', 'PX_SOCCER')],
    },
    'novig': {
        'NV': (
            'cbb/all/all cbb/all/main cbb/games/all cbb/games/main cbb/lines/all cbb/lines/main cbb/mates/all '
            'cbb/mates/main cbb/props/all cbb/props/main cbb/stacks/all cbb/stacks/main cfb/all/all cfb/all/main '
            'cfb/games/all cfb/games/main cfb/lines/all cfb/lines/main cfb/mates/all cfb/mates/main cfb/props/all '
            'cfb/props/main cfb/stacks/all cfb/stacks/main soccer/all/all soccer/all/main soccer/games/all soccer/games/main '
            'soccer/lines/all soccer/lines/main soccer/mates/all soccer/mates/main soccer/props/all soccer/props/main '
            'soccer/stacks/all soccer/stacks/main'
            ).split(),
        'NV_NBA': (
            'nba/all/all nba/all/main nba/games/all nba/games/main nba/lines/all '
            'nba/lines/main nba/mates/all nba/mates/main nba/props/all '
            'nba/props/main nba/stacks/all nba/stacks/main nba/stocks/all nba/stocks/main'
            ).split(),
        'NV_TEAM': 'nba/team/all nba/team/main'.split(),
        'NV_NFL': (
            'nfl/all/all nfl/all/main nfl/games/all nfl/games/main nfl/lines/all '
            'nfl/lines/main nfl/mates/all nfl/mates/main nfl/props/all '
            'nfl/props/main nfl/stacks/all nfl/stacks/main nfl/tri/all nfl/tri/main'
            ).split(),
        'NV_NHL': (
            'nhl/all/all nhl/all/main nhl/games/all nhl/games/main nhl/lines/all nhl/lines/main nhl/mates/all '
            'nhl/mates/main nhl/props/all nhl/props/main nhl/stacks/all nhl/stacks/main'
            ).split(),
    },
}

# Options a scanner's namespace may have that a set above does not (none since 12-8: every set names them all).
NEW = {}


def child(book, extra):
    """In the child: run the book's main() over its boards; print {board: [[builder, {option: value}]]}."""
    import contextlib
    import socket
    sys.path.insert(0, SGP)
    sys.path.insert(0, SKILL)

    def no_net(*a, **k):
        raise OSError("no network in rules_check")
    socket.socket.connect = no_net
    socket.create_connection = no_net
    got = []

    def rec(name, ret):
        def f(b, *x, **y):
            got.append([name, {k: getattr(b, k) for k in KEYS if hasattr(b, k)}])
            return ret()
        return f
    empty = lambda: ([], {"generated_at": ""})  # noqa: E731

    def patch_k(K):
        for n in ("candidates", "nfl_candidates", "nflline_candidates", "nfltri_candidates", "nflq1_candidates", "nbaline_candidates",
                  "nbagame_candidates", "stock_candidates", "nhl_candidates", "cfb_candidates", "soccer_candidates"):
            setattr(K, n, rec("K." + n, empty))
        K.nhlline_candidates = rec("K.nhlline_candidates", lambda: [])

    def run(mod, argv):
        sys.argv = [mod.__name__ + ".py"] + argv + extra
        got.clear()
        try:
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                mod.main()
        except BaseException:  # noqa: BLE001  a --kind a league has not, a board with nothing listed: what was handed is noted
            pass
        return list(got)
    res = {}
    if book == "kalshi":
        import scan_kalshi as K
        patch_k(K)
        for lg in FROZEN["kalshi"]:
            res[lg] = run(K, ["--league", lg, "--dry"])
        res["_const"] = {"TOO_GOOD": K.TOO_GOOD, "INT_MIN_R": K.INT_MIN_R, "NFL_Q1_MIN_R": K.NFL_Q1_MIN_R,
                         "too_good_is_scan": K.too_good(1.5, 2.0) == K.scan.too_good(1.5, 2.0),
                         "NFL_Q1_MAX_R": K.NFL_Q1_MAX_R, "NFL_Q1_PER_GAME": K.NFL_Q1_PER_GAME, "NFL_Q1_BAND": list(K.NFL_Q1_BAND),
                         "DD_OTHER_MIN": K.DD_OTHER_MIN, "NEAR_EVEN": K.NEAR_EVEN}
    elif book == "polymarket":
        import scan_kalshi as K
        import scan_polymarket as P
        patch_k(K)
        for lg in FROZEN["polymarket"]:
            res[lg] = run(P, ["--league", lg, "--dry"])
    elif book == "prophetx":
        import scan
        import scan_kalshi as K
        import scan_prophetx as X
        patch_k(K)
        X.candidates = rec("X.candidates", empty)
        X.soccer_candidates = rec("X.soccer_candidates", empty)
        X.px_nhl_game_candidates = rec("X.px_nhl_game_candidates", lambda: [])
        for lg in FROZEN["prophetx"]:
            res[lg] = run(X, ["--league", lg, "--dry"])
    else:
        import scan
        scan.scan = rec("scan.scan", lambda: [])
        for lg in ("nba", "nfl", "nhl", "soccer", "cfb", "cbb"):
            for kind in ("all", "props", "stacks", "lines", "tri", "mates", "team", "stocks", "games"):
                for scope in ("main", "all"):
                    g = run(scan, ["--league", lg, "--kind", kind, "--scope", scope])
                    if g:
                        res[f"{lg}/{kind}/{scope}"] = g
        import game_lines
        res["_const"] = {"VERSUS_MIN_R": scan.VERSUS_MIN_R, "NHL_GAME_BAND": list(scan.NHL_GAME_BAND), "STOCK_HI": scan.STOCK_HI,
                         "NBA_SHAPE_R": scan.NBA_SHAPE_R, "TOO_GOOD": scan.TOO_GOOD,
                         "NHL_GAME_PER": scan.NHL_GAME_PER, "CFB_MAX_FAIR": scan.CFB_MAX_FAIR, "CFB_MIN_DOG": scan.CFB_MIN_DOG,
                         "ALT_P": list(scan.ALT_P), "SOCCER_DOG_MIN": scan.SOCCER_DOG_MIN, "NBA_MATE_MIN": scan.NBA_MATE_MIN,
                         "NBA_MIN_MINUTES": scan.NBA_MIN_MINUTES, "KALSHI_SPREAD": scan.KALSHI["spread"],
                         "MAX_SPREAD": scan.novig.MAX_SPREAD, "PM_SPREAD": game_lines.PM_SPREAD,
                         "SOCCER_SPREAD": scan.SOCCER_SPREAD, "GAME_NEAR": __import__("builds").GAME_NEAR}
    print(json.dumps(res))


def runs(book, *extra):
    out = subprocess.run([sys.executable, __file__, "--child", book, *extra], capture_output=True, text=True, timeout=300,
                         env=dict(os.environ, BOOK_LIVE="0", BOOK_LIST="0", NOVIG_LIVE="0", NBA_GAME_PM="0",
                                  KALSHI_KEY_ID="", KALSHI_PRIVATE_KEY="", POLYMARKET_KEY_ID="", POLYMARKET_SECRET_KEY="",
                                  PROPHETX_ACCESS_KEY="", PROPHETX_SECRET_KEY=""))
    if out.returncode:
        sys.exit(f"FAIL: the {book} child stopped:\n{out.stderr[-2000:]}")
    return json.loads(out.stdout.strip().splitlines()[-1])


def switches():
    """[(what, it holds)]: builds.nfl_three, nhl_skater_lines and nba_star_lines run on made-up legs as Novig and as Kalshi,
    each switch making the difference its rules.py line says (no network: the builders are handed their legs)."""
    import argparse
    for p in (SKILL, SGP):
        if p not in sys.path:
            sys.path.insert(0, p)
    import builds
    import rules

    def L(stat, line, p, i):
        return {"stat": stat, "side": "over", "yes": True, "line": line, "p": p, "id": f"{stat}{i}", "width": 0.01, "text": stat}
    out = []
    # tri_forced 0: 1+ reception with his yards and TD (any yards is a catch): every book asks it, marked forced, at the
    # joint of the two legs that matter, yards + TD at their own r (12-8: Max, asked if the NFL should match the NBA, "yes")
    import book_util
    import sgp
    a = argparse.Namespace(min_r=0.25, line_r=0.30, per=0)
    pl = {"name": "X", "group": "TE", "rec_yds": {"shrunk": {"r": 0.6}}, "rec_td": {"shrunk": {"r": 0.3}}, "yds_td": {"shrunk": {"r": 0.35}}}
    legs = {"rec": L("rec", 0.5, 0.8, 1), "yds": L("yds", 9.5, 0.7, 2), "td": L("td", 0.5, 0.3, 3)}
    two = sgp.joint(0.35, 0.7, 0.3)
    got = {b: builds.nfl_three(b, pl, legs, None, {}, None, None, {}, None, a, set(), lambda *x: x) for b in ("novig", "kalshi")}
    out.append((f"tri_forced (1+ rec + yds + TD: Novig {len(got['novig'])}, Kalshi {len(got['kalshi'])} slip, forced, its joint "
                f"{two:.4f}, the yards + TD joint at their r 0.35)",
                all(len(v) == 1 and v[0][6] is True and abs(v[0][5] - two) < 1e-12 for v in got.values())))
    # the same three legs with a yards line a catch does not decide (5+ receptions): three legs, not forced
    free = dict(legs, rec=L("rec", 4.5, 0.5, 1))
    v = builds.nfl_three("kalshi", pl, free, None, {}, None, None, {}, None, a, set(), lambda *x: x)
    out.append(("5+ receptions + yards + TD is not forced", len(v) == 1 and v[0][6] is False and abs(v[0][5] - two) > 1e-6))
    # as many completions as attempts: the attempts leg is the one that adds nothing (completions + passing yards)
    qb = {"name": "Q", "group": "QB", "att_cmp": {"shrunk": {"r": 0.7}}, "att_pyds": {"shrunk": {"r": 0.5}}, "cmp_pyds": {"shrunk": {"r": 0.55}}}
    ql = {"att": L("att", 20.5, 0.9, 4), "cmp": L("cmp", 20.5, 0.5, 5), "pyds": L("pyds", 220.5, 0.5, 6)}
    v = builds.nfl_three("kalshi", qb, ql, None, {}, None, None, {}, None, a, set(), lambda *x: x)
    out.append(("21+ attempts + 21+ completions + passing yards: forced, the completions + yards joint at their r 0.55",
                len(v) == 1 and v[0][6] is True and abs(v[0][5] - sgp.joint(0.55, 0.5, 0.5)) < 1e-12))
    # never above the least likely leg: books that price the 1+ reception under the two-leg joint hold the slip there
    low = dict(legs, rec=L("rec", 0.5, 0.2, 1))
    v = builds.nfl_three("kalshi", pl, low, None, {}, None, None, {}, None, a, set(), lambda *x: x)
    out.append(("a forced slip is never above its least likely leg", len(v) == 1 and v[0][6] is True and v[0][5] == 0.2 < two))
    # 1+ receptions with rush + rec yards is not forced (a back's yards on the ground need no catch)
    out.append(("1+ receptions + rush + rec yards is not forced",
                builds.nfl_forced([L("rec", 0.5, 0.8, 1), L("rry", 40.5, 0.5, 2)]) is None
                and builds.nfl_forced([legs["rec"], legs["yds"]]) is legs["rec"]))
    # every book's refresh (book_util.forced_again) finds the implied leg again and moves the slip as two legs at that r
    c = {"legs": [dict(legs[s]) for s in ("rec", "yds", "td")], "j": two, "forced": True}
    old, new = [0.8, 0.7, 0.3], [0.85, 0.6, 0.35]
    out.append(("forced_again: the yards + TD joint at the legs' new chances, the same r",
                book_util.implied_leg(c["legs"]) == 0 and abs(book_util.forced_again(c, old, old) - two) < 1e-6
                and abs(book_util.forced_again(c, old, new) - sgp.joint(0.35, 0.6, 0.35)) < 1e-6))
    c = {"legs": [dict(ql[s]) for s in ("att", "cmp", "pyds")], "j": sgp.joint(0.55, 0.5, 0.5), "forced": True}
    out.append(("forced_again: attempts is the leg left out",
                book_util.implied_leg(c["legs"]) == 0 and abs(book_util.forced_again(c, [0.9, 0.5, 0.5], [0.9, 0.45, 0.55]) - sgp.joint(0.55, 0.45, 0.55)) < 1e-6))
    nba = {"legs": [{"stat": "pts"}, {"stat": "reb"}, {"stat": "tpm"}], "j": sgp.joint(0.2, 0.5, 0.4), "forced": True}
    out.append(("forced_again: an NBA slip's points leg, as before",
                book_util.implied_leg(nba["legs"]) == 0 and abs(book_util.forced_again(nba, [0.6, 0.5, 0.4], [0.6, 0.55, 0.45]) - sgp.joint(0.2, 0.55, 0.45)) < 1e-6))
    # line_each_kind 0 with per 0: three moneyline legs and one total, every one on every book (12-8; Novig took its
    # three highest r, Kalshi one of each kind)
    a = argparse.Namespace(line_r=0.30, per=0)
    lines = [("win", None, 1, dict(L("win", 0, 0.5, i), kind="win")) for i in range(3)] + [("over", 6.5, 1, dict(L("over", 6.5, 0.5, 9), kind="over"))]
    rs = {"win": 0.5, "over": 0.35}
    row = lambda la, lb, r: {"kind": lb["kind"], "r": r}   # noqa: E731
    gone, builds.NHL_LINE_DROP = builds.NHL_LINE_DROP, {}   # the rule alone, not the kinds each book dropped 12-15
    got = {b: sorted(c["kind"] for c in builds.nhl_skater_lines(b, {}, [("pts", 0.5, L("pts", 0.5, 0.5, 0))], lines,
                                                                 lambda p, s, ln, ev, k: rs[ev], a, row)) for b in ("novig", "kalshi")}
    builds.NHL_LINE_DROP = gone
    out.append((f"line_each_kind (Novig {got['novig']}, Kalshi {got['kalshi']})",
                got == {"novig": ["over", "win", "win", "win"], "kalshi": ["over", "win", "win", "win"]}))
    # line_zero_r 1: a fit of 0.12 whose error is as big (r 0) is asked at r 0 on every book (12-8; Kalshi left it out),
    # his Over with the side the fit goes (way +1; before 12-8 an r of +0.0 paired it with the other side)
    T = {"props": [{"stat": "pts", "ev": "over", "min": 0, "max": 99, "all": {"n": 100},
                    "fit": {"lo": -15, "hi": 15, "a": 0.12, "b": 0.0, "a_se": 0.2, "b_se": 0.0, "x0": 0.0}}]}
    made = {b: builds.nba_star_lines(b, {}, {"pts": 25.0}, lambda s, o: L(s, 24.5, 0.5, o), ("over",), T, -3.0,
                                     lambda ev, way: L("tot", 220.5, 0.5, way), lambda *x: x) for b in ("novig", "kalshi")}
    got = {b: len(v) for b, v in made.items()}
    sides = {b: sorted((x[0]["id"], x[1]["id"]) for x in v) for b, v in made.items()}
    out.append((f"line_zero_r (Novig {got['novig']}, Kalshi {got['kalshi']}; Over with the fit's side)",
                got == {"novig": 2, "kalshi": 2} and all(s_ == [("pts-1", "tot-1"), ("pts1", "tot1")] for s_ in sides.values())))
    # The NBA pairs and three legs (builds.nba_pairs, nba_pts_threes, nba_trios: one builder every book, 12-8), each rule
    # read by book name: pair_cut, where Novig's line still differs (1); threes_forced 0, tri_need_pts 0, tri_r -1 on
    # every book since 12-8 (Novig's alone before)
    four = {s: [dict(L(s, ln, 0.5, s), stat=s)] for s, ln in (("pts", 24.5), ("reb", 7.5), ("ast", 5.5), ("tpm", 2.5))}
    a = argparse.Namespace(min_r=0.15)
    got = {b: sorted(f"{x['stat']}+{y['stat']}" for _, x, y in builds.nba_pairs(b, {}, four, lambda x, y: 0.3, a, lambda r, la, lb, f, k: (r, la, lb)))
           for b in ("novig", "kalshi")}
    out.append((f"pair_cut (a guard's pairs at r 0.3: Novig {got['novig']}, Kalshi {len(got['kalshi'])})",
                got == {"novig": ["ast+tpm", "reb+tpm"], "kalshi": ["ast+tpm", "pts+ast", "pts+reb", "reb+ast", "reb+tpm"]}))
    forced = {"pts": [dict(L("pts", 6.5, 0.6, 1), stat="pts")], "tpm": [dict(L("tpm", 2.5, 0.4, 2), stat="tpm")]}   # 3+ threes is 9 points
    got = {b: len(builds.nba_pts_threes(b, forced, 0.5, lambda *x: x)) for b in ("novig", "kalshi")}
    out.append((f"threes_forced (3+ threes with 7+ points: Novig {got['novig']}, Kalshi {got['kalshi']})", got == {"novig": 1, "kalshi": 1}))
    tri = lambda b, r: builds.nba_trios(b, four, lambda x, y: r, rules.get(b, "nba", "tri_r"), lambda L: L["p"], lambda ls, *x: [L["stat"] for L in ls])  # noqa: E731
    got = {b: (len(tri(b, 0.3)), len(tri(b, 0.02))) for b in ("novig", "kalshi")}
    out.append((f"tri_need_pts and tri_r (three of four at r 0.3, at r 0.02: Novig {got['novig']}, Kalshi {got['kalshi']})",
                got == {"novig": (4, 4), "kalshi": (4, 4)}))
    return out


def same(x, y):
    return x == y and type(x) is type(y)


def main():
    fails = []

    def ok(cond, what):
        if not cond:
            fails.append(what)
    # (a) every board, as each book's main() hands it to its builders
    want_all = dict(FROZEN)
    want_all["novig"] = {run_: [["scan.scan", name]] for name, rs in FROZEN["novig"].items() for run_ in rs}
    board_args = {}   # (book, board) -> the args a Novig board's set is, with NV_BOARD's changes for its kind and scope
    for run_, calls in want_all["novig"].items():
        board_args[("novig", run_)] = dict(ARGS[calls[0][1]], **{k: v for pat, ch in NV_BOARD if fnmatch.fnmatch(run_, pat) for k, v in ch.items()})
    n_boards = n_calls = 0
    for book in ("novig", "kalshi", "polymarket", "prophetx"):
        got = runs(book)
        const = got.pop("_const", None)
        want = want_all[book]
        ok(set(got) == set(want), f"{book}: boards {sorted(set(got) ^ set(want))} differ")
        for board, calls in want.items():
            have = got.get(board) or []
            ok([c[0] for c in have] == [c[0] for c in calls], f"{book} {board}: builders {[c[0] for c in have]}, were {[c[0] for c in calls]}")
            for (name, args), (_, frozen) in zip(have, calls):
                n_calls += 1
                old = board_args.get((book, board), ARGS[frozen])
                for k, v in old.items():
                    ok(k in args and same(args[k], v), f"{book} {board} {name}: {k} = {args.get(k)!r}, was {v!r}")
                for k in set(args) - set(old):
                    if k not in NEW.get(book, {}):
                        fails.append(f"{book} {board} {name}: a new option {k} = {args[k]!r}")
                    else:
                        ok(same(args[k], NEW[book][k]), f"{book} {board} {name}: {k} = {args[k]!r}, read as {NEW[book][k]!r} before")
            n_boards += 1
        if book == "kalshi":
            ok(const == {"TOO_GOOD": 1.0, "INT_MIN_R": 0.15, "NFL_Q1_MIN_R": 0.0, "too_good_is_scan": True, "NFL_Q1_MAX_R": 0.9,
                         "NFL_Q1_PER_GAME": 0, "NFL_Q1_BAND": [0.3, 0.7], "DD_OTHER_MIN": 0.1, "NEAR_EVEN": 0.13}, f"kalshi constants {const}")
        if book == "novig":
            ok(const == {"VERSUS_MIN_R": 0.10, "NHL_GAME_BAND": [0.15, 0.85], "STOCK_HI": 0.85, "NBA_SHAPE_R": 0.0,
                         "TOO_GOOD": 1.0, "NHL_GAME_PER": 0, "CFB_MAX_FAIR": 500, "CFB_MIN_DOG": 0.1, "ALT_P": [0.25, 0.75],
                         "SOCCER_DOG_MIN": 0.26, "NBA_MATE_MIN": 14.5, "NBA_MIN_MINUTES": 20.0, "KALSHI_SPREAD": 0.05,
                         "MAX_SPREAD": 0.05, "PM_SPREAD": 0.05, "SOCCER_SPREAD": 0.08, "GAME_NEAR": 0.13}, f"novig constants {const}")
    print(f"(a) {n_boards} boards, {n_calls} builder calls: every rule option as before, with Max's 12-8 decisions ({', '.join(map(str, sorted(DECIDED)))})")
    # A value on the command line still wins over rules.py's
    k = runs("kalshi", "--min-r", "0.4", "--max-fair", "500", "--per", "5", "--kalshi-spread", "0.07")
    ok(all(a["min_r"] == 0.4 and a["max_fair"] == 500.0 and a["per"] == 5 and a["kalshi_spread"] == 0.07
           for calls in k.values() if isinstance(calls, list) for _, a in calls),
       "kalshi: --min-r / --max-fair / --per / --kalshi-spread on the command line did not win")
    n = runs("novig", "--line-r", "0.33", "--per", "5", "--alt-spread", "0.1")
    ok(all(a["line_r"] == 0.33 and a["nhl_game_r"] == 0.33 and a["per"] == 5 and a["alt_spread"] == 0.1
           for calls in n.values() if isinstance(calls, list) for _, a in calls),
       "novig: --line-r (line_r and nhl_game_r), --per or --alt-spread on the command line did not win")
    print("    a value given on the command line wins (Kalshi --min-r, --max-fair, --per, --kalshi-spread; Novig --line-r, --per, --alt-spread)")
    # (b) every override has a reason
    sys.path.insert(0, SKILL)
    import rules
    for o in rules.OVERRIDES:
        ok(isinstance(o[5], str) and len(o[5].strip()) > 10, f"override {o[:4]} has no reason")
        ok(rules.get(o[0], o[1], o[3], o[2]) == o[4], f"override {o[:4]} is not what get gives")
    unexplained = [o for o in rules.OVERRIDES if o[5].startswith("UNEXPLAINED: ")]
    print(f"(b) {len(rules.OVERRIDES)} overrides, each with a reason; {len(unexplained)} UNEXPLAINED:")
    for o in unexplained:
        print(f"    {o[0]} {o[1] or 'every sport'}{' ' + o[2] if o[2] else ''}: {o[3]} {o[4]:g} (shared {rules.get(None, o[1], o[3]):g})")
    # (c) an unknown rule
    try:
        rules.get("kalshi", "nba", "no_such_rule")
        fails.append("rules.get took an unknown rule")
    except KeyError:
        pass
    ok(all(rules.get(b, s_, "game_per_leg") == 2 for b in rules.BOOKS for s_ in rules.SPORTS),
       "game_per_leg: 2 (the two lines nearest even) on every book since 12-10 (0, every line within 13 points, 12-8 to 12-10)")
    # Every count rule 0 (no cap) on every book and sport since 12-8 (DECIDED 11)
    for key in ("per", "tri_per", "per_pair", "nhl_game_per", "q1_per"):
        ok(all(rules.get(b, s_, key) == 0 for b in rules.BOOKS for s_ in rules.SPORTS), f"{key}: not 0 on every book and sport")
    # The switches that kept Novig's builder and the exchanges' apart (UNEXPLAINED until 12-8): one value on every book
    for key, sport, v in (("tri_forced", "nfl", 0), ("line_each_kind", "nhl", 0), ("line_zero_r", "nba", 1)):
        ok(all(rules.get(b, sport, key) == v for b in rules.BOOKS), f"{key}: not {v} on every book (12-8: one value)")
    # Novig's NBA three-leg and Points + Threes rules, every book's since 12-8 (DECIDED 12)
    for key, v in (("threes_forced", 0), ("tri_need_pts", 0), ("tri_r", -1.0)):
        ok(all(rules.get(b, "nba", key) == v for b in rules.BOOKS), f"{key}: not {v} on every book (12-8: Novig's everywhere)")
    ok(not [o for o in rules.OVERRIDES if o[3] in ("per", "tri_per", "per_pair", "nhl_game_per", "q1_per", "game_per_leg",
                                                  "tri_forced", "line_each_kind", "line_zero_r", "threes_forced", "tri_need_pts",
                                                  "tri_r")], "an override of a count rule or a switch is left")
    ok(json.loads(subprocess.run([sys.executable, os.path.join(SKILL, "rules.py"), "--json"], capture_output=True, text=True).stdout)["rules"] == rules.RULES,
       "rules.py --json does not print the table")
    print("(c) the constants (two game lines from r 0: NBA_SHAPE_R, NFL_Q1_MIN_R; one too-good mark, scan.TOO_GOOD; the ones moved 12-8 as they were: "
          "CFB_MAX_FAIR, ALT_P, SOCCER_DOG_MIN, NBA_MATE_MIN, the spreads, the 1Q / 1H band; no count: NHL_GAME_PER, NFL_Q1_PER_GAME, "
          "game_per_leg 2 and every per 0 on every book; the switches tri_forced 0, line_each_kind 0, line_zero_r 1, threes_forced 0, "
          "tri_need_pts 0 and tri_r -1 on every book); "
          "rules.get refuses an unknown rule; rules.py --json prints the table")
    # (d) the one-builder switches are read: each shared builder on made-up legs, under Novig's value and the others'
    d = switches()
    for what, cond in d:
        ok(cond, what)
    print(f"(d) the shared builders read the switches by book: {'; '.join(w for w, _ in d)}")
    if fails:
        for f in fails[:40]:
            print("FAIL:", f)
        sys.exit(f"{len(fails)} RULES CHECKS FAILED")
    print("ALL RULES CHECKS PASS")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--child"]:
        child(sys.argv[2], sys.argv[3:])
    else:
        main()
