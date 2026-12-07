#!/usr/bin/env python3
"""Checks for the NFL 1Q + first TD board (scan_kalshi.nflq1_candidates), with made-up markets: no network, no key.

  python3 scripts/nfl_q1_check.py      # last line: ALL NFL Q1 CHECKS PASS
"""
import json
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
import scan_kalshi as K  # noqa: E402

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def row(t, bid, ask):
    return {"ticker": t, "event": t.rsplit("-", 1)[0], "bid": bid, "ask": ask}


T = json.load(open(K.NFL_Q1_DATA))
ok(0.7 <= T["r"] <= 0.9 and T["games"] >= 1000, f"the data file's r {T['r']} over {T['games']} games")

a = types.SimpleNamespace(kalshi_spread=0.05, max_spread=0.04, max=None, before=None)
mine = {"26DEC07DALSEA": {"starts": 9e12,
                          "q1": {"DAL": row("KXNFL1Q-26DEC07DALSEA-DAL", 0.30, 0.31), "SEA": row("KXNFL1Q-26DEC07DALSEA-SEA", 0.47, 0.48),
                                 "TIE": row("KXNFL1Q-26DEC07DALSEA-TIE", 0.21, 0.22)},
                          "ftd": {"DAL": row("KXNFLFIRSTTDTEAM-26DEC07DALSEA-DAL", 0.38, 0.40), "SEA": row("KXNFLFIRSTTDTEAM-26DEC07DALSEA-SEA", 0.59, 0.61),
                                  "NONE": row("KXNFLFIRSTTDTEAM-26DEC07DALSEA-NONE", 0.0, 0.01)}},
        # one team's first-touchdown book too wide on both books: no slip for that team
        "26DEC13LACLV": {"starts": 9e12,
                         "q1": {"LAC": row("KXNFL1Q-26DEC13LACLV-LAC", 0.40, 0.41), "LV": row("KXNFL1Q-26DEC13LACLV-LV", 0.35, 0.36)},
                         "ftd": {"LAC": row("KXNFLFIRSTTDTEAM-26DEC13LACLV-LAC", 0.40, 0.55), "LV": row("KXNFLFIRSTTDTEAM-26DEC13LACLV-LV", 0.40, 0.42)}}}
other = {"nfl-dal-sea-2026-12-07": {"starts": 9e12,
                                    "q1": {"DAL": row("atc-q1-dal", 0.31, 0.35), "SEA": row("atc-q1-sea", 0.48, 0.49)},
                                    "ftd": {"DAL": row("astatc-ftd-dal", 0.38, 0.40), "SEA": row("astatc-ftd-sea", 0.60, 0.61)}}}
K.nfl_q1_rows, K.nfl_q1_other = (lambda a_: mine), (lambda a_: other)
cs, d = K.nflq1_candidates(a)
by = {c["player"]: c for c in cs}
ok(set(by) == {"SEA vs DAL", "DAL vs SEA", "LV vs LAC"}, f"slips: {sorted(by)} (LAC's first-TD book too wide)")
sea = by.get("SEA vs DAL") or {}
ok(sea.get("label") == "SEA wins 1Q · SEA scores first TD", f"label: {sea.get('label')}")
ok([L["id"] for L in sea.get("legs", [])] == ["KXNFL1Q-26DEC07DALSEA-SEA", "KXNFLFIRSTTDTEAM-26DEC07DALSEA-SEA"], "the legs are this book's markets")
ok(all(L["yes"] and L["event"].startswith(("KXNFL1Q-", "KXNFLFIRSTTDTEAM-")) for L in sea.get("legs", [])), "each leg Yes on its own event")
ok(sea.get("shape") == "q1ftd" and sea.get("kind") == "game" and sea.get("event") == "26DEC07DALSEA", "shape, kind and the game's code")
ok(sea.get("game") == "DAL @ SEA", f"away @ home: {sea.get('game')}")
q1 = sea["legs"][0]
ok(q1["src"] == "both" and abs(q1["p"] - (K.sgp.devig_worst(0.48, 0.53)[0] + K.sgp.devig_worst(0.49, 0.52)[0]) / 2) < 1e-9,
   f"1Q leg: the two books' devigs averaged where they are a cent apart ({q1['p']:.4f}, {q1['src']})")
ok(abs(sea["j"] - K.sgp.joint(T["r"], *[L["p"] for L in sea["legs"]])) < 1e-12, f"joint at the data's r: {sea['j']:.4f} (+{K.sgp.american(sea['j'])})")
ok(0.40 <= sea["j"] <= 0.45, "SEA 1Q + SEA first TD lands near the 41-43% worked out by hand on 12-7")
dal = by.get("DAL vs SEA") or {}
want = (K.sgp.devig_worst(0.31, 0.70)[0] + K.sgp.devig_worst(0.35, 0.69)[0]) / 2
ok(dal and dal["legs"][0]["src"] == "both" and abs(dal["legs"][0]["p"] - want) < 1e-9,
   "books 1c and 4c wide: still the two combined, not the tighter (Max, 12-7: \"the FV of the 2 books combined\")")
lv = by.get("LV vs LAC") or {}
ok(all(L["src"] == "kalshi" for L in lv.get("legs", [])), "a game the other book doesn't list: this book's own books")

# refresh: the legs read again off both books (q1_again), the joint at the row's own r
import copy  # noqa: E402
c = copy.deepcopy(sea)
mine["26DEC07DALSEA"]["ftd"]["SEA"] = row("KXNFLFIRSTTDTEAM-26DEC07DALSEA-SEA", 0.63, 0.64)
other["nfl-dal-sea-2026-12-07"]["ftd"]["SEA"] = row("astatc-ftd-sea", 0.62, 0.64)
why = K.reprice(c, types.SimpleNamespace(**dict(vars(a), league="nfl")))
want = (K.sgp.devig_worst(0.64, 0.37)[0] + K.sgp.devig_worst(0.64, 0.38)[0]) / 2
ok(why is None and abs(c["legs"][1]["p"] - want) < 1e-9 and c["legs"][1]["src"] == "both", f"refresh reads both books again: first TD {c['legs'][1]['p']:.4f}")
ok(abs(c["j"] - K.sgp.joint(sea["r"], c["legs"][0]["p"], c["legs"][1]["p"])) < 1e-12 and c["j"] > sea["j"], "refresh: the joint at the row's r, up with the leg")
mine["26DEC07DALSEA"]["ftd"].pop("SEA")
ok(K.reprice(copy.deepcopy(sea), types.SimpleNamespace(**dict(vars(a), league="nfl"))) is not None, "refresh: a leg gone from the book is refused")

K.NFL_Q1_BOOKS = ("polymarket", "kalshi")
cs, _ = K.nflq1_candidates(a)
ok(any(L["src"] == "polymarket" for c in cs for L in c["legs"]), "on Polymarket's scan the legs name Polymarket as this book")

print("\n" + ("ALL NFL Q1 CHECKS PASS" if not fails else f"{len(fails)} NFL Q1 CHECK(S) FAILED"))
sys.exit(1 if fails else 0)
