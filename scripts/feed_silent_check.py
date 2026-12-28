#!/usr/bin/env python3
"""A live feed whose connection stays up and sends nothing more (12-28, Max: "Fix all", on "I'd reconnect a silent feed and
drop its books until it's back"), against the fake Novig and the fake Polymarket (fixtures/). No network, no real key.

  1. Novig, a quiet night: pings and no change for longer than NOVIG_LIVE_QUIET_S. Some markets are asked for, they are as
     held, and no connection is opened again
  2. Novig, silent: prices move and the changes are not sent. Each connection is opened again, by itself where it is not the
     first, and the file has the new prices; until then the markets are out of it
  3. Polymarket, silent: heartbeats go on, the books don't. The same
  4. NOVIG_LIVE_QUIET_S=0, POLY_LIVE_QUIET_S=0: never
  5. "moved" (when a market last changed, ms) in the four feeds' status files
Expected final line: "ALL FEED SILENT CHECKS PASS"
"""
import base64
import json
import os
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path[:0] = [os.path.join(HERE, "fixtures"), SKILL]
from cryptography.hazmat.primitives import serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ed25519  # noqa: E402
from fake_novig import FakeNovig  # noqa: E402
from fake_polymarket import FakePoly  # noqa: E402

fails, runs = 0, []
QUIET = 4.0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what, flush=True)
    fails += 0 if c else 1


def wait(cond, secs, step=0.1):
    end = time.time() + secs
    while time.time() < end:
        try:
            v = cond()
            if v:
                return v
        except (OSError, ValueError, KeyError, IndexError, TypeError):
            pass
        time.sleep(step)
    return None


V = json.load(open(os.path.join(HERE, "fixtures", "novig_signing_vectors.json")))["keypairs"]["ed25519-test-1"]
KID = "11111111-2222-3333-4444-555555555555"
START = int((time.time() + 3 * 3600) * 1000)


def nv_market(i, typ):
    mid = f"NBA-{typ}-{i:03d}"
    return {"marketId": mid, "description": f"Player {i} {i % 30 + 0.5} {typ}", "eventId": "E1", "marketType": typ, "strike": str(i % 30 + 0.5),
            "status": "OPEN", "startsTs": START, "fee": {"preGame": {"coefficient": "0.03"}}, "volume": 0, "openInterest": 0,
            "outcomes": [{"outcomeId": mid + s, "name": f"{n} {i % 30 + 0.5}", "status": "TBD", "bid": {"price": p, "qty": 100}}
                         for s, n, p in (("-o", "Over", "0.48"), ("-u", "Under", "0.50"))]}


class Feed:
    """One feed as server.js runs it, on its fake, in its own folder."""

    def __init__(self, script, name, env):
        self.d, self.name = tempfile.mkdtemp(prefix="silent-"), name
        e = dict(os.environ, NOVIG_LIVE_DIR=self.d, PYTHONUNBUFFERED="1", **env)
        for k in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "ALL_PROXY", "all_proxy"):
            e.pop(k, None)
        self.p = subprocess.Popen([sys.executable, os.path.join(SKILL, script), "--stream"], env=e, stderr=open(os.path.join(self.d, "log"), "w"))
        runs.append(self)

    def j(self):
        return json.load(open(os.path.join(self.d, f"{self.name}.json")))

    def status(self):
        return json.load(open(os.path.join(self.d, f"{self.name}_status.json")))

    def log(self):
        return open(os.path.join(self.d, "log")).read()

    def end(self):
        self.p.terminate()
        try:
            self.p.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.p.kill()


def novig_feed(quiet):
    slate = {"NBA": [nv_market(i, t) for t in ("POINTS", "REBOUNDS") for i in range(70)]}   # 140 markets, 70 a connection
    fake = FakeNovig(slate, KID, V["public_key_spki_pem"], cap=70, burst=4000, rate=2000, ping_s=0.5)
    port = fake.start()
    return fake, Feed("novig_live.py", "novig_live", dict(
        NOVIG_HOST=f"http://127.0.0.1:{port}", NOVIG_READ_KEY_ID=KID, NOVIG_READ_KEY=V["private_key_pkcs8_pem"], NOVIG_STREAM_LEAGUES="NBA",
        NOVIG_STREAM_REFRESH_S="2", NOVIG_STREAM_CONNS="2", NOVIG_LIVE_QUIET_S=str(quiet)))


