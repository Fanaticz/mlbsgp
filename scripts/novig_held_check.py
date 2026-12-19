#!/usr/bin/env python3
"""Novig's feed watching the boards' own markets first, and its readers taking them a market at a time (12-19 audit).
No network, no key: a Feed with no connection, a made-up catalog and a made-up leg_watch.json in a temp folder.

  1. Feed.plan: the markets the boards' legs are on first, in every league (a line by its outcome id, a prop by its
     player, stat and line); then whole groups in the room left; a group watched last minute before a new one;
     "cover" only the whole groups; the status file's "held"; no leg_watch.json, or a broken one: as before
  2. novig.catalog a market at a time: a type not watched whole is one catalog read, each market the feed holds
     given its bids and levels; live_where and live_some serve those markets; a --live-only read still raises
  3. row["walked"], novig.READS, and one stderr line a catalog() call that served a market off the top, with why
  4. a market with a seq gap older than GAP_SERVE_S is not in the file, and is back with its snapshot
  5. the NBA curve's main line off each side walked, its size the contracts walked
  6. a reconnect: live once the list is written (cover grows as groups come in), the bucket's tokens kept, a late
     answer to a subscribe taken
Expected final line: "ALL NOVIG HELD CHECKS PASS"
"""
import contextlib
import io
import json
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SKILL)
sys.path.insert(0, os.path.join(SKILL, "..", "nba-ast-pts-sgp"))

D = tempfile.mkdtemp(prefix="nvheld-")
os.environ.update(NOVIG_LIVE_DIR=D, NBA_DATA_DIR=D, NV_QUOTES="0", NOVIG_STREAM_CAP="62")
for k in ("NOVIG_LIVE", "NOVIG_BOOK", "LEG_DEPTH_USD", "LEG_DEPTH_RANGE", "NOVIG_QTY_UNIT", "NOVIG_STREAM_TYPES", "LINE_CURVE"):
    os.environ.pop(k, None)

import depth  # noqa: E402
import novig  # noqa: E402
import novig_live  # noqa: E402
import sgp  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what, flush=True)
    fails += 0 if c else 1


def near(a, b, tol=1e-6):
    return a is not None and abs(a - b) <= tol


START = int((time.time() + 3 * 3600) * 1000)


def prop(lg, t, i, name=None, strike=None, ev="E1"):
    mid = f"{lg}-{t}-{i:02d}"
    strike = (i % 9 + 0.5) if strike is None else strike
    return {"marketId": mid, "description": f"{name or f'Player {lg}{t[:3]}{i}'} {strike} {t}", "eventId": ev, "marketType": t,
            "strike": str(strike), "status": "OPEN", "startsTs": START, "volume": 0, "openInterest": 0,
            "outcomes": [{"outcomeId": mid + "-o", "name": f"Over {strike}", "bid": {"price": "0.48", "qty": 30.0}},
                         {"outcomeId": mid + "-u", "name": f"Under {strike}", "bid": {"price": "0.50", "qty": 30.0}}]}


def line(lg, t, i, strike, ev="G1"):
    mid = f"{lg}-{t}-{i:02d}"
    return {"marketId": mid, "description": f"Game {ev} {t} {strike}", "eventId": ev, "marketType": t, "strike": str(strike),
            "status": "OPEN", "startsTs": START, "volume": 0, "openInterest": 0,
            "outcomes": [{"outcomeId": mid + "-o", "name": f"Over {strike}", "bid": {"price": "0.48", "qty": 30.0}},
                         {"outcomeId": mid + "-u", "name": f"Under {strike}", "bid": {"price": "0.50", "qty": 30.0}}]}


def slate():
    """NBA 30 (POINTS 20, ASSISTS 10), NFL 55 (RECEIVING_YARDS 25, RECEPTIONS 18, TOUCHDOWNS 12), NCAAB TOTAL 5."""
    nfl_rec = [prop("NFL", "RECEPTIONS", i) for i in range(18)]
    nfl_rec[4] = prop("NFL", "RECEPTIONS", 4, name="Isaiah Likely Jr.", strike=4.5)
    nfl_td = [prop("NFL", "TOUCHDOWNS", i) for i in range(12)]
    nfl_td[2] = prop("NFL", "TOUCHDOWNS", 2, name="D'Andre Swift", strike=0.5)
    return {"NBA": [prop("NBA", "POINTS", i) for i in range(20)] + [prop("NBA", "ASSISTS", i) for i in range(10)],
            "NFL": [prop("NFL", "RECEIVING_YARDS", i) for i in range(25)] + nfl_rec + nfl_td,
            "NCAAB": [line("NCAAB", "TOTAL", i, 140.5 + i) for i in range(5)]}


