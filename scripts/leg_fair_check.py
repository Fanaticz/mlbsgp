#!/usr/bin/env python3
"""One rule a leg (12-5; Max: "We should be pretty tight on how we are calcing FV of individual legs"). No network:
Novig's ladder stood in for. Prints PASS.

  1. A Kalshi Under (a No leg) is the Under's own worst-case fair value off the books (scan_kalshi.pick_leg's
     L["no"], no_p), not 1 - the Over; the refresh's (both_books) too.
  2. Polymarket's NFL refresh reads a prop leg off scan.two_books (nfl_two_books), the pass's rule, a sold leg
     (an Under) at the Under's own fair value; a teammate's leg named by last name is left as it was.
  3. The Novig NFL board's legs weigh Kalshi's book on the same line (scan.kalshi_blend, nfl=True), as the Kalshi
     NFL board's do.
  4. "Make it all tight under the hood" (12-5), every sport: the Novig board's refresh weighs Novig's book by its
     depth as the pass does; kalshi_blend keeps the two books'
     average when Kalshi has under a fifth of the weight; a game line's No leg is its own devig on the pass; a game
     line and a college leg are read again off Novig on Kalshi's and Polymarket's refresh (line_books,
     college_again); Polymarket's NBA refresh prices a sold leg as the Under; Kalshi's NFL / NHL refresh reads a
     prop off Novig when Kalshi's book is wide (novig_leg); an NHL name goes through NHL_ALIAS (nhl_ladder).
  5. One rule, Novig's, Kalshi's and Polymarket's books pooled by depth (12-5; docs/live_books_plan.md): two_books
     is the old two-book rule to the digit with no feed (random inputs against a copy of the old function); three
     books are averaged by depth over width; a thin book is dropped where a deep one prices the line; a ProphetX
     book never prices; `more` is filled from the live feeds' files and stale ones are left out; live_books.find
     reads an NHL name through NHL_ALIAS; a Kalshi board leg and a Polymarket board leg on one line, both books
     live, get one fair value; the Novig board's refresh reads Kalshi off its feed with no REST call.
  6. A game line's fair value, one function (book_util.line_fair; 12-8, "One app. One rule"): Novig's book alone
     where only Novig lists the line; the tightest of two or three books, averaged with any within a cent; ProphetX's
     off its live feed alone (12-24); a No its own devig. builds.line_price, q1_price, game_lines.price, scan_kalshi.line_books and scan.two_way
     give its number for the same books.
"""
import argparse
import json
import os
import random
import sys
import tempfile
import time

