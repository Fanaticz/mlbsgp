"""The book-neutral helpers every scanner shares (scan.py, scan_kalshi.py, scan_polymarket.py, scan_prophetx.py): maths,
parsing and time, with no book's API and nothing a scanner sets at run time. The first step of splitting
scan_kalshi.py, so the scanners read as one engine (12-8). Most were moved here from scan_kalshi.py as they were, body
and all; scan_kalshi imports every one back, so scan_kalshi.<name> (K.<name>, kal.<name>) still works everywhere.
Written here since: a leg's one fair value (depth_fair, line_fair) and the one ranking and each book's budget
(rank_slips, take, new_allowance, TimeBox).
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
import depth  # noqa: E402  a book's sides walked to $1,000, and its top (width)


# The league a player prop's stat is in, for the stats both leagues' books list two-way (an NHL stat: None).
PROP_LEAGUE = dict({s: "nba" for s in ("pts", "reb", "ast", "tpm", "pra", "pr", "pa", "ra")},
                   **{s: "nfl" for s in ("pyds", "ptd", "yds", "rec", "ryds", "rry", "att", "cmp", "car", "td", "long")})


def prop_league(stat):
    """"nba" or "nfl" for a prop's stat, else None."""
    return PROP_LEAGUE.get(stat)


def no_p(L):
    """The chance of a leg's other side (a No on its market): 1 - the Over, or the Under's own worst-case
    fair value off the same books where pick_leg kept one (L["no"], never above 1 - the Over)."""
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
    None where no two of its legs are such a pair. Only a row marked forced is asked. A leg marked "implied" is that
    leg whatever its stat: a game Over two team totals already win (scan.forced_total_slips, 12-15)."""
    for n, L in enumerate(legs):
        if L.get("implied"):
            return n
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
        # (a points leg, or a marked implied leg, is true whenever the others are: it holds nothing down)
        return j if c["legs"][drop]["stat"] == "pts" or c["legs"][drop].get("implied") else min(j, min(new))
    return min(c["j"] * math.prod(new) / math.prod(old), min(new))


# Builds the +700 cap leaves alone: a four-leg Usage swap (nba_builds "swap", Max 12-15) is +1,100 to +1,300 fair on
# every night, so the cap took the whole build out on Kalshi and ProphetX (his rule, 12-8: "no floor should ever take
# out a full build").
LONG_OK = ("swap",)


def long_ok(c):
    return c.get("build") in LONG_OK or c.get("kind") in LONG_OK


def cut_long(cs, max_fair):
    """The slips whose fair value is +max_fair or shorter (0 or None: all of them). Every NBA and NFL board of every
    book that asks for a price (Max, 12-2: "Cut down on +700 FVs"; 12-8, for Polymarket and ProphetX: "+700 works").
    A slip of a build in LONG_OK is kept whatever its price."""
    if not max_fair:
        return cs
    return [c for c in cs if long_ok(c) or c["j"] >= 100 / (max_fair + 100) - 1e-9]


# The first touchdown team's leg may be priced off an exchange's book up to this wide, where every other game line
# needs --kalshi-spread (5c). Max, 12-12, on the card "Let the first TD leg price off a book up to 8c wide?": "Yes, 8c
# for first TD only". On the evening of 12-12 Kalshi's first TD books sat 6 to 8c wide (CLE: 51.2 bid, 58.8 ask) and
# the 5c rule left the whole build with one game (his rule, 12-8: "no floor should ever take out a full build").
# Such a slip is marked rough (~), its leg's width being over --max-spread. 8c at first, then 10c the same evening
# (Max: "Let's change 1st TD to a 10c. I think these are good enough it'll be okay. Make sure their FV is calced that
# way": the pass, a ↻, a Bet and the minute's refresh all read the leg by this one number).
FTD_SPREAD = 0.10


def ftd_spread(kind, spread):
    """The widest exchange book a leg of this kind is priced off: FTD_SPREAD for the first TD, else `spread`."""
    return max(spread, FTD_SPREAD) if kind == "ftd" else spread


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
# quarters (builds.q1_price). The one kept on 12-8 was the tightest book, averaged with any within a cent of it. Since
# 12-9 it is the rule a prop is priced by (depth_fair, below: each tight book weighed by its size over its width).
# The one-minute refresh prices by it too (leg_refresh.price_line), so a leg reads the same on the pass as a minute later.
# ProphetX's since 12-24 (Max: "Let's add prophetX to FVs"), off its live feed alone (px_live.py): a ProphetX book whose size
# is not known is a price off a list, up to a minute old, and never counts (line_fair, scan.two_books).
LINE_BOOKS = ("novig", "kalshi", "polymarket", "prophetx")   # the books whose own book on a line prices it
EXCHANGES = ("kalshi", "polymarket", "prophetx")   # the exchanges beside Novig, in the order their books are summed (the same sum on every board)
THIN = 500     # an exchange book with under this on its thinner side (or not known) is thin
DEPTH = 500.0  # what is bid on a book's thinner side for it to count in full; under it, in proportion


def depth_fair(nv, ex, hold=None, thin_size=THIN):
    """(fair of the leg, fair of its other side, width, src, [names of the books counted]): the one fair value of a
    leg from the exchanges' books on it, a prop's or a game line's (Max, 12-9: "The FV should be the same way.
    Everywhere should but soccer. Liquidity levels. Etc."; until then a prop was this rule, scan.two_books, and a
    game line the tightest book averaged with any within a cent, line_fair). None with no book.

    nv: Novig's book where it is tight, (width, fair, fair of the other side, size on its thinner side or None: not
    known, counted in full), else None. ex: the exchanges' books that are tight, [(width, fair, other side, name,
    size)], each exchange once. hold: Novig's (bid, ask) on the leg at any width, or None.

    A thin exchange book (size under thin_size, or not known) counts beside Novig's or a deep exchange's book at its
    own weight, its size over DEPTH (Max, 12-9, picking "Count them, weighted by size": Marquette -31.5 on Polymarket,
    55 / 56 with 146 shares on the bid, was left out and the leg was Novig's alone); one whose size is not known is
    still left out there. Thin books alone: the tightest. The books that count are averaged by weight, each book's weight
    being its size (to DEPTH) over its width. src names a book with over 0.8 of the weight ("novig" where the
    exchanges have under 0.2), else "both"; the width is that book's, or the widest of those averaged. A thin
    exchange book pricing the leg alone is held inside Novig's bid and ask (hold) where it has them."""
    ex = sorted(ex, key=lambda e: EXCHANGES.index(e[3]) if e[3] in EXCHANGES else len(EXCHANGES))
    books = [nv[:3] + ("novig",)] if nv else []
    if not books and not ex:
        return None
    thin = lambda e: e[4] is None or e[4] < thin_size   # noqa: E731
    deep = [e for e in ex if not thin(e)]
    ex = [e for e in ex if e[4] is not None] if books or deep else [min(ex, key=lambda e: e[:3])]
    allb = books + [e[:4] for e in ex]
    names = [b[3] for b in allb]
    if len(allb) >= 2:
        ws = []
        if books:
            nq = nv[3]
            ws.append((1.0 if nq is None else min(nq, DEPTH) / DEPTH) / max(books[0][0], 0.005))
        ws += [min(e[4], DEPTH) / DEPTH / max(e[0], 0.005) for e in ex]
        wn = ws[0] if books else 0.0
        wx = sum(ws[1:] if books else ws)
        tot = wn + wx
        if tot > 0:
            fo = sum(w * b[1] for w, b in zip(ws, allb)) / tot
            fu = sum(w * b[2] for w, b in zip(ws, allb)) / tot
            if books and wx / tot < 0.2:
                width, src = books[0][0], "novig"
            else:
                top = next((i for i, w in enumerate(ws) if w / tot > 0.8 and allb[i][3] != "novig"), None)
                width, src = (allb[top][0], allb[top][3]) if top is not None else (max(allb)[0], "both")
            return fo, fu, width, src, names
    width, fo, fu, src = min(allb)
    if src != "novig" and thin(next(e for e in ex if e[3] == src)) and hold:
        # A thin exchange book pricing the leg alone is held inside Novig's own bid and ask there, however wide
        # (Max, 11-22: Stirtz 15+ points read 0.395 off a Kalshi book 38 / 41 minutes after it opened, Novig's
        # wider one on 14.5 offering it near 0.29; the slip showed +487, the books +815).
        bid, ask = hold
        if ask is not None and 0 < ask < 1:
            fo, fu = min(fo, ask), max(fu, 1 - ask)
        if bid is not None and 0 < bid < 1:
            fo, fu = max(fo, bid), min(fu, 1 - bid)
    return fo, fu, width, src, [src]


BOOKS_FAR = 0.15   # a "books" entry this far (in chance) from the exchanges' own fair is not counted: a wrong read
CURVE_PT_W = 0.01   # each point a rung is from the main line widens the curve's book by this (a far rung leans on it less)


def curve_book(c, line, over):
    """("curve", fair of the leg, width, size) of a rung off its game's main line (novig.curve_mark's m["_curve"]),
    moved to `line` along a normal curve of c["sd"]: the leg is the Over of `line` (over) or its Under. None without c.
    line_fair weighs it as a book (Max, 12-15: "Curve from the main line"), only where no book on the rung is deep."""
    if not c or not 0 < c.get("p", 0) < 1:
        return None
    try:
        d = float(line) - float(c["line"])
        p = sgp.ncdf(sgp.nppf(float(c["p"])) - d / float(c["sd"]))
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        return None
    if not 0 < p < 1:
        return None
    return ("curve", p if over else 1 - p, max(float(c.get("w") or 0), 0.005) + CURVE_PT_W * abs(d), c.get("qty"))


def line_fair(books, max_spread, ex_spread, names=None):
    """(fair of the leg, fair of its other side, width, src) of one side of a game line (a spread, total, team total
    or moneyline, a quarter's or half's too), or None where no book is tight on it. Every scanner and the refreshes
    price a game-line leg here and nowhere else, by the rule a prop is priced by (depth_fair).

    books: [(name, bid, ask) or (name, bid, ask, size)], each book's best bid and ask on the leg's own side (Novig's:
    the leg's own bid, and 1 - the other side's; an exchange's No: 1 - the Yes ask, 1 - the Yes bid) and what is on
    the thinner side of the two (None or left out: not known), in any order; None entries are skipped. Each is
    devigged worst case (sgp.devig_worst), each side its own. Novig's counts inside max_spread, an exchange's inside
    ex_spread; a book not in LINE_BOOKS, a ProphetX book with no size (a list's: px_live.py) or a second entry of one book doesn't count. A book that doesn't
    list the line is simply not in `books`: one book left is that book's price (Novig's alone on the Novig boards).
    src: the book's name, or "both" where two or more share the weight. names, a list, is given the names of the
    books counted.

    A "curve" entry (curve_book: ("curve", fair, width, size)) is the game's main line moved to the rung (an NBA alt
    total or team total; Max, 12-15: "Curve from the main line"). It counts beside the books, weighed as one by its
    size over its width, only where at least one book counts and none of them is deep (THIN or more on its thinner
    side): a thin rung leans on the main line, a deep book on the rung still carries it. It is never in names or src.

    A "books" entry (book_fv.book: ("books", fair, width, size)) is the sportsbooks' no-vig price on a college line
    (Max, 12-17: "for far our games, like CFB, its a good help for FV, where the liquidity might be low on PMs"). By
    the same rule as the curve: beside the books, weighed as one, only where at least one book counts and none is
    deep. Left out where it is more than BOOKS_FAR (0.15, in chance) from the exchanges' own fair: a wrong read
    (Pikkit has had a college game's teams the wrong way round). It is in names ("books"); src is "both" with it."""
    nv, ex, hold, seen, curve, sb = None, [], None, set(), None, None
    for b in books:
        if not b:
            continue
        if b[0] == "curve":
            curve = b
            continue
        if b[0] == "books":
            sb = b
            continue
        name, bid, ask = b[:3]
        size = b[3] if len(b) > 3 else None
        if name not in LINE_BOOKS or name in seen or bid is None or ask is None or (name == "prophetx" and size is None):
            continue
        seen.add(name)
        if name == "novig":
            hold = (bid, ask)
        lim = max_spread if name == "novig" else ex_spread
        # tight by the top of its book, priced off each side walked to $1,000 (depth.py; Max, 12-10)
        if 0 < bid < ask < 1 and depth.width(bid, ask) <= lim + 1e-9:
            f = (depth.width(bid, ask),) + tuple(sgp.devig_worst(ask, 1 - bid))
            if name == "novig":
                nv = f + (size,)
            else:
                ex.append(f + (name, size))
    if curve and (nv or ex) and curve[3] and not any(x is not None and x >= THIN for x in [nv[3] if nv else None] + [e[4] for e in ex]):
        ex = ex + [(curve[2], curve[1], 1 - curve[1], "curve", curve[3])]
    got = depth_fair(nv, ex, hold)
    if not got:
        return None
    if sb and sb[3] and not any(x is not None and x >= THIN for x in [nv[3] if nv else None] + [e[4] for e in ex if e[3] != "curve"]) \
            and abs(sb[1] - got[0]) <= BOOKS_FAR:
        got = depth_fair(nv, ex + [(sb[2], sb[1], 1 - sb[1], "books", sb[3])], hold) or got
    if names is not None:
        names[:] = [n for n in got[4] if n != "curve"]
    return got[:3] + ("both" if got[3] in ("curve", "books") else got[3],)


def line_no(bid, ask):
    """(bid, ask) of a market's No from its Yes bid and ask (None where either is None): line_fair's book on a No leg."""
    return (None, None) if bid is None or ask is None else depth.flip(bid, ask)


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
# (0.99), points + assists + threes 755 against 787 (0.96); 0.97 together. The joint is scaled by TRI_FIX, 0.96.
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


def rested(order, seen, n, every, under):
    """A pass's known losers, rested (12-16; rules.py KALSHI_REST_EV, KALSHI_REST_EVERY): of a ranked list, the slips
    asked this pass and how many were left out. A slip whose last EV on the book (seen: {key: [when, EV, kind]}) is
    `under` or worse is asked one pass in `every`: the passes it is asked on go by its key (crc32) and the pass's
    number n, so a third of them come up each pass and every one within `every` passes. A slip never asked, or last
    over `under`, is asked every pass. every under 2, or n None (not an Auto-scan pass): nothing rests."""
    if n is None or not every or every < 2:
        return list(order), 0
    import zlib
    out = [c for c in order
           if not ((seen.get(c.get("key")) or (0, 0))[1] <= under and (zlib.crc32(str(c.get("key")).encode()) + n) % every)]
    return out, len(order) - len(out)


def novig_rests(c, last, n, every, under, move, now_ms, keep_ms):
    """Whether a Novig Auto-scan pass leaves slip c out (12-22; rules.py NOVIG_REST_*): "rest", "moved" (it would have
    rested, but a leg's fair value moved) or "ask". last: its last ask, [ms, outcome ids, the legs' fair chances, the
    pass's number, EV] (scan.save_asked; fewer or None: ask). n: this pass's number, which goes up only when a pass runs
    to its end: a loser asked by a pass a redeploy cut off is not asked again by the pass that takes its place."""
    if n is None or not every or every < 2 or not last or len(last) < 5 or last[4] is None or last[4] > under:
        return "ask"
    legs = c["legs"]
    if now_ms - last[0] > keep_ms or list(last[1]) != [L["id"] for L in legs] or len(last[2]) != len(legs):
        return "ask"
    import zlib
    since = n - last[3]
    if since < 0 or since >= every or (since and (zlib.crc32(str(c.get("key")).encode()) + n) % every == 0):
        return "ask"
    if any(abs(L["p"] - p) >= move - 1e-9 for L, p in zip(legs, last[2])):
        return "moved"
    return "rest"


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


def poly_day_start(now):
    """When the day `now` is in began, for the pace of Polymarket's new combos (12-17): POLY_DAY_ET_H (6) o'clock in
    New York, not midnight UTC. Midnight UTC is 7 PM ET, in the middle of the slate: the evening's passes spent the
    next day's share, and the next morning's Fetch for that night's games could make none (Max, 12-17: "Why only 4
    scans for poly", "We still have a good bit of scans left"). Never before Monday 00:00 UTC, where the week begins."""
    import datetime as dt
    try:
        h = float(os.environ.get("POLY_DAY_ET_H") or 6)
    except ValueError:
        h = 6
    try:
        from zoneinfo import ZoneInfo
        tz = ZoneInfo("America/New_York")
    except Exception:   # no time-zone data on the machine: Eastern Standard Time
        tz = dt.timezone(dt.timedelta(hours=-5))
    d = dt.datetime.fromtimestamp(now, tz)
    start = d.replace(hour=0, minute=0, second=0, microsecond=0) + dt.timedelta(hours=h)
    if start > d:
        start -= dt.timedelta(days=1)
    return max(start.timestamp(), week_start(now))


def poly_new_allowance(made, now, cap, room=0):
    """Polymarket's new combos this pass may make (12-8): what is left of the week's allowance (cap less room, less
    what was made since Monday 00:00 UTC before today) spread over the days left to Monday (today one of them, so
    about 400 a day at 3,000 less 200), less what was made today. made: the times of the account's new combos.
    A day starts at 6 AM ET (poly_day_start, 12-17; midnight UTC before), so each night's slate has its own share.
    Sunday evening, from 7 PM ET to Monday's 6 AM, is the new week's first share."""
    ws = week_start(now)
    day0 = poly_day_start(now)
    days_left = max(1, math.ceil((ws + 7 * 86400 - day0) / 86400 - 1e-6))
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
