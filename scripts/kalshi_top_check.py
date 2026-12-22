#!/usr/bin/env python3
"""Kalshi's book keeps the top of its book through every read (12-19 audit). No network, no key.

The rule (depth.py, book_util.depth_fair): a book is walked to $1,000 a side, the fair is off the walked prices, and
which books count (the 5c rule) is judged on the top. One made-up Kalshi book, 44 / 45 at the top and about 40.5 / 46
walked, read three ways must give one fair, to the digit:

  the list path     kalshi_api._markets -> _live_quote -> yes_book -> kalshi_props' row (the Kalshi board's own pass)
  the feed          live_books.book (the one-minute refresh)
  REST              kalshi_api.rest_book: GET /markets/<ticker>/orderbook walked (a ↻ or a Bet with the feed down)

and the book, tight at the top and wide walked, is counted. Until 12-19 the list path wrote the walked prices as text
and lost the top (the pass left the book out), and REST was the top price and the top size.

  python3 scripts/kalshi_top_check.py      # last line: ALL KALSHI TOP CHECKS PASS
"""
import argparse
import json
import os
import sys
import tempfile
import time

D = tempfile.mkdtemp()
os.environ["NOVIG_LIVE_DIR"] = D
os.environ["BOOK_LIVE"] = "1"
os.environ.pop("BOOK_LIST", None)
os.environ.pop("LEG_DEPTH_USD", None)
os.environ.pop("LEG_DEPTH_RANGE", None)
os.environ["LEG_DEPTH_NEAR"] = "0"   # (the walk itself is checked here, its price within 15c; the 3c price since 12-22: depth_check.py)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
import book_lists  # noqa: E402
import book_util  # noqa: E402
import builds  # noqa: E402
import depth  # noqa: E402
import game_lines  # noqa: E402
import kalshi_api  # noqa: E402
import live_books  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import sgp  # noqa: E402

bad = 0


def ok(c, what):
    global bad
    bad += not c
    print(("ok   " if c else "FAIL ") + what)


def near(a, b, tol=1e-9):
    return a is not None and b is not None and abs(a - b) <= tol


CALLS = []
BOOKS = {}     # ticker -> the REST order book's answer (status, body)
MARKETS = {}   # ticker -> the REST market


def kcall(method, path, body=None, query=None, signed=True, **kw):
    CALLS.append(path)
    if path.endswith("/orderbook"):
        return BOOKS.get(path.split("/")[2], (404, {}))
    if path.startswith("/markets/"):
        m = MARKETS.get(path.split("/")[2])
        return (200, {"market": m}) if m else (404, {})
    if path == "/markets" and (query or {}).get("tickers"):
        return 200, {"markets": [MARKETS[t] for t in query["tickers"].split(",") if t in MARKETS]}
    raise AssertionError(f"an unexpected Kalshi call: {method} {path} {query}")


K.call = kalshi_api.call = kcall

# ---- the book: 44 / 45 at the top with 100 contracts a side, the size a few cents back
YES = [(0.44, 100.0), (0.40, 3000.0)]   # Yes bids
NO = [(0.55, 100.0), (0.54, 3000.0)]    # No bids: the Yes ask is 0.45 at the top
TP = depth.two_sided(YES, NO)
ok(near(depth.top(TP[0]), 0.44) and near(depth.top(TP[1]), 0.45) and TP[1] - TP[0] > 0.05 + 1e-9,
   f"the made-up book: 44 / 45 at the top, {float(TP[0]):.4f} / {float(TP[1]):.4f} walked ({TP[1] - TP[0]:.4f} wide: over 5c)")

SOON = time.time() + 3 * 3600
OCC = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(SOON + K.TIP_S))
TK, TK2 = "KXNBAPTS-26DEC19SASBOS-SASSCASTLE5-15", "KXNBAPTS-26DEC19SASBOS-SASSCASTLE5-20"


