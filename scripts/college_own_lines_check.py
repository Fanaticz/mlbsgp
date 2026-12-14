#!/usr/bin/env python3
"""A college line Novig doesn't list (or has one side of), priced off Kalshi's and Polymarket's own books on it
(scan.college_lines, scan.college_own_legs; Max, 12-14: "It shouldn't just use 'if Novig is tight'. We have a fair
value list for this very reason", then "We keep having errors like this").

  python3 scripts/college_own_lines_check.py

A made-up CBB game (Duke at UNC) where Novig has a two-sided moneyline and nothing else two-sided, and Kalshi's feed
has deep tight books on a spread ladder and a total ladder. Checks:
  - an exchange's row read both ways round (the favourite's "wins by over" is the underdog's + line, an Over's No the Under);
  - a leg needs a tight book with size; a thin book alone, a wide one, or a line Novig already prices makes none;
  - Novig's own board is as before: no slip from this game (it has no tight Novig spread or total);
  - another book's board makes slips on it, every spread and total leg off Kalshi's book, no Novig outcome;
  - a rung of that book's that Kalshi doesn't list is moved along the curve from Kalshi's line;
  - a game Novig doesn't list at all is built off the board's own game (scan.college_stubs), on the other books only;
  - ↻ (scan_kalshi.college_again) reads Kalshi's book again, and leaves the leg where the book has gone.
No network, no key. Ends with ALL COLLEGE OWN LINES CHECKS PASS.
"""
import argparse
import os
import sys
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
os.environ.update(BOOK_LIVE="0", NOVIG_LIVE="0", KEEPALIVE="0")

fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


import scan  # noqa: E402
import sgp  # noqa: E402
import scan_kalshi  # noqa: E402

BOOKS = {}   # Kalshi's feed: ticker -> (bid, ask, size) of its Yes


def yes_book(p, size=3000):
    return (round(p - 0.01, 2), round(p + 0.01, 2), size)


def rung(kind, team, line, p, size=3000):
    tk = f"K-{kind}-{team}-{line:g}"
    BOOKS[tk] = yes_book(p, size)
    return (kind, team, line), {"ticker": tk, "event": "KXG"}


# Duke by about 5.5, total about 150.5: Kalshi's ladders
MK = dict([rung("cover", "DUKE", 3.5, 0.57), rung("cover", "DUKE", 5.5, 0.50), rung("cover", "DUKE", 8.5, 0.40),
           rung("tot", None, 147.5, 0.57), rung("tot", None, 150.5, 0.50), rung("tot", None, 153.5, 0.43),
           rung("cover", "DUKE", 20.5, 0.12, size=40),          # thin: no leg
           rung("h1cover", "DUKE", 2.5, 0.52)])
BOOKS["K-wide"] = (0.30, 0.60, 3000)
MK[("tot", None, 160.5)] = {"ticker": "K-wide", "event": "KXG"}
ABBR = {"Duke": "DUKE", "UNC": "UNC"}
GL = types.SimpleNamespace(feed_book=lambda b, r: BOOKS.get(r["ticker"]), feed_id=lambda b, r, yes: {"id": r["ticker"], "yes": bool(yes)})

# 1. the rows, both ways round
out = {}
scan.college_lines("kalshi", MK, ABBR, out, GL)
b = out[("cover", "Duke", "over", -5.5, False)]["books"][0]
u = out[("cover", "UNC", "over", 5.5, False)]
check(b[:3] == ("kalshi", 0.49, 0.51), f"Duke wins by over 5.5 is Duke -5.5: {b}")
check(u["books"][0][:3] == ("kalshi", 0.49, 0.51) and u["ex"]["kalshi"] == {"id": "K-cover-DUKE-5.5", "yes": False},
      f"and its No is UNC +5.5: {u['books'][0]}, {u['ex']}")
o, n = out[("tot", None, "over", 147.5, False)]["books"][0], out[("tot", None, "under", 147.5, False)]["books"][0]
check(o[1:3] == (0.56, 0.58) and n[1:3] == (0.42, 0.44), f"Over 147.5 at 56 / 58 is Under 147.5 at 42 / 44: {o}, {n}")
check(("cover", "Duke", "over", -2.5, True) in out, "the first half's spread is a first-half leg")

