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
    ("three", "Three of his own", "three of his points, rebounds, assists and threes; 10+ rebounds and assists with points", "main points line 19.5 or higher, and the stars"),
    ("mates", "Top teammates", "each team's two top scorers, Over + Over", "two a team"),
    ("feed", "Passer + scorer", "a passer's assists with the points of the teammate he feeds, Over + Over", "1.5+ assists a game to him"),
    ("stk", "Steals + blocks", "steals, blocks or both with another of his stats", "players with a steals or blocks line"),
    ("game", "Game lines", "team totals, the game total, the spread and the moneyline with each other", "every game"),
    ("star_spread", "Best player + spread", "a team's best player's points or PRA with his team's spread", "each team's top scorer"),
    ("star_total", "Best players + total", "the best players' points or PRA with the game total or their team's total", "each team's top two scorers"),
)
IDS = tuple(b[0] for b in BUILDS)
NAME = {b[0]: b[1] for b in BUILDS}

# What a book can't build, and why (the page says so).
CANT = {
    "novig": {"combined": "Novig won't combine a stat with a combined stat it is part of",
              "dd": "Novig won't quote a slip with a double-double in it (400 Invalid parlay combination, 11-30)",
              "nhl_own_pts": "Novig won't quote an NHL skater's points with another of his stats (Invalid parlay combination, 11-12)"},
    # (12-4: its NBA scan builds Points + 3s, pairs, combined stats, teammates and game lines; the rest are to come)
    "prophetx": {b: "not built on ProphetX yet" for b in ("dd", "three", "stk", "star_spread", "star_total", "feed")},
    "kalshi": {},
    "polymarket": {"feed": "not built on Polymarket yet"},   # (Max, 12-7: Novig and Kalshi)
}

# The points floor: no slip on a player whose chance of this many points or more is under --pts-floor (30%). The line
# is each book's lowest points line that every player has (Max, 12-8: "for Novig, we can remove the 10 floor. Maybe 7.
# Same for PX. You can't on poly and Kalshi": their lowest points milestone is 10+).
PTS_FLOOR_LINE = {"novig": 6.5, "prophetx": 6.5, "kalshi": 9.5, "polymarket": 9.5}

# The books whose NBA builds are cut at each board's --max (a weekly allowance of new combos): Kalshi's and
# Polymarket's. Novig and ProphetX ask every slip built (Max, 12-8: "I don't want to lose any combos. Just might have
# to limit builds on poly").
CAPPED = ("kalshi", "polymarket")

# Three of his own for these players whatever their points line (the Novig board's stars list, 11-12; Max, 12-8: "Add
# the stars back in"), beside everyone whose main points line is --tri-pts (19.5) or more.
STARS = ("Luka Doncic", "Stephen Curry", "Victor Wembanyama", "Shai Gilgeous-Alexander", "Ty Jerome",
         "Jayson Tatum", "Nikola Jokic")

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
    "novig": {b: "Novig refuses one player's Under + Under" for b in ONE_PLAYER},
    "kalshi": {},
    "prophetx": {},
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
# spread, the top two for the total.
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
COMBINED_STATS = {"pra", "pr", "pa", "ra"}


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


def best_players(lines, n):
    """{team: [player id, ...]}: each team's n highest points lines tonight. lines: [(team, player id, points line)]."""
    by = {}
    for team, pid, ln in lines:
        if team and ln is not None:
            by.setdefault(team, []).append((ln, pid))
    return {t: [pid for _, pid in sorted(v, key=lambda x: -x[0])[:n]] for t, v in by.items()}


# One queue a book, best expected value first (Max, 12-4: "One queue, best EV first"; Polymarket: "Well prob have to
# skip some for poly. I only have 3k right now"). Each scan writes what each slip it priced paid against its fair
# value (EV); the next scan ranks every slip of every build by that, so a slip that was +EV is asked again first, and
# a build that keeps coming up short sinks on that book by itself. A slip never asked takes its build's average on
# the book (0 when the build has no record yet, so new slips come ahead of known losers). The scan asks the best
# `cap`, of which at most `new_max` never asked before: on Kalshi and Polymarket a new slip makes a new combo, and
# combos are what each account is allowed a week (Kalshi 5,000 a key, Polymarket 3,000).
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


def save_ev(book, rows):
    """This scan's priced slips (each with key, ev and its build) over the ones before; written whole and renamed."""
    import json
    import os
    import time
    got = {c["key"]: [time.time(), round(float(c["ev"]), 4), track(c)] for c in rows if c.get("key") and isinstance(c.get("ev"), (int, float))}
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


