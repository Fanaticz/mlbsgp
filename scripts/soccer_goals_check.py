#!/usr/bin/env python3
"""The soccer goals slips (Max, 12-8: "add more soccer on novig and kalshi"): scan.soccer_goal_slips,
soccer_sharp, pinnacle's BTTS read, Kalshi's goals markets, and the r's in soccer_goal_correlations.json.
And (12-8, "add both") the draw with Under 2.5, and the slips of three and four legs with a team's corners
(scan.SOCCER_GOAL_MULTI): their r's and scales in the file, the draw's price, the joint, a band with no scale.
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

# 7. The draw with Under 2.5, and the slips of three and four legs with a team's corners (Max, 12-8: "add both")
pairs = {v for _, ps in scan.SOCCER_GOAL_MULTI.values() for v in ps.values()}
ok(all(isinstance(b["r"].get(n), float) for b in G["by_fav"] for n in pairs), "every three- and four-leg slip's pair r is in every band")
ok(all(0.8 < (b.get("check") or {}).get(k, {}).get("scale", 0) < 1.25 for b in G["by_fav"] for k in scan.SOCCER_GOAL_MULTI),
   "and its scale (" + ", ".join(f"{k} " + "/".join(str(b["check"][k]["scale"]) for b in G["by_fav"]) for k in scan.SOCCER_GOAL_MULTI) + ")")
ok(all(0.3 < b["r"]["dr_u25"] < 0.7 for b in G["by_fav"]), "the draw with Under 2.5 goes together (r " + "/".join(str(b["r"]["dr_u25"]) for b in G["by_fav"]) + ")")
xs = [m for m in M if m[0] < 0.5]
f, g = C.GOAL_LEGS["dr"], C.GOAL_LEGS["u25"]
a, b = sum(map(f, xs)) / len(xs), sum(map(g, xs)) / len(xs)
j = sum(1 for m in xs if f(m) and g(m)) / len(xs)
ok(abs(next(x for x in G["by_fav"] if x["fav"] == [0.0, 0.5])["raw"]["dr_u25"] - round(C.copula_r(j, a, b), 3)) < 1e-3,
   f"the draw with Under 2.5: the file's raw r is the copula r of the count (draw {a:.3f}, Under {b:.3f}, both {j:.3f})")
game["draw"] = (0.25, 280)
game["corners"][("home", 4.5)] = two(0.45)
ok(sh(("dr", None, "yes", 0.0), 0.0) == (0.25, 280) and sh(("dr", None, "no", 0.0), 0.0) is None, "the draw: Pinnacle's own, Yes only")
book["dr"] = [(0.0, "D")]
book["tot"] = [(2.5, "T25")]
crn = {"fav": [(5.5, "CF")], "dog": [(4.5, "CD")]}
find2 = lambda spec: crn[spec[1]] if spec[0] == "crn" else book.get(spec[0], [])   # noqa: E731
got = {s: (legs, r, j) for s, legs, r, j in scan.soccer_goal_slips(game, "away", find2)}
ok({"dr_u25", "fnc", "fnc_u25", "dr_u25_fo"} <= set(got), "the draw + Under 2.5, not to win + corners (and Under 2.5), the draw + Under 2.5 + corners: all asked")
legs, r, j = got["fnc"]
bd = next(x for x in G["by_fav"] if x["fav"] == [0.0, 0.5])
ps = [x[3][0] for x in legs]
R = [[1, bd["r"]["fnw_fo"], bd["r"]["fnw_du"]], [bd["r"]["fnw_fo"], 1, bd["r"]["fo_du"]], [bd["r"]["fnw_du"], bd["r"]["fo_du"], 1]]
ok([x[0] for x in legs] == list(scan.SOCCER_GOAL_MULTI["fnc"][0]) and abs(ps[0] - 0.55) < 1e-9 and ps[1:] == [0.5, 0.55],
   "not to win + his corners Over + the underdog's Under: one less his win, his Over 5.5, the underdog's Under 4.5")
ok(abs(j - scan.price.tri_joint(ps, R) * bd["check"]["fnc"]["scale"]) < 1e-12 and r == [bd["r"]["fnw_fo"], bd["r"]["fnw_du"], bd["r"]["fo_du"]],
   f"its joint: the copula's at the band's r's times the band's scale (j {j:.4f}, legs' product {ps[0] * ps[1] * ps[2]:.4f})")
ok(abs(got["dr_u25"][2] - sgp.joint(bd["r"]["dr_u25"], 0.25, 0.45)) < 1e-12, "the draw + Under 2.5: the copula's joint at its r")
for x in scan.SOCCER_G["by_fav"]:
    x.setdefault("check", {}).pop("fnc", None)
ok("fnc" not in {s for s, *_ in scan.soccer_goal_slips(game, "away", find2)}, "a band with no scale for the slip asks none of it")
crn["dog"] = []
ok(not {"fnc", "fnc_u25"} & {s for s, *_ in scan.soccer_goal_slips(game, "away", find2)}, "no underdog corners line on the book: no corners slip of his")

print("PASS" if not fails else f"FAILED: {len(fails)}")
sys.exit(1 if fails else 0)
