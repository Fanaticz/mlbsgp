#!/usr/bin/env python3
"""Sportsbooks' two-way prices beside the exchanges' books: a leg's fair value is a blend.

  python3 sharp.py "Buddy Hield"            # every two-way line the books post on him
  python3 sharp.py "Buddy Hield" reb 3.5    # one line, with the blend of a 44.2% exchange fair

Why (Max, 12-3): every leg was priced off the exchanges alone (Novig's book and Kalshi's), and
when those lean one way and the sportsbooks the other, nothing caught it. Hield Over 3.5
rebounds read +126 off Novig's book with the sharp screen at +135, and the slip showed
+11.8% where +8.8% was nearer; Rattler 2+ passing TDs + Olave's touchdown showed +9.7% and
priced again at -0.5%.

The books read, two-way lines only (Max: "Don't do FD one way. Just two way"):
  Pikkit     every book linked there (Max, 12-3: "pull all books lines via Pikkit instead of
             just fd and pinny. And just do average FV. Say which books"): the server reads
             each player's picks and Pikkit's bet slip answers every book's price on each
             (server.js, nvPkLinesRead): FanDuel, DraftKings, Pinnacle, BetMGM, Caesars,
             Fanatics... the most even line of each stat and the next. Not Novig, Kalshi,
             Polymarket or ProphetX: the exchanges' side already. Asked of the server with
             the key it started this process with (SHARP_PK_URL, SHARP_PK_KEY); a pass does
             not wait for a player not read yet (he comes in on the next pass), a row's
             refresh waits up to PK_WAIT.
  Pinnacle   its guest API, two calls a league: NBA points, rebounds, assists, threes, PRA;
             NFL yards, receptions, attempts, completions, passing TDs and Over / Under 0.5
             touchdowns (a two-way anytime touchdown). Used where Pikkit has no Pinnacle price.
  FanDuel    its public site API: each player's Over / Under main line a stat. Used where
             Pikkit has no FanDuel price.
A book's pair is devigged worst case (sgp.devig_worst), as every book here is.

The blend (blend): the books' fair value is the plain average of each book's own (every
book alike); it has W_BOOKS (0.40) beside the exchanges' 0.60, or W_ONE (0.20) when one
book posts the line. Where the books' average and the exchanges' are more than GAP (3
points of chance) apart, each side takes the lower of the two and the leg is flagged
(note["warn"]): the page shows it. A leg with no book line is the exchanges' as it was.
The note names the books (note["nm"]), for the page: "books -128 (FD, Pinny, DK)".

A leg is matched on the player's name, the stat and the exact line. Read once a league and
kept CACHE_S on disk (a refresh is a process of its own). Off since 12-9 (ON, below); SHARP_BLEND=1 turns it on.

Two checks for a line that moved (Max, 12-6, Doubs 29+ receiving yards at +103 with the books on 19.5 and 20.5):
  moved     Pikkit's read of a player can be 45 minutes old. Where Pinnacle's or FanDuel's own feed is newer and
            has that book on other lines of the stat, Pikkit's read of the stat is left out.
  shifted   an NFL yards leg no book posts: each book's nearest line carried to the leg's on nfl_shift's curve.
            Where that is over GAP from the exchanges', the leg takes the lower of the two (note["shift"], warn).
"""
import concurrent.futures
import json
import os
import re
import sys
import tempfile
import time
import urllib.parse
import urllib.request

import keepalive  # noqa: E402  one connection a host, kept open (keepalive.py)

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import books  # noqa: E402  FanDuel's site API (_fd_get, fd_events)
import novig  # noqa: E402  norm
import pinnacle  # noqa: E402  get
import sgp  # noqa: E402  devig_worst, american

