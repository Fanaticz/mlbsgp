#!/usr/bin/env python3
"""Novig's keyless quote limit, kept for the whole server (novig.gate; docs.novig.com: a burst of 10 per IP, then
1 a second): 3 processes asking at once get 10 at once between them, then 1 a second, never more in any window;
a 429 holds everyone for its Retry-After; a rescan goes ahead of a running pass's 8 workers. No network: gate() alone is timed. Expected final line:
"ALL NOVIG GATE CHECKS PASS"
"""
import multiprocessing as mp, os, sys, tempfile, time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".claude", "skills", "nba-sgp-fv"))


def asker(d, n, q, start):
    os.environ["NBA_DATA_DIR"] = d
    import novig
    while time.time() < start:
        time.sleep(0.005)
    for _ in range(n):
        novig.gate()
        q.put(time.time())


def passer(d, workers, until, q):
    """A pass: `workers` threads asking one quote after another until `until`, each quote 3 s in the answering."""
    import threading
    os.environ.update(NBA_DATA_DIR=d, NV_HOLD_FILE=os.path.join(d, "no-hold"))
    import novig

    def work():
        while time.time() < until:
            novig.gate()
            q.put(time.time())
            time.sleep(3.0)
    ts = [threading.Thread(target=work) for _ in range(workers)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()


def times(d, procs, each):
    q, start = mp.Queue(), time.time() + 0.5
    ps = [mp.Process(target=asker, args=(d, each, q, start)) for _ in range(procs)]
    for p in ps:
        p.start()
    out = sorted(q.get(timeout=120) for _ in range(procs * each))
    for p in ps:
        p.join()
    return [t - out[0] for t in out]


fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


def worst(ts):
    """The most asks in any window, less what the limit allows there (10 + 1 a second): > 0 is over."""
    over = -99.0
    for i in range(len(ts)):
        for j in range(i, len(ts)):
            over = max(over, (j - i + 1) - (10 + (ts[j] - ts[i]) * 1.0))
    return over


if __name__ == "__main__":
    d = tempfile.mkdtemp(prefix="nvgate-")
    ts = times(d, 3, 6)   # 18 asks from 3 processes at once
    ok(sum(1 for t in ts if t < 0.3) == 10, f"the first 10 go at once: {sum(1 for t in ts if t < 0.3)}")
    ok(worst(ts) <= 0.15, f"never over 10 + 1 a second in any window, across processes (worst {worst(ts):+.2f})")
    ok(7.0 <= ts[-1] <= 9.5, f"the other 8 at 1 a second: the last at {ts[-1]:.1f}s")
    ok(min(b - a for a, b in zip(ts[10:], ts[11:])) >= 0.85, "after the burst, 1 a second")

    # idle: the bucket fills again
    time.sleep(4)
    ts2 = times(d, 1, 4)
    ok(ts2[-1] < 0.3, f"after 4+ s idle, 4 go at once ({ts2[-1]:.2f}s)")

    # a 429: everyone holds for its Retry-After
    os.environ["NBA_DATA_DIR"] = d
    import novig
    time.sleep(10.5)   # full again
    novig.gate(hit=3.0)
    t0 = time.time(); novig.gate(); held = time.time() - t0
    ok(2.6 <= held <= 3.6, f"after a 429 with Retry-After 3, the next ask waits for it ({held:.1f}s)")

    # a rescan beside a running pass (Max, 12-29: "Rescan really slow"): ahead of its 8 workers, and never over the limit
    d2 = tempfile.mkdtemp(prefix="nvgate-")
    os.environ["NBA_DATA_DIR"] = d2
    q, until = mp.Queue(), time.time() + 26
    p = mp.Process(target=passer, args=(d2, 8, until, q))
    p.start()
    time.sleep(14)   # (its burst spent: the pass is at 1 a second)
    waits, asks = [], []
    for _ in range(4):
        t0 = time.time(); novig.gate(); asks.append(time.time()); waits.append(asks[-1] - t0)
        time.sleep(1.5)
    p.join()
    while True:
        try:
            asks.append(q.get(timeout=0.5))
        except Exception:  # noqa: BLE001  (empty)
            break
    asks.sort()
    ok(max(waits) <= 1.5, f"a rescan beside a pass waits about a second at most ({', '.join(f'{w:.1f}' for w in waits)}s)")
    ok(worst(asks) <= 0.15, f"the two together never over the limit (worst {worst(asks):+.2f})")
    span = until - asks[0]
    got = sum(1 for t in asks if t <= until)
    ok(got >= 10 + span - 3, f"and none of it goes unused: {got} asks in {span:.0f}s")

    # no file to share: this process alone, the same limit
    os.environ["NBA_DATA_DIR"] = "/nonexistent-dir-for-test"
    import importlib
    novig._gate_path = lambda: "/nonexistent-dir-for-test/x/bucket.json"
    novig._GATE["mem"] = {"t": novig.NV_BURST, "at": 0.0}
    t0 = time.time()
    for _ in range(12):
        novig.gate()
    took = time.time() - t0
    ok(1.6 <= took <= 2.6, f"no shared file: still 10, then 1 a second ({took:.1f}s for 12)")

    print(f"{fails} NOVIG GATE CHECK(S) FAILED" if fails else "ALL NOVIG GATE CHECKS PASS")
    sys.exit(1 if fails else 0)
