#!/usr/bin/env python3
"""One rule a leg (12-5; Max: "We should be pretty tight on how we are calcing FV of individual legs"). No network:
the sportsbooks off (SHARP_BLEND=0), Novig's ladder stood in for. Prints PASS.

  1. A Kalshi Under (a No leg) is the Under's own worst-case fair value off the books (scan_kalshi.pick_leg's
     L["no"], no_p), not 1 - the Over; the refresh's (both_books) too.
  2. Polymarket's NFL refresh reads a prop leg off scan.two_books (nfl_two_books), the pass's rule, a sold leg
     (an Under) at the Under's own fair value; a teammate's leg named by last name is left as it was.
  3. The Novig NFL board's legs weigh Kalshi's book on the same line (scan.kalshi_blend, nfl=True), as the Kalshi
     NFL board's do.
"""
import argparse
import os
import sys

os.environ["SHARP_BLEND"] = "0"
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import scan  # noqa: E402
import scan_kalshi  # noqa: E402
import scan_polymarket  # noqa: E402
import sgp  # noqa: E402

a = argparse.Namespace(max_spread=0.04, kalshi_spread=0.05, lo=0.03, hi=0.97, league="nfl")
n = 0


def ok(c, m):
    global n
    assert c, m
    n += 1


# 1. Kalshi alone on 5+ receptions, 60 / 63: Over 0.63 ask, Under 1 - 0.60 = 0.40 (sum 1.03)
kal = [{"line": 4.5, "bid": 0.60, "ask": 0.63, "size": 2000, "ticker": "KXNFLREC-X-5", "event": "E", "who": None}]
L = scan_kalshi.pick_leg("rec", kal, [], a)
fo, fu = sgp.devig_worst(0.63, 0.40)
ok(abs(L["p"] - fo) < 1e-12, "the Yes leg is the Over's worst case")
ok(abs(scan_kalshi.no_p(L) - fu) < 1e-12, f"the No leg is the Under's own worst case ({scan_kalshi.no_p(L):.4f} vs {fu:.4f})")
ok(scan_kalshi.no_p(L) < 1 - L["p"] - 0.003, f"and not 1 - the Over ({1 - L['p']:.4f})")
alone = scan_kalshi.both_books({}, 0, {"stat": "cover", "line": -3.5}, {}, 0.60, 0.63, a, {})
ok(abs(alone[4] - fu) < 1e-12 and abs(alone[0] - fo) < 1e-12, "the refresh's Kalshi-alone No is the Under's own worst case")

# 2. Polymarket NFL refresh: Novig's row on the line beside Polymarket's book
nv = {"line": 4.5, "fo": 0.585, "fu": 0.395, "spread": 0.02, "bid": 0.58, "ask": 0.60, "qty": 900, "volume": 1, "ids": {"over": "o", "under": "u"}}
real = scan_polymarket.novig.ladder
scan_polymarket.novig.ladder = lambda markets, name: (name, {"rec": [nv]})
try:
    over = {"stat": "rec", "line": 4.5, "side": "over", "text": "5+ receptions"}
    b = scan_polymarket.nfl_two_books({}, over, "Isaiah Likely", 0.57, 0.60, 2000, a, {"rec": []})
    want = scan.two_books(nv, 0.57, 0.60, a.max_spread, a.kalshi_spread, 2000, who=("Isaiah Likely", "rec", 4.5))
    ok(b == want, "a Yes leg is two_books on Novig's row and Polymarket's book")
    under = dict(over, side="under", sell=True, text="under 5 receptions")
    bu = scan_polymarket.nfl_two_books({}, under, "Isaiah Likely", 0.57, 0.60, 2000, a, {"rec": []})
    ok(bu == want, "a sold leg is the same market sold: the same two_books")
    ok(bu[1] < 1 - bu[0], "its Under is its own fair value, under 1 - the Over")
    mate = {"stat": "ptd", "line": 1.5, "side": "over", "text": "McCarthy 2+ passing TDs"}
    ok(scan_polymarket.nfl_two_books({}, mate, "Isaiah Likely", 0.3, 0.33, 2000, a, {"ptd": []}) is None, "a teammate's leg is left as it was")
    ok(scan_polymarket.nfl_two_books({}, {"stat": "cover", "line": -3.5, "text": "NYG -3.5"}, "Isaiah Likely", 0.4, 0.43, 9, a, {}) is None, "a game line is left as it was")
finally:
    scan_polymarket.novig.ladder = real

# 3. The Novig NFL board: Kalshi's book on the same line, deep and tight, moves the row (two_books)
scan.KALSHI["nfl"] = {"isaiahlikely": {"stats": {"rec": [{"line": 4.5, "bid": 0.60, "ask": 0.61, "size": 3000, "ticker": "KXNFLREC-X-5"}]}}}
row = dict(nv, who=None)
rows = {"rec": [row]}
scan.kalshi_blend("Isaiah Likely", rows, a.max_spread, nfl=True)
want = scan.two_books(dict(nv, who=None), 0.60, 0.61, a.max_spread, ksize=3000)
ok(row.get("kal") == "KXNFLREC-X-5" and abs(row["fo"] - want[0]) < 1e-12 and abs(row["fu"] - want[1]) < 1e-12,
   "the Novig NFL row is two_books of Novig's book and Kalshi's")
ok(scan.leg("rec", row, -1)["kal"] == "KXNFLREC-X-5", "the leg carries Kalshi's ticker, for the refresh")

print(f"leg_fair_check.py: {n} checks · PASS")
