#!/usr/bin/env python3
"""combo_ids.py: can Kalshi's and Polymarket's parlay bettors be told apart by the anonymous ID on their price requests (Max, 12-31:
"Let's see how close we can get it", "And poly. Both"). No network, no real key: stand-ins for both on this machine.

  1. A bet goes to the request of its market closed in its moment, not to one a little off it; by contracts, by dollars with the fee in or on top, or in two parts.
  2. Two people it could be, a wrong size, nobody: each counted as that, and given to no one. A seller is not a bet.
  3. A hidden sender is never one bettor; the ones Kalshi reveals and the ones it does not are the test of the matching.
  4. A restart carries on: the counts, the IDs and the minutes missed.
  5. Polymarket's events are read as Kalshi's are, off its docs' own shapes.
  6. The Bettors page's two lists: a bet's legs off its request, how it ended off theirs, its profit after the fee, and what is pending.
  8. A $1,000+ bet with no request heard: looked up, given to an ID only when it is alone and the look-up has proved right; a reader keeps reading while nobody takes its messages.
  7. Run as server.js runs it: signed in, only "subscribe" sent, our own ID known, over at its hours.
Expected final line: "ALL COMBO IDS CHECKS PASS"
"""
import json
import os
import subprocess
import sys
import tempfile
import threading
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


W = lambda x, i: x.who.get(K.num(i[:16]), [0, 0.0, 0, 0, 0])   # noqa: E731  (an ID's bets, $, first, last, big)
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
bet(r, "KXMVE-1", T0 + 0.99, 100, 0.25)
ask(r, B, "KXMVE-1", T0, 1.5, contracts_fp="100.00")                       # (the same size, half a second on: not in it)
k = round(20 / (0.4 + 0.07 * 0.4 * 0.6), 2)
ask(r, A, "KXMVE-2", T0, target_cost_dollars="20.0000")
bet(r, "KXMVE-2", T0 + 0.98, k, 0.40)
ask(r, B, "KXMVE-3", T0, target_cost_dollars="20.0000")
bet(r, "KXMVE-3", T0 + 1, 50, 0.40)
ask(r, B, "KXMVE-4", T0, contracts_fp="100.00")
bet(r, "KXMVE-4", T0 + 1, 60, 0.30)
bet(r, "KXMVE-4", T0 + 1, 40, 0.31)
r.settle(T0 + 30)
ok(r.n["bets"] == r.n["bets_one"] == 4 and r.n["fills"] == 5 and W(r, A)[0] == 2 and W(r, B)[0] == 2, "by contracts, by dollars with the fee in and on top, and two makers' parts of one bet; one closed off its moment is not asked about")
ok(abs(W(r, B)[1] - (20 + 18 + 12.4)) < 1e-6, "an ID's dollars are its bets'")

z_ = lambda ask_, k_, p_: 0.97 <= K.size_of({"k": 0, "usd": ask_}, k_, k_ * p_, k_ * 0.07 * p_ * (1 - p_)) <= 1.02   # noqa: E731
ok([z_(*q_) for q_ in ((100, 155.4, 0.627), (5, 16, 0.30), (5, 15, 0.30), (5, 14, 0.30), (5, 15.6, 0.30), (5, 13, 0.30))] == [True, True, True, False, True, False], "whole contracts, rounded down with the fee in or on top, are all of the dollars asked; one fewer is not")
t = T0 + 100
for w in (A, B):
    ask(r, w, "KXMVE-5", t, contracts_fp="10.00")
bet(r, "KXMVE-5", t + 1, 10, 0.5)
ask(r, C, "KXMVE-6", t, contracts_fp="10.00")
bet(r, "KXMVE-6", t + 1, 12, 0.5)
ask(r, C, "KXMVE-7", t, contracts_fp="10.00")
bet(r, "KXMVE-7", t + 20, 10, 0.5)
bet(r, "KXMVE-7", t + 1, 10, 0.5, side="no")
bet(r, "KXNBAGAME-1", t + 1, 10, 0.5)
r.settle(t + 50)
ok((r.n["bets"], r.n["bets_many"], r.n["bets_size"], r.n["bets_none"], r.n["sales_one"]) == (7, 1, 1, 1, 1) and W(r, C)[0] == 0, "two it could be, more than was asked for, nobody near; a seller is no bet, and a single game's bet left out")

