#!/usr/bin/env python3
"""Novig's book walked wherever a leg is read again, and two derived legs weighed by what is behind them (12-19 audit).
No network, no key: Novig's feed and catalog are made up here.

  C  scan.outcomes_now      a slip with one leg off Novig's live feed keeps its other legs walked to $1,000 (the feed's
                            market with its levels); only the leg the feed lacks is the catalog's top. scan.refair,
                            review, requote and the pass's reread; scan_kalshi.line_books and college_again.
  D  game_lines.novig_nv    Novig's book on an NBA game line as price takes it is scan.nv_side's: walked bid and ask
                            with the top (it was the top's price beside the walked size).
  E1 builds.shift_deep      Novig's book counts as deep with 500 contracts or more, as an exchange's must.
  E2 scan.curve_blend       the curve is weighed by the size behind the line it was moved from (None: in full).

  python3 scripts/novig_some_check.py      # last line: ALL NOVIG SOME CHECKS PASS
"""
import os
import sys
import types

os.environ["BOOK_LIVE"] = "0"       # no exchange feed here: Novig's book alone unless a check hands one in
os.environ["BOOK_FV"] = "0"
os.environ.pop("LEG_DEPTH_USD", None)
os.environ.pop("LEG_DEPTH_RANGE", None)
os.environ["LEG_DEPTH_NEAR"] = "0"   # (the walk itself is checked here, its price within 15c; the 3c price since 12-22: depth_check.py)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
import book_util  # noqa: E402
import builds  # noqa: E402
import depth  # noqa: E402
import game_lines  # noqa: E402
import novig  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import sgp  # noqa: E402

bad = 0


def ok(c, what):
    global bad
    bad += not c
    print(("ok   " if c else "FAIL ") + what)


def near(a, b, tol=1e-12):
    return a is not None and b is not None and abs(a - b) <= tol


def boom(*x, **k):
    raise AssertionError("Kalshi was called")


K.call = K.kalshi_api.call = boom


def mk(mid, strike, o0, o1, b0, b1, levels=None, typ="TOTAL", desc="BOS @ ATL t"):
    """A Novig two-outcome market: the top bids b0, b1 with 20 contracts each; levels: each side's book, as the feed's
    book channel gives it (the catalog gives none)."""
    out = {"marketId": mid, "marketType": typ, "description": desc, "strike": str(strike), "volume": 0, "eventId": "ev1", "startsTs": 0,
           "outcomes": [{"outcomeId": o0, "name": "Over", "bid": {"price": str(b0), "qty": 20}},
                        {"outcomeId": o1, "name": "Under", "bid": {"price": str(b1), "qty": 20}}]}
    if levels:
        out["outcomes"][0]["levels"], out["outcomes"][1]["levels"] = levels
    return out


# One book, 50 / 47 at the top (3c wide) with 20 contracts there and the size a few cents back.
LV = ([[0.50, 20], [0.46, 3000]], [[0.47, 20], [0.44, 3000]])
FEED = {"o1": mk("m1", 220.5, "o1", "u1", 0.50, 0.47, LV), "o2": mk("m2", 110.5, "o2", "u2", 0.50, 0.47, LV, typ="TEAM_TOTAL")}
CAT = {"o1": mk("m1", 220.5, "o1", "u1", 0.50, 0.47), "o2": mk("m2", 110.5, "o2", "u2", 0.50, 0.47, typ="TEAM_TOTAL")}
HELD = {"o1"}          # what the feed holds now
PULLS = [0]


def live_some(ids):
    return {i: (FEED[i], 0) for i in ids if i in HELD and i in FEED}


def live_where(ids):   # all or nothing, as the real one
    got = live_some(ids)
    return got if len(got) == len(list(ids)) else None


def open_outcomes(league):
    PULLS[0] += 1
    return {o["outcomeId"]: (m, k) for m in CAT.values() for k, o in enumerate(m["outcomes"])}


novig.live_some, novig.live_where, scan.open_outcomes = live_some, live_where, open_outcomes
WALK = scan.two_way(FEED["o1"])["p"][0]    # the Over off the walk
TOP = scan.two_way(CAT["o1"])["p"][0]      # the Over off the top
ok(abs(WALK - TOP) > 0.005 and near(scan.two_way(FEED["o1"])["spread"], 0.03) and near(scan.two_way(CAT["o1"])["spread"], 0.03),
   f"the made-up book: 3c wide at its top either way; the Over {WALK:.4f} walked to $1,000, {TOP:.4f} off the top")