def feed(d=None):
    return novig_live.Feed("k", None, ["NBA", "NFL", "NCAAB"], d or tempfile.mkdtemp(prefix="nvheld-f-"))


def watch(d, legs):
    with open(os.path.join(d, "leg_watch.json"), "w") as f:
        json.dump({"at": time.time(), "legs": legs}, f)


def book(o_levels, u_levels, seq=1):
    """A book-channel snapshot's market: levels as [(price, contracts)] (the wire's qty is in cents of payout)."""
    def rows(tag, lv):
        return [{"orderId": f"{tag}{n}", "price": str(p), "qty": q * 100} for n, (p, q) in enumerate(lv)]
    return lambda mid: {"book": {"seq": seq, "orders": {mid + "-o": rows(mid + "o", o_levels), mid + "-u": rows(mid + "u", u_levels)}},
                        "lifecycle": {"seq": 1, "status": "OPEN"}}


DEEP = book([(0.48, 30), (0.47, 900), (0.46, 2000)], [(0.50, 30), (0.49, 900), (0.48, 2000)])


def bring_up(F, cat):
    """A plan taken and every market of it live with a three-level book, the files written (no connection)."""
    F.groups, F.items, F.league_of, F.order = F.plan(cat, F.cap)
    F.apply_snapshot({mid: DEEP(mid) for mid in F.items})
    F.state = "live"
    F.write_markets()
    F.write_live()


LEGS = {"nfl|isaiah likely|rec|4.5": {"sport": "nfl", "player": "Isaiah Likely", "stat": "rec", "line": 4.5, "sides": ["over"], "starts": START},
        "nfl|dandre swift|td|0.5": {"sport": "nfl", "player": "D'Andre Swift", "stat": "td", "line": 0.5, "sides": ["over"], "starts": START},
        "cbb|o|NCAAB-TOTAL-03-u": {"sport": "cbb", "stat": "", "line": 143.5, "sides": ["x"], "starts": START, "nv": "NCAAB-TOTAL-03-u"},
        "nba|o|NBA-POINTS-07-o": {"sport": "nba", "stat": "", "line": 7.5, "sides": ["x"], "starts": START, "nv": "NBA-POINTS-07-o"},
        "nfl|player gone|rec|9.5": {"sport": "nfl", "player": "Player Gone", "stat": "rec", "line": 9.5, "sides": ["over"], "starts": START},
        "nfl|started|rec|1.5": {"sport": "nfl", "player": "Player NFLREC1", "stat": "rec", "line": 1.5, "sides": ["over"], "starts": 1000}}
HELD = {"NFL-RECEPTIONS-04", "NFL-TOUCHDOWNS-02", "NCAAB-TOTAL-03"}

# ------------------------------------------------------------------------------------------------ 1. the plan
F0 = feed()
ok(F0.cap == 62, "the made-up cap is 62 markets (NOVIG_STREAM_CAP)")
g0, i0, _, _ = F0.plan(slate(), F0.cap)
ok(sorted(g0) == [("NBA", "ASSISTS"), ("NBA", "POINTS"), ("NCAAB", "TOTAL"), ("NFL", "RECEIVING_YARDS")] and len(i0) == 60 and not F0.singles,
   f"no leg_watch.json: whole groups, leagues in order, larger first, as before ({sorted(g0)}, {len(i0)} markets)")
ok(F0.past == {"NFL": ["RECEPTIONS", "TOUCHDOWNS"]}, f"... and the groups past the cap are kept for the file ({F0.past})")
Fb = feed()
with open(os.path.join(Fb.dir, "leg_watch.json"), "w") as fh:
    fh.write("{not json")
gb, ib, _, _ = Fb.plan(slate(), Fb.cap)
ok(sorted(gb) == sorted(g0) and set(ib) == set(i0) and not Fb.singles, "a leg_watch.json that can't be read: the same plan")

