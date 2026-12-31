#!/usr/bin/env python3
"""combo_ids.py: can Kalshi's and Polymarket's parlay bettors be told apart by the anonymous ID on their price requests (Max, 12-31:
"Let's see how close we can get it", "And poly. Both"). No network, no real key: stand-ins for both on this machine.

  1. A bet goes to the request of its market, size and time: by contracts, by dollars with the fee in or on top, or in two parts.
  2. Two people it could be, a wrong size, nobody: each counted as that, and given to no one. A seller is not a bet.
  3. A hidden sender is never one bettor; the ones Kalshi reveals and the ones it does not are the test of the matching.
  4. A restart carries on: the counts, the IDs and the minutes missed.
  5. Polymarket's events are read as Kalshi's are, off its docs' own shapes.
  6. Run as server.js runs it: signed in, only "subscribe" sent, our own ID known, over at its hours.
Expected final line: "ALL COMBO IDS CHECKS PASS"
"""
import json
import os
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
D = tempfile.mkdtemp(prefix="combo-ids-")
os.environ.update(NOVIG_LIVE_DIR=D, NBA_DATA_DIR=D)
sys.path[:0] = [SKILL, os.path.join(HERE, "fixtures")]
import combo_ids as K  # noqa: E402
from fake_kalshi import FakeKalshi  # noqa: E402
from cryptography.hazmat.primitives import serialization as S  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import rsa  # noqa: E402


def ok(c, m):
    assert c, m
    print("ok  ", m)


T0, seq = time.time() - 600, [0]
A, B, C, ME = "a" * 64, "b" * 64, "c" * 64, "d" * 64


def ask(r, who, tk, t, after=1.0, shown=None, gone=None, **size):
    """A request made at t and closed `after` seconds on: shown is the ID while open, gone the one on its close."""
    seq[0] += 1
    m = {"id": f"r{seq[0]}", "market_ticker": tk, **size}
    r.created(dict(m, creator_id=shown or who), t)
    r.deleted(dict(m, creator_id=gone or who), t + after)


def bet(r, tk, t, k, p, side="yes"):
    r.trade({"market_ticker": tk, "count_fp": f"{k:.2f}", "yes_price_dollars": f"{p:.4f}", "taker_outcome_side": side}, t)


path = os.path.join(D, "one.db")
r = K.Recorder(path)
r.started = T0
ask(r, A, "KXMVE-1", T0, contracts_fp="100.00")
bet(r, "KXMVE-1", T0 + 1.2, 100, 0.25)
k = round(20 / (0.4 + 0.07 * 0.4 * 0.6), 2)
ask(r, A, "KXMVE-2", T0, target_cost_dollars="20.0000")
bet(r, "KXMVE-2", T0 + 0.8, k, 0.40)
ask(r, B, "KXMVE-3", T0, target_cost_dollars="20.0000")
bet(r, "KXMVE-3", T0 + 1, 50, 0.40)
ask(r, B, "KXMVE-4", T0, contracts_fp="100.00")
bet(r, "KXMVE-4", T0 + 1, 60, 0.30)
bet(r, "KXMVE-4", T0 + 1.1, 40, 0.31)
r.settle(T0 + 30)
ok(r.n["bets"] == r.n["bets_one"] == 5 and r.ids[A[:16]][2] == 2 and r.ids[B[:16]][2] == 3, "by contracts, by dollars with the fee in and on top, and in two parts")
ok(abs(r.ids[B[:16]][3] - (20 + 18 + 12.4)) < 1e-6, "an ID's dollars are its bets'")

t = T0 + 100
for w in (A, B):
    ask(r, w, "KXMVE-5", t, contracts_fp="10.00")
