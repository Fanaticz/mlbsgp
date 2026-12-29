#!/usr/bin/env python3
"""A golden-output check of the slip builders (scan_kalshi.candidates, nfl_candidates, nflline_candidates, ...), run
as each book runs them: Kalshi (scan_kalshi.main), Polymarket (scan_polymarket.main, which points the builders at its
own markets by setting scan_kalshi's globals) and ProphetX (scan_prophetx.main, which does the same in its own way).
And Novig's own (scan.py's candidates, nfl_candidates, nhl_candidates, cfb_candidates, soccer_candidates, ...), run as
scan.main runs them for each Novig board server.js starts (NOVIG below). Every sport each book has a board for:
NBA, NFL, NHL, college basketball and football, soccer, and Kalshi's and Polymarket's one-pass groups (nbaall, nflall).
It pins what the builders put out today, so a refactor of how a book plugs into them can be shown to change nothing.

  python3 scripts/builders_snapshot_check.py            # compare with the golden file; last line: ALL BUILDERS SNAPSHOT CHECKS PASS
  python3 scripts/builders_snapshot_check.py --update   # write the golden file again (only when the change is meant)
  python3 scripts/builders_snapshot_check.py --only kalshi:nba polymarket:nfl   # some of the runs

No network and no key. Each run is a child process of its own (as on the server, where each pass is one), started
with the time frozen at NOW, TZ=UTC and PYTHONHASHSEED=0. In the child:
- every book's market list is made here, from the made-up slate below: Kalshi's listing (scan_kalshi.call), Novig's
  catalog (novig.http_catalog), Polymarket's gateway (scan_polymarket.call), ProphetX's APIs (scan_prophetx._http);
- the data files are small frozen copies under scripts/fixtures/builders/ (public/data is rewritten every day);
- Pinnacle answers the CBB game's team totals and first-half spreads and the soccer match (pinnacle.lines, .board),
  Daily Faceoff tonight's NHL lines (nhl_tonight.fetch_html);
- the live feeds, the saved market lists, the sportsbooks' blend and Pinnacle's other lines are off (BOOK_LIVE=0, BOOK_LIST=0,
  NOVIG_LIVE=0) and any other connection is refused and listed in the output. The NBA game-line boards
  read every exchange's NBA lines off the slate (NBA_GAME_PM=1, game_lines.exchanges: Kalshi's, Polymarket's and
  ProphetX's stand-ins), so a game line priced by the one rule off two or three books is in the file (12-8; it was 0,
  and every NBA game line was Novig's book alone here).
The book's own main() is run with --dry; the slips are taken where main hands the build to scan_kalshi.shard_slate
(Kalshi, Polymarket) or as ProphetX's main gets them from its builders. Novig's scan.main has no --dry: its quote
(novig.parlay) is a stand-in that pays well over every fair value, so the pass asks every slip it builds, and each is
taken as its row goes out, less what the quote added. Every field of every slip is kept, floats
to 6 places. The order is kept: it is the order the builders put the slips in.
"""
import json
import math
import os
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
SKILL = os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv")
FIX = os.path.join(HERE, "fixtures", "builders")
GOLDEN = os.path.join(FIX, "golden.json")

NOW = 1796760000.0   # 2026-12-08 20:00 UTC: every game below is later that evening or that week
H = 3600 * 1000

# Every run: (book, board). A board is the --league its book's main is given; MORE, more of its options.
RUNS = [("kalshi", b) for b in ("nba", "nba3", "nbatri", "nbaline", "nbagame", "nbastk", "nfl", "nflline", "nfltri", "nflq1")] + \
       [("polymarket", b) for b in ("nba", "nba3", "nbatri", "nbaline", "nbagame", "nbastk", "nfl", "nflline", "nfltri", "nflq1")] + \
       [("prophetx", b) for b in ("nba", "nfl")] + \
       [("novig", b) for b in ("nba", "nbateam", "nbastk", "nfl", "nhl", "nhllines", "cbb", "cfb", "soccer")] + \
       [("kalshi", b) for b in ("nhl", "cbb", "cfb", "soccer", "nbaall", "nflall")] + \
       [("polymarket", b) for b in ("cbb", "cfb", "nbaall", "nflall")] + \
       [("prophetx", b) for b in ("nhl", "cfb", "cbb", "soccer")]
# The steals and blocks r's are 0.03 to 0.22: at the board's own --stock-r (0.15) the slate makes one or two slips.
MORE = {("kalshi", "nbastk"): ["--stock-r", "0.05"], ("polymarket", "nbastk"): ["--stock-r", "0.05"]}


# ---------------------------------------------------------------- the made-up slate

def ncdf(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def over(mu, sd, line):
    """The model's chance of more than `line` (a half line)."""
    return min(0.97, max(0.03, 1 - ncdf((line - mu) / sd)))


def wobble(*k):
    """A fixed small number from the key: which books are wide, which thin (no hash(): it changes with the seed)."""
    s = sum((i + 1) * ord(c) for i, c in enumerate("|".join(map(str, k))))
    return s % 7


NBA_START = int(NOW * 1000) + 4 * H        # 00:00 UTC on the 9th
NBA_GAME = "26DEC08BOSATL"                 # Kalshi's code for the game (its date is US Eastern)
NBA_TEAMS = {"ATL": "Atlanta Hawks", "BOS": "Boston Celtics"}
# name, team, {stat: (mean, sd)}, chance of a double-double
NBA = [("Jalen Johnson", "ATL", {"pts": (21.5, 6.5), "reb": (10.0, 3.2), "ast": (6.9, 2.6), "tpm": (1.4, 1.1)}, 0.46),
       ("CJ McCollum", "ATL", {"pts": (19.2, 6.5), "reb": (3.5, 1.8), "ast": (3.9, 2.0), "tpm": (2.6, 1.5)}, 0.03),
       ("Dyson Daniels", "ATL", {"pts": (12.5, 5.0), "reb": (6.6, 2.5), "ast": (5.2, 2.2), "tpm": (0.6, 0.7)}, 0.12),
       ("Jayson Tatum", "BOS", {"pts": (26.0, 7.0), "reb": (8.5, 3.0), "ast": (6.0, 2.5), "tpm": (3.2, 1.6)}, 0.33),
       ("Derrick White", "BOS", {"pts": (16.0, 5.5), "reb": (4.3, 2.0), "ast": (5.0, 2.2), "tpm": (3.0, 1.5)}, 0.05),
       ("Payton Pritchard", "BOS", {"pts": (15.4, 5.5), "reb": (3.8, 1.8), "ast": (4.3, 2.0), "tpm": (2.9, 1.5)}, 0.03),
       # A bench big tonight: 7+ points about 28%, 10+ about 5%. Under the points floor on every book (rules.py: 30% of
       # 10+ on Kalshi and Polymarket, of 7+ on Novig and ProphetX; Max, 12-8: "Novig and px, use 7"), so no slip of
       # his own, while his rebounds alone make legs. His steals and blocks slips are not held to it (as on Kalshi).
       ("Neemias Queta", "BOS", {"pts": (5.0, 2.6), "reb": (6.5, 2.6), "ast": (1.4, 1.1), "tpm": (0.3, 0.5)}, 0.04)]
# steals, blocks (and the two together): his mean and sd
STOCKS = {"Jalen Johnson": {"stl": (1.3, 1.0), "blk": (0.8, 0.8)}, "CJ McCollum": {"stl": (1.0, 0.9), "blk": (0.3, 0.5)},
          "Dyson Daniels": {"stl": (2.6, 1.4), "blk": (0.6, 0.7)}, "Jayson Tatum": {"stl": (1.1, 0.9), "blk": (0.6, 0.7)},
          "Derrick White": {"stl": (1.0, 0.9), "blk": (1.1, 0.9)}, "Payton Pritchard": {"stl": (0.9, 0.8), "blk": (0.1, 0.3)},
          "Neemias Queta": {"stl": (0.5, 0.6), "blk": (1.2, 1.0)}}
COMBOS = {"pra": ("pts", "reb", "ast"), "pr": ("pts", "reb"), "pa": ("pts", "ast"), "ra": ("reb", "ast")}
NBA_MILES = {"pts": (9.5, 14.5, 19.5, 24.5, 29.5, 34.5), "reb": (3.5, 5.5, 7.5, 9.5, 11.5, 13.5),
             "ast": (1.5, 3.5, 5.5, 7.5, 9.5), "tpm": (0.5, 1.5, 2.5, 3.5, 4.5)}


def nba_stats(stats):
    """His four stats and the combined ones (means add; sd's as if a little related)."""
    out = dict(stats)
    for k, parts in COMBOS.items():
        out[k] = (sum(stats[s][0] for s in parts), math.sqrt(sum(stats[s][1] ** 2 for s in parts)) * 1.15)
    return out


def grid(mu, step, n):
    """Half lines every `step` around the mean: "N+" milestones and Novig's Over / Under lines alike."""
    c = step * round(mu / step)
    return [c + k * step - 0.5 for k in range(-n, n + 1) if c + k * step - 0.5 > 0]


def miles(stat, mu):
    """Kalshi's and Polymarket's milestones: the NBA's fixed ones, else every 5 around the mean."""
    return NBA_MILES.get(stat) or tuple(grid(mu, 5, 2))


NFL_START = int(NOW * 1000) + (6 * 24 + 1) * H + H // 4 + H // 6   # 2026-12-14 21:25 UTC
NFL_GAME = "26DEC14DALSEA"
NFL_TEAMS = {"DAL": "Dallas Cowboys", "SEA": "Seattle Seahawks"}
# name, team, {stat: (mean, sd)}; "td" is the anytime touchdown's chance
NFL = [("Dak Prescott", "DAL", {"att": (36.0, 6.0), "cmp": (24.0, 4.5), "pyds": (262.0, 55.0), "ptd": (1.8, 1.0), "int": (0.7, 0.7),
                                "car": (3.0, 2.0), "ryds": (14.0, 10.0)}),
       ("CeeDee Lamb", "DAL", {"rec": (6.6, 2.3), "yds": (86.0, 32.0), "td": 0.44, "long": (27.0, 10.0)}),
       ("George Pickens", "DAL", {"rec": (5.0, 2.0), "yds": (68.0, 28.0), "td": 0.36}),
       ("Jake Ferguson", "DAL", {"rec": (4.2, 1.8), "yds": (40.0, 18.0), "td": 0.30}),
       ("Javonte Williams", "DAL", {"car": (13.5, 4.0), "ryds": (58.0, 24.0), "rry": (76.0, 28.0), "rec": (2.6, 1.4), "td": 0.38}),
       ("Sam Darnold", "SEA", {"att": (31.0, 5.5), "cmp": (21.0, 4.0), "pyds": (238.0, 52.0), "ptd": (1.6, 1.0), "int": (0.8, 0.7)}),
       ("Jaxon Smith-Njigba", "SEA", {"rec": (6.4, 2.3), "yds": (88.0, 33.0), "td": 0.42, "long": (28.0, 11.0)}),
       ("Cooper Kupp", "SEA", {"rec": (3.9, 1.8), "yds": (44.0, 20.0), "td": 0.25}),
       ("AJ Barner", "SEA", {"rec": (2.6, 1.4), "yds": (24.0, 13.0), "td": 0.22}),
       ("Zach Charbonnet", "SEA", {"car": (11.0, 3.8), "ryds": (46.0, 20.0), "rry": (58.0, 23.0), "rec": (2.0, 1.2), "td": 0.35})]
NFL_STEP = {"att": 1, "cmp": 1, "pyds": 10, "ptd": 1, "int": 1, "car": 1, "ryds": 5, "rry": 5, "rec": 1, "yds": 5, "long": 1}
# the game: DAL favoured by 3.5 at SEA; points DAL 24.5, SEA 21.5
NFL_LINES = {"total": 46.0, "home": "SEA", "away": "DAL", "fav": "DAL", "spread": 3.5, "tt": {"DAL": 24.5, "SEA": 21.5},
             "h1total": 23.0, "h1spread": 1.5}


def code(name):
    """'Jalen Johnson' -> 'JJOHNSON': the player's part of a made-up ticker."""
    w = name.replace("-", "").replace("'", "").split()
    return "".join(x[0] for x in w[:-1]).upper() + w[-1].upper()[:8]


def iso(ms):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ms / 1000))


# A Kalshi book five cents wide: inside Kalshi's limit (KALSHI["spread"], 0.05), wider than --max-spread (0.04), so a
# leg priced off it alone makes its slip rough (~). McCollum's 25+ PTS+REB, where Novig's book is too wide to price
# the line: ProphetX's rough flag is checked on it (its ProphetX lines are PX_LINES').
KAL_FIVE = {("KXNBAPR", "CJ McCollum", 24.5)}


