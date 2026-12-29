#!/usr/bin/env python3
"""One slip, priced on every book: Novig, Kalshi, Polymarket US and ProphetX.

  echo '{"row": {...}, "book": "kalshi", "ask": ["novig", "polymarket", "prophetx"]}' | python3 scan_books.py
  python3 scan_books.py --find    # the same, but no price is asked: only where each book lists the legs

server.js runs it for the page's "Fetch all 4 books" (Max, 12-2: all 4 books under all scans, so I know I'm
taking the highest book). The row is a board's own, from any of the four; "book" is the one it was priced on
and "ask" the books to price it on now. The answer is one JSON object:

  {"books": {"novig": {"x": 5.52, "at": 1764700000.0, ...}, "kalshi": {"why": "Kalshi does not list 12+ rebounds"}, ...}}

x is what $1 pays on that book after its fee, by that book's own script (novig.slip_multiplier,
scan_kalshi.slip_x, scan_polymarket.slip_x, ProphetX's public price after its fee, scan_prophetx.slip_x).
Nothing here reads a fair value and nothing is bought: the slip's fair value stays the row's own.

A slip is the same bet on another book only when every leg is there on the same player, stat, line and
side. The legs are found:
  - on the row's own book, as the row has them;
  - on Novig, by the Novig outcome ids the row already carries (each leg's "nv"), for any kind of slip;
  - otherwise by the players' names: one player's own NBA props (points, rebounds, assists, threes, the
    combined stats, steals, blocks), or NFL player props (receptions, yards, touchdowns, passing and
    rushing) on one or two players of a game, a leg that starts with a last name ("Mahomes 22+
    completions") being that player's and the rest the row's player's (12-3: a Novig NFL stack's Kalshi,
    Polymarket and ProphetX were never asked), with the game's lines (spread, total, team total,
    moneyline, and the first half's) by the team and line in the leg's text. Another league's slip is not
    looked up on a book that did not price it: that book's answer says so.
A book lists one game a player (the soonest); where that is not the row's game the book is not asked.
A book whose key is not on the server is not asked either.
"""
import argparse
import json
import math
import os
import re
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import novig  # noqa: E402

BOOKS = ("novig", "kalshi", "polymarket", "prophetx")
NAME = {"novig": "Novig", "kalshi": "Kalshi", "polymarket": "Polymarket", "prophetx": "ProphetX"}
PROPS = ("pts", "reb", "ast", "tpm", "pra", "pr", "pa", "ra", "stl", "blk", "stk")   # one player's NBA props, by every script's own code
NFL_PROPS = ("rec", "yds", "td", "att", "cmp", "pyds", "ptd", "car", "ryds", "rry", "long")   # NFL player props, the same
WORD_NFL = {"rec": "receptions", "yds": "receiving yards", "td": "touchdowns", "att": "pass attempts", "cmp": "completions",
            "pyds": "passing yards", "ptd": "passing TDs", "int": "interceptions", "car": "carries", "ryds": "rushing yards", "rry": "rush + rec yards", "long": "longest reception"}
WORD = {"pts": "points", "reb": "rebounds", "ast": "assists", "tpm": "threes", "pra": "PRA", "pr": "points + rebounds",
        "pa": "points + assists", "ra": "rebounds + assists", "stl": "steals", "blk": "blocks", "stk": "steals + blocks"}
SAME_GAME_MS = 12 * 3600 * 1000   # the books' start times for one game are within this (Kalshi's is worked out)
LEAGUE = ["nba"]   # the slip's league, as price() was asked (on_kalshi: an NBA game-line slip is looked up by its line keys)
ASK = argparse.Namespace(stake=100.0, wait=3.0, polls=2)   # the boards' own request: $100, three seconds for the makers


class No(Exception):
    """This book has no price for the slip; the text is the reason shown on the page."""


class Unasked(No):
    """The book was not asked at all (no key on the server): the answer is marked "soft", and server.js
    keeps the book's last price for the slip in place of it. So is a book that failed or did not answer."""


class Busy(Unasked):
    """The book has the legs but turned the ask away for now (Max, 12-5: "I would think all books had this": a Nix 20+
    CMP and Coleman 3+ REC slip was a dash on Polymarket, "the combo was not created: 429", and on ProphetX,
    "refused", while Polymarket's own pass ran on the same key). Soft, and marked "again": the page says to ask again,
    instead of the dash that means the book has no price."""


T0 = time.time()       # when this script started: the server gives the books 100 s, and price() 75
RETRY_BEFORE = 45      # a book turned away is asked again only while this many seconds have not gone by
RETRY_GAP = 10         # seconds between those asks
RETRIES = 2            # and at most this many more asks


def side_of(L):
    return L.get("side") or ("under" if L.get("yes") is False or L.get("sell") else "over")


