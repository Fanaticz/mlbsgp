#!/usr/bin/env python3
"""NHL skater game logs and same-player milestone correlations for the Novig
scanner's NHL tab (scan.py --league nhl) and the NHL correlations page.

Two files:
  public/data/nhl_game_logs.json     the history: one row per skater per game
  public/data/nhl_correlations.json  built from it: each skater's correlation
                                     for every pair of milestone legs

Where the games come from
-------------------------
History: MoneyPuck's bulk game-by-game skater files, one zip per season
(https://moneypuck.com/data.htm; free for non-commercial use, credit
MoneyPuck.com). Each game has one row per situation; only `situation == all`
is read, regular season only (gameId digits 5-6 == 02). Columns used:
I_F_goals, I_F_primaryAssists + I_F_secondaryAssists, I_F_shotsOnGoal,
shotsBlockedByPlayer, icetime (seconds).

  python3 scripts/nhl_fetch_correlations.py --moneypuck            # 2025-26 and 2026-27
  python3 scripts/nhl_fetch_correlations.py --moneypuck 2026       # one season

Nightly: ESPN box scores for games since the last run (the default, no flag).
The scoreboard for each day gives the completed regular-season events; each
event's summary gives every skater's line. Stats are read by ESPN's `keys`,
never by label: shots on goal is `shotsTotal` (label S); the label SOG is
shootout goals. Goalies, rows with no stats and 0:00 of ice time are skipped,
and a skater listed twice in one game is taken once.

  python3 scripts/nhl_fetch_correlations.py                        # new games, then rebuild
  python3 scripts/nhl_fetch_correlations.py --no-fetch             # rebuild from the history as it is

Goalies (12-8): MoneyPuck's goalie files (same place, goalies/{season}.zip:
`ongoal` - `goals` is saves) seed logs["goalies"]; the nightly ESPN pass adds
each game's goalies (the `goalies` group: saves, shotsAgainst, goalsAgainst).
build_goalies puts a goalie's saves with the game into
nhl_line_correlations.json ("goalie", "goalies").

  python3 scripts/nhl_fetch_correlations.py --goalies              # 2025-26 and 2026-27 goalies, then rebuild

Joining the two
---------------
MoneyPuck carries NHL player ids, ESPN its own, so skaters are joined on name
(accents, periods and suffixes dropped) and, where two skaters share a name,
on forward / defence. An ESPN name with no match is tried against the skaters
last seen on that team with the same surname, initial and position ("Mitchell
Marner" meets "Mitch Marner"), and the alias is kept. Anyone still unmatched
is added as a new skater and printed, never dropped. A game is one row per
skater per date: a game both sources have is counted once (MoneyPuck's row
stays) and any stat the two disagree on is printed.

What the r values are
---------------------
Goals and assists are 0 most nights, so a correlation of the raw counts says
little about whether two milestone legs hit together. Each r here is fitted
to the legs themselves: for a pair of lines (1+ goal with 3+ shots on goal)
it is the Gaussian-copula correlation that reproduces how often the skater
hit both, given how often he hit each (the tetrachoric correlation of the two
hit / miss indicators). That is the number the scanner's joint formula takes
(sgp.joint), the same kind of r the NFL file carries for its touchdown pairs.
One r per pair of lines, for every line Novig lists.

Hits are compared with the skater's own rate that season, so a season in
which his role grew (more of everything) can't pass for a same-game
correlation. Games count with per-game weights by season (this season 1.0,
last season 0.7). Only games with at least 10 minutes of ice time count, and
a skater needs 40 of them.

Shrinkage: with 40-100 games one skater's r carries 0.10-0.25 of sampling
noise, so each is shrunk toward the average r of skaters at his position
(forwards, defencemen) for that pair of lines, empirical-Bayes style, with
the noise evaluated at that average, as the NFL script does.

Nested legs are left out: a goal is a point and a shot on goal, an assist is
a point, so 1+ goal with 1+ point (or with 1+ shot) is just the goal leg.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import math
import os
import statistics
import sys
import unicodedata
import zipfile
from statistics import NormalDist
from zoneinfo import ZoneInfo

import numpy as np
import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from nba_fetch_correlations import get_json  # noqa: E402  GET with backoff
from _write import guard, write_json  # noqa: E402  keeps the old file when only the timestamp changed

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "public", "data")
LOGS = os.path.join(DATA, "nhl_game_logs.json")
OUT = os.path.join(DATA, "nhl_correlations.json")

MONEYPUCK = "https://peter-tanner.com/moneypuck/downloads/seasonPlayersSummary/skaters/{season}.zip"
ESPN = "https://site.web.api.espn.com/apis/site/v2/sports/hockey/nhl"
ET = ZoneInfo("America/New_York")

# One code per team, whichever source it came from.
TEAM = {"LAK": "LA", "NJD": "NJ", "SJS": "SJ", "TBL": "TB", "UTAH": "UTA", "L.A": "LA", "N.J": "NJ",
        "S.J": "SJ", "T.B": "TB"}
SUFFIXES = {"jr", "sr", "ii", "iii", "iv", "v"}
# A game row: [date YYYYMMDD, team, goals, assists, shots on goal, blocked shots, ice time (s), source m/e]
D, TM, G, A, S, B, TOI, SRC = range(8)

MIN_TOI = 600        # seconds: a game counts with 10+ minutes of ice time
MIN_GAMES = 40       # such games a skater needs
SEASON_WEIGHT = {0: 1.0, 1: 0.7}   # seasons back -> per-game weight (older: 0.5)
MARGIN = (0.04, 0.96)              # a leg he hits less or more often than this has no r of his own
STATS = ("g", "ast", "pts", "sog", "blk")
# Over lines Novig lists (2.5 goals or assists is a longshot no skater's log can speak to).
LINES = {"g": (0.5, 1.5), "ast": (0.5, 1.5), "pts": (0.5, 1.5, 2.5),
         "sog": (0.5, 1.5, 2.5, 3.5, 4.5, 5.5), "blk": (0.5, 1.5, 2.5, 3.5)}
PAIRS = [(x, y) for i, x in enumerate(STATS) for y in STATS[i + 1:]]
# stat -> the stats it is part of: n goals are n points and n shots on goal.
PART_OF = {"g": ("pts", "sog"), "ast": ("pts",)}
SHRINK_TAU = (0.02, 0.12)   # floor, cap on the real spread between skaters
POOL_MIN = 15               # skaters a position needs for its own average
RHO_CLAMP = 0.98
ND = NormalDist()


def norm(name: str) -> str:
    """'Tim Stützle' / 'J.T. Miller' / 'Martin Fehérváry' -> 'timstutzle' / 'jtmiller' / 'martinfehervary'."""
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    words = "".join(c if c.isalnum() or c == " " else " " for c in s.replace("'", "").replace(".", "")).split()
    return "".join(w for w in words if w not in SUFFIXES)


def surname(name: str) -> str:
    words = [w for w in norm_words(name) if w not in SUFFIXES]
    return words[-1] if words else ""


def norm_words(name: str) -> list[str]:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return "".join(c if c.isalnum() or c == " " else " " for c in s.replace("'", "").replace(".", "")).split()


def nested(x: str, lx: float, y: str, ly: float) -> bool:
    """One leg forces the other: n+ goals with n+ (or fewer) points or shots."""
    return (y in PART_OF.get(x, ()) and ly <= lx) or (x in PART_OF.get(y, ()) and lx <= ly)


def season_of(date: int) -> int:
    """20261105 -> 2026 (the 2026-27 season), 20260411 -> 2025."""
    return date // 10000 if (date // 100) % 100 >= 8 else date // 10000 - 1


def group(pos: str) -> str:
    return "D" if pos.upper().startswith("D") else "F"


# --- the history file ----------------------------------------------------------

def load_logs() -> dict:
    if os.path.exists(LOGS):
        with open(LOGS, encoding="utf-8") as f:
            return json.load(f)
    return {"players": {}, "aliases": {}, "espn_events": [], "espn_through": None}


def save_logs(logs: dict) -> None:
    for p in logs["players"].values():
        p["games"].sort(key=lambda g: g[D])
    for g in (logs.get("goalies") or {}).values():
        g["games"].sort(key=lambda r: r[GV_D])
    if logs.get("goalies"):
        logs["goalie_rows"] = "[date, team, opponent, saves, shots against, goals against, ice time (s), source m=MoneyPuck e=ESPN]"
    logs["updated_at"] = dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")
    logs["rows"] = "[date, team, goals, assists, shots on goal, blocked shots, ice time (s), source m=MoneyPuck e=ESPN]"
    logs["credit"] = "History: MoneyPuck.com. New games: ESPN box scores."
    os.makedirs(DATA, exist_ok=True)
    guard(LOGS, logs)
    write_json(LOGS, logs, separators=(",", ":"), sort_keys=True)


def by_name(logs: dict) -> dict[str, list[str]]:
    idx: dict[str, list[str]] = {}
    for key, p in logs["players"].items():
        idx.setdefault(key.split("|")[0], []).append(key)
    return idx


def put(p: dict, row: list) -> str:
    """Add a game to a skater, one row per date. MoneyPuck's row replaces
    ESPN's; an ESPN row never replaces anything. Returns 'new', 'same',
    'replaced' or 'differs: ...' (both sources have the game and disagree)."""
    for i, g in enumerate(p["games"]):
        if g[D] != row[D]:
            continue
        diff = [f"{n} {g[k]} vs {row[k]}" for k, n in ((G, "G"), (A, "A"), (S, "SOG"), (B, "BLK")) if g[k] != row[k]]
        if abs(g[TOI] - row[TOI]) > 5:
            diff.append(f"TOI {g[TOI]}s vs {row[TOI]}s")
        if row[SRC] == "m" and g[SRC] != "m":
            p["games"][i] = row
            return "differs: " + ", ".join(diff) if diff else "replaced"
        return "differs: " + ", ".join(diff) if diff and g[SRC] != row[SRC] else "same"
    p["games"].append(row)
    return "new"


def merge_twins(logs: dict) -> list[str]:
    """Two skaters on file under one MoneyPuck id are one man spelled two ways ("Nicholas" and "Nick Robertson", "Max"
    and "Maxim Shabanov", "Olli Mtt" and "Olli Maatta": found 12-22, last season's games under one name and this
    season's under the other, so neither had his whole history). One log is kept, the one ESPN knows him by (else the
    newer), with every game of both; the other name is an alias. Returns a line each."""
    by, said = {}, []
    for k, p in logs["players"].items():
        if p.get("mp_id"):
            by.setdefault(str(p["mp_id"]), []).append(k)
    for keys in by.values():
        if len(keys) < 2:
            continue
        P = logs["players"]
        keys = sorted(keys, key=lambda k: (P[k].get("espn_id") is not None, max([g[D] for g in P[k]["games"]] or [0])))
        keep = P[keys[-1]]
        for k in keys[:-1]:
            old = P.pop(k)
            for g in old["games"]:
                put(keep, g)
            ids = {i for i in [old.get("espn_id")] + (old.get("espn_other_ids") or []) if i} - {keep.get("espn_id")}
            if ids:
                keep["espn_other_ids"] = sorted(ids | set(keep.get("espn_other_ids") or []))
            for a, v in list(logs["aliases"].items()):   # (a spelling that led to the old name leads to the kept one)
                if a.endswith("|" + old["grp"]) and v == k.split("|")[0]:
                    logs["aliases"][a] = keys[-1].split("|")[0]
            logs["aliases"][k] = keys[-1].split("|")[0]
            said.append(f"{old['name']} ({len(old['games'])} games) = {keep['name']}, {len(keep['games'])} games in all")
        keep["games"].sort(key=lambda g: g[D])
    return said


# --- MoneyPuck -----------------------------------------------------------------

def moneypuck(logs: dict, seasons: list[int]) -> None:
    sess = requests.Session()
    sess.headers.update({"User-Agent": "mlbsgp-nhl-correlations (personal, non-commercial)"})
    idx = by_name(logs)
    for season in seasons:
        url = MONEYPUCK.format(season=season)
        print(f"MoneyPuck {season}: {url}", file=sys.stderr)
        r = sess.get(url, timeout=300)
        r.raise_for_status()
        z = zipfile.ZipFile(io.BytesIO(r.content))
        name = next(n for n in z.namelist() if n.endswith(".csv"))
        rows = new = 0
        with z.open(name) as f:
            for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8")):
                if row["situation"] != "all" or row["gameId"][4:6] != "02":
                    continue
                toi = int(float(row["icetime"]))
                if toi <= 0:
                    continue
                key = f"{norm(row['name'])}|{group(row['position'])}"
                p = logs["players"].get(key)
                if p is None:
                    p = logs["players"][key] = {"name": row["name"], "pos": row["position"], "grp": group(row["position"]),
                                                "mp_id": row["playerId"], "espn_id": None, "espn_name": None, "games": []}
                    idx.setdefault(key.split("|")[0], []).append(key)
                elif p.get("mp_id") not in (None, row["playerId"]):
                    print(f"  two MoneyPuck skaters share {key}: ids {p['mp_id']} and {row['playerId']} (kept as one)",
                          file=sys.stderr)
                p["mp_id"], p["name"], p["pos"] = row["playerId"], row["name"], row["position"]
                game = [int(row["gameDate"]), TEAM.get(row["playerTeam"], row["playerTeam"]),
                        int(float(row["I_F_goals"])),
                        int(float(row["I_F_primaryAssists"])) + int(float(row["I_F_secondaryAssists"])),
                        int(float(row["I_F_shotsOnGoal"])), int(float(row["shotsBlockedByPlayer"])), toi, "m"]
                res = put(p, game)
                rows += 1
                new += res == "new"
                if res.startswith("differs"):
                    print(f"  {p['name']} {game[D]}: MoneyPuck replaces ESPN, {res}", file=sys.stderr)
        print(f"  {rows} skater-games read, {new} new", file=sys.stderr)
    logs.setdefault("moneypuck", {})["seasons"] = sorted(set(logs.get("moneypuck", {}).get("seasons", [])) | set(seasons))
    logs["moneypuck"]["through"] = max((g[D] for p in logs["players"].values() for g in p["games"] if g[SRC] == "m"),
                                       default=None)


# --- goalies (Max, 12-8: "add goalie saves where it is") ----------------------
# logs["goalies"][norm(name)] = {"name", "mp_id", "espn_id", "games": [GV rows]}. A row:
# [date, team, opponent, saves, shots against, goals against, ice time (s), source m/e]. One row a date; MoneyPuck's
# replaces ESPN's. Saves are shots on goal against less goals against (MoneyPuck's `ongoal` - `goals`; ESPN's SV).
MP_GOALIES = "https://peter-tanner.com/moneypuck/downloads/seasonPlayersSummary/goalies/{season}.zip"
GV_D, GV_TM, GV_OPP, GV_SV, GV_SA, GV_GA, GV_TOI, GV_SRC = range(8)


def put_goalie(logs: dict, name: str, ids: dict, row: list) -> str:
    """One goalie game into logs["goalies"], one row a date (MoneyPuck's replaces ESPN's). 'new', 'same' or 'replaced'."""
    g = logs.setdefault("goalies", {}).setdefault(norm(name), {"name": name, "mp_id": None, "espn_id": None, "games": []})
    for k, v in ids.items():
        if v:
            g[k] = v
    for i, old in enumerate(g["games"]):
        if old[GV_D] == row[GV_D]:
            if row[GV_SRC] == "m" and old[GV_SRC] != "m":
                g["games"][i] = row
                return "replaced"
            return "same"
    g["games"].append(row)
    return "new"


def moneypuck_goalies(logs: dict, seasons: list[int]) -> None:
    """MoneyPuck's game-by-game goalie files (situation all, regular season): saves, shots against, goals against."""
    sess = requests.Session()
    sess.headers.update({"User-Agent": "mlbsgp-nhl-correlations (personal, non-commercial)"})
    for season in seasons:
        url = MP_GOALIES.format(season=season)
        print(f"MoneyPuck goalies {season}: {url}", file=sys.stderr)
        r = sess.get(url, timeout=300)
        r.raise_for_status()
        z = zipfile.ZipFile(io.BytesIO(r.content))
        name = next(n for n in z.namelist() if n.endswith(".csv"))
        rows = new = 0
        with z.open(name) as f:
            for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8")):
                if row["situation"] != "all" or row["gameId"][4:6] != "02":
                    continue
                toi = int(float(row["icetime"]))
                if toi <= 0:
                    continue
                sa, ga = int(float(row["ongoal"])), int(float(row["goals"]))
                game = [int(row["gameDate"]), TEAM.get(row["playerTeam"], row["playerTeam"]),
                        TEAM.get(row["opposingTeam"], row["opposingTeam"]), sa - ga, sa, ga, toi, "m"]
                new += put_goalie(logs, row["name"], {"mp_id": row["playerId"]}, game) == "new"
                rows += 1
        print(f"  {rows} goalie-games read, {new} new", file=sys.stderr)


