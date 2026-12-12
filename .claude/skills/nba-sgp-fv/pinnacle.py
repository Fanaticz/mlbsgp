#!/usr/bin/env python3
"""Pinnacle's no-vig soccer prices, for the legs of the corners slips.

  python3 pinnacle.py Albania     # one match: 3-way, goals totals, team corners

Novig's own corner books are often 10c to 16c wide, and the middle of a book
that wide is not a price: 11-12 Albania v Finland, Novig's middle said 49% on
Albania Under 4.5 corners where Pinnacle offered +107 (48.3% before any
margin, 45% after). Pinnacle posts two-way prices on every line, so the
soccer scan reads each leg's fair value here and keeps Novig's book only
where Pinnacle has no such line.

Two calls for the whole soccer board (matches, then prices), public guest
API, standard library only. Corners are a child match ("Albania (Corners)")
of the main one.
"""
import calendar
import difflib
import json
import os
import re
import sys
import time
import urllib.request

import keepalive  # noqa: E402  one connection a host, kept open (keepalive.py)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import novig  # noqa: E402  norm
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "nba-ast-pts-sgp"))
import sgp  # noqa: E402  devig_worst

API = "https://guest.api.arcadia.pinnacle.com/0.1"
KEY = os.environ.get("PINNACLE_GUEST_KEY", "CmX2KcMrXuFmNg6YFbmTxE0y9CIrOi2R")  # the public site's own key
SOCCER = 29
ML_GAP = 0.06   # a match whose 3-way price is this far from Novig's is not the same match


def get(path):
    req = urllib.request.Request(API + path, headers={"X-API-Key": KEY, "Accept": "application/json",
                                                      "User-Agent": "Mozilla/5.0"})
    for i in range(3):
        try:
            with keepalive.urlopen(req, timeout=25) as r:
                return json.load(r)
        except Exception:
            if i == 2:
                raise
            time.sleep(1 + i)


def implied(american):
    return 100 / (american + 100) if american > 0 else -american / (-american + 100)


def two_way(prices):
    """{'over': (fair chance, American price), 'under': ...} or None."""
    by = {p.get("designation"): p.get("price") for p in prices}
    o, u = by.get("over"), by.get("under")
    if not isinstance(o, (int, float)) or not isinstance(u, (int, float)):
        return None
    fo, fu = sgp.devig_worst(implied(o), implied(u))
    return {"over": (fo, int(o)), "under": (fu, int(u))}


