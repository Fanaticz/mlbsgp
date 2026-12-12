#!/usr/bin/env python3
"""Soccer: how the legs of the corners slips move together, measured on
results. Feeds the soccer board of the Novig Scan
(.claude/skills/nba-sgp-fv/scan.py --league soccer).

  python3 scripts/soccer_corner_correlations.py --fetch 2016 2026   # seasons by the year they end; downloads them
  python3 scripts/soccer_corner_correlations.py --fetch-americas 2016 2026   # MLS and Liga MX, by calendar year
  python3 scripts/soccer_corner_correlations.py                     # rebuild the correlations from the matches on disk
  python3 scripts/soccer_corner_correlations.py --fetch-goals 2016 2026   # the goals slips' matches (half-time scores too) and r's
  python3 scripts/soccer_corner_correlations.py --goals             # the goals slips' r's from the matches on disk

The goals slips (soccer_goal_correlations.json, at the bottom of this file):
two legs off a match's goal lines (win + Over, BTTS + Over, -1.5 + Over,
first half Over + Over, the draw + Under 2.5 ...) and a team's corners
with the match's total corners, each pair's copula r by strength of
favourite, shrunk toward every match's r. And the slips of three and four
legs with a team's corners (the favourite not to win with his corners Over
and the underdog's Under, with or without Under 2.5; the draw with Under 2.5
and the favourite's corners Over): their pairs' r's the same way, and each
slip's scale ("check"), fitted as the corners slips' file fits theirs.

Matches (public/data/soccer_matches.json): the top five leagues from
football-data.co.uk, each as [favourite's closing win chance, favourite's
goals, underdog's goals, favourite's corners, underdog's corners]. The
favourite is the side with the shorter closing price (Pinnacle's where the
file has it), margin taken out in proportion.

Correlations (public/data/soccer_corner_correlations.json), by the
favourite's win chance: for each pair of legs the board puts on a slip, the
copula correlation r of their hit / miss record (the r at which a Gaussian
copula with the legs' own hit rates gives the share of matches where both
hit). Corner legs are measured at the line nearest 50/50 for that strength
of favourite and at the lines one corner either side, and averaged: r says
how the legs move together, not where the lines sit, so the board applies
it to each leg's real price on whatever line it is. "check" is how far the
slip's joint from those r's is from the counted share of matches, at each
of those lines (worst and mean) once multiplied by "scale", the mean of
counted / joint over those lines, which the board applies.

Legs: fw / dw the favourite / underdog wins; fu / fo the favourite's corners
Under / Over; do / du the underdog's corners Over / Under; o15 / o25 goals
Over 1.5 / 2.5. A pair with one leg flipped has the opposite sign (fw_fo is
-fw_fu); with both flipped, the same (fo_du is fu_do).
"""
import argparse
import concurrent.futures
import csv
import datetime
import difflib
import io
import json
import math
import os
import sys
import time
import unicodedata
import urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import sgp  # noqa: E402  joint, devig_r

MATCHES = os.path.join(ROOT, "public", "data", "soccer_matches.json")
OUT = os.path.join(ROOT, "public", "data", "soccer_corner_correlations.json")
LEAGUES = ("E0", "D1", "I1", "SP1", "F1")
BUCKETS = [(0.0, 0.50), (0.50, 0.60), (0.60, 0.70), (0.70, 1.01)]
ODDS = (("PSCH", "PSCD", "PSCA"), ("PSH", "PSD", "PSA"), ("AvgCH", "AvgCD", "AvgCA"), ("AvgH", "AvgD", "AvgA"),
        ("B365CH", "B365CD", "B365CA"), ("B365H", "B365D", "B365A"), ("BbAvH", "BbAvD", "BbAvA"))


# League on Novig -> (matches file, football-data.co.uk's file of results and
# closing odds, ESPN's league code for the corner counts). football-data's
# files for these leagues have no corners, so each match is paired with
# ESPN's by date and score, then by the teams' names.
AMERICAS = {"MLS": (os.path.join(ROOT, "public", "data", "soccer_matches_mls.json"), "USA", "usa.1"),
            "Liga MX": (os.path.join(ROOT, "public", "data", "soccer_matches_ligamx.json"), "MEX", "mex.1")}
