#!/usr/bin/env python3
"""A ↻, a Bet or a pass while Novig can't be read (12-28, Max: "Fix all", on "I'd keep Novig's last price if it's under 20
minutes old and otherwise refuse the bet"). No network, no key; the books are stand-ins.

  1. Kalshi's prop leg: Novig read; Novig failing, the last fair 5 and 25 minutes old; Novig read with no such line
  2. the same on Polymarket (NFL and NBA), on a game line, on a college line, on a first half, and on ProphetX's ↻
  3. a pass: the leg at the refresh's last read, with that read's time; none there: Kalshi's alone, as before
  4. novig.http_catalog: an error in a 200 and an empty list with the slate on are "unread"; a real empty slate is not
  5. leg_refresh.py: a stat gone empty beside others keeps its last read
  6. apart: a counted book 5c or more from the rest
  7. a pass's game lines: Novig's as last read, 20 minutes at most; past that listed, and not bet
  8. a book crossed at its top is not counted
Expected final line: "ALL NOVIG UNREAD CHECKS PASS"
"""
import argparse
import io
import json
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
D = tempfile.mkdtemp(prefix="nvunread-")
os.environ["NOVIG_LIVE_DIR"] = os.environ["NBA_DATA_DIR"] = D
os.environ.pop("NOVIG_EMPTY_MIN", None)
sys.path[:0] = [os.path.join(HERE, "..", ".claude", "skills", s) for s in ("nba-sgp-fv", "nba-ast-pts-sgp")]
import novig  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import scan_polymarket as P  # noqa: E402
import scan_prophetx as X  # noqa: E402
import leg_refresh as R  # noqa: E402

fails = 0
NOW = time.time()
LATER = int((NOW + 5 * 3600) * 1000)
FETCH, CATALOG, HTTP = novig.fetch, novig.catalog, novig.http_catalog


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


def near(a, b, d=0.0011):
    return a is not None and abs(a - b) <= d


def prop(name, line, over, under, typ="RECEPTIONS", mid="m", starts=LATER):
    return {"marketId": mid, "eventId": "E", "marketType": typ, "strike": line, "description": f"{name} {line} {typ}", "volume": 87000,
            "startsTs": starts, "outcomes": [
                {"outcomeId": mid + "-o", "name": f"Over {line}", "subjectId": "s", "bid": {"price": over, "qty": 3700}},
                {"outcomeId": mid + "-u", "name": f"Under {line}", "subjectId": "s", "bid": {"price": under, "qty": 3700}}]}


def bad(*a, **k):
    raise SystemExit("Novig 429")


def slip(p=0.289, age=300, **leg):
    """A two-leg slip whose legs were read `age` seconds ago; the second is another line of his."""
    one = dict({"id": "KX-1", "event": "E1", "stat": "rec", "line": 4.5, "side": "over", "yes": True, "p": p, "fair": 246, "width": .02,
                "src": "both", "text": "5+ REC", "read_at": NOW - age}, **leg)
    return {"key": "k", "player": "Joe Test", "label": "x", "starts": LATER, "at": NOW, "r": .2, "j": scan.sgp.joint(.2, p, p),
            "legs": [one, dict(one, id="KX-2")]}


A = argparse.Namespace(league="nfl", max_spread=.05, kalshi_spread=.05, unit=250, kelly=.25, stake=100, price_only=False)
KBOOK = (.38, .41, 7)   # seven contracts on Kalshi, against Novig's 28 / 30 with 3,700
K.kalshi_now = lambda tid, m: KBOOK
K.call = lambda *a, **k: (200, {"markets": [{"ticker": t, "status": "active", "yes_sub_title": "Joe Test: 5+", "yes_bid_dollars": ".38",
                                             "yes_ask_dollars": ".41"} for t in ("KX-1", "KX-2")]})

