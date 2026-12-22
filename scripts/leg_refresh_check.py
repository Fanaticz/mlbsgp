#!/usr/bin/env python3
"""leg_refresh.py, every leg priced again each minute (Max, 12-5: "What if we just updated every FV every 1 minute?").
No network, no key: Novig's catalog stood in for (novig.fetch / novig.catalog),
Kalshi's and Polymarket's feeds as files in a temp NOVIG_LIVE_DIR, in the shape docs/live_books_plan.md gives them.
Where live_books.py isn't there yet, a stand-in reads those files the same way.

  1. A prop on Novig alone: Novig's book on the line, each side its own worst case (as scan.two_books has it).
  2. A prop Novig has no row on, with a deep Kalshi book in its feed: Kalshi's book.
  3. A prop on Novig and Kalshi: the two weighed by depth over width (two_books' rule).
  4. An NHL skater named as Kalshi names him (Nicholas Paul, Novig's Nick Paul): found through NHL_ALIAS.
  5. An NBA game line: the tightest of Novig's book on the outcome and the exchanges', averaged with any within a
     cent; a wider one left out. A No (yes: false) is the No's own fair value.
  6. A CBB line: Novig's book inside --max-spread; a wide one left out; an exchange ticker on it not read.
  7. A leg whose game has started is skipped; one on a player Novig and the feeds don't list is left out.
  8. Novig's catalog is read once a league a run; leg_fv.json is written whole; one JSON summary line on stdout.
  9. Time-boxed: with no time left nothing is priced, the file is still written and the summary says so.
 10. A Polymarket-only prop: priced where scan.two_books takes the feeds (sport=, more=); else left out.
 11. leg_fv.json "books": a book's 8th value says whether it was walked (Novig's off its catalog: the top alone); the
     done line counts the legs with Novig counted off its top.
 12. A full run with Novig's catalog unread (a 429, a network error): the sport's props and lines keep their last read
     and the done line names the sport; a leg the run read and could not price still drops out.
 15. One game a leg (12-22): only books on the leg's own game price it. Novig, Kalshi or Polymarket on his next game
     (this week's line pulled, next week's on the same number) is no book for it.
 16. A double-double (12-22): the lower of its market and what his 10+ points, rebounds and assists make, as the pass
     (price.dd_reconcile), and a player whose 10+ lines can't be read into it is left out, not priced at the market.
Expected final line: "ALL LEG REFRESH CHECKS PASS"
"""
import contextlib
import inspect
import io
import json
import os
import sys
import tempfile
import time
import types

D = tempfile.mkdtemp(prefix="leg-refresh-")
os.environ.update(NOVIG_LIVE_DIR=D, NOVIG_LIVE="0", NV_QUOTES="0")
os.environ["LEG_DEPTH_NEAR"] = "0"   # (the walk itself is checked here, its price within 15c; the 3c price since 12-22: depth_check.py)
HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SKILL)
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import novig  # noqa: E402
import scan  # noqa: E402
import sgp  # noqa: E402

n = 0


def ok(c, m):
    global n
    assert c, m
    n += 1
    print("ok  ", m)


def near(a, b, tol=1e-6):
    return a is not None and b is not None and abs(a - b) <= tol


NOW = time.time()
LATER = int((NOW + 5 * 3600) * 1000)
U = lambda i: f"0000000{i}-aaaa-4bbb-8ccc-00000000000{i}"   # noqa: E731

# ---- the exchanges' feeds, as kalshi_live.py and poly_live.py write them
feeds = {
    "kalshi": {"index": {"gen": 3, "props": {
        "nfl": {"isaiahlikely": {"rec": {"4.5": "KXNFLREC-LIKELY-5"}}, "zayflowers": {"rec": {"5.5": "KXNFLREC-FLOWERS-6"}}},
        "nhl": {"nicholaspaul": {"pts": {"0.5": "KXNHLPTS-PAUL-1"}}}}, "starts": {}},
        "m": {"KXNFLREC-LIKELY-5": [0.44, 0.46, 900, 0], "KXNFLREC-FLOWERS-6": [0.55, 0.57, 2000, 0],
              "KXNHLPTS-PAUL-1": [0.10, 0.80, 5, 0],   # (wide: not a book)
              "KXNBASPREAD-BOS-3": [0.50, 0.52, 2000, 0]}},
    "polymarket": {"index": {"gen": 4, "props": {"nfl": {"markandrews": {"yds": {"30.5": "pm-andrews-31"}}}}, "starts": {}},
                   "m": {"pm-andrews-31": [0.40, 0.42, 3000, 0], "pm-bos-3": [0.48, 0.52, 3000, 0]}},
}
for book, f in feeds.items():
    idx = f"{book}_live_index.{f['index']['gen']}.json"
    with open(os.path.join(D, idx), "w") as fh:
        json.dump(f["index"], fh)
    live = {"book": book, "gen": f["index"]["gen"], "index": idx, "at": NOW, "state": "live", "why": None, "n": len(f["m"]), "m": f["m"]}
    with open(os.path.join(D, f"{book}_live.json"), "w") as fh:
        json.dump(live, fh)
    with open(os.path.join(D, f"{book}_live_status.json"), "w") as fh:
        json.dump({k: v for k, v in live.items() if k != "m"}, fh)

