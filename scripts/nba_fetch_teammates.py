#!/usr/bin/env python3
"""NBA game summaries for scripts/nba_teammate_logs.py: every final regular-season game's box score and assists.

fetch_games(season, workers, cache_path) asks ESPN for one season's games, one request a game: its game summary
carries both the box score and the play-by-play, where an assisted basket reads "X makes ... (Y assists)" with
participants [scorer, assister]. Each game is kept slim (parse_game): a line a player, and how many of B's twos
and threes A set up ("A>B"). Games in the cache file are not asked again.

Seasons use ESPN's convention (2026 = the 2025-26 season). Imported, not run: the correlations this script used to
work out and write are the page's own now (public/nba_teammates.html), off nba_teammate_logs.py's file.
"""
from __future__ import annotations

import concurrent.futures as cf
import datetime as dt
import json
import os
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from nba_fetch_correlations import SITE_API, get_json, make_session  # noqa: E402

SUMMARY = f"{SITE_API}/summary?event={{}}"
SCOREBOARD = f"{SITE_API}/scoreboard?dates={{}}&limit=1000"


# --------------------------------------------------------------------------
# Fetch
# --------------------------------------------------------------------------
def season_event_ids(sess, season: int) -> list[str]:
    """Final regular-season game ids. Season Y runs Oct (Y-1) to Jun Y."""
    ids: list[str] = []
    for y, m in [(season - 1, mm) for mm in (10, 11, 12)] + [(season, mm) for mm in range(1, 7)]:
        data = get_json(sess, SCOREBOARD.format(f"{y}{m:02d}"))
        if data is None:
            # A month not answered used to pass for one with no games: they dropped out of the logs, and out of the
            # cache, which is written again from this list. (A month still to come has none to lose.)
            if (y, m) <= (dt.date.today().year, dt.date.today().month):
                sys.exit(f"ESPN did not answer for {y}-{m:02d}; leaving the data file and the game cache alone.")
            data = {}
        for e in data.get("events", []):
            s = e.get("season") or {}
            st = ((e.get("status") or {}).get("type") or {})
            if s.get("year") == season and s.get("type") == 2 and st.get("completed"):
                ids.append(str(e["id"]))
    return sorted(set(ids))


def _mins(v) -> float:
    try:
        return float(str(v).split(":")[0])
    except (TypeError, ValueError):
        return 0.0


def _made(v) -> int:
    try:
        return int(str(v).split("-")[0])
    except (TypeError, ValueError):
        return 0


def parse_game(eid: str, data: dict) -> dict | None:
    """Slim one game: per-player box lines + assist edges."""
    try:
        comp = data["header"]["competitions"][0]
    except (KeyError, IndexError, TypeError):
        return None
    score = {str(c["team"]["id"]): int(float(c.get("score") or 0)) for c in comp["competitors"]}
    abbr = {str(c["team"]["id"]): c["team"].get("abbreviation", "") for c in comp["competitors"]}
    players: dict[str, dict] = {}
    names: dict[str, str] = {}
    for tblock in (data.get("boxscore") or {}).get("players", []):
        tid = str(tblock["team"]["id"])
        for sb in tblock.get("statistics", []):
            keys = sb.get("keys") or []
            ix = {k: i for i, k in enumerate(keys)}
            for a in sb.get("athletes", []):
                st = a.get("stats") or []
                if a.get("didNotPlay") or not st:
                    continue
                mn = _mins(st[ix["minutes"]]) if "minutes" in ix else 0.0
                if mn <= 0:
                    continue
                aid = str(a["athlete"]["id"])
                names[aid] = a["athlete"].get("displayName", aid)
                g = lambda k: st[ix[k]] if k in ix else 0  # noqa: E731
                players[aid] = {
                    "t": tid, "min": mn, "st": 1 if a.get("starter") else 0,
                    "pts": int(float(g("points") or 0)),
                    "reb": int(float(g("rebounds") or 0)),
                    "ast": int(float(g("assists") or 0)),
                    "tpm": _made(g("threePointFieldGoalsMade-threePointFieldGoalsAttempted")),
                    "fgm": _made(g("fieldGoalsMade-fieldGoalsAttempted")),
                }
    if not players:
        return None
    # assist edges: assister -> scorer, split 2s and 3s
    edges: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    for p in data.get("plays", []) or []:
        if not (p.get("scoringPlay") and p.get("shootingPlay")):
            continue
        if "assist" not in (p.get("text") or ""):
            continue
        parts = [str((x.get("athlete") or {}).get("id") or "") for x in p.get("participants") or []]
        if len(parts) < 2 or not parts[0] or not parts[1]:
            continue
        scorer, passer = parts[0], parts[1]
        if scorer not in players or passer not in players:
            continue
        e = edges[f"{passer}>{scorer}"]
        if int(p.get("scoreValue") or 0) == 3:
            e[1] += 1
        else:
            e[0] += 1
    return {"id": eid, "d": (data["header"]["competitions"][0].get("date") or "")[:10],
            "score": score, "abbr": abbr, "p": players, "names": names,
            "ae": {k: v for k, v in edges.items()}}


def fetch_games(season: int, workers: int, cache_path: str) -> list[dict]:
    cache: dict[str, dict] = {}
    if cache_path and os.path.exists(cache_path):
        with open(cache_path) as fh:
            cache = {g["id"]: g for g in json.load(fh)}
    sess = make_session()
    ids = season_event_ids(sess, season)
    todo = [i for i in ids if i not in cache]
    print(f"season {season}: {len(ids)} final games, {len(todo)} to fetch", file=sys.stderr)

    def one(eid):
        data = get_json(make_session(), SUMMARY.format(eid))
        return parse_game(eid, data) if data else None

    done = 0
    with cf.ThreadPoolExecutor(max_workers=workers) as ex:
        for g in ex.map(one, todo):
            done += 1
            if g:
                cache[g["id"]] = g
            if done % 100 == 0:
                print(f"  {done}/{len(todo)}", file=sys.stderr)
    games = [cache[i] for i in ids if i in cache]
    if cache_path:
        os.makedirs(os.path.dirname(cache_path) or ".", exist_ok=True)
        with open(cache_path, "w") as fh:
            json.dump(games, fh, separators=(",", ":"))
    return games