# ------------------------------------------------------------------------------------------------------- 1. Kalshi's prop
novig.fetch = lambda *a, **k: [prop("Joe Test", 4.5, .28, .70)]
c, read = slip(), []
why = K.reprice(c, A, read)
TRUE = c["legs"][0]["p"]
ok(why is None and near(TRUE, .289) and read == [0, 1], f"Novig read: the leg at {TRUE:.3f}, Novig's book weighed with Kalshi's seven contracts")

novig.fetch = bad
c, read = slip(), []
j, at = c["j"], c["legs"][0]["read_at"]
why = K.reprice(c, A, read)
ok(why is None and c["legs"][0]["p"] == .289 and c["j"] == j, f"Novig failing, read 5 minutes ago: the fair stands ({why or round(c['legs'][0]['p'], 3)}; Kalshi alone is 0.394)")
ok(read == [] and c["legs"][0]["read_at"] == at and c["legs"][0]["src"] == "both", "... not said to be read, and its read time is not renewed")
why = K.reprice(slip(age=25 * 60), A)
ok(bool(why) and "Novig could not be read" in why and "25 minutes" in why, f"... read 25 minutes ago: refused ({why})")
c = slip()
for L in c["legs"]:
    L.pop("read_at")
ok(K.reprice(dict(c, at=0), A) is not None, "... with no time it was read: refused")
got = K.place(slip(age=25 * 60), A, 100, 1.0, 0.0)
ok(got[0] is None and "Novig could not be read" in str(got[1]), "the Bet button on it: nothing sent, and the reason said")

n = [0]


def counted(*a, **k):
    n[0] += 1
    bad()


novig.fetch = counted
K.review([slip(), slip(), slip()], A)
ok(n[0] == 1, f"a failed read is asked once a run, not once a leg ({n[0]})")
novig.fetch = lambda *a, **k: [prop("Joe Test", 6.5, .28, .70)]
c = slip()
why = K.reprice(c, A)
ok(why is None and near(c["legs"][0]["p"], .394), f"Novig read, and it lists no such line: Kalshi's book alone, as before ({c['legs'][0]['p']:.3f})")
K.kalshi_now = lambda tid, m: (.30, .60, 7)
novig.fetch = bad
c = slip()
ok(K.reprice(c, A) is None and c["legs"][0]["p"] == .289, "Kalshi's book wide and Novig failing: the last fair, not Kalshi's bid")
ok("Novig could not be read" in str(K.reprice(slip(age=25 * 60), A)), "... and refused past 20 minutes")
c = slip(stat="pts", line=24.5)
ok(K.reprice(c, argparse.Namespace(**dict(vars(A), league="nba"))) is None and c["legs"][0]["p"] == .289, "... an NBA leg the same (novig_leg)")
K.kalshi_now = lambda tid, m: KBOOK

# ------------------------------------------------------------------------------------------------------- 2. the other paths
P.market = lambda slug: {"status": "MARKET_STATUS_OPEN", "closed": False, "metadata": {"playerName": "Joe Test"}}
P._open = lambda m: True
P.firm = lambda m, slug: KBOOK
novig.fetch = bad
c = slip()
ok(P.reprice(c, A) is None and c["legs"][0]["p"] == .289, "Polymarket's NFL prop: the last fair")
ok("Novig could not be read" in str(P.reprice(slip(age=25 * 60), A)), "... refused past 20 minutes")
name = next(iter(scan.sgp.load()[1]))
NBA = argparse.Namespace(**dict(vars(A), league="nba"))
c = dict(slip(stat="pts", line=24.5), player=name)
ok(P.reprice(c, NBA) is None and c["legs"][0]["p"] == .289, "Polymarket's NBA prop: the last fair (the whole slip was refused with an error)")
ok("Novig could not be read" in str(P.reprice(dict(slip(stat="pts", line=24.5, age=25 * 60), player=name), NBA)), "... refused past 20 minutes")

