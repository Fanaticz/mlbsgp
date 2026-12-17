#!/usr/bin/env python3
"""↻ with --price-only asks the book for the slip's price and reads nothing else (Max, 12-8: "Refresh button should
just pull new quote form the PMs"; "PMs is all 4"). server.js (nvPriceOnly) sends the row at its legs' newest reads
when the live leg refresh is fresh; each scanner's requote then has one branch: price only, or the legs read again
as before. No network: every call a scanner could make to a book is stood in for and counted. Prints
ALL REQUOTE PRICE-ONLY CHECKS PASS.

For each of scan.py (Novig), scan_kalshi.py, scan_polymarket.py and scan_prophetx.py:
  1. --price-only: the book's price ask is made once; no leg is read (reprice / refair / pick_leg, Novig's catalog,
     the exchanges' books or feeds, the sportsbooks) and no other book is asked (Novig's quote beside Kalshi's,
     Kalshi's beside Polymarket's). The legs' values and the joint are as they came; the price, EV, stake and "at"
     are new; the other books' prices the row carries keep their x, their EV at the row's fair value.
  2. A leg with no read_at is given the row's "at" as it came (the Bet's HELD_S must count from the leg's real read,
     not from this ↻); a leg with one keeps it; fv_at is kept.
  3. Without the flag: today's path, the legs read again (the stand-in for the re-read is called).
"""
import argparse
import io
import json
import os
import sys
import time

os.environ["BOOK_LIVE"] = "0"
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import novig  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import scan_polymarket as pm  # noqa: E402
import scan_prophetx as px  # noqa: E402
import sgp  # noqa: E402

n = 0
COUNT = {}


def ok(c, m):
    global n
    if not c:
        raise SystemExit("FAIL " + m)
    print("ok   " + m)
    n += 1


def counted(name, ret=None, boom=False):
    def f(*x, **k):
        COUNT[name] = COUNT.get(name, 0) + 1
        if boom:
            raise RuntimeError(f"{name} was called")
        return ret() if callable(ret) else ret
    return f


# Every read a requote could make, other than the price ask, stood in for: counted, and an error if reached.
READS = {
    (novig, "fetch"), (novig, "catalog"), (novig, "live_where"), (novig, "ladder"),
    (scan, "refair"), (scan, "open_outcomes"), (scan, "two_books"), (scan, "kalshi_look"), (scan.live_books, "book"),
    (K, "call"), (K, "reprice"), (K, "kalshi_check"), (K, "both_books"), (K, "novig_leg"), (K, "kalshi_props"), (K, "novig_price"),
    (K, "college_again"), (K, "q1_again"), (K, "held_again"), (K, "dd_again"),
    (pm, "call"), (pm, "reprice"), (pm, "market"), (pm, "firm"), (pm, "others"), (pm, "kalshi_props"),
    (px, "px_lines"), (px, "pick_leg"), (px, "game_candidates"), (px, "nfl_candidates"), (px, "nhl_candidates"),
    (px, "cfb_candidates"), (px, "px_nhl_game_candidates"), (px, "_http"),
}
for mod, name in READS:
    setattr(mod, name, counted(f"{mod.__name__}.{name}", boom=True))
novig.parlay = counted("novig.parlay", ret=(None, "a Novig quote was asked"), boom=True)


def reads():
    return {k: v for k, v in COUNT.items() if not k.startswith("price:")}


