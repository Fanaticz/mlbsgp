#!/usr/bin/env python3
"""The soccer goals slips (Max, 12-8: "add more soccer on novig and kalshi"): scan.soccer_goal_slips,
soccer_sharp, pinnacle's BTTS read, Kalshi's goals markets, and the r's in soccer_goal_correlations.json.
No network, no key, seconds.

  python3 scripts/soccer_goals_check.py
"""
import json
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SKILL = os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SKILL)
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import scan  # noqa: E402
import sgp  # noqa: E402
import pinnacle  # noqa: E402
import scan_kalshi as K  # noqa: E402
import soccer_corner_correlations as C  # noqa: E402

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


# 1. The r's: every shape's pair is in every band and goes the right way.
G = json.load(open(os.path.join(ROOT, "public", "data", "soccer_goal_correlations.json")))
names = {r for _, r in scan.SOCCER_GOAL_SHAPES.values()}
ok(len(G["by_fav"]) == 4, "four bands of favourite")
ok(all(0 < b["r"][n] < 0.95 for b in G["by_fav"] for n in names), "every shape's r is positive in every band")

# 2. The copula r gives back the count: at the legs' own rates sgp.joint at r is the share that hit together.
M = json.load(open(os.path.join(ROOT, "public", "data", "soccer_matches_goals.json")))["rows"]
xs = [m for m in M if 0.5 <= m[0] < 0.6]
f, g = C.GOAL_LEGS["fw"], C.GOAL_LEGS["o25"]
a, b = sum(map(f, xs)) / len(xs), sum(map(g, xs)) / len(xs)
j = sum(1 for m in xs if f(m) and g(m)) / len(xs)
r = C.copula_r(j, a, b)
ok(abs(sgp.joint(r, a, b) - j) < 1e-6, f"copula_r: win + Over 2.5 at 50-60% favourites, r {r:.3f} gives back {j:.4f}")
band = next(x for x in G["by_fav"] if x["fav"] == [0.5, 0.6])
ok(abs(band["raw"]["fw_o25"] - round(r, 3)) < 1e-3, "the file's raw r is that r")

# 3. Pinnacle's price on each kind of leg (soccer_sharp)
two = lambda p: {"over": (p, 100), "under": (1 - p, -120)}   # noqa: E731
game = {"ml": {"home": (0.30, 230), "away": (0.45, 120)}, "goals": {2.5: two(0.55)}, "corners": {("away", 5.5): two(0.5)},
        "spread": {1.5: {"home": (0.8, -400), "away": (0.2, 400)}}, "tt": {("away", 1.5): two(0.4)}, "h1": {1.5: two(0.3)},
        "ctot": {9.5: two(0.5)}, "btts": {"yes": (0.52, -110), "no": (0.48, 100)}}
side = {"fav": "away", "dog": "home"}
sh = lambda spec, line: scan.soccer_sharp(game, side, spec, line)   # noqa: E731
ok(sh(("ml", "fav", "yes", 0.0), 0.0) == (0.45, 120), "favourite to win: Pinnacle's 3-way")
ok(abs(sh(("ml", "fav", "no", 0.0), 0.0)[0] - 0.55) < 1e-9, "favourite not to win: one less his win")
ok(sh(("spr", "fav", "yes", 1.5), 1.5) == (0.2, 400), "the away favourite -1.5 is Pinnacle's home +1.5, away side")
ok(sh(("tt", "fav", "over", 1.5), 1.5)[0] == 0.4, "his goals Over 1.5")
ok(sh(("btts", None, "no", 0.0), 0.0)[0] == 0.48, "BTTS No")
ok(sh(("h1", None, "over", 0.5), 0.5) is None, "a first-half line Pinnacle doesn't price: none")

# 4. The slips: a leg Pinnacle doesn't price is asked only off the book's own (tight) price.
book = {"ml": [(0.0, "W")], "tot": [(2.5, "T25")], "btts": [(0.0, "B")], "h1": [(0.5, "H05"), (1.5, "H15")],
        "crn": [(5.5, "C")], "ctot": [(9.5, "CT")], "tt": [(1.5, "TT")], "spr": [(1.5, "S")]}