def listed(tk, line, bid="0.4400", ask="0.4500"):
    # (the listing's own quote: the top of the book and the contracts at it)
    return {"ticker": tk, "event_ticker": "KXNBAPTS-26DEC19SASBOS", "floor_strike": line, "status": "active",
            "yes_sub_title": f"Stephon Castle: {line + 0.5:g}+", "occurrence_datetime": OCC, "yes_bid_dollars": bid, "yes_ask_dollars": ask,
            "yes_bid_size_fp": "100.00", "yes_ask_size_fp": "100.00"}


MARKETS.update({TK: listed(TK, 14.5), TK2: listed(TK2, 19.5, "0.2000", "0.2300")})


def feed(rows, state="live", at=None):
    with open(os.path.join(D, "kalshi_live.json"), "w") as f:
        json.dump({"book": "kalshi", "state": state, "at": time.time() if at is None else at,
                   "m": {t: (lambda r: r[:3] + [1] + r[3:])(depth.row(q)) for t, q in rows.items()}}, f)


feed({TK: TP})
book_lists.save("kalshi", {"KXNBAPTS": [MARKETS[TK], MARKETS[TK2]]})

# ---- 1. the list path keeps the top
LB = live_books.book("kalshi", TK)
ok(LB and isinstance(LB[0], depth.Px) and near(depth.width(LB[0], LB[1]), 0.01), "the feed (live_books.book): walked prices, each with its top")
n0 = len(CALLS)
ms = {m["ticker"]: m for m in kalshi_api._markets("KXNBAPTS")}
ok(len(CALLS) == n0 and len(ms) == 2, "the list is the feed's own (no REST)")
m = ms[TK]
ok(m.get("_walked") is True and near(m["_top"][0], 0.44) and near(m["_top"][1], 0.45) and near(float(m["yes_bid_dollars"]), float(TP[0]), 1e-4),
   "_live_quote: the walked bid and ask as text, the top kept beside them (_top), marked _walked")
ok(ms[TK2].get("_walked") is False and ms[TK2].get("_why") == "not on the feed" and ms[TK2]["yes_bid_dollars"] == "0.2000",
   "a listed market the feed lacks: its listed top stands, marked _walked False with why")
ok("_walked" not in MARKETS[TK] and "_top" not in MARKETS[TK], "the saved list is not changed")
kalshi_api.TOPS.update(n=0, why={})
yb = kalshi_api.yes_book(m)
ok(isinstance(yb[0], depth.Px) and yb[0] == LB[0] and yb[1] == LB[1] and near(depth.top(yb[0]), 0.44) and near(depth.top(yb[1]), 0.45)
   and near(yb[2], LB[2], 0.006) and depth.usd(yb[0]) == depth.usd(LB[0]),
   f"yes_book: the Px live_books.book gives ({float(yb[0])} / {float(yb[1])}, top {depth.top(yb[0])} / {depth.top(yb[1])}, size {yb[2]})")
ok(kalshi_api.TOPS["n"] == 0, "... and not counted as priced off the top")
ok(json.dumps({"bid": yb[0], "ask": yb[1]}) == json.dumps({"bid": float(yb[0]), "ask": float(yb[1])}), "a Px through JSON is the plain number (a row's shape stands)")

# ---- 2. the pass's row, and the fair it gives: the refresh's, to the digit
props = K.kalshi_props(series={"KXNBAPTS": "pts"})
row = next(r for r in props[K.novig.norm("Stephon Castle")]["stats"]["pts"] if r["line"] == 14.5)
ok(isinstance(row["bid"], depth.Px) and near(depth.width(row["bid"], row["ask"]), 0.01), "kalshi_props: the row's bid and ask carry the top")
size = LB[2]
by_pass = scan.two_books(None, row["bid"], row["ask"], 0.04, 0.05, row["size"], kname="kalshi", more=[])
by_feed = scan.two_books(None, LB[0], LB[1], 0.04, 0.05, size, kname="kalshi", more=[])
want = sgp.devig_worst(float(TP[1]), 1 - float(TP[0]))
ok(by_pass is not None and by_feed is not None and by_pass[0] == by_feed[0] and by_pass[1] == by_feed[1] and near(by_pass[2], 0.01),
   f"a book tight at the top and wide walked is counted, and the pass's fair is the refresh's ({by_pass and by_pass[0]})")
