#!/usr/bin/env python3
"""NBA game lines on every exchange: a game-line leg's fair value from Kalshi's and Polymarket's books beside Novig's
(book_util.line_fair, the one rule). Until 12-9 that was blended with the sportsbooks' (Pikkit's books and Pinnacle);
Max, 12-9: "The 2 lines should always use poly and Kalshi and Novig. If Novig doesn't have it, use other 2 only. Only
FV we use pinny for is soccer". No sportsbook is read for a price here; --cover still lists whether Pinnacle posts a line.

  python3 game_lines.py            # tonight's lines on each exchange, by game
  python3 game_lines.py --cover    # each Novig game line: which books have it; every book's market the key can't read

Why (Max, 12-4: "We don't have to just use pinny now for FVs. We have Pikkit linked. And all the PMs"): the NBA
Team board priced a game-line leg off Novig's book, else Pinnacle's no-vig price on the same line. Novig's team
total books run about 13c wide, so most team totals were Pinnacle's alone.

The exchanges' side of a leg: the one rule every game line on every board is priced by (book_util.line_fair; Max,
12-8: "One app. One rule"): Novig's book within --max-spread (4c), Kalshi's, Polymarket's and (since 12-24)
ProphetX's on the same line within PM_SPREAD, each devigged worst case; each tight one weighed by its size over its
width, as a prop. ProphetX's is its live feed's book (px_live.py), never the price on its list.

A leg no exchange prices has no fair value (until 12-9 it was the sportsbooks' average alone).

A line is matched on its kind, its team and its number: one key for every book's wording, line_key.json (Max, 12-4:
"we need a key to match all books wording so we make sure we get all the lines and SGPs in"). It names each book's
markets (Novig's TEAM_TOTAL, Kalshi's KXNBATEAMTOTAL, Polymarket's basketball_team_total_points, ProphetX's
team_total_points, Pinnacle's team_total, the words Pikkit's books use) and every code and name a book has used for
each team. --cover lists anything a book posts that the key has no kind or team for. Kinds, as the NFL readers name them: "tt" (a team's total;
Yes the Over), "over" (the game total; Yes the Over), "cover" (team wins by over the line: "SAS -8.5"; its No is
"DAL +8.5"), "win" (team wins), "h1cover", "h1over"; the first quarter's "q1cover", "q1over" (Kalshi's, and Polymarket's since 12-20). Winners of a period
(Max, 12-8: "add it"): "h1ml", Novig's and ProphetX's two-way first-half moneyline (a tie is no bet), and "h1win",
"q1win", Kalshi's and Polymarket's three-way first-half and first-quarter winners (a tie loses: its Yes is the team winning, and
only its Yes is a leg). Polymarket's quarters and first-half winner are not read (no new kinds of slip there).
"""
import argparse
import concurrent.futures
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import sgp  # noqa: E402
from book_util import line_fair, line_no  # noqa: E402  a game line's fair value: the one rule
import rules  # noqa: E402  the slip rules every book shares (rules.py)
import depth  # noqa: E402  a book's sides walked to $1,000, and its top (width; 12-10)

KEY = json.load(open(os.path.join(HERE, "line_key.json")))
PM_SPREAD = rules.get(None, None, "book_spread")   # 0.05: widest prediction-market book a leg is read from (rules.py; scan.KALSHI["spread"])
SAME_MS = 12 * 3600 * 1000
PM = ("kalshi", "polymarket", "prophetx")
PRICED = ("kalshi", "polymarket", "prophetx")   # the exchanges whose book prices a line (book_util.LINE_BOOKS, less Novig).
#                                    ProphetX's since 12-24, off its live feed alone (px_live.py): with the feed down its lines are not read
ERRORS = {}          # book -> why it was not read this run (shown in the board's log)


def code(words, two=None):
    """The key's code of a team from any book's words for it ("SA", "Spurs", "San Antonio Spurs", "SAS"), or None.
    two: the game's two codes, where the words are a market's or a pick's (the one of the two they name). Nicknames
    first, then the other names and codes, then the city (two LA teams: their nicknames tell them apart)."""
    w = " " + " ".join(str(words or "").replace("-", " ").split()).lower() + " "
    pool = {c: KEY["teams"][c] for c in (two or KEY["teams"]) if c in KEY["teams"]}
    for names in (lambda c, t: [t["nick"]], lambda c, t: t["also"] + [c], lambda c, t: [t["city"]]):
        hit = [c for c, t in pool.items() if any(f" {n.lower().replace('-', ' ')} " in w for n in names(c, t))]
        if len(hit) == 1:
            return hit[0]
    return None


