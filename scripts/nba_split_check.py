#!/usr/bin/env python3
"""Teammates split (nba_builds "split"; Max, 12-15: "lets build teammate correlation - example - teammates rebounds
over/under, teammates assist over/under, etc. focus on this year"): one teammate's Over with the other's Under on the
same stat, both ways.

  python3 scripts/nba_split_check.py      # prints PASS

No network and no key. Novig's builder (scan.nba_split_candidates) and the shared one Kalshi and ProphetX run
(builds.split_rows) on made-up main lines, the pair's r off made-up and the real teammate logs
(nba_builds.split_pair), and the two pages' build menus.
"""
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import nba_builds  # noqa: E402
import scan  # noqa: E402
import sgp  # noqa: E402

bad = 0


def ok(cond, what):
    global bad
    print(("ok   " if cond else "FAIL ") + what)
    bad += 0 if cond else 1


def row(line, p, i, under=True):
    return {"line": line, "fo": p, "fu": 1 - p - 0.01, "spread": 0.02, "ids": {"over": f"o{i}", **({"under": f"u{i}"} if under else {})}}


# ---- the r: this season's games together, shrunk ----
logs, season = nba_builds.split_logs()
ok(bool(logs) and season, f"the real teammate logs are read, this season {season}")
n = own = 0
for a_id, a_rows in list(logs.items())[:60]:
    for b_id, b_rows in list(logs.items())[:60]:
        if a_id < b_id:
            r, g, o = nba_builds.split_r(a_rows, b_rows, "reb", season)
            n += 1
            own += o is not None
            if abs(r - nba_builds.SPLIT_PRIOR["reb"]) > 0.15:
                ok(False, f"a pair's shrunk r is far off the league's ({a_id}, {b_id}: {r} on {g} games)")
ok(own > 0, f"some of the real pairs have an r of their own this season ({own} of {n})")
ok(all(abs(v) <= 0.06 for v in nba_builds.SPLIT_PRIOR.values()) and set(nba_builds.SPLIT_PRIOR) == set(nba_builds.SPLIT_STATS) == set(nba_builds.SPLIT_MIN),
   "a prior and a line floor for each stat; every prior near zero (what the box scores say)")

# ---- Novig ----
A, B, C, D = ({"athlete_id": str(i), "name": nm, "team_abbr": t} for i, (nm, t) in
              enumerate((("Al Big", "DEN"), ("Bo Wing", "DEN"), ("Cy Guard", "DEN"), ("Di Other", "POR")), 1))
ctx = {"1": (A, {"reb": row(11.5, 0.52, 1), "ast": row(8.5, 0.48, 2), "pts": row(26.5, 0.5, 3)}, 1000),
       "2": (B, {"reb": row(6.5, 0.45, 4), "ast": row(2.5, 0.5, 5), "pts": row(17.5, 0.5, 6), "tpm": row(2.5, 0.4, 7)}, 1000),
       "3": (C, {"reb": row(3.5, 0.5, 8), "ast": row(6.5, 0.55, 9), "pts": row(12.5, 0.5, 10), "tpm": row(1.5, 0.6, 11)}, 1000),
       "4": (D, {"reb": row(9.5, 0.5, 12), "ast": row(7.5, 0.5, 13)}, 1000)}
games = {scan.novig.norm(p["name"]): "g1" for p in (A, B, C, D)}
markets = [{"description": f"{p['name']} 1.5 POINTS"} for p in (A, B, C, D)]
scan.novig.event_of = lambda m, nm: games.get(scan.novig.norm(nm))
RHO = {"reb": (0.05, 20, 0.3), "ast": (-0.04, 20, -0.2), "tpm": (-0.04, 3, None), "pts": (-0.03, 0, None)}
real_pair = nba_builds.split_pair
nba_builds.split_pair = lambda a, b, st, path=None: RHO[st]
got = scan.nba_split_candidates(markets, ctx)
by = {}
for c in got:
    by.setdefault(c["legs"][0]["stat"], []).append(c)
ok(sorted(by) == ["ast", "pts", "reb", "tpm"] and all(len(v) == 2 for v in by.values()), f"two slips a stat, four stats ({ {k: len(v) for k, v in by.items()} })")
reb = by.get("reb", [{}, {}])
ok([c.get("label") for c in reb] == ["Big 12+ REB · Wing U6.5 REB", "Big U11.5 REB · Wing 7+ REB"], f"rebounds: the team's two highest lines, each way ({[c.get('label') for c in reb]})")
ok([c.get("key") for c in reb] == ["o1,u4", "u1,o4"], "the key is the two outcome ids, the Under's own id")
c = reb[0]
ok([L["p"] for L in c["legs"]] == [0.52, 1 - 0.45 - 0.01], "each leg at its own side's fair chance")
ok(c["r"] == -(0.05 + nba_builds.SPLIT_SE) and abs(c["j"] - sgp.joint(c["r"], 0.52, 0.54)) < 1e-12, "the copula takes -(the pair's r + SPLIT_SE): one leg each way")
ok(c["j"] < 0.52 * 0.54, "a pair whose rebounds rise together: less likely than unrelated legs")
a0 = by.get("ast", [{}])[0]
ok(a0.get("label") == "Big 9+ AST · Guard U6.5 AST", f"assists: Big and Guard, not Wing (2.5) ({a0.get('label')})")
ok(a0.get("j", 0) > a0["legs"][0]["p"] * a0["legs"][1]["p"], "a pair at -0.04, less the 0.03: a touch more likely than unrelated legs")
ok(by["tpm"][0]["label"] == "Wing 3+ 3PM · Guard U1.5 3PM" and by["pts"][0]["label"] == "Big 27+ PTS · Wing U17.5 PTS", "threes and points the same way")
ok(all(c["kind"] == "split" and nba_builds.tag(dict(c)) == "split" and c["player"].count(" + ") == 1 and c["team"] == "DEN" for c in got), "kind and build split, both names, their team")
ok(c["split_r"] == 0.05 and c["split_games"] == 20 and c["split_own"] == 0.3, "the row keeps the pair's r, its games and its own r")
ok(not any("Other" in c["label"] for c in got), "a team with one man on the stat: no slip")
ok(not nba_builds.under_ok(dict(c), "kalshi"), "not asked again as Unders")
ctx2 = dict(ctx, **{"2": (B, dict(ctx["2"][1], reb=row(4.0, 0.45, 4)), 1000)})
ok(not any(x["legs"][0]["stat"] == "reb" for x in scan.nba_split_candidates(markets, ctx2)), "the second man's rebounds line under SPLIT_MIN (4.5): no rebounds slip; the third is not taken in his place")
ctx3 = dict(ctx, **{"2": (B, dict(ctx["2"][1], reb=row(6.5, 0.45, 4, under=False)), 1000)})
g3 = [x for x in scan.nba_split_candidates(markets, ctx3) if x["legs"][0]["stat"] == "reb"]
ok([x["key"] for x in g3] == ["u1,o4"], "no Under on one man's line: the one way that needs none")
games[scan.novig.norm("Bo Wing")] = "g2"
ok(not any("Wing" in x["label"] for x in scan.nba_split_candidates(markets, ctx)), "not in the same game: no slip with him")
games[scan.novig.norm("Bo Wing")] = "g1"

