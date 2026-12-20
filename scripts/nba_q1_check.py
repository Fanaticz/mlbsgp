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
# The builder is read here with no shape off: the shapes these checks are written on (the 1Q winner with the moneyline,
# the underdog's 1Q spread with its spread) are off on Kalshi's board since 12-16 for what they paid, not how they are
# built (builds.NBA_SHAPE_DROP; Max: "Remove the nevers"). The board as it runs is checked first.
live = run("kalshi", kalshi, EXK)
ok(live and not any(c["shape"] in B.NBA_SHAPE_DROP["kalshi"] for c in live), f"Kalshi's board as it runs: {len(live)} slips, none of a shape that is off (builds.NBA_SHAPE_DROP)")
ok(all(k in B.NBA_SHAPE_DROP["kalshi"] for k in ("fav_1q_win+fav_ml", "dog_1q_cover+dog_cover", "fav_cover+fav_tt_over"))
   and not any(k in B.NBA_SHAPE_DROP["kalshi"] for k in ("1q_over+fav_tt_over", "1q_over+dog_tt_over", "1q_over+over", "1q_over+1h_over", "fav_tt_over+over", "fav_cover+over", "dog_ml+under")),
   "off on Kalshi since 12-16: the 1Q winner + moneyline and the like; the shapes that pay stay (the 1Q total + a team total Over among them)")
KDROP = B.NBA_SHAPE_DROP["kalshi"]
B.NBA_SHAPE_DROP["kalshi"] = {}
cs = run("kalshi", kalshi, EXK)
B.NBA_SHAPE_DROP["kalshi"] = KDROP
ok(len(cs) > len(live) and {c["key"] for c in live} <= {c["key"] for c in cs}, f"with none off: {len(cs)} slips, the board's among them")
by = {c["label"]: c for c in cs}
print("  " + "\n  ".join(f"{c['shape']:26} {c['label']}  r {c['r']:+.3f}" for c in cs if any(x in c["shape"] for x in ("1q", "1h"))))
q = by.get("SAS wins 1Q · SAS moneyline") or {}
ok(bool(q) and q["shape"] == "fav_1q_win+fav_ml" and [L["id"] for L in q["legs"]] == [f"KXNBA1Q-{C}-SAS", f"KXNBAGAME-{C}-SAS"],
   "Kalshi: SAS wins 1Q · SAS moneyline, on Kalshi's markets")
L = q["legs"][0] if q else {}
ok(abs(L.get("p", 0) - dw(0.62, 0.40)[0]) < 1e-9 and L.get("lk") == "q1win|SAS|0" and L.get("yes") is True,
   f"the 1Q winner off Kalshi's own three-way book, its Yes ({L.get('p', 0):.4f})")
# The r (12-9): a first-quarter or first-half-winner shape takes the lower of every game's r and its spread band's own
# (SAS -4.5: the 4 to 8 band), every other shape the band's only where every game's r is outside the band's range.
BAND = next(i for i, (lo, hi) in enumerate(T["buckets"]) if lo <= 4.5 < hi)
v = S["fav_1q_win+fav_ml"]
ok(T["buckets"][BAND] == [4, 8] and v["by_spread"][BAND]["n"] >= B.scan.NBA_MIN_GAMES and v["by_spread"][BAND]["r"] < v["all"]["r"]
   and v["by_spread"][BAND]["r_lo"] <= v["all"]["r"] <= v["by_spread"][BAND]["r_hi"],
   f"1Q winner + ML: every game's r {v['all']['r']:+.3f}, the 4 to 8 band's {v['by_spread'][BAND]['r']:+.3f} on {v['by_spread'][BAND]['n']} games; "
   "the old rule (outside the band's range) kept every game's")
ok(q and abs(q["r"] - v["by_spread"][BAND]["r"]) < 1e-9 and q["r"] < v["all"]["r"] - 0.03 and q["games"] == v["by_spread"][BAND]["n"],
   f"SAS wins 1Q · SAS moneyline at the band's r {q.get('r', 0):+.3f}, the lower of the two")
ps = [x["p"] for x in q["legs"]] if q else [0.5, 0.5]
ok(q and abs(q["j"] - B.sgp.joint(q["r"], *ps)) < 1e-12 and q["j"] < B.sgp.joint(v["all"]["r"], *ps) - 0.005 and q["j"] > ps[0] * ps[1],
   f"its chance {q.get('j', 0):.4f} at that r: under the {B.sgp.joint(v['all']['r'], *ps):.4f} every game's r gives, over unrelated legs' {ps[0] * ps[1]:.4f}")