def key_str(key):
    """The server's (and Pikkit's) name of a line: ("tt", "DAL", 108.5) -> "tt|DAL|108.5"."""
    k, t, ln = key
    return f"{k}|{t or ''}|{float(ln):g}"


# The sports an exchange's game lines are read for beside NBA's (feed_lines). Polymarket's NHL game lines have no
# reader here (scan_polymarket.nfl_line_rows knows the NBA's and NFL's markets).
LEAGUES = {b: ("nba", "nfl", "nhl") for b in PRICED}


def _coded(games, codes):
    """games with each row's team code read through codes ({"WAS": "WSH"}): Novig's own, which the games are matched on."""
    for g in games.values():
        for rows in g.values():
            for r in rows if isinstance(rows, list) else ():
                if r.get("team"):
                    r["team"] = codes.get(r["team"], r["team"])
    return games


def _read(book, before, league="nba"):
    """{game: {"starts", kind: [row]}} of one exchange's game lines in a league (NBA's unless said), or {} (ERRORS
    says why)."""
    a = argparse.Namespace(before=before)
    try:
        if book == "kalshi":
            import scan_kalshi as K
            if league == "nfl":
                return K.kalshi_game_rows(a)
            if league == "nhl":
                import builds
                return K.kalshi_game_rows(a, builds.NHL_FEED_SERIES, {})   # (the team totals too: 12-17)
            return K.kalshi_game_rows(a, K.NBA_GAME_SERIES, {})
        if book == "polymarket":
            import scan_polymarket as P
            return P.nfl_line_rows(a, ids_only=True, league=league)
        import scan_prophetx as X
        if league == "nfl":
            import builds
            return _coded(X.px_nfl_games(a), builds.NFL_Q1_CODE)
        return X.px_nhl_games(a) if league == "nhl" else X.px_nba_games(a)
    except (Exception, SystemExit) as e:  # noqa: BLE001  one exchange down is that exchange's lines missing, not the board's
        ERRORS[book] = f"{type(e).__name__}: {e}"[:160]
        print(f"game_lines: {book} not read ({ERRORS[book]})", file=sys.stderr)
        return {}


KINDS = ("tt", "over", "cover", "win", "h1cover", "h1over", "h1ml", "h1win", "q1win", "q1cover", "q1over", "h1tt")   # h1tt: a team's first-half points (12-17)
TOTALS = ("over", "h1over", "q1over")   # the kinds with no team: a game's or a period's points
PERIOD = {"h1": 1, "q1": 3}   # a kind's period, as its prefix ("h1cover"); Pinnacle's period number


def exchanges(before=None, books=PM, league="nba", firm=True):
    """[{"book", "teams": {codes}, "starts", "rows": {(kind, team or None, line): row}}]: every game each exchange
    lists, read at once (each on a thread). league: another sport's (feed_lines). firm False: Polymarket's order
    books are not read (a caller that takes each book off the live feed)."""
    if "prophetx" in books and firm:   # (its rows are the feed's or nothing: not read while it is down)
        import live_books
        books = [b for b in books if b != "prophetx" or books is PM or live_books._live(b) is not None]
    if not books:
        return []
    with concurrent.futures.ThreadPoolExecutor(len(books)) as pool:
        got = dict(zip(books, pool.map(lambda b: _read(b, before, league), books)))
    out = []
    for b, games in got.items():
        for g in games.values():
            rows, teams = {}, set()
            for k in KINDS:
                for r in g.get(k, []) if isinstance(g.get(k), list) else []:
                    t = r.get("team")
                    if t:
                        teams.add(t)
                    rows[(k, t if k not in TOTALS else None, float(r["line"]))] = r
            if rows:
                out.append({"book": b, "teams": teams, "starts": g.get("starts"), "rows": rows})
    if firm:
        _firm_all(out)
    return out