# live_books.py (section 2) where it is there; else a stand-in reading the same files
if not os.path.exists(os.path.join(SKILL, "live_books.py")):
    lb = types.ModuleType("live_books")

    def _feed(src):
        try:
            with open(os.path.join(D, f"{src}_live.json")) as fh:
                b = json.load(fh)
            if b.get("state") != "live" or time.time() - float(b.get("at") or 0) > 10:
                return None, None
            with open(os.path.join(D, os.path.basename(b["index"]))) as fh:
                return b, json.load(fh)
        except (OSError, ValueError, KeyError):
            return None, None

    def _book(src, mid):
        b, _ = _feed(src)
        v = (b or {}).get("m", {}).get(mid)
        return (v[0], v[1], v[2]) if v else None

    def _find(src, sport, name, stat, line):
        b, ix = _feed(src)
        if not b:
            return None
        key, by = novig.norm(name), ((ix.get("props") or {}).get(sport) or {})
        who = by.get(key) or (by.get(scan.NHL_ALIAS.get(key, key)) if sport == "nhl" else None) or {}
        mid = who.get(stat, {}).get(str(float(line)))
        v = b["m"].get(mid) if mid else None
        return (mid, v[0], v[1], v[2]) if v else None

    lb.book, lb.find, lb.status = _book, _find, lambda src: None
    sys.modules["live_books"] = lb
    print("(live_books.py not there yet: a stand-in reads the feed files)")

import leg_refresh  # noqa: E402

NEW = {"sport", "more"} <= set(inspect.signature(scan.two_books).parameters)
print(f"(scan.two_books {'takes the feeds (sport=, more=)' if NEW else 'is the old one: the Kalshi feed is its Kalshi book'})")


# ---- Novig's catalog, stood in for
def prop(mid, name, typ, line, ob, ub, oq=800, uq=900, ev="E1", subj="s1", starts=LATER):
    return {"marketId": mid, "eventId": ev, "marketType": typ, "strike": line, "description": f"{name} {line} {typ}",
            "volume": 1000, "startsTs": starts,
            "outcomes": [{"outcomeId": mid + "-o", "name": f"Over {line}", "subjectId": subj, "bid": {"price": ob, "qty": oq}},
                         {"outcomeId": mid + "-u", "name": f"Under {line}", "subjectId": subj, "bid": {"price": ub, "qty": uq}}]}


def line(mid, typ, strike, b0, b1, o0, o1, starts=LATER):
    return {"marketId": mid, "eventId": "G" + mid, "marketType": typ, "strike": strike, "description": f"{mid} {typ}",
            "volume": 5000, "startsTs": starts,
            "outcomes": [{"outcomeId": o0, "name": "A", "bid": {"price": b0, "qty": 1000}},
                         {"outcomeId": o1, "name": "B", "bid": {"price": b1, "qty": 1000}}]}


PROPS = {"NFL": [prop("m1", "Isaiah Likely", "RECEPTIONS", 4.5, 0.45, 0.52),          # 45 / 48: Novig alone... and Kalshi's
                 prop("m2", "Isaiah Likely", "RECEIVING_YARDS", 49.5, 0.40, 0.57, 300, 400),
                 prop("m3", "Mark Andrews", "RECEPTIONS", 3.5, 0.50, 0.47, subj="s2")],
         "NHL": [prop("h1", "Nick Paul", "POINTS", 0.5, 0.38, 0.59, subj="s3")]}
LINES = {"NBA": [line("g1", "SPREAD", -3.5, 0.50, 0.47, U(1), U(2))],
         "NCAAB": [line("c1", "TOTAL", 141.5, 0.49, 0.48, U(3), U(4)), line("c2", "SPREAD", -7.5, 0.40, 0.40, U(5), U(6))]}
CALLS = []


def fake_fetch(league="NBA", stats=()):
    CALLS.append(("fetch", league, tuple(stats)))
    types_ = {novig.ALL_TYPES[s] for s in stats}
    return [m for m in PROPS.get(league, []) if m["marketType"] in types_]


def fake_catalog(query):
    CALLS.append(("catalog", query.get("league")))
    return list(LINES.get(query.get("league"), []))


novig.fetch, novig.catalog = fake_fetch, fake_catalog

WATCH = {"at": NOW, "legs": {
    "nfl|isaiah likely|yds|49.5": {"sport": "nfl", "player": "Isaiah Likely", "stat": "yds", "line": 49.5, "sides": ["under"], "starts": LATER},
    "nfl|isaiah likely|rec|4.5": {"sport": "nfl", "player": "Isaiah Likely", "stat": "rec", "line": 4.5, "sides": ["under"], "starts": LATER},
    "nfl|zay flowers|rec|5.5": {"sport": "nfl", "player": "Zay Flowers", "stat": "rec", "line": 5.5, "sides": ["over"], "starts": LATER},
    "nfl|mark andrews|yds|30.5": {"sport": "nfl", "player": "Mark Andrews", "stat": "yds", "line": 30.5, "sides": ["over"], "starts": LATER},
    "nfl|nobody here|rec|2.5": {"sport": "nfl", "player": "Nobody Here", "stat": "rec", "line": 2.5, "sides": ["over"], "starts": LATER},
    "nfl|mark andrews|rec|3.5": {"sport": "nfl", "player": "Mark Andrews", "stat": "rec", "line": 3.5, "sides": ["over"],
                                 "starts": int((NOW - 60) * 1000)},
    "nhl|nicholas paul|pts|0.5": {"sport": "nhl", "player": "Nicholas Paul", "stat": "pts", "line": 0.5, "sides": ["over"], "starts": LATER},
    f"nba|o|{U(1)}": {"sport": "nba", "stat": "cover", "line": -3.5, "sides": ["x"], "starts": LATER, "nv": U(1),
                      "kalshi": {"id": "KXNBASPREAD-BOS-3", "yes": True}, "polymarket": {"id": "pm-bos-3", "yes": True}},
    f"nba|o|{U(2)}": {"sport": "nba", "stat": "cover", "line": 3.5, "sides": ["x"], "starts": LATER, "nv": U(2),
                      "kalshi": {"id": "KXNBASPREAD-BOS-3", "yes": False}},
    f"cbb|o|{U(3)}": {"sport": "cbb", "stat": "over", "line": 141.5, "sides": ["x"], "starts": LATER, "nv": U(3),
                      "kalshi": {"id": "KXNBASPREAD-BOS-3", "yes": True}},
    f"cbb|o|{U(5)}": {"sport": "cbb", "stat": "cover", "line": -7.5, "sides": ["x"], "starts": LATER, "nv": U(5)},
}}
with open(os.path.join(D, "leg_watch.json"), "w") as fh:
    json.dump(WATCH, fh)


