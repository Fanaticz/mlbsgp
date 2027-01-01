#!/usr/bin/env python3
"""The legs of the Kalshi and Polymarket parlays people are buying, each at its fair chance now, for the Parlays tab (Max, 12-31: "Can we
add FV and EV% if we can"). Shown only: nothing here moves a board's price, a stake or a bet.

  echo '{"legs": ["KXNBA3PT-26DEC31DENMIN-DENJMURRAY27-3", "-KXNFLGAME-26DEC31BALCIN-BAL"]}' | python3 combo_fv.py

A leg is its Kalshi market, "-" before a No (parlay-tracker/tracker.ts writes them so). It is priced by the one rule every
board uses, off the live feeds: a player's prop by leg_refresh.price_prop (each exchange's book on it), a game line by
leg_refresh.price_line, with the other exchanges' books where a board holds the same line (leg_watch.json), else Kalshi's own.
A leg bought with Kalshi's player protection (KXNBAPTSPROT-...) is priced as the plain one, a little under its worth.
comboFair.js gives a parlay with one no FV for that reason (12-31).
A Polymarket leg is its market there, "-" before a sell, with what poly_combos.py knows of it in "poly" ({leg: {"sport", "game", "starts",
"player", "stat", "line"}}): a prop by its player, stat and line, a game line as Kalshi's.
Only what the feeds hold is read: no request is made, and Novig's catalog is left to the boards. A leg with no
tight book, of a sport the feeds don't watch (soccer, tennis, women's college), or of a game that started is left out.
stdout, one line: {"at", "legs": {leg: {"p", "sport", "game", "starts", "key" (a board's line) | "player", "stat", "line", "side"}},
"asked", "ready", "novig", "why" ({leg: why it has none}), "seconds", "errors"}. "novig": its feed is up and holds nearly all
the props asked; until it does, no prop is priced (price_prop: never off the
other exchanges alone). "ready": Kalshi's feed holds most of its markets. For half a minute after a
restart it does not, and a leg left out then says nothing about the leg (12-31: 0 of 96 parlays had a fair, and Max: "No EV?").
"""
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import leg_refresh as lr  # noqa: E402
import kalshi_api  # noqa: E402  plain_leg
import live_books  # noqa: E402
import novig  # noqa: E402
import scan  # noqa: E402

SPORT = re.compile(r"^KX(NBA|NFL|NHL|NCAAF|NCAAMB)")
OURS = {"NBA": "nba", "NFL": "nfl", "NHL": "nhl", "NCAAF": "cfb", "NCAAMB": "cbb"}


def board_lines(book="kalshi"):
    """{(the book's market, yes): (key, leg)} of the game lines the boards hold, as server.js wrote them for the refresh."""
    try:
        with open(os.path.join(novig.live_dir(), lr.WATCH)) as f:
            legs = (json.load(f) or {}).get("legs") or {}
    except (OSError, ValueError):
        return {}
    out = {}
    for key, leg in legs.items():
        k = "|o|" in key and ((leg.get("ex") or {}).get(book) or leg.get(book))
        if k and k.get("id"):
            out.setdefault((k["id"], k.get("yes", True)), (key, leg))
    return out


BOWL = re.compile(r"^tec-cfb-(?:cotton|peach|rose|sugar|fiesta|orange)-(\d{4}-\d\d-\d\d)-([a-z0-9]+)$")


def bowl_game(slug, markets):
    """(the game's own moneyline market, is this team its Yes, the game) of a playoff bowl's "Peach Bowl Winner" market (tec-cfb-peach-2027-01-01-ga -> aec-cfb-byu-ga-2027-01-01,
    False): the same outcome, sold twice by Polymarket, and the game's is the deep one the feed holds (Max, 1-1: "Same bet"). None until that game is listed, or for another market."""
    g = BOWL.match(slug)
    if not g:
        return None
    for t in markets:
        m = re.match(r"^aec-(cfb-([a-z0-9]+)-([a-z0-9]+)-" + g.group(1) + r")(?:-v\d+)?$", t)
        if m and g.group(2) in m.groups()[1:]:
            return t, m.group(2) == g.group(2), m.group(1)
    return None