def feed_book(book, r):
    """(bid, ask, size) of a row's Yes off the exchange's live feed (kalshi_live.py, poly_live.py, px_live.py: live_books), or
    None where the feed is not fresh or does not hold the market. A Polymarket row whose Yes is its market's short
    side (its id ends INV) is the market's book turned round."""
    import live_books
    tk = str(r.get("ticker") or "")
    inv = False
    if book == "polymarket":
        import scan_polymarket as P
        inv = tk.endswith(P.INV)
        tk = tk[:-len(P.INV)] if inv else tk
    got = live_books.book(book, tk) if tk else None
    if not got:
        return None
    bid, ask, size = got
    return depth.flip(bid, ask) + (size,) if inv else (bid, ask, size)


def feed_id(book, r, yes):
    """{"id", "yes"}: the market a row is, as the exchange's feed names it (live_books.book), and whether a leg that
    is the row's Yes (yes) or its No is that market's Yes. A Polymarket row whose id ends INV is its market's No."""
    tk, inv = str(r.get("ticker") or ""), False
    if book == "polymarket":
        import scan_polymarket as P
        inv = tk.endswith(P.INV)
        tk = tk[:-len(P.INV)] if inv else tk
    return {"id": tk, "yes": bool(yes) != inv}


FEED_KIND = {"tot": "over", "h1tot": "h1over"}   # a board's name for a kind -> the readers' (the NBA lines board's totals)


def feed_lines(league, before=None, skip=None):
    """more(teams, starts, kind, team, line) -> ([(book, bid, ask, size)], {book: {"id", "yes"}}): the Yes book of each exchange OTHER than
    `skip` (the board's own, which the board reads itself) on one game line, off its live feed and nowhere else (Max,
    12-9: "All FVs should be the same way. Use the websockets live feed and a blend based on liquidity"). For
    book_util.line_fair, beside Novig's book and the board's own: until 12-9 an NFL or NHL game line, and an NBA
    best-player slip's, was Novig's and the board's own exchange alone, and the third book was never read.
    An exchange counts only while its feed is live and fresh: its market list is then the feed's own saved one
    (book_lists.py), so this asks the exchange nothing. With no feed it adds nothing, and the leg is priced as before.
    teams: the game's two team codes as the board's rows name them; starts: ms; kind: "cover", "over", "tt", "win",
    "h1cover", "h1over", "h1win", "h1tt" ("tot" and "h1tot" are read as the totals); team: None on a total."""
    import live_books
    # ProphetX's own boards read their book here too: its rows carry a list's price, not the feed's (12-24)
    books = [b for b in PRICED if (b != skip or b == "prophetx") and league in LEAGUES.get(b, ()) and live_books._live(b) is not None]
    ex = exchanges(before, books, league, firm=False)

    def leg(teams, starts, cs):
        """([(book, bid, ask, size)] on the leg's own side, {book: {"id", "yes"}}: the market each was read off, as
        its feed names it, and whether the leg is its Yes) for cands' kind of list [(key, the leg is the row's Yes)]:
        the first key a book lists. The ids go on the leg ("ex"), so the refresh reads the same books again."""
        out, ids = [], {}
        if not ex or not teams:
            return out, ids
        for b, rows in for_game(ex, teams, starts).items():
            for key, yes in cs:
                r = rows.get(key)
                got = feed_book(b, r) if r else None
                if got:
                    out.append((b,) + ((got[0], got[1]) if yes else line_no(got[0], got[1])) + (got[2],))
                    ids[b] = feed_id(b, r, yes)
                    break
        return out, ids

    def more(teams, starts, kind, team, line):
        kind = FEED_KIND.get(kind, kind)
        return leg(teams, starts, [((kind, None if kind in TOTALS else team, float(line)), True)])
    more.leg = leg
    more.books = tuple(books)
    return more


FIRM_WORKERS = 8   # Polymarket books read at once by _firm_all (its public gateway; poly_props reads 16 at once)


def _firm_all(ex):
    """Every Polymarket row's order book that _side would read (the listing near enough), read side by side now,
    so _firm finds it kept. They were read one at a time as each leg was priced: 570 reads, about 50 s of every
    NBA Team pass (Max, 12-6: "Look now", the two minutes each Kalshi pass spent before its first ask)."""
    rows = [r for g in ex if g["book"] == "polymarket" for r in g["rows"].values() if "firm" not in r
            and r.get("bid") is not None and r.get("ask") is not None and 0 < r["bid"] < r["ask"] < 1
            and depth.width(r["bid"], r["ask"]) <= PM_SPREAD + 0.02]
    if len(rows) > 1:
        with concurrent.futures.ThreadPoolExecutor(FIRM_WORKERS) as pool:
            list(pool.map(lambda r: _firm("polymarket", r), rows))


