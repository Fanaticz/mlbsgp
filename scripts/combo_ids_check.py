#!/usr/bin/env python3
"""combo_ids.py: can Kalshi's and Polymarket's parlay bettors be told apart by the anonymous ID on their price requests (Max, 12-31:
"Let's see how close we can get it", "And poly. Both"). No network, no real key: stand-ins for both on this machine.

  1. A bet goes to the request of its market closed in its moment, not to one a little off it; by contracts, by dollars with the fee in or on top, or in two parts.
  2. Two people it could be, a wrong size, nobody: each counted as that, and given to no one. A seller is not a bet.
  3. A hidden sender is never one bettor; the ones Kalshi reveals and the ones it does not are the test of the matching.
  4. A restart carries on: the counts, the IDs and the minutes missed.
  5. Polymarket's events are read as Kalshi's are, off its docs' own shapes.
  6. The Bettors page's two lists: a bet's legs off its request, how it ended off theirs, its profit after the fee, and what is pending.
  7. Run as server.js runs it: signed in, only "subscribe" sent, our own ID known, over at its hours.
  8. A reader of its own (--read): it goes on reading while nobody takes its lines, loses none, marks how far it is, passes on Kalshi's "buffer overflow", and ends
     when its parent does. The matching waits for the slowest reader; a Polymarket connection, read in the recorder, holds it back by nothing.
  9. Lookup, against a stand-in for Kalshi's list of closed requests: nothing is used before it has proved itself on bets whose sender is known; then only a sender
     who is alone, shown, and whose request closed at the bet; one wrong answer stops it. It only GETs.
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
ok([x[7:10] for x in q.new_bets] == [(0, 1.0, 0.0), (0, 1.0, 0.0), (1, 0.6, 0.02)], "how sure each is: the others in its moment, the part it filled, the seconds between")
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
x.db.execute("UPDATE legs SET due=due-86400 WHERE settle IS NOT NULL")
x.fold(before=x.db.execute("SELECT min(ts) FROM kept").fetchone()[0])
ok(x.db.execute("SELECT count(*) FROM kept").fetchone()[0] == 5, "a settled bet newer than the days kept stays")
x.db.execute("UPDATE legs SET due=due+86400 WHERE settle IS NOT NULL")
x.fold()
ok(x.db.execute("SELECT count(*) FROM kept").fetchone()[0] == 5, "a bet just settled is not folded yet: the scores count it first")
x.db.execute("UPDATE legs SET due=? WHERE settle IS NOT NULL", (now,))
x.fold()
ok(len(x.legs) == 4, "a leg is kept while a price asked about it is")
x.adb.execute("DELETE FROM ask")
x.adb.commit()
x.fold()
x.db.commit()
ok(len(x.legs) == x.db.execute("SELECT count(*) FROM legs").fetchone()[0] == 3 and x.by_number(["KXNEW-1"], 0)[0] == "5", "nor are legs kept that no bet has any more; a new leg never gets an old one's number")
x.new_legs.clear()
n1 = K.totals(x.db, "kalshi")
ok({i: {k: v for k, v in t.items() if k not in ("last", "best")} for i, t in n0.items()} == {i: {k: v for k, v in t.items() if k not in ("last", "best")} for i, t in n1.items()} and x.db.execute("SELECT count(*) FROM kept").fetchone()[0] == 2, "short of room, the settled bets go and every total stays")   # (best: bettor_fv.py keeps it)
y_ = K.Recorder(os.path.join(D, "sold.db"))
y_.db.executemany("INSERT INTO kept(id,ts,k,price,ticker,misses) VALUES(1,?,?,?,?,0)", [(1, 100, 0.2, "P"), (2, -100, 0.3, "P"), (3, -50, 0.3, "Q")])
j_ = K.totals(y_.db, "kalshi")[1]
ok((j_["bets"], j_["settled"], j_["won"], j_["sold"], j_["open"]) == (1, 0, 0, 1, 0) and abs(j_["profit"] - (30 - 20 - 7 * (0.16 + 0.21))) < 0.01, "sold out before the end is settled at what it brought; a sale of something never seen bought is left out")
y_.db.execute("INSERT INTO legs(n,tk,settle,due) VALUES(1,'X',0,0)")
y_.db.execute("UPDATE kept SET legs='1'")
y_.fold(before=1)
ok(y_.db.execute("SELECT count(*) FROM kept").fetchone()[0] == 3, "no bet older than the days kept: none goes")
y_.fold(before=4)   # (past the days kept, as save() asks once an hour)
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


class Fake(FakeKalshi):
    """Kalshi's two channels: a subscribe is answered, and on "communications" one bet is played out."""
    got, at = [], []

    def command(self, conn, msg):
        self.got.append(msg)
        ch = msg["params"]["channels"][0]
        self.send(conn, {"id": msg["id"], "type": "subscribed", "msg": {"channel": ch, "sid": 1}})
        self.at.append(int(time.time() * 1000))
        now = self.at[0]   # (Kalshi's own clock on both: each connection has a reader of its own, and they do not start in the same moment)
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
           KALSHI_WS_URL=f"ws://127.0.0.1:{port}/trade-api/ws/v2", COMBO_IDS_HOURS=str(30 / 3600))   # (a bet is matched 15 s after it, and five readers start first)