def poly_leg(leg, pm, lines, runs, t0, budget, errors, feed):
    """(row, price read, chance) of one Polymarket leg, by the same two rules; (None, None, None) where there is none."""
    no, slug, sport, st = leg.startswith("-"), leg.lstrip("-"), pm.get("sport"), pm.get("starts")
    if sport not in OURS.values() or not st or st <= t0 * 1000:
        return None, None, None
    game = bowl_game(slug, (live_books._live("polymarket") or {}).get("m") or {})
    if game:
        slug, pm, no = game[0], dict(pm, game=game[2]), no == game[1]   # (its game's name too, so a spread in it is not taken for another game's)
    row = {"sport": sport, "game": sport + "|" + str(pm.get("game")), "starts": st}
    try:
        if pm.get("player"):
            who, stat, line = novig.norm(pm["player"]), pm["stat"], float(pm["line"])
            r = runs.setdefault((sport, stat), lr.Run(novig.MAX_SPREAD, t0 + budget))
            got = feed.prop({"_key": slug, "sport": sport, "player": who, "stat": stat, "line": line, "starts": st}, r,
                                {stat} | (set(lr.price.DD_PARTS) if stat == "dd" else set()))
            row.update(player=who, stat=stat, line=line, side="under" if no else "over")
            return row, got, got and got[0].get("under" if no else "over")
        r = runs.setdefault("lines", lr.Run(novig.MAX_SPREAD, t0 + budget))
        key, L = lines.get((slug, not no)) or (None, None)
        got = lr.price_line(dict(L, _key=key), r, scan.KALSHI["spread"]) if L else None
        if got:
            row["key"] = key
        else:
            k = {"id": slug, "yes": not no}
            got = lr.price_line({"_key": slug, "sport": sport, "stat": "", "polymarket": k, "ex": {"polymarket": k}}, r, scan.KALSHI["spread"])
        return row, got, got and got[0].get("x")
    except Exception as e:  # noqa: BLE001  one leg's trouble is not the rest's
        errors.append(f"{leg}: {type(e).__name__}: {e}"[:160])
        return None, None, None


HELD = "Novig's price on it is not in"


def why_none(ours, starts, t0, held=False):
    """Why a leg has no fair, in the page's words."""
    if not ours:
        return "a sport we don't price"
    if starts and starts <= t0 * 1000:
        return "its game has started"
    if not starts:
        return "not on Kalshi's live feed"
    if held:
        return HELD
    return "no tight book on it"


class Feed:
    """Novig's props off its feed alone, in novig.http_catalog's place. After a restart the feed takes minutes to hold every market of a stat,
    and until then novig.catalog reads the stat over the network. Here the markets it holds already are served, and the ones it lists but
    does not hold yet are kept in "out": a leg on one waits, it is not priced off the other exchanges alone."""

    def __init__(self):
        self.out = set()   # (league, stat, player, line)

    def catalog(self, query):
        lv, types = novig._live_load(), set(str(query.get("marketType") or "").split(","))
        league = str(query.get("league") or "")
        items = [m for m in ((lv[1].get("leagues") or {}).get(league) or []) if m.get("marketType") in types] if lv else []
        if not lv or not types <= set(novig.STAT) or types - {m["marketType"] for m in items}:   # (a line, or a stat with nothing listed: not told)
            return lr._live_only(query)
        live, now, got = lv[0].get("m") or {}, time.time() * 1000, []
        for m in items:
            if m.get("startsTs") and m["startsTs"] <= now:
                continue
            if m["marketId"] in live:
                got.append(novig._live_item(m, live[m["marketId"]]))
            else:
                self.out.add((league, novig.STAT[m["marketType"]], self.name(novig.player_name(m)), float(m["strike"])))
        return got

    @staticmethod
    def name(who):
        k = novig.norm(who)
        return scan.NHL_ALIAS.get(k, k)

    def prop(self, leg, run, stats):
        """leg_refresh.price_prop's answer; None, and the leg held, while Novig's own market on the line (for a double-double, one of his 10+ too) is not in."""
        got = lr.price_prop(leg, run, stats)
        lg, who = lr.LEAGUE.get(leg["sport"]), self.name(leg["player"])
        if (lg, leg["stat"], who, leg["line"]) in self.out or (leg["stat"] == "dd" and any((lg, s, who, 9.5) in self.out for s in stats)):
            run.held.add(leg["_key"])
            return None
        return got


