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
import builds  # noqa: E402  the builders (pick_leg is theirs)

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
lo = nhl_tonight.line_of
ok(lo("TOR", "William Nylander", "John Tavares") == "TOR F2", "line_of: one line, 'TOR F2'")
ok(lo("TOR", "Auston Matthews", "Morgan Rielly") == "TOR PP1", "line_of: one power-play unit only, 'TOR PP1'")
ok(lo("TOR", "Auston Matthews", "William Nylander") is None and lo("TOR", "Nobody Here", "John Tavares") is None,
   "line_of: apart, or one not on the page: None")
# line_names: everyone on the shared line or unit, the page's spelling (12-7: "list the whole line. All 3 players")
ln = nhl_tonight.line_names
f2 = ln("TOR", "William Nylander", "John Tavares")
want = [q["name"] for q in nhl_tonight.lines("TOR")["players"].values() if q["ev"] == "f2"]
ok(f2 == want and "William Nylander" in f2 and "John Tavares" in f2, f"line_names: everyone on TOR F2 on the page: {f2}")
pp = ln("TOR", "Auston Matthews", "Morgan Rielly")
wpp = [q["name"] for q in nhl_tonight.lines("TOR")["players"].values() if q["pp"] == "pp1"]
ok(pp == wpp and "Auston Matthews" in pp and "Morgan Rielly" in pp, f"line_names: everyone on TOR PP1 on the page: {pp}")
ok(ln("TOR", "Auston Matthews", "John Tavares") == [] or lo("TOR", "Auston Matthews", "John Tavares") is not None,
   "line_names: [] when line_of is None")
# the bottom six (Max, 12-8: "yes cut F3 and F4, all books"): two forwards on F3 or F4 alone are cut
reset()
PAGES[TOR] = page({"f1": ["Auston Matthews", "Nick Paul"], "f3": ["Easton Cowan", "Bobby McMann"], "f4": ["Steven Lorentz", "Calle Jarnkrok"],
                   "pp2": ["Steven Lorentz", "Calle Jarnkrok"]})
low = nhl_tonight.low_line
ok(low("TOR", "Easton Cowan", "Bobby McMann") == "F3", "low_line: two forwards on F3 tonight: 'F3'")
ok(low("TOR", "Steven Lorentz", "Calle Jarnkrok") is None, "low_line: F4 but one power-play unit together: kept")
ok(low("TOR", "Auston Matthews", "Nick Paul") is None and low("TOR", "Auston Matthews", "Easton Cowan") is None,
   "low_line: F1, or two lines apart: None")