LIVE = tempfile.mkdtemp(prefix="leg-fair-live-")   # the live feeds' files (section 5): none until 5 writes them
os.environ["NOVIG_LIVE_DIR"] = LIVE
os.environ.pop("BOOK_LIVE", None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import scan  # noqa: E402
import scan_kalshi  # noqa: E402
import scan_polymarket  # noqa: E402
import sgp  # noqa: E402

a = argparse.Namespace(max_spread=0.04, kalshi_spread=0.05, lo=0.03, hi=0.97, league="nfl")
n = 0


def ok(c, m):
    global n
    assert c, m
    n += 1


# 1. Kalshi alone on 5+ receptions, 60 / 63: Over 0.63 ask, Under 1 - 0.60 = 0.40 (sum 1.03)
kal = [{"line": 4.5, "bid": 0.60, "ask": 0.63, "size": 2000, "ticker": "KXNFLREC-X-5", "event": "E", "who": None}]
L = scan_kalshi.pick_leg("rec", kal, [], a)
fo, fu = sgp.devig_worst(0.63, 0.40)
ok(abs(L["p"] - fo) < 1e-12, "the Yes leg is the Over's worst case")
ok(abs(scan_kalshi.no_p(L) - fu) < 1e-12, f"the No leg is the Under's own worst case ({scan_kalshi.no_p(L):.4f} vs {fu:.4f})")
ok(scan_kalshi.no_p(L) < 1 - L["p"] - 0.003, f"and not 1 - the Over ({1 - L['p']:.4f})")
alone = scan_kalshi.both_books({}, 0, {"stat": "cover", "line": -3.5}, {}, 0.60, 0.63, a, {})
ok(abs(alone[3] - fu) < 1e-12 and abs(alone[0] - fo) < 1e-12, "the refresh's Kalshi-alone No is the Under's own worst case")

# 2. Polymarket NFL refresh: Novig's row on the line beside Polymarket's book
nv = {"line": 4.5, "fo": 0.585, "fu": 0.395, "spread": 0.02, "bid": 0.58, "ask": 0.60, "qty": 900, "volume": 1, "ids": {"over": "o", "under": "u"}}
real = scan_polymarket.novig.ladder
scan_polymarket.novig.ladder = lambda markets, name: (name, {"rec": [nv]})
try:
    over = {"stat": "rec", "line": 4.5, "side": "over", "text": "5+ receptions"}
    b = scan_polymarket.nfl_two_books({}, over, "Isaiah Likely", 0.57, 0.60, 2000, a, {"rec": []})
    want = scan.two_books(nv, 0.57, 0.60, a.max_spread, a.kalshi_spread, 2000, who=("Isaiah Likely", "rec", 4.5))
    ok(b == want, "a Yes leg is two_books on Novig's row and Polymarket's book")
    under = dict(over, side="under", sell=True, text="under 5 receptions")
    bu = scan_polymarket.nfl_two_books({}, under, "Isaiah Likely", 0.57, 0.60, 2000, a, {"rec": []})
    ok(bu == want, "a sold leg is the same market sold: the same two_books")
    ok(bu[1] < 1 - bu[0], "its Under is its own fair value, under 1 - the Over")
    mate = {"stat": "ptd", "line": 1.5, "side": "over", "text": "McCarthy 2+ passing TDs"}
    ok(scan_polymarket.nfl_two_books({}, mate, "Isaiah Likely", 0.3, 0.33, 2000, a, {"ptd": []}) is None, "a teammate's leg is left as it was")
    ok(scan_polymarket.nfl_two_books({}, {"stat": "cover", "line": -3.5, "text": "NYG -3.5"}, "Isaiah Likely", 0.4, 0.43, 9, a, {}) is None, "a game line is left as it was")
finally:
    scan_polymarket.novig.ladder = real

# 3. The Novig NFL board: Kalshi's book on the same line, deep and tight, moves the row (two_books)
scan.KALSHI["nfl"] = {"isaiahlikely": {"stats": {"rec": [{"line": 4.5, "bid": 0.60, "ask": 0.61, "size": 3000, "ticker": "KXNFLREC-X-5"}]}}}
row = dict(nv, who=None)
rows = {"rec": [row]}
scan.kalshi_blend("Isaiah Likely", rows, a.max_spread, nfl=True)
want = scan.two_books(dict(nv, who=None), 0.60, 0.61, a.max_spread, ksize=3000)
ok(row.get("kal") == "KXNFLREC-X-5" and abs(row["fo"] - want[0]) < 1e-12 and abs(row["fu"] - want[1]) < 1e-12,
   "the Novig NFL row is two_books of Novig's book and Kalshi's")
ok(scan.leg("rec", row, -1)["kal"] == "KXNFLREC-X-5", "the leg carries Kalshi's ticker, for the refresh")


# 4a. the Novig board's refresh: Novig's book by its depth (qty), as on the pass
def mk(oid, uid, bo, bu, qo=900, qu=900, strike=4.5, name="Isaiah Likely 4.5 RECEPTIONS"):
    return {"outcomes": [{"name": "Over", "outcomeId": oid, "bid": {"price": bo, "qty": qo}},
                         {"name": "Under", "outcomeId": uid, "bid": {"price": bu, "qty": qu}}],
            "description": name, "strike": strike, "volume": 1, "marketType": "RECEPTIONS"}


m1, m2 = mk("o1", "u1", 0.55, 0.42, qo=200), mk("o2", "u2", 0.50, 0.48, strike=40.5, name="Isaiah Likely 40.5 RECEIVING_YARDS")
where = {"o1": (m1, 0), "u1": (m1, 1), "o2": (m2, 0), "u2": (m2, 1)}
real_call = scan_kalshi.call
kal_mkt = {"yes_bid_dollars": "0.56", "yes_ask_dollars": "0.58", "yes_bid_size_fp": "700", "yes_ask_size_fp": "800"}
scan_kalshi.call = lambda *x, **k: (200, {"market": kal_mkt})
try:
    c = {"legs": [{"id": "o1", "stat": "rec", "line": 4.5, "p": 0.5, "width": 0.03, "kal": "KXNFLREC-X-5"},
                  {"id": "o2", "stat": "yds", "line": 40.5, "p": 0.5, "width": 0.02}], "j": sgp.joint(0.5, 0.5, 0.5)}
    ok(scan.refair(c, "nfl", 0.04, where) is None, "refair ran")
    t1 = scan.two_way(m1)["p"]
    nvq = {"spread": 1 - 0.55 - 0.42, "fo": t1[0], "fu": t1[1], "qty": 200, "bid": 0.55, "ask": 0.58}
    want = scan.two_books(nvq, 0.56, 0.58, 0.04, ksize=700, who=("Isaiah Likely", "rec", 4.5))
    ok(abs(c["legs"][0]["p"] - want[0]) < 1e-12, f"Novig weighed by its 200 bid, as on the pass ({c['legs'][0]['p']:.4f})")
    nofull = scan.two_books(dict(nvq, qty=None), 0.56, 0.58, 0.04, ksize=700)
    ok(abs(want[0] - nofull[0]) > 1e-4, "(not in full, as the refresh had it)")
    # Kalshi unread: Novig's book on the line
    scan_kalshi.call = lambda *x, **k: (500, {})
    c["legs"][0].update(p=0.5, width=0.03)
    scan.refair(c, "nfl", 0.04, where)
    ok(abs(c["legs"][0]["p"] - t1[0]) < 1e-12, f"Kalshi unread: Novig's book on the line ({c['legs'][0]['p']:.4f})")
finally:
    scan_kalshi.call = real_call

# 4b. kalshi_blend keeps the two books' average where Kalshi has under a fifth of the weight ("novig")
scan.KALSHI["nfl"] = {"isaiahlikely": {"stats": {"rec": [{"line": 4.5, "bid": 0.53, "ask": 0.58, "size": 500, "ticker": "KXNFLREC-X-5"}]}}}
row = {"line": 4.5, "fo": 0.6, "fu": 0.39, "spread": 0.01, "bid": 0.595, "ask": 0.605, "qty": 900, "volume": 1,
       "ids": {"over": "o", "under": "u"}, "who": None}
want = scan.two_books(dict(row), 0.53, 0.58, 0.04, ksize=500)
scan.kalshi_blend("Isaiah Likely", {"rec": [row]}, 0.04, nfl=True)
ok(want[3] == "novig" and abs(row["fo"] - want[0]) < 1e-12 and abs(row["fo"] - 0.6) > 1e-4 and row["kal"] == "KXNFLREC-X-5",
   f"Kalshi's fifth is kept in the average ({row['fo']:.4f}), and its ticker for the refresh")

# 4c. a game line's No leg on the pass is the No's own fair value (nfl_games' q)
gl = {"over": [{"line": 44.5, "p": 0.55, "q": 0.42, "width": 0.02, "ticker": "T", "event": "E", "src": "novig", "nv": ("a", "b")}]}
under = scan_kalshi.nfl_line_leg(a, gl, "over", None, False)
ok(abs(under["p"] - 0.42) < 1e-12 and under["nv"] == "b", "the Under on a total is its own fair value, not 1 - the Over")

# 4d. line_books: a game line read again off Novig's book on its own outcome (Kalshi wide), as the pass reads it
real_oo = scan.open_outcomes
mt = {"outcomes": [{"name": "Over 44.5", "outcomeId": "ov", "bid": {"price": 0.50, "qty": 1}}, {"name": "Under 44.5", "outcomeId": "un", "bid": {"price": 0.47, "qty": 1}}],
      "description": "NYG @ IND total", "strike": 44.5, "volume": 1}
scan.open_outcomes = lambda lg: {"ov": (mt, 0), "un": (mt, 1)}
try:
    t = scan.two_way(mt)
    got = scan_kalshi.line_books({"stat": "over", "line": 44.5, "nv": "un"}, 0.40, 0.60, a, {}, yes=False)
    ok(got and abs(got[0] - t["p"][1]) < 1e-12 and got[2] == "novig", "a wide Kalshi book: the Under off Novig's book, its own devig")
    # (12-9: a line is weighed as a prop is. Kalshi's size not known: thin, left out beside Novig's tight book;
    # 500 on it: the two by size over width, Novig's 1 contract against Kalshi's 500)
    got = scan_kalshi.line_books({"stat": "over", "line": 44.5, "nv": "un"}, 0.50, 0.52, a, {}, yes=False)
    ok(got[2] == "novig" and abs(got[0] - t["p"][1]) < 1e-12, "a Kalshi book of no known size beside Novig's tight one: Novig's alone")
    got = scan_kalshi.line_books({"stat": "over", "line": 44.5, "nv": "un"}, 0.50, 0.52, a, {}, yes=False, size=500)
    wn, wk = 1 / 500 / 0.03, 1 / 0.02
    ok(got[2] == "kalshi" and abs(got[0] - (wn * t["p"][1] + wk * sgp.devig_worst(0.52, 0.50)[1]) / (wn + wk)) < 1e-12,
       "500 on Kalshi's book, 1 on Novig's: the two by size over width")
    # 4e. college: Kalshi's (and Polymarket's) refresh reads Novig's book again; a Pinnacle leg keeps its value
    ca = argparse.Namespace(**dict(vars(a), league="cbb"))
    cc = {"j": sgp.joint(0.3, 0.5, 0.5), "r": 0.3, "fv_at": 1.0,
          "legs": [{"stat": "over", "line": 44.5, "p": 0.5, "nv": "un", "src": "novig", "width": 0.03},
                   {"stat": "h1cover", "line": 3.5, "p": 0.5, "src": "pinnacle", "nv": "zz"}]}
    ok(scan_kalshi.college_again(cc, ca) is None and abs(cc["legs"][0]["p"] - t["p"][1]) < 1e-12 and cc["legs"][1]["p"] == 0.5,
       "a college leg is Novig's book now; the Pinnacle leg as it was")
    ok(cc["j"] != sgp.joint(0.3, 0.5, 0.5) and cc["fv_at"] == 1.0, "the joint moved; fv_at not renewed (a leg was not read)")
finally:
    scan.open_outcomes = real_oo

# 4f. Polymarket's NBA refresh: a sold leg is the Under's own fair value
pm = scan_polymarket
saved = (pm.market, pm.firm, pm.novig.fetch, pm.novig.ladder, pm.sgp.load, pm.holdable)
nvp = {"line": 20.5, "fo": 0.56, "fu": 0.41, "spread": 0.02, "bid": 0.55, "ask": 0.57, "qty": 900, "volume": 1, "ids": {"over": "o", "under": "u"}}
nvr = {"line": 5.5, "fo": 0.5, "fu": 0.47, "spread": 0.02, "bid": 0.49, "ask": 0.51, "qty": 900, "volume": 1, "ids": {"over": "o", "under": "u"}}
try:
    pm.market = lambda slug: {"status": "MARKET_STATUS_OPEN"}
    pm.firm = lambda m, slug: (0.40, 0.60, None)
    pm.novig.fetch = lambda *x, **k: []
    pm.novig.ladder = lambda markets, name: (name, {"pts": [nvp], "reb": [nvr]})
    pm.sgp.load = lambda: ({}, {"Jalen Duren": {"name": "Jalen Duren"}})
    pm.holdable = lambda c: False
    pc = {"player": "Jalen Duren", "kind": "over", "r": 0.2, "j": sgp.joint(0.2, 0.4, 0.5),
          "legs": [{"stat": "pts", "line": 20.5, "sell": True, "p": 0.4, "id": "s1"}, {"stat": "reb", "line": 5.5, "p": 0.5, "id": "s2"}]}
    na = argparse.Namespace(**dict(vars(a), league="nba"))
    ok(pm.reprice(pc, na) is None, "Polymarket's NBA refresh ran")
    bu = scan.two_books(nvp, 0.40, 0.60, a.max_spread, a.kalshi_spread, None, who=("Jalen Duren", "pts", 20.5))
    ok(abs(pc["legs"][0]["p"] - min(bu[1], 1 - bu[0])) < 1e-12, f"the sold leg is the Under ({pc['legs'][0]['p']:.4f}), not the Over ({bu[0]:.4f})")
finally:
    pm.market, pm.firm, pm.novig.fetch, pm.novig.ladder, pm.sgp.load, pm.holdable = saved

# 4g. Kalshi's NFL refresh, Kalshi's book wide: the prop off Novig's book (both_books), not held and then failed
saved = (scan_kalshi.novig.fetch, scan_kalshi.novig.ladder)
saved_call = scan_kalshi.call
try:
    scan_kalshi.call = lambda *x, **k: (500, {})   # (the order book kalshi_now asks with no feed, 12-19: not read, the listed top)
    scan_kalshi.novig.fetch = lambda *x, **k: []
    scan_kalshi.novig.ladder = lambda markets, name: (name, {"rec": [dict(nv, who=None)]})
    km = {"yes_sub_title": "Isaiah Likely: 5+", "yes_bid_dollars": "0.40", "yes_ask_dollars": "0.60", "yes_bid_size_fp": "10", "yes_ask_size_fp": "10"}
    kl = {"stat": "rec", "line": 4.5, "yes": True, "p": 0.5, "text": "5+ receptions", "id": "K", "event": "E"}
    ok(scan_kalshi.novig_leg({"player": "Isaiah Likely", "legs": [kl]}, 0, kl, km, a, {}) is None and kl["src"] == "novig"
       and abs(kl["p"] - scan.two_books(dict(nv, who=None), 0.40, 0.60, a.max_spread, a.kalshi_spread, 10)[0]) < 1e-12,
       "an NFL prop is read off Novig's book where Kalshi's is wide")
finally:
    scan_kalshi.novig.fetch, scan_kalshi.novig.ladder = saved
    scan_kalshi.call = saved_call

# 4h. NHL_ALIAS between the sites' spellings (nhl_ladder)
saved = (scan.novig.ladder, scan.novig.player_name)
try:
    scan.novig.player_name = lambda m: m["who"]
    scan.novig.ladder = lambda markets, name: (name, {"g": ["row"]}) if name == "Nick Paul" else (None, {})
    ok(scan.nhl_ladder([{"who": "Nick Paul"}, {"who": "Brayden Point"}], "Nicholas Paul")[0] == "Nick Paul", "Kalshi's Nicholas Paul is Novig's Nick Paul")
finally:
    scan.novig.ladder, scan.novig.player_name = saved

# 5. One rule: Novig's, Kalshi's and Polymarket's books, each by its depth over its width (two_books, live_books)
import live_books  # noqa: E402


def old_two_books(nv, kbid, kask, max_spread, kalshi_spread=None, ksize=None, who=None):
    """scan.two_books as it was before Polymarket's book and the live feeds (12-5, 8fb1ae0), copied whole."""
    books = []
    if nv is not None and scan.usable(nv, max_spread):
        books.append((nv["spread"], nv["fo"], nv["fu"], "novig"))
    ks = scan.KALSHI["spread"] if kalshi_spread is None else kalshi_spread
    if kbid is not None and kask is not None and 0 < kbid < kask < 1 and kask - kbid <= ks + 1e-9:
        books.append((kask - kbid,) + tuple(sgp.devig_worst(kask, 1 - kbid)) + ("kalshi",))
    if not books:
        return None
    thin = ksize is None or ksize < scan.KALSHI["size"]
    # (12-9, Max: "Count them, weighted by size": a thin book beside Novig's counts at its size over DEPTH; one whose
    # size is not known is still left out. Until then any thin book was.)
    if len(books) == 2 and ksize is None:
        books = books[:1]
    if len(books) == 2:
        nq = nv.get("qty")
        wn = (1.0 if nq is None else min(nq, scan.DEPTH) / scan.DEPTH) / max(books[0][0], 0.005)
        wk = min(ksize, scan.DEPTH) / scan.DEPTH / max(books[1][0], 0.005)
        if wn + wk > 0:
            fo, fu = (wn * books[0][1] + wk * books[1][1]) / (wn + wk), (wn * books[0][2] + wk * books[1][2]) / (wn + wk)
            share = wk / (wn + wk)
            width, src = (max(books)[0], "both") if 0.2 <= share <= 0.8 else (books[0][0], "novig") if share < 0.2 else (books[1][0], "kalshi")
            return fo, fu, width, src
    width, fo, fu, src = min(books)
    if src == "kalshi" and thin and nv is not None:
        bid, ask = nv.get("bid"), nv.get("ask")
        if ask is not None and 0 < ask < 1:
            fo, fu = min(fo, ask), max(fu, 1 - ask)
        if bid is not None and 0 < bid < 1:
            fo, fu = max(fo, bid), min(fu, 1 - bid)
    return fo, fu, width, src


# 5a. No feed: the old answer to the digit, on random books, for the old callers' arguments and with sport and kname
# given
rng = random.Random(1205)


def rnd_px():
    r = rng.random()
    if r < 0.08:
        return None, None
    if r < 0.14:
        return 0.0, 1.0
    if r < 0.18:
        x = round(rng.uniform(0.05, 0.95), 2)
        return x, x   # crossed / locked: no book
    mid, w = rng.uniform(0.05, 0.95), rng.choice([0.005, 0.01, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.09])
    return round(max(0.01, mid - w / 2), 3), round(min(0.99, mid + w / 2), 3)


def rnd_nv():
    if rng.random() < 0.2:
        return None
    b, a_ = rnd_px()
    if b is None or not 0 < b < a_ < 1:
        b, a_ = 0.4, 0.62
    fo, fu = sgp.devig_worst(a_, 1 - b)
    r = {"spread": None if rng.random() < 0.05 else a_ - b, "fo": fo, "fu": fu, "bid": b, "ask": a_,
         "qty": rng.choice([None, 0, 20, 150, 499, 500, 900, 12000]), "line": 4.5}
    if rng.random() < 0.5:
        r["who"] = (rng.choice(["Isaiah Likely", "Jalen Duren"]), "rec", 4.5)
    return r




def must(c, m):
    assert c, m


same, srcs = 0, set()
scan.PROP_NEAR = 0   # (the rule before 12-20's wider prop book beside a tight one: scripts/prop_near_check.py has that)
for _ in range(20000):
    nv0, (kb, ka) = rnd_nv(), rnd_px()
    ms, ksp = rng.choice([0.02, 0.04, 0.06]), rng.choice([None, 0.03, 0.05, 0.08])
    kz = rng.choice([None, 0, 7, 100, 499, 500, 501, 3000])
    who = rng.choice([None, ("Jalen Duren", "pts", 20.5)])
    want = old_two_books(None if nv0 is None else dict(nv0), kb, ka, ms, ksp, kz, who)
    srcs.add(want and want[3])
    got = scan.two_books(None if nv0 is None else dict(nv0), kb, ka, ms, ksp, kz, who)
    must(got == want, f"no feed, the old arguments: {got} != {want}")
    got = scan.two_books(None if nv0 is None else dict(nv0), kb, ka, ms, ksp, kz, who,
                         kname="kalshi", sport=rng.choice(["nba", "nfl", "nhl"]))
    must(got == want, f"no feed, with a sport: {got} != {want}")
    got = scan.two_books(None if nv0 is None else dict(nv0), kb, ka, ms, ksp, kz, who, kname="polymarket", sport="nba")
    must(got == (want if not want else want[:3] + (want[3].replace("kalshi", "polymarket"),)),
       "Polymarket's book handed in: the same numbers, src naming Polymarket")
    got = scan.two_books(None if nv0 is None else dict(nv0), kb, ka, ms, ksp, kz, who, kname="prophetx", sport="nba")
    want = want if kz is not None else old_two_books(None if nv0 is None else dict(nv0), None, None, ms, ksp, None, who)
    must(got == (want if not want else want[:3] + (want[3].replace("kalshi", "prophetx"),)),
       "ProphetX's book handed in: the same numbers, src naming ProphetX (12-24); with no size (a list's price): as if there were none")
    same += 1
ok(same == 20000 and srcs == {None, "novig", "kalshi", "both"},
   "20,000 random lines (none priced, Novig's, Kalshi's and both): two_books as before with no feed, to the digit and the note")

# 5b. three books by depth over width: Novig 300 bid at 2c, Kalshi 800 at 1c, Polymarket 2,000 at 2c
nv3 = {"spread": 0.02, "fo": 0.55, "fu": 0.43, "bid": 0.54, "ask": 0.56, "qty": 300, "line": 4.5}
k3, p3 = (0.56, 0.57, 800), (0.55, 0.57, 2000)
got = scan.two_books(dict(nv3), *k3[:2], 0.04, 0.05, k3[2], kname="kalshi", more=[("polymarket",) + p3])
wn, wk, wp = 0.6 / 0.02, 1 / 0.01, 1 / 0.02
fk, fp = sgp.devig_worst(0.57, 1 - 0.56), sgp.devig_worst(0.57, 1 - 0.55)
want_o = (wn * 0.55 + wk * fk[0] + wp * fp[0]) / (wn + wk + wp)
ok(abs(got[0] - want_o) < 1e-12 and got[2] == 0.02 and got[3] == "both", f"three books by depth / width ({got})")
# a book with over 0.8 of the weight names the leg: Kalshi deep at 1c, Novig 20 bid at 4c, Polymarket deep at 5c
got = scan.two_books(dict(nv3, spread=0.04, bid=0.53, ask=0.57, qty=20), 0.56, 0.57, 0.04, 0.05, 5000, kname="kalshi",
                     more=[("polymarket", 0.52, 0.57, 9000)])
ok(got[3] == "kalshi" and abs(got[2] - 0.01) < 1e-12, f"Kalshi's book with over 0.8 of the weight is the src ({got[3]})")
# the order books are handed in doesn't move the answer: the Polymarket board's call is the Kalshi board's
a3 = scan.two_books(dict(nv3), *k3[:2], 0.04, 0.05, k3[2], kname="kalshi", more=[("polymarket",) + p3])
b3 = scan.two_books(dict(nv3), *p3[:2], 0.04, 0.05, p3[2], kname="polymarket", more=[("kalshi",) + k3])
ok(a3 == b3, "Kalshi's book handed in, Polymarket's beside it, or the other way round: one answer")

# 5c. a thin book counts at its size over DEPTH where Novig's or a deep book prices the line (Max, 12-9: "Count them,
# weighted by size"; until then it was left out); one whose size is not known is left out
deep_only = scan.two_books(dict(nv3), *k3[:2], 0.04, 0.05, k3[2], kname="kalshi", more=[])
got = scan.two_books(dict(nv3), *k3[:2], 0.04, 0.05, k3[2], kname="kalshi", more=[("polymarket", 0.60, 0.61, 40)])
fpt = sgp.devig_worst(0.61, 1 - 0.60)
wt = 40 / 500 / 0.01
ok(abs(got[0] - (wn * 0.55 + wk * fk[0] + wt * fpt[0]) / (wn + wk + wt)) < 1e-12 and got != deep_only,
   f"a thin Polymarket book (40 shares) beside Novig's and a deep Kalshi one: counted at 40 / 500 of a full book ({got[0]:.4f})")
ok(scan.two_books(dict(nv3), *k3[:2], 0.04, 0.05, k3[2], kname="kalshi", more=[("polymarket", 0.60, 0.61, None)]) == deep_only,
   "... and with its size not known: left out")
got = scan.two_books(None, 0.50, 0.51, 0.04, 0.05, 12, kname="kalshi", more=[("polymarket",) + p3])
fk2 = sgp.devig_worst(0.51, 1 - 0.50)
w12 = 12 / 500 / 0.01
ok(abs(got[0] - (w12 * fk2[0] + wp * fp[0]) / (w12 + wp)) < 1e-12, f"a thin Kalshi book (12) beside a deep Polymarket one: counted by size ({got[0]:.4f})")
# the case that found it: Marquette -31.5, Polymarket 55 / 56 with 146 shares on its thinner side, beside Novig's
nvm = {"spread": 0.01, "fo": 0.5537, "fu": 0.4463, "bid": 0.55, "ask": 0.56, "qty": 2000, "line": -31.5}
got = scan.two_books(dict(nvm), None, None, 0.05, more=[("polymarket", 0.55, 0.56, 146)])
ok(got[3] == "both" or "polymarket" in str(getattr(scan, "LAST", {}).get("names")), f"Marquette -31.5: Polymarket's 146-share book counted beside Novig's ({got[3]})")
wide = {"spread": 0.12, "fo": 0.30, "fu": 0.60, "bid": 0.25, "ask": 0.37, "qty": 900, "line": 14.5}
got = scan.two_books(dict(wide), 0.38, 0.41, 0.04, 0.05, 7, kname="kalshi", more=[("polymarket", 0.38, 0.42, 30)])
ok(got[3] == "kalshi" and abs(got[0] - 0.37) < 1e-12, f"thin books alone: the tightest, held inside Novig's ask ({got[0]:.3f})")

# 5d. a ProphetX book counts as the others do since 12-24 (Max: "Let's add prophetX to FVs"), but only with its size: its
# live feed's (px_live.py). A price off a list, up to a minute old, has none and never prices a leg.
ok(scan.two_books(None, 0.50, 0.51, 0.04, 0.05, None, kname="prophetx", more=[]) is None, "ProphetX's list price alone: no fair value")
ok(scan.two_books(dict(nv3), 0.40, 0.41, 0.04, 0.05, None, kname="prophetx", more=[]) == scan.two_books(dict(nv3), None, None, 0.04, more=[]),
   "ProphetX's list price beside Novig's: Novig's alone")
got = scan.two_books(dict(nv3), *k3[:2], 0.04, 0.05, k3[2], kname="kalshi", more=[("polymarket",) + p3, ("prophetx", 0.55, 0.56, 250)])
fx = sgp.devig_worst(0.56, 1 - 0.55)
wx = 250 / 500 / 0.01
ok(abs(got[0] - (wn * 0.55 + wk * fk[0] + wp * fp[0] + wx * fx[0]) / (wn + wk + wp + wx)) < 1e-12, f"ProphetX's live book: a fourth one, by the same rule ({got[0]:.4f})")
ok(scan.two_books(dict(nv3), None, None, 0.04, 0.05, None, kname="prophetx", more=[("prophetx", 0.55, 0.56, 250)])[3] == "both",
   "a ProphetX board: its row's price out, its live book in")
import scan_prophetx  # noqa: E402
pxrows = [{"line": 4.5, "over": "ov", "market": "m", "po": 0.55, "pu": 0.50}]
ok(scan_prophetx.pick_leg("ast", pxrows, [], [], 0.04, "Payton Pritchard") is None,
   "the ProphetX NBA board: a line only ProphetX prices has no leg (its own offers were the fallback)")
# (Novig's row with its volume, as novig.quote has it: the leg is picked by scan_kalshi.pick_leg's rule since 12-8, which
# reads his main line off Novig's rows, scan.main_line)
pxl = scan_prophetx.pick_leg("ast", pxrows, [dict(nv3, line=4.5, ids={"over": "o"}, volume=100)], [], 0.04, "Payton Pritchard")
ok(pxl and pxl["src"] == "novig" and pxl["p"] == 0.55,
   "and with Novig's book on the line, Novig's")
# The step down (Max, 12-8, said yes to ProphetX stepping to the next line down as Kalshi does): Pritchard's main line 4.5 with
# Novig's book on it too wide to price and no Kalshi milestone there, 3.5 tight. The leg is 4+ AST at 3.5's own fair value.
pxr2 = [{"line": 3.5, "over": "o35", "under": "u35", "market": "m", "po": None, "pu": None},
        {"line": 4.5, "over": "o45", "under": "u45", "market": "m", "po": None, "pu": None}]
nv35 = dict(nv3, line=3.5, fo=0.66, fu=0.32, bid=0.65, ask=0.67, ids={"over": "n35"}, volume=100)
nv45 = dict(nv3, line=4.5, spread=0.08, fo=0.47, fu=0.45, bid=0.43, ask=0.51, ids={"over": "n45"}, volume=100)
step = scan_prophetx.pick_leg("ast", pxr2, [dict(nv35), dict(nv45)], [], 0.04, "Payton Pritchard", 0.30, 0.85)
ok(step and step["line"] == 3.5 and step["id"] == "o35" and step["p"] == scan.two_books(dict(nv35), None, None, 0.04, who=("Payton Pritchard", "ast", 3.5))[0],
   f"ProphetX NBA: main line 4.5 unpriced, the leg steps down to 3.5 at 3.5's own fair value ({step and step['p']})")
ok(scan_prophetx.pick_leg("ast", pxr2, [dict(nv35), dict(nv45)], [], 0.04, "Payton Pritchard", 0.30, 0.60) is None,
   "and not past --hi: a lower line over the board's top is no leg")
ok(scan_prophetx.pick_leg("pra", pxr2, [dict(nv35), dict(nv45)], [], 0.04, "Payton Pritchard", 0.30, 0.85) is None,
   "a combined stat does not step, as Kalshi does not shift one")
ok(scan_kalshi.pick_leg("ast", [{"line": 3.5, "bid": None, "ask": None, "ticker": "o35", "event": None},
                                {"line": 4.5, "bid": None, "ask": None, "ticker": "o45", "event": None}],
                        [dict(nv35), dict(nv45)], argparse.Namespace(max_spread=0.04, kalshi_spread=None, lo=0.3, hi=0.85)) is None,
   "scan_kalshi.pick_leg without down (Kalshi's and Polymarket's boards): no step, as before")
scan_prophetx.TICK["T"] = {"yes": "y", "no": "n", "market": "m", "oy": 1, "on": 2, "ly": 4.5, "ln": 4.5}
ok(scan_prophetx.px_leg({"stat": "rec", "line": 4.5, "src": "kalshi", "id": "T"})["src"] == "kalshi"
   and scan_prophetx.px_leg({"stat": "cover", "line": -3.5, "src": "kalshi", "id": "T"})["src"] == "kalshi",
   "ProphetX NFL: a leg's src is the book that priced it (\"kalshi\" is Kalshi's book, on a prop and a game line: ProphetX's row prices neither: its live book is named itself)")
pxk = [{"line": 4.5, "bid": 0.50, "ask": 0.51, "size": None, "ticker": "T", "event": "E", "who": ("Isaiah Likely", "rec", 4.5),
        "book": "prophetx", "sport": "nfl"}]
ok(scan_kalshi.pick_leg("rec", pxk, [], a) is None, "ProphetX NFL through scan_kalshi.pick_leg: its row's list price prices nothing")

# 5e. `more` off the live feeds' files: Kalshi's beside a Polymarket board's book
MT = [time.time_ns()]


def write(name, d):
    path = os.path.join(LIVE, name)
    with open(path + ".tmp", "w") as f:
        json.dump(d, f)
    os.replace(path + ".tmp", path)
    MT[0] += 10_000_000   # a new mtime each write, however quick (live_books reads a file again when it changed)
    os.utime(path, ns=(MT[0], MT[0]))


def feed(src, m, props, at=None, state="live", gen=1):
    write(f"{src}_live_index.{gen}.json", {"gen": gen, "props": props, "starts": {}})
    write(f"{src}_live.json", {"book": src, "gen": gen, "index": f"{src}_live_index.{gen}.json", "at": time.time() if at is None else at,
                               "state": state, "why": None, "n": len(m), "m": m})


ok(live_books.book("kalshi", "KXNBAPTS-X-21") is None and live_books.find("kalshi", "nba", "Jalen Duren", "pts", 20.5) is None,
   "no feed files: no book")
feed("kalshi", {"KXNBAPTS-X-21": [0.56, 0.57, 800, 1]}, {"nba": {"jalenduren": {"pts": {"20.5": "KXNBAPTS-X-21"}}}})
ok(live_books.find("kalshi", "nba", "Jalen Duren", "pts", 20.5) == ("KXNBAPTS-X-21", 0.56, 0.57, 800.0), "live_books.find on the index")
nvd = dict(nv3, line=20.5, who=("Jalen Duren", "pts", 20.5))
auto = scan.two_books(dict(nvd), *p3[:2], 0.04, 0.05, p3[2], kname="polymarket", sport="nba")
hand = scan.two_books(dict(nvd), *p3[:2], 0.04, 0.05, p3[2], kname="polymarket", more=[("kalshi", 0.56, 0.57, 800)])
ok(auto == hand and auto[3] == "both", f"Kalshi's book off its feed, as if handed in ({auto})")
ok(scan.two_books(dict(nvd), *p3[:2], 0.04, 0.05, p3[2], kname="polymarket") != auto, "(no sport: the feed isn't asked)")
ok(live_books.status("kalshi") is None, "no status file: status None")
write("kalshi_live_status.json", {"book": "kalshi", "state": "live", "gen": 1})
ok((live_books.status("kalshi") or {}).get("state") == "live", "live_books.status reads the status file")

# 5f. a stale feed, or one that is down, or BOOK_LIVE=0: left out
no_feed = scan.two_books(dict(nvd), *p3[:2], 0.04, 0.05, p3[2], kname="polymarket", more=[])
feed("kalshi", {"KXNBAPTS-X-21": [0.56, 0.57, 800, 1]}, {"nba": {"jalenduren": {"pts": {"20.5": "KXNBAPTS-X-21"}}}}, at=time.time() - 30)
ok(scan.two_books(dict(nvd), *p3[:2], 0.04, 0.05, p3[2], kname="polymarket", sport="nba") == no_feed, "a feed 30 s old: left out")
feed("kalshi", {"KXNBAPTS-X-21": [0.56, 0.57, 800, 1]}, {"nba": {"jalenduren": {"pts": {"20.5": "KXNBAPTS-X-21"}}}}, at=time.time() * 1000 - 30000)
ok(live_books.book("kalshi", "KXNBAPTS-X-21") is None, "(and one 30 s old written in milliseconds)")
feed("kalshi", {"KXNBAPTS-X-21": [0.56, 0.57, 800, 1]}, {"nba": {"jalenduren": {"pts": {"20.5": "KXNBAPTS-X-21"}}}}, state="down")
ok(scan.two_books(dict(nvd), *p3[:2], 0.04, 0.05, p3[2], kname="polymarket", sport="nba") == no_feed, "a feed that is down: left out")
feed("kalshi", {"KXNBAPTS-X-21": [0.56, 0.57, 800, 1]}, {"nba": {"jalenduren": {"pts": {"20.5": "KXNBAPTS-X-21"}}}})
os.environ["BOOK_LIVE"] = "0"
ok(scan.two_books(dict(nvd), *p3[:2], 0.04, 0.05, p3[2], kname="polymarket", sport="nba") == no_feed, "BOOK_LIVE=0: left out")
os.environ.pop("BOOK_LIVE")
ok(scan.two_books(dict(nvd), *p3[:2], 0.04, 0.05, p3[2], kname="polymarket", sport="nba") == auto, "fresh again: taken")

# 5g. NHL names through NHL_ALIAS: Kalshi's "Nicholas Paul" is Novig's "Nick Paul"; Novig's "Tim Stuetzle", Kalshi's "Tim Stutzle"
feed("kalshi", {"KXNHLGOAL-A": [0.30, 0.31, 900, 1], "KXNHLPTS-B": [0.50, 0.52, 600, 1]},
     {"nhl": {"nicholaspaul": {"g": {"0.5": "KXNHLGOAL-A"}}, "timstutzle": {"pts": {"0.5": "KXNHLPTS-B"}}}}, gen=2)
ok((live_books.find("kalshi", "nhl", "Nick Paul", "g", 0.5) or [None])[0] == "KXNHLGOAL-A", "find: Novig's Nick Paul is Kalshi's Nicholas Paul")
ok((live_books.find("kalshi", "nhl", "Tim Stuetzle", "pts", 0.5) or [None])[0] == "KXNHLPTS-B", "find: Novig's Tim Stuetzle is Kalshi's Tim Stutzle")
ok(live_books.find("kalshi", "nba", "Nick Paul", "g", 0.5) is None, "(the NBA's index is another)")

# 5h. a Kalshi board leg and a Polymarket board leg on one line, both books live: one fair value
ka_ = argparse.Namespace(max_spread=0.04, kalshi_spread=0.05, lo=0.03, hi=0.97, league="nba")
feed("kalshi", {"KXNBAPTS-X-21": [0.56, 0.57, 800, 1]}, {"nba": {"jalenduren": {"pts": {"20.5": "KXNBAPTS-X-21"}}}}, gen=3)
feed("polymarket", {"aec-nba-det-pts-21": [0.55, 0.57, 2000, 1]}, {"nba": {"jalenduren": {"pts": {"20.5": "aec-nba-det-pts-21"}}}}, gen=3)
nvrow = dict(nv3, line=20.5, who=("Jalen Duren", "pts", 20.5), ids={"over": "o", "under": "u"}, volume=1)
kk = {"line": 20.5, "bid": 0.56, "ask": 0.57, "size": 800, "ticker": "KXNBAPTS-X-21", "event": "E", "who": ("Jalen Duren", "pts", 20.5),
      "book": "kalshi", "sport": "nba"}
pk = {"line": 20.5, "bid": 0.55, "ask": 0.57, "size": 2000, "ticker": "aec-nba-det-pts-21", "event": "E", "who": ("Jalen Duren", "pts", 20.5),
      "book": "polymarket", "sport": "nba"}
Lk = scan_kalshi.pick_leg("pts", [kk], [dict(nvrow)], ka_)
Lp = scan_kalshi.pick_leg("pts", [pk], [dict(nvrow)], ka_)
ok(Lk and Lp and Lk["p"] == Lp["p"] and Lk["no"] == Lp["no"] and Lk["src"] == Lp["src"] == "both",
   f"the Kalshi board's leg and the Polymarket board's: one fair value ({Lk and Lk['p']}, {Lp and Lp['p']})")
ok(abs(Lk["p"] - a3[0]) < 1e-12, "and it is the three books' average")
saved_k = scan_kalshi.BOOK_OF_EV
scan_kalshi.BOOK_OF_EV = "polymarket"   # the Polymarket pass: a milestone with no "book" is this pass's
Lp2 = scan_kalshi.pick_leg("pts", [dict(pk, book=None)], [dict(nvrow)], ka_)
scan_kalshi.BOOK_OF_EV = saved_k
ok(Lp2["p"] == Lk["p"], "a milestone with no book named is the pass's (BOOK_OF_EV)")
# the Polymarket refresh (reprice) reads its own book off the feed: no REST read
saved = (pm.market, pm.firm, pm.novig.fetch, pm.novig.ladder, pm.sgp.load, pm.holdable)
try:
    pm.market = pm.firm = lambda *x, **k: (_ for _ in ()).throw(AssertionError("a REST read with the feed fresh"))
    pm.novig.fetch = lambda *x, **k: []
    pm.novig.ladder = lambda markets, name: (name, {"pts": [dict(nvrow)]})
    pm.sgp.load = lambda: ({}, {"Jalen Duren": {"name": "Jalen Duren"}})
    pm.holdable = lambda c: False
    pc = {"player": "Jalen Duren", "kind": "over", "r": 0.2, "j": sgp.joint(0.2, 0.4, 0.5),
          "legs": [{"stat": "pts", "line": 20.5, "p": 0.4, "id": "aec-nba-det-pts-21"}, {"stat": "pts", "line": 20.5, "p": 0.4, "id": "aec-nba-det-pts-21"}]}
    ok(pm.reprice(pc, ka_) is None and pc["legs"][0]["p"] == Lk["p"] and pc["legs"][0]["src"] == "both",
       "Polymarket's refresh: its book off the feed, Kalshi's beside it, the pass's fair value")
finally:
    pm.market, pm.firm, pm.novig.fetch, pm.novig.ladder, pm.sgp.load, pm.holdable = saved
# Kalshi's refresh (both_books) on the same line: the same fair value
saved = (scan_kalshi.novig.fetch, scan_kalshi.novig.ladder)
try:
    scan_kalshi.novig.fetch = lambda *x, **k: []
    scan_kalshi.novig.ladder = lambda markets, name: (name, {"pts": [dict(nvrow)]})
    km = {"yes_sub_title": "Jalen Duren: 21+", "yes_bid_dollars": "0.40", "yes_ask_dollars": "0.60", "yes_bid_size_fp": "1", "yes_ask_size_fp": "1"}
    bb = scan_kalshi.both_books({}, 0, {"stat": "pts", "line": 20.5, "id": "KXNBAPTS-X-21"}, km, 0.40, 0.60, ka_, {})
    ok(bb[0] == Lk["p"] and bb[2] == "both", "Kalshi's refresh: its book off the feed (not the REST 40 / 60), the pass's fair value")
finally:
    scan_kalshi.novig.fetch, scan_kalshi.novig.ladder = saved
# the Novig board's refresh (refair): Kalshi's book off the feed, no REST call; Polymarket's beside it
mr = mk("o9", "u9", 0.54, 0.44, qo=300, qu=300, strike=20.5, name="Jalen Duren 20.5 POINTS")
mr["marketType"] = "POINTS"
saved = (scan_kalshi.call, scan.novig.player_name)
try:
    scan_kalshi.call = lambda *x, **k: (_ for _ in ()).throw(AssertionError("a REST read with the feed fresh"))
    scan.novig.player_name = lambda m: "Jalen Duren"
    c = {"legs": [{"id": "o9", "stat": "pts", "line": 20.5, "p": 0.5, "width": 0.03, "kal": "KXNBAPTS-X-21"},
                  {"id": "o9", "stat": "pts", "line": 20.5, "p": 0.5, "width": 0.03}], "j": sgp.joint(0.2, 0.5, 0.5)}
    ok(scan.refair(c, "nba", 0.04, {"o9": (mr, 0)}) is None, "refair ran off the feeds")
    t9 = scan.two_way(mr)
    nvq = {"spread": t9["spread"], "fo": t9["p"][0], "fu": t9["p"][1], "qty": 300, "bid": 0.54, "ask": 0.56}
    w9 = scan.two_books(dict(nvq), 0.56, 0.57, 0.04, ksize=800, who=("Jalen Duren", "pts", 20.5), more=[("polymarket", 0.55, 0.57, 2000)])
    ok(abs(c["legs"][0]["p"] - w9[0]) < 1e-12, "the refresh: Novig's, Kalshi's and Polymarket's books")
    ok(abs(c["legs"][1]["p"] - w9[0]) < 1e-12, "a line Kalshi didn't list on the pass: the feeds' books too")
finally:
    scan_kalshi.call, scan.novig.player_name = saved
# kalshi_blend: a line only Polymarket's feed has is priced again; with no feed it stays Novig's
scan.KALSHI["props"] = {}
rowb = dict(nvrow)
scan.kalshi_blend("Jalen Duren", {"pts": [rowb]}, 0.04)
ok(rowb["src"] == "both" and "kal" not in rowb, "the Novig board: Polymarket's feed beside Novig's book, no Kalshi line")
for f in os.listdir(LIVE):
    os.remove(os.path.join(LIVE, f))
rowc = dict(nvrow)
scan.kalshi_blend("Jalen Duren", {"pts": [rowc]}, 0.04)
ok(rowc == nvrow, "no feed: the row is Novig's as it was")
os.rmdir(LIVE)

# 6. A game line's fair value: one function every scanner calls (book_util.line_fair; Max, 12-8: "make one. yes",
#    "One app. One rule"). Each book devigged worst case, each side its own; Novig's inside --max-spread (4c), an
#    exchange's inside --kalshi-spread (5c); weighed by size over width as a prop is (12-9, below);
#    ProphetX's counts off its live feed (a size known; 12-24). Then each scanner's own way in gives the same number for the same books.
import book  # noqa: E402
import book_util  # noqa: E402
import builds  # noqa: E402
import game_lines  # noqa: E402

LF = book_util.line_fair
dw = sgp.devig_worst
NV, KA, PM = ("novig", 0.48, 0.50), ("kalshi", 0.47, 0.50), ("polymarket", 0.49, 0.51)   # 2c, 3c, 2c wide

got = LF([NV], 0.04, 0.05)
ok(got == (dw(0.50, 0.52)[0], dw(0.50, 0.52)[1], 0.50 - 0.48, "novig"), f"only Novig lists it: Novig's book alone ({got})")
mk = {"description": "X", "strike": 1.5, "volume": 1, "outcomes": [{"outcomeId": "y", "name": "Over 1.5", "bid": {"price": "0.48"}},
                                                                    {"outcomeId": "n", "name": "Under 1.5", "bid": {"price": "0.50"}}]}
t = scan.two_way(mk)
ok(t["p"] == got[:2] and scan.nv_side(t, 0) == NV + (None,), "scan.two_way (every Novig board's read of a line) is the same function on Novig's book")
ok(LF([scan.nv_side(t, 1)], 0.04, 0.05)[:2] == got[1::-1], "Novig's other outcome: the same two numbers the other way round")
# The rule is a prop's since 12-9 (book_util.depth_fair; Max: "The FV should be the same way. Everywhere should but
# soccer. Liquidity levels. Etc."): each book that is tight, weighed by what is on its thinner side (to 500) over its
# width; an exchange book of no known size is left out beside Novig's or a deep one (one under 500 was too, until 12-9).
got = LF([("novig", 0.45, 0.50), ("kalshi", 0.49, 0.50)], 0.04, 0.05)
ok(got is not None and got[3] == "kalshi" and got[0] == dw(0.50, 0.51)[0],
   f"two list it, Novig's 5c (over its 4c): Kalshi's alone, of any size ({got})")
got = LF([("novig", 0.47, 0.50), ("kalshi", 0.49, 0.50)], 0.04, 0.05)
ok(got[3] == "novig" and got[0] == dw(0.50, 0.53)[0], "Novig tight, Kalshi's size not known: Kalshi's is thin and left out, however tight")
got = LF([("novig", 0.47, 0.50), ("kalshi", 0.49, 0.50, 20)], 0.04, 0.05)
wn20, wk20 = 1 / 0.03, 20 / 500 / 0.01
ok(got[3] == "novig" and abs(got[0] - (wn20 * dw(0.50, 0.53)[0] + wk20 * dw(0.50, 0.51)[0]) / (wn20 + wk20)) < 1e-12,
   "Novig tight, 20 contracts on Kalshi's: counted at 20 / 500 of a full book (12-9), Novig still the src at over 0.8")
W = lambda *bs: sum(w * f for w, f in bs) / sum(w for w, _ in bs)   # noqa: E731
got = LF([NV, KA + (500,)], 0.04, 0.05)
ok(got[3] == "both" and abs(got[0] - W((1 / 0.02, dw(0.50, 0.52)[0]), (1 / 0.03, dw(0.50, 0.53)[0]))) < 1e-12 and abs(got[2] - 0.03) < 1e-12,
   f"Novig 2c and a deep Kalshi 3c: the two by 1 / width; the width the wider ({got})")
got = LF([NV, KA + (250,)], 0.04, 0.05)
ok(got[3] == "both" and abs(got[0] - W((1 / 0.02, dw(0.50, 0.52)[0]), (0.5 / 0.03, dw(0.50, 0.53)[0]))) < 1e-12,
   f"250 on Kalshi's (under 500): counted at half a full book's weight (12-9; it was left out) ({got})")
got = LF([NV + (100,), KA + (500,)], 0.04, 0.05)
ok(abs(got[0] - W((0.2 / 0.02, dw(0.50, 0.52)[0]), (1 / 0.03, dw(0.50, 0.53)[0]))) < 1e-12, "100 on Novig's book: a fifth of its weight")
names = []
got = LF([NV, KA + (800,), PM + (1000,), ("polymarket", 0.10, 0.90, 1000)], 0.04, 0.05, names)
want = W((1 / 0.02, dw(0.50, 0.52)[0]), (1 / 0.03, dw(0.50, 0.53)[0]), (1 / 0.02, dw(0.51, 0.51)[0]))
ok(abs(got[0] - want) < 1e-12 and sorted(names) == ["kalshi", "novig", "polymarket"], f"three list it, all deep: the three by 1 / width ({got}, {names})")
got = LF([("novig", 0.49, 0.50), KA + (800,), PM], 0.04, 0.05, names)
ok(got[3] == "both" and names == ["novig", "kalshi"], f"three list it, Polymarket's size not known: Novig's and Kalshi's ({names})")
got = LF([KA + (5,), PM + (9,)], 0.04, 0.05, names)
ok(got[3] == "polymarket" and names == ["polymarket"] and got[0] == dw(0.51, 0.51)[0], "two thin exchange books and no Novig: the tighter alone")
got = LF([("novig", 0.30, 0.44), ("kalshi", 0.49, 0.50, 5)], 0.04, 0.05)
ok(got[3] == "kalshi" and got[0] == 0.44, "a thin exchange book alone is held inside Novig's bid and ask, however wide Novig's is")
# a prop's rule gives the same number for the same books (scan.two_books)
row = {"fo": dw(0.50, 0.52)[0], "fu": dw(0.50, 0.52)[1], "spread": 0.02, "bid": 0.48, "ask": 0.50, "qty": 100}
tb = scan.two_books(row, 0.47, 0.50, 0.04, 0.05, 500, more=[("polymarket", 0.49, 0.51, 1000)])
got = LF([NV + (100,), KA + (500,), PM + (1000,)], 0.04, 0.05)
ok(tb[3] == got[3] and all(abs(x - y) < 1e-12 for x, y in zip(tb[:3], got[:3])), f"a prop (scan.two_books) and a game line (line_fair) on the same three books: one number ({got[0]:.6f})")
ok(LF([("prophetx", 0.49, 0.50)], 0.04, 0.05) is None and LF([("prophetx", 0.49, 0.50), NV], 0.04, 0.05)[3] == "novig",
   "ProphetX's price off a list (no size) prices no game line, as on a prop")
got = []
f = LF([NV + (100,), KA + (500,), PM + (1000,), ("prophetx", 0.49, 0.50, 1000)], 0.04, 0.05, got)
ok(got == ["novig", "kalshi", "polymarket", "prophetx"] and f[0] != LF([NV + (100,), KA + (500,), PM + (1000,)], 0.04, 0.05)[0], "ProphetX's live book counts beside the three (12-24)")
ok(LF([("novig", 0.40, 0.45), ("kalshi", 0.40, 0.46), None], 0.04, 0.05) is None, "no book tight (5c Novig, 6c Kalshi): no fair value")
y, nn = LF([KA], 0.04, 0.05), LF([("kalshi",) + book_util.line_no(0.47, 0.50)], 0.04, 0.05)
ok(nn[0] == y[1] and nn[1] == y[0], "a No leg (line_no): the No's own worst-case fair value, not 1 - the Yes")

# each scanner's way in, the same books: the same number
KA5, PM5 = KA + (500,), PM + (500,)   # each with 500 on its thinner side: deep, so it counts beside Novig's
want = LF([NV, KA5], 0.04, 0.05)
r = {"bid": 0.47, "ask": 0.50, "size": 500}
builds.line_price(r, (NV, "nv-y", "nv-n"), None, a)
ok((r["p"], r["width"], r["src"], r["nv"]) == (want[0], want[2], want[3], ("nv-y", "nv-n")) and r["q"] == min(want[1], 1 - want[0]),
   "builds.line_price (nfl_games, nhl_games, nbaline_candidates: Kalshi's, Polymarket's and ProphetX's boards)")
was = builds.BOOK
try:
    builds.BOOK = book.Book("prophetx").at(scan_kalshi)
    r = {"bid": 0.49, "ask": 0.50}
    builds.line_price(r, (NV, "nv-y", "nv-n"), None, a)
    ok(r["src"] == "novig" and r["p"] == LF([NV], 0.04, 0.05)[0], "a ProphetX board's own row (a list's price): not a source (Novig's alone)")
    r = {"bid": 0.49, "ask": 0.50}
    builds.line_price(r, (NV, "nv-y", "nv-n"), None, a, ([("prophetx", 0.49, 0.50, 800)], {"prophetx": {"id": "x", "yes": True}}))
    ok(r["p"] == LF([NV, ("prophetx", 0.49, 0.50, 800)], 0.04, 0.05)[0] and r["ex"]["prophetx"]["id"] == "x", "and its live book is one, its market on the row")
finally:
    builds.BOOK = was
q = builds.q1_price(a, ("kalshi", "polymarket"), {"bid": 0.47, "ask": 0.50, "size": 500}, {"bid": 0.49, "ask": 0.51, "size": 500}, True)
ok(q[0] == LF([KA5, PM5], 0.04, 0.05)[0] and abs(q[1] - 0.03) < 1e-12 and q[2] == "both", f"builds.q1_price (the NFL quarters and halves): the same function ({q})")
nv = {"p": dw(0.50, 0.52), "spread": 0.02, "bid": 0.48, "ask": 0.50}
cs = game_lines.cands("tt", "DAL", "SAS", 108.5, "over")
f = game_lines.price(cs, nv, {"kalshi": {("tt", "DAL", 108.5): {"bid": 0.47, "ask": 0.50, "size": 500}},
                              "prophetx": {("tt", "DAL", 108.5): {"bid": 0.495, "ask": 0.50}}}, 0.04)
ok(f["p"] == want[0] and f["src"] == "novig+kalshi", f"game_lines.price (every book's NBA game lines): the same function, ProphetX's not in it with its feed down ({f['src']})")
memo = {("outcomes", "NFL"): {"y": (mk, 0)}}
lb = scan_kalshi.line_books({"nv": "y"}, 0.47, 0.50, a, memo, size=500)
ok(lb == (want[0], want[2], want[3]), f"scan_kalshi.line_books (Kalshi's and Polymarket's ↻ and Bet): the same function ({lb})")
lb = scan_kalshi.line_books({"nv": "n"}, 0.50, 0.53, a, {("outcomes", "NFL"): {"n": (mk, 1)}}, yes=False, name="polymarket", size=500)
ok(lb[0] == LF([scan.nv_side(t, 1), ("polymarket", 0.47, 0.50, 500)], 0.04, 0.05)[0], "... a No leg on Polymarket's: the No's own books")

print(f"leg_fair_check.py: {n} checks · PASS")

