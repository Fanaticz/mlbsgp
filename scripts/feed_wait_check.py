#!/usr/bin/env python3
"""live_books.wait_live: a pass waits for a feed that is starting (just after a redeploy) before it reads the
exchanges' game lines (scan.college_feed, scan.feed_blend), and not for one that is off or down (Max, 12-9: Duquesne
-9.5 and 1H -5.5 priced off Novig alone, Polymarket deep on both, in a pass begun a minute after a restart).
No network, a temp dir, a few seconds."""
import json, os, sys, tempfile, time, threading
d = tempfile.mkdtemp(); os.environ["NOVIG_LIVE_DIR"] = d
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import live_books as LB, novig
print("dir", novig.live_dir() == d)
def w(name, obj):
    json.dump(obj, open(os.path.join(d, name), "w"))
n = [0]
def ok(c, m):
    assert c, m; n[0] += 1; print("ok", m)
t0 = time.time(); ok(LB.wait_live("polymarket", 5) is None and time.time() - t0 < 1, "no status file: off, no wait")
w("polymarket_live_status.json", {"state": "live", "at": time.time() - 3600}); LB._C["polymarket"]["sstamp"] = None
t0 = time.time(); ok(LB.wait_live("polymarket", 5) is None and time.time() - t0 < 1, "status an hour old: off, no wait")
w("polymarket_live_status.json", {"state": "down", "at": time.time()})
t0 = time.time(); ok(LB.wait_live("polymarket", 5) is None and time.time() - t0 < 1, "down: no wait")
w("polymarket_live_status.json", {"state": "live", "at": time.time() - 40})   # the old container's, just restarted
def later():
    time.sleep(1.5)
    w("polymarket_live_status.json", {"state": "live", "at": time.time()})
    w("polymarket_live.json", {"state": "live", "at": time.time(), "m": {"x": [0.4, 0.41, 900]}})
threading.Thread(target=later).start()
t0 = time.time(); b = LB.wait_live("polymarket", 10, step=0.2)
ok(b is not None and 1 < time.time() - t0 < 4, f"starting again after a restart: waited {time.time()-t0:.1f}s for it to go live")
w("polymarket_live.json", {"state": "connecting", "at": time.time()}); w("polymarket_live_status.json", {"state": "connecting", "at": time.time()})
t0 = time.time(); ok(LB.wait_live("polymarket", 1, step=0.2) is None and 0.9 < time.time() - t0 < 2, "never live: gives up at max_s")
print(n[0], "checks\nALL LIVE BOOKS WAIT CHECKS PASS")