ok(low("XXX", "A B", "C D") is None, "low_line: lines not read: None (nothing cut)")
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

    scan_kalshi.kalshi_props, builds.pick_leg, novig.fetch = props, pick, no_novig   # kalshi_props: the book's hook (scan_kalshi); pick_leg: builds.py's
    A = argparse.Namespace(league="nhl", before=None, max_spread=0.04, kalshi_spread=0.04, lo=1.5, hi=40.0, nhl_two=0.25,
                           line_share=0.50, mate_games=15, mate_r=0.20, nhl_own=0.25, per_pair=2, per=3, max=60,
                           nhl_max_fair=1000.0, tonight=True)

    reset()
    PAGES[TOR] = page({"f2": ["John Tavares", "William Nylander"], "pp1": ["John Tavares"], "pp2": ["William Nylander"]})
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs and all(c["tonight"].startswith("F2 tonight") and c["tonight_ok"] is True for c in cs), f"together tonight: {len(cs)} slips, '{cs[0]['tonight'] if cs else ''}'")
    # the line they share, for Compare's cap per line (Max, 12-5: "Group by lines")
    ok(cs and all(c["nhl_line"] == "TOR F2" for c in cs), f"each slip names its line: {[c.get('nhl_line') for c in cs]}")

    reset()
    PAGES[TOR] = page({"f1": ["John Tavares"], "f2": ["William Nylander"], "pp1": ["John Tavares"], "pp2": ["William Nylander"]})
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs == [], f"apart tonight: dropped ({len(cs)} slips)")

    reset()
    PAGES[TOR] = page({"f3": ["John Tavares", "William Nylander"], "pp1": ["John Tavares"], "pp2": ["William Nylander"]})
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs == [], f"one line tonight, but F3: dropped, every book's builder ({len(cs)} slips)")
    reset()
    PAGES[TOR] = page({"f3": ["John Tavares", "William Nylander"], "pp2": ["John Tavares", "William Nylander"]})
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs and all(c["nhl_line"] == "TOR F3" for c in cs), f"F3 with one power-play unit too: kept ({len(cs)} slips)")

    reset()
    PAGES.pop(TOR, None)
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs and all(c["tonight"].startswith("tonight's lines not read") and c["nhl_line"] is None for c in cs),
       f"lines not read: kept as before, no line ({len(cs)} slips) {[c['tonight'] for c in cs]}")

    # with the 12-5 share averages in the file: one power-play unit only tonight moves the r under the cut
    import scan  # noqa: E402
    Ms = json.loads(json.dumps(M))
    for g in Ms["priors"]["values"].values():
        for k in g.values():
            for v in k.values():
                v["share"] = [0.0, 0.6]
    for pk in (f"{keys['William Nylander']}>{keys['John Tavares']}", f"{keys['John Tavares']}>{keys['William Nylander']}"):
        Ms["pairs"][pk]["share"] = [0.72, 0.75, 80]
        for kind, v in Ms["pairs"][pk].items():
            if isinstance(v, dict):
                for ln in v:
                    v[ln][0], v[ln][1] = 0.30, 0.30
    tmpf = os.path.join(os.environ["NBA_DATA_DIR"], "mates.json")
    json.dump(Ms, open(tmpf, "w"))
    old_path, scan.NHL_MATES = scan.NHL_MATES, tmpf
    reset()
    PAGES[TOR] = page({"f1": ["John Tavares"], "f2": ["William Nylander"], "pp1": ["John Tavares", "William Nylander"]})
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs == [], f"one power-play unit only, r moved to 38% together: under the cut ({len(cs)} slips) {[(c['tonight'], round(c['r'], 2)) for c in cs]}")
    reset()
    PAGES[TOR] = page({"f2": ["John Tavares", "William Nylander"]})
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs and all("% of ice time together tonight (usually 72%)" in c["tonight"] for c in cs),
       f"one line tonight: the r moved to their last 10 games' share, noted ({cs[0]['tonight'] if cs else ''})")
    scan.NHL_MATES = old_path

    A.tonight = False
    PAGES[TOR] = page({"f1": ["John Tavares"], "f2": ["William Nylander"]})
    reset()
    cs, _ = scan_kalshi.nhl_candidates(A)
    ok(cs and all(c["tonight_ok"] is None and c["nhl_line"] is None and "Daily Faceoff" not in (c["tonight"] or "") for c in cs),
       f"--no-tonight: Daily Faceoff not read, no line ({len(cs)} slips) {[c['tonight'] for c in cs]}")

# 4. tonight's share of ice time together, and the r moved to it (scan.nhl_share_r)
import scan  # noqa: E402
st = nhl_tonight.share_tonight
ok(st("FF", (True, False), 0.95, 0.7) == 0.88, "a pair's recent share held inside tonight's range (line, above it)")
ok(st("FF", (False, True), 0.75, 0.7) == 0.23, "linemates lately on one power-play unit only tonight: held down to its range (23%, 12-18)")
ok(st("FF", (True, False), 0.35, 0.3) == 0.62 and st("FF", (True, True), 0.44, 0.5) == 0.81,
   "one line tonight, apart lately: what such pairs really shared (62%; 81% with one PP unit), not the floor (12-18)")
ok(st("DD", (True, False), 0.40, 0.3) == 0.56, "a defence pair under its floor: the floor (not measured)")
ok(st("FF", (True, True), 0.80, 0.7) == 0.80, "inside the range: the pair's own recent share")
ok(abs(st("DF", (False, True), None, None) - 0.46) < 1e-9, "no share of its own: the middle of tonight's range")
ok(st("FF", None, 0.55, 0.7) == 0.55 and st("FF", None, None, 0.7) == 0.7, "lines not read: the last 10 games, else the usual share")
Mf = {"priors": {"values": {"FF": {"g_ast": {"0.5|0.5": {"knots": [[15, 0.12]], "share": [0.0, 0.6]}}}}},
      "pairs": {"a|F>b|F": {"n": 60, "share": [0.70, 0.75, 60], "g_ast": {"0.5|0.5": [0.40, 0.5, 0.1, 0.3, 0.4]}}}}