AMERICAS_ODDS = (("PSCH", "PSCD", "PSCA"), ("AvgCH", "AvgCD", "AvgCA"), ("B365CH", "B365CD", "B365CA"), ("MaxCH", "MaxCD", "MaxCA"))


def get_json(url):
    for i in range(4):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=40))
        except Exception:
            if i == 3:
                raise
            time.sleep(1 + 2 * i)


def team_key(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    for w in (" fc", "fc ", " sc", " cf", "cf ", "club ", " city", "deportivo "):
        s = s.replace(w, " ")
    s = "".join(c for c in s if c.isalnum())
    return {"lafc": "losangeles", "redbullnewyork": "newyorkredbulls"}.get(s, s)


def alike(a, b):
    a, b = team_key(a), team_key(b)
    return 1.0 if a == b else 0.9 if a in b or b in a else difflib.SequenceMatcher(None, a, b).ratio()


def fetch_americas(first, last):
    """MLS and Liga MX, seasons first..last (calendar years): about one ESPN
    call a match, eight at a time."""
    for lg, (path, fd, espn) in AMERICAS.items():
        by_day = {}
        for y in range(first, last + 1):
            try:
                d = get_json(f"https://site.web.api.espn.com/apis/site/v2/sports/soccer/{espn}/scoreboard?dates={y}&limit=1000")
            except Exception as e:
                print(f"{lg} {y}: {e}", file=sys.stderr)
                continue
            for e in d.get("events", []):
                c = e["competitions"][0]
                if not c["status"]["type"]["completed"]:
                    continue
                t = {x["homeAway"]: x for x in c["competitors"]}
                day = datetime.date.fromisoformat(e["date"][:10])
                by_day.setdefault(day, []).append({"id": e["id"], "home": t["home"]["team"]["displayName"], "away": t["away"]["team"]["displayName"],
                                                   "hg": int(t["home"]["score"]), "ag": int(t["away"]["score"])})
        txt = urllib.request.urlopen(urllib.request.Request(f"https://www.football-data.co.uk/new/{fd}.csv", headers={"User-Agent": "Mozilla/5.0"}),
                                     timeout=60).read().decode("utf-8-sig")
        want = []
        for r in csv.DictReader(io.StringIO(txt)):
            try:
                day, hg, ag = datetime.datetime.strptime(r["Date"], "%d/%m/%Y").date(), int(r["HG"]), int(r["AG"])
            except (KeyError, ValueError, TypeError):
                continue
            if not first <= day.year <= last:
                continue
            o = None
            for ks in AMERICAS_ODDS:
                try:
                    o = [float(r[k]) for k in ks]
                    break
                except (KeyError, ValueError, TypeError):
                    o = None
            if not o or min(o) <= 1:
                continue
            best = (0.0, None)
            for dd in (0, 1, -1):   # football-data's date is the UK's, ESPN's is UTC
                for e in by_day.get(day + datetime.timedelta(days=dd), []):
                    if (e["hg"], e["ag"]) == (hg, ag):
                        sc = alike(r["Home"], e["home"]) + alike(r["Away"], e["away"])
                        if sc > best[0]:
                            best = (sc, e)
            if best[0] >= 1.0:
                want.append((o, hg, ag, best[1]))

        def corners(w):
            e = w[3]
            try:
                s = get_json(f"https://site.web.api.espn.com/apis/site/v2/sports/soccer/{espn}/summary?event={e['id']}")
                by = {t["team"]["displayName"]: {x["name"]: x["displayValue"] for x in t.get("statistics", [])} for t in s["boxscore"]["teams"]}
                h, a = by[e["home"]], by[e["away"]]
                if int(h.get("totalShots") or 0) + int(a.get("totalShots") or 0) == 0:
                    return None   # ESPN has the score and no match statistics
                return int(h["wonCorners"]), int(a["wonCorners"])
            except Exception:
                return None
        rows = []
        with concurrent.futures.ThreadPoolExecutor(8) as ex:
            for (o, hg, ag, _), c in zip(want, ex.map(corners, want)):
                if c is None:
                    continue
                tot = sum(1 / x for x in o)
                ph, pa = 1 / o[0] / tot, 1 / o[2] / tot
                rows.append([round(ph, 4), hg, ag, c[0], c[1]] if ph >= pa else [round(pa, 4), ag, hg, c[1], c[0]])
        json.dump({"source": "football-data.co.uk (results, closing odds), ESPN (corners)", "league": lg, "seasons": [first, last],
                   "rows": rows}, open(path, "w"), separators=(",", ":"))
        print(f"{lg}: {len(rows)} matches -> {path}")


def holds(bands, M):
    """The board's fair value against one league's results: for each strength
    of favourite and each shape, the mean over the corner lines around that
    league's own 50/50 lines of (the joint from `bands`' r's and scale at this
    league's own hit rates) / (the share of this league's matches where the
    whole slip hit), less 1. +0.05 = the board's fair value is 5% too high
    for this league (it would call a slip fair that loses 5%). se is that
    ratio's standard error from the count."""
    import price
    rate = lambda xs, f: sum(1 for x in xs if f(x)) / len(xs)   # noqa: E731
    out = []
    for b in bands:
        lo, hi = b["fav"][0], b["fav"][1] + (0.01 if b["fav"][1] >= 1 else 0)
        xs = [m for m in M if lo <= m[0] < hi]
        if len(xs) < 200:
            continue
        r = b["r"]
        mid = lambda col: min((k + 0.5 for k in range(16)), key=lambda L: abs(rate(xs, lambda m: m[col] > L) - 0.5))   # noqa: E731
        FC, DC = mid(3), mid(4)
        fl, dl = [FC - 1, FC, FC + 1], [L for L in (DC - 1, DC, DC + 1) if L > 0]
        fw, dw = (lambda m: m[1] > m[2]), (lambda m: m[1] < m[2])
        shapes = {"fav": (lambda a, c: [fw, lambda m: m[3] < a, lambda m: m[4] > c], [r["fw_fu"], r["fw_do"], r["fu_do"]], None),
                  "dog": (lambda a, c: [dw, lambda m: m[3] > a, lambda m: m[4] < c], [r["dw_fo"], r["dw_du"], r["fu_do"]], None)}
        for g, line in (("o15", 1.5), ("o25", 2.5)):
            shapes[f"fav_{g}"] = (lambda a, c, line=line: [fw, lambda m: m[1] + m[2] > line, lambda m: m[3] < a, lambda m: m[4] > c],
                                  [r[f"fw_{g}"], r["fw_fu"], r["fw_do"], r[f"fu_{g}"], r[f"do_{g}"], r["fu_do"]], g)
        row = {"fav": b["fav"], "n": len(xs), "lines": {"fav": FC, "dog": DC}}
        for name, (legs, rs, _) in shapes.items():
            ratio, hits = [], 0
            for a in fl:
                for c in dl:
                    fs = legs(a, c)
                    seen = rate(xs, lambda m: all(f(m) for f in fs))
                    if seen * len(xs) < 20:
                        continue
                    ps, k, it = [rate(xs, f) for f in fs], len(fs), iter(rs)
                    R = [[1.0] * k for _ in range(k)]
                    for i in range(k):
                        for j in range(i + 1, k):
                            R[i][j] = R[j][i] = next(it)
                    j = (price.tri_joint(ps, R) if k == 3 else price.quad_joint(ps, R)) * b["check"][name]["scale"]
                    ratio.append(j / seen)
                    if (a, c) == (FC, DC):
                        hits = seen * len(xs)
            if ratio:
                row[name] = {"off": round(sum(ratio) / len(ratio) - 1, 3), "se": round(1 / math.sqrt(hits), 3) if hits else None, "lines": len(ratio)}
        out.append(row)
        print(f"   top five's fair value on these matches, fav {lo:.2f}-{b['fav'][1]:.2f} ({len(xs)}): " +
              ", ".join(f"{k} {v['off']:+.1%} (se {v['se']})" for k, v in row.items() if isinstance(v, dict) and "off" in v))
    return out


def fetch(first, last):
    rows = []
    for end in range(first, last + 1):
        season = f"{(end - 1) % 100:02d}{end % 100:02d}"
        for lg in LEAGUES:
            url = f"https://www.football-data.co.uk/mmz4281/{season}/{lg}.csv"
            try:
                txt = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=60) \
                    .read().decode("latin-1").lstrip("﻿").lstrip("ï»¿")
            except Exception as e:
                print(f"{url}: {e}", file=sys.stderr)
                continue
            for r in csv.DictReader(io.StringIO(txt)):
                try:
                    hg, ag, hc, ac = int(r["FTHG"]), int(r["FTAG"]), int(r["HC"]), int(r["AC"])
                except (KeyError, ValueError, TypeError):
                    continue
                o = None
                for ks in ODDS:
                    try:
                        o = [float(r[k]) for k in ks]
                        break
                    except (KeyError, ValueError, TypeError):
                        o = None
                if not o or min(o) <= 1:
                    continue
                tot = sum(1 / x for x in o)
                ph, pa = 1 / o[0] / tot, 1 / o[2] / tot
                rows.append([round(ph, 4), hg, ag, hc, ac] if ph >= pa else [round(pa, 4), ag, hg, ac, hc])
    json.dump({"source": "football-data.co.uk", "leagues": LEAGUES, "seasons": [first, last],
               "rows": rows}, open(MATCHES, "w"), separators=(",", ":"))
    print(f"{len(rows)} matches -> {MATCHES}")


