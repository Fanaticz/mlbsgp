#!/usr/bin/env python3
"""NBA game lines on every exchange: a game-line leg's fair value from Kalshi's and Polymarket's books beside Novig's
(book_util.line_fair, the one rule). Until 12-9 that was blended with the sportsbooks' (Pikkit's books and Pinnacle);
Max, 12-9: "The 2 lines should always use poly and Kalshi and Novig. If Novig doesn't have it, use other 2 only. Only
FV we use pinny for is soccer". The books' side below (books_fair, posted, pin_pair, blend) is kept but price no
longer reads it; --cover still lists which books post a line.

  python3 game_lines.py            # tonight's lines on each exchange, by game
  python3 game_lines.py --cover    # each Novig game line: which books have it; every book's market the key can't read

Why (Max, 12-4: "We don't have to just use pinny now for FVs. We have Pikkit linked. And all the PMs"): the NBA
Team board priced a game-line leg off Novig's book, else Pinnacle's no-vig price on the same line. Novig's team
total books run about 13c wide, so most team totals were Pinnacle's alone.

The exchanges' side of a leg: the one rule every game line on every board is priced by (book_util.line_fair; Max,
12-8: "One app. One rule"): Novig's book within --max-spread (4c), Kalshi's and Polymarket's on the same line within
PM_SPREAD, each devigged worst case; each tight one weighed by its size over its width, as a prop. ProphetX's book is read
(its board pays it) but never prices a leg, as on a prop.

The books' side (books_fair; not in price since 12-9): Pinnacle's no-vig price on the line, and every book Pikkit
posts the line at (server.js: /api/internal/pikkit-game-lines), each devigged worst case, averaged alike. It was
blended 60 / 40 with the exchanges' (20 for one book), or where the two were over 3 points of chance apart each side
took the lower: the weights and the gap are sharp.py's. A leg no exchange prices was the books' average alone; now it
has no fair value.

A line is matched on its kind, its team and its number: one key for every book's wording, line_key.json (Max, 12-4:
"we need a key to match all books wording so we make sure we get all the lines and SGPs in"). It names each book's
markets (Novig's TEAM_TOTAL, Kalshi's KXNBATEAMTOTAL, Polymarket's basketball_team_total_points, ProphetX's
team_total_points, Pinnacle's team_total, the words Pikkit's books use) and every code and name a book has used for
each team. --cover lists anything a book posts that the key has no kind or team for. Kinds, as the NFL readers name them: "tt" (a team's total;
Yes the Over), "over" (the game total; Yes the Over), "cover" (team wins by over the line: "SAS -8.5"; its No is
"DAL +8.5"), "win" (team wins), "h1cover", "h1over"; the first quarter's "q1cover", "q1over" (Kalshi's). Winners of a period
(Max, 12-8: "add it"): "h1ml", Novig's and ProphetX's two-way first-half moneyline (a tie is no bet), and "h1win",
"q1win", Kalshi's three-way first-half and first-quarter winners (a tie loses: its Yes is the team winning, and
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

KEY = json.load(open(os.path.join(HERE, "line_key.json")))
PM_SPREAD = rules.get(None, None, "book_spread")   # 0.05: widest prediction-market book a leg is read from (rules.py; scan.KALSHI["spread"])
SAME_MS = 12 * 3600 * 1000
PM = ("kalshi", "polymarket", "prophetx")
PRICED = ("kalshi", "polymarket")   # the exchanges whose book prices a line (book_util.LINE_BOOKS, less Novig): a pass reads these alone.
#                                    ProphetX's was read on every NBA game-line pass of every book and counted for nothing since 12-9; --cover still lists it (PM)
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
LEAGUES = {"kalshi": ("nba", "nfl", "nhl"), "polymarket": ("nba", "nfl", "nhl")}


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
                return K.kalshi_game_rows(a, builds.NHL_LINE_SERIES, {})
            return K.kalshi_game_rows(a, K.NBA_GAME_SERIES, {})
        if book == "polymarket":
            import scan_polymarket as P
            return P.nfl_line_rows(a, ids_only=True, league=league)
        import scan_prophetx as X
        return X.px_nba_games(a)
    except (Exception, SystemExit) as e:  # noqa: BLE001  one exchange down is that exchange's lines missing, not the board's
        ERRORS[book] = f"{type(e).__name__}: {e}"[:160]
        print(f"game_lines: {book} not read ({ERRORS[book]})", file=sys.stderr)
        return {}


KINDS = ("tt", "over", "cover", "win", "h1cover", "h1over", "h1ml", "h1win", "q1win", "q1cover", "q1over")
TOTALS = ("over", "h1over", "q1over")   # the kinds with no team: a game's or a period's points
PERIOD = {"h1": 1, "q1": 3}   # a kind's period, as its prefix ("h1cover"); Pinnacle's period number


def exchanges(before=None, books=PM, league="nba", firm=True):
    """[{"book", "teams": {codes}, "starts", "rows": {(kind, team or None, line): row}}]: every game each exchange
    lists, read at once (each on a thread). league: another sport's (feed_lines). firm False: Polymarket's order
    books are not read (a caller that takes each book off the live feed)."""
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
    """(bid, ask, size) of a row's Yes off the exchange's live feed (kalshi_live.py, poly_live.py: live_books), or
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
    return (round(1 - ask, 4), round(1 - bid, 4), size) if inv else (bid, ask, size)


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
    "h1cover", "h1over", "h1win" ("tot" and "h1tot" are read as the totals); team: None on a total."""
    import live_books
    books = [b for b in PRICED if b != skip and league in LEAGUES.get(b, ()) and live_books._live(b) is not None]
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
            and r["ask"] - r["bid"] <= PM_SPREAD + 0.02]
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
    best bid and ask count orders of a hundredth of a share); the row's own on Kalshi and ProphetX."""
    if book != "polymarket":
        return r.get("bid"), r.get("ask"), r.get("size")
    if "firm" not in r:
        import scan_polymarket as P
        tk = r["ticker"]
        inv = tk.endswith(P.INV)
        b = P.book(tk[:-len(P.INV)] if inv else tk, strict=True)
        size = b[2] if b and len(b) > 2 else None
        r["firm"] = None if not b else ((round(1 - b[1], 4), round(1 - b[0], 4), size) if inv else (b[0], b[1], size))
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
    if s == "tt" and not h1:
        return [(("tt", team, float(line)), side == "over")]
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
    if not (lb is not None and la is not None and 0 < lb < la < 1 and la - lb <= PM_SPREAD + 0.02):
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