def unsent(fake, mids, price):
    """These markets move and nobody is told: what a silent connection looks like from here."""
    with fake.lock:
        for m in mids:
            fake._set(m, m + "-o", price, 100)
            fake.seq[m] = fake.seq.get(m, 0) + 1


def poly_feed(quiet):
    k = ed25519.Ed25519PrivateKey.generate()
    raw = k.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption()) + \
        k.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    ms = [{"slug": f"nba-p{i}-pts-{ln}", "sportsMarketType": "basketball_player_points", "closed": False, "active": True, "status": "MARKET_STATUS_OPEN",
           "comboEnabled": True, "line": ln, "metadata": {"playerName": f"Player {i}", "teamId": 1}} for i in range(30) for ln in (10, 15, 20)]
    ev = {"nba": [{"slug": "nba-lal-bos", "startTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(START / 1000)), "markets": ms,
                   "teams": [{"id": 1, "abbreviation": "LAL", "name": "Lakers"}, {"id": 2, "abbreviation": "BOS", "name": "Celtics"}]}]}
    fake = FakePoly(ev, "test-key", k.public_key(), beat_s=0.3)
    port = fake.start()
    return fake, Feed("poly_live.py", "polymarket_live", dict(
        POLYMARKET_GATEWAY=f"http://127.0.0.1:{port}", POLY_WS_URL=f"ws://127.0.0.1:{port}/v1/ws/markets", POLYMARKET_KEY_ID="test-key",
        POLYMARKET_SECRET_KEY=base64.b64encode(raw).decode(), POLY_LIVE_LEAGUES="nba", POLY_LIVE_ALL="1", POLY_LIVE_REFRESH_S="3", POLY_LIVE_PING_S="1",
        POLY_LIVE_RETRY_S="1", POLY_LIVE_SUB_GAP_S="0.01", POLY_LIVE_QUIET_S=str(quiet)))