t = T0 + 200
ask(r, C, "KXMVE-8", t, shown=K.HIDDEN, contracts_fp="10.00")              # hidden, bet: Kalshi reveals it
bet(r, "KXMVE-8", t + 1, 10, 0.5)
ask(r, C, "KXMVE-9", t, shown=K.HIDDEN, contracts_fp="10.00")              # hidden, bet, and we miss the trade
ask(r, K.HIDDEN, "KXMVE-8", t, contracts_fp="10.00")                       # hidden, no bet, beside one of its size
ask(r, K.HIDDEN, "KXMVE-A", t, contracts_fp="10.00")                       # hidden, no bet, nothing near
ask(r, C, "KXMVE-C", t, contracts_fp="100.00")                             # part of what was asked for, alone in its moment
bet(r, "KXMVE-C", t + 1, 60, 0.5)
ask(r, C, "KXMVE-D", t, contracts_fp="100.00")                             # ... and beside another who asked for just that
ask(r, A, "KXMVE-D", t, contracts_fp="60.00")
bet(r, "KXMVE-D", t + 1, 60, 0.5)
r.settle(t + 50)
R = r.report()
ok(K.num(K.HIDDEN[:16]) not in {**r.ids, **r.who} and sum(R["told"].values()) == 2 and R["hidden_no_bet"] == 2, "the hidden are never one bettor; what Kalshi reveals is counted")
ok(R["told"]["right"] == 1 and R["told"]["no_bet"] == 1 and R["chance_pct"] == 50 and R["luck_pct"] == 0, "right, and by chance, against Kalshi's own word")
ok(W(r, C)[0] == 2 and W(r, A)[0] == 3, "a part of a request alone in the moment is it; beside one it fills whole, it is that one")
r.settle(t + 500)
ok(not r.trades and not r.closed and not r.open, "nothing is held past its minute")

r.last = t
r.save()
q = K.Recorder(path)
ok(q.ids == r.ids and q.who == r.who and q.n == r.n and q.started == r.started and q.last == t, "a restart carries on")
ok(not q.db.execute("SELECT 1 FROM kept").fetchone() and not any(w[4] for w in q.who.values()), "small bettors are added up, and their bets not kept")
t += 100
for i, (k_, p_) in enumerate(((1900, 0.5), (2000, 0.5), (4, 0.5), (1900, 0.5))):   # C: $950, then $1,000 (big), then $2; B: $950, more than $1,000 with its others
    ask(q, C if i < 3 else B, f"KXMVE-B{i}", t, contracts_fp=f"{k_}.00")
    bet(q, f"KXMVE-B{i}", t + 1, k_, p_)