p = subprocess.run([sys.executable, os.path.join(SKILL, "combo_ids.py"), "--stream"], env=env, stderr=subprocess.PIPE, text=True, timeout=90)
j = json.load(open(os.path.join(E2, "combo_ids.json")))["kalshi"]
ok(p.returncode == 0 and "the test is over" in p.stderr and fake.stats["bad_sig"] == 0, "signed in, and over at its hours")
ok(j["requests"] == 2 and j["bettors"] == 1 and j["bets_one_pct"] == 100 and j["ours"]["ids_we_had"] == 1, f"a bet matched off the live channels; our own ID is known and is not a bettor ({ {k: j[k] for k in ('requests', 'bets', 'bettors', 'bets_one_pct', 'up', 'why')} }; {[x for x in p.stderr.splitlines() if 'eg ' not in x][-12:]})")
ok(len(fake.got) == 5 and all(m["cmd"] == "subscribe" for m in fake.got), "it sent Kalshi five subscribes and nothing else")
ok("PRIVATE" not in p.stderr and A[:16] not in p.stderr and all(len(x) < 300 for x in p.stderr.splitlines()), "no key and no ID in the log, and no line cut")
env["COMBO_IDS_HOURS"] = ""
p = subprocess.run([sys.executable, os.path.join(SKILL, "combo_ids.py"), "--stream"], env=env, stderr=subprocess.PIPE, text=True, timeout=30)
ok(p.returncode == 0 and "nothing to do" in p.stderr, "off unless COMBO_IDS_HOURS is set")


# 8. a reader of its own
class Flood(FakeKalshi):
    """3,000 requests at once, then Kalshi's end of a subscription read too slowly."""
    N = 3000

    def command(self, conn, msg):
        self.send(conn, {"id": msg["id"], "type": "subscribed", "msg": {"channel": msg["params"]["channels"][0], "sid": 1}})
        at = int(time.time() * 1000)
        for i in range(self.N):
            self.send(conn, {"type": "rfq_created", "sid": 1, "seq": i + 1, "msg": {"id": f"f{i}", "creator_id": A, "market_ticker": "KXMVE-F", "contracts_fp": "1.00", "ts_ms": at}})
        self.send(conn, {"type": "error", "sid": 1, "seq": self.N + 1, "msg": {"code": 25, "msg": "Subscription buffer overflow"}})


flood = Flood({}, "kid", pub)
env8 = dict(env, KALSHI_WS_URL=f"ws://127.0.0.1:{flood.start()}/trade-api/ws/v2")
rd = subprocess.Popen([sys.executable, os.path.join(SKILL, "combo_ids.py"), "--read", "communications", "{}"], env=env8, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=0)
time.sleep(4)   # (nobody takes its lines: the stand-in drops a connection that leaves a ping unanswered 3 s, so it is still reading)
got, t0 = b"", time.time()
while b'"code": 25' not in got and b'"code":25' not in got and time.time() - t0 < 20:
    got += rd.stdout.read(1 << 20)
lines = [json.loads(x) for x in got.split(b"\n") if x]
reqs, marks = [x for x in lines if x.get("type") == "rfq_created"], [x["t"] for x in lines if x.get("type") == "read_to"]
ok([x["seq"] for x in reqs] == list(range(1, Flood.N + 1)) and lines[0].get("type") == "subscribed", f"a reader nobody listened to for 4 s held every message, in order ({len(reqs)} of {Flood.N})")
ok(marks and marks == sorted(marks) and abs(marks[-1] - time.time()) < 6 and lines[-1].get("type") in ("error", "read_to"), "it marks how far it has passed on, and passes Kalshi's own end on as it came")
rd.stdout.close()
try:
    ended = rd.wait(6) is not None
