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
ok([b["fav"] for b in G["by_fav"]] == [[0.0, 0.4], [0.4, 0.5], [0.5, 0.6], [0.6, 0.7], [0.7, 1.0]],
   "five bands of favourite: under 40% its own since 12-9 (" + "/".join(str(b["n"]) for b in G["by_fav"]) + " matches)")
ok(C.GOAL_BUCKETS[2:] == C.BUCKETS[1:] and len(C.BUCKETS) == 4, "the generator: the corners slips' four bands as they were, the goals slips' lowest cut at 40%")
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
ok(abs(r - next(b for b in G["by_fav"] if b["fav"] == [0.4, 0.5])["r"]["fw_o25"]) < 1e-9, "r from the favourite's band (45%: 40% to 50%)")
# 4b. A match with no team at 40% (12-9): its own band, where a favourite's win or -1.5 goes with the goals less.
# Under 50% was one band; its r's over-priced these matches (the favourite -1.5 with Over 2.5 by 10.8%).
lo, mid = (next(b for b in G["by_fav"] if b["fav"] == x) for x in ([0.0, 0.4], [0.4, 0.5]))
ok(scan.soccer_goal_band(0.35) is not None and scan.soccer_goal_band(0.35)["fav"] == [0.0, 0.4] and scan.soccer_goal_band(0.45)["fav"] == [0.4, 0.5]
   and scan.soccer_goal_band(0.55)["fav"] == [0.5, 0.6] and scan.soccer_goal_band(0.95)["fav"] == [0.7, 1.0] and scan.soccer_goal_band(0.05)["fav"] == [0.0, 0.4],
   "soccer_goal_band: 35% the lowest band, 45% the next, 55% and 95% as before")
ok(all(lo["r"][k] < mid["r"][k] - 0.02 for k in ("fw_o25", "fw_o35", "f2_o25", "f2_o35")) and lo["r"]["f2_o25"] < 0.25 < 0.30 < mid["r"]["f2_o25"],
   "under 40% the favourite's win and -1.5 go with the goals less: " + ", ".join(f"{k} {lo['r'][k]} / {mid['r'][k]}" for k in ("fw_o25", "fw_o35", "f2_o25", "f2_o35")))
sub = [m for m in M if m[0] < 0.4]
f2, o25 = C.GOAL_LEGS["f2"], C.GOAL_LEGS["o25"]
a2, b2 = sum(map(f2, sub)) / len(sub), sum(map(o25, sub)) / len(sub)
j2 = sum(1 for m in sub if f2(m) and o25(m)) / len(sub)
w = len(sub) / (len(sub) + G["prior_n"])
ok(len(sub) == lo["n"] and abs(lo["raw"]["f2_o25"] - round(C.copula_r(j2, a2, b2), 3)) < 1e-3
   and abs(lo["r"]["f2_o25"] - (w * C.copula_r(j2, a2, b2) + (1 - w) * G["every"]["f2_o25"])) < 1e-3,
   f"its r by hand: {len(sub)} matches, -1.5 {a2:.3f}, Over 2.5 {b2:.3f}, both {j2:.4f}: raw r {C.copula_r(j2, a2, b2):.3f}, shrunk toward every match's {G['every']['f2_o25']} as the other bands")
ok(abs(sgp.joint(lo["r"]["f2_o25"], a2, b2) / j2 - 1) < 0.05 and sgp.joint(0.288, a2, b2) / j2 > 1.09,
   f"at that r the copula gives {sgp.joint(lo['r']['f2_o25'], a2, b2) / j2:.3f} of what was counted (the shrinkage toward every match's r keeps it over 1); at the old band's 0.288, {sgp.joint(0.288, a2, b2) / j2:.3f}")