def run(*argv):
    sys.argv = ["leg_refresh.py", "--once"] + list(argv)
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        leg_refresh.main()
    lines = [x for x in buf.getvalue().splitlines() if x.strip()]
    with open(os.path.join(D, "leg_fv.json")) as fh:
        return json.load(fh), lines


t0 = time.time()
fv, out = run()
legs = fv["legs"]
print(json.dumps(legs, indent=1))

# 8. the summary, the file, the catalog reads
ok(len(out) == 1 and json.loads(out[0])["type"] == "done", f"one JSON summary line on stdout: {out[-1] if out else None}")
done = json.loads(out[-1])
ok(done["legs"] == len(WATCH["legs"]) and done["priced"] == len(legs) and done["started"] == 1 and done["timed_out"] is False
   and done["left"] == done["legs"] - done["priced"] - 1 and isinstance(done["seconds"], (int, float)) and done["errors"] == [],
   f"... with its counts and seconds ({done['priced']} of {done['legs']} priced, 1 started, {done['seconds']} s)")
ok(t0 - 1 <= fv["at"] <= time.time(), "leg_fv.json's at is when the run began")
ok(not [x for x in os.listdir(D) if x.endswith(".tmp")], "written whole: no temp file left")
fetches = [c for c in CALLS if c[0] == "fetch"]
ok(sorted(c[1] for c in fetches) == ["NFL", "NHL"], f"Novig's props read once a league: {fetches}")
ok(set(fetches[[c[1] for c in fetches].index("NFL")][2]) == {"rec", "yds"}, "... every stat the league's legs ask in that one read")
cats = sorted(c[1] for c in CALLS if c[0] == "catalog")
ok(cats == ["NBA", "NCAAB"], f"Novig's game lines read once a sport: {cats}")

# 1. Novig alone: yards 40 / 43 (Kalshi doesn't list it)
fo, fu = sgp.devig_worst(1 - 0.57, 1 - 0.40)
y = legs.get("nfl|isaiah likely|yds|49.5") or {}
ok(near(y.get("over"), fo) and near(y.get("under"), fu), f"a prop on Novig alone: its book, each side its own worst case ({y})")
ok(fv["src"].get("nfl|isaiah likely|yds|49.5") == "novig", "... its source Novig")

# 3. Novig 45 / 48 (qty 800) and Kalshi 44 / 46 (900): by depth over width
nfo, nfu = sgp.devig_worst(0.48, 0.55)
kfo, kfu = sgp.devig_worst(0.46, 1 - 0.44)
wn, wk = (800 / 500 if 800 < 500 else 1.0) / 0.03, 1.0 / 0.02
r = legs.get("nfl|isaiah likely|rec|4.5") or {}
ok(near(r.get("over"), (wn * nfo + wk * kfo) / (wn + wk)) and near(r.get("under"), (wn * nfu + wk * kfu) / (wn + wk)),
   f"a prop on Novig and Kalshi: the two by depth over width ({r})")
ok(fv["src"].get("nfl|isaiah likely|rec|4.5") in ("kalshi+novig", "kalshi+novig+polymarket", "novig+polymarket"),
   f"... its sources, each book by name ({fv['src'].get('nfl|isaiah likely|rec|4.5')})")

# 2. no Novig row, Kalshi 55 / 57 with 2,000 contracts
z = legs.get("nfl|zay flowers|rec|5.5") or {}
zo, zu = sgp.devig_worst(0.57, 1 - 0.55)
ok(near(z.get("over"), zo) and near(z.get("under"), zu), f"a prop Novig doesn't list, Kalshi's deep book in its feed: Kalshi's ({z})")

# 4. NHL through the alias: Novig 38 / 41, Kalshi's book too wide to count
h = legs.get("nhl|nicholas paul|pts|0.5") or {}
ho, hu = sgp.devig_worst(0.41, 1 - 0.38)
ok(near(h.get("over"), ho) and near(h.get("under"), hu), f"an NHL skater as Kalshi names him, Novig's Nick Paul ({h})")

# 5. NBA spread: Novig 50 / 47 (3c), Kalshi 50 / 52 (2c, 2,000 on it), Polymarket 48 / 52 (4c, 3,000). Weighed as a
# prop is since 12-9 (book_util.depth_fair): each tight book by its size (to 500) over its width. Until then the
# tightest, averaged with any within a cent of it (Polymarket's left out).
nv0, nv1 = sgp.devig_worst(1 - 0.47, 1 - 0.50)
k0, k1 = sgp.devig_worst(0.52, 1 - 0.50)
p0, p1 = sgp.devig_worst(0.52, 1 - 0.48)
W3 = lambda a, b, c: (a / 0.03 + b / 0.02 + c / 0.04) / (1 / 0.03 + 1 / 0.02 + 1 / 0.04)   # noqa: E731
g = legs.get(f"nba|o|{U(1)}") or {}
ok(near(g.get("x"), W3(nv0, k0, p0)), f"an NBA line: Novig's, Kalshi's and Polymarket's, each by depth over width ({g})")

# The Live FVs page's books (leg_fv.json "books", 12-15): each book as read, on the Over (a prop) or the leg's own side
# (a line), with its share of the fair's weight; nothing prices off it.
BK = fv.get("books") or {}
gb = BK.get(f"nba|o|{U(1)}") or {}
ok(sorted(gb) == ["kalshi", "novig", "polymarket"], f"books: a line's three books, by name ({sorted(gb)})")
ok(gb.get("kalshi", [None] * 6)[:2] == [0.5, 0.52] and gb["kalshi"][4] == 2000, f"... Kalshi's top bid / ask and its size ({gb.get('kalshi')})")
ok(gb.get("novig", [None] * 6)[:2] == [0.5, 0.53], f"... Novig's on the leg's own side: its bid, 1 less the other side's ({gb.get('novig')})")
ok(abs(sum(v[5] for v in gb.values()) - 1) < 0.01 and near(gb["kalshi"][5], (1 / 0.02) / (1 / 0.03 + 1 / 0.02 + 1 / 0.04), 0.002),
   f"... each one's share of the weight, size over width ({[v[5] for v in gb.values()]})")