except subprocess.TimeoutExpired:
    ended = False
    rd.kill()
ok(ended and b"PRIVATE" not in rd.stderr.read(), "with nobody to take its lines it ends")
os.environ.update({k: env8[k] for k in ("KALSHI_KEY_ID", "KALSHI_PRIVATE_KEY", "KALSHI_HOST", "KALSHI_WS_URL")})
r8 = K.Recorder(os.path.join(D, "read.db"))
c8, was_log, said8 = K.Conn(r8, ("kid", None), "communications", {}, threading.Event()), K.log, []
K.log = said8.append
err = []


def run8():
    try:
        c8.session()
    except K.Closed as e:
        err.append(str(e))


with r8.lock:   # (the matching busy for three seconds: nothing is taken, and nothing is lost)
    th = threading.Thread(target=run8, daemon=True)
    th.start()
    time.sleep(3)
    ok(r8.n["requests"] == 0, "while the recorder is busy nothing is taken")
th.join(30)
ok(r8.n["requests"] == Flood.N and err and "buffer overflow" in err[0] and not r8.up["communications"] and c8.taken > time.time() - 30, f"then every request is, and Kalshi's end is heard after them ({r8.n['requests']}; {err})")
K.log = was_log
# the matching waits for the slowest reader
r9 = K.Recorder(os.path.join(D, "wait.db"))
t9 = time.time() - 30
ka, kb, pc = K.Conn(r9, ("kid", None), "communications", {"shard_factor": 2, "shard_key": 0}, None), K.Conn(r9, ("kid", None), "communications", {"shard_factor": 2, "shard_key": 1}, None), K.PolyConn(r9, ("kid", None), "poly", {}, None)
ka.taken, kb.taken = t9 + 30, t9 - 1   # (the second reader's lines are taken only to a second before the bet)
ok(pc.taken is None and K.behind([pc], {"poly": 1}, t9 + 30) == 0, "a Polymarket connection, read here, holds the matching back by nothing")
ok(abs(K.behind([ka, kb], {"communications 0": 1, "communications 1": 1}, t9 + 30) - 31) < 1e-6 and K.behind([ka, kb], {"communications 0": 1, "communications 1": 0}, t9 + 30) == 0, "the matching is as far behind as the slowest reader listening; one that is down is not waited for")
bet(r9, "KXMVE-9", t9, 100, 0.25)
r9.settle(t9 + 30 - K.behind([ka, kb], {"communications 0": 1, "communications 1": 1}, t9 + 30))
ok(r9.n["bets"] == 0, "a bet whose request may still be with a slow reader is not matched yet")
seq[0] += 1
r9.created({"id": f"r{seq[0]}", "market_ticker": "KXMVE-9", "creator_id": A, "contracts_fp": "100.00"}, t9 - 1)
r9.deleted({"id": f"r{seq[0]}", "market_ticker": "KXMVE-9", "creator_id": A, "contracts_fp": "100.00"}, t9 + 0.01)
kb.taken = t9 + 30
r9.settle(t9 + 30 - K.behind([ka, kb], {"communications 0": 1, "communications 1": 1}, t9 + 30))
ok(r9.n["bets_one"] == 1 and W(r9, A)[0] == 1, "and is once it has come")

# 9. Lookup
K.BIG_BET, K.PROVED = 1000, 3
iso = lambda t: time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t)) + (".%06dZ" % round((t % 1) * 1e6))   # noqa: E731
ok(abs(K.secs(iso(1798763931.25)) - 1798763931.25) < 1e-5 and K.secs("2027-01-01T00:38:51Z") == 1798763931, "a time is read with its fraction")
rl = K.Recorder(os.path.join(D, "look.db"))
tl = int(time.time()) - 900 + 0.25
RFQ, TRADES, asked9 = {}, {}, []


def rfq(tk, who_, t, k=None, usd=None, made=5.0, closed=0.01, **more):
    RFQ.setdefault(tk, []).append(dict({"id": "x", "creator_id": who_, "market_ticker": tk, "contracts_fp": f"{k or 0:.2f}", "target_cost_dollars": f"{usd or 0:.4f}", "status": "closed",
                                        "created_ts": iso(t - made), "updated_ts": iso(t + closed)}, **more))


