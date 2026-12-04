#!/usr/bin/env python3
"""Worst-case devig where it was multiplicative or a complement (12-4):
- sgp.devig_worst_n, the soccer moneyline's three ways (pinnacle.board): each outcome no higher than its
  multiplicative share, and the same as devig_worst on two ways;
- books._pair, a book's two-way main line: the Over's worst case, below the multiplicative share on an Over
  that is the underdog;
- tennis.tables: a slip is fitted to its own legs' worst case, so the underdog's win in the model is the
  underdog's worst case, not 1 - the favourite's.
No network, no key. Expected final line: "ALL DEVIG CHECKS PASS"
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
for d in ("nba-ast-pts-sgp", "nba-sgp-fv", "novig-tennis-scan"):
    sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", d))
import sgp  # noqa: E402
import books  # noqa: E402
import tennis  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


imp = lambda a: 100 / (a + 100) if a > 0 else -a / (-a + 100)   # noqa: E731

# three ways: home -150, draw +280, away +400
ps = [imp(-150), imp(280), imp(400)]
w, s = sgp.devig_worst_n(ps), sum(ps)
ok(all(x <= p / s + 1e-12 for x, p in zip(w, ps)) and sum(w) <= 1, f"3-way: each outcome at or under its multiplicative share ({[round(x, 4) for x in w]})")
ok(w[2] < ps[2] / s - 0.005, f"3-way: the underdog's win below the multiplicative share ({w[2]:.4f} < {ps[2] / s:.4f})")
ok(all(abs(a - b) < 1e-12 for a, b in zip(sgp.devig_worst_n([0.6, 0.45]), sgp.devig_worst(0.6, 0.45))), "2-way: the same as devig_worst")
ok(sgp.devig_worst_n([0.5, 0.3, 0.2]) == [0.5, 0.3, 0.2], "a book at 100%: kept as is")

# a book's main line, the Over the underdog: 0.45 / 0.60
d = {}
books._pair(d, "yds", 54.5, "over", 0.45)
books._pair(d, "yds", 54.5, "under", 0.60)
ok(abs(d["main:yds"][1] - sgp.devig_worst(0.45, 0.60)[0]) < 1e-12 and d["main:yds"][1] < 0.45 / 1.05, f"book main line: the Over's worst case ({d['main:yds'][1]:.4f} < {0.45 / 1.05:.4f})")

# tennis at -300 / +250, total and spread near even
fw, dw = sgp.devig_worst(imp(-300), imp(250))
ov, un = sgp.devig_worst(imp(-110), imp(-110))
fc, dc = sgp.devig_worst(imp(-105), imp(-115))
g = {"fav": "F", "dog": "D", "ml": {"F": ("f", fw, -300), "D": ("d", dw, 250)}, "totals": {21.5: {"over": ("o", ov, -110), "under": ("u", un, -110)}},
     "spreads": {3.5: {"fav": ("fc", fc, -105), "dog": ("dc", dc, -115)}}, "tl": 21.5, "sl": 3.5, "fits": {}, "league": "x", "starts": 0, "id": "e"}
ts, _ = tennis.tables(g, 21.5, 3.5, dog_win=True)
dog = tennis.P(ts[0], lambda w_, n, a, b: not w_)
ok(abs(dog - dw) < 1e-3, f"tennis: the underdog's win fitted to its worst case ({dog:.4f} against {dw:.4f}; 1 - favourite's is {1 - fw:.4f})")
row = next(r for r in tennis.slips(g, [3.5], [21.5]) if r["shape"] == "dog_ml_over")
old_ts, _ = tennis.tables(g, 21.5, 3.5)   # fitted to the favourite's side, as before
old = min(tennis.P(d_, lambda w_, n, a, b: (not w_) and a + b > 21.5) for d_ in old_ts) / (1 + row["trim"])
ok(row["fair"] < old - 0.003, f"tennis: underdog ML + Over priced off it (fair {row['fair']:.4f}, fitted the old way {old:.4f})")

print(f"{fails} DEVIG CHECK(S) FAILED" if fails else "ALL DEVIG CHECKS PASS")
sys.exit(1 if fails else 0)
