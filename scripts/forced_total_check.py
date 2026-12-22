"""The forced game-total slips on Novig's boards (scan.forced_total_slips, forced_total_row; Max, 12-15: "add both shapes
to the Novig boards"): both teams' totals Over with the game Over at their sum, and a team's Over with the other team's
Under and the game Over at the first team's line. The game Over can't lose once the other two win, so the slip is
priced as those two, on the pass and on every refresh (book_util.forced_again, legFair.js moveJoint). No network.

  python3 scripts/forced_total_check.py      # last line: ALL FORCED TOTAL CHECKS PASS
"""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
import book_util  # noqa: E402
import scan  # noqa: E402
import sgp  # noqa: E402

out = []


def check(name, ok):
    out.append((name, bool(ok)))


def leg(id_, team, side, line, p, width=0.03):
    return {"id": id_, "team": team, "side": side, "line": line, "p": p, "width": width, "stat": "tt",
            "text": f"{team} team total {side.capitalize()} {line:g}"}


def tot(id_, line, p):
    return {"id": id_, "line": line, "p": p, "width": 0.04, "stat": "over", "side": "over", "team": None, "text": f"Over {line:g}"}


# An NHL game: BUF and OTT, each with team totals 2.5 / 3.5 / 4.5, the game's Over 3.5 to 8.5
tts = [leg(f"{t}{s}{ln}", t, s, ln, p) for t in ("BUF", "OTT") for ln, po in ((2.5, 0.55), (3.5, 0.32), (4.5, 0.16))
       for s, p in (("over", po), ("under", 1 - po))]
tots = [tot(f"o{ln}", ln, p) for ln, p in ((3.5, 0.93), (4.5, 0.80), (5.5, 0.62), (6.5, 0.42), (7.5, 0.26), (8.5, 0.14))]
r_of = lambda A, C: -0.26 * (1 if A["side"] == C["side"] else -1)   # noqa: E731
got = scan.forced_total_slips(tts, tots, r_of, per=0)
by = {(s, ls[0]["id"], ls[1]["id"]): ls for s, ls, r in got}

ls = by.get(("tt_over+tt_over+over", "BUFover3.5", "OTTover4.5"))
check("both Overs: BUF o3.5 + OTT o4.5 take the game Over 8.5 (they score 4 + 5 at least)", ls and ls[2]["id"] == "o8.5")
check("both Overs: the game Over is marked implied, the team totals are not",
      ls and ls[2].get("implied") and not ls[0].get("implied") and not ls[1].get("implied"))
ls = by.get(("tt_over+tt_over+over", "BUFover2.5", "OTTover2.5"))
check("both Overs: o2.5 + o2.5 take the Over 5.5, not 6.5", ls and ls[2]["id"] == "o5.5")
ls = by.get(("tt_over+ott_under+over", "BUFover3.5", "OTTunder3.5"))
check("Over + Under: BUF o3.5 + OTT u3.5 take the game Over 3.5 (Max's slip)", ls and ls[2]["id"] == "o3.5" and ls[2]["implied"])
ls = by.get(("tt_over+ott_under+over", "BUFover4.5", "OTTunder2.5"))
check("Over + Under: BUF o4.5 takes the Over 4.5", ls and ls[2]["id"] == "o4.5")
check("no slip pairs a team with itself", all(ls[0]["team"] != ls[1]["team"] for _, ls, _ in got))
check("a game Over at 0.97 or more is not taken (no lift)",
      not scan.forced_total_slips([leg("A", "X", "over", 0.5, 0.9), leg("C", "Y", "over", 0.5, 0.9)], [tot("o1.5", 1.5, 0.98)], r_of))
check("no game Over at or under the cap: no slip", not scan.forced_total_slips(
    [leg("A", "X", "over", 110.5, 0.5), leg("C", "Y", "over", 112.5, 0.5)], [tot("o230.5", 230.5, 0.4)], r_of, unders=False))
check("unders=False: no Over + Under slips", all(s == "tt_over+tt_over+over" for s, _, _ in scan.forced_total_slips(tts, tots, r_of, unders=False)))
check("r_of None: no slip", not scan.forced_total_slips(tts, tots, lambda A, C: None))
per2 = scan.forced_total_slips(tts, tots, r_of)
check("per 2 (college, NBA): each team's two lines nearest even money only",
      all(L["line"] in (2.5, 3.5) for _, ls, _ in per2 for L in ls[:2] if L["side"] == "over"))

