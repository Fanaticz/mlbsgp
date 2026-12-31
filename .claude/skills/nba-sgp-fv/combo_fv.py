#!/usr/bin/env python3
"""The legs of the Kalshi parlays people are buying, each at its fair chance now, for the Parlays tab (Max, 12-31: "Can we
add FV and EV% if we can"). Shown only: nothing here moves a board's price, a stake or a bet.

  echo '{"legs": ["KXNBA3PT-26DEC31DENMIN-DENJMURRAY27-3", "-KXNFLGAME-26DEC31BALCIN-BAL"]}' | python3 combo_fv.py

A leg is its Kalshi market, "-" before a No (parlay-tracker/tracker.ts writes them so). It is priced by the one rule every
board uses, off the live feeds: a player's prop by leg_refresh.price_prop (each exchange's book on it), a game line by
leg_refresh.price_line, with the other exchanges' books where a board holds the same line (leg_watch.json), else Kalshi's own.
A leg bought with Kalshi's player protection (KXNBAPTSPROT-...) is priced as the plain one, a little under its worth.
Only what the feeds hold is read: no request is made, and Novig's catalog is left to the boards. A leg with no
tight book, of a sport the feeds don't watch (soccer, tennis, women's college), or of a game that started is left out.
stdout, one line: {"at", "legs": {leg: {"p", "sport", "game", "starts", "key" (a board's line) | "player", "stat", "line", "side"}},
"asked", "ready", "seconds", "errors"}. "ready": Kalshi's feed holds most of its markets. For half a minute after a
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


def board_lines():
    """{(Kalshi's market, yes): (key, leg)} of the game lines the boards hold, as server.js wrote them for the refresh."""
    try:
        with open(os.path.join(novig.live_dir(), lr.WATCH)) as f:
            legs = (json.load(f) or {}).get("legs") or {}
    except (OSError, ValueError):
        return {}
    out = {}
    for key, leg in legs.items():
        k = "|o|" in key and ((leg.get("ex") or {}).get("kalshi") or leg.get("kalshi"))
        if k and k.get("id"):
            out.setdefault((k["id"], k.get("yes", True)), (key, leg))
    return out


def run(asked, budget=25.0):
    t0 = time.time()
    novig.live_snap()
    live_books.snap()
    http, novig.http_catalog = novig.http_catalog, lr._live_only
    out, errors = {}, []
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
        lines, runs = board_lines(), {}
        for leg in asked:
            if time.time() - t0 > budget:
                errors.append("out of time")
                break
            no, t = leg.startswith("-"), kalshi_api.plain_leg({"market_ticker": leg.lstrip("-")})["id"]
            m, st = SPORT.match(t), starts.get(t)
            if not m or not st or st <= t0 * 1000:
                continue
            sport, got = OURS[m.group(1)], None
            row = {"sport": sport, "game": sport + "|" + t.split("-")[1], "starts": st}
            try:
                if t in props:
                    sp, who, stat, line = props[t]
                    want = {stat} | (set(lr.price.DD_PARTS) if stat == "dd" else set())
                    r = runs.setdefault((sp, stat), lr.Run(novig.MAX_SPREAD, t0 + budget))   # (a stat at a time: one Novig's feed lacks leaves the others priced)
                    got = lr.price_prop({"_key": t, "sport": sp, "player": who, "stat": stat, "line": line, "starts": st}, r, want)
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
        for r in runs.values():
            errors += r.errors
    finally:
        novig.http_catalog = http
        novig.live_snap(False)
        live_books.snap(False)
    return {"at": round(t0, 1), "legs": out, "asked": len(asked), "ready": ready, "seconds": round(time.time() - t0, 2), "errors": errors[:5]}


if __name__ == "__main__":
    print(json.dumps(run(json.load(sys.stdin).get("legs") or []), separators=(",", ":")))
