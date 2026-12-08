#!/usr/bin/env python3
"""NFL: a team winning the first quarter with the same team scoring the game's first touchdown, from nflverse
play-by-play (Max, 12-7: "can you model this build", then "add this build to scans ... first find the correlation
from historic NFL data"). Kalshi (KXNFL1Q, KXNFLFIRSTTDTEAM) and Polymarket US (football_team_first_quarter_winner,
football_game_first_touchdown) both list the two markets on every game and combine them.

What r is
---------
The Gaussian-copula correlation that reproduces how often both legs hit, as scripts/nfl_stack_correlations.py
fits its game lines. Each game gives two rows, one a team. A favourite wins the first quarter and scores first
more often than an underdog, and that alone would read as correlation. So the rows are grouped by the team's
closing spread (3-point bands, from nflverse's schedules), each band's own hit rates are its a and b, and r solves

    sum over bands  n J(r; a, b) = rows where both hit

with J the bivariate-normal joint (sgp.joint). That is the r a slip priced off each leg's own fair value
(the markets know the spread) needs. Bands with fewer than MIN_BAND rows are left out.

The quarters and halves board's other pairs (Max, 12-7: "can we also model things like this? ... build these into the
scanner", then Kalshi's combo page: "here are all the potential props. forget 1st TD"): a team's first-quarter and
first-half winner, spread and first-half points with each other and with scoring first, and the first quarter's and
half's game totals with each other and with a team's first-half points; then (Max, 12-7, Polymarket's NFL page: "here
are all the props on poly") the other quarters, the second half (overtime in), and a team's game points, touchdowns,
offensive yards and field goals. Every pair is fitted (PAIRS); the board asks those at 0.30 to 0.90. No quarter or half line has a closing
number in nflverse, so the rows are grouped by the closing spread and the closing total (3-point bands of each), and
within a group a spread or points leg is cut at the half-point line nearest even money there (the line the board
reads a leg at). r solves the same sum over the groups. These are in `pairs` ("q1win+ftd" is about the `r` above,
whose bands are the spread's alone). A leg the board takes off even money moves r: `slopes` (see slopes()).

A first-quarter tie loses the winner leg. A defensive or return touchdown counts as its team's first touchdown,
as both books settle it. A game with no touchdown loses the touchdown leg.

Also written: the same fit for the team winning the first quarter with the other team scoring first (negative),
a tied first quarter with either, and the fit split by season, by the game's closing total and by spread band,
with a bootstrap standard error over games. The boards use `r` (scan_kalshi.nflq1_candidates).

Sources (nflverse-data releases, public):
  pbp/play_by_play_{season}.csv.gz   every play: quarter, score after the play, touchdown, td_team
  schedules/games.csv                closing spread and total

Usage:
  python3 scripts/nfl_q1_td_correlations.py                    # 2016 through this season
  python3 scripts/nfl_q1_td_correlations.py --seasons 2021 2022 2023 2024 2025
  python3 scripts/nfl_q1_td_correlations.py --cache DIR        # keep the downloads
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import gzip
import io
import os
import random
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import sgp  # noqa: E402  the boards' own joint
from _write import write_json  # noqa: E402  keeps the old file when only the timestamp changed

REL = "https://github.com/nflverse/nflverse-data/releases/download"
OUT = os.path.join(HERE, "..", "public", "data", "nfl_q1_td.json")
FIRST = 2016
MIN_BAND = 40       # rows a spread band needs to count
MIN_GAMES = 1000    # fewer games read: the file is not written
BOOT = 100          # bootstrap draws for the standard error


def fetch(path: str, cache: str | None) -> bytes:
    if cache:
        f = os.path.join(cache, path.replace("/", "_"))
        if os.path.exists(f):
            return open(f, "rb").read()
    req = urllib.request.Request(f"{REL}/{path}", headers={"User-Agent": "mlbsgp-data"})
    with urllib.request.urlopen(req, timeout=180) as r:
        b = r.read()
    if cache:
        os.makedirs(cache, exist_ok=True)
        open(os.path.join(cache, path.replace("/", "_")), "wb").write(b)
    return b


def _f(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def games_of(season: int, cache: str | None) -> list[dict]:
    """[{game_id, home, away, h1, a1 (the score after the first quarter), first (the first TD's team or None)}],
    games that reached the fourth quarter. Plays are in the file's order, which is the game's."""
    try:
        raw = gzip.decompress(fetch(f"pbp/play_by_play_{season}.csv.gz", cache))
    except Exception as e:  # noqa: BLE001  a season not out yet
        print(f"{season}: not read ({type(e).__name__}: {e})", file=sys.stderr)
        return []
    out, g = [], None   # h1, a1: after the first quarter; hh, ah: at the half; end: each side's score after quarters 1-4
    for row in csv.DictReader(io.StringIO(raw.decode("utf-8", "replace"))):
        gid = row.get("game_id")
        if not g or g["game_id"] != gid:
            if g and g["qmax"] >= 4:
                out.append(g)
            g = {"game_id": gid, "home": row.get("home_team"), "away": row.get("away_team"), "h1": 0.0, "a1": 0.0, "hh": 0.0, "ah": 0.0,
                 "first": None, "qmax": 0, "season": season, "end": {k: [0.0, 0.0] for k in (1, 2, 3, 4)}, "fin": [0.0, 0.0],
                 "tds": {}, "fgs": {}, "yds": {}}
        q = int(_f(row.get("qtr")) or 0)
        g["qmax"] = max(g["qmax"], q)
        h, a = _f(row.get("total_home_score")), _f(row.get("total_away_score"))
        if q == 1 and h is not None and a is not None:
            g["h1"], g["a1"] = max(g["h1"], h), max(g["a1"], a)
        if q in (1, 2) and h is not None and a is not None:
            g["hh"], g["ah"] = max(g["hh"], h), max(g["ah"], a)
        if h is not None and a is not None:
            for k in range(max(q, 1), 5):   # the score after quarter k: the most seen in quarters up to k
                e = g["end"][k]
                e[0], e[1] = max(e[0], h), max(e[1], a)
            g["fin"] = [max(g["fin"][0], h), max(g["fin"][1], a)]   # overtime too
        if g["first"] is None and _f(row.get("touchdown")) == 1 and row.get("td_team") not in (None, "", "NA"):
            g["first"] = row["td_team"]
        if _f(row.get("touchdown")) == 1 and row.get("td_team") not in (None, "", "NA"):
            g["tds"][row["td_team"]] = g["tds"].get(row["td_team"], 0) + 1
        pt = row.get("posteam")
        if row.get("field_goal_result") == "made" and pt:
            g["fgs"][pt] = g["fgs"].get(pt, 0) + 1
        if row.get("play_type") in ("pass", "run", "qb_kneel", "qb_spike") and _f(row.get("two_point_attempt")) != 1 and pt:
            g["yds"][pt] = g["yds"].get(pt, 0) + (_f(row.get("yards_gained")) or 0)
    if g and g["qmax"] >= 4:
        out.append(g)
    return out


def rows_of(games: list[dict], lines: dict) -> list[dict]:
    """Two rows a game, one a team: its spread (negative: favoured), the game's total, and what happened."""
    rows = []
    for g in games:
        ln = lines.get(g["game_id"])
        if not ln or ln[0] is None:
            continue
        sp, tot = ln
        for me, them, m1, o1, mh, oh, s, i in ((g["home"], g["away"], g["h1"], g["a1"], g["hh"], g["ah"], -sp, 0),
                                               (g["away"], g["home"], g["a1"], g["h1"], g["ah"], g["hh"], sp, 1)):
            e, f = g["end"], g["fin"]
            per = {}   # each quarter's points: mine, theirs
            for k in (1, 2, 3, 4):
                per[k] = (e[k][i] - (e[k - 1][i] if k > 1 else 0), e[k][1 - i] - (e[k - 1][1 - i] if k > 1 else 0))
            h2 = (f[i] - mh, f[1 - i] - oh)   # the second half, overtime in (as Polymarket settles it)
            rows.append({**{f"q{k}m": per[k][0] - per[k][1] for k in (2, 3, 4)}, **{f"q{k}t": per[k][0] + per[k][1] for k in (2, 3, 4)},
                         "h2m": h2[0] - h2[1], "h2t": h2[0] + h2[1], "h2p": h2[0], "fp": f[i],
                         "tds": g["tds"].get(me, 0), "fgs": g["fgs"].get(me, 0), "oyds": g["yds"].get(me, 0),"gid": g["game_id"], "season": g["season"], "sp": s, "tot": tot, "band": max(-4, min(4, round(s / 3))),
                         "tband": round(tot / 3) if tot is not None else None, "pts": mh, "margin": mh - oh, "ht": mh + oh,
                         "q1m": m1 - o1, "q1t": m1 + o1,
                         "win": m1 > o1, "tie": m1 == o1, "ftd": g["first"] == me, "oftd": g["first"] == them})
    return rows


def fit(rows: list[dict], x: str = "win", y: str = "ftd") -> dict | None:
    """r within the spread bands (see the top), with the rows' own rates."""
    bands = {}
    for r in rows:
        bands.setdefault(r["band"], []).append(r)
    bands = [b for b in bands.values() if len(b) >= MIN_BAND]
    if not bands:
        return None
    n = sum(len(b) for b in bands)
    both = sum(1 for b in bands for r in b if r[x] and r[y])
    ab = [(len(b), sum(r[x] for r in b) / len(b), sum(r[y] for r in b) / len(b)) for b in bands]
    if any(not 0 < a < 1 or not 0 < c < 1 for _, a, c in ab):
        return None
    lo, hi = -0.99, 0.99
    for _ in range(40):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if sum(k * sgp.joint(mid, a, c) for k, a, c in ab) < both else (lo, mid)
    a_ = sum(r[x] for b in bands for r in b) / n
    b_ = sum(r[y] for b in bands for r in b) / n
    return {"r": round((lo + hi) / 2, 3), "rows": n, "a": round(a_, 3), "b": round(b_, 3), "both": round(both / n, 3)}


# Each leg the quarters and halves board asks, as the row's value it is read off: a winner (a tie loses) and the first
# touchdown as they are; a spread or a points line cut at its group's line nearest even money (the board's kinds:
# scan_kalshi.NFL_Q1_THREE, NFL_Q1_COVER, NFL_Q1_TOTAL, NFL_Q1_POINTS). The second half and a team's game props count overtime; the fourth quarter does not.
LEGS = {"q1win": ("q1m", "win"), "h1win": ("margin", "win"), "ftd": ("ftd", "as is"), "q1cov": ("q1m", "cut"),
        "h1cov": ("margin", "cut"), "h1tt": ("pts", "cut"), "q1tot": ("q1t", "cut"), "h1tot": ("ht", "cut"),
        **{f"q{k}win": (f"q{k}m", "win") for k in (2, 3, 4)}, **{f"q{k}cov": (f"q{k}m", "cut") for k in (2, 3, 4)},
        **{f"q{k}tot": (f"q{k}t", "cut") for k in (2, 3, 4)},
        "h2win": ("h2m", "win"), "h2cov": ("h2m", "cut"), "h2tot": ("h2t", "cut"), "h2tt": ("h2p", "cut"),
        "tt": ("fp", "cut"), "tds": ("tds", "cut"), "oyds": ("oyds", "cut"), "fgs": ("fgs", "cut")}
PERIODS = ("q1", "q2", "q3", "q4", "h1", "h2")
TEAM_KINDS = [f"{p}win" for p in PERIODS] + [f"{p}cov" for p in PERIODS] + ["ftd", "h1tt", "h2tt", "tt", "tds", "oyds", "fgs"]
GAME_KINDS = [f"{p}tot" for p in PERIODS]
POINTS = ("h1tt", "h2tt", "tt", "tds", "oyds", "fgs")   # a team's own line, Over or Under
# Every pair the board could ask: a team's two legs (not a period's winner with its own spread: one bet), and the game's
# totals with each other or with a team's points line. Fitted Over + Over; the board asks those at r 0.30 or more.
PAIRS = tuple((x, y) for i, x in enumerate(TEAM_KINDS) for y in TEAM_KINDS[i + 1:] if not (x[:2] == y[:2] and {x[2:], y[2:]} == {"win", "cov"})) + \
    tuple((x, y) for i, x in enumerate(GAME_KINDS) for y in GAME_KINDS[i + 1:]) + tuple((x, y) for x in GAME_KINDS for y in POINTS)


_LEG_CACHE, _GROUPS = {}, {}   # (a group, a kind) -> its legs; the rows -> their groups: across the pairs


def half_fit(rows: list[dict], x: str, y: str, tx: float = 0.5, ty: float = 0.5) -> dict | None:
    """A pair's r (see the top): groups of the closing spread and total; a spread or points leg cut at each group's
    half-point line nearest even money (tx, ty: nearest that chance of the Over instead); a winner (> 0: a tie loses)
    and the first touchdown as they are. x, y: LEGS' keys, or the row's own fields ("pts", "margin", "ftd")."""
    if id(rows) not in _GROUPS:
        groups = {}
        for r in rows:
            if r["tband"] is not None:
                groups.setdefault((r["band"], r["tband"]), []).append(r)
        _GROUPS[id(rows)] = (rows, groups)   # rows kept, so its id is not reused
    groups = _GROUPS[id(rows)][1]

    def legs(g, k, t):
        key = (id(g), k, t)
        if key not in _LEG_CACHE:
            _LEG_CACHE[key] = (g, _legs(g, k, t))   # g kept, so its id is not reused
        return _LEG_CACHE[key][1]

    def _legs(g, k, t):
        field, how = LEGS.get(k, (k, "as is" if k == "ftd" else "cut"))
        if how == "as is":
            return [bool(r[field]) for r in g]
        if how == "win":
            return [r[field] > 0 for r in g]
        v = [r[field] for r in g]
        line = min({int(u) - 0.5 for u in v} | {int(u) + 0.5 for u in v}, key=lambda L: abs(sum(u > L for u in v) / len(v) - t))
        return [u > line for u in v]
    ab, both, n = [], 0, 0
    for g in groups.values():
        if len(g) < 30:
            continue
        a_, b_ = legs(g, x, tx), legs(g, y, ty)
        pa, pb = sum(a_) / len(g), sum(b_) / len(g)
        if not (0 < pa < 1 and 0 < pb < 1):
            continue
        ab.append((len(g), pa, pb))
        both += sum(1 for i, j in zip(a_, b_) if i and j)
        n += len(g)
    if not ab:
        return None
    lo, hi = -0.99, 0.99
    for _ in range(40):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if sum(k * sgp.joint(mid, p, q) for k, p, q in ab) < both else (lo, mid)
    return {"r": round((lo + hi) / 2, 3), "rows": n, "groups": len(ab),
            "a": round(sum(k * p for k, p, _ in ab) / n, 4), "b": round(sum(k * q for k, _, q in ab) / n, 4)}


CUTS = (0.3, 0.4, 0.5, 0.6, 0.7)   # the board takes a spread or points leg from 30% to 70% (scan_kalshi.NFL_Q1_BAND)


def is_cut(k: str) -> bool:
    return LEGS.get(k, (k, "cut"))[1] == "cut"


def slopes(rows: list[dict], x: str, y: str) -> list[float] | None:
    """How a pair's r moves with where its spread or points legs are cut (Max, 12-8, on the audit's finding that first
    TD + 1H team total is 0.50 at a 14.5 line and 0.73 at 6.5: "Quarters - yes. Do it."). r is fitted with each such
    leg cut nearest 30, 40, 50, 60 and 70% Over, and r = r at even money + bx z(x) + by z(y) is fitted to those by least
    squares, z the normal quantile of the leg's Over chance (0 for a winner or the first touchdown, which have no
    line). On 2016-22 against 2023-26 this put the 74 pairs with a line within 1.5% of the joint hits, where the one r
    was 2.0% off (first TD + 1H team total 0.7% against 2.7%). [bx, by], or None for a pair with no line."""
    cx, cy = is_cut(x), is_cut(y)
    if not (cx or cy):
        return None
    pts = []
    for tx in CUTS if cx else (0.5,):
        for ty in CUTS if cy else (0.5,):
            f = half_fit(rows, x, y, tx, ty)
            if f and 0 < f["a"] < 1 and 0 < f["b"] < 1:
                pts.append(([1.0] + ([sgp.nppf(f["a"])] if cx else []) + ([sgp.nppf(f["b"])] if cy else []), f["r"]))
    k = len(pts[0][0]) if pts else 0
    if len(pts) < k + 2:
        return None
    # least squares: (X'X) beta = X'r, k of 2 or 3
    xtx = [[sum(p[0][i] * p[0][j] for p in pts) for j in range(k)] for i in range(k)]
    xtr = [sum(p[0][i] * p[1] for p in pts) for i in range(k)]
    for i in range(k):   # Gauss-Jordan
        piv = xtx[i][i] or 1e-12
        for j in range(k):
            if j != i:
                f_ = xtx[j][i] / piv
                xtx[j] = [u - f_ * v for u, v in zip(xtx[j], xtx[i])]
                xtr[j] -= f_ * xtr[i]
    beta = [xtr[i] / (xtx[i][i] or 1e-12) for i in range(k)]
    b = beta[1:]
    return [round(b.pop(0), 3) if cx else 0.0, round(b.pop(0), 3) if cy else 0.0]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seasons", type=int, nargs="+", default=None)
    ap.add_argument("--cache", default=None, help="directory to keep the nflverse downloads in")
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    now = dt.date.today()
    seasons = a.seasons or list(range(FIRST, (now.year if now.month >= 9 else now.year - 1) + 1))

    lines = {}
    for r in csv.DictReader(io.StringIO(fetch("schedules/games.csv", a.cache).decode("utf-8", "replace"))):
        lines[r["game_id"]] = (_f(r.get("spread_line")), _f(r.get("total_line")))   # spread_line: the home side's points favoured by
    games = []
    for s in seasons:
        got = games_of(s, a.cache)
        print(f"{s}: {len(got)} games", file=sys.stderr)
        games += got
    if len(games) < MIN_GAMES:
        sys.exit(f"Only {len(games)} games read from nflverse; refusing to overwrite the data file.")
    rows = rows_of(games, lines)

    main_fit = fit(rows)
    fits = {f"{x}+{y}": half_fit(rows, x, y) for x, y in PAIRS}
    gids = sorted({r["gid"] for r in rows})
    by_gid = {}
    for r in rows:
        by_gid.setdefault(r["gid"], []).append(r)
    rnd, boot = random.Random(7), []
    for _ in range(BOOT):
        f = fit([r for g in (rnd.choice(gids) for _ in gids) for r in by_gid[g]])
        if f:
            boot.append(f["r"])
    mean = sum(boot) / len(boot)
    se = (sum((b - mean) ** 2 for b in boot) / (len(boot) - 1)) ** 0.5

    def band_of(r):
        return "under 41" if r["tot"] is not None and r["tot"] < 41 else "41-44.5" if r["tot"] is not None and r["tot"] < 45 else "45-48.5" if r["tot"] is not None and r["tot"] < 49 else "49+"
    totals = {}
    for r in rows:
        totals.setdefault(band_of(r), []).append(r)
    by_band = {}
    for r in rows:
        by_band.setdefault(r["band"] * 3, []).append(r)
    out = {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "source": "nflverse-data (pbp, schedules)", "seasons": seasons, "games": len(games),
        "what": "r: a team wins the first quarter (a tie loses) with the same team scoring the game's first touchdown; fitted within 3-point bands of the team's closing spread",
        "r": main_fit["r"], "se": round(se, 3), "fit": main_fit,
        # every pair the 1Q / 1H board (scan_kalshi.nflq1_candidates) asks, each the same team's legs
        "pairs": {k: f["r"] for k, f in fits.items() if f},
        "pair_fits": fits,
        # r at the legs' own lines: r + bx z(x's Over chance) + by z(y's), the board's (scan_kalshi.q1_r)
        "slopes": {k: v for k, v in ((f"{x}+{y}", slopes(rows, x, y)) for x, y in PAIRS if fits.get(f"{x}+{y}")) if v},
        "q1_tie": round(sum(1 for g in games if g["h1"] == g["a1"]) / len(games), 3),
        "no_td": round(sum(1 for g in games if g["first"] is None) / len(games), 4),
        "other": {"win_other_first_td": fit(rows, "win", "oftd"), "tie_first_td": fit(rows, "tie", "ftd")},
        "by_total": {k: fit(v) for k, v in sorted(totals.items())},
        "by_spread": {f"{k:+d}": fit([dict(r, band=0) for r in v]) for k, v in sorted(by_band.items())},
        "by_season": {str(s): fit([r for r in rows if r["season"] == s]) for s in seasons if any(r["season"] == s for r in rows)},
    }
    write_json(a.out, out)
    print(f"r {out['r']:+.3f} (se {out['se']:.3f}) over {len(games)} games, {seasons[0]}-{seasons[-1]}; "
          f"first quarter tied {out['q1_tie']:.1%}, no touchdown {out['no_td']:.2%}")
    print(f"  win Q1 + the other team's first TD: {out['other']['win_other_first_td']['r']:+.3f}; tied Q1 + first TD: {out['other']['tie_first_td']['r']:+.3f}")
    print("  pairs at 0.30 or more: " + ", ".join(f"{k} {v:+.3f}" for k, v in sorted(out["pairs"].items(), key=lambda kv: -kv[1]) if v >= 0.3))
    for k, v in out["by_spread"].items():
        if v:
            print(f"  spread {k:>4s}: {v['rows']:5d} rows  wins Q1 {v['a']:.3f}  first TD {v['b']:.3f}  both {v['both']:.3f}  r {v['r']:+.3f}")
    for k, v in out["by_total"].items():
        if v:
            print(f"  total {k:>8s}: {v['rows']:5d} rows  r {v['r']:+.3f}")


if __name__ == "__main__":
    main()