def kal_market(series, game, team, who, line, p, word, starts):
    """One Kalshi listing row ("N+" on a player), two cents wide, deep or thin by the key; one in seven 8c wide (no
    book); KAL_FIVE's five."""
    w = wobble(series, who, line)
    half = 0.04 if w == 0 else 0.01
    bid, ask = max(0.01, round(p - half, 2)), min(0.99, round(p + half, 2))
    if (series, who, line) in KAL_FIVE:
        bid = round(p - 0.02, 2)
        ask = round(bid + 0.05, 2)
    size = 1500 if w % 2 else 120
    return {"ticker": f"{series}-{game}-{team}{code(who)}-{int(line + 0.5)}", "event_ticker": f"{series}-{game}",
            "occurrence_datetime": iso(starts + 3 * H), "floor_strike": line, "yes_sub_title": f"{who}: {word}",
            "yes_bid_dollars": f"{bid:.4f}", "yes_ask_dollars": f"{ask:.4f}", "yes_bid_size_fp": f"{size:.2f}", "yes_ask_size_fp": f"{size + 40:.2f}"}


def nv_item(ev, mtype, desc, mid, strike, names, p, starts, w, subject=None):
    """One Novig catalog item: two outcomes, each with its best bid. Two cents wide; one in seven 6c (too wide)."""
    s = 0.06 if w == 3 else 0.02
    bids = (max(0.01, round(p - s / 2, 3)), max(0.01, round(1 - p - s / 2, 3)))
    outs = []
    for i, (nm, b) in enumerate(zip(names, bids)):
        o = {"outcomeId": f"{mid}-{'ou'[i]}", "name": nm, "bid": {"price": f"{b:.3f}", "qty": f"{300 + 150 * w + 20 * i}"}}
        if subject:
            o["subjectId"] = subject[i] if isinstance(subject, tuple) else subject
        outs.append(o)
    return {"marketId": mid, "eventId": ev, "startsTs": starts, "marketType": mtype, "description": desc, "strike": strike,
            "volume": 1000 + 100 * w, "status": "OPEN", "outcomes": outs}


def nv_prop(ev, who, stat, line, p, starts):
    import novig
    t = novig.ALL_TYPES[stat]
    return nv_item(ev, t, f"{who} {line:g} {t}", f"nv-{code(who)}-{stat}-{line:g}", line, (f"Over {line:g}", f"Under {line:g}"),
                   p, starts, wobble("nv", who, stat, line), "s-" + code(who))


def nba_books():
    """The NBA game on Kalshi ({series: [market]}) and Novig ([catalog item])."""
    import scan_kalshi as K
    kal, nv = {}, []
    series_of = {v: k for k, v in dict(K.SERIES, **K.NEST_SERIES).items()}
    for who, team, base, dd in NBA:
        for stat, (mu, sd) in nba_stats(base).items():
            for line in grid(mu, 1, 4 if stat in ("pts", "pra", "pr", "pa") else 3):
                nv.append(nv_prop("nvg-bosatl", who, stat, line, over(mu, sd, line), NBA_START))
            for line in miles(stat, mu):
                kal.setdefault(series_of[stat], []).append(kal_market(series_of[stat], NBA_GAME, team, who, line, over(mu, sd, line),
                                                                      f"{int(line + 0.5)}+", NBA_START))
        kal.setdefault("KXNBA2D", []).append(kal_market("KXNBA2D", NBA_GAME, team, who, 0.5, dd, "Double Double", NBA_START))
        st = dict(STOCKS[who], stk=(sum(v[0] for v in STOCKS[who].values()), math.sqrt(sum(v[1] ** 2 for v in STOCKS[who].values()))))
        for stat, (mu, sd) in st.items():   # Novig's steals and blocks books are 20c wide (they price no leg); Kalshi's are tight
            s_ = {"stl": "KXNBASTL", "blk": "KXNBABLK", "stk": "KXNBASTOCK"}[stat]
            for line in (0.5, 1.5, 2.5, 3.5):
                nv.append(dict(nv_prop("nvg-bosatl", who, stat, line, over(mu, sd, line), NBA_START), outcomes=[
                    dict(o, bid=dict(o["bid"], price=f"{max(0.01, (over(mu, sd, line) if i == 0 else 1 - over(mu, sd, line)) - 0.1):.3f}"))
                    for i, o in enumerate(nv_prop("nvg-bosatl", who, stat, line, over(mu, sd, line), NBA_START)["outcomes"])]))
                kal.setdefault(s_, []).append(kal_market(s_, NBA_GAME, team, who, line, over(mu, sd, line), f"{int(line + 0.5)}+", NBA_START))
    return {"kalshi": kal, "novig": nv}


def nfl_books():
    """The NFL game's player props on Kalshi and Novig."""
    import scan_kalshi as K
    kal, nv = {}, []
    series_of = {v: k for k, v in K.NFL_SERIES.items()}
    for who, team, stats in NFL:
        for stat, m in stats.items():
            mu, sd = (None, None) if stat == "td" else m
            lines = [0.5] if stat == "td" else grid(mu, NFL_STEP[stat], 3)
            for line in lines:
                p = m if stat == "td" else over(mu, sd, line)
                nv.append(nv_prop("nvg-dalsea", who, stat, line, p, NFL_START))
                kal.setdefault(series_of[stat], []).append(kal_market(series_of[stat], NFL_GAME, team, who, line, p,
                                                                      f"{int(line + 0.5)}+", NFL_START))
    return {"kalshi": kal, "novig": nv}



# ---- each game's own lines. NFL: DAL by 3.5 at SEA, total 46. NBA: BOS by 4.5 at ATL, total 227.5. A first half
# about half of each. Every line is a half point (a whole number can push: the NBA game board skips those).
LINES = {"nfl": {"game": NFL_GAME, "start": NFL_START, "away": "DAL", "home": "SEA", "fav": "DAL", "ev": "nvg-dalsea",
                 "margin": (3.5, 13.5), "covers": ((1.5, 3.5, 6.5), (1.5, 3.5)), "h1margin": (1.5, 9.0), "h1covers": ((0.5, 1.5), (0.5,)),
                 "total": (46.0, 13.0), "totals": (-3.5, -0.5, 2.5), "h1total": (23.0, 9.0), "h1totals": (-1.5, 0.5),
                 "tt": {"DAL": (24.5, 9.0), "SEA": (21.5, 9.0)},
                 # Novig words an NFL team total "<full name> <line> TEAM_TOTAL", as its NBA and NHL ones below; scan.line_leg
                 # finds a player's by the data's team_name (it read none from "DAL team total": no Novig NFL team-total slip)
                 "names": {"DAL": "Dallas Cowboys", "SEA": "Seattle Seahawks"}},
         "nba": {"game": NBA_GAME, "start": NBA_START, "away": "BOS", "home": "ATL", "fav": "BOS", "ev": "nvg-bosatl",
                 "margin": (4.5, 12.0), "covers": ((2.5, 4.5, 7.5), (2.5,)), "h1margin": (2.5, 8.0), "h1covers": ((1.5, 3.5), (1.5,)),
                 "total": (228.0, 18.0), "totals": (-3.5, -0.5, 2.5), "h1total": (114.0, 11.0), "h1totals": (-1.5, 1.5),
                 "tt": {"BOS": (116.5, 11.0), "ATL": (111.5, 11.0)}}}


def line_book(lg):
    """[(kind, team or None, line, chance of the Yes)]: every line the books list on the game. A cover or a win is the
    team's ("DAL wins by over 3.5"), a total the Over, a team total that team's Over."""
    g, out = LINES[lg], []
    dog = g["home"] if g["fav"] == g["away"] else g["away"]
    for pre in ("", "h1"):
        mu, sd = g[pre + "margin"]
        for team, sign, lines in ((g["fav"], 1, g[pre + "covers"][0]), (dog, -1, g[pre + "covers"][1])):
            for ln in lines:
                out.append((pre + "cover", team, ln, over(sign * mu, sd, ln)))
            out.append((pre + "win", team, 0.0, over(sign * mu, sd, 0.0)))
        mu, sd = g[pre + "total"]
        for d in g[pre + "totals"]:
            out.append((pre + "over", None, math.floor(mu) + d, over(mu, sd, math.floor(mu) + d)))
    for team, (mu, sd) in g["tt"].items():
        for ln in (mu - 3.0, mu, mu + 3.0):
            out.append(("tt", team, ln, over(mu, sd, ln)))
    return out


# ---- the NFL game's quarters and halves (the nflq1 board): (kind, key, chance of the Yes). A three-way market's key is
# a team or TIE / NONE; a spread's or a team's points' (team, line); a total's its line. The game's winner (ml, read
# with these since 12-9) is the game lines' own market on each book (lines_books, pm_lines).
Q1 = [("q1win", "DAL", 0.40), ("q1win", "SEA", 0.33), ("q1win", "TIE", 0.27),
      ("h1win", "DAL", 0.52), ("h1win", "SEA", 0.42), ("h1win", "TIE", 0.06),
      ("ftd", "DAL", 0.53), ("ftd", "SEA", 0.45), ("ftd", "NONE", 0.02),
      ("q1cov", ("DAL", 0.5), 0.40), ("q1cov", ("DAL", 3.5), 0.24), ("q1cov", ("SEA", 0.5), 0.33),
      ("h1cov", ("DAL", 1.5), 0.47), ("h1cov", ("DAL", 3.5), 0.38), ("h1cov", ("SEA", 1.5), 0.36),
      ("q1tot", 8.5, 0.58), ("q1tot", 10.5, 0.45), ("h1tot", 21.5, 0.56), ("h1tot", 23.5, 0.47),
      ("h1tt", ("DAL", 10.5), 0.58), ("h1tt", ("DAL", 12.5), 0.47), ("h1tt", ("SEA", 9.5), 0.55), ("h1tt", ("SEA", 11.5), 0.44)]


def q1_books():
    """The quarters and halves on Kalshi ({series: [market]}). Polymarket's are in pm_books."""
    import scan_kalshi as K
    series_of = {v: k for k, v in K.NFL_Q1_SERIES.items()}
    kal = {}
    for kind, key, p in Q1:
        s_ = series_of[kind]
        team, ln = key if isinstance(key, tuple) else (key, None) if isinstance(key, str) else (None, key)
        tail = (team or "") + (f"{int(ln)}" if ln is not None else "")
        w = wobble(s_, key)
        half = 0.04 if w == 0 else 0.01
        kal.setdefault(s_, []).append({"ticker": f"{s_}-{NFL_GAME}-{tail}", "event_ticker": f"{s_}-{NFL_GAME}", "occurrence_datetime": iso(NFL_START + 3 * H),
                                       "floor_strike": ln, "yes_bid_dollars": f"{max(0.01, round(p - half, 2)):.4f}",
                                       "yes_ask_dollars": f"{min(0.99, round(p + half, 2)):.4f}", "yes_bid_size_fp": "800.00", "yes_ask_size_fp": "800.00"})
    return {"kalshi": kal, "novig": []}


def lines_books(lg):
    """The game's lines on Kalshi ({series: [market]}) and Novig ([catalog item])."""
    import scan_kalshi as K
    g = LINES[lg]
    series_of = {v: k for k, v in (K.NFL_LINE_SERIES if lg == "nfl" else K.NBA_GAME_SERIES).items()}
    kal, nv = {}, []
    other = {g["away"]: g["home"], g["home"]: g["away"]}
    nvk = {"cover": "SPREAD", "over": "TOTAL", "tt": "TEAM_TOTAL", "win": "MONEY", "h1cover": "SPREAD_1H", "h1over": "TOTAL_1H"}
    subj = {t: "t-" + t for t in other}
    for kind, team, ln, p in line_book(lg):
        s = series_of.get(kind)
        if s:   # (Kalshi's NBA first-half winner has a tie: not read)
            tail = (team or "") + (f"{int(ln)}" if not kind.endswith("win") else "")
            w = wobble(s, team, ln)
            half = 0.04 if w == 0 else 0.01
            size = 1500 if w % 2 else 120
            kal.setdefault(s, []).append({"ticker": f"{s}-{g['game']}-{tail}", "event_ticker": f"{s}-{g['game']}",
                                          "occurrence_datetime": iso(g["start"] + 3 * H), "floor_strike": None if kind.endswith("win") else ln,
                                          "yes_bid_dollars": f"{max(0.01, round(p - half, 2)):.4f}", "yes_ask_dollars": f"{min(0.99, round(p + half, 2)):.4f}",
                                          "yes_bid_size_fp": f"{size:.2f}", "yes_ask_size_fp": f"{size:.2f}"})
        if kind == "h1win" or (kind.endswith(("cover", "win")) and team != g["fav"]):
            continue   # Novig's market holds both sides: one item a line (and no first-half moneyline)
        mid = f"nv-g-{lg}-{kind}-{team or 'game'}-{ln:g}"
        if kind.endswith("cover"):
            names, strike, sub = (f"{team} -{ln:g}", f"{other[team]} +{ln:g}"), ln, (subj[team], subj[other[team]])
        elif kind == "win":
            names, strike, sub = (g["away"], g["home"]), 0.0, (subj[g["away"]], subj[g["home"]])
            if team != g["away"]:
                p = 1 - p
        else:
            names, strike, sub = (f"Over {ln:g}", f"Under {ln:g}"), ln, (subj[team],) * 2 if team else None
        desc = (f"{g['away']} @ {g['home']} total" if kind != "tt" else f"{g['names'][team]} {ln:g} TEAM_TOTAL" if "names" in g
                else f"{team} team total")
        nv.append(nv_item(g["ev"], nvk[kind], desc, mid, strike, names, p,
                          g["start"], wobble("nvg", kind, team, ln) if kind == "tt" else 1, sub))   # (only team totals ever too wide)
    return {"kalshi": kal, "novig": nv}


