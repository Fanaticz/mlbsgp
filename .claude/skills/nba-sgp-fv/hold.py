"""The scans make way for a Fetch PM (Max, 12-5: "When a fetch pm is pressed, can all the other scans pause for 5 seconds
then fetch"). A Fetch PM pressed while Auto-scan ran was turned away by the books it shares a key or an address with
(Polymarket's "429 too many requests", ProphetX's refused quote). The server writes a time into the file NV_HOLD_FILE
names while a Fetch PM runs. Every request a scan pass makes to a book waits here until that time has passed or the
file is gone (server.js nvHold). The server gives the hold 5 s before the Fetch PM asks anything, so the books' limits
have room.

Only the passes are given NV_HOLD_FILE (server.js, the two places a pass starts). A Fetch PM, a Bet, a ↻ and
everything else never wait here. With no file, or none named, nothing waits. Waiting is at a request's start, never
inside a lock (novig.gate asks here before it takes the quote bucket's lock).
"""
import os
import time

MAX_S = 180.0   # never more than this in one wait, whatever the file says (the server holds 150 s at most)


def wait():
    path = os.environ.get("NV_HOLD_FILE")
    if not path:
        return
    t0 = time.time()
    while time.time() - t0 < MAX_S:
        try:
            with open(path) as f:
                until = float(f.read().strip() or 0)
        except (OSError, ValueError):
            return
        left = until - time.time()
        if left <= 0:
            return
        time.sleep(min(left, 0.5))
