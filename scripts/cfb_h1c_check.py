#!/usr/bin/env python3
"""A team's first-half spread with a game team total on Novig's CFB and CBB boards (scan.CFB_H1C, kind "h1c"; Max, 12-21,
a Novig slip of 1H WMU +7.5 with Western Michigan's team total Over 21.5: "Add builds to cfb", "Novig", then "Add it to
cbb too"). The four shapes measured in each sport's line correlations file, made on Novig's board at the file's r, and
not on another book's.
No network, no key.

  python3 scripts/cfb_h1c_check.py      # last line: ALL CFB H1C CHECKS PASS
"""
import argparse
import json
import os
import sys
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


# 1. the data: all four shapes measured, every one above r 0
T = json.load(open(scan.CFB_LINES))
S = T["shapes"]
check(all(sh in S and S[sh]["all"]["n"] > 7000 for sh in scan.CFB_H1C), "the four shapes measured, each on 7,000+ FBS games")
check(all(S[sh]["all"]["r"] > 0 for sh in scan.CFB_H1C if sh in S),
      "each above r 0: " + ", ".join(f"{sh} {S[sh]['all']['r']:+.3f}" for sh in scan.CFB_H1C if sh in S))

# 2. Novig's board: Western Michigan @ Texas State, the slip's lines
START = int((time.time() + 30 * 3600) * 1000)


def mkt(typ, strike, a, b, desc="Western Michigan @ Texas State"):
    return {"marketType": typ, "eventId": "E1", "description": desc, "strike": strike, "startsTs": START, "volume": 100,
            "outcomes": [{"outcomeId": f"{typ}-{strike}-{a[0]}", "name": a[0], "subjectId": a[2], "bid": {"price": a[1], "qty": 900}},
                         {"outcomeId": f"{typ}-{strike}-{b[0]}", "name": b[0], "subjectId": b[2], "bid": {"price": b[1], "qty": 900}}]}


ITEMS = [mkt("MONEY", 0, ("Texas State", 0.80, "s1"), ("Western Michigan", 0.18, "s2")),
         mkt("SPREAD", 11.5, ("Texas State -11.5", 0.49, "s1"), ("Western Michigan +11.5", 0.49, "s2")),
         mkt("SPREAD_1H", 7.5, ("Texas State -7.5", 0.46, "s1"), ("Western Michigan +7.5", 0.52, "s2")),
         mkt("TOTAL", 54.5, ("Over 54.5", 0.49, None), ("Under 54.5", 0.49, None)),
         mkt("TOTAL_1H", 27.5, ("Over 27.5", 0.49, None), ("Under 27.5", 0.49, None)),
         mkt("TEAM_TOTAL", 33.5, ("Over", 0.49, "s1"), ("Under", 0.49, "s1"), "Texas State 33.5 TEAM_TOTAL"),
         mkt("TEAM_TOTAL", 21.5, ("Over", 0.50, "s2"), ("Under", 0.48, "s2"), "Western Michigan 21.5 TEAM_TOTAL")]
scan.novig.catalog = lambda q: [dict(m) for m in ITEMS]
scan.college_feed = lambda a, sport="cbb": None
a = argparse.Namespace(league="cfb", max_spread=0.05, alts=False, max=0)
rows, _ = scan.cfb_candidates(a)
h1c = {c["shape"]: c for c in rows if c["kind"] == "h1c"}
check(set(h1c) == set(scan.CFB_H1C), f"Novig's board: the four slips ({len(h1c)} of {len(rows)})")
c = h1c.get("dog_1h_cover+dog_tt_over") or {}
check(c and [L["text"] for L in c["legs"]] == ["1H Western Michigan +7.5", "Western Michigan team total Over 21.5"],
      f"Max's slip: {c.get('label')}")
want = scan.cbb_r(T, "dog_1h_cover+dog_tt_over", 11.5)
check(c and want and abs(c["r"] - want["r"]) < 1e-9 and abs(c["j"] - scan.sgp.joint(c["r"], *[L["p"] for L in c["legs"]])) < 1e-12,
      f"at the file's r ({c.get('r', 0):+.3f}), the joint the copula's on the two legs' fair chances")