def measure(M, say=print):
    """The correlations by strength of favourite for one set of matches."""
    import price
    rate = lambda xs, f: sum(1 for x in xs if f(x)) / len(xs)   # noqa: E731
    out = []
    for lo, hi in BUCKETS:
        xs = [m for m in M if lo <= m[0] < hi]
        if len(xs) < 200:
            continue
        mid = lambda col: min((k + 0.5 for k in range(16)), key=lambda L: abs(rate(xs, lambda m: m[col] > L) - 0.5))   # noqa: E731
        FC, DC = mid(3), mid(4)
        fl, dl = [FC - 1, FC, FC + 1], [L for L in (DC - 1, DC, DC + 1) if L > 0]
        E = {"fw": lambda m: m[1] > m[2], "dw": lambda m: m[1] < m[2], "o15": lambda m: m[1] + m[2] > 1.5, "o25": lambda m: m[1] + m[2] > 2.5}
        fu = lambda L: (lambda m: m[3] < L)     # noqa: E731
        fo = lambda L: (lambda m: m[3] > L)     # noqa: E731
        do = lambda L: (lambda m: m[4] > L)     # noqa: E731
        du = lambda L: (lambda m: m[4] < L)     # noqa: E731
        r2 = lambda f, g: sgp.devig_r(rate(xs, lambda m: f(m) and g(m)), rate(xs, f), rate(xs, g))   # noqa: E731
        avg = lambda v: sum(v) / len(v)   # noqa: E731
        r = {"fw_fu": avg([r2(E["fw"], fu(L)) for L in fl]), "fw_do": avg([r2(E["fw"], do(L)) for L in dl]),
             "fu_do": avg([r2(fu(a), do(b)) for a in fl for b in dl]),
             "dw_fo": avg([r2(E["dw"], fo(L)) for L in fl]), "dw_du": avg([r2(E["dw"], du(L)) for L in dl])}
        for g in ("o15", "o25"):
            r[f"fw_{g}"] = r2(E["fw"], E[g])
            r[f"fu_{g}"] = avg([r2(fu(L), E[g]) for L in fl])
            r[f"do_{g}"] = avg([r2(do(L), E[g]) for L in dl])
        r = {k: round(v, 3) for k, v in r.items()}

        def check(legs, pairs, joint):
            """scale: the mean of counted / joint over every line combination
            (the board multiplies the slip's joint by it, so it is right on
            average); worst and mean: how far the scaled joint is from the
            count at any one of those lines."""
            ratio = []
            for a in fl:
                for b in dl:
                    fs = legs(a, b)
                    seen = rate(xs, lambda m: all(f(m) for f in fs))
                    if seen * len(xs) < 30:
                        continue
                    ps = [rate(xs, f) for f in fs]
                    R = [[1.0 if i == j else r[pairs[min(i, j)][max(i, j) - min(i, j) - 1]] for j in range(len(fs))] for i in range(len(fs))]
                    ratio.append(seen / joint(ps, R))
            scale = sum(ratio) / len(ratio)
            errs = [scale / x - 1 for x in ratio]
            return {"scale": round(scale, 3), "worst": round(max(errs, key=abs), 3), "mean": round(sum(map(abs, errs)) / len(errs), 3),
                    "lines": len(errs)}
        chk = {"fav": check(lambda a, b: [E["fw"], fu(a), do(b)], [["fw_fu", "fw_do"], ["fu_do"]], price.tri_joint),
               "dog": check(lambda a, b: [E["dw"], fo(a), du(b)], [["dw_fo", "dw_du"], ["fu_do"]], price.tri_joint)}
        for g in ("o15", "o25"):
            chk[f"fav_{g}"] = check(lambda a, b, g=g: [E["fw"], E[g], fu(a), do(b)],
                                    [[f"fw_{g}", "fw_fu", "fw_do"], [f"fu_{g}", f"do_{g}"], ["fu_do"]], price.quad_joint)
        out.append({"fav": [lo, min(hi, 1.0)], "n": len(xs), "lines": {"fav": FC, "dog": DC}, "r": r, "check": chk})
        say(f"fav {lo:.2f}-{hi:.2f}: {len(xs)} matches, main corner lines {FC} / {DC}\n   r {r}\n   check {chk}")
    return out


