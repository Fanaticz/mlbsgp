#!/usr/bin/env python3
"""The Underdog boost finder (.claude/skills/underdog-boost/boost.py) on the prices of 12-29: no network, no key."""
import contextlib
import io
import json
import os
import sys
import tempfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "underdog-boost"))
import boost  # noqa: E402

BAD = []


def ok(c, what):
    print(("ok   " if c else "FAIL ") + what)
    if not c:
        BAD.append(what)


D = {"boost": 25, "min_legs": 3, "max_legs": 3, "stake": 50,
     "lines": [
         {"game": "OKST @ CLEM", "a": {"name": "OKST ML", "x": 2.3}, "b": {"name": "CLEM ML", "x": 1.58},
          "books": {"novig": [143, -155, 13348, 14094], "kalshi": [134, -161, 35822, 431701],
                    "polymarket": [147, -150, 139920, 226074], "prophetx": [141, -152, 177, 2497]}},
         {"game": "OKST @ CLEM", "a": {"name": "Over 50.5", "x": 1.87}, "b": {"name": "Under 50.5", "x": 1.87},
          "books": {"novig": [101, -109, 2818, 91], "kalshi": [-107, -116, 12492, 12293]}},
         {"game": "OKST @ CLEM", "a": {"name": "Wide", "x": 9.0}, "books": {"novig": [100, -150, 5000, 5000]}}],
     "props": [{"game": "ECU @ SC", "name": "Gray", "x": 2.0, "lo": 0.50, "hi": 0.51},
               {"game": "IAST @ LSU", "name": "Flora", "x": 1.87, "lo": 0.50, "hi": 0.535}]}

ok(abs(boost.unfee(boost.chance(134)) - 0.41) < 1e-9 and abs(boost.unfee(boost.chance(-161)) - 0.60) < 1e-9, "Kalshi's fee taken off: +134 / -161 is 41c / 60c")
ok(boost.unfee(0.422) == 0.422, "a price that fits no cent is kept")
f = boost.fair(D["lines"][0]["books"])
ok(abs(f[0] - 0.4028) < 5e-4 and abs(f[1] - 0.5959) < 5e-4 and len(f[2]) == 4, "a moneyline's fair, off all four exchanges")
ok(abs(boost.boosted(6.99, 25) - 8.4875) < 1e-9, "the boost is on the profit, not the stake")
legs, skipped = boost.legs_of(D)
ok(skipped == ["Wide"] and "Wide" not in [L["name"] for L in legs], "a line with no tight book is not priced")
S = boost.slips(D, legs)
ok(len(S) == 4 and all(len(s["legs"]) == 3 for s in S), "one leg a game: no slip has two of OKST @ CLEM")
ok(set(S[0]["legs"]) == {"Under 50.5", "Gray", "Flora"} and 0.07 < S[0]["ev_lo"] < 0.09 and 0.17 < S[0]["ev_hi"] < 0.19, "the best slip is the Under with the two props, +8% to +18%")
s = S[0]
ok(abs(s["lo"] * boost.boosted(s["even_x"], 25) - 1) < 1e-9, "take down to: the payout that breaks even with the boost")
ok(s["raw_lo"] < 0 and 0 < s["stake"] <= 50, "not +EV without the boost; the stake is held to the boost's most")
low = json.loads(json.dumps(D))
low["props"][0].update(lo=0.3, hi=0.3)
with tempfile.TemporaryDirectory() as t:
    p = os.path.join(t, "s.json")
    with open(p, "w") as fh:
        json.dump(low, fh)
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        boost.main([p])
ok("not +EV" in buf.getvalue() and "| $0 |" in buf.getvalue(), "no +EV slip: it says so, and stakes nothing")
if BAD:
    raise SystemExit(f"{len(BAD)} FAILED")
print("PASS underdog_boost_check")
