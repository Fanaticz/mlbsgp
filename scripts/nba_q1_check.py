#!/usr/bin/env python3
"""Checks for the NBA first quarter and half on the NBA game-line boards (builds.nbagame_candidates; Max, 12-8:
"add it"): Kalshi's 1Q winner, spread and total and 1H winner, ProphetX's two-way 1H moneyline, with made-up markets
and the real correlations (public/data/nba_line_correlations.json). No network, no key.

  python3 scripts/nba_q1_check.py      # last line: ALL NBA Q1 CHECKS PASS
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path[:0] = [SKILL, os.path.join(SKILL, "..", "nba-ast-pts-sgp")]
os.environ["SHARP_BLEND"] = "0"
import book  # noqa: E402
import builds as B  # noqa: E402
import game_lines as G  # noqa: E402
import pinnacle  # noqa: E402
import scan_kalshi as K  # noqa: E402

fails = []
dw = B.sgp.devig_worst


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


T = json.load(open(B.scan.NBA_LINES))
S = T["shapes"]
ok(all(k in S for k in ("fav_1q_win+fav_ml", "fav_1q_cover+fav_cover", "1q_over+over", "fav_1h_win+fav_ml", "fav_1h_ml+over")),
   f"the data file measures the 1Q and 1H shapes ({len(S)} shapes)")
ok(0.30 < S["fav_1q_win+fav_ml"]["all"]["r"] < 0.50 and 0.55 < S["fav_1h_win+fav_ml"]["all"]["r"] < 0.70 and 0.38 < S["1q_over+over"]["all"]["r"] < 0.55,
   f"r: 1Q winner + ML {S['fav_1q_win+fav_ml']['all']['r']:+.3f}, 1H winner + ML {S['fav_1h_win+fav_ml']['all']['r']:+.3f}, "
   f"1Q Over + Over {S['1q_over+over']['all']['r']:+.3f}")
ok(S["fav_1q_win+fav_ml"]["all"]["n"] == T["games"] and S["fav_1h_ml+fav_ml"]["all"]["n"] < T["games"],
   "a three-way winner keeps a tied period (a tie loses); the two-way 1H moneyline leaves it out (no bet)")
ok(not any(k in S for k in ("fav_1q_win+fav_1q_cover", "fav_1h_win+fav_1h_cover", "fav_1h_ml+fav_1q_win")),
   "not measured: a period's winner with its own spread; the two-way 1H moneyline with a Kalshi-only leg")
ok(all(B.nba_shape_legs(k) for k in S), "every shape in the data file reads (nba_shape_legs)")
ok(B.nba_shape_legs("fav_1q_win+fav_ml") == (("q1win", "fav", "over"), ("ml", "fav", "over"))
   and B.nba_shape_legs("1q_under+under") == (("q1tot", None, "under"), ("tot", None, "under"))
   and B.nba_shape_legs("fav_1q_ml+over") is None, "1Q legs: q1win, q1tot; no two-way 1Q moneyline")

# A made-up slate: SAS (favoured) at MEM, Kalshi's markets, and ProphetX's 1H moneyline.
now = time.time() * 1000
ST = now + 6 * 3600 * 1000


def row(tk, line, bid, ask, team=None):
    r = {"line": line, "ticker": tk, "event": tk.rsplit("-", 1)[0], "bid": bid, "ask": ask}
    if team:
        r["team"] = team
    return r


C = "26DEC08SASMEM"
kalshi = {C: {"starts": ST,
              "win": [row(f"KXNBAGAME-{C}-SAS", 0, 0.70, 0.71, "SAS"), row(f"KXNBAGAME-{C}-MEM", 0, 0.29, 0.30, "MEM")],
              "cover": [row(f"KXNBASPREAD-{C}-SAS5", 4.5, 0.53, 0.54, "SAS")],
              "over": [row(f"KXNBATOTAL-{C}-232", 231.5, 0.49, 0.50)],
              "q1win": [row(f"KXNBA1Q-{C}-SAS", 0, 0.60, 0.62, "SAS"), row(f"KXNBA1Q-{C}-MEM", 0, 0.33, 0.34, "MEM")],
              "q1cover": [row(f"KXNBA1QSPREAD-{C}-SAS3", 2.5, 0.53, 0.54, "SAS"), row(f"KXNBA1QSPREAD-{C}-SAS2", 2.0, 0.56, 0.57, "SAS")],
              "q1over": [row(f"KXNBA1QTOTAL-{C}-58", 57.5, 0.50, 0.52), row(f"KXNBA1QTOTAL-{C}-70", 69.5, 0.03, 0.07)],
              "h1win": [row(f"KXNBA1H-{C}-SAS", 0, 0.65, 0.66, "SAS"), row(f"KXNBA1H-{C}-MEM", 0, 0.29, 0.40, "MEM")]}}
px = {"1704803154": {"starts": ST,
                     "win": [row("px-ml-SAS", 0, 0.69, 0.71, "SAS"), row("px-ml-MEM", 0, 0.29, 0.31, "MEM")],
                     "h1ml": [row("px-h1-SAS", 0, 0.66, 0.69, "SAS"), row("px-h1-MEM", 0, 0.31, 0.34, "MEM")],
                     "over": [row("px-tot", 231.5, 0.48, 0.51)]}}


def novig_m(mid, typ, names, bids, strike=0.0):
    return {"eventId": "nv1", "marketType": typ, "strike": strike, "startsTs": ST, "description": f"MEM @ SAS {typ}" if typ != "TOTAL" else "MEM @ SAS total",
            "outcomes": [{"name": n, "outcomeId": f"{mid}-{i}", "subjectId": n, "bid": {"price": str(b), "qty": 500}} for i, (n, b) in enumerate(zip(names, bids))]}


# Novig: the game's moneyline and total, and its two-way 1H moneyline (MONEY_1H)
NV = [novig_m("ml", "MONEY", ["MEM", "SAS"], [0.29, 0.70]), novig_m("h1", "MONEY_1H", ["MEM", "SAS"], [0.31, 0.67]),
      novig_m("tot", "TOTAL", ["Over", "Under"], [0.49, 0.49], 231.5)]
# Pinnacle: SAS at home; its 1Q spread (period 3) and 1H moneyline (period 1)
PIN = [{"home": "SAS", "away": "MEM", "start": ST / 1000,
        "mk": {(3, "spread", None, -2.5): {"home": (0.535, -112), "away": (0.465, 104)},
               (3, "total", None, 57.5): {"over": (0.5, -110), "under": (0.5, -110)},
               (1, "moneyline", None, 0.0): {"home": (0.67, -210), "away": (0.33, 185)}}}]

B.novig.catalog = lambda q: NV
B.scan.two_way = lambda m: {"p": tuple(float(o["bid"]["price"]) / (float(m["outcomes"][0]["bid"]["price"]) + float(m["outcomes"][1]["bid"]["price"]))
                                       for o in m["outcomes"]), "spread": 0.01, "names": [o["name"] for o in m["outcomes"]]}
pinnacle.lines = lambda lg: PIN
pinnacle.college_match = lambda pin, a_, h_, s_: pin[0]
G.pikkit = lambda *x, **y: {}
a = argparse.Namespace(before=None, max=None, max_spread=0.04, kalshi_spread=0.05)


def run(name, rows, ex):
    G.exchanges = lambda before=None, books=G.PM: ex
    K.use(book.Book(name, nba_game_rows=lambda a_: rows))
    try:
        return B.nbagame_candidates(a)[0]
    finally:
        K.use(book.Book("kalshi"))


EXK = [{"book": "kalshi", "teams": {"SAS", "MEM"}, "starts": ST,
        "rows": {(k, r.get("team") if k not in G.TOTALS else None, float(r["line"])): r for k, rs in kalshi[C].items() if k != "starts" for r in rs}}]
cs = run("kalshi", kalshi, EXK)
by = {c["label"]: c for c in cs}
print("  " + "\n  ".join(f"{c['shape']:26} {c['label']}  r {c['r']:+.3f}" for c in cs if any(x in c["shape"] for x in ("1q", "1h"))))
q = by.get("SAS wins 1Q · SAS moneyline") or {}
ok(bool(q) and q["shape"] == "fav_1q_win+fav_ml" and [L["id"] for L in q["legs"]] == [f"KXNBA1Q-{C}-SAS", f"KXNBAGAME-{C}-SAS"],
   "Kalshi: SAS wins 1Q · SAS moneyline, on Kalshi's markets")
L = q["legs"][0] if q else {}
ok(abs(L.get("p", 0) - dw(0.62, 0.40)[0]) < 1e-9 and L.get("lk") == "q1win|SAS|0" and L.get("yes") is True,
   f"the 1Q winner off Kalshi's own three-way book, its Yes ({L.get('p', 0):.4f})")
ok(q and abs(q["r"] - S["fav_1q_win+fav_ml"]["all"]["r"]) < 0.2 and abs(q["j"] - B.sgp.joint(q["r"], *[x["p"] for x in q["legs"]])) < 1e-12,
   "the shape's r from the data file, the joint at it")
ok(not any(x["id"] == f"KXNBA1H-{C}-MEM" for c in cs for x in c["legs"]), "MEM's 1H winner: Kalshi's book 11c wide, no fair value: not asked")
ok(not any(x["id"].endswith("-70") for c in cs for x in c["legs"]) and not any(x["id"].endswith("SAS2") for c in cs for x in c["legs"]),
   "a 1Q total far from even and a whole-number 1Q spread are not legs")
cv = next((x for c in cs for x in c["legs"] if x["id"] == f"KXNBA1QSPREAD-{C}-SAS3" and x["yes"]), None)
ok(cv is not None and abs(cv["p"] - dw(0.54, 0.47)[0]) < 1e-9 and cv["text"] == "SAS -2.5 1Q" and cv.get("lk") == "q1cover|SAS|2.5",
   "the 1Q spread: Kalshi's book (Pinnacle's period 3 is the books' side, off here with SHARP_BLEND=0)")
ok(any(c["shape"] == "1q_over+over" and [x["text"] for x in c["legs"]] == ["Over 57.5 1Q", "Over 231.5"] for c in cs), "1Q Over + game Over")
ok(any(c["shape"] == "fav_1h_win+fav_ml" for c in cs) and not any(x["stat"] == "h1ml" for c in cs for x in c["legs"]),
   "Kalshi: its three-way 1H winner, never a two-way 1H moneyline")
shapes = {c["shape"] for c in cs}
ok(not any(sh.split("+")[0] in ("fav_1q_win", "dog_1q_win") and "1q_cover" in sh for sh in shapes), "no 1Q winner with a 1Q spread")
ok(all(S[c["shape"]]["all"]["r"] >= B.scan.NBA_SHAPE_R for c in cs if c["shape"] in S), "every slip's shape at r 0 or more (rules.py game_r)")

# ProphetX: its two-way 1H moneyline, priced off Novig's MONEY_1H by the one rule (bid 0.67, ask 1 - 0.31; ProphetX's own
# book never prices a leg)
EXP = [{"book": "prophetx", "teams": {"SAS", "MEM"}, "starts": ST,
        "rows": {(k, r.get("team") if k not in G.TOTALS else None, float(r["line"])): r for k, rs in px["1704803154"].items() if k != "starts" for r in rs}}]
cx = run("prophetx", px, EXP)
h = next((c for c in cx if c["shape"] == "fav_1h_ml+fav_ml"), None)
ok(h is not None and [x["id"] for x in h["legs"]] == ["px-h1-SAS", "px-ml-SAS"], "ProphetX: SAS 1H moneyline · SAS moneyline (fav_1h_ml+fav_ml, one of NBA_GAME_SHAPES)")
hl = h["legs"][0] if h else {}
ok(abs(hl.get("p", 0) - dw(0.69, 0.33)[0]) < 1e-9 and hl.get("nv") == "h1-1" and hl.get("lk") == "h1ml|SAS|0",
   f"its 1H leg off Novig's two-way MONEY_1H, with Novig's outcome id ({hl.get('p', 0):.4f})")
ok(any(c["shape"] == "fav_1h_ml+over" for c in cx), "the 1H moneyline with the game total (r +0.05)")

# Polymarket: no new kinds of slip, whatever its rows hold
cp = run("polymarket", kalshi, EXK)
ok(cp and not any(x["stat"] in ("q1win", "q1cover", "q1tot", "h1win", "h1ml") for c in cp for x in c["legs"]),
   f"Polymarket: {len(cp)} slips, none with a 1Q or 1H winner leg")

print("ALL NBA Q1 CHECKS PASS" if not fails else f"{len(fails)} NBA Q1 CHECK(S) FAILED")
sys.exit(1 if fails else 0)
