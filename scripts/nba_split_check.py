#!/usr/bin/env python3
"""Teammates split (nba_builds "split"; Max, 12-15: "lets build teammate correlation - example - teammates rebounds
over/under, teammates assist over/under, etc. focus on this year", then "we need to build the correlation first, and
then check the bigs ones. have to limit it to not add 10,000 new combos"): two teammates' same stat, for the pairs
with the biggest r this season alone.

  python3 scripts/nba_split_check.py      # prints PASS

No network and no key. Novig's builder (scan.nba_split_candidates) and the shared one Kalshi and ProphetX run
(builds.split_rows) on made-up main lines and a made-up list of big pairs, the correlations file's maker on made-up
logs (scripts/nba_teammate_correlations.py), the real file's list (nba_builds.split_big), and the two pages' menus.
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


# ---- the correlation first (scripts/nba_teammate_correlations.py) ----
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import nba_teammate_correlations as tc  # noqa: E402

# A and B: rebounds opposite, 20 games this season (and 20 the same way last season, which must not count); C: 5 games
la = [[g, 2027, 30, 20, 12 - (g % 5), 5, 2, 8] for g in range(20)] + [[100 + g, 2026, 30, 20, 8 + (g % 5), 5, 2, 8] for g in range(20)]
lb = [[g, 2027, 30, 15, 6 + (g % 5), 3 + (g % 3), 1, 6] for g in range(20)] + [[100 + g, 2026, 30, 15, 6 + (g % 5), 3, 1, 6] for g in range(20)]
lc = [[g, 2027, 30, 15, 6 + (g % 5), 3, 1, 6] for g in range(5)]
made = tc.build({"seasons": [2026, 2027], "season_labels": {"2027": "2026-27"}, "logs": {"1": la, "2": lb, "3": lc},
                 "players": [{"id": i, "name": n, "team": "DEN"} for i, n in (("1", "A"), ("2", "B"), ("3", "C"))]})
rr = [q for q in made["pairs"] if q["x"] == q["y"] == "reb"]
ok(len(rr) == 1 and rr[0]["r"] == -1.0 and rr[0]["n"] == 20 and (rr[0]["a"], rr[0]["b"]) == ("1", "2"), "the file: this season's games alone (last season's r was +1), a same-stat pairing once a pair, 10+ games")
ok(rr[0]["rs"] == round((20 * -1.0 + tc.K * made["prior"]["reb+reb"]) / (20 + tc.K), 3) and made["prior"]["reb+reb"] == -1.0, "shrunk toward the league's r this season by K games")
ok(not any(q["x"] == "tpm" or q["y"] == "tpm" for q in made["pairs"]), "a man under the stat's average floor (1.2 threes) has no row on it")
ok(not any(q["x"] == q["y"] == "ast" for q in made["pairs"]), "a stat that never moved has no r")
ok(made["season"] == 2027 and made["season_label"] == "2026-27" and made["k"] == 150 and made["min_games"] == 10, "the season and the shrink are written in the file")
real = nba_builds.split_big()
per = {st: [q for q in real if q["stat"] == st] for st in nba_builds.SPLIT_STATS}
ok(all(0 < len(v) <= nba_builds.SPLIT_TOP for v in per.values()), f"the real file gives each stat its big pairs, 15 at the most ({ {k: len(v) for k, v in per.items()} })")
ok(all(abs(q["rs"]) <= 0.2 and (q["n"] or 0) >= 10 for q in real), "every one's shrunk r is a small number on 10+ games")
ok(len(real) * 2 <= 120, f"at most two slips a pair: {len(real) * 2} slips a book with every team playing")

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
BIG = [{"a": "1", "b": "2", "stat": "reb", "rs": -0.07, "r": -0.5, "n": 20},     # opposite ways
       {"a": "1", "b": "3", "stat": "ast", "rs": 0.06, "r": 0.4, "n": 18},       # the same way
       {"a": "1", "b": "2", "stat": "pts", "rs": 0.09, "r": 0.5, "n": 20},       # points the same way: Top teammates' slip
       {"a": "2", "b": "3", "stat": "tpm", "rs": -0.05, "r": -0.3, "n": 20},
       {"a": "1", "b": "4", "stat": "reb", "rs": -0.09, "r": -0.6, "n": 20},     # not in the same game below
       {"a": "1", "b": "9", "stat": "reb", "rs": -0.09, "r": -0.6, "n": 20}]     # not on the slate
got = scan.nba_split_candidates(markets, ctx, BIG[:4])
ok([c["label"] for c in got] == ["Big 12+ REB · Wing U6.5 REB", "Big U11.5 REB · Wing 7+ REB", "Big 9+ AST · Guard 7+ AST", "Big U8.5 AST · Guard U6.5 AST",
                                 "Wing 3+ 3PM · Guard U1.5 3PM", "Wing U2.5 3PM · Guard 2+ 3PM"],
   f"only the listed pairs: r below 0 opposite ways, above 0 the same way, no points the same way ({[c['label'] for c in got]})")
ok(not any(c["legs"][0]["stat"] == "pts" for c in got), "no slip for a pair that is not on the list (Big + Wing's points are, the same way: not asked)")
c = got[0]
ok(c["key"] == "o1,u4" and got[1]["key"] == "u1,o4", "the key is the two outcome ids, the Under's own id")
ok([L["p"] for L in c["legs"]] == [0.52, 1 - 0.45 - 0.01], "each leg at its own side's fair chance")
ok(abs(c["r"] - 0.04) < 1e-12 and abs(c["j"] - sgp.joint(0.04, 0.52, 0.54)) < 1e-12 and c["j"] > 0.52 * 0.54,
   "opposite ways at -0.07: the copula takes 0.07 less SPLIT_SE; a little more likely than unrelated legs")
s2 = got[2]
ok(abs(s2["r"] - 0.03) < 1e-12 and abs(s2["j"] - sgp.joint(0.03, 0.48, 0.55)) < 1e-12 and abs(got[3]["r"] - 0.03) < 1e-12, "the same way at +0.06: 0.06 less SPLIT_SE, both Over and both Under")
ok(all(c["kind"] == "split" and nba_builds.tag(dict(c)) == "split" and c["player"].count(" + ") == 1 and c["team"] == "DEN" for c in got), "kind and build split, both names, their team")
ok(c["split_r"] == -0.07 and c["split_games"] == 20 and c["split_own"] == -0.5, "the row keeps the pair's shrunk r, its games and its own r")
ok(not nba_builds.under_ok(dict(c), "kalshi") and not nba_builds.under_ok(dict(s2), "kalshi"), "not asked again as Unders")
ok(scan.nba_split_candidates(markets, ctx, BIG[4:]) == [], "a pair on two teams' cards or off the slate: no slip")
ok(scan.nba_split_candidates(markets, ctx, []) == [], "no list (no correlations file): no slips")
ctx3 = dict(ctx, **{"2": (B, dict(ctx["2"][1], reb=row(6.5, 0.45, 4, under=False)), 1000)})
ok([x["key"] for x in scan.nba_split_candidates(markets, ctx3, BIG[:1])] == ["u1,o4"], "no Under on one man's line: the one way that needs none")
ctx4 = dict(ctx, **{"2": (B, {k: v for k, v in ctx["2"][1].items() if k != "reb"}, 1000)})
ok(scan.nba_split_candidates(markets, ctx4, BIG[:1]) == [], "no tight rebounds line for one of them: no slip")
games[scan.novig.norm("Bo Wing")] = "g2"
ok(not any("Wing" in x["label"] for x in scan.nba_split_candidates(markets, ctx, BIG[:4])), "not in the same game: no slip with him")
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
ks = builds.split_rows(kps, kunder, BIG)
ok([c["label"] for c in ks] == ["Big 12+ reb · Wing under 6 reb", "Big under 12 reb · Wing 6+ reb", "Big 8+ ast · Guard 6+ ast", "Big under 8 ast · Guard under 6 ast"],
   f"Kalshi: the listed pairs, each man's main milestone alone ({[c['label'] for c in ks]})")
k = ks[0] if ks else {}
ok(k.get("key") == "K3,K5:n" and ks[1]["key"] == "K3:n,K5" and ks[2]["key"] == "K2,K8" and ks[3]["key"] == "K2:n,K8:n", f"Kalshi: a No leg keyed :n ({[c['key'] for c in ks]})")
ok(abs(k.get("j", 0) - sgp.joint(0.04, 0.5, 0.4)) < 1e-12 and abs(k.get("r") - 0.04) < 1e-12, "Kalshi: the same price as Novig's at the same chances")
ok(k.get("build") == "split" and k.get("kind") == "split" and k.get("book") == "kalshi" and "dd_ref" not in k and "dd_held" not in k and k.get("alt") == 0,
   "Kalshi: build split, the book's own fields kept, no double-double hold carried")
ok([c["key"] for c in builds.split_rows(kps, lambda L: None, BIG)] == ["K2,K8"], "Kalshi: no Under on the book: the both-Over slip alone")
ok(builds.split_rows(kps[:1], kunder, BIG) == [], "Kalshi: one man in the game, no slip")
ok(builds.split_rows([e[:5] for e in kps], kunder, BIG) == [] and builds.split_rows(kps, kunder, []) == [], "no legs by stat, or no list: no slip, no error")
import scan_prophetx  # noqa: E402
ok("split" not in scan_prophetx.PX_BUILDS and "split" not in nba_builds.CANT["novig"] and all("split" in nba_builds.CANT[b] for b in ("kalshi", "prophetx", "polymarket")),
   "Novig only (Max, 12-15: \"Just Novig\"): off Kalshi, ProphetX and Polymarket")
with open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "builds.py")) as h:
    ok('out += split_rows(ps, nba_under_leg)' in h.read(), "builds.candidates would run it for a book not in nba_builds.CANT (none now)")
with open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "scan_kalshi.py")) as h:
    ok('("mates", "feed", "split")' in h.read(), "Kalshi's ↻ reads each leg's own player on a split")
for f in ("nba_scan.html", "builds.html"):
    with open(os.path.join(ROOT, "public", f)) as h:
        ok("Teammates split" in h.read(), f"{f} names the build")
print(f"{bad} TEAMMATES SPLIT CHECK(S) FAILED" if bad else "ALL TEAMMATES SPLIT CHECKS PASS")
sys.exit(1 if bad else 0)
