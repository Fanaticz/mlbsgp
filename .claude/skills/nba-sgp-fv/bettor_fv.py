#!/usr/bin/env python3
"""Our fair value kept beside each bet of the Bettors page, to tell a sharp bettor from a lucky one (Max, 12-31: "Think about what I'm trying to do.
Follow sharp bettors"; all 25 of the agents he had asked said to score a bettor on beating our fair, not on profit).

  python3 bettor_fv.py --open                      # every parlay of theirs with no game started, its bets, and what its legs are
  echo '{"at": 1798757000, "fv": {"kalshi|KXMVE-1": 0.41}}' | python3 bettor_fv.py --put   # those fairs kept; prints every bettor's score
  python3 bettor_fv.py --marks kalshi 43fc3733603f4830   # one bettor's bets with the fairs kept on them

server.js (bettorViews.js) runs the first each minute, prices the legs with combo_fv.py as the Parlays tab does, and hands the fairs to the second.
combo_ids.py's files are only read. Kept in a file of its own, bettor_fv.db, as none of it can be worked out later:
  bet    a bet's cost and contracts, and our fair on the parlay when it was made (the first read after it, within AT_BET_S)
  close  a parlay's last fair before its first game. It counts as the close when it was read within CLOSE_S of that start.
A bet of a parlay we have no fair on (a game on already, a sport we don't price) is in no score: the score says how many it is off.

The score (scores()): each parlay a bettor bought is one, its edge what our fair says it was worth over what it cost, fee and all. Only bets whose match is
strong count (strong()). A bet at NEAR_SURE (95c, about 1.05x) or shorter is in no score, list, alert or leg count: it is money put on a game all but over, and says
nothing of who picks well (Max, 12-31, of 15 bets of $2,500 at 1.00x: "What do we think this is??"). It stays on the bettor's own page. LABELS: "sharp" takes 50 of them with a close, 30 games and
14 days, the average edge above nothing by twice its error (bets of one day counted as tied together) and still above it without the best three.
Our fair is the market's, so somebody who knows more than the market can look bad beside it and still win (Max, 12-31: "Don't you think there are such things as successful
handicappers?"). So results have a label of their own, "winning", whatever the fair says: WINNING's 200 ended parlays over 14 days, a flat $1 on each up by three times its error (with
hundreds of bettors listed, twice would be passed by a few on luck alone), and still up without the best three.
Shown only: no price, stake or bet of the app reads any of this.
"""
import collections
import json
import os
import re
import sqlite3
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo_ids as K  # noqa: E402

AT_BET_S, CLOSE_S = 600, 900
NEAR_SURE = getattr(K, "NEAR_SURE", 0.95)   # (a contract's price before the fee; combo_ids.py's own, so its ranking and this agree)
SHARP, PROMISING = {"n": 50, "games": 30, "days": 14, "se": 2.0}, {"n": 20, "games": 10, "days": 3, "se": 1.0}
WINNING = {"n": 200, "days": 14, "se": 3.0}
BOOKS = ("kalshi", "poly")


def mine():
    db = sqlite3.connect(os.path.join(os.path.dirname(K.db_path("kalshi")), "bettor_fv.db"), timeout=20)
    db.executescript("""PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
      CREATE TABLE IF NOT EXISTS bet(book TEXT, id TEXT, t TEXT, ts INTEGER, k REAL, paid REAL, fv REAL, at INTEGER, games TEXT, strong INTEGER, PRIMARY KEY(book, id, t, ts)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS close(book TEXT, t TEXT, fv REAL, at INTEGER, start INTEGER, PRIMARY KEY(book, t)) WITHOUT ROWID;""")
    return db


def strong(book, others, part):
    """1 a strong match, 0 a weak one, None where the recorder did not say (a bet from before it did). Strong is no other ID's request in the moment; on Polymarket
    also 95.5% or more of what was asked for bought, as its requests say less."""
    return None if others is None or part is None else int(others == 0 and (book == "kalshi" or part >= 0.955))


def game_of(book, tk):
    if book == "kalshi":
        p = tk.split("-")
        return p[1] if len(p) > 1 else tk
    m = re.match(r"^[a-z]+-([a-z0-9-]+?\d{4}-\d\d-\d\d)", tk)
    return m.group(1) if m else tk