# the row: priced as the two team totals at r, forced, no pair r's
s, ls, r = next(x for x in got if x[0] == "tt_over+ott_under+over" and x[1][0]["id"] == "BUFover3.5" and x[1][1]["id"] == "OTTunder3.5")
c = scan.forced_total_row({"tier": 3, "player": "BUF @ OTT", "id": "e1", "kind": "game"}, ls, r, s)
check("row: j is the two team totals' joint at r", abs(c["j"] - sgp.joint(0.26, 0.32, 0.68)) < 1e-12)
check("row: forced, three legs, no rs, the key the three ids",
      c["forced"] and len(c["legs"]) == 3 and "rs" not in c and c["key"] == "BUFover3.5,OTTunder3.5,o3.5")

# the refresh: the game Over's chance moving does not move the slip; the team totals' do, at the same r
old = [L["p"] for L in c["legs"]]
check("implied_leg finds the marked game Over", book_util.implied_leg(c["legs"]) == 2)
check("forced_again: the game Over moving alone leaves the joint", abs(book_util.forced_again(c, old, [0.32, 0.68, 0.70]) - c["j"]) < 1e-6)
new = [0.36, 0.64, 0.95]
want = sgp.joint(0.26, 0.36, 0.64)
check("forced_again: the team totals moving give their joint at the row's r", abs(book_util.forced_again(c, old, new) - want) < 1e-5)
check("forced_again: never held under the game Over's own chance",
      abs(book_util.forced_again(c, old, [0.36, 0.64, 0.10]) - want) < 1e-5)
# My bets' "was" (scan.was_joint): priced without the implied game Over too (Max, 12-22: ASU o20.5 + WASH o30.5 + o51.5 said
# "was +265" where the bet was made at +323, the game Over's fall counted on top of the team totals')
bet = {"j": sgp.joint(0.04, 0.4121, 0.4545), "forced": True,
       "legs": [{"stat": "tt", "p": 0.4121}, {"stat": "tt", "p": 0.4545}, {"stat": "tot", "p": 0.37, "implied": True}]}
check("was_joint: a forced slip when bet is its two team totals' joint",
      abs(scan.was_joint(bet, [0.4707, 0.4885, 0.4325]) - sgp.joint(0.04, 0.4707, 0.4885)) < 1e-5)
# the threes and NFL forced slips are as they were
nba = {"j": sgp.joint(0.2, 0.5, 0.4), "forced": True, "legs": [{"stat": "pts"}, {"stat": "tpm"}, {"stat": "reb"}]}
check("an NBA points + threes slip's implied leg is still the points leg", book_util.implied_leg(nba["legs"]) == 0)

# the server's and pages' move (legFair.js moveJoint) does the same
js = f"""
const L = require({json.dumps(os.path.join(ROOT, 'legFair.js'))});
const row = {json.dumps(c)};
const old = {json.dumps(old)};
const a = L.moveJoint(row, old, [0.32, 0.68, 0.70]);
const b = L.moveJoint(row, old, {json.dumps(new)});
const d = L.moveJoint(row, old, [0.36, 0.64, 0.10]);
console.log(JSON.stringify([a, b, d]));
"""
try:
    a_, b_, d_ = json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, timeout=60).stdout)
    check("legFair.js: the game Over moving alone leaves the joint", abs(a_ - c["j"]) < 1e-6)
    check("legFair.js: the team totals moving give forced_again's joint", abs(b_ - book_util.forced_again(c, old, new)) < 1e-6)
    check("legFair.js: not held under the game Over's chance", abs(d_ - want) < 1e-5)
except Exception as e:  # noqa: BLE001
    check(f"legFair.js ran ({type(e).__name__}: {e})", False)

for name, ok in out:
    print(("ok   " if ok else "FAIL ") + name)
bad = [n for n, ok in out if not ok]
print(f"{len(bad)} FORCED TOTAL CHECKS FAILED" if bad else f"ALL FORCED TOTAL CHECKS PASS ({len(out)})")
sys.exit(1 if bad else 0)
