#!/usr/bin/env python3
"""Kalshi's and Polymarket's lists of open markets, as their live feeds last read them, for every other script.

  python3 book_lists.py      # what each feed last saved: how old, which series or leagues

Why (Max, 12-8: "It seems not best practice to keep asking for full market list every time. Can you think of another
way? I'm talking the normal scanner", then "Yes" to this): kalshi_live.py reads every series it watches every
KALSHI_LIVE_REFRESH_S (60) and poly_live.py every game every POLY_LIVE_REFRESH_S (120), to know what to subscribe to.
Each scanner pass and each Fetch PM then read the same lists again over REST: a call or more a Kalshi series, a call
a Polymarket game. Now the feeds save what they read (save), and scan_kalshi._markets and scan_polymarket.events
take it from here (load) while it is fresh, REST only where it is not: the feed is off or down, it has not read that
series or league (soccer's corners, a college league with no board leg), or its last read is over LIST_MAX_AGE_S
(300) old. The prices on a saved list are as old as the list; scan_kalshi._markets puts the Kalshi feed's own book,
a second old, on each market it has, and scan_polymarket.book reads the Polymarket feed's before REST.

Files, in novig.live_dir() beside the feeds' own:
  <src>_list.json            {"at" (s), "parts": {part: when it was last read (s)}}   after every read of the list
  <src>_list.<part>.json     the part as read: a Kalshi series' markets ([market]), a Polymarket league's games
                             ([[starts ms, slug, event]]). Written only when it changed.
src "kalshi" or "polymarket"; part a series ticker or a league. And "prophetx" (Max, 12-8: "Do the same for ProphetX"):
px_list.py reads ProphetX's lists once a minute (it has no feed of ours) and saves them here; its parts are in
px_list.py.

BOOK_LIST=0 turns the reading off (every list read over REST, as before). BYPASS[src] = True does too, for one
script's own read (the feeds' relists, scan_books' read again after a miss).
"""
import hashlib
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import novig  # noqa: E402  live_dir

LIST_MAX_AGE_S = 300.0
BYPASS = {"kalshi": False, "polymarket": False, "prophetx": False}
_SAVED = {}   # (src, part) -> the hash of what was last written, in the feed's own process
_READ = {}    # path -> (mtime, size, the JSON), in a reader's process


def _on(src):
    return os.environ.get("BOOK_LIST") != "0" and not BYPASS.get(src)


def _max_age():
    try:
        v = float(os.environ.get("BOOK_LIST_MAX_AGE_S") or LIST_MAX_AGE_S)
        return v if v > 0 else LIST_MAX_AGE_S
    except ValueError:
        return LIST_MAX_AGE_S


def _path(name):
    return os.path.join(novig.live_dir(), name)


def _write(name, obj):
    tmp = _path(f"{name}.{os.getpid()}.tmp")
    with open(tmp, "w") as f:
        json.dump(obj, f, separators=(",", ":"))
    os.replace(tmp, _path(name))


def _load(name):
    path = _path(name)
    try:
        st = os.stat(path)
    except OSError:
        return None
    got = _READ.get(path)
    if got and got[0] == st.st_mtime and got[1] == st.st_size:
        return got[2]
    try:
        with open(path) as f:
            obj = json.load(f)
    except (OSError, ValueError):
        return None
    _READ[path] = (st.st_mtime, st.st_size, obj)
    return obj


def save(src, parts):
    """The feed's read of the list: {part: rows}, every part read just now. A part's file is written when it changed;
    the head (<src>_list.json) always, so a reader knows the list is still being read. A part not given keeps the
    time it was last read, and goes stale. Never raises: the feed goes on without it."""
    try:
        head = _load(f"{src}_list.json") or {}
        when = dict(head.get("parts") or {}) if isinstance(head, dict) else {}
        now = round(time.time(), 3)
        for part, rows in parts.items():
            body = json.dumps(rows, separators=(",", ":"), sort_keys=True)
            h = hashlib.sha1(body.encode()).hexdigest()
            if _SAVED.get((src, part)) != h or not os.path.exists(_path(f"{src}_list.{part}.json")):
                _write(f"{src}_list.{part}.json", rows)
                _SAVED[(src, part)] = h
            when[part] = now
        _write(f"{src}_list.json", {"at": now, "parts": when})
    except (OSError, TypeError, ValueError) as e:
        print(f"book_lists: {src}'s list not saved: {e}", file=sys.stderr, flush=True)


def fresh(src, part=None):
    """True where the feed's list (or this part of it) was read under LIST_MAX_AGE_S ago, and reading is on."""
    if not _on(src):
        return False
    head = _load(f"{src}_list.json")
    if not isinstance(head, dict):
        return False
    try:
        at = float(head.get("at") if part is None else (head.get("parts") or {}).get(part))
    except (TypeError, ValueError):
        return False
    return time.time() - at < _max_age()


def load(src, part):
    """The part as the feed last read it, or None: off, not saved, or stale (the caller reads REST)."""
    if not fresh(src, part):
        return None
    rows = _load(f"{src}_list.{part}.json")
    return rows if isinstance(rows, list) else None


def main():
    for src in ("kalshi", "polymarket", "prophetx"):
        head = _load(f"{src}_list.json")
        if not isinstance(head, dict):
            print(f"{src}: no list saved")
            continue
        now = time.time()
        parts = head.get("parts") or {}
        print(f"{src}: read {now - float(head.get('at') or 0):.0f} s ago, {len(parts)} parts"
              + ("" if fresh(src) else " (stale: the scanners read REST)"))
        for p, at in sorted(parts.items()):
            print(f"  {p}: {now - float(at):.0f} s")


if __name__ == "__main__":
    main()