# 2. which lines make a leg
legs0 = [{"stat": "tot", "team": None, "side": "over", "line": 150.5, "half": False}]
xl = scan.college_own_legs("E1", out, legs0)
keys = {(L["stat"], L["team"], L["side"], L["line"], L["half"]) for L in xl}
check(("cover", "Duke", "over", -5.5, False) in keys and ("tot", None, "under", 147.5, False) in keys, f"a deep tight Kalshi book makes the leg ({len(xl)} legs)")
check(("tot", None, "over", 150.5, False) not in keys, "a line Novig's markets already made a leg on is left to them")
check(not any(L["line"] in (-20.5, 20.5) for L in xl), "a thin book alone (40 on it) makes no leg: no Novig bid and ask to hold it inside")
check(not any(L["line"] == 160.5 for L in xl), "a wide book makes no leg")
L = next(L for L in xl if L["stat"] == "cover" and L["team"] == "Duke" and L["line"] == -5.5)
check(L["xonly"] and L["fvb"] == ["kalshi"] and abs(L["p"] - 0.5) < 0.011 and L["width"] <= 0.05 and L["text"] == "Duke -5.5"
      and L["ex"] == {"kalshi": {"id": "K-cover-DUKE-5.5", "yes": True}}, f"the leg: Kalshi's book, its market kept for the refresh: {L['text']} {L['p']:.3f}")

# 3. the board. Novig: a two-sided moneyline, a one-sided spread, a total with a wide book
START = int((time.time() + 6 * 3600) * 1000)


def mkt(typ, desc, strike, a, b):
    return {"marketType": typ, "eventId": "E1", "description": desc, "strike": strike, "startsTs": START, "volume": 100,
            "outcomes": [{"outcomeId": f"{typ}-{strike}-0", "name": a[0], "subjectId": a[2], **({"bid": {"price": a[1], "qty": 900}} if a[1] else {})},
                         {"outcomeId": f"{typ}-{strike}-1", "name": b[0], "subjectId": b[2], **({"bid": {"price": b[1], "qty": 900}} if b[1] else {})}]}


ITEMS = [mkt("MONEY", "UNC @ Duke", 0, ("Duke", 0.68, "s1"), ("UNC", 0.30, "s2")),
         mkt("SPREAD", "UNC @ Duke", 5.5, ("Duke -5.5", 0.44, "s1"), ("UNC +5.5", None, "s2")),
         mkt("TOTAL", "UNC @ Duke t150.5", 150.5, ("Over 150.5", 0.35, None), ("Under 150.5", 0.35, None))]
scan.novig.catalog = lambda q: [dict(m) for m in ITEMS]


import builds  # noqa: E402

GAMES = {"KXG": {"day": time.strftime("%y%b%d", time.gmtime(START / 1000 - 5 * 3600)).upper(), "starts": START,
                 "teams": {"UNC": "North Carolina", "DUKE": "Duke"}, "mk": MK}}


def feed(name, ms):
    feed.lines = {}
    hit = builds.college_match(name, ms, GAMES)
    if hit:
        scan.college_lines("kalshi", MK, hit[1], feed.lines, GL)
    return {}


feed.books = {}


scan.college_feed = lambda a, sport="cbb": feed
a = argparse.Namespace(league="cbb", max_spread=0.05, alts=False, max=0)
rows, _ = scan.cfb_candidates(a)
check(not any(L.get("xonly") or L.get("curve") for c in rows for L in c["legs"]),
      f"Novig's own board takes only legs with a Novig outcome ({len(rows)} slips here: it lists no tight spread or total)")

PX_SPREAD = 6.5   # the other book's one spread: a rung Kalshi doesn't list


def listed(name, ms):
    def on(L):
        if L["stat"] == "cover" and not L["half"]:
            return abs(L["line"]) == PX_SPREAD
        return True
    on.lines = lambda stat, team: [(-PX_SPREAD if team == "Duke" else PX_SPREAD)] if stat == "cover" else []
    on.books = None
    on.own_w = True
    return on


rows, _ = scan.cfb_candidates(a, listed)
check(len(rows) > 0, f"another book's board makes slips on it: {len(rows)}")
ls = [L for c in rows for L in c["legs"] if L["stat"] in ("cover", "tot") and not L["half"]]
check(ls and all(L.get("xonly") or (L.get("curve") and L["curve"]["nv"] is None) for L in ls),
      "every spread and total leg is off Kalshi's book: none has a Novig outcome")
cv = [L for L in ls if L.get("curve")]
check(cv and all(abs(L["line"]) == PX_SPREAD and abs(L["curve"]["line"]) == 5.5 and L["curve"]["by"] == ["kalshi"] for L in cv),
      f"the book's own rung (6.5) is moved along the curve from Kalshi's 5.5: {sorted({L['text'] for L in cv})}")