def board():
    """Every pregame soccer match: [{home, away, start (epoch s), ml: {home/away:
    (fair, price)}, draw: (fair, price), nowin: {home/away: fair}, goals: {line: two_way}, corners: {(side, line): two_way}}].
    draw and nowin (a side not to win) are devigged worst case; ml is the proportional share.
    Also, for the goals slips (Max, 12-8: "add more soccer"): spread {home's
    goals handicap: {home / away: (fair, price)}}, tt {(side, line): two_way}
    (each team's goals), h1 {line: two_way} (first-half goals), ctot {line:
    two_way} (the match's corners), league (Pinnacle's league id, for btts).
    Half-goal lines only on spreads: a whole or quarter line can push."""
    games, kids = {}, {}
    for m in get(f"/sports/{SOCCER}/matchups?withSpecials=false&brandId=0"):
        if m.get("type") != "matchup" or m.get("isLive"):
            continue
        if m.get("parentId"):
            if m.get("units") == "Corners":
                kids[m["id"]] = m["parentId"]
            continue
        ps = {p.get("alignment"): p.get("name") for p in m.get("participants", [])}
        if not ps.get("home") or not ps.get("away"):
            continue
        try:
            start = calendar.timegm(time.strptime(m["startTime"][:19], "%Y-%m-%dT%H:%M:%S"))   # the time is UTC
        except Exception:
            continue
        games[m["id"]] = {"home": ps["home"], "away": ps["away"], "start": start, "ml": {}, "goals": {}, "corners": {},
                          "spread": {}, "tt": {}, "h1": {}, "ctot": {}, "league": (m.get("league") or {}).get("id")}
    for mk in get(f"/sports/{SOCCER}/markets/straight?primaryOnly=false&withSpecials=false"):
        if mk.get("period") not in (0, 1) or mk.get("status", "open") != "open":
            continue
        mid, prices, kind = mk.get("matchupId"), mk.get("prices") or [], mk.get("type")
        line = next((p.get("points") for p in prices if p.get("points") is not None), None)
        if mk["period"] == 1:   # the first half: its goals total only
            if mid in games and kind == "total" and line is not None and float(line) % 1 == 0.5 and two_way(prices):
                games[mid]["h1"][float(line)] = two_way(prices)
            continue
        if mid in games:
            g = games[mid]
            if kind == "spread" and len(prices) == 2 and all(isinstance(p.get("price"), (int, float)) for p in prices):
                hp = next((p.get("points") for p in prices if p.get("designation") == "home"), None)
                if hp is not None and float(hp) % 1 == 0.5:
                    a, b = prices
                    fa, fb = sgp.devig_worst(implied(a["price"]), implied(b["price"]))
                    pair = {a.get("designation"): (fa, int(a["price"])), b.get("designation"): (fb, int(b["price"]))}
                    if set(pair) == {"home", "away"}:
                        g["spread"][float(hp)] = pair
            elif kind == "team_total" and mk.get("side") in ("home", "away") and line is not None and two_way(prices):
                g["tt"][(mk["side"], float(line))] = two_way(prices)
            elif kind == "moneyline":
                by = {p.get("designation"): p.get("price") for p in prices}
                if all(isinstance(by.get(k), (int, float)) for k in ("home", "draw", "away")):
                    tot = sum(implied(by[k]) for k in ("home", "draw", "away"))
                    g["ml"] = {k: (implied(by[k]) / tot, int(by[k])) for k in ("home", "away")}
                    # The draw, and a side not to win, devigged worst case as every two-way leg is (sgp.devig_worst):
                    # the four devigs of the three prices (sgp.devig_shares). The draw: its lowest share. A side
                    # not to win (no price of its own): one less that side's HIGHEST share. The proportional share
                    # alone gave both the most a devig can (12-8 review: Arsenal -162, draw +321, +460: not to win
                    # 0.402 proportional, 0.393 power; the draw 0.230 and 0.225).
                    # "ml" stays the proportional share: the favourite's band and his win leg are as before.
                    ways = sgp.devig_shares([implied(by[k]) for k in ("home", "draw", "away")])
                    g["draw"] = (min(w[1] for w in ways), int(by["draw"]))   # (the draw slips, 12-8)
                    g["nowin"] = {"home": 1 - max(w[0] for w in ways), "away": 1 - max(w[2] for w in ways)}
            elif kind == "total" and line is not None and two_way(prices):
                g["goals"][float(line)] = two_way(prices)
        elif kids.get(mid) in games and kind == "team_total" and mk.get("side") in ("home", "away") \
                and line is not None and two_way(prices):
            games[kids[mid]]["corners"][(mk["side"], float(line))] = two_way(prices)
        elif kids.get(mid) in games and kind == "total" and line is not None and two_way(prices):
            games[kids[mid]]["ctot"][float(line)] = two_way(prices)
    return [g for g in games.values() if g["ml"]]


BOARD_KEEP_S = 60   # board_kept: a ↻ asks one slip after another, and the board is two large reads


