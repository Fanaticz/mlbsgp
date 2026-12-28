#!/usr/bin/env python3
"""A side of an exchange's book priced by its depth, not its top: the levels walked, best first, until LEG_DEPTH_USD
($1,000) is filled, and their prices averaged by the dollars at each (Max, 12-10, on Vulture's way of pricing an
exchange as a sharp: "look at multiple price levels until at least $1,000 in liquidity has been accumulated, and do
a weighted average price of those levels"; then "But a big wall sitting at under? We are counting that.").

Why: the top of a book is often a few dollars. Hunter Henry 23+ receiving yards on Novig, 12-10: the Yes $3,070 at
52.0, the No $10 at 48.5, $799 at 50.0 and $252 at 50.5. Off the top the Over read 52.0 / 48.5 (fair -107); walked to
$1,000 the No is 50.1, and the Over -104.

The dollars are what a taker would stake: a resting bid of q contracts at p on one side is q x (1 - p) dollars for a
taker on the other side, at 1 - p. A side with less than the fill in all is all of it. The contracts walked are
returned too: what book_util.depth_fair weighs a book by (its "size") is now the contracts behind the price it uses.

Every book is fed through here as the bids on each of its two sides (Kalshi's Yes and No bids, Novig's two outcomes'
bids, Polymarket's bids and its offers as No bids at 1 - the price). LEG_DEPTH_USD=0 prices off the top again
(the best level alone), as before 12-10.

The price is off the levels within LEG_DEPTH_NEAR (3c) of a side's best alone (Max, 12-22: "Yes, change walk to 3c"; 15c
until then). On 153 NBA props on Kalshi the night before, the Over's best bid was 50 contracts with the next orders well
under it, the Under's 300 with more close by: walked to $1,000 the Over's side slipped 4.5c and the Under's 1.8c, so an
Over's fair came out 1.4c under the middle of the market and most +EV plays were Unders. Within 3c it is 0.2c. The
contracts (a book's size: which books count, and their weight) are still the walk's within LEG_DEPTH_RANGE (15c).

No import here but os: the feeds (kalshi_live.py, poly_live.py, novig_live.py) and the scanners all load it.
"""
import functools
import os

FILL = 1000.0   # dollars walked on a side (LEG_DEPTH_USD)
RANGE = 0.15    # how far below a side's best price a level is still walked (LEG_DEPTH_RANGE)
NEAR = 0.03     # and how far for its price to count in the average (LEG_DEPTH_NEAR)


# Novig's qty is in cents of payout ("Minimum Currency Units", docs.novig.com), not contracts: Ja Morant 24.5 points +
# assists, 12-17, Over bid 0.54 with qty 4900 was the $22 Novig's page offered to take the Under at 46 (49 contracts x
# 0.46), and an Under bid with qty 1 its $0.00. Read as contracts until 12-17, so a Novig book counted as deep at $5
# and was "walked to $1,000" over $10. Every read of Novig's qty (novig.http_catalog, novig_live's orders and best
# bids) goes through novig_qty. NOVIG_QTY_UNIT=1 reads it as contracts again.
def novig_qty(q):
    """Novig's qty as contracts of $1 payout, or None."""
    try:
        return float(q) * float(os.environ.get("NOVIG_QTY_UNIT") or 0.01)
    except (TypeError, ValueError):
        return None


def fill():
    """The dollars a side is walked to; 0 is the top of the book alone."""
    try:
        v = float(os.environ.get("LEG_DEPTH_USD") if os.environ.get("LEG_DEPTH_USD") not in (None, "") else FILL)
        return v if v >= 0 else FILL
    except ValueError:
        return FILL


