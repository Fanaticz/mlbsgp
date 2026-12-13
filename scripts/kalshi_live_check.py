#!/usr/bin/env python3
"""Kalshi's live feed (kalshi_live.py) against a fake Kalshi (fixtures/fake_kalshi.py) on this machine. No network,
no real key: the check makes an RSA key at run time and gives the fake its public half.

  1. the upgrade is signed with the key; the listing (paged) becomes the subscription, in chunks, started markets
     and a ticker the websocket doesn't know left out
  2. a snapshot gives the right Yes bid, Yes ask and size; deltas move them; a side emptied is 0.0 / 1.0, size null
  3. a missed message (a seq gap) is mended on the same connection; Pings are answered; a subscription Kalshi ends
     (a buffer overflow, 12-13) is made again, that one alone; the markets split across subscriptions
  9. a subscription that goes quiet (ended with nothing said) is made again
  4. a relist adds a new market and drops a closed one, with a new index file
  5. a dropped connection comes back
  6. the index has the right sport / name / stat / line keys, one game a player (the soonest), no game lines
  7. the live file is rewritten every second; the status file is the same without "m"
  8. a wrong key is refused, and the status says why; a stopped feed says so; the key is never in the log
Expected final line: "ALL KALSHI LIVE CHECKS PASS"
"""
import calendar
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

from cryptography.hazmat.primitives import serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import rsa  # noqa: E402

import scan_kalshi as sk  # noqa: E402  TIP_S
os.environ["LEG_DEPTH_USD"] = "0"   # the books' bookkeeping, priced off the top: depth_check.py walks them to $1,000 (12-10)
from fake_kalshi import FakeKalshi  # noqa: E402

fails = 0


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
        except (OSError, ValueError, KeyError, TypeError, IndexError):
            pass
        time.sleep(step)
    return None


def make_key():
    k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    priv = k.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    pub = k.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    return priv, pub


def occ(hours):
    """An occurrence_datetime for a game that starts `hours` from now (Kalshi's is about TIP_S after the start)."""
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + sk.TIP_S + hours * 3600))


def prop(series, game, name, line, hours, tail=None):
    n = int(line + 0.5)
    t = f"{series}-{game}-{tail or name.split()[-1][:5].upper()}{n}"
    return {"ticker": t, "event_ticker": f"{series}-{game}", "occurrence_datetime": occ(hours), "status": "active",
            "floor_strike": line, "yes_sub_title": f"{name}: {n}+", "title": f"{name}: {n}+ {series}"}


def gl(series, game, tail, hours, line=None):
    m = {"ticker": f"{series}-{game}-{tail}", "event_ticker": f"{series}-{game}", "occurrence_datetime": occ(hours),
         "status": "active", "yes_sub_title": tail, "title": f"{tail} wins"}
    if line is not None:
        m["floor_strike"] = line
    return m


G, G2 = "26DEC05LALBOS", "26DEC06LALPHX"
T1 = prop("KXNBAPTS", G, "LeBron James", 24.5, 2)
T2 = prop("KXNBAPTS", G, "LeBron James", 29.5, 2)
TOM = prop("KXNBAPTS", G2, "LeBron James", 24.5, 26)          # tomorrow's game: watched, not indexed
STARTED = prop("KXNBAPTS", G, "Anthony Davis", 19.5, -1)       # started an hour ago: not watched
T3 = prop("KXNBAREB", "26DEC05DENUTA", "Nikola Jokić", 9.5, 3)
PRA = prop("KXNBAPRA", G, "LeBron James", 39.5, 2)
DD = prop("KXNBA2D", G, "LeBron James", 0.5, 2)
STL = prop("KXNBASTL", "26DEC05MILNYK", "Jrue Holiday", 1.5, 2)
GHOST = prop("KXNBAAST", G, "Austin Reaves", 5.5, 2)           # listed, unknown to the websocket
NFL = prop("KXNFLRECYDS", "26DEC06CINPIT", "Ja'Marr Chase", 74.5, 30)
NHL = prop("KXNHLGOAL", "26DEC05EDMCGY", "Connor McDavid", 0.5, 4)
LINES = [gl("KXNBAGAME", G, "LAL", 2), gl("KXNBASPREAD", G, "LAL5", 2, 5.5), gl("KXNFLSPREAD", "26DEC06CINPIT", "CIN3", 30, 3.5),
         gl("KXNCAAMBTOTAL", "26DEC05DUKEUNC", "150", 1, 149.5), gl("KXNCAAFGAME", "26DEC06BAMAUGA", "BAMA", 40)]
