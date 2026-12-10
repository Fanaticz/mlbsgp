#!/usr/bin/env python3
"""Fetch PM and Compare's Rescan on a Novig NBA slip of one game's lines: Kalshi's markets found by each leg's line key
(scan_books.kalshi_nba_lines; Max, 12-10: a DAL team total + 1H total at Kalshi +209 with "Open on Kalshi", "Yes" to
Kalshi's Bet on such slips). Kalshi's game lines are a made-up list (game_lines.exchanges stubbed). No network, no key.
Expected final line: "ALL KALSHI GAME LOOKUP CHECKS PASS"
"""
import os
import sys

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, HERE)
import game_lines  # noqa: E402
import scan_books as SB  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


STARTS = 1797000000000
ROWS = {("tt", "DAL", 112.5): {"ticker": "KXNBATEAMTOTAL-26DEC10PORDAL-DAL112", "event": "KXNBATEAMTOTAL-26DEC10PORDAL", "line": 112.5},
        ("h1over", None, 116.5): {"ticker": "KXNBA1HTOTAL-26DEC10PORDAL-116", "event": "KXNBA1HTOTAL-26DEC10PORDAL", "line": 116.5},
        ("cover", "DAL", 4.5): {"ticker": "KXNBASPREAD-26DEC10PORDAL-DAL4", "event": "KXNBASPREAD-26DEC10PORDAL", "line": 4.5}}
asked = []
game_lines.exchanges = lambda before=None, books=None, league="nba", firm=True: (asked.append((books, league, firm)) or
                                                                               [{"book": "kalshi", "teams": {"POR", "DAL"}, "starts": STARTS, "rows": ROWS}])


def row(*legs, player="POR @ DAL"):
    return {"player": player, "kind": "game", "starts": STARTS, "legs": [dict(L) for L in legs]}


TT = {"id": "nv-1", "stat": "tt", "line": 112.5, "side": "over", "lk": "tt|DAL|112.5", "text": "DAL team total Over 112.5"}
H1U = {"id": "nv-2", "stat": "h1tot", "line": 116.5, "side": "under", "lk": "h1over||116.5~n", "text": "1H Under 116.5"}
DOG = {"id": "nv-3", "stat": "cover", "line": 4.5, "side": "over", "lk": "cover|DAL|4.5~n", "text": "POR +4.5"}

got = SB.kalshi_nba_lines(row(TT, H1U))
ok(got == [{"id": ROWS[("tt", "DAL", 112.5)]["ticker"], "event": ROWS[("tt", "DAL", 112.5)]["event"], "yes": True},
           {"id": ROWS[("h1over", None, 116.5)]["ticker"], "event": ROWS[("h1over", None, 116.5)]["event"], "yes": False}],
   "a team total Over and a first-half Under: Kalshi's two markets, the Under its No: " + str(got))
ok(asked and asked[-1] == (["kalshi"], "nba", False), "Kalshi's NBA lines read alone, no order books")
got = SB.kalshi_nba_lines(row(DOG, TT))
ok(got[0] == {"id": ROWS[("cover", "DAL", 4.5)]["ticker"], "event": ROWS[("cover", "DAL", 4.5)]["event"], "yes": False},
   "the underdog's spread is the favourite's market's No")
for what, r in (("a line Kalshi does not list", row(dict(TT, lk="tt|DAL|113.5"), H1U)),
                ("a leg with no line key", row(dict(TT, lk=None), H1U)),
                ("another game", row(TT, H1U, player="BOS @ ATL")),
                ("teams that are not known", row(TT, H1U, player="Somewhere @ Elsewhere"))):
    try:
        SB.kalshi_nba_lines(r)
        ok(False, what + ": refused")
    except SB.No as e:
        ok(True, what + ": refused (" + str(e) + ")")

# on_kalshi takes that path only for an NBA game slip with no generic lookup
SB.LEAGUE[0] = "cbb"
try:
    SB.on_kalshi(row(TT, H1U), "novig", None, True)
    ok(False, "a CBB game slip is not looked up as an NBA one")
except SB.No as e:
    ok("not looked up" in str(e), "a CBB game slip is not looked up as an NBA one (" + str(e) + ")")
SB.LEAGUE[0] = "nba"
got = SB.on_kalshi(row(TT, H1U), "novig", None, True)
ok(got == {"ids": [ROWS[("tt", "DAL", 112.5)]["ticker"], ROWS[("h1over", None, 116.5)]["ticker"]]}, "on_kalshi --find on an NBA game slip: " + str(got))

print(f"\n{fails} KALSHI GAME LOOKUP CHECK(S) FAILED" if fails else "\nALL KALSHI GAME LOOKUP CHECKS PASS")
sys.exit(1 if fails else 0)