def words(L):
    s, line = L.get("stat"), L.get("line")
    w = WORD.get(s) or WORD_NFL.get(s)
    if w and isinstance(line, (int, float)):
        return f"{math.floor(line) + 1}+ {w}" if side_of(L) == "over" else f"under {line:g} {w}"
    return L.get("text") or "a leg"


def leg_owner(L):
    """The last name a leg's text starts with ("Mahomes 22+ completions" -> "Mahomes"), or None: the row's player's."""
    t = str(L.get("text") or "").strip()
    w = t.split(" ", 1)[0] if " " in t else ""
    if not w or not w[0].isalpha() or not w[0].isupper() or w.lower() in ("under", "over", "anytime", "no", "yes"):
        return None
    return w


GAME_KINDS = ("cover", "h1cover", "win", "h1win", "tt", "over", "h1over")   # NFL game lines, as every board names them


def game_leg(L):
    """An NFL game-line leg as (kind, team, dog, line, yes): the book row it is on is "team wins by over line"
    (a spread), "team wins" (a winner), team's total, or the game's total, and yes its Yes (the Over). dog: a
    spread leg on the team getting points ("DET +3.5"), which is No on the other team's row. Read off the leg's
    text, which every board writes the same way ("DET -3.5", "LAR 1H moneyline", "DET team total Over 31.5",
    "MEM @ DET Under 215.5"). None where it can't be read."""
    k, t = L.get("stat"), str(L.get("text") or "")
    if k in ("cover", "h1cover"):
        m = re.match(r"\s*(\S+)\s+([+-]\d+(?:\.\d+)?)", t)
        if m:
            v = float(m.group(2))
            return (k, m.group(1), v > 0, abs(v), v < 0)
    elif k in ("win", "h1win"):
        m = re.match(r"\s*(\S+)\s+(?:1H\s+)?(?:moneyline|win)\b", t, re.I)
        if m:
            return (k, m.group(1), False, 0.0, True)
    elif k == "tt":
        m = re.match(r"\s*(\S+)\s+team total\s+(Over|Under)\s+(\d+(?:\.\d+)?)", t, re.I)
        if m:
            return (k, m.group(1), False, float(m.group(3)), m.group(2).lower() == "over")
    elif k in ("over", "h1over"):
        m = re.search(r"\b(Over|Under)\s+(\d+(?:\.\d+)?)", t, re.I)
        if m:
            return (k, None, False, float(m.group(2)), m.group(1).lower() == "over")
    return None


def generic(row, league):
    """The slip's legs, each ("prop", who, stat, line, side) or ("game", kind, team, dog, line, yes), or None: the
    slip can't be looked up on another book. One player's own NBA props; or NFL props on one or two players of a
    game (who None: the row's player, else the last name the leg starts with) with the game's lines."""
    who = str(row.get("player") or "")
    if league not in ("nba", "nfl") or not who or " + " in who or row.get("kind") in ("mates", "mate"):
        return None
    ok = PROPS if league == "nba" else NFL_PROPS
    out = []
    for L in row.get("legs") or []:
        if league == "nfl" and L.get("stat") in GAME_KINDS:
            g = game_leg(L)
            if not g:
                return None
            out.append(("game",) + g)
            continue
        if L.get("stat") not in ok or not isinstance(L.get("line"), (int, float)):
            return None
        out.append(("prop", leg_owner(L) if league == "nfl" else None, L["stat"], float(L["line"]), side_of(L)))
    return out or None


def prop_stats(gen):
    return {g[2] for g in gen if g[0] == "prop"}


def find_who(props, row, w, book):
    """The player a leg is on, in a book's props ({norm name: {"name", "game", "stats", ...}}): the row's
    player where w is None, else the one player of his game whose last name is w."""
    me = props.get(novig.norm(row["player"]))
    if w is None:
        if not me:
            raise No(f"{NAME[book]} has no props up for {row['player']}")
        return me
    k = novig.norm(w)
    last = lambda n: n.split()[-1] if n.split()[-1].lower().strip(".") not in ("jr", "sr", "ii", "iii", "iv") else n.split()[-2]
    hits = [v for v in props.values() if novig.norm(last(v["name"])) == k and (not me or v.get("game") == me.get("game"))]
    if len(hits) != 1:
        raise No(f"{NAME[book]} has no props up for {w}" if not hits else f"{NAME[book]}: more than one {w} in the game")
    return hits[0]


def pick_game(cands, teams_of, starts_of, row, team, book):
    """The slip's game among a book's games: one with both the leg's team and the row's team where both are
    known, else the one starting nearest the row's start (the soonest where the row has none). A book lists
    next week's games too: KC plays CIN after LAR."""
    mine = {t for t in (team, row.get("team")) if t}
    hits = [c for c in cands if mine & teams_of(c)]
    both = [c for c in hits if mine <= teams_of(c)]
    hits = both or hits
    if not hits:
        raise No(f"{NAME[book]} lists no game lines for {team or row.get('team') or 'this game'}")
    at = row.get("starts") or 0
    return min(hits, key=lambda c: abs((starts_of(c) or 0) - at) if at else (starts_of(c) or 0))


