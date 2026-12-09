#!/usr/bin/env python3
"""Checks for the NFL 1Q / 1H board (scan_kalshi.nflq1_candidates), with made-up markets: no network, no key.

  python3 scripts/nfl_q1_check.py      # last line: ALL NFL Q1 CHECKS PASS
"""
import copy
import json
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
import scan_kalshi as K  # noqa: E402
import builds  # noqa: E402  the builders' own constants (NFL_Q1_PER_GAME) are set here

fails = []
dw = K.sgp.devig_worst


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def row(t, bid, ask):
    # size: 500 on the thinner side, a deep book (12-9: a line is weighed by size over width, as a prop; a book of no
    # known size is thin, and two thin books are the tighter alone)
    return {"ticker": t, "event": t.rsplit("-", 1)[0], "bid": bid, "ask": ask, "size": 500}


T = json.load(open(K.NFL_Q1_DATA))
P = T.get("pairs") or {}
ok(0.7 <= T["r"] <= 0.9 and T["games"] >= 1000, f"the data file's r {T['r']} over {T['games']} games")
asked = {k: v for k, v in P.items() if K.nflq1_floor(k) <= v <= K.NFL_Q1_MAX_R}
ok(len(asked) >= 60 and all(k in P for k in ("q1win+ftd", "h1cov+h1tt", "ftd+h1tt", "q2win+h1win", "q4tot+h2tot", "h2tt+tt")),
   f"the data file: {len(P)} pairs, {len(asked)} asked (two lines from 0, with a team prop from 0.30, to 0.90; Max 12-8), the screenshots' among them")
ok(P["tt+tds"] > K.NFL_Q1_MAX_R and all(P.get(f"{p}win+{p}cov") is None for p in K.NFL_Q1_PERIODS),
   "not asked: team TDs with team points (the same bet), a winner with its own spread (not fitted)")
ok(K.NFL_Q1_MIN_R == 0 and K.NFL_Q1_PROP_R == 0.30 and all(v < K.nflq1_floor(k) for k, v in P.items() if "fgs" in k), "field goals pair with nothing at 0.30")

a = types.SimpleNamespace(kalshi_spread=0.05, max_spread=0.04, max=None, before=None)
G = "26DEC07DALSEA"
mine = {G: {"starts": 9e12,
            "q1win": {"DAL": row(f"KXNFL1Q-{G}-DAL", 0.30, 0.31), "SEA": row(f"KXNFL1Q-{G}-SEA", 0.47, 0.48), "TIE": row(f"KXNFL1Q-{G}-TIE", 0.21, 0.22)},
            "ftd": {"DAL": row(f"KXNFLFIRSTTDTEAM-{G}-DAL", 0.38, 0.40), "SEA": row(f"KXNFLFIRSTTDTEAM-{G}-SEA", 0.59, 0.61),
                    "NONE": row(f"KXNFLFIRSTTDTEAM-{G}-NONE", 0.0, 0.01)},
            "h1win": {"DAL": row(f"KXNFL1H-{G}-DAL", 0.33, 0.34), "SEA": row(f"KXNFL1H-{G}-SEA", 0.60, 0.61)},
            # SEA -3.5 near even, -7.5 too far; -3 a whole number (it can push)
            "h1cov": {("SEA", 3.5): row(f"KXNFL1HSPREAD-{G}-SEA4", 0.49, 0.50), ("SEA", 7.5): row(f"KXNFL1HSPREAD-{G}-SEA8", 0.24, 0.25),
                      ("SEA", 3.0): row(f"KXNFL1HSPREAD-{G}-SEA3", 0.52, 0.53)},
            "h1tt": {("SEA", 13.5): row(f"KXNFL1HTEAMTOTAL-{G}-SEA14", 0.52, 0.53), ("DAL", 10.5): row(f"KXNFL1HTEAMTOTAL-{G}-DAL11", 0.47, 0.49)},
            "q1tot": {9.5: row(f"KXNFL1QTOTAL-{G}-10", 0.48, 0.50)},
            "q2win": {"SEA": row(f"q2-{G}-SEA", 0.55, 0.56), "DAL": row(f"q2-{G}-DAL", 0.30, 0.31), "TIE": row(f"q2-{G}-TIE", 0.13, 0.15)},
            "tt": {("SEA", 27.5): row(f"tt-{G}-SEA27", 0.55, 0.56), ("SEA", 14.5): row(f"tt-{G}-SEA14", 0.93, 0.94)},
            "h1tot": {24.5: row(f"KXNFL1HTOTAL-{G}-25", 0.50, 0.51), 30.5: row(f"KXNFL1HTOTAL-{G}-31", 0.20, 0.21)}},
        # one team's first-touchdown book too wide on both books: no first-TD slip for that team
        "26DEC13LACLV": {"starts": 9.1e12,
                         "q1win": {"LAC": row("KXNFL1Q-26DEC13LACLV-LAC", 0.40, 0.41), "LV": row("KXNFL1Q-26DEC13LACLV-LV", 0.35, 0.36)},
                         "ftd": {"LAC": row("KXNFLFIRSTTDTEAM-26DEC13LACLV-LAC", 0.40, 0.55), "LV": row("KXNFLFIRSTTDTEAM-26DEC13LACLV-LV", 0.40, 0.42)}}}