def goalie_rows(summary: dict) -> list[dict]:
    """Every goalie's line in one ESPN summary (the `goalies` group, read by keys): {id, name, team, opp, sv, sa, ga, toi}."""
    out, teams = [], []
    for team in (summary.get("boxscore") or {}).get("players") or []:
        abbr = (team.get("team") or {}).get("abbreviation") or ""
        teams.append(TEAM.get(abbr, abbr))
    for team, abbr in zip((summary.get("boxscore") or {}).get("players") or [], teams):
        opp = next((t for t in teams if t != abbr), "")
        for grp in team.get("statistics") or []:
            if grp.get("name") != "goalies":
                continue
            keys = grp.get("keys") or []
            try:
                ix = {k: keys.index(k) for k in ("saves", "shotsAgainst", "goalsAgainst", "timeOnIce")}
            except ValueError:
                continue
            for a in grp.get("athletes") or []:
                ath, stats = a.get("athlete") or {}, a.get("stats") or []
                if len(stats) <= max(ix.values()):
                    continue
                toi = seconds(stats[ix["timeOnIce"]])
                try:
                    sv, sa, ga = (int(stats[ix[k]]) for k in ("saves", "shotsAgainst", "goalsAgainst"))
                except ValueError:
                    continue
                if toi > 0:
                    out.append({"id": str(ath.get("id") or ""), "name": ath.get("displayName") or "", "team": abbr,
                                "opp": opp, "sv": sv, "sa": sa, "ga": ga, "toi": toi})
    return out


# --- ESPN ----------------------------------------------------------------------

def seconds(text: str) -> int:
    try:
        m, s = text.split(":")
        return int(m) * 60 + int(s)
    except (ValueError, AttributeError):
        return 0


def box_rows(summary: dict) -> list[dict]:
    """Every skater's line in one ESPN summary: {id, name, pos, team, g, a,
    sog, blk, toi}. Indexed by `keys`; goalies, empty rows and 0:00 skipped;
    a skater listed in two groups is taken once."""
    out, seen = [], set()
    for team in (summary.get("boxscore") or {}).get("players") or []:
        abbr = (team.get("team") or {}).get("abbreviation") or ""
        abbr = TEAM.get(abbr, abbr)
        for grp in team.get("statistics") or []:
            if grp.get("name") == "goalies":
                continue
            keys = grp.get("keys") or []
            try:
                ix = {k: keys.index(k) for k in ("goals", "assists", "shotsTotal", "blockedShots", "timeOnIce")}
            except ValueError:
                continue
            for a in grp.get("athletes") or []:
                ath, stats = a.get("athlete") or {}, a.get("stats") or []
                aid = str(ath.get("id") or "")
                if not aid or aid in seen or len(stats) <= max(ix.values()):
                    continue
                toi = seconds(stats[ix["timeOnIce"]])
                if toi <= 0:
                    continue
                try:
                    vals = [int(stats[ix[k]]) for k in ("goals", "assists", "shotsTotal", "blockedShots")]
                except ValueError:
                    continue
                seen.add(aid)
                out.append({"id": aid, "name": ath.get("displayName") or f"athlete-{aid}",
                            "pos": (ath.get("position") or {}).get("abbreviation") or "F", "team": abbr,
                            "g": vals[0], "a": vals[1], "sog": vals[2], "blk": vals[3], "toi": toi})
    return out


def subseq(short: str, long: str) -> bool:
    it = iter(long)
    return all(c in it for c in short)


def espn_ids(logs: dict) -> dict:
    """ESPN athlete id -> the history's key, for every id a skater has had
    (ESPN sometimes moves a player to a new id; the old ones are in espn_other_ids)."""
    out = {}
    for k, p in logs["players"].items():
        for i in [p.get("espn_id")] + (p.get("espn_other_ids") or []):
            if i:
                out[i] = k
    return out