novig.catalog = bad
LINE = dict(stat="tot", line=44.5, nv="m-o", text="Over 44.5", kind="line")
is_line = scan.book_util.is_line(LINE)
for who, f in (("Kalshi", K.reprice), ("Polymarket", P.reprice)):
    c = slip(**LINE)
    why = f(c, A)
    ok(is_line and why is None and c["legs"][0]["p"] == .289, f"{who}'s game line: the last fair ({why or round(c['legs'][0]['p'], 3)})")
    ok("Novig could not be read" in str(f(slip(age=25 * 60, **LINE), A)), "... refused past 20 minutes")
CBB = argparse.Namespace(**dict(vars(A), league="cbb"))
scan.live_books.book = lambda src, i: KBOOK
c = slip(ex={"kalshi": {"id": "KX-1", "yes": True}}, **LINE)
ok(K.college_again(c, CBB) is None and c["legs"][0]["p"] == .289 and not c.get("fv_at"), "a college line: the last fair, and fv_at not renewed")
ok("Novig could not be read" in str(K.college_again(slip(age=25 * 60, ex={"kalshi": {"id": "KX-1", "yes": True}}, **LINE), CBB)), "... refused past 20 minutes")
c = slip(ex={"kalshi": {"id": "KX-1", "yes": True}}, xonly=True, stat="tot", line=44.5, id="KX-1")
c["legs"][0].pop("nv", None)
scan.live_books.book = lambda src, i: (.38, .41, 900)
ok(K.college_again(c, CBB) is None and near(c["legs"][0]["p"], .394), "a college line Novig never listed: the exchanges' own books, as before")
scan.live_books.book = lambda src, i: None

K.nflq1_candidates = lambda *a, **k: ([dict(slip(p=.394), key="k", rough=False)], None)
novig.UNREAD[("NFL", "TOTAL_1H")] = "429"
c = dict(slip(nv="m-o"), shape="nfl:h1")
ok(K.reprice(c, A) is None and c["legs"][0]["p"] == .289, "a first-half slip with Novig's book on it: the last fair")
ok("Novig could not be read" in str(K.reprice(dict(slip(age=25 * 60, nv="m-o"), shape="nfl:h1"), A)), "... refused past 20 minutes")
novig.UNREAD.clear()
c = dict(slip(), shape="nfl:h1")
ok(K.reprice(c, A) is None and c["legs"][0]["p"] == .394, "... Novig read: both exchanges' books again, as before")


def px(row, league="nfl"):
    asked = []

    def ask(c, stake):
        asked.append(c)
        return None, "asked"
    X.ask = ask
    sys.stdin, so, sys.stdout = io.StringIO(json.dumps(row)), sys.stdout, io.StringIO()
    try:
        X.requote(argparse.Namespace(**dict(vars(A), league=league)))
        said = sys.stdout.getvalue()
    finally:
        sys.stdin, sys.stdout = sys.__stdin__, so
    return (asked[0] if asked else None), json.loads(said)


def nfl_unread(a):
    novig.UNREAD[("NFL", "RECEPTIONS")] = "429"
    return [dict(slip(p=.394), key="k")], {}


X.nfl_candidates = nfl_unread
c, said = px(slip())
ok(c is not None and c["legs"][0]["p"] == .289, "ProphetX's ↻: the row at its last fair, and ProphetX asked")
c, said = px(slip(age=25 * 60))
ok(c is None and "Novig could not be read" in said["error"], f"... refused past 20 minutes ({said.get('error')})")
novig.UNREAD.clear()
X.nfl_candidates = lambda a: ([dict(slip(p=.394), key="k")], {})
c, said = px(slip())
ok(c is not None and c["legs"][0]["p"] == .394, "... Novig read: the slip as a pass lists it now, as before")

# ------------------------------------------------------------------------------------------------------- 3. a pass
day = time.strftime("%Y-%m-%d", time.gmtime(LATER / 1000 - 5 * 3600))