def run(asked, budget=25.0, poly=None):
    t0 = time.time()
    novig.live_snap()
    live_books.snap()
    nv = bool(novig._live_load())
    feed = Feed()
    http, novig.http_catalog = novig.http_catalog, feed.catalog
    out, errors, whys = {}, [], {}
    try:
        b = live_books._live("kalshi") or {}
        ix = live_books._index("kalshi", b) or {}
        starts, props = ix.get("starts") or {}, {}
        ready = len(b.get("m") or {}) >= 0.6 * max(1, sum(1 for s in starts.values() if s > t0 * 1000))
        for sport, names in (ix.get("props") or {}).items():
            for who, stats in names.items():
                for stat, lines in stats.items():
                    for line, t in lines.items():
                        props[t] = (sport, who, stat, float(line))
        if poly:   # (Polymarket's feed is back a minute after a restart, after Kalshi's)
            ready = ready and live_books._live("polymarket") is not None
        lines, plines, runs = board_lines(), board_lines("polymarket") if poly else {}, {}
        for leg in asked:
            if time.time() - t0 > budget:
                errors.append("out of time")
                break
            pm = (poly or {}).get(leg)
            if pm:
                row, got, p = poly_leg(leg, pm, plines, runs, t0, budget, errors, feed)
                if p and 0 < p < 1:
                    out[leg] = dict(row, p=p)
                else:
                    whys[leg] = why_none(pm.get("sport") in OURS.values(), pm.get("starts"), t0, any(leg.lstrip("-") in x.held for x in runs.values()))
                continue
            no, t = leg.startswith("-"), kalshi_api.plain_leg({"market_ticker": leg.lstrip("-")})["id"]
            m, st = SPORT.match(t), starts.get(t)
            if not m or not st or st <= t0 * 1000:
                whys[leg] = why_none(bool(m), st, t0)
                continue
            sport, got = OURS[m.group(1)], None
            row = {"sport": sport, "game": sport + "|" + t.split("-")[1], "starts": st}
            try:
                if t in props:
                    sp, who, stat, line = props[t]
                    want = {stat} | (set(lr.price.DD_PARTS) if stat == "dd" else set())
                    r = runs.setdefault((sp, stat), lr.Run(novig.MAX_SPREAD, t0 + budget))   # (a stat at a time: one Novig's feed lacks leaves the others priced)
                    got = feed.prop({"_key": t, "sport": sp, "player": who, "stat": stat, "line": line, "starts": st}, r, want)
                    p = got and got[0].get("under" if no else "over")
                    row.update(player=who, stat=stat, line=line, side="under" if no else "over")
                else:
                    r = runs.setdefault("lines", lr.Run(novig.MAX_SPREAD, t0 + budget))
                    key, L = lines.get((t, not no)) or (None, None)
                    k = {"id": t, "yes": not no}
                    got = lr.price_line(dict(L, _key=key), r, scan.KALSHI["spread"]) if L else None
                    if got:
                        row["key"] = key
                    else:
                        got = lr.price_line({"_key": t, "sport": sport, "stat": "ftd" if t.startswith("KXNFLFIRSTTDTEAM") else "", "kalshi": k, "ex": {"kalshi": k}},
                                            r, scan.KALSHI["spread"])
                    p = got and got[0].get("x")
            except Exception as e:  # noqa: BLE001  one leg's trouble is not the rest's
                errors.append(f"{leg}: {type(e).__name__}: {e}"[:160])
                continue
            if p and 0 < p < 1:
                out[leg] = dict(row, p=p)
            else:
                whys[leg] = why_none(True, st, t0, any(t in x.held for x in runs.values()))
        for r in runs.values():
            errors += r.errors
    finally:
        novig.http_catalog = http
        novig.live_snap(False)
        live_books.snap(False)
    return {"at": round(t0, 1), "legs": out, "asked": len(asked), "ready": ready, "novig": nv and 10 * sum(w == HELD for w in whys.values()) <= len(asked), "why": whys, "seconds": round(time.time() - t0, 2), "errors": errors[:5]}


if __name__ == "__main__":
    said = json.load(sys.stdin)
    print(json.dumps(run(said.get("legs") or [], poly=said.get("poly")), separators=(",", ":")))