reset()
PAGES[TOR] = page({"f1": ["Al A"], "f2": ["Bo B"], "pp1": ["Al A", "Bo B"]})
r, note = scan.nhl_share_r(Mf, "a|F", "b|F", "FF", "g_ast", "0.5|0.5", 0.40, "TOR", "Al A", "Bo B")
ok(abs(r - (0.40 + 0.6 * (0.23 - 0.70))) < 1e-4 and "23% of ice time together tonight (usually 70%)" in note,
   f"power-play unit only tonight: r 0.40 -> {r} ({note})")
PAGES[TOR] = page({"f1": ["Al A", "Bo B"]})
reset()
r, note = scan.nhl_share_r(Mf, "a|F", "b|F", "FF", "g_ast", "0.5|0.5", 0.40, "TOR", "Al A", "Bo B")
ok(abs(r - (0.40 + 0.6 * (0.75 - 0.70))) < 1e-4, f"one line tonight: their last 10 games' share: r {r}")
reset()
PAGES.pop(TOR, None)
r, _ = scan.nhl_share_r(Mf, "a|F", "b|F", "FF", "g_ast", "0.5|0.5", 0.40, "TOR", "Al A", "Bo B")
ok(abs(r - 0.43) < 1e-4, f"lines not read: the last 10 games: r {r}")
r, note = scan.nhl_share_r(Mf, "c|F", "d|F", "FF", "g_ast", "0.5|0.5", None, "TOR", "Cy C", "Di D")
ok(r is None and note is None, "no r of its own, no share and no lines: left to the ice-time average")
Mold = {"priors": {"values": {"FF": {"g_ast": {"0.5|0.5": {"knots": [[15, 0.12]]}}}}}, "pairs": Mf["pairs"]}
ok(scan.nhl_share_r(Mold, "a|F", "b|F", "FF", "g_ast", "0.5|0.5", 0.40, "TOR", "Al A", "Bo B") == (0.40, None),
   "a teammates file from before 12-5 (no share averages): the r as it was")

# 4a. a new line (Max, 12-22, "Yes. Update"): Novig's teammates by tonight's line, not the past; every other book as before
Mn = {"priors": {"values": {"FF": {"pts_pts": {"0.5|0.5": {"share": [0.0, 0.66]}}}, "FD": {}}},
      "pairs": {"a|F>b|F": {"n": 88, "share": [0.11, 0.18, 88], "line": [18.5, 0.11], "pts_pts": {"0.5|0.5": [0.07, -0.09, 0.03, 0.59, 0.43]}},
                "c|F>d|F": {"n": 80, "share": [0.60, 0.80, 80], "line": [300, 0.70], "pts_pts": {"0.5|0.5": [0.40, 0.10, 0.03, 0.5, 0.5]}}}}
base = dict(tonight=True, mate_games=15, line_share=0.5, nhl_own=0.25, nhl_two=0.25, mate_r=0.2)
NVA, KA = argparse.Namespace(**base, nhl_new_line=1, nhl_new_cut=0.03), argparse.Namespace(**base)
LEG = {"line": 0.5, "p": 0.5}


def pair_slip(a, x, y, nx, ny):
    got, why = builds.nhl_mate_pair(Mn, x, y, a, "TOR", nx, ny)
    if not got:
        return why, None
    sk = lambda k, n: {"key": k, "grp": "F", "name": n, "team_abbr": "TOR", "toi_mean": 15}  # noqa: E731
    return got, builds.nhl_mate_slip(Mn, sk(x, nx), sk(y, ny), "pts", 0.5, "pts", 0.5, LEG, LEG, a, got)


AB, CD = ("a|F", "b|F", "Al A", "Bo B"), ("c|F", "d|F", "Cy C", "Di D")
reset()
PAGES[TOR] = page({"f1": ["Al A", "Bo B"], "f2": ["Cy C", "Di D"], "pp1": ["Al A", "Bo B"]})
i, s = pair_slip(NVA, *AB)
ok(s and i["new"] and abs(s[0] - (0.07 + 0.66 * (0.81 - 0.11) - 0.03)) < 1e-3 and "new line: r less 0.03" in s[3],
   f"new line, F1 tonight: asked, its r at tonight's share less 0.03 ({s and (s[0], s[3])})")
