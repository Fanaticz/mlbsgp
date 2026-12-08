"""The book-neutral helpers every scanner shares (scan.py, scan_kalshi.py, scan_polymarket.py, scan_prophetx.py): maths,
parsing and time, with no book's API and nothing a scanner sets at run time. The first step of splitting
scan_kalshi.py, so the scanners read as one engine (12-8). Each was moved here from scan_kalshi.py as it was, body
and all; scan_kalshi imports every one back, so scan_kalshi.<name> (K.<name>, kal.<name>) still works everywhere.
Nothing here reads a hook Polymarket's or ProphetX's book replaces (book.HOOKS: kalshi_props, book_of_ev, ...)."""
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import novig  # noqa: E402  ALL_TYPES (is_line)
import price  # noqa: E402  interp, STOCKS
import sgp  # noqa: E402  joint (implied_r)


def no_p(L):
    """The chance of a leg's other side (a No on its market): 1 - the Over, or the lower chance pick_leg
    kept for it where the sportsbooks and the exchanges were far apart on the line (L["no"])."""
    return L["no"] if L.get("no") is not None else 1 - L["p"]


# A stat with a combined stat it is part of, or two combined stats that share a part (Max, 11-28:
# points with points + rebounds + assists; then every such pairing, for every player). Kalshi
# combines them, Novig refuses. Points, rebounds and assists are three counts with the spreads and
# correlations four seasons of games show (scripts/nba_nested_check.py: each about the player's
# average of his last 15 games at 20+ minutes); any two sums of them then move together at
# the r those give, and the slip's chance is the usual copula joint at that r.
NEST_PARTS = {"pts": ("pts",), "reb": ("reb",), "ast": ("ast",), "pra": ("pts", "reb", "ast"),
              "pr": ("pts", "reb"), "pa": ("pts", "ast"), "ra": ("reb", "ast")}


NEST_SD = {"pts": [(4.4, 4.3), (6.9, 4.8), (9.6, 5.5), (12.4, 6.1), (15.4, 6.8), (18.4, 7.3), (21.8, 7.8), (25.7, 8.3), (30.5, 8.4)],
           "reb": [(1.7, 1.65), (2.6, 1.85), (3.5, 2.1), (4.4, 2.4), (5.4, 2.6), (6.8, 3.0), (8.9, 3.4), (11.2, 3.8), (13.8, 4.2)],
           "ast": [(0.8, 1.25), (1.5, 1.4), (2.4, 1.75), (3.4, 2.1), (4.5, 2.4), (5.4, 2.6), (6.7, 2.8), (8.8, 3.25), (11.0, 3.7)]}
NEST_RHO = {("pts", "reb"): 0.19, ("pts", "ast"): 0.09, ("reb", "ast"): 0.14}


# His own games on top of the league's (Max, 11-29: add the player's own points, rebounds and
# assists instead of the league average). His spread of each stat and his three correlations,
# measured as the league's are (each game against his average of his previous 15 at 20+ minutes),
# count for n / (n + k) of the number and the league's for the rest: a spread settles in fewer
# games than a correlation, so its k is smaller. On four seasons (scripts/nba_nested_check.py) the
# league's numbers alone missed by about a point of chance on players whose own r sits away from
# it; his own unblended did worse than the league's. Under NEST_OWN_MIN games, the league's alone.
NEST_OWN_MIN = 30
NEST_OWN_K = {"sd": 75, "rho": 200}


def nest_devs(games):
    """[(pts, reb, ast) each less his average of his previous 15 games at 20+
    minutes] from his game log ([{"d", "min", "pts", "reb", "ast"}, ...])."""
    h, out = [], []
    for g in sorted(games, key=lambda g: g["d"]):
        if (g.get("min") or 0) < 20:
            continue
        v = tuple(g[k] for k in ("pts", "reb", "ast"))
        if len(h) >= 15:
            out.append(tuple(v[i] - sum(x[i] for x in h[-15:]) / 15 for i in range(3)))
        h.append(v)
    return out


