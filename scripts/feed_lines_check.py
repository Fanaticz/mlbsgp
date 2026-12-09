#!/usr/bin/env python3
"""A game line priced off all three exchanges, the others' books taken off their live feeds (Max, 12-9: "All FVs
should be the same way. Use the websockets live feed and a blend based on liquidity"). No network, no key: the
exchanges' lists and feeds are made up here.

  game_lines.feed_lines   an exchange's book on a line off its feed, on the leg's side, and the market it was read off
  scan.feed_blend         Novig's own NFL / NHL line legs: Novig's book weighed with Kalshi's and Polymarket's
  builds.line_price       a Kalshi row: Novig's, its own and Polymarket's; the markets kept for the leg (ex_side)
  scan.ex_books           the same books read again for a ↻
  no feed                 nothing changes
"""
import os
import sys
import types

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import builds  # noqa: E402
import game_lines  # noqa: E402
import live_books  # noqa: E402
import scan  # noqa: E402

N = [0]


def ok(cond, what):
    N[0] += 1
    if not cond:
        print("FAIL:", what)
        sys.exit(1)


def near(a, b, tol=1e-6):
    return abs(a - b) <= tol


# the exchanges' lists: one NFL game, DAL @ PHI. Polymarket lists the spread from the short side (its id ends INV).
import scan_polymarket as P  # noqa: E402
ROWS = {
    "kalshi": {("cover", "PHI", 3.5): {"ticker": "K-PHI3", "line": 3.5, "team": "PHI"},
               ("over", None, 44.5): {"ticker": "K-O44", "line": 44.5},
               ("win", "PHI", 0.0): {"ticker": "K-PHI", "line": 0.0, "team": "PHI"}},
    "polymarket": {("cover", "PHI", 3.5): {"ticker": "pm-dal-plus" + P.INV, "line": 3.5, "team": "PHI"},
                   ("over", None, 44.5): {"ticker": "pm-o44", "line": 44.5}},
}
FEED = {("kalshi", "K-PHI3"): (0.50, 0.52, 4000), ("kalshi", "K-O44"): (0.47, 0.49, 3000), ("kalshi", "K-PHI"): (0.61, 0.63, 5000),
        ("polymarket", "pm-dal-plus"): (0.47, 0.49, 2500),   # DAL +3.5: PHI -3.5 is 0.51 / 0.53
        ("polymarket", "pm-o44"): (0.46, 0.50, 2000)}
LIVE = {"on": True}
asked = []


def fake_exchanges(before=None, books=game_lines.PM, league="nba", firm=True):
    asked.append((tuple(books), league, firm))
    return [{"book": b, "teams": {"DAL", "PHI"}, "starts": 1000, "rows": ROWS[b]} for b in books]


game_lines.exchanges = fake_exchanges
live_books._live = lambda src: {} if LIVE["on"] else None
live_books.book = lambda src, mid: FEED.get((src, mid)) if LIVE["on"] else None

# 1. feed_lines: each exchange's Yes book on the line, and the market it is
more = game_lines.feed_lines("nfl")
ok(more.books == ("kalshi", "polymarket") and asked[-1] == (("kalshi", "polymarket"), "nfl", False), "both exchanges read, no REST order books")
bk, ids = more({"DAL", "PHI"}, 1000, "cover", "PHI", 3.5)
ok(("kalshi", 0.50, 0.52, 4000) in bk, "Kalshi's Yes book off its feed")
pm = next(b for b in bk if b[0] == "polymarket")
ok(near(pm[1], 0.51) and near(pm[2], 0.53) and pm[3] == 2500, "Polymarket's short-side market turned round")
ok(ids == {"kalshi": {"id": "K-PHI3", "yes": True}, "polymarket": {"id": "pm-dal-plus", "yes": False}}, f"the markets read: {ids}")
bk, ids = more.leg({"DAL", "PHI"}, 1000, [(("cover", "PHI", 3.5), False)])   # DAL +3.5: the No
ok(any(b[0] == "kalshi" and near(b[1], 0.48) and near(b[2], 0.50) for b in bk), "a No leg: 1 - the Yes ask, 1 - the Yes bid")
ok(ids["kalshi"] == {"id": "K-PHI3", "yes": False} and ids["polymarket"] == {"id": "pm-dal-plus", "yes": True}, "a No leg's markets")
ok(game_lines.feed_lines("nfl", skip="kalshi").books == ("polymarket",), "the board's own exchange is not read twice")
ok(game_lines.feed_lines("nhl").books == ("kalshi",), "Polymarket has no NHL game lines")
ok(more({"DAL", "NYG"}, 1000, "cover", "PHI", 3.5) == ([], {}), "another game: no book")
ok(more({"DAL", "PHI"}, 1000 + 2 * game_lines.SAME_MS, "cover", "PHI", 3.5) == ([], {}), "the same teams a day later: no book")


# 2. Novig's own board: two_way with the feed's books
def market(typ, names, bids, strike, subj=(1, 2), qty=800):
    return {"eventId": "E1", "marketType": typ, "description": "DAL @ PHI", "strike": strike, "volume": 10, "startsTs": 1000,
            "outcomes": [{"name": n, "outcomeId": f"{typ}-{i}", "subjectId": s, "bid": {"price": b, "qty": qty}}
                         for i, (n, b, s) in enumerate(zip(names, bids, subj))]}


