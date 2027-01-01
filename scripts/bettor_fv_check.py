#!/usr/bin/env python3
"""bettor_fv.py: our fair kept beside a bettor's bets, and the score off it (Max, 12-31: "Follow sharp bettors"). No network, no real key.

  1. The open list: only what is still held and not decided, a game on or not, a Polymarket game line priced off its name.
  2. A fair is put on the bets made just before it, never on an old one; the close is the last before the start, and one read too long before it is no close.
  3. The score counts strong matches alone; "sharp" and "winning" need their number, days and margin, and are not given for three lucky ones.
     A near certain bet (95c or more) is in none of it.
  4. The recorder starting again takes the old rule's bets with it; a file of before the match columns is read, its bets in no score.
  5. Old bets are made one line a bettor and day, and no score moves, whether this file or combo_ids.py lets them go.
  6. The record by sport and by odds. 7. What copying them would have paid, at what the next person paid. 8. A bot by its pace.
MAKE=dir writes the files scripts/bettor_views_check.js reads. Expected final line: "ALL BETTOR FV CHECKS PASS"
"""
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
D = os.environ.get("MAKE") or tempfile.mkdtemp(prefix="bettor-fv-")
os.environ.update(NOVIG_LIVE_DIR=D, NBA_DATA_DIR=D)
sys.path.insert(0, SKILL)
import combo_ids as K  # noqa: E402
import bettor_fv as B  # noqa: E402

NOW, H = int(time.time()), 3600
A, C, E_ = "a" * 16, "b" * 16, "c" * 16


def ok(c, m):
    if not c:
        print("FAIL " + m)
        sys.exit(1)
    print("ok   " + m)


def files():
    k, p = K.Recorder(K.db_path("kalshi")), K.Recorder(K.db_path("poly"), "poly")
    for x in (k, p):
        have = {r[1] for r in x.db.execute("PRAGMA table_info(kept)")}
        for c, t in (("others", "INTEGER"), ("part", "REAL"), ("dt", "REAL")):
            if c not in have:
                x.db.execute(f"ALTER TABLE kept ADD COLUMN {c} {t}")
        x.db.execute("INSERT OR REPLACE INTO state VALUES('since',?)", (str(NOW - 40 * 86400),))
    k.db.executemany("INSERT INTO legs(n, tk, title, start, settle) VALUES(?,?,?,?,?)", [
        (1, "KXNBAGAME-27JAN01LALBOS-LAL", "Los Angeles L", NOW + 5 * H, None), (2, "KXNFLGAME-27JAN03DALNYG-DAL", "Dallas", NOW + 6 * H, None),
        (3, "KXNBAPTS-27JAN01LALBOS-LALLDONCIC77-30", "Luka Doncic: 30+", NOW + 5 * H, None), (4, "KXNBAGAME-27JAN01DENMIN-DEN", "Denver", NOW - H, None)])
    p.db.execute("INSERT INTO legs(n, tk, title, no, lg, start) VALUES(1,'aec-nba-lal-bos-2027-01-01','Lakers ML','Celtics ML','NBA',?)", (NOW + 5 * H,))
    ins = lambda x, i, ts, n, pr, t, lg, o=0, part=1.0: x.db.execute("INSERT INTO kept(id, ts, k, price, ticker, legs, misses, others, part, dt) VALUES(?,?,?,?,?,?,0,?,?,0.01)", (K.num(i), ts, n, pr, t, lg, o, part))   # noqa: E731
    ins(k, A, NOW - 60, 5000, 0.4, "KXMVE-1", "1,2")        # $2,000 on Lakers and Cowboys
    ins(k, C, NOW - 2 * H, 4000, 0.3, "KXMVE-2", "1,3", 2)  # another on the Lakers, a weak match
    ins(k, C, NOW - 120, 10000, 0.5, "KXMVE-3", "4,2")      # a game of it is on
    ins(k, E_, NOW - 90, 3000, 0.5, "KXMVE-4", "2,3")       # sold out again
    ins(k, E_, NOW - 80, -3000, 0.5, "KXMVE-4", "2,3")
    ins(k, E_, NOW - 70, 2500, 0.5, "KXMVE-5", "-1,-2")     # against both
    ins(k, A, NOW - 55, 2500, 0.999, "KXMVE-6", "1,2")      # near certain: in no list or score
    ins(p, A, NOW - 50, 3000, 0.45, "caec-1", "1")
    k.db.commit()
    p.db.commit()
    return k, p, ins