# ---- Polymarket: the same games on its gateway (events, each market's listing and order book)

def pm_quote(slug, p):
    """A market's listing (best bid and ask, 3c wide; one in seven 10c) and its book (the listing's orders and a
    few shares of dust inside them, which poly_props leaves out)."""
    w = wobble("pm", slug)
    half = 0.05 if w == 0 else 0.015
    bid, ask = max(0.01, round(p - half, 3)), min(0.99, round(p + half, 3))
    book = {"bids": [{"px": {"value": f"{bid:.3f}"}, "qty": f"{200 + 50 * w}"}, {"px": {"value": f"{bid - 0.01:.3f}"}, "qty": "900"}],
            "offers": [{"px": {"value": f"{ask:.3f}"}, "qty": f"{180 + 40 * w}"}]}
    if w == 2 and ask - bid > 0.02:   # dust a cent inside the bid
        book["bids"].insert(0, {"px": {"value": f"{bid + 0.01:.3f}"}, "qty": "2"})
    return {"bestBidQuote": {"value": f"{bid:.3f}"}, "bestAskQuote": {"value": f"{ask:.3f}"}}, book


def pm_market(slug, mtype, line, p, books, **more):
    q, b = pm_quote(slug, p)
    books[slug] = b
    return dict({"slug": slug, "sportsMarketType": mtype, "line": line, "closed": False, "active": True,
                 "status": "MARKET_STATUS_OPEN", "comboEnabled": True}, **q, **more)


def pm_lines(lg, ev, ids, books):
    """The game's lines on Polymarket: a spread is one market a line ("DAL -3.5", its long side DAL), whose short side
    is the other team's "+3.5"; the winner one market, long the favourite; a team's total its own market."""
    import scan_polymarket as PM
    g = LINES[lg]
    lt = {v: k for k, v in (PM.NFL_LINES if lg == "nfl" else PM.NBA_LINES).items()}
    for kind, team, ln, p in line_book(lg):
        slug = f"pm-g-{lg}-{kind}-{team or 'game'}-{ln:g}".lower()
        if kind not in lt or (kind.endswith("win") and kind != "h1win" and team != g["fav"]):
            continue
        if kind.endswith("cover"):
            dog = g["home"] if team == g["away"] else g["away"]
            if team == g["fav"] and ln == g[kind[:-5] + "covers"][0][-1]:   # listed the other way round: "SEA +6.5", long SEA
                ev["markets"].append(pm_market(slug, lt[kind], ln, 1 - p, books, marketSides=[{"long": True, "team": {"id": ids[dog]}}]))
            else:
                ev["markets"].append(pm_market(slug, lt[kind], -ln, p, books, marketSides=[{"long": True, "team": {"id": ids[team]}}]))
        elif kind == "win":
            ev["markets"].append(pm_market(slug, lt[kind], None, p, books, marketSides=[{"long": True, "team": {"id": ids[team]}}]))
        elif kind in ("tt", "h1win"):
            ev["markets"].append(pm_market(slug, lt[kind], ln if kind == "tt" else None, p, books, metadata={"teamId": ids[team]}))
        else:
            ev["markets"].append(pm_market(slug, lt[kind], ln, p, books))


def pm_books():
    """{"events": {league: [event]}, "books": {slug: book}}."""
    import scan_polymarket as PM
    books = {}
    nba_t = {"ATL": 101, "BOS": 102}
    ev = {"slug": "nba-bos-atl-2026-12-08", "startTime": iso(NBA_START), "teams": [{"id": i, "abbreviation": t, "name": NBA_TEAMS[t]} for t, i in nba_t.items()],
          "markets": []}
    tp = {v: k for k, v in PM.TYPES.items()}
    for who, team, base, _ in NBA:
        for stat, (mu, sd) in nba_stats(base).items():
            if stat not in tp or (who == "CJ McCollum" and stat == "tpm"):   # (his threes not listed here)
                continue
            for line in miles(stat, mu):
                ev["markets"].append(pm_market(f"pm-{code(who)}-{stat}-{int(line + 0.5)}".lower(), tp[stat], line + 0.5, over(mu, sd, line), books,
                                               metadata={"playerName": who, "teamId": nba_t[team]}))
    for who, team, _, _ in NBA:
        for stat, (mu, sd) in STOCKS[who].items():
            for line in (0.5, 1.5, 2.5):
                slug = f"pm-{code(who)}-{stat}-{int(line + 0.5)}".lower()
                m = pm_market(slug, {"stl": "basketball_player_steals", "blk": "basketball_player_blocks"}[stat], line + 0.5, over(mu, sd, line), books,
                              metadata={"playerName": who, "teamId": nba_t[team]})
                if wobble("pmstk", slug) % 2:   # a wide book: Kalshi's on the same line prices it (STOCK_OTHER)
                    p_ = over(mu, sd, line)
                    m.update(bestBidQuote={"value": f"{max(0.01, p_ - 0.05):.3f}"}, bestAskQuote={"value": f"{min(0.99, p_ + 0.05):.3f}"})
                ev["markets"].append(m)
    nfl_t = {"DAL": 201, "SEA": 202}
    ef = {"slug": "nfl-dal-sea-2026-12-14", "startTime": iso(NFL_START), "teams": [{"id": i, "abbreviation": t, "name": NFL_TEAMS[t]} for t, i in nfl_t.items()],
          "markets": []}
    tp = {v: k for k, v in PM.NFL_TYPES.items()}
    for who, team, stats in NFL:
        for stat, m in stats.items():
            lines = [0.5] if stat == "td" else grid(m[0], NFL_STEP[stat], 2)
            for line in lines:
                ef["markets"].append(pm_market(f"pm-{code(who)}-{stat}-{int(line + 0.5)}".lower(), tp[stat], line + 0.5,
                                               m if stat == "td" else over(m[0], m[1], line), books, metadata={"playerName": who, "teamId": nfl_t[team]}))
    pm_lines("nfl", ef, nfl_t, books)
    qt = {v: k for k, v in PM.Q1_TYPES.items()}
    for kind, key, p in Q1:   # Polymarket's quarters and halves: a three-way market a side; a spread long the team laying points
        slug = f"pm-q-{kind}-{key if not isinstance(key, tuple) else '-'.join(map(str, key))}".lower().replace(".", "p")
        if kind in ("q1win", "h1win", "ftd"):
            more = {"metadata": {"teamId": nfl_t[key]}} if key in nfl_t else {}
            ef["markets"].append(pm_market(slug, qt[kind], None, p + 0.01, books, **more))
        elif kind.endswith("cov"):
            ef["markets"].append(pm_market(slug, qt[kind], -key[1], p + 0.01, books, marketSides=[{"long": True, "team": {"id": nfl_t[key[0]]}}]))
        elif kind == "h1tt":
            ef["markets"].append(pm_market(slug, qt[kind], key[1], p + 0.01, books, metadata={"teamId": nfl_t[key[0]]}))
        else:
            ef["markets"].append(pm_market(slug, qt[kind], key, p + 0.01, books))
    pm_lines("nba", ev, nba_t, books)
    out = {"nba": [ev], "nfl": [ef]}
    # the college games: a spread is one market a line, long the favourite ("Duke -4.5"); a total; the winner (long
    # the favourite), team totals and first half too (scan_polymarket.CBB_LINES, CFB_LINES). CBB's winner, team totals
    # and first-half spreads are on the slate since 12-8 (the CBB board on Polymarket is the Novig CBB board's slips,
    # which take them); that Polymarket lists them on college games is not seen, only on its NBA games.
    for sport, base in (("cbb", 301), ("cfb", 401)):
        g = COLLEGE[sport]
        ids = {t: base + i for i, t in enumerate((g["away"], g["home"]))}
        e = {"slug": f"{sport}-{g['away']}-{g['home']}-{iso(g['start'])[:10]}".lower(), "startTime": iso(g["start"]),
             "teams": [dict({"id": ids[t], "abbreviation": g["kal"][t], "name": g["kal_name"][t]},
                            **({"conference": "Atlantic Coast"} if sport == "cbb" else {})) for t in ids], "markets": []}   # both ACC: the races are asked (builds.RACE_CONFERENCES)
        typ = {v: k for k, v in (PM.CBB_LINES if sport == "cbb" else PM.CFB_LINES).items()}
        typ.setdefault("win", typ.get("ml"))
        typ.setdefault("h1ml", typ.get("h1win"))
        for kind, team, ln, p in college_lines(sport):
            if kind not in typ or not typ[kind]:
                continue
            slug = f"pm-{sport}-{kind}-{team or 'game'}-{ln:g}".lower().replace(".", "p")
            if kind == "win":
                e["markets"].append(pm_market(slug, typ[kind], None, p, books, marketSides=[{"long": True, "team": {"id": ids[team]}}]))
            elif kind == "h1ml":   # Polymarket's first-half winner: a market a team, three-way (a draw loses it)
                dog_ = g["home"] if g["fav"] == g["away"] else g["away"]
                for t, q in ((team, p), (dog_, 1 - p)):
                    e["markets"].append(pm_market(f"{slug}-{t.lower()}", typ[kind], None, q * (1 - COLLEGE_TIE[sport]), books, metadata={"teamId": ids[t]}))
            elif kind.endswith("cover"):
                e["markets"].append(pm_market(slug, typ[kind], -ln, p, books, marketSides=[{"long": True, "team": {"id": ids[team]}}]))
            elif kind == "tt":
                e["markets"].append(pm_market(slug, typ[kind], ln, p, books, metadata={"teamId": ids[team]}))
            else:
                e["markets"].append(pm_market(slug, typ[kind], ln, p, books))
        if sport == "cbb":
            # the race to 10, 20, ... 50 points (12-9; Max: "lets model this on Poly."), one market a team, as Polymarket
            # lists them ("Will Duke reach 10 points before UNC?", metadata.teamId); priced by the race model
            # (scan.race_legs, race.py) whatever its book (12-9: "I don't care if that spread is tight"); the book, the
            # team's own market and the other team's turned round (builds.cfb_candidates' race_book), is shown
            for x in (10, 20, 30, 40, 50):
                for t, p in ((g["fav"], 0.56), (g["away"] if g["fav"] == g["home"] else g["home"], 0.45)):
                    slug = f"pm-cbb-race-{x}-{t}".lower()
                    e["markets"].append(pm_market(slug, "basketball_game_race_to_points", x, p, books, metadata={"teamId": ids[t]},
                                                  question=f"Will {t} reach {x} points before the other team?"))
        out[sport] = [e]
    return {"events": out, "books": books}



# ---- ProphetX: the NBA props on its Trading API, the NFL game on its public market data

def am(p):
    """American odds for a chance."""
    return -round(100 * p / (1 - p)) if p >= 0.5 else round(100 * (1 - p) / p)


# ProphetX's own NBA lines where they are not the five around his mean (12-8, the ProphetX fixes; Max: "fix", "Yes"):
#   White's points only where no book prices them (Novig's 16.5 too wide, no Kalshi milestone; 20.5 and 21.5 past
#   every book): Boston's second scorer has no priced points leg. Ranked by priced legs, Tatum was paired with
#   Pritchard, the third, at NBA_MATE_R; ranked by main lines as on Kalshi, there is no Boston teammates slip.
#   McCollum's PTS+REB only above his main line (22.5): the leg is 25+, off Kalshi's book alone (KAL_FIVE, 5c), rough.
#   Pritchard's assists only at 3.5 and 4.5, his main line (Max, 12-8, the real case: "let ProphetX step to the next
#   line down, as Kalshi does"). Novig's 4.5 is too wide and Kalshi has no 5+ milestone, so 4.5 is unpriced: the leg
#   steps down to 3.5 (4+ AST), priced off its own books. It was no assists leg at all.
PX_LINES = {("Derrick White", "pts"): (16.5, 20.5, 21.5), ("CJ McCollum", "pr"): (24.5, 25.5), ("Payton Pritchard", "ast"): (3.5, 4.5)}


