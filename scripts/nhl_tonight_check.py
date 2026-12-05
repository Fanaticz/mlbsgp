"""Check for tonight's NHL lines (nhl_tonight.py) and the Kalshi NHL board's use of them (scan_kalshi.nhl_candidates;
the ProphetX NHL board runs the same function). No network: Daily Faceoff's page is a stand-in, Kalshi's board too.

  python3 scripts/nhl_tonight_check.py     # last line: PASS
"""
import argparse
import json
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SK = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SK)
sys.path.insert(0, os.path.join(SK, "..", "nba-ast-pts-sgp"))
os.environ["NBA_DATA_DIR"] = tempfile.mkdtemp(prefix="nhl_tonight_")

import nhl_tonight  # noqa: E402
import novig  # noqa: E402
import scan_kalshi  # noqa: E402

FAILS = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)


def page(groups, hours_ago=5, source="Beat Writer"):
    """A Daily Faceoff page with these groups: {group: [names]}; "ir" entries are (name, status)."""
    players = []
    for g, names in groups.items():
        for n in names:
            name, st = (n if isinstance(n, tuple) else (n, None))
            players.append({"name": name, "groupIdentifier": g, "injuryStatus": st,
                            "gameTimeDecision": name.endswith("Gtd")})
    up = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(time.time() - hours_ago * 3600))
    data = {"props": {"pageProps": {"combinations": {"updatedAt": up, "sourceName": source, "players": players}}}}
    return f'<html><script id="__NEXT_DATA__" type="application/json">{json.dumps(data)}</script></html>'


PAGES = {}


def fake_fetch(slug):
    if slug not in PAGES:
        raise OSError("no page")
    return PAGES[slug]


def reset():
    nhl_tonight.MEMO.clear()
    d = nhl_tonight.cache_dir()
    for f in os.listdir(d):
        os.remove(os.path.join(d, f))


nhl_tonight.fetch_html = fake_fetch
TOR = nhl_tonight.SLUG["TOR"]

# 1. the verdicts
reset()
PAGES[TOR] = page({"f1": ["Auston Matthews", "Nick Paul"], "f2": ["John Tavares", "William Nylander"],
                   "f3": ["Easton Cowan"], "d1": ["Morgan Rielly"],
                   "pp1": ["Auston Matthews", "John Tavares", "Morgan Rielly"], "pp2": ["William Nylander", "Easton Cowan"],
                   "ir": [("Max Domi", "ir")]})
t, why = nhl_tonight.together("TOR", "William Nylander", "John Tavares")
ok(t is True and why.startswith("F2 tonight") and "Beat Writer" in why, f"same line: {why}")
t, why = nhl_tonight.together("TOR", "Auston Matthews", "Morgan Rielly")
ok(t is True and why.startswith("PP1 tonight (5-on-5 F1/D1)"), f"forward + defenceman on one power-play unit: {why}")
t, why = nhl_tonight.together("TOR", "Easton Cowan", "Morgan Rielly")
ok(t is None and why.startswith("F3 + D1 tonight, not on one power-play unit"), f"forward + defenceman apart: kept, not judged: {why}")
t, why = nhl_tonight.together("TOR", "Auston Matthews", "William Nylander")
ok(t is False and why.startswith("apart tonight: F1/F2"), f"apart: {why}")
t, why = nhl_tonight.together("TOR", "Max Domi", "John Tavares")
ok(t is False and "out (ir)" in why, f"one injured: {why}")
t, why = nhl_tonight.together("TOR", "Nobody Here", "John Tavares")
ok(t is False and "not in the lineup" in why, f"one not on the page: {why}")
t, why = nhl_tonight.together("TOR", "Juraj Slafkovský", "John Tavares")
ok(t is False, "accents read as the page's spelling would be (not on this page: False)")
t, why = nhl_tonight.together("XXX", "A B", "C D")
ok(t is None, f"an unknown team is not judged: {why}")