def board_kept():
    """board(), kept in a file for BOARD_KEEP_S: the soccer ↻ (scan.soccer_repin) reads it once a slip, and the
    server asks several slips a minute. A pass reads board() itself, live."""
    import pickle
    import tempfile
    path = os.path.join(tempfile.gettempdir(), "pinnacle_soccer_board.pkl")
    try:
        if time.time() - os.path.getmtime(path) < BOARD_KEEP_S:
            with open(path, "rb") as f:
                return pickle.load(f)
    except Exception:  # noqa: BLE001  no file, or one cut short: read it again
        pass
    out = board()
    try:
        tmp = path + f".{os.getpid()}"
        with open(tmp, "wb") as f:
            pickle.dump(out, f)
        os.replace(tmp, path)
    except Exception:  # noqa: BLE001  not kept: the next ↻ reads it again
        pass
    return out


BTTS = "Both Teams To Score?"
_LEAGUE = {}        # Pinnacle's league id -> (when read, (matchups, markets) or None)


def league_read(lg):
    """One league's matchups and straight markets, specials included (two calls), kept BTTS_KEEP_S: both teams
    to score and the combo markets (combos_league) read the same two. None if the league doesn't answer."""
    hit = _LEAGUE.get(lg)
    if hit and time.time() - hit[0] < BTTS_KEEP_S:
        return hit[1]
    try:
        got = (get(f"/leagues/{lg}/matchups?brandId=0"), get(f"/leagues/{lg}/markets/straight"))
    except Exception:  # noqa: BLE001
        got = None
    _LEAGUE[lg] = (time.time(), got)
    return got
BTTS_KEEP_S = 300   # a league's prices are read once in this long: a pass asks for one match after another
_BTTS = {}          # Pinnacle's league id -> (when read, {(home, away, start): {"yes" / "no": (fair, price)}})


def btts_league(lg):
    """Both teams to score on every pregame match of one league: {(home, away, start): {"yes" / "no":
    (fair, price)}}. A "special" under the match; two calls (the whole sport's specials are 50 MB).
    {} if the league doesn't answer."""
    hit = _BTTS.get(lg)
    if hit and time.time() - hit[0] < BTTS_KEEP_S:
        return hit[1]
    out = {}
    got = league_read(lg)
    if not got:
        _BTTS[lg] = (time.time(), out)
        return out
    mus, mks = got
    mine, sides, parent = {}, {}, {}
    for m in mus:
        sp = m.get("special") or {}
        if m.get("type") == "special" and sp.get("description") == BTTS and m.get("parentId") and not m.get("isLive"):
            mine[m["id"]] = m["parentId"]
            sides[m["id"]] = {p.get("id"): (p.get("name") or "").lower() for p in m.get("participants", [])}
        elif m.get("type") == "matchup" and not m.get("parentId"):
            ps = {p.get("alignment"): p.get("name") for p in m.get("participants", [])}
            try:
                parent[m["id"]] = (ps.get("home"), ps.get("away"), calendar.timegm(time.strptime(m["startTime"][:19], "%Y-%m-%dT%H:%M:%S")))
            except Exception:
                continue
    for mk in mks:
        sid = mk.get("matchupId")
        if sid not in mine or mine[sid] not in parent or mk.get("period") != 0 or mk.get("type") != "moneyline":
            continue
        by_name = {sides[sid].get(p.get("participantId")): p.get("price") for p in mk.get("prices") or []}
        y, n = by_name.get("yes"), by_name.get("no")
        if isinstance(y, (int, float)) and isinstance(n, (int, float)):
            fy, fn = sgp.devig_worst(implied(y), implied(n))
            out[parent[mine[sid]]] = {"yes": (fy, int(y)), "no": (fn, int(n))}
    _BTTS[lg] = (time.time(), out)
    return out


def btts(game):
    """Sets the match's "btts" ({"yes" / "no": (fair, price)}, or None where Pinnacle has none) off its
    league's (btts_league), and returns it."""
    if "btts" not in game:
        game["btts"] = btts_league(game["league"]).get((game["home"], game["away"], game["start"])) if game.get("league") else None
    return game["btts"]


