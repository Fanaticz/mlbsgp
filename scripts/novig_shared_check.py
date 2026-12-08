#!/usr/bin/env python3
"""Novig's NBA builds scan on the shared builders (Max, 12-8: "Make everything consistent ... let's not have multiple
files where we treat things differently").

  python3 scripts/novig_shared_check.py      # prints PASS

No network and no key. Made-up Novig markets for two Denver teammates go through scan.shared_nba, which runs the
same builders as Kalshi, Polymarket and ProphetX (scan_kalshi.candidates) on Novig's own lines. Checked: the slips
are those builders' (their pairs, floors and three-leg rule), each leg is Novig's own outcome, and what Novig won't
quote (nba_builds.CANT, CANT_UNDER) is not built.
"""
import math
import os
import sys
import time

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
os.environ["NOVIG_LIVE"] = "0"          # no feed files: the catalog stand-in below
os.environ["NBA_DATA_DIR"] = __import__("tempfile").mkdtemp()   # nothing written beside the real boards
import argparse  # noqa: E402
import nba_builds  # noqa: E402
import novig  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import sgp  # noqa: E402

bad = 0


def ok(cond, what):
    global bad
    print(("ok   " if cond else "FAIL ") + what)
    bad += 0 if cond else 1


d, by = sgp.load()
team = {}
for p in d["players"]:
    team.setdefault(p["team_abbr"], []).append(p)
# the data's top two scorers on one team, each with every stat's mean (the r's are the data's own)
den = sorted((p for p in team.get("DEN", []) if all(p.get(s + "_mean") for s in ("pts", "reb", "ast"))), key=lambda p: -p["pts_mean"])
ok(len(den) >= 2, "data: two Denver players with points, rebounds and assists")
A_, B_ = den[0], den[1]
START = int((time.time() + 3 * 3600) * 1000)
NAMES = {"pts": "POINTS", "reb": "REBOUNDS", "ast": "ASSISTS", "tpm": "THREE_POINTERS_MADE"}
SD = {"pts": 6.5, "reb": 3.0, "ast": 2.6, "tpm": 1.3}
n = [0]


