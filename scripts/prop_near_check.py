#!/usr/bin/env python3
"""A prop's book a little wider than the 5c rule counted beside a tight, deep one (scan.two_books, PROP_NEAR_SPREAD;
Max, 12-20: "Maybe for play props, increase it?"). No network.
Expected final line: "ALL PROP NEAR CHECKS PASS"
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
os.environ.pop("PROP_NEAR_SPREAD", None)
import scan  # noqa: E402
import sgp  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what, flush=True)
    fails += 0 if c else 1


def nv(bid, ask, qty=1726):
    fo, fu = sgp.devig_worst(ask, 1 - bid)
    return {"bid": bid, "ask": ask, "spread": round(ask - bid, 4), "fo": fo, "fu": fu, "qty": qty, "who": ("Jordan Love", "att", 32.5)}


def tb(n, kbid, kask, ksize, more=(), near=0.08):
    scan.PROP_NEAR = near
    got = scan.two_books(n, kbid, kask, 0.05, ksize=ksize, more=list(more))
    return got, list(scan.LAST.get("names") or [])


# Love 33+ attempts, 12-20: Novig 42.5 / 48 (5.5c), Kalshi 43 / 46 with 1,749 on its thinner side
old, names0 = tb(nv(0.425, 0.48), 0.43, 0.46, 1749, near=0)
new, names1 = tb(nv(0.425, 0.48), 0.43, 0.46, 1749)
ok(names0 == ["kalshi"], f"PROP_NEAR_SPREAD=0: Novig's 5.5c book is left out, as before ({names0})")
ok(sorted(names1) == ["kalshi", "novig"], f"on: it counts beside Kalshi's tight, deep book ({names1})")
kf = sgp.devig_worst(0.46, 1 - 0.43)[0]
nf = sgp.devig_worst(0.48, 1 - 0.425)[0]
w_n, w_k = 1 / 0.055, 1 / 0.03
want = (w_n * nf + w_k * kf) / (w_n + w_k)
ok(abs(new[0] - want) < 1e-9 and w_n / (w_n + w_k) < 0.4, f"at its own weight, size over width: {w_n / (w_n + w_k):.0%} of the fair ({old[0]:.4f} -> {new[0]:.4f})")
ok(min(kf, nf) - 1e-9 <= new[0] <= max(kf, nf) + 1e-9 and abs(new[0] + new[1] - 1) < 0.02, "the fair is between the two books'")
ok(new[2] == old[2], f"the width said is still the tight book's ({new[2]})")

got, names = tb(nv(0.425, 0.48), None, None, None)
ok(got is None, "a 5.5c book by itself prices nothing, as before")
got, names = tb(nv(0.425, 0.48), 0.43, 0.46, 40)
ok(names == ["kalshi"], f"beside a thin tight book alone it is not counted: the leg is priced as before ({names})")
a, _ = tb(nv(0.425, 0.48), 0.43, 0.46, 40, near=0)
ok(got == a, "... to the digit")
got, names = tb(nv(0.41, 0.50), 0.43, 0.46, 1749)
ok(names == ["kalshi"], f"a book wider than 8c is still left out ({names})")
got, names = tb(nv(0.44, 0.46), 0.43, 0.46, 1749, more=[("polymarket", 0.42, 0.49, 800)])
ok(sorted(names) == ["kalshi", "novig", "polymarket"], f"an exchange's 7c book counts beside tight ones too ({names})")
b, nb = tb(nv(0.44, 0.46), 0.43, 0.46, 1749, more=[("polymarket", 0.42, 0.49, 800)], near=0)
ok(sorted(nb) == ["kalshi", "novig"] and abs(got[0] - b[0]) < 0.01, f"... and moves the fair a little ({b[0]:.4f} -> {got[0]:.4f})")
got, names = tb(nv(0.44, 0.46), 0.43, 0.46, 1749, more=[("polymarket", 0.42, 0.49, None)])
ok("polymarket" not in names, "a wide exchange book of unknown size is not counted")
got, names = tb(nv(0.44, 0.46), 0.43, 0.46, 1749, more=[("polymarket", 0.44, 0.46, 800)])
c, nc = tb(nv(0.44, 0.46), 0.43, 0.46, 1749, more=[("polymarket", 0.44, 0.46, 800)], near=0)
ok(got == c and names == nc, "with every book tight nothing changes")

print("ALL PROP NEAR CHECKS PASS" if not fails else f"{fails} CHECK(S) FAILED")
sys.exit(1 if fails else 0)