def row(book, at):
    """A two-leg NBA row as server.js sends it on a ↻ with the refresh fresh: the first leg stamped with the live
    refresh's read (read_at), the second with none; Novig's price carried beside the book's."""
    j = sgp.joint(0.3, 0.55, 0.48)
    legs = [{"stat": "pts", "line": 19.5, "side": "over", "p": 0.55, "fair": sgp.american(0.55), "width": 0.02, "src": "novig",
             "id": "leg-a", "event": "E1", "nv": "nv-a", "read_at": time.time() - 20, "market": 1, "outcome": 2},
            {"stat": "reb", "line": 7.5, "side": "over", "p": 0.48, "fair": sgp.american(0.48), "width": 0.03, "src": "novig",
             "id": "leg-b", "event": "E1", "nv": "nv-b", "market": 3, "outcome": 4}]
    return {"key": f"{book}-row", "book": book, "player": "Bam Adebayo", "label": "Pts o19.5 · Reb o7.5", "r": 0.3, "j": j,
            "fair": sgp.american(j), "fair_x": 1 / j, "slip_x": 3.0, "ev": j * 3 - 1, "qk": 1.0, "wager": 250.0, "at": at,
            "fv_at": at - 30, "starts": int((time.time() + 3 * 3600) * 1000), "event": 7 if book == "prophetx" else "nba-mia-bos-2026-12-08", "legs": legs,
            "novig_x": 4.2, "novig_ev": 0.0, "rough": False}


def check(book, run, price_key, x_of):
    """run(c, only) -> the row priced (or raises); price_key: the COUNT key of the book's ask."""
    at = time.time() - 1500   # the pass, 25 minutes ago
    c0 = row(book, at)
    COUNT.clear()
    t = time.time()
    got = run(json.loads(json.dumps(c0)), True)
    ok(got and not reads() and COUNT.get(price_key) == 1,
       f"{book}: --price-only asks the book once and reads nothing else ({COUNT})")
    ok([L["p"] for L in got["legs"]] == [L["p"] for L in c0["legs"]] and got["j"] == c0["j"],
       f"{book}: the legs and the joint as they came")
    x = x_of(got)
    ok(abs(got["slip_x"] - x) < 1e-9 and abs(got["ev"] - (sgp.prob(sgp.american(c0["j"])) if book != "polymarket" and book != "prophetx" else c0["j"]) * x + 1) < 1e-9
       and got["at"] >= t and got["wager"] == got["qk"] * 250,
       f"{book}: the new price, EV, stake and at ({x:.3f}x, {got['ev']:+.1%})")
    if book != "novig":   # no Novig price on another book's row since 12-17 (Max: "dont ask novig for parlay price")
        ok("novig_x" not in got and "novig_ev" not in got, f"{book}: no Novig price on the row, an old one dropped")
    else:
        ok(got["novig_x"] == 4.2 and abs(got["novig_ev"] - (c0["j"] * 4.2 - 1)) < 1e-12,
           f"{book}: Novig's price the row carries is kept, its EV at the row's fair value ({got['novig_ev']:+.1%})")
    ok(got["legs"][0]["read_at"] == c0["legs"][0]["read_at"] and got["legs"][1]["read_at"] == at and got["fv_at"] == c0["fv_at"],
       f"{book}: the stamped leg keeps its read_at, the other is given the row's old at (not the ↻'s), fv_at kept")
    return c0


# ---- Novig (scan.py): novig.parlay is the ask
def nv_run(c, only):
    novig.parlay = counted("price:novig", ret=(0.30, None))
    try:
        got, why = scan.requote(c, "nba", 0.04, 250.0, 0.25, only)
    finally:
        novig.parlay = counted("novig.parlay", ret=(None, "a Novig quote was asked"), boom=True)
    if not got:
        raise SystemExit("FAIL Novig: " + str(why))
    return got


c0 = check("novig", nv_run, "price:novig", lambda g: novig.slip_multiplier(0.30))
# without the flag: the legs read again (scan.refair), as before
COUNT.clear()
scan.refair = counted("scan.refair", ret=None)
novig.live_where = counted("novig.live_where", ret=None)
nv_run(json.loads(json.dumps(c0)), False)
ok(COUNT.get("scan.refair") == 1, "novig: without --price-only the legs are read again (refair)")
scan.refair, novig.live_where = counted("scan.refair", boom=True), counted("novig.live_where", boom=True)

# ---- Kalshi (scan_kalshi.py): K.ask is the ask (the combo, the request for quote, the answers)
a = argparse.Namespace(league="nba", unit=250.0, kelly=0.25, price_only=True, max_spread=0.04, kalshi_spread=0.05)


