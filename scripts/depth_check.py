#!/usr/bin/env python3
"""A leg priced off each side of its book walked to $1,000 (depth.py; Max, 12-10: "But a big wall sitting at under? We
are counting that."). No network, no key. Ends on "ALL DEPTH CHECKS PASS".

  - depth.walk / two_sided on the two books Max sent (Hunter Henry 23+ receiving yards, Isaiah Joe 3+ threes)
  - LEG_DEPTH_USD=0 is the top of the book, as before
  - Novig's feed on the book channel: a snapshot and its deltas (add, update, remove) kept as orders, the file's
    bbo-shaped best bids and its levels; novig.quote priced off the levels, its spread the top's
  - Kalshi's and Polymarket's feed rows: [bid, ask, size, changed, top bid, top ask]; live_books.book makes the Px again
  - the 5c rule read off the top: a book 3.5c wide at its top and 15c at $1,000 still counts (scan.two_books,
    book_util.line_fair), priced at the walk
"""
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SK = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SK)
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
os.environ.pop("LEG_DEPTH_USD", None)
os.environ["LEG_DEPTH_NEAR"] = "0"   # the walk's price as far as its reach, 15c, as until 12-22; the 3c price is the last part
os.environ["NOVIG_LIVE"] = "0"
os.environ["BOOK_LIVE"] = "0"

import depth  # noqa: E402
import sgp  # noqa: E402

BAD = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        BAD.append(what)


def near(a, b, tol=0.0006):
    return a is not None and b is not None and abs(a - b) <= tol


def bids_of(col):
    """A column of Novig's app ([(taker's price, dollars)]) as the resting bids on the other outcome."""
    return [(1 - p, d / p) for p, d in col]


# --- the walk
HH_YES = [(0.52, 3070)]
HH_NO = [(0.485, 10), (0.50, 799), (0.505, 252)]
b, a, s = depth.two_sided(bids_of(HH_NO), bids_of(HH_YES))
ok(near(1 - b, 0.50084, 0.0002) and near(a, 0.52), f"Hunter Henry: the No walked to $1,000 is 50.1% ($10 at 48.5, $799 at 50.0, $191 at 50.5): {1 - b:.4f}")
fo = sgp.devig_worst(a, 1 - b)[0]
ok(near(fo, 0.5094, 0.001) and sgp.american(fo) in (-104, -103), f"... and the Over's fair -104, not -107 ({fo:.4f}, {sgp.american(fo)})")
ok(near(depth.top(b), 0.515) and near(depth.top(a), 0.52) and near(depth.width(b, a), 0.005), "... the top stays on the prices (.top), the width read off it (0.5c)")

IJ_YES = [(.655, 237), (.66, 1), (.67, 6), (.72, 720), (.725, 906), (.785, 86), (.79, 3)]
IJ_NO = [(.38, 38), (.385, 38), (.39, 17), (.445, 445), (.45, 127), (.47, 133), (.50, 55), (.505, 51)]
b, a, s = depth.two_sided(bids_of(IJ_NO), bids_of(IJ_YES))
ok(near(a, 0.7044, 0.0002), f"Isaiah Joe: the Yes walked to $1,000 is 70.4% ($237 at 65.5 ... $36 of the $906 at 72.5): {a:.4f}")
ok(near(1 - b, 0.4498, 0.0002), f"... the No has $904 in all, under $1,000: all of it, 45.0% ({1 - b:.4f})")
ok(near(depth.width(b, a), 0.035) and a - b > 0.15, f"... 3.5c wide at the top, {a - b:.3f} at $1,000")
fo = sgp.devig_worst(a, 1 - b)[0]
ok(near(fo, 0.6103, 0.001), f"... the Yes's fair 61.0% (-156), not 63.3% (-172): {fo:.4f}")