def px_books():
    """{"nba_events", "nba_markets", "nfl_events", "nfl_markets"}: what ProphetX's APIs answer."""
    import scan_prophetx as X
    sub = {v: k for k, v in X.SUB.items()}
    end = {"pts": " Total Points", "reb": " Total Rebounds", "ast": " Total Assists", "tpm": " Total Three Pointers Made",
           "pra": " Total Points, Rebounds & Assists", "pr": " Total Points & Rebounds", "pa": " Total Points & Assists", "ra": " Total Rebounds & Assists"}
    nba = []
    for i, (who, team, base, _) in enumerate(NBA):
        for j, (stat, (mu, sd)) in enumerate(nba_stats(base).items()):
            mid = 5000 + 20 * i + j
            strikes = []
            for line in PX_LINES.get((who, stat)) or grid(mu, 1, 2):
                p = over(mu, sd, line)
                strikes.append({"strike": line, "status": "active", "selections": [
                    [{"outcome_id": X.OVER, "strike_id": f"px{mid}-{line:g}-o", "price": am(min(0.95, p + 0.03)) * (1 if p < 0.47 else 1), "quantity": 50}],
                    [{"outcome_id": X.UNDER, "strike_id": f"px{mid}-{line:g}-u", "price": am(min(0.95, 1 - p + 0.03)), "quantity": 50}]]})
            nba.append({"id": mid, "sub_type": sub[stat], "name": who + end[stat], "status": "active", "market_strikes": strikes})
    nfl_teams = {"DAL": 11, "SEA": 12}
    comp = [{"id": i, "abbreviation": t, "name": NFL_TEAMS[t]} for t, i in nfl_teams.items()]
    ms, n = [], [0]

    def line_of(oid, ln, **more):
        n[0] += 1
        return dict({"id": oid, "lineID": f"pxl{n[0]}", "line": ln}, **more)

    def sel(*pairs, vig=0.03):
        return [[{"id": oid, "odds": am(min(0.95, p + vig)), "stake": 80}] for oid, p in pairs]
    psub = {v[0]: (k, v[1]) for k, v in X.NFL_SUB.items()}
    for i, (who, team, stats) in enumerate(NFL):
        for stat, m in stats.items():
            if stat not in psub:   # ProphetX's longest reception isn't known to be listed (12-29)
                continue
            mid = 8000 + 20 * i + len(ms) % 20
            st, end_ = psub[stat]
            if stat == "td":
                ms.append({"id": mid, "subType": st, "name": who + end_, "status": "active",
                           "outcomes": [line_of(X.YES, 0.0), line_of(X.NO, 0.0)], "selections": sel((X.YES, m), (X.NO, 1 - m))})
                continue
            mls = []
            for line in grid(m[0], NFL_STEP[stat], 2):
                p = over(m[0], m[1], line)
                mls.append({"outcomes": [line_of(X.OVER, line), line_of(X.UNDER, line)], "selections": sel((X.OVER, p), (X.UNDER, 1 - p))})
            ms.append({"id": mid, "subType": st, "name": who + end_, "status": "active", "marketLines": mls})
    def lines(lg, ids, names, base):
        """The game's lines on ProphetX's public data: a moneyline, a spread market (each line "FAV -x" / "DOG +x"),
        the totals, each team's total under "<its name>: Total Points"."""
        g = LINES[lg]
        gsub = {v: k for k, v in (X.NFL_GAME_SUB if lg == "nfl" else X.NBA_GAME_SUB).items()}
        dog = g["home"] if g["fav"] == g["away"] else g["away"]
        by, out = {}, []
        for kind, team, ln, p in line_book(lg):
            by.setdefault(kind, []).append((team, ln, p))
        for kind, rows in by.items():
            if kind not in gsub:
                continue
            mid = base + len(out)
            if kind == "win":
                p1 = next(p for t, _, p in rows if t == g["fav"])
                out.append({"id": mid, "subType": gsub[kind], "name": "Moneyline", "status": "active",
                            "outcomes": [line_of(31, 0.0, competitorId=ids[g["fav"]]), line_of(32, 0.0, competitorId=ids[dog])],
                            "selections": sel((31, p1), (32, 1 - p1), vig=0.02)})
            elif kind.endswith("cover"):
                mls = [{"outcomes": [line_of(41, -ln, competitorId=ids[t]), line_of(42, ln, competitorId=ids[g["home"] if t == g["away"] else g["away"]])],
                        "selections": sel((41, p), (42, 1 - p), vig=0.02)} for t, ln, p in rows]
                out.append({"id": mid, "subType": gsub[kind], "name": "Spread", "status": "active", "marketLines": mls})
            elif kind == "tt":
                for t in (g["away"], g["home"]):
                    mls = [{"outcomes": [line_of(X.OVER, ln), line_of(X.UNDER, ln)], "selections": sel((X.OVER, p), (X.UNDER, 1 - p))}
                           for team, ln, p in rows if team == t]
                    out.append({"id": mid + (t == g["home"]), "subType": gsub[kind], "name": f"{names[t]}: Total Points", "status": "active", "marketLines": mls})
            else:
                out.append({"id": mid, "subType": gsub[kind], "name": "Total", "status": "active", "marketLines": [
                    {"outcomes": [line_of(X.OVER, ln), line_of(X.UNDER, ln)], "selections": sel((X.OVER, p), (X.UNDER, 1 - p))} for _, ln, p in rows]})
        return out
    ms += lines("nfl", nfl_teams, NFL_TEAMS, 9100)
    nba_teams = {"BOS": 21, "ATL": 22}
    nba_pub = lines("nba", nba_teams, NBA_TEAMS, 9500)
    # (made after the NFL and NBA markets above, so their line ids are as they were before these were added)
    # The NHL game: each skater's goal (Yes / No), assists and points (Over / Under lines), and the game's lines: the
    # moneyline, the puck line, the totals, each team's total under "<its name>: Total Goals"
    nhl_ids = {"TB": 51, "EDM": 52}
    nhl = []
    for i, (who, team, means) in enumerate(NHL):
        for stat, sub_ in (("g", "player_to_score_a_goal"), ("ast", "player_total_assists"), ("pts", "player_total_points")):
            mid, mu = 6000 + 10 * i + len(nhl) % 10, means[stat]
            end_ = X.NHL_SUB[sub_][1]
            if stat == "g":
                nhl.append({"id": mid, "subType": sub_, "name": who + end_, "status": "active", "outcomes": [line_of(X.YES, 0.0), line_of(X.NO, 0.0)],
                            "selections": sel((X.YES, pois_over(mu, 0.5)), (X.NO, 1 - pois_over(mu, 0.5)))})
                continue
            nhl.append({"id": mid, "subType": sub_, "name": who + end_, "status": "active", "marketLines": [
                {"outcomes": [line_of(X.OVER, ln), line_of(X.UNDER, ln)], "selections": sel((X.OVER, pois_over(mu, ln)), (X.UNDER, 1 - pois_over(mu, ln)))}
                for ln in (0.5, 1.5)]})
    gl = {}
    for kind, team, ln, p in NHL_GAMELINES:
        gl.setdefault(kind, []).append((team, ln, p))
    other = {"TB": "EDM", "EDM": "TB"}
    p1 = next(p for _, _, p in gl["win"])
    nhl.append({"id": 6900, "subType": "moneyline", "name": "Moneyline", "status": "active",
                "outcomes": [line_of(31, 0.0, competitorId=nhl_ids["EDM"]), line_of(32, 0.0, competitorId=nhl_ids["TB"])],
                "selections": sel((31, p1), (32, 1 - p1), vig=0.02)})
    nhl.append({"id": 6901, "subType": "spread", "name": "Puck Line", "status": "active", "marketLines": [
        {"outcomes": [line_of(41, -ln, competitorId=nhl_ids[t]), line_of(42, ln, competitorId=nhl_ids[other[t]])], "selections": sel((41, p), (42, 1 - p), vig=0.02)}
        for t, ln, p in gl["cover"]]})
    nhl.append({"id": 6902, "subType": "total", "name": "Total", "status": "active", "marketLines": [
        {"outcomes": [line_of(X.OVER, ln), line_of(X.UNDER, ln)], "selections": sel((X.OVER, p), (X.UNDER, 1 - p))} for _, ln, p in gl["over"]]})
    for k, t in enumerate(("TB", "EDM")):
        nhl.append({"id": 6903 + k, "subType": "team_total_goals", "name": f"{NHL_TEAMS[t]}: Total Goals", "status": "active", "marketLines": [
            {"outcomes": [line_of(X.OVER, ln), line_of(X.UNDER, ln)], "selections": sel((X.OVER, p), (X.UNDER, 1 - p))} for tt, ln, p in gl["tt"] if tt == t]})
    # The college games (ProphetX lists no college basketball team totals): moneyline, spread ("FAV -x" / "DOG +x"),
    # total, team totals "<name>: Total Points", the first half's spread and total
    col_events, col_markets = {}, {}
    for sport, tid, eid, base in (("cbb", X.CBB, 9004, 61), ("cfb", X.CFB, 9005, 71)):
        g = COLLEGE[sport]
        ids = {t: base + i for i, t in enumerate((g["away"], g["home"]))}
        dog = g["home"] if g["fav"] == g["away"] else g["away"]
        col_events[tid] = [{"id": eid, "scheduled": iso(g["start"]), "status": "not_started",
                            "competitors": [{"id": ids[t], "abbreviation": g["kal"][t], "name": g["kal_name"][t]} for t in ids]}]
        by, mk = {}, []
        for kind, team, ln, p in college_lines(sport):
            by.setdefault(kind, []).append((team, ln, p))
        for kind, rows in by.items():
            mid = eid * 10 + len(mk)
            if kind == "win":
                p1 = rows[0][2]
                mk.append({"id": mid, "subType": "moneyline", "name": "Moneyline", "status": "active",
                           "outcomes": [line_of(31, 0.0, competitorId=ids[g["fav"]]), line_of(32, 0.0, competitorId=ids[dog])],
                           "selections": sel((31, p1), (32, 1 - p1), vig=0.02)})
            elif kind == "h1ml":   # two outcomes: a tied half no bet
                p1 = rows[0][2]
                mk.append({"id": mid, "subType": "first_half_moneyline", "name": "1st Half Moneyline", "status": "active",
                           "outcomes": [line_of(33, 0.0, competitorId=ids[g["fav"]]), line_of(34, 0.0, competitorId=ids[dog])],
                           "selections": sel((33, p1), (34, 1 - p1), vig=0.02)})
            elif kind.endswith("cover"):
                mk.append({"id": mid, "subType": "first_half_spread" if kind == "h1cover" else "spread", "name": "Spread", "status": "active", "marketLines": [
                    {"outcomes": [line_of(41, -ln, competitorId=ids[t]), line_of(42, ln, competitorId=ids[dog])], "selections": sel((41, p), (42, 1 - p), vig=0.02)}
                    for t, ln, p in rows]})
            elif kind == "tt":
                if sport == "cbb":
                    continue
                for t in (g["away"], g["home"]):
                    mk.append({"id": eid * 10 + len(mk), "subType": "team_total_points", "name": f"{g['kal_name'][t]}: Total Points", "status": "active",
                               "marketLines": [{"outcomes": [line_of(X.OVER, ln), line_of(X.UNDER, ln)], "selections": sel((X.OVER, p), (X.UNDER, 1 - p))}
                                               for tt, ln, p in rows if tt == t]})
            else:
                mk.append({"id": mid, "subType": "first_half_total" if kind == "h1tot" else "total", "name": "Total", "status": "active", "marketLines": [
                    {"outcomes": [line_of(X.OVER, ln), line_of(X.UNDER, ln)], "selections": sel((X.OVER, p), (X.UNDER, 1 - p))} for _, ln, p in rows]})
        col_markets[str(eid)] = mk
    # The NBA game's player markets on the public data (12-8: scan_prophetx.px_nba_props, the builds its own candidates
    # don't make): each player's Over / Under ladders, his double-double (Yes / No) and his steals, blocks and steals +
    # blocks. (Made last, so every line id above is as it was.)
    pub_sub = {v[0]: (k, v[1]) for k, v in X.NBA_PUB_SUB.items()}
    for i, (who, team, base, dd) in enumerate(NBA):
        st = dict(STOCKS[who], stk=(sum(v[0] for v in STOCKS[who].values()), math.sqrt(sum(v[1] ** 2 for v in STOCKS[who].values()))))
        for j, (stat, (mu, sd)) in enumerate(list(nba_stats(base).items()) + list(st.items())):
            sub_, end_ = pub_sub[stat]
            lines_ = (0.5, 1.5, 2.5, 3.5) if stat in st else grid(mu, 1, 3)
            nba_pub.append({"id": 9600 + 20 * i + j, "subType": sub_, "name": who + end_, "status": "active", "marketLines": [
                {"outcomes": [line_of(X.OVER, ln), line_of(X.UNDER, ln)], "selections": sel((X.OVER, over(mu, sd, ln)), (X.UNDER, 1 - over(mu, sd, ln)))}
                for ln in lines_]})
        sub_, end_ = pub_sub["dd"]
        nba_pub.append({"id": 9600 + 20 * i + 19, "subType": sub_, "name": who + end_, "status": "active",
                        "outcomes": [line_of(X.NO, 0.0), line_of(X.YES, 0.0)], "selections": sel((X.NO, 1 - dd), (X.YES, dd))})
    # The soccer match (12-8; made after every market above, so their line ids are as they were): Arsenal v Chelsea under
    # ProphetX's names, as its public data lists a match: each team "to Win (90 Min)" and the draw (Yes / No), "Total Goals
    # (Regular Time)" at 1.5, 2.5 and 3.5, "Both Teams To Score" (Yes / No), and two markets no slip may use: the
    # "Moneyline (2 Way)" (a draw voids it: priced here as draw-no-bet, Arsenal 64%) and the whole-goal "Spread (Regular
    # Time)" (home -1: the slips' spread is -1.5). A second match three days after it is past the 48 hours and is not read.
    soc_ids, soc_name = {"Arsenal": 81, "Chelsea": 82}, {"Arsenal": "Arsenal FC", "Chelsea": "Chelsea FC"}
    soc_events = [{"id": 9006, "scheduled": iso(SOC_START), "status": "not_started",
                   "competitors": [{"id": soc_ids[t], "abbreviation": SOC["kx"][t], "name": soc_name[t]} for t in (SOC["away"], SOC["home"])]},
                  {"id": 9007, "scheduled": iso(SOC_START + 72 * H), "status": "not_started",
                   "competitors": [{"id": 83, "abbreviation": "LIV", "name": "Liverpool FC"}, {"id": 84, "abbreviation": "POR", "name": "FC Porto"}]}]
    p_ml = {SOC["home"]: SOC["ml"]["home"], SOC["away"]: SOC["ml"]["away"]}
    yn = lambda mid, name, p, sub="moneyline_3_way": {"id": mid, "type": "moneyline", "subType": sub, "name": name, "status": "active",   # noqa: E731
                                                      "outcomes": [dict(line_of(X.NO, 0.0), name="NO"), dict(line_of(X.YES, 0.0), name="YES")],
                                                      "selections": sel((X.NO, 1 - p), (X.YES, p), vig=0.015)}
    soc_mk = [{"id": 11, "type": "moneyline", "subType": "moneyline", "name": "Moneyline (2 Way)", "status": "active",
               "outcomes": [line_of(4, 0.0, competitorId=soc_ids["Arsenal"]), line_of(5, 0.0, competitorId=soc_ids["Chelsea"])],
               "selections": sel((4, 0.64), (5, 0.36), vig=0.01)},
              {"id": 16, "type": "spread", "subType": "spread", "name": "Spread (Regular Time)", "status": "active", "marketLines": [
                  {"name": "Fixed home -1", "outcomes": [line_of(1714, -1.0, competitorId=soc_ids["Arsenal"]), line_of(1715, 1.0, competitorId=soc_ids["Chelsea"])],
                   "selections": sel((1714, 0.33), (1715, 0.67), vig=0.015)}]},
              {"id": 18, "type": "total", "subType": "total", "name": "Total Goals (Regular Time)", "status": "active", "marketLines": [
                  {"name": f"Fixed total {ln:g}", "outcomes": [dict(line_of(X.OVER, ln), name=f"over {ln:g}"), dict(line_of(X.UNDER, ln), name=f"under {ln:g}")],
                   "selections": sel((X.OVER, p), (X.UNDER, 1 - p), vig=0.015)} for ln, p in sorted({**SOC["goals"], 3.5: SOC["goals35"]}.items())]},
              yn(1318, "Both Teams To Score", SOC["btts"], "both_teams_to_score"),
              yn(1325, f"{soc_name['Arsenal']} to Win (90 Min)", p_ml["Arsenal"]),
              yn(1326, f"{soc_name['Chelsea']} to Win (90 Min)", p_ml["Chelsea"]),
              yn(1327, "Draw (90 Min)", 1 - sum(p_ml.values()))]
    col_events[X.PX_SOCCER["EPL"]] = soc_events
    col_markets["9006"] = soc_mk
    return {"nba_events": [{"event_id": 7001, "status": "not_started", "scheduled": iso(NBA_START), "name": "Boston Celtics at Atlanta Hawks"}],
            "nba_markets": {"7001": {"markets": nba}},
            "pub_events": {X.NFL: [{"id": 9001, "scheduled": iso(NFL_START), "status": "not_started", "competitors": comp}],
                                X.NBA: [{"id": 9002, "scheduled": iso(NBA_START), "status": "not_started",
                                         "competitors": [{"id": i, "abbreviation": t, "name": NBA_TEAMS[t]} for t, i in nba_teams.items()]}],
                                X.NHL: [{"id": 9003, "scheduled": iso(NHL_START), "status": "not_started",
                                         "competitors": [{"id": i, "abbreviation": t, "name": NHL_TEAMS[t]} for t, i in nhl_ids.items()]}], **col_events},
            "pub_markets": {"9001": ms, "9002": nba_pub, "9003": nhl, **col_markets}}


