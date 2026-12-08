#!/usr/bin/env python3
"""Assists vs points (nba_builds "astpts"; Max, 12-8: "add that back", then "do all players for within .1"): one
player's assists Under with his points Over, and his assists Over with his points Under, on Kalshi and ProphetX;
none on Polymarket or Novig. Every player whose PTS-AST r, as the correlations page shows it at his main legs, is
0.10 or lower (nba_builds.ASTPTS_MAX_R).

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
        if book in ("polymarket", "novig"):
            ok(not ap, f"{where}: no Assists vs points slip ({len(rows)} slips)")
            continue
        who = sorted({c["player"] for c in ap})
        want_who = {"Jayson Tatum", "Dyson Daniels", "Jalen Johnson", "CJ McCollum"} | ({"Derrick White"} if book == "kalshi" else set())
        ok(set(who) == want_who, f"{where}: {len(ap)} Assists vs points slips: {', '.join(who)}"
           + ("" if book == "kalshi" else " (White has no points line on ProphetX's slate)"))
        ok("Neemias Queta" not in who, f"{where}: none for a player under the points floor")
        ok("Payton Pritchard" not in who, f"{where}: Pritchard out: 0.149 shows 0.095 at even money but 0.11 to 0.12 at his lines")
        for c in ap:
            la, lb = c["legs"]
            lp, la_ = (la, lb) if la["stat"] == "pts" else (lb, la)
            # the gate reads the page's number at his main legs; a margin r of 0.16 shows 0.10 at even money and more off it
            ok(c["astpts_r"] < 0.16, f"{where}: {c['label']}: his margin r {c['astpts_r']:+.3f} under 0.16 (0.10 on the page at even money)")
            want = price.line_r(-c["astpts_r"], la, lb)
            ok(abs(c["r"] - want) < 1e-3, f"{where}: {c['label']}: r {c['r']:+.3f}, his r turned and moved for the points line")
            ok(abs(c["j"] - sgp.joint(c["r"], la["p"], lb["p"])) < 1e-3, f"{where}: {c['label']}: chance {c['j']:.3f} at that r")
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
    print(f"{bad} NBA ASSISTS VS POINTS CHECK(S) FAILED" if bad else "ALL NBA ASSISTS VS POINTS CHECKS PASS")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