# ---- C. outcomes_now: a leg at a time
w = scan.outcomes_now("nba", ["o1", "o2"])
ok(w["o1"][0] is FEED["o1"] and w["o2"][0] is CAT["o2"] and PULLS[0] == 1, "one leg off the feed: it alone is the catalog's, the other stays the feed's (with its levels)")
PULLS[0] = 0
ok(scan.outcomes_now("nba", ["o1"])["o1"][0] is FEED["o1"] and PULLS[0] == 0, "every leg on the feed: no catalog pull")
ok("gone" not in scan.outcomes_now("nba", ["o1", "gone"]) and PULLS[0] == 1, "a leg in neither is not in the answer (closed)")
PULLS[0] = 0
kept = {}


def cat():
    if "w" not in kept:
        kept["w"] = open_outcomes("nba")
    return kept["w"]


scan.outcomes_now("nba", ["o1", "o2"], cat)
scan.outcomes_now("nba", ["o2"], cat)
ok(PULLS[0] == 1, "the caller's catalog is pulled once and kept between rows")
HELD.clear()
PULLS[0] = 0
w = scan.outcomes_now("nba", ["o1", "o2"])
ok(w["o1"][0] is CAT["o1"] and w["o2"][0] is CAT["o2"] and PULLS[0] == 1, "no feed: every leg the catalog's, as before")
HELD.add("o1")


def slip():
    return {"key": "k", "j": 0.25, "legs": [{"id": "o1", "stat": "tot", "line": 220.5, "p": 0.4, "width": 0.03},
                                           {"id": "o2", "stat": "tt", "line": 110.5, "p": 0.4, "width": 0.03}]}


c = slip()
why = scan.refair(c, "xx", 0.04)
ok(why is None and near(c["legs"][0]["p"], WALK) and near(c["legs"][1]["p"], TOP),
   f"scan.refair (a ↻, a Bet): the leg on the feed walked ({c['legs'][0]['p']:.4f}), the one off it the top ({c['legs'][1]['p']:.4f}); it was the top for both")
c = slip()
c["legs"][1]["id"] = "gone"
ok("no longer open" in (scan.refair(c, "xx", 0.04) or ""), "a leg in neither the feed nor the catalog: the slip says it has closed")
PULLS[0] = 0
out = scan.review([slip(), slip()], "xx", 0.04)
ok(all(near(r["legs"][0]["p"], WALK) and near(r["legs"][1]["p"], TOP) for r in out) and PULLS[0] == 1,
   "scan.review (My bets): the same, the catalog pulled once for the rows")
HELD.add("o2")
PULLS[0] = 0
out = scan.review([slip()], "xx", 0.04)
ok(near(out[0]["legs"][0]["p"], WALK) and near(out[0]["legs"][1]["p"], WALK) and PULLS[0] == 0, "every leg on the feed: all walked, no pull")
HELD.discard("o2")
saved = novig.parlay
novig.parlay = lambda ids: (0.30, None)
try:
    c = slip()
    c.update(player="x", label="y")
    got, why = scan.requote(c, "nba", 0.04, 250.0, 0.25)
finally:
    novig.parlay = saved
ok(got is not None and near(got["legs"][0]["p"], WALK) and near(got["legs"][1]["p"], TOP), f"scan.requote (the Novig tab's ↻): the same ({why})")

# scan_kalshi.line_books: Novig's outcome off the feed, weighed with Kalshi's book (it always read the catalog)
a = types.SimpleNamespace(league="nbagame", max_spread=0.04, kalshi_spread=0.05)
kb = (depth.Px(0.52, 0.53), depth.Px(0.55, 0.54), 800.0)
PULLS[0] = 0
memo = {}
got = K.line_books({"stat": "tot", "line": 220.5, "nv": "o1"}, kb[0], kb[1], a, memo, size=kb[2])
want = book_util.line_fair([scan.nv_side(scan.two_way(FEED["o1"]), 0), ("kalshi",) + kb], 0.04, 0.05)
ok(got and near(got[0], want[0]) and PULLS[0] == 0, f"line_books (a Kalshi or Polymarket game line's ↻): Novig's book off the feed, walked ({got and got[0]:.4f}); no catalog pull")
got2 = K.line_books({"stat": "tt", "line": 110.5, "nv": "o2"}, kb[0], kb[1], a, memo, size=kb[2])
want2 = book_util.line_fair([scan.nv_side(scan.two_way(CAT["o2"]), 0), ("kalshi",) + kb], 0.04, 0.05)
K.line_books({"stat": "tt", "line": 110.5, "nv": "o2"}, kb[0], kb[1], a, memo, size=kb[2])
ok(got2 and near(got2[0], want2[0]) and PULLS[0] == 1 and abs(got[0] - got2[0]) > 1e-4, "... a leg the feed lacks: the catalog, pulled once a run")