F = feed(D)
watch(D, LEGS)
err = io.StringIO()
with contextlib.redirect_stderr(err):
    groups, items, league_of, order = F.plan(slate(), F.cap)
ok(HELD <= set(items) and "NBA-POINTS-07" in items, "the boards' markets are watched in every league: an NFL prop of a type past the cap by its player, stat and line "
   "(Novig's 'Isaiah Likely Jr.', \"D'Andre Swift\"), a college line by its outcome id")
ok(F.singles == {"NFL-RECEPTIONS-04", "NFL-TOUCHDOWNS-02"}, f"... the two whose type is not watched whole are watched one by one ({sorted(F.singles)})")
ok(sorted(groups) == [("NBA", "ASSISTS"), ("NBA", "POINTS"), ("NCAAB", "TOTAL"), ("NFL", "RECEIVING_YARDS")] and len(items) == 62 <= F.cap,
   f"... then whole groups in the room left, never over the cap ({len(items)} of {F.cap})")
ok(F.held_n == 4 and league_of["NFL-TOUCHDOWNS-02"] == "NFL", f"... four of the boards' markets found (a leg with no market, and one whose game has started, are not): {F.held_n}")
ok("past the 62 cap" in err.getvalue() and "2 of the boards' markets in them watched one by one" in err.getvalue() and err.getvalue().count("\n") == 1,
   f"the log says the groups past the cap once, and the markets held ({err.getvalue().strip()[:150]})")
err = io.StringIO()
with contextlib.redirect_stderr(err):
    F.groups, F.items, F.league_of, F.order = groups, items, league_of, order
    F.plan(slate(), F.cap)
ok(err.getvalue() == "", "... and not again while they are the same")
F.apply_snapshot({mid: DEEP(mid) for mid in F.items})
F.state = "live"
ok(F.cover() == {"NBA": ["ASSISTS", "POINTS"], "NCAAB": ["TOTAL"], "NFL": ["RECEIVING_YARDS"]}, f"cover lists only the groups watched whole ({F.cover()})")
F.write_markets()
F.write_live()
st = json.load(open(os.path.join(D, "novig_live_status.json")))
ok(st.get("held") == 2 and st.get("board") == 4 and st.get("watched") == 62 and st.get("past") == {"NFL": ["RECEPTIONS", "TOUCHDOWNS"]},
   f"the status file: held 2, board 4, past the cap ({ {k: st.get(k) for k in ('held', 'board', 'watched', 'past')} })")
mk = json.load(open(os.path.join(D, st["markets"])))
ok({"NFL-RECEPTIONS-04", "NFL-TOUCHDOWNS-02"} <= {m["marketId"] for m in mk["leagues"]["NFL"]}, "the markets file lists the singly watched markets under their league")

# the room: more legs than the cap
Fc = feed()
Fc.cap = 3
watch(Fc.dir, LEGS)
with contextlib.redirect_stderr(io.StringIO()):
    gc, ic, _, _ = Fc.plan(slate(), Fc.cap)
ok(len(ic) == 3 and not gc and "NBA-POINTS-07" in ic, f"more of the boards' markets than the cap: the cap holds, leagues in order ({sorted(ic)})")

# no flapping: a group watched last minute stays before a new, larger one is taken
Fs = feed()
cat = slate()
with contextlib.redirect_stderr(io.StringIO()):
    Fs.groups, Fs.items, Fs.league_of, Fs.order = Fs.plan(cat, Fs.cap)
    ok(("NFL", "RECEIVING_YARDS") in Fs.groups, "(first: NFL's largest group, receiving yards, is watched)")
    cat2 = slate()
    cat2["NFL"] = cat2["NFL"][:20] + [prop("NFL", "RECEPTIONS", 20 + i) for i in range(4)] + cat2["NFL"][25:]   # yards 20, receptions 22
    g2, _, _, _ = Fs.plan(cat2, Fs.cap)
    ok(("NFL", "RECEIVING_YARDS") in g2 and ("NFL", "RECEPTIONS") not in g2,
       "a minute on, receptions is the larger group: receiving yards, watched last minute and still fitting, stays")
    Fn = feed()
    g3, _, _, _ = Fn.plan(cat2, Fn.cap)
    ok(("NFL", "RECEPTIONS") in g3 and ("NFL", "RECEIVING_YARDS") not in g3, "... where a feed starting fresh takes the larger first, as before")
    cat3 = dict(cat2, NFL=None)
    g4, i4, _, _ = Fs.plan(cat3, Fs.cap)
    ok(("NFL", "RECEIVING_YARDS") in g4 and len(g4[("NFL", "RECEIVING_YARDS")]) == 25, "a league whose catalog was not read keeps what was watched for it")

