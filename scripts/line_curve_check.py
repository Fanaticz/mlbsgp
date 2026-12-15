#!/usr/bin/env python3
"""An NBA alt total's thin rung weighed against its game's main line moved along the curve (Max, 12-15, "Same FV
values?", then "Curve from the main line"): novig.curve_mark, book_util.curve_book, line_fair's "curve" book,
scan.two_way, game_lines.novig_nv / price, leg_refresh.price_line. No network, no key.

  python3 scripts/line_curve_check.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SK = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SK)
sys.path.insert(0, os.path.join(SK, "..", "nba-ast-pts-sgp"))
import novig  # noqa: E402
import scan  # noqa: E402
import book_util  # noqa: E402
import game_lines  # noqa: E402
import leg_refresh  # noqa: E402

FAILS = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)


def mk(mid, strike, ob, ub, oq, uq, typ="TOTAL", ev="e1", subj=None):
    o = [{"outcomeId": mid + "-o", "name": f"Over {strike}", "bid": {"price": str(ob), "qty": str(oq)}},
         {"outcomeId": mid + "-u", "name": f"Under {strike}", "bid": {"price": str(ub), "qty": str(uq)}}]
    if subj:
        for x in o:
            x["subjectId"] = subj
    return {"marketId": mid, "eventId": ev, "marketType": typ, "description": f"SAS @ CLE t{strike}", "strike": strike,
            "volume": 1, "startsTs": 9e15, "outcomes": o}


def slate():
    """SAS @ CLE as Max's screens had it (12-15): U 226.5 the deep main line, 228.5 with $17 on one side, 229.5 6c
    wide with $34 / $64 at the top, and 227.5 thin and out of line."""
    return [mk("m226", 226.5, 0.49, 0.49, 2000, 1500), mk("m228", 228.5, 0.425, 0.53, 17, 618),
            mk("m229", 229.5, 0.39, 0.55, 64, 34), mk("m227", 227.5, 0.44, 0.52, 40, 40)]


# -- curve_mark: the main line is the deep tight rung; every other rung carries it
items = novig.curve_mark(slate())
by = {m["strike"]: m for m in items}
ok("_curve" not in by[226.5], "the main line (deepest tight rung) carries no curve")
ok(all(by[x].get("_curve", {}).get("line") == 226.5 for x in (227.5, 228.5, 229.5)), "each alt rung carries the main line, 226.5")
ok(abs(by[228.5]["_curve"]["sd"] - 17.8) < 1e-9, "a game total's sd is 17.8")
thin_all = novig.curve_mark([mk("a", 226.5, 0.49, 0.49, 100, 100), mk("b", 228.5, 0.45, 0.52, 50, 50)])
ok(not any("_curve" in m for m in thin_all), "no deep main line: no rung carries a curve")
tt = novig.curve_mark([mk("t1", 115.5, 0.49, 0.49, 900, 900, "TEAM_TOTAL", subj="SAS"), mk("t2", 118.5, 0.45, 0.5, 30, 30, "TEAM_TOTAL", subj="SAS"),
                       mk("t3", 110.5, 0.49, 0.49, 900, 900, "TEAM_TOTAL", subj="CLE")])
ok(tt[1]["_curve"]["line"] == 115.5 and abs(tt[1]["_curve"]["sd"] - 11.3) < 1e-9, "a team total's rung moves off its own team's main line, sd 11.3")
ok("_curve" not in tt[2], "the other team's team total is its own group")
props = novig.curve_mark([mk("p1", 20.5, 0.49, 0.49, 900, 900, "POINTS"), mk("p2", 22.5, 0.4, 0.5, 30, 30, "POINTS")])
ok(not any("_curve" in m for m in props), "a player prop is never marked")

# -- curve_book: the normal curve, both sides, the width growing with the distance
cb = book_util.curve_book(by[229.5]["_curve"], 229.5, True)
ok(cb[0] == "curve" and abs(cb[1] - 0.4331) < 0.001, f"Over 229.5 off a 50% 226.5 at sd 17.8 is 43.3% ({cb[1]:.4f})")
cu = book_util.curve_book(by[229.5]["_curve"], 229.5, False)
ok(abs(cb[1] + cu[1] - 1) < 1e-9, "its Under is the other side")
ok(abs(cb[2] - (0.02 + 0.03)) < 1e-9, "its width: the main line's 2c and 1c a point, 3 points away")

# -- line_fair: a thin rung leans on the curve, a deep book carries it, nothing tight is still nothing
t = scan.two_way(by[229.5])
kal_thin, kal_deep = ("kalshi", 0.45, 0.48, 40), ("kalshi", 0.45, 0.48, 800)
nm = []
f = book_util.line_fair([scan.nv_side(t, 0), kal_thin, t["curve"][0]], 0.05, 0.05, nm)
ok(f and f[0] < 0.445, f"229.5: a $40 Kalshi book at 46.5% no longer sets the fair ({f[0]:.4f}, the curve 0.433)")
ok(nm == ["kalshi"] and f[3] != "curve", "the curve is never named in names or src")
f0 = book_util.line_fair([scan.nv_side(t, 0), kal_thin], 0.05, 0.05)
ok(f0 and abs(f0[0] - 0.45) < 0.005, "without the curve the thin book is the fair, as before")
fd = book_util.line_fair([scan.nv_side(t, 0), kal_deep, t["curve"][0]], 0.05, 0.05)
fd0 = book_util.line_fair([scan.nv_side(t, 0), kal_deep], 0.05, 0.05)
ok(fd == fd0, "a deep book on the rung: the curve does not count")
ok(book_util.line_fair([scan.nv_side(t, 0), t["curve"][0]], 0.05, 0.05) is None, "no book tight on the rung: no fair (the curve alone prices nothing)")

# -- two_way: Novig's own read of a thin rung is weighed with the curve
t227 = scan.two_way(by[227.5])
own = book_util.line_fair([("novig", 0.44, 0.48, 40)], 1.0, 0.0)[0]
ok(abs(t227["p"][0] - 0.4776) < abs(own - 0.4776) and t227["p"][0] > own + 0.015,
   f"Over 227.5: Novig's thin {own:.3f} pulled to the curve's 0.478 ({t227['p'][0]:.4f})")
t226 = scan.two_way(by[226.5])
ok(t226["curve"] == (None, None) and abs(t226["p"][0] - 0.5) < 1e-6, "the main line itself is unchanged")

# -- game_lines.novig_nv and price carry the curve
nvb = game_lines.novig_nv(by[229.5], 0, scan.two_way)
ok(nvb["curve"] and nvb["curve"][0] == "curve", "novig_nv carries the rung's curve book")
g = game_lines.price([(("over", None, 229.5), True)], nvb, {"kalshi": {("over", None, 229.5): {"bid": 0.45, "ask": 0.48, "size": 40}}}, 0.05)
ok(g and g["p"] < 0.445 and g["fvb"] == ["kalshi"], f"game_lines.price: 229.5 off Kalshi's thin book and the curve ({g and g['p']:.4f})")

# -- leg_refresh.price_line: the minute refresh weighs the curve too
saved = novig.live_where
try:
    novig.live_where = lambda ids: {ids[0]: (by[229.5], 0)}
    leg_refresh.live_books = type("LB", (), {"book": staticmethod(lambda src, i: (0.45, 0.48, 40) if src == "kalshi" else None)})
    run = leg_refresh.Run(0.05, 9e18)
    got = leg_refresh.price_line({"sport": "nba", "nv": "m229-o", "kalshi": {"id": "KXNBATOTAL-26DEC15SASCLE-230", "yes": True}}, run, 0.05)
    ok(got and got[0]["x"] < 0.445 and "curve" not in got[1], f"price_line: the refresh's read of Over 229.5 leans on the curve ({got and got[0]['x']})")
finally:
    novig.live_where = saved

# -- catalog: NBA only; LINE_CURVE=0 off
saved_l, saved_h = novig.live_catalog, novig.http_catalog
try:
    novig.live_catalog = lambda q: None
    novig.http_catalog = lambda q: slate()
    ok("_curve" in novig.catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME", "marketType": "TOTAL"})[1], "catalog marks NBA's rungs")
    ok(not any("_curve" in m for m in novig.catalog({"league": "NFL", "eventStatus": "OPEN_PREGAME", "marketType": "TOTAL"})), "another league's are not marked")
    novig.CURVE_ON = False
    ok(not any("_curve" in m for m in novig.catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME", "marketType": "TOTAL"})), "LINE_CURVE=0: none marked")
finally:
    novig.live_catalog, novig.http_catalog, novig.CURVE_ON = saved_l, saved_h, True

print(f"{len(FAILS)} FAILED" if FAILS else "ALL LINE CURVE CHECKS PASS")
sys.exit(1 if FAILS else 0)