def want_r(c):
    """The r a slip's shape is priced at, worked here from the data file."""
    w = S[c["shape"]]
    m = w["by_spread"][BAND]
    period = any(k[0].startswith("q1") or k[0] in ("h1win", "h1ml") for k in B.nba_shape_legs(c["shape"]))
    if period:
        return min(w["all"]["r"], m["r"]) if m and m["n"] >= B.scan.NBA_MIN_GAMES else w["all"]["r"]
    return m["r"] if m and m["n"] >= B.scan.NBA_MIN_GAMES and not m["r_lo"] <= w["all"]["r"] <= m["r_hi"] else w["all"]["r"]


per = [c for c in cs if B.nba_period_shape(B.nba_shape_legs(c["shape"]))]
rest = [c for c in cs if c not in per]
ok(len(per) >= 20 and all(abs(c["r"] - want_r(c)) < 1e-9 and c["r"] <= S[c["shape"]]["all"]["r"] + 1e-12 for c in per),
   f"{len(per)} slips with a 1Q line or a 1H winner: each at the lower of every game's r and the band's")
ok(any(c["r"] < S[c["shape"]]["all"]["r"] - 1e-9 for c in per) and any(abs(c["r"] - S[c["shape"]]["all"]["r"]) < 1e-12 for c in per),
   "some at the band's r, some at every game's (where the band's is the higher)")
ok(rest and all(abs(c["r"] - want_r(c)) < 1e-9 for c in rest) and not B.nba_period_shape(B.nba_shape_legs("dog_1h_cover+dog_cover"))
   and not B.nba_period_shape(B.nba_shape_legs("fav_tt_over+over")) and B.nba_period_shape(B.nba_shape_legs("fav_1h_ml+fav_ml")),
   f"the other {len(rest)} slips (team totals, the game's lines, the 1H spread and total) by the rule as it was")
ok(all(abs(c["j"] - B.sgp.joint(c["r"], c["legs"][0]["p"], c["legs"][1]["p"])) < 1e-12 for c in cs), "every slip's chance is the joint at its r")
ok(not any(x["id"] == f"KXNBA1H-{C}-MEM" for c in cs for x in c["legs"]), "MEM's 1H winner: Kalshi's book 11c wide, no fair value: not asked")
ok(not any(x["id"].endswith("-70") for c in cs for x in c["legs"]) and not any(x["id"].endswith("SAS2") for c in cs for x in c["legs"]),
   "a 1Q total far from even and a whole-number 1Q spread are not legs")
cv = next((x for c in cs for x in c["legs"] if x["id"] == f"KXNBA1QSPREAD-{C}-SAS3" and x["yes"]), None)
ok(cv is not None and abs(cv["p"] - dw(0.54, 0.47)[0]) < 1e-9 and cv["text"] == "SAS -2.5 1Q" and cv.get("lk") == "q1cover|SAS|2.5",
   "the 1Q spread: Kalshi's book")
# The underdog's 1Q spread is a No on the favourite's (Kalshi lists one team a line), and the 12-9 r
dg = by.get("MEM +2.5 1Q · MEM +4.5") or {}
dl = dg["legs"][0] if dg else {}
w = S["dog_1q_cover+dog_cover"]
ok(bool(dg) and dg["shape"] == "dog_1q_cover+dog_cover" and dl.get("yes") is False and dl["id"] == f"KXNBA1QSPREAD-{C}-SAS3"
   and dg["key"] == f"KXNBA1QSPREAD-{C}-SAS3:n,KXNBASPREAD-{C}-SAS5:n",
   "the underdog's 1Q spread: MEM +2.5 1Q · MEM +4.5, each leg a No on SAS's spread, the key marked :n twice")
ok(cv is not None and abs(dl.get("p", 0) - dw(0.47, 0.54)[0]) < 1e-9 and dl.get("p", 0) < 1 - cv["p"] + 1e-9,
   f"a 1Q spread No: MEM +2.5 1Q at {dl.get('p', 0):.4f}, the No's own worst case (1 - 0.54 bid, 1 - 0.53 ask), not over 1 less the Yes ({cv['p'] if cv else 0:.4f})")
dp = [x["p"] for x in dg["legs"]] if dg else [0.5, 0.5]
ok(dg and abs(dg["r"] - w["by_spread"][BAND]["r"]) < 1e-9 and dg["r"] < w["all"]["r"] - 0.02
   and abs(dg["j"] - B.sgp.joint(w["by_spread"][BAND]["r"], *dp)) < 1e-12 and dg["j"] < B.sgp.joint(w["all"]["r"], *dp) - 0.003,
   f"at the band's r {dg.get('r', 0):+.3f} (every game's {w['all']['r']:+.3f}): {dg.get('j', 0):.4f}, under the {B.sgp.joint(w['all']['r'], *dp):.4f} every game's r gives")
