#!/usr/bin/env python3
"""College basketball's other slips (12-8; Max: "add what you can."): the shapes the Novig CBB board asks have a
measured r, Kalshi's CBB board asks them through builds.cbb_more on Kalshi's lines, and Polymarket's doesn't.

  python3 scripts/cbb_lines_check.py     # last line: ALL CBB LINES CHECKS PASS

No network and no key. The slips themselves (every leg, line and fair value off a made-up game) are in
builders_snapshot_check.py's golden file; this checks the wiring around them."""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import builds  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
from book import Book  # noqa: E402

FAILS = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        FAILS.append(what)


# every shape the CBB board names has an r in the data (scan.cfb_candidates' measured_r; a shape not in it would
# fall back to the two-score model's r)
src = open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "scan.py")).read()
part = src[src.index('if board["pin"]:\n            # College basketball, 12-8'):]
part = part[:part.index("def row(")]
import re  # noqa: E402
asked = set(re.findall(r'"((?:fav|dog|1h)_[a-z0-9_]+\+[a-z_]+)"', part))
data = json.load(open(os.path.join(ROOT, "public", "data", "cbb_line_correlations.json")))
fix = json.load(open(os.path.join(HERE, "fixtures", "builders", "cbb_lines.json")))
check(len(asked) == 9, f"the board's 12-8 shapes read off scan.py: {len(asked)} ({', '.join(sorted(asked))})")
for s in sorted(asked):
    check(scan.cbb_r(data, s, 10.0) is not None, f"{s}: measured in cbb_line_correlations.json")
    check(s in fix["shapes"], f"{s}: in the builders snapshot's frozen copy")
check(abs(scan.cbb_r(data, "dog_ml+under", 10.0)["r"]) < 0.05, "the underdog's moneyline with the Under is about unrelated (not asked)")
check(scan.cbb_r(data, "dog_ml+dog_tt_over", 10.0)["r"] > 0.4, "the underdog's moneyline with his team total Over is related (asked)")
check(0.40 < data.get("first_half_share", 0) < 0.55, f"the first half's share of the points: {data.get('first_half_share')}")

# Kalshi's series: every kind cfb_candidates' leg test (listed / on) reads
check(set(K.CBB_SERIES.values()) == set(K.CFB_SERIES.values()), "Kalshi's CBB series read every kind the CFB ones do")
check(all(s.startswith("KXNCAAMB") for s in K.CBB_SERIES), "every CBB series is men's college basketball")

# cbb_more: none on Polymarket's book; on Kalshi's, the Novig board's slips less the two cbb_candidates asks itself
a = argparse.Namespace(before=None, max_spread=0.05, max=0)
K.use(Book("polymarket", cbb_lines=None))
check(builds.cbb_more(a) == [], "Polymarket: no team-total, first-half or moneyline CBB slips")
got = {}


def fake_cfb(b, sport="cfb", games=None):
    got.update(sport=sport, games=games, max=b.max)
    return [{"shape": "fav_cover+over"}, {"shape": "dog_cover+under"}, {"shape": "fav_tt_over+over"},
            {"shape": "1h_under+under"}, {"shape": "dog_ml+dog_tt_over"}], {}


real = builds.cfb_candidates
builds.cfb_candidates = fake_cfb
try:
    K.use(Book("kalshi", cbb_lines=lambda a_: {"G": "kalshi's games"}))
    rows = builds.cbb_more(a)
    check(got.get("sport") == "cbb" and got.get("games") == {"G": "kalshi's games"} and got.get("max") == 0,
          "Kalshi: the Novig CBB board's slips on Kalshi's college basketball lines, uncut")
    check([c["shape"] for c in rows] == ["fav_tt_over+over", "1h_under+under", "dog_ml+dog_tt_over"],
          "Kalshi: spread + total left to cbb_candidates, the rest kept in order")

    def boom(a_):
        raise RuntimeError("no answer")
    K.use(Book("kalshi", cbb_lines=boom))
    check(builds.cbb_more(a) == [], "a read that fails leaves the spread + total slips to go")
finally:
    builds.cfb_candidates = real

print("ALL CBB LINES CHECKS PASS" if not FAILS else f"{len(FAILS)} CBB LINES CHECK(S) FAILED")
sys.exit(1 if FAILS else 0)
