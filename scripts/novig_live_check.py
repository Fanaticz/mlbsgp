#!/usr/bin/env python3
"""Novig's live feed (novig_live.py) and its readers (novig.catalog, live_where, moved_since), against a fake Novig
(fixtures/fake_novig.py) on this machine. No network, no real key: the signing key is Novig's published test key.

  1. the NOVIG-V3 signer gives every one of Novig's 30 test vectors' strings, and their Ed25519 signatures exactly
  2. the feed comes up: signed upgrade, limits read, whole (league, type) groups up to the cap, the stream bucket
     never overdrawn (the fake refuses as Novig would, and the check counts refusals)
  3. catalog() answers from the feed with no catalog request, and a price change shows within a second or two
  4. a type the feed doesn't cover, or a query it can't answer, goes to the catalog as before
  5. a missed message (a seq gap) is mended with a snapshot; a market that closes leaves; Pings are answered
  6. a dropped connection comes back by itself; a market the websocket doesn't know is left out, not retried
  7. moved_since: a leg that moved says so, one that didn't says not; the asked file round-trips (scan.py)
  8. a wrong key is refused and said so; when the feed stops, readers go back to the catalog within NOVIG_LIVE_MAX_AGE_S
Expected final line: "ALL NOVIG LIVE CHECKS PASS"
"""
import base64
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
        except (OSError, ValueError, KeyError):
            pass
        time.sleep(step)
    return None


# ------------------------------------------------------------------------------------------------ 1. the signer
import novig_live  # noqa: E402

V = json.load(open(os.path.join(HERE, "fixtures", "novig_signing_vectors.json")))
keys = {k: novig_live.load_key(v["private_key_pkcs8_pem"]) for k, v in V["keypairs"].items()}
bad_str, bad_sig = [], []
for v in V["vectors"]:
    i = v["input"]
    s = novig_live.string_to_sign(i["timestamp"], i["method"], i["path"], i["query"], i["body"])
    if s != v["string_to_sign"]:
        bad_str.append(v["id"])
    if v["algorithm"] == "ed25519":
        if novig_live.sign(keys[v["keypair_id"]], s) != v["signature"]:
            bad_sig.append(v["id"])
    else:   # P-256 is randomised: ours must verify with the published public key
        from cryptography.hazmat.primitives.serialization import load_pem_public_key
        from cryptography.hazmat.primitives.asymmetric import ec
        from cryptography.hazmat.primitives import hashes
        import base64
        pub = load_pem_public_key(V["keypairs"][v["keypair_id"]]["public_key_spki_pem"].encode())
        try:
            pub.verify(base64.b64decode(novig_live.sign(keys[v["keypair_id"]], s)), s.encode(), ec.ECDSA(hashes.SHA256()))
        except Exception:  # noqa: BLE001
            bad_sig.append(v["id"])
ok(not bad_str, f"all {len(V['vectors'])} of Novig's test vectors give their string to sign" + (f" (not: {bad_str})" if bad_str else ""))
ok(not bad_sig, "Ed25519 signatures match Novig's exactly; P-256 ones verify" + (f" (not: {bad_sig})" if bad_sig else ""))
pem = V["keypairs"]["ed25519-test-1"]["private_key_pkcs8_pem"]
ok(novig_live.load_key(base64.b64encode(pem.encode()).decode()) is not None and novig_live.load_key(pem.replace("\n", "\\n")) is not None,
   "the key loads from a PEM, a one-line base64 PEM, or a PEM with \\n for newlines")

# ------------------------------------------------------------------------------------------------ the fake
from fake_novig import FakeNovig  # noqa: E402

START = int((time.time() + 3 * 3600) * 1000)


def market(i, lg, t, ev):
    mid = f"{lg}-{t}-{i:03d}"
    return {"marketId": mid, "description": f"Player {i} {i % 30 + 0.5} {t}", "eventId": ev, "marketType": t,
            "strike": str(i % 30 + 0.5), "status": "OPEN", "startsTs": START, "fee": {"preGame": {"coefficient": "0.03"}},
            "outcomes": [{"outcomeId": mid + "-o", "name": f"Over {i % 30 + 0.5}", "status": "TBD", "bid": {"price": "0.48", "qty": 100}},
                         {"outcomeId": mid + "-u", "name": f"Under {i % 30 + 0.5}", "status": "TBD", "bid": {"price": "0.50", "qty": 100}}],
            "volume": 0, "openInterest": 0}


M = {"NBA": [market(i, "NBA", "POINTS", "E1") for i in range(60)] + [market(i, "NBA", "REBOUNDS", "E1") for i in range(40)]
     + [market(i, "NBA", "ASSISTS", "E2") for i in range(30)] + [market(0, "NBA", "MVP_WINNER", "F")],
     "NHL": [market(i, "NHL", "PLAYER_GOALS", "H1") for i in range(70)] + [market(i, "NHL", "SHOTS_ON_GOAL", "H1") for i in range(50)]}