def fv(age):
    k = f"nfl|joe test|rec|4.5|{day}"
    with open(os.path.join(D, "leg_fv.json"), "w") as f:
        json.dump({"at": NOW, "legs": {k: {"over": .289, "under": .701}}, "src": {k: "kalshi+novig"}, "read": {k: NOW - age},
                   "books": {k: {"novig": [.28, .30, .28, .30, 3700, .99, 900, True], "kalshi": [.38, .41, .38, .41, 7, .01, 3, True]}}}, f)
    os.utime(os.path.join(D, "leg_fv.json"), (NOW, NOW + age))


def two(starts=LATER):
    return scan.two_books(None, *KBOOK[:2], .05, .05, 7, who=("Joe Test", "rec", 4.5), kname="kalshi", sport="nfl", more=[], starts=starts)


fv(300)
ok(near(two()[0], .394), "a pass, Novig read and no such line: Kalshi's book, whatever the refresh last had")
novig.UNREAD[("NFL", "RECEPTIONS")] = "429"
b = two()
ok(b[0] == .289 and b[1] == .701 and b[3] == "both" and scan.books_of(b[3]) == ["kalshi", "novig"], f"Novig failing: the refresh's last read ({b})")
c = {"legs": [{"stat": "rec", "line": 4.5, "p": .289}, {"stat": "rec", "line": 5.5, "p": .394}]}
K.stamp_read([c], NOW)
ok(near(c["legs"][0]["read_at"], NOW - 300, 1) and near(c["legs"][1]["read_at"], NOW, 1), "... with that read's time on the leg, not the pass's")
ok(near(two(LATER + 7 * 86400000)[0], .394), "... his next game's line is not this one's")
fv(25 * 60)
ok(near(two()[0], .394), "... a last read of 25 minutes ago is not used: the pass goes on off the exchanges' books, no build is left out")
novig.UNREAD.clear()

# ------------------------------------------------------------------------------------------------------- 4. the catalog
page = [None]