FEEDS = {("4701230", "2490149"): (0.08, 1.62), ("3078576", "4065648"): (0.12, 2.05)}   # passer -> scorer (nba_builds.feed_pairs)
# the big teammate pairs (nba_builds.split_big, Teammates split): rebounds and assists below 0 (opposite ways), threes
# above 0 (the same way), points below 0; frozen here, the real file is rewritten daily
SPLITS = [{"a": "4701230", "b": "4869342", "stat": "reb", "rs": -0.07, "r": -0.55, "n": 21},   # Johnson + Daniels
          {"a": "4065648", "b": "4066354", "stat": "ast", "rs": -0.089, "r": -0.31, "n": 22},  # Tatum + Pritchard
          {"a": "2490149", "b": "4701230", "stat": "tpm", "rs": 0.06, "r": 0.5, "n": 20},      # McCollum + Johnson
          {"a": "4065648", "b": "3917376", "stat": "pts", "rs": -0.08, "r": -0.4, "n": 20}]    # Tatum + Brown


# ---- the NHL game: TB at EDM tonight. Ten skaters of the frozen data (fixtures nhl_data / nhl_mates / nhl_lines, cut
# from public/data to these ten), each stat's chance a Poisson on his season mean. Daily Faceoff's lines are made up
# below (NHL_TONIGHT): Cirelli is off the power play and on another line from Kucherov, so that pair is dropped.

def pois_over(mu, line):
    """P(X > line) for a count with mean mu (a half line)."""
    k, term, cum = 0, math.exp(-mu), 0.0
    while k <= line:
        cum += term
        k += 1
        term *= mu / k
    return min(0.97, max(0.03, 1 - cum))


NHL_START = int(NOW * 1000) + 3 * H        # 23:00 UTC, 6 PM in New York
NHL_GAME = "26DEC08TBEDM"                  # Kalshi's code: the away team first
NHL_TEAMS = {"TB": "Tampa Bay Lightning", "EDM": "Edmonton Oilers"}
# name, team, {stat: season mean} (goals, assists, points, shots on goal, blocked shots)
NHL = [("Connor McDavid", "EDM", {"g": 0.58, "ast": 1.24, "pts": 1.82, "sog": 3.46, "blk": 0.43}),
       ("Leon Draisaitl", "EDM", {"g": 0.65, "ast": 0.94, "pts": 1.58, "sog": 3.14, "blk": 0.28}),
       ("Evan Bouchard", "EDM", {"g": 0.30, "ast": 0.97, "pts": 1.26, "sog": 2.62, "blk": 1.18}),
       ("Zach Hyman", "EDM", {"g": 0.50, "ast": 0.33, "pts": 0.83, "sog": 2.59, "blk": 0.27}),
       ("Ryan Nugent-Hopkins", "EDM", {"g": 0.27, "ast": 0.51, "pts": 0.78, "sog": 1.89, "blk": 0.47}),
       ("Nikita Kucherov", "TB", {"g": 0.53, "ast": 1.06, "pts": 1.58, "sog": 3.01, "blk": 0.30}),
       ("Jake Guentzel", "TB", {"g": 0.49, "ast": 0.62, "pts": 1.11, "sog": 2.69, "blk": 0.35}),
       ("Brandon Hagel", "TB", {"g": 0.53, "ast": 0.54, "pts": 1.08, "sog": 3.24, "blk": 0.55}),
       ("Brayden Point", "TB", {"g": 0.26, "ast": 0.55, "pts": 0.80, "sog": 2.02, "blk": 0.40}),
       ("Anthony Cirelli", "TB", {"g": 0.32, "ast": 0.41, "pts": 0.73, "sog": 1.70, "blk": 0.60})]
NHL_LINES_NV = {"g": (0.5, 1.5), "ast": (0.5, 1.5), "pts": (0.5, 1.5, 2.5), "sog": (1.5, 2.5, 3.5, 4.5), "blk": (0.5, 1.5)}
# the game: (kind, team or None, line, chance of the Yes). EDM wins 58%; -1.5 33% (TB -1.5 17%); totals; team totals.
NHL_GAMELINES = [("win", "EDM", 0.0, 0.58), ("cover", "EDM", 1.5, 0.33), ("cover", "TB", 1.5, 0.17),
                 ("over", None, 5.5, 0.62), ("over", None, 6.5, 0.45),
                 ("tt", "EDM", 2.5, 0.68), ("tt", "EDM", 3.5, 0.44), ("tt", "TB", 2.5, 0.55), ("tt", "TB", 3.5, 0.30)]
NHL_NV_CODE = {"TB": "TBL", "EDM": "EDM"}   # Novig's codes (scan.NHL_TEAM reads "TBL" as the data's "TB")
# Daily Faceoff tonight: {team: [(name, even-strength unit, power-play unit)]}
NHL_TONIGHT = {"EDM": [("Connor McDavid", "f1", "pp1"), ("Zach Hyman", "f1", "pp1"), ("Leon Draisaitl", "f2", "pp1"),
                       ("Ryan Nugent-Hopkins", "f2", "pp1"), ("Evan Bouchard", "d1", "pp1")],
               "TB": [("Nikita Kucherov", "f1", "pp1"), ("Brayden Point", "f1", "pp1"), ("Jake Guentzel", "f1", "pp1"),
                      ("Brandon Hagel", "f2", "pp1"), ("Anthony Cirelli", "f2", None)]}


def nhl_page(slug):
    """Daily Faceoff's line-combinations page for a team, as nhl_tonight.parse reads it (its __NEXT_DATA__)."""
    team = next((t for t, s in (("EDM", "edmonton-oilers"), ("TB", "tampa-bay-lightning")) if s == slug), None)
    if not team:
        raise OSError("builders_snapshot_check: no page")
    ps = []
    for nm, ev, pp in NHL_TONIGHT[team]:
        ps.append({"name": nm, "groupIdentifier": ev})
        if pp:
            ps.append({"name": nm, "groupIdentifier": pp})
    data = {"props": {"pageProps": {"combinations": {"updatedAt": iso(int(NOW * 1000) - 2 * H), "sourceName": "made up", "players": ps}}}}
    return f'<html><script id="__NEXT_DATA__" type="application/json">{json.dumps(data)}</script></html>'


def nhl_books():
    """The NHL game on Kalshi (skater props and the game's lines) and Novig (the same, and team totals)."""
    kal, nv = {}, []
    word = {"g": "goal", "ast": "assist", "pts": "point"}
    series_of = {"g": "KXNHLGOAL", "ast": "KXNHLAST", "pts": "KXNHLPTS"}
    for who, team, means in NHL:
        for stat, mu in means.items():
            for line in NHL_LINES_NV[stat]:
                nv.append(nv_prop("nvg-tbedm", who, stat, line, pois_over(mu, line), NHL_START))
            if stat in series_of:
                for line in (0.5, 1.5) + ((2.5,) if stat == "pts" else ()):
                    s = series_of[stat]
                    kal.setdefault(s, []).append(kal_market(s, NHL_GAME, team, who, line, pois_over(mu, line),
                                                            f"{int(line + 0.5)}+ {word[stat]}", NHL_START))
    other = {"TB": "EDM", "EDM": "TB"}
    subj = {t: "t-" + t for t in other}
    for kind, team, ln, p in NHL_GAMELINES:
        s = {"win": "KXNHLGAME", "cover": "KXNHLSPREAD", "over": "KXNHLTOTAL"}.get(kind)
        if s:
            tail = (team or "") + (f"{int(ln + 0.5)}" if kind != "win" else "")
            w = wobble(s, team, ln)
            half = 0.04 if w == 0 else 0.01
            rows = [(tail, p)] + ([(other[team], 1 - p)] if kind == "win" else [])
            for tl, pp in rows:
                kal.setdefault(s, []).append({"ticker": f"{s}-{NHL_GAME}-{tl}", "event_ticker": f"{s}-{NHL_GAME}",
                                              "occurrence_datetime": iso(NHL_START + 3 * H), "floor_strike": None if kind == "win" else ln,
                                              "yes_bid_dollars": f"{max(0.01, round(pp - half, 2)):.4f}", "yes_ask_dollars": f"{min(0.99, round(pp + half, 2)):.4f}",
                                              "yes_bid_size_fp": "900.00", "yes_ask_size_fp": "900.00"})
        mid = f"nv-g-nhl-{kind}-{team or 'game'}-{ln:g}"
        c = NHL_NV_CODE
        if kind == "win":
            nv.append(nv_item("nvg-tbedm", "MONEY", "TBL @ EDM moneyline", mid, 0.0, (c["TB"], c["EDM"]), 1 - p, NHL_START, 1, (subj["TB"], subj["EDM"])))
        elif kind == "cover":
            nv.append(nv_item("nvg-tbedm", "SPREAD", "TBL @ EDM puck line", mid, ln, (f"{c[team]} -{ln:g}", f"{c[other[team]]} +{ln:g}"), p, NHL_START, 1,
                              (subj[team], subj[other[team]])))
        elif kind == "over":
            nv.append(nv_item("nvg-tbedm", "TOTAL", "TBL @ EDM total", mid, ln, (f"Over {ln:g}", f"Under {ln:g}"), p, NHL_START, 1))
        else:
            nv.append(nv_item("nvg-tbedm", "TEAM_TOTAL", f"{NHL_TEAMS[team]} {ln:g} TEAM_TOTAL", mid, ln, (f"Over {ln:g}", f"Under {ln:g}"), p,
                              NHL_START, wobble("nvg", kind, team, ln), (subj[team],) * 2))
    return {"kalshi": kal, "novig": nv}


