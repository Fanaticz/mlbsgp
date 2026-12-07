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

fails = []
dw = K.sgp.devig_worst


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def row(t, bid, ask):
    return {"ticker": t, "event": t.rsplit("-", 1)[0], "bid": bid, "ask": ask}


T = json.load(open(K.NFL_Q1_DATA))
P = T.get("pairs") or {}
ok(0.7 <= T["r"] <= 0.9 and T["games"] >= 1000, f"the data file's r {T['r']} over {T['games']} games")
ok(all(f"{x}+{y}" in P for x, y in K.NFL_Q1_TEAM_PAIRS + K.NFL_Q1_TOTAL_PAIRS), "the data file has an r for every pair asked")
ok(all(0.3 <= P[k] <= 0.9 for k in P), f"each pair's r between 0.30 and 0.90: {min(P.values()):.3f} to {max(P.values()):.3f}")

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
ok(dal and dal["legs"][0]["src"] == "both" and abs(dal["legs"][0]["p"] - (dw(0.31, 0.70)[0] + dw(0.35, 0.69)[0]) / 2) < 1e-9,
   "books 1c and 4c wide: the two combined (Max, 12-7: \"the FV of the 2 books combined\")")

# the screenshots of 12-7: SEA 1H o13.5 with SEA first TD, and with SEA 1H -3.5
tt_ftd = by.get("SEA 1H Over 13.5 · SEA scores first TD") or {}
ok(tt_ftd.get("shape") == "nfl:h1tt+ftd" and tt_ftd["legs"][0]["src"] == "both", "SEA 1H Over 13.5 + SEA first TD, both books")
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
ok(any(c["shape"] == "nfl:h1tt+h1tot" and c["label"] == "SEA 1H Over 13.5 · 1H Over 24.5" for c in cs), "a team's 1H points with the 1H total")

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
want = (dw(0.64, 0.37)[0] + dw(0.64, 0.38)[0]) / 2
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
ok(set(PM.Q1_TYPES.values()) == set(K.NFL_Q1_SERIES.values()) if isinstance(PM.Q1_TYPES, dict) else len(PM.Q1_TYPES) == 8,
   "Polymarket's market types cover the same eight kinds")

print("\n" + ("ALL NFL Q1 CHECKS PASS" if not fails else f"{len(fails)} NFL Q1 CHECK(S) FAILED"))
sys.exit(1 if fails else 0)