# ---- Kalshi and ProphetX (builds.split_rows, the shared builder) ----
import builds  # noqa: E402


def kl(stat, line, p, i):
    return {"stat": stat, "line": line, "p": p, "id": f"K{i}", "text": f"{int(line + 0.5)}+ {stat}", "width": 0.02, "side": "over"}


def kunder(L):
    return dict(L, side="under", yes=False, p=1 - L["p"], text=f"under {int(L['line'] + 0.5)} {L['stat']}")


def mk(tier, r, la, lb, who=None, pid=None, label=None, kind=None, forced=False):
    return {"key": f"{la['id']},{lb['id']}", "tier": tier, "player": who, "id": pid, "team": "DEN", "starts": 1000,
            "legs": [dict(la), dict(lb)], "label": label, "r": r, "j": 0.1, "forced": forced, "book": "kalshi", "event": "26DEC15DENPOR",
            "rough": False, "kind": kind, "dd_ref": {"x": 1}, "dd_held": "held"}


kps = [(A, 26.5, [kl("pts", 24.5, 0.6, 1)], mk, [kl("ast", 7.5, 0.6, 2)], {"pts": [kl("pts", 24.5, 0.6, 1)], "ast": [kl("ast", 7.5, 0.6, 2)], "reb": [kl("reb", 11.5, 0.5, 3), kl("reb", 9.5, 0.7, 4)]}),
       (B, 17.5, None, mk, None, {"reb": [kl("reb", 5.5, 0.6, 5)], "dd": [kl("dd", 0.5, 0.3, 6)]}),
       (C, 12.5, None, mk, None, {"reb": [kl("reb", 3.5, 0.5, 7)], "ast": [kl("ast", 5.5, 0.6, 8)]})]
ks = builds.split_rows(kps, kunder)
ok([c["label"] for c in ks] == ["Big 12+ reb · Wing under 6 reb", "Big under 12 reb · Wing 6+ reb", "Big 8+ ast · Guard under 6 ast", "Big under 8 ast · Guard 6+ ast"],
   f"Kalshi: rebounds and assists, each way, each man's main milestone alone ({[c['label'] for c in ks]})")
k = ks[0] if ks else {}
ok(k.get("key") == "K3,K5:n" and ks[1]["key"] == "K3:n,K5", f"Kalshi: a No leg keyed :n ({k.get('key')})")
ok(abs(k.get("j", 0) - sgp.joint(-(0.05 + nba_builds.SPLIT_SE), 0.5, 0.4)) < 1e-12 and k.get("r") == -(0.05 + nba_builds.SPLIT_SE), "Kalshi: the same price as Novig's at the same chances")
ok(k.get("build") == "split" and k.get("kind") == "split" and k.get("book") == "kalshi" and "dd_ref" not in k and "dd_held" not in k and k.get("alt") == 0,
   "Kalshi: build split, the book's own fields kept, no double-double hold carried")
ok(builds.split_rows(kps, lambda L: None) == [], "Kalshi: no Under on the book, no slip")
ok(builds.split_rows(kps[:1], kunder) == [], "Kalshi: one man in the game, no slip")
ok(builds.split_rows([e[:5] for e in kps], kunder) == [], "a team's entries with no legs by stat: no slip, no error")
nba_builds.split_pair = real_pair
import scan_prophetx  # noqa: E402
ok("split" in scan_prophetx.PX_BUILDS, "ProphetX keeps Teammates split slips off the shared builder (PX_BUILDS)")
ok("split" in nba_builds.CANT["polymarket"], "not on Polymarket (no Unders there yet)")
with open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "builds.py")) as h:
    ok('out += split_rows(ps, nba_under_leg)' in h.read(), "builds.candidates runs it for each team in each game")
with open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "scan_kalshi.py")) as h:
    ok('("mates", "feed", "split")' in h.read(), "Kalshi's ↻ reads each leg's own player on a split")
for f in ("nba_scan.html", "builds.html"):
    with open(os.path.join(ROOT, "public", f)) as h:
        ok("Teammates split" in h.read(), f"{f} names the build")
print(f"{bad} TEAMMATES SPLIT CHECK(S) FAILED" if bad else "ALL TEAMMATES SPLIT CHECKS PASS")
sys.exit(1 if bad else 0)
