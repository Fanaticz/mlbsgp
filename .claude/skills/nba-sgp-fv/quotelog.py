"""Every book's quote on every line a scan reads, for the server to keep (Max, 12-3: "Shouldn't we consider
liquidity on that tight line as well"). How tight a book is says only part of what its price is worth: a cent-wide
book with 7 contracts behind it is one order, not a market. To weigh Novig, Kalshi and Polymarket against each other
by what was actually behind each price, every quote read is kept: its bid and ask, the size at each, the volume
traded and the open interest, and when. The morning review checks each book, and blends of them, against the legs'
results and closing fair values.

Nothing here changes a price. A scan run by the server with NV_QUOTES=1 in its environment prints the quotes it
read as {"type": "quotes", "rows": [...]} lines (a row: [book, player, stat, line, bid, ask, bid_qty, ask_qty,
volume, open_interest, market, at]); a scan run by hand prints none."""
import atexit
import json
import os
import sys
import threading
import time

ON = os.environ.get("NV_QUOTES") == "1"
EVERY_S = 60          # a long pass hands its quotes over at least this often
_ROWS, _LAST = {}, [time.time()]
_LOCK = threading.Lock()


def _num(x, nd=4):
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return round(v, nd) if v == v else None


def note(book, player, stat, line, bid, ask, bid_qty=None, ask_qty=None, volume=None, oi=None, market=None):
    """One quote read off `book` ("novig" | "kalshi" | "polymarket"): the Over's (Yes's) bid and ask as chances,
    the size at each (contracts or shares), volume traded and open interest where the book gives them. The last
    quote read on a market in a hand-over is the one kept."""
    if not ON or not market:
        return
    row = [book, str(player or ""), str(stat or ""), _num(line, 2), _num(bid), _num(ask), _num(bid_qty, 2),
           _num(ask_qty, 2), _num(volume, 2), _num(oi, 2), str(market), round(time.time(), 1)]
    with _LOCK:
        _ROWS[(book, str(market))] = row
    if time.time() - _LAST[0] >= EVERY_S and threading.current_thread() is threading.main_thread():
        flush()


def flush():
    """Print the quotes read since the last hand-over, as one line."""
    with _LOCK:
        rows = list(_ROWS.values())
        _ROWS.clear()
        _LAST[0] = time.time()
    if rows:
        try:
            sys.stdout.write(json.dumps({"type": "quotes", "rows": rows}) + "\n")
            sys.stdout.flush()
        except (OSError, ValueError):
            pass


if ON:
    atexit.register(flush)