find = lambda spec: book.get(spec[0], [])   # noqa: E731
got = {s: (legs, r, j) for s, legs, r, j in scan.soccer_goal_slips(game, "away", find)}
ok("h05_o25" not in got and "h15_o25" in got, "Kalshi's way (no own price): 1H Over 0.5 left out, 1H Over 1.5 asked")
got2 = {s for s, *_ in scan.soccer_goal_slips(game, "away", find, own=lambda h, spec: 0.7 if h == "H05" else None)}
ok("h05_o25" in got2, "Novig's way: 1H Over 0.5 off Novig's own book")
legs, r, j = got["fw_o25"]
ok(abs(j - sgp.joint(r, 0.45, 0.55)) < 1e-12 and j > 0.45 * 0.55, "win + Over 2.5: the copula's joint, above the legs' product")
ok(abs(r - next(b for b in G["by_fav"] if b["fav"] == [0.0, 0.5])["r"]["fw_o25"]) < 1e-9, "r from the favourite's band (45%: under 50%)")
ok(got["fu_tu"][1] == got["fo_to"][1], "both legs flipped: the same r")

# 5. Kalshi's goals markets by ticker
games = {"26DEC14HULTOT": {"teams": {"TOT": "Tottenham", "HUL": "Hull City"}, "btts": None, "spr": {}, "tt": {}, "h1": {}, "ctot": {}}}
lists = {"KXEPLBTTS": [{"ticker": "KXEPLBTTS-26DEC14HULTOT-BTTS", "event_ticker": "KXEPLBTTS-26DEC14HULTOT"}],
         "KXEPLSPREAD": [{"ticker": "KXEPLSPREAD-26DEC14HULTOT-TOT2", "event_ticker": "KXEPLSPREAD-26DEC14HULTOT", "floor_strike": 1.5, "strike_type": "greater"}],
         "KXEPLTEAMTOTAL": [{"ticker": "KXEPLTEAMTOTAL-26DEC14HULTOT-HUL1", "event_ticker": "KXEPLTEAMTOTAL-26DEC14HULTOT", "floor_strike": 0.5, "strike_type": "greater"}],
         "KXEPL1HTOTAL": [{"ticker": "KXEPL1HTOTAL-26DEC14HULTOT-2", "event_ticker": "KXEPL1HTOTAL-26DEC14HULTOT", "floor_strike": 1.5, "strike_type": "greater"}],
         "KXEPLCORNERS": [{"ticker": "KXEPLCORNERS-26DEC14HULTOT-10", "event_ticker": "KXEPLCORNERS-26DEC14HULTOT", "floor_strike": 10, "strike_type": "greater_or_equal"}]}
K._markets = lambda series, fresh=False: lists.get(series, [])
K.soccer_goal_markets("KXEPL", games)
g = games["26DEC14HULTOT"]
ok(g["btts"] and set(g["spr"]["TOT"]) == {1.5} and set(g["tt"]["HUL"]) == {0.5} and set(g["h1"]) == {1.5} and set(g["ctot"]) == {9.5},
   "Kalshi: BTTS, Tottenham -1.5, Hull over 0.5 goals, 1H Over 1.5, 10+ corners (Over 9.5)")

# 6. Pinnacle's BTTS read: off the league's specials, kept a while, matched to the game by teams and kickoff
calls = []


def get(path):
    calls.append(path)
    if path.endswith("/matchups?brandId=0"):
        return [{"id": 1, "type": "matchup", "participants": [{"alignment": "home", "name": "A"}, {"alignment": "away", "name": "B"}],
                 "startTime": "2026-12-12T15:00:00Z"},
                {"id": 2, "type": "special", "parentId": 1, "special": {"description": "Both Teams To Score?"},
                 "participants": [{"id": 21, "name": "Yes"}, {"id": 22, "name": "No"}]}]
    return [{"matchupId": 2, "period": 0, "type": "moneyline", "prices": [{"participantId": 21, "price": -130}, {"participantId": 22, "price": 110}]}]


pinnacle.get = get
pinnacle._BTTS.clear()
gm = {"home": "A", "away": "B", "start": 1797087600, "league": 77}
bt = pinnacle.btts(gm)
gm2 = {"home": "A", "away": "B", "start": 1797087600, "league": 77}
pinnacle.btts(gm2)
ok(bt and 0.53 < bt["yes"][0] < 0.565 and bt["yes"][1] == -130, f"BTTS Yes at -130 / No +110: fair {bt and bt['yes'][0]:.3f}")
ok(len(calls) == 2, "the league read once for two matches")

print("PASS" if not fails else f"FAILED: {len(fails)}")
sys.exit(1 if fails else 0)
