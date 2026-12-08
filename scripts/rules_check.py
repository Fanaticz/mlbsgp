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
(c) The rules that are constants, not options (scan.TOO_GOOD, which Kalshi's is; scan_kalshi.INT_MIN_R, NFL_Q1_MIN_R;
    scan.VERSUS_MIN_R, NHL_GAME_BAND, STOCK_HI, NBA_SHAPE_R); rules.get on an unknown rule raises KeyError.

This covers the arguments, not what the builders do with them: scripts/builders_snapshot_check.py pins the slips of
Kalshi's, Polymarket's and ProphetX's NBA and NFL boards. The NHL, CBB, CFB and soccer boards, and all of Novig's,
are pinned here by their arguments only.
"""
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
        "nhl_max_fair")

# The rule options each builder is handed, by name below: the values before rules.py (12-8), with Max's decisions of
# 12-8 applied (DECIDED says which). Each set is the one before it with what differs.
K_ = {'dd_min': 0.25, 'hi': 0.85, 'leg_min': 0.3, 'line_r': 0.3, 'line_share': 0.5, 'lo': 0.15, 'mate_games': 15, 'mate_r': 0.2,
      'max_fair': 0.0, 'min_r': 0.25, 'nhl_game_r': 0.0, 'nhl_max_fair': 1000.0, 'nhl_own': 0.25, 'nhl_two': 0.25, 'per_pair': 2,
      'pts_floor': 0.3, 'pts_floor_line': 10, 'stock_r': 0.15, 'tri_pts': 19.5, 'tri_r': 0.03}
PM_ = {'dd_min': 0.25, 'hi': 0.85, 'leg_min': 0.3, 'line_r': 0.3, 'lo': 0.15, 'max_fair': 0.0, 'min_r': 0.25, 'pts_floor': 0.3,
       'pts_floor_line': 10, 'stock_r': 0.15, 'tri_pts': 19.5, 'tri_r': 0.03}
PX_ = {'hi': 0.85, 'leg_min': 0.3, 'line_r': 0.3, 'lo': 0.15, 'max_fair': 0.0, 'min_r': 0.25, 'nhl_game_r': 0.0, 'pts_floor': 0.3,
       'pts_floor_line': 10}
NV_ = {'dd_leg': 0.25, 'line_r': 0.3, 'mate_r': 0.2, 'max_fair': 0.0, 'min_r': 0.25, 'nhl_game_r': 0.0, 'pr_leg': 0.3, 'pr_r': 0.25,
       'pts_floor': 0.3, 'pts_floor_line': 10, 'stock_leg': 0.3, 'stock_r': 0.15, 'mate_games': 15, 'line_share': 0.5,
       'nhl_own': 0.25, 'nhl_two': 0.25, 'nhl_max_fair': 1000.0}
ARGS = {
    'K_OTHER': K_,
    'K_NFL': dict(K_, max_fair=700.0),
    'K_NBA': dict(K_, max_fair=700.0, min_r=0.15),
    'PM': dict(PM_, max_fair=700.0),
    'PM_COLLEGE': PM_,
    'PX_GAMES': {},
    'PX_OWN': dict(PX_, max_fair=700.0, pts_floor_line=7, min_r=0.15),
    'PX_NHL_GAMES': PX_,
    'PX_NFL': {'hi': 0.85, 'line_r': 0.3, 'lo': 0.15, 'min_r': 0.25},
    'PX_NHL_MATES': {
        'hi': 0.85, 'line_share': 0.5, 'lo': 0.15, 'mate_games': 15, 'mate_r': 0.2, 'nhl_max_fair': 1000.0,
        'nhl_own': 0.25, 'nhl_two': 0.25, 'per_pair': 2,
    },
    'NV': NV_,
    'NV_NBA': dict(NV_, pts_floor_line=7, min_r=0.15),
    'NV_TEAM': dict(NV_, pts_floor_line=7, min_r=0.15),
    'NV_NFL': dict(NV_, max_fair=700.0),
    'NV_NHL': NV_,
}
# What Max decided on 12-8, and where it shows above (the values before were the ones in each set less these)
DECIDED = {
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
}
FROZEN = {
    'kalshi': {
        'cbb': [('K.cbb_candidates', 'K_OTHER')],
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
            ('K.nfl_candidates', 'K_NFL'), ('K.nflline_candidates', 'K_NFL'), ('K.nfltri_candidates', 'K_NFL'),
            ('K.nflq1_candidates', 'K_NFL'),
        ],
        'nflline': [('K.nflline_candidates', 'K_NFL')],
        'nflq1': [('K.nflq1_candidates', 'K_NFL')],
        'nfltri': [('K.nfltri_candidates', 'K_NFL')],
        'nhl': [('K.nhl_candidates', 'K_OTHER'), ('K.nhlline_candidates', 'K_OTHER')],
        'soccer': [('K.soccer_candidates', 'K_OTHER')],
    },
    'polymarket': {
        'cbb': [('K.cbb_candidates', 'PM_COLLEGE')],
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
        'nfl': [('K.nfl_candidates', 'PM')],
        'nflall': [
            ('K.nfl_candidates', 'PM'), ('K.nflline_candidates', 'PM'), ('K.nfltri_candidates', 'PM'),
            ('K.nflq1_candidates', 'PM'),
        ],
        'nflline': [('K.nflline_candidates', 'PM')],
        'nflq1': [('K.nflq1_candidates', 'PM')],
        'nfltri': [('K.nfltri_candidates', 'PM')],
    },
    'prophetx': {
        'cbb': [('K.cfb_candidates', 'PX_GAMES')],
        'cfb': [('K.cfb_candidates', 'PX_GAMES')],
        'nba': [('X.candidates', 'PX_OWN'), ('K.nbagame_candidates', 'PX_GAMES')],
        'nfl': [('K.nfl_candidates', 'PX_NFL'), ('K.nflline_candidates', 'PX_NFL'), ('K.nfltri_candidates', 'PX_NFL')],
        'nflall': [('K.nfl_candidates', 'PX_NFL'), ('K.nflline_candidates', 'PX_NFL'), ('K.nfltri_candidates', 'PX_NFL')],
        'nflline': [('K.nflline_candidates', 'PX_NFL')],
        'nfltri': [('K.nfltri_candidates', 'PX_NFL')],
        'nhl': [('K.nhl_candidates', 'PX_NHL_MATES'), ('scan.nhl_game_candidates', 'PX_NHL_GAMES')],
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
            'nba/all/all nba/all/ladder nba/all/main nba/games/all nba/games/ladder nba/games/main nba/lines/all '
            'nba/lines/ladder nba/lines/main nba/mates/all nba/mates/ladder nba/mates/main nba/props/all nba/props/ladder '
            'nba/props/main nba/stacks/all nba/stacks/ladder nba/stacks/main nba/stocks/all nba/stocks/main'
            ).split(),
        'NV_TEAM': 'nba/team/all nba/team/main'.split(),
        'NV_NFL': (
            'nfl/all/all nfl/all/ladder nfl/all/main nfl/games/all nfl/games/ladder nfl/games/main nfl/lines/all '
            'nfl/lines/ladder nfl/lines/main nfl/mates/all nfl/mates/ladder nfl/mates/main nfl/props/all nfl/props/ladder '
            'nfl/props/main nfl/stacks/all nfl/stacks/ladder nfl/stacks/main nfl/tri/all nfl/tri/main'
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
                  "nbagame_candidates", "stock_candidates", "nhl_candidates", "cbb_candidates", "cfb_candidates", "soccer_candidates"):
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
                         "too_good_is_scan": K.too_good(1.5, 2.0) == K.scan.too_good(1.5, 2.0)}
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
        scan.nhl_game_candidates = rec("scan.nhl_game_candidates", lambda: [])
        for lg in FROZEN["prophetx"]:
            res[lg] = run(X, ["--league", lg, "--dry"])
    else:
        import scan
        scan.scan = rec("scan.scan", lambda: [])
        for lg in ("nba", "nfl", "nhl", "soccer", "cfb", "cbb"):
            for kind in ("all", "props", "stacks", "lines", "tri", "mates", "team", "stocks", "games"):
                for scope in ("main", "ladder", "all"):
                    g = run(scan, ["--league", lg, "--kind", kind, "--scope", scope])
                    if g:
                        res[f"{lg}/{kind}/{scope}"] = g
        res["_const"] = {"VERSUS_MIN_R": scan.VERSUS_MIN_R, "NHL_GAME_BAND": list(scan.NHL_GAME_BAND), "STOCK_HI": scan.STOCK_HI,
                         "NBA_SHAPE_R": scan.NBA_SHAPE_R, "TOO_GOOD": scan.TOO_GOOD}
    print(json.dumps(res))


def runs(book, *extra):
    out = subprocess.run([sys.executable, __file__, "--child", book, *extra], capture_output=True, text=True, timeout=300,
                         env=dict(os.environ, BOOK_LIVE="0", BOOK_LIST="0", NOVIG_LIVE="0", NBA_GAME_PM="0", SHARP_BLEND="0",
                                  KALSHI_KEY_ID="", KALSHI_PRIVATE_KEY="", POLYMARKET_KEY_ID="", POLYMARKET_SECRET_KEY="",
                                  PROPHETX_ACCESS_KEY="", PROPHETX_SECRET_KEY=""))
    if out.returncode:
        sys.exit(f"FAIL: the {book} child stopped:\n{out.stderr[-2000:]}")
    return json.loads(out.stdout.strip().splitlines()[-1])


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
                old = ARGS[frozen]
                for k, v in old.items():
                    ok(k in args and same(args[k], v), f"{book} {board} {name}: {k} = {args.get(k)!r}, was {v!r}")
                for k in set(args) - set(old):
                    if k not in NEW.get(book, {}):
                        fails.append(f"{book} {board} {name}: a new option {k} = {args[k]!r}")
                    else:
                        ok(same(args[k], NEW[book][k]), f"{book} {board} {name}: {k} = {args[k]!r}, read as {NEW[book][k]!r} before")
            n_boards += 1
        if book == "kalshi":
            ok(const == {"TOO_GOOD": 1.0, "INT_MIN_R": 0.15, "NFL_Q1_MIN_R": 0.0, "too_good_is_scan": True}, f"kalshi constants {const}")
        if book == "novig":
            ok(const == {"VERSUS_MIN_R": 0.15, "NHL_GAME_BAND": [0.15, 0.85], "STOCK_HI": 0.85, "NBA_SHAPE_R": 0.0,
                         "TOO_GOOD": 1.0}, f"novig constants {const}")
    print(f"(a) {n_boards} boards, {n_calls} builder calls: every rule option as before, with Max's 12-8 decisions ({', '.join(map(str, sorted(DECIDED)))})")
    # A value on the command line still wins over rules.py's
    k = runs("kalshi", "--min-r", "0.4", "--max-fair", "500")
    ok(all(a["min_r"] == 0.4 and a["max_fair"] == 500.0 for calls in k.values() if isinstance(calls, list) for _, a in calls),
       "kalshi: --min-r / --max-fair on the command line did not win")
    n = runs("novig", "--line-r", "0.33")
    ok(all(a["line_r"] == 0.33 and a["nhl_game_r"] == 0.33 for calls in n.values() if isinstance(calls, list) for _, a in calls),
       "novig: --line-r on the command line did not set line_r and nhl_game_r")
    print("    a value given on the command line wins (Kalshi --min-r, --max-fair; Novig --line-r)")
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
    ok(json.loads(subprocess.run([sys.executable, os.path.join(SKILL, "rules.py"), "--json"], capture_output=True, text=True).stdout)["rules"] == rules.RULES,
       "rules.py --json does not print the table")
    print("(c) the constants (two game lines from r 0: NBA_SHAPE_R, NFL_Q1_MIN_R; one too-good mark, scan.TOO_GOOD); rules.get refuses an unknown rule; rules.py --json prints the table")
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