def for_game(ex, teams, starts):
    """{book: rows} of the exchanges' games with both these teams, starting within 12 hours of `starts` (ms)."""
    out = {}
    for g in ex:
        if set(teams) <= g["teams"] and (not starts or not g["starts"] or abs(g["starts"] - starts) <= SAME_MS):
            out.setdefault(g["book"], g["rows"])
    return out


def _firm(book, r):
    """(bid, ask, size on the thinner side) of the row's Yes, off Polymarket's order book without the dust where the listing was read (its
    best bid and ask count orders of a hundredth of a share); ProphetX's off its live feed, or nothing (12-24); Kalshi's the row's own."""
    if book == "prophetx":
        return feed_book(book, r) or (None, None, None)
    if book != "polymarket":
        return r.get("bid"), r.get("ask"), r.get("size")
    if "firm" not in r:
        import scan_polymarket as P
        tk = r["ticker"]
        inv = tk.endswith(P.INV)
        b = P.book(tk[:-len(P.INV)] if inv else tk, strict=True)
        size = b[2] if b and len(b) > 2 else None
        r["firm"] = None if not b else (depth.flip(b[0], b[1]) + (size,) if inv else (b[0], b[1], size))   # (flip keeps each side's top turned round)
    return r["firm"] or (None, None, None)


def cands(stat, team, other, line, side):
    """[(key, yes)]: the exchanges' line a board leg is, and whether the leg is its Yes. stat as the board names it
    (tt, tot, cover, ml, h1tot, h1cover); team the leg's team (a spread's, a moneyline's, a team total's), other the
    game's other team, line Novig's ("SAS -8.5": -8.5). A spread is listed by the team laying points, so "DAL +8.5"
    is "SAS -8.5"'s No; a moneyline is tried both ways round. h1 or q1 in front: the first half's or quarter's. A
    first-half moneyline (h1ml) is the two-way one (a tie is no bet); a three-way winner (h1win, q1win: a tie loses)
    is only its own team's Yes, never the other team's No, and its own No is not read (side "under": []: it was the
    Yes price whatever the side). [] where no exchange lists it."""
    h1 = stat[:2] if stat[:2] in PERIOD else ""
    s = stat[len(h1):]
    if s == "tt" and h1 in ("", "h1"):   # a team's points, the game's or the first half's (h1tt, 12-17)
        return [((h1 + "tt", team, float(line)), side == "over")]
    if s == "tot":
        return [((h1 + "over", None, float(line)), side == "over")]
    if s == "cover" and line:
        return [((h1 + "cover", team, -float(line)), True)] if line < 0 else [((h1 + "cover", other, float(line)), False)]
    if s == "ml" and h1 in ("", "h1"):
        k = "win" if not h1 else "h1ml"
        return [((k, team, 0.0), True), ((k, other, 0.0), False)]
    if s == "win" and h1:
        return [((stat, team, 0.0), True)] if side != "under" else []
    return []


def _side(b, r, yes):
    """(b, bid, ask, size) of one exchange's row on the leg's own side, as line_fair takes a book (a No: 1 - the Yes ask,
    1 - the Yes bid), or None. A Polymarket book is read (without its dust: _firm) only where its listing is within
    PM_SPREAD + 2c; line_fair holds every book to PM_SPREAD."""
    if not r:
        return None
    lb, la = r.get("bid"), r.get("ask")   # (the listing's: a Polymarket book is only read where it is near)
    # (by the top of the book: a Kalshi row's bid and ask are walked, depth.width)
    if b != "prophetx" and not (lb is not None and la is not None and 0 < lb < la < 1 and depth.width(lb, la) <= PM_SPREAD + 0.02):
        return None
    bid, ask, size = _firm(b, r)
    if bid is None or ask is None:
        return None
    return (b,) + ((bid, ask) if yes else line_no(bid, ask)) + (size,)   # size: on the thinner side (line_fair weighs it)


def exch_books(rows_by_book, cs):
    """[(book, bid, ask, size)] of the exchanges' books on the leg's own line (cands' list: the first key a book has), each
    on the leg's side, for line_fair. A book that doesn't list the line is not in it. (Until 12-8 a team total a book
    lists only either side of, 107.5 and 109.5 for Novig's 108.5, was the two's average: the one rule reads a book on
    the line itself, as every other sport's board and the one-minute refresh do.)"""
    out = []
    for b, rows in rows_by_book.items():
        for key, yes in cs:
            got = _side(b, rows.get(key), yes)
            if got:
                out.append(got)
                break
    return out