def reach():
    """How far below a side's best price its levels are walked, in dollars a contract (LEG_DEPTH_RANGE, 0.15); 0 or
    less: no limit. Why (12-10, Embiid U29.5 PRA read -107 off Polymarket alone, the market near 37.5): a book a few
    cents wide at its top with a few shares there and its next orders 30c and more away walked to $1,000 through them,
    both sides far out, and its fair came out near 50%. Those orders aren't the price the market is quoted at. The
    15c keeps Isaiah Joe's No (12.5c deep), the widest book Max priced by depth."""
    try:
        v = os.environ.get("LEG_DEPTH_RANGE")
        return RANGE if v in (None, "") else float(v)
    except ValueError:
        return RANGE


def near_reach():
    """How far below a side's best price a level still counts in the price walked, in dollars a contract
    (LEG_DEPTH_NEAR, 0.03); 0 or less: as far as reach(), as before 12-22."""
    try:
        v = os.environ.get("LEG_DEPTH_NEAR")
        return NEAR if v in (None, "") else float(v)
    except ValueError:
        return NEAR


def _near(rows, r=None):
    """The levels (best first) within reach() of the best (or within r)."""
    r = reach() if r is None else r
    if r <= 0 or not rows:
        return rows
    floor = rows[0][0] - r - 1e-9
    return [x for x in rows if x[0] >= floor]


def _rows(bids):
    """One side's bids as [(price, contracts)] best first, a price given more than once added up; None with none."""
    lv = {}
    for p, q in bids or ():
        try:
            p, q = float(p), float(q)
        except (TypeError, ValueError):
            continue
        if 0 < p < 1 and q > 0:
            lv[p] = lv.get(p, 0.0) + q
    return sorted(lv.items(), reverse=True) if lv else None


def _take(rows, near, usd):
    """walk() of a side already sorted (rows) and cut to its reach (near)."""
    if usd <= 0:
        return rows[0]
    got_usd = got_px = got_q = 0.0
    for p, q in near:
        per = 1 - p                      # a taker's stake a contract
        take = min(q, (usd - got_usd) / per)
        got_usd += take * per
        got_px += take * per * p
        got_q += take
        if got_usd >= usd - 1e-9:
            break
    return (got_px / got_usd if got_usd > 0 else near[0][0]), got_q


def _fill(rows, near, usd):
    """((price, contracts) as the walk gives them, the plain walk within reach()): the price off the levels within
    near_reach() of the best, the contracts off all of them within reach()."""
    w, r = _take(rows, near, usd), near_reach()
    if usd <= 0 or r <= 0 or near[-1][0] >= near[0][0] - r - 1e-9:
        return w, w
    return (_take(rows, _near(near, r), usd)[0], w[1]), w


def walk(bids, usd=None):
    """(price, contracts) of one side's resting bids walked best (highest) first until `usd` dollars of a taker's
    stake on the other side (contracts x (1 - price)) is filled: the prices of the bids within near_reach() (3c) of the
    best averaged by those dollars, and the contracts taken. bids: [(price, contracts)] in any order, a price given more than once added up. None where
    there is no bid. usd 0 (or LEG_DEPTH_USD=0): the best price and the contracts at it. Only the levels within
    reach() (15c) of the best are walked: a side with less than `usd` in that range is all of it, and its contracts
    are what is in that range (so a thin book stays thin to book_util.depth_fair, held inside Novig's bid and ask)."""
    usd = fill() if usd is None else usd
    rows = _rows(bids)
    if not rows:
        return None
    return rows[0] if usd <= 0 else _fill(rows, _near(rows), usd)[0]


def _side(bids, usd):
    """One side read once (12-19: the depth study's three more walks a side, each sorting the book again, were two
    thirds of a feed's and the refresh's work on a book): (its walk to `usd`, its top, its whole dollars within
    reach, its walks to each of STUDY), or None with no bid. Each the same number walk(), side_usd() and alts() give."""
    rows = _rows(bids)
    if not rows:
        return None
    near = _near(rows)
    got, plain = _fill(rows, near, usd)
    return (got, rows[0], round(sum(q * (1 - p) for p, q in near), 2),
            tuple((round(w[0], 4), round(w[1], 2)) for w in (plain if d == usd else _take(rows, near, d) for d in STUDY)))