os.environ["LEG_DEPTH_USD"] = "0"
b0, a0, s0 = depth.two_sided(bids_of(IJ_NO), bids_of(IJ_YES))
ok(near(b0, 0.62) and near(a0, 0.655) and near(s0, min(38 / .38, 237 / .655), 0.01), "LEG_DEPTH_USD=0: the top of the book and the contracts at it, as before")
os.environ.pop("LEG_DEPTH_USD")
ok(depth.two_sided([], [(0.4, 10)])[:3] == (0.0, 0.6, None), "an empty side: bid 0.0, size None")
lv = depth.levels_to(bids_of(HH_NO))
ok(len(lv) == 3 and lv[0][0] > lv[1][0], f"levels_to keeps the levels the walk takes, best first ({len(lv)})")
fb, fa = depth.flip(b, a)
ok(near(fb, 1 - a) and near(depth.top(fb), 1 - 0.655) and near(depth.width(fb, fa), 0.035), "flip: the No's bid and ask, each top turned round too")

# --- Polymarket's book
md = {"bids": [{"px": {"value": "0.55"}, "qty": "5"}, {"px": {"value": "0.54"}, "qty": "3000"}],
      "offers": [{"px": {"value": "0.57"}, "qty": "100"}, {"px": {"value": "0.60"}, "qty": "3000"}]}
b, a, s = depth.poly(md, 10)
ok(near(depth.top(b), 0.54) and near(b, 0.54) and near(depth.top(a), 0.57) and 0.57 < a < 0.60, f"Polymarket: dust out, the offers walked as No bids ({b}, {a})")

# --- Novig's feed on the book channel
import novig_live  # noqa: E402
import novig  # noqa: E402

ok(novig_live.channel() == "book" and novig_live.cost() == 16, "Novig's feed subscribes the book channel (16 tokens a market)")
os.environ["NOVIG_BOOK"] = "0"
ok(novig_live.channel() == "bbo" and novig_live.cost() == 8, "NOVIG_BOOK=0: bbo, as before")
os.environ.pop("NOVIG_BOOK")

ok(near(depth.novig_qty(4900), 49.0) and near(depth.novig_qty("4900") * 0.46, 22.54) and depth.novig_qty(None) is None,
   "Novig's qty in cents of payout: 4900 at an Over bid of 0.54 is 49 contracts, $22.54 to take the Under")
os.environ["NOVIG_QTY_UNIT"] = "1"
ok(depth.novig_qty(4900) == 4900, "NOVIG_QTY_UNIT=1: read as contracts, as before")
os.environ.pop("NOVIG_QTY_UNIT")
d = tempfile.mkdtemp()
# (the wire's qty is in cents of payout: depth.novig_qty)
F = novig_live.Feed("k", None, ["NBA"], d)
OV, UN = "o-over", "o-under"
F.items["M1"] = {"marketId": "M1"}
F.apply_snapshot({"M1": {"book": {"seq": 5, "orders": {
    OV: [{"orderId": "a", "price": "0.515", "qty": 100 * 10 / .485}],
    UN: [{"orderId": "b", "price": "0.48", "qty": 100 * 3070 / .52}]}}, "lifecycle": {"seq": 1}}})
s = F.mk["M1"]
ok(s["bids"][OV][0] == "0.515" and s["bids"][UN][0] == "0.48" and len(s["lv"][OV]) == 1, "a snapshot: the best bids as bbo gave them, and the levels")
F.apply_delta({"M1": {"book": {"seq": 6, "deltas": [
    {"kind": "add", "orderId": "c", "outcomeId": OV, "price": "0.5", "qty": 100 * 799 / .5},
    {"kind": "add", "orderId": "e", "outcomeId": OV, "price": "0.495", "qty": 100 * 252 / .505},
    {"kind": "add", "orderId": "x", "outcomeId": OV, "price": "0.49", "qty": 5000}]}}})
ok(len(F.mk["M1"]["lv"][OV]) == 3, f"adds: the Over's levels walked to $1,000, the rest not kept ({F.mk['M1']['lv'][OV]})")
F.apply_delta({"M1": {"book": {"seq": 7, "deltas": [{"kind": "update", "orderId": "a", "remaining": 100}]}}})
ok(abs(F.mk["M1"]["orders"]["a"][2] - 1) < 1e-9, "an update: the order's remaining")
F.apply_delta({"M1": {"book": {"seq": 9, "deltas": [{"kind": "remove", "orderId": "a"}]}}})
ok("a" in F.mk["M1"]["orders"] and "M1" in F.resnap, "a seq gap: not applied, a snapshot asked")
F.mk["M1"]["gap"] = None
F.resnap.discard("M1")
F.mk["M1"]["orders"]["a"][2] = 10 / .485
F.state = "live"
F.write_live()
with open(os.path.join(d, "novig_live.json")) as f:
    got = json.load(f)["m"]["M1"]
