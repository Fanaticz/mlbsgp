#!/usr/bin/env python3
"""ProphetX's live books (px_live.py, run inside px_list.py --stream) against a fake ProphetX (fixtures/fake_prophetx.py)
on this machine, and what its book does in a leg's fair value (Max, 12-24: "Let's add prophetX to FVs"). No network, no
real key.

  1. the channels: one a game for its lines, one a game and sub-type for props and team totals, each signed; nothing is
     live before a list has been read under them
  2. a book off the list: the Over's offers are the Under's bids, sized in contracts from the dollars a taker can put on
     ("value"; worked out of the makers' dollars where it is missing); the same book under both sides' ids
  3. a line that can tie (a spread of 3, the first half's two-way moneyline) is left out; a moneyline is kept
  4. a message replaces a strike's book; a side taken off leaves no book; a price as a chance (from 6 January) reads the same
  5. a market that stops trading is out at once, and back when it trades again
  6. a dropped socket: no book until its channel is back and a list has been read since
  7. the channels split across sockets of PX_LIVE_CHANNELS; a game gone from the list is let go
  8. the registration refused: "down", with ProphetX's words, never the key
  9. the fair: ProphetX counts off its live feed in two_books and line_fair, on its own boards too; never without a size
Expected final line: "ALL PX LIVE CHECKS PASS"
"""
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
D = tempfile.mkdtemp(prefix="pxlive-")
os.environ.update(NOVIG_LIVE_DIR=D, LEG_DEPTH_USD="0", PROPHETX_ACCESS_KEY="px-access", PROPHETX_SECRET_KEY="px-secret")   # (0: priced off the top; depth_check.py walks a book)
for k in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "BOOK_LIVE", "PX_LIVE", "BOOK_LIST"):
    os.environ.pop(k, None)

import novig  # noqa: E402  norm
import scan_prophetx as X  # noqa: E402
from fake_prophetx import FakeProphetx  # noqa: E402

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


near = lambda a, b, e=2e-4: a is not None and b is not None and abs(a - b) < e   # noqa: E731
chance = lambda am: 100 / (am + 100) if am > 0 else -am / (100 - am)   # noqa: E731


def side(oid, sid, price, value, line=None, team=None, name=""):
    return [{k: v for k, v in dict(outcome_id=oid, strike_id=sid, price=price, quantity=500, value=value, line=line,
                                   competitor_id=team, name=name).items() if v is not None or k == "price"}]


def ou(mid, sub, name, line, tag, over=(-110, 1000), under=(-110, 1000)):
    return {"id": mid, "sub_type": sub, "name": name, "status": "active", "market_strikes": [
        {"strike": line, "selections": [side(X.OVER, tag + "o", *over, line=line), side(X.UNDER, tag + "u", *under, line=line)]}]}


def spread(mid, sub, line, tag, a, b):
    return {"id": mid, "sub_type": sub, "name": "Spread", "status": "active", "market_strikes": [
        {"strike": abs(line), "selections": [side(1714, tag + "a", -105, 800, line, a, f"A {line:+g}"), side(1715, tag + "b", -115, 800, -line, b, f"B {-line:+g}")]}]}


def ml(mid, sub, tag, a, b):
    return {"id": mid, "sub_type": sub, "name": "Moneyline", "status": "active",
            "selections": [side(4, tag + "a", -150, 3000, None, a), side(5, tag + "b", 140, 3000, None, b)]}


T0 = time.time()
NBA, NFL = str(X.NBA), str(X.NFL)
G1 = {"starts": T0 + 7200, "teams": [(11, "BOS", "Boston Celtics"), (12, "ATL", "Atlanta Hawks")], "markets": [
    ou(1, "player_total_points", "Jayson Tatum Total Points", 26.5, "pts", (-120, 1500), (100, 900)),
    ou(2, "total", "Total", 228.5, "tot"), ml(3, "moneyline", "ml", 11, 12), spread(4, "spread", -4.5, "sp", 11, 12)]}
G2 = {"starts": T0 + 90000, "teams": [(11, "BOS", "Boston Celtics"), (13, "MIA", "Miami Heat")], "markets": [
    ou(5, "player_total_points", "Jayson Tatum Total Points", 27.5, "tom")]}