def build():
    M = json.load(open(MATCHES))["rows"]
    doc = {"generated_at": datetime.date.today().isoformat(), "matches": len(M), "source": "football-data.co.uk, top five leagues",
           "by_fav": measure(M), "by_league": {}}
    # MLS and Liga MX, each measured alone and set beside the top five's
    # numbers: "holds" is how far the top five's joint is from this league's
    # counted share of matches, by shape and strength of favourite.
    for lg, (path, _, _) in AMERICAS.items():
        if not os.path.exists(path):
            continue
        A = json.load(open(path))
        print(f"\n{lg}: {len(A['rows'])} matches")
        doc["by_league"][lg] = {"matches": len(A["rows"]), "source": A["source"], "seasons": A["seasons"],
                                "by_fav": measure(A["rows"]), "holds": holds(doc["by_fav"], A["rows"])}
    json.dump(doc, open(OUT, "w"), indent=1)
    print(f"-> {OUT}")


# ---- The goals slips (Max, 12-8: "add more soccer on novig and kalshi"): two legs off a match's goal
# lines, and a team's corners with the match's total corners. Their own matches file, the top five with
# the half-time score too (football-data.co.uk's HTHG / HTAG): each row is [favourite's closing win
# chance, favourite's goals, underdog's goals, favourite's corners, underdog's corners, favourite's
# first-half goals, underdog's first-half goals]. The corners slips' file above is left as it is.
GOAL_MATCHES = os.path.join(ROOT, "public", "data", "soccer_matches_goals.json")
GOAL_OUT = os.path.join(ROOT, "public", "data", "soccer_goal_correlations.json")
GOAL_PRIOR_N = 1000   # each band's r is shrunk toward every match's r as if that had this many matches behind it
# The goals slips' bands of favourite: the corners slips' (BUCKETS) with the lowest cut at 40% (12-9, a review finding;
# Max: "Whatever you think"). Under 50% was one band of 9,663 matches; the 3,489 with no team at 40% go together less
# (the favourite -1.5 with Over 2.5: raw r 0.19 against the band's 0.29, the copula 10.8% over what was counted; with
# Over 3.5 11.5%; the favourite to win with Over 2.5 3.9%, with Over 3.5 4.6%), and the 6,174 at 40% to 50% a little
# more. The other three bands are measured on the same matches as before, so nothing of theirs moves.
GOAL_BUCKETS = [(0.0, 0.40), (0.40, 0.50)] + BUCKETS[1:]


