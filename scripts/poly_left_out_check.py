#!/usr/bin/env python3
"""Polymarket's books that are not read, said (12-19). No network, no key.

  1. poly_live.Feed.assign with more watched markets than the connections hold (connections x subscriptions x 100):
     the markets cut are counted as left out. Until 12-19 the count was taken after the cut, so it was always 0 and
     neither the log line nor the status's reason ever came (10,000 of 13,200 to 14,700 watched).
  2. The boards' own legs (leg_watch.json) are on a connection first.
  3. The log line comes when the count starts, when it has moved by 100 or more, and when it ends: not on every relist.
  4. polymarket_live_status.json carries "left_out", and the feed's reason says it while live.
  5. scan_polymarket.book: a read that fails (a 429, no answer) and goes back as an empty book is counted, and
     unread_say() says how many in one stderr line. A strict read (None) and a 200 with no book in it are not counted.
     The answer's shape is as before.
  6. A market on no connection has no book on the feed (12-22): not the last one it had, served as live for hours. Cut,
     its connection's later messages are not listened to, and a connection that drops takes out every book of its own.
     One moved between connections that are up keeps its book; moved to one not up, it has none till that one's comes.
     One that comes back to a connection still subscribed to it is subscribed again, for a whole book.
Expected final line: "ALL POLY LEFT OUT CHECKS PASS"
"""
import contextlib
import io
import json
import os
import sys
import tempfile

D = tempfile.mkdtemp(prefix="poly-left-out-")
os.environ.update(NOVIG_LIVE_DIR=D, POLY_LIVE_MAX_CONNS="2", POLY_LIVE_CONN_SUBS="1", BOOK_LIVE="0", NV_QUOTES="0")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import poly_live as PL  # noqa: E402
import scan_polymarket as P  # noqa: E402

n = 0


def ok(c, m):
    global n
    assert c, m
    n += 1
    print("ok  ", m)


class Thread:   # a connection that opens no socket
    def start(self):
        pass


class WS:   # ... and keeps what it was sent
    def __init__(self):
        self.sent = []

    def send_json(self, o):
        self.sent.append(o)


class Conn(PL.Conn):
    def __init__(self, feed, i):
        super().__init__(feed, i)
        self.state, self.thread, self.ws = "live", Thread(), WS()


PL.Conn = Conn
ROOM = 2 * 1 * PL.MAX_SUB   # 2 connections of 1 subscription of 100


def assign(f, slugs):
    f.watch = {s: "nba" for s in slugs}
    err = io.StringIO()
    with contextlib.redirect_stderr(err):
        f.assign()
    return [x for x in err.getvalue().splitlines() if "left out" in x]


# the boards' legs: three markets that sort last by name
BOARD = ["zz-board-1", "zz-board-2", "zz-board-3"]
with open(os.path.join(D, "leg_watch.json"), "w") as fh:
    json.dump({"legs": {f"nba|o|{i}": {"polymarket": {"id": s, "yes": True}} for i, s in enumerate(BOARD)}}, fh)

f = PL.Feed(["nba"], D)
ok(f.max_conns * f.subs_cap * PL.MAX_SUB == ROOM, f"room for {ROOM} markets")

# under the room: none left out, nothing said
said = assign(f, [f"m-{i:04d}" for i in range(150)])
ok(f.left_out == 0 and not said and sum(len(c.want) for c in f.conns) == 150, "150 watched: all on a connection, none left out, nothing said")

# 1, 2. over it
slugs = [f"m-{i:04d}" for i in range(347)] + BOARD
said = assign(f, slugs)
on = set().union(*[c.want for c in f.conns])
ok(len(on) == ROOM and f.left_out == len(slugs) - ROOM == 150, f"350 watched: {len(on)} on the connections, {f.left_out} left out (it was 0 before the fix)")
ok(set(BOARD) <= on, "the boards' own legs are on a connection first")
ok(len(said) == 1 and "150 of 350 markets left out" in said[0], f"said once, with the count: {said}")