# Off since 12-9 (Max: "The 2 lines should always use poly and Kalshi and Novig ... Only FV we use pinny for is soccer";
# "The FV should be the same way. Everywhere should but soccer"): a leg's fair value is the exchanges' alone, on
# every board. SHARP_BLEND=1 brings the sportsbooks' blend (Pikkit's books and Pinnacle) back.
ON = os.environ.get("SHARP_BLEND", "0") == "1"
W_EXCH, W_BOOKS, W_ONE = 0.60, 0.40, 0.20
EXCH = {"novig", "kalshi", "polymarket", "prophetx"}   # the exchanges' side of the blend, never a book here
GAP = 0.03
CACHE_S = 300
CACHE = os.path.join(tempfile.gettempdir(), "nba_sgp_sharp.json")
NAME = {"pin": "Pinny", "fd": "FD"}   # (and every book Pikkit names: _PK_NAMES)
PK_URL, PK_KEY = os.environ.get("SHARP_PK_URL"), os.environ.get("SHARP_PK_KEY")
PK_WAIT = 8000   # ms a price waits on Pikkit for a player it hasn't read (once a player)
PK_SLOW = {"n": 0}   # answers that came back unread: past 3 in a process, it stops waiting (Pikkit slow or down)
_PKM, _PK_NAMES = {}, {}   # norm(name) -> (when asked, {stat: {line: {book: [q over, q under]}}} or None); book -> its name
_PK_AT = {}    # norm(name) -> when the server read him off Pikkit (seconds): its answer can be up to 45 minutes old
_AT = {}       # (league, norm(name), book) -> when Pinnacle's or FanDuel's own feed read him (seconds)
PIN_LEAGUE = {"nba": 487, "nfl": 889}
PIN_STATS = {"nba": {"Points": "pts", "Rebounds": "reb", "Assists": "ast", "Threes Made": "tpm", "3 Point FG": "tpm",
                     "Pts & Rebs & Asts": "pra", "Pts+Rebs+Asts": "pra"},
             "nfl": {"Receiving Yards": "yds", "Receptions": "rec", "Touchdowns": "td", "Passing Yards": "pyds",
                     "Rushing Yards": "ryds", "Rush Attempts": "car", "Pass Attempts": "att", "Pass Completions": "cmp",
                     "Completions": "cmp", "Touchdown Passes": "ptd", "TD Passes": "ptd", "Passing Touchdowns": "ptd",
                     "Rushing & Receiving Yards": "rry", "Rush & Rec Yards": "rry"}}
FD_TABS = {"nba": ("player-points", "player-rebounds", "player-assists", "player-threes", "player-combos"),
           "nfl": ("passing-props", "receiving-props", "rushing-props")}
# FanDuel's market type, less "PLAYER_<letter>_" and a trailing _LOW / _MEDIUM / _HIGH
FD_STATS = {"nba": {"TOTAL_POINTS": "pts", "TOTAL_REBOUNDS": "reb", "TOTAL_ASSISTS": "ast",
                    "TOTAL_MADE_3_POINT_FIELD_GOALS": "tpm", "TOTAL_POINTS_+_REB_+_AST": "pra",
                    "TOTAL_POINTS_+_REBOUNDS": "pr", "TOTAL_POINTS_+_ASSISTS": "pa", "TOTAL_REBOUNDS_+_ASSISTS": "ra"},
            "nfl": {"PASSING_YARDS": "pyds", "PASSING_TOUCHDOWNS": "ptd", "RECEIVING_YARDS": "yds", "RECEPTIONS": "rec",
                    "RUSHING_YARDS": "ryds", "RUSHING_+_RECEIVING_YARDS": "rry", "PASS_ATTEMPTS": "att",
                    "PASSING_ATTEMPTS": "att", "PASS_COMPLETIONS": "cmp", "PASSING_COMPLETIONS": "cmp",
                    "RUSHING_ATTEMPTS": "car", "RUSH_ATTEMPTS": "car"}}
LEAGUE_OF = {s: lg for lg, m in FD_STATS.items() for s in m.values()}
LEAGUE_OF.update({s: lg for lg, m in PIN_STATS.items() for s in m.values()})
ERRORS = {}    # book -> why its last read failed
_MEM = {}      # league -> {name: {stat: {line: {book: [q over, q under]}}}}, this process's read
_ONE, _NAMES = {}, {}   # (league, name) -> the same, read for one row's refresh; league -> the names asked for so far
ASKED = 4      # more names than this in one process is a pass (load)
OLD_S = 900    # a read older than this is not a price; a refresh reads again only past it


def league_of(stat):
    """"nba" or "nfl" for a stat the books post two-way, else None (no blend for it)."""
    return LEAGUE_OF.get(stat)