def side_usd(bids):
    """The dollars a taker could stake against one side's resting bids, every level within reach() (15c) of the best,
    with no $1,000 stop: contracts x (1 - price), summed. For the play rating's liquidity line only (Max, 12-18: "Count
    deeper, the whole thing"); nothing is priced off it. None with no bid."""
    rows = _rows(bids)
    if not rows:
        return None
    return round(sum(q * (1 - p) for p, q in _near(rows)), 2)


def book_usd(a, b):
    """The thinner side's dollars of a book's two sides (side_usd of each), or None where either is not known."""
    return None if a is None or b is None else min(a, b)


def usd(x):
    """The whole-book dollars a bid carries (a Px off two_sided, a feed's row or Novig's levels), or None."""
    return getattr(x, "usd", None)


def levels_to(bids, usd=None):
    """The bids that walk() takes, best first, as [[price, contracts]] (the last cut to what is taken): what a feed
    writes to its file in place of the whole book."""
    usd = fill() if usd is None else usd
    lv = {}
    for p, q in bids or ():
        try:
            p, q = float(p), float(q)
        except (TypeError, ValueError):
            continue
        if 0 < p < 1 and q > 0:
            lv[p] = lv.get(p, 0.0) + q
    out, got = [], 0.0
    for p, q in (_near(sorted(lv.items(), reverse=True)) if usd > 0 else sorted(lv.items(), reverse=True)):
        out.append([p, q])
        got += q * (1 - p)
        if usd <= 0 or got >= usd - 1e-9:
            break
    return out


class Px(float):
    """A price walked to the fill, carrying the top of the book it came off as .top. Which books count on a leg (the
    5c rule: Max, "if Novig is within 5c it should be in the fair") is still read off the top of the book, where the
    market is quoted (width()); the fair value and its weight are off the walked prices. Arithmetic on a Px is a plain
    float, and so is a Px through JSON: the feeds write the top beside it (live_books.book makes it again)."""
    __slots__ = ("top", "usd", "alt")

    def __new__(cls, v, top=None, usd=None):
        x = float.__new__(cls, v)
        x.top = float(v) if top is None else float(top)
        x.usd = usd   # a bid's only: the dollars on the book's thinner side, the whole of it (side_usd), for the play rating
        x.alt = None  # the depth study's only (alts): this side walked to each of STUDY, nothing is priced off it
        return x


# The depth study (Max, 12-19: "Do you think the walk is to much? Just looking at the top", then "Sure" to keeping a
# record): each side also walked to these dollars (0: the top of the book and the contracts at it), kept beside the
# price a leg is really priced at so the fair at each depth can be set against the close and the result later
# (leg_refresh.study, scanDb's depth_study). Nothing is priced off them. Each is walked within reach() (15c), $1,000
# too: the price legs had until 12-22, beside the one they have now (near_reach, 3c).
STUDY = (0.0, 250.0, 500.0, 1000.0)


def alts(bids):
    """((price, contracts) of one side's bids walked to each of STUDY), or None with no bid."""
    rows = _rows(bids)
    if not rows:
        return None
    near = _near(rows)
    return tuple((round(w[0], 4), round(w[1], 2)) for w in (_take(rows, near, d) for d in STUDY))


def alt_inv(alt):
    """A side's alts turned round: the other side's price is 1 less each, the contracts the same. One not worked out
    yet (alt_later) stays so."""
    if callable(alt):
        return functools.partial(_inv_later, alt)
    return None if not alt else tuple((round(1 - p, 4), q) for p, q in alt)


def _inv_later(alt):
    return alt_inv(alt())


def alt_later(bids):
    """alts(bids), worked out only when asked for (alt_of). Novig's readers price every market of a league and the
    study wants the few thousand legs on the boards: worked out for all of them at once, the minute's leg refresh
    went from under 8 s to over 9 and the 5-second runs stopped (12-19). None with no levels."""
    return functools.partial(alts, bids) if bids else None