def kept(book):
    """(bets, legs, since): the bets kept, [{id, ts, k, paid, t, legs, misses, strong, sure}], and {a leg's number: (tk, title, no, lg, start, settle)}."""
    if not os.path.exists(K.db_path(book)):
        return [], {}, 0
    db = K.reading(book)
    has = {r[1] for r in db.execute("PRAGMA table_info(kept)")}
    more = "others, part" if {"others", "part"} <= has else "NULL, NULL"
    legs = {r[0]: r[1:] for r in db.execute("SELECT n, tk, title, no, lg, start, settle FROM legs")}
    st = dict(db.execute("SELECT k, v FROM state"))
    out = [{"id": K.hexed(i), "ts": ts, "k": k, "paid": k * p + K.fee_of(book, abs(k), p), "t": t, "legs": lg, "misses": m or 0, "strong": strong(book, o, part), "sure": p >= NEAR_SURE}
           for i, ts, k, p, t, lg, m, o, part in db.execute(f"SELECT id, ts, k, price, ticker, legs, misses, {more} FROM kept ORDER BY ts")]
    return out, legs, K.f(st.get("since"))


def numbers(lg):
    return [(x[0] == "-", int(x.lstrip("-"))) for x in (lg or "").split(",") if x]


def poly_info(tks, legs):
    """What combo_fv.py prices a Polymarket leg by: poly_combos.py's own read of the market, else (a game line) off its name and start."""
    import poly_combos
    got, path = {}, poly_combos.db_path()
    if path != ":memory:" and os.path.exists(path):
        db = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=10)
        try:
            for i in range(0, len(tks), 400):
                part = tks[i:i + 400]
                got.update((s, json.loads(j)) for s, j in db.execute(f"SELECT slug, j FROM legs WHERE slug IN ({','.join('?' * len(part))})", part))
        except sqlite3.Error as e:
            print(f"bettor_fv: poly_combos.db not read: {e}", file=sys.stderr)
    out = {}
    for t in tks:
        j, m = got.get(t), poly_combos.SLUG.match(t)
        if j:
            out[t] = {k: j[k] for k in ("sport", "game", "starts", "player", "stat", "line") if j.get(k) is not None}
        elif m and legs.get(t) and t.split("-")[0] != "astatc":   # (a player's needs his name)
            out[t] = {"sport": m.group(2), "game": m.group(1), "starts": legs[t] * 1000}
    return out


def open_ones():
    """{at, big_bet, parlays: [{book, t, legs: [{tk, no, title, lg, start}], misses, start, bets: [{id, me, ts, k, paid, strong}]}], poly}: those with no game started and something still held."""
    now, out, poly = time.time(), [], {}
    for book in BOOKS:
        bets, legs, _ = kept(book)
        me = ""
        if os.path.exists(K.db_path(book)):
            r = K.reading(book).execute("SELECT v FROM state WHERE k='me'").fetchone()
            me = K.key_of(r[0]) if r and r[0] else ""
        by, net = {}, collections.defaultdict(float)
        for b in bets:
            net[b["id"], b["t"]] += b["k"]
        for b in bets:
            if b["k"] <= 0 or b["sure"] or not b["legs"] or net[b["id"], b["t"]] <= 0.01 * b["k"]:
                continue
            c = by.get(b["t"])
            if c is None:
                L = [dict(zip(("tk", "title", "no_title", "lg", "start", "settle"), legs.get(n) or ("", None, None, None, None, None)), no=no) for no, n in numbers(b["legs"])]
                gone = any(x["settle"] is not None or (x["start"] and x["start"] <= now) for x in L)
                st = [x["start"] for x in L if x["start"]]
                c = by[b["t"]] = None if gone else {"book": book, "t": b["t"], "misses": b["misses"], "start": min(st) if len(st) == len(L) else None, "bets": [], "legs": L}
                by[b["t"]] = c or False
            if c:
                c["bets"].append({"id": b["id"], "me": b["id"] == me, "ts": b["ts"], "k": round(b["k"], 2), "paid": round(b["paid"], 2), "strong": b["strong"]})
        got = [c for c in by.values() if c]
        if book == "poly" and got:
            at = {x["tk"]: x["start"] for c in got for x in c["legs"] if x["start"]}
            poly = poly_info(sorted({x["tk"] for c in got for x in c["legs"]}), at)
        out += got
    return {"at": int(now), "big_bet": K.BIG_BET, "parlays": out, "poly": poly}