for i in range(3):                                   # three bets heard live, each its sender's alone
    ask(rl, A, f"KXMVE-K{i}", tl + i - 1, contracts_fp="4000.00")
    bet(rl, f"KXMVE-K{i}", tl + i - 0.01, 4000, 0.5)
    rfq(f"KXMVE-K{i}", A, tl + i - 0.01, k=4000)
    rfq(f"KXMVE-K{i}", B, tl + i - 0.01, k=10)       # (and somebody's small one on the same parlay)
LOST = {"L1": 10000, "L2": 8000, "L3": 7000, "L4": 6000, "L5": 5000, "L6": 4000, "L7": 3600}
for j_, (name, k_) in enumerate(LOST.items()):        # seven big bets with no request heard
    tk, t = "KXMVE-" + name, tl + 10 + j_
    if name == "L7":                                 # (filled by two makers in the same moment)
        bet(rl, tk, t, k_ / 2, 0.5)
        bet(rl, tk, t + 0.002, k_ / 2, 0.5)
        TRADES[tk] = [{"created_time": iso(t + d), "count_fp": f"{k_ / 2:.2f}", "yes_price_dollars": "0.5000", "taker_side": "yes"} for d in (0, 0.002)]
    else:
        bet(rl, tk, t, k_, 0.5)
        TRADES[tk] = [{"created_time": iso(t), "count_fp": f"{k_:.2f}", "yes_price_dollars": "0.5000", "taker_side": "yes"},
                      {"created_time": iso(t + 0.5), "count_fp": "7.00", "yes_price_dollars": "0.5000", "taker_side": "yes"}, {"created_time": iso(t), "count_fp": f"{k_:.2f}", "yes_price_dollars": "0.5000", "taker_side": "no"}]
rl.settle(tl + 60)
rl.save()
t_of = {("KXMVE-" + n_): tl + 10 + j_ for j_, n_ in enumerate(LOST)}
rfq("KXMVE-L1", B, t_of["KXMVE-L1"], k=10000)                                   # one sender, closed at the bet
rfq("KXMVE-L1", B, t_of["KXMVE-L1"], k=10000, made=40, closed=-30)              # (the same one's earlier ask, and somebody's of another size)
rfq("KXMVE-L1", C, t_of["KXMVE-L1"], k=300)
rfq("KXMVE-L2", B, t_of["KXMVE-L2"], k=8000)                                    # two it could be
rfq("KXMVE-L2", C, t_of["KXMVE-L2"], usd=4000 + 8000 * 0.07 * 0.25)
rfq("KXMVE-L3", K.HIDDEN, t_of["KXMVE-L3"], k=7000)                             # a hidden one
rfq("KXMVE-L4", B, t_of["KXMVE-L4"], k=6000, closed=60)                         # made in time, closed a minute after the bet: not this bet's
rfq("KXMVE-L5", B, t_of["KXMVE-L5"], k=5000, created_ts="soon")                 # its time can't be read
rfq("KXMVE-L6", B, t_of["KXMVE-L6"], k=4000)                                    # more pages than are read
rfq("KXMVE-L7", C, t_of["KXMVE-L7"], k=3600)


def get9(path_, q):
    asked9.append(path_)
    if path_ == "/markets/trades":
        return {"trades": TRADES.get(q["ticker"], [])}
    return {"rfqs": RFQ.get(q["market_ticker"], []), "cursor": "more" if q["market_ticker"] == "KXMVE-L6" else ""}


lk, said9 = K.Lookup(rl, threading.Event()), []
lk.get, K.log = get9, said9.append
lk.once()
lk.once()
n_lost = lambda: rl.db.execute("SELECT count(*), sum(tries) FROM lost").fetchone()   # noqa: E731
ok(rl.n["look_right"] == 2 and n_lost() == (7, 0) and "/markets/trades" not in asked9 and not rl.n["looked_up"], "before it has proved itself on bets whose sender is known, no lost bet is even asked about")
for _ in range(8):
    lk.once()
