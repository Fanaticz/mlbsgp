#!/usr/bin/env python3
"""The one order every book asks its slips in, and each book's budget (Max, 12-8: "I want as many slips as possible on
every board. I like more.", then "do recommendation"). book_util.rank_slips, take, new_allowance, poly_new_allowance,
TimeBox; scan_kalshi.new_allowed and scan_polymarket.new_allowed on made-up ledgers; rules.budget's env override.

  python3 scripts/slip_rank_check.py      # last line: ALL SLIP RANK CHECKS PASS

No network, no key, no sleeping: every clock is handed in.
"""
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SKILL)
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
os.environ["NBA_DATA_DIR"] = tempfile.mkdtemp(prefix="slip-rank-")
for k in ("KALSHI_ACCOUNT", "NV_KALSHI_ROOM", "NV_POLY_ROOM", "NV_POLY_CAP", "POLY_COMBO_CAP", "KALSHI_NEW_A_DAY"):
    os.environ.pop(k, None)

import book_util as U  # noqa: E402
import rules  # noqa: E402

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def S(key, kind, j=0.3, legs_x=4.0, **k):
    return dict({"key": key, "kind": kind, "j": j, "legs_x": legs_x, "legs": []}, **k)


# ---- the order
cs = [S("known_good", "stack"), S("known_bad", "stack"), S("new_stack", "stack", j=0.32), S("new_stack2", "stack", j=0.31),
      S("new_line", "line", j=0.20), S("new_line2", "line", j=0.19), S("new_tri", "tri", j=0.10)]
seen = {"known_good": [0, 0.12, "nfl:stack"], "known_bad": [0, -0.09, "nfl:stack"], "old_line": [0, 0.04, "nfl:line"]}
order = [c["key"] for c in U.rank_slips(cs, seen, lambda c: U.slip_kind(c, "nfl"))]
ok(order[0] == "known_good", f"a slip known at +12% first ({order})")
ok(order[-1] == "known_bad", "a slip known at -9% last, under its kind's average (+1.5%) and every new kind's 0")
ok(order.index("new_line") < order.index("new_line2"), "within a kind, never-asked slips by lift")
ok(order.index("new_line") < order.index("new_stack"),
   "a never-asked slip takes its kind's average: line (+4%) ahead of stack (+1.5%)")
ok(order.index("new_stack2") < order.index("new_tri"),
   "a kind's average comes before the turns: stack (+1.5%) ahead of tri (no record, 0)")
none = [c["key"] for c in U.rank_slips(cs, {}, lambda c: U.slip_kind(c, "nfl"))]
ok(set(none[:3]) == {"known_good", "new_stack", "new_line"} and set(none[3:5]) == {"known_bad", "new_tri"} or
   set(none[:3]) == {"new_stack", "new_line", "new_tri"},
   f"no record at all: never-asked slips take turns across kinds, each kind's first before any kind's second ({none})")
fresh = [S("s1", "stack", j=0.40), S("s2", "stack", j=0.39), S("s3", "stack", j=0.38), S("l1", "line", j=0.10), S("t1", "tri", j=0.05)]
ft = [c["key"] for c in U.rank_slips(fresh, {}, lambda c: U.slip_kind(c, "nfl"))]
ok(set(ft[:3]) == {"s1", "l1", "t1"} and ft[3:] == ["s2", "s3"],
   f"round-robin: the low-lift kinds' first slips before the high-lift kind's second ({ft})")
ok(len(U.rank_slips(cs, seen)) == len(cs), "rank_slips drops nothing")
ok(U.slip_kind(S("x", "own", under=True), "nfl") == "nfl:own:u" and U.slip_kind({"build": "pts3", "legs": [{"stat": "pts"}, {"stat": "tpm"}]}) == "pts3",
   "a slip's kind: its NBA build, else sport:kind, :u on an Under")
ok(U.top([1, 2, 3], 0) == [1, 2, 3] and U.top([1, 2, 3], 2) == [1, 2], "top: 0 is no cap")

