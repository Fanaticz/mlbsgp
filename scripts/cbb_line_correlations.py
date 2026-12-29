#!/usr/bin/env python3
"""College basketball, and college football with --sport cfb: how often two game-line legs hit together, measured on
final scores against closing lines. Feeds the CBB and CFB boards of every book (.claude/skills/nba-sgp-fv/scan.py
cfb_candidates).

  python3 scripts/cbb_line_correlations.py --sport cfb --fetch 2019 2020 ... 2027   # CFB's (12-15; FBS games, ESPN
                                                    # group 80; a season from August to the bowls in January; the
                                                    # first half is the first two quarters' points)

  python3 scripts/cbb_line_correlations.py --fetch 2024 2025 2026   # seasons by the year they end; adds missing days
  python3 scripts/cbb_line_correlations.py --fetch                  # this season's new games (the daily refresh)
  python3 scripts/cbb_line_correlations.py                          # rebuild the correlations from the games on disk

Games (public/data/cbb_game_lines.json): every Division I final from ESPN's
scoreboard, with halftime scores, and the closing spread and total from
ESPN's odds feed (one call a game; the book is DraftKings for nearly all).
Rows: [date, id, home, away, home 1H, away 1H, home's spread, total].

Correlations (public/data/cbb_line_correlations.json): for each slip shape
the board asks, by size of spread, the copula correlation r of the two
legs' hit / miss record: the r at which a Gaussian copula with the legs' own
hit rates gives the share of games where both hit, averaged over each leg's
line and the lines 2 and 4 points either side of it (the line alone reads
half as steadily; it is kept as r_line). Pushes are left out. By size of
spread the board reads each shape's curve (a quadratic through nine spread
bands), where the curve is a real change: both team totals Under is +0.37
to a 10-point spread, +0.32 at 20, +0.26 at 29 and +0.22 at 33. A shape
with no real change has one r at every spread. by_spread is for reading.
Posted team totals and first-half lines aren't in the feed, so a team's
total line is (total -/+ spread) / 2, the first-half spread is the
closing spread times the slope of first-half margin on it, and the
first-half total is the closing total times the first half's share of
the points. A moneyline leg is the margin against 0. r describes how
the legs move together, not where the lines sit, so the board applies it to
each leg's real price.
"""
import argparse
import concurrent.futures as cf
import datetime
import json
import math
import os
import sys
import time
import urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
import sgp  # noqa: E402  joint
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _write import write_json  # noqa: E402  keeps the old file when only the date it was built changed
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))


def tri(ps, rs):
    """Three legs' Gaussian-copula joint at their pair r's (scan.tri_safe's rule, without importing the scanner)."""
    import price  # noqa: E402  tri_joint
    rab, rac, rbc = rs
    while 1 + 2 * rab * rac * rbc - rab ** 2 - rac ** 2 - rbc ** 2 < 0.02:
        rab, rac, rbc = 0.97 * rab, 0.97 * rac, 0.97 * rbc
    j = price.tri_joint(ps, [[1, rab, rac], [rab, 1, rbc], [rac, rbc, 1]])
    return min(j, sgp.joint(rab, ps[0], ps[1]), sgp.joint(rac, ps[0], ps[2]), sgp.joint(rbc, ps[1], ps[2]))

# Each sport's files, ESPN's paths and group, its season (months and days, the season named by the year it ends), the
# least closing total a game is kept at, and how many of the line score's periods make the first half.
SPORTS = {"cbb": {"espn": "basketball/mens-college-basketball", "group": 50, "start": (11, 1), "end": (4, 10),
                  "min_total": 90, "half": 1},
          "cfb": {"espn": "football/college-football", "group": 80, "start": (8, 20), "end": (1, 25),
                  "min_total": 20, "half": 2}}


def use(sport):
    """Point the module at a sport's files and ESPN paths."""
    global SPORT, GAMES, OUT, SITE, CORE
    SPORT = sport
    GAMES = os.path.join(ROOT, "public", "data", f"{sport}_game_lines.json")
    OUT = os.path.join(ROOT, "public", "data", f"{sport}_line_correlations.json")
    league = SPORTS[sport]["espn"]
    SITE = f"https://site.web.api.espn.com/apis/site/v2/sports/{league}/scoreboard"
    CORE = f"https://sports.core.api.espn.com/v2/sports/{league.replace('/', '/leagues/')}/events"