# refresh: the boards' markets subscribed first, a group at a time; a single no longer held is dropped; gone() forgets it
Fr = feed()
watch(Fr.dir, LEGS)
calls = []
Fr.structure = slate
Fr.subscribe = lambda mids: calls.append(("sub", list(mids), Fr.state))
Fr.unsubscribe = lambda mids: calls.append(("unsub", list(mids), Fr.state))
Fr.ws, Fr.state = object(), "connecting"
with contextlib.redirect_stderr(io.StringIO()):
    Fr.refresh()
sub = calls[0][1]
ok(calls[0][0] == "sub" and set(sub[:4]) == HELD | {"NBA-POINTS-07"} and len(sub) == 62, f"a refresh subscribes the boards' markets first ({sub[:4]})")
runs = [m.rsplit("-", 1)[0] for m in sub[4:]]
ok([r for n, r in enumerate(runs) if n == 0 or runs[n - 1] != r] == ["NBA-POINTS", "NBA-ASSISTS", "NFL-RECEIVING_YARDS", "NCAAB-TOTAL"],
   "... then a whole group at a time, so a group is in cover as soon as its own markets are in")
ok(calls[0][2] == "live", "6. the feed says live once its list is written, before the subscribes are done")
ok(Fr.cover() == {}, "... with nothing in cover until a group's every market is live")
Fr.apply_snapshot({mid: DEEP(mid) for mid in sub if mid.startswith("NBA-POINTS") or mid in HELD})
ok(Fr.cover() == {"NBA": ["POINTS"]}, f"... and each group as it comes in ({Fr.cover()})")
Fr.write_live()
j = json.load(open(os.path.join(Fr.dir, "novig_live.json")))
ok(j["state"] == "live" and j["cover"] == {"NBA": ["POINTS"]} and len(j["m"]) == 23, f"... the file holds what is live so far ({len(j['m'])} markets)")
Fr.apply_snapshot({mid: DEEP(mid) for mid in sub})
with Fr.lock:
    Fr.gone("NFL-TOUCHDOWNS-02")
ok("NFL-TOUCHDOWNS-02" not in Fr.singles and "NFL-TOUCHDOWNS-02" not in Fr.items, "a singly watched market that closes is forgotten")
legs2 = {k: v for k, v in LEGS.items() if "likely" not in k}
watch(Fr.dir, legs2)
calls.clear()
Fr.structure = lambda: {lg: [m for m in ms if m["marketId"] != "NFL-TOUCHDOWNS-02"] for lg, ms in slate().items()}
with contextlib.redirect_stderr(io.StringIO()):
    Fr.refresh()
unsub = [c[1] for c in calls if c[0] == "unsub"]
ok(unsub == [["NFL-RECEPTIONS-04"]] and "NFL-RECEPTIONS-04" not in Fr.singles, f"a market no board holds any more is unsubscribed on the next refresh ({unsub})")

# ------------------------------------------------------------------------------------------------ 2. a market at a time
HTTP = []


def http(q):
    HTTP.append(dict(q))
    types = set(str(q.get("marketType") or "").split(",")) - {""}
    return [json.loads(json.dumps(m)) for m in slate().get(q.get("league"), []) if not types or m["marketType"] in types]


real_http, novig.http_catalog = novig.http_catalog, http
Q = {"league": "NFL", "eventStatus": "OPEN_PREGAME", "marketType": "RECEIVING_YARDS,RECEPTIONS,TOUCHDOWNS"}
novig.READS.update(feed=0, top=0)
err = io.StringIO()
with contextlib.redirect_stderr(err):
    got = novig.catalog(Q)
by = {m["marketId"]: m for m in got}
ok(len(HTTP) == 1 and HTTP[0]["marketType"] == "RECEPTIONS,TOUCHDOWNS" and len(got) == 55,
   f"a read of three NFL types, one watched whole: one catalog read, of the other two alone ({[h['marketType'] for h in HTTP]})")
