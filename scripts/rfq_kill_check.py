#!/usr/bin/env python3
"""A pass killed by server.js (SIGTERM: Stop, the pass's time limit, a bet's timeout) closes the requests for quote
it has open before it exits: scan_kalshi.on_term and scan_polymarket.on_term. Before, Python's default for SIGTERM
exited at once, the `finally` that closes each one never ran, and the open requests piled up toward Kalshi's limit.
The API calls are stand-ins: no network, no key. Expected final line: "ALL RFQ KILL CHECKS PASS"
"""
import os, signal, subprocess, sys, time

SKILL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv")


def child(book):
    sys.path.insert(0, SKILL)
    import concurrent.futures as cf
    if book == "kalshi":
        import scan_kalshi as M
        new, path, closed = (lambda n: {"id": n}), "/communications/rfqs", "/communications/rfqs/"
    else:
        import scan_polymarket as M
        new, path, closed = (lambda n: {"rfqId": n}), "/v1/rfqs", "/v1/rfqs/"
        M.K._call = lambda m, p, *a, **k: (print("CLOSED kalshi " + p.rsplit("/", 1)[1], flush=True), (200, {}))[1]
        M.K.OPEN_RFQS.add("k-9")   # a Kalshi request the Polymarket pass opened for the same slip
    made = iter(["r-1", "r-2", "r-3"])
    def fake(method, p, *a, **k):
        if method == "POST":
            return 201, new(next(made))
        print("CLOSED " + p.rsplit("/", 1)[1], flush=True)
        return 200, {}
    M._call = fake
    for _ in range(3):
        M.call("POST", path, {})
    M.call("DELETE", closed + "r-1")   # closed in the usual way: not closed again on the kill
    signal.signal(signal.SIGTERM, M.on_term)
    print("READY", flush=True)
    with cf.ThreadPoolExecutor(2) as pool:   # workers asleep in a pass, as pool.map in main()
        list(pool.map(lambda _: time.sleep(30), range(4)))
    print("NOT KILLED", flush=True)


fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "child":
        child(sys.argv[2])
        sys.exit(0)
    for book in ("kalshi", "polymarket"):
        p = subprocess.Popen([sys.executable, __file__, "child", book], stdout=subprocess.PIPE, text=True)
        first = [p.stdout.readline().strip() for _ in range(2)]
        t = time.time()
        p.send_signal(signal.SIGTERM)
        out = p.stdout.read().split()
        p.wait(timeout=20)
        closed = sorted(x for x in " ".join(out).replace("CLOSED kalshi ", "CLOSED k:").split("CLOSED ") if x)
        ok(first == ["CLOSED r-1", "READY"], f"{book}: the stand-in pass is up ({first})")
        want = sorted(["r-2", "r-3"] + (["k:k-9"] if book == "polymarket" else []))
        ok(sorted(x.strip() for x in closed) == want, f"{book}: the kill closes the open requests {want} and no other ({[x.strip() for x in closed]})")
        ok(p.returncode == 143 and time.time() - t < 10, f"{book}: and exits (code {p.returncode}) without waiting for the pass")
    print(f"{fails} RFQ KILL CHECK(S) FAILED" if fails else "ALL RFQ KILL CHECKS PASS")
    sys.exit(1 if fails else 0)
