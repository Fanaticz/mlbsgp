#!/usr/bin/env python3
"""Novig's prices reused until they expire (novig.parlay, _cache; Novig, 12-10: "reuse a price until it expires
instead of asking again"). No network: keepalive.urlopen is a stand-in that counts asks. The same legs in any order
asked twice inside the expiry: one ask. Past the expiry (less the margin): asked again. Another process reads the same
file. NOVIG_QUOTE_CACHE=0: every ask goes out. Expected final line: "ALL NOVIG CACHE CHECKS PASS"
"""
import io, json, multiprocessing as mp, os, sys, tempfile, time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".claude", "skills", "nba-sgp-fv"))
fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


def stub(novig, life_ms, price="0.25"):
    asks = []

    class R(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def urlopen(req, timeout=60):
        asks.append(json.loads(req.data)["outcomeIds"])
        now = int(time.time() * 1000)
        return R(json.dumps({"price": price, "expiresAt": now + life_ms, "serverNow": now}).encode())
    novig.keepalive.urlopen = urlopen
    novig.gate = lambda hit=0.0: None
    return asks


def other(d, q):
    os.environ["NBA_DATA_DIR"] = d
    import novig
    asks = stub(novig, 30000, "0.99")
    q.put((novig.parlay(["b", "a"]), len(asks)))


def main():
    d = tempfile.mkdtemp()
    os.environ["NBA_DATA_DIR"] = d
    import novig
    asks = stub(novig, 30000)
    p1 = novig.parlay(["a", "b"])
    p2 = novig.parlay(["b", "a"])
    ok(p1 == (0.25, None) and p2 == (0.25, None), "the price is returned both times")
    ok(len(asks) == 1, f"the same legs in another order inside the expiry: asked once ({len(asks)})")
    ok(novig.CACHE_STATS == {"reused": 1, "asked": 1}, f"counted: {novig.CACHE_STATS}")
    ok(novig.EXPIRES.get("b,a"), "the reused price carries its expiry for the alerts")
    novig.parlay(["a", "c"])
    ok(len(asks) == 2, "other legs: asked")
    q = mp.Queue()
    pr = mp.Process(target=other, args=(d, q))
    pr.start()
    got, n = q.get(timeout=30)
    pr.join()
    ok(got == (0.25, None) and n == 0, f"another process reuses the price from the file ({got}, {n} asks)")
    asks2 = stub(novig, 800)   # expires inside the 1 s margin: never reused
    novig.parlay(["x", "y"])
    novig.parlay(["x", "y"])
    ok(len(asks2) == 2, f"a price within the margin of its expiry is asked again ({len(asks2)})")
    asks3 = stub(novig, 1500)
    novig.parlay(["p", "q"])
    time.sleep(0.7)
    novig.parlay(["p", "q"])
    ok(len(asks3) == 2, "past its expiry less the margin: asked again")
    st = json.load(open(os.path.join(d, "novig_quote_cache.json")))
    # (not x,y: it lasts 0.8 s, so on a slow machine the last price kept has dropped it as expired)
    ok("a,b" in st and "p,q" in st, "kept under the legs sorted")
    novig.CACHE_ON = False
    asks4 = stub(novig, 30000)
    novig.parlay(["m", "n"])
    novig.parlay(["m", "n"])
    ok(len(asks4) == 2, "NOVIG_QUOTE_CACHE=0: every ask goes out")
    print("ALL NOVIG CACHE CHECKS PASS" if not fails else f"{fails} NOVIG CACHE CHECK(S) FAILED")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
