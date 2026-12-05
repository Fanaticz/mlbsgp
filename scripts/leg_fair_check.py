#!/usr/bin/env python3
"""One rule a leg (12-5; Max: "We should be pretty tight on how we are calcing FV of individual legs"). No network:
the sportsbooks off (SHARP_BLEND=0), Novig's ladder stood in for. Prints PASS.

  1. A Kalshi Under (a No leg) is the Under's own worst-case fair value off the books (scan_kalshi.pick_leg's
     L["no"], no_p), not 1 - the Over; the refresh's (both_books) too.
  2. Polymarket's NFL refresh reads a prop leg off scan.two_books (nfl_two_books), the pass's rule, a sold leg
     (an Under) at the Under's own fair value; a teammate's leg named by last name is left as it was.
  3. The Novig NFL board's legs weigh Kalshi's book on the same line (scan.kalshi_blend, nfl=True), as the Kalshi
     NFL board's do.
  4. "Make it all tight under the hood" (12-5), every sport: the Novig board's refresh weighs Novig's book by its
     depth as the pass does, and keeps the sportsbooks where Kalshi isn't read; kalshi_blend keeps the two books'
     average when Kalshi has under a fifth of the weight; a game line's No leg is its own devig on the pass; a game
     line and a college leg are read again off Novig on Kalshi's and Polymarket's refresh (line_books,
     college_again); Polymarket's NBA refresh prices a sold leg as the Under; Kalshi's NFL / NHL refresh reads a
     prop off Novig when Kalshi's book is wide (novig_leg); an NHL name goes through NHL_ALIAS (nhl_ladder).
"""
import argparse
import os
import sys

os.environ["SHARP_BLEND"] = "0"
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
ok(abs(alone[4] - fu) < 1e-12 and abs(alone[0] - fo) < 1e-12, "the refresh's Kalshi-alone No is the Under's own worst case")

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
    # Kalshi unread: Novig's book with the sportsbooks (sharp.blend), not Novig's raw price
    import sharp
    real_blend, seen = sharp.blend, []
    sharp.blend = lambda fo, fu, *who: (seen.append(who) or (fo, fu, None))
    scan_kalshi.call = lambda *x, **k: (500, {})
    c["legs"][0].update(p=0.5, width=0.03)
    scan.refair(c, "nfl", 0.04, where)
    sharp.blend = real_blend
    ok(("Isaiah Likely", "rec", 4.5) in seen, "Kalshi unread: the sportsbooks are still asked about the line")
finally:
    scan_kalshi.call = real_call

# 4b. kalshi_blend keeps the two books' average where Kalshi has under a fifth of the weight ("novig")
scan.KALSHI["nfl"] = {"isaiahlikely": {"stats": {"rec": [{"line": 4.5, "bid": 0.53, "ask": 0.58, "size": 500, "ticker": "KXNFLREC-X-5"}]}}}
row = {"line": 4.5, "fo": 0.6, "fu": 0.39, "xo": 0.6, "xu": 0.39, "spread": 0.01, "bid": 0.595, "ask": 0.605, "qty": 900, "volume": 1,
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
    got = scan_kalshi.line_books({"stat": "over", "line": 44.5, "nv": "un"}, 0.50, 0.52, a, {}, yes=False)
    ok(got[2] == "both" and abs(got[0] - (t["p"][1] + sgp.devig_worst(0.52, 0.50)[1]) / 2) < 1e-12, "within a cent: the two books' average")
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
try:
    scan_kalshi.novig.fetch = lambda *x, **k: []
    scan_kalshi.novig.ladder = lambda markets, name: (name, {"rec": [dict(nv, who=None)]})
    km = {"yes_sub_title": "Isaiah Likely: 5+", "yes_bid_dollars": "0.40", "yes_ask_dollars": "0.60", "yes_bid_size_fp": "10", "yes_ask_size_fp": "10"}
    kl = {"stat": "rec", "line": 4.5, "yes": True, "p": 0.5, "text": "5+ receptions", "id": "K", "event": "E"}
    ok(scan_kalshi.novig_leg({"player": "Isaiah Likely", "legs": [kl]}, 0, kl, km, a, {}) is None and kl["src"] == "novig"
       and abs(kl["p"] - scan.two_books(dict(nv, who=None), 0.40, 0.60, a.max_spread, a.kalshi_spread, 10)[0]) < 1e-12,
       "an NFL prop is read off Novig's book where Kalshi's is wide")
finally:
    scan_kalshi.novig.fetch, scan_kalshi.novig.ladder = saved

# 4h. NHL_ALIAS between the sites' spellings (nhl_ladder)
saved = (scan.novig.ladder, scan.novig.player_name)
try:
    scan.novig.player_name = lambda m: m["who"]
    scan.novig.ladder = lambda markets, name: (name, {"g": ["row"]}) if name == "Nick Paul" else (None, {})
    ok(scan.nhl_ladder([{"who": "Nick Paul"}, {"who": "Brayden Point"}], "Nicholas Paul")[0] == "Nick Paul", "Kalshi's Nicholas Paul is Novig's Nick Paul")
finally:
    scan.novig.ladder, scan.novig.player_name = saved

print(f"leg_fair_check.py: {n} checks · PASS")