other = {"nfl-dal-sea-2026-12-07": {"starts": 9e12,
                                    "q1win": {"DAL": row("q1-dal", 0.31, 0.35), "SEA": row("q1-sea", 0.48, 0.49)},
                                    "ftd": {"DAL": row("ftd-dal", 0.38, 0.40), "SEA": row("ftd-sea", 0.60, 0.61)},
                                    "h1cov": {("SEA", 3.5): row("h1sp-sea", 0.50, 0.51)},
                                    "h1tt": {("SEA", 13.5): row("h1tt-sea", 0.51, 0.53)}}}
K.nfl_q1_rows, K.nfl_q1_other = (lambda a_: mine), (lambda a_: other)
cs, d = K.nflq1_candidates(a)
by = {c["label"]: c for c in cs}
print("  " + "\n  ".join(f"{c['shape']:22} {c['label']}" for c in cs))

sea = by.get("SEA wins 1Q · SEA scores first TD") or {}
ok(bool(sea), "the first build asked: SEA wins 1Q · SEA scores first TD")
ok([L["id"] for L in sea.get("legs", [])] == [f"KXNFL1Q-{G}-SEA", f"KXNFLFIRSTTDTEAM-{G}-SEA"], "the legs are this book's markets")
ok(sea.get("shape") == "nfl:q1win+ftd" and sea.get("kind") == "game" and sea.get("event") == G and sea.get("player") == "SEA vs DAL",
   "shape, kind, the game's code and the team")
ok(sea.get("game") == "DAL @ SEA", f"away @ home: {sea.get('game')}")
ok(abs(sea.get("r", 0) - P["q1win+ftd"]) < 1e-12, "the pair's r from the data file")
q1 = sea["legs"][0]
ok(q1["src"] == "both" and abs(q1["p"] - (dw(0.48, 0.53)[0] + dw(0.49, 0.52)[0]) / 2) < 1e-9, f"1Q leg: the two books' devigs averaged ({q1['p']:.4f})")
ok(abs(sea["j"] - K.sgp.joint(sea["r"], *[L["p"] for L in sea["legs"]])) < 1e-12, f"joint at the pair's r: {sea['j']:.4f}")
ok(0.40 <= sea["j"] <= 0.45, "SEA 1Q + SEA first TD lands near the 41-43% worked out by hand on 12-7")
dal = by.get("DAL wins 1Q · DAL scores first TD") or {}
# The one rule, a prop's too since 12-9 (book_util.depth_fair; Max: "The FV should be the same way ... Liquidity
# levels"): both books count, each by its size over its width, so the 1c book has four times the 4c book's weight.
# (12-7: averaged at any widths. 12-8: the tighter alone, the two combined only within a cent.)
ok(dal and dal["legs"][0]["src"] == "both"
   and abs(dal["legs"][0]["p"] - (dw(0.31, 0.70)[0] / 0.01 + dw(0.35, 0.69)[0] / 0.04) / (1 / 0.01 + 1 / 0.04)) < 1e-9,
   "books 1c and 4c wide, both deep: the two by 1 / width")

