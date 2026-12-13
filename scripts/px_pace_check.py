#!/usr/bin/env python3
"""ProphetX's public quote, paced across a pass's workers (12-13: an NBA Fetch right after an NFL pass was refused 429
from its first ask and gave up in 60 s, "0 slips priced"). No network: the quote is a stand-in.

  - after a 429 hold, the workers ask one at a time, GAP apart, not all in the same instant;
  - a 429 doubles the gap (to GAP_MAX) and an answer eases it back toward GAP_MIN;
  - a pass writes its hold and gap to the pace file, and the next pass starts from them;
  - a Fetch PM (no pace_load) never reads or writes the file;
  - main: a pass that meets 429s at first keeps going, asks its refused slips again at the end, and prices them.

  python3 scripts/px_pace_check.py      # last line: ALL PX PACE CHECKS PASS
"""
import json
import os
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, HERE)
os.environ["NBA_DATA_DIR"] = tempfile.mkdtemp()
os.environ.pop("NV_HOLD_FILE", None)

import scan_prophetx as X  # noqa: E402

fails = []


def ok(c, what):
    print(("ok   " if c else "FAIL ") + what)
    if not c:
        fails.append(what)


def reset():
    X._HOLD[0] = 0.0
    X._PACE.update(gap=X.GAP_MIN, next=0.0, ok=time.time(), shared=False, bumped=0.0)
    try:
        os.remove(X._pace_path())
    except OSError:
        pass


X.WAIT_429 = (0.4, 0.4, 0.4)
X.AGAIN_S = 0.0
SENDS, LOCK = [], threading.Lock()
STATE = {"refuse": 0}
OFFER = {"data": {"offers": [{"odds": 150, "stake": 1000}]}}


def fake_http(url, body=None, headers=None, timeout=30):
    with LOCK:
        SENDS.append(time.time())
        if STATE["refuse"] > 0:
            STATE["refuse"] -= 1
            return 429, None
    return 200, OFFER


X._http = fake_http
SLIP = {"event": 1, "legs": [{"market": 1, "side": "over", "id": "a", "line": 10.5}, {"market": 2, "side": "over", "id": "b", "line": 5.5}]}

# 1. Eight workers hit a 429 together: after the hold, their asks are spaced GAP apart, not one burst.
reset()
STATE["refuse"] = 8
SENDS.clear()
with ThreadPoolExecutor(max_workers=8) as pool:
    got = list(pool.map(lambda _: X.ask(dict(SLIP), 500), range(8)))
ok(all(g[0] for g in got), "every worker priced once the 429s stopped")
after = sorted(SENDS)[8:]
gaps = [b - a for a, b in zip(after, after[1:])]
ok(min(gaps) >= 0.2, f"after the hold the asks come GAP apart (least gap {min(gaps):.2f} s), not all at once")

# 2. The gap doubles on a 429 and eases back on answers.
reset()
X._answered(429, 0.0)
g1 = X._PACE["gap"]
X._answered(429, 0.0)
ok(X._PACE["gap"] == g1, "a second 429 of the same burst does not double it again")
X._PACE["bumped"] = 0.0
X._answered(429, 0.0)
ok(X._PACE["gap"] == min(X.GAP_MAX, g1 * 2) and g1 >= 0.5, f"a 429 doubles the gap ({g1:g} s, then {X._PACE['gap']:g} s)")
for _ in range(200):
    X._answered(200)
ok(abs(X._PACE["gap"] - X.GAP_MIN) < 1e-9, f"answers bring it back to GAP_MIN ({X.GAP_MIN:g} s)")
for _ in range(30):
    X._PACE["bumped"] = 0.0
    X._answered(429, 0.0)
ok(X._PACE["gap"] == X.GAP_MAX, f"never past GAP_MAX ({X.GAP_MAX:g} s)")

# 3. A Fetch PM (no pace_load) writes no file; a pass does, and the next pass starts from it.
reset()
X._answered(429, 20)
ok(not os.path.exists(X._pace_path()), "a Fetch PM's 429 writes no pace file")
reset()
X.pace_load()
X._answered(429, 20)
j = json.load(open(X._pace_path()))
ok(j["hold"] > time.time() + 15 and j["gap"] >= 0.5, "a pass's 429 writes its hold and gap to the pace file")
hold, gap = j["hold"], j["gap"]
X._HOLD[0] = 0.0
X._PACE.update(gap=X.GAP_MIN, shared=False)
X.pace_load()
ok(abs(X._HOLD[0] - hold) < 1e-6 and X._PACE["gap"] > X.GAP_MIN, "the next pass starts held, at the slower gap")
json.dump({"hold": 0, "gap": 4.0, "at": time.time() - 1800}, open(X._pace_path(), "w"))
X._HOLD[0] = 0.0
X._PACE.update(gap=X.GAP_MIN)
X.pace_load()
ok(X._PACE["gap"] == X.GAP_MIN, "a pace file older than 15 minutes is not read")

# 4. main: 429s at the start (more than the old 4-refusal stop) and the pass still prices every slip.
reset()
X.GAP_MAX = 0.6   # (the real 6 s would make this check minutes long)
X.WORKERS = 4
CANDS = [dict(SLIP, key=f"k{i}", id=f"p{i}", player=f"P{i}", label="x", kind="pair", j=0.4, r=0.2, rough=False,
              legs=[dict(L) for L in SLIP["legs"]]) for i in range(10)]
OUT = []
X.emit = lambda m: OUT.append(m)
X.finish = lambda c, got, a: c.update(ev=0.0)
X._novig_price = lambda c: None


class Box:
    skipped, seconds = 0, 600

    def over(self):
        return False


import book_util  # noqa: E402
book_util.TimeBox = lambda s: Box()

# Stand in for main's front half: run its pass loop on CANDS. The loop is the code after "rows, refused, stop".
src = open(X.__file__).read()
body = src[src.index("    rows, refused, stop, again"):src.index("    if box.skipped:")]
ns = dict(vars(X))
ns.update(cands=CANDS, box=Box(), a=type("A", (), {"stake": 500})(), t0=time.time())
STATE["refuse"] = 4 * 4 + 6  # every worker's four tries on its first slip, and more
SENDS.clear()
err = None
try:
    exec("def _run():\n" + body + "\n    return rows\n", ns)
    rows = ns["_run"]()
except SystemExit as e:
    err, rows = str(e), []
ok(err is None, "no 'refusing' error after the early 429s" + (f" (got: {err[:80]})" if err else ""))
ok(len(rows) == len(CANDS), f"every slip priced, the refused ones asked again at the end ({len(rows)} of {len(CANDS)})")
ok(not any(m.get("why") == "refused" for m in OUT), "no slip left as refused")

# 5. Nothing but 429s past GIVE_UP_S: the pass stops with the error.
reset()
X.GIVE_UP_S = 0.5
ns["GIVE_UP_S"] = 0.5
STATE["refuse"] = 10 ** 6
OUT.clear()
try:
    ns["_run"]()
    err = None
except SystemExit as e:
    err = str(e)
ok(err and "rate-limiting" in err, "only 429s for GIVE_UP_S: the pass stops and says ProphetX is rate-limiting")

print("ALL PX PACE CHECKS PASS" if not fails else f"{len(fails)} FAILED")
sys.exit(1 if fails else 0)
