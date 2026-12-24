#!/usr/bin/env python3
"""Novig's live feed on two connections (novig_live.py, NOVIG_STREAM_CONNS; Max, 12-20: "Build the second connection
now"), against the fake Novig (fixtures/fake_novig.py). No network, no real key.

  1. two connections watch twice one connection's cap: no connection over its own cap, no refusal, the boards'
     files as before (one novig_live.json), a price change on the second connection's market shows
  2. the second connection dropped: the first stays up, the second comes back by itself with its markets
  3. Novig counting the cap across the key's connections (not what its docs say): the feed says so and goes on with one
  4. Novig refusing a second connection: the feed is live on one, and says so
  5. NOVIG_STREAM_CONNS=1: one connection, as before
Expected final line: "ALL NOVIG CONNECTIONS CHECKS PASS"
"""
import json
import os
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SKILL)
sys.path.insert(0, os.path.join(HERE, "fixtures"))
from fake_novig import FakeNovig  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what, flush=True)
    fails += 0 if c else 1


def wait(cond, secs, step=0.2):
    end = time.time() + secs
    while time.time() < end:
        try:
            v = cond()
            if v:
                return v
        except (OSError, ValueError, KeyError, IndexError):
            pass
        time.sleep(step)
    return None


V = json.load(open(os.path.join(HERE, "fixtures", "novig_signing_vectors.json")))
PEM = V["keypairs"]["ed25519-test-1"]["private_key_pkcs8_pem"]
PUB = V["keypairs"]["ed25519-test-1"]["public_key_spki_pem"]
KID = "11111111-2222-3333-4444-555555555555"
START = int((time.time() + 3 * 3600) * 1000)


def market(i, lg, t, ev):
    mid = f"{lg}-{t}-{i:03d}"
    return {"marketId": mid, "description": f"Player {i} {i % 30 + 0.5} {t}", "eventId": ev, "marketType": t,
            "strike": str(i % 30 + 0.5), "status": "OPEN", "startsTs": START, "fee": {"preGame": {"coefficient": "0.03"}},
            "outcomes": [{"outcomeId": mid + "-o", "name": f"Over {i % 30 + 0.5}", "status": "TBD", "bid": {"price": "0.48", "qty": 100}},
                         {"outcomeId": mid + "-u", "name": f"Under {i % 30 + 0.5}", "status": "TBD", "bid": {"price": "0.50", "qty": 100}}],
            "volume": 0, "openInterest": 0}


def slate():   # 240 markets: 60 + 40 + 20 NBA, 70 + 50 NHL. One connection's cap is 120: the NBA alone fills it.
    return {"NBA": [market(i, "NBA", "POINTS", "E1") for i in range(60)] + [market(i, "NBA", "REBOUNDS", "E1") for i in range(40)]
            + [market(i, "NBA", "ASSISTS", "E2") for i in range(20)],
            "NHL": [market(i, "NHL", "PLAYER_GOALS", "H1") for i in range(70)] + [market(i, "NHL", "SHOTS_ON_GOAL", "H1") for i in range(50)]}


class Run:
    def __init__(self, conns="2", **fake_kw):
        self.fake = FakeNovig(slate(), KID, PUB, cap=120, burst=4000, rate=2000, ping_s=1.0, **fake_kw)
        port = self.fake.start()
        self.d = tempfile.mkdtemp(prefix="nvconns-")
        env = dict(os.environ, NOVIG_HOST=f"http://127.0.0.1:{port}", NOVIG_LIVE_DIR=self.d, NOVIG_READ_KEY_ID=KID, NOVIG_READ_KEY=PEM,
                   NOVIG_STREAM_LEAGUES="NBA,NHL", NOVIG_STREAM_REFRESH_S="2", NOVIG_STREAM_CHUNK="50", PYTHONUNBUFFERED="1",
                   NOVIG_STREAM_CONNS=conns)
        for k in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "NOVIG_STREAM_CAP"):
            env.pop(k, None)
        self.logp = os.path.join(self.d, "feed.log")
        self.p = subprocess.Popen([sys.executable, os.path.join(SKILL, "novig_live.py"), "--stream"], env=env, stderr=open(self.logp, "w"))

    def status(self):
        return json.load(open(os.path.join(self.d, "novig_live_status.json")))

    def live(self):
        return json.load(open(os.path.join(self.d, "novig_live.json")))

    def log(self):
        return open(self.logp).read()

    def end(self):
        self.p.terminate()
        try:
            self.p.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.p.kill()