fv = by.get("SAS -2.5 1Q · SAS -4.5") or {}
ok(fv and dg and abs(fv["r"] - dg["r"]) < 1e-9 and fv["legs"][0]["yes"] is True and fv["shape"] == "fav_1q_cover+fav_cover",
   "the favourite's side of the same line (a Yes) at the same r")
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

# Polymarket's first quarter in the fair value (Max, 12-20: "Why would we not use poly FVs as well???"): its book on
# the same 1Q line is counted beside Kalshi's on Kalshi's board, and its market goes on the leg ("ex") so the minute's
# refresh reads both. Every game-line leg carries the other exchange's market the same way.
pm_row = {"ticker": "tsc-nba-mem-sas-q1-57pt5", "line": 57.5, "bid": 0.46, "ask": 0.47, "size": 800, "firm": (0.46, 0.47, 800)}
pm_tot = {"ticker": "tsc-nba-mem-sas-231pt5", "line": 231.5, "bid": 0.49, "ask": 0.50, "size": 800, "firm": (0.49, 0.50, 800)}
EXP2 = EXK + [{"book": "polymarket", "teams": {"SAS", "MEM"}, "starts": ST, "rows": {("q1over", None, 57.5): pm_row, ("over", None, 231.5): pm_tot}}]
B.NBA_SHAPE_DROP["kalshi"] = {}
c2 = run("kalshi", kalshi, EXP2)
B.NBA_SHAPE_DROP["kalshi"] = KDROP
ql = next((L for c in c2 for L in c["legs"] if L["stat"] == "q1tot" and L["line"] == 57.5 and L["yes"]), {})
q0 = next((L for c in cs for L in c["legs"] if L["stat"] == "q1tot" and L["line"] == 57.5 and L["yes"]), {})
# (the check's Kalshi rows have no size, and a book of unknown size is left out beside one with size: book_util.depth_fair)
ok("polymarket" in (ql.get("fvb") or []) and q0.get("fvb") == ["kalshi"] and ql["p"] < q0["p"],
   f"Over 57.5 1Q on Kalshi's board: Polymarket's book is counted ({ql.get('p', 0):.4f}, {ql.get('fvb')}; Kalshi's alone {q0.get('p', 0):.4f})")
ok(ql.get("ex") == {"polymarket": {"id": "tsc-nba-mem-sas-q1-57pt5", "yes": True}} and not q0.get("ex"),
   "its Polymarket market is on the leg (ex), for the refresh; none where Polymarket has no row")
qu = next((L for c in c2 for L in c["legs"] if L["stat"] == "q1tot" and L["line"] == 57.5 and not L["yes"]), {})
ok(not qu or qu.get("ex") == {"polymarket": {"id": "tsc-nba-mem-sas-q1-57pt5", "yes": False}}, "the Under: the same market's No")
gt = next((L for c in c2 for L in c["legs"] if L["stat"] == "tot" and L["yes"]), {})
ok((gt.get("ex") or {}).get("polymarket") == {"id": "tsc-nba-mem-sas-231pt5", "yes": True} and "kalshi" not in gt["ex"],
   "the game total carries Polymarket's market too, and not the board's own book")
cp2 = run("polymarket", kalshi, EXP2)
ok(not any(x["stat"] in ("q1win", "q1cover", "q1tot") for c in cp2 for x in c["legs"]), "Polymarket's own board still builds no 1Q slip")

# Polymarket: its 1H winner (three-way) with the game's moneyline only (Max, 12-9: "add it everywhere, all books"),
# no 1Q leg and no other 1H winner shape, whatever its rows hold
cp = run("polymarket", kalshi, EXK)
ok(cp and not any(x["stat"] in ("q1win", "q1cover", "q1tot", "h1ml") for c in cp for x in c["legs"]),
   f"Polymarket: {len(cp)} slips, none with a 1Q leg or a two-way 1H moneyline")
w = [c for c in cp if any(x["stat"] == "h1win" for x in c["legs"])]
ok(all(c["shape"] in ("fav_1h_win+fav_ml", "dog_1h_win+dog_ml") for c in w),
   f"Polymarket: its {len(w)} 1H winner slips are each with the same team's moneyline ({sorted({c['shape'] for c in w})})")

print("ALL NBA Q1 CHECKS PASS" if not fails else f"{len(fails)} NBA Q1 CHECK(S) FAILED")
sys.exit(1 if fails else 0)
