#!/usr/bin/env python3
"""The Novig tennis board (scan.py --league tennis; Max, 12-11: "Let's add a tennis scanner ... Use pinny as sharp",
"Just Novig for now"), end to end through scan.main(), with Pinnacle and Novig replaced by stand-ins.

Two made-up matches, each as tennis.matches() gives one (Pinnacle's no-vig price on every line Novig lists). Novig's
quote is a stand-in fixed per slip: the first match's slips at 1.12x their fair value before the fee (so its main
slips are near fair and its other lines are asked), the second's at 0.80x (its other lines are not).

Checks: every line is JSON the server reads; the eight main-line slips of each match (the four that go together, the four that pull apart) are asked first; the lines one
either side are asked for the first match only (TENNIS_GRID_EV), no slip twice; every row has the fields the pages
read (key, player, label, legs, j, fair, ev, slip_x, qk, wager, event, starts, kind), each leg Pinnacle's (sharp True)
with a stat, side, line and text; the fair value is tennis.slips' own (the skill and the board agree); the spread +
total slips are correlated the right way (underdog + games with the Over well above the legs' product); --games lists
the matches. No network, a few seconds. Last line: TENNIS BOARD CHECK PASS
"""
import io
import json
import math
import os
import sys
import contextlib

HERE = os.path.dirname(os.path.abspath(__file__))
SK = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SK)
os.environ.setdefault("NBA_DATA_DIR", "/tmp/tennis_board_check")
os.makedirs(os.environ["NBA_DATA_DIR"], exist_ok=True)
import scan  # noqa: E402
import novig  # noqa: E402

tennis = scan.tennis_mod()
ok = True


def check(cond, what):
    global ok
    print(("ok   " if cond else "FAIL ") + what)
    ok = ok and bool(cond)


def am(p):
    return round(-100 * p / (1 - p)) if p >= 0.5 else round(100 * (1 - p) / p)


def game(eid, fav, dog, p_fav, tl, sl, starts):
    """One match as tennis.matches() returns it: Pinnacle's no-vig chance on each line (made up, but in shape: a total
    a game higher is about 9 points less likely Over, a spread a game wider about 8 points less likely covered)."""
    n = [0]

    def oid():
        n[0] += 1
        return f"{eid}-o{n[0]:02d}"
    totals = {}
    for k in (-1, 0, 1):
        po = 0.5 - 0.09 * k
        totals[tl + k] = {"over": (oid(), po, am(po)), "under": (oid(), 1 - po, am(1 - po))}
    spreads = {}
    for k in (-1, 0, 1):
        pc = 0.5 - 0.08 * k
        spreads[sl + k] = {"fav": (oid(), pc, am(pc)), "dog": (oid(), 1 - pc, am(1 - pc))}
    ml = {fav: (oid(), p_fav, am(p_fav)), dog: (oid(), 1 - p_fav, am(1 - p_fav))}
    return {"id": eid, "league": "ATP", "tournament": "Brisbane", "starts": starts, "fav": fav, "dog": dog, "ml": ml, "totals": totals,
            "spreads": spreads, "tl": tl, "sl": sl, "fits": {}, "pinnacle": f"{fav} v {dog}, made up"}


now = 1_900_000_000_000
G = [game("ev-a", "J. Balshaw", "P. Pereira", 0.66, 22.5, 3.5, now + 3600e3),
     game("ev-b", "A. Alpha", "B. Beta", 0.58, 22.5, 2.5, now + 7200e3)]
tennis.matches = lambda want: ([dict(g, fits={}) for g in G], ["X. Doubles / Y. Pair v Z (doubles)"])
tennis.events = lambda: {g["id"]: {"description": f"{g['fav']} @ {g['dog']}", "startsTs": g["starts"]} for g in G}

# the fair value tennis.slips gives each slip (a fresh fit), to set the stand-in quote by and to check against
FAIR = {}
for g in G:   # (the second match's other lines are never asked: its main slips only, to keep this quick)
    g2 = dict(g, fits={})
    wide = g["id"] == "ev-a"
    for r in tennis.slips(g2, [g["sl"] - 1, g["sl"], g["sl"] + 1] if wide else [g["sl"]], [g["tl"] - 1, g["tl"], g["tl"] + 1] if wide else [g["tl"]]):
        FAIR[",".join(r["ids"])] = (r["fair"], g["id"], r["shape"], r["leg_fair"])
asked = []


def parlay(ids):
    k = ",".join(ids)
    asked.append(k)
    f, eid, _, _ = FAIR[k]
    lean = 1.30 if eid == "ev-a" else 0.80   # what $1 pays over fair, before the fee
    return f / lean, None   # Novig's quote is a chance: 1 / quote pays


novig.parlay = parlay
scan.Pace = type("Pace", (), {"wait": lambda self: None})

out = io.StringIO()
sys.argv = ["scan.py", "--league", "tennis", "--json"]
with contextlib.redirect_stdout(out):
    scan.main()