runs = []
try:
    # ------------------------------------------------------------------------------------------- 1. two connections
    R = Run()
    runs.append(R)
    st = wait(lambda: R.status()["state"] == "live" and R.status().get("live", 0) >= 240 and R.status(), 60)
    ok(bool(st), f"the feed comes up live on two connections ({(st or {}).get('live')} markets)")
    st = R.status()
    ok(st.get("conns") == 2 and st.get("room") == 240, f"the status file: 2 connections, room for 240 ({st.get('conns')}, {st.get('room')})")
    ok(st.get("watched") == 240, f"all 240 markets watched, twice one connection's 120 ({st.get('watched')})")
    ok(st.get("cover") == {"NBA": ["ASSISTS", "POINTS", "REBOUNDS"], "NHL": ["PLAYER_GOALS", "SHOTS_ON_GOAL"]} and not st.get("past"),
       f"every group whole across the two, nothing past the cap ({st.get('cover')}; past {st.get('past')})")
    with R.fake.lock:
        sizes = [len(c["subs"]) for c in R.fake.conns]
        both = set.intersection(*[c["subs"] for c in R.fake.conns]) if len(R.fake.conns) == 2 else None
        second = sorted(R.fake.conns[1]["subs"]) if len(R.fake.conns) == 2 else []
    ok(len(sizes) == 2 and max(sizes) <= 120 and sum(sizes) == 240, f"no connection over its own cap of 120 ({sizes})")
    ok(both == set(), "no market on both connections")
    ok(not R.fake.stats["refused"], f"Novig refused nothing ({R.fake.stats['refused']})")
    ok("connection 2 open: 120 markets each, 240 in all" in R.log(), "the log says the second connection is open, and the room")
    ok("past the" not in R.log(), "... and nothing is said to be past the cap")
    m2 = second[0]
    R.fake.bid(m2, m2 + "-o", "0.63", 250)
    seen = wait(lambda: R.live()["m"][m2][1][m2 + "-o"][0] == "0.63", 6, 0.1)
    ok(bool(seen), f"a price change on a market of the second connection shows in the one file ({m2})")
    m1 = sorted(R.fake.conns[0]["subs"])[0]
    R.fake.bid(m1, m1 + "-o", "0.37", 250)
    ok(bool(wait(lambda: R.live()["m"][m1][1][m1 + "-o"][0] == "0.37", 6, 0.1)), "... and one on the first")

    # ------------------------------------------------------------------------------------------- 2. the second dropped
    n0 = R.fake.stats["connections"]
    up0 = R.status().get("up")
    R.fake.drop(only=1)
    back = wait(lambda: R.fake.stats["connections"] == n0 + 1 and R.status().get("conns") == 2 and R.status().get("live", 0) >= 240, 40)
    ok(bool(back), f"the second connection dropped: it comes back by itself with its markets ({R.status().get('live')} live)")
    ok(R.status().get("up") == up0 and R.fake.stats["connections"] == n0 + 1, "... and the first was never closed for it")
    ok("connection 2 ended" in R.log(), "... the log says it ended")
    def held():
        with R.fake.lock:
            return [len(c["subs"]) for c in R.fake.conns]
    # (the feed's status file can still be the one from before the drop: the new connection's own markets are waited for)
    wait(lambda: sum(held()) == 240, 20)
    sizes = held()
    ok(max(sizes) <= 120 and sum(sizes) == 240, f"... each connection still under its cap ({sizes})")
    R.end()

    # ------------------------------------------------------------------------------------------- 3. the cap across the key
    R = Run(key_cap=120)
    runs.append(R)
    st = wait(lambda: R.status()["state"] == "live" and R.status().get("conns") == 1 and "One connection from here on" in R.log() and R.status(), 60)
    ok(bool(st), "Novig counting the cap across connections: the feed says so and goes on with one")
    done = wait(lambda: R.status().get("live") == 120 and R.status().get("room") == 120, 30)
    ok(bool(done), f"... 120 markets live, the room back at 120 ({R.status().get('live')}, {R.status().get('room')})")
    n = R.fake.stats["refused"].count("SUBSCRIPTION_LIMIT_EXCEEDED")
    time.sleep(6)
    ok(R.fake.stats["refused"].count("SUBSCRIPTION_LIMIT_EXCEEDED") == n == 1 and len(R.fake.conns) == 1,
       f"... refused once, and not asked again ({R.fake.stats['refused']})")
    R.end()

    # ------------------------------------------------------------------------------------------- 4. no second connection
    R = Run(max_conns=1)
    runs.append(R)
    st = wait(lambda: R.status()["state"] == "live" and R.status().get("live") == 120 and R.status(), 60)
    ok(bool(st) and st.get("conns") == 1 and st.get("room") == 120, f"Novig refusing a second connection: live on one ({(st or {}).get('live')} markets)")
    ok("connection 2 did not open" in R.log(), "... and the log says so")
    R.end()

    # ------------------------------------------------------------------------------------------- 5. one asked for
    R = Run(conns="1")
    runs.append(R)
    st = wait(lambda: R.status()["state"] == "live" and R.status().get("live") == 120 and R.status(), 60)
    time.sleep(3)
    ok(bool(st) and R.fake.stats["connections"] == 1 and R.status().get("conns") == 1, "NOVIG_STREAM_CONNS=1: one connection, as before")
finally:
    for r in runs:
        r.end()

print("ALL NOVIG CONNECTIONS CHECKS PASS" if not fails else f"{fails} CHECK(S) FAILED")
sys.exit(1 if fails else 0)
