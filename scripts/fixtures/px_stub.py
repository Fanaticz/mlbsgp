#!/usr/bin/env python3
# A stand-in for scan_prophetx.py (PYTHON=this file), for scripts/px_stale_check.js. A pass asks the slips listed in
# STUB_PX_KEYS (a file, one key a line), ordered as the real script orders them with --asked (asked longest ago first,
# stable), says the whole list in its start event, and prices STUB_PX_N of them (default all) STUB_PX_SECS apart. It
# then waits a minute when it priced fewer than all (a pass to be stopped), else says done. Each pass's order is
# appended to STUB_LOG as one JSON line. Anything else gets {}.
import json, os, sys, time

script, args = os.path.basename(sys.argv[1] if len(sys.argv) > 1 else ""), sys.argv[2:]
if script != "scan_prophetx.py" or "--json" not in args:
    print("{}")
    sys.exit(0)
keys = [k.strip() for k in open(os.environ["STUB_PX_KEYS"]) if k.strip()]
if "--asked" in args:
    last = json.load(open(args[args.index("--asked") + 1]))
    keys = sorted(keys, key=lambda k: float(last.get(k, 0) or 0))
with open(os.environ["STUB_LOG"], "a") as f:
    f.write(json.dumps(keys) + "\n")
print(json.dumps({"type": "start", "total": len(keys), "players": len(keys), "league": "pxnba", "data": "2026-12-04", "at": time.time(), "keys": keys}), flush=True)
n = int(os.environ.get("STUB_PX_N") or len(keys))
starts = int(time.time() * 1000) + 6 * 3600 * 1000
for k in keys[:n]:
    time.sleep(float(os.environ.get("STUB_PX_SECS") or 0.05))
    print(json.dumps({"type": "row", "key": k, "player": "Player " + k, "id": k, "label": "12+ PTS · 6+ REB", "event": "e1",
                      "starts": starts, "slip_x": 3.0, "fair_x": 2.8, "ev": 0.07, "j": 0.357, "at": time.time(),
                      "legs": [{"id": k + "a", "stat": "pts", "line": 11.5, "side": "over"}, {"id": k + "b", "stat": "reb", "line": 5.5, "side": "over"}]}), flush=True)
if n < len(keys):
    time.sleep(60)
print(json.dumps({"type": "done", "quoted": len(keys), "priced": n, "seconds": 1, "at": time.time()}), flush=True)
