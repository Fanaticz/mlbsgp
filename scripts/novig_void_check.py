#!/usr/bin/env python3
"""Novig's void on a tied first half, counted in a slip's fair value (scan.void_fold, tie_half, nfl_tie_half, nfl_void).

Max, 12-15: "Novig 1h is 2 way. Not sure what a tie does to the SGP", then, on doing the NBA's and NFL's slips as the
college ones: "Yes". Novig's rule (its help centre): a voided leg settles at its fair market value and the slip pays
its price times that if the other legs win. So a slip with a two-way first-half moneyline is worth
(1 - tie) x the chance all hit given no tie + tie x the chance the rest hit in a tied game x the leg's value.

No network: the data files on disk and made-up rows. The college boards' own rows are cbb_lines_check.py's."""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
for d in ("nba-sgp-fv", "nba-ast-pts-sgp"):
    sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", d))
import scan  # noqa: E402
import sgp  # noqa: E402

FAILS = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        FAILS.append(what)


def leg(stat, p):
    return {"stat": stat, "p": p, "id": stat, "text": stat, "width": 0.02}


# a pair: the 1H moneyline first
j = sgp.joint(0.7, 0.55, 0.6)
c = scan.void_fold({"legs": [leg("h1ml", 0.55), leg("ml", 0.6)], "j": j, "devig_r": 0.7, "forced": False}, 0, 0.04, 0.9)
want = 0.96 * j + 0.04 * (0.9 * 0.6) * 0.55
check(abs(c["j"] - want) < 1e-12 and c["j"] < j, f"a pair: (1 - tie) x the joint + tie x the rest in a tied game x the leg's value ({j:.4f} -> {c['j']:.4f})")
check(c["void"] == {"tie": 0.04, "pays": 0.55, "rest": 0.54, "j_no_tie": round(j, 6)}, "the row says so (void: tie, pays, rest, j_no_tie)")
check(c["devig_r"] == sgp.devig_r(c["j"], 0.55, 0.6) and abs(scan.joint_again(c["j"], [0.55, 0.6], [0.55, 0.6]) - c["j"]) < 1e-6,
      "its devig_r is the new joint's; a refresh at the same legs (joint_again: the r read back out of j) gives the joint again")
# the leg second: the same slip
c2 = scan.void_fold({"legs": [leg("pyds", 0.6), leg("h1win", 0.55)], "j": j, "devig_r": 0.7, "forced": False}, 1, 0.04, 0.9)
check(abs(c2["j"] - want) < 1e-12, "the same with the 1H moneyline as the second leg")
# a triple with its pair r's: the rest is the other two at their r, and tri_fix carries the cut
ps, rs = [0.55, 0.6, 0.5], [0.7, 0.45, 0.6]
j3 = scan.tri_safe(ps, rs) * 0.99
for i in (0, 1, 2):
    order = [("h1ml" if n == i else f"x{n}", p) for n, p in enumerate(ps)]
    c3 = scan.void_fold({"legs": [leg(*o) for o in order], "j": j3, "rs": list(rs), "tri_fix": 0.99, "forced": False, "devig_r": None}, i, 0.05)
    rest = sgp.joint(rs[2 - i], *[p for n, p in enumerate(ps) if n != i])
    ok = abs(c3["j"] - (0.95 * j3 + 0.05 * rest * ps[i])) < 1e-12 and abs(scan.tri_safe(ps, rs) * c3["tri_fix"] - c3["j"]) < 1e-12
    check(ok, f"a triple, the 1H moneyline leg {i}: the other two at their own pair r; refair's tri_safe x tri_fix gives the new joint")
# three legs with no r's kept: the rest as unrelated legs, never under the slip's own joint
c4 = scan.void_fold({"legs": [leg("h1win", 0.5), leg("a", 0.6), leg("b", 0.5)], "j": 0.2, "forced": False, "devig_r": None}, 0, 0.07)
check(abs(c4["j"] - (0.93 * 0.2 + 0.07 * 0.3 * 0.5)) < 1e-12 and "tri_fix" not in c4, "three legs with no pair r's: the rest as unrelated legs")
# left alone: a forced slip, a row folded already, the switch off
f = {"legs": [leg("h1win", 0.5), leg("a", 0.6)], "j": 0.4, "forced": True, "devig_r": None}
check(scan.void_fold(dict(f), 0, 0.07)["j"] == 0.4, "a forced slip is left as it is")
check(scan.void_fold(dict(c), 0, 0.04, 0.9)["j"] == c["j"], "a row folded once is not folded again")
keep, scan.NOVIG_VOID = scan.NOVIG_VOID, False
try:
    check("void" not in scan.void_fold({"legs": [leg("h1ml", 0.55), leg("ml", 0.6)], "j": j, "devig_r": 0.7, "forced": False}, 0, 0.04), "NOVIG_VOID=0: priced given no tied half, as before")
