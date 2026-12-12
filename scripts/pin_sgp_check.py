#!/usr/bin/env python3
"""Pinnacle's combo markets on a soccer match, devigged across all their outcomes, as a slip's "Pinnacle SGP" fair
value (Max, 12-12: "Perform the 6 way devig on things we can and show SGP FV on app"): pinnacle.combos_league,
combos, scan.soccer_combo_check. Off Liverpool v Leeds' "Moneyline and Total Goals" as Max's screenshot showed it.
No network, no key, seconds.

  python3 scripts/pin_sgp_check.py
"""
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
import scan  # noqa: E402
import sgp  # noqa: E402
import pinnacle  # noqa: E402

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


MLT = [("Liverpool & Over 2.5", 199), ("Liverpool & Under 2.5", 493), ("Draw & Over 2.5", 982), ("Draw & Under 2.5", 415),
       ("Leeds United & Over 2.5", 471), ("Leeds United & Under 2.5", 856)]
BTTS = [("Yes & Liverpool", 279), ("Yes & Draw", 520), ("Yes & Leeds United", 700), ("No & Liverpool", 160),
        ("No & Draw", 900), ("No & Leeds United", 1000)]
calls = []


def get(path):
    calls.append(path)
    if "/matchups" in path:
        ms = [{"id": 1, "type": "matchup", "startTime": "2026-12-13T15:00:00Z",
               "participants": [{"alignment": "home", "name": "Liverpool"}, {"alignment": "away", "name": "Leeds United"}]},
              {"id": 2, "type": "special", "parentId": 1, "special": {"description": "Moneyline and Total Goals"},
               "participants": [{"id": 20 + i, "name": n} for i, (n, _) in enumerate(MLT)]},
              {"id": 3, "type": "special", "parentId": 1, "special": {"description": "Both Teams To Score and Moneyline"},
               "participants": [{"id": 30 + i, "name": n} for i, (n, _) in enumerate(BTTS)]},
              {"id": 4, "type": "special", "parentId": 1, "special": {"description": "Double Chance and Total"},
               "participants": [{"id": 40, "name": "Liverpool or Draw & Over 2.5"}, {"id": 41, "name": "Liverpool or Draw & Under 2.5"},
                                {"id": 42, "name": "Leeds United & Over 2.5"}]},
              {"id": 5, "type": "special", "parentId": 1, "special": {"description": "Both Teams To Score?"},
               "participants": [{"id": 50, "name": "Yes"}, {"id": 51, "name": "No"}]}]
        return ms
    return [{"matchupId": 2, "period": 0, "type": "moneyline", "prices": [{"participantId": 20 + i, "price": p} for i, (_, p) in enumerate(MLT)]},
            {"matchupId": 3, "period": 0, "type": "moneyline", "prices": [{"participantId": 30 + i, "price": p} for i, (_, p) in enumerate(BTTS)]},
            {"matchupId": 4, "period": 0, "type": "moneyline", "prices": [{"participantId": 40 + i, "price": 150} for i in range(3)]},
            {"matchupId": 5, "period": 0, "type": "moneyline", "prices": [{"participantId": 50, "price": -130}, {"participantId": 51, "price": 110}]}]


pinnacle.get = get
game = {"home": "Liverpool", "away": "Leeds United", "start": 1797174000, "league": 1980}
cm = pinnacle.combos(game)
ok(sorted(m["desc"] for m in cm) == ["Both Teams To Score and Moneyline", "Moneyline and Total Goals"],
   "two combo markets read: Moneyline and Total Goals, BTTS and Moneyline (Double Chance, which isn't two plain legs, and BTTS alone left out)")
bt = pinnacle.btts(dict(game))
ok(bt and bt["yes"][1] == -130 and len(calls) == 2, "both teams to score read off the same two calls")

q = [pinnacle.implied(p) for _, p in MLT]
ways = sgp.devig_shares(q)
want = min(w[3] for w in ways)


def row(legs):
    return {"player": "Liverpool v Leeds United", "legs": legs}


draw = {"stat": "dr", "side": "over", "line": 0.0, "text": "Draw", "p": 0.2639}
u25 = {"stat": "tot", "side": "under", "line": 2.5, "text": "Under 2.5", "p": 0.4329}
o25 = {"stat": "tot", "side": "over", "line": 2.5, "text": "Over 2.5", "p": 0.5671}
c = row([draw, u25])
got = scan.soccer_combo_check(c, game, "home")
ok(got and abs(got["p"] - want) < 1e-12 and got["price"] == 415,
   f"Draw + Under 2.5: Pinnacle's +415 devigged six ways, worst case {sgp.american(got['p']) if got else None} "
   f"(proportional {sgp.american(q[3] / sum(q))}; the bot said +440)")
ok(all(got["p"] <= w[3] + 1e-12 for w in ways), "the least of the four devigs")
lw = {"stat": "ml", "side": "over", "line": 0.0, "text": "Liverpool win", "p": 0.6}
lnw = {"stat": "ml", "side": "under", "line": 0.0, "text": "Liverpool not to win", "p": 0.4}
got = scan.soccer_combo_check(row([lnw, u25]), game, "home")
ok(got and abs(got["p"] - min(w[3] + w[5] for w in ways)) < 1e-12 and got["price"] is None,
   "Liverpool not to win + Under 2.5: Draw & Under and Leeds & Under summed, no single Pinnacle price")
got = scan.soccer_combo_check(row([lw, o25]), game, "home")
ok(got and got["price"] == 199, "Liverpool win + Over 2.5: +199's outcome")
by = {"stat": "btts", "side": "over", "line": 0.0, "text": "Both teams score", "p": 0.55}
bn = {"stat": "btts", "side": "under", "line": 0.0, "text": "Both teams score: No", "p": 0.45}
qb = [pinnacle.implied(p) for _, p in BTTS]
got = scan.soccer_combo_check(row([lw, bn]), game, "home")
ok(got and abs(got["p"] - min(w[3] for w in sgp.devig_shares(qb))) < 1e-12 and got["desc"].startswith("Both"),
   "Liverpool win + BTTS No: off Both Teams To Score and Moneyline")
o35 = {"stat": "tot", "side": "over", "line": 3.5, "text": "Over 3.5", "p": 0.3}
ok(scan.soccer_combo_check(row([lw, o35]), game, "home") is None, "Over 3.5 with the win: Pinnacle's combo is at 2.5, none")
crn = {"stat": "crn", "side": "under", "line": 4.5, "text": "Liverpool U4.5 corners", "p": 0.5}
c = row([lw, crn])
c["pin_sgp"] = {"p": 0.1}
ok(scan.soccer_combo_check(c, game, "home") is None and "pin_sgp" not in c, "a corners slip: none, and an old one taken off")
ok(scan.soccer_combo_check(row([lw, u25, by]), game, "home") is None, "three legs: none")
ok(scan.soccer_combo_check(row([draw, u25]), {"home": "Liverpool", "away": "Leeds United", "start": 1, "league": 1980}, "home") is None,
   "another kickoff: not this match's combos")
n = len(calls)
pinnacle.combos(dict(game))
ok(len(calls) == n, "the league is read once in five minutes")

print("FAIL" if fails else "PASS")
sys.exit(1 if fails else 0)
