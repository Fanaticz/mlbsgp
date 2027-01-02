#!/usr/bin/env python3
"""poly_combos.py: the Polymarket US parlays people are buying, for the Parlays tab (Max, 12-31: "Can we add poly to this as well??").
No network, no key: a made-up Polymarket answers scan_polymarket.call.

  1. Buys and dollars by hand over several pages; a seller, a single market and a fill read twice are not counted.
  2. The hours, the most buys and the most dollars; the legs read once; an alert once.
  3. A leg's words, off markets as Polymarket had them 12-31, both ways round.
  4. How one ended, off its legs: a sell leg turned round, lost as soon as one leg is.
  5. A changed format or a refused read is said, and nothing is skipped or counted twice.
  6. A 429 half way: what was read is kept, no read while it rests, then on from the same page. It only reads: no call but GET.
Expected final line: "ALL POLY COMBOS CHECKS PASS"
"""
import json
import os
import sys
import tempfile
import time

D = tempfile.mkdtemp(prefix="poly-combos-")
os.environ.update(NOVIG_LIVE_DIR=D, NBA_DATA_DIR=D, POLY_COMBOS_PAGE_S="0.0001", POLY_COMBOS_LOOK_S="0", POLY_COMBOS_BACKFILL_H="3")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import poly_combos as C  # noqa: E402

NOW, calls = int(time.time()), []
LATER, GONE = C.iso(NOW + 7200), C.iso(NOW - 14400)


def ok(c, m):
    assert c, m
    print("ok  ", m)


def team(name, safe, code, lg):
    return {"name": name, "safeName": safe, "displayAbbreviation": code, "league": lg, "alias": name if lg == "nba" else safe.split(" ")[-1]}


HAWKS, BUCKS, BENGALS, RAVENS = team("Atlanta Hawks", "Hawks", "ATL", "nba"), team("Milwaukee Bucks", "Bucks", "MIL", "nba"), team("Cincinnati Bengals", "CIN Bengals", "CIN", "nfl"), team("Baltimore Ravens", "BAL Ravens", "BAL", "nfl")
LEEDS = dict(team("Leeds United FC", "Leeds United", "LEE", "epl"), alias="The Whites")


def mk(slug, t, v2, title, line=None, sides=(None, None), says=("Yes", "No"), q="", **md):
    m = {"slug": slug, "sportsMarketType": t, "sportsMarketTypeV2": "SPORTS_MARKET_TYPE_" + v2, "title": title, "question": q or title, "gameStartTime": LATER,
         "marketSides": [dict({"description": says[i], "long": i == 0}, **({"team": sides[i]} if sides[i] else {})) for i in (0, 1)]}
    if line is not None:
        m["line"] = line
    if md:
        m["metadata"] = md
    return m


G = "nba-mil-atl-2026-12-31"
WORDS = [
    (mk(f"asc-{G}-pos-3pt5", "basketball_team_full_game_spread", "SPREAD", "Atlanta Hawks wins by over 3.5 points", 3.5, (BUCKS, HAWKS)), "Bucks +3.5", "Hawks -3.5"),
    (mk(f"asc-{G}-fh-neg-1pt5", "basketball_team_first_half_spread", "SPREAD", "x", -1.5, (BUCKS, HAWKS)), "Bucks 1H -1.5", "Hawks 1H +1.5"),
    (mk(f"tsc-{G}-199pt5", "basketball_team_full_game_total", "TOTAL", "Over 199.5 total points", 199.5, says=("Over", "Under"), q="Will the total in MIL Bucks vs. ATL Hawks be more than 199.5?"), "Bucks/Hawks o199.5", "Bucks/Hawks u199.5"),
    (mk(f"tsc-{G}-tt-atl-fh-48pt5", "basketball_team_total_points_first_half", "TOTAL", "x", 48.5, (HAWKS, HAWKS), teamId=25), "Hawks 1H TT o48.5", "Hawks 1H TT u48.5"),
    (mk(f"aec-{G}-v2", "basketball_team_full_game_winner", "MONEYLINE", "x", None, (BUCKS, HAWKS)), "Bucks ML", "Hawks ML"),
    (mk("aec-nfl-bal-cin-2026-12-31-v2", "football_team_full_game_winner", "MONEYLINE", "x", None, (RAVENS, BENGALS)), "Ravens ML", "Bengals ML"),
    (mk(f"atc-{G}-fh-atl", "basketball_team_first_half_winner", "PROP", "Atlanta Hawks wins 1st half", None, (HAWKS, HAWKS), teamId=25), "Hawks 1H ML", "Hawks not to win 1H"),
    (mk("atc-epl-lee-eve-2027-01-01-lee", "soccer_team_full_time_winner", "DRAWABLE_OUTCOME", "Leeds United FC (Reg. Time)", None, (LEEDS, LEEDS)), "Leeds United ML", "Leeds United not to win"),
    (mk("atc-epl-lee-eve-2027-01-01-draw", "soccer_team_full_time_winner", "DRAWABLE_OUTCOME", "Tie (Reg. Time)"), "Tie", "No: Tie"),
    (mk(f"astatc-{G}-ast-dysdan-gte2", "basketball_player_assists", "PROP", "x", 2, playerName="Dyson Daniels", statLabel="Ast"), "Dyson Daniels 2+ AST", "Dyson Daniels U1.5 AST"),
    (mk(f"astatc-{G}-dd-kelwar", "basketball_player_double_double", "PROP", "x", None, playerName="Kel'el Ware", statLabel="DD"), "Kel'el Ware double-double", "Kel'el Ware no double-double"),
    (mk("aec-atp-one-two-2026-12-31", "tennis_match_winner", "MONEYLINE", "x", None, says=("Dino Prizmic", "Jil Two")), "Dino Prizmic ML", "Jil Two ML"),
    (mk(f"astatc-{G}-race90-atl", "basketball_game_race_to_points", "PROP", "Atlanta Hawks first to 90 points", 90, teamId=25), "Atlanta Hawks first to 90 points", "No: Atlanta Hawks first to 90 points"),
    (mk("atc-cfb-byu-ga-2027-01-01-winner-1q-ga", "football_team_first_quarter_winner", "PROP", "Georgia", q="Will Georgia win the first quarter?", teamId=1256), "Georgia 1Q ML", "Georgia not to win 1Q")]
