#!/usr/bin/env python3
"""Fetch PM's quick no from Kalshi and Polymarket (scan_books.off_ladder; Max, 12-8: "skip ask for nba if it doesn't fall
on 10/15 etc", then "Do the same for everyone for those 2"). Stand-in live-feed files in a temp dir; no network, no key.

  python3 scripts/books_ladder_check.py      # last line: ALL BOOKS LADDER CHECKS PASS
"""
import json
import os
import sys
import tempfile
import time

D = tempfile.mkdtemp(prefix="ladder_")
os.environ["NOVIG_LIVE_DIR"] = D
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import scan_books as S  # noqa: E402
import live_books as LB  # noqa: E402

KAL = {"nba": {"stephoncastle": {"reb": {"3.5": "A", "5.5": "B"}}},
       "nfl": {"patrickmahomes": {"pyds": {"249.5": "K1", "274.5": "K2"}}, "traviskelce": {"rec": {"4.5": "K3", "5.5": "K4"}}}}
POLY = {"nba": {"stephoncastle": {"reb": {"3.5": "a"}}},   # (watched only: never read for this)
        "nfl": {"patrickmahomes": {"pyds": {"249.5": "p1"}}}}
LINES = {"nba": {"stephoncastle": {"reb": ["3.5", "7.5"]}},   # every open line poly_live read
         "nfl": {"patrickmahomes": {"pyds": ["249.5"]}, "traviskelce": {"rec": ["4.5"]}}}


def feeds(k=True, p=True, old=False):
    for f in os.listdir(D):
        os.remove(os.path.join(D, f))
    for src, on, props in (("kalshi", k, KAL), ("polymarket", p, POLY)):
        if on:
            ix = {"gen": 1, "props": props, "starts": {}}
            if src == "polymarket" and not old:
                ix["lines"] = LINES
            json.dump(ix, open(os.path.join(D, f"{src}_live_index.1.json"), "w"))
            json.dump({"state": "live", "at": time.time(), "index": f"{src}_live_index.1.json", "m": {}}, open(os.path.join(D, f"{src}_live.json"), "w"))
    for c in LB._C.values():
        c.update(stamp=None, live=None, iname=None, index=None)


bad = 0


def t(what, row, league, book, want, **kw):
    global bad
    feeds(**kw)
    try:
        S.off_ladder(S.generic(row, league), row, book)
        got = "asked"
    except S.No as e:
        got = "no: " + str(e)
    ok = got.startswith(want)
    bad += not ok
    print(("ok   " if ok else "FAIL ") + f"{what}: {book} {got}")


def cas(*legs):
    return {"player": "Stephon Castle", "legs": [{"stat": s, "line": ln, "side": "over"} for s, ln in legs]}


def mah(*legs):
    return {"player": "Patrick Mahomes", "legs": [dict({"stat": s, "line": ln, "side": "over"}, **({"text": tx} if tx else {})) for s, ln, tx in legs]}


t("17+ points, no feeds", cas(("pts", 16.5)), "nba", "polymarket", "no", k=False, p=False)
t("17+ points, no feeds", cas(("pts", 16.5)), "nba", "kalshi", "no", k=False, p=False)
t("under 21.5 points (the No on 22+)", {"player": "Stephon Castle", "legs": [{"stat": "pts", "line": 21.5, "side": "under"}]}, "nba", "kalshi", "no", k=False, p=False)
t("15+ points", cas(("pts", 14.5)), "nba", "polymarket", "asked", k=False, p=False)
t("5+ rebounds, not on Kalshi's index", cas(("reb", 4.5)), "nba", "kalshi", "no")
t("6+ rebounds, on it", cas(("reb", 5.5)), "nba", "kalshi", "asked")
t("6+ rebounds, not in Polymarket's lines", cas(("reb", 5.5)), "nba", "polymarket", "no")
t("6+ rebounds, no Kalshi feed: Polymarket's own lines still say", cas(("reb", 5.5)), "nba", "polymarket", "no", k=False)
t("8+ rebounds, in Polymarket's lines though not watched", cas(("reb", 7.5)), "nba", "polymarket", "asked")
t("6+ rebounds, an index written before \"lines\"", cas(("reb", 5.5)), "nba", "polymarket", "asked", old=True)
t("6+ rebounds, no Polymarket feed", cas(("reb", 5.5)), "nba", "polymarket", "asked", p=False)
t("assists, a stat not on the index", cas(("ast", 4.5)), "nba", "kalshi", "asked")
t("275+ pass yds", mah(("pyds", 274.5, None)), "nfl", "kalshi", "asked")
t("265+ pass yds", mah(("pyds", 264.5, None)), "nfl", "kalshi", "no")
t("275+ pass yds", mah(("pyds", 274.5, None)), "nfl", "polymarket", "no")
t("a stack, Kelce 6+ rec", mah(("pyds", 249.5, None), ("rec", 5.5, "Kelce 6+ receptions")), "nfl", "polymarket", "no")
t("a stack, Kelce 5+ rec", mah(("pyds", 249.5, None), ("rec", 4.5, "Kelce 5+ receptions")), "nfl", "polymarket", "asked")
t("a stack, Kelce 7+ rec", mah(("pyds", 249.5, None), ("rec", 6.5, "Kelce 7+ receptions")), "nfl", "kalshi", "no")
t("a stack, no feeds", mah(("pyds", 249.5, None), ("rec", 6.5, "Kelce 7+ receptions")), "nfl", "kalshi", "asked", k=False, p=False)
feeds()
LB._C["kalshi"]["stamp"] = None
json.dump({"state": "live", "at": time.time() - 60, "index": "kalshi_live_index.1.json", "m": {}}, open(os.path.join(D, "kalshi_live.json"), "w"))
try:
    S.off_ladder(S.generic(cas(("reb", 4.5)), "nba"), cas(("reb", 4.5)), "kalshi")
    print("ok   a stale Kalshi feed: asked")
except S.No:
    bad += 1
    print("FAIL a stale Kalshi feed was read")
# Novig: one player's stat with a combined stat it is part of is turned down before any quote (scan_books.novig_nested;
# Max, 12-11: "We don't ask Novig for those, right?", "Yes."). Two combined stats that share a part are still asked.
S.novig.parlay = lambda ids: (_ for _ in ()).throw(AssertionError("Novig was asked"))
for what, legs, want in (("10+ points + 15+ PRA", ("pts", "pra"), True), ("2+ assists + 20+ PRA", ("ast", "pra"), True),
                         ("6+ rebounds + 20+ points + rebounds", ("reb", "pr"), True),
                         ("points + assists with PRA", ("pa", "pra"), False), ("points + threes", ("pts", "tpm"), False),
                         ("assists + points + rebounds", ("ast", "pr"), False)):
    row = {"player": "P.J. Washington", "legs": [{"stat": s, "line": 9.5, "nv": f"nv-{s}"} for s in legs]}
    try:
        S.on_novig(row, "kalshi", S.generic(row, "nba"), False)
        got = False
    except S.No as e:
        got = "combined stat" in str(e)
    except AssertionError:
        got = False
    if got != want:
        bad += 1
    print(f"{'ok  ' if got == want else 'FAIL'} Novig, {what}: {'turned down, not asked' if got else 'asked'}")
print("ALL BOOKS LADDER CHECKS PASS" if not bad else f"{bad} BOOKS LADDER CHECK(S) FAILED")
sys.exit(1 if bad else 0)