def game_row(games, row, g, book, L):
    """The book's game-line row a leg is on, and its side: (row, yes). games: {game: {"starts", kind: [rows]}}
    (scan_kalshi.nfl_game_rows' shape, which Polymarket's and ProphetX's readers share)."""
    kind, team, dog, line, yes = g
    v = pick_game(list(games.values()), lambda v: {r.get("team") for k in GAME_KINDS for r in v.get(k, []) if isinstance(r, dict)},
                  lambda v: v.get("starts"), row, team, book)
    same_game(row, v.get("starts"), book)
    rows = v.get(kind, [])
    if kind in ("cover", "h1cover"):
        r = next((r for r in rows if r["line"] == line and ((r.get("team") != team) if dog else (r.get("team") == team))), None)
    elif kind in ("win", "h1win"):
        r = next((r for r in rows if r.get("team") == team), None)
    elif kind == "tt":
        r = next((r for r in rows if r["line"] == line and r.get("team") == team), None)
    else:
        r = next((r for r in rows if r["line"] == line), None)
    if not r:
        raise No(f"{NAME[book]} does not list {L.get('text') or kind}")
    return r, yes


def lookup(gen, row, props, games, book):
    """[("prop", the book's prop row, side) or ("game", the book's line row, yes)] for every leg, or raises No."""
    out = []
    for g, L in zip(gen, row["legs"]):
        if g[0] == "game":
            out.append(("game",) + game_row(games, row, g[1:], book, L))
            continue
        _, w, s, line, sd = g
        who = find_who(props, row, w, book)
        same_game(row, who.get("starts"), book)
        k = next((k for k in who["stats"].get(s, []) if k["line"] == line), None)
        if not k:
            raise No(f"{NAME[book]} does not list {(w + ' ') if w else ''}{words(L)}")
        out.append(("prop", k, sd))
    return out


NO_ARGS = argparse.Namespace(before=None)


def same_game(row, starts, book):
    if row.get("starts") and starts and abs(row["starts"] - starts) > SAME_GAME_MS:
        raise No(f"{NAME[book]} lists another of his games first")


def need(gen, book):
    if gen is None:
        raise No(f"not looked up on {NAME[book]}: only NBA player props, and NFL player props and game lines, are")
    return gen


NV_LINES = {"SPREAD": "cover", "TOTAL": "over", "TEAM_TOTAL": "tt", "MONEY": "win", "SPREAD_1H": "h1cover", "TOTAL_1H": "h1over", "MONEY_1H": "h1win"}


def novig_lines():
    """Novig's open NFL game lines: [{"teams": {team codes}, "starts", "ids": {(kind, team or None, line): (Yes id, No id)}}],
    a game each. A spread is keyed by the team laying the points ("DET -3.5": ("cover", "DET", 3.5)), its No the
    other side; a winner by its team; a team total by its team; a total by None."""
    by = {}
    for m in novig.catalog({"league": "NFL", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(NV_LINES)}):
        by.setdefault(m["eventId"], []).append(m)
    out = []
    for ms in by.values():
        sub = {o.get("subjectId"): o["name"] for m in ms if m["marketType"] == "MONEY" for o in m["outcomes"]}
        ids = {}
        for m in ms:
            kind, o = NV_LINES[m["marketType"]], m.get("outcomes") or []
            if len(o) != 2 or not all(x.get("outcomeId") for x in o):
                continue
            try:
                strike = float(m.get("strike"))
            except (TypeError, ValueError):
                strike = None
            if kind.endswith("cover"):
                for i, x in enumerate(o):
                    mm = re.match(r"(\S+) -(\d+(?:\.\d+)?)$", str(x.get("name") or ""))
                    if mm:
                        ids[(kind, mm.group(1), float(mm.group(2)))] = (o[i]["outcomeId"], o[1 - i]["outcomeId"])
            elif kind.endswith("win"):
                for i, x in enumerate(o):
                    ids[(kind, str(x.get("name") or "").split()[0] if x.get("name") else None, 0.0)] = (x["outcomeId"], o[1 - i]["outcomeId"])
            elif strike is not None:
                tm = sub.get(o[0].get("subjectId")) if kind == "tt" else None
                if kind != "tt" or tm:
                    ids[(kind, tm, strike)] = (o[0]["outcomeId"], o[1]["outcomeId"])
        out.append({"teams": set(sub.values()), "starts": ms[0].get("startsTs"), "ids": ids})
    return out


