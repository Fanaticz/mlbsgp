#!/usr/bin/env python3
"""A team's first-half points on the CFB boards (Max, 12-17: "use nba and cfb 1h team totals. lets add those into
builds"): Kalshi's KXNCAAF1HTEAMTOTAL, Polymarket's football_team_first_half_total, ProphetX's
first_half_team_total_points and Novig's TEAM_TOTAL_1H read as kind h1tt, the pairs measured in
public/data/cfb_line_correlations.json (scan.cfb_candidates' "h1tt" slips), on Novig's board and another book's.
A made-up game, no network, no key.

  python3 scripts/cfb_h1tt_check.py      # last line: ALL CFB H1TT CHECKS PASS
"""
import argparse
import json
import os
import sys
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
os.environ.update(BOOK_LIVE="0", NOVIG_LIVE="0", KEEPALIVE="0")

fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


import book  # noqa: E402
import builds  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import scan_polymarket as P  # noqa: E402
import scan_prophetx as X  # noqa: E402

# 1. the readers
check(K.CFB_SERIES.get("KXNCAAF1HTEAMTOTAL") == "h1tt" and P.CFB_LINES.get("football_team_first_half_total") == "h1tt"
      and X.CFB_SUB.get("first_half_team_total_points") == "h1tt" and X.CFB_KIND.get("h1tt") == "h1tt"
      and scan.COLLEGE_MAIN.get("TEAM_TOTAL_1H") == "h1tt" and scan.COLLEGE_OWN.get("h1tt") == ("tt", True),
      "Kalshi's, Polymarket's, ProphetX's and Novig's first-half team total read as h1tt; an exchange's own one a first-half tt leg")
import kalshi_live  # noqa: E402
check("KXNCAAF1HTEAMTOTAL" in kalshi_live.LINES, "Kalshi's feed watches KXNCAAF1HTEAMTOTAL (Polymarket's watches CFB_LINES)")

# 2. the data
T = json.load(open(scan.CFB_LINES))
S = T["shapes"]
mine = {k: v for k, v in S.items() if "1h_tt" in k}
check(len(mine) == 24 and all(v["all"]["n"] > 7000 for v in mine.values()), f"{len(mine)} first-half team total pairs measured, each on 7,000+ FBS games")
check(0.7 < S["fav_1h_tt_over+fav_tt_over"]["all"]["r"] < 0.8 and 0.7 < S["fav_1h_ml+fav_1h_tt_over"]["all"]["r"] < 0.75
      and 0.35 < S["dog_1h_tt_over+dog_ml"]["all"]["r"] < 0.45 and S["fav_1h_tt_over+dog_1h_tt_over"]["all"]["r"] < 0,
      f"r: 1H TT + its game TT {S['fav_1h_tt_over+fav_tt_over']['all']['r']:+.3f}, 1H ML + 1H TT {S['fav_1h_ml+fav_1h_tt_over']['all']['r']:+.3f}, "
      f"the underdog's 1H Over + its ML {S['dog_1h_tt_over+dog_ml']['all']['r']:+.3f}; the two teams' 1H Overs {S['fav_1h_tt_over+dog_1h_tt_over']['all']['r']:+.3f} (not a slip)")

# 3. Novig's board: a game with every line two-sided and tight, its 1H team totals too
START = int((time.time() + 30 * 3600) * 1000)


def mkt(typ, strike, a, b, desc="Iowa @ Tennessee"):
    return {"marketType": typ, "eventId": "E1", "description": desc, "strike": strike, "startsTs": START, "volume": 100,
            "outcomes": [{"outcomeId": f"{typ}-{strike}-{a[0]}", "name": a[0], "subjectId": a[2], "bid": {"price": a[1], "qty": 900}},
                         {"outcomeId": f"{typ}-{strike}-{b[0]}", "name": b[0], "subjectId": b[2], "bid": {"price": b[1], "qty": 900}}]}