ok(len(got) == 4 and got[1][OV][0] == "0.515" and len(got[2][OV]) == 3, "the file: [changed, best bids, levels, dollars]")
# (the fourth: each outcome's whole-book dollars, for the play rating; Max, 12-18: "Count deeper, the whole thing")
ok(isinstance(got[3], dict) and got[3].get(OV) is not None and got[3][OV] > 0, f"the file: each outcome's whole-book dollars ({got[3].get(OV)})")

item = {"marketId": "M1", "marketType": "POINTS", "description": "Hunter Henry Over 22.5", "openInterest": 0, "strike": 22.5, "volume": 0, "startsTs": 0,
        "outcomes": [{"outcomeId": OV, "name": "Over 22.5"}, {"outcomeId": UN, "name": "Under 22.5"}]}
it = novig._live_item(item, got)
row = novig.quote(it)
ok(near(row["top_bid"], 0.515) and near(row["top_ask"], 0.52) and near(row["spread"], 0.005), "novig.quote: the top kept, its width the row's spread (the 5c rule)")
ok(near(1 - row["bid"], 0.50084, 0.0003) and near(row["fo"], 0.5094, 0.001), f"... the fair off the walk: the Over {row['fo']:.4f} (-104)")
ok(row["qty"] > 500, f"... qty the contracts walked ({row['qty']})")
it2 = novig._live_item(item, got[:2])
row2 = novig.quote(it2)
ok(near(row2["bid"], 0.515) and near(row2["fo"], sgp.devig_worst(0.52, 0.485)[0]), "the feed on bbo (no levels) or the catalog: the top, as before")

# --- Kalshi's and Polymarket's rows, read back
import live_books  # noqa: E402
import kalshi_live  # noqa: E402

tp = kalshi_live.top({0.62: 100.0, 0.55: 5000.0}, {0.345: 362.0, 0.28: 5000.0})
r = depth.row(tp)
# (r[5]: the thinner side's dollars, the whole book within 15c: 100 x 0.38 + 5,000 x 0.45 = 2,288 on the Yes bids)
ok(near(r[5], 2288.0), f"Kalshi's feed: the thinner side's whole-book dollars, not stopped at $1,000 ({r[5]})")
# Novig's NYK -7.5 book, 12-18 (Max: "People often put dumb money on the end, let's ignore that though"): the $39 at
# 65.0% and the $4,882 at 99.0% are over 15c from each side's best price and are not counted.
nyk = [(1 - a, usd / a) for a, usd in ((.475, 1440), (.485, 9), (.49, 364), (.50, 254), (.505, 251), (.51, 40), (.515, 775), (.65, 39))]
was = [(1 - a, usd / a) for a, usd in ((.54, 3479), (.545, 133), (.55, 300), (.56, 784), (.575, .67), (.99, 4882))]
ok(near(depth.side_usd(nyk), 3133, 1) and near(depth.side_usd(was), 4696.67, 1), f"an order far from the top is not liquidity ({depth.side_usd(nyk)}, {depth.side_usd(was)})")
ok(depth.usd(depth.two_sided(nyk, was)[0]) == depth.side_usd(nyk) and depth.usd(depth.flip(*depth.two_sided(nyk, was)[:2])[0]) == depth.side_usd(nyk), "a book's bid carries its thinner side's dollars, the other way round too")
# (the 7th: the depth study's walks of each side at the top, $250 and $500, 12-19; the top's is the top)
ok(len(r) == 7 and near(r[6][0][0][0], 0.62) and near(r[6][1][0][0], 0.655) and r[6][0][0][0] >= r[6][0][1][0] >= r[6][0][2][0] >= r[0] and r[6][1][0][0] <= r[6][1][1][0] <= r[6][1][2][0] <= r[1] and near(r[3], 0.62) and near(r[4], 0.655) and r[0] < 0.62 and r[1] > 0.655, f"Kalshi's feed: walked bid and ask, and the top beside them ({r})")
os.environ["BOOK_LIVE"] = "1"
os.environ["NOVIG_LIVE_DIR"] = d
import time  # noqa: E402
with open(os.path.join(d, "kalshi_live.json"), "w") as f:
    json.dump({"book": "kalshi", "state": "live", "at": time.time(), "m": {"KX-1": r[:3] + [1] + r[3:], "KX-2": [0.5, 0.52, 9, 1]}}, f)