rl.save()
kept9 = {tk: (K.hexed(i), k_, legs) for i, k_, legs, tk in rl.db.execute("SELECT id, k, legs, ticker FROM kept WHERE ticker LIKE 'KXMVE-L%'")}
ok(rl.n["look_right"] == 3 and rl.n["look_wrong"] == 0 and kept9 == {"KXMVE-L1": (B[:16], 10000.0, None), "KXMVE-L7": (C[:16], 3600.0, None)} and rl.n["looked_up"] == 2 and W(rl, B)[4] == 1,
   f"proved, a bet goes to a sender who is alone and whose request closed at it; a bet in two parts is one ({kept9})")
left = dict(rl.db.execute("SELECT ticker, tries FROM lost"))
ok(set(left) == {"KXMVE-" + n_ for n_ in ("L2", "L3", "L4", "L5", "L6")} and all(v >= 1 for v in left.values()),   # (the two looked up are off the list)
   f"two it could be, a hidden one, one closed at another moment, one whose time can't be read, a list not read to its end: each stays with no bettor ({left})")
for _ in range(12):
    lk.once()
ok(max(rl.db.execute("SELECT max(tries) FROM lost").fetchone()) == 3 and rl.n["looked_up"] == 2, "a bet is asked about three times at most")
# a restart: the big bets made while nothing was heard, off Kalshi's list of trades
rg = K.Recorder(os.path.join(D, "gap.db"))
ask(rg, A, "KXMVE-G0", tl + 99, contracts_fp="4000.00")
bet(rg, "KXMVE-G0", tl + 99.99, 4000, 0.5)           # (heard, a moment before the stop)
rg.settle(tl + 150)
rg.save()
one9 = lambda tk, t, k_, p_=0.5, side="yes": {"ticker": tk, "created_time": iso(t), "count_fp": f"{k_:.2f}", "yes_price_dollars": f"{p_:.4f}", "taker_side": side}   # noqa: E731
GAP = [[one9("KXMVE-G0", tl + 99.99, 4000), one9("KXMVE-G1", tl + 110, 1500), one9("KXMVE-G1", tl + 110.002, 1500), one9("KXMVE-G2", tl + 111, 100), one9("KXNFLGAME-X", tl + 112, 90000)],
       [one9("KXMVE-G3", tl + 113, 5000, side="no"), one9("KXMVE-G4", tl + 114, 5000, 0.99), one9("KXMVE-G5", tl + 115, 2500)]]
asked_g = []
lg = K.Lookup(rg, threading.Event(), tl + 100)
lg.get = lambda path_, q: asked_g.append(q) or {"trades": GAP[1 if q.get("cursor") else 0], "cursor": "" if q.get("cursor") else "p2"}
n_g = lg.catch_up(tl + 100, tl + 120)
rg.save()
ok(n_g == 2 and sorted(rg.db.execute("SELECT ticker, ts, usd, how, tries FROM lost")) == [("KXMVE-G1", int(tl + 110), 1500, "none", 0), ("KXMVE-G5", int(tl + 115), 1250, "none", 0)]
   and asked_g[0]["min_ts"] == int(tl + 100) - 1 and asked_g[0]["max_ts"] == int(tl + 120) + 1,
   "a restart: each parlay bet of $1,000 or more made while nothing was heard is put to be looked up, one in two parts as one; not one that was heard, a small one, a sale, one all but won or a bet on one game")
ok(lg.catch_up(tl + 100, tl + 120) == 0 and lg.catch_up(0, tl) == 0 and lg.catch_up(tl - 9000, tl + 120) is not None and asked_g[-1]["min_ts"] == int(tl + 120 - 1800) - 1, "read again, none twice; a first start reads nothing; half an hour back at most")
for i in range(3):                                   # Kalshi's list names somebody else for a bet we know: the look-up is not to be believed
    RFQ[f"KXMVE-K{i}"] = []
    rfq(f"KXMVE-K{i}", C, tl + i - 0.01, k=4000)