def fetch_goals(first, last):
    rows = []
    for end in range(first, last + 1):
        season = f"{(end - 1) % 100:02d}{end % 100:02d}"
        for lg in LEAGUES:
            url = f"https://www.football-data.co.uk/mmz4281/{season}/{lg}.csv"
            try:
                txt = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=60) \
                    .read().decode("latin-1").lstrip("﻿").lstrip("ï»¿")
            except Exception as e:
                print(f"{url}: {e}", file=sys.stderr)
                continue
            for r in csv.DictReader(io.StringIO(txt)):
                try:
                    hg, ag, hc, ac = int(r["FTHG"]), int(r["FTAG"]), int(r["HC"]), int(r["AC"])
                    hh, ah = int(r["HTHG"]), int(r["HTAG"])
                except (KeyError, ValueError, TypeError):
                    continue
                o = None
                for ks in ODDS:
                    try:
                        o = [float(r[k]) for k in ks]
                        break
                    except (KeyError, ValueError, TypeError):
                        o = None
                if not o or min(o) <= 1:
                    continue
                tot = sum(1 / x for x in o)
                ph, pa = 1 / o[0] / tot, 1 / o[2] / tot
                rows.append([round(ph, 4), hg, ag, hc, ac, hh, ah] if ph >= pa else [round(pa, 4), ag, hg, ac, hc, ah, hh])
    json.dump({"source": "football-data.co.uk (results, half-time scores, corners, closing odds)", "leagues": LEAGUES,
               "seasons": [first, last], "rows": rows}, open(GOAL_MATCHES, "w"), separators=(",", ":"))
    print(f"{len(rows)} matches -> {GOAL_MATCHES}")