def nest_own(devs):
    """(games, {stat: his spread}, {(stat, stat): his r}) from nest_devs, or
    None under NEST_OWN_MIN games."""
    n = len(devs)
    if n < NEST_OWN_MIN:
        return None
    mu = [sum(d[i] for d in devs) / n for i in range(3)]
    cov = lambda i, j: sum((d[i] - mu[i]) * (d[j] - mu[j]) for d in devs) / n   # noqa: E731
    sd = [math.sqrt(cov(i, i)) for i in range(3)]
    ks = ("pts", "reb", "ast")
    return (n, dict(zip(ks, sd)),
            {(ks[i], ks[j]): cov(i, j) / (sd[i] * sd[j]) if sd[i] and sd[j] else None for i in range(3) for j in range(i + 1, 3)})


def nest_r(a, b, mean, own=None):
    """The r between two stats built from points, rebounds and assists
    (NEST_PARTS), for a player with these averages ({"pts", "reb", "ast"}).
    own (nest_own) blends his own spreads and correlations into the league's."""
    sd = {k: price.interp(NEST_SD[k], mean[k]) for k in NEST_SD}
    rho = dict(NEST_RHO)
    if own:
        n, osd, orho = own
        sd = {k: v + n / (n + NEST_OWN_K["sd"]) * (osd[k] - v) for k, v in sd.items()}
        rho = {k: v if orho.get(k) is None else v + n / (n + NEST_OWN_K["rho"]) * (orho[k] - v) for k, v in rho.items()}

    def cov(x, y):
        return sd[x] ** 2 if x == y else (rho[(x, y)] if (x, y) in rho else rho[(y, x)]) * sd[x] * sd[y]
    var = lambda s_: sum(cov(x, y) for x in NEST_PARTS[s_] for y in NEST_PARTS[s_])   # noqa: E731
    return sum(cov(x, y) for x in NEST_PARTS[a] for y in NEST_PARTS[b]) / math.sqrt(var(a) * var(b))


def implied_r(j, a, b):
    """The copula r that gives two legs at a and b the joint j."""
    lo, hi = -0.999, 0.999
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if sgp.joint(mid, a, b) < j else (lo, mid)
    return (lo + hi) / 2


def cut_long(cs, max_fair):
    """The slips whose fair value is +max_fair or shorter (0 or None: all of them). Every NBA and NFL board of every
    book that asks for a price (Max, 12-2: "Cut down on +700 FVs"; 12-8, for Polymarket and ProphetX: "+700 works")."""
    if not max_fair:
        return cs
    return [c for c in cs if c["j"] >= 100 / (max_fair + 100) - 1e-9]


def shard_game(c):
    """A slip's game, the same on every board and book: its start (ms) and its game's id (a Kalshi event ticker
    without its series, KXNBAPTS-25DEC03LALBOS -> 25DEC03LALBOS; a Polymarket game's slug)."""
    ev = str(c.get("event") or next((L.get("event") for L in c.get("legs") or [] if L.get("event")), "") or "")
    if ev.upper().startswith("KX") and "-" in ev:
        ev = ev.split("-", 1)[1]
    return f"{int(c.get('starts') or 0)}|{ev or c.get('id') or c.get('player') or ''}"


def is_line(L):
    """A game-line leg (not a player's prop): what line_books reads."""
    return L.get("stat") not in novig.ALL_TYPES and L.get("stat") != "dd" and L.get("stat") not in price.STOCKS


# A game line's fair value: one rule for every sport, board and book (Max, 12-8: "make one. yes", "One app. One rule",
# "Not more patchwork"). Before it there were four: Novig's book alone (the Novig NFL, NHL and college boards), the
# tighter of Novig's and the board's own exchange's (builds.nfl_games, nhl_games, nbaline_candidates and the ↻ in
# scan_kalshi.line_books), the NBA blend (game_lines.book_fair: Novig's book, else Kalshi's, Polymarket's and
# ProphetX's averaged by 1 / width and held inside Novig's bid and ask), and the two exchanges averaged on the NFL
# quarters (builds.q1_price). The one kept is the rule the one-minute refresh already put on every NBA and NFL line
# (leg_refresh.price_line), so a leg reads the same on the pass as a minute later.
LINE_BOOKS = ("novig", "kalshi", "polymarket")   # the books whose own book on a line prices it; ProphetX's never does (as on a prop)
LINE_NEAR = 0.01   # books within a cent of the tightest in width are averaged with it


