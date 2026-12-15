#!/usr/bin/env python3
"""Usage swap (nba_builds "swap"; Max, 12-15): Murray's assists Under and points Over with Jokic's assists Over and
points Under, on Novig.

  python3 scripts/nba_swap_check.py      # prints PASS

No network and no key. Novig's builder (scan.nba_swap_candidates) on made-up main lines, the pair's r's off the real
teammate logs (nba_builds.swap_pairs), the four-leg copula, and the two pages' build menus.
"""
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import nba_builds  # noqa: E402
import price  # noqa: E402
import scan  # noqa: E402

bad = 0


def ok(cond, what):
    global bad
    print(("ok   " if cond else "FAIL ") + what)
    bad += 0 if cond else 1


def row(line, p, i, under=True):
    return {"line": line, "fo": p, "fu": 1 - p, "spread": 0.02, "ids": {"over": f"o{i}", **({"under": f"u{i}"} if under else {})}}


M, J = "3936299", "3112335"
P = {M: {"athlete_id": M, "name": "Jamal Murray", "team_abbr": "DEN"}, J: {"athlete_id": J, "name": "Nikola Jokic", "team_abbr": "DEN"},
     "9": {"athlete_id": "9", "name": "Other Guy", "team_abbr": "POR"}}
ctx = {M: (P[M], {"ast": row(5.5, 0.43, 1), "pts": row(24.5, 0.52, 2)}, 1000),
       J: (P[J], {"ast": row(9.5, 0.52, 3), "pts": row(24.5, 0.51, 4)}, 1000),
       "9": (P["9"], {"ast": row(4.5, 0.5, 5), "pts": row(20.5, 0.5, 6)}, 1000)}
games = {scan.novig.norm(n): "g1" for n in ("Jamal Murray", "Nikola Jokic", "Other Guy")}
markets = [{"description": f"{p['name']} 1.5 POINTS"} for p in P.values()]
scan.novig.event_of = lambda m, nm: games.get(scan.novig.norm(nm))

real = nba_builds.swap_pairs()
ok((M, J) in real and real[(M, J)][1] >= nba_builds.SWAP_GAMES, f"the real logs give Murray + Jokic their r's ({real.get((M, J))})")
ok((J, M) in real, "and the other way, Jokic as A (Max, 12-15: \"Also do the other way\")")
if (M, J) in real and (J, M) in real:
    f, b = real[(M, J)][0], real[(J, M)][0]
    # the same six pairs of legs, flipped: (0, 1) A's own two <-> (2, 3) B's own two, (0, 3) <-> (1, 2); the shrink's
    # prior is the league's average and not quite symmetric, so they agree within a hundredth or two
    ok(all(abs(f[x] - b[y]) < 0.03 for x, y in (((0, 1), (2, 3)), ((2, 3), (0, 1)), ((0, 3), (1, 2)), ((1, 2), (0, 3)), ((0, 2), (0, 2)), ((1, 3), (1, 3)))),
       "the mirror's r's are the same pairs of legs flipped")
rs = {(0, 1): 0.06, (0, 2): 0.03, (0, 3): 0.16, (1, 2): 0.14, (1, 3): 0.02, (2, 3): -0.01}
got = scan.nba_swap_candidates(markets, ctx, {(M, J): (rs, 82)})
ok(len(got) == 1, f"one slip for the pair ({len(got)})")
c = got[0] if got else {}
ok([(L["stat"], L["side"], L["line"]) for L in c.get("legs", [])] == [("ast", "under", 5.5), ("pts", "over", 24.5), ("ast", "over", 9.5), ("pts", "under", 24.5)],
   "Murray assists Under, Murray points Over, Jokic assists Over, Jokic points Under, each at his main line")
ps = [0.57, 0.52, 0.52, 0.49]
ok([round(L["p"], 4) for L in c.get("legs", [])] == ps, "each leg at its side's fair chance")
R = [[1.0 if i == k else rs[(min(i, k), max(i, k))] for k in range(4)] for i in range(4)]
ok(abs(c.get("j", 0) - price.quad_joint(ps, R)) < 1e-12, "priced by the four-leg copula at the pair's six r's")
ind = ps[0] * ps[1] * ps[2] * ps[3]
ok(c.get("j", 0) > ind, f"more likely than unrelated legs ({c.get('j', 0):.4f} against {ind:.4f})")
ok(c.get("kind") == "swap" and nba_builds.tag(dict(c)) == "swap" and c.get("player") == "Jamal Murray + Nikola Jokic", "kind and build swap")
ok(c.get("label") == "Murray U5.5 AST · Murray 25+ PTS · Jokic 10+ AST · Jokic U24.5 PTS", f"the label ({c.get('label')})")
ok(c.get("key") == "u1,o2,o3,u4", "the key is the four outcome ids")
games[scan.novig.norm("Nikola Jokic")] = "g2"
ok(scan.nba_swap_candidates(markets, ctx, {(M, J): (rs, 82)}) == [], "not in the same game: no slip")
games[scan.novig.norm("Nikola Jokic")] = "g1"
ctx2 = dict(ctx, **{M: (P[M], {"ast": row(5.5, 0.43, 1, under=False), "pts": row(24.5, 0.52, 2)}, 1000)})
ok(scan.nba_swap_candidates(markets, ctx2, {(M, J): (rs, 82)}) == [], "no assists Under on Novig: no slip")
ctx3 = dict(ctx, **{J: (P[J], {"pts": row(24.5, 0.51, 4)}, 1000)})
ok(scan.nba_swap_candidates(markets, ctx3, {(M, J): (rs, 82)}) == [], "no assists line for Jokic: no slip")
ok(scan.nba_swap_candidates(markets, ctx, {}) == [], "no pairs, no slips")
ok(scan.nba_swap_candidates(markets, ctx, {("9", J): (rs, 82)}) != [], "any listed pair in one game is built (the list is Murray + Jokic)")
both = scan.nba_swap_candidates(markets, ctx, {(M, J): (rs, 82), (J, M): (rs, 82)})
ok(len(both) == 2 and both[1]["label"] == "Jokic U9.5 AST · Jokic 25+ PTS · Murray 6+ AST · Murray U24.5 PTS" and both[1]["key"] == "u3,o4,o1,u2",
   f"both ways: the mirror is Murray's assists Over and points Under with Jokic's assists Under and points Over ({both[1]['label'] if len(both) > 1 else None})")
for f in ("nba_scan.html", "builds.html"):
    with open(os.path.join(ROOT, "public", f)) as h:
        ok("Usage swap" in h.read(), f"{f} names the build")
print(f"{bad} USAGE SWAP CHECK(S) FAILED" if bad else "ALL USAGE SWAP CHECKS PASS")
sys.exit(1 if bad else 0)