def copula_r(j, a, b):
    """The Gaussian copula's r at which two legs hit a and b of the time hit together j of the time
    (sgp.joint, by bisection). The board's joint at the legs' own rates is then the count itself."""
    lo, hi = -0.99, 0.99
    for _ in range(50):
        mid = (lo + hi) / 2
        if sgp.joint(mid, a, b) < j:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


# The legs, on a row m. Fixed lines; the corner legs take a line (below).
GOAL_LEGS = {
    "fw": lambda m: m[1] > m[2], "fnw": lambda m: m[1] <= m[2], "dw": lambda m: m[2] > m[1],
    "dr": lambda m: m[1] == m[2],                   # a draw at 90 minutes
    "o15": lambda m: m[1] + m[2] > 1.5, "o25": lambda m: m[1] + m[2] > 2.5, "o35": lambda m: m[1] + m[2] > 3.5,
    "u25": lambda m: m[1] + m[2] < 2.5,
    "btts": lambda m: m[1] > 0 and m[2] > 0, "nbtts": lambda m: m[1] == 0 or m[2] == 0,
    "f2": lambda m: m[1] - m[2] >= 2,               # the favourite -1.5
    "ft15": lambda m: m[1] >= 2,                    # the favourite's goals Over 1.5
    "h05": lambda m: m[5] + m[6] >= 1, "h15": lambda m: m[5] + m[6] >= 2,   # first-half goals Over 0.5 / 1.5
}
# The pairs the boards ask (scan.SOCCER_GOAL_SHAPES names the same ones): a slip is two legs that go
# together. A pair with both legs flipped has the same r (BTTS No + Under 2.5 is BTTS + Over 2.5's).
# Left out for going the wrong way or barely at all (12-8, every match): underdog to win + Under 2.5
# (r -0.19 to +0.01), + Under 3.5 (+0.04 to +0.26, and a long shot); BTTS + the favourite to win (-0.22 to -0.35:
# BTTS No + the favourite to win is asked instead).
GOAL_PAIRS = [("fw", "o25"), ("fw", "o35"), ("fnw", "u25"), ("btts", "o25"), ("btts", "o35"), ("nbtts", "u25"),
              ("ft15", "fw"), ("ft15", "o25"), ("f2", "o25"), ("f2", "o35"), ("nbtts", "fw"),
              ("h05", "o25"), ("h15", "o25"), ("h15", "o35"),
              ("dr", "u25")]   # a draw with Under 2.5 (Max, 12-8: "add both"): 0-0 and 1-1 are both