def line_fair(books, max_spread, ex_spread, names=None):
    """(fair of the leg, fair of its other side, width, src) of one side of a game line (a spread, total, team total
    or moneyline, a quarter's or half's too), or None where no book is tight on it. Every scanner and the refreshes
    price a game-line leg here and nowhere else.

    books: [(name, bid, ask)], each book's best bid and ask on the leg's own side (Novig's: the leg's own bid, and 1 -
    the other side's; an exchange's No: 1 - the Yes ask, 1 - the Yes bid), in any order; None entries are skipped.
    Each is devigged worst case (sgp.devig_worst), each side its own. Novig's counts inside max_spread, an exchange's
    inside ex_spread; a book not in LINE_BOOKS (ProphetX) or a second entry of one book doesn't count. The tightest
    book prices the leg, averaged with every other within LINE_NEAR (a cent) of its width. A book that doesn't list
    the line is simply not in `books`: one book left is that book's price (Novig's alone on the Novig boards).
    src: the book's name, or "both" where two or more are averaged; width the widest of those averaged. names, a
    list, is given the names of the books averaged."""
    got, seen = [], set()
    for b in books:
        if not b:
            continue
        name, bid, ask = b
        if name not in LINE_BOOKS or name in seen or bid is None or ask is None:
            continue
        seen.add(name)
        lim = max_spread if name == "novig" else ex_spread
        if 0 < bid < ask < 1 and ask - bid <= lim + 1e-9:
            got.append((ask - bid,) + tuple(sgp.devig_worst(ask, 1 - bid)) + (name,))
    if not got:
        return None
    w = min(g[0] for g in got)
    near = [g for g in got if g[0] - w <= LINE_NEAR + 1e-9]
    if names is not None:
        names[:] = [g[3] for g in near]
    if len(near) == 1:
        return near[0][1], near[0][2], near[0][0], near[0][3]
    return (sum(g[1] for g in near) / len(near), sum(g[2] for g in near) / len(near), max(g[0] for g in near), "both")


def line_no(bid, ask):
    """(bid, ask) of a market's No from its Yes bid and ask (None where either is None): line_fair's book on a No leg."""
    return (None, None) if bid is None or ask is None else (1 - ask, 1 - bid)


def under_way(c):
    """Is the row's game past its start ("starts", epoch ms)? A row with none is not held back."""
    try:
        return bool(c.get("starts")) and float(c["starts"]) <= time.time() * 1000
    except (TypeError, ValueError):
        return False


# The helpers below were each written twice, once in scan.py (Novig's builders) and once in builds.py (the builders
# Kalshi, Polymarket and ProphetX run), the same body in both. One copy here since 12-8; scan and builds import it back,
# so scan.<name> and builds.<name> (scan_kalshi.<name>) still work.

# Three legs hit together a little less often than the three pair r's say. 56 players averaging
# 19+ points, three seasons, each season cut at his own median lines (11-21): points + rebounds
# + assists 672 hits against 708 modelled (0.95), points + rebounds + threes 811 against 821
# (0.99), points + assists + threes 755 against 787 (0.96); 0.97 together. The joint is scaled by this.
# Every board's NBA three legs (builds.candidates, nba_unders; scan.triples, star_triples): the same slip reads the
# same on every board.
TRI_FIX = 0.96


def nfl_vol(d):
    """vol(player, "tgt_mean" | "car_mean"): this season's once he has three games in it, as scan.nfl_slate has it."""
    cur = str(max(d["seasons"]))

    def vol(p, k):
        if k == "car_mean" and p.get("car_game") is not None:
            return p["car_game"]   # his attempts or yards line on Novig for this game (scan.with_carries)
        s = (p.get("by_season") or {}).get(cur) or {}
        return (s if s.get("games", 0) >= 3 else p).get(k)
    return vol


def nhl_role(T, p, stat, line, ev, strike):
    """The role r of a skater's leg with a game line (nhl_line_correlations.json's "game" rows, T): his position,
    stat and line, the line's event and strike, by his ice time. None where the data has no such row. Novig's NHL
    lines (scan.nhl_line_candidates) and Kalshi's (builds.nhlline_candidates)."""
    for e in T["game"]:
        if (e["grp"] == p["grp"] and e["stat"] == stat and e["line"] == line and e["ev"] == ev and e["strike"] == strike
                and e["min"] <= p["toi_mean"] and (e["max"] is None or p["toi_mean"] < e["max"])):
            return e["r"]
    return None
