#!/usr/bin/env python3
"""The wide scan (.claude/skills/nba-sgp-fv/wide.py) on a made-up team: no network, no quote.
  1. a leg's fair is the app's where the app lists it, else Novig's own tight book; a wide book with no app fair is left out
  2. every pair of teammates, all four ways; players on two teams are never paired
  3. the pair's own r where the file has it (turned round for Over + Under), else the stat pair's prior
  4. the joint is the copula's at that r; the guess orders the asks; EV and quarter Kelly off Novig's price after its fee
Expected final line: "ALL WIDE SCAN CHECKS PASS"
"""
import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import novig  # noqa: E402
import sgp  # noqa: E402
import wide  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    fails += 0 if c else 1
    print(("ok   " if c else "FAIL ") + what)


def mk(n, name, kind, strike, bo, bu, event="E1"):
    return {"marketId": f"m{n}", "description": f"{name} {strike} {kind}", "eventId": event, "marketType": kind, "strike": str(strike),
            "status": "OPEN", "startsTs": 1, "volume": 0, "openInterest": 0,
            "outcomes": [{"outcomeId": f"o{n}", "name": f"Over {strike}", "bid": {"price": str(bo), "qty": 500}},
                         {"outcomeId": f"u{n}", "name": f"Under {strike}", "bid": {"price": str(bu), "qty": 500}}]}


markets = [mk(1, "Al Passer", "ASSISTS", 7.5, 0.50, 0.46), mk(2, "Bo Scorer", "POINTS", 10.5, 0.47, 0.50),
           mk(3, "Bo Scorer", "REBOUNDS", 4.5, 0.30, 0.40),          # 30c wide: only the app can price it
           mk(4, "Cy Wide", "POINTS", 9.5, 0.30, 0.40),              # wide, not on the app: out
           mk(5, "Di Other", "POINTS", 20.5, 0.49, 0.49, event="E1")]  # the other team
who = {novig.norm("Al Passer"): ("1", "AAA"), novig.norm("Bo Scorer"): ("2", "AAA"), novig.norm("Cy Wide"): ("3", "AAA"),
       novig.norm("Di Other"): ("4", "BBB")}
rs = {("1", "2", "ast", "pts"): (0.12, 14)}
prior = {"ast+reb": -0.007}
fairs = {"nba|al passer|ast|7.5": {"over": 0.55, "under": 0.45}, "nba|bo scorer|reb|4.5": {"over": 0.4, "under": 0.6}}
a = argparse.Namespace(lines=1, leg_lo=0.25, leg_hi=0.75, max_spread=0.05, min_pred=-100.0)
rows = wide.legs_of(markets, fairs, who, a)
team = rows[("E1", "AAA")]
legs = {(n, L["stat"]): L for (n, _), ls in team.items() for L in ls}
ok(legs[("Al Passer", "ast")]["fo"] == 0.55 and legs[("Al Passer", "ast")]["src"] == "app", "1. a leg the app lists: the app's fair")
L = legs[("Bo Scorer", "pts")]
ok(L["src"] == "nv" and 0.47 <= L["fo"] <= 0.50 and 0.50 <= L["fu"] <= 0.53, f"... a tight Novig book the app doesn't list: Novig's own, each side devigged worst case ({L['fo']:.3f}, {L['fu']:.3f})")
ok(legs[("Bo Scorer", "reb")]["src"] == "app", "... a wide book the app lists: the app's fair")
ok(not any(n == "Cy Wide" for n, _ in legs), "... a wide book the app doesn't list: left out")
ok(wide.app_key("P.J. Washington Jr.") == "pj washington" and wide.num(10.0) == "10" and wide.num(7.5) == "7.5", "... the app's key: name and line as the app writes them")
c = wide.candidates(rows, rs, prior, a)
ok(len(c) == 8 and all(x["team"] == "AAA" for x in c), f"2. two teammates, two stat pairs, four ways each (8: {len(c)}); the other team's player in none")
by = {(x["legs"][0][1]["stat"], x["legs"][1][1]["stat"], x["legs"][0][2], x["legs"][1][2]): x for x in c}
oo, ou = by[("ast", "pts", "over", "over")], by[("ast", "pts", "over", "under")]
ok(oo["r"] == 0.12 and oo["n"] == 14 and ou["r"] == -0.12, "3. the pair's own r, turned round for Over + Under")
ok(by[("ast", "reb", "over", "over")]["r"] == -0.007 and by[("ast", "reb", "over", "over")]["n"] == 0, "... no games together: the stat pair's prior")
pa, pb = 0.55, legs[("Bo Scorer", "pts")]["fo"]
ok(abs(oo["j"] - sgp.joint(0.12, pa, pb)) < 1e-12 and oo["j"] > pa * pb, "4. the joint: the copula's at r, above the legs' product")
ok(abs(ou["j"] - sgp.joint(-0.12, pa, L["fu"])) < 1e-12 and ou["j"] < pa * L["fu"], "... Over + Under: the Under's own fair, at -r, below the legs' product")
ok(c == sorted(c, key=lambda x: -x["pred"]), "... asked best first on the guessed price")
g = sgp.joint(wide.NOVIG_R["ast+pts"], pa, pb)
ok(abs(oo["pred"] - (oo["j"] * novig.slip_multiplier(g) - 1)) < 1e-12, "... the guess: Novig's price at its own median r for the two stats, after its fee")
# 5. the app's own pairs are left out: a Passer + scorer pair, the team's two top points lines, a pair the app priced
import nba_builds  # noqa: E402
nba_builds._FEED[os.path.join(os.path.dirname(os.path.abspath(nba_builds.__file__)), "..", "..", "..", "public", "data", "nba_teammate_logs.json")] = {("1", "2"): (0.12, 2.1)}
c2 = wide.candidates(rows, rs, prior, a)
ok(len(c2) == 4 and all(x["legs"][1][1]["stat"] == "reb" for x in c2), f"5. his assists with the points of the teammate he feeds: Passer + scorer's, left out ({len(c2)} of 8 left)")
c3 = wide.candidates(rows, rs, prior, a, {frozenset((("alpasser", "ast"), ("boscorer", "reb")))})
ok(len(c3) == 0 and a.skipped == 2, "... a pair the app priced a slip of: left out, any line and side")
a.with_app = True
ok(len(wide.candidates(rows, rs, prior, a, {frozenset((("alpasser", "ast"), ("boscorer", "reb")))})) == 8, "... --with-app asks them all")
print("ALL WIDE SCAN CHECKS PASS" if not fails else f"{fails} WIDE SCAN CHECK(S) FAILED")
sys.exit(1 if fails else 0)
