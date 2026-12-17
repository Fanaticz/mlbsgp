"""The sportsbooks' no-vig price on a college game line, as one more book for its fair value (book_util.line_fair's
"books" entry). Max, 12-17: "i think for far our games, like CFB, its a good help for FV, where the liquidity might be
low on PMs"; "yes, build it". Until then the sportsbooks' prices were shown under a leg and never used (12-9).

The server writes book_lines.json beside the feeds (server.js nvBookFvWrite), once a minute: for each college
basketball or football game line a board's slip is on, by its Novig outcome id, the books' fair on that outcome as
Pikkit's bet slip had them, each book's vig out worst case. Which books, how old a read may be and which reads are
left out are the server's: this only reads the file. Nothing here asks Pikkit or any book.

BOOK_FV=0 turns it off (on unless 0). A file older than BOOK_FV_FILE_MAX_S (180 s: the server is not writing it) is
not read. No prop, no pro league and no soccer line is in the file."""
import json
import os
import time

import novig  # live_dir

DEPTH = 500.0   # the entry's size: counted in full, as a deep book is (book_util.DEPTH)
_C = {"stamp": None, "legs": {}, "at": 0.0}


def on():
    return os.environ.get("BOOK_FV") != "0"


def _legs():
    path = os.path.join(novig.live_dir(), "book_lines.json")
    try:
        st = os.stat(path)
    except OSError:
        return {}
    stamp = (st.st_mtime_ns, st.st_size)
    if stamp != _C["stamp"]:
        try:
            with open(path) as f:
                d = json.load(f)
            _C["legs"], _C["at"] = (d.get("legs") or {}), float(d.get("at") or 0) / 1000.0
        except (OSError, ValueError, TypeError):
            _C["legs"], _C["at"] = {}, 0.0
        _C["stamp"] = stamp
    try:
        max_s = float(os.environ.get("BOOK_FV_FILE_MAX_S") or 180)
    except ValueError:
        max_s = 180.0
    return _C["legs"] if time.time() - _C["at"] <= max_s else {}


def book(outcome_id):
    """("books", the books' fair of the outcome, their width, size) as book_util.line_fair takes it, or None."""
    if not outcome_id or not on():
        return None
    e = _legs().get(str(outcome_id))
    try:
        p, w = float(e["p"]), float(e.get("w") or 0.045)
    except (TypeError, KeyError, ValueError):
        return None
    if not 0 < p < 1:
        return None
    return ("books", p, max(w, 0.02), DEPTH)