def k_run(c, only):
    K.ask = counted("price:kalshi", ret=(0.30, None))
    a.price_only = only
    got, why = K.requote(c, a)
    if not got:
        raise SystemExit("FAIL Kalshi: " + str(why))
    return got


c0 = check("kalshi", k_run, "price:kalshi", lambda g: K.slip_x(0.30))
COUNT.clear()
K.reprice = counted("K.reprice", ret=None)
K.novig_price = counted("K.novig_price", ret="priced")
k_run(json.loads(json.dumps(c0)), False)
ok(COUNT.get("K.reprice") == 1 and not COUNT.get("K.novig_price"), "kalshi: without --price-only the legs are read again (reprice), Novig not asked (12-17)")
K.reprice, K.novig_price = counted("K.reprice", boom=True), counted("K.novig_price", boom=True)
# a game already started is refused on either path, before anything is asked
COUNT.clear()
late = dict(c0, starts=int((time.time() - 3600) * 1000))
a.price_only = True
got, why = K.requote(late, a)
ok(got is None and "started" in why and not COUNT, "kalshi: a started game is refused on the price-only path too, nothing asked")

# ---- Polymarket (scan_polymarket.py): pm.ask is the ask
def p_run(c, only):
    pm.ask = counted("price:polymarket", ret=(0.30, None))
    a.price_only = only
    got, why = pm.requote(c, a, None)
    if not got:
        raise SystemExit("FAIL Polymarket: " + str(why))
    return got


c0 = check("polymarket", p_run, "price:polymarket", lambda g: pm.slip_x(0.30))
COUNT.clear()
pm.reprice = counted("pm.reprice", ret=None)
pm.others = counted("pm.others", ret=None)
p_run(json.loads(json.dumps(c0)), False)
ok(COUNT.get("pm.reprice") == 1 and not COUNT.get("pm.others"), "polymarket: without --price-only the legs are read again (reprice, its hold rule), no other book asked (12-17)")
pm.reprice, pm.others = counted("pm.reprice", boom=True), counted("pm.others", boom=True)

# ---- ProphetX (scan_prophetx.py): px.ask is the ask; requote reads its row from stdin and prints the answer
xa = argparse.Namespace(league="nba", unit=250.0, kelly=0.25, price_only=True, max_spread=0.04, stake=100.0, fee=None)


def x_run(c, only):
    px.ask = counted("price:prophetx", ret=((3.2, 500.0, 220), None))
    xa.price_only = only
    old_in, old_out = sys.stdin, sys.stdout
    sys.stdin, sys.stdout = io.StringIO(json.dumps(c)), io.StringIO()
    try:
        px.requote(xa)
        out = sys.stdout.getvalue()
    finally:
        sys.stdin, sys.stdout = old_in, old_out
    got = json.loads(out.strip().splitlines()[-1])
    if got.get("error"):
        raise SystemExit("FAIL ProphetX: " + got["error"])
    return got


c0 = check("prophetx", x_run, "price:prophetx", lambda g: px.slip_x(3.2, None))
COUNT.clear()
px.pick_leg = counted("px.pick_leg", ret=lambda: {"stat": "pts", "line": 19.5, "side": "over", "p": 0.55, "fair": -122, "width": 0.02, "src": "novig", "id": "leg-a"})
px.px_lines = counted("px.px_lines", ret=lambda: {"bamadebayo": {"lines": {"pts": [{"line": 19.5}], "reb": [{"line": 7.5}]}}})
novig.fetch = counted("novig.fetch", ret=[])
novig.ladder = counted("novig.ladder", ret=(None, {}))
px.kal.kalshi_props = counted("kal.kalshi_props", ret={})
px.kal.novig_price = counted("kal.novig_price", ret="priced")
c1 = json.loads(json.dumps(c0))
for L in c1["legs"]:
    L["pl"] = "Bam Adebayo"
x_run(c1, False)
ok(COUNT.get("px.pick_leg") == 2 and COUNT.get("px.px_lines") == 1, "prophetx: without --price-only every leg is read again (pick_leg on ProphetX's lines)")

print(f"\nALL REQUOTE PRICE-ONLY CHECKS PASS ({n})")