def ex_ids(ex_rows, cs, skip=None):
    """{book: {"id", "yes"}}: the market each exchange (but `skip`, the board's own) lists a leg on, as its feed names
    it (feed_id), for cands' list: the first key a book has, as exch_books reads it. It goes on the leg as "ex", so the
    one-minute refresh and a ↻ read the same books the pass did (legFair.watch, leg_refresh.price_line), and the
    Polymarket feed keeps the market when its connections are full (poly_live.board_slugs)."""
    out = {}
    for b, rows in (ex_rows or {}).items():
        if (b == skip and b != "prophetx") or b not in PRICED:   # (a ProphetX leg names its own side's id: kept here too)
            continue
        for key, yes in cs or []:
            r = rows.get(key)
            if r and r.get("ticker"):
                out[b] = feed_id(b, r, yes)
                break
    return out


def price(cs, nv, ex_rows, max_spread, skip=None):
    """{p, fair, width, and where a book besides Novig's priced it: src, lk} of a game-line leg, or None
    where nothing prices it. cs: cands' list for the leg; nv: Novig's book on the leg's line ({"p", "spread", "bid",
    "ask"}: novig_nv), or None; ex_rows: for_game's.

    The exchanges' side: the one rule for a game line (book_util.line_fair), on Novig's book and Kalshi's,
    Polymarket's and ProphetX's (12-24) on the same line (exch_books), each devigged
    worst case: each tight one weighed by its size over its width. Novig's counts inside max_spread, the others
    inside PM_SPREAD. Until 12-8 it was Novig's book alone where it was tight, else the others averaged by 1 / width
    and held inside Novig's bid and ask (Max, 12-8: "One app. One rule").
    No sportsbook is in it (Pikkit's books and Pinnacle were blended 60 / 40 with the exchanges' until 12-9; Max,
    12-9: "The 2 lines should always use poly and Kalshi and Novig. If Novig doesn't have it, use other 2 only. Only
    FV we use pinny for is soccer"). A leg no exchange is tight on is not priced."""
    names = []
    books = [("novig", nv["bid"], nv["ask"], nv.get("qty")) if nv else None] + (exch_books(ex_rows, cs) if cs else [])
    books.append(nv.get("curve") if nv else None)   # an NBA alt rung: its game's main line moved there (12-15)
    ex = line_fair(books, max_spread, PM_SPREAD, names)
    if not ex:
        return None
    p = ex[0]
    out = {"p": p, "fair": sgp.american(p), "width": ex[2]}
    if names != ["novig"]:
        # src: the books it was priced off (a refresh keeps this fair value instead of re-reading Novig's alone)
        out["src"] = "+".join(names)
    out["fvb"] = list(names)   # the books counted, for the page's logos (server.js nvLegBooks; 12-10: none showed on "kalshi+polymarket")
    if cs:
        out["lk"] = key_str(cs[0][0]) + ("" if cs[0][1] else "~n")   # the line and side, as every book's board names it
        # The other exchanges' markets on the line go on the leg (12-20). Until then an NBA game-line leg carried none:
        # the pass priced it off all three books and the minute's refresh, a few seconds later, off the board's own
        # alone (510 of 530 NBA line legs on Live FVs had no Polymarket book; Max: "I want to use Novig, Kalshi and
        # poly for every FV"). skip: the board's own book, which the leg's id already names.
        xs = ex_ids(ex_rows, cs, skip)
        if xs:
            out["ex"] = xs
    return out


def novig_nv(m, i, two_way):
    """Novig's book on outcome i of market m, as price takes it ({"p": (leg, other), "spread", "bid", "ask"}), or
    None where a side has no bid. bid and ask are two_way's: each side walked to $1,000 where the feed gave its levels
    (Px, the top kept for the 5c rule), the ask 1 - the other side's bid, as scan.nv_side hands the one-minute refresh
    the same book. Until 12-19 they were the top of the book beside the walked size: on 155 NBA legs the pass and the
    refresh were 0.13 points apart on average, 1.2 at most."""
    t = two_way(m)
    if not t:
        return None
    if t.get("bids"):
        b0, b1 = t["bids"][i], t["bids"][1 - i]
    else:   # (a two_way with no bids kept: the outcomes' own best bids)
        b0, b1 = float(m["outcomes"][i]["bid"]["price"]), float(m["outcomes"][1 - i]["bid"]["price"])
    return {"p": (t["p"][i], t["p"][1 - i]), "spread": t["spread"], "bid": b0,
            "ask": depth.Px(1 - float(b1), 1 - depth.top(b1)), "qty": t.get("qty"),
            "curve": (t.get("curve") or (None, None))[i]}   # an alt rung's main line moved there (novig.curve_mark), else None