use("cbb")
BUCKETS = [(0, 6), (6, 12), (12, 20), (20, 99)]   # by the closing spread, points
CUTS = (-4, -2, 0, 2, 4)   # each leg's line and the lines this many points off it
CUTS3 = (-2, 0, 2)         # the same for a three-leg slip's fix (measure3)
BLOCKS = 20                # jackknife blocks for a correlation's range
FINE = [(0, 3), (3, 6), (6, 9), (9, 12), (12, 16), (16, 20), (20, 25), (25, 30), (30, 99)]   # the bands the curve by spread is drawn through
CURVE_AT = tuple(range(0, 41))   # the spreads the curve is written out at
WAY = 2          # how CBB's r's are measured; a build under another WAY than the file's may move an r by more than a day would (build's last test)
BAND_TO = 20     # a slip read inside spread bands (WITHIN, WITHIN3) takes the bands under this spread: past it the underdog hardly ever wins
CURVE_Z = 3.0              # the curve is used where its change from a 5- to a 30-point spread is this many standard errors


def get(url):
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as r:
                return json.load(r)
        except Exception:
            if i == 3:
                return None
            time.sleep(1 + 2 * i)


def copula_r(j, a, b):
    """The Gaussian-copula r at which legs hitting a and b of the time both
    hit j of the time (sgp.joint, solved by bisection). Not sgp.devig_r:
    that is the devig tool's own scale, about two thirds of this."""
    lo, hi = -0.999, 0.999
    for _ in range(18):
        mid = (lo + hi) / 2
        if sgp.joint(mid, a, b) < j:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def day(d):
    """A date's finals: [date, id, home, away, home 1H, away 1H], or None when ESPN didn't answer."""
    j = get(f"{SITE}?dates={d}&groups={SPORTS[SPORT]['group']}&limit=400")
    if j is None:
        return None
    out = []
    for e in j.get("events", []):
        c = e["competitions"][0]
        if c["status"]["type"]["name"] != "STATUS_FINAL":
            continue
        t = {x["homeAway"]: x for x in c["competitors"]}
        try:
            nh = SPORTS[SPORT]["half"]   # a basketball half is one period of the line score, a football half two quarters
            half = [sum(int(q["value"]) for q in t[k]["linescores"][:nh]) for k in ("home", "away")]
            if any(len(t[k]["linescores"]) < nh for k in ("home", "away")):
                half = [None, None]
        except (KeyError, IndexError, ValueError, TypeError):
            half = [None, None]
        out.append([d, e["id"], int(t["home"]["score"]), int(t["away"]["score"])] + half)
    return out


def odds(g):
    o = get(f"{CORE}/{g[1]}/competitions/{g[1]}/odds")
    for it in (o or {}).get("items", []):
        if it.get("spread") is not None and it.get("overUnder") is not None:
            return g + [it["spread"], it["overUnder"]]
    return g + [None, None]


def fetch(seasons):
    have = json.load(open(GAMES)) if os.path.exists(GAMES) else {"days": [], "games": []}
    done, today = set(have["days"]), datetime.date.today()
    want = []
    sp = SPORTS[SPORT]
    for y in seasons:
        d = datetime.date(y - 1, *sp["start"])
        while d <= min(datetime.date(y, *sp["end"]), today - datetime.timedelta(days=2)):
            if d.strftime("%Y%m%d") not in done:
                want.append(d.strftime("%Y%m%d"))
            d += datetime.timedelta(days=1)
    with cf.ThreadPoolExecutor(8) as ex:
        for i in range(0, len(want), 20):
            chunk = want[i:i + 20]
            days = list(ex.map(day, chunk))
            new = [g for gs in days if gs for g in gs]
            have["games"] += list(ex.map(odds, new))
            have["days"] += [d for d, gs in zip(chunk, days) if gs is not None]
            write_json(GAMES, have, separators=(",", ":"))
            print(f"{min(i + 20, len(want))} / {len(want)} days, {len(have['games'])} games", file=sys.stderr, flush=True)


