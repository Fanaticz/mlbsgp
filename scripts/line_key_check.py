#!/usr/bin/env python3
"""The one key every book's NBA game-line wording is matched on (.claude/skills/nba-sgp-fv/line_key.json): each
book's words for the same line come out as the same key, and a leg is priced off the right side of each book.
No network. Last line: ALL LINE KEY CHECKS PASS."""
import os
import sys

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv")
sys.path[:0] = [HERE, os.path.join(HERE, "..", "nba-ast-pts-sgp")]
import game_lines as G  # noqa: E402
import scan_kalshi as K  # noqa: E402
import scan_polymarket as P  # noqa: E402
import scan_prophetx as X  # noqa: E402

bad = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        bad.append(what)


# every team: each name and code a book has used comes back as the key's code
for c, t in G.KEY["teams"].items():
    for w in [c, t["nick"], f"{t['city']} {t['nick']}"] + t["also"]:
        got = G.code(w)
        if got != c and not (w == t["city"] == "Los Angeles"):
            ok(False, f"{w!r} -> {got}, not {c}")
ok(True, f"{len(G.KEY['teams'])} teams: every name and code reads as its own code")
ok(G.code("LA", ("LAL", "LAC")) is None and G.code("LA Clippers", ("LAL", "LAC")) == "LAC" and G.code("Los Angeles Lakers", ("LAL", "LAC")) == "LAL",
   "the two LA teams: told apart by their nicknames, never by \"LA\"")
ok(G.code("San Antonio Spurs @ Dallas Mavericks") is None and G.code("Spurs team total", ("SAS", "DAL")) == "SAS",
   "words naming two teams are neither; a market's words among the game's two")
ok(len(G.KEY["teams"]) == 30, "30 NBA teams")

# each exchange's reader names its markets from the key
ok(K.NBA_GAME_SERIES == G.KEY["books"]["kalshi"], "Kalshi's NBA series are the key's")
ok(P.NBA_LINES == G.KEY["books"]["polymarket"] and P.NBA_CODE.get("SA") == "SAS" and P.NBA_CODE.get("GS") == "GSW"
   and P.NBA_CODE.get("PHO") == "PHX", "Polymarket's markets and team codes are the key's")
ok(X.NBA_GAME_SUB == G.KEY["books"]["prophetx"] and X.NBA_CODE.get("NY") == "NYK", "ProphetX's markets and codes are the key's")
kinds = set(G.KEY["kinds"])
ok(all(set(v.values()) <= kinds for v in G.KEY["books"].values()), "every book's market reads as one of the key's kinds")

# the same line in each book's words: one key
same = {
    "DAL team total Over 108.5": [G.cands("tt", "DAL", "SAS", 108.5, "over")[0][0], ("tt", "DAL", 108.5)],
    "SAS -8.5 / DAL +8.5": [G.cands("cover", "SAS", "DAL", -8.5, "over")[0][0], G.cands("cover", "DAL", "SAS", 8.5, "over")[0][0]],
    "the game Over 224.5": [G.cands("tot", None, None, 224.5, "over")[0][0], G.cands("tot", None, None, 224.5, "under")[0][0]],
}
for what, ks in same.items():
    ok(len(set(ks)) == 1, f"{what}: one key {ks[0]}")
ok(G.cands("cover", "SAS", "DAL", -8.5, "over")[0][1] is True and G.cands("cover", "DAL", "SAS", 8.5, "over")[0][1] is False,
   "\"SAS -8.5\" is the line's Yes, \"DAL +8.5\" its No")
ok(G.cands("tot", None, None, 224.5, "under")[0][1] is False, "an Under is its line's No")
ok(G.key_str(("tt", "DAL", 108.5)) == "tt|DAL|108.5" and G.key_str(("over", None, 224.0)) == "over||224"
   and G.key_str(("win", "DAL", 0.0)) == "win|DAL|0", "the server's names of a line (as JS writes a number)")
# the first quarter and half (12-8): a two-way first-half moneyline is tried both ways round, as the game's; a three-way
# winner (Kalshi's: a tie loses) is only its own team's Yes, never the other team's No
ok(G.cands("h1ml", "SAS", "DAL", 0, "over") == [(("h1ml", "SAS", 0.0), True), (("h1ml", "DAL", 0.0), False)],
   "a two-way first-half moneyline: its own team's, or the other team's No")
ok(G.cands("h1win", "SAS", "DAL", 0, "over") == [(("h1win", "SAS", 0.0), True)] and G.cands("q1win", "SAS", "DAL", 0, "over") == [(("q1win", "SAS", 0.0), True)],
   "a three-way 1H / 1Q winner: its own team's Yes alone")
ok(G.cands("h1win", "SAS", "DAL", 0, "under") == [] and G.cands("q1win", "SAS", "DAL", 0, "under") == [],
   "a three-way winner's No side: nothing (never the Yes price)")
