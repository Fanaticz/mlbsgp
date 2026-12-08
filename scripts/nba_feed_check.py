#!/usr/bin/env python3
"""Passer + scorer (nba_builds "feed"; Max, 12-7): a passer's assists Over with a teammate's points Over.

  python3 scripts/nba_feed_check.py      # prints PASS

No network and no key. Novig's builder (scan.nba_feed_candidates) on made-up main lines, Kalshi's
(scan_kalshi.feed_rows) on made-up legs, the pair list read off the real teammate logs, and the two pages' build menus.
"""
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import nba_builds  # noqa: E402
import scan  # noqa: E402
import scan_kalshi  # noqa: E402
import sgp  # noqa: E402

bad = 0


def ok(cond, what):
    global bad
    print(("ok   " if cond else "FAIL ") + what)
    bad += 0 if cond else 1


# ---- Novig ----
def row(line, p, i):
    return {"line": line, "fo": p, "fu": 1 - p, "spread": 0.02, "ids": {"over": f"o{i}", "under": f"u{i}"}}


P = {k: {"athlete_id": k, "name": n, "team_abbr": "DEN"} for k, n in (("1", "Jamal Murray"), ("2", "Nikola Jokic"), ("3", "Christian Braun"), ("4", "Other Guy"))}
ctx = {"1": (P["1"], {"ast": row(5.5, 0.52, 1), "pts": row(22.5, 0.5, 2)}, 1000),
       "2": (P["2"], {"ast": row(9.5, 0.5, 3), "pts": row(28.5, 0.5, 4)}, 1000),
       "3": (P["3"], {"pts": row(11.5, 0.48, 5)}, 1000),
       "4": (P["4"], {"pts": row(10.5, 0.5, 6)}, 1000)}
games = {scan.novig.norm(n): g for n, g in (("Jamal Murray", "g1"), ("Nikola Jokic", "g1"), ("Christian Braun", "g1"), ("Other Guy", "g2"))}
markets = [{"description": f"{p['name']} 1.5 POINTS"} for p in P.values()]
scan.novig.event_of = lambda m, nm: games.get(scan.novig.norm(nm))
pairs = {("1", "2"): (0.12, 2.5), ("2", "3"): (0.08, 1.6), ("3", "1"): (0.12, 2.1), ("1", "4"): (0.12, 2.2), ("2", "9"): (0.12, 3.0)}
got = {c["id"]: c for c in scan.nba_feed_candidates(markets, ctx, pairs)}
ok(set(got) == {"1+2", "2+3"}, "Novig: Murray -> Jokic and Jokic -> Braun; not Braun (no assists line), not another game, not a player not on the slate")
c = got.get("1+2") or {}
ok([(L["stat"], L["side"], L["line"]) for L in c.get("legs", [])] == [("ast", "over", 5.5), ("pts", "over", 28.5)],
   "Novig: the passer's assists Over first, the scorer's points Over second, each at his main line")
ok(c.get("r") == 0.12 and abs(c.get("j", 0) - sgp.joint(0.12, 0.52, 0.5)) < 1e-12, "Novig: priced at the pairing's r")
ok(c.get("kind") == "feed" and nba_builds.tag(dict(c)) == "feed" and c.get("player") == "Jamal Murray + Nikola Jokic",
   "Novig: kind and build feed, the player 'passer + scorer'")
ok(str(c.get("label", "")).startswith("Murray ") and " · Jokic " in str(c.get("label", "")), f"Novig: the label names both ({c.get('label')})")
ok(got.get("2+3", {}).get("r") == 0.08, "Novig: 1.5 to 2 a game at 0.08")
ok(scan.nba_feed_candidates(markets, ctx, {}) == [], "Novig: no pairs, no slips")


# ---- Kalshi ----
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
# (No page has a build menu since 12-8: Max, "I have never used those". The book tabs still name the builds.)
for page in ("nba_scan.html",):
    with open(os.path.join(ROOT, "public", page)) as f:
        ok('["feed", "Passer + scorer"]' in f.read(), f"{page}: Passer + scorer among the NBA builds")

print(f"{bad} NBA FEED CHECK(S) FAILED" if bad else "ALL NBA FEED CHECKS PASS")
sys.exit(1 if bad else 0)