yb = BK.get("nfl|isaiah likely|yds|49.5") or {}
ok(list(yb) == ["novig"] and yb["novig"][:2] == [0.4, 0.43] and yb["novig"][5] == 1.0, f"books: a prop on Novig alone, its Over 40 / 43 ({yb})")
hb = BK.get("nhl|nicholas paul|pts|0.5") or {}
ok(hb.get("novig", [None] * 6)[5] == 1.0 and all(v[5] is None for k, v in hb.items() if k != "novig"),
   f"books: a wide book is listed but has no share ({hb})")
ok(set(BK) <= set(legs), "books: only legs this run priced")
ok(fv["src"].get(f"nba|o|{U(1)}") == "kalshi+novig+polymarket", f"... its sources ({fv['src'].get(f'nba|o|{U(1)}')})")
g2 = legs.get(f"nba|o|{U(2)}") or {}
ok(near(g2.get("x"), (nv1 / 0.03 + k1 / 0.02) / (1 / 0.03 + 1 / 0.02)), f"... the other side, a No on Kalshi (Polymarket not on it): each its own fair value ({g2})")
ok(set(g) == {"x"}, "a game line is kept as side x")

# 6. CBB
c0, _ = sgp.devig_worst(1 - 0.48, 1 - 0.49)
c = legs.get(f"cbb|o|{U(3)}") or {}
ok(near(c.get("x"), c0) and fv["src"].get(f"cbb|o|{U(3)}") == "novig", f"a CBB line: Novig's book alone, the ticker on it not read ({c})")
ok(f"cbb|o|{U(5)}" not in legs, "a CBB line on a 20c Novig book is left out (the boards' read stands)")

# 7.
ok("nfl|mark andrews|rec|3.5" not in legs, "a leg whose game has started is skipped")
ok("nfl|nobody here|rec|2.5" not in legs, "a leg no book lists is left out")

# 10. Polymarket alone
a = legs.get("nfl|mark andrews|yds|30.5")
if NEW:
    po, pu = sgp.devig_worst(0.42, 1 - 0.40)
    ok(a is not None and near(a.get("over"), po), f"a Polymarket-only prop: Polymarket's book ({a})")
else:
    ok(a is None, "a Polymarket-only prop: left out by the old two_books (it reads no Polymarket)")

# the feeds off (stale): props on Novig alone, the exchanges' books not read
for book in feeds:
    p = os.path.join(D, f"{book}_live.json")
    b = json.load(open(p))
    b["at"] = NOW - 3600
    json.dump(b, open(p, "w"))
CALLS.clear()
fv2, _ = run()
z2, g3 = fv2["legs"].get("nfl|zay flowers|rec|5.5"), fv2["legs"].get(f"nba|o|{U(1)}") or {}
ok(z2 is None and near(g3.get("x"), nv0), f"feeds stale: a Kalshi-only prop left out, the NBA line Novig's alone ({g3})")

# 8b. --live-only (server.js's fast runs): no catalog read over the network; a leg the feeds don't hold keeps its
# last read. Here every read that isn't off a feed goes through novig.http_catalog, as the real catalog does.
saved, HTTP = (novig.fetch, novig.catalog, novig.http_catalog), []


def http_cat(q):
    HTTP.append(q.get("league"))
    return []


novig.http_catalog = http_cat
novig.fetch = lambda league="NBA", stats=(): novig.http_catalog({"league": league})
novig.catalog = lambda q: novig.http_catalog(q)
prev = fv2["legs"]
fv5, out5 = run("--live-only")
d5 = json.loads(out5[-1])
ok(not HTTP and fv5["legs"] == prev and d5["kept"] == len(prev) and d5["priced"] == 0 and d5["errors"] == [],
   f"--live-only, feeds stale: no catalog read, every leg kept at its last read, no error ({len(prev)} kept)")
ok(novig.http_catalog is http_cat, "... and novig.http_catalog put back after the run")
# "read": when each leg was last read off a book (server.js stamps it on the Bet's legs as read_at; Max, 12-8: "I
# thought FV was updated all the time with the websockets"). A priced leg: the run's start; a kept one: its own read.
r2, r5 = fv2.get("read") or {}, fv5.get("read") or {}
ok(prev and set(r2) == set(prev) and all(v == fv2["at"] for v in r2.values()), f"a run's legs are read at its start ({len(r2)})")
ok(r5 == r2 and fv5["at"] >= fv2["at"], "--live-only: a kept leg keeps the time it was read, not the fast run's")
fv6, _ = run()
ok(HTTP and fv6["legs"] != prev, f"a full run after it reads the catalog again ({sorted(set(HTTP))})")
novig.fetch, novig.catalog, novig.http_catalog = saved
CALLS.clear()

# 8c. --live-only with the feeds fresh: a CBB line whose Novig book is not on Novig's feed keeps its last read (Novig's
# and Polymarket's), not Polymarket's book alone written over it every few seconds (Max, 12-9: "why are we just using
# poly for the over/under?"; Novig 51 / 50 on o164.5). An NBA line on the feeds is still priced.
for book in feeds:
    p = os.path.join(D, f"{book}_live.json")
    b = json.load(open(p))
    b["at"] = time.time()
    json.dump(b, open(p, "w"))