k, p, ins = files()
if os.environ.get("MAKE"):
    sys.exit(0)

o = B.open_ones()
ok([c["t"] for c in o["parlays"]] == ["KXMVE-2", "KXMVE-3", "KXMVE-5", "KXMVE-1", "caec-1"], f"1. one with a game on is listed, one sold is not ({[c['t'] for c in o['parlays']]})")
k.db.execute("UPDATE legs SET settle=1 WHERE n=4")
k.db.commit()
n_ = [c["t"] for c in B.open_ones()["parlays"]]
k.db.execute("UPDATE legs SET settle=0 WHERE n=4")
k.db.commit()
ok("KXMVE-3" in n_ and "KXMVE-3" not in [c["t"] for c in B.open_ones()["parlays"]], "1. it stays with a leg won, and goes once one has lost")
k.db.execute("UPDATE legs SET settle=NULL WHERE n=4")
k.db.commit()
ok([(x["no"], x["title"]) for x in o["parlays"][2]["legs"]] == [(True, "Los Angeles L"), (True, "Dallas")] and o["parlays"][0]["start"] == NOW + 5 * H, "1. its legs, a No among them, and the first start")
ok(o["poly"]["aec-nba-lal-bos-2027-01-01"] == {"sport": "nba", "game": "nba-lal-bos-2027-01-01", "starts": (NOW + 5 * H) * 1000}, "1. a Polymarket game line off its name")

so = B.sales(NOW - 100)
ok(len(so) == 1 and (so[0]["id"], so[0]["t"], so[0]["sold"], so[0]["k"], so[0]["left"]) == (E_, "KXMVE-4", 3000, 3000, 0) and abs(so[0]["back"] - (1500 - 52.5)) < 0.01 and abs(so[0]["paid"] - 1552.5) < 0.01
   and [x["title"] for x in so[0]["legs"]] == ["Dallas", "Luka Doncic: 30+"] and B.sales(NOW - 10) == [], f"1. a cash-out since a moment: what was sold and got back after the fee, beside what it cost; none before it ({so})")

s = B.put({"at": NOW, "fv": {"kalshi|KXMVE-1": 0.45, "kalshi|KXMVE-2": 0.36, "kalshi|KXMVE-6": 0.9, "poly|caec-1": 0.5}})
cost = 2000 + 5000 * 0.07 * 0.4 * 0.6
a = s["kalshi/" + A]
ok(a["n0"] == 1 and abs(a["edge0"] - (0.45 * 5000 / cost - 1)) < 1e-3 and a["n"] == 0 and a["label"] == "early", f"2. the edge when they bet, after the fee ({a})")
ok(s["kalshi/" + C]["n0"] == 0 and s["kalshi/" + C]["weak"] == 1, "3. a weak match is in no score, and is counted as left out")
ok([m["sure"] for m in B.marks("kalshi", A)] == [False, True] and B.mine().execute("SELECT count(*) FROM bet WHERE t='KXMVE-6'").fetchone()[0] == 0, "3. a bet at 95c or more is in no list or score, and is marked on its bettor's page")
ok((B.strong("kalshi", 0, 0.2), B.strong("kalshi", 1, 1.0), B.strong("poly", 0, 0.95), B.strong("poly", 0, 0.96), B.strong("poly", None, 1)) == (1, 0, 0, 1, None), "3. each book's bar for a strong match")
row = {(r["t"], r["fv0"]) for r in B.marks("kalshi", C)}
ok(("KXMVE-2", None) in row, "2. a fair two hours after a bet is not put on it")
B.put({"at": NOW + 60, "fv": {"kalshi|KXMVE-1": 0.6}})
ok([m["fv0"] for m in B.marks("kalshi", A) if not m["sure"]] == [0.45], "2. the first fair stays")
late = NOW + 5 * H + 100
ok(B.scores(now=late)["kalshi/" + A]["n"] == 0, "2. a last read five hours before the start is no close")
B.put({"at": NOW + 5 * H - 300, "fv": {"kalshi|KXMVE-1": 0.5}})
c1 = B.scores(now=late)["kalshi/" + A]
ok(c1["n"] == 1 and abs(c1["edge"] - (0.5 * 5000 / cost - 1)) < 1e-3 and c1["games"] == 2, "2. one five minutes before it is")
B.put({"at": NOW + 5 * H + 30, "fv": {"kalshi|KXMVE-1": 0.9}})
ok(abs(B.scores(now=late)["kalshi/" + A]["edge"] - c1["edge"]) < 1e-9, "2. a read after the start changes nothing")