# Pinnacle's combo markets on a match (Max, 12-12: "Anyway to add pinnacle SGP devig", then "Would be a good FV check.
# And correlation check"): "Moneyline and Total Goals" (Liverpool & Over 2.5, Draw & Under 2.5, ... six outcomes),
# "Both Teams To Score and Moneyline" (Yes & Liverpool, ...). Each is a special under the match, as both teams to score
# is, its outcomes the participants. Devigged across all its outcomes, the shares are Pinnacle's own fair value on a
# two-leg slip of those legs: a check on the bot's joint and the r it used, never the fair value itself.
_COMBO_SPLIT = re.compile(r"\s+(?:&|and)\s+", re.I)
_COMBO_TOT = re.compile(r"^(over|under)\s+(\d+(?:\.\d+)?)$", re.I)


def combo_part(text, home, away):
    """One side of a combo outcome's name: ("ml", "home" / "draw" / "away"), ("tot", (way, line)),
    ("btts", "yes" / "no"), or None."""
    t = text.strip().lower()
    for side, name in (("home", home), ("away", away)):
        if name and t == name.strip().lower():
            return ("ml", side)
    if t == "draw":
        return ("ml", "draw")
    if t in ("yes", "no"):
        return ("btts", t)
    m = _COMBO_TOT.match(t)
    if m:
        return ("tot", (m.group(1), float(m.group(2))))
    return None


def combos_league(lg):
    """Every pregame match's two-way combo markets in one league: {(home, away, start): [{"desc", "outs":
    [{dim: value}], "price": [American], "shares": devig_shares' methods}]}. A special is kept only where every one of
    its outcomes reads as two legs on two different markets (combo_part) and is priced."""
    got = league_read(lg)
    if not got:
        return {}
    mus, mks = got
    parent, specs = {}, {}
    for m in mus:
        if m.get("type") == "matchup" and not m.get("parentId"):
            ps = {p.get("alignment"): p.get("name") for p in m.get("participants", [])}
            try:
                parent[m["id"]] = (ps.get("home"), ps.get("away"), calendar.timegm(time.strptime(m["startTime"][:19], "%Y-%m-%dT%H:%M:%S")))
            except Exception:  # noqa: BLE001
                continue
    for m in mus:
        if m.get("type") != "special" or m.get("isLive") or m.get("parentId") not in parent:
            continue
        home, away, _ = parent[m["parentId"]]
        outs, ok = {}, True
        for p in m.get("participants", []):
            parts = _COMBO_SPLIT.split(p.get("name") or "")
            got_p = [combo_part(x, home, away) for x in parts]
            if len(parts) != 2 or None in got_p or got_p[0][0] == got_p[1][0]:
                ok = False
                break
            outs[p.get("id")] = dict(got_p)
        dims = {frozenset(v) for v in outs.values()}
        if ok and len(outs) >= 3 and len(dims) == 1:
            specs[m["id"]] = (m["parentId"], (m.get("special") or {}).get("description") or "", outs)
    out = {}
    for mk in mks:
        sid = mk.get("matchupId")
        if sid not in specs or mk.get("period") != 0 or mk.get("type") != "moneyline":
            continue
        pid, desc, outs = specs.pop(sid)
        by = {p.get("participantId"): p.get("price") for p in mk.get("prices") or []}
        if set(by) != set(outs) or not all(isinstance(v, (int, float)) for v in by.values()):
            continue
        ids = list(outs)
        out.setdefault(parent[pid], []).append({"desc": desc, "outs": [outs[i] for i in ids], "price": [int(by[i]) for i in ids],
                                                "shares": sgp.devig_shares([implied(by[i]) for i in ids])})
    return out


def combos(game):
    """Sets the match's "combos" (combos_league's list for it, [] where Pinnacle has none) and returns it."""
    if "combos" not in game:
        try:
            game["combos"] = combos_league(game["league"]).get((game["home"], game["away"], game["start"]), []) if game.get("league") else []
        except Exception:  # noqa: BLE001  a check only: no combos, nothing else changes
            game["combos"] = []
    return game["combos"]


TENNIS = 33