CK = f"cbb|o|{U(3)}"
w7 = json.loads(json.dumps(WATCH))
w7["legs"][CK]["ex"] = {"polymarket": {"id": "pm-bos-3", "yes": True}}
with open(os.path.join(D, "leg_watch.json"), "w") as fh:
    json.dump(w7, fh)
cat0 = novig.catalog
novig.catalog = lambda q: novig.http_catalog(q)
novig.http_catalog = fake_catalog
fv7, _ = run()
ok(fv7["src"].get(CK) == "novig+polymarket", f"a CBB line on a full run: Novig's book and the pass's Polymarket book ({fv7['src'].get(CK)})")
fv8, out8 = run("--live-only")
ok(fv8["legs"].get(CK) == fv7["legs"].get(CK) and fv8["src"].get(CK) == "novig+polymarket" and fv8["read"].get(CK) == fv7["read"].get(CK),
   f"--live-only: that line kept at the full run's read, not Polymarket's alone ({fv8['src'].get(CK)})")
ok(json.loads(out8[-1])["errors"] == [], "... and no error said for it")
novig.catalog, novig.http_catalog = cat0, saved[2]
with open(os.path.join(D, "leg_watch.json"), "w") as fh:
    json.dump(WATCH, fh)
CALLS.clear()

# 11. Which books were walked (leg_fv.json "books", the 8th of a book's list; 12-19). Novig's off its catalog is the
# top of its book alone (no levels): False, and counted in the done line's "top" where its book is in the fair. A
# Kalshi or Polymarket book is its feed's, which always walks: True. Novig's with each side's levels: True.
fvA, outA = run()
dA, BA = json.loads(outA[-1]), fvA["books"]
YK, RK, ZK, AK, HK = ("nfl|isaiah likely|yds|49.5", "nfl|isaiah likely|rec|4.5", "nfl|zay flowers|rec|5.5", "nfl|mark andrews|yds|30.5",
                      "nhl|nicholas paul|pts|0.5")
ok(all(len(v) == 8 for b in BA.values() for v in b.values()), "books: each book's list has an 8th, walked; the first seven as before")
ok(BA[YK]["novig"][7] is False and BA[f"nba|o|{U(1)}"]["novig"][7] is False, "... Novig's off its catalog (no levels): not walked, on a prop and on a line")
ok(BA[f"nba|o|{U(1)}"]["kalshi"][7] is True and BA[f"nba|o|{U(1)}"]["polymarket"][7] is True and BA[ZK]["kalshi"][7] is True,
   "... a Kalshi or Polymarket feed book: walked")
ntop = sum(1 for b in BA.values() if "novig" in b and b["novig"][5] is not None)
ok(ntop >= 4 and dA["top"] == ntop and dA["novig_unread"] == [], f"the done line: {dA['top']} legs with Novig counted off its top, no sport unread")
LV = lambda px: [[px, 5000]]   # noqa: E731  one level, deep: the walk's price is the top's, so no fair moves
for m_, o_ in ((LINES["NBA"][0], (0.50, 0.47)), (PROPS["NFL"][1], (0.40, 0.57))):
    for o, px in zip(m_["outcomes"], o_):
        o["levels"] = LV(px)
fvW, outW = run()
BW = fvW["books"]
ok(BW[f"nba|o|{U(1)}"]["novig"][7] is True and BW[f"nba|o|{U(2)}"]["novig"][7] is True and BW[YK]["novig"][7] is True and BW[RK]["novig"][7] is False,
   "Novig's book with both sides' levels (the feed's book channel): walked, a line and a prop; one without stays off its top")
ok(json.loads(outW[-1])["top"] == ntop - 3 and near(fvW["legs"][YK]["over"], fvA["legs"][YK]["over"]) and near(fvW["legs"][f"nba|o|{U(1)}"]["x"], fvA["legs"][f"nba|o|{U(1)}"]["x"]),
   f"... the count down by those three ({json.loads(outW[-1])['top']}), no fair moved by the mark")
for m_ in (LINES["NBA"][0], PROPS["NFL"][1]):
    for o in m_["outcomes"]:
        o.pop("levels")

# 12. A FULL run with Novig unread (12-19): its catalog turned away (a 429, a network error) is not Novig listing
# nothing. Until now that run priced the sport's props off the exchanges' feed books alone (Kalshi 38 / 41 with 7
# contracts read 39.4% where Novig's book said about 29%: the bug a fast run had on 12-9). Now the sport's props and
# lines keep their last read: value, source, read time and books. Any other leg the run can't price still drops out.
def feed_book(book, mid, row):
    p_ = os.path.join(D, f"{book}_live.json")
    b_ = json.load(open(p_))
    b_["m"][mid], b_["at"] = row, time.time()
    json.dump(b_, open(p_, "w"))


def bad_fetch(league="NBA", stats=()):
    if league == "NFL":
        raise SystemExit("Novig 429 Too Many Requests")
    return fake_fetch(league, stats)


def bad_catalog(query):
    if query.get("league") == "NCAAB":
        raise RuntimeError("network is unreachable")
    return fake_catalog(query)


fvA, _ = run()
feed_book("kalshi", "KXNFLREC-LIKELY-5", [0.60, 0.62, 900, 0])   # Kalshi's book moves: priced on, the leg would move with it
nhl0, PROPS["NHL"] = PROPS["NHL"], [prop("h1", "Nick Paul", "POINTS", 0.5, 0.10, 0.50, subj="s3")]   # Novig read, its book now wide
novig.fetch, novig.catalog = bad_fetch, bad_catalog
time.sleep(0.01)
fvB, outB = run()
dB = json.loads(outB[-1])
novig.fetch, novig.catalog = fake_fetch, fake_catalog
NFL = [YK, RK, ZK, AK]
ok(all(k in fvA["legs"] for k in NFL) and all(fvB["legs"].get(k) == fvA["legs"][k] for k in NFL),
   f"a full run, Novig's NFL props unread: each keeps its last read, Kalshi's moved book not priced alone ({fvB['legs'].get(RK)})")