def slate():
    return [market("MONEY", ("DAL", "PHI"), (0.36, 0.60), 0), market("SPREAD", ("DAL +3.5", "PHI -3.5"), (0.44, 0.50), 3.5),
            market("TOTAL", ("Over 44.5", "Under 44.5"), (0.45, 0.49), 44.5), market("TEAM_TOTAL", ("Over 20.5", "Under 20.5"), (0.47, 0.49), 20.5)]


a = types.SimpleNamespace(before=None, max_spread=0.08)
plain = [scan.two_way(m) for m in slate()]
ok(all("ex" not in t for t in plain), "not blended until feed_blend has run")
items = slate()
scan.feed_blend(items, "nfl", a)
got = [scan.two_way(m) for m in items]
sp, sp0 = got[1], plain[1]
ok(sp["ex"][1] == {"kalshi": {"id": "K-PHI3", "yes": True}, "polymarket": {"id": "pm-dal-plus", "yes": False}}, "PHI -3.5 is both exchanges' line")
ok(sp["ex"][0]["kalshi"] == {"id": "K-PHI3", "yes": False}, "DAL +3.5 is Kalshi's No")
ok(sp0["p"][1] > sp["p"][1] > 0.51, f"PHI -3.5: Novig alone {sp0['p'][1]:.4f}, with the exchanges {sp['p'][1]:.4f}")
names = []
f = scan.line_fair([scan.nv_side(sp0, 1), ("kalshi", 0.50, 0.52, 4000), ("polymarket", 0.51, 0.53, 2500)], 1.0, scan.KALSHI["spread"], names)
ok(near(sp["p"][1], f[0]) and sorted(names) == ["kalshi", "novig", "polymarket"], "the one rule's own answer, all three counted")
ok(sp["spread"] == sp0["spread"] and sp["ids"] == sp0["ids"] and sp["bids"] == sp0["bids"], "Novig's own book and ids are as they were")
ml = got[0]
ok(ml["ex"][1] == {"kalshi": {"id": "K-PHI", "yes": True}} and ml["ex"][0] == {"kalshi": {"id": "K-PHI", "yes": False}}, "the moneyline both ways round")
ok(ml["p"][1] != plain[0]["p"][1] and ml["p"][0] != plain[0]["p"][0], "both sides of the moneyline priced with Kalshi's")
tot = got[2]
ok(set(tot["ex"][0]) == {"kalshi", "polymarket"} and tot["ex"][1]["kalshi"] == {"id": "K-O44", "yes": False}, "the total, Over and Under")
ok("ex" not in got[3] and got[3]["p"] == plain[3]["p"], "a team total no exchange lists is Novig's alone")
L = scan.ex_leg({"id": sp["ids"][1]}, sp, 1)
ok(L["ex"] == sp["ex"][1], "the leg carries the markets")
ok("ex" not in scan.ex_leg({}, plain[1], 1), "a leg with none carries nothing")

# 3. the same books again for a ↻
xb = scan.ex_books(L)
ok(sorted(b[0] for b in xb) == ["kalshi", "polymarket"] and any(near(b[1], 0.51) for b in xb), "ex_books reads both feeds on the leg's side")

# 4. a Kalshi row: Novig's, its own, and Polymarket's
builds.BOOK = types.SimpleNamespace(name="kalshi")
ak = types.SimpleNamespace(before=None, max_spread=0.08, kalshi_spread=0.05)
fm = builds.feed_more("nfl", ak)
r = {"bid": 0.50, "ask": 0.52, "size": 4000, "line": 3.5, "team": "PHI", "ticker": "K-PHI3"}
builds.line_price(r, (scan.nv_side(sp0, 1), "nv-yes", "nv-no"), None, ak, fm({"DAL", "PHI"}, 1000, "cover", "PHI", 3.5))
ok(near(r["p"], f[0]) and r["src"] == "both" and r["nv"] == ("nv-yes", "nv-no"), f"a Kalshi row is the same three books' price ({r.get('p')})")
ok(r["ex"] == {"polymarket": {"id": "pm-dal-plus", "yes": False}}, "the row keeps Polymarket's market, not its own")
ok(builds.ex_side({}, r, True)["ex"]["polymarket"]["yes"] is False and builds.ex_side({}, r, False)["ex"]["polymarket"]["yes"] is True, "the leg's side of it")
r2 = {"bid": 0.50, "ask": 0.52, "size": 4000, "line": 3.5, "team": "PHI", "ticker": "K-PHI3"}
builds.line_price(r2, (scan.nv_side(sp0, 1), "nv-yes", "nv-no"), None, ak)
ok("ex" not in r2 and r2["p"] != r["p"], "with no other book: Novig's and its own, as before")

# 5. no feed: nothing is read and nothing changes
LIVE["on"] = False
n = len(asked)
items = slate()
scan.feed_blend(items, "nfl", a)
ok(len(asked) == n or asked[-1][0] == (), "no exchange's list is read without a feed")
ok(all("_feed" not in m for m in items) and [scan.two_way(m) for m in items] == plain, "Novig's board is as it was")
ok(builds.feed_more("nfl", ak)({"DAL", "PHI"}, 1000, "cover", "PHI", 3.5) == ([], {}), "a Kalshi row gets no third book")
ok(scan.ex_books(L) == [], "a ↻ reads no book off a feed that is down")

print(f"feed_lines_check: {N[0]} checks · PASS")
