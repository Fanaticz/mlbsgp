#!/usr/bin/env python3
"""NFL players on opposite teams of one game: how one team's player's props
move with the other team's (a back's rushing yards with the other team's
receivers' catches and yards, two receivers' yards, the two QBs' passing
yards, the two lead backs' rushing yards).

  python3 scripts/nfl_opp_correlations.py              # last 10 seasons
  python3 scripts/nfl_opp_correlations.py --cache DIR  # keep the downloads

(Max, 12-6, Rachaad White 10+ rushing yards + Xavier Restrepo 2+ receptions,
WAS vs TEN, Novig 4.55x where Hard Rock, Fanatics and BetMGM had +210 to +215:
"How could we scan for this type of play". Novig's price was longer than the
two legs unrelated; the boards never asked a slip across the two teams.)

Same data as scripts/nfl_mate_correlations.py (nflverse weekly stats, roles by
targets or carries a game that season: R1 2 to 4 targets, R2 4 to 7, R3 7+;
B1 2 to 6 carries, B2 6 to 13, B3 13+; Q the team's QB that game, 15+
attempts). Two players on opposite teams meet once or twice a season, so a
pair can't be a group of its own as teammates are. Each player's leg is cut at
his own season's median instead (anytime TD at 1+), and the r is the one
Gaussian-copula r that reproduces how often both hit across every pair-game of
a cell, each game at the two players' own season hit rates.

Each cell is fitted twice:
  - `r_raw`: the stats as they are;
  - `r`: each stat with the closing spread (his team's side) and total taken
    out first (one slope per stat and role kind, fitted on the games' gaps
    from the player-season's own means). A leg's price already knows the
    spread and total, so this is the r a slip should be priced at.
The RB-with-receiver and back-with-back cells are also split by the back's
team's side of the closing spread (dog 3.5+, even, fav 3.5+), the game script
being the reason the two could move together.
"""
import argparse
import collections
import csv
import datetime as dt
import io
import math
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nfl_stack_correlations as S  # noqa: E402
import nfl_mate_correlations as M  # noqa: E402
from _write import write_json  # noqa: E402  keeps the old file when only the timestamp changed

QB_MIN_ATT = 15
MIN_GAMES = 800   # a cell with fewer pair-games gets no row
# (first player's kind, second's kind) -> (first's stat, second's stat); the two players are on opposite teams
STATS = {"BR": (("ryds", "rec"), ("ryds", "yds"), ("td", "td")),
         "RR": (("yds", "yds"), ("rec", "rec"), ("td", "td")),
         "QQ": (("pyds", "pyds"), ("ptd", "ptd")),
         "QB": (("pyds", "ryds"),),
         "QR": (("pyds", "yds"), ("pyds", "rec")),
         "BB": (("ryds", "ryds"),)}
SPLIT = ("BR", "BB")   # cells also fitted by the first player's team's side of the spread
LINE_AT = {"td": 0.5, "ptd": 1.5}   # a fixed line; every other stat at the player-season's median


def totals(cache):
    """{game id: closing total}."""
    out = {}
    for g in csv.DictReader(io.StringIO(S.fetch("schedules/games.csv", cache))):
        try:
            out[g["game_id"]] = float(g["total_line"])
        except (KeyError, ValueError):
            pass
    return out