def novig_line_id(lines, row, g, L):
    kind, team, dog, line, yes = g
    e = pick_game(lines, lambda e: e["teams"], lambda e: e.get("starts"), row, team, "novig")
    same_game(row, e.get("starts"), "novig")
    if kind in ("cover", "h1cover") and dog:
        hit = next((v for (k, t, ln), v in e["ids"].items() if k == kind and ln == line and t and t != team), None)
        i = 1
    else:
        hit, i = e["ids"].get((kind, team if kind not in ("over", "h1over") else None, line)), (0 if yes else 1)
    if not hit or not hit[i]:
        raise No(f"Novig does not list {L.get('text') or kind}")
    return hit[i]


# One player's stat with a combined stat it is part of (10+ points with 15+ PRA, rebounds with points + rebounds): Novig
# answers "400 Invalid parlay combination" (12-1, CHANGES.md), so a Fetch PM on a Kalshi or Polymarket combined-stat
# slip spent a quote of Novig's one a second for that (Max, 12-11: "We don't ask Novig for those, right?", "Yes.").
# Two combined stats that share a part (points + assists with PRA) it prices, so they are still asked.
NEST_PARTS = {"pts": {"pts"}, "reb": {"reb"}, "ast": {"ast"}, "pra": {"pts", "reb", "ast"},
              "pr": {"pts", "reb"}, "pa": {"pts", "ast"}, "ra": {"reb", "ast"}}


def novig_nested(row):
    """True where two of the slip's legs are one player's single stat and a combined stat it is part of."""
    legs = [(leg_owner(L), NEST_PARTS[L.get("stat")]) for L in row.get("legs") or [] if L.get("stat") in NEST_PARTS]
    return any(a[0] == b[0] and len(a[1]) == 1 and a[1] < b[1] for a in legs for b in legs)


def on_novig(row, own, gen, find):
    if novig_nested(row):
        raise No("Novig won't combine a stat with a combined stat it is part of")
    ids = [L.get("id") if own == "novig" else L.get("nv") for L in row["legs"]]
    ids0 = list(ids)
    if not all(ids):
        gen = need(gen, "novig")
        nfl = any(g[0] == "game" for g in gen) or bool(prop_stats(gen) & set(NFL_PROPS))
        stats = tuple(prop_stats(gen))
        markets = novig.fetch("NFL" if nfl else "NBA", stats) if stats else []
        lines = novig_lines() if any(g[0] == "game" for g in gen) else {}
        ids = []
        for g, L, have in zip(gen, row["legs"], ids0):
            if have:   # (a leg the row already has Novig's id for)
                ids.append(have)
                continue
            if g[0] == "game":
                ids.append(novig_line_id(lines, row, g[1:], L))
                continue
            _, w, s, line, sd = g
            name = row["player"]
            if w:
                names = {novig.player_name(m) for m in markets}
                hit = [n for n in names if novig.norm(n.split()[-1]) == novig.norm(w)]
                if len(hit) != 1:
                    raise No(f"Novig has no props up for {w}" if not hit else f"Novig: more than one {w}")
                name = hit[0]
            _, rows = novig.ladder(markets, name)
            if not rows:
                raise No(f"Novig has no props up for {w or 'him'}")
            r = next((r for r in rows.get(s, []) if r["line"] == line and r["ids"].get(sd)), None)
            if not r:
                raise No(f"Novig does not list {(w + ' ') if w else ''}{words(L)}")
            same_game(row, r.get("starts"), "novig")
            ids.append(r["ids"][sd])
    if find:
        return {"ids": ids}
    q, why = novig.parlay(ids)
    if not q:
        raise No("Novig: " + str(why or "no price"))
    return {"x": novig.slip_multiplier(q), "ids": ids}


# Kalshi's and Polymarket's NBA points are milestones 5 apart (10+, 15+, 20+: scan_polymarket's docstring). A slip
# with a leg off that ladder is not asked of them (Max, 12-8, Castle 17+ PTS · 2+ 3PM: "Fetch pm took a really long time.
# Also, skip ask for nba if it doesn't fall on 10/15 etc"): each book's whole list of props was read, seconds of it, to
# find no 17+ there. Then (Max, 12-8: "Do the same for everyone for those 2. Not just nba") every prop the two books are
# asked for, NBA and NFL, the stack's other player too, is checked off the live feeds' indexes (live_books), where
# they are fresh. Kalshi's lists every open line of a player's game. Polymarket's "lines" lists every open prop line
# its feed read (poly_live.listing reads every game every two minutes), watched or not. A line missing from either,
# on a stat the book has for that player, isn't on the book. Game lines are in neither index: asked as before.
STEP = {("nba", "pts"): 5}