q.settle(t + 50)
ok([x[4] for x in q.new_bets] == ["KXMVE-B1", "KXMVE-B2"] and not W(q, B)[4] and W(q, C)[4], "from a single $1,000 bet on, an ID's bets are kept, small ones too; many small ones do not make one big")
ask(q, C, "KXMVE-B9", t, contracts_fp="100.00")                            # beside another who asked for less
ask(q, B, "KXMVE-B9", t, contracts_fp="10.00")
bet(q, "KXMVE-B9", t + 0.98, 60, 0.5)
q.settle(t + 60)
ok([x[7:] for x in q.new_bets] == [(0, 1.0, 0.0), (0, 1.0, 0.0), (1, 0.6, 0.02)], "how sure each is: the others in its moment, the part it filled, the seconds between")
q.new_bets.pop()
z_ = K.Recorder(os.path.join(D, "part.db"))                                # a small part of what was asked; and a sure thing
ask(z_, A, "KXMVE-P", t, 1.0, target_cost_dollars="5.00")
ask(z_, B, "KXMVE-P", t, 1.03, target_cost_dollars="1.00")
bet(z_, "KXMVE-P", t + 0.99, 80, 0.01)
ask(z_, C, "KXMVE-S", t, 1.0, target_cost_dollars="2500.00")
bet(z_, "KXMVE-S", t + 0.99, 2500, 0.9999)
z_.settle(t + 50)
ok(W(z_, A)[0] == 1 and W(z_, B)[0] == 0 and z_.n["bets_one"] == 2, "a bet is the request that closed 0.01 s after it, however little of it was filled, not one of its size a moment on")
ok(W(z_, C)[0] == 1 and not W(z_, C)[4] and z_.n["thousand"] == 0, "$2,500 at 1.00x makes nobody big")
z_.db.executemany("INSERT INTO kept(id,ts,k,price,ticker,misses) VALUES(?,?,?,?,?,0)", [(1, 1, 2500, 0.9999, "P"), (1, 2, 100, 0.2, "Q"), (2, 3, 2500, 0.9999, "P")])
j_ = K.totals(z_.db, "kalshi")
ok(list(j_) == [1] and (j_[1]["bets"], round(j_[1]["staked"], 2)) == (1, 21.12) and len(z_.db.execute("SELECT 1 FROM kept").fetchall()) == 3, "nor counts in a total, though it stays among the bets")
q.full = True
q.settle(t)
bet(q, "KXMVE-B1", t, 1, 0.5)
q.settle(t + 50)
ok(len(q.new_bets) == 2 and q.n["bets"] == r.n["bets"] + 6, "past its size on the disk it goes on counting and keeps no more bets")
K.TALLY_MAX = 2
q.who[K.num(C[:16])][3] = 0
q.save()
q.db.commit()
ok(K.num(A[:16]) not in q.who and W(q, C)[4] and q.n["quiet"] == 2 and q.db.execute("SELECT count(*) FROM tally").fetchone()[0] == 1, "too many IDs: the small ones go, a big one long quiet stays")
K.TALLY_MAX = 400000
# one ID in 16 is timed
z = K.Recorder(os.path.join(D, "timed.db"))
for i in range(64):
    ask(z, f"{i:016x}" + "0" * 48, "KXMVE-1", T0, contracts_fp="1.00")
ok(len(z.ids) == 4 and z.report()["ids"] == 64 and K.hexed(K.num("f" * 16)) == "f" * 16 and K.hexed(K.num("0" * 16)) == "0" * 16, "one ID in 16 is timed, and stands for 16")
# the first version's file
import sqlite3  # noqa: E402
v1 = os.path.join(D, "v1.db")
d = sqlite3.connect(v1)
d.executescript("""CREATE TABLE state(k TEXT PRIMARY KEY, v TEXT); INSERT INTO state VALUES('n','{"requests":7}'),('started','5');
  CREATE TABLE ids(id TEXT PRIMARY KEY, req INTEGER, won INTEGER, bets INTEGER, usd REAL, first INTEGER, last INTEGER, bfirst INTEGER, blast INTEGER, hours TEXT);
  CREATE TABLE combos(n INTEGER PRIMARY KEY, ticker TEXT UNIQUE);
  CREATE TABLE bets(ts INTEGER, combo INTEGER, k REAL, price REAL, how TEXT, id TEXT, dt INTEGER, fill REAL, hid INTEGER);
  INSERT INTO ids VALUES('00000000000000a0',9,0,0,0,1,2,0,0,'3'),('00000000000000a1',9,0,2,30.5,1,2,3,4,'1'),('00000000000000a2',9,0,0,0,1,2,0,0,'1');""")
