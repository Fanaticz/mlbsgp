"""NHL three legs: two teammates' points with a game line of their team's (Max, 12-8: "Can we add 3 leg hockey. Like
these 2 and ML or TT or over. Or spread", then "It shouldn't just be Novig"). The three builders, each on a made-up
game with no network and no key: scan.nhl_trio_candidates (Novig), scan_kalshi.nhl_trio_candidates,
scan_prophetx.nhl_trio_candidates. The same slip must come out at the same fair value on all three.
Expected final line: "ALL NHL TRIO CHECKS PASS"
"""
import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
for d in ("nba-sgp-fv", "nba-ast-pts-sgp"):
    sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", d))
os.environ.setdefault("BOOK_LIVE", "0")
import scan  # noqa: E402
import scan_kalshi as kal  # noqa: E402
import scan_prophetx as px  # noqa: E402
import sgp  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    fails += 0 if c else 1
    print(("ok   " if c else "FAIL ") + what)


# two first-line forwards (22 minutes: the table's top band), 2+ points each at 31%, r 0.67
A = {"name": "Kyle Connor", "grp": "F", "toi_mean": 22.0, "team_abbr": "WPG", "athlete_id": "1"}
B = {"name": "Mark Scheifele", "grp": "F", "toi_mean": 22.0, "team_abbr": "WPG", "athlete_id": "2"}
scan.nhl_find = lambda d: (lambda name: {"Kyle Connor": A, "Mark Scheifele": B}.get(name))
leg = lambda nm, i: {"stat": "pts", "side": "over", "line": 1.5, "p": 0.31, "fair": 223, "width": 0.02, "id": f"p{i}", "text": f"{nm} 2+ PTS", "yes": True}  # noqa: E731
LA, LB = leg("Connor", 1), leg("Scheifele", 2)
mate = lambda kind, **kw: dict({"key": "p1,p2", "tier": 2, "player": "Kyle Connor + Mark Scheifele", "id": "1", "team": "WPG", "starts": 1, "legs": [dict(LA), dict(LB)],  # noqa: E731
                                "kind": kind, "label": "Connor 2+ PTS · Scheifele 2+ PTS", "r": 0.67, "j": sgp.joint(0.67, 0.31, 0.31), "forced": False,
                                "games": 114, "rough": False, "nhl_line": "WPG F1", "own_r": 0.73}, **kw)
tw = lambda names, p, strike, ids, desc="": {"names": names, "p": [p, 1 - p], "strike": strike, "spread": 0.02, "ids": ids, "volume": 1, "desc": desc}  # noqa: E731
EVENTS = {"e1": {"teams": ("PHI", "WPG"), "lines": {
    "MONEY": [tw(["PHI", "WPG"], 0.44, None, ["mlp", "mlw"])],
    "SPREAD": [tw(["PHI +1.5", "WPG -1.5"], 0.67, 1.5, ["sp", "sw"])],
    "TOTAL": [tw(["Over 5.5", "Under 5.5"], 0.54, 5.5, ["to", "tu"]), tw(["Over 7.5", "Under 7.5"], 0.2, 7.5, ["x", "y"])],
    "TEAM_TOTAL": [tw(["Over 3.5", "Under 3.5"], 0.42, 3.5, ["tto", "ttu"], "Winnipeg Jets Total 3.5"),
                   tw(["Over 2.5", "Under 2.5"], 0.5, 2.5, ["pto", "ptu"], "Philadelphia Flyers Total 2.5")]}}}
scan.nhl_line_events = lambda a: EVENTS
a = argparse.Namespace(max_spread=0.04, line_r=0.30, nhl_max_fair=1000.0, lo=0.15, hi=0.85, before=None)

# Novig
m = mate("mate")
nv = scan.nhl_trio_candidates([(m, A, B, "e1")], [m], a)
by = {c["line"]: c for c in nv}
ok(sorted(by) == ["cover", "over", "tt", "win"], f"Novig: one slip each of the moneyline, puck line, Over, team total: {sorted(by)}")
ok(all(len(c["legs"]) == 3 and c["kind"] == "mateline" and len(c["rs"]) == 3 and c["rs"][0] == 0.67 and c["tri_fix"] == 1.0 for c in nv), "each has three legs, the pair's r first of its three, no cut")
ok(by["win"]["legs"][2]["id"] == "mlw" and by["cover"]["legs"][2]["text"] == "WPG -1.5" and by["tt"]["legs"][2]["id"] == "tto" and by["over"]["legs"][2]["line"] == 5.5,
   "the line is their team's side: WPG ML, WPG -1.5, WPG's own total, the game total nearest even money")
ok(all(c["j"] < m["j"] and c["j"] > m["j"] * c["legs"][2]["p"] for c in nv), "each joint is under the pair's and over the pair's times the line (the line goes with them)")
ok(all(abs(c["j"] - scan.tri_safe([L["p"] for L in c["legs"]], c["rs"])) < 1e-12 for c in nv), "the joint is tri_safe on the row's own legs and rs (what the refresh does)")
ok(scan.nhl_trio_candidates([(m, A, B, "e1")], [], a) == [], "a pair whose slip the teammates pass cut gets none")
ok(scan.nhl_trio_candidates([(m, A, B, "e1")], [m], argparse.Namespace(**dict(vars(a), line_r=0.99))) == [], "--line-r above the skaters' r with the line: none")
ok(not [c for c in scan.nhl_trio_candidates([(m, A, B, "e1")], [m], argparse.Namespace(**dict(vars(a), nhl_max_fair=500.0))) if c["j"] < 1 / 6 - 1e-9], "no slip longer than --nhl-max-fair")