def tennis():
    """Every pregame tennis match, with each two-way price's no-vig value:
    [{home, away, start (epoch s), league, ml: {home / away: (fair, price)},
    totals: {games line: {over / under: (fair, price)}}, spreads: {home's
    games handicap: {home / away: (fair, price)}}}]. Pinnacle keeps the
    moneyline on the match and the games lines on a child match ("(Games)").
    Half-game lines only: a whole line can push. Two calls."""
    games, kids = {}, {}
    for m in get(f"/sports/{TENNIS}/matchups?withSpecials=false&brandId=0"):
        if m.get("type") != "matchup" or m.get("isLive"):
            continue
        if m.get("parentId"):
            if m.get("units") == "Games":
                kids[m["id"]] = m["parentId"]
            continue
        ps = {x.get("alignment"): x.get("name") for x in m.get("participants", [])}
        if not ps.get("home") or not ps.get("away"):
            continue
        try:
            start = calendar.timegm(time.strptime(m["startTime"][:19], "%Y-%m-%dT%H:%M:%S"))   # the time is UTC
        except Exception:
            continue
        games[m["id"]] = {"home": ps["home"], "away": ps["away"], "start": start, "league": (m.get("league") or {}).get("name", ""),
                          "ml": {}, "totals": {}, "spreads": {}}
    for mk in get(f"/sports/{TENNIS}/markets/straight?primaryOnly=false&withSpecials=false"):
        if mk.get("period") != 0 or mk.get("status", "open") != "open":
            continue
        mid, prices, kind = mk.get("matchupId"), mk.get("prices") or [], mk.get("type")
        if len(prices) != 2 or not all(isinstance(x.get("price"), (int, float)) for x in prices):
            continue
        a, b = prices
        fa, fb = sgp.devig_worst(implied(a["price"]), implied(b["price"]))
        pair = {a.get("designation"): (fa, int(a["price"])), b.get("designation"): (fb, int(b["price"]))}
        if mid in games and kind == "moneyline" and set(pair) == {"home", "away"}:
            games[mid]["ml"] = pair
        elif kids.get(mid) in games and kind == "total" and set(pair) == {"over", "under"}:
            line = a.get("points")
            if line is not None and float(line) % 1 == 0.5:
                games[kids[mid]]["totals"][float(line)] = pair
        elif kids.get(mid) in games and kind == "spread" and set(pair) == {"home", "away"}:
            line = next((x.get("points") for x in prices if x.get("designation") == "home"), None)
            if line is not None and float(line) % 1 == 0.5:
                games[kids[mid]]["spreads"][float(line)] = pair
    return [g for g in games.values() if g["ml"]]


COLLEGE = {"NCAAB": 493, "NCAAF": 880, "NBA": 487}   # Pinnacle's league ids (NBA: game_lines.py --cover lists Pinnacle's lines; no NBA leg is priced off them since 12-9)