GHOST = "NBA-ASSISTS-007"   # listed by the catalog, unknown to the websocket
kid = "11111111-2222-3333-4444-555555555555"
fake = FakeNovig(M, kid, V["keypairs"]["ed25519-test-1"]["public_key_spki_pem"], cap=200, burst=160, rate=80, ping_s=1.0,
                 ws_unknown=[GHOST])
port = fake.start()
d = tempfile.mkdtemp(prefix="nvlive-")
env = dict(os.environ, NOVIG_HOST=f"http://127.0.0.1:{port}", NOVIG_LIVE_DIR=d, NOVIG_READ_KEY_ID=kid, NOVIG_READ_KEY=pem,
           NOVIG_STREAM_LEAGUES="NBA,NHL", NOVIG_STREAM_REFRESH_S="3", NOVIG_STREAM_CHUNK="50", PYTHONUNBUFFERED="1",
           NOVIG_STREAM_CONNS="1")   # (one connection here; two are scripts/novig_conns_check.py)
env.pop("HTTPS_PROXY", None), env.pop("HTTP_PROXY", None), env.pop("https_proxy", None), env.pop("http_proxy", None)
logf = open(os.path.join(d, "feed.log"), "w")
feed = subprocess.Popen([sys.executable, os.path.join(SKILL, "novig_live.py"), "--stream"], env=env, stderr=logf)

# the readers, in this process, pointed at the fake and the feed's files
os.environ.update(NOVIG_HOST=f"http://127.0.0.1:{port}", NOVIG_LIVE_DIR=d, NOVIG_LIVE_MAX_AGE_S="3")
for k in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"):
    os.environ.pop(k, None)
import novig  # noqa: E402
novig.HOST = f"http://127.0.0.1:{port}"
# the catalog requests this process makes (the fake's own count has the feed's refreshes in it too)
HITS = {"n": 0}
_http = novig.http_catalog


def _counted(q):
    HITS["n"] += 1
    return _http(q)


novig.http_catalog = _counted


def status():
    return json.load(open(os.path.join(d, "novig_live_status.json")))