def match(logs: dict, idx: dict, by_espn: dict, row: dict, report: dict, create: bool = True,
          game_ids: set | None = None) -> dict | None:
    """The history's skater for an ESPN row {id, name, pos, team}; a skater
    nobody matches is made (and reported) unless create is False. game_ids:
    the ESPN ids of everyone in the row's game."""
    if row["id"] in by_espn:
        return logs["players"][by_espn[row["id"]]]
    n, grp = norm(row["name"]), group(row["pos"])
    n = logs["aliases"].get(f"{n}|{grp}", n)
    keys = [k for k in idx.get(n, []) if logs["players"][k].get("espn_id") in (None, row["id"])]
    if len(keys) > 1:
        keys = [k for k in keys if k.endswith("|" + grp)]
    if not keys:
        # Same team and position under another spelling. MoneyPuck's files drop
        # accented letters outright ("Tim Sttzle", "Juraj Slafkovsk"), so first
        # a name that is ESPN's with up to three letters missing; then the same
        # surname and first initial ("Mitchell Marner" for "Mitch Marner").
        full = norm(row["name"])
        first = (norm_words(row["name"]) or [""])[0][:1]
        team = [k for k, p in logs["players"].items()
                if p.get("espn_id") is None and p["grp"] == grp and p["games"] and p["games"][-1][TM] == row["team"]]
        keys = [k for k in team if 0 < len(full) - len(k.split("|")[0]) <= 3 and k[:1] == full[:1]
                and subseq(k.split("|")[0], full)]
        if len(keys) != 1:
            keys = [k for k in team if surname(logs["players"][k]["name"]) == surname(row["name"])
                    and (norm_words(logs["players"][k]["name"]) or [""])[0][:1] == first]
        if len(keys) == 1:
            logs["aliases"][f"{full}|{grp}"] = keys[0].split("|")[0]
            report["alias"].append(f"{row['name']} ({row['team']}) = {logs['players'][keys[0]]['name']}")
        else:
            keys = []
    if len(keys) == 1:
        p = logs["players"][keys[0]]
        if create and p["games"] and p["games"][-1][TM] != row["team"] and p.get("espn_id") is None:
            report["moved"].append(f"{row['name']}: {p['games'][-1][TM]} in the history, {row['team']} on ESPN")
    elif not create:
        return None
    elif len(same := same_skater(logs, n, grp, row, game_ids)) == 1:
        # The same skater under a second ESPN id (Ian Moore, ANA, 11-23): keep
        # one log, take the new id and remember the old one.
        keys = same
        p = logs["players"][keys[0]]
        if p.get("espn_id") and p["espn_id"] != row["id"]:
            p["espn_other_ids"] = sorted(set(p.get("espn_other_ids") or []) | {p["espn_id"]})
        report["alias"].append(f"{row['name']} ({row['team']}), ESPN id {row['id']} = the skater on file under ESPN id {p.get('espn_id')}")
    else:
        key = f"{norm(row['name'])}|{grp}"
        while key in logs["players"]:   # a second skater of that name and position
            key = key.replace("|", "2|", 1) if "2|" not in key else key.replace("2|", "3|", 1)
        p = logs["players"][key] = {"name": row["name"], "pos": row["pos"], "grp": grp, "mp_id": None,
                                    "espn_id": None, "espn_name": None, "games": []}
        idx.setdefault(key.split("|")[0], []).append(key)
        keys = [key]
        report["unmatched"].append(f"{row['name']} ({row['pos']}, {row['team']}, ESPN id {row['id']})")
    p["espn_id"], p["espn_name"] = row["id"], row["name"]
    by_espn[row["id"]] = keys[0]
    return p


def same_skater(logs: dict, n: str, grp: str, row: dict, game_ids: set | None) -> list[str]:
    """Skaters on file with this row's name and position group whose last game
    was for the row's team, and who are not in the row's game under an ESPN id
    of their own (two players in one game are two players)."""
    out = []
    for k, p in logs["players"].items():
        if p["grp"] != grp or not p["games"] or n not in (norm(p["name"]), norm(p.get("espn_name") or "")):
            continue
        if max(p["games"], key=lambda g: g[D])[TM] != row["team"]:
            continue
        if (set(game_ids or ()) - {row["id"]}) & ({p.get("espn_id")} | set(p.get("espn_other_ids") or [])):
            continue
        out.append(k)
    return out


def rosters(sess: requests.Session, logs: dict, idx: dict, by_espn: dict, report: dict) -> None:
    """Today's rosters: ESPN's id and spelling for skaters already in the
    history (so Novig's names find them before their next game), and each
    skater's current team."""
    data = get_json(sess, f"{ESPN}/teams?limit=50") or {}
    try:
        teams = data["sports"][0]["leagues"][0]["teams"]
    except (KeyError, IndexError, TypeError):
        return
    for t in teams:
        tm = t.get("team") or {}
        abbr = TEAM.get(tm.get("abbreviation") or "", tm.get("abbreviation") or "")
        logs.setdefault("teams", {})[abbr] = tm.get("displayName") or abbr
        rd = get_json(sess, f"{ESPN}/teams/{tm.get('id')}/roster") or {}
        for grp in rd.get("athletes") or []:
            for a in grp.get("items") or []:
                pos = (a.get("position") or {}).get("abbreviation") or ""
                aid = str(a.get("id") or "")
                if not aid or not pos or pos == "G":
                    continue
                p = match(logs, idx, by_espn, {"id": aid, "name": a.get("displayName") or "", "pos": pos, "team": abbr},
                          report, create=False)
                if p is not None:
                    p["team"] = abbr


def note_scores(logs: dict, events: list) -> int:
    """Final scores of completed games into logs['scores'][date][team] =
    [goals for, goals against] (a shootout win counts one goal, as totals
    are settled). Dates are US Eastern, teams in the history's codes."""
    n = 0
    for e in events:
        if not ((e.get("status") or {}).get("type") or {}).get("completed"):
            continue
        try:
            comp = e["competitions"][0]["competitors"]
            (ta, sa), (tb, sb) = ((TEAM.get(c["team"]["abbreviation"], c["team"]["abbreviation"]), int(c["score"]))
                                  for c in comp)
        except (KeyError, IndexError, ValueError, TypeError):
            continue
        date = dt.datetime.fromisoformat(e["date"].replace("Z", "+00:00")).astimezone(ET).strftime("%Y%m%d")
        day = logs.setdefault("scores", {}).setdefault(date, {})
        n += ta not in day
        day[ta], day[tb] = [sa, sb], [sb, sa]
        # Goals by period (the 1P, 2P and 3P lines), and how it ended: logs['periods'][date][team] =
        # [[for, against] in each of the three periods, 0 regulation / 1 overtime / 2 shootout].
        try:
            la, lb = ([int(x.get("value") or 0) for x in c.get("linescores") or []] for c in comp)
        except (TypeError, ValueError):
            continue
        if len(la) < 3 or len(la) != len(lb):
            continue
        how = 2 if "SO" in str(((e.get("status") or {}).get("type") or {}).get("shortDetail") or "") else int(len(la) > 3)
        per = logs.setdefault("periods", {}).setdefault(date, {})
        per[ta] = [[la[i], lb[i]] for i in range(3)] + [how]
        per[tb] = [[lb[i], la[i]] for i in range(3)] + [how]
    return n


def backfill_scores(logs: dict) -> None:
    """Scores for every game date in the history that has none yet (one
    scoreboard request a date; a first run reads about 230)."""
    import concurrent.futures as cf
    have = logs.get("scores") or {}
    want = sorted({str(g[D]) for p in logs["players"].values() for g in p["games"]} - set(have)
                  | (set(have) - set(logs.get("periods") or {})))   # and dates read before periods were kept
    if not want:
        return
    sess = requests.Session()
    sess.headers.update({"User-Agent": "mlbsgp-nhl-correlations"})
    with cf.ThreadPoolExecutor(max_workers=6) as ex:
        boards = list(ex.map(lambda ds: get_json(sess, f"{ESPN}/scoreboard?dates={ds}&limit=100"), want))
    n = sum(note_scores(logs, [e for e in (sb or {}).get("events") or [] if (e.get("season") or {}).get("type") == 2])
            for sb in boards)
    print(f"Scores: {n} new games on {len(want)} dates ({sum(b is None for b in boards)} dates failed)", file=sys.stderr)


def espn(logs: dict, since: str | None, until: str | None) -> dict:
    """Add every completed regular-season game from `since` to `until`
    (YYYYMMDD, US Eastern dates) that the history hasn't read yet."""
    sess = requests.Session()
    sess.headers.update({"User-Agent": "mlbsgp-nhl-correlations"})
    today = dt.datetime.now(ET).date()
    if since:
        start = dt.datetime.strptime(since, "%Y%m%d").date()
    elif logs.get("espn_through"):
        start = dt.datetime.strptime(str(logs["espn_through"]), "%Y%m%d").date() - dt.timedelta(days=2)
    else:
        # First run after a MoneyPuck seed: start three days inside it, so the
        # two sources are checked against each other on the overlap.
        last = max((g[D] for p in logs["players"].values() for g in p["games"]), default=None)
        if last is None:
            sys.exit("No history yet: run with --moneypuck first.")
        start = dt.datetime.strptime(str(last), "%Y%m%d").date() - dt.timedelta(days=2)
    end = dt.datetime.strptime(until, "%Y%m%d").date() if until else today
    done = set(logs.get("espn_events") or [])
    idx = by_name(logs)
    by_espn = espn_ids(logs)
    report = {"games": 0, "rows": 0, "new": 0, "same": 0, "differs": [], "alias": [], "moved": [], "unmatched": [],
              "failed": []}
    rosters(sess, logs, idx, by_espn, report)
    day, through = start, logs.get("espn_through")
    while day <= end:
        ds = day.strftime("%Y%m%d")
        sb = get_json(sess, f"{ESPN}/scoreboard?dates={ds}&limit=100")
        if sb is None:
            report["failed"].append(f"scoreboard {ds}")
            break   # stop here: the next run starts from the last day read
        events = [e for e in sb.get("events") or [] if (e.get("season") or {}).get("type") == 2]
        note_scores(logs, events)
        pending = False
        for e in events:
            if not ((e.get("status") or {}).get("type") or {}).get("completed"):
                pending = True
                continue
            eid = str(e["id"])
            if eid in done:
                continue
            summary = get_json(sess, f"{ESPN}/summary?event={eid}")
            rows = box_rows(summary or {})
            if not rows:
                report["failed"].append(f"event {eid} ({e.get('shortName')})")
                pending = True
                continue
            when = dt.datetime.fromisoformat(e["date"].replace("Z", "+00:00")).astimezone(ET)
            date = int(when.strftime("%Y%m%d"))
            in_game = {r["id"] for r in rows}
            for row in rows:
                p = match(logs, idx, by_espn, row, report, game_ids=in_game)
                res = put(p, [date, row["team"], row["g"], row["a"], row["sog"], row["blk"], row["toi"], "e"])
                report["rows"] += 1
                report["new"] += res == "new"
                report["same"] += res == "same"
                if res.startswith("differs"):
                    report["differs"].append(f"{row['name']} {date} ({row['team']}): history vs ESPN, {res[9:]}")
            for gr in goalie_rows(summary or {}):   # the goalies' saves (12-8)
                gs = logs.get("goalies") or {}
                # by ESPN id, else his name, else a goalie last on that team whose name is his with letters missing
                # (MoneyPuck's files drop accented letters, as with the skaters)
                gk = (next((k for k, v in gs.items() if gr["id"] and v.get("espn_id") == gr["id"]), None)
                      or (norm(gr["name"]) if norm(gr["name"]) in gs else None)
                      or next((k for k, v in gs.items() if v["games"] and v["games"][-1][GV_TM] == gr["team"]
                               and len(k) >= len(norm(gr["name"])) - 3 and subseq(k, norm(gr["name"]))), None))
                put_goalie(logs, logs["goalies"][gk]["name"] if gk else gr["name"], {"espn_id": gr["id"]},
                           [date, gr["team"], gr["opp"], gr["sv"], gr["sa"], gr["ga"], gr["toi"], "e"])
            done.add(eid)
            report["games"] += 1
        # A day is finished once every game on it is read; today never is.
        if not pending and day < today:
            through = int(ds)
        elif pending:
            report["pending"] = ds
        day += dt.timedelta(days=1)
    logs["espn_events"] = sorted(done)
    logs["espn_through"] = through
    return report


# --- correlations --------------------------------------------------------------

_GL_X, _GL_W = np.polynomial.legendre.leggauss(32)


def phi2(h, k, rho):
    """Bivariate normal density at (h, k)."""
    q = 1 - rho * rho
    return np.exp(-(h * h - 2 * rho * h * k + k * k) / (2 * q)) / (2 * np.pi * np.sqrt(q))