ok("81% of ice time together tonight" in s[3], "... the share's note still there for the lines study")
i, s = pair_slip(NVA, *CD)
ok(s and i["listed"] and not i["new"] and "new line" not in s[3], "long-time linemates with a low r of their own: asked, no cut")
ok(pair_slip(KA, *AB) == ("apart", None), "the other books (no such options): a pair apart until now is not asked, as before")
s = pair_slip(KA, *CD)[1]
ok(s and s[1][1] == 0.10, "... long-time linemates are, whatever their own r (12-29: nhl_own is not asked of two forwards at line_share)")
for what, k, v in (("no own r", "pts_pts", None), ("no line shares in the file", "line", None)):
    was = Mn["pairs"]["c|F>d|F"].pop(k)
    ok(pair_slip(KA, *CD)[1] is None, f"... but not with {what}")
    Mn["pairs"]["c|F>d|F"][k] = was
Mn["pairs"]["c|F>e|D"] = {**Mn["pairs"]["c|F>d|F"], "line": None}
Mn["priors"]["values"]["FD"] = Mn["priors"]["values"]["FF"]
sk = lambda k, g: {"key": k, "grp": g, "name": k, "team_abbr": "TOR", "toi_mean": 15}  # noqa: E731
ok(builds.nhl_mate_slip(Mn, sk("c|F", "F"), sk("e|D", "D"), "pts", 0.5, "pts", 0.5, LEG, LEG, KA, {}) is None, "a forward with a defenceman still needs nhl_own")
for groups, what in (({"f3": ["Al A", "Bo B"], "pp1": ["Al A", "Bo B"]}, "F3 with one power play"), ({"f1": ["Al A"], "f2": ["Bo B"], "pp1": ["Al A", "Bo B"]}, "one power play alone")):
    reset()
    PAGES[TOR] = page(groups)
    ok(pair_slip(NVA, *AB) == ("apart", None), f"{what}: the past decides as before, not asked")
reset()
PAGES.pop(TOR, None)
ok(pair_slip(NVA, *AB) == ("apart", None), "lines not read: the past decides, not asked")

# 4b. three forwards on one line tonight, each a leg (scan.nhl_line3_candidates; Max, 12-17: Hischier 1+ goal,
# Gritsyuk 1+ points, Evangelista 1+ points). The real teammates file and skaters; Novig's lines made up.
D3 = {p["name"]: p for p in json.load(open(os.path.join(HERE, "..", "public", "data", "nhl_correlations.json")))["players"]}
TRIO = ("Nico Hischier", "Arseny Gritsyuk", "Luke Evangelista")
tk = [D3[n]["key"] for n in TRIO if n in D3]
if len(tk) < 3 or any(not M["pairs"].get(f"{x}>{y}") for x in tk for y in tk if x != y):
    print("skip the line threes: Hischier, Gritsyuk, Evangelista not all in today's files")
