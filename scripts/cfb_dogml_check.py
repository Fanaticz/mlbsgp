#!/usr/bin/env python3
"""College football's underdog moneyline with the game Under (scan.cfb_candidates, kind "dogml"): the pair, the pair on
the alt Under and the three legs with the underdog's own total Over, each at the r's cfb_line_correlations.json measures
(12-22; until then the board's score model's, about 8% high on the pair and 15% on the three). The row carries what a
refresh needs. Every book's CFB board but Novig's own builds them (COLLEGE_DROP); no CBB board does.
No network, no key.

  python3 scripts/cfb_dogml_check.py      # last line: ALL CFB DOG ML CHECKS PASS
"""
import argparse
import copy
import json
import os
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
os.environ.setdefault("NOVIG_QUOTE_CACHE", "0")
import scan  # noqa: E402

bad = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        bad.append(what)


START = int((time.time() + 30 * 3600) * 1000)


def mkt(typ, strike, a, b, desc="Western Michigan @ Texas State"):
    return {"marketType": typ, "eventId": "E1", "description": desc, "strike": strike, "startsTs": START, "volume": 100,
            "outcomes": [{"outcomeId": f"{typ}-{strike}-{a[0]}", "name": a[0], "subjectId": a[2], "bid": {"price": a[1], "qty": 900}},
                         {"outcomeId": f"{typ}-{strike}-{b[0]}", "name": b[0], "subjectId": b[2], "bid": {"price": b[1], "qty": 900}}]}


ITEMS = [mkt("MONEY", 0, ("Texas State", 0.80, "s1"), ("Western Michigan", 0.18, "s2")),
         mkt("SPREAD", 11.5, ("Texas State -11.5", 0.49, "s1"), ("Western Michigan +11.5", 0.49, "s2")),
         mkt("SPREAD_1H", 7.5, ("Texas State -7.5", 0.46, "s1"), ("Western Michigan +7.5", 0.52, "s2")),
         mkt("TOTAL", 54.5, ("Over 54.5", 0.49, None), ("Under 54.5", 0.49, None)),
         mkt("TOTAL", 49.5, ("Over 49.5", 0.67, None), ("Under 49.5", 0.31, None)),
         mkt("TOTAL_1H", 27.5, ("Over 27.5", 0.49, None), ("Under 27.5", 0.49, None)),
         mkt("TEAM_TOTAL", 33.5, ("Over", 0.49, "s1"), ("Under", 0.49, "s1"), "Texas State 33.5 TEAM_TOTAL"),
         mkt("TEAM_TOTAL", 21.5, ("Over", 0.50, "s2"), ("Under", 0.48, "s2"), "Western Michigan 21.5 TEAM_TOTAL")]
scan.novig.catalog = lambda q: [dict(m) for m in ITEMS]
scan.college_feed = lambda a, sport="cbb": None
T = json.load(open(scan.CFB_LINES))
scan.CFB_MAX_FAIR = 5000   # (the board asks nothing past +500, which leaves out most of these: off here, to see the numbers)
a = argparse.Namespace(league="cfb", max_spread=0.05, alts=False, max=0)
every = lambda name, ms: (lambda L: True)   # noqa: E731  another book's board, every line listed
rows, _ = scan.cfb_candidates(a, listed=every)
dog = [c for c in rows if c["kind"] == "dogml"]
pairs, tris = [c for c in dog if len(c["legs"]) == 2], [c for c in dog if len(c["legs"]) == 3]
check(len(pairs) == 2 and len(tris) == 1, f"three slips a game: {[c['label'] for c in dog]}")

# 1. the pair, main line and alt: the file's r
r = scan.cbb_r(T, "dog_ml+under", 11.5)["r"]
for c in pairs:
    ps = [L["p"] for L in c["legs"]]
    check(c["shape"] == "dog_ml+under" and abs(c["r"] - r) < 1e-9 and abs(c["j"] - scan.sgp.joint(r, *ps)) < 1e-9 and c.get("games", 0) > 7000,
          f"{c['label']}: r {c['r']:+.3f}, the file's {r:+.3f}; joint {c['j']:.4f}")

# 2. the three: the three pairs' own r's (the last, his total Over with the game Under, is dog_tt_over+over turned)
c = tris[0]
want = [r, scan.cbb_r(T, "dog_ml+dog_tt_over", 11.5)["r"], -scan.cbb_r(T, "dog_tt_over+over", 11.5)["r"]]
ps = [L["p"] for L in c["legs"]]
check(c["shape"] == "dog_ml+under+dog_tt_over" and c.get("rs") == [round(x, 3) for x in want], f"{c['label']}: its three pair r's {c.get('rs')}")
check(c.get("rs") and abs(c["j"] - scan.tri_safe(ps, want) * c["tri_fix"]) < 1e-9 and c["tri_fix"] == ((T["triples"].get(c["shape"]) or {}).get("fix") or 1.0),
      f"... its joint {c['j']:.4f} the copula's on them (fix {c.get('tri_fix')}: 1 until the file measures the three)")
check(c["j"] < min(p["j"] for p in pairs if p["legs"][1]["line"] == 54.5), "... under the pair's without the third leg")

# 3. a refresh at moved legs prices it the same way (scan.refair)
new = copy.deepcopy(c)
where = {}
for m in ITEMS:
    for i, o in enumerate(m["outcomes"]):
        where[o["outcomeId"]] = (m, i)
moved = copy.deepcopy(where)
m, i = moved[c["legs"][0]["id"]]
m["outcomes"][i]["bid"]["price"], m["outcomes"][1 - i]["bid"]["price"] = 0.22, 0.76
check(scan.refair(new, "cfb", 0.05, where=moved) is None and new["legs"][0]["p"] > c["legs"][0]["p"] + 0.02
      and c.get("rs") and abs(new["j"] - scan.tri_safe([L["p"] for L in new["legs"]], c["rs"]) * c["tri_fix"]) < 1e-9,
      f"the moneyline moved to {new['legs'][0]['p']:.3f}: the joint {new['j']:.4f}, on the same r's")

# 4. Novig's own CFB board and the CBB boards make none
check(not any(x["kind"] == "dogml" for x in scan.cfb_candidates(a)[0]), "Novig's own CFB board: none (COLLEGE_DROP)")
b = argparse.Namespace(league="cbb", max_spread=0.05, alts=False, max=0)
check(not any(x["kind"] == "dogml" for x in scan.cfb_candidates(b, listed=every)[0]), "a CBB board: none")

# 5. a file without the pairs: the board's score model, as before
with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
    json.dump(dict(T, shapes={k: v for k, v in T["shapes"].items() if "_ml" not in k}), f)
scan.CFB_LINES = f.name
old = [x for x in scan.cfb_candidates(a, listed=every)[0] if x["kind"] == "dogml"]
os.remove(f.name)
check(len(old) == 3 and all(x["j"] > y["j"] for x, y in zip(old, dog)) and not any(x.get("rs") for x in old),
      "with none measured, the score model's, each higher than the measured one: "
      + ", ".join(f"{x['j']:.4f} -> {y['j']:.4f} ({y['j'] / x['j'] - 1:+.1%})" for x, y in zip(old, dog)))

print("ALL CFB DOG ML CHECKS PASS" if not bad else f"{len(bad)} FAILED")
sys.exit(1 if bad else 0)