ok(all(fvB["src"].get(k) == fvA["src"].get(k) and fvB["read"].get(k) == fvA["read"].get(k) and fvB["books"].get(k) == fvA["books"].get(k) for k in NFL)
   and fvB["at"] > fvA["at"], "... with its source, its books and the time it was read, not this run's")
ok(fvB["legs"].get(ZK) == fvA["legs"][ZK], "... a prop Novig did not list on the last read too: the run can't know Novig lists none")
CK3 = f"cbb|o|{U(3)}"
ok(fvB["legs"].get(CK3) == fvA["legs"][CK3] and fvB["read"].get(CK3) == fvA["read"][CK3] and f"cbb|o|{U(5)}" not in fvB["legs"],
   "Novig's CBB lines unread: the line keeps its last read; one with no last read stays out")
ok(fvB["read"].get(f"nba|o|{U(1)}") == fvB["at"] and near(fvB["legs"][f"nba|o|{U(1)}"]["x"], fvA["legs"][f"nba|o|{U(1)}"]["x"]),
   "a sport Novig was read for is priced on this run (the NBA line)")
ok(HK in fvA["legs"] and HK not in fvB["legs"], "a leg the full run read and could not price (Novig's NHL book now wide) still drops out: not kept")
ok(dB["novig_unread"] == ["cbb", "nfl"] and dB["kept"] == len(NFL) + 1 and dB["priced"] == len(fvB["legs"]) - dB["kept"]
   and any("nfl props were not read" in e for e in dB["errors"]) and any("cbb lines were not read" in e for e in dB["errors"]),
   f"the done line: novig_unread {dB['novig_unread']}, {dB['kept']} kept, the errors said")
PROPS["NHL"] = nhl0
fvC, outC = run()
ok(fvC["legs"][RK] != fvA["legs"][RK] and fvC["read"][RK] == fvC["at"] and "kalshi" in fvC["src"][RK] and "novig" in fvC["src"][RK]
   and json.loads(outC[-1])["novig_unread"] == [] and json.loads(outC[-1])["kept"] == 0,
   f"Novig read again: the prop is priced off Novig's book and Kalshi's moved one ({fvC['legs'][RK]})")
feed_book("kalshi", "KXNFLREC-LIKELY-5", feeds["kalshi"]["m"]["KXNFLREC-LIKELY-5"])

# 9. time-boxed
CALLS.clear()
fv3, out3 = run("--budget", "0")
d3 = json.loads(out3[-1])
ok(d3["timed_out"] is True and d3["priced"] == 0 and fv3["legs"] == {} and not CALLS,
   f"no time left: nothing read or priced, the file still written, the summary says so ({d3})")

# a missing watch file: an empty answer and the reason
os.remove(os.path.join(D, "leg_watch.json"))
fv4, out4 = run()
d4 = json.loads(out4[-1])
ok(fv4["legs"] == {} and d4["legs"] == 0 and d4["errors"] and "watch" in d4["errors"][0], f"no watch file: nothing priced, the reason said ({d4['errors']})")

# 13. The depth study (12-19): a leg's fair with every counted book at the top, $250, $500 and the fill ($1,000).
# Your Novig screenshot's book (Sanders 33+ attempts): Yes offers 48 $553, 49.5 $618 ...; No offers 56 $37, 57 $309,
# 58 $24, 59 $25, 62 $620. The top is 44 / 48; walked to $1,000 it is 40.0 / 48.7.
import depth  # noqa: E402
no_bids = [(1 - a, usd / a) for a, usd in ((.48, 553), (.495, 618), (.50, 190), (.51, 127), (.53, 212))]    # a Yes offer at a is a No bid at 1 - a
yes_bids = [(1 - a, usd / a) for a, usd in ((.56, 37), (.57, 309), (.58, 24), (.59, 25), (.62, 620))]      # a No offer at a is a Yes bid at 1 - a
bid, ask, size = depth.two_sided(yes_bids, no_bids)
ok(abs(depth.top(bid) - 0.44) < 1e-9 and abs(depth.top(ask) - 0.48) < 1e-9 and abs(bid - 0.40) < 0.003 and abs(ask - 0.487) < 0.002,
   f"the book walked: the top 44 / 48, $1,000 at {float(bid):.4f} / {float(ask):.4f}")
ok(bid.alt and ask.alt and abs(bid.alt[0][0] - 0.44) < 1e-9 and abs(ask.alt[0][0] - 0.48) < 1e-9
   and bid.alt[0][0] > bid.alt[1][0] > bid.alt[2][0] > bid and ask.alt[1][0] == 0.48 and ask.alt[2][0] == 0.48,
   f"each side carries its walk at the top, $250 and $500 ({bid.alt}, {ask.alt})")
st = leg_refresh.study([("novig", bid, ask, size)], ["novig"])
ok(st and len(st) == 5 and st[0] > st[1] > st[2] > st[3] and abs(st[0] - sgp.devig_worst(0.48, 0.56)[0]) < 1e-4
   and abs(st[3] - sgp.devig_worst(float(ask), 1 - float(bid))[0]) < 1e-4, f"study: the fair at the top, $250, $500, $1,000 ({st})")
fb, fa = depth.flip(bid, ask)
su = leg_refresh.study([("novig", fb, fa, size)], ["novig"])
ok(su and all(abs(su[i] - sgp.devig_worst(1 - (bid.alt[i][0] if i < 3 else float(bid)), (ask.alt[i][0] if i < 3 else float(ask)))[0]) < 1e-4 for i in range(4)),
   f"... and of the other side, each walk turned round ({su})")
