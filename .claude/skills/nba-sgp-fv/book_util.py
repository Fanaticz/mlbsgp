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


# A forced slip's implied leg: (the leg that is true whenever the other is, the other). k threes are 3k points
# (builds.threes_force); any receiving yards is a catch, so yards win 1+ receptions; completions are attempts, so
# completions over a line win attempts over that line or a lower one (builds.nfl_forced).
IMPLIED = (("pts", "tpm"), ("rec", "yds"), ("att", "cmp"))


def implied_leg(legs):
    """Which of a forced slip's legs the pass priced it without (its place in legs), told by the legs' stats: the
    points leg beside a threes leg, 1+ receptions beside his receiving yards, pass attempts beside completions.
    None where no two of its legs are such a pair. Only a row marked forced is asked."""
    stats = [L.get("stat") for L in legs]
    for implied, by in IMPLIED:
        if implied in stats and by in stats:
            return stats.index(implied)
    return None


def forced_again(c, old, new):
    """A forced slip's chance at its legs' new chances. One leg is true whenever another is (implied_leg: k threes are
    3k points, builds.threes_force; an NFL slip's 1+ receptions with his yards, attempts with as many completions,
    builds.nfl_forced), so the pass priced it without that leg. Two legs: the less likely of the two. Three:
    the other two legs' joint, at the r that gave the row's joint at their old chances (an NFL slip's never above its
    least likely leg, as its pass holds it: builds.nfl_three). Any other shape: moved with
    its legs, never above the least likely one. Every book's refresh moves one this way: Novig's (scan.refair) and,
    since 12-8, when they began asking these slips too (Max: "add that everywhere (3s)"), Kalshi's, Polymarket's and
    ProphetX's."""
    if len(new) == 2:
        return min(new)
    drop = implied_leg(c["legs"])
    rest = [n for n in range(len(c["legs"])) if n != drop]
    if len(new) == 3 and len(rest) == 2:
        lo, hi = -0.99, 0.99   # the r that gave this row's joint at the old chances
        for _ in range(30):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if sgp.joint(mid, old[rest[0]], old[rest[1]]) < c["j"] else (lo, mid)
        j = sgp.joint((lo + hi) / 2, new[rest[0]], new[rest[1]])
        return j if c["legs"][drop]["stat"] == "pts" else min(j, min(new))
    return min(c["j"] * math.prod(new) / math.prod(old), min(new))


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


# ---------------------------------------------------------------- how many slips, and in what order (12-8)
# Max, 12-8: "I want as many slips as possible on every board. I like more.", and to the recommendation, "do
# recommendation": one rule for the four books. The builders build every slip that clears the quality floors (no count
# a player, a pair, a leg or a game: rules.py's per, tri_per, per_pair, nhl_game_per, q1_per, game_per_leg are 0); one
# ranking puts them in order (rank_slips); each book asks down that list until its own budget is spent (rules.BUDGETS:
# Kalshi's and Polymarket's new combos by new_allowance and poly_new_allowance, ProphetX's and Novig NFL's passes by a
# TimeBox).

def top(xs, n):
    """The first n of xs, or all of them when n is 0 or None (a count rule at 0 is no cap)."""
    xs = list(xs)
    return xs[:n] if n else xs


def slip_kind(c, sport=""):
    """The kind a slip's EV is averaged under on its book: its NBA build (nba_builds.track: "pts3", "game", "pairs:u")
    where it has one, else its sport and its kind or shape ("nfl:stackline", "nhl:mates"), ":u" on an Under slip."""
    if c.get("build"):
        import nba_builds
        return nba_builds.track(c)
    k = c.get("shape") or c.get("kind") or "slip"
    return f"{sport}:{k}" + (":u" if c.get("under") else "")


def slip_lift(c):
    """A slip's chance over its legs' chances multiplied (how much the r adds): j x legs_x, else j over the product."""
    j = c.get("j") or 0
    if c.get("legs_x"):
        return j * c["legs_x"]
    prod = 1.0
    for L in c.get("legs") or []:
        prod *= L.get("p") or 1.0
    return j / max(1e-9, prod)


