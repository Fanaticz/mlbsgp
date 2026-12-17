#!/usr/bin/env python3
"""Checks for a team's first-half points on the NBA game-line boards (Max, 12-17: "use nba and cfb 1h team totals.
lets add those into builds"): Kalshi's KXNBA1HTEAMTOTAL, Polymarket's basketball_team_total_points_first_half,
ProphetX's first_half_team_total_points and Novig's TEAM_TOTAL_1H read as kind h1tt, the shapes measured in
public/data/nba_line_correlations.json, and builds.nbagame_candidates building them, with made-up markets. No
network, no key.

  python3 scripts/nba_h1tt_check.py      # last line: ALL NBA H1TT CHECKS PASS
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path[:0] = [SKILL, os.path.join(SKILL, "..", "nba-ast-pts-sgp")]
import book  # noqa: E402
import builds as B  # noqa: E402
import game_lines as G  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import scan_polymarket as P  # noqa: E402
import scan_prophetx as X  # noqa: E402

fails = []
dw = B.sgp.devig_worst


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


# The key: every book's name for it
KEY = G.KEY["books"]
ok(KEY["kalshi"].get("KXNBA1HTEAMTOTAL") == "h1tt" and KEY["polymarket"].get("basketball_team_total_points_first_half") == "h1tt"
   and KEY["prophetx"].get("first_half_team_total_points") == "h1tt" and KEY["novig"].get("TEAM_TOTAL_1H") == "h1tt",
   "line_key.json: Kalshi's, Polymarket's, ProphetX's and Novig's first-half team total are h1tt")
ok("h1tt" in G.KINDS and "h1tt" not in G.TOTALS and K.NBA_GAME_SERIES.get("KXNBA1HTEAMTOTAL") == "h1tt"
   and P.NBA_LINES.get("basketball_team_total_points_first_half") == "h1tt" and X.NBA_GAME_SUB.get("first_half_team_total_points") == "h1tt",
   "read by game_lines (a team's line, not a total), Kalshi's and Polymarket's readers (so their feeds watch it) and ProphetX's")
ok(not any(__import__("re").fullmatch(x, "basketball_team_total_points_first_half") for x in G.KEY["not_read"]["polymarket"]),
   "Polymarket's first half no longer listed as not read (its second half still is)")
ok(G.cands("h1tt", "SAS", "MEM", 55.5, "over") == [(("h1tt", "SAS", 55.5), True)]
   and G.cands("h1tt", "SAS", "MEM", 55.5, "under") == [(("h1tt", "SAS", 55.5), False)]
   and G.cands("tt", "SAS", "MEM", 115.5, "over") == [(("tt", "SAS", 115.5), True)] and G.cands("q1tt", "SAS", "MEM", 25.5, "over") == [],
   "cands: an h1tt Over is the line's Yes, its Under the No; the game's team total as before")
# Novig's side: the feed's kinds and its own outcomes
ok(scan.FEED_KINDS.get("TEAM_TOTAL_1H") == "h1tt", "Novig's TEAM_TOTAL_1H takes the other exchanges' feeds (feed_blend)")
m = {"marketType": "TEAM_TOTAL_1H", "strike": 55.5, "outcomes": [{"name": "Over", "subjectId": "s1"}, {"name": "Under", "subjectId": "s1"}]}
ok(scan.feed_cands("h1tt", m, m["outcomes"][0], 0, {"s1": "SAS", "s2": "MEM"}, {"SAS", "MEM"}, lambda n: n) == [(("h1tt", "SAS", 55.5), True)]
   and scan.feed_cands("h1tt", m, m["outcomes"][1], 1, {"s1": "SAS", "s2": "MEM"}, {"SAS", "MEM"}, lambda n: n) == [(("h1tt", "SAS", 55.5), False)],
   "feed_cands: Novig's SAS 1H Over 55.5 is the exchanges' h1tt|SAS|55.5 Yes, its Under the No")
nv = G.novig_games([{"eventId": "e", "marketType": "TOTAL", "description": "MEM @ SAS total", "strike": 231.5, "startsTs": 1,
                     "outcomes": [{"name": "Over"}, {"name": "Under"}]},
                    {"eventId": "e", "marketType": "MONEY", "description": "x", "strike": 0, "startsTs": 1,
                     "outcomes": [{"name": "MEM", "subjectId": "s2"}, {"name": "SAS", "subjectId": "s1"}]},
                    dict(m, eventId="e", description="SAS 55.5 TEAM_TOTAL_1H", startsTs=1)])
ok(("h1tt", "SAS", 55.5) in nv[frozenset(("MEM", "SAS"))]["keys"], "novig_games keys Novig's 1H team total by team and line")

# The data
T = json.load(open(scan.NBA_LINES))
S = T["shapes"]
h1 = {k: v for k, v in S.items() if "1h_tt" in k}
ok(len(h1) >= 90 and all(v["all"] and v["all"]["n"] > 4000 for v in h1.values()), f"the data file measures {len(h1)} first-half team total shapes, each on 4,000+ games")
ok(all(0.47 < v["all"]["pa"] < 0.53 for k, v in h1.items() if k.split("+")[0].endswith(("_1h_tt_over", "_1h_tt_under"))),
   "the first-half team total line worked out of the closing lines sits near the median (each leg hits 47% to 53%)")
r = lambda k: S[k]["all"]["r"]  # noqa: E731
ok(0.6 < r("fav_1h_tt_over+fav_tt_over") < 0.75 and 0.65 < r("fav_1h_tt_over+1h_over") < 0.8 and 0.4 < r("fav_1h_tt_over+over") < 0.6
   and -0.05 < r("fav_1h_tt_over+dog_1h_tt_over") < 0.2,
   f"r: 1H TT + its game TT {r('fav_1h_tt_over+fav_tt_over'):+.3f}, + the 1H total {r('fav_1h_tt_over+1h_over'):+.3f}, "
   f"+ the game total {r('fav_1h_tt_over+over'):+.3f}, the two teams' 1H Overs {r('fav_1h_tt_over+dog_1h_tt_over'):+.3f}")
ok(B.nba_shape_legs("fav_1h_tt_over+fav_tt_over") == (("h1tt", "fav", "over"), ("tt", "fav", "over"))
   and B.nba_shape_legs("dog_1h_tt_under+1h_under") == (("h1tt", "dog", "under"), ("h1tot", None, "under"))
   and B.nba_shape_legs("fav_1q_tt_over+over") is None,
   "nba_shape_legs reads a first-half team total as h1tt (no first-quarter one)")
mine = [s for s, _ in B.nba_shapes(T) if "1h_tt" in s]
ok(mine and all(S[s]["all"]["r"] >= scan.NBA_SHAPE_R for s in mine), f"{len(mine)} of them asked (r 0 or more, as every shape)")

# A made-up slate: SAS (favoured) at MEM, Kalshi's markets with each team's first-half points
now = time.time() * 1000
ST = now + 6 * 3600 * 1000


def row(tk, line, bid, ask, team=None):
    out = {"line": line, "ticker": tk, "event": tk.rsplit("-", 1)[0], "bid": bid, "ask": ask, "size": 500}
    if team:
        out["team"] = team
    return out


C = "26DEC17SASMEM"
kalshi = {C: {"starts": ST,
              "win": [row(f"KXNBAGAME-{C}-SAS", 0, 0.70, 0.71, "SAS"), row(f"KXNBAGAME-{C}-MEM", 0, 0.29, 0.30, "MEM")],
              "cover": [row(f"KXNBASPREAD-{C}-SAS5", 4.5, 0.53, 0.54, "SAS")],
              "over": [row(f"KXNBATOTAL-{C}-232", 231.5, 0.49, 0.50)],
              "tt": [row(f"KXNBATEAMTOTAL-{C}-SAS118", 117.5, 0.50, 0.51, "SAS")],
              "h1over": [row(f"KXNBA1HTOTAL-{C}-116", 115.5, 0.49, 0.51)],
              "h1tt": [row(f"KXNBA1HTEAMTOTAL-{C}-SAS60", 59.5, 0.50, 0.52, "SAS"), row(f"KXNBA1HTEAMTOTAL-{C}-MEM56", 55.5, 0.48, 0.50, "MEM"),
                       row(f"KXNBA1HTEAMTOTAL-{C}-SAS70", 69.5, 0.06, 0.09, "SAS")]}}
EXK = [{"book": "kalshi", "teams": {"SAS", "MEM"}, "starts": ST,
        "rows": {(k, r_.get("team") if k not in G.TOTALS else None, float(r_["line"])): r_ for k, rs in kalshi[C].items() if k != "starts" for r_ in rs}}]
B.novig.catalog = lambda q: []
a = argparse.Namespace(before=None, max=None, max_spread=0.04, kalshi_spread=0.05)


def run(name):
    G.exchanges = lambda before=None, books=G.PM: EXK
    K.use(book.Book(name, nba_game_rows=lambda a_: kalshi))
    drop = B.NBA_SHAPE_DROP.get(name)
    try:
        return B.nbagame_candidates(a)[0]
    finally:
        K.use(book.Book("kalshi"))


for name in ("kalshi", "polymarket", "prophetx"):
    cs = run(name)
    mine = [c for c in cs if any(L["stat"] == "h1tt" for L in c["legs"])]
    ok(len(mine) >= 10, f"{name}: {len(mine)} of its {len(cs)} slips have a first-half team total")
    if name != "kalshi":
        continue
    by = {c["label"]: c for c in cs}
    c = by.get("SAS 1H team total Over 59.5 · SAS team total Over 117.5") or by.get("SAS team total Over 117.5 · SAS 1H team total Over 59.5") or {}
    L = next((x for x in c.get("legs", []) if x["stat"] == "h1tt"), {})
    ok(bool(c) and c["shape"] == "fav_1h_tt_over+fav_tt_over" and L.get("id") == f"KXNBA1HTEAMTOTAL-{C}-SAS60" and L.get("yes") is True
       and L.get("lk") == "h1tt|SAS|59.5" and L.get("side") == "over",
       "Kalshi: SAS 1H team total Over 59.5 with SAS's game team total Over, on Kalshi's markets, line key h1tt|SAS|59.5")
    ok(abs(L.get("p", 0) - dw(0.52, 0.50)[0]) < 1e-9, f"the leg off Kalshi's book by the one rule ({L.get('p', 0):.4f})")
    u = next((x for c_ in cs for x in c_["legs"] if x["id"] == f"KXNBA1HTEAMTOTAL-{C}-MEM56" and x["yes"] is False), None)
    ok(u is not None and u["text"] == "MEM 1H team total Under 55.5" and u["side"] == "under" and abs(u["p"] - dw(0.52, 0.50)[0]) < 1e-9
       and u["lk"] == "h1tt|MEM|55.5~n", "an Under is the No on the same market, its own worst case")
    ok(not any(x["id"].endswith("SAS70") for c_ in cs for x in c_["legs"]), "a first-half rung far from even is not a leg")
    ok(c and abs(c["j"] - B.sgp.joint(c["r"], *[x["p"] for x in c["legs"]])) < 1e-12 and 0.6 < c["r"] < 0.8,
       f"priced at the shape's r ({c.get('r', 0):+.3f})")
    ok(all(c_["shape"] in S and S[c_["shape"]]["all"]["r"] >= 0 for c_ in mine), "every one of them a shape the data measures at r 0 or more")

print("ALL NBA H1TT CHECKS PASS" if not fails else f"{len(fails)} NBA H1TT CHECK(S) FAILED")
sys.exit(1 if fails else 0)