# scan_kalshi.college_again: the same for a college slip's legs
ca = types.SimpleNamespace(league="cbb", max_spread=0.04)
cc = {"book": "kalshi", "j": 0.25, "legs": [{"id": "K1", "nv": "o1", "stat": "tot", "side": "over", "line": 220.5, "p": 0.4, "width": 0.03},
                                           {"id": "K2", "nv": "o2", "stat": "tt", "side": "over", "line": 110.5, "p": 0.4, "width": 0.03}]}
PULLS[0] = 0
why = K.college_again(cc, ca, read=[], memo={})
ok(why is None and near(cc["legs"][0]["p"], WALK) and near(cc["legs"][1]["p"], TOP) and PULLS[0] == 1,
   f"college_again (a college ↻): the leg on the feed walked, the other the catalog's ({cc['legs'][0]['p']:.4f}, {cc['legs'][1]['p']:.4f})")
scan.open_outcomes = lambda lg: (_ for _ in ()).throw(RuntimeError("Novig is down"))
cc["legs"][0]["p"] = cc["legs"][1]["p"] = 0.4
why = K.college_again(cc, ca, read=[], memo={})
ok(why is None and near(cc["legs"][0]["p"], WALK) and cc["legs"][1]["p"] == 0.4, "... the catalog not read: the leg on the feed is still priced, the other keeps its fair")
scan.open_outcomes = open_outcomes
HELD.discard("o1")
cc["legs"][0]["nv"] = "gone"
ok("no longer open" in (K.college_again(cc, ca, read=[], memo={}) or ""), "... a leg in neither: the slip says it has closed")
HELD.add("o1")

# ---- D. game_lines.novig_nv is scan.nv_side's book
for name, m in (("off the feed (levels)", FEED["o1"]), ("off the catalog (the top)", CAT["o1"])):
    for i in (0, 1):
        t = scan.two_way(m)
        nvb, ns = game_lines.novig_nv(m, i, scan.two_way), scan.nv_side(t, i)
        same = (nvb["bid"] == ns[1] and nvb["ask"] == ns[2] and depth.top(nvb["bid"]) == depth.top(ns[1])
                and depth.top(nvb["ask"]) == depth.top(ns[2]) and nvb["qty"] == ns[3])
        p = game_lines.price([], nvb, {}, 0.04)
        ref = book_util.line_fair([ns, (t.get("curve") or (None, None))[i]], 0.04, 0.05)   # leg_refresh.price_line's books with no exchange
        ok(same and p and ref and p["p"] == ref[0] and near(p["width"], 0.03), f"novig_nv {name}, side {i}: nv_side's bid, ask, top and size; price() is the refresh's fair to the digit ({p and p['p']:.6f})")
t = scan.two_way(FEED["o1"])
nvb = game_lines.novig_nv(FEED["o1"], 0, scan.two_way)
ok(float(nvb["bid"]) < 0.50 - 0.02 and near(depth.top(nvb["bid"]), 0.50) and near(depth.top(nvb["ask"]), 0.53),
   f"... the bid is the walk ({float(nvb['bid']):.4f}), not the top (0.50), which the 5c rule still reads")

# ---- E1. shift_deep: Novig's book must be deep too
scan.feed_books = lambda sport, who, skip=None, starts=None: []
ok(builds.shift_deep({"qty": 33.0, "who": ("x", "pts", 30.5)}, ["novig"]) is False, "a Novig book of 33 contracts is not a deep book: no fair is moved off it alone")
ok(builds.shift_deep({"qty": 500.0}, ["novig"]) is True and builds.shift_deep({"qty": 4000.0}, ["novig"]) is True, "500 contracts or more: deep")
ok(builds.shift_deep({"qty": None}, ["novig"]) is True and builds.shift_deep({}, ["novig"]) is True, "Novig's size not known: deep, as before")
scan.feed_books = lambda sport, who, skip=None, starts=None: [("kalshi", 0.3, 0.32, 900.0)]
ok(builds.shift_deep({"qty": 33.0}, ["novig", "kalshi"]) is True, "a thin Novig book beside a deep Kalshi book on the line: deep")
scan.feed_books = lambda sport, who, skip=None, starts=None: [("kalshi", 0.3, 0.32, 90.0)]
ok(builds.shift_deep({"qty": 33.0}, ["novig", "kalshi"]) is False and builds.shift_deep({"qty": 33.0}, ["kalshi"]) is False, "thin books only: not deep")