NEW = prop("KXNBAPTS", G, "Austin Reaves", 14.5, 2)            # listed later, by the relist
SERIES = {"KXNBAPTS": [T1, T2, TOM, STARTED], "KXNBAREB": [T3], "KXNBAPRA": [PRA], "KXNBA2D": [DD], "KXNBASTL": [STL],
          "KXNBAAST": [GHOST], "KXNFLRECYDS": [NFL], "KXNHLGOAL": [NHL]}
for m in LINES:
    SERIES.setdefault(m["ticker"].split("-")[0], []).append(m)
WANT = {m["ticker"] for ms in SERIES.values() for m in ms} - {STARTED["ticker"], GHOST["ticker"]}

priv, pub = make_key()
kid = "aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb"
fake = FakeKalshi(SERIES, kid, pub, page=3, ping_s=1.0, unknown=[GHOST["ticker"]])
fake.set_book(T1["ticker"], [["0.4000", "300.00"], ["0.4500", "120.00"]], [["0.5000", "80.00"], ["0.5200", "40.00"]])
fake.set_book(T2["ticker"], [["0.1000", "10.00"]], [["0.8000", "5.00"]])
fake.set_book(T3["ticker"], [["0.5500", "100.00"]], [["0.4000", "60.00"]])
fake.set_book(NHL["ticker"], [["0.3100", "500.00"]], [])
port = fake.start()

d = tempfile.mkdtemp(prefix="kslive-")
open(os.path.join(d, "kalshi_live_index.3.json"), "w").write("{}")   # a file of an earlier run: never reused, cleared
env = dict(os.environ, KALSHI_HOST=f"http://127.0.0.1:{port}", KALSHI_WS_URL=f"ws://127.0.0.1:{port}/trade-api/ws/v2",
           KALSHI_KEY_ID=kid, KALSHI_PRIVATE_KEY=priv, NOVIG_LIVE_DIR=d, KALSHI_LIVE_REFRESH_S="3", KALSHI_LIVE_CHUNK="4",
           KALSHI_LIVE_SUB_MAX="8", KALSHI_LIVE_QUIET_S="0",
           PYTHONUNBUFFERED="1")
for k in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "NV_QUOTES"):
    env.pop(k, None)
logf = open(os.path.join(d, "feed.log"), "w")
feed = subprocess.Popen([sys.executable, os.path.join(SKILL, "kalshi_live.py"), "--stream"], env=env, stderr=logf)


def live():
    return json.load(open(os.path.join(d, "kalshi_live.json")))


def status():
    return json.load(open(os.path.join(d, "kalshi_live_status.json")))


def row(t):
    return live()["m"].get(t)


def index():
    return json.load(open(os.path.join(d, live()["index"])))