# 2b. the soonest games next (Max, 12-22: "Make sure we focus on the sooner games first"), one under way last
h, now = PL.Feed(["nba"], D), PL.now_ms()
sat, tonight, under = [f"a-sat-{i:03d}" for i in range(150)], [f"m-tonight-{i:03d}" for i in range(150)], [f"b-on-{i:03d}" for i in range(50)]
h.starts = {**{s: now + 4 * 86400000 for s in sat + BOARD}, **{s: now + 3600000 for s in tonight}, **{s: now - 60000 for s in under}}
assign(h, sat + tonight + under + BOARD)
on2 = set().union(*[c.want for c in h.conns])
ok(set(tonight) <= on2 and set(BOARD) <= on2 and not on2 & set(under) and len(on2 & set(sat)) == ROOM - 153,
   f"full: every market of tonight's games on, the later game's in what room is left ({len(on2 & set(sat))} of 150), none of a game under way")

# 4. the status file and the reason
f.listed, f.state = 1.0, "connecting"
f.overall()
st = json.load(open(os.path.join(D, "polymarket_live_status.json")))
ok(st.get("left_out") == 150 and st.get("watched") == 350 and st.get("state") == "live" and "150 markets left out" in str(st.get("why")),
   f"the status file: left_out {st.get('left_out')}, why \"{st.get('why')}\"")

# 3. a relist that moves the count a little says nothing; by 100 or more, again; back to none, once
said = assign(f, slugs + [f"n-{i:04d}" for i in range(40)])
ok(f.left_out == 190 and not said, "40 more left out (190): the count is kept, not said again")
said = assign(f, slugs + [f"n-{i:04d}" for i in range(120)])
ok(f.left_out == 270 and len(said) == 1 and "270 of 470" in said[0], f"120 more than was said (270): said again ({said})")
said = assign(f, slugs[:180])
ok(f.left_out == 0 and len(said) == 1 and "no market left out" in said[0], f"back under the room: said once ({said})")
ok(not assign(f, slugs[:180]), "... and not again")
f.overall()
ok(json.load(open(os.path.join(D, "polymarket_live_status.json"))).get("left_out") == 0, "the status file back at 0")

# 5. an unread book counted
calls = []


def call(method, path, signed=True, **kw):
    calls.append(path)
    return ANSWER


P.call = call
P.BOOKS_UNREAD.update(n=0, st={})
ANSWER = (429, {"message": "Too Many Requests"})
ok(P.book("a") == (0.0, 1.0, None) and P.BOOKS_UNREAD["n"] == 1, "a 429: the answer as before, an empty book, and counted")
ok(P.book("b", strict=True) is None and P.BOOKS_UNREAD["n"] == 1, "a strict read gets None and is not counted (its caller knows)")
ANSWER = (0, {})
ok(P.book("c") == (0.0, 1.0, None) and P.BOOKS_UNREAD["n"] == 2, "no answer: counted")
ANSWER = (200, {})
ok(P.book("d") == (0.0, 1.0, None) and P.BOOKS_UNREAD["n"] == 2, "a 200 with no book in it is an answer: not counted")
ANSWER = (200, {"marketData": {"bids": [{"px": {"value": "0.40"}, "qty": "5000"}], "offers": [{"px": {"value": "0.43"}, "qty": "5000"}]}})
b = P.book("e")
ok(b and abs(b[0] - 0.40) < 1e-9 and abs(b[1] - 0.43) < 1e-9 and P.BOOKS_UNREAD["n"] == 2, f"a book read: its bid and ask, not counted ({b})")
err = io.StringIO()
with contextlib.redirect_stderr(err):
    P.unread_say()
line = err.getvalue().strip().splitlines()
ok(len(line) == 1 and "2 books could not be read" in line[0] and "1 with 429" in line[0], f"one line at the end of the run: {line}")
P.BOOKS_UNREAD.update(n=0, st={})
err = io.StringIO()
with contextlib.redirect_stderr(err):
    P.unread_say()
ok(not err.getvalue(), "none unread: nothing said")

# 6. no book for a market on no connection
os.environ["POLY_LIVE_SUB_GAP_S"] = "0.001"
FUT = int(PL.time.time() * 1000) + 9_000_000