# Corners: a team's corners and the match's, both Over (fo_to: the favourite's; do_to: the underdog's)
# or both Under (the same r). Measured at the lines nearest 50/50 for the band and one corner either
# side of each, and averaged, as the corners slips are.
CORNER_PAIRS = {"fo_to": 3, "do_to": 4}
# The slips of three and four legs with a team's corners (Max, 12-8: "add both"): the favourite not to win with his
# corners Over and the underdog's Under (fnc), and with Under 2.5 too (fnc_u25), a team behind piling up corners;
# the draw with Under 2.5 and the favourite's corners Over (dr_u25_fo). A corner leg: (the row's column, Over or
# Under). Each pair's r is measured as CORNER_PAIRS' are (the band's 50/50 line and one corner either side, averaged)
# and shrunk the same way; "check" is the slip's scale, fitted as the corners slips' file fits theirs: the mean over
# those lines of the counted share / the copula's joint at the r's (price.tri_joint, quad_joint), which the boards
# multiply the joint by. The pairs of goal legs (fnw_u25, dr_u25) are GOAL_PAIRS'.
CORNER_LEGS = {"fo": (3, True), "du": (4, False), "fu": (3, False)}
# f2_fu: the favourite -1.5 with his own corners Under (Max, 12-12: spreads on the soccer board). Measured +0.15 to
# +0.20 by band: a side two goals up sits back. His corners Over with the spread is the same r with its sign flipped,
# so that slip (Novig paid 3.59x on PSG -1.5 + his goals O1.5 + his corners O5.5) goes the wrong way and is not asked.
MULTI_PAIRS = [("fnw", "fo"), ("fnw", "du"), ("fo", "du"), ("fo", "u25"), ("du", "u25"), ("dr", "fo"), ("f2", "fu")]
MULTI_SHAPES = {"fnc": ("fnw", "fo", "du"), "fnc_u25": ("fnw", "u25", "fo", "du"), "dr_u25_fo": ("dr", "u25", "fo")}