def _feed_props(src, sport):
    """{novig.norm(name): {stat: lines}} off a fresh live feed's index, or None: Kalshi's "props", Polymarket's "lines"
    (an index written before "lines" was: None, and Polymarket is asked as before)."""
    try:
        import live_books as LB
        b = LB._live(src)
        ix = LB._index(src, b) if b else None
    except Exception:  # noqa: BLE001  the feed is a shortcut; without it the book is asked as before
        return None
    got = ((ix or {}).get("lines" if src == "polymarket" else "props") or {}).get(sport) if isinstance(ix, dict) else None
    return got if isinstance(got, dict) else None


def _feed_who(props, row, w):
    """The player's {stat: {line: id}} in a feed's props: the row's player, else the one whose name ends in w (none where
    two do). Where it finds nobody, or another player, the real one isn't on the book's index: the book has no line for
    him either way."""
    if not props:
        return None
    if w is None:
        return props.get(novig.norm(str(row.get("player") or "")))
    k = novig.norm(w)
    hits = [v for n, v in props.items() if n.endswith(k)]
    return hits[0] if len(hits) == 1 else None


def off_ladder(gen, row, book):
    """Raise No at once where a prop leg is on a line this book does not list: by STEP, or by the book's live feed's
    index as above. Nothing is read over the network here."""
    sport = "nfl" if prop_stats(gen or []) & set(NFL_PROPS) else "nba"   # (the two leagues' stat codes are apart)
    props = [g for g in (gen or []) if g[0] == "prop"]
    if not props:
        return
    feed = _feed_props(book, sport)
    for g, L in zip(gen, row["legs"]):
        if g[0] != "prop":
            continue
        _, w, s, line, _ = g
        n, step, ln = line + 0.5, STEP.get((sport, s)), str(float(line))
        off = bool(step) and abs(n - round(n)) < 1e-6 and round(n) % step != 0
        have = (_feed_who(feed, row, w) or {}).get(s)
        if not off and isinstance(have, (dict, list)) and have:
            off = ln not in have
        if off:
            raise No(f"{NAME[book]} does not list {(w + ' ') if w else ''}{words(L)}")


# Kalshi's and Polymarket's lists of markets, kept on disk a while and shared by every Fetch PM (Max, 12-8: "Can you make
# poly and kalshi just ask for those games? Or cache it every ask and not reask everything"). Each Fetch PM read every
# open market of the stats asked (Kalshi, a call per series) or every game (Polymarket, a call per game) again, though
# the list changes little in minutes. Only which markets there are is used from it (the ids, the lines, the games):
# the price is the book's quote, asked fresh. A leg not found in a kept list is looked up once more on a fresh read,
# so a line listed since is never turned down. BOOKS_CACHE_S (300) is how long a list is kept; 0 turns this off.
# Since (Max, 12-8: "not best practice to keep asking for full market list every time"), the live feeds' own read of
# the lists (book_lists) comes first: under a minute or two old, and no call at all. This file is kept only for when a
# feed is down.
def _cache_s():
    try:
        return max(0.0, float(os.environ.get("BOOKS_CACHE_S", "300")))
    except ValueError:
        return 300.0


def kept(name, read, fresh=False):
    """(read()'s answer, True where it came off the disk), kept in novig.live_dir() as books_cache.<name>.json. Where
    the book's live feed has a fresh list, read() takes it from there (scan_kalshi._markets, scan_polymarket.events)
    and nothing is kept here; fresh: REST, the feed's list passed by too."""
    import book_lists
    src = "kalshi" if name.startswith("kalshi.") else "polymarket"
    if fresh:
        book_lists.BYPASS[src] = True
        try:
            return _kept(name, read, True)
        finally:
            book_lists.BYPASS[src] = False
    if book_lists.fresh(src):
        return read(), True
    return _kept(name, read, False)


def _kept(name, read, fresh):
    path = os.path.join(novig.live_dir(), f"books_cache.{name}.json")
    ttl = _cache_s()
    if not fresh and ttl > 0:
        try:
            if time.time() - os.stat(path).st_mtime < ttl:
                with open(path) as f:
                    return json.load(f), True
        except (OSError, ValueError):
            pass
    got = read()
    if ttl > 0:
        tmp = f"{path}.{os.getpid()}.{threading.get_ident()}.tmp"
        try:
            with open(tmp, "w") as f:
                json.dump(got, f, separators=(",", ":"))
            os.replace(tmp, path)
        except (OSError, TypeError, ValueError):
            try:
                os.remove(tmp)
            except OSError:
                pass
    return got, False


def kalshi_props_kept(K, series, fresh=False):
    """K.kalshi_props over these series, each series kept on its own (a slip of points and threes and one of points
    and rebounds share the points list). One game a player, the soonest, as kalshi_props keeps it."""
    out, hit = {}, False
    for ser, stat in series.items():
        part, h = kept(f"kalshi.{ser}", lambda ser=ser, stat=stat: K.kalshi_props(None, {ser: stat}), fresh)
        hit = hit or h
        for key, who in part.items():
            cur = out.get(key)
            if cur and cur["game"] == who["game"]:
                cur["stats"].update(who["stats"])
            elif not cur or who["starts"] < cur["starts"]:
                out[key] = who
    return out, hit