# ---- take: known combos free, new ones to the budget
isnew = lambda c: c["key"].startswith("new")   # noqa: E731
kept, n = U.take(U.rank_slips(cs, seen), 2, isnew)
ok(n == 2 and len(kept) == 4 and {"known_good", "known_bad"} <= {c["key"] for c in kept},
   f"take: every known slip, the two best new ({[c['key'] for c in kept]})")
kept, n = U.take(U.rank_slips(cs, seen), None, isnew)
ok(len(kept) == len(cs), "take: no new_max, everything")
kept, n = U.take(U.rank_slips(cs, seen), 0, isnew)
ok(n == 0 and len(kept) == 2, "take: new_max 0, the known slips alone")

# ---- the NBA queue (nba_builds.rank, now book_util's) keeps its own checks
import nba_builds  # noqa: E402
L = lambda s: {"stat": s}   # noqa: E731
nb = [{"key": "a", "legs": [L("pts"), L("tpm")], "j": 0.3, "legs_x": 4}, {"key": "b", "legs": [L("pts"), L("reb")], "j": 0.3, "legs_x": 4},
      {"key": "c", "legs": [L("pts"), L("ast")], "j": 0.3, "legs_x": 4}, {"key": "d", "legs": [L("tt"), L("over")], "kind": "game", "j": 0.3, "legs_x": 4}]
k, _ = nba_builds.rank("test", nb, seen={"a": [0, 0.12, "pts3"], "b": [0, -0.09, "pairs"]})
ok([c["key"] for c in k] == ["a", "d", "b", "c"], "nba_builds.rank: the same order as before 12-8 (known +EV, no record, -9%)")

# ---- the EV record, every board's (nba_builds.save_ev / load_ev)
nba_builds.save_ev("checkbook", [dict(S("n1", "stackline"), ev=0.05)], "nfl")
got = nba_builds.load_ev("checkbook")
ok(got.get("n1", [0, 0, ""])[1:] == [0.05, "nfl:stackline"], f"save_ev keeps an NFL slip under nfl:stackline ({got})")

# ---- Kalshi: 700 in any 24 hours, 1,000 a pass, 5,000 less the room in 7 days
H = 3600
now = 1796760000.0
ok(U.new_allowance([], now, 700, 1000, 5000) == 700, "Kalshi: a fresh key, 700 (the day's pace under the pass's 1,000)")
ok(U.new_allowance([now - 2 * H] * 500, now, 700, 1000, 5000) == 200, "Kalshi: 500 made in the last 2 hours, 200 more today")
ok(U.new_allowance([now - 25 * H] * 700, now, 700, 1000, 5000) == 700, "Kalshi: 700 made 25 hours ago, a new day's 700")
ok(U.new_allowance([now - 30 * H] * 4500, now, 700, 1000, 5000, 300) == 200, "Kalshi: 4,500 in the week, room 300: 200 left")
ok(U.new_allowance([now - 30 * H] * 4800, now, 700, 1000, 5000, 300) == 0, "Kalshi: past 5,000 less the room: none")
ok(U.new_allowance([], now, 2000, 1000, 5000) == 1000, "Kalshi: never past 1,000 a pass")
ok(U.new_allowance([now - 8 * 86400] * 5000, now, 700, 1000, 5000) == 700, "Kalshi: combos older than 7 days don't count")

import scan_kalshi as K  # noqa: E402
cf = os.path.join(os.path.dirname(K._combo_file()), "kalshi_created.json")
import time as _t  # noqa: E402
t_now = _t.time()
with open(cf, "w") as f:
    json.dump({f"T{i}": t_now - 3600 for i in range(650)}, f)


class A:
    new_max = None


ok(K.new_allowed(A()) == 50, f"scan_kalshi.new_allowed: 650 made this hour on the owner's key, 50 left ({K.new_allowed(A())})")
os.environ["KALSHI_NEW_A_DAY"] = "800"
ok(K.new_allowed(A()) == 150 and rules.budget("KALSHI_NEW_A_DAY") == 800, "KALSHI_NEW_A_DAY=800 in the environment: 150 left")
os.environ.pop("KALSHI_NEW_A_DAY")
a2 = A()
a2.new_max = 5
ok(K.new_allowed(a2) == 5, "--new-max on the command line wins")
ok(K.combo_key({"legs": [{"id": "X", "yes": True}, {"id": "Y", "yes": False}]}) == "X:yes|Y:no", "combo_key: the key ask() keeps a combo under")

