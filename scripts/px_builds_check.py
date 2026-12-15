#!/usr/bin/env python3
"""ProphetX's readers for the builds added 12-8 (Max: "add those to px. see what you can do"), on made-up public data
in the shape prophetx.co answered that day. No network, no key.

  python3 scripts/px_builds_check.py      # last line: ALL PX BUILDS CHECKS PASS

(a) px_nba_props: a double-double market is one row at 0.5 whose ticker's Yes / No are the market's YES / NO; a steals
    + blocks ladder is rows by line; each row carries Kalshi's book on the same line (book "kalshi") or none (bid 0, ask 1,
    book "prophetx", which never prices a leg); a player the data has on another team is left out.
(b) px_q1_rows: the game's code is "<event id>-<away>-<home>" (ProphetX lists the home team first); a quarter's
    three-way winner is a Yes on the team's own market, the draw "TIE"; a spread line is "team wins by over" with Yes
    on the side giving points; a team's points are keyed (team, line); each row carries Polymarket's book on the same
    market, matched on the two teams, or none. The two-way half moneylines and "First Team to Score" are not read.
(c) nba_builds.CANT has nothing for ProphetX; the NFL board asks the quarters and halves off Polymarket's and Kalshi's books.

The slips built off these readers are pinned by scripts/builders_snapshot_check.py (prophetx:nba, prophetx:nfl).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import socket  # noqa: E402


def _no_net(*a, **k):
    raise OSError("no network in this check")


socket.socket.connect = _no_net
import nba_builds  # noqa: E402
import scan_prophetx as X  # noqa: E402

FAILS = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)


def line_of(oid, ln, lid, **more):
    return dict({"id": oid, "lineID": lid, "line": ln}, **more)


def sel(*pairs):
    return [[{"id": oid, "odds": odds, "stake": 50}] for oid, odds in pairs]


NOW = 2_000_000_000_000
# (a) the NBA game: Celtics at Hawks; Tatum (BOS) and a player the data has on another team
nba_markets = [
    {"id": 1, "subType": "player_to_record_a_double_double", "name": "Jayson Tatum To Record a Double Double", "status": "active",
     "outcomes": [line_of(X.NO, 0, "ddno"), line_of(X.YES, 0, "ddyes")], "selections": sel((X.NO, -150), (X.YES, 120))},
    {"id": 2, "subType": "player_total_steals_blocks", "name": "Jayson Tatum Total Steals & Blocks", "status": "active", "marketLines": [
        {"outcomes": [line_of(X.OVER, 1.5, "sb15o"), line_of(X.UNDER, 1.5, "sb15u")], "selections": sel((X.OVER, -120), (X.UNDER, 100))},
        {"outcomes": [line_of(X.OVER, 2.5, "sb25o"), line_of(X.UNDER, 2.5, "sb25u")], "selections": sel((X.OVER, 150), (X.UNDER, -180))}]},
    {"id": 3, "subType": "player_total_steals", "name": "Someone Else Total Steals", "status": "active", "marketLines": [
        {"outcomes": [line_of(X.OVER, 0.5, "se05o"), line_of(X.UNDER, 0.5, "se05u")], "selections": sel((X.OVER, -200), (X.UNDER, 160))}]},
    {"id": 4, "subType": "player_to_record_a_triple_double", "name": "Jayson Tatum To Record a Triple Double", "status": "active",
     "outcomes": [line_of(X.NO, 0, "tdno"), line_of(X.YES, 0, "tdyes")], "selections": sel((X.NO, -900), (X.YES, 600))},
]
X.px_nfl = lambda before=None, tid=X.NFL, ahead_s=0, cache=None: (   # noqa: E731
    [[NOW + 3600e3, 77, {21: "ATL", 22: "BOS"}, {"Atlanta Hawks": "ATL", "Boston Celtics": "BOS"}, nba_markets]] if tid == X.NBA else
    [[NOW + 7200e3, 88, {11: "NE", 12: "MIN"}, {"New England Patriots": "NE", "Minnesota Vikings": "MIN"}, nfl_markets]])
X.sgp.load = lambda: ({}, {"Jayson Tatum": {"name": "Jayson Tatum", "team_abbr": "BOS"}, "Someone Else": {"name": "Someone Else", "team_abbr": "LAL"}})
X.kal.kalshi_props = lambda before=None, series=None: {"jaysontatum": {"name": "Jayson Tatum", "team": "BOS", "starts": NOW + 3600e3, "game": "G",
    "stats": {"dd": [{"line": 1.0, "ticker": "KXNBA2D-x", "bid": 0.44, "ask": 0.46, "size": 900}],
              "stk": [{"line": 1.5, "ticker": "KXNBASTOCK-x", "bid": 0.52, "ask": 0.54, "size": 800}]}}}
props = X.px_nba_props(None, {"KXNBA2D": "dd", "KXNBASTOCK": "stk", "KXNBASTL": "stl"})
t = props.get("jaysontatum") or {}
dd = (t.get("stats") or {}).get("dd") or []
ok(len(dd) == 1 and dd[0]["line"] == X.DD_LINE and dd[0]["book"] == "kalshi" and (dd[0]["bid"], dd[0]["ask"]) == (0.44, 0.46),
   "a double-double: one row at 0.5, Kalshi's book on it whatever Kalshi's strike")
tk = X.TICK.get(dd[0]["ticker"]) if dd else None
ok(tk and tk["yes"] == "ddyes" and tk["no"] == "ddno" and tk["oy"] == X.YES and tk["ly"] == 0.0, "its Yes and No are the market's YES and NO, quoted at line 0")
sb = (t.get("stats") or {}).get("stk") or []
ok([r["line"] for r in sb] == [1.5, 2.5] and sb[0]["book"] == "kalshi" and sb[1]["book"] == "prophetx" and (sb[1]["bid"], sb[1]["ask"]) == (0.0, 1.0),
   "steals + blocks: a row a line, Kalshi's book where it has the line, else none (ProphetX's own never prices one)")
ok("someoneelse" not in props, "a player the data has on another team is left out")
ok(t.get("team") == "BOS" and t.get("game") == "77", "his team is the data's, his game ProphetX's event")

# (b) the NFL game: Vikings at Patriots (ProphetX lists the Patriots, at home, first)
nfl_markets = [
    {"id": 10, "subType": "1st_quarter_moneyline_3_way", "name": "New England Patriots To Win (1st Quarter)", "status": "active",
     "outcomes": [line_of(X.NO, 0, "q1neno"), line_of(X.YES, 0, "q1neyes")]},
    {"id": 11, "subType": "1st_quarter_moneyline_3_way", "name": "Draw (1st Quarter)", "status": "active",
     "outcomes": [line_of(X.NO, 0, "q1tno"), line_of(X.YES, 0, "q1tyes")]},
    {"id": 12, "subType": "1st_quarter_spread", "name": "1st Quarter Spread", "status": "active", "marketLines": [
        {"outcomes": [line_of(1714, -2.5, "q1s-ne", competitorId=11), line_of(1715, 2.5, "q1s-min", competitorId=12)]},
        {"outcomes": [line_of(1714, 1.5, "q1s2-ne", competitorId=11), line_of(1715, -1.5, "q1s2-min", competitorId=12)]}]},
    {"id": 13, "subType": "first_half_team_total_points", "name": "Minnesota Vikings: 1st Half Team Total Points", "status": "active", "marketLines": [
        {"outcomes": [line_of(X.OVER, 10.5, "h1min-o"), line_of(X.UNDER, 10.5, "h1min-u")]}]},
    {"id": 14, "subType": "first_half_moneyline", "name": "First Half Moneyline", "status": "active",
     "outcomes": [line_of(4, 0, "h1ml-ne", competitorId=11), line_of(5, 0, "h1ml-min", competitorId=12)]},
    {"id": 15, "subType": "first_team_to_score", "name": "First Team to Score", "status": "active",
     "outcomes": [line_of(4, 0, "fts-ne", competitorId=11), line_of(5, 0, "fts-min", competitorId=12)]},
]
import scan_polymarket  # noqa: E402
scan_polymarket.poly_q1_rows = lambda a: {"nfl-min-ne": {"starts": NOW, "q1win": {"NE": {"bid": 0.40, "ask": 0.42}, "MIN": {"bid": 0.30, "ask": 0.32},
                                                                                "TIE": {"bid": 0.2, "ask": 0.3}},
                                                         "h1tt": {("MIN", 10.5): {"bid": 0.48, "ask": 0.50}}}}


class A:
    before = None


g = X.px_q1_rows(A())
ok(list(g) == ["88-MIN-NE"], "the game's code: event id, then away, then home")
G = g.get("88-MIN-NE") or {}
w = G.get("q1win") or {}
ok(set(w) == {"NE", "TIE"} and X.TICK[w["NE"]["ticker"]]["yes"] == "q1neyes" and (w["NE"]["bid"], w["NE"]["ask"]) == (0.40, 0.42),
   "a quarter's winner: Yes on the team's own three-way market, Polymarket's book on it; the draw is TIE")
cov = G.get("q1cov") or {}
ok(set(cov) == {("NE", 2.5), ("MIN", 1.5)} and X.TICK[cov[("MIN", 1.5)]["ticker"]]["yes"] == "q1s2-min" and cov[("NE", 2.5)]["bid"] is None,
   "a spread line: the team giving points wins by over it (Yes), no book where Polymarket has none")
tt = G.get("h1tt") or {}
ok(list(tt) == [("MIN", 10.5)] and (tt[("MIN", 10.5)]["bid"], tt[("MIN", 10.5)]["ask"]) == (0.48, 0.50), "a team's first-half points: (team, line)")
ok(not any(k in G for k in ("h1win", "ftd")), "First Team to Score is not read, nor a three-way half winner")
h1 = G.get("h1ml") or {}
ok(set(h1) == {"NE", "MIN"} and X.TICK[h1["MIN"]["ticker"]]["yes"] == "h1ml-min" and X.TICK[h1["MIN"]["ticker"]]["no"] == "h1ml-ne",
   "the two-way half moneyline (12-9): a row a team, Yes on the team, No on the other")
ok(h1["NE"]["bid"] is None, "no book where Polymarket has no first-half winner")
scan_polymarket.poly_q1_rows = lambda a: {"nfl-min-ne": {"starts": NOW, "h1win": {"NE": {"bid": 0.50, "ask": 0.52}, "MIN": {"bid": 0.38, "ask": 0.40},
                                                                                "TIE": {"bid": 0.07, "ask": 0.09}}}}
h1 = X.px_q1_rows(A())["88-MIN-NE"]["h1ml"]
ok(abs(h1["NE"]["bid"] - 0.50 / 0.92) < 1e-9 and abs(h1["MIN"]["ask"] - 0.40 / 0.92) < 1e-9,
   "its book is Polymarket's three-way winner over one less the tie (8c mid): a tied half no bet")

# (b2) the two-way first-half moneyline (the NBA's h1ml): a market with a third outcome (a tie) is three-way, not read
h1 = lambda *more: [[NOW + 3600e3, 77, {21: "ATL", 22: "BOS"}, {}, [  # noqa: E731
    {"id": 30, "subType": "first_half_moneyline", "name": "First Half Moneyline", "status": "active",
     "outcomes": [line_of(4, 0, "h1-atl", competitorId=21), line_of(5, 0, "h1-bos", competitorId=22), *more]},
    {"id": 31, "subType": "moneyline", "name": "Moneyline", "status": "active",
     "outcomes": [line_of(4, 0, "ml-atl", competitorId=21), line_of(5, 0, "ml-bos", competitorId=22)]}]]]
subs = {"first_half_moneyline": "h1ml", "moneyline": "win"}
two_way = X.px_nfl_games(A(), lambda before: h1(), subs)["77"]
ok(sorted(r["team"] for r in two_way.get("h1ml") or []) == ["ATL", "BOS"], "a first-half moneyline of two outcomes: a row a team")
for what, third in (("a tie outcome with no team", line_of(6, 0, "h1-tie")), ("a third outcome under another id", line_of(6, 0, "h1-tie", competitorId=99))):
    three = X.px_nfl_games(A(), lambda before: h1(third), subs)["77"]
    ok("h1ml" not in three and len(three.get("win") or []) == 2, f"a first-half moneyline with {what}: not read (the game's moneyline still is)")

# (b3) a refused read (SystemExit, as _pget raises) inside a build is that build's slips missing, not the pass ending
import argparse  # noqa: E402


def refused(b):
    raise SystemExit("ProphetX's /events answered 403.")


for name in ("candidates", "stock_candidates", "nbaline_candidates", "nbagame_candidates"):
    setattr(X.kal, name, refused)
ns = argparse.Namespace(before=None, max_spread=0.04, hi=0.9, leg_min=0.1, min_r=0.1, no_nest=False, max_fair=0, pts_floor=0,
                        pts_floor_line=0, unders=False)
try:
    soft = (X.px_build_candidates(ns), X.game_candidates(ns))
except SystemExit:
    soft = None
ok(soft == ([], []), "a refused read in the shared builds or the game lines: no slips from them, the pass goes on")

# (c)
ok(set(nba_builds.CANT["prophetx"]) == {"feed", "split"}, "ProphetX builds every NBA build but Passer + scorer (off 12-15) and Teammates split (Novig only, 12-15; nba_builds.CANT)")
ok(set(X.PX_BUILDS) | {"pts3", "pairs", "combined", "mates", "game", "astpts"} == set(nba_builds.IDS) - {"split"}, "ProphetX's own builds and the shared ones cover every build but Teammates split")
ok("nflq1" in X.NFL_KINDS and X.px_book("nfl").nfl_q1_books == ("polymarket", "kalshi"),
   "the NFL board asks the quarters and halves, each leg priced off Polymarket's and Kalshi's books")

print("ALL PX BUILDS CHECKS PASS" if not FAILS else f"{len(FAILS)} PX BUILDS CHECKS FAILED")
sys.exit(1 if FAILS else 0)