day = lambda i: "d%02d" % i   # noqa: E731
good = [(0.04 + (0.05 if i % 2 else -0.05), day(i % 15)) for i in range(60)]
def tied(vals):   # one line a day, as they are kept
    L = {}
    for v, d in vals:
        L[d] = B.add(L.get(d), (1, v, [v]))
    return B.edge_of(list(L.values()))


n, m, se, rest = tied(good)
ok(B.label(60, 40, 15, m, se, rest) == "sharp" and B.label(49, 40, 15, m, se, rest) == "promising" and B.label(60, 40, 2, m, se, rest) == "early", "3. sharp takes 50 of them, 30 games and 14 days")
luck = [(-0.05, day(i % 15)) for i in range(57)] + [(5.0, day(i)) for i in range(3)]
n, m, se, rest = tied(luck)
ok(m > 0 and rest < 0 and B.label(60, 40, 15, m, se, rest) == "no", "3. three lucky ones do not make one sharp")
ok(tied([(0.5, "d1")] * 60)[2] is None, "3. a single day has no error to go by, so no label")

# 200 ended parlays at 2.00x, over 20 days: 75% won is winning, 52% is not
for i, w, n0 in (("d" * 16, 150, 100), ("e" * 16, 104, 400)):
    k.db.executemany("INSERT INTO legs(n, tk, title, start, settle) VALUES(?,?,?,?,?)", [(n0 + j, f"KXNBAGAME-{i[0]}{j}-X", "X", NOW - 86400, float((j * 7) % 200 < w)) for j in range(200)])
    for j in range(200):
        ins(k, i, NOW - 86400 * (1 + j % 20), 2000, 0.5, f"KXMVE-{i[0]}{j}", str(n0 + j))
k.db.commit()
s = B.scores()
d, e = s["kalshi/" + "d" * 16], s["kalshi/" + "e" * 16]
ok(d["label2"] == "winning" and d["done"] == 200 and d["won"] == 150 and 100 < d["exp"] < 106 and d["label"] == "early", f"3. winning is off results alone, whatever our fair says ({d})")
ok(d["sp"] == [["NBA", 200, 150, 103.5, 0.4493, 93000.0]] and d["od"][0][:3] == ["1.5x to 2x", 200, 150] and B.sport_of("kalshi", ["KXNBAGAME-1-X", "KXNFLTD-1-X"]) == "Mixed" and B.sport_of("poly", ["aec-cfb-byu-uga-2027-01-01"]) == "CFB" and B.sport_of("kalshi", ["KXNCAAWBGAME-1-A"]) == "WCBB", "6. the record by sport and by odds")
ok(e["label2"] == "" and e["won"] == 104, "3. a little over even is not")

