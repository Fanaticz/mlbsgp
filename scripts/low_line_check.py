#!/usr/bin/env python3
"""No fair value guessed on a low line (Max, 12-16: "Don't guess on lines this low"; his slip: Kalshi's U0.5 threes at
fair +164, "from Novig 1.5").

  python3 scripts/low_line_check.py      # prints PASS

No network and no key. builds.shift_leg moves no fair onto a 0.5 line (1+) and still moves one onto a higher line;
builds.nba_under_leg makes no Under of a leg moved off another line; Kalshi's refresh (scan_kalshi.reprice's held
leg) refuses a No leg moved off another line.
"""
import os
import sys
import types

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import builds  # noqa: E402
import scan  # noqa: E402

bad = 0


def ok(cond, what):
    global bad
    print(("ok   " if cond else "FAIL ") + what)
    bad += 0 if cond else 1


# Novig's threes ladder: 1.5 tight at 0.40, 2.5 tight at 0.15; nothing on 0.5. Every line two_books reads is tight.
nv_rows = [{"line": 1.5, "fo": 0.40, "bid": 0.38, "ask": 0.42, "spread": 0.04, "volume": 100, "ids": {"over": "nv15"}},
           {"line": 2.5, "fo": 0.15, "bid": 0.13, "ask": 0.17, "spread": 0.04, "volume": 100, "ids": {"over": "nv25"}}]
scan.two_books = lambda r, *x, **k: (r["fo"], 1 - r["fo"] - 0.01, 0.04, "novig") if r else None
A = types.SimpleNamespace(max_spread=0.06, kalshi_spread=0.06, lo=0.05, hi=0.95)


def kal(line):
    return {"line": line, "ticker": f"KX3PT-{line}", "event": "EV", "bid": 0.30, "ask": 0.90, "size": 0}


main = nv_rows[0]
builds.SHIFT_MIN_LINE, _was = 0.0, builds.SHIFT_MIN_LINE
ok(builds.shift_leg("tpm", [kal(0.5)], nv_rows, A, {"name": "X"}, main, {0.5}) is not None, "(the test can see a moved leg: with no floor, 0.5 is moved)")
builds.SHIFT_MIN_LINE = _was
L = builds.shift_leg("tpm", [kal(0.5)], nv_rows, A, {"name": "X"}, main, {0.5})
ok(L is None, "a 0.5 line (1+ threes) with no book of its own: no leg, not Novig 1.5's fair")
L = builds.shift_leg("tpm", [kal(0.5), kal(1.5)], nv_rows[1:], A, {"name": "X"}, nv_rows[1], {0.5, 1.5})
ok(L is not None and L["line"] == 1.5 and L.get("from") == 2.5, "a 1.5 line (2+) still moved off Novig's 2.5, as before")

moved = {"stat": "tpm", "side": "over", "line": 1.5, "p": 0.40, "fair": 150, "width": 0.04, "id": "KX3PT-1.5",
         "text": "2+ threes", "from": 2.5}
ok(builds.nba_under_leg(moved) is None, "no Under of a leg moved off another line")
own = dict(moved)
own.pop("from")
U = builds.nba_under_leg(own)
ok(U is not None and abs(U["p"] - 0.60) < 1e-12, "a leg off its own book still has its Under")

src = open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "scan_kalshi.py")).read()
ok("its Under can't be read off another line" in src and "its Under can't be read off another Novig line" in src,
   "Kalshi's refresh refuses a No leg moved off another line (held leg and novig_leg)")
src = open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "scan_polymarket.py")).read()
ok('if L.get("from") is not None and L.get("sell"):' in src, "Polymarket's refresh refuses a sold leg moved off another line")

print(("ALL LOW LINE CHECKS PASS" if not bad else f"{bad} LOW LINE CHECK(S) FAILED"))
sys.exit(1 if bad else 0)