game35 = dict(game, ml={"home": (0.33, 200), "away": (0.37, 170)})
got35 = {s_: (r_, j_) for s_, _, r_, j_ in scan.soccer_goal_slips(game35, "away", find)}
ok(set(got35) == set(got) and all(r_ > 0 for r_, _ in got35.values()), f"a 37% favourite: the same {len(got35)} shapes asked, none lost to the new band")
ok(got35["fw_o25"][0] == lo["r"]["fw_o25"] and abs(got35["fw_o25"][1] - sgp.joint(lo["r"]["fw_o25"], 0.37, 0.55)) < 1e-12
   and got35["fw_o25"][1] < sgp.joint(0.296, 0.37, 0.55) - 0.002,
   f"its win + Over 2.5 at the lowest band's r: {got35['fw_o25'][1]:.4f}, under the {sgp.joint(0.296, 0.37, 0.55):.4f} of the old band's 0.296")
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
xs = [m for m in M if 0.4 <= m[0] < 0.5]
f, g = C.GOAL_LEGS["dr"], C.GOAL_LEGS["u25"]
a, b = sum(map(f, xs)) / len(xs), sum(map(g, xs)) / len(xs)
j = sum(1 for m in xs if f(m) and g(m)) / len(xs)
ok(abs(next(x for x in G["by_fav"] if x["fav"] == [0.4, 0.5])["raw"]["dr_u25"] - round(C.copula_r(j, a, b), 3)) < 1e-3,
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
bd = next(x for x in G["by_fav"] if x["fav"] == [0.4, 0.5])
ps = [x[3][0] for x in legs]
R = [[1, bd["r"]["fnw_fo"], bd["r"]["fnw_du"]], [bd["r"]["fnw_fo"], 1, bd["r"]["fo_du"]], [bd["r"]["fnw_du"], bd["r"]["fo_du"], 1]]
ok([x[0] for x in legs] == list(scan.SOCCER_GOAL_MULTI["fnc"][0]) and abs(ps[0] - 0.55) < 1e-9 and ps[1:] == [0.5, 0.55],
   "not to win + his corners Over + the underdog's Under: one less his win, his Over 5.5, the underdog's Under 4.5")
ok(abs(j - scan.price.tri_joint(ps, R) * min(bd["check"]["fnc"]["scale"], 1.0)) < 1e-12 and r == [bd["r"]["fnw_fo"], bd["r"]["fnw_du"], bd["r"]["fo_du"]],
   f"its joint: the copula's at the band's r's times the band's scale, 1 at most (j {j:.4f}, legs' product {ps[0] * ps[1] * ps[2]:.4f})")
ok(abs(got["dr_u25"][2] - sgp.joint(bd["r"]["dr_u25"], 0.25, 0.45)) < 1e-12, "the draw + Under 2.5: the copula's joint at its r")
for x in scan.SOCCER_G["by_fav"]:
    x.setdefault("check", {}).pop("fnc", None)
ok("fnc" not in {s for s, *_ in scan.soccer_goal_slips(game, "away", find2)}, "a band with no scale for the slip asks none of it")
crn["dog"] = []
ok(not {"fnc", "fnc_u25"} & {s for s, *_ in scan.soccer_goal_slips(game, "away", find2)}, "no underdog corners line on the book: no corners slip of his")


# 8. The 12-8 review. (a) The draw and the favourite not to win are devigged worst case (pinnacle.board, soccer_sharp).
imp = pinnacle.implied
q = [imp(-162), imp(321), imp(460)]   # Arsenal v Bournemouth
ways = sgp.devig_shares(q)
ok(len(ways) == 4 and all(abs(sum(w) - 1) < 1e-6 for w in ways) and abs(ways[0][0] - q[0] / sum(q)) < 1e-12,
   "devig_shares: four devigs of the three prices, each summing to 1, the first the proportional share")
for a_, b_ in ((0.55, 0.50), (0.90, 0.15), (0.30, 0.72)):
    w = sgp.devig_shares([a_, b_])
    ok(max(abs(min(x[i] for x in w) - sgp.devig_worst(a_, b_)[i]) for i in (0, 1)) < 1e-12, f"devig_shares on two sides ({a_}, {b_}) is devig_worst")


def get3(path):
    if "/matchups?" in path:
        return [{"id": 1, "type": "matchup", "league": {"id": 77}, "startTime": "2026-12-12T15:00:00Z",
                 "participants": [{"alignment": "home", "name": "Arsenal"}, {"alignment": "away", "name": "Bournemouth"}]}]
    return [{"matchupId": 1, "period": 0, "type": "moneyline", "prices": [{"designation": "home", "price": -162},
            {"designation": "draw", "price": 321}, {"designation": "away", "price": 460}]}]


pinnacle.get = get3
bd3 = pinnacle.board()
ok(len(bd3) == 1, "pinnacle.board reads the stand-in match")
g3 = bd3[0]
fav3 = {"fav": "home", "dog": "away"}
nw = scan.soccer_sharp(g3, fav3, ("ml", "fav", "no", 0.0), 0.0)[0]
dr = scan.soccer_sharp(g3, fav3, ("dr", None, "yes", 0.0), 0.0)[0]
fw = scan.soccer_sharp(g3, fav3, ("ml", "fav", "yes", 0.0), 0.0)[0]
ok(abs(nw - 0.3926) < 5e-4 and 1 - q[0] < nw < 1 - q[0] / sum(q) - 0.005,
   f"-162 / +321 / +460: not to win {nw:.4f} (proportional {1 - q[0] / sum(q):.4f}, at the price {1 - q[0]:.4f})")
ok(abs(dr - 0.2252) < 5e-4 and dr < q[1] / sum(q) - 0.003, f"the draw {dr:.4f} (proportional {q[1] / sum(q):.4f})")
ok(abs(fw - q[0] / sum(q)) < 1e-12 and fw + nw < 1, f"the favourite to win is as before ({fw:.4f}): no more generous, and win + not to win under 1")
ok(all(abs(1 - max(w[0] for w in ways) - nw) < 1e-12 and w[1] >= dr - 1e-12 for w in ways), "each is the least any of the four devigs gives")
ok(scan.soccer_sharp(dict(g3, nowin=None), fav3, ("ml", "fav", "no", 0.0), 0.0)[0] == 1 - fw, "a game with no worst-case read: one less his win, never more")

# (b) The three- and four-leg scale never lifts the joint: above 1 it is held at 1, below 1 it applies.
scan.SOCCER_G = json.load(open(scan.SOCCER_GOALS))
crn["dog"] = [(4.5, "CD")]
bd = next(x for x in scan.SOCCER_G["by_fav"] if x["fav"] == [0.4, 0.5])


def multi(shape, scale):
    bd["check"][shape]["scale"] = scale
    legs, r, j = {s: (lg_, r_, j_) for s, lg_, r_, j_ in scan.soccer_goal_slips(game, "away", find2)}[shape]
    ps, n = [x[3][0] for x in legs], len(legs)
    rs = {k: bd["r"][v] for k, v in scan.SOCCER_GOAL_MULTI[shape][1].items()}
    R = [[1.0 if i == k else rs[(min(i, k), max(i, k))] for k in range(n)] for i in range(n)]
    return j, (scan.price.tri_joint(ps, R) if n == 3 else scan.price.quad_joint(ps, R))


j_hi, base = multi("fnc_u25", 1.143)
j_lo, _ = multi("fnc_u25", 0.9)
ok(abs(j_hi - base) < 1e-12, f"a scale of 1.143 is held at 1: the joint is the copula's ({j_hi:.4f}, not {base * 1.143:.4f})")
ok(abs(j_lo - base * 0.9) < 1e-12, "a scale of 0.9 still applies")
j3, base3 = multi("dr_u25_fo", 1.107)
ok(abs(j3 - base3) < 1e-12, "the same on a three-leg slip")
ok(any((b.get("check") or {}).get(k, {}).get("scale", 0) > 1 for b in G["by_fav"] for k in scan.SOCCER_GOAL_MULTI),
   "(the file has scales above 1 today, so the hold is in use)")

# (c) A corners leg is Pinnacle's or is not asked: the book's own price never fills one in (Max, 11-20), a goals leg's still does.
gc = dict(game, corners={}, ctot={})
tight = lambda h, spec: 0.5   # noqa: E731  the book's own book is tight on every leg
got_c = {s: legs for s, legs, *_ in scan.soccer_goal_slips(gc, "away", find2, own=tight)}
ok(not [s for s, legs in got_c.items() if any(x[0][0] in ("crn", "ctot") for x in legs)],
   "Pinnacle has no corners on the match: no slip with a corners leg, though the book's own corners book is tight")
ok("h05_o25" in got_c and not got_c["h05_o25"][0][4], "a goals leg Pinnacle doesn't price (1H Over 0.5) still takes the book's own")
gc = dict(game, ctot={})
got_c = {s for s, *_ in scan.soccer_goal_slips(gc, "away", find2, own=tight)}
ok(not {"fo_to", "fu_tu", "do_to", "du_tu"} & got_c and "fnc" in got_c,
   "Pinnacle has the teams' corners but no total: the total-corners slips are not asked, not to win + corners is")

# 9. A ↻ reads the Pinnacle legs again (scan.soccer_repin; Max, 12-12, "Wrong lines?": Barcelona win + BTTS No kept
# the pass's +111 for BTTS No an hour later, when Pinnacle said +149). Pinnacle lists Malaga at home; the row says
# "Barcelona v Malaga" (favourite first).
two2 = lambda o, u: {"over": (o, None), "under": (u, None)}   # noqa: E731
pg = {"home": "Malaga", "away": "Barcelona", "start": 1797096600, "league": 2196, "ml": {"home": (0.06, 1300), "away": (0.83, -500)},
      "draw": (0.10, 900), "nowin": {"home": 0.94, "away": 0.17}, "goals": {2.5: two2(0.70, 0.30)}, "spread": {}, "h1": {},
      "tt": {}, "corners": {("away", 6.5): two2(0.46, 0.536), ("home", 4.5): two2(0.40, 0.58)}, "ctot": {10.5: two2(0.515, 0.484)},
      "btts": {"yes": (0.599, -166), "no": (0.395, 139)}}
pinnacle.board_kept = lambda: [dict(pg)]
row = {"player": "Barcelona v Malaga", "starts": 1797096600 * 1000, "j": 0.4348,
       "legs": [{"stat": "ml", "side": "over", "line": 0.0, "p": 0.853, "text": "Barcelona win", "sharp": True},
                {"stat": "btts", "side": "under", "line": 0.0, "p": 0.474, "text": "Both teams score: No", "sharp": True}]}
r0 = next(x for x in [i / 1000 for i in range(-990, 990)] if sgp.joint(x, 0.853, 0.474) >= 0.4348)
ok(scan.soccer_repin(row) is None, "soccer_repin: the row's match found at Pinnacle (Malaga at home there)")
ok(abs(row["legs"][0]["p"] - 0.83) < 1e-9 and abs(row["legs"][1]["p"] - 0.395) < 1e-9 and row["legs"][1]["fair"] == sgp.american(0.395),
   f"both legs at Pinnacle's price now: Barcelona win {sgp.american(0.83)}, BTTS No {sgp.american(0.395)} (was +111)")
ok(abs(row["j"] - sgp.joint(r0, 0.83, 0.395)) < 2e-3 and row.get("fv_at"), f"the joint at the r the row had (r {r0:.2f}): {row['j']:.4f}, fv_at stamped")
crow = {"player": "Villarreal v Rayo Vallecano", "starts": 0, "j": 0.30,
        "legs": [{"stat": "crn", "side": "under", "line": 6.5, "p": 0.556, "text": "Villarreal U6.5 corners", "sharp": True},
                 {"stat": "ctot", "side": "under", "line": 10.5, "p": 0.507, "text": "U10.5 total corners", "sharp": True}]}
pg2 = dict(pg, home="Villarreal", away="Rayo Vallecano", start=0, ml={"home": (0.55, -130), "away": (0.2, 400)},
           corners={("home", 6.5): two2(0.464, 0.536)})
pinnacle.board_kept = lambda: [dict(pg2)]
ok(scan.soccer_repin(crow) is None and abs(crow["legs"][0]["p"] - 0.536) < 1e-9 and abs(crow["legs"][1]["p"] - 0.484) < 1e-9,
   "a corners slip with no win leg: matched by names and kickoff, his corners Under and the total's Under read again")
gone = {"player": "Villarreal v Rayo Vallecano", "starts": 0, "j": 0.3,
        "legs": [{"stat": "crn", "side": "under", "line": 5.5, "p": 0.5, "text": "Villarreal U5.5 corners", "sharp": True},
                 {"stat": "ctot", "side": "under", "line": 10.5, "p": 0.5, "text": "U10.5 total corners", "sharp": True}]}
ok("no longer prices" in (scan.soccer_repin(gone) or ""), "a line Pinnacle has taken down: the ↻ says so, no old fair value kept")
other = dict(crow, player="Getafe v Celta Vigo", legs=[dict(crow["legs"][1]), dict(crow["legs"][1], line=9.5, text="U9.5 total corners")])
why_o = scan.soccer_repin(other)
ok("no longer lists" in (why_o or ""), f"a match Pinnacle doesn't list: the ↻ says so ({why_o})")
own = {"player": "Barcelona v Malaga", "starts": 0, "j": 0.3,
       "legs": [{"stat": "h1", "side": "over", "line": 0.5, "p": 0.7, "text": "1H Over 0.5", "sharp": False},
                {"stat": "tot", "side": "over", "line": 2.5, "p": 0.6, "text": "Over 2.5", "sharp": True}]}
pinnacle.board_kept = lambda: [dict(pg, start=0)]
ok(scan.soccer_repin(own) is None and own["legs"][0]["p"] == 0.7 and abs(own["legs"][1]["p"] - 0.70) < 1e-9,
   "a leg off the book's own price stays; the Pinnacle leg beside it is read again")

# 9b. Three legs with every pair's r on the row: rebuilt at the new legs as the pass builds it, not scaled by the legs' move (12-22)
ps3, rs3 = [0.80, 0.50, 0.55], [0.18, 0.14, 0.15]
tri = {"player": "Barcelona v Malaga", "starts": 0, "j": 0.987 * scan.soccer_copula(ps3, rs3), "pair_rs": rs3,
       "legs": [{"stat": "ml", "side": "over", "line": 0.0, "p": ps3[0], "text": "Barcelona win", "sharp": True},
                {"stat": "crn", "side": "over", "line": 6.5, "p": ps3[1], "text": "Barcelona O6.5 corners", "sharp": True},
                {"stat": "crn", "side": "under", "line": 4.5, "p": ps3[2], "text": "Malaga U4.5 corners", "sharp": True}]}
ok(scan.soccer_repin(tri) is None, "a three-leg corners slip read again")
new3 = [L["p"] for L in tri["legs"]]
ok(new3 != ps3 and abs(tri["j"] - 0.987 * scan.soccer_copula(new3, rs3)) < 1e-6,
   f"... its joint is the three-way one at the new legs, with the cut the pass gave it ({tri['j']:.4f})")

# 10. The spread slips (scan.soccer_spread_slips; Max, 12-12: "Add spreads and these type of bets to soccer scanner.
# Stay around mainlines"). A PSG-like match built off a Poisson score (2.4 to 0.8 goals), so the model fits it.
import math as _m  # noqa: E402
pz = lambda l: [_m.exp(-l) * l ** k / _m.factorial(k) for k in range(11)]   # noqa: E731
F, D = pz(2.4), pz(0.8)
P = lambda f: sum(F[a] * D[b] for a in range(11) for b in range(11) if f(a, b))   # noqa: E731
tw = lambda p: {"over": (p, 100), "under": (1 - p, -120)}   # noqa: E731
pw, pdw, pdr = P(lambda a, b: a > b), P(lambda a, b: b > a), P(lambda a, b: a == b)
s15, s25 = P(lambda a, b: a - b >= 2), P(lambda a, b: a - b >= 3)
gs = {"home": "PSG", "away": "Paris FC", "ml": {"home": (pw, -300), "away": (pdw, 600)}, "draw": (pdr, 400),
      "goals": {L: tw(P(lambda a, b, L=L: a + b > L)) for L in (2.5, 3.5)},
      "tt": {("home", L): tw(P(lambda a, b, L=L: a > L)) for L in (1.5, 2.5, 3.5)},
      "spread": {-1.5: {"home": (s15, 110), "away": (1 - s15, -130)}, -2.5: {"home": (s25, 250), "away": (1 - s25, -300)}},
      "corners": {("home", 6.5): two(0.48), ("home", 7.5): two(0.36)}, "h1": {}, "ctot": {}}
sbook = {"spr": [(1.5, "S15"), (2.5, "S25")], "tt": [(1.5, "T15"), (2.5, "T25"), (3.5, "T35")]}
sfind = lambda spec: ([(6.5, "C65"), (7.5, "C75")] if spec[1] == "fav" else []) if spec[0] == "crn" else \
    [x for x in sbook.get(spec[0], []) if spec[3] is None or abs(x[0] - spec[3]) < 1e-9]   # noqa: E731
sp = {s_: (legs, r, j) for s_, legs, r, j in scan.soccer_spread_slips(gs, "home", sfind)}
ok(set(sp) == {"s_tt", "s_tt1", "s_fu", "s_tt_fu"}, f"four slips a match, no more: {sorted(sp)}")
legs, _, j = sp["s_tt"]
ok([x[1] for x in legs] == [1.5, 1.5] and abs(j - s15) < 2e-3,
   f"-1.5 (the line nearer 50/50: {s15:.3f} vs -2.5 {s25:.3f}) + his O1.5: nested, the joint is the spread's own {j:.4f}")
legs, _, j = sp["s_tt1"]
t25 = P(lambda a, b: a > 2.5)
ok([x[1] for x in legs] == [1.5, 2.5] and abs(j - P(lambda a, b: a - b >= 2 and a >= 3)) < 2e-3 and j > s15 * t25,
   f"-1.5 + his O2.5: the score's joint {j:.4f} (legs alone {s15 * t25:.4f}); Novig's 2.92x is fair at {1 / j:.2f}x")
legs, r, j = sp["s_fu"]
bd = scan.soccer_goal_band(pw)
ok(legs[1][0] == ("crn", "fav", "under", None) and legs[1][1] == 6.5 and r == bd["r"]["f2_fu"] > 0
   and abs(j - sgp.joint(r, s15, 0.52)) < 1e-12, f"-1.5 + his corners Under 6.5 (the line nearest 50/50), r {r} from the file")
legs, _, j = sp["s_tt_fu"]
ok(len(legs) == 3 and abs(j - sgp.joint(r, sp["s_tt"][2], 0.52)) < 2e-3, f"-1.5 + his O1.5 + his corners Under: {j:.4f}, about -1.5 + corners")
ok(not any(x[0][2] == "over" for s_ in sp.values() for x in s_[0] if x[0][0] == "crn"), "no slip with his corners Over (the r goes the other way)")
big = dict(gs, spread={-1.5: {"home": (0.75, -300), "away": (0.25, 300)}, -2.5: {"home": (0.52, -105), "away": (0.48, -105)}})
spb = {s_: legs for s_, legs, *_ in scan.soccer_spread_slips(big, "home", sfind)}
ok([x[1] for x in spb.get("s_tt", [])] == [2.5, 2.5] and [x[1] for x in spb.get("s_tt1", [])] == [2.5, 3.5] and "s_fu" in spb,
   "a big favourite: -2.5 is the main line (with O2.5 and O3.5); the corners slip stays on -1.5")
ok(scan.soccer_spread_slips(gs, "home", lambda spec: []) == [], "a book with no spread: nothing")

print("PASS" if not fails else f"FAILED: {len(fails)}")
sys.exit(1 if fails else 0)