try:
    fn, N = novig_feed(QUIET)
    fn0, N0 = novig_feed(0)
    fp, Q = poly_feed(QUIET)
    fp0, Q0 = poly_feed(0)
    talk = threading.Event()

    def talker():   # Polymarket's markets moving, till they stop
        n = 0
        while not talk.is_set():
            n += 1
            for f in (fp, fp0):
                f.book("nba-p0-pts-10", [(0.40 + 0.01 * (n % 3), 100)], [(0.50, 50)])
            time.sleep(0.3)
    threading.Thread(target=talker, daemon=True).start()
    up = all(wait(lambda r=r, n=n: r.j()["state"] == "live" and len(r.j()["m"]) == n, 40) for r, n in ((N, 140), (N0, 140), (Q, 90), (Q0, 90)))
    ok(up, "the feeds come up: Novig's 140 markets on two connections, Polymarket's 90 on one")

    # ----------------------------------------------------------------------------------- 1. a quiet night
    asked = fn.stats["snapshot"]
    time.sleep(QUIET * 2.5)
    ok(fn.stats["connections"] == 2 and N.j()["state"] == "live" and len(N.j()["m"]) == 140 and fn.stats["pongs"] > 5,
       f"Novig, pings and no change for {QUIET * 2.5:.0f} s with none missed: still up, all served ({fn.stats['connections']} connections made)")
    ok(fn.stats["snapshot"] - asked >= 2, f"... because it asked for some of each connection's books and they were as held ({fn.stats['snapshot'] - asked} asks)")
    ok(fp.stats["connections"] == 1 and Q.j()["state"] == "live", "Polymarket, one market of 90 still moving: still up")

    # ----------------------------------------------------------------------------------- 2. Novig silent
    with fn.lock:
        a, b = [sorted(c["subs"]) for c in fn.conns]
    unsent(fn, b, "0.31")
    unsent(fn0, [m["marketId"] for m in fn0.markets["NBA"]], "0.31")
    t, first = time.time(), N.j()["up"]
    while time.time() - t < 25:
        j = N.j()
        if j["m"].get(b[0], [0, {}])[1].get(b[0] + "-o", [""])[0] == "0.31" and len(j["m"]) == 140:
            break
        time.sleep(0.1)
    ok(N.j()["m"][b[0]][1][b[0] + "-o"][0] == "0.31", f"Novig's second connection silent while its prices moved: opened again, the file has today's price ({time.time() - t:.0f} s)")
    ok(N.j()["up"] == first and fn.stats["connections"] == 3, "... and the first was not closed for it")
    ok("connection 2 has gone silent" in N.log(), "... and the log says so")
    unsent(fn, a, "0.33")
    ok(bool(wait(lambda: N.j()["m"][a[0]][1][a[0] + "-o"][0] == "0.33" and len(N.j()["m"]) == 140, 40)), "the first connection silent: the feed made again, today's price")
    ok("silent" in N.log() and N.j()["up"] != first, "... from a new connection")
    old = N0.j()
    ok(old["state"] == "live" and old["m"][b[0]][1][b[0] + "-o"][0] == "0.48" and fn0.stats["connections"] == 2,
       "NOVIG_LIVE_QUIET_S=0: the old price still served as live (what every silent feed did until 12-28)")

    # ----------------------------------------------------------------------------------- 3. Polymarket silent
    n0 = fp.stats["connections"]
    talk.set()
    time.sleep(0.5)
    for f in (fp, fp0):
        with f.lock:
            for s in list(f.books):
                f.books[s] = {"bids": [(0.31, 100)], "offers": [(0.35, 50)], "state": "MARKET_STATE_OPEN"}
    out = wait(lambda: len(Q.j()["m"]) == 0, 15, 0.05)
    ok(bool(out), "Polymarket's books stopped, its heartbeats going on: its books are out of the file")
    ok(bool(wait(lambda: Q.j()["m"]["nba-p5-pts-15"][:2] == [0.31, 0.35], 15)) and fp.stats["connections"] > n0, "... and back from a new connection, at today's price")
    ok("no market's book from Polymarket" in Q.log(), "... and the log says why")
    ok(Q0.j()["state"] == "live" and Q0.j()["m"]["nba-p5-pts-15"][:2] == [0.45, 0.5] and fp0.stats["connections"] == 1,
       "POLY_LIVE_QUIET_S=0: the old price still served as live")

    # ----------------------------------------------------------------------------------- 5. moved
    m0 = N0.status()["moved"]
    fn0.bid(a[0], a[0] + "-o", "0.40")
    fn0.bid(a[0], a[0] + "-o", "0.41")
    got = wait(lambda: N0.status()["moved"], 5)
    ok(m0 is None and got and abs(got - time.time() * 1000) < 6000, f"Novig's status file: moved, none till a change came, then its time ({m0}, {got})")
    ok(abs((Q.status()["moved"] or 0) - time.time() * 1000) < 30000, "Polymarket's")
finally:
    for r in runs:
        r.end()

os.environ["NOVIG_LIVE_DIR"] = D = tempfile.mkdtemp(prefix="silent-")
import kalshi_live as KL  # noqa: E402
import px_live as PX  # noqa: E402
f = PX.Feed(D)
f.write_live()
was = json.load(open(os.path.join(D, "prophetx_live_status.json")))["moved"]
f.message({"info": {}})
f.write_live()
got = json.load(open(os.path.join(D, "prophetx_live_status.json")))["moved"]
ok(was is None and abs(got - time.time() * 1000) < 5000, "ProphetX's")


class Sock:
    def __init__(self):
        self.said = [{"type": "subscribed", "msg": {"channel": "orderbook_delta", "sid": 1}},
                     {"type": "orderbook_snapshot", "sid": 1, "seq": 1, "msg": {"market_ticker": "KX", "yes_dollars_fp": [], "no_dollars_fp": []}}]

    def recv(self, timeout=None):
        if not self.said:
            raise KL.Closed("done")
        return json.dumps(self.said.pop(0))


k = KL.Feed("k", None, D)
k.write_live()
was = json.load(open(os.path.join(D, "kalshi_live_status.json")))["moved"]
k.conns[0].reader(Sock())
k.write_live()
got = json.load(open(os.path.join(D, "kalshi_live_status.json")))["moved"]
ok(was is None and got and abs(got - time.time() * 1000) < 5000, "Kalshi's")

print("ALL FEED SILENT CHECKS PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
