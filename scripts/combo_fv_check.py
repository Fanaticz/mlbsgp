#!/usr/bin/env python3
"""combo_fv.py: the legs of the Kalshi parlays people are buying, each at its fair off the live feeds (Max, 12-31: "Can we add
FV and EV% if we can"). No network, no key: the feeds are files in a temp NOVIG_LIVE_DIR.

  1. A prop off Kalshi's and Polymarket's books is what the leg refresh makes it, the Over and the No each its own value.
  2. A leg with player protection is priced as the plain one.
  3. A game line no board holds is Kalshi's own book; one a board holds has the other exchanges' books too.
  4. Left out: a game that started, a sport the feeds don't watch, a wide book, a thin college line.
  7. A Polymarket leg: a prop at the same fair as Kalshi's, a line off Polymarket's own book or a board's, a sell leg its other side.
  8. While Novig's feed fills after a restart: a leg whose Novig market is in is priced, one whose is not waits.
  9. Polymarket's "Peach Bowl Winner" on a team: the fair of that team's moneyline in the game.
  6. "ready" only with most of Kalshi's markets on its feed.
  5. Novig's catalog is never read, and the boards' own files (leg_watch.json, leg_fv.json) are not written.
Expected final line: "ALL COMBO FV CHECKS PASS"
"""
import json
import os
import sys
import tempfile
import time

D = tempfile.mkdtemp(prefix="combo-fv-")
os.environ.update(NOVIG_LIVE_DIR=D, NV_QUOTES="0")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import combo_fv  # noqa: E402
import novig  # noqa: E402
import scan  # noqa: E402

NOW = time.time()
LATER, GONE = int((NOW + 5 * 3600) * 1000), int((NOW - 60) * 1000)
P, PM = "KXNBAPTS-26DEC31DENMIN-DENJMURRAY27-20", "pm-murray-20"
ML, HELD, OLD = "KXNFLGAME-27JAN02BALCIN-CIN", "KXNBASPREAD-26DEC31LALNOP-LAL4", "KXNBAGAME-26DEC31BOSNYK-BOS"
THIN, WIDE = "KXNCAAFGAME-26DEC31SMUUCLA-UCLA", "KXNBAGAME-26DEC31MILATL-ATL"
KM = {P: [0.44, 0.46, 900, 0], ML: [0.60, 0.62, 5000, 0], HELD: [0.50, 0.52, 2000, 0], OLD: [0.5, 0.52, 2000, 0], THIN: [0.7, 0.72, 5, 0], WIDE: [0.3, 0.6, 5000, 0]}
feeds = {"kalshi": ({"gen": 1, "props": {"nba": {"jamalmurray": {"pts": {"19.5": P}}}}, "starts": {t: GONE if t == OLD else LATER for t in KM}}, KM),
         "polymarket": ({"gen": 1, "props": {"nba": {"jamalmurray": {"pts": {"19.5": PM}}}}, "starts": {PM: LATER}}, {PM: [0.40, 0.42, 900, 0], "pm-lal": [0.54, 0.56, 2000, 0], "aec-cfb-byu-ga-2027-01-01": [0.12, 0.13, 50000, 0]})}
for book, (ix, m) in feeds.items():
    json.dump(ix, open(os.path.join(D, f"{book}_live_index.1.json"), "w"))
    json.dump({"book": book, "gen": 1, "index": f"{book}_live_index.1.json", "at": NOW, "state": "live", "m": m}, open(os.path.join(D, f"{book}_live.json"), "w"))
# Novig's feed: live, watching NBA points, with none on this player
novig.live_catalog = lambda q: [] if q.get("league") == "NBA" and q.get("marketType") == novig.ALL_TYPES["pts"] else None
KEY = "nba|o|00000001-aaaa-4bbb-8ccc-000000000001"
watch = {"at": NOW, "legs": {KEY: {"sport": "nba", "stat": "cover", "line": -3.5, "starts": LATER, "kalshi": {"id": HELD, "yes": True}, "polymarket": {"id": "pm-lal", "yes": True}}}}
json.dump(watch, open(os.path.join(D, "leg_watch.json"), "w"))
before = sorted(os.listdir(D))


def ok(c, m):
    assert c, m
    print("ok  ", m)


