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
    "prophetx": {("over", None, 47.5): {"ticker": "px-o47", "line": 47.5}},   # (12-24; a line the others don't list, so their cases stand)
}
FEED = {("kalshi", "K-PHI3"): (0.50, 0.52, 4000), ("kalshi", "K-O44"): (0.47, 0.49, 3000), ("kalshi", "K-PHI"): (0.61, 0.63, 5000),
        ("polymarket", "pm-dal-plus"): (0.47, 0.49, 2500),   # DAL +3.5: PHI -3.5 is 0.51 / 0.53
        ("polymarket", "pm-o44"): (0.46, 0.50, 2000), ("prophetx", "px-o47"): (0.38, 0.40, 900)}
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
X3 = ("kalshi", "polymarket", "prophetx")
ok(more.books == X3 and asked[-1] == (X3, "nfl", False), "the three exchanges read, no REST order books")
ok(more({"DAL", "PHI"}, 1000, "over", None, 47.5) == ([("prophetx", 0.38, 0.40, 900)], {"prophetx": {"id": "px-o47", "yes": True}}), "ProphetX's off its live feed (12-24)")
ok(game_lines.feed_lines("nfl", skip="prophetx").books == X3, "a ProphetX board's too: its own row is a list's price")
bk, ids = more({"DAL", "PHI"}, 1000, "cover", "PHI", 3.5)
ok(("kalshi", 0.50, 0.52, 4000) in bk, "Kalshi's Yes book off its feed")
pm = next(b for b in bk if b[0] == "polymarket")
ok(near(pm[1], 0.51) and near(pm[2], 0.53) and pm[3] == 2500, "Polymarket's short-side market turned round")
ok(ids == {"kalshi": {"id": "K-PHI3", "yes": True}, "polymarket": {"id": "pm-dal-plus", "yes": False}}, f"the markets read: {ids}")
bk, ids = more.leg({"DAL", "PHI"}, 1000, [(("cover", "PHI", 3.5), False)])   # DAL +3.5: the No
ok(any(b[0] == "kalshi" and near(b[1], 0.48) and near(b[2], 0.50) for b in bk), "a No leg: 1 - the Yes ask, 1 - the Yes bid")
ok(ids["kalshi"] == {"id": "K-PHI3", "yes": False} and ids["polymarket"] == {"id": "pm-dal-plus", "yes": True}, "a No leg's markets")
ok(game_lines.feed_lines("nfl", skip="kalshi").books == ("polymarket", "prophetx"), "the board's own exchange is not read twice")
ok(game_lines.feed_lines("nhl").books == X3, "NHL lines on the three")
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
ok(sp["nv_spread"] == sp0["spread"] and sp["ids"] == sp0["ids"] and sp["bids"] == sp0["bids"], "Novig's own book and ids are as they were (its width kept as nv_spread)")
ok(sp["spread"] == max(sp["w"]), "the line's width is the books' that priced it (12-14)")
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

# 6. Polymarket's NHL (Max, 12-9: "Add Polymarket websocket for nhl"): one real game as Polymarket listed it on 12-9
# (scripts/fixtures/poly_nhl_event.json, cut down: NJ a 66c favourite at home to DET)
import json  # noqa: E402
import poly_live  # noqa: E402
EV = json.load(open(os.path.join(ROOT, "scripts", "fixtures", "poly_nhl_event.json")))
P._EVENTS["nhl"] = [(4102444800000, EV["slug"], EV)]
g = P.nfl_line_rows(types.SimpleNamespace(before=None), ids_only=True, league="nhl")[EV["slug"]]
ok({k: len(v) for k, v in g.items() if isinstance(v, list)} == {"win": 2, "cover": 6, "over": 8, "tt": 12}, "the game's winner, spreads, totals and team totals")
ok({r["team"] for r in g["win"]} == {"DET", "NJ"}, "Polymarket's NJD is the data's NJ (scan.NHL_TEAM)")
nj = next(r for r in g["cover"] if r["team"] == "NJ" and r["line"] == 1.5)
ok(nj["ticker"] == "asc-nhl-det-nj-2026-12-09-pos-1pt5" + P.INV and (nj["bid"], nj["ask"]) == (0.43, 0.44), "NJ -1.5 is the short side of DET +1.5")
ok(not any("period" in str(r["ticker"]) or "-reg-" in r["ticker"] or "-p1-" in r["ticker"] for k in ("win", "cover", "over", "tt") for r in g[k]), "no period or regulation market")
ok("nhl" in poly_live.LEAGUES and "nhl" in game_lines.LEAGUES["polymarket"], "the feed and the line reader have the league")
P.events = lambda lg, *x, **k: [(4102444800000, EV["slug"], EV)] if lg == "nhl" else []
want = {"props": {("nhl", "jackhughes", "pts", "0.5")}, "slugs": set(), "sports": set()}
watch, idx, starts = poly_live.listing(["nhl"], gap=0, want=want)["nhl"]
ok(idx == {"jackhughes": {"pts": {"0.5": "astatc-nhl-det-nj-2026-12-09-pts-jachug-gte1"}}}, f"a skater's 1+ points is the scanners' 0.5, only where Novig or Kalshi has the line: {idx}")
ok("aec-nhl-det-nj-2026-12-09" in watch and "asc-nhl-det-nj-2026-12-09-pos-1pt5" in watch and "tsc-nhl-det-nj-2026-12-09-5pt5" in watch, "the lines near even money are watched with no board holding them")
ok("tsc-nhl-det-nj-2026-12-09-2pt5" not in watch and "asc-nhl-det-nj-2026-12-09-neg-3pt5" not in watch, "a far alternate is not (Over 2.5 at 97c)")
ok(not any("-p1-" in x or "-reg-" in x or x.endswith("-ot") for x in watch), "no market the scanners don't read")
ok(poly_live.line_near("cbb", "ml", {"bestBidQuote": {"value": "0.40"}, "bestAskQuote": {"value": "0.42"}})
   and poly_live.line_near("cbb", "tt", {"bestBidQuote": {"value": "0.40"}, "bestAskQuote": {"value": "0.42"}})
   and poly_live.line_near("cfb", "cover", {"bestBidQuote": {"value": "0.40"}, "bestAskQuote": {"value": "0.42"}})
   and not poly_live.line_near("cfb", "h1tot", {"bestBidQuote": {"value": "0.02"}, "bestAskQuote": {"value": "0.04"}}), "college basketball's and football's lines near even money")