k2 = (depth.Px(0.425, 0.45), depth.Px(0.483, 0.48))
ok(leg_refresh.study([("novig", bid, ask, size), ("kalshi", k2[0], k2[1], 1700)], ["novig", "kalshi"]) is None, "a counted book with no walks kept: no study for the leg")
ok(leg_refresh.study([("novig", bid, ask, size), ("kalshi", k2[0], k2[1], 1700)], ["novig"]) == st, "a book not counted is not in it")
ok(leg_refresh.study([("novig", bid, ask, size)], ["novig", "curve"]) is None and leg_refresh.study([("novig", bid, ask, size)], ["books", "novig"]) is None,
   "a fair that leaned on a curve or the sportsbooks' price: no study")

# 14. One read of a feed's file a run (12-19: a run that read it again at each change parsed the Kalshi and Polymarket
# files 67 times, 9 s, and the 5-second runs stopped). With a snapshot on, a change of the file is not read; the next
# snapshot reads it; off, each change is read as before.
print("\n14. a feed's file read once a run")
import live_books as LB  # noqa: E402
LB.snap(False)
row_a = [0.40, 0.44, 900, time.time() * 1000, 0.41, 0.43, 500, None]
feed_book("kalshi", "SNAP-T", row_a)
first = LB.book("kalshi", "SNAP-T")
ok(first is not None and abs(float(first[0]) - 0.40) < 1e-9, f"the book read off the feed's file ({first and float(first[0])})")
LB.snap()
LB.book("kalshi", "SNAP-T")
time.sleep(0.02)
feed_book("kalshi", "SNAP-T", [0.50, 0.54, 900, time.time() * 1000, 0.51, 0.53, 500, None])
held = LB.book("kalshi", "SNAP-T")
ok(held is not None and abs(float(held[0]) - 0.40) < 1e-9, "a snapshot on: the file's change is not read")
LB.snap()
ok(abs(float(LB.book("kalshi", "SNAP-T")[0]) - 0.50) < 1e-9, "the next snapshot reads it")
LB.snap(False)
time.sleep(0.02)
feed_book("kalshi", "SNAP-T", [0.60, 0.64, 900, time.time() * 1000, 0.61, 0.63, 500, None])
ok(abs(float(LB.book("kalshi", "SNAP-T")[0]) - 0.60) < 1e-9, "off: each change read, as before")
ok(LB.SNAP is False and novig.LIVE_SNAP is False, "a run leaves the snapshot off behind it")

# 15. One game a leg (12-22). Joe Blow's 50+ yards on two weeks: this week at about 58%, next week's at about 40%.
print("\n15. one game a leg")
WK1, WK2 = LATER, LATER + 7 * 86400 * 1000


def feed_file(src, props, starts, m):
    """A feed's files: its index (his soonest game's markets, each with its start) and its live books."""
    feed_file.gen += 1
    idx = f"{src}_live_index.{feed_file.gen}.json"
    with open(os.path.join(D, idx), "w") as fh:
        json.dump({"gen": feed_file.gen, "props": props, "starts": starts}, fh)
    with open(os.path.join(D, f"{src}_live.json"), "w") as fh:
        json.dump({"book": src, "gen": feed_file.gen, "index": idx, "at": time.time(), "state": "live", "m": m}, fh)


feed_file.gen = 100


def joe(k_start, p_start):
    feed_file("kalshi", {"nfl": {"joeblow": {"yds": {"49.5": "K"}}}}, {"K": k_start}, {"K": [0.58, 0.60, 5000, 0]})
    feed_file("polymarket", {"nfl": {"joeblow": {"yds": {"49.5": "P"}}}}, {"P": p_start} if p_start else {}, {"P": [0.57, 0.60, 5000, 0]})


this = prop("w1", "Joe Blow", "RECEIVING_YARDS", 49.5, 0.57, 0.40, ev="W1", starts=WK1)
nxt = prop("w2", "Joe Blow", "RECEIVING_YARDS", 49.5, 0.39, 0.58, ev="W2", starts=WK2)


def leg_on(starts, markets):
    r = leg_refresh.Run(0.05, time.time() + 60)
    r.markets["nfl"] = list(markets)
    got = leg_refresh.price_prop({"_key": "k", "sport": "nfl", "player": "Joe Blow", "stat": "yds", "line": 49.5, "starts": starts}, r, ("yds",))
    return got and (got[0]["over"], got[1])


joe(WK1, WK1)
a1, a2 = leg_on(WK1, [this, nxt]), leg_on(WK2, [this, nxt])
ok(a1 and a1[1] == "kalshi+novig+polymarket" and a1[0] > 0.56, f"this week's leg: all three books, this week's ({a1})")
ok(a2 and a2[1] == "novig" and near(a2[0], sgp.devig_worst(0.42, 0.61)[0], 1e-4), f"next week's leg: Novig's row on that game alone ({a2})")
a3 = leg_on(WK1, [nxt])
ok(a3 and a3[1] == "kalshi+polymarket" and a3[0] > 0.56, f"this week's leg once Novig has pulled its line: the exchanges' alone ({a3})")
joe(WK2, WK2)
ok(leg_on(WK1, [nxt]) is None, "... and with every book on next week's: not priced (the board's own read stands)")
joe(WK1 + 4 * 3600 * 1000, None)
a4 = leg_on(WK1, [this])
ok(a4 and a4[1] == "kalshi+novig+polymarket", f"a start four hours off (Kalshi's is worked out) or not known: counted, as before ({a4})")
joe(WK1 + 24 * 3600 * 1000, WK1)
a5 = leg_on(WK1, [this])
ok(a5 and a5[1] == "novig+polymarket", f"tomorrow's game of a back-to-back: another game ({a5})")
ok(leg_on(None, [this])[1] == "kalshi+novig+polymarket", "a leg with no start: every book, as before")
# the pass: scan.two_books off Novig's row (it carries its game), kalshi_blend's Kalshi row
joe(WK1, WK1)
row2 = novig.quote(nxt)
row2["who"] = ("Joe Blow", "yds", 49.5)
got = scan.two_books(dict(row2), None, None, 0.05, sport="nfl")
ok(scan.LAST["names"] == ["novig"], f"a pass told to price next week's game: this week's books are left out ({scan.LAST['names']})")
got = scan.two_books(dict(row2), 0.58, 0.60, 0.05, ksize=5000, kname="kalshi", sport="nfl", starts=WK1)
ok(scan.LAST["names"] == ["kalshi", "polymarket"] or scan.LAST["names"] == ["polymarket", "kalshi"], f"a Kalshi board's leg this week: Novig's next-week row is no book ({scan.LAST['names']})")
kept = scan.KALSHI.get("nfl")
scan.KALSHI["nfl"] = {"joeblow": {"starts": WK1, "stats": {"yds": [{"line": 49.5, "ticker": "K", "bid": 0.58, "ask": 0.60, "size": 5000}]}}}
rows2 = {"yds": [dict(row2)]}
scan.kalshi_blend("Joe Blow", rows2, 0.05, nfl=True)
ok(near(rows2["yds"][0]["fo"], row2["fo"]) and "kal" not in rows2["yds"][0], "kalshi_blend: Kalshi's row on this week is not put on Novig's for next week")
row1 = dict(novig.quote(this), who=("Joe Blow", "yds", 49.5))
rows1 = {"yds": [row1]}
scan.kalshi_blend("Joe Blow", rows1, 0.05, nfl=True)
ok(row1.get("kal") == "K" and "kalshi" in row1["fvb"] and "polymarket" in row1["fvb"], f"... and on this week's it is ({row1.get('fvb')})")
scan.KALSHI["nfl"] = kept