# ---- E2. curve_blend: the curve weighed by the size behind its line
k50 = sgp.devig_worst(0.62, 0.40)[0]
own = [("kalshi", 0.60, 0.62, 50)]
full = scan.curve_blend(0.55, 0.02, own)
ok(near(full[0], (0.55 / 0.02 + 0.1 * k50 / 0.02) / (1 / 0.02 + 0.1 / 0.02), 1e-9) and full[2] == "curve", "size not known: the curve counts in full, as before")
ok(scan.curve_blend(0.55, 0.02, own, 2000)[0] == full[0], "a deep line (2,000): in full")
thin = scan.curve_blend(0.55, 0.02, own, 50)
ok(near(thin[0], (0.55 + k50) / 2, 1e-9) and thin[2] == "both", f"a rung off a thin line (50) beside a thin Kalshi book (50): equal weights ({thin[0]:.4f}; it was {full[0]:.4f})")
ok(scan.curve_blend(0.55, 0.02, [], 50) == (0.55, 0.02, "curve"), "no book on the rung: the curve alone, whatever its size")
ok(scan.books_size([("novig", 0.5, 0.52, 33.0), ("kalshi", 0.5, 0.52, 900.0), ("polymarket", 0.5, 0.52, 5000.0)], ["novig", "kalshi"]) == 900.0
   and scan.books_size([("novig", 0.5, 0.52, None), ("kalshi", 0.5, 0.52, 900.0)], ["novig", "kalshi"]) is None
   and scan.books_size([("novig", 0.5, 0.52, 33.0)], ["novig"]) == 33.0,
   "books_size: the deepest book that priced the line; Novig's not known: None (in full)")
t = scan.two_way(FEED["o1"])
ok(t["sz"] == (t["qty"], t["qty"]) and t["qty"] > 500, "two_way: Novig's alone, the size is its walked qty")
mf = dict(CAT["o1"], _feed=[([("kalshi", 0.50, 0.52, 3000)], {"kalshi": {"id": "K", "yes": True}}), ([("kalshi", 0.48, 0.50, 3000)], {"kalshi": {"id": "K", "yes": False}})])
t = scan.two_way(mf)
ok(t["sz"] == (3000, 3000), f"two_way with an exchange's book off its feed: the deepest book that priced the side ({t['sz']})")

# a rung on the pass (curve_legs) and on its ↻ (college_again): one fair
src = mk("ms", 32.5, "a325", "b325", 0.50, 0.47, typ="SPREAD", desc="NH @ MARQ")   # off the catalog: 20 contracts at the top
t = scan.two_way(src)
A = {"id": "a325", "stat": "cover", "team": "Marquette", "side": "over", "half": False, "line": -32.5, "p": t["p"][0], "fair": sgp.american(t["p"][0]),
     "width": t["spread"], "text": "Marquette -32.5"}
rung = [("kalshi", 0.60, 0.62, 50.0)]
sizes = {"a325": t["sz"][0]}
C = scan.curve_legs([A], lambda st, tm: [-30.5] if st == "cover" else [], "cbb", -32.5, 0.05, lambda *x: rung, sizes.get)[0]
C0 = scan.curve_legs([A], lambda st, tm: [-30.5] if st == "cover" else [], "cbb", -32.5, 0.05, lambda *x: rung)[0]
ok(sizes["a325"] == 20.0 and abs(C["p"] - C0["p"]) > 0.002, f"curve_legs: a rung off a 20-contract line leans on its own book more ({C['p']:.4f}; in full it was {C0['p']:.4f})")
CAT["a325"] = src
HELD.clear()
saved = scan.live_books.book
scan.live_books.book = lambda s, mid: (depth.Px(0.60), depth.Px(0.62), 50.0) if (s, mid) == ("kalshi", "KR") else None
try:
    cr = {"book": "kalshi", "j": 0.2, "legs": [dict(C, id="KR", yes=True, p=0.3), {"id": "K2", "nv": "o2", "stat": "tt", "side": "over", "line": 110.5, "p": 0.4, "width": 0.03}]}
    why = K.college_again(cr, types.SimpleNamespace(league="cbb", max_spread=0.05), read=[], memo={})
finally:
    scan.live_books.book = saved
ok(why is None and near(cr["legs"][0]["p"], C["p"], 1e-9), f"... and its ↻ (college_again) gives the pass's fair ({cr['legs'][0]['p']:.6f})")

if bad:
    print(f"{bad} FAILED")
    sys.exit(1)
print("ALL NOVIG SOME CHECKS PASS")
