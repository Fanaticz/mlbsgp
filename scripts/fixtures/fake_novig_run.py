#!/usr/bin/env python3
# A fake Novig on this machine for scripts/novig_live_server_check.js: prints its port, serves until stdin closes.
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fake_novig import FakeNovig

V = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "novig_signing_vectors.json")))
START = int((time.time() + 3 * 3600) * 1000)


def market(i, t):
    mid = f"NBA-{t}-{i:03d}"
    return {"marketId": mid, "description": f"Player {i} 10.5 {t}", "eventId": "E1", "marketType": t, "strike": "10.5",
            "status": "OPEN", "startsTs": START, "outcomes": [
                {"outcomeId": mid + "-o", "name": "Over 10.5", "status": "TBD", "bid": {"price": "0.48", "qty": 100}},
                {"outcomeId": mid + "-u", "name": "Under 10.5", "status": "TBD", "bid": {"price": "0.50", "qty": 100}}]}


fake = FakeNovig({"NBA": [market(i, t) for t in ("POINTS", "REBOUNDS") for i in range(20)]},
                 sys.argv[1], V["keypairs"]["ed25519-test-1"]["public_key_spki_pem"], ping_s=2.0)
print(fake.start(), flush=True)
sys.stdin.read()