def rank(book, cands, cap=0, new_max=None, seen=None):
    """The slips to ask, best expected value first: at most cap (0: all), of which at most new_max (None: no limit)
    never asked on this book. Every slip is tagged with its build. seen: load_ev's answer (read here when None).
    Returns (the slips kept, {build: [kept, built]})."""
    seen = load_ev(book) if seen is None else seen
    by_build = {}
    for k, v in seen.items():
        by_build.setdefault(v[2], []).append(v[1])
    mean = {b: sum(v) / len(v) for b, v in by_build.items()}

    lift = lambda c: (c.get("j") or 0) / max(1e-9, (c.get("legs_x") and 1 / c["legs_x"]) or 1)   # noqa: E731  the slip's chance over unrelated legs
    # Never-asked slips take turns across builds (each build's highest lift first, then each one's second...), so a
    # build with no record yet gets asked and earns one; by lift alone a low-r build (the best players with a line)
    # would never come up.
    turn, n_new = {}, {}
    for c in sorted(cands, key=lift, reverse=True):
        if c.get("key") not in seen:
            b = track(c)
            turn[id(c)] = n_new.get(b, 0)
            n_new[b] = turn[id(c)] + 1

    def value(c):
        b = track(c)
        v = seen.get(c.get("key"))
        return (v[1], 0, lift(c)) if v else (mean.get(b, 0.0), -turn[id(c)], lift(c))
    order = sorted(cands, key=value, reverse=True)
    out, new = [], 0
    for c in order:
        if cap and len(out) >= cap:
            break
        if c.get("key") not in seen:
            if new_max is not None and new >= new_max:
                continue
            new += 1
        out.append(c)
    counts = {}
    for c in cands:
        counts.setdefault(c["build"], [0, 0])[1] += 1
    for c in out:
        counts[c["build"]][0] += 1
    return out, counts


def _check():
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
    ok(len(IDS) == 11 and len(set(IDS)) == 11, "eleven builds, each once")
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
    ok("feed" in CANT["prophetx"] and "feed" in CANT["polymarket"] and "feed" not in CANT["novig"] and "feed" not in CANT["kalshi"],
       "Passer + scorer on Novig and Kalshi only")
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
    ok(not under_ok(pts3, "novig") and under_ok(mates, "novig"), "Unders on Novig: two players' legs, not one player's")
    ok(not any(under_ok(c, "polymarket") for c in (pts3, mates)), "no Unders on Polymarket yet")
    ok(not under_ok({"legs": [O("dd"), O("pts")], "kind": "dd"}, "kalshi"), "no double-double Unders")
    ok(not under_ok({"legs": [O("pts"), O("pra")], "kind": "nest"}, "kalshi"), "no combined-stat Unders")
    ok(not under_ok({"legs": [O("stl"), O("pts")]}, "kalshi"), "no steals + blocks Unders")
    ok(not under_ok({"legs": [O("pts"), O("cover")]}, "kalshi"), "no best player + line Unders (that build has its own)")
    ok(not under_ok({"legs": [O("pts"), O("tpm", **{"from": 22.5})]}, "kalshi"), "no Under of a leg moved off another line")
    ok(not under_ok({"legs": [O("pts"), O("reb")], "dd_held": "held"}, "kalshi"), "no Under of a 10+ leg held to the double-double")
    ok(not under_ok({"legs": [O("pts"), dict(O("reb"), side="under")]}, "kalshi"), "an Over + Under slip is not flipped")
    ok(not under_ok({"legs": [O("pts"), O("tpm")], "forced": True}, "novig"), "a forced slip is not flipped")
    ok(under_ok({"legs": [O("pts"), O("reb"), O("ast")]}, "kalshi"), "three of his own on Kalshi")
    ok(track(pts3) == "pts3" and track(dict(pts3, under=True)) == "pts3:u", "the queue keeps the Unders' record apart")
    kept, n = rank("test", [{"key": "u", "legs": [O("pts"), O("tpm")], "under": True, "j": 0.3, "legs_x": 4},
                            {"key": "o", "legs": [O("pts"), O("tpm")], "j": 0.3, "legs_x": 4}], seen={"x": [0, -0.2, "pts3"]})
    ok([c["key"] for c in kept] == ["u", "o"], "a losing Points + 3s record doesn't sink its Unders (no record: 0)")
    print(f"{bad} NBA BUILDS CHECK(S) FAILED" if bad else "ALL NBA BUILDS CHECKS PASS")
    return bad


if __name__ == "__main__":
    if "--check" in sys.argv:
        sys.exit(1 if _check() else 0)
    for i, name, legs, who in BUILDS:
        print(f"{i:12s} {name:22s} {legs}  ({who})")