ev = []
for line in out.getvalue().splitlines():
    try:
        ev.append(json.loads(line))
    except ValueError:
        check(False, f"a line that is not JSON: {line[:80]}")
check(not any(isinstance(v, float) and not math.isfinite(v) for e in ev for v in e.values()), "no NaN or Infinity")
rows = [e for e in ev if e.get("type") == "row"]
start = next(e for e in ev if e.get("type") == "start")
done = next(e for e in ev if e.get("type") == "done")
# 6 a match since 12-15: tennis.DROPPED took the favourite - games with the Over and his ML with the Under
check(start["total"] == 12, f"12 main-line slips to start (6 a match): {start['total']}")
check(len(asked) == len(set(asked)), "no slip asked twice")
check(all(k in FAIR for k in asked), "every ask is a known slip")
first8 = asked[:12]
check(sorted(FAIR[k][1] for k in first8) == ["ev-a"] * 6 + ["ev-b"] * 6, "the main lines of both matches first")
b_asks = [k for k in asked if FAIR[k][1] == "ev-b"]
a_asks = [k for k in asked if FAIR[k][1] == "ev-a"]
check(len(b_asks) == 6, f"the match priced well under fair: its main slips only ({len(b_asks)})")
check(len(a_asks) > 6, f"the match near fair: its other lines asked too ({len(a_asks)})")
check(done["priced"] == len(rows) == len(asked), f"done counts what it emitted: priced {done['priced']}, rows {len(rows)}, asks {len(asked)}")
need = ("key", "player", "label", "legs", "j", "fair", "ev", "slip_x", "qk", "wager", "event", "starts", "kind", "at")
check(all(all(k in r for k in need) for r in rows), "every row has the fields the pages read")
check(all(r["event"] in ("ev-a", "ev-b") for r in rows), "every row carries its match's id (event)")
legs_ok = all(L.get("sharp") is True and L.get("stat") in ("ml", "tot", "spread") and L.get("side") in ("over", "under")
              and isinstance(L.get("line"), float) and L.get("text") and 0 < L["p"] < 1 for r in rows for L in r["legs"])
check(legs_ok, "every leg is Pinnacle's (sharp), with stat, side, line, text and p")
check(all(abs(r["j"] - FAIR[r["key"]][0]) < 1e-9 for r in rows), "fair value is tennis.slips' own")
check(all(abs(r["legs"][i]["p"] - FAIR[r["key"]][3][i]) < 1e-9 for r in rows for i in range(2)), "leg fairs are Pinnacle's no-vig")
dgo = [r for r in rows if r["kind"] == "dog_games_over" and r["event"] == "ev-a"]
check(dgo and all(r["lift"] > 1.3 for r in dgo), f"underdog + games with the Over well above the legs' product (lift {min(r['lift'] for r in dgo):.2f})")
check(all((r["ev"] > 0) == (r["event"] == "ev-a") for r in rows), "EV sign follows the stand-in quote")
dgu = [r for r in rows if r["kind"] == "dog_games_under" and r["event"] == "ev-a"]
check(dgu and all(r["lift"] < 1 for r in dgu), f"underdog + games with the Under (the Pereira slip's shape) asked, below the legs' product (lift {max(r['lift'] for r in dgu):.2f})")
check(tennis.best_of_five("ATP Australian Open") and not tennis.best_of_five("WTA Australian Open")
      and not tennis.best_of_five("ATP Challenger Yokkaichi", "ATP Challenger") and tennis.odd_format("Next Gen ATP Finals"),
      "a men's Slam main draw is taken as best of five (left out), the women's and the tour's as best of three; Next Gen left out")
check(all(r["team"] == "ATP · Brisbane" and r["tournament"] == "Brisbane" for r in rows),
      "every row's card line names the tour and the tournament (ATP · Brisbane)")
check([tennis.tournament(x) for x in ("ATP Brisbane - R1", "WTA Auckland", "ATP Brisbane - Qualifiers", "ITF Men Monastir - QF", "")]
      == ["Brisbane", "Auckland", "Brisbane - Qualifiers", "Monastir", ""], "the tournament out of Pinnacle's league name")
check(tennis.challenger("ATP", "ATP Challenger Noumea - R1") and tennis.challenger("WTA 125 Limoges")
      and not tennis.challenger("ATP", "ATP Brisbane - R1") and not tennis.challenger("WTA", "WTA Auckland"),
      "a Challenger (or a WTA 125) is told apart from a tour event, and left out")
# the page's game picker
out = io.StringIO()
sys.argv = ["scan.py", "--league", "tennis", "--games"]
with contextlib.redirect_stdout(out):
    scan.main()
gl = json.loads(out.getvalue())
check([x["id"] for x in gl] == ["ev-a", "ev-b"] and " v " in gl[0]["name"], f"--games lists the matches: {gl}")
print("TENNIS BOARD CHECK PASS" if ok else "TENNIS BOARD CHECK FAIL")
sys.exit(0 if ok else 1)