finally:
    scan.NOVIG_VOID = keep
keep, scan.NOVIG_PUSH_FMV = scan.NOVIG_PUSH_FMV, 0.5
try:
    c5 = scan.void_fold({"legs": [leg("h1ml", 0.55), leg("ml", 0.6)], "j": j, "devig_r": 0.7, "forced": False}, 0, 0.04, 0.9)
    check(c5["void"]["pays"] == 0.5 and abs(c5["j"] - (0.96 * j + 0.04 * 0.54 * 0.5)) < 1e-12, "NOVIG_PUSH_FMV=0.5: the voided leg settles at 0.50")
finally:
    scan.NOVIG_PUSH_FMV = keep

# the data: every sport's tied-half numbers on disk
for sport, path in (("nba", scan.NBA_LINES), ("cbb", scan.CBB_LINES), ("cfb", scan.CFB_LINES)):
    T = json.load(open(path))
    t = T.get("tie_1h") or {}
    ok = t.get("p") and 0.01 < t["p"] < 0.1 and len(t["by_spread"]) == len(T["buckets"]) and t["ties"] >= 100
    close, far = scan.tie_half(T, sport, 1.0)[0], scan.tie_half(T, sport, 30.0)[0]
    check(ok and close > far, f"{sport}: a tied half {t.get('p'):.1%} of {t.get('n')} games; {close:.1%} in a close game, {far:.1%} at a 30-point spread")
    k = scan.tie_half(T, sport, 5.0)[1]
    check(k.get("dog_ml", 0) > 1 > k.get("fav_ml", 9) > 0.5, f"{sport}: in a tied game the underdog wins more than his price says ({k.get('dog_ml')}), the favourite less ({k.get('fav_ml')})")
check(scan.tie_half({}, "nba", 5.0) == (scan.TIE_1H["nba"], {}), "no file: TIE_1H, and the rest as in any game")
import builds  # noqa: E402
N = json.load(open(builds.NFL_Q1_DATA)).get("h1_tie") or {}
check(N.get("p") and 0.05 < N["p"] < 0.1 and N["ties"] >= 150, f"nfl: a tied half {N.get('p'):.1%} of {N.get('n')} games (nfl_q1_td.json h1_tie)")
check(all(0.05 < scan.nfl_tie_half(s) < 0.1 for s in (None, 1.0, 5.0, 14.0)), f"nfl_tie_half at a spread of 1, 5, 14: {[scan.nfl_tie_half(s) for s in (1.0, 5.0, 14.0)]}")

# the NFL board's hook: a prop with Novig's first-half moneyline (stat h1win there: MONEY_1H, two-way)
ev = {"lines": {"SPREAD": [{"p": (0.5, 0.5), "spread": 0.02, "volume": 9, "strike": 5.5}]}}
r = {"legs": [leg("pyds", 0.5), leg("h1win", 0.6)], "j": sgp.joint(0.3, 0.5, 0.6), "devig_r": 0.3, "forced": False}
got = scan.nfl_void(dict(r), ev)
check(got.get("void") and got["void"]["tie"] == scan.nfl_tie_half(5.5) and got["void"]["pays"] == 0.6 and got["j"] < r["j"],
      f"nfl_void: a prop + 1H moneyline carries the tied half at the game's spread ({got.get('void')})")
plain = {"legs": [leg("pyds", 0.5), leg("h1cover", 0.5)], "j": 0.3, "devig_r": 0.3, "forced": False}
check("void" not in scan.nfl_void(dict(plain), ev), "a slip with no first-half moneyline is untouched")

print("ALL NOVIG VOID CHECKS PASS" if not FAILS else f"{len(FAILS)} NOVIG VOID CHECK(S) FAILED")
sys.exit(1 if FAILS else 0)