check("h1c" not in scan.COLLEGE_DROP.get(("novig", "cfb"), ()) and any(c["kind"] == "half" for c in rows),
      "not dropped with the full-game team-total pairs (COLLEGE_DROP); the board's other slips still made")

# 3. another book's board (listed given): none of these
rows2, _ = scan.cfb_candidates(a, listed=lambda name, ms: (lambda L: True))
check(rows2 and not any(c["kind"] == "h1c" for c in rows2), "another book's CFB board builds none (Novig only)")

# 4. college basketball (Max, 12-21: "Add it to cbb too"): the same four on Novig's CBB board, at the CBB file's r
TB = json.load(open(scan.CBB_LINES))
SB = TB["shapes"]
check(all(sh in SB and SB[sh]["all"]["n"] > 15000 for sh in scan.CFB_H1C), "CBB: the four shapes measured, each on 15,000+ games")
check(all(SB[sh]["all"]["r"] > 0 for sh in scan.CFB_H1C if sh in SB),
      "CBB: each above r 0: " + ", ".join(f"{sh} {SB[sh]['all']['r']:+.3f}" for sh in scan.CFB_H1C if sh in SB))
ITEMS[:] = [mkt("MONEY", 0, ("Duke", 0.80, "s1"), ("Wake Forest", 0.18, "s2"), "Wake Forest @ Duke"),
            mkt("SPREAD", 8.5, ("Duke -8.5", 0.49, "s1"), ("Wake Forest +8.5", 0.49, "s2"), "Wake Forest @ Duke"),
            mkt("SPREAD_1H", 4.5, ("Duke -4.5", 0.49, "s1"), ("Wake Forest +4.5", 0.49, "s2"), "Wake Forest @ Duke"),
            mkt("TOTAL", 148.5, ("Over 148.5", 0.49, None), ("Under 148.5", 0.49, None), "Wake Forest @ Duke"),
            mkt("TOTAL_1H", 69.5, ("Over 69.5", 0.49, None), ("Under 69.5", 0.49, None), "Wake Forest @ Duke"),
            mkt("TEAM_TOTAL", 78.5, ("Over", 0.49, "s1"), ("Under", 0.49, "s1"), "Duke 78.5 TEAM_TOTAL"),
            mkt("TEAM_TOTAL", 69.5, ("Over", 0.49, "s2"), ("Under", 0.49, "s2"), "Wake Forest 69.5 TEAM_TOTAL")]
b = argparse.Namespace(league="cbb", max_spread=0.05, alts=False, max=0)
rows3, _ = scan.cfb_candidates(b)
cbb = {c["shape"]: c for c in rows3 if c["kind"] == "h1c"}
check(set(cbb) == set(scan.CFB_H1C), f"Novig's CBB board: the four slips ({len(cbb)} of {len(rows3)})")
c = cbb.get("dog_1h_cover+dog_tt_over") or {}
want = scan.cbb_r(TB, "dog_1h_cover+dog_tt_over", 8.5)
check(c and [L["text"] for L in c["legs"]] == ["1H Wake Forest +4.5", "Wake Forest team total Over 69.5"]
      and want and abs(c["r"] - want["r"]) < 1e-9 and abs(c["j"] - scan.sgp.joint(c["r"], *[L["p"] for L in c["legs"]])) < 1e-12,
      f"{c.get('label')} at the CBB file's r ({c.get('r', 0):+.3f})")
rows4, _ = scan.cfb_candidates(b, listed=lambda name, ms: (lambda L: True))
check(rows4 and not any(c["kind"] == "h1c" for c in rows4), "another book's CBB board builds none (Novig only)")

print("\nALL CFB H1C CHECKS PASS" if not bad else f"\n{len(bad)} FAILED")
sys.exit(1 if bad else 0)
