#!/usr/bin/env python3
"""Polymarket's college basketball race to X points (12-9; Max: "lets model this on Poly.", "so we'll do race to
10/15, etc, and then combo it w/ 1H ML and 1H spread"): the race model's file read in between (race.py), Polymarket's
race markets put on the board's games (scan_polymarket.cfb_rows, race_x), the race legs (scan.race_legs: the model's fair value, on
power-conference games: 12-9, "Let's run those for p5 vs p5 teams"), a race with a first-half spread or moneyline at
the model's r (cfb_candidates' race_pair, through its pieces here), and a race leg priced again off the moneyline on ↻
and the Bet (scan_kalshi.college_again).

  python3 scripts/race_check.py     # last line: ALL RACE CHECKS PASS

No network and no key. The model's file is the frozen copy under scripts/fixtures/builders/. The slips themselves (a
made-up Duke at UNC with Polymarket's races to 10 to 50) are in builders_snapshot_check.py's golden file."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import race  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import scan_polymarket as PM  # noqa: E402
import sgp  # noqa: E402

race.FILE = os.path.join(HERE, "fixtures", "builders", "cbb_race_model.json")
FAILS = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        FAILS.append(what)


# --- the model's file, read in between
even = race.at(0.5, 150)
check(even is not None and abs(race.p(even, 20, True) - 0.5) < 0.02, f"an even game: each team gets to 20 first half the time ({race.p(even, 20, True):.3f})")
c = race.at(0.675, 148)
ps = [race.p(c, x, True) for x in (10, 20, 30, 40, 50)]
check(all(a < b for a, b in zip(ps, ps[1:])) and 0.53 < ps[0] < 0.59 and 0.6 < ps[-1] < 0.67,
      "BYU at 67.5% to win (Utah State vs BYU): its race to 10 ... 50 rises, " + " ".join(f"{p:.3f}" for p in ps))
check(abs(c["win"] - 0.675) < 0.005, f"the cell read is at the moneyline asked ({c['win']:.4f})")
check(abs(race.p(c, 10, True) + race.p(c, 10, False) - 1) < 0.002, "a race to 10: one team or the other")
check(race.p(c, 15, True) is not None and ps[0] < race.p(c, 15, True) < ps[1], "a race to 15 (Max: \"10/15, etc\") is on the model too")
check(race.p(c, 12, True) is None, "a race to an X the model was not played to: no fair value")
mid = race.at(0.675, 145)
lo, hi = race.at(0.675, 140), race.at(0.675, 150)
check(min(race.p(lo, 50, True), race.p(hi, 50, True)) - 1e-9 <= race.p(mid, 50, True) <= max(race.p(lo, 50, True), race.p(hi, 50, True)) + 1e-9,
      "a total between two the model was played at is read between them")
check(race.at(0.9999, 150) is None, "past the model's widest spread: no fair value")
check(race.r_h1_spread(c, 20, True) > 0.3 and race.r_h1_spread(c, 20, False) == -race.r_h1_spread(c, 20, True),
      f"a race with its own first-half spread leans together (r {race.r_h1_spread(c, 20, True):+.2f}), the other side's apart")
j3 = race.h1_joint(c, 20, True, True)
j2 = race.h1_joint(c, 20, True, True, 0.5)
check(0 < j3 < j2 < race.p(c, 20, True), "the favourite's race with it ahead at the half: a level half that splits counts more than one that loses")

# --- Polymarket's race markets
check(PM.race_x({"line": 20}) == 20.0 and PM.race_x({"line": None, "question": "Utah State vs. BYU: Race to 30 Points"}) == 30.0
      and PM.race_x({"slug": "cbb-usu-byu-race-to-40"}) == 40.0 and PM.race_x({"question": "Who wins?"}) is None,
      "a race's X: its line, else \"Race to 30\" in its question or slug")
ev = {"slug": "cbb-usu-byu-2026-12-09", "startTime": "2026-12-10T02:00:00Z",
      "teams": [{"id": 1, "abbreviation": "USU", "name": "Utah State"}, {"id": 2, "abbreviation": "BYU", "name": "BYU"}],
      "markets": [dict(slug="r10", sportsMarketType="basketball_game_race_to_points", line=10, marketSides=[{"long": True, "team": {"id": 2}}]),
                  dict(slug="r20u", sportsMarketType="basketball_game_race_to_points", line=None, question="Race to 20: Utah State", metadata={"teamId": 1}),
                  dict(slug="r20b", sportsMarketType="basketball_game_race_to_points", line=None, question="Race to 20: BYU", metadata={"teamId": 2})]}
for m in ev["markets"]:
    m.update(closed=False, active=True, status="MARKET_STATUS_OPEN", comboEnabled=True)
PM.events = lambda sport, before=None: [(1797000000000, ev["slug"], ev)]
mk = PM.cfb_rows(type("A", (), {"before": None})(), "cbb")[ev["slug"]]["mk"]
check(mk.get(("race", "BYU", 10.0), {}).get("ticker") == "r10" and mk.get(("race", "USU", 10.0), {}).get("ticker") == "r10" + PM.INV,
      "one market for the two teams: the long side's team is Yes, the other team the short side")
check(mk.get(("race", "USU", 20.0), {}).get("ticker") == "r20u" and mk.get(("race", "BYU", 20.0), {}).get("ticker") == "r20b",
      "a market a team: each team's own Yes")

# --- the race legs: the model's fair value (Max, 12-9: "I don't care if that spread is tight. ... We should be able to
# model it based on the spread and the over/under. Let's run those for p5 vs p5 teams"); Polymarket's book shown
ml = {"id": "nv-byu-ml", "stat": "ml", "team": "BYU", "half": False, "p": 0.675, "ex": None}
BOOKS = {("BYU", 10.0): (0.48, 0.66, 40.0)}   # wide and thin: no matter
legs = scan.race_legs("ev1", "BYU", "USU", [ml], 5.0, 11.0, 148.0, [10.0, 20.0, 15.0], lambda t, x: BOOKS.get((t, x)))
byx = {(L["team"], L["line"]): L for L in legs}
check(len(legs) == 6 and all(L["stat"] == "race" and L["model"] for L in legs), "each team's race on each X listed, whatever its book")
check(abs(byx[("BYU", 10.0)]["p"] - race.p(c, 10, True)) < 1e-9 and byx[("BYU", 10.0)]["race"]["book"] == [0.48, 0.66],
      f"a race leg's fair value is the model's at the moneyline leg's chance ({byx[('BYU', 10.0)]['p']:.3f}); Polymarket's book kept to show")
nm = scan.race_legs("ev1", "BYU", "USU", [], 5.0, 11.0, 148.0, [10.0])
check(abs(nm[0]["race"]["win"] - sgp.ncdf(5.0 / 11.0)) < 1e-9, "no moneyline leg: the model read at the margin's curve")

# --- which games: both teams in a power conference (builds.RACE_CONFERENCES)
import builds  # noqa: E402
check({"Atlantic Coast", "Big Ten", "Big 12", "Southeastern", "Big East"} == builds.RACE_CONFERENCES, "the power conferences: ACC, Big Ten, Big 12, SEC, Big East")
src = open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "builds.py")).read()
check('on.races = (lambda: sorted({ln for (kind, _, ln) in mk if kind == "race"})) if pm and p5 else None' in src,
      "races only on Polymarket, and only where both teams are in one")
ev["teams"][0]["conference"], ev["teams"][1]["conference"] = "Mountain West", "Big 12"
got = PM.cfb_rows(type("A", (), {"before": None})(), "cbb")[ev["slug"]]
check(got.get("conf") == {"USU": "Mountain West", "BYU": "Big 12"}, "Polymarket's game carries each team's conference")

# --- college_again: the race leg again off the moneyline read now
slip = {"legs": [dict(byx[("BYU", 20.0)], nv=None, src="model", race={k: v for k, v in byx[("BYU", 20.0)]["race"].items() if k != "cell"})],
        "j": byx[("BYU", 20.0)]["p"], "legs_x": 1 / byx[("BYU", 20.0)]["p"]}
scan.open_outcomes = lambda league: {"nv-byu-ml": ("MKT", 0)}
scan.two_way = lambda m: {"p": [0.75, 0.25], "spread": 0.02, "names": ["BYU", "USU"]}
why = K.college_again(slip, type("A", (), {"league": "cbb", "max_spread": 0.05})())
want = race.p(race.at(0.75, 148), 20, True)
check(why is None and abs(slip["legs"][0]["p"] - want) < 1e-9 and slip["legs"][0]["race"]["win"] == 0.75 and "fv_at" in slip,
      f"↻: BYU's moneyline now 75%, its race to 20 again off the model ({slip['legs'][0]['p']:.3f}), and the slip's fair values are new")

print("ALL RACE CHECKS PASS" if not FAILS else f"{len(FAILS)} RACE CHECK(S) FAILED")
sys.exit(1 if FAILS else 0)