def alt_of(px):
    """A price's alts, worked out now where they were put off (alt_later), or None."""
    a = getattr(px, "alt", None)
    try:
        return a() if callable(a) else a
    except Exception:  # noqa: BLE001  the study only
        return None


def with_alt(px, alt):
    """px (a Px) carrying alt; returns it."""
    try:
        px.alt = alt
    except AttributeError:
        pass
    return px


def top(x):
    """The top of the book a price came off (a Px), or the price itself."""
    return getattr(x, "top", x)


def width(bid, ask):
    """The width a book is judged tight by: its top ask less its top bid (each side's best price, where bid and ask
    are Px walked to the fill), else ask - bid. A crossed top (the best bid over the best ask) is over 1, so no width
    rule takes it."""
    return no_cross(top(ask) - top(bid))


def no_cross(w):
    """A book's width off its top, where one under zero is over 1: too wide for every rule. Two orders that cross are
    filled against each other, so a crossed book is one read half changed, or an order long gone (12-28, Max: "Fix the
    other 3 things"). Its width under zero passed the 5c rule and was weighed as half a cent, the most a book can be: Kalshi
    48 / 45 with 400 moved a leg from 0.40 to 0.49. Only a book with levels got this far; one read by its top alone
    was dropped for bid < ask already. A locked one (width 0) counts as before."""
    return w if w >= -1e-9 else 1 - w


def two_sided(yes_bids, no_bids, usd=None):
    """(Yes bid, Yes ask, size) of a market off both sides' bids, each walked to `usd`: the Yes bid is the Yes bids'
    price, the Yes ask 1 less the No bids' price, size the fewer contracts of the two walks. 0.0 / 1.0 where a side
    is empty, size then None (the shape every feed and scanner reads a book in). bid and ask are Px: each carries the
    best price on its side as .top."""
    usd = fill() if usd is None else usd
    y, n = _side(yes_bids, usd), _side(no_bids, usd)
    bid = Px(round(y[0][0], 4), y[1][0], book_usd(y[2], n[2] if n else None)) if y else Px(0.0)
    ask = Px(round(1 - n[0][0], 4), round(1 - n[1][0], 4)) if n else Px(1.0)
    if y and n:   # (the depth study's: each side at STUDY's dollars)
        bid.alt, ask.alt = y[3], alt_inv(n[3])
    return bid, ask, (min(y[0][1], n[0][1]) if y and n else None)


def row(q):
    """[bid, ask, size, top bid, top ask, dollars] of a (Px bid, Px ask, size), for a feed's file (plain numbers).
    dollars: the thinner side's, the whole book within reach (side_usd; None where not known)."""
    # (last: the depth study's alts of the bid and the ask, [[price, contracts] x STUDY] each, or None)
    ba, aa = alt_of(q[0]), alt_of(q[1])
    return [float(q[0]), float(q[1]), q[2], top(q[0]), top(q[1]), usd(q[0]), [list(map(list, ba)), list(map(list, aa))] if ba and aa else None]


def poly(md, dust):
    """(bid, ask, size) of a Polymarket market-data message or REST book ({"bids", "offers": [{"px": {"value"},
    "qty"}]}), every order under `dust` shares left out (scan_polymarket.DUST): the bids walked as Yes bids, the
    offers as No bids at 1 - their price (two_sided)."""
    def rows(side):
        out = []
        for x in side or []:
            try:
                p, q = float(x["px"]["value"]), float(x["qty"])
            except (ValueError, KeyError, TypeError):
                continue
            if q >= dust and 0 < p < 1:
                out.append((p, q))
        return out
    return two_sided(rows(md.get("bids")), [(1 - p, q) for p, q in rows(md.get("offers"))])


def flip(bid, ask):
    """(bid, ask) of the other side of a market (its No from its Yes), each keeping its top turned round too."""
    return (with_alt(Px(round(1 - float(ask), 4), 1 - top(ask), usd(bid)), alt_inv(getattr(ask, "alt", None))),
            with_alt(Px(round(1 - float(bid), 4), 1 - top(bid)), alt_inv(getattr(bid, "alt", None))))