prot = P.replace("KXNBAPTS-", "KXNBAPTSPROT-")
a = combo_fv.run([P, "-" + P, prot, ML, HELD, "-" + HELD, OLD, THIN, WIDE, "KXEPLTOTAL-27JAN02ARSIPS-3", "KXNCAAWBGAME-26DEC31AB-A"])
L = a["legs"]
worst = lambda bid, ask: scan.sgp.devig_worst(ask, 1 - bid)[0]   # noqa: E731
near = lambda x, y: abs(x - y) < 1e-5   # noqa: E731
ok(near(L[P]["p"], (worst(.44, .46) + worst(.40, .42)) / 2) and L[P]["side"] == "over" and L[P]["line"] == 19.5, f"1. a prop: Kalshi's and Polymarket's books together ({L[P]['p']})")
ok(near(L["-" + P]["p"], (worst(.54, .56) + worst(.58, .60)) / 2) and L["-" + P]["side"] == "under", "1. its No, at its own value")
ok(L[prot]["p"] == L[P]["p"], "2. player protection: the plain leg's price")
ok(near(L[ML]["p"], worst(.60, .62)) and "key" not in L[ML], "3. a line no board holds: Kalshi's own book")
ok(L[HELD].get("key") == KEY and worst(.50, .52) < L[HELD]["p"] < worst(.54, .56), f"3. a line a board holds: Polymarket's book too ({L[HELD]['p']})")
ok(near(L["-" + HELD]["p"], worst(.48, .50)), "3. its No, off Kalshi's")
ok(set(L) == {P, "-" + P, prot, ML, HELD, "-" + HELD} and a["asked"] == 11, f"4. a started game, a thin college line, a wide book, soccer and women's college are left out ({len(L)} of {a['asked']})")
ok(sorted(os.listdir(D)) == before and json.load(open(os.path.join(D, "leg_watch.json"))) == json.loads(json.dumps(watch)) and not a["errors"], f"5. nothing written, no catalog read ({a['errors']})")
ok(a["ready"], "6. Kalshi's feed holds its markets: ready")
G = {"sport": "nba", "game": "nba-den-min-2026-12-31", "starts": LATER}
pl = {PM: dict(G, player="Jamal Murray", stat="pts", line=19.5), "-" + PM: dict(G, player="Jamal Murray", stat="pts", line=19.5), "pm-lal": G, "-pm-lal": G, "pm-gone": dict(G, starts=GONE), "pm-epl": dict(G, sport="epl")}
b = combo_fv.run([P, *pl], poly=pl)
L = b["legs"]
ok(L[PM]["p"] == L[P]["p"] and near(L["-" + PM]["p"], a["legs"]["-" + P]["p"]) and L["-" + PM]["side"] == "under", f"7. a Polymarket prop: the same leg, the same fair ({L[PM]['p']})")
ok(L["pm-lal"].get("key") == KEY and near(L["pm-lal"]["p"], a["legs"][HELD]["p"]) and near(L["-pm-lal"]["p"], worst(.44, .46)), "7. a line a board holds, and a sell leg off Polymarket's own book turned round")
ok(set(L) == {P, PM, "-" + PM, "pm-lal", "-pm-lal"} and L[PM]["game"] == L["pm-lal"]["game"] and b["ready"] and not b["errors"], f"7. a started game and soccer left out ({b['errors']})")
# A bowl sold as the game and as "Peach Bowl Winner": one fair, one game
B = {"sport": "cfb", "starts": LATER}
bw = {"tec-cfb-peach-2027-01-01-ga": dict(B, game="cfb-peach-2027-01-01"), "-tec-cfb-peach-2027-01-01-ga": dict(B, game="cfb-peach-2027-01-01"), "tec-cfb-rose-2027-01-01-tx": dict(B, game="cfb-rose-2027-01-01"),
      "-aec-cfb-byu-ga-2027-01-01": dict(B, game="cfb-byu-ga-2027-01-01"), "aec-cfb-byu-ga-2027-01-01": dict(B, game="cfb-byu-ga-2027-01-01")}
w = combo_fv.run([*bw], poly=bw)["legs"]
ok(w["tec-cfb-peach-2027-01-01-ga"] == w["-aec-cfb-byu-ga-2027-01-01"] and near(w["tec-cfb-peach-2027-01-01-ga"]["p"], worst(.87, .88)) and w["-tec-cfb-peach-2027-01-01-ga"] == w["aec-cfb-byu-ga-2027-01-01"]
   and "tec-cfb-rose-2027-01-01-tx" not in w, f"9. a bowl's winner is the team's moneyline in that game, either way round; with its game not listed, no fair ({w['tec-cfb-peach-2027-01-01-ga']})")
# Novig's feed part way back: his market is listed and not in yet, then in
def lv(live):
    mk = {"marketId": "m1", "marketType": novig.ALL_TYPES["pts"], "description": "Jamal Murray 19.5 POINTS", "strike": "19.5", "startsTs": LATER, "volume": 0, "eventId": "e",
          "outcomes": [{"outcomeId": "o", "name": "Over 19.5"}, {"outcomeId": "u", "name": "Under 19.5"}]}
    other = dict(mk, marketId="m2", description="Nikola Jokic 25.5 POINTS", strike="25.5")
    return ({"m": {k: [0, {"o": ["0.50", 900], "u": ["0.48", 900]}] for k in live}}, {"leagues": {"NBA": [mk, other]}})


was = novig.live_catalog, novig._live_load
novig.live_catalog = lambda q: None
novig._live_load = lambda: lv(["m2"])
c = combo_fv.run([P, ML])
ok(P not in c["legs"] and c["why"][P] == combo_fv.HELD and ML in c["legs"] and not c["novig"], "8. Novig lists his line and its feed does not hold it yet: held, not priced without it")
novig._live_load = lambda: lv(["m1"])
c = combo_fv.run([P, ML])
ok(P in c["legs"] and c["legs"][P]["p"] > L[P]["p"] + 0.01 and c["novig"] and not c["errors"], f"8. it is in, the rest of the stat not: priced ({c['legs'].get(P)}, {c['errors']})")
novig.live_catalog, novig._live_load = was
live = json.load(open(os.path.join(D, "kalshi_live.json")))
json.dump(dict(live, m={P: KM[P]}), open(os.path.join(D, "kalshi_live.json"), "w"))
ok(not combo_fv.run([P, ML])["ready"], "6. one connection of the feed back after a restart, the rest not: not ready")
os.remove(os.path.join(D, "kalshi_live.json"))
ok(not combo_fv.run([P])["ready"], "6. no feed: not ready")
print("ALL COMBO FV CHECKS PASS")