# ---- Polymarket: what's left of the week over the days to Monday 00:00 UTC; a day starts at 6 AM ET (12-17)
mon = U.week_start(now)   # 2026-12-07 00:00 UTC (Sunday 7 PM ET); 6 AM ET is 11:00 UTC in December
D = 86400
ok(_t.strftime("%a %H:%M", _t.gmtime(mon)) == "Mon 00:00", "week_start: Monday 00:00 UTC")
ok(U.poly_day_start(mon + 3 * H) == mon, "Sunday 10 PM ET: the day began at the week's start, not Sunday 6 AM")
ok(U.poly_day_start(mon + 20 * H) == mon + 11 * H, "Monday 3 PM ET: the day began Monday 6 AM ET (11:00 UTC)")
ok(U.poly_day_start(mon + D + H) == mon + 11 * H, "Monday 8 PM ET (Tuesday 01:00 UTC): still Monday's day")
ok(U.poly_new_allowance([], mon + 3 * H, 3000, 200) == 400, "Polymarket Sunday night, none made: (3,000 - 200) / 7 = 400")
ok(U.poly_new_allowance([mon + H] * 150, mon + 3 * H, 3000, 200) == 250, "Sunday night, 150 made: 250 more")
ok(U.poly_new_allowance([mon + H] * 400, mon + 20 * H, 3000, 200) == 343, "Monday afternoon after 400 Sunday night: Monday's own share, 2,400 / 7")
ok(U.poly_new_allowance([mon + 12 * H] * 400, mon + D + H, 3000, 200) == 0, "400 made Monday, Monday 8 PM ET: none until Tuesday 6 AM ET")
ok(U.poly_new_allowance([mon + 12 * H] * 400, mon + D + 20 * H, 3000, 200) == 400, "Tuesday: (2,800 - 400) / 6 = 400")
ok(U.poly_new_allowance([mon + H] * 100, mon + 6 * D + 20 * H, 3000, 200) == 2700, "Sunday afternoon, 100 made all week: the 2,700 left, one day to go")
ok(U.poly_new_allowance([mon + H] * 2800, mon + 3 * D, 3000, 200) == 0, "the week's 2,800 used: none")
ok(U.poly_new_allowance([mon - H] * 2800, mon + H, 3000, 200) == 400, "last week's combos don't count on Monday")
ok(U.poly_new_allowance([mon + 2 * D + 12 * H] * 50, mon + 2 * D + 16 * H, 3000, 0) == 550, "no room (a Fetch): 3,000 / 5 days = 600, less 50 today")
# 12-17: 1,716 of 3,000 made by Thursday 11 AM ET, 450 of them Wednesday evening after 7 PM ET (past midnight UTC).
# Before, those 450 were "today" and the morning's Fetch could make none; now they are Wednesday's.
thu = mon + 3 * D
wk = [mon + 12 * H] * 1266 + [thu + 2 * H] * 450
ok(U.poly_new_allowance(wk, thu + 16 * H, 3000, 0) == 321, f"Thursday 11 AM ET, 1,716 made: (3,000 - 1,716) / 4 = 321 ({U.poly_new_allowance(wk, thu + 16 * H, 3000, 0)})")

import scan_polymarket as PM  # noqa: E402
pf = os.path.join(os.path.dirname(K._combo_file()), "polymarket_created.json")
with open(pf, "w") as f:
    json.dump({}, f)