ITEMS = [mkt("MONEY", 0, ("Tennessee", 0.72, "s1"), ("Iowa", 0.26, "s2")),
         mkt("MONEY_1H", 0, ("Tennessee", 0.66, "s1"), ("Iowa", 0.32, "s2")),
         mkt("SPREAD", 7.5, ("Tennessee -7.5", 0.49, "s1"), ("Iowa +7.5", 0.49, "s2")),
         mkt("SPREAD", 10.5, ("Tennessee -10.5", 0.41, "s1"), ("Iowa +10.5", 0.57, "s2")),
         mkt("SPREAD_1H", 3.5, ("Tennessee -3.5", 0.50, "s1"), ("Iowa +3.5", 0.48, "s2")),
         mkt("TOTAL", 48.5, ("Over 48.5", 0.49, None), ("Under 48.5", 0.49, None), "Iowa @ Tennessee t48.5"),
         mkt("TOTAL", 51.5, ("Over 51.5", 0.42, None), ("Under 51.5", 0.56, None), "Iowa @ Tennessee t51.5"),
         mkt("TOTAL_1H", 24.5, ("Over 24.5", 0.49, None), ("Under 24.5", 0.49, None)),
         mkt("TEAM_TOTAL", 27.5, ("Over", 0.49, "s1"), ("Under", 0.49, "s1"), "Tennessee 27.5 TEAM_TOTAL"),
         mkt("TEAM_TOTAL", 20.5, ("Over", 0.49, "s2"), ("Under", 0.49, "s2"), "Iowa 20.5 TEAM_TOTAL"),
         mkt("TEAM_TOTAL_1H", 14.5, ("Over", 0.49, "s1"), ("Under", 0.49, "s1"), "Tennessee 14.5 TEAM_TOTAL_1H"),
         mkt("TEAM_TOTAL_1H", 10.5, ("Over", 0.49, "s2"), ("Under", 0.49, "s2"), "Iowa 10.5 TEAM_TOTAL_1H")]
asked = []
scan.novig.catalog = lambda q: (asked.append(q["marketType"]), [dict(m) for m in ITEMS])[1]
scan.college_feed = lambda a, sport="cbb": None
a = argparse.Namespace(league="cfb", max_spread=0.05, alts=False, max=0)
rows, _ = scan.cfb_candidates(a)
check(asked and "TEAM_TOTAL_1H" in asked[0], "the CFB board asks Novig for TEAM_TOTAL_1H")
h1 = [c for c in rows if c["kind"] == "h1tt"]
check(len(h1) >= 15, f"Novig's board: {len(h1)} first-half team total slips of {len(rows)}")
by = {c["shape"]: c for c in h1}
c = by.get("fav_1h_tt_over+fav_tt_over") or {}
check(c and [L["text"] for L in c["legs"]] == ["Tennessee 1H team total Over 14.5", "Tennessee team total Over 27.5"]
      and c["legs"][0]["half"] is True and c["legs"][0]["stat"] == "tt",
      f"Tennessee 1H team total Over 14.5 · Tennessee team total Over 27.5 ({c.get('label')})")
want = scan.cbb_r(T, "fav_1h_tt_over+fav_tt_over", 7.5)
check(c and want and abs(c["r"] - want["r"]) < 1e-9 and abs(c["j"] - scan.sgp.joint(c["r"], *[L["p"] for L in c["legs"]])) < 1e-12,
      f"at the file's r ({c.get('r', 0):+.3f})")
v = by.get("fav_1h_ml+fav_1h_tt_over") or {}
check(v and v["legs"][0]["stat"] == "ml" and v["legs"][0]["half"] and v.get("void") is not None,
      "Novig's two-way 1H moneyline + its 1H team total Over: the tied half voids the moneyline (row's void)")
check(not any("dog_1h_tt_over+fav_1h_tt_over" in c["shape"] or "fav_1h_tt_over+dog_1h_tt_over" in c["shape"] for c in rows),
      "the two teams' first halves together (r -0.08) are not a slip")