def books_fair(got):
    """(fair Yes, fair No, {book: [Yes, No] fair}) averaged over the sportsbooks' two-way prices on the line
    ({book: [q Yes, q No]} with the vig in), or None."""
    fair = {b: sgp.devig_worst(q[0], q[1]) for b, q in got.items()
            if q and q[0] and q[1] and 0 < q[0] < 1 and 0 < q[1] < 1 and q[0] + q[1] >= 1}
    if not fair:
        return None
    return (sum(f[0] for f in fair.values()) / len(fair), sum(f[1] for f in fair.values()) / len(fair), fair)


PK_WAIT = 8000   # ms a pass waits on the server for a game Pikkit hasn't read (the first ask of each game)
_PKG = {}        # "AWAY@HOME" -> (when asked, {key: {book: [q Yes, q No]}} or None)


def pikkit(away, home, starts=None):
    """{key: {book: [q Yes, q No]}} of every book Pikkit posts on the game's lines, from the server
    (/api/internal/pikkit-game-lines, which reads Pikkit with the owner's session). Keys: "tt|DAL|108.5",
    "over||224.5", "cover|SAS|8.5", "win|DAL|0" (the home team's; the away team's is its No). {} where it has
    none yet, or Pikkit is not connected, or the blend is off (it is, unless SHARP_BLEND=1)."""
    import sharp
    if not sharp.ON or not sharp.PK_URL or not sharp.PK_KEY:
        return {}
    k = f"{away}@{home}"
    hit = _PKG.get(k)
    if hit and time.time() - hit[0] < (120 if hit[1] else 30):
        return hit[1] or {}
    wait = 0 if hit or sharp.PK_SLOW["n"] >= 3 else PK_WAIT
    got = None
    try:
        import json
        import urllib.parse
        import urllib.request
        q = urllib.parse.urlencode({"away": away, "home": home, "starts": int(starts or 0), "wait": wait})
        req = urllib.request.Request(f"{sharp.PK_URL}/api/internal/pikkit-game-lines?{q}", headers={"X-Sharp-Key": sharp.PK_KEY})
        with urllib.request.urlopen(req, timeout=wait / 1000 + 4) as r:
            j = json.load(r)
        if j.get("pending") and wait:
            sharp.PK_SLOW["n"] += 1
        if j.get("lines") is not None:
            got = {kk: {b: q for b, q in bk.items() if b not in sharp.EXCH} for kk, bk in j["lines"].items()}
            sharp._PK_NAMES.update(j.get("names") or {})
    except Exception as e:  # noqa: BLE001  the server being busy must not stop a price
        ERRORS["pikkit"] = f"{type(e).__name__}: {e}"[:160]
    _PKG[k] = (time.time(), got)
    return got or {}