def put(said, now=None):
    """The fairs of one read, kept: a parlay's as its last before the start, and on every bet of it that has none yet and was made in the AT_BET_S before."""
    db, at = mine(), int(said["at"])
    fv = {tuple(k.split("|", 1)): p for k, p in (said.get("fv") or {}).items() if p and 0 < p < 1}
    for book in BOOKS:
        bets, legs, since = kept(book)
        had = {tuple(r) for r in db.execute("SELECT id, t, ts FROM bet WHERE book=?", (book,))}
        new, close = [], {}
        for b in bets:
            p = fv.get((book, b["t"]))
            if p is None or b["k"] <= 0 or b["sure"]:
                continue
            L = [legs.get(n) or ("",) + (None,) * 5 for _, n in numbers(b["legs"])]
            starts = [x[4] for x in L if x[4]]
            if starts and at < min(starts):
                close[b["t"]] = (book, b["t"], p, at, min(starts))
            if (b["id"], b["t"], b["ts"]) not in had and 0 <= at - b["ts"] <= AT_BET_S:
                new.append((book, b["id"], b["t"], b["ts"], b["k"], b["paid"], p, at, ",".join(sorted({game_of(book, x[0]) for x in L})), b["strong"]))
        # a bet with no fair when it was made can have one at the close: it is kept too, "fv" empty
        for b in bets:
            if b["k"] > 0 and not b["sure"] and (book, b["t"]) in fv and (b["id"], b["t"], b["ts"]) not in had and at - b["ts"] > AT_BET_S:
                new.append((book, b["id"], b["t"], b["ts"], b["k"], b["paid"], None, None, ",".join(sorted({game_of(book, (legs.get(n) or ("",))[0]) for _, n in numbers(b["legs"])})), b["strong"]))
        with db:
            db.executemany("INSERT OR IGNORE INTO bet VALUES(?,?,?,?,?,?,?,?,?,?)", new)
            db.executemany("INSERT OR REPLACE INTO close VALUES(?,?,?,?,?)", close.values())
            if since:   # (the recorder began again: a bet of the old rule may be another's)
                db.execute("DELETE FROM bet WHERE book=? AND ts<?", (book, int(since) - 60))
    return scores(db, now)


def edge_of(vals):
    """vals: [(edge, day)]. The average, its error with the bets of one day tied together, and the average without the best three."""
    n = len(vals)
    if not n:
        return None, None, None
    m, days = sum(v for v, _ in vals) / n, collections.defaultdict(float)
    for v, d in vals:
        days[d] += v - m
    c = len(days)
    se = (sum(x * x for x in days.values()) * c / (c - 1)) ** 0.5 / n if c > 1 else None
    rest = sorted(v for v, _ in vals)[:-3]
    return m, se, sum(rest) / len(rest) if rest else None


def label(n, games, days, m, se, rest):
    for name, L in (("sharp", SHARP), ("promising", PROMISING)):
        if n >= L["n"] and games >= L["games"] and days >= L["days"] and se is not None and m - L["se"] * se > 0 and (rest or 0) > 0:
            return name
    return "no" if n >= SHARP["n"] and games >= SHARP["games"] and days >= SHARP["days"] else "early"