bad = [f"{m['slug']}: {C.words(m, False)} / {C.words(m, True)}" for m, y, n in WORDS if (C.words(m, False), C.words(m, True)) != (y, n)]
ok(not bad, f"3. {len(WORDS)} kinds of leg, both ways round: {'; '.join(bad) or 'Bucks +3.5 / Hawks -3.5'}")
i = C.leg_info(WORDS[9][0])
ok((i["sport"], i["game"], i["player"], i["stat"], i["line"], i["lg"]) == ("nba", G, "Dyson Daniels", "ast", 1.5, "NBA") and C.leg_info(WORDS[4][0])["game"] == G, "3. a prop's stat and line as the boards have them, its game the moneyline's")

MKT = {m["slug"]: m for m, _, _ in WORDS}
A, B, S = WORDS[0][0]["slug"], WORDS[9][0]["slug"], WORDS[4][0]["slug"]
COMBO = {"crossd-crowd": [(A, "SIDE_SELL"), (B, "SIDE_BUY")], "caoc-whale": [(S, "SIDE_BUY"), (B, "SIDE_BUY")], "crossd-one": [(A, "SIDE_BUY"), (S, "SIDE_BUY")]}
fills, SETTLE = [], {}


def fill(sym, ago, k, p, side="SIDE_BUY"):
    fills.append({"tradeId": f"t{len(fills)}", "symbol": sym, "price": f"{p:.4f}", "qtyDecimal": f"{k:.4f}", "aggressorSide": side, "executedTime": C.iso(NOW - ago)[:-1] + ".123456789Z"})


for n in range(1600):
    fill("crossd-crowd", 100 + n, 100, 0.02)
fill("caoc-whale", 5000, 100000, 0.2)
fill("caoc-whale", 200, 100000, 0.2)
fill("crossd-one", 9000, 10, 0.5)
fill("crossd-one", 200, 100000, 0.5, "SIDE_SELL")
fill(A, 200, 100000, 0.5)
mode = {}


def call(method, path, body=None, query=None, signed=True, **_):
    calls.append((method, path, dict(query or {})))
    if path == "/v1/rfqs/trades":
        if mode.get("busy") and query.get("cursor") == "100":
            return 429, {"message": "slow down"}
        if mode.get("down"):
            return 503, {"message": "feed coverage gap"}
        got = sorted((f for f in fills if query["startTime"] <= f["executedTime"][:19] + "Z" < query["endTime"]), key=lambda f: f["executedTime"], reverse=True)
        o = int(query.get("cursor") or 0)
        return 200, {"trades": [dict(f, **mode.get("fill", {})) for f in got[o:o + 100]], "cursor": str(o + 100) if o + 100 < len(got) else ""}
    if path == "/v1/combos":
        L = COMBO.get(query["symbol"])
        return 200, {"combos": [{"id": query["symbol"], "legs": [{"symbol": s, "side": x} for s, x in L]}] if L else []}
    if path.startswith("/v1/market/slug/"):
        return 200, {"market": MKT[path.rsplit("/", 1)[1]]}
    if path.endswith("/settlement"):
        s = path.split("/")[-2]
        return (200, {"settlement": SETTLE[s]}) if s in SETTLE else (404, {})
    raise AssertionError(path)