F1 = {"starts": T0 + 7200, "teams": [(21, "KC", "Kansas City Chiefs"), (22, "WAS", "Washington Commanders")], "markets": [
    spread(6, "spread", -3.0, "three", 21, 22), spread(7, "spread", -3.5, "hook", 21, 22), ml(8, "first_half_moneyline", "h1", 21, 22)]}
fake = FakeProphetx({NBA: {"901": G1, "902": G2}, NFL: {"903": F1}})
port = fake.start()
env = dict(os.environ, PROPHETX_API=f"http://127.0.0.1:{port}/partner", PROPHETX_PUBLIC=f"http://127.0.0.1:{port}/public",
           PX_WS_URL=f"ws://127.0.0.1:{port}", PX_LIST_REFRESH_S="3", PX_KEY_GAP_S="0", PX_LIVE_CHANNELS="3", PYTHONUNBUFFERED="1")
LOG = os.path.join(D, "feed.log")
logf = open(LOG, "w")
feed = subprocess.Popen([sys.executable, os.path.join(SKILL, "px_list.py"), "--stream"], env=env, stderr=logf, stdout=logf)


def live():
    return json.load(open(os.path.join(D, "prophetx_live.json")))


row = lambda i: live()["m"].get(i)   # noqa: E731
index = lambda: json.load(open(os.path.join(D, live()["index"])))   # noqa: E731