def build():
    rows = [g for g in json.load(open(GAMES))["games"] if g[6] is not None and g[7] and g[7] > SPORTS[SPORT]["min_total"] and abs(g[6]) < 50]
    G = []   # favourite's and underdog's score against their own lines, and the first half
    for d, _, h, a, h1, a1, sp, tot in rows:
        s = abs(sp)
        f, u, f1, u1 = (h, a, h1, a1) if sp < 0 else (a, h, a1, h1)
        G.append({"s": s, "tot": tot, "m": f - u - s, "t": f + u - tot, "ef": f - (tot + s) / 2, "eu": u - (tot - s) / 2,
                  "w": f - u, "m1": None if f1 is None else f1 - u1, "t1": None if f1 is None else f1 + u1,
                  "w1": None if f1 is None else f1 - u1, "w1t": None if f1 is None else f1 - u1})
    # First-half spread: the slope of first-half margin on the closing spread.
    H = [g for g in G if g["m1"] is not None]
    slope = sum(g["m1"] * g["s"] for g in H) / sum(g["s"] ** 2 for g in H)
    # First-half total: the game's closing total times the first half's share of the points (12-8).
    share = sum(g["t1"] for g in H) / sum(g["tot"] for g in H)
    for g in H:
        g["h"] = g["m1"] - slope * g["s"]
        # each team's first-half points less its first-half team total (12-17, college football: Kalshi's
        # KXNCAAF1HTEAMTOTAL, Polymarket's football_team_first_half_total): (the first-half total -/+ the first-half
        # spread) / 2, as a team's game total is worked out of the game's lines
        f1, u1 = (g["t1"] + g["m1"]) / 2, (g["t1"] - g["m1"]) / 2
        g["e1f"], g["e1u"] = f1 - (share * g["tot"] + slope * g["s"]) / 2, u1 - (share * g["tot"] - slope * g["s"]) / 2
        g["t1"] = g["t1"] - share * g["tot"]
    # Each shape: the two legs as (value, sign); a leg hits when sign x value > 0, a 0 is a push.
    shapes = {
        "fav_cover+over": (("m", 1), ("t", 1)), "dog_cover+under": (("m", -1), ("t", -1)),
        "dog_cover+dog_tt_under": (("m", -1), ("eu", -1)), "fav_cover+fav_tt_over": (("m", 1), ("ef", 1)),
        "fav_tt_under+under": (("ef", -1), ("t", -1)), "dog_tt_under+under": (("eu", -1), ("t", -1)),
        "fav_tt_over+over": (("ef", 1), ("t", 1)), "dog_tt_over+over": (("eu", 1), ("t", 1)),
        "fav_tt_under+dog_tt_under": (("ef", -1), ("eu", -1)), "fav_tt_over+dog_tt_over": (("ef", 1), ("eu", 1)),
        "fav_1h_cover+fav_cover": (("h", 1), ("m", 1)), "dog_1h_cover+dog_cover": (("h", -1), ("m", -1)),
        # 12-8 (Max: "add what you can"): the first-half total with the game's, and a moneyline with a team total
        # or the game total. A moneyline leg is the margin against 0 (CUTS moves it 2 and 4 points, as a spread's).
        "1h_under+under": (("t1", -1), ("t", -1)), "1h_over+over": (("t1", 1), ("t", 1)),
        "fav_ml+fav_tt_over": (("w", 1), ("ef", 1)), "dog_ml+dog_tt_over": (("w", -1), ("eu", 1)),
        "dog_ml+under": (("w", -1), ("t", -1)), "fav_ml+over": (("w", 1), ("t", 1)),
        # 12-9 (Max: "add it everywhere, all books. some MLs push, some are 3 way. we'll have to make sure we model and
        # price that right"): a team's first-half moneyline with its game moneyline. w1 is the two-way first-half
        # moneyline (Novig's, ProphetX's: a tied half is no bet, so the game is left out, as any push); w1t is the
        # three-way first-half winner (Kalshi's: a tied half loses the leg, so the game is kept and counts as a miss).
        "fav_1h_ml+fav_ml": (("w1", 1), ("w", 1)), "dog_1h_ml+dog_ml": (("w1", -1), ("w", -1)),
        "fav_1h_win+fav_ml": (("w1t", 1), ("w", 1)), "dog_1h_win+dog_ml": (("w1t", -1), ("w", -1)),
        # 12-12 (Max: "Let's go add 3 leg SGPs for cbb. Let's gets on novig"): the pairs inside TRIPLES the shapes above
        # don't measure, so each three-leg slip has all three of its r's
        "1h_over+fav_tt_over": (("t1", 1), ("ef", 1)), "1h_under+fav_tt_under": (("t1", -1), ("ef", -1)),
        "1h_over+dog_tt_over": (("t1", 1), ("eu", 1)), "1h_under+dog_tt_under": (("t1", -1), ("eu", -1)),
        "fav_1h_cover+fav_tt_over": (("h", 1), ("ef", 1)),
        "dog_cover+fav_tt_under": (("m", -1), ("ef", -1)), "dog_1h_cover+fav_tt_under": (("h", -1), ("ef", -1)),
        "fav_1h_ml+fav_tt_over": (("w1", 1), ("ef", 1)), "dog_1h_ml+dog_tt_over": (("w1", -1), ("eu", 1)),
        # 12-15 (Max, on a three-way triple for Kalshi and Polymarket: "yes"): the three-way first-half winner with
        # the team's own total, the pair the two 1h_win triples lack (a tied half kept, as a miss)
        "fav_1h_win+fav_tt_over": (("w1t", 1), ("ef", 1)), "dog_1h_win+dog_tt_over": (("w1t", -1), ("eu", 1)),
        # 12-14 (Max, a Novig slip of Santa Clara to win, Over 153.5, Santa Clara Over 79.5: "Do we have 3 leg cbb like
        # this on novig", "Do it"): the pairs the four moneyline + total + team total triples lack
        "dog_ml+over": (("w", -1), ("t", 1)), "fav_ml+under": (("w", 1), ("t", -1)),
        "fav_ml+dog_tt_under": (("w", 1), ("eu", -1)), "dog_ml+fav_tt_under": (("w", -1), ("ef", -1)),
        # the same day (Max, QUOC -5.5, Over 167.5, Queens Over 85.5: "Like this too."): the spread in the moneyline's place
        "fav_cover+under": (("m", 1), ("t", -1)), "dog_cover+over": (("m", -1), ("t", 1)),
        "fav_cover+dog_tt_under": (("m", 1), ("eu", -1)), "dog_cover+dog_tt_over": (("m", -1), ("eu", 1)),
        # 12-18 (Max, on the wide scan's Over 146.5 + 1H Tulane -7.5, Novig +436 against a fair +298: "Add this type of
        # scan to CBB Novig"): the game total with the favourite's first-half spread, both on one side (scan.CBB_H1X)
        "fav_1h_cover+over": (("h", 1), ("t", 1)), "dog_1h_cover+under": (("h", -1), ("t", -1)),
        # 12-19 (Max, on the wide scan's 1H Samford -2.5 + 1H Over 74.5, Abilene Christian ML + 1H Over 72.5 and
        # Stetson +2.5 + 1H Over 72.5: "Add these builds to Novig scan"): the first-half Over with a side, either
        # team's: its first-half spread, its moneyline, its spread (scan.CBB_H1O)
        "fav_1h_cover+1h_over": (("h", 1), ("t1", 1)), "dog_1h_cover+1h_over": (("h", -1), ("t1", 1)),
        "fav_ml+1h_over": (("w", 1), ("t1", 1)), "dog_ml+1h_over": (("w", -1), ("t1", 1)),
        "fav_cover+1h_over": (("m", 1), ("t1", 1)), "dog_cover+1h_over": (("m", -1), ("t1", 1)),
        # 12-21 (Max, a Novig slip of 1H WMU +7.5 with Western Michigan's team total Over 21.5, "Add builds to cfb",
        # "Novig", then "Add it to cbb too"): a team's first-half spread with a game team total (scan.CFB_H1C). The
        # favourite's with his own Over and the underdog's with the favourite's Under are measured above; these are the
        # underdog's with his own Over (the slip) and the favourite's with the underdog's Under.
        "dog_1h_cover+dog_tt_over": (("h", -1), ("eu", 1)), "fav_1h_cover+dog_tt_under": (("h", 1), ("eu", -1)),
    }
    if SPORT == "cfb":
        # A team's first-half points (Max, 12-17: "use nba and cfb 1h team totals. lets add those into builds"), the
        # CFB board's pairs (scan.CFB_H1TT_SHAPES): with its own game team total, the first-half total and the game
        # total on the same side; its Over with its own first-half spread, spread, moneyline and first-half moneyline
        # (two-way and three-way); the two teams' first halves together. A tie on a two-way 1H moneyline is left out.
        for w, e, sg in (("fav", "ef", 1), ("dog", "eu", -1)):
            h1e = "e1f" if w == "fav" else "e1u"
            for side, s_ in (("over", 1), ("under", -1)):
                shapes[f"{w}_1h_tt_{side}+{w}_tt_{side}"] = ((h1e, s_), (e, s_))
                shapes[f"{w}_1h_tt_{side}+1h_{side}"] = ((h1e, s_), ("t1", s_))
                shapes[f"{w}_1h_tt_{side}+{side}"] = ((h1e, s_), ("t", s_))
            shapes[f"{w}_1h_tt_over+{w}_1h_cover"] = ((h1e, 1), ("h", sg))
            shapes[f"{w}_1h_tt_over+{w}_cover"] = ((h1e, 1), ("m", sg))
            shapes[f"{w}_1h_tt_over+{w}_ml"] = ((h1e, 1), ("w", sg))
            shapes[f"{w}_1h_ml+{w}_1h_tt_over"] = (("w1", sg), (h1e, 1))
            shapes[f"{w}_1h_win+{w}_1h_tt_over"] = (("w1t", sg), (h1e, 1))
        shapes["fav_1h_tt_over+dog_1h_tt_over"] = (("e1f", 1), ("e1u", 1))
        shapes["fav_1h_tt_under+dog_1h_tt_under"] = (("e1f", -1), ("e1u", -1))
    # The Novig CBB board's three-leg slips (scan.CBB_TRIPLES), each as its three pairs' shapes (legs a, b, c: ab, ac,
    # bc): the board prices one at those three r's in a Gaussian copula, times the triple's "fix" here.
    TRIPLES = {
        "1h_over+over+fav_tt_over": ("1h_over+over", "1h_over+fav_tt_over", "fav_tt_over+over"),
        "1h_under+under+fav_tt_under": ("1h_under+under", "1h_under+fav_tt_under", "fav_tt_under+under"),
        "1h_over+over+dog_tt_over": ("1h_over+over", "1h_over+dog_tt_over", "dog_tt_over+over"),
        "1h_under+under+dog_tt_under": ("1h_under+under", "1h_under+dog_tt_under", "dog_tt_under+under"),
        "fav_1h_cover+fav_cover+fav_tt_over": ("fav_1h_cover+fav_cover", "fav_1h_cover+fav_tt_over", "fav_cover+fav_tt_over"),
        "dog_1h_cover+dog_cover+fav_tt_under": ("dog_1h_cover+dog_cover", "dog_1h_cover+fav_tt_under", "dog_cover+fav_tt_under"),
        "fav_1h_ml+fav_ml+fav_tt_over": ("fav_1h_ml+fav_ml", "fav_1h_ml+fav_tt_over", "fav_ml+fav_tt_over"),
        "dog_1h_ml+dog_ml+dog_tt_over": ("dog_1h_ml+dog_ml", "dog_1h_ml+dog_tt_over", "dog_ml+dog_tt_over"),
        "fav_1h_win+fav_ml+fav_tt_over": ("fav_1h_win+fav_ml", "fav_1h_win+fav_tt_over", "fav_ml+fav_tt_over"),
        "dog_1h_win+dog_ml+dog_tt_over": ("dog_1h_win+dog_ml", "dog_1h_win+dog_tt_over", "dog_ml+dog_tt_over"),
        # 12-14: a team to win, the game total and a team total, all full game. Over: the winner's own team total.
        # Under: the loser's (the winner scoring is what wins; the Under needs the other team held down).
        "fav_ml+over+fav_tt_over": ("fav_ml+over", "fav_ml+fav_tt_over", "fav_tt_over+over"),
        "dog_ml+over+dog_tt_over": ("dog_ml+over", "dog_ml+dog_tt_over", "dog_tt_over+over"),
        "fav_ml+under+dog_tt_under": ("fav_ml+under", "fav_ml+dog_tt_under", "dog_tt_under+under"),
        "dog_ml+under+fav_tt_under": ("dog_ml+under", "dog_ml+fav_tt_under", "fav_tt_under+under"),
        "fav_cover+over+fav_tt_over": ("fav_cover+over", "fav_cover+fav_tt_over", "fav_tt_over+over"),
        "dog_cover+over+dog_tt_over": ("dog_cover+over", "dog_cover+dog_tt_over", "dog_tt_over+over"),
        "fav_cover+under+dog_tt_under": ("fav_cover+under", "fav_cover+dog_tt_under", "dog_tt_under+under"),
        "dog_cover+under+fav_tt_under": ("dog_cover+under", "dog_cover+fav_tt_under", "fav_tt_under+under"),
    }
    WITHIN = {"fav_1h_ml+fav_ml", "dog_1h_ml+dog_ml", "fav_1h_win+fav_ml", "dog_1h_win+dog_ml"}
    # 12-29 (Max, "Make all four", after 20 reviews of the r's): the underdog to win with his team total Over, and its
    # mirror, the same way, over the bands under BAND_TO. Pooled it read 0.55; inside the bands it is 0.59, and the slip
    # hit 1.03 times its price.
    BANDED = {"dog_ml+dog_tt_over", "fav_ml+dog_tt_under"} if SPORT == "cbb" else set()
    # ... and the fix of the favourite's two winner + game total + team total triples: pooled it read 1.00, inside the
    # bands the three hit about 1.03 times what the copula says. Not the underdog's two: his win with the game total makes
    # his team total all but certain, and they are priced right.
    WITHIN3 = {"fav_ml+over+fav_tt_over", "fav_ml+under+dog_tt_under"} if SPORT == "cbb" else set()
    THREE_WAY = {"w1t"}   # a tie on the line loses the leg (counted), not a push (left out)
    # A team's total line is worked out, (total -/+ spread) / 2, a whole number in half the games; the books' end in .5 and
    # can't tie. The games that landed on it were left out as pushes, and those are the ones where the two legs split most
    # often, so every r with a team total read about 0.01 high (12-29). Such a tie is now half a hit: the line half a point
    # up and half a point down, averaged. CBB alone: football's was not measured.
    HALF_TIE = {"ef", "eu"} if SPORT == "cbb" else set()

    def legs_hit(vals, cuts, keys):
        """Each leg's hit (1, 0, or 0.5 on a tie of a HALF_TIE leg), or None where one is a push: the game is left out."""
        out = []
        for x, c, k in zip(vals, cuts, keys):
            if x == c and k in HALF_TIE:
                out.append(0.5)
            elif x == c and k not in THREE_WAY:
                return None
            else:
                out.append(1 if x > c else 0)
        return out

    for i, g in enumerate(G):
        g["b"] = i * 7919 % BLOCKS   # its jackknife block
    cells = [(ca, cb) for ca in CUTS for cb in CUTS]

    def tally(games, legs):
        """Per block and pair of lines: games, a hits, b hits, both (a push on either line left out)."""
        (ka, sa), (kb, sb) = legs
        t = [[[0, 0, 0, 0] for _ in cells] for _ in range(BLOCKS)]
        for g in games:
            if g.get(ka) is None or g.get(kb) is None:
                continue
            x, y = sa * g[ka], sb * g[kb]
            for c, cut in zip(t[g["b"]], cells):
                got = legs_hit((x, y), cut, (ka, kb))
                if got:
                    c[0] += 1
                    c[1] += got[0]
                    c[2] += got[1]
                    c[3] += got[0] * got[1]
        return t, [[sum(b[k][q] for b in t) for q in range(4)] for k in range(len(cells))]

    def avg(t, tot, less=None):
        """The copula r averaged over the 25 pairs of lines, with one block of games left out."""
        rs = []
        for k, c in enumerate(tot):
            n, a, b, j = (c[q] - (t[less][k][q] if less is not None else 0) for q in range(4))
            rs.append(copula_r(j / n, a / n, b / n))
        return sum(rs) / len(rs)

    def jse(full, jack):
        return math.sqrt((BLOCKS - 1) / BLOCKS * sum((x - sum(jack) / BLOCKS) ** 2 for x in jack))

    def measure(games, legs):
        """r: the copula r averaged over each leg's line moved 0, 2 and 4
        points either way (25 pairs of lines), which reads about twice as
        steadily as the line alone and is what a slip a line or two off the
        main one needs. Its two-sigma range is a jackknife over BLOCKS
        blocks of games. r_line, both, pa, pb: the line alone."""
        t, tot = tally(games, legs)
        n, a, b, j = tot[cells.index((0, 0))]
        if n < 150:
            return None
        r = avg(t, tot)
        se = jse(r, [avg(t, tot, i) for i in range(BLOCKS)])
        return {"n": n, "pa": round(a / n, 4), "pb": round(b / n, 4), "both": round(j / n, 4), "r_line": round(copula_r(j / n, a / n, b / n), 3),
                "r": round(r, 3), "se": round(se, 4), "r_lo": round(r - 2 * se, 3), "r_hi": round(r + 2 * se, 3)}

    def curve(legs):
        """r by size of spread: a quadratic through the r of each of FINE's
        bands (weighted by games), flat past the top band's average spread.
        More bands on their own predicted held-out seasons worse than one
        number; this predicted them better (11-17). Kept only where the
        curve's drop or rise from a 5-point to a 30-point spread is over
        CURVE_Z jackknife standard errors: otherwise the shape has one r."""
        bands = [[g for g in G if lo <= g["s"] < hi] for lo, hi in FINE]
        xs = [sum(g["s"] for g in b) / len(b) for b in bands]
        ts = [tally(b, legs) for b in bands]
        ws = [tot[cells.index((0, 0))][0] for _, tot in ts]

        def fit(less=None):
            ys = [avg(t, tot, less) for t, tot in ts]
            A = [[sum(w * x ** (i + k) for w, x in zip(ws, xs)) for k in range(3)] for i in range(3)]
            c = [sum(w * y * x ** i for w, x, y in zip(ws, xs, ys)) for i in range(3)]
            for i in range(3):   # Gauss-Jordan on the 3 x 3 normal equations
                piv = A[i][i]
                A[i], c[i] = [v / piv for v in A[i]], c[i] / piv
                for k in range(3):
                    if k != i:
                        f = A[k][i]
                        A[k], c[k] = [v - f * u for v, u in zip(A[k], A[i])], c[k] - f * c[i]
            return [c[0] + c[1] * z + c[2] * z * z for z in (min(sp, xs[-1]) for sp in CURVE_AT)]
        full, jack = fit(), [fit(i) for i in range(BLOCKS)]
        se = [jse(full[k], [jk[k] for jk in jack]) for k in range(len(CURVE_AT))]
        lo, hi = CURVE_AT.index(5), CURVE_AT.index(30)
        z = (full[hi] - full[lo]) / (jse(0, [jk[hi] - jk[lo] for jk in jack]) or 1e-9)
        return {"z": round(z, 2), "used": abs(z) >= CURVE_Z, "at": list(CURVE_AT), "r": [round(v, 3) for v in full], "se": [round(v, 4) for v in se]}
    cells3 = [(x, y, z) for x in CUTS3 for y in CUTS3 for z in CUTS3]

    def tally3(games, legs):
        """Per block and set of lines: games, a, b, c hits, a and b, a and c, b and c, all three."""
        keys = [k for k, _ in legs]
        t = [[[0] * 8 for _ in cells3] for _ in range(BLOCKS)]
        for g in games:
            if any(g.get(k) is None for k in keys):
                continue
            v = [s * g[k] for k, s in legs]
            for c, cut in zip(t[g["b"]], cells3):
                h = legs_hit(v, cut, keys)
                if not h:
                    continue
                x, y, z = h
                for q, got in enumerate((1, x, y, z, x * y, x * z, y * z, x * y * z)):
                    c[q] += got
        return t, [[sum(b[k][q] for b in t) for q in range(8)] for k in range(len(cells3))]

    def measure3(la, lb, lc, bands=None):
        """A three-leg slip against the copula on its three pair r's, over each leg's line and the lines 2 points
        either side of it (27 sets of lines, CUTS3; a copula joint takes a while, so not CUTS' 125): fix is how often all three hit over how often the copula
        at that set's own pair r's says they do, summed over the sets, with a jackknife range. Above 1, the three legs
        hit together more than their pairs say; the board multiplies the copula's joint by it. hit / copula: the line alone.
        bands: [(from, to)] of the spread: each band's own hit rates and pair r's, the hits and the copula summed over them
        (WITHIN3: a winner's chance moves with the spread, and over every game at once that hides the miss)."""
        ts = [tally3([g for g in G if lo <= g["s"] < hi], (la, lb, lc)) for lo, hi in bands or [(0, 999)]]

        def said(c):
            n, a, b, cc, ab, ac, bc, _ = c
            ps = [a / n, b / n, cc / n]
            return n * tri(ps, [copula_r(ab / n, ps[0], ps[1]), copula_r(ac / n, ps[0], ps[2]), copula_r(bc / n, ps[1], ps[2])])

        def fix(less=None):
            hit = cop = 0.0
            for t, tot in ts:
                for k, c in enumerate(tot):
                    c = [c[q] - (t[less][k][q] if less is not None else 0) for q in range(8)]
                    if c[0] < 150 or min(c[1:4]) == 0 or max(c[1:4]) == c[0]:
                        continue
                    hit += c[7]
                    cop += said(c)
            return hit / cop if cop else None
        full = fix()
        if full is None:
            return None
        se = jse(full, [fix(i) for i in range(BLOCKS)])
        at = [c for c in (tot[cells3.index((0, 0, 0))] for _, tot in ts) if c[0] >= 150]
        n = sum(c[0] for c in at)
        return {"n": n, "p": [round(sum(c[q] for c in at) / n, 4) for q in (1, 2, 3)], "hit": round(sum(c[7] for c in at) / n, 4),
                "copula": round(sum(map(said, at)) / n, 4), "fix": round(full, 3), "se": round(se, 4)}

    out = {"generated_at": time.strftime("%Y-%m-%d"), "games": len(G), "first_half_slope": round(slope, 3), "first_half_share": round(share, 3),
           "days": [rows[0][0], max(r[0] for r in rows)], "buckets": BUCKETS, "shapes": {}}
    if SPORT == "cbb":
        out["way"] = WAY
    for name, legs in shapes.items():
        out["shapes"][name] = {"all": measure(G, legs), "curve": curve(legs),
                               "by_spread": [measure([g for g in G if lo <= g["s"] < hi], legs) for lo, hi in BUCKETS]}
        if name in WITHIN or name in BANDED:
            # Two winners both lean on who is favoured: over every game at once, a big favourite winning both reads as
            # correlation (+0.71 against +0.66 inside each band, 12-9). The r is the games-weighted average of FINE's
            # bands' own, the r a slip priced off each leg's own fair value (which knows the spread) needs.
            bs = [m for m in (measure([g for g in G if lo <= g["s"] < hi], legs) for lo, hi in FINE if name in WITHIN or hi <= BAND_TO) if m]
            a = out["shapes"][name]["all"]
            a["r_pooled"] = a["r"]
            a["r"] = round(sum(m["r"] * m["n"] for m in bs) / sum(m["n"] for m in bs), 3)
    for name, (ab, ac, bc) in TRIPLES.items():
        # the three legs: ab's two, then the one ac and bc share that ab lacks
        la, lb = shapes[ab]
        lc = next(x for x in shapes[ac] + shapes[bc] if x not in (la, lb))
        out.setdefault("triples", {})[name] = {"pairs": [ab, ac, bc], **(measure3(la, lb, lc, [b for b in FINE if b[1] <= BAND_TO] if name in WITHIN3 else None) or {})}
    # A tied first half (12-15, Max: "Novig 1h is 2 way. Not sure what a tie does to the SGP"): how often, by size of
    # spread (a close game ties more), and what it does to the legs a first-half moneyline is put with: "rest" is how
    # often they hit in the tied games over how often in all games. A two-way leg voids on a tie and Novig pays the
    # slip at that leg's fair market value if the rest hit (scan.cfb_candidates' row).
    REST = {"fav_ml": (("w", 1),), "dog_ml": (("w", -1),),
            "fav_ml+fav_tt_over": (("w", 1), ("ef", 1)), "dog_ml+dog_tt_over": (("w", -1), ("eu", 1))}

    def ties(games):
        tied = [g for g in games if g["w1"] == 0]
        rest = {}
        for name, legs in REST.items():
            ok = lambda g: all(s * g[k] != 0 for k, s in legs)   # noqa: E731  a push on a full-game leg left out
            hit = lambda g: all(s * g[k] > 0 for k, s in legs)   # noqa: E731
            every, tie = [g for g in games if ok(g)], [g for g in tied if ok(g)]
            base = sum(map(hit, every)) / len(every) if every else 0
            rest[name] = round(sum(map(hit, tie)) / len(tie) / base, 3) if tie and base else None
        return {"n": len(games), "ties": len(tied), "p": round(len(tied) / len(games), 4) if games else None, "rest": rest}
    out["tie_1h"] = dict(ties(H), by_spread=[ties([g for g in H if lo <= g["s"] < hi]) for lo, hi in BUCKETS])
    # These r's price real slips, and this runs unattended every day: a build that does not look like
    # yesterday's with a day's games added is not written. A day adds about 0.5% of the games, which cannot
    # lose 2% of them, drop a shape, or move a shape's r by 0.03 (that last one not on the first build of a new WAY).
    if os.path.exists(OUT):
        try:
            was = json.load(open(OUT))
        except ValueError:
            was = None
        if was and was.get("shapes"):
            wrong = []
            if out["games"] < 0.98 * was.get("games", 0):
                wrong.append(f"{out['games']} games where there were {was['games']}")
            for name, v in was["shapes"].items():
                now_ = out["shapes"].get(name)
                if not now_:
                    wrong.append(f"{name} is gone")
                elif was.get("way") == out.get("way") and abs(now_["all"]["r"] - v["all"]["r"]) > 0.03:
                    wrong.append(f"{name} r {v['all']['r']:+.3f} -> {now_['all']['r']:+.3f}")
            if wrong:
                sys.exit(f"{os.path.basename(OUT)} left as it was, the new build does not look right: " + "; ".join(wrong[:6]))
    write_json(OUT, out, indent=1)
    for name, v in out.get("triples", {}).items():
        if v.get("fix"):
            print(f"{name:40s} n {v['n']:6d}  all three {v['hit']:.3f}, the copula {v['copula']:.3f}  fix {v['fix']:.3f} +/- {2 * v['se']:.3f}")
    t1 = out["tie_1h"]
    print(f"a tied first half: {t1['p']:.1%} of {t1['n']} games; by spread " + "  ".join(f"{b['p']:.1%} ({b['ties']})" for b in t1["by_spread"]))
    print(f"{len(G)} games with a closing spread and total, {len(H)} with a halftime score; 1H spread = {slope:.3f} x spread, 1H total = {share:.3f} x total")
    for name, v in out["shapes"].items():
        a = v["all"]
        print(f"{name:28s} n {a['n']:6d}  both {a['both']:.3f}  r {a['r']:+.3f} ({a['r_lo']:+.2f} to {a['r_hi']:+.2f}), on the line alone {a['r_line']:+.2f}  by spread: "
              + "  ".join("  -  " if b is None else f"{b['r']:+.2f}" for b in v["by_spread"]))
        c = v["curve"]
        print(" " * 28 + (f" curve (z {c['z']:+.1f}): " + "  ".join(f"{sp}: {r:+.2f}" for sp, r in zip(c["at"], c["r"]) if sp % 5 == 0) if c["used"]
                          else f" one r at every spread (curve z {c['z']:+.1f})"))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fetch", type=int, nargs="*", metavar="SEASON",
                    help="seasons to add, by the year they end (2027 = 2026-27); no year: the season being played")
    ap.add_argument("--sport", choices=sorted(SPORTS), default="cbb", help="cbb (the default) or cfb")
    a = ap.parse_args()
    use(a.sport)
    if a.fetch is not None:
        today = datetime.date.today()
        fetch(a.fetch or [today.year + (today.month >= SPORTS[a.sport]["start"][0] - 1)])
    build()