class Body(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


novig.fetch, novig.catalog = FETCH, CATALOG
novig.keepalive.urlopen = lambda req, timeout=30: Body(json.dumps(page[0]).encode())
SEEN = os.path.join(D, novig.SEEN_FILE)


def read_nfl(items, stats=("rec",)):
    page[0] = items if isinstance(items, dict) else {"items": items, "next": None}
    try:
        return len(novig.fetch("NFL", stats))
    except novig.Unread as e:
        return str(e)


def slate(n, starts=LATER, typ="RECEPTIONS"):
    return [prop(f"Man {i}", 4.5, .48, .50, typ, f"{typ}{i}", starts) for i in range(n)]


got = read_nfl({"error": "internal"})
ok(isinstance(got, str) and novig.unread("NFL", "rec"), f"a 200 with an error in it is not an empty slate ({got})")
ok(read_nfl([]) == 0 and not novig.unread("NFL", "rec"), "an empty list where nothing was listed before: an empty slate")
ok(read_nfl(slate(120)) == 120 and os.path.exists(SEEN), "120 markets read")
got = read_nfl([])
ok(isinstance(got, str) and "120" in got, f"an empty list minutes later, their games not started: not read ({got})")
got = read_nfl(slate(80, typ="RECEIVING_YARDS"), ("rec", "yds"))
ok(got == 80 and novig.unread("NFL", "rec") and not novig.unread("NFL", "yds"), "one stat gone beside another that is there: the other stands, that one is unread")
ok(read_nfl(slate(120)) == 120 and not novig.unread("NFL", "rec"), "back: read again")
# Novig's moneylines with no "strike" at all (its catalog since 12-31: "CFB: KeyError: 'strike'", and every other board without them)
bare = [dict(prop("AAA", 0, .48, .50, t, t)) for t in ("MONEY", "MONEY_1H", "TOTAL")]
for m in bare:
    m.pop("strike")
page[0] = {"items": bare, "next": None}
got = {m["marketType"]: scan.two_way(m) for m in novig.http_catalog({"league": "TEST"})}
ok(got["MONEY"] and got["MONEY_1H"] and got["MONEY"]["strike"] == 0, "a moneyline that comes with no line is read, its line 0")
ok(got["TOTAL"] is None, "... a total with none is still left out")
seen = json.load(open(SEEN))
seen["leagues"]["NFL"]["RECEPTIONS"]["at"] -= 21 * 60
json.dump(seen, open(SEEN, "w"))
ok(read_nfl([]) == 0, "still empty 20 minutes after they were last seen: believed")
read_nfl(slate(120, int((NOW + 300) * 1000)))
ok(read_nfl([]) == 0, "a slate about to start, then gone: a real empty slate")
read_nfl(slate(30))
ok(read_nfl([]) == 0, "30 markets, then none: too few to say it can't be so")
read_nfl(slate(120))
os.environ["NOVIG_EMPTY_MIN"] = "0"
ok(read_nfl([]) == 0, "NOVIG_EMPTY_MIN=0: every empty list believed")
os.environ.pop("NOVIG_EMPTY_MIN")

# ------------------------------------------------------------------------------------------------------- 5. the refresh
novig.UNREAD.clear()
os.remove(SEEN)
read_nfl(slate(60) + slate(60, typ="RECEIVING_YARDS"), ("rec", "yds"))
key = f"nfl|joe test|rec|4.5|{day}"
fv(120)
with open(os.path.join(D, "leg_watch.json"), "w") as f:
    json.dump({"at": NOW, "legs": {key: {"sport": "nfl", "player": "Joe Test", "stat": "rec", "line": 4.5, "sides": ["over"], "starts": LATER},
                                   f"nfl|man 1|yds|4.5|{day}": {"sport": "nfl", "player": "Man 1", "stat": "yds", "line": 4.5, "sides": ["over"], "starts": LATER}}}, f)
page[0] = {"items": slate(60, typ="RECEIVING_YARDS"), "next": None}
R.live_books.find = lambda src, sport, player, stat, line: ("KX-1",) + KBOOK if src == "kalshi" and stat == "rec" else None
R.live_books.same_game = lambda *a: True
done = R.once(argparse.Namespace(max_spread=.05, kalshi_spread=.05, budget=40, live_only=False, profile=False))
out = json.load(open(os.path.join(D, "leg_fv.json")))
ok(out["legs"][key] == {"over": .289, "under": .701} and near(out["read"][key], NOW - 120, 1),
   f"the refresh: receptions gone empty keep their last read ({out['legs'].get(key)}); the yards are priced")
ok(done["priced"] == 1 and done["novig_unread"] == ["nfl"], f"... and the run says so ({done['priced']} priced, unread {done['novig_unread']})")

# ------------------------------------------------------------------------------------------------------- 6. books apart
bk = lambda bid, ask, share: [bid, ask, bid, ask, 100, share, 50, True]   # noqa: E731
got = R.apart({"a": {"novig": bk(.46, .48, .9), "kalshi": bk(.60, .62, .1)}, "b": {"novig": bk(.46, .48, .5), "kalshi": bk(.48, .50, .5)},
               "c": {"novig": bk(.46, .48, .5), "kalshi": bk(.60, .62, None)}, "d": {"novig": bk(.46, .48, 1.0)},
               "e": {"novig": bk(.46, .48, .4), "polymarket": bk(.46, .48, .4), "kalshi": bk(.54, .56, .2)}})
ok([(x["key"], x["book"]) for x in got] == [("a", "kalshi"), ("e", "kalshi")] and near(got[0]["fair"], .61, .01) and near(got[0]["rest"], .47, .01),
   f"apart: a counted book 5c or more from the rest is named, the furthest first; one not counted, or alone, is not ({got})")
ok(len(R.apart({str(i): {"novig": bk(.46, .48, .9), "kalshi": bk(.60, .62, .1)} for i in range(50)})) == 20 and done["apart"] == [], "... at most 20, and on the run's done line")

# ------------------------------------------------------------------------------------------------------- 7. a pass's game lines
import builds  # noqa: E402
import book_util  # noqa: E402
import depth  # noqa: E402
U = "01a27f7c-d531-7a51-9438-a120273cf1a%d"


def line(typ, strike, a, b, i, names=("Over", "Under"), qty=5000):
    return {"marketId": f"L{i}", "eventId": "E", "marketType": typ, "strike": strike, "description": "AAA @ BBB t", "volume": 9, "startsTs": LATER,
            "outcomes": [{"outcomeId": U % (2 * i + k), "name": n, "subjectId": f"t{k}", "bid": {"price": p, "qty": qty * 100}} for k, (n, p) in enumerate(zip(names, (a, b)))]}


def board(age=None):
    """nfl_games with Kalshi's one total (thin, 11 points off Novig) and Novig's list as `page` has it."""
    builds.BOOK = argparse.Namespace(name="kalshi", nfl_game_rows=lambda a: {"G": {"starts": LATER, "win": [], "cover": [], "over": [
        {"ticker": "KXNFLTOTAL-1", "event": "E", "team": None, "line": 44.5, "bid": .58, "ask": .61, "size": 7}], "tt": [
        {"ticker": f"KXT-{t}", "event": "E", "team": t, "line": 20.5, "bid": .1, "ask": .9, "size": 7} for t in ("AAA", "BBB")]}})
    builds.feed_more = lambda lg, a: (lambda *x: ([], {}))
    g = builds.nfl_games(argparse.Namespace(before=None, max_spread=.05, kalshi_spread=.05, lo=.2, hi=.8))["G"]
    L = builds.nfl_line_leg(argparse.Namespace(lo=.2, hi=.8), g, "over", None, True)
    c = dict(slip(), legs=[L, dict(slip()["legs"][1], read_at=NOW)])
    K.stamp_read([c], NOW)
    return c, L


KEPT = os.path.join(D, "novig_lines.NFL.json")
LINES = [line("MONEY", 0, .49, .49, 0, ("AAA", "BBB")), line("TOTAL", 44.5, .48, .50, 1)]


def age_lines(s):
    j = json.load(open(KEPT))
    for t in j["types"].values():
        t["at"] = round(NOW - s)
    json.dump(j, open(KEPT, "w"))


novig.UNREAD.clear()
page[0] = {"items": LINES, "next": None}
c, L = board()
WAS = L["p"]
ok(near(WAS, .49, .006) and L["nv"] == U % 2 and os.path.exists(KEPT) and not L.get("nv_unread"), f"a pass, Novig read: the total at {WAS:.3f}, its lines kept")
age_lines(300)
page[0] = {"error": "internal"}
c, L = board()
ok(near(L["p"], WAS) and L["nv"] == U % 2 and "novig" in L["fvb"], f"Novig failing: Novig's lines as last read ({L['p']:.3f}; Kalshi's seven contracts alone are 0.595)")
ok(near(L["read_at"], NOW - 300, 1) and not L.get("nv_unread"), "... with the time they were read on the leg")
novig.catalog = bad
ok(K.never_read(c) is None and K.novig_hold(c, L) is None and "Novig could not be read" in str(K.novig_hold(c, dict(L, read_at=NOW - 25 * 60))), "... a Bet on it holds that fair 20 minutes from then, not from the scan")
novig.catalog = CATALOG
age_lines(25 * 60)
c, L = board()
ok(near(L["p"], .595, .01) and L.get("nv_unread") == 1 and not L.get("nv"), f"last read 25 minutes ago: not used, the slip is still listed ({L['p']:.3f}) and its leg says so")
for who, f in (("Kalshi", K.reprice), ("Polymarket", P.reprice)):
    ok("scan again" in str(f(json.loads(json.dumps(c)), A)), f"... and {who}'s Bet and full ↻ refuse it: {f(json.loads(json.dumps(c)), A)}")
page[0] = {"items": LINES[:1] + [line("TOTAL", 47.5, .48, .50, 2)], "next": None}
c, L = board()
ok(near(L["p"], .595, .01) and not L.get("nv_unread") and K.never_read(c) is None, "Novig read, and it lists no such line: Kalshi's alone and bettable, as before")
ok(near(json.load(open(KEPT))["types"]["TOTAL"]["at"], NOW, 60), "... and the lines kept are the new ones")
page[0] = {"items": LINES, "next": None}
age_lines(300)
board()
late = json.load(open(KEPT))
for t in late["types"].values():
    for m in t["items"]:
        m["startsTs"] = int((NOW - 60) * 1000)
json.dump(late, open(KEPT, "w"))
ok(novig.held_lines({"league": "NFL", "marketType": "TOTAL"}) == [], "a game that has started is not held")
scan.NO_NOVIG.clear()
os.remove(os.path.join(D, "leg_fv.json"))
novig.UNREAD[("NFL", "RECEPTIONS")] = "429"
c = slip(p=round(two()[0], 6))
c["legs"][0].pop("read_at")
K.stamp_read([c], NOW)
ok(c["legs"][0].get("nv_unread") == 1 and "Novig could not be read" in str(K.novig_hold(c, c["legs"][0])), "a prop scanned with Novig not read and no last read: not held on the Bet either")
novig.UNREAD.clear()
novig.fetch = lambda *a, **k: [prop("Joe Test", 4.5, .28, .70)]
R.live_books.find = lambda *a, **k: None
ok(K.reprice(c, A) is None and "nv_unread" not in c["legs"][0] and near(c["legs"][0]["p"], TRUE), "... Novig back: the Bet reads it, and goes on")

# ------------------------------------------------------------------------------------------------------- 8. a crossed book
px_ = lambda walked, top: depth.Px(walked, top)   # noqa: E731
NVB, BAD, GOOD = ("novig", .39, .41, 500), ("kalshi", px_(.44, .48), px_(.55, .45), 400), ("kalshi", px_(.44, .47), px_(.55, .50), 400)
got, alone = book_util.line_fair([NVB, BAD], .05, .05), book_util.line_fair([NVB], .05, .05)
ok(got == alone, f"a game line: a book crossed at its top (48 / 45) is not counted ({got[0]:.3f}; it was 0.49)")
ok(book_util.line_fair([BAD], .05, .05) is None and book_util.line_fair([NVB, GOOD], .05, .05)[0] > alone[0], "... nor alone; one that is not crossed still is")
nm = {"bid": .39, "ask": .41, "spread": .02, "qty": 500, "starts": LATER}
nm["fo"], nm["fu"] = scan.sgp.devig_worst(.41, .61)
f = lambda b: scan.two_books(dict(nm), b[1], b[2], .05, .05, b[3], who=("Joe Test", "rec", 4.5), kname="kalshi", sport="nfl", more=[], starts=LATER)[0]   # noqa: E731
ok(near(f(BAD), f(("kalshi", None, None, None)), 1e-9) and f(GOOD) > f(BAD), "a prop: the same")
m = prop("Joe Test", 4.5, .46, .56)
m["outcomes"][0]["levels"], m["outcomes"][1]["levels"] = [[.46, 100], [.435, 9000]], [[.56, 100], [.535, 9000]]
q = novig.quote(m)
ok(q["bid"] < q["ask"] and q["spread"] > 1 and not scan.usable(q, .05) and not novig.tight(q), f"Novig's own book crossed at its top: not tight (width {q['spread']:.2f})")
ok(depth.width(.73, 1 - .27) < 1e-9, "a locked book (73 / 73) counts as before")

print("ALL NOVIG UNREAD CHECKS PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