try:
    # ------------------------------------------------------------------------------------------- 1. up, subscribed
    up = wait(lambda: live()["state"] == "live" and live()["n"] == len(WANT), 30)
    ok(bool(up), f"the feed comes up live with every market listed ({live().get('n')} of {len(WANT)})")
    ok(fake.stats["connections"] == 1 and fake.stats["bad_sig"] == 0, "the upgrade is signed with the key (RSA-PSS), and taken")
    ok(fake.subs() == WANT, "the listing becomes the subscription: props and game lines, a started game's market left out")
    ok(fake.stats["cursor_pages"] >= 1 and set(SERIES) <= set(fake.stats["listing"]), "every series the scanners read is listed, cursor pages followed")
    ok(all(n <= 4 for n in fake.stats["add"]) and len(fake.stats["add"]) >= 2, f"tickers added in chunks of KALSHI_LIVE_CHUNK ({fake.stats['add']})")
    sz = fake.sid_sizes()
    ok(len(sz) >= 2 and all(n <= 8 for n in sz) and sum(sz) == len(WANT),
       f"the markets split across subscriptions of up to KALSHI_LIVE_SUB_MAX (12-13; sizes {sz})")
    ok(GHOST["ticker"] not in live()["m"] and fake.stats["refused"] >= 1, "a ticker the websocket doesn't know is found and left out")
    BLh = json.load(open(os.path.join(d, "kalshi_list.json")))
    BLs = json.load(open(os.path.join(d, "kalshi_list.KXNBAPTS.json")))
    ok(set(SERIES) <= set(BLh["parts"]) and time.time() - BLh["at"] < 30 and isinstance(BLs, list) and BLs,
       "the list as read is saved for the scanners (book_lists: kalshi_list.json and a file a series)")
    L = live()
    ok(L["book"] == "kalshi" and L["index"] == f"kalshi_live_index.{L['gen']}.json" and L["gen"] > 3 and L["why"] is None,
       f"the live file names its index (gen {L['gen']}, after the earlier run's 3)")

    # ------------------------------------------------------------------------------------------- 2. books
    r = row(T1["ticker"])
    ok(r[:3] == [0.45, 0.48, 40.0], f"snapshot: Yes bid 0.45, Yes ask 1 - 0.52 = 0.48, size min(120, 40) = 40 ({r[:3]})")
    ok(row(NHL["ticker"])[:3] == [0.31, 1.0, None], "a snapshot with no No side: ask 1.0, size null")
    ok(row(LINES[0]["ticker"])[:3] == [0.0, 1.0, None], "an empty book: 0.0 / 1.0, size null")
    t0 = r[3]
    time.sleep(0.05)
    fake.move(T1["ticker"], "yes", "0.4700", 50)
    r = wait(lambda: row(T1["ticker"])[0] == 0.47 and row(T1["ticker"]), 5)
    ok(bool(r) and r[:3] == [0.47, 0.48, 40.0] and r[3] > t0, f"a delta: a new best Yes bid, its changed time moved ({r and r[:3]})")
    fake.move(T1["ticker"], "no", "0.5200", -40)
    r = wait(lambda: row(T1["ticker"])[1] == 0.5 and row(T1["ticker"]), 5)
    ok(bool(r) and r[:3] == [0.47, 0.5, 50.0], f"a delta takes the best No bid away: ask 0.50, size min(50, 80) ({r and r[:3]})")
    fake.move(T1["ticker"], "no", "0.5000", -80)
    r = wait(lambda: row(T1["ticker"])[1] == 1.0 and row(T1["ticker"]), 5)
    ok(bool(r) and r[:3] == [0.47, 1.0, None], f"the No side emptied: ask 1.0, size null ({r and r[:3]})")
    fake.move(T2["ticker"], "yes", "0.1000", -10)
    r = wait(lambda: row(T2["ticker"])[0] == 0.0 and row(T2["ticker"]), 5)
    ok(bool(r) and r[:3] == [0.0, 0.2, None], f"the Yes side emptied: bid 0.0, size null ({r and r[:3]})")

    # ------------------------------------------------------------------------------------------- 3. a gap, pings
    s0, u0 = fake.stats["subscribe"], fake.stats["unsubscribe"]
    fake.gap(T3["ticker"], "yes", "0.6000", 25)
    r = wait(lambda: fake.stats["subscribe"] > s0 and row(T3["ticker"])[0] == 0.6 and live()["n"] == len(WANT) and row(T3["ticker"]), 10)
    ok(bool(r) and r[:3] == [0.6, 0.6, 25.0] and fake.stats["unsubscribe"] > u0,
       f"a seq gap: the subscription made again, the book is Kalshi's ({r and r[:3]})")
    ok(fake.stats["connections"] == 1 and fake.subs() == WANT, "... on the same connection, every market back on it")
    fake.move(T3["ticker"], "no", "0.4500", 40)
    r = wait(lambda: row(T3["ticker"])[1] == 0.55 and row(T3["ticker"]), 5)
    ok(bool(r) and r[:3] == [0.6, 0.55, 25.0], f"... and deltas are read again after it ({r and r[:3]})")
    ok(fake.stats["pongs"] >= 2, f"Kalshi's Pings are answered ({fake.stats['pongs']} Pongs)")
    # Kalshi ends the subscription (12-13, "Subscription buffer overflow"): the books were left frozen and written as
    # live for an hour and a half, every update after it "Unknown subscription ID"
    s0, n0 = fake.stats["subscribe"], len(fake.sid_sizes())
    fake.overflow(T3["ticker"])
    fake.set_book(T3["ticker"], [["0.6300", "30.00"]], [["0.3500", "20.00"]])   # the market moves while no deltas come
    r = wait(lambda: fake.stats["subscribe"] > s0 and row(T3["ticker"]) and row(T3["ticker"])[0] == 0.63
             and live()["n"] == len(WANT) and row(T3["ticker"]), 10)
    ok(bool(r) and r[:3] == [0.63, 0.65, 20.0] and fake.stats["connections"] == 1 and fake.subs() == WANT,
       f"Kalshi ends a subscription (code 25): made again on the same connection, the book as Kalshi has it now ({r and r[:3]})")
    ok(fake.stats["subscribe"] == s0 + 1 and len(fake.sid_sizes()) == n0 and all(n <= 8 for n in fake.sid_sizes()),
       f"... that one alone, the others left as they were ({fake.sid_sizes()})")
    fake.move(T1["ticker"], "yes", "0.4700", 5)
    r = wait(lambda: row(T1["ticker"])[2] is None and row(T1["ticker"])[3] > 0 and row(T1["ticker"]), 5)   # (the No side is empty: size null)
    t1 = row(T1["ticker"])
    ok(t1[0] == 0.47, f"... and a market on another subscription still moves ({t1[:3]})")

    # ------------------------------------------------------------------------------------------- 4. relist
    g0 = live()["gen"]
    fake.add("KXNBAPTS", NEW)
    fake.close(T2["ticker"])
    WANT2 = (WANT | {NEW["ticker"]}) - {T2["ticker"]}
    r = wait(lambda: live()["gen"] > g0 and NEW["ticker"] in live()["m"] and T2["ticker"] not in live()["m"] and live(), 15)
    ok(bool(r), "a relist: the new market is added and the closed one dropped from the live file")
    ok(wait(lambda: fake.subs() == WANT2, 5) and any(T2["ticker"] in x for x in fake.stats["delete"]),
       "... and on Kalshi's side: added to the subscription, the closed one deleted from it")
    ix = index()
    ok(ix["props"]["nba"]["austinreaves"]["pts"] == {"14.5": NEW["ticker"]} and "29.5" not in ix["props"]["nba"]["lebronjames"]["pts"],
       "... the new index has the new market and not the closed one")
    gens = sorted(int(f.split(".")[1]) for f in os.listdir(d) if f.startswith("kalshi_live_index."))
    ok(gens == [live()["gen"] - 1, live()["gen"]], f"older index files are removed, the one before kept ({gens})")

    # ------------------------------------------------------------------------------------------- 5. reconnect
    fake.drop()
    r = wait(lambda: fake.stats["connections"] == 2 and live()["state"] == "live" and live()["n"] == len(WANT2), 30)
    ok(bool(r), "a dropped connection comes back by itself, every market live again")
    ok(fake.subs() == WANT2, "... the subscription as it was")

    # ------------------------------------------------------------------------------------------- 6. the index
    ix = index()
    P = ix["props"]
    ok(set(P) == {"nba", "nfl", "nhl"}, f"the index's sports: {sorted(P)}")
    ok(P["nba"]["lebronjames"] == {"pts": {"24.5": T1["ticker"]}, "pra": {"39.5": PRA["ticker"]}, "dd": {"0.5": DD["ticker"]}},
       f"by player, stat and line (floor_strike): {P['nba'].get('lebronjames')}")
    ok(TOM["ticker"] not in json.dumps(P), "one game a player, the soonest: tomorrow's line not indexed")
    ok(TOM["ticker"] in ix["starts"] and TOM["ticker"] in live()["m"], "... but watched")
    ok(P["nba"].get("nikolajokic") == {"reb": {"9.5": T3["ticker"]}} and P["nba"].get("jrueholiday") == {"stl": {"1.5": STL["ticker"]}},
       "names through novig.norm (Jokić), the stocks series' stat")
    ok(P["nfl"] == {"jamarrchase": {"yds": {"74.5": NFL["ticker"]}}}, f"NFL: {P['nfl']}")
    ok(P["nhl"] == {"connormcdavid": {"g": {"0.5": NHL["ticker"]}}}, f"NHL: {P['nhl']}")
    ok(not any(m["ticker"] in json.dumps(P) for m in LINES) and all(m["ticker"] in ix["starts"] for m in LINES),
       "game lines watched and in starts, not in props")
    want_start = (calendar.timegm(time.strptime(T1["occurrence_datetime"], "%Y-%m-%dT%H:%M:%SZ")) - sk.TIP_S) * 1000
    ok(abs(ix["starts"][T1["ticker"]] - want_start) <= 1000, "starts: the occurrence time less TIP_S, in ms")
    ok(STARTED["ticker"] not in ix["starts"] and GHOST["ticker"] in ix["starts"], "a started game's market is not in it")

    # ------------------------------------------------------------------------------------------- 7. the files
    a1 = live()["at"]
    time.sleep(1.3)
    a2 = live()["at"]
    ok(a2 > a1 and time.time() - a2 < 1.5, f"the live file is rewritten every second with nothing changed ({round(a2 - a1, 2)} s)")
    S, L = status(), live()
    ok("m" not in S and S["state"] == L["state"] == "live" and S["gen"] == L["gen"] and S["index"] == L["index"] and S["n"] == L["n"],
       "the status file is the live file without \"m\"")
    out = subprocess.run([sys.executable, os.path.join(SKILL, "kalshi_live.py"), "--status"], env=env, capture_output=True, text=True, timeout=30)
    ok(out.returncode == 0 and json.loads(out.stdout)["state"] == "live" and "\"m\"" not in out.stdout, "--status prints it")

    # ------------------------------------------------------------------------------------------- 8. a wrong key, stopping
    bad_priv, _ = make_key()
    d2 = tempfile.mkdtemp(prefix="kslive-bad-")
    bad = subprocess.Popen([sys.executable, os.path.join(SKILL, "kalshi_live.py"), "--stream"],
                           env=dict(env, NOVIG_LIVE_DIR=d2, KALSHI_PRIVATE_KEY=bad_priv), stderr=subprocess.DEVNULL)
    st = wait(lambda: json.load(open(os.path.join(d2, "kalshi_live_status.json")))["state"] == "down"
              and json.load(open(os.path.join(d2, "kalshi_live_status.json"))), 20)
    ok(bool(st) and "401" in (st.get("why") or "") and "Kalshi" in st["why"], f"a key Kalshi doesn't take: down, and why ({st and st.get('why')})")
    bad.terminate()
    bad.wait(10)
    feed.terminate()
    feed.wait(10)
    S = status()
    ok(S["state"] == "down" and S["why"] == "stopped" and live()["m"] == {}, "a stopped feed says so, with no markets")
    log = open(os.path.join(d, "feed.log")).read()
    ok(priv.split("\n")[1] not in log and "PRIVATE" not in log, "the key is never in the feed's log")

    # ------------------------------------------------------------------------------------------- 9. a quiet subscription
    # A second guard (12-13): a subscription that ends with nothing said (no error read) is found by its silence.
    d3 = tempfile.mkdtemp(prefix="kslive-quiet-")
    q = subprocess.Popen([sys.executable, os.path.join(SKILL, "kalshi_live.py"), "--stream"],
                         env=dict(env, NOVIG_LIVE_DIR=d3, KALSHI_LIVE_QUIET_S="3"), stderr=open(os.path.join(d3, "feed.log"), "w"))
    try:
        lq = lambda: json.load(open(os.path.join(d3, "kalshi_live.json")))   # noqa: E731
        ok(bool(wait(lambda: lq()["state"] == "live" and lq()["n"] == len(WANT2), 30)), "a second feed (KALSHI_LIVE_QUIET_S=3) comes up")
        fake.overflow(NEW["ticker"], silent=True)
        fake.set_book(NEW["ticker"], [["0.4100", "30.00"]], [["0.5500", "20.00"]])
        r = wait(lambda: (lq()["m"].get(NEW["ticker"]) or [None])[0] == 0.41 and lq()["m"][NEW["ticker"]], 20)
        ok(bool(r) and r[:3] == [0.41, 0.45, 20.0], f"a subscription ended with nothing said: found by its silence and made again ({r and r[:3]})")
        ok("nothing on subscription" in open(os.path.join(d3, "feed.log")).read(), "... and the log says so")
    finally:
        q.terminate()
        q.wait(10)
finally:
    for p in (feed,):
        if p.poll() is None:
            p.kill()

print(f"{fails} KALSHI LIVE CHECK(S) FAILED" if fails else "ALL KALSHI LIVE CHECKS PASS")
sys.exit(1 if fails else 0)