ok(all(o.get("levels") for o in by["NFL-RECEIVING_YARDS-03"]["outcomes"]), "the covered type is off the feed, with its levels")
ok(all(o.get("levels") for m in ("NFL-RECEPTIONS-04", "NFL-TOUCHDOWNS-02") for o in by[m]["outcomes"]),
   "the boards' two markets of the types past the cap have the feed's levels too")
ok(not any(o.get("levels") for o in by["NFL-RECEPTIONS-05"]["outcomes"]) and by["NFL-RECEPTIONS-05"]["outcomes"][0]["bid"]["qty"] == 30.0,
   "... and a market of those types no board holds is the catalog's top")
row, top = novig.quote(by["NFL-RECEPTIONS-04"]), novig.quote(by["NFL-RECEPTIONS-05"])
w = depth.walk([(0.48, 30), (0.47, 900), (0.46, 2000)])
ok(row["walked"] is True and near(row["bid"], round(w[0], 4)) and near(row["top_bid"], 0.48) and row["qty"] > 1000,
   f"3. the held leg's row is walked to $1,000: bid {row['bid']} off a top of 0.48, {row['qty']} contracts")
ok(top["walked"] is False and near(top["bid"], 0.48) and top["qty"] == 30.0 and "top_bid" not in top, "3. ... the other is marked not walked: the top, 30 contracts")
one = novig.quote(dict(by["NFL-RECEPTIONS-04"], outcomes=[by["NFL-RECEPTIONS-04"]["outcomes"][0],
                                                              {k: v for k, v in by["NFL-RECEPTIONS-04"]["outcomes"][1].items() if k != "levels"}]))
ok(one["walked"] is False, "3. ... and a row with levels on one side alone is not walked")
ok(novig.READS == {"feed": 27, "top": 28}, f"3. novig.READS counts the call: 27 walked, 28 off the top ({novig.READS})")
lines = err.getvalue().strip().split("\n")
ok(len(lines) == 1 and lines[0] == "novig: NFL RECEPTIONS,TOUCHDOWNS: 28 of 55 markets off the catalog's top (type past the feed's cap)",
   f"3. one line for the call, with why ({lines})")

HTTP.clear()
err = io.StringIO()
with contextlib.redirect_stderr(err):
    allc = novig.catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME", "marketType": "POINTS,ASSISTS"})
ok(not HTTP and len(allc) == 30 and err.getvalue() == "", "a read the feed covers whole: no catalog read, nothing off the top, no line")
whole = novig.catalog({"league": "NCAAB", "eventStatus": "OPEN_PREGAME"})
ok(len(HTTP) == 1 and all(o.get("levels") for m in whole for o in m["outcomes"]),
   "a whole league's read (no market type) is the catalog's, each market the feed holds with its levels")

w1 = novig.live_where(["NFL-RECEPTIONS-04-o", "NCAAB-TOTAL-03-u"])
ok(w1 and w1["NFL-RECEPTIONS-04-o"][1] == 0 and w1["NFL-RECEPTIONS-04-o"][0]["outcomes"][0].get("levels") and w1["NCAAB-TOTAL-03-u"][1] == 1,
   "live_where serves a singly watched market, levels and all")
ok(novig.live_where(["NFL-RECEPTIONS-04-o", "NFL-RECEPTIONS-05-o"]) is None, "... and is still all or nothing")
some = novig.live_some(["NFL-RECEPTIONS-04-o", "NFL-RECEPTIONS-05-o", "NFL-TOUCHDOWNS-02-u"])
ok(set(some) == {"NFL-RECEPTIONS-04-o", "NFL-TOUCHDOWNS-02-u"} and some["NFL-TOUCHDOWNS-02-u"][1] == 1, "live_some: the held legs, a leg at a time")
ok(novig.moved_since(["NFL-RECEPTIONS-04-o"], int(time.time() * 1000) + 1000) is False, "moved_since reads a singly watched market")


def live_only(q):
    raise RuntimeError(f"{q.get('league')} not on the live feed")


novig.http_catalog = live_only
try:
    novig.catalog(Q)
    raised = False
except RuntimeError as e:
    raised = "not on the live feed" in str(e)
