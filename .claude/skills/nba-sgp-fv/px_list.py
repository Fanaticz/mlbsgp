#!/usr/bin/env python3
"""ProphetX's lists of open markets, read once a minute and saved for every other script (book_lists).

  python3 px_list.py --stream    # read every PX_LIST_REFRESH_S (60); server.js starts it with the ProphetX keys
  python3 px_list.py --once      # one read, then stop

Why (Max, 12-8: "It seems not best practice to keep asking for full market list every time", then "Do the same for
ProphetX" and, on whether to add ProphetX's websocket, "Whatever you think is best"): every ProphetX pass and every
Fetch PM read ProphetX's NBA props off the Trading API (a login, then the games and their markets) and its NFL,
NHL, NBA game-line and college games off prophetx.co's public data (a call a game). Now this reads them once a
minute and saves the reads; scan_prophetx.px_lines and px_nfl take them while fresh (book_lists.LIST_MAX_AGE_S),
else read as before.

No websocket (ProphetX has one: docs.prophetx.co, "Integrate with WebSockets"). It would mostly bring ProphetX's own
book live, and no board prices a leg off that book since 12-5; a slip's price is ProphetX's quote, asked fresh. A
new line shows here within a minute, and Fetch PM reads REST once more where a leg is not found (scan_books).

Saved, as book_lists parts of "prophetx":
  nba_props    [{"evs": {event id: [name, starts ms]}, "markets": get_multiple_markets' answer}]   (the key)
  pub<tid>     [[starts ms, event id, [[team id, code]], [[name, code]], markets]] a game, for each tournament in PUB
A part not read this time (an error, a key refused) keeps its last time and goes stale; its readers read REST.
Each game's lines are read with the key (scan_prophetx.partner_markets, 50 games a call) since 12-8, when prophetx.co
began refusing this server's public reads; the public read is kept for a game the key's answer has nothing on, and
pauses for 10 minutes after a refusal (PUB_BACKOFF_S). The log line counts how the lines were read.
The Trading API token is used for TOKEN_S (540: it lasts 10 minutes) and a new login made then, not every read.
Like the scans, it waits while a Fetch PM runs (hold.py, NV_HOLD_FILE).
"""
import argparse
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import book_lists  # noqa: E402
import scan_prophetx as X  # noqa: E402

TOKEN_S = 540
# (part, tournament id, how far ahead its readers look): every px_nfl reader's own
PUB = (("pub%d" % X.NFL, X.NFL, X.NFL_AHEAD_S), ("pub%d" % X.NHL, X.NHL, X.NHL_AHEAD_S),
       ("pub%d" % X.NBA, X.NBA, X.NBA_GAME_AHEAD_S), ("pub%d" % X.CFB, X.CFB, X.CFB_AHEAD_S),
       ("pub%d" % X.CBB, X.CBB, X.CBB_AHEAD_S))
_TOK = {"at": 0.0}
NOTE = {}   # this read's notes for the log line: games without lines a list, how the lines were read


def _num(name, d):
    try:
        v = float(os.environ.get(name) or d)
        return v if v > 0 else d
    except ValueError:
        return d


def read_once():
    """Every list read and saved; {part: count or the error}."""
    said, parts = {}, {}
    NOTE.clear()
    X._PUB.update(partner=0, public=0, refused=0)   # (this read's counts)
    if time.time() - _TOK["at"] > TOKEN_S:
        X._SESSION.clear()
    if os.environ.get("PROPHETX_ACCESS_KEY") and os.environ.get("PROPHETX_SECRET_KEY"):
        try:
            had = "token" in X._SESSION
            raw = X.nba_props_raw()
            if not had:
                _TOK["at"] = time.time()
            parts["nba_props"] = [raw]
            said["nba_props"] = len(raw.get("evs") or {})
        except (SystemExit, Exception) as e:  # noqa: BLE001  the part goes stale; a new login next time
            X._SESSION.clear()
            said["nba_props"] = str(e)[:160]
    for part, tid, ahead in PUB:
        try:
            games = X.pub_games(tid, ahead)
            parts[part] = [[g[0], g[1], [[k, v] for k, v in g[2].items()], [[k, v] for k, v in g[3].items()], g[4]] for g in games]
            said[part] = len(games)
            if X.unread(games):
                NOTE[part] = X.unread(games)
        except (SystemExit, Exception) as e:  # noqa: BLE001
            said[part] = str(e)[:160]
    # how the games' lines were read since the start (scan_prophetx.pub_games: with the key, else the public data), and
    # the keyed answer's shape once (its field names, no values), to see that _from_partner reads what ProphetX sends
    P = X._PUB
    NOTE["lines"] = f"key {P['partner']}, public {P['public']}, refused {P['refused']}"
    if P["shape"] and not _TOK.get("shape"):
        _TOK["shape"] = True
        print(f"px_list: the key's markets answer: market fields {P['shape']['market']}; a selection's {P['shape']['selection']}", file=sys.stderr, flush=True)
    if parts:
        book_lists.save("prophetx", parts)
    return said


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--stream", action="store_true")
    ap.add_argument("--once", action="store_true")
    a = ap.parse_args()
    book_lists.BYPASS["prophetx"] = True   # (its reads are always REST, never its own saved list)
    if not a.stream:
        print(read_once(), flush=True)
        return
    every, last = _num("PX_LIST_REFRESH_S", 60), None
    while True:
        t0 = time.time()
        said = read_once()
        bad = {k: v for k, v in said.items() if isinstance(v, str)}
        line = "read in %.1f s: %s" % (time.time() - t0, ", ".join(f"{k} {v}" + (f" ({NOTE[k]} without lines)" if k in NOTE else "")
                                                                for k, v in said.items() if not isinstance(v, str)))
        line += f" · lines: {NOTE.get('lines', '')}"
        if bad:
            line += " | not read: " + "; ".join(f"{k}: {v}" for k, v in bad.items())
        if line.split(":", 1)[1] != (last or "").split(":", 1)[-1] or bad:   # (quiet while nothing changes)
            print("px_list: " + line, file=sys.stderr, flush=True)
        last = line
        time.sleep(max(1.0, every - (time.time() - t0)))


if __name__ == "__main__":
    main()