# 16. A double-double held as the pass holds it (12-22)..
print("\n16. a double-double: the lower of its market and his 10+ lines")
import price  # noqa: E402
sgp.CORR = os.path.join(HERE, "fixtures", "builders", "nba_data.json")
data, by = sgp.load()
P0 = max((p for p in data["players"] if p["pts_mean"] > 14), key=lambda p: p["reb_mean"])
NAME, NM = P0["name"], novig.norm(P0["name"])
TENS = {"pts": (0.88, 0.90), "reb": (0.60, 0.62), "ast": (0.10, 0.12)}


def dd_feed(mkt_bid, mkt_ask, tens=TENS):
    m = {"T" + s: [b, a, 5000, 0] for s, (b, a) in tens.items()}
    m["DD"] = [mkt_bid, mkt_ask, 5000, 0]
    feed_file("kalshi", {"nba": {NM: {"dd": {"0.5": "DD"}, **{s: {"9.5": "T" + s} for s in tens}}}}, {k: LATER for k in m}, m)
    feed_file("polymarket", {}, {}, {})


def rf(x, y):
    return price.shrunk_r(data, by, P0, x, y)[0]


def dd_run(name=NAME):
    r = leg_refresh.Run(0.05, time.time() + 60)
    r.markets["nba"] = []
    got = leg_refresh.price_prop({"_key": "d", "sport": "nba", "player": name, "stat": "dd", "line": 0.5, "starts": LATER}, r, ("dd", "pts", "reb", "ast"))
    return got and got[0]["over"], r


fair = {s: round(sgp.devig_worst(a, 1 - b)[0], 4) for s, (b, a) in TENS.items()}
built = price.dd_joint(fair, rf)
hi, lo_ = built + 0.05, built - 0.05
dd_feed(round(hi - 0.01, 3), round(hi + 0.01, 3))
got, r = dd_run()
mkt = sgp.devig_worst(round(hi + 0.01, 3), 1 - round(hi - 0.01, 3))[0]
want = price.dd_reconcile(mkt, fair, rf)[0]
ok(got is not None and mkt > built + 0.02 and near(got, want, 1e-5) and near(got, built, 1e-5),
   f"{NAME}: his 10+ lines make {built:.1%}, the market says {mkt:.1%}: refreshed at {got if got is None else round(got, 4)}, the lower")
ok(not r.errors and list(r.books["d"]) == ["kalshi"], f"... no error, the market's own books still shown ({r.errors})")
dd_feed(round(lo_ - 0.01, 3), round(lo_ + 0.01, 3))
got, r = dd_run()
mkt = sgp.devig_worst(round(lo_ + 0.01, 3), 1 - round(lo_ - 0.01, 3))[0]
ok(near(got, mkt, 1e-5), f"the market the lower: the market ({got:.4f})")
ok(r.dd_data is None and os.path.exists(os.path.join(D, leg_refresh.DD_CACHE)), "the second run read him off the kept file, not the data file")
feed_file("kalshi", {"nba": {"nobodyatall": {"dd": {"0.5": "DD"}}}}, {}, {"DD": [0.4, 0.42, 5000, 0]})
ok(dd_run("Nobody Atall")[0] is None, "a player not in the data (his 10+ lines can't be worked out), a tight market on him: left out, not priced at the bare market")
# the whole run asks Novig for his 10+ lines with a double-double on the watch
with open(os.path.join(D, "leg_watch.json"), "w") as fh:
    json.dump({"at": time.time(), "legs": {f"nba|{NAME.lower()}|dd|0.5": {"sport": "nba", "player": NAME, "stat": "dd", "line": 0.5, "sides": ["over"], "starts": LATER}}}, fh)
dd_feed(round(hi - 0.01, 3), round(hi + 0.01, 3))
CALLS.clear()
fvD, outD = run()
ok(set(CALLS[0][2]) == {"dd", "pts", "reb", "ast"} and near(fvD["legs"][f"nba|{NAME.lower()}|dd|0.5"]["over"], built, 1e-5),
   f"a whole run: his points, rebounds and assists read with it, the leg written at the lower ({CALLS}, {fvD['legs']})")

import shutil  # noqa: E402
shutil.rmtree(D, ignore_errors=True)
print(f"\n{n} checks")
print("ALL LEG REFRESH CHECKS PASS")