d.commit()
d.close()
o = K.Recorder(v1)
ok(o.n["requests"] == 7 and o.started == 5 and [K.hexed(i) for i in o.ids] == ["00000000000000a0"] and list(o.ids.values()) == [[9, 1, 2, 3]] and not o.who and K.Recorder(v1).n["requests"] == 7, "the first version's file is carried over: its IDs' times and counts, not the bets it gave out")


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
ev("rfqTrade", {"trade": {"tradeId": "t1", "symbol": "caoc-x", "price": "0.4000", "qtyDecimal": "50.0000", "aggressorSide": "SIDE_BUY", "executedTime": iso(now + 3, "350000000")}})
ev("rfqTrade", {"trade": {"tradeId": "t2", "symbol": "caoc-y", "price": "0.4000", "qtyDecimal": "50.0000", "aggressorSide": "SIDE_SELL", "executedTime": iso(now + 30)}})
u.settle(now + 60)
R = u.report()
ok((R["requests"], R["bets"], R["bets_one_pct"], R["bettors"], R["sales"]) == (2, 1, 100, 1, 1) and u.who[K.num(K.key_of(PA))][0] == 1, "Polymarket: a bet to its ID, two IDs that begin alike told apart, a seller and a single market left out")
ok(u.n["dt -1.1"] == 1 and K.PolyConn.at("2027-01-01T00:00:01.25Z") % 1 == 0.25, "its times are read to the fraction")


class Socket:   # Polymarket's, with heartbeats alone
    sent = []

    def __init__(self, *_):
        pass

    def send_json(self, m):
        self.sent.append(m)

    def recv(self, timeout):
        c.heard -= 50
        return '{"heartbeat":{}}'

    def close(self):
        pass


was, K.WS, c.stop, c.headers = K.WS, Socket, threading.Event(), dict
try:
    c.session()
    said = ""
except K.Closed as e:
    said = str(e)
K.WS = was
ok(said.startswith("no request or trade in 1") and Socket.sent[1:] == [{"heartbeat": {}}] * 2 and u.n["missed_s"] > 120 and not u.up["poly"], "heartbeats are answered; a connection with nothing else on it is made again, its minutes counted as missed")


