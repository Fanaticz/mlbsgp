"""One skater on file under two names is one log (nhl_fetch_correlations.merge_twins, 12-22): "Nicholas" and "Nick
Robertson", one MoneyPuck id. No network, nothing written. Expected final line: "ALL NHL TWINS CHECKS PASS"
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"), os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp")]
import nhl_fetch_correlations as N  # noqa: E402
import scan  # noqa: E402

BAD = []


def ok(c, what):
    print(("ok   " if c else "FAIL ") + what)
    if not c:
        BAD.append(what)


g = lambda d, tm, src="m": [d, tm, 1, 0, 2, 0, 900, src]  # noqa: E731
P = lambda name, mp, espn, games, grp="F": {"name": name, "grp": grp, "pos": "L", "mp_id": mp, "espn_id": espn, "espn_name": name if espn else None, "games": games}  # noqa: E731
logs = {"aliases": {"nickyrobertson|F": "nicholasrobertson"}, "players": {
    "nicholasrobertson|F": P("Nicholas Robertson", "81", None, [g(20260301, "TOR"), g(20260415, "TOR")]),
    "nickrobertson|F": P("Nick Robertson", 81, "4565275", [g(20260415, "TOR", "e"), g(20261001, "PIT", "e")]),
    "jasonrobertson|F": P("Jason Robertson", "80", "1", [g(20261001, "DAL")]),
    "newguy|F": P("New Guy", None, "2", [g(20261001, "DAL")]), "othernew|F": P("Other New", None, "3", [g(20261001, "DAL")])}}
said = N.merge_twins(logs)
nick = logs["players"].get("nickrobertson|F")
ok("nicholasrobertson|F" not in logs["players"] and nick and nick["espn_id"] == "4565275", "one log, under the name ESPN has")
ok([x[N.D] for x in nick["games"]] == [20260301, 20260415, 20261001], "every game of both, a game in both once, in order")
ok(logs["aliases"] == {"nickyrobertson|F": "nickrobertson", "nicholasrobertson|F": "nickrobertson"}, f"both old spellings lead to it ({logs['aliases']})")
ok(len(logs["players"]) == 4 and len(said) == 1, "skaters with no MoneyPuck id, or their own, are left alone; said once")
ok(N.merge_twins(logs) == [], "again: nothing to do")
find = scan.nhl_find({"players": [{"name": n} for n in ("Nick Robertson", "Jason Robertson", "Matthew Robertson", "Maxim Shabanov")]})
ok((find("Nicholas Robertson") or {}).get("name") == "Nick Robertson" and (find("Maxim V. Shabanov") or {}).get("name") == "Maxim Shabanov",
   "Novig's \"Nicholas Robertson\" and \"Maxim V. Shabanov\" find the merged skaters")
old = scan.nhl_find({"players": [{"name": "Nicholas Robertson"}]})
ok((old("Nicholas Robertson") or {}).get("name") == "Nicholas Robertson", "... and on a data file from before the merge he is still found")
print("\n" + (f"{len(BAD)} NHL TWINS CHECK(S) FAILED" if BAD else "ALL NHL TWINS CHECKS PASS"))
sys.exit(1 if BAD else 0)
