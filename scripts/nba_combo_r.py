"""python3 scripts/nba_combo_r.py public/data/nba_game_boxes.json

Measure the NBA combos the scanners don't build, from the box scores (public/data/nba_game_boxes.json).

Each player's stats are standardized against his own games (his mean and sd), so r is how his game moves with the
other leg's, not who is better. "lift" is how often both legs hit at each player's median line, over how often
two unrelated legs would (the product of each leg's own hit rate). Only games of 20+ minutes count.
"""
import json
import math
import statistics as st
import sys
from collections import defaultdict

BOX = sys.argv[1]
G = json.load(open(BOX))
STATS = ("pts", "reb", "ast", "tpm")
IX = {"min": 1, "pts": 2, "reb": 3, "ast": 4, "tpm": 5}
MINS = 20
MIN_N = 15

# per player: list of (game, team, {stat: v})
games = defaultdict(list)
for gid, teams in G.items():
    for team, rows in teams.items():
        for r in rows:
            if r[1] >= MINS:
                games[r[0]].append((gid, team, {s: r[IX[s]] for s in STATS}))
prof = {}
for pid, gs in games.items():
    if len(gs) < 20:
        continue
    P = {}
    for s in STATS:
        v = [g[2][s] for g in gs]
        sd = st.pstdev(v)
        P[s] = (st.mean(v), sd, st.median(v))
    prof[pid] = P
# rotation players with real lines: 10+ points a game on average
rot = {p for p, P in prof.items() if P["pts"][0] >= 10}


def z(pid, s, v):
    m, sd, _ = prof[pid][s]
    return (v - m) / sd if sd > 0 else 0.0


def over(pid, s, v):
    """Over his median line: a line half a point above his median (rounded down), so more than the median."""
    return v >= math.floor(prof[pid][s][2]) + 1


def pearson(xs, ys):
    n = len(xs)
    if n < 3:
        return None
    mx, my = sum(xs) / n, sum(ys) / n
    sx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    sy = math.sqrt(sum((y - my) ** 2 for y in ys))
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / (sx * sy) if sx and sy else None


def report(name, pairs):
    """pairs: {key: [(za, zb, hit_a, hit_b)]}, a = leg A, b = leg B, sides already applied."""
    rs, lifts, n_all = [], [], 0
    za_all, zb_all, both, ha, hb = [], [], 0, 0, 0
    for k, obs in pairs.items():
        if len(obs) < MIN_N:
            continue
        r = pearson([o[0] for o in obs], [o[1] for o in obs])
        if r is not None:
            rs.append(r)
        for o in obs:
            za_all.append(o[0]); zb_all.append(o[1])
            both += o[2] and o[3]; ha += o[2]; hb += o[3]; n_all += 1
    if not rs:
        print(f"{name:52} no pairs with {MIN_N}+ games")
        return
    pooled = pearson(za_all, zb_all)
    lift = (both / n_all) / ((ha / n_all) * (hb / n_all)) if ha and hb else float("nan")
    share15 = sum(1 for r in rs if r >= 0.15) / len(rs)
    share25 = sum(1 for r in rs if r >= 0.25) / len(rs)
    print(f"{name:52} pairs {len(rs):4}  games {n_all:6}  pooled r {pooled:+.3f}  median r {st.median(rs):+.3f}  "
          f"r>=.15 {share15:4.0%}  r>=.25 {share25:4.0%}  lift {lift:.3f}")


def side(v, hit, sgn):
    return (v if sgn > 0 else -v), (hit if sgn > 0 else not hit)


print(f"box scores: {len(G)} games, {len(prof)} players with 20+ games of {MINS}+ min, {len(rot)} averaging 10+ pts\n")

# ---- A. one player, Under + Over (and Under + Under as the Overs' mirror) ----
print("A. One player, Under + Over")
for x, y in (("pts", "ast"), ("pts", "reb"), ("reb", "ast"), ("tpm", "reb"), ("tpm", "ast"), ("pts", "tpm")):
    for sx, sy, lab in ((+1, -1, f"{x} Over + {y} Under"), (-1, +1, f"{x} Under + {y} Over"), (-1, -1, f"{x} Under + {y} Under")):
        pairs = defaultdict(list)
        for pid in rot:
            for g in games[pid]:
                a, ha = side(z(pid, x, g[2][x]), over(pid, x, g[2][x]), sx)
                b, hb = side(z(pid, y, g[2][y]), over(pid, y, g[2][y]), sy)
                pairs[pid].append((a, b, ha, hb))
        report(lab, pairs)
    print()

# ---- B and C: two players in one game ----
by_game = defaultdict(list)   # gid -> [(pid, team, stats)]
for pid in rot:
    for gid, team, s in games[pid]:
        by_game[gid].append((pid, team, s))

SHAPES = [("pts", "pts"), ("ast", "pts"), ("ast", "tpm"), ("reb", "reb"), ("ast", "ast"), ("pts", "reb"), ("reb", "ast")]


def two_players(same_team, label):
    print(label)
    for x, y in SHAPES:
        for sx, sy in ((+1, +1), (+1, -1), (-1, +1), (-1, -1)):
            if x == y and (sx, sy) == (-1, +1):
                continue   # the same as (+1, -1) with the players swapped
            pairs = defaultdict(list)
            for gid, ps in by_game.items():
                for i, (pa, ta, sa) in enumerate(ps):
                    for j, (pb, tb, sb) in enumerate(ps):
                        if i == j or (ta == tb) != same_team:
                            continue
                        if x == y and pa > pb:
                            continue
                        a, ha = side(z(pa, x, sa[x]), over(pa, x, sa[x]), sx)
                        b, hb = side(z(pb, y, sb[y]), over(pb, y, sb[y]), sy)
                        pairs[(pa, pb)].append((a, b, ha, hb))
            name = f"A {x} {'Over' if sx > 0 else 'Under'} + B {y} {'Over' if sy > 0 else 'Under'}"
            report(name, pairs)
        print()


two_players(True, "B. Teammates (both 10+ ppg, both 20+ min)")
two_players(False, "C. Opponents (both 10+ ppg, both 20+ min)")