# 7. college basketball's main lines off the three (Max, 12-9: "For CBB main lines, use the other 3")
import scan_kalshi as K  # noqa: E402
LIVE["on"] = True
DAY = "26DEC09"
import scan_prophetx as X  # noqa: E402


def px_down(a):
    raise SystemExit("prophetx.co refused (this check's)")


X.px_cbb_games = X.px_cfb_games = px_down   # (ProphetX not read: Kalshi's and Polymarket's still count)
K.cfb_games = lambda a, sm=None: {DAY + "DUKEUNC": {"day": DAY, "teams": {"DUKE": "Duke", "UNC": "North Carolina"}, "mk": {
    ("ml", "DUKE", 0.0): {"ticker": "KC-DUKE", "event": "E"}, ("cover", "DUKE", 4.5): {"ticker": "KC-DUKE4", "event": "E"},
    ("tot", None, 150.5): {"ticker": "KC-T150", "event": "E"}, ("tt", "DUKE", 77.5): {"ticker": "KC-TT", "event": "E"}}}}
P.cfb_rows = lambda a, sport="cfb": {"cbb-unc-duke": {"day": DAY, "starts": 1, "teams": {"UNC": "North Carolina", "DUKE": "Duke"}, "mk": {
    ("cover", "DUKE", 4.5): {"ticker": "pc-unc-plus" + P.INV, "event": "cbb-unc-duke"}}}}
FEED.update({("kalshi", "KC-DUKE"): (0.66, 0.68, 3000), ("kalshi", "KC-DUKE4"): (0.50, 0.52, 3000), ("kalshi", "KC-T150"): (0.49, 0.51, 3000),
             ("kalshi", "KC-TT"): (0.49, 0.51, 3000), ("polymarket", "pc-unc-plus"): (0.47, 0.49, 2500)})
TS = 1796860800000   # 2026-12-10 00:00 UTC: the evening of the 9th, US Eastern


def cmarket(typ, names, bids, strike, desc="UNC @ DUKE t"):
    m = market(typ, names, bids, strike)
    m.update(startsTs=TS, description=desc)
    return m


cms = [cmarket("MONEY", ("UNC", "DUKE"), (0.30, 0.64), 0), cmarket("SPREAD", ("UNC +4.5", "DUKE -4.5"), (0.46, 0.48), 4.5),
       cmarket("TOTAL", ("Over 150.5", "Under 150.5"), (0.47, 0.49), 150.5), cmarket("TEAM_TOTAL", ("Over 77.5", "Under 77.5"), (0.47, 0.49), 77.5, "Duke 77.5 TEAM_TOTAL"),
       cmarket("TOTAL_1H", ("Over 70.5", "Under 70.5"), (0.47, 0.49), 70.5)]
cms[3]["outcomes"][0]["subjectId"] = cms[3]["outcomes"][1]["subjectId"] = 2   # Duke's (the moneyline's second name)
base = [scan.two_way(m) for m in cms]
feed = scan.college_feed(types.SimpleNamespace(league="cbb"))
ok(feed is not None, "a feed is up: the exchanges' college games are read")
fn = feed("UNC @ DUKE", cms)
ok(fn == {"UNC": "North Carolina", "DUKE": "Duke"}, f"each team's name as Kalshi writes it, for team_names where Novig lists no team total (12-12, \"Why just ALB\"): {fn}")
cg = [scan.two_way(m) for m in cms]
ok(cg[1]["ex"][1] == {"kalshi": {"id": "KC-DUKE4", "yes": True}, "polymarket": {"id": "pc-unc-plus", "yes": False}}, f"DUKE -4.5 on both exchanges: {cg[1].get('ex')}")
names = []
# Novig's book here is 6c wide: past the pass's 5c it does not count beside the exchanges (12-14; as a prop's, and the minute's refresh)
f = scan.line_fair([scan.nv_side(base[1], 1), ("kalshi", 0.50, 0.52, 3000), ("polymarket", 0.51, 0.53, 2500)], scan.NV_LINE["max"], scan.KALSHI["spread"], names)
ok(near(cg[1]["p"][1], f[0]) and sorted(names) == ["kalshi", "polymarket"] and cg[1]["p"][1] != base[1]["p"][1],
   "the spread is the one rule's answer: the two exchanges', Novig's 6c book left out as on the refresh")
