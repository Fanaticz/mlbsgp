#!/usr/bin/env python3
"""Polymarket US's live feed (poly_live.py), against a fake Polymarket (fixtures/fake_polymarket.py) on this machine.
No network, no real key: the check makes an Ed25519 key when it runs, and the fake knows only its public half.

  1. the feed comes up: a signed upgrade, the games listed off the gateway, subscriptions of at most 100 markets
  2. what is watched: every open market of the types the scanners read, on games not started; nothing else
  3. the index: props by sport, novig.norm name, stat and Over line, to the slug; game lines watched, not indexed
  4. a book: bid, ask and size by scan_polymarket.book's rule (dust under 10 shares left out); an update moves
     them; a side emptying reads 0.0 / 1.0 with no size; a closed market leaves
  5. a market the websocket refuses is found by halving its subscription and left out; the rest are watched
  6. the files: polymarket_live.json every second, the status file without "m", --status
  7. a relist adds and drops markets; a quiet connection (no heartbeat, no Pong) and a dropped one come back
  8. a key Polymarket doesn't take: down, and why; a stopped feed says so; the key is never in the log
  9. only the markets a fair value uses: props Novig or Kalshi also has, legs on the boards; POLY_LIVE_ALL=1 all
 10. several connections: at most 10 subscriptions on one (2 in the check), told or learnt from the refusals
 11. more markets than the connections hold: the one cut has no book served; back on, its book comes again though it
     has not moved
Expected final line: "ALL POLY LIVE CHECKS PASS"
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

from cryptography.hazmat.primitives.asymmetric import ed25519  # noqa: E402
from cryptography.hazmat.primitives import serialization  # noqa: E402
from fake_polymarket import FakePoly  # noqa: E402
import novig  # noqa: E402
os.environ["LEG_DEPTH_USD"] = "0"   # the books' bookkeeping, priced off the top: depth_check.py walks them to $1,000 (12-10)

fails = 0
T0 = time.time()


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
        except (OSError, ValueError, KeyError, TypeError):
            pass
        time.sleep(step)
    return None


def new_key():
    """(the secret as Polymarket shows it: base64 of the 32-byte seed and the public key, the public key)."""
    k = ed25519.Ed25519PrivateKey.generate()
    raw = lambda x, f: x.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption()) if f else \
        x.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)   # noqa: E731
    return base64.b64encode(raw(k, 1) + raw(k.public_key(), 0)).decode(), k.public_key()


# ------------------------------------------------------------------------------------------------ the games
def iso(t):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


SOON, PAST = iso(time.time() + 3 * 3600), iso(time.time() - 3600)


def mk(slug, t, line=None, name=None, team=1, **more):
    m = {"slug": slug, "sportsMarketType": t, "closed": False, "active": True, "status": "MARKET_STATUS_OPEN", "comboEnabled": True}
    if line is not None:
        m["line"] = line
    if name:
        m["metadata"] = {"playerName": name, "teamId": team}
    m.update(more)
    return m


TEAMS = [{"id": 1, "abbreviation": "LAL", "name": "Lakers"}, {"id": 2, "abbreviation": "BOS", "name": "Celtics"}]
nba = [mk(f"nba-p{i}-pts-{ln}", "basketball_player_points", ln, f"Player {i}") for i in range(60) for ln in (10, 15, 20)]
nba += [mk(f"nba-p{i}-reb-5", "basketball_player_rebounds", 5, f"Player {i}") for i in range(60)]
nba += [mk("nba-lebron-pts-25", "basketball_player_points", 25, "LeBron James"),
        mk("nba-jokic-ast-10", "basketball_player_assists", 10, "Nikola Jokić", 2),
        mk("nba-ghost-pts-30", "basketball_player_points", 30, "Ghost Player"),    # listed; the websocket won't take it
        mk("nba-davis-stl-2", "basketball_player_steals", 2, "Anthony Davis"),
        mk("nba-spread", "basketball_team_full_game_spread", -3.5), mk("nba-total", "basketball_team_full_game_total", 228.5),
        mk("nba-winner", "basketball_team_full_game_winner"),
        mk("nba-td-lebron", "basketball_player_triple_double", 1, "LeBron James"),   # a type no scanner reads (a double-double is read since 12-17)
        mk("nba-nocombo-pts-15", "basketball_player_points", 15, "Player 1", comboEnabled=False)]   # not open for combos
EVENTS = {
    "nba": [{"slug": "nba-lal-bos", "startTime": SOON, "teams": TEAMS, "markets": nba},
            {"slug": "nba-old", "startTime": PAST, "teams": TEAMS,   # started: not watched
             "markets": [mk("nba-old-pts-20", "basketball_player_points", 20, "Old Game")]}],
    "nfl": [{"slug": "nfl-kc-buf", "startTime": SOON, "teams": TEAMS,
             "markets": [mk("nfl-kelce-rec-5", "football_player_receptions", 5, "Travis Kelce"),
                         mk("nfl-allen-pyds-250", "football_player_passing_yards", 250, "Josh Allen", 2),
                         mk("nfl-spread", "football_team_full_game_spread", -2.5)]}],
    "cbb": [{"slug": "cbb-duke-unc", "startTime": SOON, "teams": TEAMS,
             "markets": [mk("cbb-spread", "basketball_team_full_game_spread", -4.5), mk("cbb-total", "basketball_team_full_game_total", 150.5)]}],
    "cfb": [{"slug": "cfb-osu-mich", "startTime": SOON, "teams": TEAMS,
             "markets": [mk("cfb-winner", "football_team_full_game_winner"), mk("cfb-total", "football_game_first_half_total", 24.5)]}],
}
NOT = {"nba-old-pts-20", "nba-td-lebron", "nba-nocombo-pts-15"}
GHOST = "nba-ghost-pts-30"
WATCH = {m["slug"] for evs in EVENTS.values() for ev in evs for m in ev["markets"]} - NOT
LIVE = WATCH - {GHOST}

secret, pub = new_key()
kid = "test-key-0000-0000"
fake = FakePoly(EVENTS, kid, pub, beat_s=0.5, unknown=[GHOST])
port = fake.start()
d = tempfile.mkdtemp(prefix="polylive-")
env = dict(os.environ, POLYMARKET_GATEWAY=f"http://127.0.0.1:{port}", POLY_WS_URL=f"ws://127.0.0.1:{port}/v1/ws/markets",
           NOVIG_LIVE_DIR=d, POLYMARKET_KEY_ID=kid, POLYMARKET_SECRET_KEY=secret, POLY_LIVE_REFRESH_S="3",
           POLY_LIVE_SILENT_S="3", POLY_LIVE_PING_S="1", POLY_LIVE_RETRY_S="1", POLY_LIVE_SUB_GAP_S="0.01", PYTHONUNBUFFERED="1")
for k in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "ALL_PROXY", "all_proxy"):
    env.pop(k, None)
PY = os.path.join(SKILL, "poly_live.py")
logf = open(os.path.join(d, "feed.log"), "w")
feed = subprocess.Popen([sys.executable, PY, "--stream"], env=env, stderr=logf)
bad = None


def live():
    return json.load(open(os.path.join(d, "polymarket_live.json")))


def status():
    return json.load(open(os.path.join(d, "polymarket_live_status.json")))


def index():
    return json.load(open(os.path.join(d, live()["index"])))


def row(slug):
    return live()["m"].get(slug)


try:
    # ------------------------------------------------------------------------------------------- 1. up
    st = wait(lambda: live()["state"] == "live" and set(live()["m"]) == LIVE and live(), 30)
    ok(bool(st), f"the feed comes up live with every market's book ({(st or {}).get('n')} of {len(LIVE)})")
    ok(fake.stats["connections"] == 1 and fake.stats["bad_sig"] == 0, "the upgrade was signed and the fake took the signature")
    ok(fake.stats["listing"] >= 4, f"the games were listed off the gateway, every league ({fake.stats['listing']} listings)")
    BLh = json.load(open(os.path.join(d, "polymarket_list.json")))
    BLn = json.load(open(os.path.join(d, "polymarket_list.nba.json")))
    ok({"nba", "nfl"} <= set(BLh["parts"]) and time.time() - BLh["at"] < 30 and BLn and all(len(x) == 3 for x in BLn),
       "the games as read are saved for the scanners (book_lists: polymarket_list.json and a file a league)")
    sizes = fake.stats["subscribe"]
    ok(sizes and max(sizes) <= 100, f"every subscription names at most 100 markets ({sizes})")
    subd, open_sizes = fake.subscribed()
    ok(subd == LIVE and sum(open_sizes) == len(LIVE), f"... and together they hold every market watched, once ({sum(open_sizes)} in {len(open_sizes)})")
    ok({"requestId", "subscriptionType", "marketSlugs", "responsesDebounced"} <= fake.stats["keys"], "subscribe is sent in camelCase, debounced")

    # ------------------------------------------------------------------------------------------- 2. what is watched
    ok(st and st.get("book") == "polymarket" and st.get("watched") == len(WATCH), f"watched: {(st or {}).get('watched')} (every open market of the types read)")
    ok(not (NOT & set(live()["m"])), "not watched: a game that started, a type no scanner reads, a market not open for combos")

    # ------------------------------------------------------------------------------------------- 3. the index
    ix = index()
    P = ix.get("props", {})
    ok(ix.get("gen") == live()["gen"] and live()["index"] == f"polymarket_live_index.{ix.get('gen')}.json", f"the live file names its index ({live()['index']})")
    ok({"nba", "nfl", "nhl"} <= set(P), f"the index has props by sport ({sorted(P)})")
    ok(P["nba"].get(novig.norm("LeBron James"), {}).get("pts", {}).get("24.5") == "nba-lebron-pts-25", "LeBron 25+ points is pts 24.5, under his novig.norm name")
    ok(P["nba"].get("nikolajokic", {}).get("ast", {}).get("9.5") == "nba-jokic-ast-10", "Jokić's accent is gone from his name; 10+ assists is ast 9.5")
    ok(P["nba"].get("anthonydavis", {}).get("stl", {}).get("1.5") == "nba-davis-stl-2", "steals are indexed (stl)")
    ok(P["nba"].get("player7", {}).get("pts", {}).keys() == {"9.5", "14.5", "19.5"} and P["nba"]["player7"].get("reb") == {"4.5": "nba-p7-reb-5"},
       "a player's ladder: every line of every stat")
    ok(P["nfl"].get("traviskelce", {}).get("rec", {}).get("4.5") == "nfl-kelce-rec-5" and P["nfl"].get("joshallen", {}).get("pyds", {}).get("249.5") == "nfl-allen-pyds-250",
       "NFL props under the NFL (rec, pyds)")
    indexed = {s for sp in P.values() for st_ in sp.values() for ln in st_.values() for s in ln.values()}
    lines = {"nba-spread", "nba-total", "nba-winner", "nfl-spread", "cbb-spread", "cbb-total", "cfb-winner", "cfb-total"}
    ok(not (lines & indexed) and lines <= set(live()["m"]), "game lines are watched (in \"m\") but not indexed")
    ok(set(ix.get("starts", {})) == WATCH and all(isinstance(v, int) and v > time.time() * 1000 for v in ix["starts"].values()),
       "starts: every market watched, in ms")

    # ------------------------------------------------------------------------------------------- 4. books
    ok(row("nba-p3-pts-10")[:3] == [0.45, 0.5, 50], f"a book as subscribed: bid 0.45, ask 0.50, 50 on the thinner side ({row('nba-p3-pts-10')})")
    L = "nba-lebron-pts-25"
    t0 = row(L)[3]
    time.sleep(0.05)
    fake.book(L, [(0.555, 5), (0.55, 40), (0.54, 200)], [(0.56, 3), (0.57, 25)])
    r = wait(lambda: row(L)[:3] == [0.55, 0.57, 25] and row(L), 5)
    ok(bool(r), f"orders under 10 shares are not a quote: bid 0.55, ask 0.57, size 25 ({row(L)})")
    ok(bool(r) and r[3] > t0, "... and its changed time moved")
    fake.book(L, [(0.60, 12)], [(0.62, 300)])
    ok(bool(wait(lambda: row(L)[:3] == [0.6, 0.62, 12], 5)), f"an update moves them: 0.60 / 0.62, 12 ({row(L)})")
    fake.book(L, [(0.60, 12)], [])
    ok(bool(wait(lambda: row(L)[:3] == [0.6, 1.0, None], 5)), f"the offers gone: ask 1.0, no size ({row(L)})")
    fake.book(L, [(0.50, 9.99)], [(0.70, 20)])
    ok(bool(wait(lambda: row(L)[:3] == [0.0, 0.7, None], 5)), f"only dust bid: bid 0.0, no size ({row(L)})")
    fake.close("nba-jokic-ast-10")
    ok(bool(wait(lambda: "nba-jokic-ast-10" not in live()["m"], 5)), "a closed market is dropped from \"m\"")
    ok("nba-jokic-ast-10" in index()["props"]["nba"]["nikolajokic"]["ast"].values(), "... (still listed: the index keeps it until the listing drops it)")

    # ------------------------------------------------------------------------------------------- 5. a refused market
    ok(GHOST not in live()["m"] and set(live()["m"]) >= LIVE - {"nba-jokic-ast-10"}, "a market the websocket refuses is left out; the rest of its subscription is watched")
    nref = fake.stats["refused"]
    ok(1 <= nref <= 10, f"... found by halving the refused subscription ({nref} refusals)")

    # ------------------------------------------------------------------------------------------- 6. the files
    ats, end = [], time.time() + 3.2
    while time.time() < end:
        try:
            a = live()["at"]
            if not ats or a != ats[-1]:
                ats.append(a)
        except (OSError, ValueError):
            pass
        time.sleep(0.1)
    gaps = [b - a for a, b in zip(ats, ats[1:])]
    ok(len(ats) >= 3 and max(gaps) <= 1.6, f"the live file is written every second with nothing changing (gaps {[round(g, 2) for g in gaps]})")
    s, lv = status(), live()
    ok("m" not in s and {"book", "gen", "index", "at", "state", "why", "n"} <= set(s) and s["n"] == lv["n"], "the status file is the live file without \"m\"")
    ok(lv["n"] == len(lv["m"]) and all(isinstance(v, list) and len(v) == 8 for v in lv["m"].values()), "\"m\": [bid, ask, size, changed ms, top bid, top ask, dollars, the depth study's walks] a market; n counts them")
    ok(isinstance(lv.get("beat"), (int, float)) and time.time() - lv["beat"] < 2, "heartbeats are read (the last one under 2 s ago)")
    ok(fake.stats["pings"] >= 2, f"the feed keeps the link alive with Pings ({fake.stats['pings']})")
    out = subprocess.run([sys.executable, PY, "--status"], env=env, capture_output=True, text=True, timeout=30)
    try:
        j = json.loads(out.stdout)
    except ValueError:
        j = {}
    ok(out.returncode == 0 and j.get("state") == "live" and "m" not in j and j.get("age_s", 9) < 3, "--status prints the state, no \"m\"")

    # ------------------------------------------------------------------------------------------- 7. relist, quiet, drop
    g0, nun = live()["gen"], len(fake.stats["unsubscribe"])
    with fake.lock:
        ev = EVENTS["nba"][0]
        ev["markets"] = [m for m in ev["markets"] if m["slug"] != "nba-p5-pts-15"]
        ev["markets"].append(mk("nba-wemby-blk-3", "basketball_player_blocks", 3, "Victor Wembanyama"))
    got = wait(lambda: "nba-wemby-blk-3" in live()["m"] and "nba-p5-pts-15" not in live()["m"] and live()["gen"] > g0, 15)
    ok(bool(got), "a relist adds a new market and drops one no longer listed")
    ix = index()
    ok(ix["props"]["nba"].get("victorwembanyama", {}).get("blk", {}).get("2.5") == "nba-wemby-blk-3"
       and "14.5" not in ix["props"]["nba"].get("player5", {}).get("pts", {}), "... a new index generation says the same")
    subd, open_sizes = fake.subscribed()
    ok(len(fake.stats["unsubscribe"]) == nun and "nba-wemby-blk-3" in subd and max(open_sizes) <= 100,
       "... the new market subscribed; the subscription that held the dropped market left as it is (12-6: the churn of "
       "asking for the rest again closed Polymarket's connection)")
    ok("nba-p5-pts-15" not in live()["m"], "... and the dropped market's book is not served")
    ok(not os.path.exists(os.path.join(d, f"polymarket_live_index.{live()['gen'] - 3}.json")) or live()["gen"] < 4, "old index files are removed")
    LIVE2 = (LIVE - {"nba-p5-pts-15", "nba-jokic-ast-10"}) | {"nba-wemby-blk-3"}
    nref = fake.stats["refused"]
    fake.mute()
    back = wait(lambda: fake.stats["connections"] == 2 and live()["state"] == "live" and set(live()["m"]) >= LIVE2 and live(), 20)
    ok(bool(back), "a connection gone quiet (no heartbeat, no Pong) is dropped and opened again, every book back")
    fake.drop()
    back = wait(lambda: fake.stats["connections"] == 3 and live()["state"] == "live" and set(live()["m"]) >= LIVE2 and live(), 20)
    ok(bool(back), "a dropped connection comes back by itself, every book back")
    ok(fake.stats["refused"] == nref, "the refused market is not asked for again after a reconnect")
    ok(GHOST not in live()["m"] and "nba-jokic-ast-10" not in live()["m"], "... nor is the closed one served")

    # ------------------------------------------------------------------------------------------- 8. a wrong key, stopping
    other, _ = new_key()
    d2 = tempfile.mkdtemp(prefix="polylive-bad-")
    bad = subprocess.Popen([sys.executable, PY, "--stream"], env=dict(env, NOVIG_LIVE_DIR=d2, POLYMARKET_SECRET_KEY=other),
                           stderr=subprocess.DEVNULL)
    s2 = wait(lambda: (lambda j: j["state"] == "down" and j)(json.load(open(os.path.join(d2, "polymarket_live_status.json")))), 20)
    ok(bool(s2) and "401" in (s2.get("why") or "") and "Polymarket" in s2.get("why", ""), f"a key Polymarket doesn't take: down, and why ({(s2 or {}).get('why')})")
    bad.terminate()
    bad.wait(10)
    feed.terminate()
    feed.wait(10)
    s = status()
    ok(s["state"] == "down" and s.get("why") == "stopped" and live()["m"] == {}, "a stopped feed says so, and serves no book")
    logf.close()
    log = open(os.path.join(d, "feed.log")).read()
    ok(secret not in log and secret[:20] not in log, "the key is never in the feed's log")
    noenv = {k: v for k, v in env.items() if not k.startswith("POLYMARKET_")}
    r = subprocess.run([sys.executable, PY, "--stream"], env=noenv, capture_output=True, text=True, timeout=30)
    ok(r.returncode == 2 and "POLYMARKET_KEY_ID" in r.stderr, "with no key it stops at once and says which variables")
finally:
    for p in (feed, bad):
        if p is not None and p.poll() is None:
            p.kill()

# ----------------------------------------------------------------------------------- 9. only the markets a fair value uses
# (Max, 12-6: "Could we use Novig and Kalshi to help select markets we need??") A prop watched only where Novig's feed
# or Kalshi's index has the same player, stat and line, or a board holds it; a game line only where a board holds it;
# a college league not listed without a board leg of its own. No Novig or Kalshi file: every prop, as before.
import poly_live as PL  # noqa: E402
import scan_polymarket as P  # noqa: E402
P.events = lambda lg, before=None, workers=4, gap=0.0, fresh=False: [(1, ev["slug"], ev) for ev in EVENTS.get(lg, []) if ev["startTime"] == SOON]
d3 = tempfile.mkdtemp(prefix="polylive-want-")
ALL = {s for v in PL.listing(["nba", "nfl", "cbb", "cfb"], gap=0).values() for s in v[0]}   # (as the relist in 7 left them)
w0 = PL.wanted(d3)
got = PL.listing(["nba", "nfl", "cbb", "cfb"], gap=0, want=w0)
ok(w0["props"] is None and w0["slugs"] is None and {s for v in got.values() for s in v[0]} == ALL and len(ALL) > 100,
   f"no Novig, Kalshi or board file: every market, as before ({len(ALL)})")
json.dump({"gen": 1, "leagues": {"NBA": [{"description": "Player 1 14.5 POINTS", "marketType": "POINTS", "strike": "14.5"}]}},
          open(os.path.join(d3, "novig_live_markets.1.json"), "w"))
json.dump({"state": "live", "markets": "novig_live_markets.1.json"}, open(os.path.join(d3, "novig_live.json"), "w"))
json.dump({"props": {"nfl": {"traviskelce": {"rec": {"4.5": "KXNFLREC-X"}}}}}, open(os.path.join(d3, "kalshi_live_index.3.json"), "w"))
json.dump({"index": "kalshi_live_index.3.json"}, open(os.path.join(d3, "kalshi_live.json"), "w"))
json.dump({"at": 0, "legs": {"nba|o|x": {"sport": "nba", "polymarket": {"id": "nba-spread", "yes": True}},
                             "nba|lebron james|pts|24.5": {"sport": "nba", "polymarket": {"id": "nba-lebron-pts-25", "yes": True}}}},
          open(os.path.join(d3, "leg_watch.json"), "w"))
w1 = PL.wanted(d3)
every = {}
got = PL.listing(["nba", "nfl", "cbb", "cfb"], gap=0, want=w1, every=every)
ok("player2" in every.get("nba", {}) and "14.5" in every["nba"].get("player1", {}).get("pts", []) and "cbb" not in every,
   "every open prop line read is listed (`every`), watched or not: what scan_books.off_ladder reads")
watched = {s for v in got.values() for s in v[0]}
ok(watched == {"nba-p1-pts-15", "nfl-kelce-rec-5", "nba-spread", "nba-lebron-pts-25"},
   f"Novig's line, Kalshi's line and the boards' legs, nothing else: {sorted(watched)}")
ok(got["cbb"] == ({}, {}, {}) and got["cfb"] == ({}, {}, {}), "a college league with no board leg is not listed")
ok(got["nba"][1].get("player1", {}).get("pts") == {"14.5": "nba-p1-pts-15"} and "player2" not in got["nba"][1],
   "the index holds only what is watched")
os.environ["POLY_LIVE_ALL"] = "1"
ok({s for v in PL.listing(["nba", "nfl", "cbb", "cfb"], gap=0, want=PL.wanted(d3)).values() for s in v[0]} == ALL,
   "POLY_LIVE_ALL=1: every market")
os.environ.pop("POLY_LIVE_ALL")

# ----------------------------------------------------------------------------------- 10. several connections
# (12-6) Polymarket takes 10 subscriptions on a connection and turns the 11th away ("max subscriptions per connection
# reached"), so the markets go over several connections. A fake that takes 2: told so (POLY_LIVE_CONN_SUBS=2), the
# feed never asks for a 3rd; not told, it learns it from the refusals and gives the rest to another connection.
LIVE10 = ALL - {GHOST}
for told in (True, False):
    f2 = FakePoly(EVENTS, kid, pub, beat_s=0.5, unknown=[GHOST], max_subs=2)
    p2 = f2.start()
    d4 = tempfile.mkdtemp(prefix="polylive-conns-")
    e2 = dict(env, POLYMARKET_GATEWAY=f"http://127.0.0.1:{p2}", POLY_WS_URL=f"ws://127.0.0.1:{p2}/v1/ws/markets", NOVIG_LIVE_DIR=d4,
              POLY_LIVE_REFRESH_S="60")
    if told:
        e2["POLY_LIVE_CONN_SUBS"] = "2"
    lf = open(os.path.join(d4, "feed.log"), "w")
    f3 = subprocess.Popen([sys.executable, PY, "--stream"], env=e2, stderr=lf)
    try:
        lv = lambda: json.load(open(os.path.join(d4, "polymarket_live.json")))   # noqa: E731
        st = wait(lambda: lv()["state"] == "live" and set(lv()["m"]) == LIVE10 and lv(), 60)
        what = "told 2 a connection" if told else "not told, learnt from the refusals"
        ok(bool(st), f"{what}: every market's book, over {len((st or {}).get('conns') or [])} connections "
                     f"({(st or {}).get('n')} of {len(LIVE10)}; {f2.stats['connections']} opened)")
        subd, sizes = f2.subscribed()
        ok(subd >= LIVE10 and max(sizes) <= 100 and all(len(c["subs"]) <= 2 for c in f2.conns if c.get("alive", True)),
           f"{what}: every market subscribed, at most 2 subscriptions a connection")
        if told:
            ok(f2.stats.get("full", 0) == 0 and len(st["conns"]) >= 2, f"{what}: no subscription turned away for a full connection")
        else:
            ok(0 < f2.stats.get("full", 0) <= 10, f"{what}: a few turned away, then no more ({f2.stats.get('full', 0)})")
        n0 = f2.stats["connections"]
        time.sleep(3)
        ok(f2.stats["connections"] == n0 and lv()["state"] == "live", f"{what}: the connections stay up")
    finally:
        f3.terminate()
        f3.wait(10)
        lf.close()

# ----------------------------------------------------------------------------------- 11. a market cut from a full feed
# (12-22) One connection of one subscription: room for 100. A 101st listed cuts the last by name. Its last book stayed
# on the feed, served as live and never changing. Taken off, it has to come back whole when there is room again:
# Polymarket sends a book on a subscribe or a change, and this one has not changed.
EV11 = {"nba": [{"slug": "nba-lal-bos", "startTime": SOON, "teams": TEAMS,
                 "markets": [mk(f"nba-q{i:03d}-pts-10", "basketball_player_points", 10, f"Player {i}") for i in range(100)]}]}
f11 = FakePoly(EV11, kid, pub, beat_s=0.5)
p11, d11 = f11.start(), tempfile.mkdtemp(prefix="polylive-cut-")
e11 = dict(env, POLYMARKET_GATEWAY=f"http://127.0.0.1:{p11}", POLY_WS_URL=f"ws://127.0.0.1:{p11}/v1/ws/markets", NOVIG_LIVE_DIR=d11,
           POLY_LIVE_LEAGUES="nba", POLY_LIVE_REFRESH_S="1", POLY_LIVE_CONN_SUBS="1", POLY_LIVE_MAX_CONNS="1")
lf = open(os.path.join(d11, "feed.log"), "w")
f3 = subprocess.Popen([sys.executable, PY, "--stream"], env=e11, stderr=lf)
try:
    lv = lambda: json.load(open(os.path.join(d11, "polymarket_live.json")))   # noqa: E731
    LAST = "nba-q099-pts-10"
    ok(bool(wait(lambda: lv()["state"] == "live" and len(lv()["m"]) == 100, 20)), "a full feed: 100 markets, 100 books")
    ms = EV11["nba"][0]["markets"]
    with f11.lock:
        EV11["nba"][0]["markets"] = ms + [mk("nba-a-new-pts-10", "basketball_player_points", 10, "Al New")]
    j = wait(lambda: lv()["left_out"] == 1 and "nba-a-new-pts-10" in lv()["m"] and lv(), 15)
    ok(bool(j) and LAST not in j["m"] and j["n"] == 100, f"a 101st listed: the one cut is not served ({(j or {}).get('n')} books, {LAST in (j or {}).get('m', {})})")
    with f11.lock:
        EV11["nba"][0]["markets"] = ms
    j = wait(lambda: lv()["left_out"] == 0 and LAST in lv()["m"] and lv(), 15)
    ok(bool(j) and "nba-a-new-pts-10" not in j["m"] and j["n"] == 100, "room again: its book is back, whole, though it never moved")
finally:
    f3.terminate()
    f3.wait(10)
    lf.close()

# ------------------------------------------------------------------- 9. a game not read keeps its markets (12-17)
# Max, 12-17: "pull all 3 websockets and see if they dont have a match". The server's log had the watch drop by 2,500
# markets and come back on the next read three minutes on: one game's own read turned away (429) took its markets off
# the feed, and a pass in those minutes priced its legs without Polymarket's book. Now they stay, as a league's do.
d9 = tempfile.mkdtemp(prefix="polylive9-")
F = PL.Feed(["nhl"], d9)
TT, PTS, OTHER = "tsc-nhl-tor-nj-2026-12-17-tt-tor-2pt5", "astatc-nhl-tor-nj-2026-12-17-pts-jachug-gte1", "tsc-nhl-det-was-2026-12-17-tt-det-2pt5"
F.watch = {TT: "nhl", PTS: "nhl", OTHER: "nhl"}
F.starts = {TT: 4102444800000, PTS: 4102444800000, OTHER: 4102444800000}
F.props["nhl"] = {"jackhughes": {"pts": {"0.5": PTS}}}
F.relist({"nhl": ({"tsc-nhl-cgy-tb-2026-12-17-tt-tb-2pt5": "nhl"}, {}, {"tsc-nhl-cgy-tb-2026-12-17-tt-tb-2pt5": 4102444800000}),
          "~every": {}, "~unread": {"nhl": {"nhl-tor-nj-2026-12-17"}}})
ok(TT in F.watch and PTS in F.watch, "a game whose own read was turned away keeps its markets watched")
ok(F.props["nhl"].get("jackhughes", {}).get("pts", {}).get("0.5") == PTS, "... and its props in the index")
ok(OTHER not in F.watch and "tsc-nhl-cgy-tb-2026-12-17-tt-tb-2pt5" in F.watch, "a game read and gone is dropped; a new one added")
F.relist({"nhl": ({}, {}, {}), "~every": {}, "~unread": {"nhl": set()}})
ok(TT not in F.watch, "read again and not listed: dropped")

# A double-double has no line on Polymarket: the scanners' dd at 0.5, as Kalshi's (12-17)
DDM = {"slug": "astatc-nba-dal-phi-2026-12-17-dd-coofla", "sportsMarketType": "basketball_player_double_double", "line": None,
       "metadata": {"playerName": "Cooper Flagg"}, "active": True, "closed": False, "status": "MARKET_STATUS_OPEN", "comboEnabled": True}
_ev9 = P.events
P.events = lambda lg, *a, **k: [(4102444800000, "nba-dal-phi-2026-12-17", {"markets": [DDM]})] if lg == "nba" else []
w9, ix9, _ = PL.listing(["nba"], gap=0)["nba"]
P.events = _ev9
ok(ix9.get("cooperflagg", {}).get("dd", {}).get("0.5") == DDM["slug"] and DDM["slug"] in w9, f"Polymarket's double-double read as dd 0.5: {ix9}")

print(f"({time.time() - T0:.0f} s)")
print(f"{fails} POLY LIVE CHECK(S) FAILED" if fails else "ALL POLY LIVE CHECKS PASS")
sys.exit(1 if fails else 0)