bet(r, "KXMVE-5", t + 1, 10, 0.5)
ask(r, C, "KXMVE-6", t, contracts_fp="10.00")
bet(r, "KXMVE-6", t + 1, 7, 0.5)
ask(r, C, "KXMVE-7", t, contracts_fp="10.00")
bet(r, "KXMVE-7", t + 20, 10, 0.5)
bet(r, "KXMVE-7", t + 1, 10, 0.5, side="no")
bet(r, "KXNBAGAME-1", t + 1, 10, 0.5)
r.settle(t + 50)
ok((r.n["bets"], r.n["bets_many"], r.n["bets_size"], r.n["bets_none"], r.n["sold"]) == (8, 1, 1, 1, 1) and r.ids[C[:16]][2] == 0, "two it could be, a wrong size, nobody near; a seller and a single game's bet left out")

t = T0 + 200
ask(r, C, "KXMVE-8", t, shown=K.HIDDEN, contracts_fp="10.00")              # hidden, bet: Kalshi reveals it
bet(r, "KXMVE-8", t + 1, 10, 0.5)
ask(r, C, "KXMVE-9", t, shown=K.HIDDEN, contracts_fp="10.00")              # hidden, bet, and we miss the trade
ask(r, K.HIDDEN, "KXMVE-8", t, contracts_fp="10.00")                       # hidden, no bet, beside one of its size
ask(r, K.HIDDEN, "KXMVE-A", t, contracts_fp="10.00")                       # hidden, no bet, nothing near
r.settle(t + 50)
R = r.report()
ok(K.HIDDEN[:16] not in r.ids and R["hidden_bet"] == 2 and R["hidden_no_bet"] == 2, "the hidden are never one bettor; what Kalshi reveals is counted")
ok(R["found_one_pct"] == 50 and R["found_any_pct"] == 50 and R["chance_pct"] == 50 and r.ids[C[:16]][1:3] == [2, 1], "found, and by chance, against Kalshi's own word")
r.settle(t + 500)
ok(not r.trades and not r.closed and not r.open, "nothing is held past its minute")

r.last = t
r.save()
q = K.Recorder(path)
ok(q.ids == r.ids and q.n == r.n and q.started == r.started and q.last == t and q.combos == r.combos, "a restart carries on")
ok(q.db.execute("SELECT count(*), sum(how='one') FROM bets").fetchone() == (9, 6), "each bet is kept, with how it was matched")
q.full = True
bet(q, "KXMVE-Z", t, 1, 0.5)
q.settle(t + 50)
ok(not q.new_bets and q.n["bets"] == 10, "past its size on the disk it goes on counting and keeps no more bets")


PA, PB = "rfq_user_0000000000000000_1", "rfq_user_0000000000000000_2"
u = K.Recorder(os.path.join(D, "poly.db"), "poly")
c = K.PolyConn(u, ("kid", None), "poly", {}, None)


def ev(kind, body):
    c.take({"requestId": "rfqs", "subscriptionType": "SUBSCRIPTION_TYPE_RFQ", "rfqEvent": {kind: body}})


iso = lambda t, frac="250000000": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t)) + f".{frac}Z"   # noqa: E731
now = int(time.time()) - 40
for i, (who, sym) in enumerate(((PA, "caoc-x"), (PB, "caoc-y"), (PB, "nba-single"))):
    q = {"id": f"rfq_{i}", "symbol": sym, "rfqCreatorUserId": who, "cashOrderQty": "20.0000", "qtyDecimal": None, "createdTime": iso(now), "updatedTime": iso(now + 2)}
    ev("rfqCreated", {"rfq": dict(q, status="RFQ_STATUS_OPEN")})
    ev("rfqClosed", {"rfq": dict(q, status="RFQ_STATUS_CLOSED")})
ev("rfqTrade", {"trade": {"tradeId": "t1", "symbol": "caoc-x", "price": "0.4000", "qtyDecimal": "50.0000", "aggressorSide": "SIDE_BUY", "executedTime": iso(now + 8, "750000000")}})
ev("rfqTrade", {"trade": {"tradeId": "t2", "symbol": "caoc-y", "price": "0.4000", "qtyDecimal": "50.0000", "aggressorSide": "SIDE_SELL", "executedTime": iso(now + 3)}})
u.settle(now + 40)
R = u.report()
ok((R["requests"], R["ids"], R["bets"], R["bets_one_pct"], R["bettors"], R["sold"]) == (2, 2, 1, 100, 1, 1) and u.ids[K.key_of(PA)][2] == 1, "Polymarket: a bet to its ID, two IDs that begin alike told apart, a seller and a single market left out")
ok(u.db.execute("SELECT 1 FROM bets").fetchone() is None and u.new_bets[0][6] == -6500, "its times are read to the fraction")