# ---- college games. CBB: Duke (by 4.5) at UNC tonight, total 152. CFB: Army at Navy (by 3.5) on the 12th, total 40.
# Every line's chance off a normal margin and total; the first half about half of each.
COLLEGE = {
    "cbb": {"lg": "NCAAB", "ev": "nvg-dukeunc", "start": int(NOW * 1000) + 2 * H, "away": "Duke", "home": "UNC", "fav": "Duke",
            "names": {"Duke": "Duke Blue Devils", "UNC": "North Carolina Tar Heels"}, "kal": {"Duke": "DUKE", "UNC": "UNC"},
            "kal_name": {"Duke": "Duke", "UNC": "North Carolina"}, "pin": {"Duke": "Duke", "UNC": "North Carolina"},
            "margin": (4.5, 12.0), "covers": (1.5, 3.5, 4.5, 6.5, 8.5), "kal_covers": (1.5, 4.5, 6.5),
            "total": (152.0, 16.5), "totals": (146.5, 149.5, 151.5, 152.5, 155.5, 158.5), "kal_totals": (149.5, 151.5, 155.5),
            "tt": {"Duke": (78.25, 10.0, (75.5, 78.5, 81.5)), "UNC": (73.75, 10.0, (70.5, 73.5, 76.5))},
            "h1margin": (2.5, 8.0), "h1covers": (1.5, 2.5), "h1total": (74.0, 10.0), "h1totals": (72.5, 74.5)},
    "cfb": {"lg": "NCAAF", "ev": "nvg-armynavy", "start": int(NOW * 1000) + 4 * 24 * H, "away": "Army", "home": "Navy", "fav": "Navy",
            "names": {"Army": "Army Black Knights", "Navy": "Navy Midshipmen"}, "kal": {"Army": "ARMY", "Navy": "NAVY"},
            "kal_name": {"Army": "Army", "Navy": "Navy"}, "pin": {},
            "margin": (3.5, 14.6), "covers": (1.5, 2.5, 3.5, 5.5, 7.5), "kal_covers": (2.5, 3.5, 7.5),
            "total": (40.0, 14.0), "totals": (35.5, 37.5, 39.5, 41.5, 44.5), "kal_totals": (37.5, 39.5, 41.5),
            "tt": {"Navy": (21.75, 8.0, (18.5, 21.5, 24.5)), "Army": (18.25, 8.0, (14.5, 17.5, 20.5))},
            "h1margin": (2.0, 9.0), "h1covers": (1.5, 2.5), "h1total": (19.5, 9.0), "h1totals": (18.5, 20.5)}}


def college_lines(sport):
    """[(kind, team or None, line, chance of the Yes)]: a cover is the favourite's ("Navy -3.5"), a total the Over,
    a team total that team's Over; h1cover, h1tot the first half's; win the favourite's moneyline."""
    g = COLLEGE[sport]
    out = [("win", g["fav"], 0.0, over(*g["margin"], 0.0))]
    out += [("cover", g["fav"], ln, over(*g["margin"], ln)) for ln in g["covers"]]
    out += [("tot", None, ln, over(*g["total"], ln)) for ln in g["totals"]]
    out += [("tt", t, ln, over(mu, sd, ln)) for t, (mu, sd, lns) in g["tt"].items() for ln in lns]
    out += [("h1cover", g["fav"], ln, over(*g["h1margin"], ln)) for ln in g["h1covers"]]
    out += [("h1tot", None, ln, over(*g["h1total"], ln)) for ln in g["h1totals"]]
    # the first half's moneyline (12-9): the favourite's chance given no tied half; COLLEGE_TIE of halves end tied
    out += [("h1ml", g["fav"], 0.0, over(*g["h1margin"], 0.0))]
    return out


COLLEGE_TIE = {"cbb": 0.034, "cfb": 0.074}   # a three-way book's team rows are the two-way chance times (1 - this)


def college_books(sport):
    """The college game on Novig (every line: spreads, totals, team totals and the first half's, for the fit to the
    game's ladders) and Kalshi (the lines its college boards read)."""
    g = COLLEGE[sport]
    dog = g["home"] if g["fav"] == g["away"] else g["away"]
    subj = {t: f"s-{sport}-{t.lower()}" for t in (g["away"], g["home"])}
    nv = []
    for kind, team, ln, p in college_lines(sport):
        mid = f"nv-{sport}-{kind}-{team or 'game'}-{ln:g}"
        w = wobble("nv", sport, kind, team, ln) if kind == "tt" else 1
        if kind in ("win", "h1ml"):
            pa = p if g["fav"] == g["away"] else 1 - p
            nv.append(nv_item(g["ev"], "MONEY_1H" if kind == "h1ml" else "MONEY", f"{g['away']} @ {g['home']} {'1H ' if kind == 'h1ml' else ''}moneyline",
                              mid, 0.0, (g["away"], g["home"]), pa, g["start"], 1, (subj[g["away"]], subj[g["home"]])))
        elif kind.endswith("cover"):
            nv.append(nv_item(g["ev"], "SPREAD_1H" if kind == "h1cover" else "SPREAD", f"{g['away']} @ {g['home']} spread", mid, ln,
                              (f"{team} -{ln:g}", f"{dog} +{ln:g}"), p, g["start"], w, (subj[team], subj[dog])))
        elif kind.endswith("tot"):
            nv.append(nv_item(g["ev"], "TOTAL_1H" if kind == "h1tot" else "TOTAL", f"{g['away']} @ {g['home']} total", mid, ln,
                              (f"Over {ln:g}", f"Under {ln:g}"), p, g["start"], w))
        else:
            nv.append(nv_item(g["ev"], "TEAM_TOTAL", f"{g['names'][team]} {ln:g} TEAM_TOTAL", mid, ln, (f"Over {ln:g}", f"Under {ln:g}"), p,
                              g["start"], w, (subj[team],) * 2))
    kal = {}
    k, day = g["kal"], time.strftime("%y%b%d", time.gmtime(g["start"] / 1000 - 5 * 3600)).upper()
    code = day + k[g["away"]] + k[g["home"]]

    def mk(s, tail, ln, p, **more):
        kal.setdefault(s, []).append(dict({"ticker": f"{s}-{code}-{tail}", "event_ticker": f"{s}-{code}", "occurrence_datetime": iso(g["start"] + 3 * H),
                                           "floor_strike": ln, "yes_bid_dollars": f"{max(0.01, round(p - 0.04, 2)):.4f}",
                                           "yes_ask_dollars": f"{min(0.99, round(p + 0.04, 2)):.4f}", "yes_bid_size_fp": "300.00",
                                           "yes_ask_size_fp": "300.00"}, **more))
    if sport == "cbb":   # Kalshi's college basketball lines (scan_kalshi.CBB_SERIES): the favourite's spreads ("X wins by over"), totals
        for ln in g["kal_covers"]:
            mk("KXNCAAMBSPREAD", f"{k[g['fav']]}{int(ln + 0.5)}", ln, over(*g["margin"], ln), title=f"{g['kal_name'][g['fav']]} wins by over {ln:g} Points?")
        for ln in g["kal_totals"]:
            mk("KXNCAAMBTOTAL", f"T{int(ln + 0.5)}", ln, over(*g["total"], ln))
        # and since 12-8 the winner, team totals and first half (scan_kalshi.CBB_SERIES) for the CBB tab's other slips
        pf = over(*g["margin"], 0.0)
        for t, p in ((g["fav"], pf), (dog, 1 - pf)):
            mk("KXNCAAMBGAME", k[t], None, p, yes_sub_title=g["kal_name"][t])
        for t, (mu, sd, lns) in g["tt"].items():
            for ln in lns[:2]:
                mk("KXNCAAMBTEAMTOTAL", f"{k[t]}{int(ln + 0.5)}", ln, over(mu, sd, ln))
        for ln in g["h1covers"]:
            mk("KXNCAAMB1HSPREAD", f"{k[g['fav']]}{int(ln + 0.5)}", ln, over(*g["h1margin"], ln))
        for ln in g["h1totals"]:
            mk("KXNCAAMB1HTOTAL", f"{int(ln + 0.5)}", ln, over(*g["h1total"], ln))
        p1 = over(*g["h1margin"], 0.0)   # the first half's winner, three-way (12-9): a team's row, and the tie's
        for t, q in ((g["fav"], p1 * (1 - COLLEGE_TIE[sport])), (dog, (1 - p1) * (1 - COLLEGE_TIE[sport])), ("TIE", COLLEGE_TIE[sport])):
            mk("KXNCAAMB1H", k.get(t, t), None, q)
    else:                # Kalshi's college football series (scan_kalshi.CFB_SERIES)
        pf = over(*g["margin"], 0.0)
        for t, p in ((g["fav"], pf), (dog, 1 - pf)):
            mk("KXNCAAFGAME", k[t], None, p, yes_sub_title=g["kal_name"][t])
        for ln in g["kal_covers"]:
            mk("KXNCAAFSPREAD", f"{k[g['fav']]}{int(ln + 0.5)}", ln, over(*g["margin"], ln))
        for ln in g["kal_totals"]:
            mk("KXNCAAFTOTAL", f"{int(ln + 0.5)}", ln, over(*g["total"], ln))
        for t, (mu, sd, lns) in g["tt"].items():
            for ln in lns[:2]:
                mk("KXNCAAFTEAMTOTAL", f"{k[t]}{int(ln + 0.5)}", ln, over(mu, sd, ln))
        for ln in g["h1covers"]:
            mk("KXNCAAF1HSPREAD", f"{k[g['fav']]}{int(ln + 0.5)}", ln, over(*g["h1margin"], ln))
        for ln in g["h1totals"]:
            mk("KXNCAAF1HTOTAL", f"{int(ln + 0.5)}", ln, over(*g["h1total"], ln))
        p1 = over(*g["h1margin"], 0.0)
        for t, q in ((g["fav"], p1 * (1 - COLLEGE_TIE[sport])), (dog, (1 - p1) * (1 - COLLEGE_TIE[sport])), ("TIE", COLLEGE_TIE[sport])):
            mk("KXNCAAF1H", k.get(t, t), None, q)
    return {"kalshi": kal, "novig": nv}


def pin_college(league):
    """pinnacle.lines for NCAAB: the CBB game's team totals and first-half spreads (Novig's own books on those are
    not read on the CBB board). Every other league: none."""
    if league != "NCAAB":
        return []
    g = COLLEGE["cbb"]
    home = g["home"]

    def two(p, a="over", b="under"):
        return {a: (p, am(min(0.95, p + 0.02))), b: (1 - p, am(min(0.95, 1 - p + 0.02)))}
    mk = {}
    for t, (mu, sd, lns) in g["tt"].items():
        for ln in lns:
            mk[(0, "team_total", "home" if t == home else "away", float(ln))] = two(over(mu, sd, ln))
    for ln in g["h1covers"]:   # the favourite (away) -ln is the home team +ln
        mk[(1, "spread", None, float(ln))] = two(1 - over(*g["h1margin"], ln), "home", "away")
    for ln in g["h1totals"]:   # the first half's total (12-8)
        mk[(1, "total", None, float(ln))] = two(over(*g["h1total"], ln))
    return [{"home": g["pin"][home], "away": g["pin"][g["away"]], "start": g["start"] / 1000, "mk": mk}]


# ---- soccer: Arsenal v Chelsea (EPL) on the 12th. Arsenal 47% to win, Chelsea 27% (close enough for the mirror slip).
SOC_START = int(NOW * 1000) + (3 * 24 + 19) * H   # 2026-12-12 15:00 UTC
SOC = {"home": "Arsenal", "away": "Chelsea", "kx": {"Arsenal": "ARS", "Chelsea": "CHE"}, "ml": {"home": 0.47, "away": 0.27},
       "goals": {1.5: 0.74, 2.5: 0.50}, "corners": {("home", 4.5): 0.66, ("home", 5.5): 0.52, ("home", 6.5): 0.37,
                                                    ("away", 3.5): 0.60, ("away", 4.5): 0.44, ("away", 5.5): 0.30},
       "kal_corners": {"home": 5.5, "away": 4.5},
       # the goals slips (12-8): both teams to score, Arsenal -1.5, his goals Over 1.5, first-half goals, total corners
       "goals35": 0.27, "btts": 0.55, "spr15": 0.22, "tt15": 0.42, "h1": {0.5: 0.70, 1.5: 0.33}, "ctot": {9.5: 0.52, 10.5: 0.40}}