def phi(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def market(p, stat, line, mean):
    n[0] += 1
    po = 1 - phi((line - mean) / SD[stat])
    po = min(max(po, 0.03), 0.97)
    mid = f"m{n[0]}"
    return {"marketId": mid, "marketType": NAMES[stat], "strike": line, "description": f"{p['name']} {line:g} {NAMES[stat]}",
            "eventId": "EV1", "startsTs": START, "volume": 5000,
            "outcomes": [{"name": f"Over {line:g}", "outcomeId": f"{mid}o", "subjectId": p["athlete_id"], "bid": {"price": round(po - 0.01, 3), "qty": 800}},
                         {"name": f"Under {line:g}", "outcomeId": f"{mid}u", "subjectId": p["athlete_id"], "bid": {"price": round(1 - po - 0.01, 3), "qty": 800}}]}


MKTS = []
for p in (A_, B_):
    mean = {s: p.get(s + "_mean") or 1.0 for s in NAMES}
    for s in NAMES:
        base = math.floor(mean[s]) + 0.5
        for k in range(-4, 5):
            line = base + k
            if line > 0:
                MKTS.append(market(p, s, line, mean[s]))
FETCHES = []


def fake_fetch(league="NBA", stats=tuple(novig.TYPES)):
    FETCHES.append((league, tuple(stats)))
    want = {novig.ALL_TYPES[s] for s in stats if s in novig.ALL_TYPES}
    return [m for m in MKTS if m["marketType"] in want]


novig.fetch = fake_fetch
K.kalshi_props = lambda before=None, series=None: {}   # Kalshi's double-double read: nothing listed (no network)
nba_builds.feed_pairs = lambda: {(str(A_["athlete_id"]), str(B_["athlete_id"])): (0.12, 2.5),
                                 (str(B_["athlete_id"]), str(A_["athlete_id"])): (0.12, 2.5)}
a = argparse.Namespace(before=None, max_spread=novig.MAX_SPREAD, unders=True, mates=True)
cands, _, _ = scan.shared_nba(a)
ok(bool(cands), f"slips built ({len(cands)})")
ok(len(set(FETCHES)) == len(FETCHES), f"each read of Novig's markets made once a pass ({sorted(set(FETCHES))})")
ids = {o["outcomeId"]: (m, o) for m in MKTS for o in m["outcomes"]}
ok(all(L["id"] in ids for c in cands for L in c["legs"]), "every leg is one of Novig's own outcomes")
ok(all(c["key"] == ",".join(L["id"] for L in c["legs"]) for c in cands), "the key is the legs' Novig ids")
ok(all((L["side"] == "over") == ids[L["id"]][1]["name"].startswith("Over") for c in cands for L in c["legs"]),
   "an Over leg is Novig's Over, an Under leg its Under")
ok(all(float(ids[L["id"]][0]["strike"]) == L["line"] for c in cands for L in c["legs"]), "each leg on the line its outcome is")
ok(not any(c.get("book") for c in cands), "no row says it is Kalshi's")
tags = {nba_builds.tag(c) for c in cands}
ok("pts3" in tags and "pairs" in tags, f"Points + 3s and pairs built ({sorted(tags)})")
ok("mates" in tags, "top teammates built")
ok("feed" in tags, "passer + scorer built (Novig takes it: not in CANT)")
ok("combined" not in tags and not any(c.get("kind") == "nest" for c in cands), "no combined-stat slip (CANT: Novig won't combine)")
ok(not any(L["stat"] == "dd" for c in cands for L in c["legs"]), "no double-double slip (CANT: Novig won't quote one)")
one = [c for c in cands if c.get("under") and " + " not in c["player"]]
two = [c for c in cands if c.get("under") and " + " in c["player"]]
ok(not one, "no one-player Under + Under (CANT_UNDER: Novig refuses)")
ok(bool(two), "teammates' Under + Under built")
ok(all(L["p"] >= 0.30 - 1e-9 for c in cands for L in c["legs"]), "every leg 30% or better (the shared --leg-min)")
ok(all(sgp.american(c["j"]) <= 700 for c in cands), "no slip longer than +700 (the shared --max-fair)")
pairs = {tuple(sorted(L["stat"] for L in c["legs"])) for c in cands if nba_builds.tag(c) == "pairs"}
ok(("ast", "pts") in pairs or ("ast", "reb") in pairs, f"Points + Assists / Rebounds + Assists are pairs again ({sorted(pairs)})")
ok(all(c["r"] >= 0.15 - 1e-9 for c in cands if nba_builds.tag(c) == "pairs"), "every pair at r 0.15 or better")
tri = [c for c in cands if len(c["legs"]) == 3]
ok(all(any(L["stat"] == "pts" for L in c["legs"]) for c in tri), "three legs: points always one of them")
ok(all(c.get("tri_fix") == K.TRI_FIX for c in tri), "three legs carry TRI_FIX for the refresh")
ok(all(c["label"] == " · ".join(((n + " ") if n else "") + scan.leg_text(L) for n, L in zip([x.split(" ", 1)[-1] for x in c["player"].split(" + ")] if " + " in c["player"] else ["", "", ""], c["legs"])) for c in cands), "labels in Novig's words (13+ PTS · 2+ 3PM, Jokic U28.5 PTS)")
ok(len({c["key"] for c in cands}) == len(cands), "no slip twice")
ok(K.BOOK_OF_EV == "kalshi" and K.kalshi_props is not None, "the shared module is as it was after the pass")

print("ALL NOVIG SHARED CHECKS PASS" if not bad else f"{bad} FAILED")
sys.exit(1 if bad else 0)