# 6. (made with the page's own check, scripts/bettors_check.js, reading the same files: MAKE=dir writes them)
def book_of(path_, now):
    K.BIG_BET = 1   # (all four are big)
    x = K.Recorder(path_)
    x.started, x.last, x.me = now - 7200, now, ME
    L1, L2, L3 = [{"market_ticker": "KXNBAGAME-27JAN01LALBOS-BOS", "side": "yes"}, {"market_ticker": "KXNBAPTS-27JAN01LALBOS-BOSJTATUM0-25", "side": "yes"}], [{"market_ticker": "KXNBAGAME-27JAN01LALBOS-BOS", "side": "yes"}, {"market_ticker": "KXNFLGAME-27JAN03DALNYG-DAL", "side": "no"}], [{"market_ticker": "KXNFLGAME-27JAN03DALNYG-DAL", "side": "yes"}, {"market_ticker": "KXNBAPTS-27JAN01LALBOS-LALLDONCIC77-30", "side": "yes"}]
    at = now - 600
    for w, tk, legs, k_, p_ in ((A, "KXMVE-W", L1, 100, 0.25), (A, "KXMVE-P", L3, 40, 0.5), (B, "KXMVE-X", L2, 10, 0.5), (ME, "KXMVE-W2", L1, 20, 0.3)):
        ask(x, w, tk, at, contracts_fp=f"{k_}.00", mve_selected_legs=legs)
        bet(x, tk, at + 1, k_, p_)
        at += 60
        x.settle(at)
    ask(x, A, "KXMVE-W", at, contracts_fp="25.00", mve_selected_legs=L1)      # A sells a quarter of the first for more than it cost
    bet(x, "KXMVE-W", at + 1, 25, 0.5, side="no")
    bet(x, "KXMVE-W", now - 30, 3000, 0.5)                                   # and somebody's, with no request heard
    x.settle(now + 60)
    x.save()
    # how the legs ended, as Legs reads them off Kalshi's markets
    ms = {"KXNBAGAME-27JAN01LALBOS-BOS": ("Boston", 1), "KXNBAPTS-27JAN01LALBOS-BOSJTATUM0-25": ("Jayson Tatum: 25+", 1), "KXNFLGAME-27JAN03DALNYG-DAL": ("Dallas", None), "KXNBAPTS-27JAN01LALBOS-LALLDONCIC77-30": ("Luka Doncic: 30+", None)}
    g = K.Legs(x, threading.Event())
    g.stop.wait = lambda s=0: False
    asked = []
    g.markets = lambda ts: asked.append(ts) or {t: {"yes_sub_title": ms[t][0], "occurrence_datetime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now + (5 if ms[t][1] is None else -3) * 3600)), "status": "active" if ms[t][1] is None else "finalized", "result": "" if ms[t][1] is None else "yes"} for t in ts if t in ms}
    g.once()
    g.once()
    x.db.commit()
    return x, asked


if os.environ.get("MAKE"):
    os.environ["NBA_DATA_DIR"] = os.environ["MAKE"]
    x, _ = book_of(K.db_path("kalshi"), int(time.time()))
    # and one of ours of eight legs, no title read yet (Max, 12-31, of tickers on the page: "Fix this"); and one sold out for less
    T_ = ["KXNBASPREAD-27JAN01DENMIN-MIN13", "KXNBAGAME-27JAN01BKNCHI-BKN", "KXNFLREC-27JAN03DALNYG-DALCLAMB88-6", "KXNHLSPREAD-27JAN01STLVGK-VGK2", "KXNFLTOTAL-27JAN03DALNYG-51", "KXNFLSPREAD-27JAN03DALNYG-DAL4", "KXNEWTHING-27JAN01-A", "KXNBAPTS-27JAN01DENMIN-DENNJOKIC15-25"]
    x.db.executemany("INSERT INTO legs(n,tk) VALUES(?,?)", [(90 + i, t) for i, t in enumerate(T_)])
    x.db.executemany("INSERT INTO kept(id,ts,k,price,ticker,legs,misses) VALUES(?,?,?,?,?,?,0)", [(K.num(K.key_of(ME)), int(time.time()) - 60, 30, 0.03, "KXMVE-LONG", "90,91,92,-93,94,95,96,97"),
                                                                                                     (K.num(K.key_of(ME)), int(time.time()) - 50, 10, 0.20, "KXMVE-OUT", "90,91"), (K.num(K.key_of(ME)), int(time.time()) - 40, -10, 0.18, "KXMVE-OUT", "90,91")])
    x.db.commit()
    sys.exit(0)
now = int(time.time())
x, asked = book_of(K.db_path("kalshi"), now)
ok(len(asked) == 1 and len(asked[0]) == 4, "four legs of four bets are asked about once, and again only when they can have ended")
j = K.bettors()
by = {r_["id"]: r_ for r_ in j["rows"]}
a = by[K.key_of(A)]
cost = 25 + 100 * 0.07 * 0.25 * 0.75 - 12.5 + 25 * 0.07 * 0.25   # (less what the sale brought)
ok((a["bets"], a["settled"], a["won"], a["open"]) == (2, 1, 1, 1) and abs(a["profit"] - (75 - cost)) < 0.02 and abs(a["open_usd"] - (20 + 40 * 0.07 * 0.25)) < 0.02, "a won bet's profit after the fee and a part sold early, and one pending")
ok(by[K.key_of(ME)]["me"] and not a["me"] and by[K.key_of(B)]["open"] == 1, "our own is marked; a bet with a leg to come is pending")
w = K.who("kalshi", K.key_of(A))["bets"]
ok([(b["v"], b["k"]) for b in w] == [(1.0, -25), (None, 40), (1.0, 100)] and [L["won"] for L in w[2]["L"]] == [1.0, 1.0] and w[2]["L"][1]["title"] == "Jayson Tatum: 25+", "one ID's bets, the newest first, each leg with how it ended")
lines, was = [], K.log
K.log = lines.append
K.top(x)
K.log = was
ok(len(lines) == 3 and lines[0].startswith("top kalshi #aaaaaa: 2 bets $47") and lines[0].endswith("2 legs: Boston | Jayson Tatum: 25+") and max(map(len, lines)) < 256, "the biggest so far, said in the log")
c_ = K.combo("kalshi", "KXMVE-W")
ok([(b["id"], b["bets"], b["usd"], b["sold"]) for b in c_["bettors"]] == [(K.key_of(A), 1, 25, 12.5)] and [(b["usd"], b["how"]) for b in c_["lost"]] == [(1500, "none")] and K.combo("kalshi", "KXMVE-none")["bettors"] == [], "one parlay's bettors, and the big bet on it that fits nobody")
n0 = K.totals(x.db, "kalshi")
x.fold()
ok(x.db.execute("SELECT count(*) FROM kept").fetchone()[0] == 5, "a bet just settled is not folded yet: the scores count it first")
x.db.execute("UPDATE legs SET due=? WHERE settle IS NOT NULL", (now,))
x.fold()
x.db.commit()
ok(len(x.legs) == x.db.execute("SELECT count(*) FROM legs").fetchone()[0] == 3 and x.by_number(["KXNEW-1"], 0)[0] == "5", "nor are legs kept that no bet has any more; a new leg never gets an old one's number")
x.new_legs.clear()
n1 = K.totals(x.db, "kalshi")
ok({i: {k: v for k, v in t.items() if k != "last"} for i, t in n0.items()} == {i: {k: v for k, v in t.items() if k != "last"} for i, t in n1.items()} and x.db.execute("SELECT count(*) FROM kept").fetchone()[0] == 2, "short of room, the settled bets go and every total stays")
y_ = K.Recorder(os.path.join(D, "sold.db"))
y_.db.executemany("INSERT INTO kept(id,ts,k,price,ticker,misses) VALUES(1,?,?,?,?,0)", [(1, 100, 0.2, "P"), (2, -100, 0.3, "P"), (3, -50, 0.3, "Q")])
j_ = K.totals(y_.db, "kalshi")[1]
ok((j_["bets"], j_["settled"], j_["won"], j_["sold"], j_["open"]) == (1, 0, 0, 1, 0) and abs(j_["profit"] - (30 - 20 - 7 * (0.16 + 0.21))) < 0.01, "sold out before the end is settled at what it brought; a sale of something never seen bought is left out")
y_.db.execute("INSERT INTO legs(n,tk,settle,due) VALUES(1,'X',0,0)")
y_.db.execute("UPDATE kept SET legs='1'")
y_.fold()
j2 = K.totals(y_.db, "kalshi")[1]
ok({k: v for k, v in j2.items() if k != "last"} == {k: v for k, v in j_.items() if k != "last"} and not y_.db.execute("SELECT count(*) FROM kept").fetchone()[0], f"and still is once its bets are made one line: not a loss, and the unseen sale in no total ({j2})")
# the next person's buy of a parlay after a kept bet: not at once, not a tiny one, not their own, not past half an hour; one alone, and a restart goes on waiting
n_ = K.Recorder(os.path.join(D, "next.db"))
n_.started = TN = time.time() - 300
for who, t, k_ in ((A, 0, 4000), (B, 10, 400), (A, 60, 400), (B, 70, 20), (C, 90, 200), (B, 120, 300)):
    bet(n_, "KXMVE-N", TN + t, k_, 0.4 + t / 1000)
    ask(n_, who, "KXMVE-N", TN + t - 1, after=1.01, contracts_fp=f"{k_:.2f}")
n_.settle(time.time())
n_.save()
ok(n_.db.execute("SELECT ticker, at - ts, k, round(price, 3) FROM next WHERE id=?", (K.num(A[:16]),)).fetchall() == [("KXMVE-N", 90, 200.0, 0.49)], f"the next person's buy is kept beside a big bettor's bet, once ({n_.db.execute('SELECT * FROM next').fetchall()})")
n_.db.execute("INSERT INTO kept(id,ts,k,price,ticker,misses) VALUES(5,?,100,0.5,'KXMVE-W',0)", (int(time.time()) - 60,))
n_.db.commit()
ok(list(K.Recorder(os.path.join(D, "next.db")).wait) == ["KXMVE-W"], "a restart goes on waiting for the ones with none yet")
S_ = {1: 1.0, 2: 0.0, 3: None, 4: 0.5}
ok([K.ended(*z, S_) for z in (("1,3", 0), ("2,3", 0), ("1,-2", 0), ("1,2", 1), ("2,-1", 1), ("1,4", 0), (None, 0), ("1,-1,3", 0))] == [None, 0.0, 1.0, 1.0, 0.0, 0.5, None, 0.0], "a No turned round, a miss allowed, a void in part, lost before the rest are in")

# a big bet with no request heard, looked up after: one shown sender with a request for all of it just before, and only once proved
l_ = K.Recorder(os.path.join(D, "look.db"))
TL = int(time.time()) - 500
stamp = lambda t: time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t)) + f".{int(round(t % 1 * 1000)):03d}Z"   # noqa: E731
rq = lambda who, t, **size: dict({"market_ticker": "KXMVE-Z", "creator_id": who, "created_ts": stamp(t)}, **size)   # noqa: E731
L_ = K.Lookup(l_, threading.Event())
rfqs, fills = [], [{"created_time": stamp(TL + 0.4), "count_fp": "3000.00", "yes_price_dollars": "0.5000", "taker_outcome_side": "yes"}, {"created_time": stamp(TL + 0.402), "count_fp": "1000.00", "yes_price_dollars": "0.5000", "taker_outcome_side": "yes"},
                   {"created_time": stamp(TL + 0.7), "count_fp": "4000.00", "yes_price_dollars": "0.5000", "taker_outcome_side": "no"}]