def looked_up(gen, row, book, read):
    """lookup() on the kept lists (read(fresh) -> (props, games, any kept)), and once more on fresh ones where a leg
    was not found in kept ones."""
    props, games, hit = read(False)
    try:
        return lookup(gen, row, props, games, book)
    except No:
        if not hit:
            raise
    props, games, _ = read(True)
    return lookup(gen, row, props, games, book)


def nba_line_key(L):
    """(the exchanges' key of an NBA game-line leg, the leg is its Yes) off its line key (L["lk"], game_lines.py:
    "tt|DAL|112.5", "cover|BOS|2.5~n" for BOS -2.5's No), or None."""
    m = re.match(r"^([a-z0-9]+)\|([A-Z]*)\|(-?\d+(?:\.\d+)?)(~n)?$", str(L.get("lk") or ""))
    if not m:
        return None
    return (m.group(1), m.group(2) or None, float(m.group(3))), not m.group(4)


def kalshi_nba_lines(row):
    """Kalshi's markets for a slip of one NBA game's own lines (kind "game": team totals, totals, spreads,
    moneylines, the first half's and quarter's), [{"id", "event", "yes"}] a leg, or raises No (Max, 12-10: "On wife
    Kalshi, why can't I bet on app", a Novig DAL team total + 1H total slip at Kalshi +209 on Compare with "Open on
    Kalshi" in place of Bet; "Yes" to Kalshi's Bet on such slips). Each leg is found by its line key, which is the
    exchanges' own key for the line (game_lines.exchanges): the game by its two teams, the market by kind, team and
    line, Yes or No by the key's ~n. Until then these slips were "not looked up on Kalshi", and only Kalshi's own
    pass could price them."""
    import game_lines
    two = [game_lines.code(x.strip()) for x in str(row.get("player") or "").split(" @ ")]
    if len(two) != 2 or not all(two):
        raise No("Kalshi: the game's teams are not known")
    keys = [nba_line_key(L) for L in row.get("legs") or []]
    if not keys or not all(keys):
        raise No("Kalshi: a leg has no line key")
    ex = game_lines.exchanges(None, ["kalshi"], "nba", firm=False)
    rows = game_lines.for_game(ex, two, row.get("starts")).get("kalshi")
    if not rows:
        raise No("Kalshi does not list this game's lines" + (f" ({game_lines.ERRORS['kalshi']})" if game_lines.ERRORS.get("kalshi") else ""))
    legs = []
    for (key, yes), L in zip(keys, row["legs"]):
        r = rows.get(key)
        if not r or not r.get("ticker") or not r.get("event"):
            raise No("Kalshi does not list " + str(L.get("text") or key_words(key)))
        legs.append({"id": r["ticker"], "event": r["event"], "yes": yes})
    return legs


def key_words(key):
    k, t, ln = key
    return f"{k} {t or ''} {ln:g}".replace("  ", " ")


def on_kalshi(row, own, gen, find):
    import scan_kalshi as K
    if own == "kalshi":
        legs = [{"id": L["id"], "event": L["event"], "yes": L.get("yes", True)} for L in row["legs"]]
    elif gen is None and row.get("kind") == "game" and LEAGUE[0] == "nba":
        legs = kalshi_nba_lines(row)
    else:
        gen = need(gen, "kalshi")
        off_ladder(gen, row, "kalshi")
        want = prop_stats(gen)
        nfl = bool(want & set(NFL_PROPS)) or any(g[0] == "game" for g in gen)
        series = {k: v for k, v in (K.NFL_SERIES if nfl else dict(K.SERIES, **K.NEST_SERIES, **K.STOCK_SERIES)).items() if v in want}
        if len(set(series.values())) < len(want):
            raise No("Kalshi has no market for one of these stats")

        def read(fresh):
            props, h1 = kalshi_props_kept(K, series, fresh) if want else ({}, False)
            games, h2 = kept("kalshi.nflgames", lambda: K.nfl_game_rows(NO_ARGS), fresh) if any(g[0] == "game" for g in gen) else ({}, False)
            return props, games, h1 or h2
        legs = [{"id": k["ticker"], "event": k["event"], "yes": (sd == "over") if t == "prop" else sd} for t, k, sd in looked_up(gen, row, "kalshi", read)]
    if find:
        return {"ids": [L["id"] for L in legs]}
    if not (os.environ.get("KALSHI_KEY_ID", "").strip() and os.environ.get("KALSHI_PRIVATE_KEY", "").strip()):
        raise Unasked("Kalshi's key is not on the server")
    c = {"legs": legs}
    try:
        yes, why = K.ask(c, argparse.Namespace(stake=K.STAKE, wait=ASK.wait, polls=ASK.polls))   # Kalshi at $500 (12-11)
    except K.Refused as e:
        raise No(f"Kalshi refused the request: {e}")
    finally:
        K.combos_save()
    if not yes:
        raise No("Kalshi: " + str(why or "no maker answered"))
    # (the legs as Kalshi lists them, so the server can put the slip on Kalshi's NBA board and its Bet buys these:
    # server.js nvKalshiAdopt)
    return {"x": K.slip_x(yes), "combo": c.get("combo"), "yes": yes, "legs": legs}