def _pin(league):
    """{name: {stat: {line: [q over, q under]}}} of Pinnacle's pregame player props."""
    lid, stats, out = PIN_LEAGUE[league], PIN_STATS[league], {}
    matchups = pinnacle.get(f"/leagues/{lid}/matchups")
    prices = {}
    for mk in pinnacle.get(f"/leagues/{lid}/markets/straight"):
        if mk.get("period") == 0 and mk.get("type") == "total" and not mk.get("isAlternate"):
            prices.setdefault(mk.get("matchupId"), mk)
    for m in matchups:
        sp = m.get("special") or {}
        if m.get("type") != "special" or sp.get("category") != "Player Props" or m.get("isLive"):
            continue
        hit = re.match(r"^(.+?)\s+Total\s+(.+)$", (sp.get("description") or "").strip())
        stat = stats.get(hit.group(2).strip()) if hit else None
        mk = prices.get(m.get("id"))
        if not stat or not mk:
            continue
        side = {p.get("id"): (p.get("name") or "").lower() for p in m.get("participants", [])}
        got = {}
        for pr in mk.get("prices", []):
            s = side.get(pr.get("participantId"))
            if s in ("over", "under") and isinstance(pr.get("price"), (int, float)) and isinstance(pr.get("points"), (int, float)):
                got[s] = (float(pr["points"]), books.implied(pr["price"]))
        if len(got) == 2 and got["over"][0] == got["under"][0]:
            out.setdefault(novig.norm(hit.group(1)), {}).setdefault(stat, {})[str(got["over"][0])] = [got["over"][1], got["under"][1]]
    return out


def _fd_game(league, event_id):
    """{name: {stat: {line: [q over, q under]}}} of one FanDuel game's two-way lines."""
    out, stats = {}, FD_STATS[league]

    def tab_markets(tab):
        try:
            return books._fd_get(f"event-page?_ak={books.FD_KEY}&eventId={event_id}&tab={tab}")["attachments"].get("markets", {})
        except Exception:  # noqa: BLE001  a tab a game does not have
            return {}
    # the game's tabs at once: one after another they took 12 seconds, and a Bet press waits on this
    with concurrent.futures.ThreadPoolExecutor(len(FD_TABS[league])) as pool:
        pages = list(pool.map(tab_markets, FD_TABS[league]))
    for markets in pages:
        for m in markets.values():
            hit = re.fullmatch(r"PLAYER_[A-Z]+_(.+?)(?:_(?:LOW|MEDIUM|HIGH))?", m.get("marketType") or "")
            stat = stats.get(hit.group(1)) if hit else None
            if not stat or m.get("marketStatus") != "OPEN":
                continue
            got = {}
            for rn in m.get("runners") or []:
                name, _, s = (rn.get("runnerName") or "").rpartition(" ")
                try:
                    q = books.implied(rn["winRunnerOdds"]["americanDisplayOdds"]["americanOdds"])
                    line = float(rn["handicap"])
                except (KeyError, TypeError, ValueError):
                    continue
                if s.lower() in ("over", "under") and rn.get("runnerStatus") == "ACTIVE" and line > 0:
                    got[s.lower()] = (novig.norm(name), line, q)
            if len(got) == 2 and got["over"][:2] == got["under"][:2]:
                out.setdefault(got["over"][0], {}).setdefault(stat, {})[str(got["over"][1])] = [got["over"][2], got["under"][2]]
    return out