def both(p1, p2, rho):
    """P(both legs hit) under a Gaussian copula: p1 p2 + the integral of the
    bivariate density from 0 to rho (Plackett), as sgp.joint does."""
    h, k = (np.array([ND.inv_cdf(float(x)) for x in np.ravel(p)]).reshape(np.shape(p)) for p in (p1, p2))
    return _both(h, k, np.asarray(p1), np.asarray(p2), np.asarray(rho))


def _both(h, k, p1, p2, rho):
    t = 0.5 * rho[..., None] * (_GL_X + 1)
    return p1 * p2 + (phi2(h[..., None], k[..., None], t) * _GL_W).sum(-1) * 0.5 * rho


def tetrachoric(p1, p2, p11):
    """The copula r that gives P(both) = p11 at hit rates p1, p2 (arrays)."""
    p1, p2, p11 = (np.asarray(x, dtype=float) for x in (p1, p2, p11))
    h = np.array([ND.inv_cdf(x) for x in p1])
    k = np.array([ND.inv_cdf(x) for x in p2])
    lo, hi = np.full(p1.shape, -RHO_CLAMP), np.full(p1.shape, RHO_CLAMP)
    for _ in range(40):
        mid = (lo + hi) / 2
        low = _both(h, k, p1, p2, mid) < p11
        lo, hi = np.where(low, mid, lo), np.where(low, hi, mid)
    return (lo + hi) / 2


def noise(p1: float, p2: float, rho: float, neff: float) -> float:
    """Sampling variance of a tetrachoric r from neff games, at copula r `rho`:
    the variance of the both-hit share with the two hit rates held (1 / (n x
    the sum of the four cells' reciprocals)) over the density squared."""
    h, k = ND.inv_cdf(p1), ND.inv_cdf(p2)
    p11 = float(_both(np.array(h), np.array(k), np.array(p1), np.array(p2), np.array(rho)))
    cells = [max(c, 1e-6) for c in (p11, p1 - p11, p2 - p11, 1 - p1 - p2 + p11)]
    return 1 / (neff * sum(1 / c for c in cells)) / float(phi2(h, k, rho)) ** 2


def estimates(games: list[list], this_season: int) -> tuple[dict, float]:
    """{(x, y, lx, ly): (p1, p2, r)} for one skater's qualifying games, and
    his Kish effective n. Hits are centred on his own rate that season."""
    w = np.array([SEASON_WEIGHT.get(this_season - season_of(g[D]), 0.5) for g in games])
    seasons = np.array([season_of(g[D]) for g in games])
    cols = {"g": np.array([g[G] for g in games]), "ast": np.array([g[A] for g in games]),
            "sog": np.array([g[S] for g in games]), "blk": np.array([g[B] for g in games])}
    cols["pts"] = cols["g"] + cols["ast"]
    hit, rate, cen = {}, {}, {}
    for s in STATS:
        for line in LINES[s]:
            x = (cols[s] > line).astype(float)
            hit[s, line] = x
            rate[s, line] = float((w * x).sum() / w.sum())
            c = x.copy()
            for yr in set(seasons.tolist()):
                m = seasons == yr
                c[m] -= x[m].mean()
            cen[s, line] = c
    keys, p1s, p2s, p11s = [], [], [], []
    for x, y in PAIRS:
        for lx in LINES[x]:
            for ly in LINES[y]:
                p1, p2 = rate[x, lx], rate[y, ly]
                if nested(x, lx, y, ly) or not (MARGIN[0] <= p1 <= MARGIN[1] and MARGIN[0] <= p2 <= MARGIN[1]):
                    continue
                p11 = p1 * p2 + float((w * cen[x, lx] * cen[y, ly]).sum() / w.sum())
                lo, hi = max(0.0, p1 + p2 - 1), min(p1, p2)
                eps = 0.25 / len(games)   # never both / always both: a quarter of a game, not a certainty
                keys.append((x, y, lx, ly))
                p1s.append(p1); p2s.append(p2); p11s.append(min(max(p11, lo + eps), hi - eps))
    if not keys:
        return {}, 0.0
    rs = tetrachoric(p1s, p2s, p11s)
    return ({k: (a, b, float(r)) for k, a, b, r in zip(keys, p1s, p2s, rs)},
            float(w.sum() ** 2 / (w * w).sum()))


def shrink(players: list[dict]) -> dict:
    """Empirical-Bayes shrink of each skater's r toward the average of his
    position for that pair of lines; fills p['pairs'] and returns the priors."""
    priors: dict = {}
    combos = sorted({k for p in players for k in p["_est"]})
    for grp in ("F", "D"):
        members = [p for p in players if p["grp"] == grp]
        for key in combos:
            pool = [(p["_est"][key], p["_neff"]) for p in members if key in p["_est"]]
            src = grp
            if len(pool) < POOL_MIN:
                pool = [(p["_est"][key], p["_neff"]) for p in players if key in p["_est"]]
                src = "ALL"
            if len(pool) < POOL_MIN:
                continue
            m = statistics.mean(e[2] for e, _ in pool)
            tau2 = SHRINK_TAU[0] ** 2
            for _ in range(30):
                v = [noise(e[0], e[1], m, n) for e, n in pool]
                spread = statistics.mean((e[2] - m) ** 2 for e, _ in pool)
                tau2 = min(max(spread - statistics.mean(v), SHRINK_TAU[0] ** 2), SHRINK_TAU[1] ** 2)
                wts = [1 / (tau2 + x) for x in v]
                m_new = sum(wt * e[2] for wt, (e, _) in zip(wts, pool)) / sum(wts)
                if abs(m_new - m) < 1e-6:
                    break
                m = m_new
            x, y, lx, ly = key
            priors.setdefault(grp, {}).setdefault(f"{x}_{y}", {})[f"{lx}|{ly}"] = {
                "r": round(m, 4), "tau": round(math.sqrt(tau2), 4), "pool_n": len(pool), "pool": src}
            for p in members:
                if key not in p["_est"]:
                    continue
                p1, p2, r = p["_est"][key]
                wt = tau2 / (tau2 + noise(p1, p2, m, p["_neff"]))
                # [shrunk r, his own r, weight on his own, his hit rate on each leg]
                p["pairs"].setdefault(f"{x}_{y}", {})[f"{lx}|{ly}"] = [
                    round(wt * r + (1 - wt) * m, 4), round(r, 3), round(wt, 3), round(p1, 3), round(p2, 3)]
    return priors


def build(logs: dict) -> dict:
    last = max((g[D] for p in logs["players"].values() for g in p["games"]), default=None)
    if last is None:
        sys.exit("No games in the history; refusing to overwrite the data file.")
    this_season = season_of(last)
    players = []
    for key, p in logs["players"].items():
        games = [g for g in p["games"] if g[TOI] >= MIN_TOI]
        if len(games) < MIN_GAMES:
            continue
        est, neff = estimates(games, this_season)
        n = len(games)
        by_season: dict[str, int] = {}
        for g in games:
            by_season[str(season_of(g[D]))] = by_season.get(str(season_of(g[D])), 0) + 1
        players.append({
            "athlete_id": p.get("espn_id") or f"mp{p.get('mp_id')}", "key": key,
            # ESPN's spelling when there is one: MoneyPuck's files drop accented letters.
            "name": p.get("espn_name") or p["name"], "position": p["pos"], "grp": p["grp"],
            "team_abbr": p.get("team") or p["games"][-1][TM], "last_game": p["games"][-1][D],
            "n_games": n, "effective_n": round(neff, 1), "games_by_season": by_season,
            "toi_mean": round(sum(g[TOI] for g in games) / n / 60, 1),
            "g_mean": round(sum(g[G] for g in games) / n, 3), "ast_mean": round(sum(g[A] for g in games) / n, 3),
            "pts_mean": round(sum(g[G] + g[A] for g in games) / n, 3),
            "sog_mean": round(sum(g[S] for g in games) / n, 2), "blk_mean": round(sum(g[B] for g in games) / n, 2),
            "pairs": {}, "_est": est, "_neff": neff})
    if not players:
        sys.exit(f"No skater with {MIN_GAMES} games; refusing to overwrite the data file.")
    priors = shrink(players)
    for p in players:
        del p["_est"], p["_neff"]
    players.sort(key=lambda p: p["name"].lower())
    seasons = sorted({season_of(g[D]) for p in logs["players"].values() for g in p["games"]})
    return {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        "source": "MoneyPuck.com game-by-game skater files; ESPN box scores for new games",
        "credit": "Data: MoneyPuck.com",
        "seasons": seasons, "through": last,
        "scope": f"regular-season games with {MIN_TOI // 60}+ minutes of ice time; skaters with {MIN_GAMES}+ of them",
        "weighting": {"per_game_season_weights": {str(this_season - back): wt for back, wt in SEASON_WEIGHT.items()},
                      "r": "Gaussian-copula (tetrachoric) correlation of the two legs' hit / miss indicators at "
                           "those exact lines, hits centred on the skater's own rate each season",
                      "pair_values": "[shrunk r, own r, weight on own, hit rate leg 1, hit rate leg 2]"},
        "lines": {s: list(v) for s, v in LINES.items()},
        "shrinkage": {"method": "empirical Bayes toward the position's average r for the same pair of lines; "
                                f"noise evaluated at that average; tau held to {SHRINK_TAU[0]}-{SHRINK_TAU[1]}",
                      "priors": priors},
        "n_players": len(players),
        "total_game_rows": sum(p["n_games"] for p in players),
        "players": players,
    }


# --- teammates -----------------------------------------------------------------

MATE_OUT = os.path.join(DATA, "nhl_teammate_correlations.json")
# (first skater's stat, his teammate's stat): the lines read for each.
MATE_KINDS = (("pts", "pts"), ("g", "pts"), ("g", "ast"), ("ast", "ast"), ("sog", "pts"), ("sog", "ast"), ("sog", "sog"))
MATE_LINES = {"pts": (0.5, 1.5), "g": (0.5,), "ast": (0.5,), "sog": (1.5, 2.5, 3.5)}
MATE_OWN = {"pts_pts", "g_pts", "g_ast", "ast_ast"}     # kinds where pairs really differ; the shots kinds are the average for everyone
MATE_MARGIN = (0.10, 0.90)
MATE_TAU = (0.02, 0.15)
MATE_BINS = 3
# Pairs with this many games together (and under MIN_GAMES) also get their own r (Max, 12-3: Evangelista,
# traded to NJ, had 25 games on Hischier's line and no r, so the scanner never asked them). Their r is
# shrunk toward the positions' average as any pair's is, by its own noise, so 15 games move it little;
# the averages (the priors) are still fitted on pairs with MIN_GAMES together only.
MATE_MIN_GAMES = 15


def _interp(knots: list, x: float) -> float:
    if x <= knots[0][0]:
        return knots[0][1]
    for (x0, y0), (x1, y1) in zip(knots, knots[1:]):
        if x <= x1:
            return y0 if x1 == x0 else y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return knots[-1][1]


MP_LINES = "https://moneypuck.com/moneypuck/playerData/seasonSummary/{season}/regular/lines.csv"


