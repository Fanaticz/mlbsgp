#!/usr/bin/env python3
"""College basketball's slips (12-8; Max: "add what you can.", then "ONE builder"): the shapes the Novig CBB board asks
have a measured r, and every book's CBB board is that board's builder (builds.cfb_candidates with sport "cbb") on the
book's own college basketball lines (BOOK.cbb_games: Kalshi's CBB_SERIES, Polymarket's CBB_LINES, ProphetX's
px_cbb_games). Kalshi's and Polymarket's own CBB builder (cbb_candidates, cbb_more) is gone.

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

# One builder (12-8): cbb_candidates, cbb_pairs, cbb_more and CBB_OWN are gone, and no hook but cbb_games reads CBB
for name in ("cbb_candidates", "cbb_pairs", "cbb_more", "CBB_OWN", "CBB_OTHER"):
    check(not hasattr(builds, name), f"builds.{name} is gone")
import book  # noqa: E402
check("cbb_games" in book.HOOKS and "cbb_lines" not in book.HOOKS, "one CBB hook: cbb_games (cbb_lines folded into it)")
SK = os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv")
k_src, pm_src, px_src = (open(os.path.join(SK, f)).read() for f in ("scan_kalshi.py", "scan_polymarket.py", "scan_prophetx.py"))
check('cfb_candidates(b, "cbb") if lg == "cbb"' in k_src, "Kalshi's CBB board: cfb_candidates with sport \"cbb\"")
check('"cbb": lambda b: K.cfb_candidates(b, "cbb")' in pm_src, "Polymarket's CBB board: the same builder")
check('cfb_candidates(a, a.league) if a.league in ("cfb", "cbb")' in px_src and 'cbb_games=px_cbb_games' in px_src,
      "ProphetX's CBB board: the same builder, on px_cbb_games")

# Kalshi's college basketball lines: cfb_games' read on CBB_SERIES (the winner, spreads, totals, team totals, first half)
seen = []
real_markets = K._markets
K._markets = lambda series: seen.append(series) or []
try:
    check(K.cbb_games(argparse.Namespace(before=None)) == {} and seen == list(K.CBB_SERIES), f"Kalshi's cbb_games reads CBB_SERIES: {seen}")
finally:
    K._markets = real_markets

# cfb_candidates with sport "cbb" reads the book's cbb_games (never cfb_games) and asks the Novig CBB board's builder
# (scan.cfb_candidates --league cbb, no moved lines); with sport "cfb", cfb_games
got = {}


def fake_scan(b, listed, drop=None):
    got.update(league=b.league, alts=b.alts, max=b.max)
    return [], {}


real = scan.cfb_candidates
builds.scan.cfb_candidates = fake_scan
a = argparse.Namespace(before=None, max_spread=0.05, max=0)
try:
    for bk in ("kalshi", "polymarket", "prophetx"):
        read = []
        K.use(Book(bk, cbb_games=lambda a_: read.append("cbb") or {}, cfb_games=lambda a_: read.append("cfb") or {}))
        got.clear()
        builds.cfb_candidates(a, "cbb")
        check(read == ["cbb"] and got == {"league": "cbb", "alts": False, "max": 0},
              f"{bk}: the CBB board reads cbb_games and asks the Novig CBB board's slips, no moved lines ({read}, {got})")
        read.clear()
        builds.cfb_candidates(a)
        check(read == ["cfb"], f"{bk}: the CFB board still reads cfb_games ({read})")
finally:
    builds.scan.cfb_candidates = real
    K.use(Book("kalshi"))

# Three-leg slips (12-12, Max: "Let's go add 3 leg SGPs for cbb. Let's gets on novig"): every triple the board asks has
# its three pair r's and its fix in the data; the copula on those pairs is within 3% of how often all three hit
# (2% until 12-14: a spread with the game total and a team total is 1.018 to 1.022, the team total all but given by the
# other two; 5% since 12-29, for the favourite to win with the game total and a team total, measured inside spread bands)
for t in scan.CBB_TRIPLE_SHAPES:
    got = scan.cbb_tri(data, t, 10.0)
    check(got is not None and len(got[0]) == 3, f"{t}: three pair r's in cbb_line_correlations.json ({got and got[0]})")
    v = data.get("triples", {}).get(t, {})
    check(v.get("fix") and abs(v["fix"] - 1) < 0.05 and abs(v["hit"] - v["copula"]) < 0.015,
          f"{t}: the copula on its pairs {v.get('copula')} against all three hitting {v.get('hit')} (fix {v.get('fix')})")
# 12-29 (Max, "Make all four"): the underdog to win with his team total Over is read inside spread bands, not over every
# game at once, and a team total with the game total no longer leaves out the games that land on a made-up whole line
A = {k: v["all"] for k, v in data["shapes"].items()}
check(A["dog_ml+dog_tt_over"]["r"] > A["dog_ml+dog_tt_over"].get("r_pooled", 9) + 0.02 and A["fav_ml+dog_tt_under"]["r"] == A["dog_ml+dog_tt_over"]["r"],
      f"underdog ML + his total Over: r {A['dog_ml+dog_tt_over']['r']} inside the bands, its mirror the same")
check(A["fav_tt_over+over"]["n"] > 0.99 * A["fav_cover+over"]["n"], "a team's total and the game total: no game left out for a tie on the team's line")
check(f'"{scan.CBB_TRIPLE_SHAPES[0]}"' in part and "listed is None" in part, "the triples are built on Novig's board only (listed is None)")
gold = json.load(open(os.path.join(HERE, "fixtures", "builders", "golden.json")))
tri = {run: [c for c in v.get("rows", []) if c.get("kind") == "triple"] for run, v in gold["runs"].items()}
check(len(tri.get("novig:cbb", [])) >= 6 and all(len(c["legs"]) == 3 and len(c["rs"]) == 3 and c["tri_fix"] for c in tri["novig:cbb"]),
      f"the snapshot's Novig CBB board has its triples, each with three legs, rs and tri_fix ({len(tri.get('novig:cbb', []))})")
check(not any(v for k, v in tri.items() if k != "novig:cbb" and not k.endswith(":cfb")),
      "no other board has a CBB triple (Novig's CBB board, and every book's CFB board)")
for c in tri.get("novig:cbb", []):
    ps = [L["p"] for L in c["legs"]]
    want = min(scan.tri_safe(ps, c["rs"]) * c["tri_fix"], min(ps))
    check(abs(c["j"] - want) < 1e-5 and all(L.get("fvb") for L in c["legs"]),
          f"{c['shape']}: joint {c['j']:.4f} is the copula's on its rs x tri_fix ({want:.4f}), as refair prices it again; every leg names its books")

# CFB's triples (12-15; Max: "Do we have 3 leg CFB? If not, let's add.", "You mean all the boards? And we do have real
# data we can build correlation with?"): CBB's shapes on every book's CFB board, off cfb_line_correlations.json (the
# snapshot's stand-in, fixtures/builders/cfb_lines.json), each priced again by refair's rule.
cfbs = {k: v for k, v in tri.items() if k.endswith(":cfb")}
check(sorted(cfbs) == ["kalshi:cfb", "novig:cfb", "polymarket:cfb", "prophetx:cfb"] and all(len(v) >= 12 for v in cfbs.values()),
      "every book's CFB board has its triples: " + ", ".join(f"{k} {len(v)}" for k, v in sorted(cfbs.items())))
check(all(c["shape"] in scan.CFB_TRIPLE_SHAPES for v in cfbs.values() for c in v)
      and all(("1h_win" in c["shape"]) == any(L.get("tie_loses") for L in c["legs"]) for v in cfbs.values() for c in v),
      "each a CFB_TRIPLE_SHAPES shape; a 1h_win one has the three-way leg, the others none")
# The same day (Max, on the three-way triple for Kalshi and Polymarket: "yes"): the 1H winner with the game moneyline and
# the team's total on those two, measured with a tied half a miss; Novig and ProphetX keep the two-way one.
h1 = {k: sorted(c["shape"] for c in v if "_1h_ml+" in c["shape"] or "_1h_win+" in c["shape"]) for k, v in cfbs.items()}
win, ml = ["dog_1h_win+dog_ml+dog_tt_over", "fav_1h_win+fav_ml+fav_tt_over"], ["dog_1h_ml+dog_ml+dog_tt_over", "fav_1h_ml+fav_ml+fav_tt_over"]
check(h1 == {"kalshi:cfb": win, "polymarket:cfb": win, "novig:cfb": ml, "prophetx:cfb": ml},
      f"Kalshi's and Polymarket's CFB boards have the three-way 1H winner triples, Novig's and ProphetX's the two-way ({h1})")
# Novig's two-way 1H ML: a tied half voids the leg and the slip pays at the leg's fair market value (scan.NOVIG_VOID).
# The row's joint is (1 - tie) x the joint given no tie + tie x the rest's chance in a tied game x the value; Novig's
# rows only.
for sport in ("cfb", "cbb"):
    vs = [c for c in gold["runs"][f"novig:{sport}"]["rows"] if c.get("void")]
    ok = len(vs) >= 2 and all(c["shape"].split("+")[0] in ("fav_1h_ml", "dog_1h_ml") for c in vs)
    for c in vs:
        v = c["void"]
        ok = ok and abs(c["j"] - ((1 - v["tie"]) * v["j_no_tie"] + v["tie"] * v["rest"] * v["pays"])) < 1e-5 and c["j"] < v["j_no_tie"]
        ok = ok and abs(v["pays"] - c["legs"][0]["p"]) < 1e-4 and 0.005 < v["tie"] < 0.1
    check(ok, f"novig {sport}: {len(vs)} slips with a two-way 1H ML carry the tied half (void), their joint under the no-tie one")
check(not any(c.get("void") for b in ("kalshi", "polymarket", "prophetx") for sp in ("cfb", "cbb") for c in gold["runs"][f"{b}:{sp}"]["rows"]),
      "no other book's row carries it (ProphetX's rule on a tied half is not known; Kalshi's and Polymarket's leg loses)")
for k, v in sorted(cfbs.items()):
    bad = [c["shape"] for c in v if not (len(c["legs"]) == 3 and abs(c["j"] - min(scan.tri_safe([L["p"] for L in c["legs"]], c["rs"]) * c["tri_fix"],
                                                                                min(L["p"] for L in c["legs"]))) < 1e-5 and c.get("games"))]
    check(not bad, f"{k}: every triple's joint is the copula's on its measured rs x tri_fix, as refair prices it again {bad or ''}")
# Total with the first half (scan.CBB_H1X): its r by size of spread, off the curve though the file does not mark it used
# (Max, 12-22: "Split up the r by spreads"); the underdog's side with the Over is the favourite's, sign turned.
cv = data["shapes"]["fav_1h_cover+over"]["curve"]
at = lambda sh, sp: scan.cbb_r(data, sh, sp)["r"]   # noqa: E731
check(all(abs(at(sh, sp) - sg * cv["r"][cv["at"].index(sp)]) < 1e-9 for sp in (2, 10, 28)
          for sh, sg in (("fav_1h_cover+over", 1), ("dog_1h_cover+under", 1), ("dog_1h_cover+over", -1))),
      "the 1H spread + total slips' r is the curve's at the spread: 1H underdog + Over " + ", ".join(f"{at('dog_1h_cover+over', sp):+.3f} at {sp}" for sp in (2, 10, 28)))
one = data["shapes"]["fav_1h_cover+1h_over"]
check(one["curve"]["used"] or at("fav_1h_cover+1h_over", 28) == one["all"]["r"], "... another shape with no curve in use keeps its one r")
print("ALL CBB LINES CHECKS PASS" if not FAILS else f"{len(FAILS)} CBB LINES CHECK(S) FAILED")
sys.exit(1 if FAILS else 0)