try:
    # ---------------------------------------------------------------------------------------- 1. the channels
    first = wait(live, 10)
    ok(first and first["state"] == "connecting" and not first["m"], "nothing is live before a list has been read under the channels")
    up = wait(lambda: live()["state"] == "live" and row("ptso") and row("hooka") and row("tomo") and live(), 40)
    ok(bool(up), f"the feed comes up live ({live().get('state')}, {live().get('n')} books, {live().get('why')})")
    subs = fake.subs()
    want = {"private-event-901", "private-event-903", "private-event-901-player_total_points", "private-event-902-player_total_points"}
    ok(want <= subs and "private-event-902" not in subs, f"one channel a game for its lines, one a game and sub-type for props ({len(subs)} held)")
    ok({"private-user-1", f"private-tournament-{NBA}", f"private-tournament-{NFL}"} <= subs and fake.stats["bad"] == 0 and fake.stats["signin"] >= 1,
       "the health check's and the tournaments' channels too, each signed for its socket")
    ok(fake.n == 2, f"four channels on sockets of three: two sockets ({fake.n})")
    # ---------------------------------------------------------------------------------------- 2. a book
    o, u = row("ptso"), row("ptsu")
    ok(near(o[1], chance(-120)) and near(o[0], 1 - chance(100)), f"the Over's ask is its own offer, its bid the Under's turned round ({o[:3]})")
    ok(near(u[0], 1 - o[1]) and near(u[1], 1 - o[0]) and u[2] == o[2], "the Under's id: the same book turned round")
    ok(abs(o[2] - min(1500 / chance(-120), 900 / chance(100))) < 2, f"sized in contracts off the dollars a taker can put on ({o[2]})")
    ix = index()
    ok(ix["props"]["nba"].get(novig.norm("Jayson Tatum")) == {"pts": {"26.5": "ptso"}}, "a player's soonest game, by the Over's id")
    ok(abs(ix["starts"]["ptsu"] - (T0 + 7200) * 1000) < 2000, "each id has its game's start")
    # ---------------------------------------------------------------------------------------- 3. ties
    ok(row("threea") is None and row("h1a") is None and row("hooka") and row("mla"), "a line that can tie at half pay is left out; the moneyline is kept")
    # ---------------------------------------------------------------------------------------- 4. messages
    lists = fake.stats["lists"]
    fake.offer("ptso", [(-140, 700, 2000), (-150, 700, 5000)])
    ok(wait(lambda: near(row("ptso")[1], chance(-140)), 4), "a message's best offer is the ask within a second or two")
    fake.offer("ptso", [(0.6, 700, None)])
    ok(wait(lambda: near(row("ptso")[1], 0.6), 4), "a price as a chance (ProphetX's from 6 January 2027) reads the same")
    ok(wait(lambda: abs(row("ptso")[2] - min(700 * 0.6 / 0.4 / 0.6, 900 / 0.5)) < 2, 4), f"no \"value\": the makers' dollars turned to the taker's side ({row('ptso')[2]})")
    fake.offer("ptso", [])
    ok(wait(lambda: row("ptso") is None, 5), "a side with nothing on it: no book")
    fake.offer("ptso", [(-120, 700, 1500)])
    ok(wait(lambda: row("ptso"), 5), "and back with the next offer")
    fake.offer("toto", [(-130, 500, 1000)], tell=False)
    ok(wait(lambda: near(row("toto")[1], chance(-130)), 12), "a change no message brought is put right by the next list")
    # ---------------------------------------------------------------------------------------- 5. stopped
    fake.status(NBA, 901, 2, "d")
    ok(wait(lambda: row("toto") is None and row("ptso"), 4), "a market that stopped trading is out, the game's others stay")
    ok(wait(lambda: row("toto"), 15), "listed as trading on a later list: back")
    # ---------------------------------------------------------------------------------------- 9. in a fair
    import game_lines  # noqa: E402
    import live_books  # noqa: E402
    import scan  # noqa: E402
    who = ("Jayson Tatum", "pts", 26.5)
    fv = scan.two_books(None, None, None, 0.04, 0.05, None, who, kname="prophetx", sport="nba")
    names = list(scan.LAST["names"])
    b = live_books.book("prophetx", "ptso")
    ok(b and near(b[1], chance(-120)), f"live_books reads it ({b})")
    alone = scan.two_books(None, b[0], b[1], 0.04, 0.05, b[2], kname="kalshi", more=[])
    ok(fv and alone and near(fv[0], alone[0]) and names == ["prophetx"], f"a prop: ProphetX's live book prices it on ProphetX's own board ({fv and fv[0]})")
    kb = scan.two_books(None, 0.50, 0.52, 0.04, 0.05, 1200, who, kname="kalshi", sport="nba")
    ok(kb and scan.LAST["names"] == ["kalshi", "prophetx"] and min(alone[0], 0.51) - 0.01 < kb[0] < max(alone[0], 0.51) + 0.01, f"and beside Kalshi's on Kalshi's ({kb and kb[0]})")
    ok(scan.two_books(None, 0.49, 0.50, 0.04, 0.05, None, kname="prophetx", more=[]) is None, "a list's price with no size prices nothing")
    ok(game_lines.feed_book("prophetx", {"ticker": "mla"}) and game_lines._read.__doc__, "a game line's row reads the same feed")
    # ---------------------------------------------------------------------------------------- 6. dropped
    n = fake.n
    fake.offer("mla", [(-170, 500, 3000)], tell=False)
    fake.drop()
    gone = wait(lambda: live()["n"] == 0 or live()["state"] != "live", 6)
    ok(bool(gone) and live_books._live("prophetx") is None or live()["n"] == 0, "a dropped socket: its books are out")
    ok(wait(lambda: fake.n > n and near(row("mla")[1], chance(-170)) and live()["state"] == "live", 30), "back on a new socket, off a list read since")
    # ---------------------------------------------------------------------------------------- 7. a game gone
    with fake.lock:
        del fake.games[NBA]["902"]
    ok(wait(lambda: "private-event-902-player_total_points" not in fake.subs() and row("tomo") is None, 15), "a game off the list: its books out, its channel let go")
    # ---------------------------------------------------------------------------------------- 8. refused
    fake.refuse = (403, {"error": "forbidden"})
    fake.drop()
    ok(wait(lambda: live()["state"] == "down" and "403" in live()["why"], 15), f"refused: down, and why ({live().get('why')})")
    ok(not live()["m"] and time.time() - live()["at"] < 4, "down: no books, the file still written each second")
    lists = fake.stats["lists"]
    ok(wait(lambda: fake.stats["lists"] > lists, 10), "the lists go on without the websocket")
finally:
    feed.terminate()
    feed.wait(10)
ok(live()["state"] == "down" and live()["why"] == "stopped", "stopped: the file says so")
text = open(LOG).read()
ok("px-secret" not in text and "px-access" not in text and "Traceback" not in text, "no key and no traceback in the log")
r = subprocess.run([sys.executable, os.path.join(SKILL, "px_live.py"), "--status"], env=env, capture_output=True, text=True, timeout=60)
ok(r.returncode == 0 and "down" in r.stdout, f"--status says it ({r.stdout.strip()[:100]})")
if fails:
    print(text[-3000:])
print("ALL PX LIVE CHECKS PASS" if not fails else f"{fails} PX LIVE CHECK(S) FAILED")
sys.exit(1 if fails else 0)