def posted(pk, cs, pin=None):
    """{book: [q of the leg, q of its other side]} the sportsbooks post on the leg's line: Pikkit's (pk, as pikkit
    returns it) on the first of cands' keys it has, and Pinnacle's own feed (pin: (American of the leg, of the
    other side)) where Pikkit has no Pinnacle price."""
    out = {}
    for key, yes in cs:
        got = pk.get(key_str(key)) or {}
        for b, q in got.items():
            if b not in out and q and len(q) == 2 and q[0] and q[1]:
                out[b] = [q[0], q[1]] if yes else [q[1], q[0]]
    if pin and "pin" not in out:
        imp = lambda x: 100 / (x + 100) if x > 0 else -x / (-x + 100)   # noqa: E731
        out["pin"] = [imp(pin[0]), imp(pin[1])]
    return out


def pin_pair(mk, cs, home):
    """(American of the leg, of its other side) of Pinnacle's own price on the leg's line (cands' first key), from
    pinnacle.lines' "mk" for the game, or None. Pinnacle's first half is period 1, its first quarter 3. Its
    first-half moneyline is two-way, as Novig's and ProphetX's (h1ml); none for a three-way winner (h1win, q1win) or
    a team's first-half total."""
    if not mk or not cs:
        return None
    (k, t, ln), yes = cs[0]
    per = PERIOD.get(k[:2], 0)
    base = k[2:] if per else k
    hs = "home" if t == home else "away"
    other = {"home": "away", "away": "home"}
    if base == "tt" and not per:
        got, d = mk.get((0, "team_total", hs, ln)), "over" if yes else "under"
        od = "under" if yes else "over"
    elif base == "over":
        got, d = mk.get((per, "total", None, ln)), "over" if yes else "under"
        od = "under" if yes else "over"
    elif base == "cover":   # Pinnacle's spread is keyed by the home team's points: SAS -8.5 at home is -8.5
        got, d = mk.get((per, "spread", None, -ln if t == home else ln)), hs if yes else other[hs]
        od = other[d]
    elif (base == "win" and not per) or (base == "ml" and per == 1):
        got, d = mk.get((per, "moneyline", None, 0.0)), hs if yes else other[hs]
        od = other[d]
    else:
        return None
    return (got[d][1], got[od][1]) if got and d in got and od in got else None


NAMES = {"kalshi": "Kalshi", "polymarket": "Polymarket", "prophetx": "ProphetX", "novig": "Novig"}