ok(raised, "a --live-only read of a sport with a type off the feed still raises (it keeps its last read), no network")
ok(len(novig.catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME", "marketType": "POINTS"})) == 20, "... and a covered read needs no catalog")
novig.http_catalog = http

# ------------------------------------------------------------------------------------------------ 3. the line's reasons


def said(q, **env):
    old = {k: os.environ.get(k) for k in env}
    os.environ.update(env)
    e = io.StringIO()
    try:
        with contextlib.redirect_stderr(e):
            novig.catalog(q)
    finally:
        for k, v in old.items():
            os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
    return e.getvalue().strip()


ok(said(Q, NOVIG_LIVE="0") == "", "NOVIG_LIVE=0: the catalog's top is what was asked for, no line")
F.state = "connecting"
F.write_live()
s = said(Q)
ok(s == "novig: NFL RECEIVING_YARDS,RECEPTIONS,TOUCHDOWNS: 55 of 55 markets off the catalog's top (feed connecting)", f"the feed connecting: said so ({s})")
F.state = "live"
F.write_live()
j = json.load(open(os.path.join(D, "novig_live.json")))
j["at"] = int((time.time() - 60) * 1000)
json.dump(j, open(os.path.join(D, "novig_live.json"), "w"))
s = said(Q)
ok(s.endswith("(feed stale, 60 s old)") and "55 of 55" in s, f"a stale feed: said so ({s[-40:]})")
os.rename(os.path.join(D, "novig_live.json"), os.path.join(D, "novig_live.json.away"))
s = said(Q)
ok(s.endswith("(feed off)"), f"no feed file: feed off ({s[-20:]})")
os.rename(os.path.join(D, "novig_live.json.away"), os.path.join(D, "novig_live.json"))
F.write_live()

# ------------------------------------------------------------------------------------------------ 4. a gap
ok(novig_live.GAP_SERVE_S == 5.0, "a gapped market is served for GAP_SERVE_S, 5 seconds")
G = "NFL-RECEPTIONS-04"
F.apply_delta({G: {"book": {"seq": 5, "deltas": [{"kind": "remove", "orderId": G + "o0"}]}}})
ok(F.mk[G]["gap"] and G in F.resnap, "a missed message: the market waits for a snapshot")
F.write_live()
ok(novig.live_where([G + "-o"]) is not None, "a gap just opened: still served")
F.mk[G]["gap"] = time.time() - 6
F.mk["NFL-RECEIVING_YARDS-03"]["gap"] = time.time() - 6
F.write_live()
j = json.load(open(os.path.join(D, "novig_live.json")))
ok(G not in j["m"] and "NFL-RECEIVING_YARDS-03" not in j["m"] and len(j["m"]) == 60, "6 seconds on: left out of the file's markets")
ok("RECEIVING_YARDS" not in (j["cover"].get("NFL") or []), "... and its group out of cover (a covered type has every open market in the file)")
ok(novig.live_where([G + "-o"]) is None and novig.live_some([G + "-o", "NFL-TOUCHDOWNS-02-o"]).keys() == {"NFL-TOUCHDOWNS-02-o"},
   "live_where no longer serves it frozen; live_some gives the legs still live")
HTTP.clear()
with contextlib.redirect_stderr(io.StringIO()):
    got = {m["marketId"]: m for m in novig.catalog(Q)}
ok(len(HTTP) == 1 and not got[G]["outcomes"][0].get("levels") and got["NFL-RECEIVING_YARDS-04"]["outcomes"][0].get("levels")
   and not got["NFL-RECEIVING_YARDS-03"]["outcomes"][0].get("levels"),
   "catalog(): the gapped markets are the catalog's, the rest of their type still the feed's")
F.apply_snapshot({G: DEEP(G), "NFL-RECEIVING_YARDS-03": DEEP("NFL-RECEIVING_YARDS-03")})
F.write_live()
ok(novig.live_where([G + "-o"]) is not None and "RECEIVING_YARDS" in json.load(open(os.path.join(D, "novig_live.json")))["cover"]["NFL"],
   "its snapshot: back in the file, its group back in cover")

# ------------------------------------------------------------------------------------------------ 5. the curve's main line


def total(strike, o_lv, u_lv, levels=True):
    m = line("NBA", "TOTAL", int(strike), strike, ev="N1")
    for o, lv in zip(m["outcomes"], (o_lv, u_lv)):
        o["bid"] = {"price": str(lv[0][0]), "qty": float(lv[0][1])}
        if levels:
            o["levels"] = [list(x) for x in lv]
    return m


# 226.5: 40 at the top, 2,000 behind it a cent back. 228.5: 600 at the top and no more.
A_O, A_U = [(0.49, 40), (0.48, 2000)], [(0.50, 40), (0.49, 2000)]
B_O, B_U = [(0.46, 600)], [(0.52, 600)]
ms = [total(226.5, A_O, A_U), total(228.5, B_O, B_U), total(230.5, [(0.40, 20)], [(0.57, 20)])]
t = novig._curve_top(ms[0])
y, n = depth.walk(A_O), depth.walk(A_U)
f0, f1 = sgp.devig_worst(1 - n[0], 1 - y[0])
ok(near(t[0], (f0 + 1 - f1) / 2) and near(t[2], round(min(y[1], n[1]), 2)) and t[2] > 1900,
   f"the main line's price is off each side walked, its size the contracts walked ({t[0]:.4f}, {t[2]})")
ok(near(t[1], 1 - 0.49 - 0.50), "... its width the top's (the 5c rule)")
novig.curve_mark(ms)
ok("_curve" not in ms[0] and ms[1]["_curve"]["line"] == 226.5 and near(ms[1]["_curve"]["qty"], t[2]) and near(ms[1]["_curve"]["p"], round(t[0], 5)),
   "curve_mark picks the line deep when walked, 226.5 (40 contracts at its top), over 228.5's 600 at the top")
flat = [total(226.5, A_O, A_U, levels=False), total(228.5, B_O, B_U, levels=False), total(230.5, [(0.40, 20)], [(0.57, 20)], levels=False)]
tf = novig._curve_top(flat[0])
g0, g1 = sgp.devig_worst(1 - 0.50, 1 - 0.49)
ok(near(tf[0], (g0 + 1 - g1) / 2) and tf[2] == 40.0, "with no levels (the catalog): the top bid and its qty, as before")
novig.curve_mark(flat)
ok("_curve" not in flat[1] and flat[0]["_curve"]["line"] == 228.5, "... and the main line is then the one with the most at its top, as before")

# ------------------------------------------------------------------------------------------------ 6. a reconnect
real_call = novig_live.call
novig_live.call = lambda *a, **k: (200, {"stream": {"capacity": 512, "refillPerSec": 32}, "maxWatchedMarkets": 8192})
try:
    Fq = feed()
    Fq.limits()
    ok(Fq.bucket.t >= 511, "the first connection's bucket starts full")
    Fq.bucket.take(500)
    Fq.limits()
    ok(Fq.bucket.t < 20 and Fq.bucket.cap == 512, f"a reconnect keeps the tokens left, it does not start a full bucket ({Fq.bucket.t:.0f} of 512)")
finally:
    novig_live.call = real_call


class WS:
    def __init__(self, msgs):
        self.msgs = list(msgs)

    def recv(self, timeout=None):
        if not self.msgs:
            raise novig_live.Closed("done")
        return json.dumps(self.msgs.pop(0))


Fl = feed()
Fl.items = {"A": {"marketId": "A"}, "B": {"marketId": "B"}}
Fl.apply_snapshot({"B": book([(0.40, 10)], [(0.55, 10)], seq=9)("B")})
Fl.late = {7}
Fl.reader(WS([{"nonce": 7, "snapshot": {"A": book([(0.48, 30)], [(0.50, 30)], seq=3)("A"), "B": book([(0.30, 10)], [(0.60, 10)], seq=4)("B"),
                                         "C": book([(0.48, 30)], [(0.50, 30)])("C")}},
              {"nonce": 8, "snapshot": {}}]))
ok("A" in Fl.mk and Fl.mk["A"]["live"] and Fl.mk["A"]["seq"] == 3, "the answer to a subscribe given up on is taken when it comes")
ok(Fl.mk["B"]["seq"] == 9 and Fl.mk["B"]["bids"]["B-o"][0] == "0.4" and "C" not in Fl.mk, "... not over a newer read, nor for a market no longer wanted")
ok(7 not in Fl.late and 7 not in Fl.replies and 8 in Fl.replies, "... and an answer in time goes to its request, as before")

novig.http_catalog = real_http
print(f"{fails} NOVIG HELD CHECK(S) FAILED" if fails else "ALL NOVIG HELD CHECKS PASS")
sys.exit(1 if fails else 0)
