"""Write a JSON data file only when its content has really changed.

Every script in the daily refresh stamps its output with the time it ran, so
a run on a day with no new games still produced a new file, a new commit and
a new production deploy. write_json() below compares what is about to be
written with what is already on disk, ignoring the timestamp key(s), and
leaves the old file byte-for-byte alone when nothing else differs.

guard() is asked first (12-28): a fetch ESPN half answered must not take the place of a good file. The NFL script wrote
32 players over 644, and ended green, when 95% of the game logs were made to fail. It counts what is about to be written
against the file on disk and stops the script (exit 1, the old file left) when it shrank. DATA_ALLOW_SHRINK=1 lets a
real one through: the workflow's "allow_shrink" box when it is run by hand.

  python3 scripts/_write.py late     the daily job asks if it is too late in the day to push (see late())
"""
from __future__ import annotations

import datetime as dt
import json
import math
import os
import subprocess
import sys

# Top-level keys that only say when the file was built.
STAMP_KEYS = ("generated_at", "generated", "updated_at", "last_updated", "built")


def _without_stamps(obj, stamp_keys):
    if isinstance(obj, dict):
        return {k: v for k, v in obj.items() if k not in stamp_keys}
    return obj


def write_json(path, payload, stamp_keys=STAMP_KEYS, encoding="utf-8", **dump_kwargs) -> bool:
    """Write payload to path as JSON unless only its timestamp(s) changed.

    dump_kwargs go to json.dumps (indent, separators, sort_keys, ...), so each
    file keeps its own formatting. Returns True when the file was written and
    False when the existing file was kept.
    """
    path = os.fspath(path)
    text = json.dumps(payload, **dump_kwargs)
    try:
        with open(path, encoding=encoding) as f:
            old_text = f.read()
    except (OSError, UnicodeDecodeError):
        old_text = None
    if old_text is not None:
        if old_text == text:
            return False
        if stamp_keys and isinstance(payload, dict):
            try:
                old = _without_stamps(json.loads(old_text), stamp_keys)
            except ValueError:
                old = None
            # Compare as JSON text so tuples, int keys and NaN read the same
            # on both sides as they do in the file.
            if old is not None and (
                json.dumps(old, sort_keys=True)
                == json.dumps(_without_stamps(json.loads(text), stamp_keys), sort_keys=True)
            ):
                return False
    with open(path, "w", encoding=encoding) as f:
        f.write(text)
    return True


KEEP = 0.95        # a count may fall by a twentieth in a day: players are cut and traded, games are not lost
KEEP_NEW = 0.5     # with a season come and one gone since the file on disk, the totals do fall (each season still there keeps KEEP)


def count(d) -> dict:
    """What a daily file holds, as {name: how many}. "teams" may not fall at all: one roster that was not read is 20
    players of 644, too few for KEEP to see."""
    c = {}
    if not isinstance(d, dict):
        return c
    for k in ("games", "n_players", "team_games", "total_game_rows", "player_seasons", "n_pairs", "pairs", "logs", "shapes", "props",
              "stack", "game", "lines", "own", "line_pairs", "rows", "skaters", "goalies"):
        v = d.get(k)
        if isinstance(v, (list, dict)):
            c[k] = len(v)
        elif isinstance(v, (int, float)) and not isinstance(v, bool):
            c[k] = v
    ps = d.get("players")
    if isinstance(ps, dict):      # nhl_game_logs: a skater's rows since the history began
        c["players"] = len(ps)
        c["game rows"] = sum(len(p.get("games") or []) for p in ps.values())
    elif isinstance(ps, list):
        c["players"] = len(ps)
        team = [p.get("team_id") or p.get("team_abbr") or p.get("team") for p in ps]
        c["players with a team"] = sum(map(bool, team))
        c["teams"] = len({t for t in team if t})
        for p in ps:
            for s, n in (p.get("games_by_season") or {}).items():
                n = n if isinstance(n, (int, float)) else 0
                c[f"season {s} rows"] = c.get(f"season {s} rows", 0) + n
    if isinstance(d.get("logs"), dict):      # nba_teammate_logs: [game, season, min, ...]
        for rows in d["logs"].values():
            for g in rows:
                c[f"season {g[1]} rows"] = c.get(f"season {g[1]} rows", 0) + 1
    return c