bet(rl, "KXMVE-L8", tl + 30, 9000, 0.5)
rl.settle(tl + 90)
rl.save()
TRADES["KXMVE-L8"] = [{"created_time": iso(tl + 30), "count_fp": "9000.00", "yes_price_dollars": "0.5000", "taker_side": "yes"}]
rfq("KXMVE-L8", B, tl + 30, k=9000)
lk.again = 0
lk.once()
lk.once()
rl.save()
ok(rl.n["look_wrong"] == 1 and rl.n["looked_up"] == 2 and not rl.db.execute("SELECT 1 FROM kept WHERE ticker='KXMVE-L8'").fetchone() and K.Recorder(rl.path).n["look_wrong"] == 1, "one wrong answer on a known bet, and no bet is looked up again, a restart included")
K.log = was_log
ok(set(asked9) == {"/communications/rfqs", "/markets/trades"} and not any(x[:16] in line for line in said9 for x in (A, B, C)) and all(len(x) < 280 for x in said9), "it read Kalshi's closed requests and trades, and no ID is in its log")
# 10. What a kept bettor asked a price for (Max, 1-1: "I want to make track everything possible about them")
K.BIG_BET = 1000
ap = os.path.join(D, "combo_ids_kalshi.db")
for x_ in (ap, K.asks_path(ap)):
    for e_ in ("", "-wal", "-shm"):
        if os.path.exists(x_ + e_):
            os.remove(x_ + e_)
ra, ta = K.Recorder(ap), int(time.time()) - 900
legs_ = lambda *tks: [{"market_ticker": x.lstrip("-"), "side": "no" if x[0] == "-" else "yes"} for x in tks]   # noqa: E731
ask(ra, A, "KXMVE-A1", ta, after=20, target_cost_dollars="5000.0000", mve_selected_legs=legs_("KXNFLGAME-26DEC31BALCIN-CIN", "-KXNFLTOTAL-26DEC31BALCIN-45"))   # before anything of theirs was big
ask(ra, A, "KXMVE-A2", ta + 5, target_cost_dollars="20.0000")                              # (a small one then is not remembered)
ask(ra, B, "KXMVE-A3", ta + 6, target_cost_dollars="9000.0000")                            # somebody who never bets
ask(ra, A, "KXMVE-A4", ta + 30, after=8, contracts_fp="4000.00", mve_selected_legs=legs_("KXNBAGAME-26DEC31LALNOP-LAL", "KXNFLGAME-26DEC31BALCIN-CIN"))
bet(ra, "KXMVE-A4", ta + 37.99, 2500, 0.5)                                                 # their first of $1,000, by two makers
bet(ra, "KXMVE-A4", ta + 37.99, 1500, 0.5)
ra.settle(ta + 60)
for j_ in range(3):                                                                       # now a small one counts, asked again and again at two sizes
    ask(ra, A, "KXMVE-A5", ta + 100 + 10 * j_, after=5, target_cost_dollars=("50.0000", "50.0000", "75.5000")[j_], mve_selected_legs=legs_("KXNBAGAME-26DEC31LALNOP-LAL", "KXNHLGAME-26DEC31NYRDAL-DAL"))
ask(ra, A, "KXMVE-A4", ta + 200, contracts_fp="4000.00")                                   # what they hold, priced again: to sell
ask(ra, A, "KXMVE-A6", ta + 300, after=2, shown=K.HIDDEN, contracts_fp="100.00", mve_selected_legs=legs_("KXNBAGAME-26DEC31LALNOP-LAL"))   # hidden until it was a bet
bet(ra, "KXMVE-A6", ta + 301.99, 100, 0.5)
ra.settle(ta + 400)
ra.save()
wa = K.who("kalshi", A[:16])
got = {x["t"][-2:]: x for x in wa["asks"]}
ok(set(got) == {"A1", "A4", "A5"} and wa["asked"] == 3 and wa["asks_since"] == ta, f"each parlay asked about is kept, from the hour before the first $1,000 bet on too; a small one from before is not, nor one of somebody who never bet big ({sorted(got)})")
ok((got["A5"]["n"], got["A5"]["sizes"], got["A5"]["first"], got["A5"]["last"], got["A5"]["secs"], got["A5"]["bet"]) == (3, [["usd", 50, 2], ["usd", 75.5, 1]], ta + 100, ta + 120, 5, False), f"asked again and again is one row: how often, each size, from when to when ({got['A5']})")
ok([(x["tk"], x["no"]) for x in got["A1"]["L"]] == [("KXNFLGAME-26DEC31BALCIN-CIN", False), ("KXNFLTOTAL-26DEC31BALCIN-45", True)] and got["A1"]["secs"] == 20 and not got["A1"]["bet"] and got["A4"]["bet"] and not got["A4"]["out"], "its legs, and whether they bet it")
ok([(b_["t"][-2:], b_["fills"], b_["held"], b_["hid"]) for b_ in wa["bets"]] == [("A6", 1, 2, 1), ("A4", 2, 8, 0)], f"each bet: the makers' parts, the seconds its request was open, and whether the sender hid ({[(b_['t'], b_['fills'], b_['held'], b_['hid']) for b_ in wa['bets']]})")
ask(ra, A, "KXMVE-A4", ta + 200 + K.ASK_GAP + 60, contracts_fp="4000.00")
ra.save()
last_ = [x for x in K.who("kalshi", A[:16])["asks"] if x["t"] == "KXMVE-A4"]
ok([(x["n"], x["out"], x["bet"]) for x in last_] == [(1, True, False), (2, False, True)], "half an hour on it is a new row, and one they held by then is a sale priced")
ok([(x[0], x[1]) for x in ra.db.execute("SELECT tk, asked FROM legs ORDER BY tk")] == [("KXNBAGAME-26DEC31LALNOP-LAL", 0), ("KXNFLGAME-26DEC31BALCIN-CIN", 0), ("KXNFLTOTAL-26DEC31BALCIN-45", 1), ("KXNHLGAME-26DEC31NYRDAL-DAL", 1)], "a leg nobody bet is read after the bets' own")
K.ASKS_A_DAY = ra.ask_day[1][K.num(A[:16])] + 1
for j_ in range(3):
    ask(ra, A, f"KXMVE-Z{j_}", ta + 800, contracts_fp="1.00")