# 2. lines too old are not trusted; a failed read uses the last good copy
reset()
PAGES[TOR] = page({"f2": ["John Tavares", "William Nylander"]}, hours_ago=nhl_tonight.STALE_H + 2)
t, why = nhl_tonight.together("TOR", "William Nylander", "John Tavares")
ok(t is None and "Daily Faceoff's lines are" in why, f"stale lines kept as before: {why}")
reset()
PAGES[TOR] = page({"f1": ["John Tavares"], "f2": ["William Nylander"]})
nhl_tonight.lines("TOR")
nhl_tonight.MEMO.clear()
f = os.path.join(nhl_tonight.cache_dir(), f"{TOR}.json")
L = json.load(open(f))
L["read"] -= nhl_tonight.TTL_MIN * 60 + 5   # due a fresh read, which fails
json.dump(L, open(f, "w"))
del PAGES[TOR]
t, why = nhl_tonight.together("TOR", "William Nylander", "John Tavares")
ok(t is False, f"failed read: the last good copy decides: {why}")
reset()
t, why = nhl_tonight.together("TOR", "William Nylander", "John Tavares")
ok(t is None and why == "tonight's lines not read", f"no page, no copy: kept as before: {why}")

# 3. the Kalshi NHL board: Nylander + Tavares (a pair the teammates file has on one line, r over the cuts)
M = json.load(open(os.path.join(HERE, "..", "public", "data", "nhl_teammate_correlations.json")))
keys = {M["skaters"][k]["name"]: k for k in M["skaters"]}
have = all(n in keys for n in ("William Nylander", "John Tavares")) and M["pairs"].get(
    f"{keys['William Nylander']}>{keys['John Tavares']}")
if not have:
    print("skip the board part: Nylander + Tavares not in today's teammates file")
else:
    starts = time.time() + 6 * 3600
    game = "26DEC05TORBOS"

    def props(before, series):
        out = {}
        for nm, code in (("William Nylander", "TORWNYLANDER88"), ("John Tavares", "TORJTAVARES91"), ("David Pastrnak", "BOSDPASTRNAK88")):
            out[novig.norm(nm)] = {"name": nm, "team": code[:3], "starts": starts, "game": game,
                                   "stats": {s: [{"ticker": f"KXNHL{s.upper()}-{game}-{code}-1", "line": 0.5}]
                                             for s in ("g", "ast", "pts")}}
        return out

    def pick(stat, k, rows, a):
        return {"p": {"g": 0.33, "ast": 0.40, "pts": 0.58}[stat], "width": 0.02, "id": k[0]["ticker"], "stat": stat,
                "line": k[0]["line"]}

    def no_novig(*_a, **_k):
        raise OSError("offline")

    scan_kalshi.kalshi_props, scan_kalshi.pick_leg, novig.fetch = props, pick, no_novig
    A = argparse.Namespace(league="nhl", before=None, max_spread=0.04, kalshi_spread=0.04, lo=1.5, hi=40.0, nhl_two=0.25,
                           line_share=0.50, mate_games=15, mate_r=0.20, nhl_own=0.25, per_pair=2, per=3, max=60,
                           nhl_max_fair=1000.0, tonight=True)

    reset()
    PAGES[TOR] = page({"f2": ["John Tavares", "William Nylander"], "pp1": ["John Tavares"], "pp2": ["William Nylander"]})
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs and all(c["tonight"].startswith("F2 tonight") and c["tonight_ok"] is True for c in cs), f"together tonight: {len(cs)} slips, '{cs[0]['tonight'] if cs else ''}'")

    reset()
    PAGES[TOR] = page({"f1": ["John Tavares"], "f2": ["William Nylander"], "pp1": ["John Tavares"], "pp2": ["William Nylander"]})
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs == [], f"apart tonight: dropped ({len(cs)} slips)")

    reset()
    PAGES.pop(TOR, None)
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs and all(c["tonight"] == "tonight's lines not read" for c in cs), f"lines not read: kept as before ({len(cs)} slips)")

    A.tonight = False
    PAGES[TOR] = page({"f1": ["John Tavares"], "f2": ["William Nylander"]})
    reset()
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs and all(c["tonight"] is None for c in cs), f"--no-tonight: the season's lines alone ({len(cs)} slips)")

print("FAIL: " + "; ".join(FAILS) if FAILS else "PASS")
sys.exit(1 if FAILS else 0)
