"""hold.py: a scan pass's request waits while a Fetch PM holds the scans (Max, 12-5: "When a fetch pm is pressed, can all
the other scans pause for 5 seconds then fetch"). No network, no key. Checks:
  - no NV_HOLD_FILE named, or the file not there: no wait;
  - a time ahead in the file: the request waits until then;
  - the file taken away mid-wait (the server's nvHold(false)): the wait ends within half a second;
  - a time gone by, or a file that can't be read as a time: no wait;
  - novig.gate (the Novig quote bucket) waits for the hold too, before it takes the bucket's lock.
Expected final line: "ALL SCAN HOLD CHECKS PASS"
"""
import os
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
import hold  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


def timed(f):
    t0 = time.time()
    f()
    return time.time() - t0


d = tempfile.mkdtemp(prefix="scan-hold-")
path = os.path.join(d, "hold")

os.environ.pop("NV_HOLD_FILE", None)
ok(timed(hold.wait) < 0.05, "no NV_HOLD_FILE named: no wait")

os.environ["NV_HOLD_FILE"] = path
ok(timed(hold.wait) < 0.05, "the file not there: no wait")

with open(path, "w") as f:
    f.write(str(time.time() + 1.2))
s = timed(hold.wait)
ok(1.0 < s < 1.8, f"a time 1.2 s ahead: waited {s:.2f} s")

with open(path, "w") as f:
    f.write(str(time.time() + 150))
threading.Timer(0.8, lambda: os.remove(path)).start()
s = timed(hold.wait)
ok(0.7 < s < 1.5, f"150 s ahead, the file taken away at 0.8 s: waited {s:.2f} s")

with open(path, "w") as f:
    f.write(str(time.time() - 5))
ok(timed(hold.wait) < 0.05, "a time gone by: no wait")

with open(path, "w") as f:
    f.write("not a time")
ok(timed(hold.wait) < 0.05, "a file that isn't a time: no wait")

# novig.gate asks hold.wait() first
os.environ["NBA_DATA_DIR"] = d   # (the quote bucket file goes here, not the server's)
import novig  # noqa: E402

with open(path, "w") as f:
    f.write(str(time.time() + 1.0))
s = timed(novig.gate)
ok(0.8 < s < 2.5, f"novig.gate during a 1 s hold: waited {s:.2f} s")
os.remove(path)
s = timed(novig.gate)
ok(s < 0.5, f"novig.gate with no hold: {s:.2f} s")

import shutil  # noqa: E402
shutil.rmtree(d, ignore_errors=True)
print(f"{fails} SCAN HOLD CHECK(S) FAILED" if fails else "ALL SCAN HOLD CHECKS PASS")
sys.exit(1 if fails else 0)