# the screenshots of 12-7: SEA 1H o13.5 with SEA first TD, and with SEA 1H -3.5
tt_ftd = by.get("SEA scores first TD · SEA 1H Over 13.5") or {}
ok(tt_ftd.get("shape") == "nfl:ftd+h1tt" and tt_ftd["legs"][1]["src"] == "both", "SEA 1H Over 13.5 + SEA first TD, both books")
cov_tt = by.get("SEA -3.5 1H · SEA 1H Over 13.5") or {}
ok(cov_tt.get("shape") == "nfl:h1cov+h1tt" and cov_tt["legs"][0]["line"] == -3.5 and cov_tt["legs"][0]["yes"],
   "SEA 1H -3.5 + SEA 1H Over 13.5: Yes on SEA4, the line nearest even (not -7.5, not the whole number 3)")
ok(not any(L["id"].endswith(("SEA8", "SEA3")) for c in cs for L in c["legs"]), "a far line and a whole number are not asked")
dal_cov = [c for c in cs if c["player"] == "DAL vs SEA" and c["legs"][0]["stat"] == "h1cov"]
ok(dal_cov and dal_cov[0]["legs"][0]["yes"] is False and dal_cov[0]["legs"][0]["line"] == 3.5 and dal_cov[0]["key"].split(",")[0].endswith(":n")
   and dal_cov[0]["legs"][0]["text"] == "DAL +3.5 1H", "DAL +3.5 1H: No on Seattle's spread market, marked :n in the key")
ok(abs(dal_cov[0]["legs"][0]["p"] - (dw(0.50, 0.51)[1] + dw(0.51, 0.50)[1]) / 2) < 1e-9 if dal_cov else False, "a No leg's chance is the No side of both books")
ok(not any(c["shape"] in ("nfl:q1win+h1cov",) and c["legs"][0]["text"].startswith("SEA") and c["legs"][1]["text"].startswith("DAL") for c in cs),
   "a team's pairs are its own side only")
ok(not any({L["stat"] for L in c["legs"]} == {"h1win", "h1cov"} or {L["stat"] for L in c["legs"]} == {"q1win", "q1cov"} for c in cs),
   "a winner with its own spread is not asked (one bet)")
ok(not any({L["stat"] for L in c["legs"]} & {"q1tot", "h1tot"} and {L["stat"] for L in c["legs"]} & {"q1win", "h1win", "ftd"} for c in cs),
   "a total with a winner or first TD is not asked (r about 0)")

tot = [c for c in cs if c["shape"] == "nfl:q1tot+h1tot"]
ok(sorted(c["label"] for c in tot) == ["1Q Over 9.5 · 1H Over 24.5", "1Q Under 9.5 · 1H Under 24.5"] and all(c["player"] == "DAL @ SEA" for c in tot),
   f"the game's totals, Over + Over and Under + Under: {[c['label'] for c in tot]}")
un = next((c for c in tot if "Under" in c["label"]), {})
ok(un and all(L["side"] == "under" and L["yes"] is False for L in un["legs"]) and abs(un["legs"][0]["p"] - dw(0.50, 0.52)[1]) < 1e-9,
   "an Under is a No on the Over market, Kalshi's book alone where Polymarket has none")
ok(any(c["shape"] == "nfl:h1tot+h1tt" and c["label"] == "1H Over 24.5 · SEA 1H Over 13.5" for c in cs), "a team's 1H points with the 1H total")
# Polymarket's other quarters, second half and a team's game points (12-7)
q2 = by.get("SEA wins 2Q · SEA wins 1H") or {}
ok(q2.get("shape") == "nfl:q2win+h1win" and abs(q2["r"] - P["q2win+h1win"]) < 1e-12, "SEA wins 2Q + SEA wins 1H, at its own r")
ok("SEA 1H Over 13.5 · SEA Over 27.5 pts" in by and "SEA 1H Under 13.5 · SEA Under 27.5 pts" in by,
   "two of a team's own lines: Over + Over and Under + Under")
ok("SEA wins 1H · SEA Under 27.5 pts" not in by and not any("Under" in c["label"] and ("wins" in c["label"] or "first TD" in c["label"]) for c in cs),
   "no Under with a winner or first TD")