def md(slug, bid="0.49", ask="0.51", state="MARKET_STATE_OPEN"):
    return {"marketSlug": slug, "state": state, "bids": [{"px": {"value": bid}, "qty": "5000"}], "offers": [{"px": {"value": ask}, "qty": "5000"}]}


def full(k=200, conns=2):
    """A feed full to the last place, every connection up and subscribed, every market with a book."""
    g = PL.Feed(["nba"], D)
    g.listed, g.max_conns = 1.0, conns
    sl = [f"m-{i:04d}" for i in range(k)]
    g.starts = {s: FUT for s in sl + ["a-new"]}
    assign(g, sl)
    for c in g.conns:
        c.sync()
        for s in c.want:
            g.apply(md(s), c) if "conn" in PL.Feed.apply.__code__.co_varnames else g.apply(md(s))
    g.set_state("live")
    return g, sl


def served(g):
    g.write_live()
    return json.load(open(os.path.join(D, "polymarket_live.json")))["m"]


g, sl = full()
ok(set(served(g)) == set(sl), "200 markets on two full connections: every book served")
last, B = sl[-1], g.conns[1]
assign(g, ["a-new"] + sl)   # one more listed: the last by name is cut
ok(g.left_out == 1 and last not in B.want and last not in served(g) and len(served(g)) == 199,
   "one more market listed: the one cut has no book on the feed (it was served as live, frozen, until the market closed)")
g.apply(md(last, "0.30", "0.32"), B)
ok(last not in served(g), "... nor from a late message on the connection still subscribed to it")
B.sync()
g.apply(md("a-new"), B)
nsent = len(B.ws.sent)
assign(g, sl)   # the new one gone again: the cut one is back
B.sync()
new = [s for x in B.ws.sent[nsent:] for s in (x.get("subscribe") or {}).get("marketSlugs", [])]
ok(last in B.want and last in new and B.sub_of.get(last) in B.subs, "back on the connection: subscribed again, so Polymarket sends its whole book")
g.apply(md(last, "0.20", "0.22"), B)
ok(abs(served(g)[last][0] - 0.20) < 1e-9 and "a-new" not in served(g), "... and that one is served")

# (the same with nothing resubscribed in between: cut and back while the subscription stands)
g, sl = full(150)
B = g.conns[1]
assign(g, sl[:-1])
B.sync()
ok(sl[-1] in B.sub_of and sl[-1] not in served(g), "a market dropped, its subscription left standing: no book")
nsent = len(B.ws.sent)
assign(g, sl)
B.sync()
new = [s for x in B.ws.sent[nsent:] for s in (x.get("subscribe") or {}).get("marketSlugs", [])]
ok(sl[-1] in new and len(served(g)) == 149, "... back again: its subscription is made again, the others' books kept meanwhile")

# a connection that drops
g, sl = full()
A, B = g.conns
mine = set(B.want)
assign(g, ["a-new"] + sl)
B.drop_books()
ok(set(served(g)) == set(A.want) and not (set(served(g)) & mine), "a connection drops: every book it was subscribed to is out, the cut one's too; the other's stay")

# a market moved
g, sl = full(150)
A, B = g.conns
mv = sorted(A.want)[0]
A.give_back([mv])
assign(g, sl)
ok(mv in B.want and mv in served(g), "moved to a connection that is up: its book stays while that one's comes")
B.sync()
A.drop_books()
ok(mv in served(g), "... and the old connection dropping does not take it")
B.drop_books()
ok(mv not in served(g), "... the new one dropping does")
g, sl = full(150)
A, B = g.conns
mv = sorted(A.want)[0]
B.drop_books()   # down: a market is given to it while it opens again
A.give_back([mv])
assign(g, sl)
ok(mv in B.want and mv not in served(g), "moved to a connection that is not up: no book until that one has it")
g.apply(md(mv, "0.10", "0.12"), A)
ok(mv not in served(g), "... the old connection's messages for it not listened to")
B.sync()
g.apply(md(mv, "0.44", "0.46"), B)
ok(mv in served(g), "... that connection subscribed and its book in: served")

import shutil  # noqa: E402
shutil.rmtree(D, ignore_errors=True)
print(f"\n{n} checks")
print("ALL POLY LEFT OUT CHECKS PASS")