# Kalshi: its own markets for the moneyline, puck line and total (no team totals), the same fair values
row = lambda team, line, p, tk: {"team": team, "line": line, "p": p, "q": 1 - p, "width": 0.02, "src": "both", "ticker": tk, "event": "E"}  # noqa: E731
kal.NHL_READ["games"] = {"26DEC08PHIWPG": {"teams": {"PHI", "WPG"}, "starts": 1, "win": [row("WPG", 0.0, 0.56, "KW"), row("PHI", 0.0, 0.44, "KP")],
                                           "cover": [row("WPG", 1.5, 0.33, "KC")], "over": [row(None, 5.5, 0.54, "KO"), row(None, 7.5, 0.2, "KO7")]}}
km = mate("mates", event="26DEC08PHIWPG", book="kalshi")
ks = kal.nhl_trio_candidates([km, dict(km, legs=[dict(LA, stat="g"), dict(LB)])], a)
kby = {c["line"]: c for c in ks}
ok(sorted(kby) == ["cover", "over", "win"], f"Kalshi: the moneyline, puck line and Over (its combos take no team total): {sorted(kby)}")
ok([c["legs"][2]["id"] for c in (kby["win"], kby["cover"], kby["over"])] == ["KW", "KC", "KO"] and all(c["legs"][2]["yes"] for c in ks), "Yes on WPG wins, WPG -1.5, Over 5.5")
ok(all(abs(kby[k]["j"] - by[k]["j"]) < 1e-12 and kby[k]["rs"] == by[k]["rs"] for k in kby), "the same slip has the same joint and r's as on Novig")
ok(all(c["kind"] == "mateline" and c["book"] == "kalshi" and "own_r" not in c and c["key"].startswith("p1,p2,K") for c in ks), "kind mateline, Kalshi's row, its key the pair's with the line's")
ok(km["kind"] == "mates" and len(km["legs"]) == 2, "the teammates slip itself is untouched")

# ProphetX: Novig's line and fair value on ProphetX's market for the same line
px.px_nhl = lambda before=None: [(1, 77, {"c1": "PHI", "c2": "WPG"}, {"Philadelphia Flyers": "PHI", "Winnipeg Jets": "WPG"}, [
    {"status": "active", "subType": "moneyline", "id": "m1", "outcomes": [{"competitorId": "c1", "lineID": "xp", "id": 1}, {"competitorId": "c2", "lineID": "XW", "id": 2}]},
    {"status": "active", "subType": "spread", "id": "m2", "marketLines": [{"outcomes": [{"competitorId": "c2", "line": -1.5, "lineID": "XC", "id": 3}, {"competitorId": "c1", "line": 1.5, "lineID": "xq", "id": 4}]}]},
    {"status": "active", "subType": "total", "id": "m3", "marketLines": [{"outcomes": [{"id": px.OVER, "line": 5.5, "lineID": "XO"}, {"id": px.UNDER, "line": 5.5, "lineID": "xu"}]}]},
    {"status": "active", "subType": "team_total_goals", "id": "m4", "name": "Winnipeg Jets: Total Goals", "marketLines": [{"outcomes": [{"id": px.OVER, "line": 3.5, "lineID": "XT"}]}]}])]
pm = mate("mates", event=77, book="prophetx", game="77")
ps = px.nhl_trio_candidates([pm], argparse.Namespace(max_spread=0.04, line_r=0.30, before=None))
pby = {c["line"]: c for c in ps}
ok(sorted(pby) == ["cover", "over", "tt", "win"], f"ProphetX: all four lines: {sorted(pby)}")
ok([pby[k]["legs"][2]["id"] for k in ("win", "cover", "over", "tt")] == ["XW", "XC", "XO", "XT"], "each on ProphetX's own line for WPG ML, WPG -1.5, Over 5.5, WPG's total")
ok(all(abs(pby[k]["j"] - by[k]["j"]) < 1e-12 and pby[k]["legs"][2]["nv"] == by[k]["legs"][2]["id"] and pby[k]["legs"][2]["src"] == "novig" for k in pby),
   "the same joint as on Novig, the line leg carrying Novig's id and priced off Novig")
ok(all(c["key"] == f"p1,p2,{c['legs'][2]['id']}" and c["book"] == "prophetx" for c in ps), "its key is its three ProphetX lines")
px.px_nhl = lambda before=None: [(1, 77, {"c1": "PHI", "c2": "WPG"}, {}, [])]
ok(px.nhl_trio_candidates([pm], argparse.Namespace(max_spread=0.04, line_r=0.30, before=None)) == [], "ProphetX lists none of the lines: no slip")

print(f"{fails} FAILED" if fails else "ALL NHL TRIO CHECKS PASS")
sys.exit(1 if fails else 0)