def pin_soccer():
    """pinnacle.board: the match with its 3-way price, goals and each team's corners, no-vig."""
    def two(p):
        return {"over": (p, am(min(0.95, p + 0.025))), "under": (1 - p, am(min(0.95, 1 - p + 0.025)))}
    # The draw and a side not to win as pinnacle.board gives them (12-8 review): the worst of the four devigs of
    # the three prices (each 2c over its fair chance here), not the proportional share.
    import sgp
    dr = 1 - sum(SOC["ml"].values())
    ways = sgp.devig_shares([SOC["ml"]["home"] + 0.02, dr + 0.02, SOC["ml"]["away"] + 0.02])
    return [{"home": SOC["home"], "away": SOC["away"], "start": SOC_START / 1000,
             "ml": {s: (p, am(min(0.95, p + 0.02))) for s, p in SOC["ml"].items()},
             "draw": (min(w[1] for w in ways), am(min(0.95, dr + 0.02))),   # (12-8: the draw slips)
             "nowin": {"home": 1 - max(w[0] for w in ways), "away": 1 - max(w[2] for w in ways)},
             "goals": {**{ln: two(p) for ln, p in SOC["goals"].items()}, 3.5: two(SOC["goals35"])},
             "corners": {k: two(p) for k, p in SOC["corners"].items()},
             "spread": {-1.5: {"home": (SOC["spr15"], am(SOC["spr15"] + 0.02)), "away": (1 - SOC["spr15"], am(min(0.95, 1.02 - SOC["spr15"])))}},
             "tt": {("home", 1.5): two(SOC["tt15"])}, "h1": {ln: two(p) for ln, p in SOC["h1"].items() if ln != 0.5},   # Pinnacle: no 1H 0.5
             "ctot": {ln: two(p) for ln, p in SOC["ctot"].items()},
             "btts": {"yes": (SOC["btts"], am(SOC["btts"] + 0.02)), "no": (1 - SOC["btts"], am(1.02 - SOC["btts"]))}}]


def soccer_books():
    """The match on Novig (EPL: 3-way win, goals, team corners) and Kalshi (KXEPL game, team corners, total goals)."""
    side = {SOC["home"]: "home", SOC["away"]: "away"}
    subj = {t: "s-soc-" + SOC["kx"][t].lower() for t in side}
    nv, ev = [], "nvg-arsche"
    for t, s in side.items():
        nv.append(nv_item(ev, "MONEYLINE_3_WAY_WIN", f"{t} MONEYLINE_3_WAY_WIN", f"nv-soc-win-{t}", 0.0, ("Yes", "No"), SOC["ml"][s], SOC_START, 1,
                          (subj[t], subj[t])))
    for ln, p in SOC["goals"].items():
        nv.append(nv_item(ev, "TOTAL", "Arsenal v Chelsea total", f"nv-soc-tot-{ln:g}", ln, (f"Over {ln:g}", f"Under {ln:g}"), p, SOC_START, 1))
    for (s, ln), p in SOC["corners"].items():
        t = SOC[s]
        nv.append(nv_item(ev, "TEAM_TOTAL_CORNERS", f"{t} {ln:g} TEAM_TOTAL_CORNERS", f"nv-soc-crn-{t}-{ln:g}", ln, (f"Over {ln:g}", f"Under {ln:g}"),
                          p, SOC_START, wobble("soc", t, ln), (subj[t],) * 2))
    # the goals slips' markets (12-8): Novig's 1H Over 0.5 is priced off its own book (Pinnacle has no line there)
    for ln, p in SOC["h1"].items():
        nv.append(nv_item(ev, "TOTAL_1H", f"Arsenal v Chelsea t{ln:g} 1H", f"nv-soc-h1-{ln:g}", ln, (f"Over {ln:g}", f"Under {ln:g}"), p, SOC_START, 1))
    nv.append(nv_item(ev, "TOTAL", "Arsenal v Chelsea total", "nv-soc-tot-3.5", 3.5, ("Over 3.5", "Under 3.5"), SOC["goals35"], SOC_START, 1))
    nv.append(nv_item(ev, "BOTH_TEAMS_TO_SCORE", "Arsenal v Chelsea BOTH_TEAMS_TO_SCORE", "nv-soc-btts", 0, ("Yes", "No"), SOC["btts"], SOC_START, 1))
    nv.append(nv_item(ev, "SPREAD", "Arsenal -1.5", "nv-soc-spr", -1.5, ("Arsenal -1.5", "Chelsea +1.5"), SOC["spr15"], SOC_START, 1,
                      (subj["Arsenal"], subj["Chelsea"])))
    nv.append(nv_item(ev, "TEAM_TOTAL", "Arsenal FC 1.5 TEAM_TOTAL", "nv-soc-tt-1.5", 1.5, ("Over 1.5", "Under 1.5"), SOC["tt15"], SOC_START, 1,
                      (subj["Arsenal"],) * 2))
    for ln, p in SOC["ctot"].items():
        nv.append(nv_item(ev, "TOTAL_CORNERS", "Chelsea @ Arsenal TOTAL_CORNERS", f"nv-soc-ctot-{ln:g}", ln, (f"Over {ln:g}", f"Under {ln:g}"), p, SOC_START, 1))
    # the draw (12-8: the draw slips), after the markets above so their order is as it was
    nv.append(nv_item(ev, "MONEYLINE_3_WAY_DRAW", "Chelsea @ Arsenal MONEYLINE_3_WAY_DRAW", "nv-soc-draw", 0.0, ("Yes", "No"),
                      1 - sum(SOC["ml"].values()), SOC_START, 1))
    kal, code = {}, "26DEC12" + SOC["kx"][SOC["home"]] + SOC["kx"][SOC["away"]]

    def mk(s, tail, p, **more):
        kal.setdefault(s, []).append(dict({"ticker": f"{s}-{code}-{tail}", "event_ticker": f"{s}-{code}", "occurrence_datetime": iso(SOC_START + 3 * H),
                                           "yes_bid_dollars": f"{max(0.01, round(p - 0.02, 2)):.4f}", "yes_ask_dollars": f"{min(0.99, round(p + 0.02, 2)):.4f}",
                                           "yes_bid_size_fp": "400.00", "yes_ask_size_fp": "400.00"}, **more))
    for t, s in side.items():
        mk("KXEPLGAME", SOC["kx"][t], SOC["ml"][s], yes_sub_title=t)
        ln = SOC["kal_corners"][s]
        mk("KXEPLTCORNERS", f"{SOC['kx'][t]}{int(ln + 0.5)}", SOC["corners"][(s, ln)], floor_strike=int(ln + 0.5), strike_type="greater_or_equal")
    mk("KXEPLGAME", "TIE", 1 - sum(SOC["ml"].values()), yes_sub_title="Tie")
    for ln, p in SOC["goals"].items():
        mk("KXEPLTOTAL", f"{int(ln + 0.5)}", p, floor_strike=ln, strike_type="greater")
    mk("KXEPLTOTAL", "4", SOC["goals35"], floor_strike=3.5, strike_type="greater")
    mk("KXEPLBTTS", "BTTS", SOC["btts"])
    mk("KXEPLSPREAD", "ARS2", SOC["spr15"], floor_strike=1.5, strike_type="greater")
    mk("KXEPLTEAMTOTAL", "ARS2", SOC["tt15"], floor_strike=1.5, strike_type="greater")
    for ln, p in SOC["h1"].items():
        mk("KXEPL1HTOTAL", f"{int(ln + 0.5)}", p, floor_strike=ln, strike_type="greater")
    for ln, p in SOC["ctot"].items():
        mk("KXEPLCORNERS", f"{int(ln + 0.5)}", p, floor_strike=int(ln + 0.5), strike_type="greater_or_equal")
    return {"kalshi": kal, "novig": nv}


# Novig's catalog: the league each made-up game is listed under
NV_LEAGUE = {"nvg-bosatl": "NBA", "nvg-dalsea": "NFL", "nvg-tbedm": "NHL", "nvg-dukeunc": "NCAAB", "nvg-armynavy": "NCAAF", "nvg-arsche": "EPL"}


# ---------------------------------------------------------------- the child: one book's main on the slate

class Captured(Exception):
    pass


BLOCKED = []   # connections asked for that the stubs don't answer (each refused)


def freeze():
    """Every clock read the builders make is NOW."""
    real_gm, real_local, real_strf = time.gmtime, time.localtime, time.strftime
    time.time = lambda: NOW
    time.gmtime = lambda s=None: real_gm(NOW if s is None else s)
    time.localtime = lambda s=None: real_local(NOW if s is None else s)
    time.strftime = lambda fmt, t=None: real_strf(fmt, real_local(NOW) if t is None else t)
    time.sleep = lambda s: None


def no_network():
    import socket

    def refuse(self, addr, *a, **k):
        BLOCKED.append(str(addr[0]) if isinstance(addr, tuple) else str(addr))
        raise OSError("builders_snapshot_check: no network")
    socket.socket.connect = refuse
    socket.create_connection = lambda addr, *a, **k: refuse(None, addr)


def stubs(books):
    """Each book's reads answered off the slate."""
    import builds
    import kalshi_api
    import novig
    import nba_builds
    import scan
    import scan_kalshi as K
    import sgp
    sgp.CORR = os.path.join(FIX, "nba_data.json")
    scan.NFL_DATA = os.path.join(FIX, "nfl_data.json")
    scan.STACK_DATA = os.path.join(FIX, "nfl_stack.json")
    scan.NBA_LINES = os.path.join(FIX, "nba_lines.json")
    builds.NFL_Q1_DATA = os.path.join(FIX, "nfl_q1_td.json")   # the builders' own (builds.py)
    scan.NFL_MATES = os.path.join(FIX, "nfl_mates.json")
    scan.NHL_DATA = os.path.join(FIX, "nhl_data.json")
    scan.NHL_MATES = os.path.join(FIX, "nhl_mates.json")
    scan.NHL_LINES = os.path.join(FIX, "nhl_lines.json")
    scan.CBB_LINES = os.path.join(FIX, "cbb_lines.json")
    scan.CFB_LINES = os.path.join(FIX, "cfb_lines.json")   # CFB's measured r's (12-15), frozen; a stand-in, see its _note
    scan.race.FILE = os.path.join(FIX, "cbb_race_model.json")   # the race model's (12-9), frozen
    scan.SOCCER_R = json.load(open(os.path.join(FIX, "soccer_corners.json")))   # read when scan is imported
    scan.SOCCER_G = json.load(open(os.path.join(FIX, "soccer_goals.json")))     # the goals slips' r's (12-8)
    nba_builds.feed_pairs = lambda path=None: dict(FEEDS)
    nba_builds.split_big = lambda path=None, top=None: [dict(q) for q in SPLITS]
    import pinnacle
    import nhl_tonight
    # Pinnacle: none beside a game line (NBA, NFL); the CBB game's team totals and first-half spreads; the soccer match
    pinnacle.lines = pin_college
    pinnacle.board = pin_soccer
    nhl_tonight.fetch_html = nhl_page   # Daily Faceoff's lines tonight, made up (NHL_TONIGHT)
    kal = {}
    nv = []
    for b in books:
        for s, ms in b["kalshi"].items():
            kal.setdefault(s, []).extend(ms)
        nv += b["novig"]

    def kcall(method, path, body=None, query=None, signed=True, retry=True):
        if method == "GET" and path == "/markets":
            return 200, {"markets": json.loads(json.dumps(kal.get((query or {}).get("series_ticker"), []))), "cursor": ""}
        BLOCKED.append("kalshi " + path)
        return 404, {"code": "not_found"}
    K.call = kalshi_api.call = kcall   # scan_kalshi's own name for it, and its owner's (kalshi_api.py)

    def catalog(query):
        lg, types = query.get("league"), set(str(query.get("marketType") or "").split(","))
        return json.loads(json.dumps([m for m in nv if m["eventId"].startswith("nvg-") and m["marketType"] in types
                                      and NV_LEAGUE.get(m["eventId"]) == (lg or "NFL")]))
    novig.http_catalog = catalog

    import scan_polymarket as PM
    pm = pm_books()

    def pcall(method, path, body=None, query=None, signed=True, retry=True, patient=True):
        parts = path.strip("/").split("/")
        if method == "GET" and not signed:
            if parts[:2] == ["v2", "leagues"] and parts[3:] == ["events"]:
                return 200, {"events": [{k: e[k] for k in ("slug", "startTime")} for e in pm["events"].get(parts[2], [])]}
            if parts[:3] == ["v1", "events", "slug"]:
                e = next((e for es in pm["events"].values() for e in es if e["slug"] == parts[3]), None)
                return (200, {"event": json.loads(json.dumps(e))}) if e else (404, {"message": "not found"})
            if parts[:2] == ["v1", "markets"] and parts[3:] == ["book"] and parts[2] in pm["books"]:
                return 200, {"marketData": json.loads(json.dumps(pm["books"][parts[2]]))}
        BLOCKED.append("polymarket " + path)
        return 404, {"message": "not found"}
    PM.call = pcall

    import scan_prophetx as X
    px = px_books()

    def xhttp(url, body=None, headers=None, timeout=30):
        import urllib.parse as up
        u = up.urlparse(url)
        q = dict(up.parse_qsl(u.query))
        if url.startswith(X.API):
            path = url[len(X.API):].split("?")[0]
            if path == "/auth/login":
                return 200, {"data": {"access_token": "stub"}}
            if path == "/mm/get_sport_events":
                return 200, {"data": {"sport_events": px["nba_events"] if q.get("tournament_id") == str(X.NBA) else []}}
            if path == "/v4/mm/get_multiple_markets":
                return 200, {"data": {e: px["nba_markets"][e] for e in q.get("event_ids", "").split(",") if e in px["nba_markets"]}}
        if url.startswith(X.PUB):
            path = url[len(X.PUB):].split("?")[0]
            if path.startswith("/v1/tournaments/") and path.endswith("/events"):
                return 200, {"data": px["pub_events"].get(int(path.split("/")[3]), []), "next": None}
            if path.startswith("/v2/events/") and path.endswith("/markets"):
                return 200, {"data": {"markets": json.loads(json.dumps(px["pub_markets"].get(path.split("/")[3], [])))}}
        BLOCKED.append("prophetx " + url.split("?")[0])
        return 404, None
    X._http = xhttp