ok(near(by_pass[0], want[0], 1e-9), f"... priced off the walk ({want[0]:.4f}), not the top ({sgp.devig_worst(0.45, 0.56)[0]:.4f})")
old = scan.two_books(None, float(m["yes_bid_dollars"]), float(m["yes_ask_dollars"]), 0.04, 0.05, row["size"], kname="kalshi", more=[])
ok(old is None, "(the bug: the same prices as text, the top lost, are over 5c wide and the book was left out)")
lf = book_util.line_fair([("kalshi", row["bid"], row["ask"], row["size"])], 0.04, 0.05)
ok(lf and near(lf[0], want[0]) and near(lf[2], 0.01), "line_fair: the same book counted on a game line")
no = book_util.line_no(row["bid"], row["ask"])
ok(near(depth.width(no[0], no[1]), 0.01) and near(float(no[0]), 1 - float(row["ask"]), 1e-4), "a No leg (line_no): the tops turned round, still 1c wide")
pk = K.pick_leg("pts", [row], [], argparse.Namespace(max_spread=0.04, kalshi_spread=0.05, lo=0.05, hi=0.95))
ok(pk is not None and near(pk["p"], want[0]) and near(pk["width"], 0.01), f"pick_leg (the Kalshi board's leg): {pk and pk['p']}, 1c wide")

# ---- 3. game-line and quarter rows
OCCG = OCC
G = {"KXNBAGAME": [{"ticker": "KXNBAGAME-26DEC19SASBOS-SAS", "event_ticker": "KXNBAGAME-26DEC19SASBOS", "occurrence_datetime": OCCG,
                    "yes_bid_dollars": "0.4400", "yes_ask_dollars": "0.4500", "yes_bid_size_fp": "100.00", "yes_ask_size_fp": "100.00"}]}
feed({TK: TP, "KXNBAGAME-26DEC19SASBOS-SAS": TP})
book_lists.save("kalshi", {"KXNBAPTS": [MARKETS[TK], MARKETS[TK2]], "KXNBAGAME": G["KXNBAGAME"], "KXNFL1H": [dict(G["KXNBAGAME"][0], ticker="KXNFL1H-26DEC19SEALA-SEA", event_ticker="KXNFL1H-26DEC19SEALA"),
                                                                                                          dict(G["KXNBAGAME"][0], ticker="KXNFL1H-26DEC19SEALA-LA", event_ticker="KXNFL1H-26DEC19SEALA"),
                                                                                                          dict(G["KXNBAGAME"][0], ticker="KXNFL1H-26DEC19SEALA-TIE", event_ticker="KXNFL1H-26DEC19SEALA", yes_bid_dollars="0.0400", yes_ask_dollars="0.0600")]})
feed({TK: TP, "KXNBAGAME-26DEC19SASBOS-SAS": TP, "KXNFL1H-26DEC19SEALA-SEA": TP})
a = argparse.Namespace(before=None, max_spread=0.04, kalshi_spread=0.05)
g = K.nfl_game_rows(a, {"KXNBAGAME": "win"}, {})
r = g["26DEC19SASBOS"]["win"][0]
ok(isinstance(r["bid"], depth.Px) and near(depth.width(r["bid"], r["ask"]), 0.01) and r["bid"] == LB[0] and near(r["size"], LB[2], 0.006), "nfl_game_rows (every league's game lines): the row's bid and ask carry the top")
sd = game_lines._side("kalshi", r, True)
ok(sd is not None and near(depth.width(sd[1], sd[2]), 0.01), "game_lines._side: the row counted by its top")
sd = game_lines._side("kalshi", r, False)
ok(sd is not None and near(depth.width(sd[1], sd[2]), 0.01), "... its No too")
saved = K.NFL_Q1_SERIES
K.NFL_Q1_SERIES = {"KXNFL1H": "h1win"}
try:
    q = K.kalshi_q1_rows(a)