ok(cg[0]["ex"][0] == {"kalshi": {"id": "KC-DUKE", "yes": False}} and cg[0]["p"] != base[0]["p"], "the moneyline with Kalshi's, UNC as Duke's No")
ok(cg[2]["ex"][1] == {"kalshi": {"id": "KC-T150", "yes": False}} and cg[2]["p"] != base[2]["p"], "the total with Kalshi's")
ok(cg[3]["ex"][0] == {"kalshi": {"id": "KC-TT", "yes": True}} and cg[3]["p"] != base[3]["p"], "Duke's team total with Kalshi's (the other lines, 12-9)")
ok("ex" not in cg[4] and cg[4]["p"] == base[4]["p"], "a first-half total no exchange lists is Novig's alone")
Lc = scan.ex_leg({}, cg[1], 1)
ok(near(scan.ex_p(Lc, base[1], 1), f[0]), "a ↻ reads the same books (ex_p)")
import leg_refresh  # noqa: E402
run = types.SimpleNamespace(books={}, lines_off=set(), max_spread=scan.NV_LINE["max"], outcome=lambda sport, oid: (cms[1], 1))   # the pass's limit on Novig's book, as the server runs both
got = leg_refresh.price_line({"sport": "cbb", "nv": "SPREAD-1", "ex": Lc["ex"], "kalshi": {"id": "KC-TT", "yes": True}}, run, 0.05)
ok(got and near(got[0]["x"], f[0], 1e-5) and got[1] == "kalshi+polymarket", f"the refresh reads the same books as the pass: {got}")
run.max_spread = 0.08   # (the checks below read Novig's 6c book alone)
got = leg_refresh.price_line({"sport": "cbb", "nv": "SPREAD-1", "kalshi": {"id": "KC-DUKE4", "yes": True}}, run, 0.05)
ok(got and got[1] == "novig", "a college leg with no ex is Novig's alone on the refresh, as on the pass")
got = leg_refresh.price_line({"sport": "nhl", "nv": "SPREAD-1", "kalshi": {"id": "KC-DUKE4", "yes": True}}, run, 0.05)
ok(got and got[1] == "kalshi+novig", "an NHL line is refreshed now, with the exchange's book")
SER = []
K.cfb_games = lambda a, sm=None: SER.append(sorted(sm)) or {}
ok(scan.college_feed(types.SimpleNamespace(league="cfb"), "cfb") is not None and SER[-1] == sorted(K.CFB_SERIES),
   f"college football: every series Kalshi's college board reads ({SER[-1]})")
LIVE["on"] = False
ok(scan.college_feed(types.SimpleNamespace(league="cbb")) is None, "no feed: no college book is read")

# 8. Kalshi's NHL team totals (Max, 12-17, a Kalshi TOR o2.5 beside a Live FVs row at Novig's book alone: "Why isn't
# that FV on live feed?"): read for any book's NHL line and watched by the Kalshi feed; Kalshi's own NHL board still
# builds on its combos' three kinds. The market as Kalshi listed it on 12-17 (KXNHLTEAMTOTAL-26DEC17TORNJ-TOR3).
import kalshi_live  # noqa: E402
ok("KXNHLTEAMTOTAL" in kalshi_live.ALL_SERIES, "the Kalshi feed watches the NHL team totals")
ok("tt" not in builds.NHL_LINE_SERIES.values() and builds.NHL_FEED_SERIES["KXNHLTEAMTOTAL"] == "tt", "Kalshi's NHL board builds as before")
TTM = {"ticker": "KXNHLTEAMTOTAL-26DEC17TORNJ-TOR3", "event_ticker": "KXNHLTEAMTOTAL-26DEC17TORNJ", "floor_strike": 2.5,
       "occurrence_datetime": "2099-12-17T23:30:00Z", "yes_bid_dollars": "0.48", "yes_ask_dollars": "0.49",
       "yes_bid_size_fp": "900", "yes_ask_size_fp": "1200"}
K._markets = lambda series: [TTM] if series == "KXNHLTEAMTOTAL" else []
g = game_lines._read("kalshi", None, "nhl")
tt = (g.get("26DEC17TORNJ") or {}).get("tt") or []
ok(len(tt) == 1 and tt[0]["team"] == "TOR" and tt[0]["line"] == 2.5 and (tt[0]["bid"], tt[0]["ask"], tt[0]["size"]) == (0.48, 0.49, 900.0),
   f"Kalshi's TOR over 2.5 read as the NHL team total row: {g}")

print(f"feed_lines_check: {N[0]} checks · PASS")