def lines(league):
    """Every pregame game in a college league, with each two-way line's no-vig
    price: [{home, away, start (epoch s), mk: {(period, kind, side, points):
    {designation: (fair chance, American price)}}}]. period 0 is the game, 1
    the first half, 3 the first quarter (the NBA's, listed by game_lines.py --cover). kind 'spread' is keyed by the home team's points
    (designations home / away), 'total' by the line (over / under),
    'team_total' by side ('home' / 'away') and line, 'moneyline' by nothing.
    Two calls, alt lines included."""
    lg = COLLEGE[league]
    games = {}
    for m in get(f"/leagues/{lg}/matchups?brandId=0"):
        if m.get("type") != "matchup" or m.get("isLive") or m.get("parentId"):
            continue
        ps = {p.get("alignment"): p.get("name") for p in m.get("participants", [])}
        if not ps.get("home") or not ps.get("away"):
            continue
        try:
            start = calendar.timegm(time.strptime(m["startTime"][:19], "%Y-%m-%dT%H:%M:%S"))   # the time is UTC
        except Exception:
            continue
        games[m["id"]] = {"home": ps["home"], "away": ps["away"], "start": start, "mk": {}}
    for mk in get(f"/leagues/{lg}/markets/straight?primaryOnly=false"):
        g, kind, prices = games.get(mk.get("matchupId")), mk.get("type"), mk.get("prices") or []
        if not g or mk.get("period") not in (0, 1, 3) or mk.get("status", "open") != "open" or len(prices) != 2:
            continue
        a, b = prices
        if not all(isinstance(x.get("price"), (int, float)) for x in prices):
            continue
        fa, fb = sgp.devig_worst(implied(a["price"]), implied(b["price"]))
        if kind == "spread":
            pts = next((x.get("points") for x in prices if x.get("designation") == "home"), None)
            side = None
        elif kind in ("total", "team_total"):
            pts, side = a.get("points"), mk.get("side") if kind == "team_total" else None
        elif kind == "moneyline":
            pts, side = 0.0, None
        else:
            continue
        if pts is None or (kind == "team_total" and side not in ("home", "away")):
            continue
        g["mk"][(mk["period"], kind, side, float(pts))] = {a["designation"]: (fa, int(a["price"])), b["designation"]: (fb, int(b["price"]))}
    return [g for g in games.values() if g["mk"]]


def college_match(games, away, home, start):
    """Pinnacle's game for Novig's "away @ home", or None: same tip (10 min)
    and both names close. `away` / `home` are lists of the names Novig uses
    for each team (its short code and, where it lists a team total, the full name)."""
    best = (0.0, None)
    for g in games:
        if abs(g["start"] - start) > 600:
            continue
        s = max(alike(n, g["away"]) for n in away) + max(alike(n, g["home"]) for n in home)
        if s > best[0]:
            best = (s, g)
    return best[1] if best[0] >= 1.3 else None


def alike(a, b):
    a, b = novig.norm(a), novig.norm(b)
    if a == b:
        return 1.0
    if a and b and (a in b or b in a):
        return 0.9
    return difflib.SequenceMatcher(None, a, b).ratio()


def match(games, fav, dog, start, p_fav):
    """(game, favourite's side) for Novig's match, or (None, None). Same
    kickoff, both names close, and a 3-way price near Novig's: a wrong match
    would price the slip off another game."""
    best = (0.0, None, None)
    for g in games:
        if abs(g["start"] - start) > 600:
            continue
        for side, other in (("home", "away"), ("away", "home")):
            s = alike(fav, g[side]) + alike(dog, g[other])
            if s > best[0]:
                best = (s, g, side)
    s, g, side = best
    # p_fav None: no 3-way check (a ↻ of a row with no win leg; the names and the kickoff still have to agree)
    if g is None or s < 1.3 or (p_fav is not None and abs(g["ml"][side][0] - p_fav) > ML_GAP):
        return None, None
    return g, side


# Today's NBA main lines (moved here from dk_api.py 12-8, when DraftKings was taken out: Max, 12-8, "Delete
# everything related to DK"). Pinnacle lists each player prop as a "special" matchup (Over/Under participants, one
# straight "total" market), which is its main line. The NBA and NBA Teammates pages price the plug-in r at these
# lines (server.js /api/pinnacle/nba-props: python3 pinnacle.py --nba-props).
NBA_LEAGUE = os.environ.get("PINNACLE_NBA_LEAGUE_ID", "487")
NBA_STATS = {"Points": "pts", "Rebounds": "reb", "Assists": "ast", "Threes Made": "tpm", "Pts & Rebs & Asts": "pra"}
NBA_PROP_RE = re.compile(r"^(.+?)\s+Total\s+(.+)$")