q = live_books.book("kalshi", "KX-1")
ok(q and isinstance(q[0], depth.Px) and near(depth.width(q[0], q[1]), 0.035) and near(q[0], r[0]), "live_books.book: the walked prices, each with its top")
q2 = live_books.book("kalshi", "KX-2")
ok(q2 and near(depth.width(q2[0], q2[1]), 0.02), "an older row (four numbers): the top, as before")

# --- which books count: the top; the fair: the walk
import scan  # noqa: E402
import book_util  # noqa: E402

b, a, s = depth.two_sided(bids_of(IJ_NO), bids_of(IJ_YES))
got = scan.two_books(None, b, a, 0.05, 0.05, 5000, kname="kalshi", more=[])
ok(got and near(got[0], 0.6103, 0.001) and near(got[2], 0.035), f"two_books: a book 3.5c at its top and 15c at $1,000 counts, priced at the walk ({got})")
got = book_util.line_fair([("kalshi", b, a, 5000)], 0.05, 0.05)
ok(got and near(got[0], 0.6103, 0.001), f"line_fair: the same ({got})")
got = scan.two_books(None, float(b), float(a), 0.05, 0.05, 5000, kname="kalshi", more=[])
ok(got is None, "(the same prices with no top: 15c wide, left out)")

# --- far orders are not walked (12-10: Embiid U29.5 PRA read -107 off Polymarket alone, the market near 37.5)
# A Polymarket 30+ PRA book 3c wide at its top with a few shares there (0.84 / 0.87), its next orders far out
# (bids at 0.10 and 0.02, offers at 0.97 and 0.99). Walked to $1,000 through them, its fair was near 50%.
FAR = {"bids": [{"px": {"value": "0.84"}, "qty": "40"}, {"px": {"value": "0.10"}, "qty": "2000"}, {"px": {"value": "0.02"}, "qty": "5000"}],
       "offers": [{"px": {"value": "0.87"}, "qty": "30"}, {"px": {"value": "0.97"}, "qty": "3000"}, {"px": {"value": "0.99"}, "qty": "9000"}]}
os.environ["LEG_DEPTH_RANGE"] = "0"
b, a, s = depth.poly(FAR, 10)
fo_old = sgp.devig_worst(a, 1 - b)[0]
ok(fo_old < 0.6 and s > 500, f"(no range: walked through the far orders, the 30+ read {fo_old:.3f} on {s:.0f} contracts: the bug)")
os.environ.pop("LEG_DEPTH_RANGE")
ok(depth.reach() == 0.15, "LEG_DEPTH_RANGE unset: levels within 15c of a side's best are walked")
b, a, s = depth.poly(FAR, 10)
ok(near(b, 0.84) and 0.87 < a < 0.975 and s < 100, f"Polymarket: only the levels within 15c of the top walked (the 0.10 bid and 0.99 offer not) ({b}, {a}, {s:.0f} contracts)")
fo = sgp.devig_worst(a, 1 - b)[0]
ok(fo > 0.8, f"... the 30+ read {fo:.3f}, not {fo_old:.3f}")
got = scan.two_books({"spread": 0.12, "fo": 0.80, "fu": 0.13, "bid": 0.78, "ask": 0.90, "qty": 5000}, b, a, 0.05, 0.05, s, kname="polymarket", more=[])
ok(got and got[3] == "polymarket" and got[0] > 0.78 and got[1] < 0.22, f"two_books: Polymarket alone, thin, held inside Novig's 78 / 90; the Under {got and got[1]:.3f}, not ~0.52 (-107)")
ok(depth.levels_to([(0.84, 40), (0.10, 2000)]) == [[0.84, 40.0]], "levels_to: the far level not kept either")
ok(len(depth.levels_to(bids_of(IJ_NO))) == 8, "... Isaiah Joe's No, 12.5c deep, all kept")

