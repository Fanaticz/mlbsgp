#!/usr/bin/env python3
"""The three price changes of the 12-4 correlation review (Max: "Yes"):
- scan.STACKLINE_FIX is 1 (a QB prop + receiver prop + game line was cut by 0.95);
- scan.high_pair_r: two of points, rebounds, assists, both legs at 35% or under, priced at 0.97 of the joint, and
  nothing else moved (main lines, Points + Threes, a negative r);
- scan.nba_prop_r: a prop against his own team covering is priced at the fit, any other at the fit less one error.
No network, no key. Expected final line: "ALL CORR FIX CHECKS PASS"
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
for d in ("nba-ast-pts-sgp", "nba-sgp-fv"):
    sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", d))
sys.argv = sys.argv[:1]
import scan  # noqa: E402
import sgp  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


ok(scan.STACKLINE_FIX == 1.0, "stackline: no cut")
for stats, ps in ((("pts", "reb"), (0.30, 0.30)), (("ast", "pts"), (0.35, 0.22)), (("reb", "ast"), (0.25, 0.30))):
    r2 = scan.high_pair_r(0.3, stats, ps)
    ok(abs(sgp.joint(r2, *ps) / sgp.joint(0.3, *ps) - 0.97) < 1e-6, f"{'+'.join(stats)} at {ps}: joint x0.97 (r 0.300 -> {r2:.3f})")
for stats, ps, r in ((("pts", "reb"), (0.5, 0.3), 0.3), (("pts", "tpm"), (0.3, 0.3), 0.4), (("pts", "reb"), (0.3, 0.3), -0.1), (("pts", "stl"), (0.2, 0.2), 0.2)):
    ok(scan.high_pair_r(r, stats, ps) == r, f"{'+'.join(stats)} at {ps}, r {r}: as it was")

f = {"a": -0.05, "b": 0.02, "lo": -15, "hi": 15, "x0": 0.0, "a_se": 0.03, "b_se": 0.004}
T = {"props": [{"stat": "pts", "ev": ev, "min": 20, "max": 30, "fit": f, "all": {"n": 1000}} for ev in ("cover", "h1cover", "tt")]}
fit, r, _ = scan.nba_prop_r(T, "pts", 25, "cover", -12.0)
ok(fit < 0 and r == fit, f"against his own team covering: priced at the fit ({fit:.3f})")
fit, r, _ = scan.nba_prop_r(T, "pts", 25, "h1cover", -12.0)
ok(fit < 0 and abs(r) < abs(fit) - 1e-9, f"first-half spread: still the fit less one error ({fit:.3f} -> {r:.3f})")
fit, r, _ = scan.nba_prop_r(T, "pts", 25, "cover", 8.0)
ok(fit > 0 and abs(r - (fit - ((0.03 ** 2 + (8 * 0.004) ** 2) ** 0.5))) < 1e-9, f"with his team covering: the fit less one error ({fit:.3f} -> {r:.3f})")

print(f"{fails} CORR FIX CHECK(S) FAILED" if fails else "ALL CORR FIX CHECKS PASS")
sys.exit(1 if fails else 0)
