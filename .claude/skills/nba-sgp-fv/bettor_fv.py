#!/usr/bin/env python3
"""Our fair value kept beside each bet of the Bettors page, to tell a sharp bettor from a lucky one (Max, 12-31: "Think about what I'm trying to do.
Follow sharp bettors"; all 25 of the agents he had asked said to score a bettor on beating our fair, not on profit).

  python3 bettor_fv.py --sales 1798763900           # what each of them cashed out of a parlay since then, with what it had cost
  python3 bettor_fv.py --open                      # every parlay of theirs not decided yet, its bets, and what its legs are
  echo '{"at": 1798757000, "fv": {"kalshi|KXMVE-1": 0.41}}' | python3 bettor_fv.py --put   # those fairs kept; prints every bettor's score
  python3 bettor_fv.py --marks kalshi 43fc3733603f4830   # one bettor's bets with the fairs kept on them

server.js (bettorViews.js) runs the first each minute, prices the legs with combo_fv.py as the Parlays tab does, and hands the fairs to the second.
combo_ids.py's files are only read. Kept in a file of its own, bettor_fv.db, as none of it can be worked out later:
  bet    a bet's cost and contracts, and our fair on the parlay when it was made (the first read after it, within AT_BET_S)
  close  a parlay's last fair before its first game. It counts as the close when it was read within CLOSE_S of that start.
  day    both, once older than KEEP_DAYS (or the file is over MAX_MB): one line a bettor and day, all the score needs of them
  res    the ended parlays, a line a bettor and day too, as combo_ids.py folds its oldest bets into totals; "done" is which it has counted of those still there.
         Each line has the day's parlays by sport ("sp") and by odds ("od") too, and what copying them made ("cp", "cq")
  copied what the next person paid for a bettor's parlay, half a minute to half an hour after their first bet on it (combo_ids.py's "next"), or that nobody bought it then. Real bets of
         others alone: no book is asked for a price (Kalshi's Rule 5.3 has requests made only for a bet that is meant)
  hold   an ended parlay with games still to come: one lost at its first miss. It is counted only once its last game would be over (OVER_S after the start), as its winners are: counted
         at once, the first days of every record were nearly all losers (12-31: 9 of 612 won where the odds said 72)
  peak   the most bets an ID made within an hour: BOT_HOUR or more is a bot, for good, as combo_ids.py lets old bets go
The volume (5 GB since 1-2) holds Max's own bets too, so this file stays small. A bet of a parlay we have no fair on (a game on already, a sport we don't price) is in no score: the score says how many it is off.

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
import hashlib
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
KEEP_DAYS, MAX_MB = 3, 60   # (3 days, as combo_ids.py keeps a bet: Max, 1-2: "Actually keep 3 days. I like that.")
COPY_USD = 100
OVER_S = int(3.5 * 3600)   # (a game is over and graded about this long after its start)
BOT_HOUR = 40   # (its rate and not its total: a keen person gets to hundreds in a month)
BANDS = ((1.5, "Under 1.5x"), (2, "1.5x to 2x"), (4, "2x to 4x"), (10, "4x to 10x"), (1e9, "10x and up"))
SPORTS = (("NBA", r"NBA"), ("NFL", r"NFL"), ("NHL", r"NHL"), ("MLB", r"MLB"), ("CBB", r"NCAAMB|CBB"), ("CFB", r"NCAAF|CFB"), ("WCBB", r"NCAAWB|WCBB"), ("Tennis", r"ATP|WTA|ITF|UTR|UNITEDCUP"),
          ("Soccer", r"EPL|UCL|UEL|LALIGA|LAL|SERIEA|SEA|BUNDESLIGA|BUN|LIGUE1|FL1|LG1|SPL|SAUDIPL|ALEAGUE|MLS|LIGAMX|FACUP|EFL|SOCCER"))


def mine():
    db = sqlite3.connect(os.path.join(os.path.dirname(K.db_path("kalshi")), "bettor_fv.db"), timeout=20)
    db.executescript("""PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
      CREATE TABLE IF NOT EXISTS bet(book TEXT, id TEXT, t TEXT, ts INTEGER, k REAL, paid REAL, fv REAL, at INTEGER, games TEXT, strong INTEGER, PRIMARY KEY(book, id, t, ts)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS close(book TEXT, t TEXT, fv REAL, at INTEGER, start INTEGER, PRIMARY KEY(book, t)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS day(book TEXT, id TEXT, day TEXT, j TEXT, PRIMARY KEY(book, id, day)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS res(book TEXT, id TEXT, day TEXT, j TEXT, PRIMARY KEY(book, id, day)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS done(book TEXT, h INTEGER, PRIMARY KEY(book, h)) WITHOUT ROWID;
      DROP TABLE IF EXISTS ask;
      CREATE TABLE IF NOT EXISTS copied(book TEXT, id TEXT, t TEXT, ts INTEGER, x REAL, fv REAL, theirs REAL, legs TEXT, misses INTEGER, over INTEGER DEFAULT 0, PRIMARY KEY(book, id, t)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS hold(book TEXT, h INTEGER, id TEXT, day TEXT, due INTEGER, j TEXT, PRIMARY KEY(book, h)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS hold_due ON hold(due);
      CREATE TABLE IF NOT EXISTS peak(book TEXT, id TEXT, n INTEGER, PRIMARY KEY(book, id)) WITHOUT ROWID;""")
    if db.execute("PRAGMA user_version").fetchone()[0] < 2:   # (12-31: the splits; 1-1: losers held until their games are over. What was counted before them is counted again, where combo_ids.py still has every bet)
        for book in BOOKS:
            if os.path.exists(K.db_path(book)) and not K.reading(book).execute("SELECT 1 FROM old LIMIT 1").fetchone():
                db.execute("DELETE FROM res WHERE book=?", (book,))
                db.execute("DELETE FROM done WHERE book=?", (book,))
                db.execute("DELETE FROM hold WHERE book=?", (book,))
        if not any(r[1] == "v" for r in db.execute("PRAGMA table_info(copied)")):
            db.executescript("ALTER TABLE copied ADD COLUMN v REAL; ALTER TABLE copied ADD COLUMN due INTEGER;")
        db.execute("PRAGMA user_version=2")
        db.commit()
    return db


def sport_of(book, tks):
    """A parlay's sport, "Mixed" for legs of two."""
    out = set()
    for tk in tks:
        s = re.match(r"^KX([A-Z0-9]+)-", tk) if book == "kalshi" else re.match(r"^stc(nba|nfl|nhl)", tk) or re.match(r"^[a-z]+-([a-z0-9]+)-", tk)
        s = s.group(1).upper() if s else ""
        out.add(next((n for n, r in SPORTS if re.match(r"(?:" + r + ")", s)), "Other"))
    return out.pop() if len(out) == 1 else "Mixed"


def peaks(db, book, bets):
    """The most bets of each ID within any 60 minutes, kept as the most ever seen."""
    was, by = dict(db.execute("SELECT id, n FROM peak WHERE book=?", (book,))), {}
    for b in bets:
        if b["k"] > 0:
            by.setdefault(b["id"], []).append(b["ts"])
    new = []
    for i, T in by.items():
        T.sort()
        a = most = 0
        for z, t in enumerate(T):
            while t - T[a] >= 3600:
                a += 1
            most = max(most, z - a + 1)
        if most > was.get(i, 0):
            new.append((book, i, most))
    db.executemany("INSERT OR REPLACE INTO peak VALUES(?,?,?)", new)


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
    legs = {r[0]: r[1:] for r in db.execute(f"SELECT n, tk, title, no, lg, start, settle, {K.game_of_legs(db)} FROM legs")}
    st = dict(db.execute("SELECT k, v FROM state"))
    out = [{"id": K.hexed(i), "ts": ts, "k": k, "paid": k * p + K.fee_of(book, abs(k), p), "t": t, "legs": lg, "misses": m or 0, "strong": strong(book, o, part), "sure": p >= NEAR_SURE}
           for i, ts, k, p, t, lg, m, o, part in db.execute(f"SELECT id, ts, k, price, ticker, legs, misses, {more} FROM kept ORDER BY ts")]
    return out, legs, K.f(st.get("since"))


def numbers(lg):
    return [(x[0] == "-", int(x.lstrip("-"))) for x in (lg or "").split(",") if x]


def poly_info(tks, legs, said=None):
    """What combo_fv.py prices a Polymarket leg by: poly_combos.py's own read of the market, else off its name and start, a player's off his words ("Dyson Daniels 2+ AST", said: {leg: words})."""
    import poly_combos
    stat = {v: k for k, v in poly_combos.WORD.items()}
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
        elif m and legs.get(t) and t.startswith("astatc-"):
            x = re.match(r"^(.+?) (\d+)\+ ([A-Z0-9+ ]+)$", str((said or {}).get(t) or ""))
            if x and x.group(3) in stat and not re.search(r" (?:[12]H|[1-4]Q|[1-3]P)$", x.group(1)):
                out[t] = {"sport": m.group(2), "game": m.group(1), "starts": legs[t] * 1000, "player": x.group(1), "stat": stat[x.group(3)], "line": int(x.group(2)) - 0.5}
    return out


def open_ones():
    """{at, big_bet, parlays: [{book, t, legs: [{tk, no, title, lg, start}], misses, start, bets: [{id, me, ts, k, paid, strong}]}], poly}: those not decided yet with something still held,
    a game on or not (Max, 1-1, of Big bets leaving out every live one: "I can take live bets. I'm fine with those showing")."""
    out, poly = [], {}
    for book in BOOKS:
        bets, legs, _ = kept(book)
        me = ""
        if os.path.exists(K.db_path(book)):
            r = K.reading(book).execute("SELECT v FROM state WHERE k='me'").fetchone()
            me = K.key_of(r[0]) if r and r[0] else ""
        by, net, all_ = {}, collections.defaultdict(float), collections.defaultdict(float)
        for b in bets:
            net[b["id"], b["t"]] += b["k"]
            all_[b["id"], b["t"]] += max(0, b["k"])
        for b in bets:
            if b["k"] <= 0 or b["sure"] or not b["legs"] or net[b["id"], b["t"]] <= 0.01 * b["k"]:
                continue
            c = by.get(b["t"])
            if c is None:
                L = [dict(zip(("tk", "title", "no_title", "lg", "start", "settle", "game"), legs.get(n) or ("", None, None, None, None, None)), no=no) for no, n in numbers(b["legs"])]
                gone = K.ended(b["legs"], b["misses"], {n: legs[n][5] for _, n in numbers(b["legs"]) if n in legs and legs[n][5] is not None}) is not None
                st = [x["start"] for x in L if x["start"]]
                c = by[b["t"]] = None if gone else {"book": book, "t": b["t"], "misses": b["misses"], "start": min(st) if len(st) == len(L) else None, "bets": [], "legs": L}
                by[b["t"]] = c or False
            if c:
                part = min(1.0, net[b["id"], b["t"]] / all_[b["id"], b["t"]])   # (some of it cashed out: what is still held, and what that cost)
                c["bets"].append({"id": b["id"], "me": b["id"] == me, "ts": b["ts"], "k": round(b["k"] * part, 2), "paid": round(b["paid"] * part, 2), "strong": b["strong"]})
        got = [c for c in by.values() if c]
        if book == "poly" and got:
            at = {x["tk"]: x["start"] for c in got for x in c["legs"] if x["start"]}
            poly = poly_info(sorted({x["tk"] for c in got for x in c["legs"]}), at, {x["tk"]: x["title"] for c in got for x in c["legs"]})
        out += got
    return {"at": int(time.time()), "big_bet": K.BIG_BET, "parlays": out, "poly": poly}


def sales(since):
    """[{book, id, me, t, ts, sold, back, k, paid, left, misses, legs: [{tk, no, title, no_title, lg, start, settle}]}]: what each big bettor cashed out of a parlay from `since` on
    (Max, 1-1: "If I take that bet when he took it, a notification that he cashed out would be great info"). sold contracts for back dollars after the fee, of the k bought for paid;
    left is what they still hold. One whose buy was not seen is left out: what it cost is not known."""
    out = []
    for book in BOOKS:
        bets, legs, _ = kept(book)
        me = ""
        if bets:
            r = K.reading(book).execute("SELECT v FROM state WHERE k='me'").fetchone()
            me = K.key_of(r[0]) if r and r[0] else ""
        by = {}
        for b in bets:
            r = by.setdefault((b["id"], b["t"]), {"k": 0.0, "paid": 0.0, "all": 0.0, "sold": 0.0, "back": 0.0, "ts": 0, "legs": b["legs"], "misses": b["misses"]})
            if b["k"] > 0:
                if not b["sure"]:
                    r["k"], r["paid"] = r["k"] + b["k"], r["paid"] + b["paid"]
                r["legs"] = r["legs"] or b["legs"]
                continue
            r["all"] -= b["k"]
            if b["ts"] >= since:
                r["sold"], r["back"], r["ts"] = r["sold"] - b["k"], r["back"] - b["paid"], max(r["ts"], b["ts"])
        for (i, t), r in by.items():
            if r["sold"] > 0 and r["k"] > 0 and r["legs"]:
                L = [dict(zip(("tk", "title", "no_title", "lg", "start", "settle", "game"), legs.get(n) or ("", None, None, None, None, None)), no=no) for no, n in numbers(r["legs"])]
                out.append({"book": book, "id": i, "me": i == me, "t": t, "ts": r["ts"], "sold": round(r["sold"], 2), "back": round(r["back"], 2), "k": round(r["k"], 2), "paid": round(r["paid"], 2),
                            "left": round(max(0.0, r["k"] - r["all"]), 2), "misses": r["misses"], "legs": L})
    return sorted(out, key=lambda x: x["ts"])


def put(said, now=None):
    """The fairs of one read, kept: a parlay's as its last before the start, and on every bet of it that has none yet and was made in the AT_BET_S before."""
    db, at = mine(), int(said["at"])
    fv = {tuple(k.split("|", 1)): p for k, p in (said.get("fv") or {}).items() if p and 0 < p < 1}
    for book in BOOKS:
        bets, legs, since = kept(book)
        with db:
            peaks(db, book, bets)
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
                db.execute("DELETE FROM copied WHERE book=? AND ts<?", (book, int(since) - 60))
                db.execute("DELETE FROM hold WHERE book=? AND day<?", (book, day_of(since)))
                for t in ("day", "res"):
                    db.execute(f"DELETE FROM {t} WHERE book=? AND day<?", (book, day_of(since)))
            nexts(db, book, bets, legs, now or time.time())
    roll(db, now or time.time())
    return scores(db, now)


def nexts(db, book, bets, legs, now):
    """A bettor's first bet on each parlay, from COPY_USD and a strong match: what the next person paid for it ("x", after the fee), or none once the half hour is over. One after a
    game of it started is none too: the odds were another bet's by then."""
    if not os.path.exists(K.db_path(book)):
        return
    src = K.reading(book)
    if not src.execute("SELECT 1 FROM sqlite_master WHERE name='next'").fetchone():
        return
    since = K.f((src.execute("SELECT v FROM state WHERE k='next_from'").fetchone() or [0])[0]) or now
    got = {(K.hexed(i), t, ts): (at, 1 / (p + K.fee_of(book, 1, p))) for i, t, ts, at, p in src.execute("SELECT id, ticker, ts, at, price FROM next")}
    had, first, new = {tuple(r) for r in db.execute("SELECT id, t FROM copied WHERE book=?", (book,))}, {}, []
    for b in bets:
        if b["k"] > 0:
            first.setdefault((b["id"], b["t"]), b)
    for (i, t), b in first.items():
        if (i, t) in had or b["ts"] < since or b["sure"] or b["strong"] != 1 or b["paid"] < COPY_USD or not b["legs"]:
            continue
        L = [legs.get(n) for _, n in numbers(b["legs"])]
        starts = [x[4] for x in L if x and x[4]]
        if len(L) < 2 or (starts and min(starts) <= b["ts"]):
            continue
        at, x = got.get((i, t, b["ts"]), (None, None))
        if x is None and now < b["ts"] + K.NEXT_S[1] + 120:
            continue
        x = None if x is None or not starts or min(starts) <= at else x
        fv = db.execute("SELECT fv FROM bet WHERE book=? AND id=? AND t=? AND ts=?", (book, i, t, b["ts"])).fetchone()
        new.append((book, i, t, b["ts"], x, fv and fv[0], b["k"] / b["paid"], b["legs"], b["misses"]))
    with db:
        db.executemany("INSERT OR IGNORE INTO copied(book, id, t, ts, x, fv, theirs, legs, misses) VALUES(?,?,?,?,?,?,?,?,?)", new)
        db.executemany("DELETE FROM copied WHERE book=? AND over=1 AND id=? AND t=?", [(book, *h) for h in had - set(first)])


def day_of(ts):
    return time.strftime("%Y-%m-%d", time.gmtime(ts - 10 * 3600))   # (a day ends at about 4 AM in Chicago)


def add(into, vals):
    """One more of a line's sums: [how many, their sum, the best three]."""
    n, m, top = into or (0, 0.0, [])
    return [n + vals[0], m + vals[1], sorted(top + vals[2])[-3:]]


def held_of(db, before=None):
    """{(book, id): {parlay: what its strong bets cost and were worth}} off the bets still kept one by one."""
    held = {}
    for book, i, t, ts, k, paid, fv, games, sure in db.execute("SELECT book, id, t, ts, k, paid, fv, games, strong FROM bet" + (" WHERE ts<?" if before else ""), (before,) if before else ()):
        r = held.setdefault((book, i), {}).setdefault(t, {"k": 0.0, "paid": 0.0, "worth0": 0.0, "paid0": 0.0, "games": games, "ts": ts, "weak": 0})
        r["ts"] = min(ts, r["ts"])
        if sure != 1:   # (a weak match, or one not told: in no score)
            r["weak"] += 1
            continue
        r["k"] += k
        r["paid"] += paid
        if fv:
            r["worth0"] += fv * k
            r["paid0"] += paid
    return held


def lines(book, P, closes, L=None):
    """A bettor's parlays added to its lines, {day: {"b": the edge when they bet, "c": at the close, "g": games of those, "w": weak ones}}."""
    L = L or {}
    for t, r in P.items():
        d = L.setdefault(day_of(r["ts"]), {})
        d["w"] = d.get("w", 0) + r["weak"]
        if r["paid0"] > 0:
            e = r["worth0"] / r["paid0"] - 1
            d["b"] = add(d.get("b"), (1, e, [e]))
        if r["paid"] > 0 and (book, t) in closes:
            e = closes[book, t] * r["k"] / r["paid"] - 1
            d["c"], d["g"] = add(d.get("c"), (1, e, [e])), sorted(set(d.get("g") or []) | set(r["games"].split(",")))
    return L


def closes_of(db, now):
    return {(b, t): p for b, t, p, at, st in db.execute("SELECT book, t, fv, at, start FROM close") if st <= now and st - at <= CLOSE_S}


def lines_kept(db, table):
    out = {}
    for book, i, d, j in db.execute(f"SELECT book, id, day, j FROM {table}"):
        out.setdefault((book, i), {})[d] = json.loads(j)
    return out


def roll(db, now):
    """The oldest bets made one line a bettor and day. A parlay goes whole, and only once its games are on: until then its close is not in."""
    size = lambda: (db.execute("PRAGMA page_count").fetchone()[0] - db.execute("PRAGMA freelist_count").fetchone()[0]) * db.execute("PRAGMA page_size").fetchone()[0] / 1e6   # noqa: E731
    for days in (KEEP_DAYS, 2, 1, 0.25):
        before = int(now - days * 86400)
        if (days == KEEP_DAYS or size() > MAX_MB) and db.execute("SELECT 1 FROM bet WHERE ts<? LIMIT 1", (before,)).fetchone():
            wait = {(b, t) for b, t, st in db.execute("SELECT book, t, start FROM close WHERE start>?", (now - 600,))}
            wait |= {(b, t) for b, t in db.execute("SELECT DISTINCT book, t FROM bet WHERE ts>=?", (before,))}
            closes, was, new, gone = closes_of(db, now), lines_kept(db, "day"), [], []
            for (book, i), P in held_of(db, before).items():
                P = {t: r for t, r in P.items() if (book, t) not in wait}
                new += [(book, i, d, json.dumps(j)) for d, j in lines(book, P, closes, was.get((book, i))).items()] if P else []
                gone += [(book, i, t) for t in P]
            with db:
                db.executemany("INSERT OR REPLACE INTO day VALUES(?,?,?,?)", new)
                db.executemany("DELETE FROM bet WHERE book=? AND id=? AND t=?", gone)
                db.execute("DELETE FROM close WHERE start<? AND NOT EXISTS (SELECT 1 FROM bet WHERE bet.book=close.book AND bet.t=close.t)", (now - 600,))


def quoted(q, x, fv, theirs):
    """One more in a line's sums: [parlays, those somebody bought next, those odds over theirs, of them with a fair, the EV at those odds]."""
    q = q or [0, 0, 0.0, 0, 0.0]
    return [q[0] + 1, q[1] + bool(x), q[2] + (x / theirs - 1 if x else 0), q[3] + bool(x and fv), q[4] + (fv * x - 1 if x and fv else 0)]


def split_of(L, by):
    """{a sport or a band: [parlays, won, what their odds said, the average return of a flat stake, profit]} over a bettor's days, the most first."""
    out = {}
    for x in L.values():
        for k, r in (x.get(by) or {}).items():
            out[k] = [a + b for a, b in zip(out.get(k) or [0, 0, 0.0, 0.0, 0.0], r)]
    order = [n for _, n in BANDS]
    return [[k, r[0], r[1], round(r[2], 1), round(r[3] / r[0], 4), round(r[4], 2)] for k, r in sorted(out.items(), key=lambda x: order.index(x[0]) if by == "od" else -x[1][0])]


def due_of(lg, legs, now):
    """When an ended parlay is counted: now, or once the last of its games still on or to come would be over."""
    left = [x[4] for x in (legs.get(n) for _, n in numbers(lg)) if x and x[5] is None and x[4]]
    return max([int(now)] + [int(s) + OVER_S for s in left])


def results(db, now=None):
    """Every ended parlay counted once into "res", before combo_ids.py folds it away: {(book, id): {day: {"r": the returns of a flat $1, "won", "exp", "profit", "best"}}}."""
    all_, now = lines_kept(db, "res"), now or time.time()
    for book in BOOKS:
        bets, legs, _ = kept(book)
        settle, by, seen, touched, new, here, held = {n: x[5] for n, x in legs.items() if x[5] is not None}, {}, {}, set(), [], set(), []
        had = {h for h, in db.execute("SELECT h FROM done WHERE book=?", (book,))}
        for b in bets:
            if b["k"] > 0 and b["sure"]:
                continue
            r = by.setdefault((b["id"], b["t"]), [0.0, 0.0, 0.0, 0.0, b])
            r[0 if b["k"] > 0 else 2] += abs(b["k"])
            r[1 if b["k"] > 0 else 3] += abs(b["paid"])
            if b["k"] > 0 and not (r[4]["k"] > 0):   # (its day is its first bet's)
                r[4] = b
        for (i, t), (k, paid, sold, back, b) in by.items():
            h = int.from_bytes(hashlib.blake2b(f"{i}|{t}".encode(), digest_size=8).digest(), "big") >> 1
            if h in had:
                here.add(h)
                continue
            if not k:
                continue
            if t not in seen:
                seen[t] = K.ended(b["legs"], b["misses"], settle)
            v = seen[t]
            if v is None:
                continue
            # (cashed out, all of it or some: "won" is whether the parlay hit, as its odds are about that, and the money is what was really made. Left out, as they were, the ones sold
            #  while ahead were missing from the record. More sold than bought is from before we looked: that part's price is not known)
            if sold > k:
                back, sold = back * k / sold, k
            d = day_of(b["ts"])
            tks = [(legs.get(n) or ("",))[0] for _, n in numbers(b["legs"])]
            held.append((book, h, i, d, due_of(b["legs"], legs, now), json.dumps([k, paid, v, sport_of(book, tks), round(back + (k - sold) * v - paid, 4)])))
            new.append((book, h))
        due = [(h, i, d, *json.loads(j)) for h, i, d, _, j in db.execute("SELECT h, id, day, due, j FROM hold WHERE book=? AND due<=?", (book, int(now)))]
        due += [(h, i, d, *json.loads(j)) for _, h, i, d, at, j in held if at <= now]
        held = [x for x in held if x[4] > now]
        for _, i, d, k, paid, v, sport, got in due:
            j = all_.setdefault((book, i), {}).setdefault(d, {})
            j["r"] = add(j.get("r"), (1, got / paid, [got / paid]))
            j["won"], j["exp"] = j.get("won", 0) + (v > 0), j.get("exp", 0) + min(1.0, paid / k)
            j["profit"], j["best"] = j.get("profit", 0) + got, max(j.get("best", 0), got)
            for by_, key in (("sp", sport), ("od", next(n for m, n in BANDS if k / paid < m))):
                r = j.setdefault(by_, {}).get(key) or [0, 0, 0.0, 0.0, 0.0]
                j[by_][key] = [r[0] + 1, r[1] + (v > 0), r[2] + min(1.0, paid / k), r[3] + got / paid, r[4] + got]
            touched.add((i, d))
        # what a flat stake at the next person's odds made, held to the end whatever the bettor did
        gone = []
        ends = []
        for i, t, ts, x, fv, theirs, lg, misses, v, at in db.execute("SELECT id, t, ts, x, fv, theirs, legs, misses, v, due FROM copied WHERE book=? AND over=0", (book,)):
            if v is None:
                v = K.ended(lg, misses, settle)
                at = None if v is None else due_of(lg, legs, now)
                if v is not None and at > now:
                    ends.append((v, at, book, i, t))
            if (v is None and ts > now - 30 * 86400) or (v is not None and at > now):
                continue
            j, d = all_.setdefault((book, i), {}).setdefault(day_of(ts), {}), day_of(ts)
            j["cq"] = quoted(j.get("cq"), x, fv, theirs)
            if x and v is not None:
                j["cp"] = add(j.get("cp"), (1, x * v - 1, [x * v - 1]))
            touched.add((i, d))
            gone.append((book, i, t))
        with db:
            db.executemany("UPDATE copied SET v=?, due=? WHERE book=? AND id=? AND t=?", ends)
            db.executemany("INSERT OR IGNORE INTO hold VALUES(?,?,?,?,?,?)", held)
            db.execute("DELETE FROM hold WHERE book=? AND due<=?", (book, int(now)))
            db.executemany("UPDATE copied SET over=1 WHERE book=? AND id=? AND t=?", gone)   # (kept until combo_ids.py lets the bet go, so as not to be counted again)
            db.executemany("INSERT OR REPLACE INTO res VALUES(?,?,?,?)", [(book, i, d, json.dumps(all_[book, i][d])) for i, d in touched])
            db.executemany("INSERT OR IGNORE INTO done VALUES(?,?)", new)
            db.executemany("DELETE FROM done WHERE book=? AND h=?", [(book, h) for h in had - here])
    return all_


def edge_of(L):
    """L: a bettor's days, each [how many, their sum, the best three]. (How many, the average, its error with the bets of one day tied together, the average without the best three)."""
    L = [x for x in L if x]
    n, c = sum(x[0] for x in L), len(L)
    if not n:
        return 0, None, None, None
    m = sum(x[1] for x in L) / n
    se = (sum((x[1] - x[0] * m) ** 2 for x in L) * c / (c - 1)) ** 0.5 / n if c > 1 else None
    return n, m, se, (m * n - sum(sorted(v for x in L for v in x[2])[-3:])) / (n - 3) if n > 3 else None


def label(n, games, days, m, se, rest):
    for name, L in (("sharp", SHARP), ("promising", PROMISING)):
        if n >= L["n"] and games >= L["games"] and days >= L["days"] and se is not None and m - L["se"] * se > 0 and (rest or 0) > 0:
            return name
    return "no" if n >= SHARP["n"] and games >= SHARP["games"] and days >= SHARP["days"] else "early"


def scores(db=None, now=None):
    """{"kalshi/43fc...": {n0, edge0 (at the bet), n, edge (at the close), games, days, label, weak, done, won, exp, profit, best}}. done to best are its ended parlays: how many
    won, how many the odds it paid said would, and its profit, with the best one's. label2 is "winning" or ""."""
    db, now, out = db or mine(), now or time.time(), {}
    closes, days = closes_of(db, now), lines_kept(db, "day")
    for (book, i), P in held_of(db).items():
        days[book, i] = lines(book, P, closes, days.get((book, i)))
    for (book, i), L in days.items():
        (n0, m0, _, _), (n, m, se, rest) = edge_of([x.get("b") for x in L.values()]), edge_of([x.get("c") for x in L.values()])
        games, c = len({g for x in L.values() for g in x.get("g") or []}), sum("c" in x for x in L.values())
        out[f"{book}/{i}"] = {"n0": n0, "edge0": m0 and round(m0, 4), "n": n, "edge": m and round(m, 4), "games": games, "days": c,
                              "label": label(n, games, c, m, se, rest), "label2": "", "weak": sum(x.get("w", 0) for x in L.values())}
    none = {"n0": 0, "edge0": None, "n": 0, "edge": None, "games": 0, "days": 0, "label": "early", "label2": "", "weak": 0}
    ended, live = results(db, now), {}
    for book, i, x, fv, theirs in db.execute("SELECT book, id, x, fv, theirs FROM copied WHERE over=0"):
        live[book, i] = quoted(live.get((book, i)), x, fv, theirs)
    for book, i in set(ended) | set(live):
        L = ended.get((book, i)) or {}
        q = [sum(x) for x in zip(live.get((book, i)) or [0] * 5, *(x["cq"] for x in L.values() if x.get("cq")))]
        cp = [x["cp"] for x in L.values() if x.get("cp")]
        if q[0]:
            n = sum(x[0] for x in cp)
            out.setdefault(f"{book}/{i}", dict(none))["copy"] = {"asked": q[0], "priced": q[1], "odds": round(q[2] / q[1], 4) if q[1] else None, "evn": q[3], "ev": round(q[4] / q[3], 4) if q[3] else None,
                                                                "done": n, "ret": round(sum(x[1] for x in cp) / n, 4) if n else None}
    for book, i, n in db.execute("SELECT book, id, n FROM peak WHERE n>=?", (BOT_HOUR,)):
        out.setdefault(f"{book}/{i}", dict(none))["bot"] = n
    for (book, i), L in ended.items():
        L = {d: x for d, x in L.items() if x.get("r")}   # (a day may have a copied price alone)
        if not L:
            continue
        s = out.setdefault(f"{book}/{i}", dict(none))
        s.update(sp=split_of(L, "sp"), od=split_of(L, "od"))
        n, m, se, rest = edge_of([x["r"] for x in L.values()])
        s.update(done=n, won=sum(x["won"] for x in L.values()), exp=round(sum(x["exp"] for x in L.values()), 2), profit=round(sum(x["profit"] for x in L.values()), 2), best=round(max(x["best"] for x in L.values()), 2))
        if n >= WINNING["n"] and len(L) >= WINNING["days"] and se is not None and m > WINNING["se"] * se and (rest or 0) > 0:
            s["label2"] = "winning"
    return out


def marks(book, i):
    """One bettor's bets with a fair kept: [{t, ts, fv0, fv1 (the close, for a bet made before it), strong, sure}]."""
    db, now = mine(), time.time()
    closes = {t: (p, st) for t, p, at, st in db.execute("SELECT t, fv, at, start FROM close WHERE book=?", (book,)) if st <= now and st - at <= CLOSE_S}
    fv = {(t, ts): p for t, ts, p in db.execute("SELECT t, ts, fv FROM bet WHERE book=? AND id=?", (book, i))}
    return [{"t": b["t"], "ts": b["ts"], "fv0": fv.get((b["t"], b["ts"])), "fv1": closes[b["t"]][0] if b["t"] in closes and b["ts"] < closes[b["t"]][1] else None, "strong": b["strong"], "sure": b["sure"]} for b in kept(book)[0] if b["id"] == i]


if __name__ == "__main__":
    if "--open" in sys.argv:
        r = open_ones()
    elif "--sales" in sys.argv:
        r = sales(float(sys.argv[sys.argv.index("--sales") + 1]))
    elif "--put" in sys.argv:
        r = put(json.load(sys.stdin))
    elif "--marks" in sys.argv:
        r = marks(*sys.argv[sys.argv.index("--marks") + 1:][:2])
    else:
        print(__doc__)
        sys.exit(2)
    print(json.dumps(r, separators=(",", ":")))
