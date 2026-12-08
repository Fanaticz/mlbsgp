#!/usr/bin/env python3
"""The 12-8 correlation audit's changes (CHANGES.md "Correlation audit"): the NBA three-leg cut by where the legs
sit (scan.nba_tri_fix), the stackline cut by the receiver (scan.stackline_fix), the NFL position r's at the boards'
cuts (scan.nfl_r, nfl_pos_r) and the interceptions floor on the position. No network, no key."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import scan  # noqa: E402

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


near = lambda x, y, e=1e-9: abs(x - y) <= e   # noqa: E731
ok(near(scan.nba_tri_fix([0.5, 0.55, 0.6]), scan.TRI_FIX), "NBA trio at main lines: TRI_FIX 0.96")
ok(near(scan.nba_tri_fix([0.3, 0.3, 0.3]), 0.91), "NBA trio, three legs at 30%: 0.91")
ok(near(scan.nba_tri_fix([0.2, 0.2, 0.2]), 0.91), "never below 0.91")
ok(near(scan.nba_tri_fix([0.4, 0.4, 0.4]), 0.935), "halfway: 0.935")
ok(near(scan.row_tri_fix({"tri_line": 1, "tri_fix": 0.96}, [0.3] * 3, 0.96), 0.91), "a refreshed Over trio: by its legs now")
ok(near(scan.row_tri_fix({"tri_fix": 0.96}, [0.3] * 3, 0.95), 0.96), "a row without tri_line keeps the number it carries")
ok(near(scan.row_tri_fix({}, [0.3] * 3, 0.95), 0.95), "else the default")
ok(scan.stackline_fix({"group": "WR"}) == 1.0 and scan.stackline_fix({"group": "TE"}) == 0.97
   and scan.stackline_fix({"group": "RB"}) == scan.STACKLINE_FIX, "stackline cut: WR 1.00, TE 0.97, else 0.95")

prior = scan.nfl_prior("TE", "yds_td")
te = {"group": "TE", "yds_td": {"shrunk": {"r": (prior or 0.4) + 0.02}}}
ok(prior is not None and near(scan.nfl_r(te, "yds", "td"), 0.323 + 0.02, 1e-6), "TE yards + TD: the position 0.323, his own lean kept")
qp = scan.nfl_prior("QB", "pyds_ptd")
qb = {"group": "QB", "pyds_ptd": {"shrunk": {"r": qp}}, "ptd_int": {"shrunk": {"r": scan.nfl_prior("QB", "ptd_int")}},
      "cmp_int": {"shrunk": {"r": 0.16}}}
ok(near(scan.nfl_r(qb, "pyds", "ptd", 1.5), 0.435, 1e-6) and near(scan.nfl_r(qb, "pyds", "ptd", 2.5), 0.462, 1e-6),
   "passing yards + passing TDs by the TD line: 0.435 at 2+, 0.462 at 3+")
ok(near(scan.nfl_r(qb, "pyds", "ptd"), 0.435, 1e-6), "no TD line given: the 2+ value")
ok(near(scan.nfl_r(qb, "ptd", "int", 2.5), -0.147, 1e-6), "3+ passing TDs with interceptions: -0.147")
ok(abs(scan.nfl_pos_r(qb, "cmp", "int")) < 0.15, "completions + interceptions: the position is under the 0.15 floor")
wr = {"group": "WR", "tgt_mean": 8.0, "rec_td": {"shrunk": {"r": scan.nfl_prior("WR", "rec_td")}}}
ok(near(scan.nfl_r(wr, "rec", "td"), 0.334, 1e-6), "a 7+ target WR's receptions + TD: 0.334")
ok(scan.nfl_r({"group": "QB", "cmp_pyds": {"shrunk": {"r": 0.7}}}, "cmp", "pyds") == 0.7, "a pair not refitted: as the file has it")
ok(scan.nfl_r({"group": "WR"}, "rec", "td") is None, "too few games: None")

print("ALL CORR AUDIT CHECKS PASS" if not fails else f"{len(fails)} FAILED")
sys.exit(1 if fails else 0)