finally:
    K.NFL_Q1_SERIES = saved
r = q["26DEC19SEALA"]["h1win"]["SEA"]
ok(isinstance(r["bid"], depth.Px) and near(depth.width(r["bid"], r["ask"]), 0.01), "kalshi_q1_rows: the same")
two = builds.q1_two_way(q["26DEC19SEALA"])["h1ml"]["SEA"]
tie = 0.05
ok(near(float(two["bid"]), float(TP[0]) / (1 - tie), 1e-6) and near(depth.width(two["bid"], two["ask"]), 0.01 / (1 - tie), 1e-6),
   f"q1_two_way: a two-way 1H moneyline worked out of the three-way keeps the top, scaled as the price is ({depth.width(two['bid'], two['ask']):.4f})")

# ---- 4. REST: the order book walked, the feed down
BOOKS[TK] = (200, {"orderbook_fp": {"yes_dollars": [["0.4000", "3000.00"], ["0.4400", "100.00"]], "no_dollars": [["0.5400", "3000.00"], ["0.5500", "100.00"]]}})
rb = kalshi_api.rest_book(TK, kcall)
ok(rb is not None and rb[0] == LB[0] and rb[1] == LB[1] and near(rb[2], LB[2]) and near(depth.width(rb[0], rb[1]), 0.01),
   f"rest_book: the REST order book walked is the feed's book, to the digit ({float(rb[0])} / {float(rb[1])}, size {rb[2]:.1f})")
n0 = len(CALLS)
kalshi_api.rest_book(TK, kcall)
ok(len(CALLS) == n0, "... one read serves a leg's readers for a few seconds")
kalshi_api._REST_BOOKS.clear()
BOOKS["OLD1"] = (200, {"orderbook": {"yes_dollars": [["0.4000", 3000], ["0.4400", 100]], "no_dollars": [["0.5400", 3000], ["0.5500", 100]]}})
BOOKS["OLD2"] = (200, {"orderbook": {"yes": [[40, 3000], [44, 100]], "no": [[54, 3000], [55, 100]]}})
ok(all(kalshi_api.rest_book(t, kcall)[:2] == rb[:2] for t in ("OLD1", "OLD2")), "the older order book shapes (dollars as text, cents) read the same")
BOOKS["EMPTY"] = (200, {"orderbook_fp": {"yes_dollars": [], "no_dollars": []}})
ok(kalshi_api.rest_book("EMPTY", kcall) is None and kalshi_api.rest_book("NOPE", kcall) is None, "no order, or not read: None (the caller's listed top stands)")

feed({TK: TP}, at=time.time() - 3600)   # the feed stale
ok(live_books.book("kalshi", TK) is None, "(the feed stale: no book off it)")
kalshi_api._REST_BOOKS.clear()
kalshi_api.TOPS.update(n=0, why={})
kn = K.kalshi_now(TK, MARKETS[TK])
ok(kn[0] == LB[0] and kn[1] == LB[1] and near(kn[2], LB[2]) and kalshi_api.TOPS["n"] == 0, "kalshi_now with the feed down: the REST order book walked (it was the top price and the top size)")
a2 = argparse.Namespace(league="nflline", max_spread=0.04, kalshi_spread=0.05)
bb = K.both_books({}, 0, {"id": TK, "stat": "cover", "line": -3.5}, MARKETS[TK], kn[0], kn[1], a2, {})
ok(near(bb[0], want[0]) and near(bb[1], 0.01), f"both_books (a ↻, a Bet) with the feed down: the pass's fair ({bb[0]})")
by_rest = scan.two_books(None, kn[0], kn[1], 0.04, 0.05, kn[2], kname="kalshi", more=[])
ok(by_rest is not None and by_rest[0] == by_pass[0] and by_rest[1] == by_pass[1], "the pass, the refresh and a ↻ over REST: one fair, to the digit")
lfa = K.leg_fair([{"id": TK, "yes": True}, {"id": TK, "yes": False}], a2) if hasattr(K, "leg_fair") else None
if lfa is not None:
    ok(near(lfa[0].get("p"), want[0]) and near(lfa[1].get("p"), want[1]), f"--leg-fair with the feed down: the same ({lfa[0].get('p')}, No {lfa[1].get('p')})")

