#!/usr/bin/env python3
"""Underdog's pick'em board, each pick at our own fair (Max, 12-30: "I basically want to tell it what boost I have, it
does the matching to our FVs, and it gives me the best [p]lay").

  python3 underdog.py --json                 the board read, the picks we can price (server.js, /api/nba/underdog)
  python3 underdog.py --json --board F       the same off a saved board (a check; nothing is asked of Underdog)

The board is one public file, read with no login and no key, once a run. It runs only when Max presses Find (server.js
keeps the answer a minute): it is not polled. Underdog's terms rule out automated reading, and the address is an old
one of theirs: it can stop answering. A refusal is said, and nothing is tried round it.

A pick is priced as every leg on the boards is, by leg_refresh.price_prop: the exchanges' own books on that player,
stat and line, on that game. A pick with no tight book on its exact line is left out: no line is moved to meet ours.
Full-game player props of the NBA, NFL and NHL alone: those are the props the exchanges' books are read for. Quarter
and half props, college props and fantasy points have no fair here.

stdout, one JSON line: {"at", "board": how many lines Underdog has up in the three leagues, "known": of a stat we
price, "legs": [{"id", "sport", "player", "team", "game", "gid", "starts", "stat", "line", "side", "m", "ud", "p",
"src", "at"}], "errors"}. m: the pick's payout multiplier (1.0 a standard pick). ud: Underdog's own American price on
it, shown beside ours. p: our fair of that side.
"""
import argparse
import datetime
import json
import os
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

URL = os.environ.get("UNDERDOG_URL") or "https://api.underdogfantasy.com/v1/over_under_lines"
# Underdog's stat -> ours (novig.ALL_TYPES), by league: one key can be another stat in another league ("assists")
STATS = {
    "nba": {"points": "pts", "rebounds": "reb", "assists": "ast", "three_points_made": "tpm", "pts_rebs_asts": "pra", "pts_rebs": "pr",
            "pts_asts": "pa", "rebs_asts": "ra", "steals": "stl", "blocks": "blk", "blks_stls": "stk", "double_doubles": "dd"},
    "nfl": {"receiving_yds": "yds", "receiving_rec": "rec", "receiving_long": "long", "rush_rec_tds": "td", "rushing_yds": "ryds", "rushing_att": "car",
            "rush_rec_yds": "rry", "passing_yds": "pyds", "passing_tds": "ptd", "passing_comps": "cmp", "passing_att": "att", "passing_ints": "int"},
    "nhl": {"goals": "g", "assists": "ast", "points": "pts", "shots": "sog", "blocked_shots": "blk"},
}


def read_board(timeout=25):
    """Underdog's board, or SystemExit with why not."""
    req = urllib.request.Request(URL, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Underdog did not give its board (it answered {e.code})")
    except (OSError, ValueError) as e:
        raise SystemExit(f"Underdog's board was not read ({type(e).__name__})")


def ms(t):
    try:
        return int(datetime.datetime.fromisoformat(str(t).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None


def picks(d, now_ms):
    """(the picks of a stat we price on games not started, how many lines the three leagues have)."""
    players = {p["id"]: p for p in d.get("players") or []}
    apps = {a["id"]: a for a in d.get("appearances") or []}
    games = {g["id"]: g for g in d.get("games") or []}
    out, board = [], 0
    for L in d.get("over_under_lines") or []:
        st = (L.get("over_under") or {}).get("appearance_stat") or {}
        a = apps.get(st.get("appearance_id")) or {}
        p, g = players.get(a.get("player_id")) or {}, games.get(a.get("match_id")) or {}
        sport = str(p.get("sport_id") or "").lower()
        if sport not in STATS:
            continue
        board += 1
        stat, starts = STATS[sport].get(st.get("stat")), ms(g.get("scheduled_at"))
        if not stat or a.get("match_type") != "Game" or L.get("status") != "active" or L.get("live_event") or not starts or starts <= now_ms:
            continue
        name = " ".join(x for x in (p.get("first_name"), p.get("last_name")) if x)
        try:
            line = float(L["stat_value"])
        except (KeyError, TypeError, ValueError):
            continue
        if not name or line % 1 != 0.5:   # (a whole number can tie, and a tie takes the pick off the entry: not priced)
            continue
        teams = str(g.get("abbreviated_title") or "").split(" @ ")
        team = teams[1 if a.get("team_id") == g.get("home_team_id") else 0] if len(teams) == 2 else ""
        for o in L.get("options") or []:
            side = {"higher": "over", "lower": "under"}.get(o.get("choice"))
            try:
                m = float(o.get("payout_multiplier"))
            except (TypeError, ValueError):
                continue
            if side and o.get("status") == "active" and m > 0:
                out.append({"id": o.get("id"), "sport": sport, "player": name, "team": team, "game": g.get("abbreviated_title") or "",
                            "gid": str(g["id"]), "starts": starts, "stat": stat, "line": line, "side": side, "m": m, "ud": o.get("american_price")})
    return out, board


def price_all(legs, budget, max_spread=None):
    """Each pick with our fair of its side ("p"), those with none left out; and what could not be read."""
    import leg_refresh as lr
    run = lr.Run(max_spread or lr.novig.MAX_SPREAD, time.time() + budget)
    try:
        lr.novig.live_snap()
        if lr.live_books is not None:
            lr.live_books.snap()
    except Exception:  # noqa: BLE001  read at each change, as leg_refresh does
        pass
    stats = {}
    for L in legs:
        stats.setdefault(L["sport"], set()).add(L["stat"])
        if L["stat"] == "dd":
            stats["nba"].update(lr.price.DD_PARTS)
    done, out = {}, []
    for L in sorted(legs, key=lambda x: (x["starts"], x["player"])):
        k = (L["sport"], L["player"], L["stat"], L["line"], L["starts"])
        if k not in done:
            if time.time() > run.deadline:
                run.err("not every pick was priced: out of time")
                break
            try:
                done[k] = lr.price_prop({"sport": L["sport"], "player": L["player"], "stat": L["stat"], "line": L["line"], "starts": L["starts"],
                                         "_key": "|".join(map(str, k))}, run, stats[L["sport"]])
            except Exception as e:  # noqa: BLE001  one pick's trouble is not the board's
                run.err(f"{L['player']} {L['stat']} {L['line']}: {type(e).__name__}: {e}")
                done[k] = None
        got = done[k]
        p = got and got[0].get(L["side"])
        if p:
            out.append(dict(L, p=p, src=got[1]))
    return out, run.errors


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--board", help="a saved board, read in place of Underdog's")
    ap.add_argument("--budget", type=float, default=60.0, help="seconds to price for")
    a = ap.parse_args()
    t = time.time()
    if a.board:
        with open(a.board) as f:
            d = json.load(f)
    else:
        d = read_board()
    legs, board = picks(d, t * 1000)
    got, errors = price_all(legs, a.budget)
    res = {"at": round(t, 3), "board": board, "known": len(legs), "legs": got, "errors": errors, "seconds": round(time.time() - t, 1)}
    if a.json:
        print(json.dumps(res, separators=(",", ":")))
        return
    print(f"{board} lines, {len(legs)} picks of a stat we price, {len(got)} with a fair, {res['seconds']}s", *errors, sep="\n")
    for L in sorted(got, key=lambda x: -x["p"] * x["m"])[:25]:
        print(f"{L['player']:24} {L['stat']:4} {L['side']:5} {L['line']:6} {L['game']:10} x{L['m']:<5} ud {L['ud']:>6} fair {L['p']:.3f}  {L['p'] * L['m'] / 0.5345:.3f} {L['src']}")


if __name__ == "__main__":
    main()
