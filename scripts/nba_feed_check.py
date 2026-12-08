#!/usr/bin/env python3
"""Passer + scorer (nba_builds "feed"; Max, 12-7): a passer's assists Over with a teammate's points Over.

  python3 scripts/nba_feed_check.py      # prints PASS

No network and no key. The one builder every book runs, Novig's included since 12-8
(scan_kalshi.feed_rows) on made-up legs, the pair list read off the real teammate logs, and the two pages' build menus.
"""
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import nba_builds  # noqa: E402
import scan_kalshi  # noqa: E402

bad = 0


def ok(cond, what):
    global bad
    print(("ok   " if cond else "FAIL ") + what)
    bad += 0 if cond else 1


# ---- Novig ----
# Novig's NBA scan builds passer + scorer with Kalshi's builder below since 12-8 (scan.shared_nba; its own builder,
# scan.nba_feed_candidates, is gone). scripts/novig_shared_check.py runs that pass on made-up Novig markets.
ok("feed" not in nba_builds.CANT["novig"], "Novig: passer + scorer is built there (not in CANT)")


# ---- Kalshi ----
P = {k: {"athlete_id": k, "name": n, "team_abbr": "DEN"} for k, n in (("1", "Jamal Murray"), ("2", "Nikola Jokic"), ("3", "Christian Braun"), ("4", "Other Guy"))}
pairs = {("1", "2"): (0.12, 2.5), ("2", "3"): (0.08, 1.6), ("3", "1"): (0.12, 2.1), ("1", "4"): (0.12, 2.2), ("2", "9"): (0.12, 3.0)}
def mk(tier, r, la, lb, who=None, pid=None, label=None, kind=None):
    return {"tier": tier, "r": r, "legs": [la, lb], "player": who, "id": pid, "label": label, "kind": kind}


def kl(text, line):
    return {"text": text, "line": line}


a5, a7 = kl("5+ assists", 4.5), kl("7+ assists", 6.5)
p25, p30 = kl("25+ points", 24.5), kl("30+ points", 29.5)
ps = [(P["1"], 22.5, [kl("20+ points", 19.5)], mk, [a5, a7]),
      (P["2"], 28.5, [p25, p30], mk, [kl("10+ assists", 9.5)]),
      (P["3"], 11.5, [kl("10+ points", 9.5)], mk, None)]
rows = scan_kalshi.feed_rows(ps, pairs)
ok(len(rows) == 4 + 1, f"Kalshi: Murray -> Jokic on 2 x 2 milestones, Jokic -> Braun on 1 x 1 ({len(rows)})")
mj = [r for r in rows if r["id"] == "1+2"]
ok(sorted(r["alt"] for r in mj) == [0, 1, 1, 1] and next(r for r in mj if r["alt"] == 0)["legs"] == [a5, p25],
   "Kalshi: the two main milestones are alt 0, the rest alt 1")
ok(all(r["kind"] == "feed" and r["build"] == "feed" and r["r"] == 0.12 and r["feeds"] == 2.5 for r in mj),
   "Kalshi: kind and build feed, the pairing's r, the assists a game")
ok(all(r["label"].startswith("Murray ") and " · Jokic " in r["label"] for r in mj), "Kalshi: the label names both")
ok(not [r for r in rows if r["id"] == "3+1"], "Kalshi: Braun has no assists legs, so no Braun -> Murray")
ok(scan_kalshi.feed_rows(ps, {}) == [], "Kalshi: no pairs, no slips")
ok(scan_kalshi.feed_rows([ps[0]], {("1", "1"): (0.12, 3.0)}) == [], "Kalshi: never a player with himself")

# ---- The real pair list ----
real = nba_builds.feed_pairs()
ok(len(real) >= 10, f"teammate logs: {len(real)} pairs at 1.5+ assists a game")
ok(all(r in (0.12, 0.08) for r, _ in real.values()) and all(x >= 1.5 for _, x in real.values()), "teammate logs: every pair on a tier")

# ---- The pages ----
for page in ("best.html", "nba_scan.html"):
    with open(os.path.join(ROOT, "public", page)) as f:
        ok('["feed", "Passer + scorer"]' in f.read(), f"{page}: Passer + scorer in the build menu")

print(f"{bad} NBA FEED CHECK(S) FAILED" if bad else "ALL NBA FEED CHECKS PASS")
sys.exit(1 if bad else 0)