# --- one rule on every leg (Max, 12-14: "Every. FV. Should. Always. Use. Same. Rule."): a Novig game line, and a leg a
# refresh or My bets reads again (scan.two_way, refair), walked to $1,000 where the feed gave the levels, as a prop is
GL = {"description": "A @ B", "strike": "220.5", "volume": 0, "marketId": "m1",
      "outcomes": [{"outcomeId": "o", "name": "Over", "bid": {"price": "0.50", "qty": 20}, "levels": [[0.50, 20], [0.46, 3000]]},
                   {"outcomeId": "u", "name": "Under", "bid": {"price": "0.47", "qty": 3000}, "levels": [[0.47, 3000]]}]}
t = scan.two_way(GL)
y, n = depth.walk(GL["outcomes"][0]["levels"]), depth.walk(GL["outcomes"][1]["levels"])
want = sgp.devig_worst(1 - n[0], 1 - y[0])
ok(t and near(t["p"][0], want[0]) and near(t["p"][1], want[1]), f"two_way: each side walked to $1,000 as a prop's row is ({t and t['p']}, want {want})")
ok(t and near(t["spread"], 0.03), f"... its width the top's, 3c, for the 5c rule ({t and t['spread']})")
sd = scan.nv_side(t, 0)
ok(sd and near(depth.width(sd[1], sd[2]), 0.03) and near(float(sd[2]), 1 - n[0]), f"nv_side: the ask walked, the top kept for width ({sd})")
ok(t and near(t["qty"], min(y[1], n[1]), 0.01), f"... its weight the contracts walked ({t and t['qty']})")
top = scan.two_way(dict(GL, outcomes=[{k: v for k, v in o.items() if k != "levels"} for o in GL["outcomes"]]))
ok(top and near(top["p"][0], sgp.devig_worst(0.53, 0.50)[0]), f"two_way with no levels (the catalog, a feed down): the top, as before ({top and top['p']})")

# --- the price off the levels within 3c of the best alone (12-22, Max: "Yes, change walk to 3c")
os.environ.pop("LEG_DEPTH_NEAR")
ok(depth.near_reach() == 0.03, "LEG_DEPTH_NEAR unset: 3c")
OV, UN = [(0.50, 50), (0.44, 800), (0.40, 3000)], [(0.49, 300), (0.48, 3000)]   # an NBA Over: little bid at the top, then a gap; its Under deep
b, a, s = depth.two_sided(OV, UN)
os.environ["LEG_DEPTH_NEAR"] = "0"
wb, wa, ws = depth.two_sided(OV, UN)
os.environ.pop("LEG_DEPTH_NEAR")
ok(near(b, 0.50) and wb < 0.43, f"the Over's bid: 50.0c, the orders 6c and 10c under it not averaged in ({b}; within 15c it was {wb})")
ok(a == wa and 0.51 < a < 0.52, f"the Under's side, all within 3c: walked as before ({a})")
ok(s == ws, f"the contracts, which say whether a book counts and its weight, are the walk's as before ({s:.0f})")
fo, wo = sgp.devig_worst(a, 1 - b)[0], sgp.devig_worst(wa, 1 - wb)[0]
ok(fo - wo > 0.02, f"the Over's fair {fo:.4f}, not {wo:.4f}")
ok(depth.width(b, a) == depth.width(wb, wa) and b.usd == wb.usd, "the width and the dollars shown: as before")
ok(b.alt == wb.alt and len(b.alt) == 4 and near(b.alt[3][0], wb) and near(b.alt[0][0], 0.50), f"the depth study's walks are the same, $1,000 within 15c kept beside ({b.alt})")
ok(depth.walk(OV) == (0.50, depth.walk(OV)[1]) and near(depth.walk([(0.50, 100), (0.47, 5000)])[0], 0.4716, 0.001), "a level exactly 3c off the best counts")
fb, fa = depth.flip(b, a)
ok(near(fb, 1 - a) and near(fa, 0.50), "the other side of it, turned round")

print(f"\n{'ALL DEPTH CHECKS PASS' if not BAD else f'{len(BAD)} DEPTH CHECK(S) FAILED'}")
sys.exit(1 if BAD else 0)
