#!/usr/bin/env python3
"""Polymarket's NBA refresh holds an old fair value for HELD_S only (Max, 12-8: Polymarket button - "whatever you
think"). As on Kalshi since 11-16: a leg no book is tight on now keeps its fair value, held inside Polymarket's bid
and ask, only within K.HELD_S (20 minutes) of when it was last read off a book (read_at). Before, it was held with
no end, and a row priced hours ago could be bet on it. No network: Polymarket's market and book, Novig and
scan.two_books are stood in for. Prints ALL POLY HELD CHECKS PASS.

  1. Wide books, the leg read 5 minutes ago: held, inside Polymarket's bid and ask; src "held", the row rough (~).
  2. Wide books, read 25 minutes ago: reprice gives the reason, and place() sends no POST.
  3. A tight book: the leg is priced fresh and its read_at renewed.
  4. An old row with no read_at: the row's "at" is used (5 minutes ago: held; 25: refused), and kept on the leg.
  5. A leg read off a higher Novig line (from): held as before, with no time limit.
"""
import argparse
import os
import sys
import time

os.environ["SHARP_BLEND"] = "0"
os.environ["BOOK_LIVE"] = "0"
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import scan  # noqa: E402
import scan_polymarket as pm  # noqa: E402
import sgp  # noqa: E402

K = pm.K
n = 0


def ok(c, m):
    global n
    assert c, m
    n += 1


a = argparse.Namespace(max_spread=0.04, kalshi_spread=0.05, lo=0.03, hi=0.97, league="nba", unit=250, kelly=0.25)
TIGHT = {"s1": False, "s2": False}   # which legs two_books prices now
posts = []

pm.market = lambda slug: {"status": "MARKET_STATUS_OPEN", "slug": slug}
pm.firm = lambda m, slug=None: (0.40, 0.50, 100.0)   # Polymarket's book on each leg: 40 / 50, wide
pm.scan.live_books.book = lambda *x, **k: None
pm.novig.fetch = lambda *x, **k: []
pm.novig.ladder = lambda markets, name: (name, {})
pm.sgp.load = lambda: ({}, {"Jalen Duren": {"name": "Jalen Duren"}})
pm.holdable = lambda c: False
pm.scan.two_books = lambda nv, bid, ask, *x, who=None, **k: (0.47, 0.50, 0.02, "novig") if TIGHT.get(_leg[0]) else None
pm.K.started = lambda c, lg: False
pm._pace = lambda *x, **k: None


def call(method, path, body=None, query=None, **kw):
    posts.append((method, path))
    return 500, {"message": "stood in"}   # place() stops at "the combo could not be made"


pm.call = call
_leg = [None]   # which leg two_books is asked about: the stand-in market() sees its slug first
_market = pm.market


def market(slug):
    _leg[0] = slug
    return _market(slug)


pm.market = market


def row(age_s, leg_age_s=None, from_=None):
    """A two-leg row priced age_s ago; each leg read leg_age_s ago (None: no read_at, a row from the pass)."""
    now = time.time()
    legs = [{"stat": "pts", "line": 19.5, "p": 0.30, "fair": sgp.american(0.30), "id": "s1", "src": "novig", "width": 0.02},
            {"stat": "reb", "line": 9.5, "p": 0.45, "fair": sgp.american(0.45), "id": "s2", "src": "novig", "width": 0.02}]
    if leg_age_s is not None:
        for L in legs:
            L["read_at"] = now - leg_age_s
    if from_ is not None:
        legs[0]["from"] = from_
    return {"player": "Jalen Duren", "r": 0.2, "j": sgp.joint(0.2, 0.30, 0.45), "legs": legs, "at": now - age_s,
            "rough": False, "starts": now + 3600, "key": "k"}


# 1. wide books, read 5 minutes ago: held inside 40 / 50
c = row(300, 300)
ok(pm.reprice(c, a) is None, "1: a leg read 5 minutes ago is held")
ok(c["legs"][0]["p"] == 0.40 and c["legs"][1]["p"] == 0.45, f"1: held inside the bid and ask ({c['legs'][0]['p']}, {c['legs'][1]['p']})")
ok(c["legs"][0]["src"] == "held" and abs(c["legs"][0]["width"] - 0.10) < 1e-12 and c["rough"] is True, "1: marked held, the row rough")
ok(abs(c["legs"][0]["read_at"] - (time.time() - 300)) < 5, "1: read_at not renewed by a hold")

# 2. wide books, read 25 minutes ago: refused, and no bet
c = row(60, 25 * 60)
why = pm.reprice(c, a)
ok(isinstance(why, str) and "25 minutes ago" in why and "no tight book" in why, f"2: reprice refuses ({why})")
posts.clear()
got, why = pm.place(row(60, 25 * 60), a, 10, 1.01, 0.0)
ok(got is None and "25 minutes ago" in (why or "") and not posts, f"2: place does not POST ({why}, {posts})")
c = row(60, 25 * 60)
_, why = pm.requote(c, a, {})
ok("25 minutes ago" in (why or ""), "2: the refresh (requote) gives the same reason")

# 3. a tight book: priced fresh, read_at renewed
TIGHT.update(s1=True, s2=True)
c = row(25 * 60, 25 * 60)
ok(pm.reprice(c, a) is None, "3: a tight book prices the legs")
ok(all(L["p"] == 0.47 and L["src"] == "novig" and abs(L["read_at"] - time.time()) < 5 for L in c["legs"]), "3: fresh, read_at now")
ok(not c["rough"], "3: not rough")
TIGHT.update(s1=False, s2=False)

# 4. no read_at: the row's "at"
c = row(300)
ok(pm.reprice(c, a) is None and all(abs(L["read_at"] - c["at"]) < 1e-6 for L in c["legs"]), "4: a pass row 5 minutes old is held; read_at = its at")
c["at"] = time.time()   # finish() renews "at" on a refresh: the leg keeps the read_at it was given
ok(pm.reprice(c, a) is None and all(abs(L["read_at"] - (time.time() - 300)) < 5 for L in c["legs"]), "4: read_at kept when at is renewed")
c = row(25 * 60)
ok("25 minutes ago" in (pm.reprice(c, a) or ""), "4: a pass row 25 minutes old is refused")
posts.clear()
got, why = pm.place(row(300), a, 10, 1.01, 0.0)
ok(got is None and "combo could not be made" in why and posts == [("POST", "/v1/combos")],
   f"4: a pass row 5 minutes old goes on to the bet as before ({why})")

# 5. a leg off a higher Novig line: held with no limit, as before (and as on Kalshi)
TIGHT.update(s2=True)
c = row(3 * 3600, 3 * 3600, from_=24.5)
ok(pm.reprice(c, a) is None and c["legs"][0]["p"] == 0.40 and c["legs"][0]["src"] == "novig", "5: a from leg is held as before")
TIGHT.update(s2=False)

print(f"{n} checks")
print("ALL POLY HELD CHECKS PASS")
