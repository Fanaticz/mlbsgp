#!/usr/bin/env python3
"""Novig's NBA builds scan on the shared builders (Max, 12-8: "Make everything consistent ... let's not have multiple
files where we treat things differently").

  python3 scripts/novig_shared_check.py      # prints PASS

No network and no key. Made-up Novig markets for two Denver teammates go through scan.shared_nba, which runs the
same builders as Kalshi, Polymarket and ProphetX (scan_kalshi.candidates) on Novig's own lines. Checked: the slips
are those builders' (their pairs, floors and three-leg rule), each leg is Novig's own outcome, and what Novig won't
quote (nba_builds.CANT, CANT_UNDER) is not built.
"""
import math
import os
import sys
import time

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
os.environ["NOVIG_LIVE"] = "0"          # no feed files: the catalog stand-in below
os.environ["NBA_DATA_DIR"] = __import__("tempfile").mkdtemp()   # nothing written beside the real boards
import argparse  # noqa: E402
import nba_builds  # noqa: E402
import novig  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import sgp  # noqa: E402

bad = 0


def ok(cond, what):
    global bad
    print(("ok   " if cond else "FAIL ") + what)
    bad += 0 if cond else 1


d, by = sgp.load()
team = {}
for p in d["players"]:
    team.setdefault(p["team_abbr"], []).append(p)
# the data's top two scorers on one team, each with every stat's mean (the r's are the data's own)
den = sorted((p for p in team.get("DEN", []) if all(p.get(s + "_mean") for s in ("pts", "reb", "ast"))), key=lambda p: -p["pts_mean"])
ok(len(den) >= 2, "data: two Denver players with points, rebounds and assists")
A_, B_ = den[0], den[1]
START = int((time.time() + 3 * 3600) * 1000)
NAMES = {"pts": "POINTS", "reb": "REBOUNDS", "ast": "ASSISTS", "tpm": "THREE_POINTERS_MADE"}
SD = {"pts": 6.5, "reb": 3.0, "ast": 2.6, "tpm": 1.3}
n = [0]