L_.get = lambda path, q: {"trades": fills} if path == "/markets/trades" else {"rfqs": rfqs}
bt = L_.trade("KXMVE-Z", TL, 2000)
ok(bt and (bt["k"], bt["usd"], round(bt["fee"], 2)) == (4000, 2000, 70) and abs(bt["t"] - TL - 0.4) < 0.002 and L_.trade("KXMVE-Z", TL, 1999) is None, "a missed bet read back off the market's trades: its two fills as one, a sale left out")
whole = {"contracts_fp": "4000.00"}
for who, want, what in (([rq(A, TL - 5, **whole), rq(A, TL - 9, **whole), rq(B, TL - 5, contracts_fp="100.00")], "one", "one sender, asked twice, another for another size"), ([rq(A, TL - 5, **whole), rq(B, TL - 60, **whole)], "many", "two who could be it"),
                        ([rq(A, TL - 5, **whole), rq(K.HIDDEN, TL - 5, **whole)], "many", "a hidden one beside it"), ([rq(K.HIDDEN, TL - 5, **whole)], "none", "a hidden one alone"), ([rq(A, TL + 2, **whole), rq(A, TL - 900, **whole)], "none", "made after the bet, or long before"), ([], "none", "none listed")):
    rfqs[:] = who
    ok(L_.ask("KXMVE-Z", bt)[0] == want, f"looked up, {what}: {want}")
