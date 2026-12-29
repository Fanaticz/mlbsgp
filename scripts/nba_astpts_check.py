#!/usr/bin/env python3
"""Assists vs points (nba_builds "astpts"; Max, 12-8: "add that back", then "do all players for within .1"): one
player's assists Under with his points Over, and his assists Over with his points Under, on Kalshi and ProphetX;
none on Polymarket or Novig. Every player whose PTS-AST r, as the correlations page shows it at his main legs, is
0.10 or lower (nba_builds.ASTPTS_MAX_R). Each slip is priced at his r plus one standard error (rules.py astpts_se,
12-9): the build takes the r's that ran low.

Runs the builders snapshot's own passes (scripts/builders_snapshot_check.py: its made-up slate and stand-in books).
On that slate the shrunk margin r's are Tatum 0.068, Daniels 0.089, White 0.097, McCollum 0.119, Johnson 0.123,
Pritchard 0.149 (Queta 0.146 is under the points floor). No network, no key.

  python3 scripts/nba_astpts_check.py      # prints ALL NBA ASSISTS VS POINTS CHECKS PASS
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SKILL = os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv")
RUNS = (("kalshi", "nba"), ("kalshi", "nbaall"), ("prophetx", "nba"), ("polymarket", "nba"), ("polymarket", "nbaall"), ("novig", "nba"))


def run(book, board):
    sys.path.insert(0, HERE)
    import builders_snapshot_check as BS
    return BS.run(book, board)["rows"]


def main():
    sys.path.insert(0, HERE)
    sys.path.insert(0, SKILL)
    sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
    import sgp
    import price
    import nba_builds
    bad = 0

    def ok(cond, what):
        nonlocal bad
        print(("ok   " if cond else "FAIL ") + what)
        bad += 0 if cond else 1
    over = lambda L: L.get("side", "over") == "over" and L.get("yes", True)   # noqa: E731
    ok(nba_builds.ASTPTS_MAX_R == 0.10, "the floor: 0.10 on the page's number (Max, 12-8: \"do all players for within .1\")")
    for book, board in RUNS:
        rows = run(book, board)
        ap = [c for c in rows if c.get("build") == "astpts"]
        where = f"{book}:{board}"
        if book in ("polymarket", "novig", "kalshi"):   # off on Kalshi since 12-10 (nba_builds.CANT)
            ok(not ap, f"{where}: no Assists vs points slip ({len(rows)} slips)")
            continue
        who = sorted({c["player"] for c in ap})
        want_who = {"Jayson Tatum", "Dyson Daniels", "Jalen Johnson", "CJ McCollum", "Payton Pritchard"} | ({"Derrick White"} if book == "kalshi" else set())
        ok(set(who) == want_who, f"{where}: {len(ap)} Assists vs points slips: {', '.join(who)}"
           + ("" if book == "kalshi" else " (White has no points line on ProphetX's slate)"))
        ok("Neemias Queta" not in who, f"{where}: none for a player under the points floor")
        # (out until 12-29: his 0.149 showed 0.11 to 0.12 at his lines. They have him playing more than his last 15 games, price.tonight)
        ok(all(c["astpts_r"] < 0.149 for c in ap if c["player"] == "Payton Pritchard"), f"{where}: Pritchard in, his r under 0.149 at tonight's minutes")
        for c in ap:
            la, lb = c["legs"]
            lp, la_ = (la, lb) if la["stat"] == "pts" else (lb, la)
            # the gate reads the page's number at his main legs; a margin r of 0.16 shows 0.10 at even money and more off it
            ok(c["astpts_r"] < 0.16, f"{where}: {c['label']}: his margin r {c['astpts_r']:+.3f} under 0.16 (0.10 on the page at even money)")
            # Priced at his r plus one standard error (rules.py astpts_se; 12-9): worked here by hand, not by the
            # builder's own price.line_r. m: the points-assists r the price is at, for both legs Over, moved for where
            # the points line sits. P(points Over, assists Under) = P(points Over) - P(both Over at +m), and the other
            # way round: a subtraction off the same-direction joint, so a sign the wrong way cannot pass.
            ok(0.03 < c["astpts_se"] < 0.08, f"{where}: {c['label']}: one standard error of his r {c['astpts_se']:.3f} (about 0.05)")
            m = c["astpts_r"] + c["astpts_se"] + price.line_shift(la, lb)
            p_pts, p_ast = (L["p"] if over(L) else 1 - L["p"] for L in (lp, la_))
            both = sgp.joint(m, p_pts, p_ast)
            hand = p_pts - both if over(lp) else p_ast - both
            ok(abs(c["r"] + m) < 1e-3 and c["r"] < 0, f"{where}: {c['label']}: r {c['r']:+.3f}, his r plus one standard error, turned and moved for the points line")
            ok(abs(c["j"] - hand) < 1e-3, f"{where}: {c['label']}: chance {c['j']:.4f} is {hand:.4f} by hand off both Overs' joint")
            m0 = m - c["astpts_se"]
            at_r = (p_pts if over(lp) else p_ast) - sgp.joint(m0, p_pts, p_ast)
            ok(c["j"] < at_r - 1e-4 and c["j"] < la["p"] * lb["p"],
               f"{where}: {c['label']}: {c['j']:.4f} is under the {at_r:.4f} his r alone gives (the error makes it less generous) and under unrelated legs' {la['p'] * lb['p']:.4f}")
            ways = (over(lp), over(la_))
            ok(ways in ((True, False), (False, True)), f"{where}: {c['label']}: one leg each way")
            under = next(L for L in c["legs"] if not over(L))
            if book == "kalshi":
                ok(under.get("yes") is False and c["key"].count(":n") == 1 and c["key"].split(",")[c["legs"].index(under)].endswith(":n"),
                   f"{where}: the Under is a No on the same milestone, its key marked :n")
            else:
                ok(under.get("side") == "under" and ":n" not in c["key"], f"{where}: the Under is ProphetX's own Under line")
            ok(all(0.30 - 1e-9 <= L["p"] for L in c["legs"]), f"{where}: every leg 30% or better")
        for name in who:
            ways = {tuple(over(L) for L in sorted(c["legs"], key=lambda L: L["stat"] != "pts")) for c in ap if c["player"] == name}
            ok(ways == {(True, False), (False, True)}, f"{where}: {name}: both directions")
    # the gate's number is the page's (public/nba.html lineR): the devig r of the copula's joint off the margin r
    ok(abs(nba_builds.astpts_shown(0.149) - 0.0952) < 1e-3 and nba_builds.astpts_r(0.149) == 0.149, "Pritchard's 0.149 shows 0.095 at even money: in")
    ok(nba_builds.astpts_r(0.17) is None, "a usual player's 0.17 shows 0.109: out")
    # The standard error by hand: at even money a player at r 0.05 with error 0.05 is priced at -0.10, 0.2341, where
    # -0.05 gives 0.2420 (a quarter less asin(r) / 2 pi each); a usual player's 0.17 gives 0.2228.
    import math
    import rules
    q = lambda r: 0.25 - math.asin(r) / (2 * math.pi)   # noqa: E731
    ok(rules.get(None, "nba", "astpts_se") == 1.0, "rules.py astpts_se: one standard error")
    ok(abs(sgp.joint(-0.05, 0.5, 0.5) - q(0.05)) < 1e-6 and abs(q(0.05) - 0.2420) < 1e-4 and abs(q(0.10) - 0.2341) < 1e-4 and abs(q(0.17) - 0.2228) < 1e-4,
       "at even money: r 0.05 is 0.2420, with one error of 0.05 0.2341, a usual player's 0.17 0.2228")
    p = {"effective_n": 100.0, "pts_ast": {"weighted": {"r": 0.0}, "shrunk": {"r": 0.05, "prior": 0.1, "w": 0.25}}}
    ok(abs(price.shrunk_se({}, {}, p, "pts", "ast") - 0.5 * 0.99 / 10) < 1e-9, "price.shrunk_se: sqrt(w) (1 - prior^2) / sqrt(n): 0.0495 at w 0.25, prior 0.10, 100 games")
    ok(abs(price.shrunk_se({}, {}, p, "ast", "pts") - 0.0495) < 1e-9, "the same whichever stat is named first")
    p["pts_ast"].pop("shrunk")
    ok(abs(price.shrunk_se({}, {}, p, "pts", "ast") - 1 / math.sqrt(99)) < 1e-9, "no shrinkage in the file: his own r's error (1 - r^2) / sqrt(n - 1)")
    print(f"{bad} NBA ASSISTS VS POINTS CHECK(S) FAILED" if bad else "ALL NBA ASSISTS VS POINTS CHECKS PASS")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