ok(G.cands("q1cover", "DAL", "SAS", 2.5, "over") == [(("q1cover", "SAS", 2.5), False)] and G.cands("q1tot", None, None, 57.5, "under") == [(("q1over", None, 57.5), False)],
   "1Q: \"DAL +2.5\" is SAS -2.5's No, an Under the total's No")
mk = {(3, "spread", None, -2.5): {"home": (0.52, -108), "away": (0.48, 100)}, (3, "total", None, 57.5): {"over": (0.5, -110), "under": (0.5, -110)},
      (1, "moneyline", None, 0.0): {"home": (0.6, -150), "away": (0.4, 140)}, (0, "moneyline", None, 0.0): {"home": (0.7, -233), "away": (0.3, 200)}}
ok(G.pin_pair(mk, G.cands("q1cover", "SAS", "DAL", -2.5, "over"), "SAS") == (-108, 100) and G.pin_pair(mk, G.cands("q1tot", None, None, 57.5, "under"), "SAS") == (-110, -110)
   and G.pin_pair(mk, G.cands("h1ml", "DAL", "SAS", 0, "over"), "SAS") == (140, -150) and G.pin_pair(mk, G.cands("q1win", "SAS", "DAL", 0, "over"), "SAS") is None,
   "Pinnacle: 1Q spread and total off its period 3, the two-way 1H moneyline off period 1, no three-way winner")
ok(set(G.KEY["books"]["kalshi"]) >= {"KXNBA1Q", "KXNBA1QSPREAD", "KXNBA1QTOTAL", "KXNBA1H"} and not any(k.startswith("basketball_team_first_quarter") or k == "basketball_team_first_half_winner" for k in G.KEY["books"]["polymarket"]),
   "Kalshi's 1Q winner, spread, total and 1H winner are read; Polymarket's quarters and 1H winner are not (no new slips there)")

# a book's rows on the key: the leg's side, each read as the one rule for a game line takes a book (book_util.line_fair)
rows = {"kalshi": {("tt", "DAL", 107.5): {"bid": 0.50, "ask": 0.52}, ("tt", "DAL", 109.5): {"bid": 0.43, "ask": 0.45},
                   ("tt", "SAS", 112.5): {"bid": 0.47, "ask": 0.49},
                   ("cover", "SAS", 8.5): {"bid": 0.50, "ask": 0.52}, ("win", "DAL", 0.0): {"bid": 0.25, "ask": 0.26}}}
fair = lambda bs: G.line_fair(bs, 0.04, G.PM_SPREAD)   # noqa: E731
# (until 12-8 Novig's 108.5 was the average of Kalshi's 107.5 and 109.5: the one rule reads a book on the line itself)
ok(G.exch_books(rows, G.cands("tt", "DAL", "SAS", 108.5, "over")) == [], "DAL Over 108.5: Kalshi lists 107.5 and 109.5, not 108.5: no book on it")
o, u = (G.exch_books(rows, G.cands("tt", "SAS", "DAL", 112.5, s_)) for s_ in ("over", "under"))
ok(o == [("kalshi", 0.47, 0.49, None)] and u and abs(fair(u)[0] - fair(o)[1]) < 1e-9, "SAS Over / Under 112.5: the Yes, and the No's own side of it")
dal = G.exch_books(rows, G.cands("cover", "DAL", "SAS", 8.5, "over"))
ok(dal and abs(fair(dal)[0] - fair(G.exch_books(rows, G.cands("cover", "SAS", "DAL", -8.5, "over")))[1]) < 1e-9, "DAL +8.5: SAS -8.5's No")
sas = G.exch_books(rows, G.cands("ml", "SAS", "DAL", 0.0, "over"))
ok(sas and 0.73 < fair(sas)[0] < 0.76, "SAS moneyline off a book that lists only \"DAL wins\": its No")

# Pikkit's books on the key, either side
pk = {"win|DAL|0": {"fd": [0.27, 0.76]}, "cover|SAS|8.5": {"fd": [0.52, 0.51]}, "tt|DAL|108.5": {"fd": [0.50, 0.54]}}
ok(G.posted(pk, G.cands("ml", "SAS", "DAL", 0.0, "over"))["fd"] == [0.76, 0.27], "Pikkit: the away team's moneyline is the home line's No")
ok(G.posted(pk, G.cands("cover", "DAL", "SAS", 8.5, "over"))["fd"] == [0.51, 0.52], "Pikkit: DAL +8.5 is SAS -8.5's No")
ok(G.posted(pk, G.cands("tt", "DAL", "SAS", 108.5, "under"))["fd"] == [0.54, 0.50], "Pikkit: a team total's Under")
ok("pin" in G.posted(pk, G.cands("tt", "DAL", "SAS", 108.5, "over"), (-110, -110)), "Pinnacle's own feed where Pikkit has no Pinnacle")

print("ALL LINE KEY CHECKS PASS" if not bad else f"{len(bad)} LINE KEY CHECK(S) FAILED")
sys.exit(1 if bad else 0)