ra.save()
rb = K.Recorder(ap)
ok(ra.n["asks_over"] == 2 and rb.report()["asked"] == 5 and rb.ask_day[1][K.num(A[:16])] >= 4 and (K.num(A[:16]), "KXMVE-Z0") in rb.asks, "a bot has so many rows a day, and a restart carries on")
rb.adb.executemany("INSERT INTO ask VALUES(?,?,?,0,?,?,1,'[]',0)", [(7, f"KXMVE-{'x' * 200}{j_}", "", j_, j_) for j_ in range(4000)])
K.ASKS_MB["kalshi"] = 0.5
rb.save()
ok(rb.db.execute("SELECT count(*) FROM kept").fetchone()[0] == 2 and rb.adb.execute("SELECT min(last) FROM ask").fetchone()[0] >= 500, "past their own size the oldest requests go, and no bet")
import re  # noqa: E402
src = open(os.path.join(SKILL, "combo_ids.py")).read()
ok(set(re.findall(r'\b_?call\(\s*"(\w+)"', src)) == {"GET"} and "send_json" in src and len(re.findall(r'"cmd":', src)) == 1, "every call in the file is a GET, and the one thing said on a websocket is subscribe")
# 1-2, of five agents who used the pages: starts an hour late or hours early, tickets that lost called cashed out, a held parlay priced called "No bet"
ok(K.ended_as(100, 100, 50, 0.01, 0) == (False, 0.01 - 50) and K.ended_as(100, 100, 50, 20, 0)[0] and K.ended_as(100, 100, 50, 0.01, 1)[0], "a lost parlay let go for a cent lost; one sold for real money was cashed out")
ok(K.asks_out("kalshi", [["k", 1990.65, 2]], 0) and not K.asks_out("kalshi", [["k", 2000, 2]], 0) and K.asks_out("kalshi", [["usd", 10, 1]], 5) and not K.asks_out("poly", [["usd", 10, 1]], 5) and K.asks_out("poly", [["k", 12, 1]], 5), "what reads as a cash-out being priced")
rg = K.Recorder(os.path.join(tempfile.mkdtemp(), "g.db"))
rg.db.executemany("INSERT INTO legs(n,tk,start,due) VALUES(?,?,?,0)", [(1, "KXEPLTOTAL-27JAN02ARSIPS-2", now + 7200), (2, "KXATPSETWINNER-27JAN02QUIHOO-1-QUI", now - 9000), (3, "KXNCAAMBSPREAD-27JAN02SCSTHOW-HOW4", None), (4, "KXNEW-27JAN02AAABBB-A", 5)])
import kalshi_api  # noqa: E402
pages, was_call = [], kalshi_api._call
iso_ = lambda t: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))  # noqa: E731
ms_ = [("Arsenal vs Ipswich Town", 3600, ["KXEPLGAME-27JAN02ARSIPS", "KXEPLTOTAL-27JAN02ARSIPS"]), ("Quinn vs Hoole", 1800, ["KXATPMATCH-27JAN02QUIHOO"]), ("South Carolina St. at Howard", 100, ["KXNCAAWBGAME-27JAN02SCSTHOW"]), ("South Carolina St. at Howard", 200, ["KXNCAAMBGAME-27JAN02SCSTHOW"])]
kalshi_api._call = lambda m, p, query=None: pages.append((m, p, query.get("cursor"))) or (200, {"cursor": "" if query.get("cursor") else "x", "milestones": [{"title": t, "start_date": iso_(now + s), "related_event_tickers": e} for t, s, e in (ms_[2:] if query.get("cursor") else ms_[:2])]})
Lg = K.Legs(rg, threading.Event())
Lg.stop.wait = lambda s=0: False
Lg.read_games()
kalshi_api._call = was_call
got_ = rg.db.execute("SELECT start, game FROM legs ORDER BY n").fetchall()
ok(pages == [("GET", "/milestones", None), ("GET", "/milestones", "x")] and got_ == [(now + 3600, "Arsenal vs Ipswich Town"), (now + 1800, "Quinn vs Hoole"), (None, None), (5, None)],
   f"each game's own start and teams, off Kalshi's list of games; a set's winner by its day and teams; men and women of one college the same day are never mixed ({got_})")
