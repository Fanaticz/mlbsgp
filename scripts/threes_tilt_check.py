#!/usr/bin/env python3
"""Two pricing rules of 12-28, on made-up numbers (Max: "Make both"). No network, no key.

  python3 scripts/threes_tilt_check.py      # last line: ALL THREES TILT CHECKS PASS

(a) price.line_shift on points with threes: up where the threes Over is a long shot, down where it is likely, the same
    for the two Unders of the same lines, turned for an Over with an Under, held outside 15 to 85%, none on other pairs.
(b) ProphetX's pairs held to the double-double's market (scan_prophetx.dd_hold): the same chance Novig's hold gives, the
    book the builders run on left as it was; on a requote (hold_again) held again, or, the market not read, by the
    share the pass took off.
"""
import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
for d in ("nba-sgp-fv", "nba-ast-pts-sgp"):
    sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", d))
import socket  # noqa: E402


def _no_net(*a, **k):
    raise OSError("no network in this check")


socket.socket.connect = _no_net
import price  # noqa: E402
import scan_prophetx as X  # noqa: E402

FAILS = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)


near = lambda a, b: abs(a - b) < 1e-9   # noqa: E731
L = lambda stat, p, side="over", line=1.5: {"stat": stat, "p": p, "side": side, "line": line}   # noqa: E731

# (a)
s = price.line_shift
ok(near(s(L("pts", .5), L("tpm", .3)), .032) and near(s(L("tpm", .3), L("pts", .5)), .032), "a 30% threes Over at an even points line: +0.032, either order")
ok(near(s(L("pts", .5), L("tpm", .7)), -.032), "a 70% one: -0.032")
ok(near(s(L("pts", .4), L("tpm", .3)), .021), "the points line counts too")
ok(near(s(L("pts", .6, "under"), L("tpm", .7, "under")), .021), "the two Unders of the same lines take the same move")
ok(near(price.line_r(.7, L("pts", .5), L("tpm", .3)), .732), "Over with Over: added")
ok(near(price.line_r(-.7, L("pts", .5), L("tpm", .7, "under")), -.732), "an Over with an Under: turned")
ok(near(s(L("pts", .5), L("tpm", .02)), s(L("pts", .5), L("tpm", .15))), "held at 15%")
ok(s(L("reb", .5), L("tpm", .3)) == 0 and near(s(L("pts", .5), L("reb", .3)), 0), "rebounds + threes: none; points + rebounds as before")
ok(price.line_r(.94, L("pts", .5), L("tpm", .2)) == .95, "never over 0.95")

# (b) a big man whose 10+ lines make more of a double-double than its market
P = {"name": "Big Man", "athlete_id": "1", "min_mean": 28.0, "reb_mean": 10.0}
X.sgp.load = lambda: ({}, {"Big Man": P})
price.shrunk_r = lambda d, by, p, x, y, at=.5: (.25, "made up")
price.dd_parts = lambda p, name, rows, spread: ({"pts": .55, "reb": .5, "ast": .01}, {})
X.novig.ladder = lambda markets, name: (name, {})
MKT = [.25]
X.kal.kalshi_props = lambda before=None, series=None: ({"bigman": {"name": "Big Man", "starts": 1000, "stats": {"dd": [1]}}} if MKT[0] else {})
X.kal.pick_leg = lambda stat, k, nv, b, *a, **kw: {"p": MKT[0]}
X.novig.fetch = lambda *a, **k: []
A = argparse.Namespace(before=None, max_spread=.05)


def slip(p1=.55, p2=.5):
    j = X.sgp.joint(.25, p1, p2)
    return {"id": "1", "player": "Big Man", "starts": 1000, "r": .25, "j": j, "devig_r": X.sgp.devig_r(j, p1, p2), "forced": False,
            "legs": [dict(L("pts", p1), line=9.5), dict(L("reb", p2), line=9.5)]}


X.kal.use(X.px_book("nbaprops"))
book = X.kal.BOOK.book_of_ev
c, other = slip(), dict(slip(), id="2", player="Small Man")
free = c["j"]
read = X.dd_hold([c, other], [], {}, X.sgp.load()[1], A)
ok(read == {"1"} and c["j"] < free and abs(c["j"] - .25) < .01 and c.get("dd_held"), f"10+ points and 10+ rebounds held near the market's 25%: {free:.3f} to {c['j']:.3f}")
ok(other["j"] == free and "dd_held" not in other, "a player with no market read: as he was")
ok(X.kal.BOOK.book_of_ev == book, "the builders' book is put back")
ok(all(near(L_["p"], q) for L_, q in zip(c["legs"], (.55, .5))), "the legs still show their own fair")
ok(not X.nba_builds.under_ok(dict(c, build="pairs"), "prophetx"), "a held slip has no Under, as on the other books")
again = dict(slip(.56, .5), dd_held=c["dd_held"])
X.hold_again(again, c, [], A)
ok(again.get("dd_held") and abs(again["j"] - .25) < .01, "a requote holds it again")
MKT[0] = None
lost, plain = slip(.56, .5), slip(.56, .5)["j"]
X.hold_again(lost, c, [], A)
ok(near(lost["j"], plain * c["j"] / free) and lost.get("dd_held"), "the market not read: the pass's share stays off")
MKT[0] = .45
up = slip()
X.hold_again(up, c, [], A)
ok(near(up["j"], free) and "dd_held" not in up, "the market back over his 10+ lines: no hold")

print("ALL THREES TILT CHECKS PASS" if not FAILS else f"{len(FAILS)} FAILED")
sys.exit(1 if FAILS else 0)