def novig_games(items):
    """Novig's NBA game lines by game: {frozenset of the two codes: {"name", "away", "home", "starts", "eid",
    "keys": {key: (market, Yes outcome's index)}}}. A spread's key is the team laying the points; a moneyline's each
    team's own win (Yes on its own outcome)."""
    nv_kind = KEY["books"]["novig"]
    by = {}
    for m in items:
        by.setdefault(m["eventId"], []).append(m)
    out = {}
    for eid, ms in by.items():
        name = next((m["description"].rsplit(" t", 1)[0] for m in ms if m["marketType"] == "TOTAL" and " @ " in m["description"]), None)
        if not name:
            continue
        away, _, home = name.partition(" @ ")
        sub = {o.get("subjectId"): o["name"] for m in ms if m["marketType"] == "MONEY" for o in m["outcomes"]}
        keys = {}
        for m in ms:
            kind, o = nv_kind.get(m["marketType"]), m.get("outcomes") or []
            if not kind or len(o) != 2:
                continue
            try:
                ln = float(m.get("strike") or 0)
            except (TypeError, ValueError):
                continue
            if kind in ("win", "h1ml"):
                for i, x in enumerate(o):
                    keys[(kind, x["name"], 0.0)] = (m, i)
            elif kind.endswith("cover"):
                for i, x in enumerate(o):
                    tm, _, l2 = str(x.get("name") or "").rpartition(" ")
                    try:
                        if float(l2) < 0:
                            keys[(kind, tm, -float(l2))] = (m, i)
                    except ValueError:
                        pass
            elif kind in ("tt", "h1tt"):
                tm = sub.get(o[0].get("subjectId"))
                if tm:
                    keys[(kind, tm, ln)] = (m, 0)
            else:
                keys[(kind, None, ln)] = (m, 0)
        out[frozenset((away, home))] = {"name": name, "away": away, "home": home, "starts": ms[0]["startsTs"], "eid": eid, "keys": keys}
    return out


def novig_on(g, cs, two_way):
    """(Novig's book on the leg's line as price takes it or None, Novig's outcome id for the leg or None), off a
    novig_games entry."""
    for key, yes in cs:
        hit = (g or {}).get("keys", {}).get(key)
        if hit:
            m, iy = hit
            i = iy if yes else 1 - iy
            return novig_nv(m, i, two_way), m["outcomes"][i].get("outcomeId")
    return None, None