C.P.call = call
T = C.Track()
a = T.one()
row = lambda l, s: next((r for r in a["lists"][l] if r[0] == s), [])   # noqa: E731
ok(not a["error"] and row("n1", "crossd-crowd")[1:3] == [1600, 3200] and len([c for c in calls if c[2].get("cursor")]) > 0, f"1. 1,600 buys at $2 are $3,200, over pages ({row('n1', 'crossd-crowd')} {a['error']})")
ok(a["combos"]["crossd-one"]["n"] == 1 and A not in a["combos"], "1. a seller and a single market are not counted")
ok(row("usd1", "caoc-whale")[1:] == [1, 20000, 100000, 20000] and row("usd4", "caoc-whale")[1:3] == [2, 40000] and a["lists"]["usd4"][0][0] == "caoc-whale" and not row("n1", "crossd-one"), "2. an hour, four hours, the most dollars first")
c = a["combos"]["crossd-crowd"]
ok([x["text"] for x in c["L"]] == ["Hawks -3.5", "Dyson Daniels 2+ AST"] and c["tk"] == f"-{A},{B}" and c["who"] == ["", "Dyson Daniels"] and c["book"] == "poly" and a["legs"][B]["stat"] == "ast", "2. its legs, a sell leg turned round")
ok(sorted((x["t"], x["kind"]) for x in a["alerts"]) == [("caoc-whale", "one"), ("crossd-crowd", "buys")], f"2. an alert each ({[(x['t'], x['kind']) for x in a['alerts']]})")
n = len([c for c in calls if c[1] != "/v1/rfqs/trades"])
T.put("through", a["through"] - 600)
a = T.one()
ok(a["combos"]["crossd-crowd"]["n"] == 1600 and len(a["alerts"]) == 2 and len([c for c in calls if c[1] != "/v1/rfqs/trades"]) == n, "2. read again: nothing counted twice, no leg asked again, no alert again")
for m, what in (({"down": 1}, "answered 503"), ({"fill": {"price": None}}, "format changed")):
    mode.clear()
    mode.update(m)
    T.db.execute("DELETE FROM seen WHERE ts>?", (NOW - 700,)) if "fill" in m else None
    T.put("through", NOW - 600)
    a = T.one()
    ok(what in a["error"] and a["through"] == NOW - 600 and a["combos"]["crossd-crowd"]["n"] == 1600, f"5. said, and nothing skipped ({a['error']})")
mode.clear()
# a 429 half way: what was read is kept, no read while it rests, then on from the same page
T.part = None
T2 = C.Track(os.path.join(D, "again.db"))
mode["busy"] = 1
a = T2.one()
k = len([c for c in calls if c[1] == "/v1/rfqs/trades"])
b = T2.one()
ok("429" in a["error"] and "429" in b["error"] and len([c for c in calls if c[1] == "/v1/rfqs/trades"]) == k and T2.rest == 2 * C.REST_S, f"6. a 429: said, and no read while it rests ({b['error']})")
mode.clear()
T2.until, k = 0, len(calls)
a = T2.one()
ok(next(c for c in calls[k:] if c[1] == "/v1/rfqs/trades")[2].get("cursor") == "100" and not a["error"] and a["combos"]["crossd-crowd"]["n"] == 1600, f"6. then on from its page, each fill once ({a['combos']['crossd-crowd']['n']})")
# the games over: the Bucks +3.5 (0), Daniels made it, the Bucks lost
for j in T.all("SELECT slug, j FROM legs"):
    T.db.execute("UPDATE legs SET j=? WHERE slug=?", (json.dumps(dict(json.loads(j["j"]), starts=(NOW - 14400) * 1000)), j["slug"]))
T.db.execute("UPDATE combos SET checked=0")
T.put("through", NOW - 30)
SETTLE[A] = 0
a = T.one()
ok(a["combos"].get("crossd-one") is None and a["total"]["n"] == 0 and row("n4", "crossd-crowd"), "4. one leg lost is lost before the rest are in, and leaves the open list; one leg won is still open")
SETTLE.update({B: 1, S: 0})
T.db.execute("UPDATE combos SET checked=0"), T.db.execute("UPDATE legs SET checked=0")
a = T.one()
ok(a["combos"]["crossd-crowd"]["settle"] == 1 and a["combos"]["caoc-whale"]["settle"] == 0 and a["total"] == {"n": 2, "won": 1, "usd": 43200, "paid": 160000, "open": 0} and a["won"] == ["crossd-crowd"], f"4. Hawks -3.5 off the Bucks +3.5 at 0: hit; the other lost ({a['total']})")
ok({m for m, _, _ in calls} == {"GET"}, "6. it only reads")
ok(json.load(open(os.path.join(D, "poly_combos.json")))["combos"].keys() == a["combos"].keys(), "the answer is written for server.js")
print("ALL POLY COMBOS CHECKS PASS")