else:
    NJ = nhl_tonight.SLUG["NJ"]
    row = lambda nm, s, fo: {"line": 0.5, "fo": fo, "fu": 1 - fo, "spread": 0.03, "bid": fo - 0.015, "ask": fo + 0.015,  # noqa: E731
                             "ids": {"over": f"{nm}-{s}-o", "under": f"{nm}-{s}-u"}, "volume": 1}
    PT, GL = {TRIO[0]: 0.58, TRIO[1]: 0.50, TRIO[2]: 0.52}, {TRIO[0]: 0.30, TRIO[1]: 0.22, TRIO[2]: 0.18}
    half = {D3[n]["key"]: {"pts": row(n, "pts", PT[n]), "g": row(n, "g", GL[n])} for n in TRIO}
    sides = {("ev1", "NJ"): [(D3[n], {}, 1e12 + i) for i, n in enumerate(TRIO)]}
    A3 = argparse.Namespace(tonight=True)
    reset()
    PAGES[NJ] = page({"f1": list(TRIO), "f2": ["Jack Hughes", "Jesper Bratt"], "pp1": ["Nico Hischier", "Jack Hughes"]})
    capped = scan.nhl_line3_candidates(M, sides, half, A3)
    cap, scan.NHL_LINE3_MAX_FAIR = scan.NHL_LINE3_MAX_FAIR, 0   # no cap: all four
    cs = scan.nhl_line3_candidates(M, sides, half, A3)
    scan.NHL_LINE3_MAX_FAIR = cap
    ok(len(cs) == 4 and all(c["kind"] == "line3" and len(c["legs"]) == 3 and c["nhl_line"] == "NJ F1" for c in cs),
       f"one line tonight: 4 slips, each three legs on NJ F1 ({[c['label'] for c in cs]})")
    ok(all(c["nhl_line_names"] == list(TRIO) and all(L["pl"] in TRIO and L["line"] == 0.5 and L["side"] == "over" for L in c["legs"])
           and len({L["pl"] for L in c["legs"]}) == 3 for c in cs), "every leg a Yes at 1+, one a skater, each with his full name")
    ok(sorted(c["shape"] for c in cs) == ["g+pts+pts"] * 3 + ["pts+pts+pts"], "all three 1+ points, and each one's goal with the other two's points")
    g = next(c for c in cs if c["legs"][0]["pl"] == "Nico Hischier" and c["legs"][0]["stat"] == "g")
    ps = [L["p"] for L in g["legs"]]
    ok(abs(g["j"] - scan.tri_safe(ps, g["rs"]) * g["tri_fix"]) < 2e-3 and g["tri_fix"] == scan.NHL_LINE3_FIX
       and ps[0] * ps[1] * ps[2] < g["j"] < min(ps),
       f"Hischier G + Gritsyuk + Evangelista: j {g['j']:.3f} (fair {scan.sgp.american(g['j'])}), rs {g['rs']}: the row's rs and fix give it again")
    ok(capped and [c["key"] for c in capped] == [c["key"] for c in cs if c["j"] >= 100 / (cap + 100) - 1e-9] and len(capped) < 4,
       f"none longer than +{cap:g}: {len(capped)} of the 4 kept ({[(c['label'], scan.sgp.american(c['j'])) for c in cs]})")
    c2 = [dict(c) for c in cs]
    for c in c2:   # the refresh's rule (scan.refair): the legs moved, the same rs and fix
        new = [min(L["p"] + 0.02, 0.99) for L in c["legs"]]
        c["j2"] = scan.tri_safe(new, c["rs"]) * c["tri_fix"]
    ok(all(c["j2"] > c["j"] for c in c2), "priced again off rs and tri_fix with each leg 2 points likelier: every joint up")
    low = {k: {"pts": row(k, "pts", 0.30), "g": row(k, "g", 0.08)} for k in half}
    cs = scan.nhl_line3_candidates(M, sides, low, A3)
    ok(all(c["shape"] == "pts+pts+pts" or c["j"] >= 0.125 - 1e-9 for c in cs) and not any(c["shape"] == "g+pts+pts" for c in cs),
       f"long shots (a goal at 8%, points at 30%): no goal slip past +700 ({[(c['shape'], round(c['j'], 3)) for c in cs]})")
    reset()
    PAGES[NJ] = page({"f1": list(TRIO[:2]), "f2": [TRIO[2], "Jack Hughes", "Jesper Bratt"]})
    ok(scan.nhl_line3_candidates(M, sides, half, A3) == [], "one of the three on another line tonight: none")
    reset()
    PAGES[NJ] = page({"f3": list(TRIO)})
    ok(scan.nhl_line3_candidates(M, sides, half, A3) == [], "the third line: none (NHL_LINE3_LINES f1, f2)")
    reset()
    PAGES.pop(NJ, None)
    ok(scan.nhl_line3_candidates(M, sides, half, A3) == [], "lines not read: none (a trio is built off the page alone)")
    PAGES[NJ] = page({"f1": list(TRIO)})
    reset()
    ok(scan.nhl_line3_candidates(M, sides, half, argparse.Namespace(tonight=False)) == [], "--no-tonight: none")
    no_pts = dict(half)
    no_pts[D3[TRIO[1]]["key"]] = {"g": half[D3[TRIO[1]]["key"]]["g"]}
    ok(scan.nhl_line3_candidates(M, sides, no_pts, A3) == [], "one of the three with no tight 1+ points line: none")
    old, scan.NHL_LINE3 = scan.NHL_LINE3, False
    ok(scan.nhl_line3_candidates(M, sides, half, A3) == [], "NHL_LINE3=0: off")
    scan.NHL_LINE3 = old