os.environ["NV_POLY_ROOM"] = "200"
got = PM.new_allowed(A())
left_days = max(1, -(-(U.week_start(t_now) + 7 * D - U.poly_day_start(t_now)) // D))   # (a day starts at 6 AM ET: from midnight UTC to then it is still the day before)
ok(got == -(-2800 // left_days), f"scan_polymarket.new_allowed: 2,800 over the {left_days} days left ({got})")
os.environ.pop("NV_POLY_ROOM")

# ---- the time boxes, a fake clock
clock = [1000.0]
box = U.TimeBox(rules.budget("PX_NBA_PASS_MIN") * 60, clock=lambda: clock[0])
ok(not box.over(), "a time box is not over at its start")
clock[0] += 599
ok(not box.over() and abs(box.left() - 1) < 1e-9, "ProphetX NBA: 9:59 in, not over")
clock[0] += 1
ok(box.over(), "ProphetX NBA: over at 10 minutes")
asked = []
clock[0] = 0.0
box = U.TimeBox(rules.budget("NOVIG_NFL_PASS_MIN") * 60, clock=lambda: clock[0])
for c in range(3000):   # one slip a second, as Novig's quotes go
    if box.over():
        box.skipped += 1
        continue
    asked.append(c)
    clock[0] += 1
ok(len(asked) == 1500 and box.skipped == 1500, f"Novig NFL at one quote a second: 1,500 asked in its 25 minutes, the rest not ({len(asked)})")
ok(rules.budget("NOVIG_NHL_PASS_MIN") == 15, "Novig NHL: a 15-minute time box (about 900 of 2,183 slips at one quote a second)")
ok(not U.TimeBox(0, clock=lambda: 1e12).over(), "a time box of 0 (every other Novig board, the college boards) is never over")
ok(rules.budget("POLY_PASS_MIN") == 15 and rules.budget("PX_NFL_PASS_MIN") == 15 and rules.budget("PX_NHL_PASS_MIN") == 5
   and rules.budget("KALSHI_NEW_A_PASS") == 1000, "the budgets: Polymarket 15 minutes, ProphetX NFL 15, NHL 5; Kalshi 1,000 new a pass")
os.environ["PX_NHL_PASS_MIN"] = "x"
ok(rules.budget("PX_NHL_PASS_MIN") == 5, "a budget variable that is not a number is passed over")
os.environ.pop("PX_NHL_PASS_MIN")

# ---- a known loser rests (12-16: book_util.rested; rules.py KALSHI_REST_EV, KALSHI_REST_EVERY; scan_kalshi.queue)
slips = [{"key": f"k{i}"} for i in range(900)]
seen = {f"k{i}": [0, -0.09 if i < 600 else 0.02, "pairs"] for i in range(800)}   # 600 losers, 200 near even, 100 never asked
every, under = int(rules.budget("KALSHI_REST_EVERY")), -rules.budget("KALSHI_REST_EV") / 100
ok(every == 3 and abs(under + 0.05) < 1e-12, "the rest rule: -5% EV or worse, one pass in three")
passes = [U.rested(slips, seen, n, every, under) for n in (7, 8, 9)]
keys = [{c["key"] for c in got} for got, _ in passes]
ok(all({f"k{i}" for i in range(600, 900)} <= k for k in keys), "a slip never asked or last over -5% is asked every pass")
ok(all(sum(f"k{i}" in k for k in keys) == 1 for i in range(600)), "each loser is asked on one pass of any three in a row")
ok(all(150 < sum(1 for i in range(600) if f"k{i}" in k) < 250 and n == 900 - len(k) for k, (_, n) in zip(keys, passes)),
   f"about a third of the losers a pass ({[len(k) - 300 for k in keys]} of 600), the rest counted as resting")
ok([c["key"] for c in passes[0][0]] == [c["key"] for c in slips if c["key"] in keys[0]], "the ranking's order is kept")
ok(U.rested(slips, seen, None, every, under) == (slips, 0) and U.rested(slips, seen, 4, 0, under) == (slips, 0)
   and U.rested(slips, seen, 4, 1, under) == (slips, 0), "not an Auto-scan pass, or KALSHI_REST_EVERY 0 or 1: every slip asked")
seen["k0"] = [0, -0.05, "pairs"]
ok(sum("k0" in {c["key"] for c in U.rested(slips, seen, n, every, under)[0]} for n in (1, 2, 3)) == 1, "a slip at -5% itself rests")

if fails:
    sys.exit(f"{len(fails)} SLIP RANK CHECKS FAILED")
print("ALL SLIP RANK CHECKS PASS")
