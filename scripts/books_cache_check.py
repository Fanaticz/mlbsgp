#!/usr/bin/env python3
"""Fetch PM's kept lists of Kalshi's and Polymarket's markets (scan_books.kept; Max, 12-8: "cache it every ask and not
reask everything"). The books' readers are stand-ins that count their calls; no network, no key.

  python3 scripts/books_cache_check.py      # last line: ALL BOOKS CACHE CHECKS PASS
"""
import os
import sys
import tempfile
import time

D = tempfile.mkdtemp(prefix="bookscache_")
os.environ["NOVIG_LIVE_DIR"] = D
os.environ["BOOK_LIVE"] = "0"   # (no feed: off_ladder lets every line through but off-ladder points)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import scan_books as S  # noqa: E402
import scan_kalshi as K  # noqa: E402
import scan_polymarket as P  # noqa: E402

N = {"k": 0, "p": 0}
LINES = {"pts": [14.5, 19.5], "tpm": [1.5, 2.5], "reb": [5.5]}
START = int(time.time() * 1000) + 3 * 3600 * 1000


def props(book, stats):
    st = {s: [{"line": ln, "ticker": f"{book}-{s}-{ln}", "event": f"{book}-ev"} for ln in LINES.get(s, [])] for s in stats}
    return {"stephoncastle": {"name": "Stephon Castle", "team": "SAS", "starts": START, "game": "g1", "stats": st}}


def kprops(before, series):
    N["k"] += 1
    return props("k", list(series.values()))


def pprops(**kw):
    N["p"] += 1
    return props("p", ["pts", "tpm", "reb", "ast"])


K.kalshi_props, P.poly_props = kprops, pprops
bad = 0


def ok(c, what):
    global bad
    bad += not c
    print(("ok   " if c else "FAIL ") + what)


def ask(book, *legs):
    row = {"player": "Stephon Castle", "starts": START, "legs": [{"stat": s, "line": ln, "side": "over"} for s, ln in legs]}
    return S.price(row, "prophetx", "nba", [book], find=True)[book]


r = ask("kalshi", ("pts", 14.5), ("tpm", 1.5))
ok(r.get("ids") == ["k-pts-14.5", "k-tpm-1.5"] and N["k"] == 2, f"Kalshi, first ask: each series read once ({N['k']})")
r = ask("kalshi", ("pts", 19.5), ("tpm", 2.5))
ok(r.get("ids") == ["k-pts-19.5", "k-tpm-2.5"] and N["k"] == 2, f"the next ask reads nothing ({N['k']})")
r = ask("kalshi", ("pts", 14.5), ("reb", 5.5))
ok(r.get("ids") == ["k-pts-14.5", "k-reb-5.5"] and N["k"] == 3, f"a new stat: only its series is read ({N['k']})")
LINES["tpm"].append(3.5)
r = ask("kalshi", ("pts", 14.5), ("tpm", 3.5))
ok(r.get("ids") == ["k-pts-14.5", "k-tpm-3.5"] and N["k"] == 5, f"a line listed since: not found kept, read fresh, found ({N['k']})")
r = ask("kalshi", ("pts", 14.5), ("tpm", 5.5))
ok("does not list" in str(r.get("why")) and N["k"] == 7, f"a line not there at all: read fresh once, then no ({r.get('why')})")

r = ask("polymarket", ("pts", 14.5), ("tpm", 1.5))
ok(r.get("ids") == ["p-pts-14.5", "p-tpm-1.5"] and N["p"] == 1, f"Polymarket, first ask: its games read once ({N['p']})")
r = ask("polymarket", ("pts", 19.5), ("reb", 5.5))
ok(r.get("ids") == ["p-pts-19.5", "p-reb-5.5"] and N["p"] == 1, f"the next ask reads nothing ({N['p']})")

os.environ["BOOKS_CACHE_S"] = "1"
for f in os.listdir(D):
    os.utime(os.path.join(D, f), (time.time() - 5, time.time() - 5))
r = ask("polymarket", ("pts", 14.5), ("tpm", 1.5))
ok(N["p"] == 2, f"a list older than BOOKS_CACHE_S is read again ({N['p']})")
os.environ["BOOKS_CACHE_S"] = "0"
ask("polymarket", ("pts", 14.5), ("tpm", 1.5))
ask("polymarket", ("pts", 14.5), ("tpm", 1.5))
ok(N["p"] == 4, f"BOOKS_CACHE_S=0: read every ask, as before ({N['p']})")
print("ALL BOOKS CACHE CHECKS PASS" if not bad else f"{bad} BOOKS CACHE CHECK(S) FAILED")
sys.exit(1 if bad else 0)