def bad_number(o, key=""):
    """The first number that can't be one: NaN, an infinity, or an r past 1. None when all are fine."""
    if isinstance(o, dict):
        for k, v in o.items():
            b = bad_number(v, str(k))
            if b:
                return b
    elif isinstance(o, (list, tuple)):
        for v in o:
            b = bad_number(v, key)
            if b:
                return b
    elif isinstance(o, float) and (not math.isfinite(o) or (key == "r" and abs(o) > 1)):
        return f"{key or 'a number'} is {o}"
    return None


def shrunk(old, new, keep=KEEP) -> list[str]:
    """Why new should not take old's place: [] when it may."""
    seasons = lambda d: {str(s) for s in d.get("seasons") or ([d["season"]] if d.get("season") else [])}   # noqa: E731
    a, b, was, now = count(old), count(new), seasons(old), seasons(new)
    why = []
    for k, n in a.items():
        m = b.get(k, 0)
        if k.startswith("season "):
            if now and k.split()[1] not in now:
                continue      # a season that is no longer pooled
            least = keep * n
        elif k == "teams":
            least = n
        else:
            least = (keep if was == now else KEEP_NEW) * n
        if m < least:
            why.append(f"{k} {n:g} -> {m:g}")
    return why


def guard(path, payload, keep=KEEP) -> None:
    """Stop the script, the file on disk left as it is, when payload lost too much of it or holds a number that can't be."""
    path = os.fspath(path)
    b = bad_number(payload)
    if b:
        sys.exit(f"{os.path.basename(path)} left as it was: {b}.")
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (OSError, ValueError):
        return      # no file yet, or not one that can be read: anything is better
    if not isinstance(old, dict):
        return
    why = shrunk(old, payload, keep)
    if why and os.environ.get("DATA_ALLOW_SHRINK") == "1":
        print(f"{os.path.basename(path)} shrank and is written all the same (DATA_ALLOW_SHRINK=1): " + "; ".join(why[:8]), file=sys.stderr)
    elif why:
        sys.exit(f"{os.path.basename(path)} left as it was, this build lost too much of it: " + "; ".join(why[:8])
                 + ". A real drop: run the job by hand with allow_shrink.")


LATE_UTC = 15      # 10 AM ET in winter, 11 in summer
OLD_DATA_H = 48


def late(event, now, newest) -> str | None:
    """Why the daily job should not push now, or None. A push restarts the app, and on 12-27 GitHub had started the job six
    hours late: the app went down eleven minutes before the 1 PM kickoffs. A day-old r costs next to nothing, so a
    scheduled run past 15:00 UTC waits for tomorrow's; but not twice running: data over two days old goes out. A run
    started by hand always pushes. now, newest: datetimes, newest the committed data's (None: not known, push)."""
    if event != "schedule" or now.hour < LATE_UTC or newest is None:
        return None
    age = (now - newest).total_seconds() / 3600
    if age > OLD_DATA_H:
        return None
    return (f"not pushed: it is {now:%H:%M} UTC, past {LATE_UTC}:00, and a push restarts the app before the games. The data in use is "
            f"{age:.0f} hours old. Tomorrow's run brings it; to push now, run the job by hand.")


def committed_at(path="public/data/nba_correlations.json"):
    """When the data on the branch was built: the NBA file's own stamp (it carries the day's games, so it changes daily)."""
    try:
        d = json.loads(subprocess.run(["git", "show", f"HEAD:{path}"], capture_output=True, check=True).stdout)
        return dt.datetime.fromisoformat(d["generated_at"].replace("Z", "+00:00"))
    except (OSError, subprocess.CalledProcessError, ValueError, KeyError, AttributeError):
        return None


if __name__ == "__main__":
    if sys.argv[1:] != ["late"]:
        sys.exit("usage: _write.py late")
    msg = late(os.environ.get("GITHUB_EVENT_NAME"), dt.datetime.now(dt.timezone.utc), committed_at())
    if msg:
        sys.exit(msg)
