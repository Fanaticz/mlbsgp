#!/usr/bin/env python3
"""The daily data files and a fetch ESPN only half answered (scripts/_write.py guard, late; 12-28).

Runs the real nfl_fetch_correlations.main and nba_fetch_correlations.main on a made-up league, ESPN stood in for, with
the file already on disk: every answer there, then five ways of failing. Each must stop and leave the file as it was.
Then the guard's own rules, a month of NBA games not answered, and the hour the daily job may push. No network; writes
only to a temp folder.
"""
import atexit
import contextlib
import datetime as dt
import hashlib
import io
import json
import os
import random
import re
import shutil
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import _write  # noqa: E402
import nba_fetch_correlations as NBA  # noqa: E402
import nba_fetch_teammates as MATES  # noqa: E402
import nfl_fetch_correlations as NFL  # noqa: E402

os.environ.pop("DATA_ALLOW_SHRINK", None)
FAILS = []


def ok(good, what):
    print(("ok   " if good else "FAIL ") + what)
    if not good:
        FAILS.append(what)


TEAMS = [str(i) for i in range(1, 25)]      # one is about 4% of the league: under what a count of players can see
TMP = tempfile.mkdtemp(prefix="data_guard_")
atexit.register(shutil.rmtree, TMP, True)


def league(sport):
    """{id: (team, position)}: five a team, nine in the NBA (its script has a rule of its own under 100 players)."""
    pos = ["QB", "RB", "WR", "WR", "TE"] if sport == "nfl" else ["G", "G", "G", "F", "F", "F", "F", "C", "C"]
    return {str(int(t) * 100 + i): (t, p) for t in TEAMS for i, p in enumerate(pos)}


def espn(sport, seasons, games, fail):
    P = league(sport)

    def get(sess, url, retries=4):
        if fail(url):
            return None
        if url.endswith("/teams"):
            return {"sports": [{"leagues": [{"teams": [{"team": {"id": t, "abbreviation": "T" + t, "displayName": "Team " + t}} for t in TEAMS]}]}]}
        if "/roster" in url:
            t = url.split("/teams/")[1].split("/")[0]
            his = [i for i in P if P[i][0] == t]
            if sport == "nba":
                return {"athletes": [{"id": i} for i in his]}
            return {"athletes": [{"items": [{"id": i, "displayName": "Player " + i, "position": {"abbreviation": P[i][1]}} for i in his]}]}
        if "athletes?limit" in url:
            return {"items": [{"$ref": f"/athletes/{i}?"} for i in P]}
        if "gamelog" in url:
            i, y = url.split("/athletes/")[1].split("/")[0], int(url.split("season=")[1])
            rnd, ev, es = random.Random(i + str(y)), {}, []
            names = list((NFL.QB_COLS if P[i][1] == "QB" else NFL.COLS).values())
            for k in range(games):
                e = f"{i}{y}{k}"
                ev[e] = {"week": k + 1, "gameDate": f"{y - (sport == 'nba')}-11-{k + 1:02d}T20:00Z", "opponent": {"abbreviation": "OPP", "id": "99"},
                         "homeTeamId": "1", "homeTeamScore": 110 + k, "awayTeamScore": 100 + k, "atVs": "vs", "gameResult": "W"}
                if sport == "nba":
                    es.append({"eventId": e, "stats": [30, "5-9", 0, f"{rnd.randint(0, 4)}-9", 0, "2-2", 0, rnd.randint(1, 12), rnd.randint(1, 9), 1, 1, 0, 0, rnd.randint(8, 30)]})
                else:
                    es.append({"eventId": e, "stats": [str(rnd.randint(16, 40)) if P[i][1] == "QB" else str(rnd.randint(1, 9)) for _ in names]})
            labels = ["MIN", "FG", "FG%", "3PT", "3P%", "FT", "FT%", "REB", "AST", "BLK", "STL", "PF", "TO", "PTS"]
            return {"labels": labels, "names": names, "events": ev, "seasonTypes": [{"displayName": "Regular Season", "categories": [{"events": es}]}]}
        if "/seasons/" in url and "/athletes/" in url:
            i = url.split("/athletes/")[1].split("?")[0]
            return {"displayName": "Player " + i, "position": {"abbreviation": P[i][1]}}
        if "scoreboard" in url:
            return {"events": [], "season": {"year": seasons[-1], "type": 2}, "week": {"number": 16}}
        return None
    return get