def side(sp):
    return next(k for k, f in S.SIDES.items() if f(sp))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seasons", type=int, nargs="+", default=None, help="default: the last 10, through this one")
    ap.add_argument("--out", default=os.path.join("public", "data", "nfl_opp_correlations.json"))
    ap.add_argument("--cache", default=None, help="directory to keep the nflverse downloads in")
    a = ap.parse_args()
    today = dt.date.today()
    cur = today.year if today.month >= 9 else today.year - 1
    seasons = sorted(a.seasons or range(cur - 9, cur + 1))
    teams, lines = S.load(seasons, a.cache)
    if len(teams) < 500:
        sys.exit("Too few games from nflverse; refusing to overwrite the data file.")
    tl = totals(a.cache)

    # roles by the season's volume, as the teammates have them; Q is the game's QB
    tot = collections.defaultdict(lambda: [0, 0.0, 0.0])
    for players in teams.values():
        for p in players:
            t = tot[(p["id"], p["season"])]
            t[0] += 1
            t[1] += p["tgt"]
            t[2] += p["car"]
    games = collections.defaultdict(dict)   # game id -> team -> [(role, player)]
    for (gid, team), players in teams.items():
        if (gid, team) not in lines or gid not in tl:
            continue
        rows = []
        qbs = [p for p in players if p["pos"] == "QB" and p["att"] >= QB_MIN_ATT]
        if qbs:
            rows.append(("Q", max(qbs, key=lambda p: p["att"])))
        for p in players:
            t = tot[(p["id"], p["season"])]
            r = M.role_of(p["pos"], t[1] / t[0], t[2] / t[0])
            if r:
                rows.append((r, p))
        games[gid][team] = rows

    # each player-season's games, for the medians, the hit rates and the spread / total slopes
    feats = {}   # (game id, team) -> (spread from the team's side, closing total)
    for gid, by in games.items():
        for team in by:
            feats[(gid, team)] = (lines[(gid, team)]["sp"], tl[gid])
    seasonal = collections.defaultdict(list)   # (id, season) -> [(game id, team, player row)]
    for gid, by in games.items():
        for team, rows in by.items():
            for _, p in rows:
                seasonal[(p["id"], p["season"])].append((gid, team, p))
    kind_of = lambda p: "Q" if p["pos"] == "QB" else "B" if p["pos"] == "RB" else "R"   # noqa: E731

    # slopes: stat's gap from the player-season mean on the spread's and total's gaps, by stat and kind
    want = {(k, s) for ks, pairs in STATS.items() for i, k in enumerate(ks) for s in {pr[i] for pr in pairs}}
    slope = {}
    for k, s in sorted(want):
        X, Y = [], []
        for ps, rows in seasonal.items():
            rows = [r for r in rows if kind_of(r[2]) == k]
            if len(rows) < 4:
                continue
            ms = statistics.fmean(r[2][s] for r in rows)
            mf = [statistics.fmean(feats[(g, t)][j] for g, t, _ in rows) for j in (0, 1)]
            for g, t, p in rows:
                f = feats[(g, t)]
                X.append((f[0] - mf[0], f[1] - mf[1]))
                Y.append(p[s] - ms)
        sxx = sum(x * x for x, _ in X); syy = sum(y * y for _, y in X); sxy = sum(x * y for x, y in X)
        sxv = sum(x * v for (x, _), v in zip(X, Y)); syv = sum(y * v for (_, y), v in zip(X, Y))
        det = sxx * syy - sxy * sxy
        slope[(k, s)] = ((syy * sxv - sxy * syv) / det, (sxx * syv - sxy * sxv) / det) if det else (0.0, 0.0)
        print(f"  {k} {s:<5} per point of spread {slope[(k, s)][0]:+.3f}, of total {slope[(k, s)][1]:+.3f}", file=sys.stderr)

    # each player-game's hit, raw and with the lines taken out, and the player-season's hit rates
    hit = {}   # (adj, id, season, game id, stat) -> bool ; rate[(adj, id, season, stat)]
    rate = {}
    for (pid, season), rows in seasonal.items():
        if len(rows) < S.MIN_GROUP:
            continue
        k = kind_of(rows[0][2])
        for s in {s for kk, s in want if kk == k}:
            mf = [statistics.fmean(feats[(g, t)][j] for g, t, _ in rows) for j in (0, 1)]
            for adj in (False, True):
                b = slope[(k, s)] if adj else (0.0, 0.0)
                vals = [(g, p[s] - b[0] * (feats[(g, t)][0] - mf[0]) - b[1] * (feats[(g, t)][1] - mf[1])) for g, t, p in rows]
                if s in LINE_AT and not adj:
                    line = LINE_AT[s]
                elif s in LINE_AT:   # a touchdown taken off its lines: cut where the raw rate cuts
                    raw = sum(p[s] > LINE_AT[s] for _, _, p in rows) / len(rows)
                    line = sorted(v for _, v in vals)[max(0, min(len(vals) - 1, int(round((1 - raw) * len(vals))) - 1))]
                else:
                    line = statistics.median(v for _, v in vals)
                n = 0
                for g, v in vals:
                    h = v > line
                    hit[(adj, pid, season, g, s)] = h
                    n += h
                rate[(adj, pid, season, s)] = n / len(vals)

    # pair-games: each game, each first player on one team with each second player on the other
    cells = collections.defaultdict(list)   # (adj, ra, rb, sa, sb, band) -> [(pa, pb, both)]
    for gid, by in games.items():
        if len(by) != 2:
            continue
        (t1, r1), (t2, r2) = by.items()
        for (ta, rowsa), (tb, rowsb) in (((t1, r1), (t2, r2)), ((t2, r2), (t1, r1))):
            for ra, pa in rowsa:
                for rb, pb in rowsb:
                    pair = ra[0] + rb[0]
                    if pair not in STATS or (ra[0] == rb[0] and (ra, pa["id"]) > (rb, pb["id"])):
                        continue   # a same-kind pair once a game, the higher role first
                    band = side(lines[(gid, ta)]["sp"])
                    for sa, sb in STATS[pair]:
                        for adj in (False, True):
                            qa = rate.get((adj, pa["id"], pa["season"], sa))
                            qb = rate.get((adj, pb["id"], pb["season"], sb))
                            if qa is None or qb is None or not (0.08 <= qa <= 0.92 and 0.08 <= qb <= 0.92):
                                continue
                            both = hit[(adj, pa["id"], pa["season"], gid, sa)] and hit[(adj, pb["id"], pb["season"], gid, sb)]
                            key = (ra, rb) if ra[0] != rb[0] or ra >= rb else (rb, ra)
                            cells[(adj, key[0], key[1], sa, sb, "all")].append((qa, qb, both))
                            if pair in SPLIT:
                                cells[(adj, key[0], key[1], sa, sb, band)].append((qa, qb, both))

    def fit(obs):
        """The r whose joint chances, game by game at the two players' hit rates, add up to the games both hit."""
        cnt = collections.Counter((round(a, 2), round(b, 2)) for a, b, _ in obs)
        terms = [(k, a * b, S.ND.inv_cdf(a), S.ND.inv_cdf(b)) for (a, b), k in cnt.items()]
        both = sum(x for _, _, x in obs)
        expected = lambda r: sum(k * S.joint(r, x, y, ab) for k, ab, x, y in terms)   # noqa: E731
        lo, hi = -0.95, 0.95
        for _ in range(16):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if expected(mid) < both else (lo, mid)
        r = (lo + hi) / 2
        sl = (expected(r + 0.01) - expected(r - 0.01)) / 0.02
        var = sum(k * j * (1 - j) for k, ab, x, y in terms for j in [S.joint(r, x, y, ab)])
        n = len(obs)
        return {"r": round(r, 3), "se": round(math.sqrt(var) / sl, 3) if sl > 0 else None, "games": n,
                "both": round(both / n, 4), "unrelated": round(sum(k * ab for k, ab, _, _ in terms) / n, 4)}

    rows = []
    keys = sorted({k[1:] for k in cells}, key=lambda k: (k[0][0] + k[1][0], k[0], k[1], k[2], k[3], k[4] != "all", k[4]))
    for ra, rb, sa, sb, band in keys:
        raw, adj = cells.get((False, ra, rb, sa, sb, band), []), cells.get((True, ra, rb, sa, sb, band), [])
        if len(raw) < MIN_GAMES or len(adj) < MIN_GAMES:
            continue
        f, g = fit(raw), fit(adj)
        if f["se"] is None or g["se"] is None:
            continue
        rows.append({"a": ra, "b": rb, "sa": sa, "sb": sb, "side": band, "r": g["r"], "se": g["se"], "games": g["games"],
                     "both": g["both"], "unrelated": g["unrelated"], "r_raw": f["r"], "se_raw": f["se"]})
        print(f"  {ra}·{rb} {sa + '·' + sb:<10} {band:<5}{g['r']:>+7.3f} ±{g['se']:.3f} {g['games']:>6} games"
              f"   raw {f['r']:>+7.3f} ±{f['se']:.3f}")
    payload = {"generated_at": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
               "source": "nflverse-data (stats_player_week, schedules)", "seasons": seasons, "team_games": len(teams),
               "roles": {"R": "WR or TE by targets a game", "B": "RB by carries a game", "Q": "the team's QB that game, 15+ attempts",
                         "edges": M.EDGES},
               "pairs": "a on one team, b on the other, in one game; side is a's team's side of the closing spread",
               "method": "Gaussian-copula r: each leg cut at the player-season's median (TD at 1+, passing TD at 2+), "
                         "solved so the joint chances at each pair-game's two season hit rates add up to the games both hit. "
                         "r: the closing spread and total taken out of each stat first (pooled slopes by stat and role kind); "
                         "r_raw: the stats as they are",
               "slopes": {f"{k}.{s}": [round(v, 4) for v in b] for (k, s), b in slope.items()},
               "rows": rows}
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    write_json(a.out, payload, separators=(",", ":"))
    print(f"Wrote {a.out}: {len(rows)} rows, {seasons[0]}-{seasons[-1]}, {len(teams)} team-games")


if __name__ == "__main__":
    main()