def _disk():
    try:
        with open(CACHE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _keep(c):
    try:
        with open(CACHE + ".tmp", "w") as f:
            json.dump(c, f)
        os.replace(CACHE + ".tmp", CACHE)
    except OSError:
        pass


def load(league, name=None):
    """{name: {stat: {line: {book: [q over, q under]}}}} for the league. With `name` (a refresh of
    one row) only his FanDuel game is read again when it is old; a pass reads every game."""
    if not ON or league not in PIN_LEAGUE:
        return {}
    if league in _MEM:
        return _MEM[league]
    if name:
        # A refresh asks for a row's two or three players; a pass asks for everyone. More than ASKED names in
        # one process is a pass: every game is read once and kept (_MEM). One player's answer is kept too.
        if (league, name) in _ONE:
            return _ONE[(league, name)]
        _NAMES.setdefault(league, set()).add(name)
        if len(_NAMES[league]) > ASKED:
            name = None
    c, now, dirty = _disk(), time.time(), False
    # A refresh takes a read up to OLD_S old as it is (a Bet press should not wait on FanDuel); a pass reads again after CACHE_S.
    fresh = lambda k: k in c and now - c[k]["at"] <= (OLD_S if name else CACHE_S)   # noqa: E731
    k = f"{league}:pin"
    if not fresh(k):
        try:
            c[k] = {"at": now, "players": _pin(league)}
            dirty = True
        except Exception as e:  # noqa: BLE001  a book being down must not stop a price
            ERRORS["pin"] = f"{type(e).__name__}: {e}"[:160]
            print(f"sharp: Pinnacle was not read ({ERRORS['pin']})", file=sys.stderr)
    try:
        k = f"{league}:fd:events"
        if not fresh(k) and not (name and k in c):   # one row's refresh takes the list of games as it has it
            c[k] = {"at": now, "list": books.fd_events(league)}
            dirty = True
        for eid, _ in c[k]["list"]:
            g = f"{league}:fd:{eid}"
            if fresh(g) or (name and g in c and name not in c[g]["players"]):
                continue
            c[g] = {"at": now, "players": _fd_game(league, eid)}
            dirty = True
            if name and name in c[g]["players"]:
                break   # one row's refresh: his game is read, the others can wait for a pass
    except Exception as e:  # noqa: BLE001
        ERRORS["fd"] = f"{type(e).__name__}: {e}"[:160]
        print(f"sharp: FanDuel was not read ({ERRORS['fd']})", file=sys.stderr)
    if dirty:
        _keep({k: v for k, v in c.items() if now - v["at"] <= 6 * 3600})
    out = {}
    for k, v in c.items():
        lg, book = k.split(":")[:2]
        if lg != league or "players" not in v or now - v["at"] > OLD_S:   # an old read is not a price
            continue
        for nm, stats in v["players"].items():
            _AT[(league, nm, book)] = max(v["at"], _AT.get((league, nm, book), 0))
            for stat, lines in stats.items():
                for line, pair in lines.items():
                    out.setdefault(nm, {}).setdefault(stat, {}).setdefault(line, {})[book] = pair
    if not name:
        _MEM[league] = out
    else:
        _ONE[(league, name)] = out
    return out


def pikkit(name, league):
    """{stat: {line: {book: [q over, q under]}}} of every book Pikkit has on the player, from the server
    (it reads Pikkit; this process only asks it). {} where it has none yet, or Pikkit is not connected."""
    if not ON or not PK_URL or not PK_KEY or not name:
        return {}
    nm = novig.norm(name)
    hit = _PKM.get(nm)
    if hit and time.time() - hit[0] < (120 if hit[1] else 30):
        return hit[1] or {}
    # A price waits for him, a pass's too (Max, 12-3, Buzelis's legs with Pinny and FD only: a pass that didn't wait
    # priced every player before Pikkit had read him, and a Kalshi tab is only priced on a Fetch). Once a player:
    # asked again (another line of his), he is not waited on; nor anyone once Pikkit has been slow 3 times.
    wait = 0 if hit or PK_SLOW["n"] >= 3 else PK_WAIT
    got = None
    try:
        q = urllib.parse.urlencode({"name": name, "wait": wait})
        req = urllib.request.Request(f"{PK_URL}/api/internal/pikkit-lines?{q}", headers={"X-Sharp-Key": PK_KEY})
        with keepalive.urlopen(req, timeout=wait / 1000 + 4) as r:
            j = json.load(r)
        if j.get("pending") and wait:
            PK_SLOW["n"] += 1
        if j.get("lines") is not None:
            got = {st: {str(float(ln)): {b: q for b, q in bk.items() if b not in EXCH} for ln, bk in ls.items()}
                   for st, ls in j["lines"].items()}
            _PK_NAMES.update(j.get("names") or {})
            if j.get("at"):
                _PK_AT[nm] = float(j["at"]) / 1000
    except Exception as e:  # noqa: BLE001  the server being busy must not stop a price
        ERRORS["pikkit"] = f"{type(e).__name__}: {e}"[:160]
    _PKM[nm] = (time.time(), got)
    return got or {}


def _all(name, stat, league):
    """{line: {book: [q over, q under]}} for his stat: Pikkit's books, with Pinnacle's and FanDuel's own
    feeds where Pikkit has no price from them."""
    nm = novig.norm(name)
    own = (load(league, nm).get(nm) or {}).get(stat, {})
    pk = pikkit(name, league).get(stat, {})
    if pk and moved(league, nm, own, pk):
        pk = {}
    out = {ln: dict(bk) for ln, bk in pk.items()}
    for ln, bk in own.items():
        for b, q in bk.items():
            out.setdefault(ln, {}).setdefault(b, q)
    return out


def moved(league, nm, own, pk):
    """True where Pikkit's read of a stat is older than Pinnacle's or FanDuel's own feed and that feed has the book
    on other lines now: the line moved since Pikkit was read, so none of that read's books are a price on it (Max,
    12-6, Doubs 29+ receiving yards: Pikkit's books on 28.5 at +100, read before his line went to 19.5 at FanDuel and
    20.5 at Pinnacle; the leg priced at +103 with FanDuel's own 30+ at +172)."""
    at = _PK_AT.get(nm)
    for b in ("pin", "fd"):
        mine = {ln for ln, bk in own.items() if b in bk}
        theirs = {ln for ln, bk in pk.items() if b in bk}
        if mine and theirs and not theirs & mine and (at is None or _AT.get((league, nm, b), 0) > at):
            return True
    return False


def book_name(b):
    return _PK_NAMES.get(b) or NAME.get(b) or b


def lines(name, stat, line, league=None):
    """{book: [q over, q under]} the books post on this exact line, or {}."""
    league = league or league_of(stat)
    if not ON or not league or line is None:
        return {}
    return _all(name, stat, league).get(str(float(line)), {})


def blend(fo, fu, name, stat, line, league=None):
    """(Over, Under, note) for a leg whose exchange fair values are fo and fu (fu may be None).
    note is None where no book posts the line; else {"ex": the exchanges' Over, "bk": the books'
    blended Over, "books": {book: [Over, Under] American as posted}, "warn": more than GAP apart}."""
    try:
        got = lines(name, stat, line, league) if fo is not None and 0 < fo < 1 else {}
    except Exception as e:  # noqa: BLE001  never between a leg and its price
        print(f"sharp: {type(e).__name__}: {e}", file=sys.stderr)
        got = {}
    got = {b: q for b, q in got.items() if b not in EXCH and 0 < q[0] < 1 and 0 < q[1] < 1 and q[0] + q[1] >= 1}
    if not got:
        near = nearest(name, stat, line, league) if fo is not None else {}
        chk = shifted(name, stat, line, league) if fo is not None and 0 < fo < 1 else None
        if chk and (abs(fo - chk["bk"]) > GAP or (fu is not None and abs(fu - chk["bu"]) > GAP)):
            # the books' lines, carried to the leg's, are over GAP from the exchanges': priced at the lower of the
            # two on each side, as a line the books post is (blend's warn), and flagged
            nm = {b: book_name(b) for b in set(near) | set(chk["from"])}
            return (min(fo, chk["bk"]), None if fu is None else min(fu, chk["bu"]),
                    {"ex": round(fo, 4), "warn": True, "near": near, "shift": chk, "nm": nm})
        return fo, fu, ({"warn": False, "near": near, "nm": {b: book_name(b) for b in near}} if near else None)
    # every book alike: the books' fair value is the average of each one's own (Max, 12-3: "just do average FV")
    w = W_BOOKS if len(got) > 1 else W_ONE
    fair = {b: sgp.devig_worst(q[0], q[1]) for b, q in got.items()}
    bo, bu = sum(f[0] for f in fair.values()) / len(fair), sum(f[1] for f in fair.values()) / len(fair)
    warn = abs(fo - bo) > GAP or (fu is not None and abs(fu - bu) > GAP)
    if warn:
        no, nu = min(fo, bo), None if fu is None else min(fu, bu)
    else:
        no = (W_EXCH * fo + w * bo) / (W_EXCH + w)
        nu = None if fu is None else (W_EXCH * fu + w * bu) / (W_EXCH + w)
    note = {"ex": round(fo, 4), "bk": round(bo, 4), "bu": round(bu, 4), "warn": bool(warn),   # bk / bu: the books' fair Over / Under
            "books": {b: [sgp.american(q[0]), sgp.american(q[1])] for b, q in got.items()},
            # each book's own fair Over / Under (vig out), for the page: every leg's chip and the slip's per-book FV
            "fv": {b: [round(f[0], 4), round(f[1], 4)] for b, f in fair.items()},
            "nm": {b: book_name(b) for b in fair}}   # the books' names, for the page: "(FD, Pinny, DK)"
    return no, nu, note


NEAR = 3.0   # how far from the leg's line a book's line is still shown beside it (nearest)


def shifted(name, stat, line, league=None):
    """The books' chance on a yards leg's own line where none posts it: each book's line nearest the leg's, its
    fair value carried to the leg's line on nfl_shift's curve, the books averaged. {"bk": Over, "bu": Under,
    "from": {book: {"line", "fv": [Over, Under] on its own line]}}, or None (not a yards stat, no book on the stat).
    Only a check on the exchanges' price, never blended in (Max, 12-6, Doubs 29+ receiving yards: Novig's book on
    28.5 near even after the books had gone to 19.5 and 20.5, where 29+ is about +190)."""
    import nfl_shift
    league = league or league_of(stat)
    if not ON or league != "nfl" or stat not in nfl_shift.CV or line is None:
        return None
    try:
        ls = _all(name, stat, league)
    except Exception:  # noqa: BLE001
        return None
    each = {}
    for ln, bk in ls.items():
        d = abs(float(ln) - float(line))
        for b, q in bk.items():
            if b not in EXCH and 0 < q[0] < 1 and 0 < q[1] < 1 and q[0] + q[1] >= 1 and float(ln) > 0 and \
                    (b not in each or d < abs(each[b]["line"] - float(line))):
                f = sgp.devig_worst(q[0], q[1])
                each[b] = {"line": float(ln), "fv": [round(f[0], 4), round(f[1], 4)]}
    if not each:
        return None
    o = [nfl_shift.over(stat, e["line"], e["fv"][0], float(line)) for e in each.values()]
    u = [1 - nfl_shift.over(stat, e["line"], 1 - e["fv"][1], float(line)) for e in each.values()]
    return {"bk": round(sum(o) / len(o), 4), "bu": round(sum(u) / len(u), 4), "from": each}


def nearest(name, stat, line, league=None):
    """{book: {"line", "fv": [Over, Under]}}: each book's line nearest the leg's, within NEAR, where none
    is on the leg's own (Max, 12-3: Peterson 20+ points with Pinnacle on 17.5 and FanDuel on 18.5). Shown
    on the page beside the leg, with its line; never blended in: another line is another price."""
    league = league or league_of(stat)
    if not ON or not league or line is None:
        return {}
    try:
        ls = _all(name, stat, league)
    except Exception:  # noqa: BLE001
        return {}
    out = {}
    for ln, bk in ls.items():
        d = abs(float(ln) - float(line))
        if d == 0 or d > NEAR:
            continue
        for b, q in bk.items():
            if b not in EXCH and 0 < q[0] < 1 and 0 < q[1] < 1 and q[0] + q[1] >= 1 and (b not in out or d < abs(out[b]["line"] - float(line))):
                f = sgp.devig_worst(q[0], q[1])
                out[b] = {"line": float(ln), "fv": [round(f[0], 4), round(f[1], 4)]}
    return out


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    want = novig.norm(sys.argv[1])
    for league in PIN_LEAGUE:
        for nm, stats in load(league).items():
            if want not in nm:
                continue
            for stat, ls in sorted(stats.items()):
                if len(sys.argv) > 2 and stat != sys.argv[2]:
                    continue
                for line, bk in sorted(ls.items(), key=lambda x: float(x[0])):
                    if len(sys.argv) > 3 and float(line) != float(sys.argv[3]):
                        continue
                    text = " · ".join(f"{book_name(b)} {sgp.american(q[0]):+d} / {sgp.american(q[1]):+d}" for b, q in sorted(bk.items()))
                    fo, _, note = blend(0.5, 0.5, nm, stat, float(line), league)
                    print(f"{nm} {stat} {line}: {text}  ->  books' fair Over {sgp.american(note['bk']):+d}")
    for b, e in ERRORS.items():
        print(f"{book_name(b)} failed: {e}")


if __name__ == "__main__":
    main()