try:
    # ------------------------------------------------------------------------------------------- 2. up
    st = wait(lambda: status()["state"] == "live" and status()["cover"].get("NHL") and status(), 60)
    ok(bool(st), f"the feed comes up live ({(st or {}).get('live')} markets)")
    st = status()
    ok(st.get("cover") == {"NBA": ["ASSISTS", "POINTS", "REBOUNDS"], "NHL": ["PLAYER_GOALS"]},
       f"whole groups, leagues in order, up to the cap of 200: {st.get('cover')}")
    ok(st.get("watched") == 199 and st.get("live") == 199, f"199 markets watched and live (130 NBA less the one the websocket doesn't know, 70 NHL): {st.get('watched')}/{st.get('live')}")
    ok(fake.stats["limits"] >= 1 and fake.stats["bad_sig"] == 0, "signed: GET /v3/limits and the upgrade took the signature")
    subs = fake.stats["subscribe"]
    gaps = [b[0] - a[0] for a, b in zip(subs, subs[1:])]
    ok("RATE_LIMIT_EXCEEDED" not in fake.stats["refused"], f"the stream bucket was never overdrawn ({len(subs)} subscribes, refusals {fake.stats['refused']})")
    full = [(a, b) for a, b in zip(subs, subs[1:]) if 8 * a[1] >= 160 and 8 * b[1] >= 160]
    ok(len(full) >= 2 and min(b[0] - a[0] for a, b in full) >= 1.6,
       f"a subscribe that costs the whole bucket waits for a full one (gaps {[round(b[0] - a[0], 1) for a, b in full]} s)")
    ok("MVP" not in json.dumps(json.load(open(os.path.join(d, status()["markets"])))), "a type the scanners don't read is not watched")

    # ------------------------------------------------------------------------------------------- 3. served live
    q = {"league": "NBA", "eventStatus": "OPEN_PREGAME", "marketType": "POINTS,REBOUNDS"}
    got = novig.catalog(q)
    ok(len(got) == 100 and HITS["n"] == 0, f"catalog() answered from the feed, no request ({len(got)} markets)")
    http = _http(q)
    ok(json.dumps(got, sort_keys=True) == json.dumps(http, sort_keys=True), "... the same markets, outcomes and bids as the catalog")
    t_before = int(time.time() * 1000)
    time.sleep(0.05)
    fake.bid("NBA-POINTS-005", "NBA-POINTS-005-o", "0.61", 250)
    seen = wait(lambda: [o["bid"]["price"] for m in novig.catalog(q) if m["marketId"] == "NBA-POINTS-005"
                         for o in m["outcomes"] if o["outcomeId"] == "NBA-POINTS-005-o"][0] == "0.61", 5, 0.1)
    ok(bool(seen), "a price change on Novig shows in catalog() within seconds")
    fake.bid("NBA-POINTS-006", "NBA-POINTS-006-u", None)
    gone_bid = wait(lambda: all("bid" not in o for m in novig.catalog(q) if m["marketId"] == "NBA-POINTS-006"
                                for o in m["outcomes"] if o["outcomeId"] == "NBA-POINTS-006-u"), 5, 0.1)
    ok(bool(gone_bid), "a side with no bid left has none (as the catalog shows it)")
    ok(HITS["n"] == 0, "... and still no catalog request")

    # ------------------------------------------------------------------------------------------- 4. fallbacks
    h = HITS["n"]
    shots = novig.catalog({"league": "NHL", "eventStatus": "OPEN_PREGAME", "marketType": "SHOTS_ON_GOAL"})
    ok(HITS["n"] == h + 1 and len(shots) == 50, "a type the feed doesn't cover goes to the catalog")
    novig.catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME"})
    ok(HITS["n"] == h + 2, "a query with no market type (the whole league) goes to the catalog")

    # ------------------------------------------------------------------------------------------- 5. gaps, closes, pings
    s0 = fake.stats["snapshot"]
    fake.gap("NBA-REBOUNDS-003", "NBA-REBOUNDS-003-o", "0.70")
    mended = wait(lambda: fake.stats["snapshot"] > s0 and [o["bid"]["price"] for m in novig.catalog(q) if m["marketId"] == "NBA-REBOUNDS-003"
                                                           for o in m["outcomes"] if o["outcomeId"] == "NBA-REBOUNDS-003-o"][0] == "0.70", 8, 0.1)
    ok(bool(mended), "a seq gap is mended with a snapshot, and the price is Novig's")
    fake.close_market("NBA-POINTS-010")
    closed = wait(lambda: not any(m["marketId"] == "NBA-POINTS-010" for m in novig.catalog(q)), 5, 0.1)
    ok(bool(closed), "a market that closes leaves the feed's catalog")
    ok(fake.stats["pongs"] >= 3, f"Novig's Pings are answered ({fake.stats['pongs']} Pongs)")
    ok(fake.stats["connections"] == 1, "one connection all along")

    # ------------------------------------------------------------------------------------------- 6. reconnect, unknown market
    nsub = len(fake.stats["subscribe"])
    fake.drop()
    back = wait(lambda: fake.stats["connections"] == 2 and status()["state"] == "live" and status()["live"] >= 190, 40)
    ok(bool(back), "a dropped connection comes back by itself, live again")
    got = novig.catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME", "marketType": "ASSISTS"})
    ok(got is not None and GHOST not in {m["marketId"] for m in got} and len(got) == 29, "the market the websocket doesn't know is left out of the feed's answer")
    nf = fake.stats["refused"].count("MARKET_NOT_FOUND")
    time.sleep(7)   # two more refreshes
    ok(fake.stats["refused"].count("MARKET_NOT_FOUND") == nf, f"... and not asked for again on each refresh ({nf} refusals in all)")
    ok("RATE_LIMIT_EXCEEDED" not in fake.stats["refused"], "still never over the stream bucket")
    ok(HITS["n"] == 2, "... and the reads of the legs in all this were the feed's, not the catalog's")

    # ------------------------------------------------------------------------------------------- 7. moved_since, the asked file
    ok(novig.moved_since(["NBA-POINTS-001-o", "NBA-POINTS-002-u"], int(time.time() * 1000) - 1000) is False,
       "moved_since: legs whose markets have not changed say not")
    t1 = int(time.time() * 1000)
    time.sleep(0.05)
    fake.bid("NBA-POINTS-002", "NBA-POINTS-002-u", "0.44")
    ok(bool(wait(lambda: novig.moved_since(["NBA-POINTS-001-o", "NBA-POINTS-002-u"], t1) is True, 5, 0.1)), "... and one that moved says so")
    ok(novig.moved_since(["NBA-POINTS-001-o"], t_before) is None, "... a time before the feed (re)connected says it can't tell")
    ok(novig.moved_since(["NHL-SHOTS_ON_GOAL-001-o"], t1) is None, "... and a leg it doesn't watch says it can't tell")
    w = novig.live_where(["NBA-POINTS-002-u", "NBA-REBOUNDS-001-o"])
    ok(w and w["NBA-POINTS-002-u"][1] == 1 and [o for o in w["NBA-POINTS-002-u"][0]["outcomes"] if o["outcomeId"] == "NBA-POINTS-002-u"][0]["bid"]["price"] == "0.44",
       "live_where: the legs' markets as they are now, each outcome's place")
    import scan  # noqa: E402
    scan.save_asked("nba", {"k1": [int(time.time() * 1000), ["a"]], "k2": [int(time.time() * 1000) - 7 * 3600 * 1000, ["b"]]})
    scan.save_asked("nba", {"k3": [int(time.time() * 1000), ["c"]]})
    A = scan.load_asked("nba")
    ok(set(A) == {"k1", "k3"}, f"the asked file keeps each pass's asks and lets the old ones go ({sorted(A)})")

    # ------------------------------------------------------------------------------------------- 8. a wrong key, the feed gone
    d2 = tempfile.mkdtemp(prefix="nvlive-bad-")
    env2 = dict(env, NOVIG_LIVE_DIR=d2, NOVIG_READ_KEY=V["keypairs"]["ecdsa-p256-test-1"]["private_key_pkcs8_pem"])
    bad = subprocess.Popen([sys.executable, os.path.join(SKILL, "novig_live.py"), "--stream"], env=env2, stderr=subprocess.DEVNULL)
    refused = wait(lambda: json.load(open(os.path.join(d2, "novig_live_status.json")))["state"] == "refused", 20)
    why = json.load(open(os.path.join(d2, "novig_live_status.json"))).get("why") if refused else None
    ok(bool(refused) and "401" in (why or ""), f"a key Novig doesn't take: refused, and why ({why})")
    bad.terminate()
    bad.wait(10)
    feed.terminate()
    feed.wait(10)
    ok(status()["state"] == "stopped", "a stopped feed says so")
    h = HITS["n"]
    time.sleep(0.2)
    novig.catalog(q)
    ok(HITS["n"] == h + 1, "with the feed stopped, catalog() reads the catalog again")
    # ---------------------------------------------------------------------------------------------- the key script
    mp = os.path.join(d, "mgmt.pem")
    open(mp, "w").write(pem)
    out = os.path.join(d, "novig-read-key.pem")
    ks = [sys.executable, os.path.join(HERE, "novig_read_key.py"), "--host", f"http://127.0.0.1:{port}", "--key-id", kid, "--pem", mp, "--out", out]
    r1 = subprocess.run(ks, capture_output=True, text=True, env=env, timeout=60)
    r2 = subprocess.run(ks, capture_output=True, text=True, env=env, timeout=60)
    subs_made, keys_made = fake.stats.get("subaccounts", []), fake.stats.get("keys", [])
    ok(r1.returncode == 0 and r2.returncode == 0, f"the key script runs against Novig's routes ({(r1.stderr or r2.stderr).strip()[:200]})")
    ok(len(subs_made) == 1 and subs_made[0]["label"] == "scanner-feed", "it opens one subaccount, scanner-feed, and uses it again on a second run")
    ok(len(keys_made) == 2 and all(k["scope"] == "trading::read" and k["sub"] == subs_made[0]["keyId"] for k in keys_made),
       "the key it makes is trading::read, on that subaccount")
    line = [ln for ln in r2.stdout.splitlines() if ln.startswith("NOVIG_READ_KEY=")]
    kidl = [ln for ln in r2.stdout.splitlines() if ln.startswith("NOVIG_READ_KEY_ID=")]
    from cryptography.hazmat.primitives import serialization
    made = novig_live.load_key(line[0].split("=", 1)[1]) if line else None
    pub = made.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode() if made else ""
    ok(bool(made) and kidl and kidl[0].endswith(keys_made[-1]["keyId"]) and pub == keys_made[-1]["publicKey"],
       "it prints NOVIG_READ_KEY_ID and NOVIG_READ_KEY, a one-line key the feed loads, whose public half Novig was given")
    ok(oct(os.stat(out).st_mode & 0o777) == "0o600" and open(out).read().startswith("-----BEGIN PRIVATE KEY"), "and saves it to a file only you can read")
    ok(pem.split("\n")[1] not in r1.stdout + r2.stdout, "the management key is never printed")
    bad = subprocess.run([sys.executable, os.path.join(HERE, "novig_read_key.py"), "--host", f"http://127.0.0.1:{port}", "--key-id", "wrong-id", "--pem", mp, "--out", out + "2"],
                         capture_output=True, text=True, env=env, timeout=60)
    ok(bad.returncode != 0 and "SIGNATURE_REJECTED" in bad.stderr and "don't go together" in bad.stderr, "a wrong key ID: stops, and says what to check")

    log = open(os.path.join(d, "feed.log")).read()
    ok(pem.split("\n")[1] not in log and "PRIVATE" not in log, "the key is never in the feed's log")
finally:
    for p in (feed,):
        if p.poll() is None:
            p.kill()

print(f"{fails} NOVIG LIVE CHECK(S) FAILED" if fails else "ALL NOVIG LIVE CHECKS PASS")
sys.exit(1 if fails else 0)