def price(cs, under, nv, ex_rows, pk, pin, max_spread):
    """{p, fair, width, and where a book besides Novig's priced it: src, books, sharp} of a game-line leg, or None
    where nothing prices it. cs: cands' list for the leg; under: the leg is an Under (the page reads a note as Over,
    Under); nv: Novig's book on the leg's line ({"p", "spread", "bid", "ask"}: novig_nv), or None; ex_rows: for_game's;
    pk: pikkit's; pin: pin_pair's.

    The exchanges' side: the one rule for a game line (book_util.line_fair), on Novig's book and Kalshi's and
    Polymarket's on the same line (exch_books; ProphetX's is read but never prices a leg, as on a prop), each devigged
    worst case: each tight one weighed by its size over its width. Novig's counts inside max_spread, the others
    inside PM_SPREAD. Until 12-8 it was Novig's book alone where it was tight, else the others averaged by 1 / width
    and held inside Novig's bid and ask (Max, 12-8: "One app. One rule").
    The books' side (Pikkit's books and Pinnacle, blended 60 / 40 with the exchanges' until 12-9) is out: pk and pin
    are not read (Max, 12-9: "Only FV we use pinny for is soccer"). A leg no exchange is tight on is not priced."""
    names = []
    books = [("novig", nv["bid"], nv["ask"], nv.get("qty")) if nv else None] + (exch_books(ex_rows, cs) if cs else [])
    ex = line_fair(books, max_spread, PM_SPREAD, names)
    # The exchanges alone (Max, 12-9: "The 2 lines should always use poly and Kalshi and Novig. If Novig doesn't have
    # it, use other 2 only. Only FV we use pinny for is soccer"): the sportsbooks' side (Pikkit's books, Pinnacle) is
    # not read or blended any more, and a leg no exchange is tight on has no fair value (it was the books' alone).
    got = blend(ex[:2] if ex else None, None)
    if not got:
        return None
    p, _, note = got
    out = {"p": p, "fair": sgp.american(p), "width": ex[2] if ex else 0.0}
    alone = names == ["novig"]
    if not alone or note:
        # src: the books it was priced off (a refresh keeps this fair value instead of re-reading Novig's alone)
        out["src"] = "+".join(names + (["books"] if note else []))
        bits = []
        if ex and not alone:
            bits.append(", ".join(NAMES.get(b, b) for b in names) + f" {sgp.american(ex[0]):+d}")
        if nv and "novig" not in names:
            bits.append(f"Novig's book says {sgp.american(nv['p'][0]):+d}")
        if bits:
            out["books"] = ", ".join(bits)
    if note:
        if under:   # the page reads a note as Over, Under (utils/legbooks.js); blend's is the leg's first
            note = dict(note, bk=note["bu"], bu=note["bk"], ex=None if note.get("ex") is None else round(1 - note["ex"], 4),
                        fv={b: v[::-1] for b, v in note["fv"].items()},
                        **({"books": {b: v[::-1] for b, v in note["books"].items()}} if "books" in note else {}))
        out["sharp"] = note
    if cs:
        out["lk"] = key_str(cs[0][0]) + ("" if cs[0][1] else "~n")   # the line and side, as every book's board names it
    return out


def novig_nv(m, i, two_way):
    """Novig's book on outcome i of market m, as price takes it ({"p": (leg, other), "spread", "bid", "ask"}), or
    None where a side has no bid."""
    t = two_way(m)
    if not t:
        return None
    o = m["outcomes"]
    b = float(o[i]["bid"]["price"]), float(o[1 - i]["bid"]["price"])
    return {"p": (t["p"][i], t["p"][1 - i]), "spread": t["spread"], "bid": b[0], "ask": 1 - b[1], "qty": t.get("qty")}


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
            elif kind == "tt":
                tm = sub.get(o[0].get("subjectId"))
                if tm:
                    keys[("tt", tm, ln)] = (m, 0)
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