def phi(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def market(p, stat, line, mean):
    n[0] += 1
    po = 1 - phi((line - mean) / SD[stat])
    po = min(max(po, 0.03), 0.97)
    mid = f"m{n[0]}"
    return {"marketId": mid, "marketType": NAMES[stat], "strike": line, "description": f"{p['name']} {line:g} {NAMES[stat]}",
            "eventId": "EV1", "startsTs": START, "volume": 5000,
            "outcomes": [{"name": f"Over {line:g}", "outcomeId": f"{mid}o", "subjectId": p["athlete_id"], "bid": {"price": round(po - 0.01, 3), "qty": 800}},
                         {"name": f"Under {line:g}", "outcomeId": f"{mid}u", "subjectId": p["athlete_id"], "bid": {"price": round(1 - po - 0.01, 3), "qty": 800}}]}


MKTS = []
for p in (A_, B_):
    mean = {s: p.get(s + "_mean") or 1.0 for s in NAMES}
    for s in NAMES:
        base = math.floor(mean[s]) + 0.5
        for k in range(-4, 5):
            line = base + k
            if line > 0:
                MKTS.append(market(p, s, line, mean[s]))
FETCHES = []


def fake_fetch(league="NBA", stats=tuple(novig.TYPES)):
    FETCHES.append((league, tuple(stats)))
    want = {novig.ALL_TYPES[s] for s in stats if s in novig.ALL_TYPES}
    return [m for m in MKTS if m["marketType"] in want]


novig.fetch = fake_fetch
K.kalshi_props = lambda before=None, series=None: {}   # Kalshi's double-double read: nothing listed (no network)
nba_builds.feed_pairs = lambda: {(str(A_["athlete_id"]), str(B_["athlete_id"])): (0.12, 2.5),
                                 (str(B_["athlete_id"]), str(A_["athlete_id"])): (0.12, 2.5)}
a = argparse.Namespace(before=None, max_spread=novig.MAX_SPREAD, unders=True, mates=True)
cands, _, _ = scan.shared_nba(a)
ok(bool(cands), f"slips built ({len(cands)})")
ok(len(set(FETCHES)) == len(FETCHES), f"each read of Novig's markets made once a pass ({sorted(set(FETCHES))})")
ids = {o["outcomeId"]: (m, o) for m in MKTS for o in m["outcomes"]}
ok(all(L["id"] in ids for c in cands for L in c["legs"]), "every leg is one of Novig's own outcomes")
ok(all(c["key"] == ",".join(L["id"] for L in c["legs"]) for c in cands), "the key is the legs' Novig ids")
ok(all((L["side"] == "over") == ids[L["id"]][1]["name"].startswith("Over") for c in cands for L in c["legs"]),
   "an Over leg is Novig's Over, an Under leg its Under")
ok(all(float(ids[L["id"]][0]["strike"]) == L["line"] for c in cands for L in c["legs"]), "each leg on the line its outcome is")
ok(not any(c.get("book") for c in cands), "no row says it is Kalshi's")
tags = {nba_builds.tag(c) for c in cands}
ok("pts3" in tags and "pairs" in tags, f"Points + 3s and pairs built ({sorted(tags)})")
ok("mates" in tags, "top teammates built")
ok("feed" in tags, "passer + scorer built (Novig takes it: not in CANT)")
ok("combined" not in tags and not any(c.get("kind") == "nest" for c in cands), "no combined-stat slip (CANT: Novig won't combine)")
ok(not any(L["stat"] == "dd" for c in cands for L in c["legs"]), "no double-double slip (CANT: Novig won't quote one)")
one = [c for c in cands if c.get("under") and " + " not in c["player"]]
two = [c for c in cands if c.get("under") and " + " in c["player"]]
ok(not one, "no one-player Under + Under (CANT_UNDER: Novig refuses)")
ok(bool(two), "teammates' Under + Under built")
ok(all(L["p"] >= 0.30 - 1e-9 for c in cands for L in c["legs"]), "every leg 30% or better (the shared --leg-min)")
ok(all(sgp.american(c["j"]) <= 700 for c in cands), "no slip longer than +700 (the shared --max-fair)")
pairs = {tuple(sorted(L["stat"] for L in c["legs"])) for c in cands if nba_builds.tag(c) == "pairs"}
ok(("ast", "pts") in pairs or ("ast", "reb") in pairs, f"Points + Assists / Rebounds + Assists are pairs again ({sorted(pairs)})")
ok(all(c["r"] >= 0.15 - 1e-9 for c in cands if nba_builds.tag(c) == "pairs"), "every pair at r 0.15 or better")
tri = [c for c in cands if len(c["legs"]) == 3]
ok(bool(tri), f"three of his own built ({len(tri)})")
ok(all(c.get("tri_fix") == K.TRI_FIX for c in tri if c.get("rs")), "three legs on the pair r's carry TRI_FIX for the refresh")
td = [c for c in tri if c.get("td")]
ok(bool(td) and all(sorted(L["stat"] for L in c["legs"]) == ["ast", "pts", "reb"] for c in td)
   and all(L["line"] == 9.5 for c in td for L in c["legs"] if L["stat"] != "pts"), f"triple-doubles: 10+ rebounds, 10+ assists and points ({len(td)})")
tens = [c for c in cands if c.get("ten")]
ok(all(len(c["legs"]) == 2 and all(L["line"] == 9.5 for L in c["legs"]) for c in tens), f"10+ / 10+ slips on the 10+ lines ({len(tens)})")
ok(nba_builds.PTS_FLOOR_LINE["novig"] == 6.5 and nba_builds.PTS_FLOOR_LINE["kalshi"] == 9.5, "the points floor: 7+ on Novig, 10+ on Kalshi")
ok("novig" not in nba_builds.CAPPED and "prophetx" not in nba_builds.CAPPED and "polymarket" in nba_builds.CAPPED, "no cap on Novig and ProphetX")
K.BOOK_OF_EV = "novig"
b = K.board_opts(K.parser().parse_args(["--league", "nba"]), "nba")
K.BOOK_OF_EV = "kalshi"
ok(b.max == 0 and K.board_opts(K.parser().parse_args(["--league", "nba"]), "nba").max == 600, "board caps: none on Novig, Kalshi's 600")
# the stars: three legs whatever the points line (a star below --tri-pts)
nba_builds.STARS, K.STAR_KEYS = (B_["name"],), {novig.norm(B_["name"])}
low = argparse.Namespace(before=None, max_spread=novig.MAX_SPREAD, unders=True, mates=True)
saved = K.parser
K.parser = lambda: (lambda ap: (ap.set_defaults(tri_pts=99.0), ap)[1])(saved())
star = [c for c in scan.shared_nba(low)[0] if len(c["legs"]) == 3 and not c.get("td")]
K.parser = saved
ok(star and {c["player"] for c in star} == {B_["name"]}, f"a star gets three of his own below --tri-pts ({len(star)})")
ok(all(c["label"] == " · ".join(((n + " ") if n else "") + scan.leg_text(L) for n, L in zip([x.split(" ", 1)[-1] for x in c["player"].split(" + ")] if " + " in c["player"] else ["", "", ""], c["legs"])) for c in cands), "labels in Novig's words (13+ PTS · 2+ 3PM, Jokic U28.5 PTS)")
ok(len({c["key"] for c in cands}) == len(cands), "no slip twice")
ok(K.BOOK_OF_EV == "kalshi" and K.kalshi_props is not None, "the shared module is as it was after the pass")

# ---- Novig's Steals + Blocks: the shared nbastk builder (scan_kalshi.stock_candidates) on Novig's lines (12-8) ----
NAMES.update(stl="STEALS", blk="BLOCKS")
SD.update(stl=0.9, blk=0.8)
SM = []
for p in (A_, B_):
    for s_ in ("stl", "blk"):
        for line in (0.5, 1.5):
            m = market(p, s_, line, 1.4)
            for o in m["outcomes"]:   # Novig's own book on these: 30c wide
                o["bid"]["price"] = round(o["bid"]["price"] - 0.14, 3)
            SM.append(m)
MKTS += SM
KS = {}
for m in SM:
    p = A_ if m["outcomes"][0]["subjectId"] == A_["athlete_id"] else B_
    po = m["outcomes"][0]["bid"]["price"] + 0.15
    who = KS.setdefault(novig.norm(p["name"]), {"name": p["name"], "team": p["team_abbr"], "starts": START, "game": "G", "stats": {}})
    st = {"STEALS": "stl", "BLOCKS": "blk"}[m["marketType"]]
    who["stats"].setdefault(st, []).append({"line": float(m["strike"]), "ticker": "K" + m["marketId"], "event": "E", "bid": round(po - 0.01, 2),
                                            "ask": round(po + 0.01, 2), "size": 5000, "book": "kalshi", "sport": "nba"})
K.kalshi_props = lambda before=None, series=None: KS if series is K.STOCK_SERIES else {}
stk, _, _ = scan.shared_nba(argparse.Namespace(before=None, max_spread=novig.MAX_SPREAD, unders=True, mates=True, stock_r=-1.0), ("nbastk",))
K.kalshi_props = lambda before=None, series=None: {}
sids = {o["outcomeId"] for m in SM for o in m["outcomes"]}
ok(bool(stk) and all(c.get("kind") == "stocks" for c in stk), f"Novig steals + blocks: built by the shared builder ({len(stk)})")
ok(all(any(L["id"] in sids for L in c["legs"]) for c in stk) and all(L["id"] in {o["outcomeId"] for m in MKTS for o in m["outcomes"]} for c in stk for L in c["legs"]),
   "Novig steals + blocks: every leg is Novig's own outcome, one a steals or blocks leg")
ok(all(L["p"] >= 0.30 - 1e-9 for c in stk for L in c["legs"]), "Novig steals + blocks: legs 30%+")
ok(len({c["player"] for c in stk}) <= 2 and all(sum(1 for x in stk if x["player"] == c["player"] and len(x["legs"]) == 2) <= 2 for c in stk),
   "Novig steals + blocks: each player's two best pairs")

# ---- Novig's NBA Team board: the shared game-line builders (nbagame, nbaline) on Novig's lines (12-8) ----
import game_lines  # noqa: E402
import pinnacle  # noqa: E402
import scan_kalshi  # noqa: E402,F401
DEN = scan.NBA_TEAM.get(A_["team_abbr"], A_["team_abbr"])
GM, gid = [], [0]


def gmkt(typ, strike, names, pyes, subj=(None, None)):
    gid[0] += 1
    mid = f"g{gid[0]}"
    return {"marketId": mid, "marketType": typ, "strike": strike, "eventId": "EV1", "startsTs": START, "volume": 9000,
            "description": f"{DEN} @ MEM total" if typ == "TOTAL" else f"{names[0]} {typ}",
            "outcomes": [{"name": names[0], "outcomeId": mid + "a", "subjectId": subj[0], "bid": {"price": round(pyes - 0.01, 3), "qty": 900}},
                         {"name": names[1], "outcomeId": mid + "b", "subjectId": subj[1], "bid": {"price": round(1 - pyes - 0.01, 3), "qty": 900}}]}


GM += [gmkt("MONEY", 0, (DEN, "MEM"), 0.66, ("sD", "sM")),
       gmkt("TOTAL", 231.5, ("Over 231.5", "Under 231.5"), 0.5), gmkt("TOTAL", 229.5, ("Over 229.5", "Under 229.5"), 0.54)]
for ln, py in ((4.5, 0.52), (5.5, 0.49), (3.5, 0.56)):
    GM.append(gmkt("SPREAD", -ln, (f"{DEN} -{ln:g}", f"MEM +{ln:g}"), py))
for tm, sj, ln in ((DEN, "sD", 118.5), ("MEM", "sM", 113.5)):
    GM.append(gmkt("TEAM_TOTAL", ln, (f"Over {ln:g}", f"Under {ln:g}"), 0.5, (sj, sj)))
GM.append(gmkt("SPREAD_1H", -2.5, (f"{DEN} -2.5", "MEM +2.5"), 0.51))
GM.append(gmkt("TOTAL_1H", 116.5, ("Over 116.5", "Under 116.5"), 0.5))
novig.catalog = lambda q: [m for m in GM if m["marketType"] in q.get("marketType", "").split(",")]
game_lines.exchanges = lambda before=None, books=None: []
game_lines.pikkit = lambda away, home, starts=None: {}
pinnacle.lines = lambda lg: []
tm, _, _ = scan.shared_nba(argparse.Namespace(before=None, max_spread=novig.MAX_SPREAD, unders=True, mates=True), ("nbagame", "nbaline"))
gids = {o["outcomeId"] for m in GM for o in m["outcomes"]}
pids = {o["outcomeId"] for m in MKTS for o in m["outcomes"]}
games_ = [c for c in tm if c.get("kind") == "game"]
props_ = [c for c in tm if c.get("kind") != "game"]
ok(bool(games_), f"Novig Team board: the game's lines with each other ({len(games_)})")
ok(all(L["id"] in gids for c in games_ for L in c["legs"]) and all(c["key"] == ",".join(L["id"] for L in c["legs"]) for c in tm),
   "Novig Team board: every game-line leg is Novig's own outcome, keyed by them")
ok(all(L.get("lk") for c in games_ for L in c["legs"]), "Novig Team board: each line leg carries its line key (Compare)")
ok(all(" @ " in c["player"] and c["label"] == " · ".join(L["text"] for L in c["legs"]) for c in games_), "Novig Team board: the game's name, the lines' own words")
ok(bool(props_) and all(any(L["id"] in pids for L in c["legs"]) and any(L["id"] in gids for L in c["legs"]) for c in props_),
   f"Novig Team board: the best players with a line, one leg each ({len(props_)})")
ok(K.nba_game_rows is not scan.novig_game_rows and K.PROP_TEAM("GS") == "GS", "Novig Team board: the shared module is as it was after the pass")

# ---- ProphetX's NBA board: the same builders on its lines (scan_prophetx.candidates, 12-8) ----
import scan_prophetx as X  # noqa: E402
STAT_OF = {v: k for k, v in NAMES.items()}
PXL = {}
for m in MKTS:
    if m in SM:
        continue   # ProphetX lists no steals or blocks here
    p = A_ if m["outcomes"][0]["subjectId"] == A_["athlete_id"] else B_
    who = PXL.setdefault(novig.norm(p["name"]), {"event": 777, "game": "Denver Nuggets at Somebody", "starts": START, "lines": {}})
    who["lines"].setdefault(STAT_OF[m["marketType"]], []).append({"line": float(m["strike"]), "market": "px" + m["marketId"],
                                                                  "over": "px" + m["marketId"] + "o", "under": "px" + m["marketId"] + "u", "po": None, "pu": None})
X.px_lines = lambda before=None: PXL
was = (K.kalshi_props, K.BOOK_OF_EV)
px, _ = X.candidates(argparse.Namespace(before=None, max_spread=novig.MAX_SPREAD, unders=True, min_r=None, no_nest=False))
ok(bool(px), f"ProphetX: slips built ({len(px)})")
ok(all(str(L["id"]).startswith("px") and L["market"].startswith("px") for c in px for L in c["legs"]), "ProphetX: every leg is ProphetX's own line")
ok(all((L["outcome"] == X.OVER) == (L["side"] == "over") and str(L["id"]).endswith("o" if L["side"] == "over" else "u")
       for c in px for L in c["legs"]), "ProphetX: an Over on its Over line and outcome, an Under on its Under's")
ok(all(c["key"] == ",".join(str(L["id"]) for L in c["legs"]) and c["book"] == "prophetx" and c["event"] == 777
       and c["game"] == "Denver Nuggets at Somebody" for c in px), "ProphetX: key, book, event (a number) and game")
ptags = {nba_builds.tag(c) for c in px}
ok("pts3" in ptags and "pairs" in ptags and "mates" in ptags, f"ProphetX: Points + 3s, pairs, teammates ({sorted(ptags)})")
ok(not any(len(c["legs"]) == 3 for c in px) and "feed" not in ptags and not any(L["stat"] == "dd" for c in px for L in c["legs"]),
   "ProphetX: what its CANT lists (three legs, passer + scorer, double-doubles) not built")
ok(any(c.get("under") and " + " not in c["player"] for c in px), "ProphetX: one player's Under + Under built (it takes them)")
ok(any(c.get("ten") for c in px), "ProphetX: 10+ / 10+ built")
ok(len({c["key"] for c in px}) == len(px), "ProphetX: no slip twice")
ok((K.kalshi_props, K.BOOK_OF_EV) == was, "ProphetX: the shared module is as it was after the pass")

print("ALL NOVIG SHARED CHECKS PASS" if not bad else f"{bad} FAILED")
sys.exit(1 if bad else 0)