# 1-2, of five more: a parlay bought in pieces counted once; cash-outs said; a Polymarket game that moved
rp = K.Recorder(os.path.join(tempfile.mkdtemp(), "h.db"))
rp.db.executemany("INSERT INTO legs(n,tk,settle) VALUES(?,?,?)", [(1, "a", 1), (2, "b", 0), (3, "c", None)])
Q = "INSERT INTO kept(id,ts,k,price,ticker,legs,misses,others,part,dt,fills,held,hid) VALUES(7,?,?,?,?,?,0,0,0,0,1,0,0)"
rp.db.executemany(Q, [(i, 100, 0.5, "P1", "2") for i in range(17)] + [(20, 100, 0.5, "P2", "1"), (21, 100, 0.5, "P3", "3"), (22, -100, 0.7, "P3", "3"), (23, 100, 0.5, "P4", "3"), (24, -100, 0.3, "P4", "3"), (25, 10, 0.5, "P5", "3"), (26, 10, 0.5, "P5", "3")])
tp = K.totals(rp.db, "kalshi")[7]
ok([tp[k] for k in ("settled", "won", "sold", "open", "done", "hit", "out", "up", "live")] == [18, 1, 2, 2, 2, 1, 2, 1, 1], f"a record counts parlays: one bought in 17 pieces is one, two cashed out and one of those for a profit ({tp})")
ok(abs(K.Legs.due(now + 9000) - (now + 9000 + K.SOON_S)) <= 1, "a game to come: looked at 25 minutes after it starts")
ok(abs(K.Legs.due(now - 600, 420) - (now + 900)) < 3 and abs(K.Legs.due(now - 3600, 420) - (time.time() + 420)) < 3, "one that is on: every 7 minutes once it can be over")
rq = rp
rq.db.execute("INSERT INTO legs(n,tk,title,start) VALUES(9,'aec-cfb-tex-wake-2027-01-01','Texas ML',?)", (int(now) - 40000,))
class FP:   # noqa: E302
    asked = []
    market = staticmethod(lambda s: {"slug": s, "gameStartTime": iso_(now + 50000)})
    _settled_at = staticmethod(lambda s: FP.asked.append(s))
Lp, was_p = K.Legs(rq, threading.Event()), K._poly
import poly_combos  # noqa: E402
was_i, poly_combos.leg_info = poly_combos.leg_info, lambda m: {"yes": "Texas ML", "no": "Wake Forest ML", "lg": "CFB", "starts": (int(now) + 50000) * 1000}
Lp.stop.wait, K._poly = (lambda s=0: False), (lambda: FP)
gp = Lp.poly("aec-cfb-tex-wake-2027-01-01")
K._poly, poly_combos.leg_info = was_p, was_i
ok(gp[3] == int(now) + 50000 and gp[4] is None and not FP.asked and abs(gp[5] - time.time() - K.POLY_AGAIN_S) < 3, f"a Polymarket game that moved a day has its new start, and is read again in an hour ({gp})")
print("ALL COMBO IDS CHECKS PASS")