def moneypuck_lines(season: int) -> dict:
    """Who skates together (Max, 12-3: only guys that play together; we can get most things from
    MoneyPuck): MoneyPuck's 5-on-5 ice time for every forward line and defence pair this season
    (lines.csv; its lineId is the skaters' NHL ids, 7 digits each). {(id, id): shared seconds} for
    every two skaters on one line or pair, and {id: his 5-on-5 seconds}, summed over his lines. A
    forward and a defenceman are on separate units here, so they have no shared time. {} and {} when
    the file can't be read: the teammates file then carries no line shares, as before."""
    try:
        r = requests.get(MP_LINES.format(season=season), timeout=120,
                         headers={"User-Agent": "mlbsgp-nhl-correlations (personal, non-commercial)"})
        r.raise_for_status()
        rows = list(csv.DictReader(io.StringIO(r.text)))
    except Exception as e:  # noqa: BLE001
        print(f"MoneyPuck lines {season} not read ({e}): no line shares this run", file=sys.stderr)
        return {}, {}
    shared, own = {}, {}
    for row in rows:
        if row.get("situation") != "5on5":
            continue
        lid, secs = row.get("lineId") or "", float(row.get("icetime") or 0)
        ids = [lid[i:i + 7] for i in range(0, len(lid), 7)]
        if len(lid) % 7 or len(ids) < 2:
            continue
        for x in ids:
            own[x] = own.get(x, 0.0) + secs
        for x in ids:
            for y in ids:
                if x != y:
                    shared[x, y] = shared.get((x, y), 0.0) + secs
    print(f"MoneyPuck lines {season}: {len(rows)} lines and pairs, {len(own)} skaters", file=sys.stderr)
    return shared, own


# --- who is on the ice together: the NHL's shift charts ------------------------------------------
# (Max, 12-5, Compare's NHL cards: "They play together?", then "yes" to weighting the r toward recent games
# and giving pairs who share only the power play a lower r.) A pair's own r rises with the share of his ice
# time spent beside the other: two forwards with 40+ games together, goal + assist, run about 0.00 under 5%
# of their time together and 0.45 over 70% (2025-26 and 2026-27, every situation). MoneyPuck's lines file
# is 5-on-5 only; the shift charts have every shift, the power play included, and a forward with a
# defenceman too. Each finished game's chart is read once; what is kept is each pair's seconds together
# and the lighter one's seconds, by season, and his last SHIFT_RECENT games together.

SHIFTS = os.path.join(DATA, "nhl_shift_shares.json")
SHIFT_URL = "https://api.nhle.com/stats/rest/en/shiftcharts?cayenneExp=gameId={gid}"
SCHED_URL = "https://api-web.nhle.com/v1/club-schedule-season/{team}/{season}"
NHL_API_TEAMS = ("ANA", "BOS", "BUF", "CGY", "CAR", "CHI", "COL", "CBJ", "DAL", "DET", "EDM", "FLA", "LAK", "MIN",
                 "MTL", "NSH", "NJD", "NYI", "NYR", "OTT", "PHI", "PIT", "SJS", "SEA", "STL", "TBL", "TOR", "UTA",
                 "VAN", "VGK", "WSH", "WPG")
SHIFT_RECENT = 10     # a pair's last games together, for "lately"
SHIFT_RETRY_DAYS = 7  # a game whose chart the NHL has not posted is asked again for this long (about 30% of
                      # 2026-27's games had none on 12-5), then left out: the share is a sample


def _secs(t: str) -> int:
    m, s = t.split(":")
    return int(m) * 60 + int(s)


def game_shares(rows: list, mp: dict) -> list:
    """[(key a, key b, seconds together, the lighter one's seconds)] for every two skaters of one team in one
    game's shift chart, both on the ice 10+ minutes (the games the r's are measured on)."""
    by: dict = {}
    for r in rows:
        if r.get("typeCode") != 517 or not r.get("startTime") or not r.get("endTime"):
            continue
        k = mp.get(str(r.get("playerId")))
        if k:
            by.setdefault(r.get("teamAbbrev"), {}).setdefault(k, []).append(
                (r["period"], _secs(r["startTime"]), _secs(r["endTime"])))
    out = []
    for skaters in by.values():
        toi = {k: sum(e - s for _, s, e in v) for k, v in skaters.items()}
        ks = sorted(k for k in skaters if toi[k] >= MIN_TOI)
        for i, a in enumerate(ks):
            for b in ks[i + 1:]:
                t = sum(min(e, e2) - max(s, s2) for p, s, e in skaters[a] for q, s2, e2 in skaters[b]
                        if p == q and e2 > s and e > s2)
                out.append((a, b, t, min(toi[a], toi[b])))
    return out


def days_since(day, today) -> int:
    """Days between two YYYYMMDD dates. (Taken from each other as plain numbers, 12-29 to 01-01 was 8,872 days: a chart
    late over a new month was never asked for again.)"""
    d = lambda v: dt.datetime.strptime(str(v), "%Y%m%d")   # noqa: E731
    return (d(today) - d(day)).days


def shift_shares(logs: dict, this_season: int, fetch: bool = True) -> dict:
    """The shares file, brought up to date with every finished regular-season game of this season and last
    whose chart the NHL has posted. {"games": {game id: "ok" or "none <first asked, YYYYMMDD>"},
    "pairs": {"a|b": {"s": {season: [seconds together, lighter's seconds, games]}, "r": [[game id, together,
    lighter's], ...]}}, "dates": {game id: "YYYYMMDD"}}. With fetch False, or the NHL not answering, the file as it is."""
    SH = {"games": {}, "pairs": {}}
    if os.path.exists(SHIFTS):
        with open(SHIFTS, encoding="utf-8") as f:
            SH = json.load(f)
    if not fetch:
        return SH
    mp = {p["mp_id"]: k for k, p in logs["players"].items() if p.get("mp_id")}
    today = int(dt.datetime.now(ET).strftime("%Y%m%d"))
    sess = requests.Session()
    sess.headers["User-Agent"] = "mlbsgp-nhl-correlations (personal, non-commercial)"
    want, dates = set(), {}
    for season in (this_season - 1, this_season):
        for team in NHL_API_TEAMS:
            try:
                r = sess.get(SCHED_URL.format(team=team, season=f"{season}{season + 1}"), timeout=30)
                r.raise_for_status()
                gs = [g for g in r.json().get("games", []) if g.get("gameType") == 2]
                want |= {str(g["id"]) for g in gs if g.get("gameState") in ("OFF", "FINAL")}
                # each game's date (its local day, as the boards' slips are dated): who really played together on
                # a day the boards priced a pair (nhlLineStudy.js, 12-18)
                dates.update({str(g["id"]): str(g["gameDate"]).replace("-", "") for g in gs if g.get("gameDate")})
            except Exception as e:  # noqa: BLE001  that team's games wait for the next run
                print(f"NHL schedule {team} {season} not read ({e})", file=sys.stderr)
    todo = []
    for gid in sorted(want):
        st = SH["games"].get(gid)
        if st == "ok" or (st and st.startswith("none ") and days_since(st[5:], today) > SHIFT_RETRY_DAYS):
            continue
        todo.append(gid)

    def one(gid):
        try:
            r = sess.get(SHIFT_URL.format(gid=gid), timeout=30)
            r.raise_for_status()
            return gid, r.json().get("data") or []
        except Exception:  # noqa: BLE001
            return gid, None
    from concurrent.futures import ThreadPoolExecutor
    got = none = 0
    with ThreadPoolExecutor(8) as ex:
        for gid, rows in ex.map(one, todo):
            if rows is None:
                continue   # not answered: asked again next run
            if not rows:
                SH["games"].setdefault(gid, f"none {today}")
                none += 1
                continue
            season = gid[:4]
            for a, b, t, m in game_shares(rows, mp):
                e = SH["pairs"].setdefault(f"{a}|{b}", {"s": {}, "r": []})
                x = e["s"].setdefault(season, [0, 0, 0])
                x[0] += t
                x[1] += m
                x[2] += 1
                e["r"] = sorted(e["r"] + [[int(gid), t, m]])[-SHIFT_RECENT:]
            SH["games"][gid] = "ok"
            got += 1
    keep = {str(this_season - 1), str(this_season)}   # older seasons out
    for e in SH["pairs"].values():
        e["s"] = {k: v for k, v in e["s"].items() if k in keep}
    SH["pairs"] = {k: e for k, e in SH["pairs"].items() if e["s"]}
    SH["games"] = {g: v for g, v in SH["games"].items() if g[:4] in keep}
    SH["dates"] = {g: d for g, d in {**SH.get("dates", {}), **dates}.items() if g in SH["games"]}
    SH["updated_at"] = dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")
    SH["credit"] = "NHL shift charts (api.nhle.com)"
    print(f"NHL shift charts: {got} games read, {none} not posted yet; {sum(v == 'ok' for v in SH['games'].values())} "
          f"games, {len(SH['pairs'])} pairs in the file", file=sys.stderr)
    return SH


def pair_share(SH: dict, a: str, b: str, this_season: int):
    """(share over both seasons, weighted as the r's games are; share over his last SHIFT_RECENT games together;
    games) for skaters a and b, or None with no chart of them together. A share is seconds together over the
    lighter one's seconds."""
    e = SH["pairs"].get(f"{min(a, b)}|{max(a, b)}")
    if not e:
        return None
    t = m = n = 0.0
    for season, (st, sm, sn) in e["s"].items():
        w = SEASON_WEIGHT.get(this_season - int(season), 0.5)
        t, m, n = t + w * st, m + w * sm, n + sn
    if not m:
        return None
    rt, rm = sum(x[1] for x in e["r"]), sum(x[2] for x in e["r"])
    return round(t / m, 3), round(rt / rm, 3) if rm else None, int(n)


