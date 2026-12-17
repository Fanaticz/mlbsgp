#!/usr/bin/env python3
"""Check the NHL goalie saves slips (Max, 12-8: "add goalie saves where it is"): scan.nhl_saves_candidates (Novig's
NHL board) and scan_prophetx.px_nhl_saves_candidates (ProphetX's), on a made-up game read from stand-in catalogs, with
the real public/data/nhl_line_correlations.json. No network, no key.

  - each slip pairs the saves Over with the side that goes with it and the Under with the other side
    (his team's +1.5 with the Over, the other team's total Under with the Over);
  - no r floor (scan.NHL_SAVES_R, Max 12-8: "no floor should ever take out a full build"): the board's line r (0.30,
    above every saves r measured) still gives slips, and every pairing with r not 0 is asked;
  - no skater's shots are paired (Max, 12-8: "Just do saves and game lines. Remove SOG");
  - every leg is Novig's devigged price, inside the 0.15 to 0.85 band;
  - on ProphetX the slip carries ProphetX's ids (the saves Under is outcome 13 at the same line), and saves with a
    team's total or a skater's shots are not asked there.
python3 scripts/nhl_saves_check.py   ->   last line PASS
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SK = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SK)
import novig  # noqa: E402
import scan  # noqa: E402
import scan_prophetx as X  # noqa: E402

T = json.load(open(scan.NHL_LINES))
assert T.get("goalie") and T.get("goalies"), "nhl_line_correlations.json has no goalies: run scripts/nhl_fetch_correlations.py --goalies"
gk, G = next((k, g) for k, g in sorted(T["goalies"].items()) if g["team"] in T["teams"])
TEAM = G["team"]
OPP = next(t for t in sorted(T["teams"]) if t != TEAM and t not in scan.NHL_TEAM.values())
NV = {v: k for k, v in scan.NHL_TEAM.items()}   # the data's code -> Novig's
EV, START = "ev-1", 4102444800000

n = [0]


def item(typ, desc, strike, sides, eid=EV):
    """A Novig catalog market: sides [(name, fair chance)], each bid 1c under its fair (2c wide)."""
    n[0] += 1
    return {"marketId": f"m{n[0]}", "description": desc, "eventId": eid, "marketType": typ, "strike": str(strike),
            "status": "OPEN", "startsTs": START, "volume": 100,
            "outcomes": [{"outcomeId": f"o{n[0]}-{i}", "name": nm, "bid": {"price": f"{p - 0.01:.3f}", "qty": 500}}
                         for i, (nm, p) in enumerate(sides)]}


away, home = NV.get(OPP, OPP), NV.get(TEAM, TEAM)
SAVES = item("SAVES", f"{G['name']} 24.5 SAVES", 24.5, [("Over 24.5", 0.50), ("Under 24.5", 0.50)])
LINES = [item("TOTAL", f"{away} @ {home} t6.5", 6.5, [("Over 6.5", 0.45), ("Under 6.5", 0.55)]),
         item("MONEY", home, 0, [(home, 0.55), (away, 0.45)]),
         item("SPREAD", f"{home} +1.5", 1.5, [(f"{home} +1.5", 0.70), (f"{away} -1.5", 0.30)]),
         item("TEAM_TOTAL", f"{T['teams'][OPP]} 3.5 TEAM_TOTAL", 3.5, [("Over 3.5", 0.35), ("Under 3.5", 0.65)]),
         item("TEAM_TOTAL", f"{T['teams'][TEAM]} 2.5 TEAM_TOTAL", 2.5, [("Over 2.5", 0.55), ("Under 2.5", 0.45)]),
         # alternate lines, further from even money: never paired (Max, 12-8: "main spreads and main O/U")
         item("TOTAL", f"{away} @ {home} t5.5", 5.5, [("Over 5.5", 0.66), ("Under 5.5", 0.34)]),
         item("TEAM_TOTAL", f"{T['teams'][OPP]} 2.5 TEAM_TOTAL", 2.5, [("Over 2.5", 0.70), ("Under 2.5", 0.30)])]
SOG = [item("SHOTS_ON_GOAL", "Opp Skater 2.5 SHOTS_ON_GOAL", 2.5, [("Over 2.5", 0.45), ("Under 2.5", 0.55)]),
       item("SHOTS_ON_GOAL", "Own Skater 2.5 SHOTS_ON_GOAL", 2.5, [("Over 2.5", 0.45), ("Under 2.5", 0.55)])]
D = {"players": [{"athlete_id": "1", "key": "oppskater|F", "name": "Opp Skater", "grp": "F", "team_abbr": OPP, "toi_mean": 18.5},
                 {"athlete_id": "2", "key": "ownskater|F", "name": "Own Skater", "grp": "F", "team_abbr": TEAM, "toi_mean": 18.5}]}


def catalog(q):
    want = set(q.get("marketType", "").split(","))
    return [m for m in [SAVES] + LINES + SOG if m["marketType"] in want]


novig.catalog = catalog
fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def run(line_r):
    return scan.nhl_saves_candidates(SOG, D, argparse.Namespace(max_spread=0.04, line_r=line_r, before=None))


rule = scan.rules.get("novig", "nhl", "line_r")
at_rule, low = run(rule), run(0.10)
ok(scan.NHL_SAVES_R == 0 and at_rule, f"no saves floor: at the board's line r ({rule:g}) the build still asks {len(at_rule)} slips")
ok(len(low) == len(at_rule) and all(c["r"] > 0 for c in at_rule), "the line r doesn't move the saves build; no slip at r 0")
by = {(c["legs"][0]["side"], c["legs"][1]["text"]): c for c in low}
p15 = scan.nhl_saves_r(T, 0.5, "p15", None)
ott = scan.nhl_saves_r(T, 0.5, "ott", 3.5)
ok(p15 > 0 and ott < 0, f"the file: saves Over with his team +1.5 {p15:+.2f}, with the other team's total Over {ott:+.2f}")
ok(("over", f"{home} +1.5") in by and ("under", f"{away} -1.5") in by,
   "his team's +1.5 with the saves Over, the other team's -1.5 with the Under")
ok(("over", f"{OPP} team total Under 3.5") in by and ("under", f"{OPP} team total Over 3.5") in by,
   "the other team's total: Under with the saves Over, Over with the saves Under")
ok(("over", f"{OPP} team total Over 3.5") not in by and ("over", f"{away} -1.5") not in by, "no slip on the sides that pull apart")
sog = [c for c in low if c["legs"][1]["stat"] == "sog"]
ok(not sog and all(c["legs"][1]["stat"] in ("win", "m15", "p15", "over", "tt") for c in low),
   f"saves with game lines only: no skater's shots ({len(sog)}; Max, 12-8: \"Remove SOG\")")
ok(all(c["legs"][1]["line"] not in (5.5,) for c in low if c["legs"][1]["stat"] == "over")
   and not any(c["legs"][1]["stat"] == "tt" and c["legs"][1]["line"] == 2.5 and OPP in c["legs"][1]["text"] for c in low)
   and len({c["legs"][1]["line"] for c in low if c["legs"][1]["stat"] == "over"}) == 1,
   "the main line only: the game total at 6.5, the other team's total at 3.5; the alternates not paired")
ok(all(0.15 <= L["p"] <= 0.85 and L["width"] <= 0.04 + 1e-9 for c in low for L in c["legs"]), "every leg inside the band, off a tight book")
ok(all(abs(c["legs"][0]["p"] - 0.5) < 0.02 and c["kind"] == "saves" and c["legs"][0]["stat"] == "sv" for c in low),
   "the saves leg is Novig's devigged price at his main line")
# his shots market in another game a day earlier (a home-and-home, a back-to-back): the ladder is that game's, so no slip
DAY = 86400000
moved = [dict(SOG[0], eventId="ev-0", startsTs=START - DAY), SOG[1]]
ok(not [c for c in scan.nhl_saves_candidates(moved, D, argparse.Namespace(max_spread=0.04, line_r=0.10, before=None))
        if c["legs"][1]["stat"] == "sog"], "the opposing skater's shots in another game a day earlier: no saves + shots slip")
both = moved + [SOG[0]]   # his shots open for both games: the ladder is the sooner game's, not the goalie's
ok(not [c for c in scan.nhl_saves_candidates(both, D, argparse.Namespace(max_spread=0.04, line_r=0.10, before=None))
        if c["legs"][1]["stat"] == "sog"], "his shots open for two games: the sooner one's ladder is not paired with the later game's goalie")
ok(all(abs(c["j"] - scan.sgp.joint(c["r"], c["legs"][0]["p"], c["legs"][1]["p"])) < 1e-9 for c in low), "the joint is the copula at the r")

# ProphetX: the same slips on its markets for the game
cid = {OPP: 11, TEAM: 12}


def ou(mid, sub, name, line):
    return {"id": mid, "subType": sub, "name": name, "status": "active", "marketLines": [{"outcomes": [
        {"id": X.OVER, "line": line, "lineID": f"{mid}-o"}, {"id": X.UNDER, "line": line, "lineID": f"{mid}-u"}]}]}


PXM = [ou(1, "player_total_saves", f"{G['name']} Total Saves", 24.5), ou(2, "total", "Total", 6.5),
       {"id": 3, "subType": "moneyline", "name": "Moneyline", "status": "active",
        "outcomes": [{"id": 4, "competitorId": cid[TEAM], "lineID": "3-a"}, {"id": 5, "competitorId": cid[OPP], "lineID": "3-b"}]},
       {"id": 4, "subType": "spread", "name": "Spread", "status": "active", "marketLines": [{"outcomes": [
           {"id": 6, "competitorId": cid[TEAM], "line": 1.5, "lineID": "4-a"}, {"id": 7, "competitorId": cid[OPP], "line": -1.5, "lineID": "4-b"}]}]},
       ou(5, "team_total_goals", f"{T['teams'][OPP]}: Team Total Goals", 3.5)]
X._NHLD["games"] = [[START, 77, {cid[OPP]: NV.get(OPP, OPP), cid[TEAM]: NV.get(TEAM, TEAM)},
                     {T["teams"][OPP]: NV.get(OPP, OPP), T["teams"][TEAM]: NV.get(TEAM, TEAM)}, PXM]]
novig.fetch = lambda *a_, **k: SOG
real_load = json.load
json.load = lambda f, *a_, **k: D if getattr(f, "name", "") == scan.NHL_DATA else real_load(f, *a_, **k)
px = X.px_nhl_saves_candidates(argparse.Namespace(max_spread=0.04, line_r=0.10, before=None))
json.load = real_load
ok(px and all(c["legs"][1]["stat"] in X.PX_SAVES_WITH for c in px), f"ProphetX: {len(px)} slips, none with a team's total or a skater's shots")
u = next((c for c in px if c["legs"][0]["side"] == "under" and c["legs"][1]["stat"] == "p15"), None) \
    or next((c for c in px if c["legs"][0]["side"] == "under"), None)
ok(u is not None and u["legs"][0]["market"] == 1 and u["legs"][0]["outcome"] == X.UNDER and u["legs"][0]["id"] == "1-u"
   and u["legs"][0]["qline"] == 24.5 and u["event"] == 77, "ProphetX: the saves Under is its outcome 13 at 24.5, on its event")
# a home-and-home: ProphetX has the same two teams again a day later, and a day earlier. The slip stays on Novig's game.
one = X._NHLD["games"][0]
X._NHLD["games"] = [[START - DAY, 76] + one[2:], one, [START + DAY, 78] + one[2:]]
json.load = lambda f, *a_, **k: D if getattr(f, "name", "") == scan.NHL_DATA else real_load(f, *a_, **k)
hh = X.px_nhl_saves_candidates(argparse.Namespace(max_spread=0.04, line_r=0.10, before=None))
X._NHLD["games"] = [[START + DAY, 78] + one[2:]]
off = X.px_nhl_saves_candidates(argparse.Namespace(max_spread=0.04, line_r=0.10, before=None))
json.load = real_load
ok(len(hh) == len(px) and all(c["event"] == 77 for c in hh), "ProphetX: the same two teams a day apart: every slip on the game that starts with Novig's")
ok(not off, "ProphetX: only the other day's game of the two teams: no slip")
ok(all(L["nv"].startswith("o") and L["src"] == "novig" for c in px for L in c["legs"]), "ProphetX: every leg at Novig's fair value")
ok(all(c["key"] == ",".join(L["id"] for L in c["legs"]) for c in px), "ProphetX: the key is its line ids")

# 12-14 (Max: "matching vs Novig is wrong ... always go back to the live feed we already make that combines all 3 books
# FVs", "fix prophetx nhl"): ProphetX's lines are its own, each priced off whichever of the three books is tight on it.
# Novig lists the goalie's saves and none of the game's lines; Kalshi's feed has the moneyline, the total and a team total.
X._NHLD["games"] = [one]
novig.catalog = lambda q: [m for m in [SAVES] if m["marketType"] in set(q.get("marketType", "").split(","))]
A = argparse.Namespace(max_spread=0.04, line_r=0.10, before=None, nhl_game_r=0.0)
X._NHL_LINES.clear()
ok(not X.px_nhl_game_candidates(A) and not X.px_nhl_saves_candidates(A), "ProphetX: no book of the three on a game's lines: no slip (its own book never prices one)")
FEED = {("win", TEAM, 0.0): (0.54, 0.56), ("win", OPP, 0.0): (0.44, 0.46), ("over", None, 6.5): (0.44, 0.46), ("tt", OPP, 3.5): (0.34, 0.36)}


def feed_more(league, a_):
    def more(teams, starts, kind, team, line):
        got = FEED.get((kind, team, line))
        return ([("kalshi",) + got + (3000,)], {"kalshi": {"id": f"K-{kind}-{team}-{line:g}", "yes": True}}) if got else ([], {})
    return more


X.builds.feed_more = feed_more
X._NHL_LINES.clear()
gm = X.px_nhl_game_candidates(A)
ok(len(gm) > 0 and all(c["event"] == 77 and c["book"] == "prophetx" and c["kind"] == "game" for c in gm),
   f"ProphetX: a game Novig lists no line of is built off Kalshi's books on ProphetX's own lines: {len(gm)} slips")
ok(all(L.get("fvb") == ["kalshi"] and "nv" not in L and L["ex"]["kalshi"]["id"].startswith("K-") for c in gm for L in c["legs"]),
   "ProphetX: each leg is Kalshi's book, no Novig outcome, its Kalshi market kept for the refresh")
w = next((L for c in gm for L in c["legs"] if L["text"] == f"{TEAM} ML"), None)
ok(w is not None and abs(w["p"] - 0.55) < 0.011 and w["id"] == "3-a", f"ProphetX: {TEAM} ML reads Kalshi's 54 / 56 on ProphetX's own line id: {w and round(w['p'], 3)}")
un = next((L for c in gm for L in c["legs"] if L["text"] == "Under 6.5"), None)
ok(un is not None and abs(un["p"] - 0.55) < 0.011 and un["id"] == "2-u" and un["ex"]["kalshi"]["yes"] is False,
   f"ProphetX: Under 6.5 is the No of Kalshi's Over, on ProphetX's Under id: {un and round(un['p'], 3)}")
sv = X.px_nhl_saves_candidates(A)
ok(len(sv) > 0 and all(c["legs"][0]["src"] == "novig" and c["legs"][0]["nv"].startswith("o") and c["legs"][1].get("fvb") == ["kalshi"] for c in sv),
   f"ProphetX: a saves slip there: the saves leg Novig's book (the one book with saves), the game line Kalshi's: {len(sv)} slips")

# Kalshi's book on the goalie's line (KXNHLSAVE; Max, 12-17: "we dont use saves for anything but might as well add
# them"): counted in the saves leg's fair beside Novig's, its market kept on the leg for the refresh (scan.saves_feed)
import live_books  # noqa: E402
_find = live_books.find
live_books.find = lambda src, sport, name, stat, line: ("KXNHLSAVE-X-24", 0.54, 0.55, 2000) \
    if (src, sport, stat, float(line)) == ("kalshi", "nhl", "sv", 24.5) and novig.norm(name) == novig.norm(G["name"]) else None
X.builds.feed_more = feed_more
_cat, novig.catalog = novig.catalog, catalog   # (Novig's whole stand-in catalog again for its board; ProphetX's below reads the saves alone)
kv = scan.nhl_saves_candidates(SOG, D, argparse.Namespace(max_spread=0.04, line_r=0.10, before=None))
o = next((c["legs"][0] for c in kv if c["legs"][0]["side"] == "over"), None)
u = next((c["legs"][0] for c in kv if c["legs"][0]["side"] == "under"), None)
ok(o and u and o["p"] > 0.51 and abs(o["p"] + u["p"] - 1) < 0.02 and o.get("fvb") == ["kalshi", "novig"]
   and o["ex"]["kalshi"] == {"id": "KXNHLSAVE-X-24", "yes": True} and u["ex"]["kalshi"]["yes"] is False,
   f"Novig's board: Kalshi's 54 / 55 on his 24.5 moves the saves Over up off Novig's 50, both books named: {o and (round(o['p'], 3), o.get('fvb'))}")
novig.catalog = _cat
X._NHL_LINES.clear()
pv = X.px_nhl_saves_candidates(A)
po = next((c["legs"][0] for c in pv if c["legs"][0]["side"] == "over"), None)
ok(po and po["p"] > 0.51 and po.get("fvb") == ["kalshi", "novig"] and po["ex"]["kalshi"]["yes"] is True,
   f"ProphetX: the same saves leg off both books: {po and (round(po['p'], 3), po.get('fvb'))}")
live_books.find = lambda *x: None
novig.catalog = catalog
nk = scan.nhl_saves_candidates(SOG, D, argparse.Namespace(max_spread=0.04, line_r=0.10, before=None))
ok(all(abs(c["legs"][0]["p"] - 0.5) < 0.02 and "ex" not in c["legs"][0] for c in nk), "no Kalshi line: the saves leg is Novig's alone, as before")
live_books.find = _find

print("FAIL" if fails else "PASS")
sys.exit(1 if fails else 0)