class Fake(FakeKalshi):
    """Kalshi's two channels: a subscribe is answered, and on "communications" one bet is played out."""
    got = []

    def command(self, conn, msg):
        self.got.append(msg)
        ch = msg["params"]["channels"][0]
        self.send(conn, {"id": msg["id"], "type": "subscribed", "msg": {"channel": ch, "sid": 1}})
        now = int(time.time() * 1000)
        n = [0]

        def out(typ, m, at):
            n[0] += 1
            self.send(conn, {"type": typ, "sid": 1, "seq": n[0], "sending_ts_ms": at, "msg": m})
        if ch == "trade":
            out("trade", {"market_ticker": "KXMVE-1", "count_fp": "10.00", "yes_price_dollars": "0.5000", "taker_outcome_side": "yes", "ts_ms": now}, now)
        elif msg["params"].get("shard_key") == 0:
            for i, who in ((1, A), (2, ME)):
                m = {"id": f"q{i}", "creator_id": who, "market_ticker": f"KXMVE-{i}", "contracts_fp": "10.00"}
                out("rfq_created", m, now)
                out("rfq_deleted", m, now)

    def reply(self, c, st, obj):
        return super().reply(c, 200, {"communications_id": ME}) if st == 404 else super().reply(c, st, obj)


key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
priv = key.private_bytes(S.Encoding.PEM, S.PrivateFormat.PKCS8, S.NoEncryption()).decode()
pub = key.public_key().public_bytes(S.Encoding.PEM, S.PublicFormat.SubjectPublicKeyInfo).decode()
fake = Fake({}, "kid", pub)
port = fake.start()
E2 = tempfile.mkdtemp(prefix="combo-ids-")
env = dict({k: v for k, v in os.environ.items() if not k.startswith("POLYMARKET")}, NOVIG_LIVE_DIR=E2, NBA_DATA_DIR=E2, KALSHI_KEY_ID="kid", KALSHI_PRIVATE_KEY=priv, KALSHI_HOST=f"http://127.0.0.1:{port}",
           KALSHI_WS_URL=f"ws://127.0.0.1:{port}/trade-api/ws/v2", COMBO_IDS_HOURS=str(20 / 3600))
p = subprocess.run([sys.executable, os.path.join(SKILL, "combo_ids.py"), "--stream"], env=env, stderr=subprocess.PIPE, text=True, timeout=90)
j = json.load(open(os.path.join(E2, "combo_ids.json")))["kalshi"]
ok(p.returncode == 0 and "the test is over" in p.stderr and fake.stats["bad_sig"] == 0, "signed in, and over at its hours")
ok(j["requests"] == 2 and j["ids"] == 1 and j["bettors"] == 1 and j["bets_one_pct"] == 100 and j["ours"]["requests"] == 1, "a bet matched off the live channels; our own ID is known and is not a bettor")
ok(len(fake.got) == 3 and all(m["cmd"] == "subscribe" for m in fake.got), "it sent Kalshi three subscribes and nothing else")
ok("PRIVATE" not in p.stderr and A[:16] not in p.stderr and all(len(x) < 300 for x in p.stderr.splitlines()), "no key and no ID in the log, and no line cut")
env["COMBO_IDS_HOURS"] = ""
p = subprocess.run([sys.executable, os.path.join(SKILL, "combo_ids.py"), "--stream"], env=env, stderr=subprocess.PIPE, text=True, timeout=30)
ok(p.returncode == 0 and "nothing to do" in p.stderr, "off unless COMBO_IDS_HOURS is set")
print("ALL COMBO IDS CHECKS PASS")