def share(url, n):
    """True for about n in 100 of the game logs, the same players every time."""
    return "gamelog" in url and int(hashlib.md5(url.split("/athletes/")[1].split("/")[0].encode()).hexdigest(), 16) % 100 < n


def run(sport, out, fail, env=None):
    M, seasons, games = (NFL, [2024, 2025, 2026], 12) if sport == "nfl" else (NBA, [2025, 2026, 2027], 12)
    M.get_json = espn(sport, seasons, games, fail)
    keep, sys.argv = sys.argv, ["x", "--out", out, "--workers", "2", "--seasons", *map(str, seasons)]
    if env:
        os.environ.update(env)
    try:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            M.main()
        return None
    except SystemExit as e:
        return str(e.code)
    finally:
        sys.argv = keep
        for k in env or {}:
            os.environ.pop(k)


for sport, cur in (("nfl", "2026"), ("nba", "2027")):
    out = os.path.join(TMP, sport + ".json")
    why = run(sport, out, lambda u: False)
    first = open(out).read() if os.path.exists(out) else "{}"
    c = _write.count(json.loads(first))
    ok(why is None and c.get("players", 0) >= 100 and c.get("teams") == len(TEAMS) and c.get(f"season {cur} rows", 0) > 1000,
       f"{sport}: every answer there, the file is written ({c.get('players')} players, {c.get('teams')} teams, {c.get(f'season {cur} rows')} rows this season)")
    ok(run(sport, out, lambda u: False) is None, f"{sport}: the same again the next day goes through")
    ok(run(sport, out, lambda u: share(u, 2)) is None, f"{sport}: a player or two not answered goes through")
    for name, fail in (("95% of the game logs fail", lambda u: share(u, 95)), ("40% of the game logs fail", lambda u: share(u, 40)),
                       ("this season's game logs all fail", lambda u: "gamelog" in u and u.endswith("season=" + cur)),
                       ("one team's roster fails", lambda u: "/teams/3/roster" in u), ("the /teams call fails", lambda u: u.endswith("/teams"))):
        with open(out, "w") as f:
            f.write(first)
        why = run(sport, out, fail)
        ok(why is not None and open(out).read() == first, f"{sport}: {name}: stopped, the file left ({(why or 'WRITTEN')[:110]})")
    ok(run(sport, out, lambda u: share(u, 40), {"DATA_ALLOW_SHRINK": "1"}) is None and open(out).read() != first, f"{sport}: DATA_ALLOW_SHRINK=1 writes a smaller file")

# the guard's own rules
P = lambda n, by, teams=30: {"seasons": sorted(int(s) for s in by), "players": [   # noqa: E731
    {"team_id": str(i % teams), "games_by_season": dict(by)} for i in range(n)]}
old = P(600, {"2025": 70, "2026": 70, "2027": 30})
ok(not _write.shrunk(old, P(580, {"2025": 70, "2026": 70, "2027": 31})), "20 players of 600 cut: written")
ok(not _write.shrunk(old, P(540, {"2026": 75, "2027": 34, "2028": 1})), "a new season in and the oldest out: written")
ok(any("season 2027" in w for w in _write.shrunk(old, P(540, {"2026": 75, "2027": 0, "2028": 1}))), "a new season in, but last season's games gone: not written")
ok(any("teams" in w for w in _write.shrunk(old, P(600, {"2025": 70, "2026": 70, "2027": 30}, 29))), "one team gone: not written")
ok(_write.bad_number({"a": [{"r": float("nan")}]}) and _write.bad_number({"r": 1.2}) and not _write.bad_number({"r": -0.99, "sd": 17.8, "x": None}), "a NaN or an r past 1 is seen")
f = os.path.join(TMP, "one.json")
json.dump(old, open(f, "w"))
try:
    _write.guard(f, dict(old, shrinkage={"r": float("nan")}))
    ok(False, "a NaN stops the script")