# the same after both files have let the old bets go
k.db.execute("DELETE FROM kept WHERE ticker LIKE 'KXMVE-d%'")
k.db.commit()
b4 = B.scores(now=late)
ok(b4["kalshi/" + "d" * 16] == d and B.mine().execute("SELECT count(*) FROM done").fetchone()[0] == 200, "5. combo_ids.py folding its old bets changes no result, and what it let go is not looked for again")
B.roll(B.mine(), NOW + 9 * 86400)
af = B.scores(now=NOW + 9 * 86400)
left = B.mine().execute("SELECT (SELECT count(*) FROM bet), (SELECT count(*) FROM close)").fetchone()
ok(left == (0, 0) and af == b4, f"5. old bets made a line a day, every score as it was ({left})")
B.put({"at": NOW + 9 * 86400, "fv": {}})
ok(B.scores(now=NOW + 9 * 86400) == b4, "5. and still so a pass later")
ins(p, A, NOW - 40, 3000, 0.45, "caec-2", "1")
p.db.commit()
B.put({"at": NOW, "fv": {"poly|caec-2": 0.5}}, now=NOW)

# what copying them would have paid: somebody bought the same parlay four minutes later at shorter odds; nobody a second; a third's next buy came with a game on; then the first ends a winner
ok(not any("copy" in x for x in B.scores().values()), "7. nothing is said of a bet from before the next buys were looked for")
T1 = NOW - 2 * H
k.db.execute("UPDATE state SET v=? WHERE k='next_from'", (str(T1 - 10),))
for j, (t, n, o) in enumerate((("KXMVE-C1", 1000, 0), ("KXMVE-C2", 1000, 0), ("KXMVE-C3", 1000, 0), ("KXMVE-C4", 100, 0), ("KXMVE-C5", 1000, 2))):   # (C4: $40. C5: a weak match)
    ins(k, "7" * 16, T1, n, 0.4, t, "1,2" if j != 2 else "1,4", o)
k.db.executemany("INSERT INTO next VALUES(?,?,?,?,?,?)", [(K.num("7" * 16), "KXMVE-C1", T1, T1 + 240, 500, 0.45), (K.num("7" * 16), "KXMVE-C3", T1, NOW - H + 60, 500, 0.3)])
ins(k, "7" * 16, NOW - 300, 1000, 0.4, "KXMVE-C6", "1,2")   # (its half hour is not over)
k.db.commit()
B.put({"at": T1 + 60, "fv": {"kalshi|KXMVE-C1": 0.5}}, now=NOW)
x_, th = 1 / (0.45 + K.fee_of("kalshi", 1, 0.45)), 1 / (0.4 + K.fee_of("kalshi", 1, 0.4))
c = B.scores()["kalshi/" + "7" * 16]["copy"]
ok(c == {"asked": 3, "priced": 1, "odds": round(x_ / th - 1, 4), "evn": 1, "ev": round(0.5 * x_ - 1, 4), "done": 0, "ret": None}, f"7. one of three bought by another soon after, before its games; a small one, a weak match and one still waiting are left out ({c})")
k.db.execute("UPDATE legs SET settle=1 WHERE n IN (1, 2)")
k.db.commit()
c = B.scores()["kalshi/" + "7" * 16]["copy"]
B.put({"at": NOW, "fv": {}}, now=NOW)
ok(c["done"] == 1 and c["ret"] == round(x_ - 1, 4) and c["asked"] == 3 and B.scores()["kalshi/" + "7" * 16]["copy"] == c, f"7. it ends: a flat stake at the next person's odds, counted once ({c})")
k.db.execute("UPDATE legs SET settle=NULL WHERE n IN (1, 2)")
k.db.commit()
# a parlay lost at its first miss waits for its other games, as a winner does, whether or not combo_ids.py still has it by then; so does its copied price
L8 = "8" * 16
ins(k, L8, NOW - 600, 1000, 0.4, "KXMVE-L", "1,3")
ins(k, L8, NOW - 600, 1000, 0.4, "KXMVE-L2", "1")
k.db.execute("UPDATE legs SET settle=0 WHERE n=1")
k.db.commit()
s = B.scores()["kalshi/" + L8]
ok(s["done"] == 1 and s["won"] == 0 and B.mine().execute("SELECT count(*) FROM hold WHERE id=?", (L8,)).fetchone()[0] == 1, f"9. one lost with a game to come is not counted yet, one with none is ({s['done']})")
k.db.execute("DELETE FROM kept WHERE id=?", (K.num(L8),))
k.db.execute("UPDATE legs SET settle=NULL WHERE n=1")
k.db.commit()
s1 = B.scores()["kalshi/" + L8]["done"]
s2, s3 = (B.scores(now=NOW + 5 * H + B.OVER_S + 60)["kalshi/" + L8]["done"] for _ in range(2))
ok((s1, s2, s3) == (1, 2, 2) and not B.mine().execute("SELECT count(*) FROM hold").fetchone()[0], f"9. it is once they would be over, one time, though its bet is gone ({s1}, {s2}, {s3})")
# three quarters cashed out at 72.6c and the rest won, as on Max's screenshot of 1-1; all of one cashed out ahead and then lost
L0 = "6" * 16
k.db.execute("INSERT INTO legs(n,tk,start,settle) VALUES(61,'KXNCAAFGAME-27JAN01AAABBB-AAA',?,1),(62,'KXNBAGAME-27JAN01CCCDDD-CCC',?,0)", (NOW - 9 * H, NOW - 9 * H))
for t, n, p_, lg_ in (("KXMVE-S1", 18112, 0.29, "61"), ("KXMVE-S1", -13584, 0.726, "61"), ("KXMVE-S2", 1000, 0.4, "62"), ("KXMVE-S2", -1000, 0.6, "62")):
    ins(k, L0, NOW - 8 * H, n, p_, t, lg_)