def measure_goals(M, say=print):
    rate = lambda xs, f: sum(1 for x in xs if f(x)) / len(xs)   # noqa: E731

    def pair_r(xs, f, g):
        a, b = rate(xs, f), rate(xs, g)
        return copula_r(rate(xs, lambda m: f(m) and g(m)), a, b), a, b

    def corner_r(xs, col):
        mid = lambda f: min((k + 0.5 for k in range(25)), key=lambda L: abs(rate(xs, lambda m: f(m) > L) - 0.5))   # noqa: E731
        T, C = mid(lambda m: m[3] + m[4]), mid(lambda m: m[col])
        rs = [pair_r(xs, lambda m, c=c: m[col] > c, lambda m, t=t: m[3] + m[4] > t)[0]
              for c in (C - 1, C, C + 1) if c > 0 for t in (T - 1, T, T + 1)]
        return sum(rs) / len(rs), {"team": C, "total": T}

    def mids(xs):
        """The band's 50/50 corner line for each team's corner legs (fo: the favourite's, du: the underdog's)."""
        mid = lambda col: min((k + 0.5 for k in range(25)), key=lambda L: abs(rate(xs, lambda m: m[col] > L) - 0.5))   # noqa: E731
        return {k: mid(col) for k, (col, _) in CORNER_LEGS.items()}

    def leg(k, at):
        """A leg on a row: a goal leg, or a corner leg at its line in at."""
        if k not in CORNER_LEGS:
            return GOAL_LEGS[k]
        col, over = CORNER_LEGS[k]
        return (lambda m: m[col] > at[k]) if over else (lambda m: m[col] < at[k])

    def around(names, mid):
        """Every line combination of the corner legs among names: each at its 50/50 line and one corner either side."""
        ats = [{}]
        for k in names:
            if k in CORNER_LEGS:
                ats = [dict(at, **{k: c}) for at in ats for c in (mid[k] - 1, mid[k], mid[k] + 1) if c > 0]
        return ats

    def multi_r(xs, a, b):
        mid = mids(xs)
        rs = [pair_r(xs, leg(a, at), leg(b, at))[0] for at in around((a, b), mid)]
        return sum(rs) / len(rs)

    def check(xs, r, shape):
        """The shape's scale: the mean of counted / joint over its corner lines (as the corners slips' check)."""
        import price
        names, mid, ratio = MULTI_SHAPES[shape], mids(xs), []
        for at in around(names, mid):
            fs = [leg(k, at) for k in names]
            seen = rate(xs, lambda m: all(f(m) for f in fs))
            if seen * len(xs) < 30:
                continue
            ps = [rate(xs, f) for f in fs]
            R = [[1.0 if i == j else r.get(f"{names[min(i, j)]}_{names[max(i, j)]}", r.get(f"{names[max(i, j)]}_{names[min(i, j)]}"))
                  for j in range(len(fs))] for i in range(len(fs))]
            ratio.append(seen / (price.tri_joint(ps, R) if len(fs) == 3 else price.quad_joint(ps, R)))
        if not ratio:
            return None
        scale = sum(ratio) / len(ratio)
        errs = [scale / x - 1 for x in ratio]
        return {"scale": round(scale, 3), "worst": round(max(errs, key=abs), 3), "mean": round(sum(map(abs, errs)) / len(errs), 3),
                "lines": len(errs)}

    every = {f"{a}_{b}": pair_r(M, GOAL_LEGS[a], GOAL_LEGS[b])[0] for a, b in GOAL_PAIRS}
    for k, col in CORNER_PAIRS.items():
        every[k] = corner_r(M, col)[0]
    for a, b in MULTI_PAIRS:
        every[f"{a}_{b}"] = multi_r(M, a, b)
    out = []
    for lo, hi in GOAL_BUCKETS:
        xs = [m for m in M if lo <= m[0] < hi]
        if len(xs) < 200:
            continue
        n, w = len(xs), len(xs) / (len(xs) + GOAL_PRIOR_N)
        r, raw, hit = {}, {}, {}
        for a, b in GOAL_PAIRS:
            k = f"{a}_{b}"
            raw[k], pa, pb = pair_r(xs, GOAL_LEGS[a], GOAL_LEGS[b])
            hit[k] = [round(pa, 3), round(pb, 3)]
        lines = {}
        for k, col in CORNER_PAIRS.items():
            raw[k], lines[k] = corner_r(xs, col)
        for a, b in MULTI_PAIRS:
            raw[f"{a}_{b}"] = multi_r(xs, a, b)
        lines["multi"] = mids(xs)
        for k, v in raw.items():
            r[k] = round(w * v + (1 - w) * every[k], 3)
        chk = {shape: check(xs, r, shape) for shape in MULTI_SHAPES}
        out.append({"fav": [lo, min(hi, 1.0)], "n": n, "r": r, "raw": {k: round(v, 3) for k, v in raw.items()}, "hit": hit,
                    "corner_lines": lines, "check": {k: v for k, v in chk.items() if v}})
        say(f"fav {lo:.2f}-{hi:.2f}: {n} matches\n   r {r}\n   check {chk}")
    return out, {k: round(v, 3) for k, v in every.items()}


def build_goals():
    M = json.load(open(GOAL_MATCHES))["rows"]
    bands, every = measure_goals(M)
    json.dump({"generated_at": datetime.date.today().isoformat(), "matches": len(M), "source": "football-data.co.uk, top five leagues",
               "prior_n": GOAL_PRIOR_N, "every": every, "by_fav": bands}, open(GOAL_OUT, "w"), indent=1)
    print(f"-> {GOAL_OUT}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--goals", action="store_true", help="the goals slips' correlations only (soccer_goal_correlations.json)")
    ap.add_argument("--fetch-goals", type=int, nargs=2, metavar=("FIRST", "LAST"),
                    help="download the top five with half-time scores for these seasons (by the year they end), then --goals")
    ap.add_argument("--fetch", type=int, nargs=2, metavar=("FIRST", "LAST"), help="download these seasons (by the year they end) first")
    ap.add_argument("--fetch-americas", type=int, nargs=2, metavar=("FIRST", "LAST"),
                    help="download MLS and Liga MX for these calendar years first (results and odds from football-data.co.uk, corners from ESPN)")
    a = ap.parse_args()
    if a.fetch_goals:
        fetch_goals(*a.fetch_goals)
    if a.goals or a.fetch_goals:
        build_goals()
        sys.exit(0)
    if a.fetch:
        fetch(*a.fetch)
    if a.fetch_americas:
        fetch_americas(*a.fetch_americas)
    build()