def nba_props():
    """Today's NBA main lines from Pinnacle's guest API: every pregame player
    prop (points, rebounds, assists, threes, PRA) with both prices, and each
    game's main total and team totals. Two league-wide calls."""
    lid = NBA_LEAGUE
    matchups = get(f"/leagues/{lid}/matchups")
    markets = get(f"/leagues/{lid}/markets/straight")
    by_mid = {}
    for mk in markets:
        if mk.get("period") == 0 and not mk.get("isAlternate"):
            by_mid.setdefault(mk.get("matchupId"), []).append(mk)

    def two_way(prices, key):  # (this function's own: both sides by designation or participant)
        """{line, over, under} from a market's two prices; None unless both
        sides are there at the same line."""
        sides = {}
        for pr in prices:
            side = key(pr)
            if side in ("over", "under") and isinstance(pr.get("price"), (int, float)) \
                    and isinstance(pr.get("points"), (int, float)):
                sides[side] = pr
        if len(sides) < 2 or sides["over"]["points"] != sides["under"]["points"]:
            return None
        return {"line": float(sides["over"]["points"]),
                "over": int(sides["over"]["price"]), "under": int(sides["under"]["price"])}

    games, props = [], []
    for m in matchups:
        if m.get("isLive") or (m.get("status") not in (None, "pending")):
            continue
        if m.get("type") == "matchup" and not m.get("parentId") and m.get("units") == "Regular":
            ps = {p.get("alignment"): p.get("name") for p in m.get("participants", [])}
            g = {"id": m.get("id"), "start": m.get("startTime", ""),
                 "home": ps.get("home"), "away": ps.get("away"), "total": None,
                 "team_total": {}}
            for mk in by_mid.get(m.get("id"), []):
                if mk.get("type") == "total":
                    g["total"] = two_way(mk.get("prices", []), lambda pr: pr.get("designation"))
                elif mk.get("type") == "team_total" and mk.get("side") in ("home", "away"):
                    tt = two_way(mk.get("prices", []), lambda pr: pr.get("designation"))
                    if tt:
                        g["team_total"][mk["side"]] = tt
            games.append(g)
        elif m.get("type") == "special" and (m.get("special") or {}).get("category") == "Player Props":
            hit = NBA_PROP_RE.match((m["special"].get("description") or "").strip())
            stat = NBA_STATS.get(hit.group(2)) if hit else None
            if not stat:
                continue
            side_of = {p.get("id"): (p.get("name") or "").lower() for p in m.get("participants", [])}
            for mk in by_mid.get(m.get("id"), []):
                if mk.get("type") != "total":
                    continue
                tw = two_way(mk.get("prices", []), lambda pr: side_of.get(pr.get("participantId")))
                if tw:
                    props.append({"player": hit.group(1), "stat": stat, **tw,
                                  "game_id": m.get("parentId"), "start": m.get("startTime", "")})
                break
    games.sort(key=lambda g: g["start"])
    return {"ok": True, "source": "pinnacle-api", "league_id": lid,
            "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "games": games, "props": props}


def main():
    if sys.argv[1:] == ["--nba-props"]:
        print(json.dumps(nba_props()))
        return
    want = novig.norm(" ".join(sys.argv[1:]))
    for g in board():
        if want and want not in novig.norm(g["home"]) and want not in novig.norm(g["away"]):
            continue
        print(f"{g['home']} v {g['away']} · {time.strftime('%m-%d %H:%M UTC', time.gmtime(g['start']))}")
        for k in ("home", "away"):
            print(f"  {g[k]} win: {g['ml'][k][1]:+d}, fair {g['ml'][k][0]:.1%}")
        for line, t in sorted(g["goals"].items()):
            if line % 1 == 0.5:
                print(f"  goals {line}: Over {t['over'][1]:+d} / Under {t['under'][1]:+d}, fair Over {t['over'][0]:.1%}")
        for (side, line), t in sorted(g["corners"].items()):
            print(f"  {g[side]} corners {line}: Over {t['over'][1]:+d} / Under {t['under'][1]:+d}, "
                  f"fair Over {t['over'][0]:.1%} / Under {t['under'][0]:.1%}")


if __name__ == "__main__":
    main()