d = next((L for L in cv if L["team"] == "Duke"), None)
check(d is not None and 0.42 < d["p"] < 0.49, f"Duke -6.5 reads between Kalshi's -5.5 (0.50) and -8.5 (0.40): {d and round(d['p'], 3)}")
tot = [L for L in ls if L["stat"] == "tot"]
check(tot and all(L.get("xonly") and L["fvb"] == ["kalshi"] for L in tot), "a total leg sits on Kalshi's own line, its logo Kalshi's")

# 3b. a game Novig doesn't list at all: a stand-in off the board's own game
st = scan.college_stubs({"E1": ITEMS}, [GAMES])
check(st == {}, "a game Novig lists gets no stand-in")
scan.novig.catalog = lambda q: []
listed.games = GAMES
rows2, _ = scan.cfb_candidates(a, listed)
check(len(rows2) > 0 and all(c["player"] == "UNC @ DUKE" and c["starts"] == START and str(c["id"]).startswith("x:") for c in rows2),
      f"a game Novig doesn't list is built off the board's own game and Kalshi's lines: {len(rows2)} slips, {rows2 and rows2[0]['label']}")
check(all(L.get("xonly") or (L.get("curve") and L["curve"]["nv"] is None) for c in rows2 for L in c["legs"]), "none of its legs has a Novig outcome")
rows3, _ = scan.cfb_candidates(a)
check(not rows3, "and Novig's own board has nothing from it")
no_start = {"KXG": {k: v for k, v in GAMES["KXG"].items() if k != "starts"}}
check(scan.college_stubs({}, [no_start]) == {}, "a game with no start time (Kalshi's ticker has the day alone) can't stand in")

# 4. the refresh
scan.open_outcomes = lambda league: {}
scan.live_books.book = lambda b, mid: BOOKS.get(mid)
c = next(c for c in rows if any(L.get("xonly") for L in c["legs"]) and len(c["legs"]) == 2)
c = dict(c, book="kalshi", legs=[dict(L, nv=None) for L in c["legs"]], legs_x=1.0)
x = next(L for L in c["legs"] if L.get("xonly"))
tk = x["ex"]["kalshi"]["id"]
was, old = BOOKS[tk], x["p"]
BOOKS[tk] = (round(was[0] + 0.04, 2), round(was[1] + 0.04, 2), 3000)
read = []
err = scan_kalshi.college_again(c, argparse.Namespace(league="cbb", max_spread=0.05), read)
moved = (x["p"] - old) * (1 if x["ex"]["kalshi"]["yes"] else -1)
check(err is None and abs(moved - 0.04) < 0.011 and c["legs"].index(x) in read, f"↻ reads Kalshi's book again: {old:.3f} to {x['p']:.3f}")
BOOKS[tk] = (0.10, 0.90, 3000)
now = x["p"]
err = scan_kalshi.college_again(c, argparse.Namespace(league="cbb", max_spread=0.05), [])
check(err is None and x["p"] == now, "with that book gone wide the fair value stands, and nothing says the leg closed on Novig")

# a moneyline is read off each team's own market, whichever the feed lists first (scan.college_lines; 12-14: the first
# come stayed, so the other team's No priced a team whose own market was there)
import game_lines  # noqa: E402
ML_BOOKS = {"A-ML": (0.60, 0.62, 900), "B-ML": (0.36, 0.38, 900)}
real_fb = game_lines.feed_book
game_lines.feed_book = lambda b, r: ML_BOOKS[r["ticker"]]
try:
    mlk = next(k for k, v in scan.COLLEGE_OWN.items() if v[0] == "ml")
    for order in (["A", "B"], ["B", "A"]):
        got = {}
        scan.college_lines("kalshi", {(mlk, x, None): {"ticker": x + "-ML"} for x in order}, {"Alpha": "A", "Beta": "B"}, got, game_lines)
        ids = {k[1]: v["ex"]["kalshi"]["id"] for k, v in got.items()}
        check(ids == {"Alpha": "A-ML", "Beta": "B-ML"} and all(len(v["books"]) == 1 for v in got.values()),
              f"a moneyline off each team's own market, {order[0]}'s listed first ({ids})")
finally:
    game_lines.feed_book = real_fb

print()
if fails:
    print(f"{len(fails)} FAILED")
    sys.exit(1)
print("ALL COLLEGE OWN LINES CHECKS PASS")