lv = [c for c in cs if c["event"] == "26DEC13LACLV"]
ok([c["label"] for c in lv] == ["LV wins 1Q · LV scores first TD"] and all(L["src"] == "kalshi" for L in lv[0]["legs"]),
   "LAC's first-TD book too wide: no LAC slip; a game the other book doesn't list: this book's own")
ok([c["event"] for c in cs] == sorted((c["event"] for c in cs), key=lambda e: e != G), "the soonest game first")
ok(len({c["key"] for c in cs}) == len(cs), "every slip's key is its own")

# refresh: the legs read again off both books (q1_again through reprice), the joint at the row's own r
c = copy.deepcopy(sea)
mine[G]["ftd"]["SEA"] = row(f"KXNFLFIRSTTDTEAM-{G}-SEA", 0.63, 0.64)
other["nfl-dal-sea-2026-12-07"]["ftd"]["SEA"] = row("ftd-sea", 0.62, 0.64)
why = K.reprice(c, types.SimpleNamespace(**dict(vars(a), league="nfl")))
want = (dw(0.64, 0.37)[0] / 0.01 + dw(0.64, 0.38)[0] / 0.02) / (1 / 0.01 + 1 / 0.02)   # 1c and 2c wide: by 1 / width
ok(why is None and abs(c["legs"][1]["p"] - want) < 1e-9 and c["legs"][1]["src"] == "both", f"refresh reads both books again: first TD {c['legs'][1]['p']:.4f}")
ok(abs(c["j"] - K.sgp.joint(sea["r"], c["legs"][0]["p"], c["legs"][1]["p"])) < 1e-12 and c["j"] > sea["j"], "refresh: the joint at the row's r, up with the leg")
c = copy.deepcopy(cov_tt)
mine[G]["h1cov"][("SEA", 3.5)] = row(f"KXNFL1HSPREAD-{G}-SEA4", 0.44, 0.45)
ok(K.reprice(c, types.SimpleNamespace(**dict(vars(a), league="nfl"))) is None and c["legs"][0]["p"] < cov_tt["legs"][0]["p"], "refresh of a spread slip")
mine[G]["ftd"].pop("SEA")
ok(K.reprice(copy.deepcopy(sea), types.SimpleNamespace(**dict(vars(a), league="nfl"))) is not None, "refresh: a leg gone from the book is refused")

K.NFL_Q1_BOOKS = ("polymarket", "kalshi")
cs, _ = K.nflq1_candidates(a)
ok(any(L["src"] == "polymarket" for c in cs for L in c["legs"]), "on Polymarket's scan the legs name Polymarket as this book")

# the Polymarket reader's shape: its spread keys by the team laying points
import scan_polymarket as PM  # noqa: E402
ok(set(K.NFL_Q1_SERIES.values()) < set(PM.Q1_TYPES.values()) and len(PM.Q1_TYPES) == 25,
   "Polymarket's market types: Kalshi's eight kinds and seventeen more")
ok(set(PM.Q1_TYPES.values()) <= set(K.NFL_Q1_THREE + K.NFL_Q1_COVER + K.NFL_Q1_TOTAL) | set(K.NFL_Q1_POINTS), "each a kind the board reads")

# a game with more slips than NFL_Q1_PER_GAME: the most lift kept; a refresh still finds a slip past it
K.NFL_Q1_BOOKS = ("kalshi", "polymarket")
builds.NFL_Q1_PER_GAME, keep = 5, builds.NFL_Q1_PER_GAME   # the builders' own (builds.py)
few, _ = K.nflq1_candidates(a)
dal_sea = [c for c in few if c["event"] == G]
ok(len(dal_sea) == 5 and [c["j"] * c["legs_x"] for c in dal_sea] == sorted((c["j"] * c["legs_x"] for c in dal_sea), reverse=True), "five a game, the most lift first")
past = next(c for c in cs if c["event"] == G and c["key"] not in {x["key"] for x in dal_sea})
ok(K.q1_again(copy.deepcopy(past), a) is None, f"a refresh finds a slip past the cap: {past['label']}")
builds.NFL_Q1_PER_GAME = keep

print("\n" + ("ALL NFL Q1 CHECKS PASS" if not fails else f"{len(fails)} NFL Q1 CHECK(S) FAILED"))
sys.exit(1 if fails else 0)