rfqs[:] = [rq(A, TL - 5, **whole)]
l_.db.execute("INSERT INTO lost(ts,ticker,usd,how) VALUES(?,'KXMVE-Z',2000,'none')", (TL,))
l_.db.execute("INSERT INTO kept(id,ts,k,price,ticker,misses,others,part,dt) VALUES(?,?,4000,0.5,'KXMVE-Z',0,0,1.0,0.01)", (K.num(A[:16]), TL))
l_.db.commit()
left = lambda: l_.db.execute("SELECT count(*) FROM lost").fetchone()[0]   # noqa: E731
was, K.log = K.log, lambda *_: None
L_.once()
ok(l_.n["look_right"] == 1 and left() == 1, "one known bet right is not proof yet: nobody is given the missed one")
l_.n.update(look_right=K.PROVED, look_wrong=1)
L_.once()
ok(left() == 1, "one wrong, and the look-up is never used")
l_.n["look_wrong"] = 0
L_.once()
K.log = was
l_.save()
ok(left() == 0 and l_.db.execute("SELECT id, k, price, legs, others FROM kept WHERE dt IS NULL").fetchall() == [(K.num(A[:16]), 4000.0, 0.5, None, None)] and l_.who[K.num(A[:16])][4] == 1, "proved, the missed bet is theirs and off the list")