def on_polymarket(row, own, gen, find):
    import scan_polymarket as P
    url = None
    if own == "polymarket":
        legs, url = [{"id": L["id"], "sell": bool(L.get("sell"))} for L in row["legs"]], row.get("url")
    else:
        gen = need(gen, "polymarket")
        off_ladder(gen, row, "polymarket")
        g_any = any(g[0] == "game" for g in gen)
        nfl = g_any or bool(prop_stats(gen) & set(NFL_PROPS))

        def read(fresh):
            if fresh:
                P._EVENTS.clear()   # (events() keeps one read a run)
            props, h1 = (kept("poly.nflprops", lambda: P.poly_props(sizes=False, league="nfl"), fresh) if nfl
                         else kept("poly.nbaprops", lambda: P.poly_props(sizes=False, stocks=True), fresh)) if prop_stats(gen) else ({}, False)
            games, h2 = kept("poly.nfllines", lambda: P.nfl_line_rows(NO_ARGS, ids_only=True), fresh) if g_any else ({}, False)
            return props, games, h1 or h2
        legs = []
        for t, k, sd in looked_up(gen, row, "polymarket", read):
            # the game's page, the price's link on Compare (Max, 12-5: "poly isn't a link"): a slip asked here off
            # another book's row had none, only one off Polymarket's own board did
            url = url or P.game_url(k.get("event"))
            if t == "prop":
                legs.append({"id": k["ticker"], "sell": sd != "over"})
            else:   # a line row's Yes may be the market's short side (scan_polymarket.tidy)
                tk = k["ticker"]
                inv = tk.endswith(P.INV)
                legs.append({"id": tk[:-len(P.INV)] if inv else tk, "sell": sd == inv})
    if find:
        return {"ids": [L["id"] for L in legs]}
    if not (os.environ.get("POLYMARKET_KEY_ID", "").strip() and os.environ.get("POLYMARKET_SECRET_KEY", "").strip()):
        raise Unasked("Polymarket's key is not on the server")
    for n in range(RETRIES + 1):
        p, why = P.ask({"legs": legs}, argparse.Namespace(stake=ASK.stake, wait=ASK.wait, polls=1))
        if not p and why and why == getattr(P, "WEEK_FULL", None):   # the week's new combos used (Max, 12-6): asking again won't help
            raise Busy(why)
        busy = not p and bool(re.search(r"\b429\b", str(why or "")))   # (scan_polymarket.call has retried it already)
        if not busy or n == RETRIES or time.time() - T0 + RETRY_GAP > RETRY_BEFORE:
            break
        time.sleep(RETRY_GAP)
    if busy:
        raise Busy("Polymarket was busy (too many requests): press Fetch PM again in a minute")
    if not p:
        raise No("Polymarket: " + str(why or "no maker answered"))
    # legs: the markets and sides asked, so the server can put a slip asked off another book's row on Polymarket's own
    # board, where the Bet button buys it (Max, 12-5: "doesn't let me bet through site")
    return dict({"x": P.slip_x(p), "legs": legs}, **({"url": url} if url else {}))