def cover():
    """Each of Novig's NBA game lines (the NBA Team board's legs), with which books have it on the same key: Kalshi,
    Polymarket, ProphetX (= on the line; ~ only the lines either side, which no leg is priced off), Pinnacle. Then what the key could not read: a book's market with no kind, a team with no code."""
    import novig
    import pinnacle
    import scan_polymarket
    import scan_prophetx
    nv_kind = KEY["books"]["novig"]
    items = novig.catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(nv_kind)})
    ex = exchanges()
    try:
        pin = pinnacle.lines("NBA")
    except Exception as e:  # noqa: BLE001
        pin, ERRORS["pinnacle"] = [], f"{type(e).__name__}: {e}"[:160]
    by, unteamed = {}, set()
    for m in items:
        by.setdefault(m["eventId"], []).append(m)
    total, hits = 0, {}
    for eid, ms in by.items():
        name = next((m["description"].rsplit(" t", 1)[0] for m in ms if m["marketType"] == "TOTAL" and " @ " in m["description"]), None)
        if not name:
            continue
        away, _, home = name.partition(" @ ")
        for c in (away, home):
            if c not in KEY["teams"]:
                unteamed.add(("novig", c))
        starts = ms[0]["startsTs"]
        rows = for_game(ex, (away, home), starts)
        pg = pinnacle.college_match(pin, [away], [home], starts / 1000) if pin else None
        sub = {o.get("subjectId"): o["name"] for m in ms if m["marketType"] == "MONEY" for o in m["outcomes"]}
        print(f"\n{name}  {time.strftime('%m-%d %H:%M', time.gmtime(starts / 1000))} UTC   books: "
              + " ".join(f"{b}" for b in sorted(rows)))
        for m in sorted(ms, key=lambda m: (m["marketType"], str(m.get("strike")))):
            kind = nv_kind.get(m["marketType"])
            if not kind:
                continue
            o = m["outcomes"][0]
            try:
                ln = float(m.get("strike") or 0)
            except (TypeError, ValueError):
                continue
            if kind in ("tt", "h1tt"):
                who = sub.get(o.get("subjectId"))
                if not who:
                    continue
                key = (kind, who, ln)
            elif kind in TOTALS:
                key = (kind, None, ln)
            elif kind in ("cover", "h1cover"):
                tm, _, l2 = o["name"].rpartition(" ")
                l2 = float(l2)
                if not l2:
                    continue
                key = (kind, tm if l2 < 0 else (home if tm == away else away), abs(l2))
            else:
                key = (kind, home, 0.0)
            total += 1
            got = []
            for b in PM:
                r = rows.get(b) or {}
                if r.get(key):
                    got.append(f"{b}=")
                elif key[0] != "win" and r.get((key[0], key[1], key[2] - 1)) and r.get((key[0], key[1], key[2] + 1)):
                    got.append(f"{b}~")
            if key[0] in ("win", "h1ml") and not any(g.startswith(b) for g in got for b in PM):   # listed by the other team
                for b in PM:
                    if (rows.get(b) or {}).get((key[0], away, 0.0)):
                        got.append(f"{b}=")
            mk = (pg or {}).get("mk") or {}
            per = 1 if key[0].startswith("h1") else 0
            base = key[0][2:] if per else key[0]
            pk_name = {"tt": "team_total", "over": "total", "cover": "spread", "win": "moneyline", "ml": "moneyline"}.get(base)
            if pk_name:
                if base == "tt":
                    pkey = (per, pk_name, "home" if key[1] == home else "away", key[2])
                elif base == "over":
                    pkey = (per, pk_name, None, key[2])
                elif base == "cover":
                    pkey = (per, pk_name, None, -key[2] if key[1] == home else key[2])
                else:
                    pkey = (per, pk_name, None, 0.0)
                if mk.get(pkey):
                    got.append("pinnacle")
            for g in got:
                hits[g.rstrip("=~")] = hits.get(g.rstrip("=~"), 0) + 1
            print(f"  {key_str(key):22s} {m['marketType']:11s} " + (" ".join(got) or "-- Novig only"))
    print(f"\n{total} Novig game lines. On the same key: " + ", ".join(f"{b} {n}" for b, n in sorted(hits.items())))
    skip = KEY["not_read"]
    for b, seen in (("polymarket", scan_polymarket.UNKEYED), ("prophetx", scan_prophetx.UNKEYED)):
        new = {k: n for k, n in seen.items() if not any(re.fullmatch(x, str(k)) for x in skip.get(b, []))}
        print(f"{b}: markets the key has no kind for: " + (", ".join(f"{k} ({n})" for k, n in sorted(new.items(), key=lambda x: -x[1])) or "none"))
    for g in ex:
        for c in g["teams"]:
            if c not in KEY["teams"]:
                unteamed.add((g["book"], c))
    print("teams the key has no code for: " + (", ".join(f"{b} {c}" for b, c in sorted(unteamed)) or "none"))
    if ERRORS:
        print("not read:", ERRORS)


def main():
    if "--cover" in sys.argv:
        return cover()
    ex = exchanges()
    for g in sorted(ex, key=lambda g: (g["starts"] or 0, g["book"])):
        kinds = {}
        for (k, t, ln), r in g["rows"].items():
            kinds[k] = kinds.get(k, 0) + 1
        print(f"{g['book']:10s} {'/'.join(sorted(g['teams'])):9s} {time.strftime('%m-%d %H:%M', time.gmtime((g['starts'] or 0) / 1000))} UTC  "
              + " ".join(f"{k} {n}" for k, n in sorted(kinds.items())))
    if ERRORS:
        print("not read:", ERRORS)


if __name__ == "__main__":
    main()