# the order book not read: the listed top, counted
kalshi_api._REST_BOOKS.clear()
BOOKS[TK] = (500, {})
kn = K.kalshi_now(TK, MARKETS[TK])
ok(near(float(kn[0]), 0.44) and near(float(kn[1]), 0.45) and kn[2] == 100.0 and kalshi_api.TOPS["n"] == 1,
   "kalshi_now with the feed down and the order book not read: the listed top, as before, and counted")
ok("1 book reads priced off the top" in (kalshi_api.tops_line() or "") and "the feed and the order book not read: 1" in kalshi_api.tops_line(), f"one line a run says so: {kalshi_api.tops_line()}")

# ---- 5. scan.refair's Kalshi book (a Novig board's leg with Kalshi's line): the feed, and REST with the feed down
NV = {"description": "Stephon Castle Over 14.5", "strike": "14.5", "volume": 0, "marketId": "m1", "marketType": "POINTS", "player": "Stephon Castle",
      "outcomes": [{"outcomeId": "o", "name": "Over 14.5", "bid": {"price": "0.30", "qty": 2000}},
                   {"outcomeId": "u", "name": "Under 14.5", "bid": {"price": "0.50", "qty": 2000}}]}   # Novig wide (20c): Kalshi's book alone


def refair_p():
    c = {"legs": [{"id": "o", "stat": "pts", "line": 14.5, "p": 0.4, "width": 0.03, "kal": TK},
                  {"id": "u", "stat": "pts", "line": 14.5, "p": 0.5, "width": 0.03, "src": "x"}], "j": 0.2}
    why = scan.refair(c, "xx", 0.04, {"o": (NV, 0), "u": (NV, 1)})
    return why, c["legs"][0]["p"]


BOOKS[TK] = (200, {"orderbook_fp": {"yes_dollars": [["0.4000", "3000.00"], ["0.4400", "100.00"]], "no_dollars": [["0.5400", "3000.00"], ["0.5500", "100.00"]]}})
kalshi_api._REST_BOOKS.clear()
feed({TK: TP})
w1, p1 = refair_p()
feed({TK: TP}, at=time.time() - 3600)
w2, p2 = refair_p()
ok(w1 is None and w2 is None and p1 == p2 and near(p1, want[0]), f"scan.refair: Kalshi's book off the feed and off REST with the feed down, one fair ({p1}, {p2})")

# ---- 6. a whole list over REST: the top stands (no order book a market), and is counted
os.environ["BOOK_LIST"] = "0"
kalshi_api.TOPS.update(n=0, why={})
n0 = len(CALLS)


def list_call(method, path, body=None, query=None, signed=True, **kw):
    CALLS.append(path)
    assert path == "/markets", path
    return 200, {"markets": [MARKETS[TK], MARKETS[TK2]], "cursor": None}


K.call = kalshi_api.call = list_call
props = K.kalshi_props(series={"KXNBAPTS": "pts"})
row = next(r for r in props[K.novig.norm("Stephon Castle")]["stats"]["pts"] if r["line"] == 14.5)
ok(near(float(row["bid"]), 0.44) and near(depth.top(row["bid"]), 0.44) and row["size"] == 100.0, "a list read over REST: the listed top, its own top")
ok(not any(p.endswith("/orderbook") for p in CALLS[n0:]), "... and no order book read a market")
ok(kalshi_api.TOPS["n"] == 2 and kalshi_api.TOPS["why"] == {"read over REST": 2}, f"... counted, with why ({kalshi_api.tops_line()})")
kalshi_api.tops_say()
ok(kalshi_api.TOPS["n"] == 0 and kalshi_api.tops_line() is None, "tops_say: said once, then nothing more to say")

if bad:
    print(f"{bad} FAILED")
    sys.exit(1)
print("ALL KALSHI TOP CHECKS PASS")