def on_prophetx(row, own, gen, find):
    import scan_prophetx as X
    if own == "prophetx":
        # (an NFL row's leg carries its outcome and the line its quote names: a scorer's Yes / No, a spread's own side)
        c = {"event": row["event"], "legs": [dict({"id": L["id"], "market": L["market"], "side": side_of(L), "line": L["line"]},
                                                  **{k: L[k] for k in ("outcome", "qline") if L.get(k) is not None}) for L in row["legs"]]}
    else:
        gen = need(gen, "prophetx")

        def build():
            if any(g[0] == "game" for g in gen) or prop_stats(gen) & set(NFL_PROPS):   # (its NFL markets are read with no key)
                got = lookup(gen, row, X.px_nfl_props() if prop_stats(gen) else {}, X.px_nfl_games(NO_ARGS) if any(g[0] == "game" for g in gen) else {}, "prophetx")
                legs = [X.px_leg({"id": k["ticker"], "yes": (sd == "over") if t == "prop" else sd, "side": (sd if t == "prop" else ("over" if sd else "under")), "line": k["line"]})
                        for t, k, sd in got]
                return {"event": got[0][1]["event"], "legs": legs}
            if not (os.environ.get("PROPHETX_ACCESS_KEY") and os.environ.get("PROPHETX_SECRET_KEY")):
                raise Unasked("ProphetX's key is not on the server")
            who = X.px_lines().get(novig.norm(row["player"]))
            if not who:
                raise No("ProphetX has no props up for him")
            same_game(row, who["starts"], "prophetx")
            legs = []
            for (_, _, s, line, sd), L in zip(gen, row["legs"]):
                r = next((r for r in who["lines"].get(s, []) if r["line"] == line), None)
                if not r:
                    raise No(f"ProphetX does not list {words(L)}")
                legs.append({"id": r[sd], "market": r["market"], "side": sd, "line": line})
            return {"event": who["event"], "legs": legs}
        # px_list.py's saved lists first (book_lists); a leg not found there is looked up once more on a fresh read, so a
        # line listed in the last minute is never turned down
        import book_lists
        try:
            c = build()
        except No:
            if isinstance(sys.exc_info()[1], Unasked) or not book_lists.fresh("prophetx"):
                raise
            book_lists.BYPASS["prophetx"] = True
            try:
                for memo in (X._NFL, X._NBAG):
                    memo.clear()
                c = build()
            finally:
                book_lists.BYPASS["prophetx"] = False
    ids = [L["id"] for L in c["legs"]]
    if find:
        return {"ids": ids}
    for n in range(RETRIES + 1):
        got, why = X.ask(c, X.STAKE)   # ProphetX's own fill, $500 (12-8), as on its boards
        if got or why != "refused" or n == RETRIES or time.time() - T0 + RETRY_GAP > RETRY_BEFORE:
            break
        time.sleep(RETRY_GAP)
    if not got and why == "refused":
        raise Busy(f"ProphetX turned the quote away ({X._LAST.get('st') or 'refused'}): press Fetch PM again in a minute")
    if not got:
        # ProphetX's own words with a 400 (Max, 12-6: "won't combine" on Coleman's slip while its app quoted it 3.52x)
        S = getattr(X, "_SAID", {})
        said = f" ({S.get('st')}: {S.get('body')})" if S.get("st") == 400 and S.get("body") else ""
        raise No(("ProphetX: " + str(why or "no maker answered") + said)[:300])
    return {"x": X.slip_x(got[0]), "ids": ids}


ON = {"novig": on_novig, "kalshi": on_kalshi, "polymarket": on_polymarket, "prophetx": on_prophetx}


def price(row, own, league, ask, find=False):
    """{book: {"x", "at", ...} or {"why", "at"}} for the books in `ask`, each asked on a thread of its own."""
    gen, out = generic(row, league), {}
    LEAGUE[0] = league

    def one(b):
        try:
            got = ON[b](row, own, gen, find)
            if not find and not (got.get("x") or 0) > 1:
                raise No(f"{NAME[b]} gave no price")
            out[b] = dict(got, at=time.time())
        except No as e:
            out[b] = dict({"why": str(e), "at": time.time()}, **({"soft": True} if isinstance(e, Unasked) else {}), **({"again": True} if isinstance(e, Busy) else {}))
        except SystemExit as e:   # a script's own stop (a key refused, a market list unread)
            out[b] = {"why": f"{NAME[b]}: {e}"[:200], "at": time.time(), "soft": True}
        except Exception as e:  # noqa: BLE001  one book's failure is that book's answer, not the others'
            out[b] = {"why": f"{NAME[b]} could not be asked ({type(e).__name__}: {e})"[:200], "at": time.time(), "soft": True, "again": True}

    ts = [threading.Thread(target=one, args=(b,), daemon=True) for b in ask if b in ON]
    for t in ts:
        t.start()
    end = time.time() + 75   # 75 s for all of them, not each in turn (the server gives up on them at 100)
    for t in ts:
        t.join(max(0.0, end - time.time()))
    for b in ask:
        if b in ON and b not in out:
            out[b] = {"why": f"{NAME[b]} did not answer", "at": time.time(), "soft": True, "again": True}
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--find", action="store_true", help="only find the legs on each book; ask no price")
    a = ap.parse_args()
    req = json.load(sys.stdin)
    row, own = req["row"], req.get("book") or "novig"
    ask = [b for b in (req.get("ask") or BOOKS) if b in BOOKS]
    out = sys.stdout
    sys.stdout = sys.stderr   # the scripts' own notes are not the answer
    books = price(row, own, req.get("league") or "nba", ask, a.find)
    out.write(json.dumps({"books": books}) + "\n")
    out.flush()
    os._exit(0)   # a thread still waiting on a book does not hold the answer back


if __name__ == "__main__":
    main()