k.db.commit()
s = B.scores()["kalshi/" + L0]
fee = lambda n, p_: K.fee_of("kalshi", n, p_)   # noqa: E731
made = [13584 * 0.726 - fee(13584, 0.726) + 4528 - 18112 * 0.29 - fee(18112, 0.29), 600 - fee(1000, 0.6) - 400 - fee(1000, 0.4)]
ok(s["done"] == 2 and s["won"] == 1 and abs(s["profit"] - sum(made)) < 1, f"10. cashed out early counts at what it really made, won or lost by the parlay ({s['done']}, {s['won']}, {s['profit']} for {sum(made):.0f})")
# 40 bets within an hour is a bot, 39 is not, and it stays one once the bets are gone
db_ = B.mine()
B.peaks(db_, "kalshi", [{"id": "f" * 16, "k": 1, "ts": NOW - 90 * j} for j in range(60)] + [{"id": "9" * 16, "k": 1, "ts": NOW - 92 * j} for j in range(39)] + [{"id": "9" * 16, "k": -1, "ts": NOW} for _ in range(9)])
B.peaks(db_, "kalshi", [{"id": "f" * 16, "k": 1, "ts": NOW}])
db_.commit()
s = B.scores()
ok(s["kalshi/" + "f" * 16]["bot"] == 40 and "bot" not in s.get("kalshi/" + "9" * 16, {}), "8. a bot by its pace, sales not counted, for good")

k.db.execute("UPDATE state SET v=? WHERE k='since'", (str(NOW + 1000),))
k.db.commit()
B.put({"at": NOW + 2000, "fv": {}})
ok(B.mine().execute("SELECT count(*) FROM bet WHERE book='kalshi'").fetchone()[0] == 0 and B.mine().execute("SELECT count(*) FROM bet").fetchone()[0] == 1, "4. a new start takes the old bets of that book")
x = sqlite3.connect(K.db_path("kalshi"))
for c in ("others", "part", "dt"):
    x.execute(f"ALTER TABLE kept DROP COLUMN {c}")
x.commit()
ok(all(b["strong"] is None for b in B.kept("kalshi")[0]), "4. a file with no match columns is read, no match told")
for args in (["--open"], ["--marks", "kalshi", A]):
    r = subprocess.run([sys.executable, os.path.join(SKILL, "bettor_fv.py")] + args, capture_output=True, text=True, stdin=subprocess.DEVNULL)
    ok(r.returncode == 0 and json.loads(r.stdout.strip().split("\n")[-1]) is not None, "4. run as server.js runs it: " + args[0] + (r.stderr[-300:] if r.returncode else ""))
print("ALL BETTOR FV CHECKS PASS")