def rnd(x):
    """Floats to 6 places, tuples as lists, every dict's keys sorted (json.dumps does that)."""
    if isinstance(x, float):
        return round(x, 6) + 0.0
    if isinstance(x, dict):
        return {str(k): rnd(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [rnd(v) for v in x]
    return x


# Novig's boards: server.js's arguments to scan.py for each (nvScanArgs, the NV_BOARD_DEFS rows with no script of
# their own, and 'nba', the default)
NOVIG = {"nba": ["--league", "nba"], "nbateam": ["--league", "nba", "--kind", "team"],
         "nbastk": ["--league", "nba", "--kind", "stocks"], "nfl": ["--league", "nfl"],
         "nhl": ["--league", "nhl"], "nhllines": ["--league", "nhl", "--kind", "lines"], "cbb": ["--league", "cbb"],
         "cfb": ["--league", "cfb"], "soccer": ["--league", "soccer"]}
# What scan.finish adds to a slip once Novig has quoted it: left out of the snapshot (the quote here is a stand-in)
FINISHED = ("type", "fair", "fair_x", "quote", "raw_x", "slip_x", "slip", "ev", "qk", "wager", "at", "expires", "too_good")


def novig_run(board, more, got):
    """scan.py's main for a Novig board, as server.js starts it (--json). Every slip the pass asks is taken as its
    "row" event goes out, less what the quote added (FINISHED). Novig's quote is a stand-in that pays well above
    every fair value, so the pass asks everything it builds: each later stage (the gate on a player's best
    main-line slip, the moved CBB lines, three legs off the best two-leg rows) asks all it would on a good day.
    One worker, so the rows come in the pass's own order (soonest game first, then as the builders put them)."""
    import novig
    import scan
    novig.parlay = lambda ids: (0.05, None)
    real = scan.scan

    def take(e):
        if e.get("type") == "row":
            got.append({k: v for k, v in e.items() if k not in FINISHED})
    scan.scan = lambda a, emit: real(a, take)
    sys.argv = ["scan.py", "--json"] + NOVIG[board] + ["--workers", "1"] + list(more)
    scan.main()


def child(book, board, more=()):
    freeze()
    no_network()
    sys.path.insert(0, SKILL)
    sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
    import scan_kalshi as K
    stubs([nba_books(), nfl_books(), lines_books("nfl"), lines_books("nba"), q1_books(), nhl_books(), college_books("cbb"),
           college_books("cfb"), soccer_books()])
    got = []

    def take(a, build_all, seen=()):   # where Kalshi's and Polymarket's main hand the build over: the slips, then stop
        got.extend(build_all()[0])
        raise Captured()
    K.shard_slate = take
    real_out = sys.stdout
    sys.stdout = sys.stderr   # the scanners' own printing
    try:
        if book == "kalshi":
            sys.argv = ["scan_kalshi.py", "--dry", "--league", board] + list(more)
            try:
                K.main()
            except Captured:
                pass
        elif book == "novig":
            novig_run(board, more, got)
        elif book == "polymarket":
            import scan_polymarket as PM
            sys.argv = ["scan_polymarket.py", "--dry", "--league", board] + list(more)
            try:
                PM.main()
            except Captured:
                pass
        else:
            import scan_prophetx as X
            for name in ("candidates", "px_build_candidates", "nfl_candidates", "game_candidates", "cfb_candidates", "nhl_candidates", "px_nhl_game_candidates", "soccer_candidates"):
                real = getattr(X, name)

                def spy(*a, _real=real, **k):
                    r = _real(*a, **k)
                    got.extend(r[0] if isinstance(r, tuple) else r)
                    return r
                setattr(X, name, spy)
            real_cut = X.cut_long

            def cut_spy(a, cs):   # main's cut after the builders (+700, as Kalshi's main): what it drops is dropped here too
                r = real_cut(a, cs)
                kept, asked = {id(c) for c in r}, {id(c) for c in cs}
                got[:] = [c for c in got if id(c) in kept or id(c) not in asked]
                return r
            X.cut_long = cut_spy
            sys.argv = ["scan_prophetx.py", "--dry", "--league", board] + list(more)
            X.main()
    finally:
        sys.stdout = real_out
    print(json.dumps({"rows": rnd(got), "blocked": sorted(set(BLOCKED))}, sort_keys=True))


# ---------------------------------------------------------------- the parent: every run, against the golden file

def run(book, board, tmp=None):
    """One child: (book, board) -> {"rows", "blocked"}. tmp: its temp dir (where dd.py keeps its fitted priors)."""
    env = dict(os.environ, TZ="UTC", PYTHONHASHSEED=os.environ.get("BUILDERS_SEED", "0"), BOOK_LIVE="0", BOOK_LIST="0",
               NOVIG_LIVE="0", NBA_GAME_PM="1", KEEPALIVE="0", PX_LIST="0", NBA_DATA_DIR=tempfile.mkdtemp(prefix="bsnap-"),
               TMPDIR=tmp or tempfile.mkdtemp(prefix="bsnap-tmp-"), PROPHETX_ACCESS_KEY="stub", PROPHETX_SECRET_KEY="stub")
    for k in ("KALSHI_KEY_ID", "KALSHI_PRIVATE_KEY", "POLYMARKET_KEY_ID", "POLYMARKET_SECRET_KEY", "KALSHI_ACCOUNT", "NV_QUOTES",
              "NV_HOLD_FILE", "HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "ALL_PROXY",
              "NOVIG_HOST", "KALSHI_HOST", "POLYMARKET_GATEWAY", "PROPHETX_API", "PROPHETX_PUBLIC"):
        env.pop(k, None)
    p = subprocess.run([sys.executable, os.path.abspath(__file__), "--child", book, board] + MORE.get((book, board), []), env=env, capture_output=True, text=True, timeout=300)
    if p.returncode != 0:
        raise SystemExit(f"{book}:{board} failed:\n{p.stderr[-3000:]}")
    return json.loads(p.stdout)


def run_all(runs):
    """Every run, four at a time. The first NBA run fits dd.py's double-double priors (seconds); the others start
    with its saved fits in their own temp dirs, so each does not fit them again (the fits are the same numbers)."""
    import concurrent.futures
    import glob
    import shutil
    out = {}
    warm = tempfile.mkdtemp(prefix="bsnap-warm-")
    first = next((r for r in runs if r[1].startswith("nba")), None)
    if first:
        out[first] = run(*first, tmp=warm)

    def one(r):
        t = tempfile.mkdtemp(prefix="bsnap-tmp-")
        for f in glob.glob(os.path.join(warm, "nba_dd_prior_*.json")):
            shutil.copy(f, t)
        return r, run(*r, tmp=t)
    with concurrent.futures.ThreadPoolExecutor(max(2, min(8, os.cpu_count() or 2))) as pool:
        for r, got in pool.map(one, [r for r in runs if r != first]):
            out[r] = got
    return {f"{b}:{lg}": out[(b, lg)] for b, lg in runs}


def label(row):
    return f"{row.get('player')} | {row.get('label')}"


def diffs(a, b, path=""):
    """[(path, golden, now)] where two JSON values differ."""
    if isinstance(a, dict) and isinstance(b, dict):
        out = []
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                out.append((f"{path}.{k}", a.get(k, "<none>"), b.get(k, "<none>")))
            else:
                out += diffs(a[k], b[k], f"{path}.{k}")
        return out
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return [(path, f"{len(a)} items", f"{len(b)} items")]
        return [d for i, (x, y) in enumerate(zip(a, b)) for d in diffs(x, y, f"{path}[{i}]")]
    return [] if a == b else [(path, a, b)]


def compare(golden, now, show=12):
    """Lines saying what differs, the first `show` of them in full. [] when nothing does."""
    out = []
    for k in sorted(set(golden) | set(now)):
        if k not in golden or k not in now:
            out.append(f"{k}: {'not in the golden file (run --update)' if k not in golden else 'not run'}")
            continue
        g, n = golden[k], now[k]
        if g["blocked"] != n["blocked"]:
            out.append(f"{k}: connections refused {g['blocked']} -> {n['blocked']}")
        gr, nr = g["rows"], n["rows"]
        gk, nk = [r.get("key") for r in gr], [r.get("key") for r in nr]
        if gk != nk:
            lost, new = [x for x in gk if x not in set(nk)], [x for x in nk if x not in set(gk)]
            out.append(f"{k}: {len(gr)} slips -> {len(nr)}; {len(lost)} gone, {len(new)} new" + ("; the same slips in another order" if not lost and not new else ""))
            for x in lost[:3]:
                out.append(f"    gone: {label(gr[gk.index(x)])}  [{x}]")
            for x in new[:3]:
                out.append(f"    new:  {label(nr[nk.index(x)])}  [{x}]")
        by = {}
        for r in nr:
            by.setdefault(r.get("key"), []).append(r)
        seen = {}
        for r in gr:
            i = seen[r.get("key")] = seen.get(r.get("key"), -1) + 1
            m = by.get(r.get("key"), [])
            if i >= len(m):
                continue
            d = diffs(r, m[i])
            if d:
                out.append(f"{k}: {label(r)}  [{r.get('key')}]")
                out += [f"    {p}: {x!r} -> {y!r}" for p, x, y in d[:6]] + ([f"    ... {len(d) - 6} more fields"] if len(d) > 6 else [])
    return out


def write(golden):
    """The golden file: one slip a line, keys sorted, so a change shows as a line in a diff."""
    with open(GOLDEN, "w") as f:
        f.write('{"about": "scripts/builders_snapshot_check.py --update wrote this: each book\'s builders on the made-up slate. Not by hand.",\n "runs": {')
        for i, k in enumerate(sorted(golden)):
            v = golden[k]
            f.write(("," if i else "") + f"\n  {json.dumps(k)}: {{\"blocked\": {json.dumps(v['blocked'])}, \"rows\": [")
            f.write(",".join("\n   " + json.dumps(r, sort_keys=True) for r in v["rows"]))
            f.write("]}")
        f.write("}}\n")


def main():
    args = sys.argv[1:]
    update = "--update" in args
    only = args[args.index("--only") + 1:] if "--only" in args else None
    runs = [r for r in RUNS if not only or f"{r[0]}:{r[1]}" in only]
    if only and len(runs) != len(only):
        raise SystemExit("--only takes book:board from " + ", ".join(f"{b}:{lg}" for b, lg in RUNS))
    t0 = time.time()
    now = run_all(runs)
    for k, v in now.items():
        print(f"  {k:22s} {len(v['rows']):5d} slips" + (f"  (refused: {', '.join(v['blocked'])})" if v["blocked"] else ""))
    golden = json.load(open(GOLDEN))["runs"] if os.path.exists(GOLDEN) else {}
    if update:
        golden.update(now)
        write(golden)
        print(f"\nwrote {os.path.relpath(GOLDEN, ROOT)}: {sum(len(v['rows']) for v in golden.values())} slips in {len(golden)} runs ({time.time() - t0:.1f}s)")
        return 0
    bad = compare({k: v for k, v in golden.items() if k in now}, now)
    # Max's play (12-8): Kalshi's "BKN moneyline, Under 224.5 · 4.93x · +12.0%", the underdog's moneyline with the game
    # total Under at a small r (+0.07 in the data): "Just don't want to miss plays like this where correlation is .04 or
    # something but priced way off". Two game lines have no r floor (rules.py game_r), so the slate's (ATL, the
    # underdog, with the Under) is on Kalshi's NBA game-line board.
    if "kalshi:nbagame" in now:
        dog = [r for r in now["kalshi:nbagame"]["rows"] if r.get("shape") == "dog_ml+under" and r["label"].startswith("ATL moneyline · Under")]
        if not dog or not all(0 <= r["r"] < 0.10 for r in dog):
            bad.append("kalshi:nbagame: no slip of the underdog's moneyline with the Under at a small r (Max's play, 12-8)")
        else:
            print(f"  Max's shape (12-8) is on kalshi:nbagame: {dog[0]['label']} at r {dog[0]['r']:+.3f}")
    if bad:
        print("\n" + "\n".join(bad[:60]) + (f"\n... {len(bad) - 60} more lines" if len(bad) > 60 else ""))
        print(f"\nBUILDERS SNAPSHOT CHECK FAILED: {sum(1 for x in bad if not x.startswith('    '))} differences ({time.time() - t0:.1f}s). "
              "If the change is meant, run with --update and say so in CHANGES.md.")
        return 1
    print(f"\n{len(now)} runs, {sum(len(v['rows']) for v in now.values())} slips, as the golden file has them ({time.time() - t0:.1f}s)")
    print("ALL BUILDERS SNAPSHOT CHECKS PASS")
    return 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["--child"]:
        child(sys.argv[2], sys.argv[3], sys.argv[4:])
        sys.exit(0)
    if sys.argv[1:2] == ["--debug"]:
        r = run(sys.argv[2], sys.argv[3])
        print(len(r["rows"]), r["blocked"])
        print(json.dumps(r["rows"][:int(sys.argv[4]) if len(sys.argv) > 4 else 2], indent=1, sort_keys=True))
        sys.exit(0)
    sys.exit(main())