class Fake(FakeKalshi):
    """Kalshi's two channels: a subscribe is answered, and on "communications" one bet is played out."""
    got = []

    def command(self, conn, msg):
        self.got.append(msg)
        ch = msg["params"]["channels"][0]
        self.send(conn, {"id": msg["id"], "type": "subscribed", "msg": {"channel": ch, "sid": 1}})
        now = self.now = getattr(self, "now", 0) or int(time.time() * 1000)   # (one moment for every connection: each is a process, started apart)
        n = [0]

        def out(typ, m, at):
            n[0] += 1
            self.send(conn, {"type": typ, "sid": 1, "seq": n[0], "sending_ts_ms": at, "msg": m})
        if ch == "trade":
            out("trade", {"market_ticker": "KXMVE-1", "count_fp": "10.00", "yes_price_dollars": "0.5000", "taker_outcome_side": "yes", "ts_ms": now}, now)
        elif msg["params"].get("shard_key") == 77:   # (far more than the pipes between hold)
            for i in range(30000):
                out("rfq_created", {"id": str(i), "pad": "x" * 600}, now)
            self.sent_all = time.time()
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
           KALSHI_WS_URL=f"ws://127.0.0.1:{port}/trade-api/ws/v2", COMBO_IDS_HOURS=str(25 / 3600))
p = subprocess.run([sys.executable, os.path.join(SKILL, "combo_ids.py"), "--stream"], env=env, stderr=subprocess.PIPE, text=True, timeout=90)
j = json.load(open(os.path.join(E2, "combo_ids.json")))["kalshi"]
ok(p.returncode == 0 and "the test is over" in p.stderr and fake.stats["bad_sig"] == 0, "signed in, and over at its hours")
ok(j["requests"] == 2 and j["bettors"] == 1 and j["bets_one_pct"] == 100 and j["ours"]["ids_we_had"] == 1, "a bet matched off the live channels; our own ID is known and is not a bettor")
ok(len(fake.got) == 5 and all(m["cmd"] == "subscribe" for m in fake.got), "it sent Kalshi five subscribes and nothing else")
ok("PRIVATE" not in p.stderr and A[:16] not in p.stderr and all(len(x) < 300 for x in p.stderr.splitlines()), "no key and no ID in the log, and no line cut")
p = subprocess.Popen([sys.executable, os.path.join(SKILL, "combo_ids.py"), "--read", "communications", '{"shard_factor":99,"shard_key":77}'], env=env, stdout=subprocess.PIPE)
for _ in range(300):
    if getattr(fake, "sent_all", 0):
        break
    time.sleep(0.1)
ok(getattr(fake, "sent_all", 0), "a reader goes on reading Kalshi while nobody takes its messages")
seqs = []
while len(seqs) < 30000:
    j = json.loads(p.stdout.readline())
    if j.get("type") == "rfq_created":
        seqs.append(j["seq"])
p.kill()
ok(seqs == list(range(1, 30001)), "and passes every one on, in order")
env["COMBO_IDS_HOURS"] = ""
p = subprocess.run([sys.executable, os.path.join(SKILL, "combo_ids.py"), "--stream"], env=env, stderr=subprocess.PIPE, text=True, timeout=30)
ok(p.returncode == 0 and "nothing to do" in p.stderr, "off unless COMBO_IDS_HOURS is set")
print("ALL COMBO IDS CHECKS PASS")
