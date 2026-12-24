#!/usr/bin/env python3
"""The one naming (names.json, names.py, names.js; docs/naming_plan.md). No network, a few seconds.
  1. Python and JavaScript give the same answer to the same question: ids, their parts, players, the old codes.
  2. Every stat code the scanners' and the server's own tables use today has a name, and the old codes that are one
     thing ("over" and "tot") come to one name; two things ("h1ml", a tie no bet; "h1win", a tie loses) do not.
  3. A name's match key is the one novig.norm and scan.NHL_ALIAS give today, for every name in the players' data files.
Expected final line: "ALL NAMES CHECKS PASS"
"""
import glob
import json
import os
import re
import subprocess
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import builds  # noqa: E402
import names as N  # noqa: E402
import novig  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import scan_polymarket as P  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    fails += not c
    print(("ok   " if c else "FAIL ") + what)


# ---- the names in the repo's own data files
found = set()


def walk(x):
    if isinstance(x, dict):
        for k, v in x.items():
            if k in ("player", "name") and isinstance(v, str):
                found.add(v)
            walk(v)
    elif isinstance(x, list):
        for v in x:
            walk(v)


for f in glob.glob(os.path.join(ROOT, "public", "data", "*.json")):
    if os.path.getsize(f) < 30e6:
        try:
            walk(json.load(open(f, encoding="utf-8")))
        except ValueError:
            pass
people = sorted(n for n in found if " " in n and len(n) < 40)[:20000]
people += ["Nikola Jokić", "P.J. Washington", "Karl-Anthony Towns", "De'Aaron Fox", "Ollie Gordon II", "Kevin Concepcion", "KC Concepcion Jr.", "J.Michael Sturdivant", "J Michael Sturdivant"]
ids = ["nba:2026-12-25-SAS-NYK/team_total/1h/NYK/52.5", "nba:2026-12-25-SAS-NYK/moneyline/full/-/-", "nfl:2026-12-24-HOU-PHI/spread/full/PHI/-7",
       "nba:2026-12-25-SAS-NYK/player_threes/full/karl-anthony towns/2.5", "nba:2026-12-25-SAS-NYK/pts/full/-/2.5", "nba|x|pts|2.5", ""]
codes = {"nba": set(scan.STATS) | set(builds.NEST_SERIES.values()) | set(builds.DD_SERIES.values()) | set(builds.STOCK_SERIES.values()) | set(json.load(open(os.path.join(ROOT, ".claude/skills/nba-sgp-fv/line_key.json")))["kinds"]) | set(builds.LINE_SERIES.values()) | {"q1tot"},
         "nfl": set(scan.NFL_STATS) | set(K.NFL_Q1_SERIES.values()) | set(P.Q1_TYPES.values()) | set(scan.LINE_TYPES), "nhl": set(scan.NHL_STATS) | set(builds.NHL_FEED_SERIES.values()) | {"saves"},
         "cbb": set(K.CBB_SERIES.values()) | {"race"}, "cfb": set(K.CFB_SERIES.values())}
q = {"ids": ids, "people": people, "codes": [[c, lg] for lg, s in codes.items() for c in sorted(s)] + [["zzz", "nba"], ["yds", "nba"]], "days": [1798218300000, 1798247700000]}
js = subprocess.run(["node", "-e", """
const N=require('./names.js');let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const q=JSON.parse(s);
console.log(JSON.stringify({ids:q.ids.map(N.parse),people:q.people.map(n=>[N.playerId(n),N.playerKey(n),N.playerKey(n,'nhl')]),codes:q.codes.map(c=>N.fromOld(c[0],c[1])),days:q.days.map(N.day),
line:N.lineId('nba','2026-12-25','SAS','NYK','spread','full','SAS',-5.5)}))})"""], cwd=ROOT, input=json.dumps(q), capture_output=True, text=True)
j = json.loads(js.stdout or "{}")
ok(bool(j), "names.js answers" + ("" if j else ": " + js.stderr[-300:]))

# ---- 1
py = {"ids": [N.parse(i) for i in ids], "people": [[N.player_id(n), N.player_key(n), N.player_key(n, "nhl")] for n in people],
      "codes": [list(x) if x else None for x in (N.from_old(c, lg) for c, lg in q["codes"])], "days": [N.day(d) for d in q["days"]],
      "line": N.line_id("nba", "2026-12-25", "SAS", "NYK", "spread", "full", "SAS", -5.5)}
for k in py:
    ok(py[k] == j.get(k), f"Python and JavaScript agree: {k}" + (f" ({len(py[k])})" if isinstance(py[k], list) else ""))
back = [N.line_id(d["league"], d["date"], d["away"], d["home"], d["type"], d["period"], d["subject"], d["line"]) for d in py["ids"] if d]
ok(back == ids[:4], "an id taken apart and made again is the same id; what is not one is refused")
try:
    N.line_id("nba", "2026-12-25", "SAS", "NYK", "spread", "full", "NYK", 5.5)
    ok(False, "a spread under the team getting the points is refused")
except ValueError:
    ok(True, "a spread under the team getting the points is refused")

# ---- 2
none = [f"{lg} {c}" for lg, s in codes.items() for c in sorted(s) if not N.from_old(c, lg)]
ok(not none, f"every stat code in use has a name ({sum(map(len, codes.values()))} codes" + (f"; none for: {', '.join(none)})" if none else ")"))
F = N.from_old
ok(F("over", "nba") == F("tot", "nba") == ("total", "full") and F("ml", "nba") == F("win", "nba") and F("q1cov", "nfl") == F("q1cover", "nfl") == ("spread", "1q"), "two codes for one thing come to one name")
ok(F("h1ml", "nba") == ("moneyline", "1h") and F("h1win", "nba") == ("moneyline_3way", "1h"), "a first half's two-way and three-way winner stay two names")
ok(F("blk", "nba")[0] == "player_blocks" and F("blk", "nhl")[0] == "player_blocked_shots", "one code for two things comes to two names")

# ---- 3
bad = [n for n in people if N.player_key(n) != novig.norm(n)]
ok(len(people) > 500 and not bad, f"a name is matched as it is today ({len(people)} names" + (f"; not: {bad[:8]})" if bad else ")"))
bad = [n for n in people if N.player_key(n, "nhl") != scan.NHL_ALIAS.get(novig.norm(n), novig.norm(n))]
ok(not bad, "and an NHL one" + (f" (not: {bad[:8]})" if bad else ""))
print("ALL NAMES CHECKS PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