check(all(S[c["shape"]]["all"]["r"] > 0 for c in h1), "every one a shape the file measures above r 0")

# 4. another book's board (Kalshi's), where Novig lists no 1H team total: Kalshi's own book on it (college_own_legs)
ITEMS[:] = [m for m in ITEMS if m["marketType"] != "TEAM_TOTAL_1H"]
BOOKS = {}


def rung(kind, team, line, p, size=3000):
    tk = f"KX-{kind}-{team}-{line:g}"
    BOOKS[tk] = (round(p - 0.01, 2), round(p + 0.01, 2), size)
    return (kind, team, line), {"ticker": tk, "event": "KXG"}


MK = dict([rung("ml", "TENN", 0.0, 0.72), rung("ml", "IOWA", 0.0, 0.27), rung("cover", "TENN", 7.5, 0.50),
           rung("tot", None, 48.5, 0.50), rung("tt", "TENN", 27.5, 0.50), rung("tt", "IOWA", 20.5, 0.50),
           rung("h1tot", None, 24.5, 0.50), rung("h1cover", "TENN", 3.5, 0.51), rung("h1win", "TENN", 0.0, 0.62),
           rung("h1tt", "TENN", 14.5, 0.50), rung("h1tt", "IOWA", 10.5, 0.48)])
GAMES = {"26DEC19IOWATENN": {"day": time.strftime("%y%b%d", time.gmtime(START / 1000 - 5 * 3600)).upper(), "starts": START,
                             "teams": {"IOWA": "Iowa", "TENN": "Tennessee"}, "mk": MK}}
GL = types.SimpleNamespace(feed_book=lambda b, r: BOOKS.get(r["ticker"]), feed_id=lambda b, r, yes: {"id": r["ticker"], "yes": bool(yes)})


def feed(name, ms):
    feed.lines = {}
    hit = builds.college_match(name, ms, GAMES)
    if hit:
        scan.college_lines("kalshi", MK, hit[1], feed.lines, GL)
    return {}


feed.books = {}
scan.college_feed = lambda a, sport="cbb": feed
import game_lines  # noqa: E402
game_lines.feed_book = lambda b, r: BOOKS.get(r["ticker"])
K.use(book.Book("kalshi", cfb_games=lambda a_: GAMES))
try:
    ks, _ = builds.cfb_candidates(argparse.Namespace(before=None, max_spread=0.05, max=0, kalshi_spread=0.05, alts=False))
finally:
    K.use(book.Book("kalshi"))
kh = [c for c in ks if any(L.get("half") and L["stat"] == "tt" for L in c["legs"])]
check(len(kh) >= 10, f"Kalshi's CFB board: {len(kh)} first-half team total slips of {len(ks)}, Novig listing none")
L = next((L for c in kh for L in c["legs"] if L.get("half") and L["stat"] == "tt" and L["team"] == "Tennessee" and L["side"] == "over"), {})
check(L.get("xonly") and L.get("fvb") == ["kalshi"] and L.get("id", "").startswith("KX-h1tt-TENN") and L.get("yes") is True
      and L.get("text") == "Tennessee 1H team total Over 14.5",
      f"the leg off Kalshi's own book, on Kalshi's market ({L.get('id')}, {L.get('text')})")
U = next((L for c in kh for L in c["legs"] if L.get("half") and L["stat"] == "tt" and L["team"] == "Iowa" and L["side"] == "under"), {})
check(U.get("id", "").startswith("KX-h1tt-IOWA") and U.get("yes") is False, "an Under is the No on Kalshi's market")
w = next((c for c in kh if c["shape"] == "fav_1h_win+fav_1h_tt_over"), None)
check(w is not None and w["legs"][0].get("tie_loses"), "Kalshi's three-way 1H winner (a tie loses) with the 1H team total Over: fav_1h_win")

print("ALL CFB H1TT CHECKS PASS" if not fails else f"{len(fails)} CFB H1TT CHECK(S) FAILED")
sys.exit(1 if fails else 0)