def scores(db=None, now=None):
    """{"kalshi/43fc...": {n0, edge0 (at the bet), n, edge (at the close), games, days, label, weak, done, won, exp, profit, best}}. done to best are its ended parlays: how many
    won, how many the odds it paid said would, and its profit, with the best one's. label2 is "winning" or ""."""
    db, now, out = db or mine(), now or time.time(), {}
    closes = {(b, t): p for b, t, p, at, st in db.execute("SELECT book, t, fv, at, start FROM close") if st <= now and st - at <= CLOSE_S}
    held = {}
    for book, i, t, ts, k, paid, fv, games, sure in db.execute("SELECT book, id, t, ts, k, paid, fv, games, strong FROM bet"):
        r = held.setdefault((book, i), {}).setdefault(t, {"k": 0.0, "paid": 0.0, "k0": 0.0, "worth0": 0.0, "paid0": 0.0, "games": games, "day": time.strftime("%Y-%m-%d", time.gmtime(ts - 10 * 3600)), "strong": 1})
        if sure != 1:   # (a weak match, or one not told: in no score)
            r["weak"] = r.get("weak", 0) + 1
            continue
        r["k"] += k
        r["paid"] += paid
        if fv:
            r["worth0"] += fv * k
            r["paid0"] += paid
    for (book, i), P in held.items():
        first = [(r["worth0"] / r["paid0"] - 1, r["day"]) for r in P.values() if r["paid0"] > 0]
        last = [(closes[book, t] * r["k"] / r["paid"] - 1, r["day"]) for t, r in P.items() if r["paid"] > 0 and (book, t) in closes]
        games = {g for t, r in P.items() if r["paid"] > 0 and (book, t) in closes for g in r["games"].split(",")}
        (m0, _, _), (m, se, rest) = edge_of(first), edge_of(last)
        days = len({d for _, d in last})
        out[f"{book}/{i}"] = {"n0": len(first), "edge0": m0 and round(m0, 4), "n": len(last), "edge": m and round(m, 4), "games": len(games), "days": days,
                              "label": label(len(last), len(games), days, m, se, rest), "weak": sum(r.get("weak", 0) for r in P.values())}
    flat = {}
    for book in BOOKS:
        bets, legs, _ = kept(book)
        settle, by, seen = {n: x[5] for n, x in legs.items() if x[5] is not None}, {}, {}
        for b in bets:
            if b["k"] > 0 and b["sure"]:
                continue
            r = by.setdefault((b["id"], b["t"]), [0.0, 0.0, 0.0, b])
            r[0 if b["k"] > 0 else 2] += abs(b["k"])
            if b["k"] > 0:
                r[1] += b["paid"]
        for (i, t), (k, paid, sold, b) in by.items():
            if not k or sold:   # (one sold early did not end at its odds)
                continue
            if t not in seen:
                seen[t] = K.ended(b["legs"], b["misses"], settle)
            v = seen[t]
            if v is None:
                continue
            s = out.setdefault(f"{book}/{i}", {"n0": 0, "edge0": None, "n": 0, "edge": None, "games": 0, "days": 0, "label": "early", "weak": 0})
            got = k * v - paid
            flat.setdefault(f"{book}/{i}", []).append((got / paid, time.strftime("%Y-%m-%d", time.gmtime(b["ts"] - 10 * 3600))))
            s["done"], s["won"], s["exp"] = s.get("done", 0) + 1, s.get("won", 0) + (v > 0), s.get("exp", 0) + min(1.0, paid / k)
            s["profit"], s["best"] = s.get("profit", 0) + got, max(s.get("best", 0), got)
    for who, s in out.items():
        m, se, rest = edge_of(flat.get(who) or [])
        n, days = len(flat.get(who) or []), len({d for _, d in flat.get(who) or []})
        s["label2"] = "winning" if n >= WINNING["n"] and days >= WINNING["days"] and se is not None and m > WINNING["se"] * se and (rest or 0) > 0 else ""
        for k in ("exp", "profit", "best"):
            if k in s:
                s[k] = round(s[k], 2)
    return out


def marks(book, i):
    """One bettor's bets with a fair kept: [{t, ts, fv0, fv1 (the close), strong, sure}]."""
    db, now = mine(), time.time()
    closes = {t: p for t, p, at, st in db.execute("SELECT t, fv, at, start FROM close WHERE book=?", (book,)) if st <= now and st - at <= CLOSE_S}
    fv = {(t, ts): p for t, ts, p in db.execute("SELECT t, ts, fv FROM bet WHERE book=? AND id=?", (book, i))}
    return [{"t": b["t"], "ts": b["ts"], "fv0": fv.get((b["t"], b["ts"])), "fv1": closes.get(b["t"]), "strong": b["strong"], "sure": b["sure"]} for b in kept(book)[0] if b["id"] == i]


if __name__ == "__main__":
    if "--open" in sys.argv:
        r = open_ones()
    elif "--put" in sys.argv:
        r = put(json.load(sys.stdin))
    elif "--marks" in sys.argv:
        r = marks(*sys.argv[sys.argv.index("--marks") + 1:][:2])
    else:
        print(__doc__)
        sys.exit(2)
    print(json.dumps(r, separators=(",", ":")))