# 5. the nightly script's shares off a shift chart (nhl_fetch_correlations.game_shares, pair_share)
sys.path.insert(0, HERE)
try:
    import nhl_fetch_correlations as NF
except ImportError as e:   # numpy / requests missing here: CI has them
    print(f"skip the shift-chart part ({e})")
else:
    sh = lambda pid, team, per, a_, b_: {"typeCode": 517, "playerId": pid, "teamAbbrev": team, "period": per,  # noqa: E731
                                        "startTime": a_, "endTime": b_}
    rows = [sh(1, "TOR", 1, "00:00", "06:00"), sh(1, "TOR", 2, "00:00", "06:00"),      # A: 12 minutes
            sh(2, "TOR", 1, "03:00", "09:00"), sh(2, "TOR", 2, "00:00", "08:00"),      # B: 14, 3 + 6 with A
            sh(3, "TOR", 1, "10:00", "15:00"), sh(3, "BOS", 1, "00:00", "20:00")]     # C: 5 (under 10), a BOS skater
    got = NF.game_shares(rows, {"1": "a|F", "2": "b|F", "3": "c|F"})
    ok(got == [("a|F", "b|F", 540, 720)], f"one game: seconds together and the lighter one's seconds {got}")
    SHk = {"pairs": {"a|F|b|F": {"s": {"2026": [540, 720, 1], "2025": [0, 720, 1]}, "r": [[2026020001, 540, 720]]}}}
    ps = NF.pair_share(SHk, "b|F", "a|F", 2026)   # either order: the key is the two sorted
    ok(ps == (round(540 / (720 + 0.7 * 720), 3), 0.75, 2), f"both seasons weighted as the r's games are, and lately: {ps}")

# 5. each new version of a team's lines kept in history.jsonl (Max, 12-18: "Should we start tracking lines?")
reset()
hist = os.path.join(nhl_tonight.cache_dir(), "history.jsonl")
PAGES[TOR] = page({"f1": ["Auston Matthews", "Nick Paul"], "pp1": ["Auston Matthews"], "ir": [("Max Domi", "ir")]}, hours_ago=5)
nhl_tonight.lines("TOR")
rows = [json.loads(x) for x in open(hist)] if os.path.exists(hist) else []
ok(len(rows) == 1 and rows[0]["team"] == TOR and rows[0]["lines"] == {"f1": ["Auston Matthews", "Nick Paul"],
   "out": ["Max Domi"], "pp1": ["Auston Matthews"]}, f"history: the first read kept, its groups: {rows[-1:]}")
nhl_tonight.MEMO.clear()
for p_ in os.listdir(nhl_tonight.cache_dir()):
    if p_.endswith(".json"):
        j = json.load(open(os.path.join(nhl_tonight.cache_dir(), p_)))
        j["read"] -= 3600
        json.dump(j, open(os.path.join(nhl_tonight.cache_dir(), p_), "w"))
nhl_tonight.lines("TOR")   # read again, the page not updated since: not kept twice
ok(len(open(hist).readlines()) == 1, "history: the same version read again is not kept twice")
nhl_tonight.MEMO.clear()
PAGES[TOR] = page({"f1": ["Auston Matthews", "Easton Cowan"]}, hours_ago=1)
for p_ in os.listdir(nhl_tonight.cache_dir()):
    if p_.endswith(".json"):
        j = json.load(open(os.path.join(nhl_tonight.cache_dir(), p_)))
        j["read"] -= 3600
        json.dump(j, open(os.path.join(nhl_tonight.cache_dir(), p_), "w"))
nhl_tonight.lines("TOR")
rows = [json.loads(x) for x in open(hist)]
ok(len(rows) == 2 and rows[1]["lines"]["f1"] == ["Auston Matthews", "Easton Cowan"], "history: a new version kept")

print("FAIL: " + "; ".join(FAILS) if FAILS else "PASS")
sys.exit(1 if FAILS else 0)