except SystemExit as e:
    ok("left as it was" in str(e.code), "a NaN stops the script")

# every file the daily job writes is its own yesterday: the guard has nothing to say, and finds something to count
for n in ("nba_correlations", "nba_teammate_logs", "nba_teammate_correlations", "nba_line_correlations", "nfl_correlations", "nfl_stack_correlations",
          "nfl_mate_correlations", "nhl_correlations", "nhl_line_correlations", "nhl_teammate_correlations", "nhl_shift_shares", "nhl_game_logs"):
    d = json.load(open(os.path.join(ROOT, "public", "data", n + ".json"), encoding="utf-8"))
    ok(bool(_write.count(d)) and not _write.shrunk(d, d) and not _write.bad_number(d) and bool(_write.shrunk(d, {})), f"{n}: counted ({len(_write.count(d))} counts)")

# a month of NBA games ESPN did not answer for
today = dt.date.today()
season = today.year + (today.month >= 10)
past = f"{season - 1}10"


def months(gone):
    def get(sess, url, retries=4):
        m = re.search(r"dates=(\d{6})", url).group(1)
        return None if gone(m) else {"events": [{"id": m, "season": {"year": season, "type": 2}, "status": {"type": {"completed": True}}}]}
    return get


later = lambda m: m > today.strftime("%Y%m")   # noqa: E731
MATES.get_json = months(later)
ok(past in MATES.season_event_ids(None, season), "NBA games: a month still to come with no answer is no fault")
MATES.get_json = months(lambda m: m == past)
try:
    MATES.season_event_ids(None, season)
    ok(False, "NBA games: a past month with no answer stops the script")
except SystemExit as e:
    ok("did not answer" in str(e.code), "NBA games: a past month with no answer stops the script")

# the hour of the push
at = lambda h, m=0, d=28: dt.datetime(2026, 12, d, h, m, tzinfo=dt.timezone.utc)   # noqa: E731
ok(_write.late("schedule", at(14, 59), at(14, d=27)) is None, "scheduled, 14:59 UTC: pushed")
ok("not pushed" in (_write.late("schedule", at(17, 42), at(14, d=27)) or ""), "scheduled, 17:42 UTC on day-old data: not pushed")
ok(_write.late("schedule", at(17, 42), at(14, d=26)) is None, "scheduled, 17:42 UTC on data over two days old: pushed")
ok(_write.late("workflow_dispatch", at(17, 42), at(14, d=27)) is None, "started by hand: pushed at any hour")
W = open(os.path.join(ROOT, ".github", "workflows", "refresh-data.yml"), encoding="utf-8").read()
cron = re.search(r'cron: "(\d+) (\d+) \* \* \*"', W)
mins = int(cron.group(2)) * 60 + int(cron.group(1))
ok(6 * 60 <= mins and mins + 407 + 31 < _write.LATE_UTC * 60, "the workflow's hour: after the last games, and done before 15:00 UTC even as late as GitHub has been (6 h 47 min, a 31 min run)")
gate, push = W.find("python scripts/_write.py late"), W.find("id: push")
ok(0 < gate < push and "continue-on-error" not in W[W.rfind("- name:", 0, gate):push], "the workflow asks before it pushes, and a no stops the push")

import nhl_fetch_correlations as NHL  # noqa: E402
ok(NHL.days_since("20261229", 20270101) == 3 and NHL.days_since("20261220", 20261228) == 8, "NHL shift charts: days are counted over a new month and year")

print("PASS" if not FAILS else f"FAIL: {len(FAILS)}")
sys.exit(1 if FAILS else 0)