def rank_slips(cands, seen, kind=slip_kind):
    """Every book's one order for asking (Max, 12-8; nba_builds.rank's since 12-4, now every board's). seen: the book's
    record of what each slip last paid, {slip key: [when, EV, kind]} (nba_builds.load_ev). A slip in it ranks at its
    last EV; one never asked at its kind's average EV on this book (0 with no record, so a new kind comes ahead of a
    known loser); ties broken by lift over unrelated legs. Slips never asked take turns across kinds (each kind's best
    lift, then each one's second, ...), so a low-lift kind (the best players with a line) still comes up and earns a
    record. kind(c): the key its average is kept under (slip_kind). Returns the slips in that order (none dropped)."""
    seen = seen or {}
    by = {}
    for v in seen.values():
        by.setdefault(v[2], []).append(v[1])
    mean = {k: sum(v) / len(v) for k, v in by.items()}
    turn, n_new = {}, {}
    for c in sorted(cands, key=slip_lift, reverse=True):
        if c.get("key") not in seen:
            k = kind(c)
            turn[id(c)] = n_new.get(k, 0)
            n_new[k] = turn[id(c)] + 1

    def value(c):
        v = seen.get(c.get("key"))
        return (v[1], 0, slip_lift(c)) if v else (mean.get(kind(c), 0.0), -turn[id(c)], slip_lift(c))
    return sorted(cands, key=value, reverse=True)


def take(order, new_max=None, is_new=None, cap=0):
    """Down a ranked list (rank_slips) until the budget is spent: at most cap slips (0: all), of which at most new_max
    (None: no limit) are new to the book (is_new(c): its combo would be made by this ask). (kept, how many new)."""
    out, new = [], 0
    for c in order:
        if cap and len(out) >= cap:
            break
        if is_new is not None and is_new(c):
            if new_max is not None and new >= new_max:
                continue
            new += 1
        out.append(c)
    return out, new


def new_allowance(made, now, per_day, per_pass, week_cap, room=0):
    """Kalshi's new combos this pass may make (12-8): at most per_pass, at most per_day less what the key made in the
    last 24 hours, and never past week_cap less room in any 7 days (Kalshi's limit is a rolling week a key). made: the
    times (unix s) of the key's new combos."""
    day = sum(1 for t in made if 0 <= now - t < 86400)
    week = sum(1 for t in made if 0 <= now - t < 7 * 86400)
    return max(0, min(per_pass, per_day - day, week_cap - room - week))


def week_start(now):
    """Monday 00:00 UTC of the week `now` is in (unix s): where Polymarket's week of new combos starts."""
    import datetime as dt
    d = dt.datetime.fromtimestamp(now, dt.timezone.utc)
    return (d - dt.timedelta(days=d.weekday())).replace(hour=0, minute=0, second=0, microsecond=0).timestamp()


def poly_new_allowance(made, now, cap, room=0):
    """Polymarket's new combos this pass may make (12-8): what is left of the week's allowance (cap less room, less
    what was made since Monday 00:00 UTC before today) spread over the days left to Monday (today one of them, so
    about 400 a day at 3,000 less 200), less what was made today (UTC). made: the times of the account's new combos."""
    ws = week_start(now)
    day0 = ws + int((now - ws) // 86400) * 86400
    days_left = max(1, round((ws + 7 * 86400 - day0) / 86400))
    before = sum(1 for t in made if ws <= t < day0)
    today = sum(1 for t in made if day0 <= t <= now)
    left = cap - room - before
    per_day = -(-left // days_left) if left > 0 else 0
    return max(0, min(per_day - today, left - today))


class TimeBox:
    """A pass's time to ask (rules.BUDGETS' *_PASS_MIN): over() once `seconds` have gone by since it was made. None or
    0: never over. clock: the time (time.time; a check hands in its own)."""

    def __init__(self, seconds, clock=None):
        self.clock = clock or time.time
        self.seconds = seconds or 0
        self.start = self.clock()
        self.skipped = 0

    def over(self):
        return bool(self.seconds) and self.clock() - self.start >= self.seconds

    def left(self):
        return max(0.0, self.seconds - (self.clock() - self.start)) if self.seconds else float("inf")


def kind_of(sport):
    """The kind function rank_slips and nba_builds.save_ev share for a pass on `sport`: the NBA's builds, else
    slip_kind's sport and kind."""
    def kind(c):
        if c.get("build") or sport == "nba":
            import nba_builds
            return nba_builds.track(c)
        return slip_kind(c, sport)
    return kind
