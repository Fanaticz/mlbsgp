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
ok(near(scan.UNDER_TRI_FIX, 0.99) and near(scan.row_tri_fix({"tri_fix": scan.UNDER_TRI_FIX}, [0.6] * 3, 0.96), 0.99),
   "an Under trio carries 0.99, and a refresh keeps it")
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

# Roles off tonight's lines, not season averages (Max, 12-8)
import scan_kalshi  # noqa: E402
wrp = {"group": "WR", "by_season": {"2026": {"games": 8, "tgt_mean": 8.0, "rec_mean": 5.0, "yds_mean": 64.0}}}
ladder = lambda line, fo: [{"line": line, "fo": fo, "spread": 0.02, "volume": 1}]   # noqa: E731
t = scan.targets_today({"rec": ladder(2.5, 0.5)}, wrp, "2026")
ok(t and near(t[0], 2.5 * 8 / 5, 1e-9) and t[1] == "rec", "targets tonight: his receptions line over his catches a target")
t = scan.targets_today({"yds": ladder(24.5, 0.5)}, wrp, "2026")
ok(t and near(t[0], 24.5 * 8 / 64, 1e-9) and t[1] == "yds", "no receptions book: his yards line over his yards a target")
w2 = scan.with_carries(dict(wrp, tgt_mean=8.0), {"rec": ladder(2.5, 0.5)}, "2026")
ok(w2.get("tgt_game") == 4.0, "with_carries puts tonight's targets on the player")
ok(scan.nfl_pos_r(dict(w2, tgt_mean=8.0), "rec", "td") == scan.NFL_R_AT[("WR", "rec_td")],
   "a WR whose lines say 4 targets tonight is not priced as a 7+ target WR")
qa = ({"att_game": 21.0, "att_mean": 34.0}, None)
qb2 = ({"att_game": 33.0, "att_mean": 12.0}, None)
qn = ({"att_mean": 40.0}, None)
ok(max([qa, qb2, qn], key=scan.starter_key) is qb2, "starter: tonight's attempts line, not the season's average")
ok(scan.big({"position": "F", "reb_mean": 11.0}, {"line": 5.5, "fo": 0.5}) is False
   and scan.big({"position": "F", "reb_mean": 6.0}, {"line": 10.5, "fo": 0.55}) is True
   and scan.big({"position": "F", "reb_mean": 11.0}) is True, "big man: his rebounds line tonight where he has one")
m = scan_kalshi.tonight_means({"pts_mean": 30.0, "reb_mean": 8.0, "ast_mean": 5.0},
                              {"pts": {"line": 19.5, "p": 0.5}, "reb": [{"line": 9.5, "p": 0.2}, {"line": 7.5, "p": 0.48}]})
ok(near(m["pts"], 20.0) and m["reb"] < 8.5 and m["ast"] == 5.0, "combined stats: tonight's legs, the season where he has none")

# College football: corr(favourite's margin, total) by the spread (scan.cfb_rho)
ok(near(scan.cfb_rho(5), 0.05) and near(scan.cfb_rho(-5), 0.05), "CFB: 0.05 up to 12 points, either sign")
ok(near(scan.cfb_rho(28), 0.33) and near(scan.cfb_rho(60), 0.60), "CFB: 0.33 at 28, 0.60 past 42")
ok(all(scan.cfb_rho(x) <= scan.cfb_rho(x + 1) + 1e-12 for x in range(0, 60)), "CFB: never falls as the spread grows")

# NFL quarters and halves: r at the legs' own lines (scan_kalshi.q1_r)
T = {"pairs": {"ftd+h1tt": 0.564, "q1win+ftd": 0.8}, "slopes": {"ftd+h1tt": [0.0, 0.145]}}
ftd, tt = {"p": 0.45}, {"p": 0.5}
ok(near(scan_kalshi.q1_r(T, "ftd+h1tt", [ftd, tt]), 0.564, 1e-9), "quarters: a 1H team total at even money keeps the pair's r")
lo, hi = scan_kalshi.q1_r(T, "ftd+h1tt", [ftd, {"p": 0.37}]), scan_kalshi.q1_r(T, "ftd+h1tt", [ftd, {"p": 0.76}])
ok(lo < 0.564 < hi and near(hi, round(0.564 + 0.145 * scan.sgp.nppf(0.76), 3), 1e-9), "quarters: a high team total lowers r, a low one raises it")
ok(near(scan_kalshi.q1_r(T, "ftd+h1tt", [ftd, {"p": 0.24}], over=False), hi, 1e-9), "quarters: an Under at 24% is the Over at 76%")
ok(scan_kalshi.q1_r(T, "q1win+ftd", [ftd, ftd]) == 0.8, "quarters: a pair with no line keeps its r")

# Soccer corners: the copula r the board's copula takes (soccer_corner_correlations.copula_r)
sys.path.insert(0, HERE)
import soccer_corner_correlations as SC  # noqa: E402
rr = SC.copula_r(scan.sgp.joint(0.3, 0.4, 0.55), 0.4, 0.55)
ok(near(rr, 0.3, 1e-6), "soccer: copula_r gives back the r of a copula joint")

print("ALL CORR AUDIT CHECKS PASS" if not fails else f"{len(fails)} FAILED")
sys.exit(1 if fails else 0)