def build_teammates(logs: dict, this_season: int, SH: dict | None = None) -> dict:
    """Two teammates' legs in the same game: skater A's points, goal or shots
    with skater B's points or shots. Same r as build(): the copula correlation
    of the two legs' hit / miss record at exact lines, over the games both
    played 10+ minutes for the same team, hits centred on each skater's rate
    that season. Shrunk toward the average for the two positions at the
    pair's ice time (the lower of the two averages: first-line skaters share
    more of the same goals), since box scores don't say who skates together.
    Pairs on the same team today with MATE_MIN_GAMES+ shared games get their own r; the
    position averages are fitted on pairs with MIN_GAMES+ only.

    SH, the shift charts' shares (shift_shares): the average is then a line in the pair's share of ice
    time together, a + b x share, fitted per kind, lines and positions (12-5: ice time adds nothing once
    the share is in), and each pair is shrunk toward the line at its own share. A pair with no chart
    together keeps the ice-time average. Each pair's "share" is [both seasons, lately, games]."""
    SH = SH or {"pairs": {}}
    shares: dict = {}
    by_game: dict = {}
    for key, p in logs["players"].items():
        for g in p["games"]:
            if g[TOI] >= MIN_TOI:
                by_game.setdefault((g[D], g[TM]), []).append((key, g))
    shared: dict = {}
    for rows in by_game.values():
        for ka, ga in rows:
            for kb, gb in rows:
                if ka != kb:
                    shared.setdefault((ka, kb), []).append((ga, gb))
    P = logs["players"]
    now = {k: p.get("team") or p["games"][-1][TM] for k, p in P.items() if p["games"]}

    def val(g, s):
        return g[G] + g[A] if s == "pts" else g[S] if s == "sog" else g[A] if s == "ast" else g[G]

    est: dict = {}   # (kind, lines, groups) -> [(pair, p1, p2, r, neff, cov)]
    for (ka, kb), v in shared.items():
        if len(v) < MATE_MIN_GAMES:
            continue
        w = np.array([SEASON_WEIGHT.get(this_season - season_of(ga[D]), 0.5) for ga, _ in v])
        yrs = np.array([season_of(ga[D]) for ga, _ in v])
        neff = float(w.sum() ** 2 / (w * w).sum())
        cov = min(sum(ga[TOI] for ga, _ in v), sum(gb[TOI] for _, gb in v)) / len(v) / 60
        cache: dict = {}

        def leg(i, s, line):
            if (i, s, line) not in cache:
                x = np.array([val(r[i], s) > line for r in v], dtype=float)
                c = x.copy()
                for yr in set(yrs.tolist()):
                    m = yrs == yr
                    c[m] -= x[m].mean()
                cache[i, s, line] = (float((w * x).sum() / w.sum()), c)
            return cache[i, s, line]
        for x, y in MATE_KINDS:
            for lx in MATE_LINES[x]:
                for ly in MATE_LINES[y]:
                    (p1, c1), (p2, c2) = leg(0, x, lx), leg(1, y, ly)
                    if not (MATE_MARGIN[0] <= p1 <= MATE_MARGIN[1] and MATE_MARGIN[0] <= p2 <= MATE_MARGIN[1]):
                        continue
                    p11 = p1 * p2 + float((w * c1 * c2).sum() / w.sum())
                    eps = 0.25 / len(v)
                    p11 = min(max(p11, max(0.0, p1 + p2 - 1) + eps), min(p1, p2) - eps)
                    if (ka, kb) not in shares:
                        shares[ka, kb] = pair_share(SH, ka, kb, this_season)
                    sh = shares[ka, kb]
                    est.setdefault((f"{x}_{y}", f"{lx}|{ly}", P[ka]["grp"] + P[kb]["grp"]), []).append(
                        [(ka, kb), p1, p2, p11, neff, cov, len(v), sh[0] if sh else None])
    priors: dict = {}
    pairs: dict = {}
    for (kind, lines, grps), pool in sorted(est.items()):
        if len(pool) < 3 * POOL_MIN:
            continue
        rs = tetrachoric([e[1] for e in pool], [e[2] for e in pool], [e[3] for e in pool])
        for e, r in zip(pool, rs):
            e[3] = float(r)
        pool.sort(key=lambda e: e[5])
        fit = [e for e in pool if e[6] >= MIN_GAMES]   # the averages: pairs with MIN_GAMES together only
        if len(fit) < 3 * POOL_MIN:
            continue
        knots = []
        for i in range(MATE_BINS):
            b = fit[i * len(fit) // MATE_BINS:(i + 1) * len(fit) // MATE_BINS]
            knots.append((round(b[len(b) // 2][5], 2), round(statistics.mean(e[3] for e in b), 4)))
        # the line in the share of ice time together, where enough of the fitted pairs have a chart together
        withs = [e for e in fit if e[7] is not None]
        line = None
        if len(withs) >= 3 * POOL_MIN:
            b, a0 = np.polyfit([e[7] for e in withs], [e[3] for e in withs], 1)
            line = (round(float(a0), 4), round(max(float(b), 0.0), 4))

        def avg(e):
            m = line[0] + line[1] * e[7] if line and e[7] is not None else _interp(knots, e[5])
            return min(max(m, -0.2), 0.8)
        v = [noise(e[1], e[2], avg(e), e[4]) for e in pool]
        spread = statistics.mean((e[3] - avg(e)) ** 2 for e in fit)
        noise_fit = statistics.mean(x for e, x in zip(pool, v) if e[6] >= MIN_GAMES)   # the true spread: from the same pairs
        tau2 = min(max(spread - noise_fit, MATE_TAU[0] ** 2), MATE_TAU[1] ** 2)
        priors.setdefault(grps, {}).setdefault(kind, {})[lines] = dict(
            {"knots": knots, "tau": round(math.sqrt(tau2), 4), "pool_n": len(fit)},
            **({"share": list(line), "share_n": len(withs)} if line else {}))
        if kind not in MATE_OWN:
            continue
        for e, nz in zip(pool, v):
            ka, kb = e[0]
            if now.get(ka) != now.get(kb):
                continue   # no longer teammates
            m = avg(e)
            wt = tau2 / (tau2 + nz)
            # [shrunk r, own r, weight on own, hit rate leg 1, hit rate leg 2]
            pe = pairs.setdefault(f"{ka}>{kb}", {"n": e[6], "toi": round(e[5], 1)})
            if shares.get((ka, kb)) and "share" not in pe:
                pe["share"] = list(shares[ka, kb])
            pe.setdefault(kind, {})[lines] = [
                round(wt * e[3] + (1 - wt) * m, 4), round(e[3], 3), round(wt, 3), round(e[1], 3), round(e[2], 3)]
    # Who skates together this season: 5-on-5 minutes on one line or pair (MoneyPuck), and that as a
    # share of the lighter of the two's 5-on-5 minutes. "line": [shared minutes, share].
    shared, own5 = moneypuck_lines(this_season)
    for pk, e in pairs.items():
        ka, kb = pk.split(">")
        x, y = P[ka].get("mp_id"), P[kb].get("mp_id")
        if own5 and x in own5 and y in own5 and P[ka]["grp"] == P[kb]["grp"]:
            t = shared.get((x, y), 0.0)
            e["line"] = [round(t / 60, 1), round(t / min(own5[x], own5[y]), 3)]
    names = {k: {"name": P[k].get("espn_name") or P[k]["name"], "team": now[k], "grp": P[k]["grp"], "pos": P[k]["pos"]}
             for pk in pairs for k in pk.split(">")}
    return {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        "credit": "Data: MoneyPuck.com; NHL shift charts",
        "scope": f"two skaters on the same team today, {MATE_MIN_GAMES}+ games together of {MIN_TOI // 60}+ minutes each "
                 f"(the position averages from pairs with {MIN_GAMES}+)",
        "kinds": {"pts_pts": "A's points with B's points", "g_pts": "A's goal with B's points",
                  "g_ast": "A's goal with B's assists", "ast_ast": "A's assists with B's",
                  "sog_ast": "A's shots on goal with B's assists",
                  "sog_pts": "A's shots on goal with B's points", "sog_sog": "A's shots on goal with B's"},
        "pair_values": "[shrunk r, own r, weight on own, hit rate leg 1, hit rate leg 2]; key 'A>B', lines 'A's|B's'",
        "share": "a pair's 'share': [its share of ice time together, every situation, this season and last weighted as "
                 "the r's games are; the same over its last 10 games together; games] (NHL shift charts). An average's "
                 "'share': [a, b], the average r being a + b x share",
        "line": "a pair's 'line': [5-on-5 minutes together this season on one line or defence pair, that as a share of the "
                "lighter skater's 5-on-5 minutes] (MoneyPuck lines.csv); none for a forward with a defenceman",
        "priors": {"by": "the two positions (A's then B's), then the pair's share of ice time together ('share': "
                         "a + b x share); without a chart of the pair, the lower of the two skaters' average ice time "
                         "(minutes): knots are (ice time, r)", "values": priors},
        "skaters": names, "n_pairs": len(pairs), "pairs": pairs,
    }


# --- game lines ----------------------------------------------------------------

LINE_OUT = os.path.join(DATA, "nhl_line_correlations.json")
LINE_STATS = {"pts": (0.5, 1.5), "g": (0.5,), "ast": (0.5,), "sog": (1.5, 2.5, 3.5)}
# A game-line outcome, from his team's side: win (overtime and shootout
# included, as the moneyline is), the puck line both ways, the game total and
# his team's total; in regulation (the 60-minute line), overtime, the other
# team's total; and each period's (1P, 2P, 3P): won, not lost (+0.5), won by 2+
# (-1.5), lost by 1 or less (+1.5), its total, his team's goals in it. Each is
# fn(goals for, against, for by period [n x 3], against by period, how it ended
# 0 / 1 OT / 2 shootout) over arrays. FAMILY: legs of one family are one number
# read twice (a win and a win by two), never paired with each other.
def _ev(n, L, fn, fam):
    return (n, L, fn, fam)


LINE_EVENTS = ([_ev("win", None, lambda f, a, pf, pa, x: f > a, "res"),
                _ev("m15", None, lambda f, a, pf, pa, x: f - a >= 2, "res"),
                _ev("p15", None, lambda f, a, pf, pa, x: f - a >= -1, "res"),
                _ev("reg", None, lambda f, a, pf, pa, x: (f > a) & (x == 0), "res"),
                _ev("ot", None, lambda f, a, pf, pa, x: x > 0, "res")]
               + [_ev("over", L, (lambda L: lambda f, a, pf, pa, x: f + a > L)(L), "tot") for L in (4.5, 5.5, 6.5, 7.5)]
               + [_ev("tt", L, (lambda L: lambda f, a, pf, pa, x: f > L)(L), "tt") for L in (1.5, 2.5, 3.5, 4.5)]
               + [_ev("ott", L, (lambda L: lambda f, a, pf, pa, x: a > L)(L), "ott") for L in (1.5, 2.5, 3.5, 4.5)])
for _k in range(3):
    _P = f"p{_k + 1}"
    LINE_EVENTS += [_ev(_P + "win", None, (lambda k: lambda f, a, pf, pa, x: pf[:, k] > pa[:, k])(_k), _P + "res"),
                    _ev(_P + "nl", None, (lambda k: lambda f, a, pf, pa, x: pf[:, k] >= pa[:, k])(_k), _P + "res"),
                    _ev(_P + "m15", None, (lambda k: lambda f, a, pf, pa, x: pf[:, k] - pa[:, k] >= 2)(_k), _P + "res"),
                    _ev(_P + "p15", None, (lambda k: lambda f, a, pf, pa, x: pf[:, k] - pa[:, k] >= -1)(_k), _P + "res")]
    LINE_EVENTS += [_ev(_P + "over", L, (lambda k, L: lambda f, a, pf, pa, x: pf[:, k] + pa[:, k] > L)(_k, L), _P + "tot")
                    for L in (0.5, 1.5, 2.5)]
    LINE_EVENTS += [_ev(_P + "tt", L, (lambda k, L: lambda f, a, pf, pa, x: pf[:, k] > L)(_k, L), _P + "tt")
                    for L in (0.5, 1.5)]
EVENT_TEXT = {"win": "his team wins (overtime and shootout included)", "m15": "his team wins by 2 or more (-1.5)",
              "p15": "his team wins or loses by 1 (+1.5)", "reg": "his team wins in regulation (60-minute line)",
              "ot": "the game goes to overtime", "over": "game total over the strike",
              "tt": "his team's goals over the strike", "ott": "the other team's goals over the strike"}
for _k in (1, 2, 3):
    EVENT_TEXT.update({f"p{_k}win": f"his team wins period {_k}", f"p{_k}nl": f"his team doesn't lose period {_k} (+0.5)",
                       f"p{_k}m15": f"his team wins period {_k} by 2+ (-1.5)",
                       f"p{_k}p15": f"his team loses period {_k} by 1 or less, or better (+1.5)",
                       f"p{_k}over": f"period {_k} total over the strike", f"p{_k}tt": f"his team's period {_k} goals over the strike"})
LINE_MIN_GAMES = 20
LINE_BINS = 3


def build_lines(logs: dict) -> dict:
    """A skater's leg with a game line: league-wide r by role (forwards and
    defencemen, each in thirds by average ice time), as the NFL file does by
    position and volume. Every game of 10+ minutes with a final score; the
    leg's hit and the line's outcome are each centred on that skater's rate
    that season (his team's, for the line), so a good team's season of wins
    and points can't pass for a same-game correlation. Thresholds are the raw
    result (won, won by 2+, more than 5.5 goals), not against a closing line."""
    scores, periods = logs.get("scores") or {}, logs.get("periods") or {}
    roles: dict = {"F": [], "D": []}
    for p in logs["players"].values():
        games = [(g, scores.get(str(g[D]), {}).get(g[TM]), periods.get(str(g[D]), {}).get(g[TM]))
                 for g in p["games"] if g[TOI] >= MIN_TOI]
        games = [(g, sc + [pr]) for g, sc, pr in games if sc and pr]
        if len(games) >= LINE_MIN_GAMES:
            roles[p["grp"]].append((sum(g[TOI] for g, _ in games) / len(games) / 60, games))
    table = []
    for grp, members in roles.items():
        members.sort(key=lambda m: m[0])
        for b in range(LINE_BINS):
            part = members[b * len(members) // LINE_BINS:(b + 1) * len(members) // LINE_BINS]
            if not part:
                continue
            lo = part[0][0] if b else 0.0
            hi = members[(b + 1) * len(members) // LINE_BINS][0] if b < LINE_BINS - 1 else None
            cols: dict = {}
            for _, games in part:
                yrs = np.array([season_of(g[D]) for g, _ in games])
                f = np.array([sc[0] for _, sc in games]); a = np.array([sc[1] for _, sc in games])
                pf = np.array([[sc[2][k][0] for k in range(3)] for _, sc in games])
                pa = np.array([[sc[2][k][1] for k in range(3)] for _, sc in games])
                x = np.array([sc[2][3] for _, sc in games])
                vals = {"g": np.array([g[G] for g, _ in games]), "ast": np.array([g[A] for g, _ in games]),
                        "sog": np.array([g[S] for g, _ in games])}
                vals["pts"] = vals["g"] + vals["ast"]

                def cen(x):
                    c = x.astype(float)
                    for yr in set(yrs.tolist()):
                        m = yrs == yr
                        c[m] -= c[m].mean()
                    return c
                legs = {(s, ln): vals[s] > ln for s, lns in LINE_STATS.items() for ln in lns}
                evs = {(n, L): fn(f, a, pf, pa, x) for n, L, fn, _ in LINE_EVENTS}
                cl = {k: cen(v) for k, v in legs.items()}
                ce = {k: cen(v) for k, v in evs.items()}
                for lk in legs:
                    for ek in evs:
                        c = cols.setdefault((lk, ek), [0.0, 0.0, 0.0, 0])
                        c[0] += legs[lk].sum(); c[1] += evs[ek].sum(); c[2] += float((cl[lk] * ce[ek]).sum()); c[3] += len(games)
            for ((s, ln), (ev, L)), (h1, h2, cov, n) in cols.items():
                p1, p2 = h1 / n, h2 / n
                if not (0.03 <= p1 <= 0.97 and 0.03 <= p2 <= 0.97):
                    continue
                r = float(tetrachoric([p1], [p2], [p1 * p2 + cov / n])[0])
                table.append({"grp": grp, "min": round(lo, 2), "max": None if hi is None else round(hi, 2),
                              "stat": s, "line": ln, "ev": ev, "strike": L, "r": round(r, 4), "n": n,
                              "p_leg": round(p1, 3), "p_ev": round(p2, 3)})
    return {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        "credit": "Data: MoneyPuck.com; scores from ESPN",
        "scope": f"games of {MIN_TOI // 60}+ minutes with a final score, skaters with {LINE_MIN_GAMES}+ of them; "
                 "league-wide by position and ice time (minutes, min <= his average < max)",
        "events": EVENT_TEXT,
        "families": {n: fam for n, _, _, fam in LINE_EVENTS},
        "teams": logs.get("teams") or {},
        "game": table,
        "lines": build_line_pairs(logs),
    }


# Two game lines whose r is read off the outcomes as they are, one from each set (Max, 12-29, after 20 reviews: "Make all four")
NOT_CENTRED = ({"win", "m15", "p15"}, {"tt", "ott"})


def build_line_pairs(logs: dict) -> list:
    """Two game lines of one game (the moneyline with the total, a team's total
    with the game's, a period's with the game's...), from one team's side:
    every completed game twice, once for each team. Each outcome is centred on
    that team's rate that season, as the skater table's are, so a good team's
    season can't pass for a same-game correlation; the market's price already
    carries who is better. But a winner or a puck line with either team's total is
    not centred (NOT_CENTRED, 12-29): taking a team's season off takes real same-game r off too, and these ran 0.025
    to 0.05 low (hit 1.01 to 1.02 times their price). r is the copula r of the two outcomes at the
    league's rates (tetrachoric), with n team-games. Pairs inside one family
    (a win and a win by two, two total strikes) are left out."""
    scores, periods = logs.get("scores") or {}, logs.get("periods") or {}
    rows = [(int(d), t, sc, periods[d][t]) for d, day in scores.items() for t, sc in day.items()
            if t in (periods.get(d) or {})]
    if not rows:
        return []
    f = np.array([r[2][0] for r in rows]); a = np.array([r[2][1] for r in rows])
    pf = np.array([[r[3][k][0] for k in range(3)] for r in rows]); pa = np.array([[r[3][k][1] for k in range(3)] for r in rows])
    x = np.array([r[3][3] for r in rows])
    grp = np.array([f"{season_of(r[0])}|{r[1]}" for r in rows])
    evs = {(n, L): fn(f, a, pf, pa, x).astype(float) for n, L, fn, _ in LINE_EVENTS}
    fam = {n: fm for n, _, _, fm in LINE_EVENTS}

    def cen(v):
        c = v.copy()
        for gk in set(grp.tolist()):
            m = grp == gk
            c[m] -= c[m].mean()
        return c
    ce = {k: cen(v) for k, v in evs.items()}
    out, keys, N = [], list(evs), len(rows)
    for i, ka in enumerate(keys):
        for kb in keys[i + 1:]:
            if fam[ka[0]] == fam[kb[0]]:
                continue
            p1, p2 = evs[ka].mean(), evs[kb].mean()
            if not (0.03 <= p1 <= 0.97 and 0.03 <= p2 <= 0.97):
                continue
            if {ka[0], kb[0]} & NOT_CENTRED[0] and {ka[0], kb[0]} & NOT_CENTRED[1]:
                cov = float((evs[ka] * evs[kb]).mean() - p1 * p2)
            else:
                cov = float((ce[ka] * ce[kb]).sum()) / N
            r = float(tetrachoric([p1], [p2], [p1 * p2 + cov])[0])
            out.append({"a": ka[0], "sa": ka[1], "b": kb[0], "sb": kb[1], "r": round(r, 4), "n": N,
                        "pa": round(float(p1), 3), "pb": round(float(p2), 3)})
    return out


# A goalie's saves with the game (Max, 12-8: "add goalie saves where it is"). His saves Over a line near his own
# season's average, with: his team's moneyline (win), the puck line (m15 / p15), the game total (over), his team's
# goals (tt), the other team's goals (ott), the other team's shots on goal (osog), and an opposing skater's shots on
# goal Over (sog, by the skater's position and ice time, as the skater rows are). The game he started only (his
# team's goalie with the most ice time that night): a saves bet is void if he doesn't start.
GOALIE_REL = (-4, -2, 0, 2, 4)        # his line: his season's average saves + this, to the .5 below
GOALIE_MIN_STARTS = 15                # starts a goalie needs in the history
GOALIE_SEASON_MIN = 5                 # starts in a season for that season's games to count (its average is his line)
GOALIE_EVENTS = [e for e in LINE_EVENTS if e[3] in ("res", "tot", "tt", "ott") and e[0] != "ot"]
OSOG = (25.5, 27.5, 29.5, 31.5, 33.5)


def build_goalies(logs: dict) -> dict:
    """{"goalie": rows, "goalies": {name key: his name, team, starts, this season's average}}. Each row is one r:
    the goalie's saves Over his season's average + rel (to the .5 below, so about even money at rel 0) with one
    outcome, league-wide over every start. As build_lines does, the saves hit and the outcome are each centred on
    that goalie's season (the outcome's mean over his starts), so a busy team's season of shots can't pass for a
    same-game correlation, and r is the copula r of the two at the league's rates (tetrachoric). An opposing skater's
    shots Over is one row per skater who played 10+ minutes against him, by the skater's position and ice-time third
    (the thirds of build_lines), each centred on that skater's season."""
    scores, periods = logs.get("scores") or {}, logs.get("periods") or {}
    starts: dict = {}   # (date, team) -> the row of his team's goalie with the most ice time
    for key, g in (logs.get("goalies") or {}).items():
        for r in g["games"]:
            k = (r[GV_D], r[GV_TM])
            if k not in starts or r[GV_TOI] > starts[k][1][GV_TOI]:
                starts[k] = (key, r)
    team_sa: dict = {}
    for g in (logs.get("goalies") or {}).values():
        for r in g["games"]:
            team_sa[(r[GV_D], r[GV_TM])] = team_sa.get((r[GV_D], r[GV_TM]), 0) + r[GV_SA]
    # the skaters' roles, as build_lines cuts them: position, then thirds by average ice time (games of 10+ minutes)
    roles: dict = {"F": [], "D": []}
    for key, p in logs["players"].items():
        gs = [g for g in p["games"] if g[TOI] >= MIN_TOI and scores.get(str(g[D]), {}).get(g[TM]) and periods.get(str(g[D]), {}).get(g[TM])]
        if len(gs) >= LINE_MIN_GAMES:
            roles[p["grp"]].append((sum(g[TOI] for g in gs) / len(gs) / 60, key))
    role_of, bins = {}, []
    for grp, members in roles.items():
        members.sort()
        for b in range(LINE_BINS):
            part = members[b * len(members) // LINE_BINS:(b + 1) * len(members) // LINE_BINS]
            if not part:
                continue
            lo = part[0][0] if b else 0.0
            hi = members[(b + 1) * len(members) // LINE_BINS][0] if b < LINE_BINS - 1 else None
            bins.append((grp, lo, hi))
            for _, key in part:
                role_of[key] = len(bins) - 1
    skaters_on: dict = {}   # (date, team) -> [(skater key, sog)]
    for key, p in logs["players"].items():
        if key in role_of:
            for g in p["games"]:
                if g[TOI] >= MIN_TOI:
                    skaters_on.setdefault((g[D], g[TM]), []).append((key, g[S]))
    # each goalie's starts, by season, with the game's outcome
    mine: dict = {}
    for (date, team), (key, r) in starts.items():
        sc, pr = scores.get(str(date), {}).get(team), periods.get(str(date), {}).get(team)
        if not sc or not pr:
            continue
        mine.setdefault((key, season_of(date)), []).append((r, sc, pr))
    total = {}
    for (key, _), gs in mine.items():
        total[key] = total.get(key, 0) + len(gs)
    cols: dict = {}       # (rel, event, strike) -> [hits a, hits b, centred co-sum, n]
    scol: dict = {}       # (rel, role bin, sog line) -> the same
    sog_hits: dict = {}   # (skater, season, line) -> his rate that season, for centring
    for key, p in logs["players"].items():
        if key not in role_of:
            continue
        by: dict = {}
        for g in p["games"]:
            if g[TOI] >= MIN_TOI:
                by.setdefault(season_of(g[D]), []).append(g[S])
        for yr, v in by.items():
            v = np.array(v)
            for ln in LINE_STATS["sog"]:
                sog_hits[(key, yr, ln)] = float((v > ln).mean())
    for (key, yr), gs in mine.items():
        if total[key] < GOALIE_MIN_STARTS or len(gs) < GOALIE_SEASON_MIN:
            continue
        sv = np.array([r[GV_SV] for r, _, _ in gs], dtype=float)
        mu = sv.mean()
        f = np.array([sc[0] for _, sc, _ in gs]); a = np.array([sc[1] for _, sc, _ in gs])
        pf = np.array([[pr[k][0] for k in range(3)] for _, _, pr in gs]); pa = np.array([[pr[k][1] for k in range(3)] for _, _, pr in gs])
        x = np.array([pr[3] for _, _, pr in gs])
        osa = np.array([team_sa.get((r[GV_D], r[GV_TM]), r[GV_SA]) for r, _, _ in gs])
        evs = {(n, L): fn(f, a, pf, pa, x).astype(float) for n, L, fn, _ in GOALIE_EVENTS}
        evs.update({("osog", L): (osa > L).astype(float) for L in OSOG})
        for d in GOALIE_REL:
            line = math.floor(mu + d) + 0.5
            hit = (sv > line).astype(float)
            ch = hit - hit.mean()
            for ek, ev in evs.items():
                c = cols.setdefault((d, *ek), [0.0, 0.0, 0.0, 0])
                c[0] += hit.sum(); c[1] += ev.sum(); c[2] += float((ch * (ev - ev.mean())).sum()); c[3] += len(gs)
            # opposing skaters: each skater-game against him, his hit centred on his season
            for i, (r, _, _) in enumerate(gs):
                for sk, sog in skaters_on.get((r[GV_D], r[GV_OPP]), []):
                    for ln in LINE_STATS["sog"]:
                        rate = sog_hits.get((sk, season_of(r[GV_D]), ln))
                        if rate is None:
                            continue
                        h = float(sog > ln)
                        c = scol.setdefault((d, role_of[sk], ln), [0.0, 0.0, 0.0, 0])
                        c[0] += hit[i]; c[1] += h; c[2] += ch[i] * (h - rate); c[3] += 1
    rows = []
    for (d, ev, L), (h1, h2, cov, n) in sorted(cols.items(), key=lambda kv: (kv[0][0], kv[0][1], kv[0][2] or 0)):
        p1, p2 = h1 / n, h2 / n
        if 0.03 <= p1 <= 0.97 and 0.03 <= p2 <= 0.97:
            r = float(tetrachoric([p1], [p2], [p1 * p2 + cov / n])[0])
            rows.append({"rel": d, "ev": ev, "strike": L, "r": round(r, 4), "n": n, "p_sv": round(p1, 3), "p_ev": round(p2, 3)})
    for (d, b, ln), (h1, h2, cov, n) in sorted(scol.items()):
        p1, p2 = h1 / n, h2 / n
        if 0.03 <= p1 <= 0.97 and 0.03 <= p2 <= 0.97:
            grp, lo, hi = bins[b]
            r = float(tetrachoric([p1], [p2], [p1 * p2 + cov / n])[0])
            rows.append({"rel": d, "ev": "sog", "grp": grp, "min": round(lo, 2), "max": None if hi is None else round(hi, 2),
                         "strike": ln, "r": round(r, 4), "n": n, "p_sv": round(p1, 3), "p_ev": round(p2, 3)})
    this = max((yr for _, yr in mine), default=None)
    who = {}
    for key, g in (logs.get("goalies") or {}).items():
        if total.get(key, 0) < GOALIE_MIN_STARTS or not g["games"]:
            continue
        cur = [r for (k, yr), gs in mine.items() if k == key and yr == this for r, _, _ in gs]
        who[key] = {"name": g["name"], "team": g["games"][-1][GV_TM], "starts": total[key],
                    "sv_mean": round(sum(r[GV_SV] for r in cur) / len(cur), 2) if cur else None}
    return {"goalie": rows, "goalies": who}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--moneypuck", type=int, nargs="*", default=None, metavar="SEASON",
                    help="load MoneyPuck's season files into the history (default seasons: 2025 2026) "
                         "instead of reading ESPN")
    ap.add_argument("--goalies", type=int, nargs="*", default=None, metavar="SEASON",
                    help="load MoneyPuck's goalie files (saves) into the history (default seasons: 2025 2026), then rebuild")
    ap.add_argument("--no-fetch", action="store_true", help="rebuild the correlations from the history as it is")
    ap.add_argument("--since", help="ESPN: first date to read, YYYYMMDD (default: two days before the last day read)")
    ap.add_argument("--until", help="ESPN: last date to read, YYYYMMDD (default: today)")
    ap.add_argument("--check", metavar="NAME", help="print this skater's game log from the history and stop")
    a = ap.parse_args()

    logs = load_logs()
    if a.check:
        want = norm(a.check)
        for key, p in logs["players"].items():
            if want in key.split("|")[0]:
                print(f"{p['name']} ({p['pos']}) · MoneyPuck {p.get('mp_id')} · ESPN {p.get('espn_id')} {p.get('espn_name') or ''}")
                for g in p["games"][-25:]:
                    print(f"  {g[D]} {g[TM]:<4} G {g[G]} A {g[A]} SOG {g[S]} BLK {g[B]} TOI {g[TOI] // 60}:{g[TOI] % 60:02d} {g[SRC]}")
        return
    if a.moneypuck is not None or a.goalies is not None:
        if a.moneypuck is not None:
            moneypuck(logs, a.moneypuck or [2025, 2026])
        moneypuck_goalies(logs, a.goalies or a.moneypuck or [2025, 2026])
        save_logs(logs)
    elif not a.no_fetch:
        rep = espn(logs, a.since, a.until)
        backfill_scores(logs)
        save_logs(logs)
        print(f"ESPN: {rep['games']} games, {rep['rows']} skater rows: {rep['new']} new, {rep['same']} already in the "
              f"history and equal, {len(rep['differs'])} that differ", file=sys.stderr)
        for label, k in (("differs", "differs"), ("matched under another name", "alias"),
                         ("changed team", "moved"), ("UNMATCHED, added as new", "unmatched"), ("failed", "failed")):
            for line in rep[k]:
                print(f"  {label}: {line}", file=sys.stderr)
    twins = merge_twins(logs)
    for line in twins:
        print(f"  one skater under two names: {line}", file=sys.stderr)
    if twins:
        save_logs(logs)
    out = build(logs)
    guard(OUT, out)
    write_json(OUT, out, separators=(",", ":"))
    lines = build_lines(logs)
    lines.update(build_goalies(logs))   # a goalie's saves with the game (12-8)
    guard(LINE_OUT, lines, keep=0.4)      # (low, here and below: these carry no season, and lose up to half when one goes)
    write_json(LINE_OUT, lines, separators=(",", ":"))
    sv = {(e["ev"], e["strike"]): e["r"] for e in lines["goalie"] if e["rel"] == 0 and "grp" not in e}
    print(f"NHL goalies: {len(lines['goalies'])} with {GOALIE_MIN_STARTS}+ starts; saves Over (his average) with: "
          + "  ".join(f"{ev}{'' if L is None else ' ' + format(L, 'g')} {sv[(ev, L)]:+.2f}" for ev, L in
                      (("win", None), ("p15", None), ("m15", None), ("over", 5.5), ("over", 6.5), ("tt", 2.5), ("ott", 2.5),
                       ("ott", 3.5), ("osog", 29.5)) if (ev, L) in sv))
    print(f"NHL game lines: {len(lines['game'])} role r's, {len(lines['lines'])} line pairs")
    show = {("win", None, "over", 5.5), ("m15", None, "over", 5.5), ("tt", 2.5, "over", 5.5), ("win", None, "tt", 2.5),
            ("tt", 2.5, "ott", 2.5), ("win", None, "p1win", None), ("over", 5.5, "p1over", 1.5), ("win", None, "ott", 2.5)}
    print("  " + "  ".join(f"{e['a']}{'' if e['sa'] is None else ' ' + format(e['sa'], 'g')} + {e['b']}"
                           f"{'' if e['sb'] is None else ' ' + format(e['sb'], 'g')} {e['r']:+.2f}"
                           for e in lines["lines"] if (e["a"], e["sa"], e["b"], e["sb"]) in show))
    for grp in ("F", "D"):
        top = [e for e in lines["game"] if e["grp"] == grp and e["max"] is None and e["stat"] == "pts" and e["line"] == 0.5]
        print(f"  {grp}, most ice time, 1+ point: " + "  ".join(
            f"{e['ev']}{'' if e['strike'] is None else ' ' + format(e['strike'], 'g')} {e['r']:+.2f}" for e in top))
    this = season_of(out["through"])
    SH = shift_shares(logs, this, fetch=not a.no_fetch and a.moneypuck is None and a.goalies is None)
    if not a.no_fetch and a.moneypuck is None and a.goalies is None:
        guard(SHIFTS, SH, keep=0.4)
        write_json(SHIFTS, SH, separators=(",", ":"))
    mates = build_teammates(logs, this, SH)
    guard(MATE_OUT, mates, keep=0.4)
    write_json(MATE_OUT, mates, separators=(",", ":"))
    mp = mates["priors"]["values"]
    print(f"NHL teammates: {mates['n_pairs']} ordered pairs with their own r")
    for grps in ("FF", "FD", "DF", "DD"):
        print(f"  {grps}: " + "  ".join(
            f"{k} {ln} " + ("{:+.2f} + {:.2f} x share".format(*mp[grps][k][ln]["share"]) if "share" in mp[grps][k][ln] else
                            "/".join(f"{r:+.2f}" for _, r in mp[grps][k][ln]["knots"])) + f" (tau {mp[grps][k][ln]['tau']:.2f})"
            for k, ln in (("pts_pts", "0.5|0.5"), ("g_ast", "0.5|0.5"), ("ast_ast", "0.5|0.5"), ("sog_pts", "2.5|0.5"))
            if ln in mp.get(grps, {}).get(k, {})))
    pri = out["shrinkage"]["priors"]
    print(f"NHL correlations: {out['n_players']} skaters with {MIN_GAMES}+ games, through {out['through']}")
    show = (("g_sog", "0.5|2.5"), ("g_ast", "0.5|0.5"), ("g_pts", "0.5|1.5"), ("ast_pts", "0.5|1.5"),
            ("ast_sog", "0.5|2.5"), ("pts_sog", "0.5|2.5"), ("g_blk", "0.5|0.5"), ("sog_blk", "2.5|0.5"))
    for grp in ("F", "D"):
        print(f"  {grp}: " + "  ".join(f"{k} {ln} {pri[grp][k][ln]['r']:+.2f} (tau {pri[grp][k][ln]['tau']:.2f})"
                                       for k, ln in show if ln in pri.get(grp, {}).get(k, {})))
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
