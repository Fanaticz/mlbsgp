#!/usr/bin/env python3
"""The slip rules (rules.py): each book's scanner still hands its builders the values it did before the rules moved
there, and every difference between the books has a reason.

  python3 scripts/rules_check.py      # last line: ALL RULES CHECKS PASS

(a) Each scanner's main() is run in a child process, as server.js runs it, with --dry and its slip builders replaced by
    stand-ins that note the rule options they are handed and build nothing: Novig (scan.py, every --league, --kind
    and --scope), Kalshi, Polymarket and ProphetX (every --league). No network (sockets refused) and no key. The
    options are compared with FROZEN below: the values the scanners handed their builders before rules.py, read off
    the unchanged scanners (12-8) and written out here. So it shows the move changed no value. The few options that
    are new are in NEW, each with why it changes nothing. A value given on the command line still wins.
(b) Every override has a reason; the count of UNEXPLAINED ones is printed (Max's to-do list).
(c) The rules that are constants, not options (scan_kalshi.TOO_GOOD, INT_MIN_R, scan.VERSUS_MIN_R, NHL_GAME_BAND,
    STOCK_HI), at their old values; rules.get on an unknown rule raises KeyError.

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
KEYS = ("lo", "hi", "leg_min", "min_r", "line_r", "max_fair", "pts_floor", "dd_min", "dd_leg", "tri_pts", "tri_r", "stock_r",
        "stock_leg", "pr_r", "pr_leg", "mate_r", "nhl_own", "mate_games", "line_share", "per_pair", "nhl_game_r", "nhl_two",
        "nhl_max_fair")

# The rule options each builder was handed before rules.py (12-8), by name below
ARGS = {
    'K_OTHER': {
        'dd_min': 0.25, 'hi': 0.85, 'leg_min': 0.3, 'line_r': 0.3, 'line_share': 0.5, 'lo': 0.15, 'mate_games': 15,
        'mate_r': 0.2, 'max_fair': 700.0, 'min_r': 0.25, 'nhl_game_r': 0.15, 'nhl_max_fair': 1000.0, 'nhl_own': 0.25,
        'nhl_two': 0.25, 'per_pair': 2, 'pts_floor': 0.3, 'stock_r': 0.15, 'tri_pts': 19.5, 'tri_r': 0.03,
    },
    'K_NBA': {
        'dd_min': 0.25, 'hi': 0.85, 'leg_min': 0.3, 'line_r': 0.3, 'line_share': 0.5, 'lo': 0.15, 'mate_games': 15,
        'mate_r': 0.2, 'max_fair': 700.0, 'min_r': 0.15, 'nhl_game_r': 0.15, 'nhl_max_fair': 1000.0, 'nhl_own': 0.25,
        'nhl_two': 0.25, 'per_pair': 2, 'pts_floor': 0.3, 'stock_r': 0.15, 'tri_pts': 19.5, 'tri_r': 0.03,
    },
    'PM': {
        'hi': 0.85, 'leg_min': 0.3, 'line_r': 0.3, 'lo': 0.15, 'max_fair': 0.0, 'min_r': 0.25, 'stock_r': 0.15,
        'tri_pts': 19.5, 'tri_r': 0.03,
    },
    'PX_GAMES': {},
    'PX_OWN': {'hi': 0.85, 'leg_min': 0.3, 'line_r': 0.3, 'lo': 0.15, 'min_r': 0.25},
    'PX_NFL': {'hi': 0.85, 'line_r': 0.3, 'lo': 0.15, 'min_r': 0.25},
    'PX_NHL_MATES': {
        'hi': 0.85, 'line_share': 0.5, 'lo': 0.15, 'mate_games': 15, 'mate_r': 0.2, 'nhl_max_fair': 1000.0,
        'nhl_own': 0.25, 'nhl_two': 0.25, 'per_pair': 2,
    },
    'NV': {
        'dd_leg': 0.1, 'line_r': 0.25, 'mate_r': 0.2, 'max_fair': 0.0, 'min_r': 0.15, 'pr_leg': 0.3, 'pr_r': 0.25,
        'stock_leg': 0.3, 'stock_r': 0.15,
    },
    'NV_TEAM': {
        'dd_leg': 0.1, 'line_r': 0.42, 'mate_r': 0.2, 'max_fair': 0.0, 'min_r': 0.15, 'pr_leg': 0.3, 'pr_r': 0.25,
        'stock_leg': 0.3, 'stock_r': 0.15,
    },
    'NV_NFL': {
        'dd_leg': 0.1, 'line_r': 0.25, 'mate_r': 0.2, 'max_fair': 600.0, 'min_r': 0.15, 'pr_leg': 0.3, 'pr_r': 0.25,
        'stock_leg': 0.3, 'stock_r': 0.15,
    },
    'NV_NHL': {
        'dd_leg': 0.1, 'line_r': 0.25, 'mate_r': 0.2, 'max_fair': 0.0, 'min_r': 0.1, 'pr_leg': 0.3, 'pr_r': 0.25,
        'stock_leg': 0.3, 'stock_r': 0.15,
    },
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
        'nfl': [('K.nfl_candidates', 'K_OTHER')],
        'nflall': [
            ('K.nfl_candidates', 'K_OTHER'), ('K.nflline_candidates', 'K_OTHER'), ('K.nfltri_candidates', 'K_OTHER'),
            ('K.nflq1_candidates', 'K_OTHER'),
        ],
        'nflline': [('K.nflline_candidates', 'K_OTHER')],
        'nflq1': [('K.nflq1_candidates', 'K_OTHER')],
        'nfltri': [('K.nfltri_candidates', 'K_OTHER')],
        'nhl': [('K.nhl_candidates', 'K_OTHER'), ('K.nhlline_candidates', 'K_OTHER')],
        'soccer': [('K.soccer_candidates', 'K_OTHER')],
    },
    'polymarket': {
        'cbb': [('K.cbb_candidates', 'PM')],
        'cfb': [('K.cfb_candidates', 'PM')],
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
        'nhl': [('K.nhl_candidates', 'PX_NHL_MATES'), ('scan.nhl_game_candidates', 'PX_OWN')],
    },
    'novig': {
        'NV': (
            'cbb/all/all cbb/all/main cbb/games/all cbb/games/main cbb/lines/all cbb/lines/main cbb/mates/all '
            'cbb/mates/main cbb/props/all cbb/props/main cbb/stacks/all cbb/stacks/main cfb/all/all cfb/all/main '
            'cfb/games/all cfb/games/main cfb/lines/all cfb/lines/main cfb/mates/all cfb/mates/main cfb/props/all '
            'cfb/props/main cfb/stacks/all cfb/stacks/main nba/all/all nba/all/ladder nba/all/main nba/games/all '
            'nba/games/ladder nba/games/main nba/lines/all nba/lines/ladder nba/lines/main nba/mates/all nba/mates/ladder '
            'nba/mates/main nba/props/all nba/props/ladder nba/props/main nba/stacks/all nba/stacks/ladder nba/stacks/main '
            'nba/stocks/all nba/stocks/main soccer/all/all soccer/all/main soccer/games/all soccer/games/main '
            'soccer/lines/all soccer/lines/main soccer/mates/all soccer/mates/main soccer/props/all soccer/props/main '
            'soccer/stacks/all soccer/stacks/main'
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

# Options a scanner's namespace has now and did not before. Each reads as before:
# - Polymarket's pts_floor and dd_min: scan_kalshi.candidates read them as getattr(a, "pts_floor", 0) and
#   getattr(a, "dd_min", 0.25), so they must be 0.0 and 0.25.
# - nhl_game_r (Novig, ProphetX): scan.nhl_game_candidates read --line-r; it reads nhl_game_r now, so where it is
#   called (Novig NHL, ProphetX NHL's game lines) the two must be equal. Elsewhere nothing reads it.
NEW = {"polymarket": {"pts_floor": 0.0, "dd_min": 0.25}, "novig": {"nhl_game_r": None}, "prophetx": {"nhl_game_r": None}}
NHL_GAMES = {("novig", "scan.scan"), ("prophetx", "scan.nhl_game_candidates")}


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
        res["_const"] = {"TOO_GOOD": K.TOO_GOOD, "INT_MIN_R": K.INT_MIN_R}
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
        res["_const"] = {"VERSUS_MIN_R": scan.VERSUS_MIN_R, "NHL_GAME_BAND": list(scan.NHL_GAME_BAND), "STOCK_HI": scan.STOCK_HI}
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
                    elif NEW[book][k] is not None:
                        ok(same(args[k], NEW[book][k]), f"{book} {board} {name}: {k} = {args[k]!r}, read as {NEW[book][k]!r} before")
                    elif (book, name) in NHL_GAMES and board.startswith("nhl"):
                        ok(same(args[k], args["line_r"]), f"{book} {board} {name}: nhl_game_r {args[k]!r} is not --line-r {args['line_r']!r}")
            n_boards += 1
        if book == "kalshi":
            ok(const == {"TOO_GOOD": 1.0, "INT_MIN_R": 0.15}, f"kalshi constants {const}")
        if book == "novig":
            ok(const == {"VERSUS_MIN_R": 0.15, "NHL_GAME_BAND": [0.15, 0.85], "STOCK_HI": 0.85}, f"novig constants {const}")
    print(f"(a) {n_boards} boards, {n_calls} builder calls: every rule option as before")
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
    print("(c) the constants as before; rules.get refuses an unknown rule; rules.py --json prints the table")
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
