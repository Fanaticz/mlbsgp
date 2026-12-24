#!/usr/bin/env python3
"""One naming for the whole app, BestBook's (names.json; docs/naming_plan.md). names.js is this file in JavaScript, and
scripts/names_check.py holds the two to the same answers. Nothing prices off this yet: the scanners move to it next.

  line_id("nba", "2026-12-25", "SAS", "NYK", "team_total", "full", "NYK", 100.5)
      -> "nba:2026-12-25-SAS-NYK/team_total/full/NYK/100.5"
"""
import json
import os
import re
import time
import unicodedata

NAMES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "names.json"), encoding="utf-8"))
TYPES, PERIODS = NAMES["types"], NAMES["periods"]
SUFFIX = re.compile(r" (?:jr|sr|ii|iii|iv|v)$")
_OLD = {(c, lg): t for t, v in TYPES.items() for c in v["old"] for lg in v["leagues"]}
_LINE = re.compile(r"^([a-z]+):(\d{4}-\d\d-\d\d)-([^/]+)-([^/-]+)/([a-z0-9_]+)/([a-z0-9]+)/([^/]+)/(-|-?\d+(?:\.\d+)?)$")


def day(starts_ms):
    """A game's day in New York (no game starts between midnight and 5 AM there)."""
    return time.strftime("%Y-%m-%d", time.gmtime(starts_ms / 1000 - 5 * 3600))


def event_id(league, date, away, home):
    return f"{league}:{date}-{away}-{home}"


def num(x):
    return "-" if x is None else f"{float(x):g}"


def line_id(league, date, away, home, type_, period="full", subject=None, line=None):
    if type_ not in TYPES or period not in PERIODS:
        raise ValueError(f"no such name: {type_} {period}")
    if type_ == "spread" and not (line is not None and float(line) < 0):
        raise ValueError("a spread is filed under the team laying the points")
    return f"{event_id(league, date, away, home)}/{type_}/{period}/{subject or '-'}/{num(line)}"


def parse(s):
    """A line's id taken apart, or None where it is not one."""
    m = _LINE.match(s or "")
    if not m or m[5] not in TYPES or m[6] not in PERIODS:
        return None
    return {"league": m[1], "date": m[2], "away": m[3], "home": m[4], "type": m[5], "period": m[6],
            "subject": None if m[7] == "-" else m[7], "line": None if m[8] == "-" else float(m[8])}


def player_id(name):
    """A player's id from any spelling: "Karl-Anthony Towns" -> "karl-anthony towns", "CJ Stroud Jr. (HOU)" -> "cj stroud"."""
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\([^)]*\)", " ", s).replace("'", "").replace(".", "")
    return SUFFIX.sub("", " ".join(s.split()))


def player_key(name, league=None):
    """What two spellings of one man are matched by: his id's letters, through the one list of aliases. Not shown, not kept."""
    k = re.sub(r"[^a-z0-9]", "", player_id(name))
    k = NAMES["players"]["all"].get(k, k)
    return NAMES["players"].get(league, {}).get(k, k)


def from_old(code, league):
    """The app's old stat code as (type, period), or None. A first half's or quarter's winner is three-way (a tie loses);
    "h1ml" is the two-way one, where a tie is no bet."""
    m = re.match(r"^(h[12]|q[1-4])(.+)$", code or "")
    pre, rest = (m[1], m[2]) if m else ("", code)
    t = "moneyline_3way" if pre and rest == "win" else _OLD.get((rest, league))
    return (t, NAMES["old_periods"][pre]) if t else None