def blend(ex, bk, names=None, posted=None):
    """(fair Yes, fair No, note) from the exchanges' (fy, fn) or None and the books' books_fair(...) or None, by
    sharp.py's weights and gap. note: as sharp.blend's, for the page ("books -128 (FD, Pinny, DK)"), or None."""
    import sharp
    if not bk:
        return (ex[0], ex[1], None) if ex else None
    bo, bu, fair = bk
    note = {"bk": round(bo, 4), "bu": round(bu, 4), "fv": {b: [round(f[0], 4), round(f[1], 4)] for b, f in fair.items()},
            "nm": {b: (names or {}).get(b) or sharp.book_name(b) for b in fair}}
    if posted:
        note["books"] = {b: [sgp.american(q[0]), sgp.american(q[1])] for b, q in posted.items() if b in fair}
    if not ex:
        note.update(ex=None, warn=False, only=True)
        return bo, bu, note
    fo, fu = ex
    w = sharp.W_BOOKS if len(fair) > 1 else sharp.W_ONE
    warn = abs(fo - bo) > sharp.GAP or abs(fu - bu) > sharp.GAP
    if warn:
        no, nu = min(fo, bo), min(fu, bu)
    else:
        no, nu = (sharp.W_EXCH * fo + w * bo) / (sharp.W_EXCH + w), (sharp.W_EXCH * fu + w * bu) / (sharp.W_EXCH + w)
    note.update(ex=round(fo, 4), warn=bool(warn))
    return no, nu, note


def cover():
    """Each of Novig's NBA game lines (the NBA Team board's legs), with which books have it on the same key: Kalshi,
    Polymarket, ProphetX (= on the line; ~ only the lines either side, which no leg is priced off), Pinnacle, Pikkit's books (where the
    server is there to ask). Then what the key could not read: a book's market with no kind, a team with no code."""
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
    pin_kind = {v: k for k, v in KEY["books"]["pinnacle"].items()}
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
        pk = pikkit(away, home, starts)
        pg = pinnacle.college_match(pin, [away], [home], starts / 1000) if pin else None
        sub = {o.get("subjectId"): o["name"] for m in ms if m["marketType"] == "MONEY" for o in m["outcomes"]}
        print(f"\n{name}  {time.strftime('%m-%d %H:%M', time.gmtime(starts / 1000))} UTC   books: "
              + " ".join(f"{b}" for b in sorted(rows)) + ("  pikkit" if pk else ""))
        for m in sorted(ms, key=lambda m: (m["marketType"], str(m.get("strike")))):
            kind = nv_kind.get(m["marketType"])
            if not kind:
                continue
            o = m["outcomes"][0]
            try:
                ln = float(m.get("strike") or 0)
            except (TypeError, ValueError):
                continue
            if kind == "tt":
                who = sub.get(o.get("subjectId"))
                if not who:
                    continue
                key = ("tt", who, ln)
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
                    pkey = (0, pk_name, "home" if key[1] == home else "away", key[2])
                elif base == "over":
                    pkey = (per, pk_name, None, key[2])
                elif base == "cover":
                    pkey = (per, pk_name, None, -key[2] if key[1] == home else key[2])
                else:
                    pkey = (per, pk_name, None, 0.0)
                if mk.get(pkey):
                    got.append("pinnacle")
            if pk.get(key_str(key)):
                got.append("pikkit(" + ",".join(sorted(pk[key_str(key)])) + ")")
            for g in got:
                hits[g.split("(")[0].rstrip("=~")] = hits.get(g.split("(")[0].rstrip("=~"), 0) + 1
            print(f"  {key_str(key):22s} {m['marketType']:11s} " + (" ".join(got) or "-- Novig only"))
    print(f"\n{total} Novig game lines. On the same key: " + ", ".join(f"{b} {n}" for b, n in sorted(hits.items())))
    if not (os.environ.get("SHARP_PK_URL") and os.environ.get("SHARP_PK_KEY")):
        print("Pikkit: not asked (run by the server, or with SHARP_PK_URL / SHARP_PK_KEY set): its words are read by "
              "lineKey.js, and /api/nba/pikkit-game-probe lists what it skipped")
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
